import { latLonToWorld } from './geo';
import type { CustomLayerFeature, NetworkLayer, Point2D, ShirazNetwork } from './types';

export interface CustomLayerTemplate {
  id: string;
  name: string;
  color: string;
  description: string;
  group: 'roads' | 'transit' | 'control' | 'utilities';
}

export const CUSTOM_LAYER_TEMPLATES: CustomLayerTemplate[] = [
  { id: 'tpl_junctions', name: 'تقاطع‌ها و میدان‌ها', color: '#0284c7', description: 'لایه باز نقاط تقاطع، میدان و گره‌های بحرانی', group: 'roads' },
  { id: 'tpl_bridges', name: 'پل‌ها و روگذرها', color: '#7c3aed', description: 'محدوده پل‌ها، زیرگذرها و سازه‌های تقاطع غیرهمسطح', group: 'roads' },
  { id: 'tpl_manholes', name: 'منهول‌ها و چاهک‌ها', color: '#475569', description: 'مختصات منهول آب، فاضلاب، برق و مخابرات', group: 'control' },
  { id: 'tpl_river_bypass', name: 'کنارگذر رودخانه خشک', color: '#0ea5e9', description: 'حریم سیلابی، رمپ‌ها و محور کنارگذر رودخانه', group: 'roads' },
  { id: 'tpl_canopy', name: 'سایبان، درختکاری و فضای سبز', color: '#15803d', description: 'پهنه‌ها و درختان حاشیه معابر', group: 'utilities' },
  { id: 'tpl_construction', name: 'کارگاه‌های عمرانی و حفاری', color: '#ea580c', description: 'محدوده ساخت‌وسازهای فعال و خاکبرداری شهری', group: 'utilities' },
];

export function addCustomLayer(
  net: ShirazNetwork,
  name: string,
  color = '#0ea5e9',
  description = 'لایه سفارشی کاربر',
  group: NetworkLayer['group'] = 'utilities'
): NetworkLayer {
  const cleanName = name.trim() || 'لایه جدید';
  const id = `lay_usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const layer: NetworkLayer = {
    id,
    name: cleanName,
    color,
    visible: true,
    activeInSim: false,
    opacity: 0.92,
    isDefault: false,
    group,
    description,
  };
  if (!net.layers) net.layers = {};
  if (!net.layerOrder) net.layerOrder = [];
  net.layers[id] = layer;
  net.layerOrder.unshift(id);
  return layer;
}

/** Auto-detects whether (a, b) looks like WGS-84 lat/lon around Iran/Shiraz vs local world meters. */
function pairToWorld(a: number, b: number, isLonLatOrder: boolean): Point2D {
  const xVal = isLonLatOrder ? b : a; // lat
  const yVal = isLonLatOrder ? a : b; // lon
  const looksLatLon = xVal >= 20 && xVal <= 42 && yVal >= 40 && yVal <= 65;
  if (looksLatLon) return latLonToWorld(xVal, yVal);
  return { x: Math.round(a), y: Math.round(b) };
}

function makeFeat(
  layerId: string,
  geomType: CustomLayerFeature['geomType'],
  name: string,
  points: Point2D[],
  sourceFormat: CustomLayerFeature['sourceFormat'],
  note = '',
  category = ''
): CustomLayerFeature {
  return {
    id: `clf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    layerId,
    geomType,
    name: name || 'عارضه واردشده',
    points,
    note,
    category,
    sourceFormat,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Multi-format universal importer for custom GIS layers (zero external dependencies!):
 * Supports: `.geojson`/`.json`, `.csv`, `.kml`, and `.wkt`/`.txt`!
 */
export function parseCustomLayerFile(
  filename: string,
  text: string,
  targetLayerId: string
): { features: CustomLayerFeature[]; format: 'geojson' | 'csv' | 'kml' | 'wkt' | 'unknown'; warning?: string } {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const features: CustomLayerFeature[] = [];

  // 1. GeoJSON / JSON
  if (ext === 'geojson' || ext === 'json' || clean.startsWith('{')) {
    try {
      const obj = JSON.parse(clean);
      const list = obj.type === 'FeatureCollection' && Array.isArray(obj.features)
        ? obj.features
        : obj.type === 'Feature'
        ? [obj]
        : Array.isArray(obj)
        ? obj
        : [];
      for (const f of list) {
        const g = f.geometry ?? f;
        const p = f.properties ?? {};
        const nm = String(p.name ?? p.title ?? p.label ?? '');
        const note = String(p.note ?? p.description ?? '');
        const cat = String(p.category ?? p.type ?? '');
        if (!g || !g.type) continue;
        if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
          features.push(makeFeat(targetLayerId, 'point', nm, [pairToWorld(Number(g.coordinates[0]), Number(g.coordinates[1]), true)], 'geojson', note, cat));
        } else if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
          const pts = g.coordinates.map((c: number[]) => pairToWorld(Number(c[0]), Number(c[1]), true));
          if (pts.length >= 2) features.push(makeFeat(targetLayerId, 'line', nm, pts, 'geojson', note, cat));
        } else if (g.type === 'Polygon' && Array.isArray(g.coordinates?.[0])) {
          const pts = g.coordinates[0].map((c: number[]) => pairToWorld(Number(c[0]), Number(c[1]), true));
          if (pts.length >= 3) features.push(makeFeat(targetLayerId, 'polygon', nm, pts, 'geojson', note, cat));
        }
      }
      return { features, format: 'geojson' };
    } catch {
      return { features: [], format: 'geojson', warning: 'ساختار JSON/GeoJSON نامعتبر است.' };
    }
  }

  // 2. KML (Placemark -> Point / LineString / Polygon)
  if (ext === 'kml' || clean.includes('<kml') || clean.includes('<Placemark')) {
    const pmMatches = clean.match(/<Placemark[\s\S]*?<\/Placemark>/gi) ?? [];
    for (const pm of pmMatches) {
      const nm = pm.match(/<name[^>]*>([\s\S]*?)<\/name>/i)?.[1]?.trim() ?? '';
      const note = pm.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1]?.trim() ?? '';
      const coordRaw = pm.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i)?.[1]?.trim() ?? '';
      if (!coordRaw) continue;
      const pts = coordRaw
        .split(/\s+/)
        .map((tok) => tok.split(',').map(Number))
        .filter((a) => a.length >= 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]))
        .map((a) => pairToWorld(a[0], a[1], true));
      if (pts.length === 0) continue;
      const gType: CustomLayerFeature['geomType'] = pm.includes('<Polygon') && pts.length >= 3
        ? 'polygon'
        : pm.includes('<LineString') && pts.length >= 2
        ? 'line'
        : 'point';
      features.push(makeFeat(targetLayerId, gType, nm, pts, 'kml', note));
    }
    return { features, format: 'kml' };
  }

  // 3. WKT (POINT / LINESTRING / POLYGON lines)
  if (ext === 'wkt' || /^(POINT|LINESTRING|POLYGON)\s*\(/im.test(clean)) {
    const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let idx = 0; idx < lines.length; idx++) {
      const ln = lines[idx];
      const m = ln.match(/^(POINT|LINESTRING|POLYGON)\s*\(+([^)]+)\)+/i);
      if (!m) continue;
      const kw = m[1].toUpperCase();
      const pts = m[2]
        .split(',')
        .map((pair) => pair.trim().split(/\s+/).map(Number))
        .filter((a) => a.length >= 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]))
        .map((a) => pairToWorld(a[0], a[1], true));
      if (pts.length === 0) continue;
      features.push(makeFeat(targetLayerId, kw === 'POLYGON' ? 'polygon' : kw === 'LINESTRING' ? 'line' : 'point', `WKT ${idx + 1}`, pts, 'wkt'));
    }
    return { features, format: 'wkt' };
  }

  // 4. CSV (lat,lon OR x,y + optional name,note,category)
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length >= 2) {
    const hdr = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const iLat = hdr.findIndex((h) => h === 'lat' || h === 'latitude');
    const iLon = hdr.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude');
    const iX = hdr.findIndex((h) => h === 'x');
    const iY = hdr.findIndex((h) => h === 'y');
    const iName = hdr.findIndex((h) => h === 'name' || h === 'title' || h === 'نام');
    const iNote = hdr.findIndex((h) => h === 'note' || h === 'desc' || h === 'description' || h === 'توضیح');
    const iCat = hdr.findIndex((h) => h === 'category' || h === 'type' || h === 'دسته');
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      let pt: Point2D | null = null;
      if (iLat >= 0 && iLon >= 0 && Number.isFinite(Number(cols[iLat])) && Number.isFinite(Number(cols[iLon]))) {
        pt = latLonToWorld(Number(cols[iLat]), Number(cols[iLon]));
      } else if (iX >= 0 && iY >= 0 && Number.isFinite(Number(cols[iX])) && Number.isFinite(Number(cols[iY]))) {
        pt = { x: Math.round(Number(cols[iX])), y: Math.round(Number(cols[iY])) };
      }
      if (!pt) continue;
      features.push(makeFeat(targetLayerId, 'point', cols[iName] ?? `نقطه ${i}`, [pt], 'csv', cols[iNote] ?? '', cols[iCat] ?? ''));
    }
    return { features, format: 'csv' };
  }

  return { features: [], format: 'unknown', warning: 'فرمت فایل شناسایی نشد (پشتیبانی از GeoJSON / JSON / CSV / KML / WKT).' };
}

export function importCustomLayerFileIntoNetwork(
  net: ShirazNetwork,
  filename: string,
  text: string,
  targetLayerId: string
): { added: number; format: string; warning?: string } {
  const res = parseCustomLayerFile(filename, text, targetLayerId);
  if (res.features.length > 0) {
    if (!net.customLayerFeatures) net.customLayerFeatures = [];
    net.customLayerFeatures.push(...res.features);
  }
  return { added: res.features.length, format: res.format, warning: res.warning };
}
