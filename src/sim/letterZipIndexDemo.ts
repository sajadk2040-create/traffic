/** Metadata-only ZIP index. Never decompresses, opens, verifies or writes archive entries. */
export type DemoZipEntry = { name: string; size: number; compressedSize: number; directory: boolean; encrypted: boolean; unsafeName: boolean; uncertainEncoding: boolean };
export const DEMO_ZIP_INDEX_MAX_ENTRIES = 1000;
const MAX_CENTRAL_BYTES = 2 * 1024 * 1024, MAX_NAME_BYTES = 1024;
export class DemoZipIndexError extends Error {}
const fail = (message: string): never => { throw new DemoZipIndexError(message); };

export function demoZipIndex(bytes: Uint8Array): DemoZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), length = bytes.length;
  const u16 = (at: number) => view.getUint16(at, true), u32 = (at: number) => view.getUint32(at, true);
  let end = -1;
  for (let p = length - 22; p >= Math.max(0, length - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === length) { end = p; break; }
  }
  if (end < 0) return fail('ساختار پایانی ZIP معتبر نیست یا پشتیبانی نمی‌شود.');
  const disk = u16(end + 4), centralDisk = u16(end + 6), countDisk = u16(end + 8), count = u16(end + 10), size = u32(end + 12), start = u32(end + 16);
  if (disk || centralDisk || countDisk !== count) return fail('ZIP چندبخشی پشتیبانی نمی‌شود.');
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) return fail('ZIP64 پشتیبانی نمی‌شود.');
  if (count > DEMO_ZIP_INDEX_MAX_ENTRIES || size > MAX_CENTRAL_BYTES) return fail(`فهرست ZIP از محدودیت ${DEMO_ZIP_INDEX_MAX_ENTRIES} مورد یا ۲ مگابایت فراتر است.`);
  const centralEnd = start + size;
  if (centralEnd > end || start > centralEnd) return fail('محدودهٔ فهرست ZIP معتبر نیست.');
  let cursor = start;
  const entries: DemoZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > centralEnd || u32(cursor) !== 0x02014b50) return fail('فهرست ZIP ناقص یا نامعتبر است.');
    const flags = u16(cursor + 8), compressedSize = u32(cursor + 20), fileSize = u32(cursor + 24), nameLength = u16(cursor + 28), extraLength = u16(cursor + 30), commentLength = u16(cursor + 32), diskStart = u16(cursor + 34), localOffset = u32(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (!nameLength || nameLength > MAX_NAME_BYTES || next > centralEnd) return fail('نام یا اندازهٔ فهرست ZIP پشتیبانی نمی‌شود.');
    if (compressedSize === 0xffffffff || fileSize === 0xffffffff || localOffset === 0xffffffff || diskStart === 0xffff) return fail('ZIP64 پشتیبانی نمی‌شود.');
    if (diskStart !== 0 || localOffset >= start) return fail('موقعیت فایل در ZIP نامعتبر یا چندبخشی است.');
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength), utf8 = !!(flags & 0x800);
    let original: string;
    try { original = new TextDecoder('utf-8', { fatal: utf8 }).decode(nameBytes); } catch { return fail('نام UTF-8 در ZIP نامعتبر است.'); }
    const uncertainEncoding = !utf8 && nameBytes.some(byte => byte >= 128);
    const unsafeName = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(original) || /^(?:[\\/]|[A-Za-z]:)/.test(original) || original.split(/[\\/]/).includes('..');
    const name = original.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '�');
    entries.push({ name, size: fileSize, compressedSize, directory: original.endsWith('/') || original.endsWith('\\'), encrypted: !!(flags & 1), unsafeName, uncertainEncoding });
    cursor = next;
  }
  if (cursor !== centralEnd) return fail('ساختار فهرست ZIP پشتیبانی نمی‌شود.');
  return entries;
}
