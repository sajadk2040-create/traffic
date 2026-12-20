import { DEMO_IMAGE_MAX_PIXELS, demoImageDataUrlAllowed } from '../sim/letterImageDemo';

type WordRaster = { type: 'png' | 'jpg'; data: Uint8Array; naturalWidth: number; naturalHeight: number };
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const be16 = (data: Uint8Array, offset: number) => data[offset] * 256 + data[offset + 1];
const be32 = (data: Uint8Array, offset: number) => data[offset] * 16777216 + data[offset + 1] * 65536 + data[offset + 2] * 256 + data[offset + 3];
function pngSize(data: Uint8Array): [number, number] | null {
  if (data.length < 45 || !pngSignature.every((byte, index) => data[index] === byte)) return null;
  let offset = 8, width = 0, height = 0, hasData = false, hasEnd = false, chunk = 0;
  while (offset + 12 <= data.length) {
    const length = be32(data, offset), end = offset + 12 + length;
    if (end > data.length) return null;
    const name = String.fromCharCode(...data.subarray(offset + 4, offset + 8));
    if (chunk === 0) {
      if (name !== 'IHDR' || length !== 13) return null;
      width = be32(data, offset + 8); height = be32(data, offset + 12);
    }
    if (name === 'IDAT' && length > 0) hasData = true;
    if (name === 'IEND') { if (length !== 0 || end !== data.length) return null; hasEnd = true; break; }
    offset = end; chunk++;
  }
  return hasData && hasEnd ? [width, height] : null;
}
function jpegSize(data: Uint8Array): [number, number] | null {
  if (data.length < 12 || data[0] !== 0xff || data[1] !== 0xd8 || data[data.length - 2] !== 0xff || data[data.length - 1] !== 0xd9) return null;
  let offset = 2, width = 0, height = 0, sawScan = false;
  const frameMarkers = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
  while (offset < data.length - 2) {
    if (data[offset++] !== 0xff) return null;
    while (offset < data.length && data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === 0xda) {
      if (offset + 2 > data.length) return null;
      const length = be16(data, offset);
      if (length < 6 || offset + length >= data.length - 2) return null;
      sawScan = true; break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > data.length) return null;
    const length = be16(data, offset);
    if (length < 2 || offset + length > data.length) return null;
    if (frameMarkers.includes(marker)) {
      if (length < 8) return null;
      height = be16(data, offset + 3); width = be16(data, offset + 5);
    }
    offset += length;
  }
  return sawScan && width && height ? [width, height] : null;
}
/** Header/size checks only, not complete image validation or a security boundary. */
export function demoWordRaster(src: unknown): WordRaster | null {
  if (!demoImageDataUrlAllowed(src) || src.startsWith('data:image/webp;')) return null;
  const type = src.startsWith('data:image/png;') ? 'png' : src.startsWith('data:image/jpeg;') ? 'jpg' : null;
  if (!type) return null;
  try {
    const decoded = atob(src.slice(src.indexOf(',') + 1));
    const data = Uint8Array.from(decoded, char => char.charCodeAt(0));
    const dimensions = type === 'png' ? pngSize(data) : jpegSize(data);
    if (!dimensions) return null;
    const [naturalWidth, naturalHeight] = dimensions;
    if (naturalWidth < 1 || naturalHeight < 1 || naturalWidth * naturalHeight > DEMO_IMAGE_MAX_PIXELS) return null;
    return { type, data, naturalWidth, naturalHeight };
  } catch { return null; }
}
export function demoWordImageSize(raster: WordRaster, requestedWidth: unknown, maxWidth = 480): { width: number; height: number } {
  const requested = typeof requestedWidth === 'number' ? requestedWidth : typeof requestedWidth === 'string' && /^\d+$/.test(requestedWidth) ? Number(requestedWidth) : 320;
  const bound = Number.isFinite(maxWidth) && maxWidth > 0 ? Math.min(maxWidth, 480) : 480;
  let width = Math.min(Number.isFinite(requested) && requested > 0 ? requested : 320, bound);
  let height = width * raster.naturalHeight / raster.naturalWidth;
  if (height > 800) { width *= 800 / height; height = 800; }
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}
