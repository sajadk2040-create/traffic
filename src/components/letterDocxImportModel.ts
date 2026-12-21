import type { JSONContent } from '@tiptap/core';
import { Inflate } from 'fflate';

export const DEMO_DOCX_MAX_BYTES = 2 * 1024 * 1024;
const XML_MAX = 4 * 1024 * 1024, MAX_BLOCKS = 2000, MAX_CHARS = 200_000;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const wanted = new Set(['[Content_Types].xml', 'word/document.xml']);
// ZIP CRC detects accidental corruption; it is not an authenticity check.
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => { let n = i; for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0); return n >>> 0; });
function crc32(bytes: Uint8Array): number { let crc = 0xffffffff; for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]; return (crc ^ 0xffffffff) >>> 0; }

/** Validate the central directory before inflating only the two small XML parts we read. */
function extractParts(bytes: Uint8Array): Record<string, Uint8Array> {
  if (!bytes.length || bytes.length > DEMO_DOCX_MAX_BYTES) throw new Error('size');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length;
  const u16 = (at: number) => { if (at < 0 || at + 2 > n) throw new Error('zip'); return v.getUint16(at, true); };
  const u32 = (at: number) => { if (at < 0 || at + 4 > n) throw new Error('zip'); return v.getUint32(at, true); };
  let end = -1;
  for (let i = n - 22; i >= Math.max(0, n - 65557); i--) if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === n) { end = i; break; }
  if (end < 0 || u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== u16(end + 10)) throw new Error('zip');
  const count = u16(end + 10), directorySize = u32(end + 12), start = u32(end + 16);
  if (!count || count > 512 || start + directorySize !== end) throw new Error('zip');
  const sizes = new Map<string, { size: number; crc: number; dataStart: number; compressed: number; method: number }>(); let cursor = start;
  for (let i = 0; i < count; i++) {
    if (u32(cursor) !== 0x02014b50 || cursor + 46 > end) throw new Error('zip');
    const flags = u16(cursor + 8), method = u16(cursor + 10), compressed = u32(cursor + 20), size = u32(cursor + 24);
    const nameLength = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32), disk = u16(cursor + 34), offset = u32(cursor + 42);
    const next = cursor + 46 + nameLength + extra + comment;
    if (next > end || disk || flags & 1 || compressed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('zip');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (wanted.has(name)) {
      if (sizes.has(name) || size > XML_MAX || ![0, 8].includes(method) || u32(offset) !== 0x04034b50 || u16(offset + 6) !== flags || u16(offset + 8) !== method) throw new Error('zip');
      const localNameLen = u16(offset + 26), localExtra = u16(offset + 28), dataStart = offset + 30 + localNameLen + localExtra;
      if (dataStart + compressed > start || localNameLen !== nameLength || new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 30, offset + 30 + localNameLen)) !== name) throw new Error('zip');
      sizes.set(name, { size, crc: u32(cursor + 16), dataStart, compressed, method });
    }
    cursor = next;
  }
  if (cursor !== end || sizes.size !== wanted.size) throw new Error('zip');
  const result: Record<string, Uint8Array> = Object.create(null);
  for (const [name, info] of sizes) {
    const source = bytes.subarray(info.dataStart, info.dataStart + info.compressed);
    if (info.method === 0) {
      if (source.length !== info.size) throw new Error('zip');
      result[name] = source.slice();
    } else {
      let total = 0; const chunks: Uint8Array[] = [];
      const inflater = new Inflate(chunk => { total += chunk.length; if (total > info.size || total > XML_MAX) throw new Error('zip'); chunks.push(chunk); });
      // Small compressed chunks bound the work and temporary allocation even if ZIP metadata lies.
      if (!source.length) throw new Error('zip');
      for (let at = 0; at < source.length; at += 256) inflater.push(source.subarray(at, at + 256), at + 256 >= source.length);
      if (total !== info.size) throw new Error('zip');
      const decoded = new Uint8Array(total); let at = 0;
      for (const chunk of chunks) { decoded.set(chunk, at); at += chunk.length; }
      result[name] = decoded;
    }
    if (crc32(result[name]) !== info.crc) throw new Error('zip');
  }
  return result;
}
function xml(bytes: Uint8Array): Document {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw new Error('xml');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.doctype || doc.getElementsByTagName('*').length > 25_000) throw new Error('xml');
  return doc;
}
const children = (el: Element, name?: string) => Array.from(el.children).filter(child => child.namespaceURI === W && (!name || child.localName === name));
const attr = (el: Element, name: string) => el.getAttributeNS(W, name);
const enabled = (el?: Element) => !!el && !['0', 'false', 'off', 'none'].includes((attr(el, 'val') ?? '').toLowerCase());

/** Local, deliberately partial DOCX reader; no embedded file, HTML or relationship is executed or fetched. */
export function importDemoWord(bytes: Uint8Array): { content: JSONContent[]; warnings: string[] } {
  const parts = extractParts(bytes), types = xml(parts['[Content_Types].xml']), doc = xml(parts['word/document.xml']);
  const validType = Array.from(types.getElementsByTagNameNS(CT, 'Override')).some(el => el.getAttribute('PartName') === '/word/document.xml' && el.getAttribute('ContentType') === MAIN);
  const body = doc.documentElement.namespaceURI === W && doc.documentElement.localName === 'document' ? children(doc.documentElement, 'body')[0] : undefined;
  if (!validType || !body) throw new Error('document');
  let blocks = 0, chars = 0;
  const warnings = new Set<string>(['ورود Word محدود است: فقط متن، بند، عنوان‌های استاندارد ۱ تا ۳، جدول ساده و قالب ضخیم، مورب، زیرخط و خط‌خورده منتقل می‌شوند. فهرست‌ها به بند عادی تبدیل می‌شوند. متن پنهان و حذف‌شده، تصویر، پیوند، یادداشت، میدان، سربرگ و پانوشت، صفحه‌بندی، جهت، فاصله، رنگ، قلم، سرستون و ظاهر جدول و ساختارهای پیچیده ممکن است حذف یا تغییر کنند. فایل اصلی را نگه دارید و نتیجه را بررسی کنید.']);
  const countBlock = () => { if (++blocks > MAX_BLOCKS) throw new Error('limit'); };
  const textNode = (text: string, marks: { type: string }[] = []): JSONContent | null => {
    chars += text.length; if (chars > MAX_CHARS) throw new Error('limit');
    if (!text) return null;
    return { type: 'text', text, ...(marks.length ? { marks } : {}) };
  };
  const paragraph = (element: Element): JSONContent => {
    countBlock();
    const pPr = children(element, 'pPr')[0], style = pPr && children(pPr, 'pStyle')[0], styleName = style ? attr(style, 'val') : '';
    const match = /^Heading([123])$/i.exec(styleName ?? '');
    const content: JSONContent[] = [];
    const visit = (parent: Element) => {
      for (const child of children(parent)) {
        if (child.localName === 'r') {
          const props = children(child, 'rPr')[0], pc = props ? children(props) : [];
          const get = (name: string) => pc.find(e => e.localName === name);
          if (enabled(get('vanish')) || enabled(get('webHidden'))) continue;
          const marks: { type: string }[] = [];
          if (enabled(get('b')) || enabled(get('bCs'))) marks.push({ type: 'bold' });
          if (enabled(get('i')) || enabled(get('iCs'))) marks.push({ type: 'italic' });
          if (enabled(get('u'))) marks.push({ type: 'underline' });
          if (enabled(get('strike'))) marks.push({ type: 'strike' });
          for (const run of children(child)) {
            if (run.localName === 't') { const node = textNode(run.textContent ?? '', marks); if (node) content.push(node); }
            else if (run.localName === 'tab') { const node = textNode('\t', marks); if (node) content.push(node); }
            else if (run.localName === 'br' || run.localName === 'cr') { if (attr(run, 'type') === 'page') warnings.add('شکست صفحهٔ Word به شکست خط تبدیل شد.'); content.push({ type: 'hardBreak' }); }
          }
        } else if (['hyperlink', 'sdt', 'sdtContent', 'smartTag', 'ins'].includes(child.localName)) visit(child);
      }
    };
    visit(element);
    return { type: match ? 'heading' : 'paragraph', ...(match ? { attrs: { level: Number(match[1]) } } : {}), ...(content.length ? { content } : {}) };
  };
  const output: JSONContent[] = [];
  const fallbackTable = (table: Element) => {
    warnings.add('جدول پیچیده به بندهای متنی تبدیل شد؛ ساختار و ادغام خانه‌ها حفظ نمی‌شود.');
    for (const row of children(table, 'tr')) for (const cell of children(row, 'tc')) {
      const paragraphs = Array.from(cell.getElementsByTagNameNS(W, 'p'));
      if (!paragraphs.length) { countBlock(); output.push({ type: 'paragraph' }); }
      else for (const p of paragraphs) output.push(paragraph(p));
    }
  };
  for (const block of children(body)) {
    if (block.localName === 'p') output.push(paragraph(block));
    else if (block.localName === 'tbl') {
      const rows = children(block, 'tr'), cells = rows.map(row => children(row, 'tc'));
      const grid = children(block, 'tblGrid')[0], columns = grid ? children(grid, 'gridCol').length : 0;
      const omittedGridCells = rows.some(row => { const props = children(row, 'trPr')[0]; return !!props && ['gridBefore', 'gridAfter'].some(key => children(props, key).some(item => (attr(item, 'val') ?? '') !== '0')); });
      const simple = !omittedGridCells && (!columns || columns === cells[0]?.length) && rows.length > 0 && rows.length <= 25 && cells[0]?.length > 0 && cells[0].length <= 25 && cells.every(row => row.length === cells[0].length && row.every(cell => {
        const props = children(cell, 'tcPr')[0];
        return !cell.getElementsByTagNameNS(W, 'tbl').length && !(props && (children(props, 'gridSpan').some(span => attr(span, 'val') !== '1') || children(props, 'vMerge').length || children(props, 'hMerge').length)) && children(cell, 'p').length > 0;
      }));
      if (!simple) { fallbackTable(block); continue; }
      countBlock();
      output.push({ type: 'table', content: cells.map(row => ({ type: 'tableRow', content: row.map(cell => ({ type: 'tableCell', content: children(cell, 'p').map(paragraph) })) })) });
    }
  }
  if (!output.length || !chars) throw new Error('empty');
  return { content: output, warnings: [...warnings] };
}
