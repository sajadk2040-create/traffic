import { Inflate } from 'fflate';
import { crc32 } from '../utils/crc32';

export const DEMO_XLSX_MAX_BYTES = 2 * 1024 * 1024;
const XML_MAX = 2 * 1024 * 1024, TOTAL_MAX = 8 * 1024 * 1024, MAX_SHEETS = 8, MAX_ROWS = 50, MAX_COLS = 12;
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const MAIN = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
type Part = { size: number; compressed: number; dataStart: number; crc: number; method: number };
export type DemoXlsxSheet = { name: string; rows: string[][]; truncated: boolean; hasFormula: boolean };
export type DemoXlsxPreview = { sheets: DemoXlsxSheet[]; omittedSheets: boolean };
const clean = (value: string, max = 1000) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '�').slice(0, max);
const wanted = (name: string) => ['[Content_Types].xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].includes(name) || /^xl\/worksheets\/sheet[1-9][0-9]{0,5}\.xml$/.test(name);

/** Indexed ZIP parts are decompressed on demand with strict byte/CRC limits; no external relationships are opened. */
function partsReader(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > DEMO_XLSX_MAX_BYTES) throw new Error('size');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length;
  const u16 = (at: number) => { if (at < 0 || at + 2 > n) throw new Error('zip'); return data.getUint16(at, true); };
  const u32 = (at: number) => { if (at < 0 || at + 4 > n) throw new Error('zip'); return data.getUint32(at, true); };
  let end = -1;
  for (let i = n - 22; i >= Math.max(0, n - 65557); i--) if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === n) { end = i; break; }
  if (end < 0 || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) throw new Error('zip');
  const count = u16(end + 10), size = u32(end + 12), start = u32(end + 16);
  if (!count || count > 512 || start + size !== end) throw new Error('zip');
  const index = new Map<string, Part>(); let cursor = start;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) throw new Error('zip');
    const flags = u16(cursor + 8), method = u16(cursor + 10), compressed = u32(cursor + 20), uncompressed = u32(cursor + 24);
    const nameLength = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32), disk = u16(cursor + 34), offset = u32(cursor + 42), next = cursor + 46 + nameLength + extra + comment;
    if (next > end || disk || flags & 1 || compressed === 0xffffffff || uncompressed === 0xffffffff || offset === 0xffffffff || nameLength > 1024) throw new Error('zip');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (wanted(name)) {
      if (index.has(name) || uncompressed > XML_MAX || ![0, 8].includes(method) || u32(offset) !== 0x04034b50 || u16(offset + 6) !== flags || u16(offset + 8) !== method) throw new Error('zip');
      const localName = u16(offset + 26), dataStart = offset + 30 + localName + u16(offset + 28);
      if (dataStart + compressed > start || localName !== nameLength || new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 30, offset + 30 + localName)) !== name) throw new Error('zip');
      index.set(name, { size: uncompressed, compressed, dataStart, method, crc: u32(cursor + 16) });
    }
    cursor = next;
  }
  if (cursor !== end) throw new Error('zip');
  let budget = TOTAL_MAX;
  return (name: string, required = true): Uint8Array | null => {
    const part = index.get(name); if (!part) { if (required) throw new Error('missing'); return null; }
    if (part.size > budget) throw new Error('limit'); budget -= part.size;
    const source = bytes.subarray(part.dataStart, part.dataStart + part.compressed); let output: Uint8Array;
    if (part.method === 0) { if (source.length !== part.size) throw new Error('zip'); output = source.slice(); }
    else {
      let total = 0; const chunks: Uint8Array[] = [];
      const inflate = new Inflate(chunk => { total += chunk.length; if (total > part.size || total > XML_MAX) throw new Error('limit'); chunks.push(chunk); });
      if (!source.length) throw new Error('zip');
      for (let i = 0; i < source.length; i += 256) inflate.push(source.subarray(i, i + 256), i + 256 >= source.length);
      if (total !== part.size) throw new Error('zip');
      output = new Uint8Array(total); let at = 0; for (const chunk of chunks) { output.set(chunk, at); at += chunk.length; }
    }
    if (crc32(output) !== part.crc) throw new Error('zip'); return output;
  };
}
function xml(bytes: Uint8Array): Document {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw new Error('xml');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.doctype || doc.getElementsByTagName('parsererror').length || doc.getElementsByTagName('*').length > 25000) throw new Error('xml');
  return doc;
}
function colIndex(value: string): number { let result = 0; for (const c of value.toUpperCase()) result = result * 26 + c.charCodeAt(0) - 64; return result - 1; }

/** Strict, partial spreadsheet preview: formulas are shown literally and are never evaluated. */
export function previewDemoXlsx(bytes: Uint8Array): DemoXlsxPreview {
  const read = partsReader(bytes), types = xml(read('[Content_Types].xml')!), book = xml(read('xl/workbook.xml')!), rels = xml(read('xl/_rels/workbook.xml.rels')!);
  if (!Array.from(types.getElementsByTagNameNS(CT, 'Override')).some(el => el.getAttribute('PartName') === '/xl/workbook.xml' && el.getAttribute('ContentType') === MAIN) || book.documentElement.namespaceURI !== S || book.documentElement.localName !== 'workbook') throw new Error('type');
  const relationships = new Map<string, string>();
  for (const rel of Array.from(rels.getElementsByTagNameNS(PR, 'Relationship'))) {
    if (rel.getAttribute('TargetMode')?.toLowerCase() === 'external' || !rel.getAttribute('Type')?.endsWith('/worksheet')) continue;
    const id = rel.getAttribute('Id') ?? '', target = rel.getAttribute('Target') ?? '';
    const match = /^(?:\/xl\/|xl\/)?worksheets\/(sheet[1-9][0-9]{0,5}\.xml)$/.exec(target);
    if (!id || !match || relationships.has(id)) throw new Error('relationship');
    relationships.set(id, `xl/worksheets/${match[1]}`);
  }
  const rawSheets = Array.from(book.getElementsByTagNameNS(S, 'sheet'));
  if (!rawSheets.length || rawSheets.length > 512) throw new Error('limit');
  const visible = rawSheets.filter(el => !['hidden', 'veryHidden'].includes(el.getAttribute('state') ?? ''));
  if (!visible.length) throw new Error('empty');
  const sharedPart = read('xl/sharedStrings.xml', false), shared: string[] = [];
  if (sharedPart) {
    const strings = xml(sharedPart).getElementsByTagNameNS(S, 'si'); if (strings.length > 10000) throw new Error('limit');
    let chars = 0;
    for (const entry of Array.from(strings)) { const text = Array.from(entry.getElementsByTagNameNS(S, 't')).map(el => el.textContent ?? '').join(''); chars += text.length; if (chars > 200000) throw new Error('limit'); shared.push(text); }
  }
  const sheets: DemoXlsxSheet[] = [];
  for (const sheet of visible.slice(0, MAX_SHEETS)) {
    const path = relationships.get(sheet.getAttributeNS(R, 'id') ?? ''); if (!path) throw new Error('relationship');
    const source = xml(read(path)!); if (source.documentElement.namespaceURI !== S || source.documentElement.localName !== 'worksheet') throw new Error('sheet');
    const cells = source.getElementsByTagNameNS(S, 'c'); if (cells.length > 5000) throw new Error('limit');
    const values = new Map<string, string>(); let lastRow = 0, lastCol = 0, truncated = false, hasFormula = false;
    for (const cell of Array.from(cells)) {
      const ref = /^([A-Za-z]{1,3})([1-9][0-9]{0,6})$/.exec(cell.getAttribute('r') ?? '');
      if (!ref) { truncated = true; continue; }
      const col = colIndex(ref[1]), row = Number(ref[2]) - 1;
      if (col >= MAX_COLS || row >= MAX_ROWS) { truncated = true; continue; }
      const key = `${row}:${col}`; if (values.has(key)) { truncated = true; continue; }
      const formula = cell.getElementsByTagNameNS(S, 'f')[0], v = cell.getElementsByTagNameNS(S, 'v')[0]?.textContent ?? '', type = cell.getAttribute('t');
      let value: string;
      if (formula) { value = `=${formula.textContent ?? ''}`; hasFormula = true; }
      else if (type === 's') { if (!/^\d+$/.test(v) || Number(v) >= shared.length) throw new Error('shared'); value = shared[Number(v)]; }
      else if (type === 'inlineStr') value = Array.from(cell.getElementsByTagNameNS(S, 't')).map(el => el.textContent ?? '').join('');
      else if (type === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
      else value = v;
      if (value.length > 1000) truncated = true;
      values.set(key, clean(value)); lastRow = Math.max(lastRow, row + 1); lastCol = Math.max(lastCol, col + 1);
    }
    const rows = Array.from({ length: lastRow }, (_, row) => Array.from({ length: lastCol }, (_, col) => values.get(`${row}:${col}`) ?? ''));
    sheets.push({ name: clean(sheet.getAttribute('name') || 'برگه', 100), rows, truncated, hasFormula });
  }
  return { sheets, omittedSheets: visible.length > MAX_SHEETS || visible.length !== rawSheets.length };
}
