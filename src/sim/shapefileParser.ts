import { latLonToWorld } from './geo';
import type { GisOverlayFeature, Point2D, ShirazNetwork } from './types';

export interface ShapefileImportResult {
  format: 'shp' | 'zip';
  featuresAdded: number;
  warnings: string[];
}

interface ParsedShape {
  shapeType: number;
  parts: Point2D[][];
}

function toLocal(x: number, y: number): Point2D {
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90 && (Math.abs(x) > 20 || Math.abs(y) > 10)) {
    return latLonToWorld(y, x);
  }
  return { x, y };
}

/** Zero-dependency dBase III (.dbf) attribute reader returning first string-like label per row */
export function parseDbfNames(dbfBuffer: ArrayBuffer): string[] {
  if (dbfBuffer.byteLength < 32) return [];
  const dv = new DataView(dbfBuffer);
  const bytes = new Uint8Array(dbfBuffer);
  const numRecords = dv.getUint32(4, true);
  const headerLen = dv.getUint16(8, true);
  const recordLen = dv.getUint16(10, true);
  if (recordLen <= 0 || headerLen <= 32) return [];

  const fields: Array<{ name: string; offset: number; len: number; type: number }> = [];
  let pos = 32;
  let offset = 1; // deletion flag byte
  while (pos + 32 <= headerLen && bytes[pos] !== 0x0d) {
    const rawName = new TextDecoder('ascii').decode(bytes.subarray(pos, pos + 11)).replace(/\0+$/g, '').trim();
    const type = bytes[pos + 11];
    const len = bytes[pos + 16];
    fields.push({ name: rawName, offset, len, type });
    offset += len;
    pos += 32;
  }
  const preferred =
    fields.find((f) => /^(name|title|label|street|نام)/i.test(f.name)) ??
    fields.find((f) => f.type === 0x43) ??
    fields[0];
  if (!preferred) return [];

  const td = new TextDecoder('utf-8', { fatal: false });
  const names: string[] = [];
  for (let i = 0; i < numRecords; i++) {
    const recStart = headerLen + i * recordLen;
    if (recStart + recordLen > bytes.length) break;
    const raw = td.decode(bytes.subarray(recStart + preferred.offset, recStart + preferred.offset + preferred.len));
    names.push(raw.replace(/\0/g, '').trim());
  }
  return names;
}

/** Zero-dependency ESRI Shapefile (.shp) binary parser supporting Point, PolyLine & Polygon (incl. Z/M) */
export function parseShapefileBuffer(shpBuffer: ArrayBuffer): { shapes: ParsedShape[]; warnings: string[] } {
  const warnings: string[] = [];
  const shapes: ParsedShape[] = [];
  if (shpBuffer.byteLength < 100) {
    warnings.push('فایل .shp کوتاه‌تر از هدر استاندارد ۱۰۰ بایتی است');
    return { shapes, warnings };
  }
  const dv = new DataView(shpBuffer);
  const fileCode = dv.getInt32(0, false);
  if (fileCode !== 9994) {
    warnings.push(`کد فایل Shapefile غیراستاندارد است (${fileCode})`);
    return { shapes, warnings };
  }

  let pos = 100;
  const totalLen = shpBuffer.byteLength;
  while (pos + 8 <= totalLen) {
    // Record header: big-endian record number & content length (in 16-bit words)
    const contentWords = dv.getInt32(pos + 4, false);
    const contentBytes = contentWords * 2;
    const recStart = pos + 8;
    const recEnd = recStart + contentBytes;
    if (contentBytes < 4 || recEnd > totalLen) break;

    const shapeType = dv.getInt32(recStart, true);
    if (shapeType === 1 || shapeType === 11 || shapeType === 21) {
      // Point / PointZ / PointM
      if (contentBytes >= 20) {
        const x = dv.getFloat64(recStart + 4, true);
        const y = dv.getFloat64(recStart + 12, true);
        shapes.push({ shapeType: 1, parts: [[toLocal(x, y)]] });
      }
    } else if (
      shapeType === 3 || shapeType === 13 || shapeType === 23 ||
      shapeType === 5 || shapeType === 15 || shapeType === 25
    ) {
      // PolyLine / Polygon (incl. Z/M)
      if (contentBytes >= 44) {
        const numParts = dv.getInt32(recStart + 36, true);
        const numPoints = dv.getInt32(recStart + 40, true);
        const partIndicesStart = recStart + 44;
        const pointsStart = partIndicesStart + numParts * 4;
        if (pointsStart + numPoints * 16 <= recEnd && numParts > 0 && numPoints > 0) {
          const partStarts: number[] = [];
          for (let p = 0; p < numParts; p++) partStarts.push(dv.getInt32(partIndicesStart + p * 4, true));
          const parts: Point2D[][] = [];
          for (let p = 0; p < numParts; p++) {
            const i0 = partStarts[p];
            const i1 = p + 1 < numParts ? partStarts[p + 1] : numPoints;
            const ring: Point2D[] = [];
            for (let k = i0; k < i1; k++) {
              const xo = pointsStart + k * 16;
              ring.push(toLocal(dv.getFloat64(xo, true), dv.getFloat64(xo + 8, true)));
            }
            if (ring.length > 0) parts.push(ring);
          }
          shapes.push({ shapeType: shapeType % 10 === 5 ? 5 : 3, parts });
        }
      }
    } else if (shapeType !== 0) {
      warnings.push(`نوع هندسه پشتیبانی‌نشده رد شد (shapeType=${shapeType})`);
    }
    pos = recEnd;
  }
  return { shapes, warnings };
}

/** Zero-dependency ZIP reader supporting STORE (0) and DEFLATE (8) via native DecompressionStream */
export async function extractZipEntries(zipBuffer: ArrayBuffer): Promise<Map<string, ArrayBuffer>> {
  const out = new Map<string, ArrayBuffer>();
  const bytes = new Uint8Array(zipBuffer);
  const dv = new DataView(zipBuffer);
  const td = new TextDecoder('utf-8');

  // Locate End of Central Directory (0x06054b50) scanning backward from tail
  let eocdOffset = -1;
  const minScan = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minScan; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return out;

  const entryCount = dv.getUint16(eocdOffset + 10, true);
  let cdOffset = dv.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < entryCount; i++) {
    if (cdOffset + 46 > bytes.length || dv.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = dv.getUint16(cdOffset + 10, true);
    const compSize = dv.getUint32(cdOffset + 20, true);
    const nameLen = dv.getUint16(cdOffset + 28, true);
    const extraLen = dv.getUint16(cdOffset + 30, true);
    const commentLen = dv.getUint16(cdOffset + 32, true);
    const localHdrOff = dv.getUint32(cdOffset + 42, true);
    const fileName = td.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/') || localHdrOff + 30 > bytes.length) continue;
    if (dv.getUint32(localHdrOff, true) !== 0x04034b50) continue;
    const lhNameLen = dv.getUint16(localHdrOff + 26, true);
    const lhExtraLen = dv.getUint16(localHdrOff + 28, true);
    const dataStart = localHdrOff + 30 + lhNameLen + lhExtraLen;
    const rawSlice = bytes.slice(dataStart, dataStart + compSize);

    if (method === 0) {
      out.set(fileName.toLowerCase(), rawSlice.buffer);
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(rawSlice);
      await writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      out.set(fileName.toLowerCase(), buf);
    }
  }
  return out;
}

export async function importShapefileOrZipIntoNetwork(
  net: ShirazNetwork,
  fileName: string,
  buffer: ArrayBuffer,
  opts: { layerName?: string; color?: string } = {},
): Promise<ShapefileImportResult> {
  const lower = fileName.toLowerCase();
  let shpBuf: ArrayBuffer | null = null;
  let dbfBuf: ArrayBuffer | undefined;
  const warnings: string[] = [];

  if (lower.endsWith('.zip')) {
    const entries = await extractZipEntries(buffer);
    for (const [k, v] of entries) {
      if (k.endsWith('.shp') && !shpBuf) shpBuf = v;
      if (k.endsWith('.dbf') && !dbfBuf) dbfBuf = v;
    }
    if (!shpBuf) return { format: 'zip', featuresAdded: 0, warnings: ['فایل .shp در داخل آرشیو .zip پیدا نشد'] };
  } else {
    shpBuf = buffer;
  }

  const parsed = parseShapefileBuffer(shpBuf);
  warnings.push(...parsed.warnings);
  const names = dbfBuf ? parseDbfNames(dbfBuf) : [];
  const layerName = opts.layerName?.trim() || fileName.replace(/\.(zip|shp)$/i, '');
  const color = opts.color ?? '#0284c7';

  if (!net.gisOverlays) net.gisOverlays = {};
  let added = 0;
  for (let i = 0; i < parsed.shapes.length; i++) {
    const sh = parsed.shapes[i];
    const lbl = names[i] || `${layerName} #${i + 1}`;
    for (let p = 0; p < sh.parts.length; p++) {
      const pts = sh.parts[p];
      if (pts.length === 0) continue;
      const id = `shp_${Date.now().toString(36)}_${i}_${p}`;
      const geometryType: GisOverlayFeature['geometryType'] =
        sh.shapeType === 1 ? 'point' : sh.shapeType === 5 ? 'polygon' : 'line';
      net.gisOverlays[id] = {
        id,
        layerName,
        name: lbl,
        geometryType,
        points: pts,
        color,
        visible: true,
      };
      added++;
    }
  }
  return { format: lower.endsWith('.zip') ? 'zip' : 'shp', featuresAdded: added, warnings };
}
