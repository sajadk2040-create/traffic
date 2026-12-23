import { DEMO_CELL_BACKGROUNDS, DEMO_CELL_BORDER_COLORS } from './letterCellPalette';
import { validDemoBookmarkName } from './letterBookmark';
import { isDemoPastelHighlight, wordHighlightToCss } from './letterWordHighlight';
import type { JSONContent } from '@tiptap/core';
import { Inflate } from 'fflate';
import { parseDemoDocxNumbering } from './letterDocxNumbering';
import { createDocxImageReader, docxMediaNameAllowed } from './letterDocxImages';
import { DEMO_IMAGE_MAX_BYTES, DEMO_IMAGE_MAX_COUNT } from '../sim/letterImageDemo';
import { crc32 } from '../utils/crc32';
import { docxParagraphFormatting } from './letterDocxParagraph';

export const DEMO_DOCX_MAX_BYTES = 2 * 1024 * 1024;
const XML_MAX = 4 * 1024 * 1024, MAX_BLOCKS = 2000, MAX_CHARS = 200_000;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const required = new Set(['[Content_Types].xml', 'word/document.xml']);
const wanted = new Set([...required, 'word/numbering.xml', 'word/_rels/document.xml.rels']);

/** Validate ZIP, then lazily inflate bounded XML and locally referenced media. */
function extractParts(bytes: Uint8Array): { parts: Record<string, Uint8Array>; readMedia: (name: string) => Uint8Array | null } {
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
    if (wanted.has(name) || docxMediaNameAllowed(name)) {
      if (sizes.has(name) || (wanted.has(name) && size > XML_MAX) || ![0, 8].includes(method) || u32(offset) !== 0x04034b50 || u16(offset + 6) !== flags || u16(offset + 8) !== method) throw new Error('zip');
      const localNameLen = u16(offset + 26), localExtra = u16(offset + 28), dataStart = offset + 30 + localNameLen + localExtra;
      if (dataStart + compressed > start || localNameLen !== nameLength || new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 30, offset + 30 + localNameLen)) !== name) throw new Error('zip');
      sizes.set(name, { size, crc: u32(cursor + 16), dataStart, compressed, method });
    }
    cursor = next;
  }
  if (cursor !== end || [...required].some(name => !sizes.has(name)) || [...sizes].filter(([name]) => wanted.has(name)).reduce((sum, [, entry]) => sum + entry.size, 0) > 8 * 1024 * 1024) throw new Error('zip');
  const decode = (info: { size: number; crc: number; dataStart: number; compressed: number; method: number }, limit: number): Uint8Array => {
    if (info.size > limit) throw new Error('zip');
    const source = bytes.subarray(info.dataStart, info.dataStart + info.compressed);
    let result: Uint8Array;
    if (info.method === 0) {
      if (source.length !== info.size) throw new Error('zip');
      result = source.slice();
    } else {
      let total = 0; const chunks: Uint8Array[] = [];
      const inflater = new Inflate(chunk => { total += chunk.length; if (total > info.size || total > limit) throw new Error('zip'); chunks.push(chunk); });
      // Small compressed chunks bound work and allocation even if ZIP metadata lies.
      if (!source.length) throw new Error('zip');
      for (let at = 0; at < source.length; at += 256) inflater.push(source.subarray(at, at + 256), at + 256 >= source.length);
      if (total !== info.size) throw new Error('zip');
      result = new Uint8Array(total); let at = 0;
      for (const chunk of chunks) { result.set(chunk, at); at += chunk.length; }
    }
    if (crc32(result) !== info.crc) throw new Error('zip');
    return result;
  };
  const parts: Record<string, Uint8Array> = Object.create(null);
  for (const [name, info] of sizes) if (wanted.has(name)) parts[name] = decode(info, XML_MAX);
  let mediaBudget = DEMO_IMAGE_MAX_COUNT * DEMO_IMAGE_MAX_BYTES, mediaAttempts = 0;
  return { parts, readMedia: (name: string) => {
    if (!docxMediaNameAllowed(name)) return null;
    const info = sizes.get(name); if (!info || info.size > DEMO_IMAGE_MAX_BYTES || info.size > mediaBudget || mediaAttempts >= 12) return null;
    mediaAttempts++; mediaBudget -= info.size;
    try { return decode(info, DEMO_IMAGE_MAX_BYTES); } catch { return null; }
  } };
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
  const { parts, readMedia } = extractParts(bytes), types = xml(parts['[Content_Types].xml']), doc = xml(parts['word/document.xml']);
  const validType = Array.from(types.getElementsByTagNameNS(CT, 'Override')).some(el => el.getAttribute('PartName') === '/word/document.xml' && el.getAttribute('ContentType') === MAIN);
  const body = doc.documentElement.namespaceURI === W && doc.documentElement.localName === 'document' ? children(doc.documentElement, 'body')[0] : undefined;
  if (!validType || !body) throw new Error('document');
  let blocks = 0, chars = 0, pageBreakCount = 0, ruleCount = 0, bookmarkCount = 0;
  const warnings = new Set<string>(['ورود Word محدود است: فقط متن و نتیجهٔ ذخیره‌شدهٔ میدان‌های ساده، بند، عنوان‌های استاندارد ۱ تا ۳، جدول ساده و ادغام افقی و عمودی محدود با سرستون صریح ردیف اول، عرض ستون و حداقل ارتفاع ردیف ثابت محدود و رنگ، تراز عمودی و خطوط صریح محدود خانه، تصویر داخلی ساده، نشانه نقطه‌ای و پیوند داخلی سادهٔ محدود، خط افقی محدود، شکست صفحه مستقل یا در بند ساده و شروع صریح بند ساده از صفحه بعد، تراز، جهت و فاصله‌گذاری، رنگ، اندازه و نام قلم صریح پشتیبانی‌شده و قالب ضخیم، مورب، زیرخط، خط‌خورده و بالانویس یا پایین‌نویس و برجسته‌سازی صریح پشتیبانی‌شده منتقل می‌شوند. فهرست‌های صریح و سادهٔ تک‌سطحی در بدنه، با عدد یا حروف لاتین و نشانه‌های پشتیبانی‌شده منتقل می‌شوند؛ فهرست‌های چندسطحی، داخل جدول یا وابسته به سبک بند ممکن است به بند عادی تبدیل شوند و شماره یا نشانهٔ آنها حذف شود. ظاهر و تورفتگی فهرست‌ها ممکن است تفاوت کند. متن پنهان و حذف‌شده، تصاویر پیچیده یا بیرونی، پیوندهای خارجی و پیچیده، یادداشت، میدان، سربرگ و پانوشت، صفحه‌بندی، جهت و تراز وابسته به سبک یا پشتیبانی‌نشده، فاصله‌ها، رنگ‌ها و اندازه‌ها، نام قلم، سایه و برجسته‌سازی وابسته به سبک یا پشتیبانی‌نشده، سرستون‌های پیچیده و سایر ویژگی‌های ظاهر جدول و ساختارهای پیچیده ممکن است حذف یا تغییر کنند. فایل اصلی را نگه دارید و نتیجه را بررسی کنید.']);
  // External relationships are never followed; internal links resolve only against imported bookmarks.
  if (['fldSimple', 'fldChar', 'instrText'].some(name => body.getElementsByTagNameNS(W, name).length)) warnings.add('میدان‌های Word اجرا یا به‌روزرسانی نمی‌شوند؛ فقط متن نتیجهٔ قابل‌خواندن و ذخیره‌شده وارد می‌شود و ممکن است قدیمی یا ناقص باشد.');
  if (['ins', 'del', 'moveFrom', 'moveTo'].some(name => body.getElementsByTagNameNS(W, name).length)) warnings.add('تاریخچه و علامت‌گذاری تغییرات Word منتقل نمی‌شود؛ متن درج‌شده و مقصد جابه‌جایی ساده در بند قابل‌پشتیبانی وارد و متن حذف‌شده یا مبدأ جابه‌جایی حذف می‌شود. تغییرات پیچیده یا ساختاری ممکن است کامل وارد نشوند؛ نتیجه را بررسی کنید.');
  if (body.getElementsByTagNameNS(W, 'footnoteReference').length) warnings.add('ارجاع پانوشت در بدنهٔ Word شناسایی شد؛ شماره و متن پانوشت وارد نمی‌شوند. فایل اصلی را برای بررسی پانوشت‌ها نگه دارید.');
  if (body.getElementsByTagNameNS(W, 'endnoteReference').length) warnings.add('ارجاع پی‌نوشت در بدنهٔ Word شناسایی شد؛ شماره و متن پی‌نوشت وارد نمی‌شوند. فایل اصلی را برای بررسی پی‌نوشت‌ها نگه دارید.');
  if (['commentReference', 'commentRangeStart', 'commentRangeEnd'].some(name => body.getElementsByTagNameNS(W, name).length)) warnings.add('نشانهٔ نظر در بدنهٔ Word شناسایی شد؛ نظرها و محدودهٔ آن‌ها وارد نمی‌شوند. فایل اصلی را برای بررسی نظرها نگه دارید.');
  if (body.getElementsByTagNameNS(W, 'hyperlink').length) warnings.add('فقط پیوند داخلی ساده به نشانهٔ نقطه‌ای واردشده منتقل می‌شود؛ پیوندهای خارجی، پیچیده یا بی‌مقصد به متن تبدیل می‌شوند و هیچ مقصد بیرونی باز یا دریافت نمی‌شود.');
  const starts = Array.from(body.getElementsByTagNameNS(W, 'bookmarkStart')), ends = Array.from(body.getElementsByTagNameNS(W, 'bookmarkEnd'));
  const count = (items: Element[], key: string) => { const map = new Map<string, number>(); items.forEach(el => { const raw = attr(el, key); const value = raw === null ? null : key === 'name' ? raw.toLowerCase() : /^\d{1,10}$/.test(raw) ? String(Number(raw)) : raw; if (value !== null) map.set(value, (map.get(value) ?? 0) + 1); }); return map; };
  const startIds = count(starts, 'id'), endIds = count(ends, 'id'), names = count(starts, 'name');
  const acceptedBookmarks = new Map<Element, string>();
  for (const start of starts) {
    const id = attr(start, 'id'), name = attr(start, 'name'), end = start.nextElementSibling;
    if (id !== null && /^\d{1,10}$/.test(id) && name && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name) && validDemoBookmarkName(name) && names.get(name.toLowerCase()) === 1 && startIds.get(String(Number(id))) === 1 && endIds.get(String(Number(id))) === 1 && start.parentElement?.namespaceURI === W && start.parentElement.localName === 'p' && end?.namespaceURI === W && end.localName === 'bookmarkEnd' && attr(end, 'id') !== null && /^\d{1,10}$/.test(attr(end, 'id')!) && Number(attr(end, 'id')) === Number(id) && !start.children.length && !end.children.length && Array.from(start.attributes).every(a => a.namespaceURI === W && ['id', 'name'].includes(a.localName)) && Array.from(end.attributes).every(a => a.namespaceURI === W && a.localName === 'id')) acceptedBookmarks.set(start, name);
  }
  if (starts.length || ends.length) warnings.add('فقط نشانه‌های نقطه‌ای مستقل و یکتای Word در بندهای پشتیبانی‌شده وارد می‌شوند؛ نشانه‌های گسترده، سیستمی یا مبهم ممکن است حذف شوند.');
  let numbering = new Map<string, { kind: 'bulletList' | 'orderedList'; style: string; start: number }>();
  let relationships: Document | null = null;
  try { if (parts['word/_rels/document.xml.rels']) relationships = xml(parts['word/_rels/document.xml.rels']); }
  catch { warnings.add('روابط داخلی Word قابل خواندن نبود؛ برخی فهرست‌ها و تصاویر منتقل نمی‌شوند.'); }
  if (parts['word/numbering.xml'] && relationships) {
    try { numbering = parseDemoDocxNumbering(types, relationships, xml(parts['word/numbering.xml'])); }
    catch { warnings.add('تعریف فهرست Word قابل خواندن نبود؛ شماره‌ها و نشانه‌ها ممکن است منتقل نشوند.'); }
  }
  const imageReader = createDocxImageReader(types, relationships, readMedia);
  let imageCount = 0;
  const numericId = (value: string | null): string | null => {
    if (!value || !/^\d{1,10}$/.test(value)) return null;
    const number = Number(value); return Number.isSafeInteger(number) && number >= 0 && number <= 2147483647 ? String(number) : null;
  };
  const paragraphListInfo = (p: Element): { present: boolean; id: string | null; level: string | null } => {
    const props = children(p, 'pPr')[0], nums = props ? children(props, 'numPr') : [];
    if (!nums.length) return { present: false, id: null, level: null };
    const ids = children(nums[0], 'numId'), levels = children(nums[0], 'ilvl');
    return { present: true, id: nums.length === 1 && ids.length === 1 ? numericId(attr(ids[0], 'val')) : null, level: levels.length === 1 ? numericId(attr(levels[0], 'val')) : null };
  };
  // Never guess continuation when the same numbering instance occurs in a table, nested level, or heading.
  const forbidden = new Set<string>();
  for (const p of Array.from(body.getElementsByTagNameNS(W, 'p'))) {
    const info = paragraphListInfo(p); if (!info.present || info.id === '0') continue;
    const props = children(p, 'pPr')[0], style = props && children(props, 'pStyle')[0];
    if (info.id && (p.parentElement !== body || info.level !== '0' || /^Heading[123]$/i.test(style ? attr(style, 'val') ?? '' : ''))) forbidden.add(info.id);
  }
  const listWarning = 'فهرست چندسطحی، نامعتبر یا پشتیبانی‌نشده به بند عادی تبدیل شد؛ شماره یا نشانهٔ آن حفظ نمی‌شود.';
  for (const p of Array.from(body.getElementsByTagNameNS(W, 'p'))) {
    const info = paragraphListInfo(p);
    if (info.present && info.id !== '0' && (!info.id || info.level !== '0' || forbidden.has(info.id) || !numbering.has(info.id))) warnings.add(listWarning);
  }
  const countBlock = () => { if (++blocks > MAX_BLOCKS) throw new Error('limit'); };
  const textNode = (text: string, marks: { type: string; attrs?: Record<string, string> }[] = []): JSONContent | null => {
    chars += text.length; if (chars > MAX_CHARS) throw new Error('limit');
    if (!text) return null;
    return { type: 'text', text, ...(marks.length ? { marks } : {}) };
  };
  const paragraph = (element: Element, splitPages = false): JSONContent => {
    countBlock();
    const properties = children(element, 'pPr'), pPr = properties[0], style = pPr && children(pPr, 'pStyle')[0], styleName = style ? attr(style, 'val') : '';
    const match = /^Heading([123])$/i.exec(styleName ?? '');
    const formatting = docxParagraphFormatting(properties);
    if (formatting.incomplete) warnings.add('جهت یا تراز بعضی بندها مبهم یا پشتیبانی‌نشده است؛ مقدار ویرایشگر ممکن است با Word تفاوت کند.');
    if (formatting.spacingIncomplete) warnings.add('فاصله بعضی بندها پشتیبانی‌نشده یا مبهم است و ممکن است با Word تفاوت کند.');
    if (formatting.attrs.demoSpaceBefore || formatting.attrs.demoSpaceAfter || formatting.attrs.demoLineHeight) warnings.add('فاصله بند و خطوط در ورود Word تقریبی است و ممکن است متفاوت نمایش داده شود.');
    const content: JSONContent[] = [];
    const visit = (parent: Element, linkTarget?: string) => {
      for (const child of children(parent)) {
        if (child.localName === 'bookmarkStart' && acceptedBookmarks.has(child)) {
          bookmarkCount++; if (bookmarkCount > MAX_BLOCKS) throw new Error('limit');
          content.push({ type: 'demoBookmark', attrs: { name: acceptedBookmarks.get(child), bookmarkId: null } });
        } else if (child.localName === 'r') {
          const allProps = children(child, 'rPr');
          if (allProps.some(p => children(p, 'vanish').some(enabled) || children(p, 'webHidden').some(enabled))) continue;
          const marks: { type: string; attrs?: Record<string, string> }[] = [];
          const flags = (name: string): boolean | null | 'invalid' => {
            const items = allProps.flatMap(p => children(p, name)); if (!items.length) return null;
            if (allProps.length !== 1 || items.length !== 1 || items[0].children.length || Array.from(items[0].attributes).some(a => a.namespaceURI === W && a.localName !== 'val')) return 'invalid';
            const raw = attr(items[0], 'val'), value = raw === null ? 'true' : raw.toLowerCase();
            if (['1', 'true', 'on'].includes(value)) return true;
            if (['0', 'false', 'off'].includes(value)) return false;
            return 'invalid';
          };
          for (const [plain, complex, type] of [['b', 'bCs', 'bold'], ['i', 'iCs', 'italic']] as const) {
            const a = flags(plain), b = flags(complex);
            if (a === true || b === true) marks.push({ type });
            if (a === 'invalid' || b === 'invalid' || ((a === true || b === true) && a !== b)) warnings.add('قالب ضخیم یا مورب بعضی متن‌ها بین خط فارسی و لاتین متفاوت، ناقص یا نامعتبر است؛ نمایش به‌صورت یکسان و تقریبی انجام می‌شود.');
          }
          const underline = allProps.flatMap(p => children(p, 'u'));
          if (underline.length) {
            const u = underline[0], value = (attr(u, 'val') ?? '').toLowerCase();
            const valid = allProps.length === 1 && underline.length === 1 && !u.children.length;
            const variants = ['single', 'double', 'words', 'dotted', 'dottedheavy', 'dash', 'dashedheavy', 'dashlong', 'dashlongheavy', 'dotdash', 'dashdotheavy', 'dotdotdash', 'dashdotdotheavy', 'wave', 'wavyheavy', 'wavydouble', 'thick'];
            if (valid && variants.includes(value)) marks.push({ type: 'underline' });
            const extra = Array.from(u.attributes).some(a => a.namespaceURI === W && a.localName !== 'val' && !(a.localName === 'color' && a.value === 'auto'));
            if (!valid || (!variants.includes(value) && value !== 'none') || (value !== 'single' && value !== 'none') || extra) warnings.add('نوع یا رنگ زیرخط بعضی متن‌ها نامعتبر یا پیچیده است؛ زیرخط ممکن است ساده شود یا منتقل نشود.');
          }
          const strike = flags('strike'); if (strike === true) marks.push({ type: 'strike' });
          if (strike === 'invalid' || allProps.some(p => children(p, 'dstrike').some(enabled))) warnings.add('نوع خط‌خوردگی بعضی متن‌ها نامعتبر یا پیچیده است و ممکن است حفظ نشود.');
          if (linkTarget) marks.push({ type: 'demoBookmarkLink', attrs: { targetId: linkTarget } });
          const vertical = allProps.flatMap(p => children(p, 'vertAlign'));
          const position = allProps.flatMap(p => children(p, 'position'));
          if (vertical.length || position.length) {
            const value = vertical.length === 1 ? attr(vertical[0], 'val') : null;
            if (allProps.length === 1 && vertical.length === 1 && position.length === 0 && (value === 'superscript' || value === 'subscript' || value === 'baseline')) {
              if (value !== 'baseline') marks.push({ type: value });
            } else warnings.add('بالانویس یا پایین‌نویس بعضی متن‌ها نامعتبر، مبهم یا مبتنی بر جابه‌جایی است و منتقل نشد.');
          }
          const highlights = allProps.flatMap(p => children(p, 'highlight'));
          if (highlights.length) {
            const value = highlights.length === 1 ? attr(highlights[0], 'val') : null;
            const color = value === null ? undefined : wordHighlightToCss(value);
            if (allProps.length === 1 && highlights.length === 1 && color) marks.push({ type: 'highlight', attrs: { color } });
            else if (!(allProps.length === 1 && highlights.length === 1 && value === 'none')) warnings.add('رنگ برجسته‌سازی بعضی متن‌ها نامعتبر یا پشتیبانی‌نشده است و منتقل نشد.');
          }
          const shading = allProps.flatMap(p => children(p, 'shd'));
          if (shading.length) {
            const shd = shading[0], fill = attr(shd, 'fill'), pattern = attr(shd, 'val'), ink = attr(shd, 'color');
            const css = fill === null ? '' : `#${fill.toLowerCase()}`;
            const extra = Array.from(shd.attributes).some(attribute => attribute.namespaceURI === W && !['val', 'fill', 'color'].includes(attribute.localName));
            if (allProps.length === 1 && shading.length === 1 && !highlights.length && pattern === 'clear' && (ink === null || ink === 'auto') && !extra && isDemoPastelHighlight(css)) {
              marks.push({ type: 'highlight', attrs: { color: css } });
              warnings.add('سایه متن Word به برجسته‌سازی ملایم تبدیل شد و ممکن است متفاوت نمایش داده شود.');
            } else warnings.add('سایه بعضی متن‌های Word پیچیده یا پشتیبانی‌نشده است و حفظ نمی‌شود.');
          }
          const styleAttrs: Record<string, string> = {};
          const colors = allProps.flatMap(p => children(p, 'color'));
          if (colors.length) {
            const color = colors[0], value = attr(color, 'val');
            if (allProps.length === 1 && colors.length === 1 && value && /^[0-9a-f]{6}$/i.test(value) && !['themeColor', 'themeTint', 'themeShade'].some(key => color.hasAttributeNS(W, key))) styleAttrs.color = `#${value.toLowerCase()}`;
            else warnings.add('رنگ خودکار، وابسته به قالب یا نامعتبر بعضی متن‌ها منتقل نشد؛ رنگ متن را بررسی کنید.');
          }
          const sizes = allProps.flatMap(p => children(p, 'sz')), complexSizes = allProps.flatMap(p => children(p, 'szCs'));
          if (sizes.length || complexSizes.length) {
            const normal = sizes.length === 1 ? attr(sizes[0], 'val') : null, complex = complexSizes.length === 1 ? attr(complexSizes[0], 'val') : null;
            if (allProps.length === 1 && normal !== null && complex !== null && /^\d{1,3}$/.test(normal) && /^\d{1,3}$/.test(complex) && Number(normal) === Number(complex) && Number(normal) >= 12 && Number(normal) <= 144) styleAttrs.fontSize = `${Number(normal) / 2}pt`;
            else warnings.add('اندازه قلم بعضی متن‌ها ناقص، ناسازگار یا خارج از محدوده است و منتقل نشد.');
          }
          const fonts = allProps.flatMap(p => children(p, 'rFonts'));
          if (fonts.length) {
            const font = fonts[0], values = ['ascii', 'hAnsi', 'cs', 'eastAsia'].map(key => attr(font, key));
            const supported = ['B Mitra', 'Vazirmatn', 'Tahoma', 'Arial', 'Georgia'];
            const name = values[0] && supported.find(item => item.toLowerCase() === values[0]!.toLowerCase());
            const theme = Array.from(font.attributes).some(attribute => attribute.namespaceURI === W && /theme/i.test(attribute.localName));
            if (allProps.length === 1 && fonts.length === 1 && name && !theme && values.every(value => value !== null && value.toLowerCase() === name.toLowerCase())) {
              styleAttrs.fontFamily = name;
              warnings.add('نام قلم وارد شده است، اما نصب‌بودن آن بررسی نشده؛ در نبود قلم، نمایش و خروجی ممکن است با Word تفاوت کند.');
            } else warnings.add('نام قلم بعضی متن‌ها وابسته به قالب، ناسازگار یا پشتیبانی‌نشده است و منتقل نشد.');
          }
          if (Object.keys(styleAttrs).length) marks.push({ type: 'textStyle', attrs: styleAttrs });
          for (const run of children(child)) {
            if (run.localName === 't') { const node = textNode(run.textContent ?? '', marks); if (node) content.push(node); }
            else if (run.localName === 'tab') { const node = textNode('\t', marks); if (node) content.push(node); }
            else if (run.localName === 'noBreakHyphen' || run.localName === 'softHyphen') { const node = textNode(run.localName === 'noBreakHyphen' ? '\u2011' : '\u00ad', marks); if (node) content.push(node); }
            else if (run.localName === 'br' || run.localName === 'cr') {
              const page = run.localName === 'br' && attr(run, 'type') === 'page';
              const simple = !run.children.length && Array.from(run.attributes).every(a => a.namespaceURI === W && a.localName === 'type');
              if (page && splitPages && parent === element && simple) content.push({ type: '__wordPageBreak' });
              else { if (page) warnings.add('شکست صفحهٔ Word به شکست خط تبدیل شد.'); content.push({ type: 'hardBreak' }); }
            }
          }
        } else if (child.localName === 'hyperlink') {
          const target = attr(child, 'anchor'), parts = Array.from(child.children);
          const safeAttrs = Array.from(child.attributes).every(a => a.namespaceURI === W && ['anchor', 'history', 'tooltip'].includes(a.localName));
          const simple = parent === element && !!target && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(target) && safeAttrs && parts.length > 0 && parts.every(run => run.namespaceURI === W && run.localName === 'r' && Array.from(run.children).every(item => item.namespaceURI === W && ['rPr', 't', 'tab'].includes(item.localName))) && (child.textContent?.length ?? 0) > 0 && (child.textContent?.length ?? 0) <= 500;
          visit(child, simple ? target : undefined);
        } else if (['sdt', 'sdtContent', 'smartTag', 'ins', 'moveTo', 'fldSimple'].includes(child.localName)) visit(child);
      }
    };
    visit(element);
    const attrs = { ...formatting.attrs, ...(match ? { level: Number(match[1]) } : {}) };
    return { type: match ? 'heading' : 'paragraph', ...(Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) };
  };
  const pageBreakBefore = (element: Element): 'absent' | 'on' | 'off' | 'invalid' => {
    const properties = children(element, 'pPr'), flags = properties.flatMap(p => children(p, 'pageBreakBefore'));
    if (!flags.length) return 'absent';
    if (properties.length !== 1 || flags.length !== 1 || flags[0].children.length || Array.from(flags[0].attributes).some(a => a.namespaceURI === W && a.localName !== 'val')) return 'invalid';
    const raw = attr(flags[0], 'val'), value = raw === null ? 'true' : raw.toLowerCase();
    if (['true', '1', 'on'].includes(value)) return 'on';
    if (['false', '0', 'off'].includes(value)) return 'off';
    return 'invalid';
  };
  const pageBeforeWarning = 'تنظیم شروع از صفحهٔ بعد در بعضی بندها نامعتبر یا در ساختاری پشتیبانی‌نشده است و منتقل نشد.';
  // Recognize only the exact separator produced by this editor, not arbitrary bordered paragraphs.
  const exportedHorizontalRule = (element: Element): boolean => {
    const parts = Array.from(element.children);
    if (parts.length !== 1 || parts[0].namespaceURI !== W || parts[0].localName !== 'pPr') return false;
    const properties = parts[0], props = Array.from(properties.children);
    if (props.length !== 3 || props.some(p => p.namespaceURI !== W || !['pBdr', 'bidi', 'spacing'].includes(p.localName))) return false;
    const border = children(properties, 'pBdr'), bidi = children(properties, 'bidi'), spacing = children(properties, 'spacing');
    const attributes = (el: Element, allowed: string[]) => Array.from(el.attributes).every(a => a.namespaceURI === W && allowed.includes(a.localName));
    if (border.length !== 1 || bidi.length !== 1 || spacing.length !== 1 || border[0].attributes.length || bidi[0].attributes.length || bidi[0].children.length || spacing[0].children.length || !attributes(spacing[0], ['before', 'after']) || attr(spacing[0], 'before') !== '80' || attr(spacing[0], 'after') !== '80') return false;
    const edges = Array.from(border[0].children);
    return edges.length === 2 && children(border[0], 'bottom').length === 1 && children(border[0], 'between').length === 1 && edges.every(edge => edge.namespaceURI === W && ['bottom', 'between'].includes(edge.localName) && !edge.children.length && attributes(edge, ['val', 'color', 'sz']) && attr(edge, 'val') === 'single' && attr(edge, 'color')?.toLowerCase() === '94a3b8' && attr(edge, 'sz') === '6');
  };
  const wordParagraph = (element: Element, allowImage: boolean, handledPageBefore = false, allowRule = true, splitPages = false): JSONContent => {
    if (allowRule && exportedHorizontalRule(element)) {
      countBlock(); ruleCount++; warnings.add('خط افقی ساده وارد شد؛ ظاهر و فاصلهٔ آن ممکن است با Word تفاوت کند.'); return { type: 'horizontalRule' };
    }
    if (children(element, 'pPr').some(p => children(p, 'pBdr').length)) warnings.add('حاشیهٔ بعضی بندهای Word به خط افقی تبدیل نشد و حفظ نمی‌شود.');
    const before = pageBreakBefore(element);
    if (!handledPageBefore && (before === 'on' || before === 'invalid')) warnings.add(pageBeforeWarning);
    const hasImage = ['drawing', 'pict', 'object'].some(name => element.getElementsByTagNameNS(W, name).length > 0);
    if (hasImage) {
      const candidate = allowImage && imageCount < DEMO_IMAGE_MAX_COUNT ? imageReader.imageForParagraph(element) : null;
      if (candidate) {
        imageCount++; countBlock();
        warnings.add('تصاویر داخلی ساده PNG و JPEG در بند مستقل یا خانهٔ جدول به صورت بلوک وارد می‌شوند؛ اندازه، جهت، جای‌گذاری و ظاهر ممکن است تغییر کند. فراداده فایل تصویر، از جمله اطلاعات احتمالی مکان، باقی می‌ماند.');
        if (candidate.noAlt) warnings.add('برخی تصاویر توضیح دسترس‌پذیری نداشتند؛ توضیح پیش‌فرض را بازبینی و ویرایش کنید.');
        if (candidate.resized) warnings.add('عرض برخی تصاویر برای محدودهٔ ۴۰ تا ۴۸۰ پیکسل تنظیم شد.');
        return candidate.node;
      }
      warnings.add('برخی تصاویر Word منتقل نشدند: تصویر بیرونی، شناور، برش‌خورده، چرخیده، متحرک، درون متن یا فهرست، نامعتبر، فرمت پشتیبانی‌نشده یا بیش از سقف سه تصویر و منابع مجاز ورود است.');
    }
    return paragraph(element, splitPages);
  };
  // Only a standalone body paragraph with one explicit page break and no other content.
  // Do not infer from pagination hints or lift breaks out of text, lists or tables.
  const standalonePageBreak = (p: Element): boolean => {
    const parts = Array.from(p.children);
    if (parts.some(el => el.namespaceURI !== W || !['pPr', 'r'].includes(el.localName))) return false;
    const properties = children(p, 'pPr'), runs = children(p, 'r');
    if (properties.length > 1 || (properties[0] && properties[0].children.length) || runs.length !== 1) return false;
    const items = Array.from(runs[0].children);
    if (items.some(el => el.namespaceURI !== W || !['rPr', 'br'].includes(el.localName))) return false;
    const runProperties = children(runs[0], 'rPr'), breaks = children(runs[0], 'br');
    if (runProperties.length > 1 || (runProperties[0] && runProperties[0].children.length) || breaks.length !== 1) return false;
    return attr(breaks[0], 'type') === 'page' && Array.from(breaks[0].attributes).every(a => a.namespaceURI === W && a.localName === 'type');
  };
  const cellBackground = (cell: Element): string | null => {
    const properties = children(cell, 'tcPr'), shading = properties.flatMap(p => children(p, 'shd'));
    if (!shading.length) return null;
    const shade = shading[0], fill = attr(shade, 'fill'), value = attr(shade, 'val'), ink = attr(shade, 'color');
    const simple = properties.length === 1 && shading.length === 1 && !shade.children.length && value === 'clear' && (ink === null || ink === 'auto') && Array.from(shade.attributes).every(a => a.namespaceURI === W && ['val', 'fill', 'color'].includes(a.localName));
    const match = simple && typeof fill === 'string' && /^[0-9a-f]{6}$/i.test(fill) ? Object.entries(DEMO_CELL_BACKGROUNDS).find(([, color]) => color.slice(1) === fill.toLowerCase()) : undefined;
    if (!match) { warnings.add('رنگ پس‌زمینهٔ بعضی خانه‌های Word پیچیده، وابسته به قالب یا خارج از رنگ‌های پشتیبانی‌شده است و حفظ نمی‌شود.'); return null; }
    warnings.add('رنگ سادهٔ خانه‌های جدول وارد شد؛ ظاهر آن ممکن است در ویرایشگر یا Word تفاوت کند.');
    return match[0];
  };
  const cellVerticalAlign = (cell: Element): 'top' | 'middle' | 'bottom' | null => {
    const properties = children(cell, 'tcPr'), vertical = properties.flatMap(p => children(p, 'vAlign'));
    if (!vertical.length) return null;
    const element = vertical[0], value = attr(element, 'val');
    if (properties.length === 1 && vertical.length === 1 && !element.children.length && Array.from(element.attributes).every(a => a.namespaceURI === W && a.localName === 'val')) {
      if (value === 'top' || value === 'bottom') return value;
      if (value === 'center') return 'middle';
    }
    warnings.add('تراز عمودی بعضی خانه‌های Word نامعتبر یا پشتیبانی‌نشده است و حفظ نمی‌شود.'); return null;
  };
  const horizontalSpan = (cell: Element): number | null => {
    const properties = children(cell, 'tcPr');
    if (properties.length > 1 || properties.some(p => children(p, 'hMerge').length)) return null;
    const spans = properties.flatMap(p => children(p, 'gridSpan'));
    if (!spans.length) return 1;
    if (spans.length !== 1 || spans[0].children.length || !Array.from(spans[0].attributes).every(a => a.namespaceURI === W && a.localName === 'val')) return null;
    const raw = attr(spans[0], 'val'); if (!raw || !/^\d{1,2}$/.test(raw)) return null;
    const n = Number(raw); return n >= 1 && n <= 25 ? n : null;
  };
  // A vertical merge is representable only when each continuation is an empty,
  // matching rectangular cell with no independent style or other document content.
  const verticalMergePlan = (rows: Element[], cells: Element[][], spans: (number | null)[][]): { heights: number[][]; skip: boolean[][]; hasMerge: boolean } | null => {
    const heights = cells.map(row => row.map(() => 1)), skip = cells.map(row => row.map(() => false));
    const anyMerge = cells.some(row => row.some(cell => children(cell, 'tcPr').some(p => children(p, 'vMerge').length)));
    if (!anyMerge) return { heights, skip, hasMerge: false };
    if (rows.some(row => children(row, 'trPr').some(p => children(p, 'tblHeader').some(flag => !['0', 'false', 'off'].includes((attr(flag, 'val') ?? '').toLowerCase()))))) return null;
    type Origin = { row: number; cell: number; width: string | null; props: Element; span: number };
    let open = new Map<number, Origin>(); const origins: Origin[] = [];
    for (let row = 0; row < cells.length; row++) {
      const nextOpen = new Map<number, Origin>(); let column = 0;
      for (let col = 0; col < cells[row].length; col++) {
        const span = spans[row][col]; if (span === null) return null;
        const start = column; column += span;
        const cell = cells[row][col], props = children(cell, 'tcPr'), merges = props.flatMap(p => children(p, 'vMerge'));
        if (!merges.length) continue;
        const merge = merges[0], raw = attr(merge, 'val'), kind = raw === null ? 'continue' : raw;
        if (props.length !== 1 || merges.length !== 1 || merge.children.length || !Array.from(merge.attributes).every(a => a.namespaceURI === W && a.localName === 'val') || !['restart', 'continue'].includes(kind)) return null;
        const widths = children(props[0], 'tcW');
        if (widths.length > 1) return null;
        const width = widths.length ? `${attr(widths[0], 'type')}:${attr(widths[0], 'w')}` : null;
        if (kind === 'restart') { const origin = { row, cell: col, width, props: props[0], span }; origins.push(origin); nextOpen.set(start, origin); continue; }
        const origin = open.get(start); if (!origin || origin.span !== span || (width !== null && width !== origin.width)) return null;
        const parts = Array.from(cell.children), ps = children(cell, 'p');
        if (parts.some(p => p.namespaceURI !== W || !['tcPr', 'p'].includes(p.localName)) || ps.length !== 1 || ps[0].attributes.length) return null;
        const pParts = Array.from(ps[0].children);
        if (pParts.length && !(pParts.length === 1 && pParts[0].namespaceURI === W && pParts[0].localName === 'pPr' && !pParts[0].attributes.length && Array.from(pParts[0].children).every(p => p.namespaceURI === W && p.localName === 'bidi' && !p.children.length && !p.attributes.length))) return null;
        const allowed = ['vMerge', 'tcW', 'gridSpan', 'shd', 'tcBorders', 'vAlign'];
        if (Array.from(props[0].children).some(p => p.namespaceURI !== W || !allowed.includes(p.localName))) return null;
        if (widths.some(w => w.children.length || !Array.from(w.attributes).every(a => a.namespaceURI === W && ['type', 'w'].includes(a.localName)))) return null;
        // Do not silently discard distinct continuation formatting.
        const signature = (element: Element): string => JSON.stringify([element.namespaceURI, element.localName, Array.from(element.attributes).map(a => [a.namespaceURI, a.localName, a.value]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), Array.from(element.children).map(signature)]);
        for (const key of ['shd', 'tcBorders', 'vAlign']) {
          const current = children(props[0], key), previous = children(origin.props, key);
          if (current.length && (current.length !== 1 || previous.length !== 1 || signature(current[0]) !== signature(previous[0]))) return null;
        }
        skip[row][col] = true; heights[origin.row][origin.cell]++; nextOpen.set(start, origin);
      }
      open = nextOpen;
    }
    if (origins.some(origin => heights[origin.row][origin.cell] < 2)) return null;
    return { heights, skip, hasMerge: true };
  };
  // Only an unambiguous fixed DXA grid with matching total and per-cell widths.
  // Word twips map approximately to CSS px at 96 dpi (15 twips per pixel).
  const fixedColumnWidths = (table: Element, cells: Element[][]): number[] | null => {
    const properties = children(table, 'tblPr'), layouts = properties.flatMap(p => children(p, 'tblLayout'));
    if (!layouts.length) return null;
    const reject = () => { warnings.add('عرض بعضی ستون‌های Word خودکار، ناسازگار یا خارج از محدودهٔ پشتیبانی‌شده است و حفظ نمی‌شود.'); return null; };
    const simpleAttrs = (element: Element, keys: string[]) => !element.children.length && Array.from(element.attributes).every(a => a.namespaceURI === W && keys.includes(a.localName));
    if (properties.length !== 1 || layouts.length !== 1 || attr(layouts[0], 'type') !== 'fixed' || !simpleAttrs(layouts[0], ['type'])) return reject();
    const grids = children(table, 'tblGrid'), totals = children(properties[0], 'tblW');
    if (grids.length !== 1 || totals.length !== 1 || attr(totals[0], 'type') !== 'dxa' || !simpleAttrs(totals[0], ['type', 'w'])) return reject();
    const cols = children(grids[0], 'gridCol');
    const read = (value: string | null) => value !== null && /^\d{1,6}$/.test(value) ? Number(value) : NaN;
    const twips = cols.map(col => read(attr(col, 'w')));
    if (cols.length !== grids[0].children.length || cols.some(col => !simpleAttrs(col, ['w'])) || cols.length !== cells[0].reduce((sum, cell) => sum + (horizontalSpan(cell) ?? 0), 0) || twips.some(n => !Number.isInteger(n) || n % 15 !== 0 || n < 1200 || n > 15000) || read(attr(totals[0], 'w')) !== twips.reduce((a, b) => a + b, 0)) return reject();
    for (const row of cells) {
      let column = 0;
      for (const cell of row) {
        const span = horizontalSpan(cell); if (span === null) return reject();
        const props = children(cell, 'tcPr'), widths = props.flatMap(p => children(p, 'tcW'));
        const expected = twips.slice(column, column + span).reduce((sum, n) => sum + n, 0);
        if (props.length !== 1 || widths.length !== 1 || attr(widths[0], 'type') !== 'dxa' || !simpleAttrs(widths[0], ['type', 'w']) || read(attr(widths[0], 'w')) !== expected) return reject();
        column += span;
      }
      if (column !== twips.length) return reject();
    }
    warnings.add('عرض ثابت ستون‌ها از Word به پیکسل تبدیل شد؛ اندازه و صفحه‌بندی در برنامه‌های مختلف ممکن است متفاوت باشد.');
    return twips.map(n => n / 15);
  };
  const minimumRowHeight = (row: Element): number | null => {
    const properties = children(row, 'trPr'), heights = properties.flatMap(p => children(p, 'trHeight'));
    if (!heights.length) return null;
    const element = heights[0], raw = attr(element, 'val'), rule = attr(element, 'hRule');
    const value = raw !== null && /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
    const simple = properties.length === 1 && heights.length === 1 && !element.children.length && Array.from(element.attributes).every(a => a.namespaceURI === W && ['val', 'hRule'].includes(a.localName));
    if (simple && rule === 'atLeast' && Number.isInteger(value) && value % 15 === 0 && value >= 360 && value <= 15000) {
      warnings.add('حداقل ارتفاع ردیف Word به پیکسل تبدیل شد؛ ارتفاع واقعی ممکن است با محتوا یا صفحه‌بندی تغییر کند.'); return value / 15;
    }
    warnings.add('ارتفاع بعضی ردیف‌های Word دقیق، خودکار، نامعتبر یا خارج از محدوده است و حفظ نمی‌شود.'); return null;
  };
  // Only four explicit physical edges with a uniform supported visible style.
  const cellBorders = (cell: Element): Record<string, string> => {
    const properties = children(cell, 'tcPr'), borders = properties.flatMap(p => children(p, 'tcBorders'));
    if (!borders.length) return {};
    const reject = () => { warnings.add('خطوط بعضی خانه‌های Word پیچیده یا ناسازگار است و حفظ نمی‌شود.'); return {}; };
    if (properties.length !== 1 || borders.length !== 1 || borders[0].attributes.length) return reject();
    const sides = ['top', 'right', 'bottom', 'left'], edges = Array.from(borders[0].children);
    if (edges.length !== 4 || sides.some(side => children(borders[0], side).length !== 1) || edges.some(edge => edge.namespaceURI !== W || !sides.includes(edge.localName))) return reject();
    const sizes: Record<string, string> = { '6': 'thin', '12': 'medium', '18': 'thick' }, styles: Record<string, string> = { single: 'solid', dashed: 'dashed', dotted: 'dotted' };
    const bits: string[] = []; let visible: { width: string; color: string; style: string } | null = null;
    for (const side of sides) {
      const edge = children(borders[0], side)[0], value = attr(edge, 'val');
      if (edge.children.length || !Array.from(edge.attributes).every(a => a.namespaceURI === W && ['val', 'color', 'sz'].includes(a.localName))) return reject();
      if (value === 'nil' && edge.attributes.length === 1) { bits.push('0'); continue; }
      const size = attr(edge, 'sz'), rawColor = attr(edge, 'color');
      const width = size && Object.prototype.hasOwnProperty.call(sizes, size) ? sizes[size] : undefined;
      const style = value && Object.prototype.hasOwnProperty.call(styles, value) ? styles[value] : undefined;
      const color = rawColor && Object.entries(DEMO_CELL_BORDER_COLORS).find(([, hex]) => hex.slice(1) === rawColor.toLowerCase())?.[0];
      if (!width || !style || !color) return reject();
      if (visible && (visible.width !== width || visible.style !== style || visible.color !== color)) return reject();
      visible = { width, style, color }; bits.push('1');
    }
    warnings.add('خطوط سادهٔ خانه‌های جدول وارد شد؛ نمایش خط مشترک در Word و ویرایشگر ممکن است متفاوت باشد.');
    return { demoCellEdges: bits.join(''), ...(visible ? { demoCellBorder: visible.width, demoCellBorderColor: visible.color, demoCellBorderStyle: visible.style } : {}) };
  };
  const firstHeaderRow = (row: Element, index: number): boolean => {
    const properties = children(row, 'trPr'), flags = properties.flatMap(p => children(p, 'tblHeader'));
    if (!flags.length) return false;
    const flag = flags[0], raw = attr(flag, 'val'), value = raw === null ? 'true' : raw.toLowerCase();
    const simple = properties.length === 1 && flags.length === 1 && !flag.children.length && Array.from(flag.attributes).every(a => a.namespaceURI === W && a.localName === 'val');
    if (simple && ['false', '0', 'off'].includes(value)) return false;
    if (simple && index === 0 && ['true', '1', 'on'].includes(value)) {
      warnings.add('ردیف تکرارشوندهٔ اول Word به سرستون جدول تبدیل شد؛ ظاهر و تکرار آن در صفحه‌بندی ممکن است متفاوت باشد.'); return true;
    }
    warnings.add('سرستون بعضی ردیف‌های Word پیچیده، نامعتبر یا خارج از ردیف اول است و حفظ نمی‌شود.'); return false;
  };
  const output: JSONContent[] = [];
  const fallbackTable = (table: Element) => {
    warnings.add('جدول پیچیده به بندهای متنی تبدیل شد؛ ساختار و ادغام خانه‌ها حفظ نمی‌شود.');
    for (const row of children(table, 'tr')) for (const cell of children(row, 'tc')) {
      const paragraphs = Array.from(cell.getElementsByTagNameNS(W, 'p'));
      if (!paragraphs.length) { countBlock(); output.push({ type: 'paragraph' }); }
      else for (const p of paragraphs) output.push(wordParagraph(p, false, false, false));
    }
  };
  const nextNumber = new Map<string, number>();
  let activeList: { id: string; node: JSONContent } | null = null;
  for (const block of children(body)) {
    if (block.localName === 'p') {
      if (standalonePageBreak(block)) {
        countBlock(); pageBreakCount++; activeList = null; output.push({ type: 'demoPageBreak' });
        warnings.add('شکست صفحهٔ مستقل وارد شد؛ پیش‌نمایش شماتیک صفحه‌بندی واقعی ندارد.'); continue;
      }
      const info = paragraphListInfo(block), definition = info.id ? numbering.get(info.id) : undefined;
      const value = info.id && definition ? nextNumber.get(info.id) ?? definition.start : 0;
      const canGroup = info.present && info.id !== null && info.id !== '0' && info.level === '0' && !forbidden.has(info.id) && !!definition && value <= 2147483647;
      const before = pageBreakBefore(block);
      const hasObjects = ['drawing', 'pict', 'object'].some(name => block.getElementsByTagNameNS(W, name).length > 0);
      if (before === 'on' && (!info.present || info.id === '0') && !hasObjects) {
        countBlock(); pageBreakCount++; activeList = null; output.push({ type: 'demoPageBreak' });
        warnings.add('شروع بند از صفحهٔ بعد به شکست صفحهٔ جدا تبدیل شد؛ این شکست دیگر به بند وابسته نیست و پیش‌نمایش صفحه‌بندی واقعی ندارد.');
      } else if (before === 'on' || before === 'invalid') warnings.add(pageBeforeWarning);
      const simpleBody = (!info.present || info.id === '0') && !hasObjects;
      const entry = wordParagraph(block, !info.present || info.id === '0', true, !info.present || info.id === '0', simpleBody);
      if (entry.content?.some(node => node.type === '__wordPageBreak')) {
        activeList = null; let part: JSONContent[] = [], emitted = 0;
        const flush = () => { if (part.length) { if (emitted++) countBlock(); output.push({ ...entry, content: part }); part = []; } };
        for (const node of entry.content) {
          if (node.type === '__wordPageBreak') { flush(); countBlock(); pageBreakCount++; output.push({ type: 'demoPageBreak' }); }
          else part.push(node);
        }
        flush();
        warnings.add('بند دارای شکست صفحه به چند بند و شکست مستقل تبدیل شد؛ قالب بند و فاصله‌ها ممکن است تغییر کند و پیش‌نمایش صفحه‌بندی واقعی ندارد.');
        continue;
      }
      if (!canGroup || !definition || !info.id || entry.type !== 'paragraph') {
        if (info.present && info.id !== '0') warnings.add(listWarning);
        activeList = null; output.push(entry); continue;
      }
      if (!activeList || activeList.id !== info.id) {
        countBlock();
        const node: JSONContent = { type: definition.kind, attrs: { demoListStyle: definition.style, ...(definition.kind === 'orderedList' ? { start: value } : {}) }, content: [] };
        output.push(node); activeList = { id: info.id, node };
      }
      activeList.node.content!.push({ type: 'listItem', content: [entry] });
      if (definition.kind === 'orderedList') nextNumber.set(info.id, value + 1);
      continue;
    }
    activeList = null;
    if (block.localName === 'tbl') {
      const rows = children(block, 'tr'), cells = rows.map(row => children(row, 'tc'));
      const grid = children(block, 'tblGrid')[0], columns = grid ? children(grid, 'gridCol').length : 0;
      const omittedGridCells = rows.some(row => { const props = children(row, 'trPr')[0]; return !!props && ['gridBefore', 'gridAfter'].some(key => children(props, key).some(item => (attr(item, 'val') ?? '') !== '0')); });
      const spans = cells.map(row => row.map(horizontalSpan));
      const columnCounts = spans.map(row => row.reduce<number>((sum, span) => sum + (span ?? 0), 0));
      const simple = !omittedGridCells && rows.length > 0 && rows.length <= 25 && columnCounts[0] > 0 && columnCounts[0] <= 25 && (!columns || columns === columnCounts[0]) && cells.every((row, index) => row.length > 0 && columnCounts[index] === columnCounts[0] && spans[index].every(span => span !== null) && row.every(cell => !cell.getElementsByTagNameNS(W, 'tbl').length && children(cell, 'p').length > 0));
      if (!simple) { fallbackTable(block); continue; }
      const mergePlan = verticalMergePlan(rows, cells, spans);
      if (!mergePlan) { fallbackTable(block); continue; }
      if (mergePlan.hasMerge) warnings.add('ادغام عمودی سادهٔ خانه‌های جدول وارد شد؛ ظاهر و مرز خانه‌ها ممکن است با Word متفاوت باشد.');
      const widths = fixedColumnWidths(block, cells);
      if (spans.some(row => row.some(span => (span ?? 0) > 1))) warnings.add('ادغام افقی سادهٔ خانه‌های جدول وارد شد؛ عرض و خطوط مشترک ممکن است در Word و ویرایشگر متفاوت باشد.');
      countBlock();
      output.push({ type: 'table', content: cells.map((row, rowIndex) => {
        const height = minimumRowHeight(rows[rowIndex]), header = firstHeaderRow(rows[rowIndex], rowIndex); let column = 0;
        return { type: 'tableRow', ...(height !== null ? { attrs: { demoRowHeight: height } } : {}), content: row.flatMap((cell, index) => {
        if (mergePlan.skip[rowIndex][index]) { column += spans[rowIndex][index]!; return []; }
        const content = children(cell, 'p').map(p => wordParagraph(p, true));
        if (['image', 'horizontalRule'].includes(content[content.length - 1]?.type ?? '')) { countBlock(); content.push({ type: 'paragraph' }); }
        const background = cellBackground(cell), vertical = cellVerticalAlign(cell);
        const span = spans[rowIndex][index]!, start = column; column += span;
        const attrs = { ...cellBorders(cell), ...(span > 1 ? { colspan: span } : {}), ...(mergePlan.heights[rowIndex][index] > 1 ? { rowspan: mergePlan.heights[rowIndex][index] } : {}), ...(background ? { demoCellBackground: background } : {}), ...(vertical ? { demoCellVerticalAlign: vertical } : {}), ...(widths ? { colwidth: widths.slice(start, column) } : {}) };
        return [{ type: header ? 'tableHeader' : 'tableCell', ...(Object.keys(attrs).length ? { attrs } : {}), content }];
      }) }; }) });
    }
  }
  // Link candidates use temporary Word names. Remove links to targets not actually retained
  // (e.g. unsupported image paragraphs), never resolve them against the destination document.
  const importedNames = new Set<string>();
  const collect = (nodes: JSONContent[]) => { for (const node of nodes) { if (node.type === 'demoBookmark' && typeof node.attrs?.name === 'string') importedNames.add(node.attrs.name.toLowerCase()); if (node.content) collect(node.content); } };
  collect(output);
  const filterLinks = (nodes: JSONContent[]) => { for (const node of nodes) { if (node.marks) node.marks = node.marks.filter(mark => mark.type !== 'demoBookmarkLink' || (typeof mark.attrs?.targetId === 'string' && importedNames.has(mark.attrs.targetId.toLowerCase()))); if (node.content) filterLinks(node.content); } };
  filterLinks(output);
  if (!output.length || (!chars && !imageCount && !pageBreakCount && !ruleCount && !bookmarkCount)) throw new Error('empty');
  if (['image', 'demoPageBreak', 'horizontalRule'].includes(output[output.length - 1]?.type ?? '')) { countBlock(); output.push({ type: 'paragraph' }); }
  return { content: output, warnings: [...warnings] };
}
