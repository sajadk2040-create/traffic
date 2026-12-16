import { latLonToWorld } from './geo';
import {
  TRANSIT_MODE_META,
  type GisOverlayFeature,
  type Point2D,
  type ShirazNetwork,
  type TransitMode,
  type UtilityKind,
} from './types';

export { importShapefileOrZipIntoNetwork, parseShapefileBuffer, extractZipEntries, parseDbfNames } from './shapefileParser';
export type GisImportTarget =
  | 'gis_overlays'
  | 'transit_routes'
  | 'transit_stops'
  | 'utilities';

export interface GisImportOptions {
  target: GisImportTarget;
  layerName?: string;
  transitMode?: TransitMode;
  utilityKind?: UtilityKind;
  color?: string;
}

export interface GisImportResult {
  format: 'geojson' | 'kml' | 'csv';
  featuresAdded: number;
  warnings: string[];
}

function toLocalPoint(c0: number, c1: number): Point2D {
  // Auto-detect WGS84 lon/lat (Shiraz sits near lon 52.5, lat 29.6) vs already-metric local coordinates
  if (Math.abs(c0) <= 180 && Math.abs(c1) <= 90 && (Math.abs(c0) > 20 || Math.abs(c1) > 10)) {
    return latLonToWorld(c1, c0);
  }
  return { x: c0, y: c1 };
}

function parseKmlCoords(text: string): Point2D[] {
  const pts: Point2D[] = [];
  const tokens = text.trim().split(/\s+/);
  for (const tok of tokens) {
    const parts = tok.split(',');
    if (parts.length >= 2) {
      const lon = Number(parts[0]);
      const lat = Number(parts[1]);
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        pts.push(toLocalPoint(lon, lat));
      }
    }
  }
  return pts;
}

function extractRawFeatures(
  filename: string,
  text: string
): {
  format: 'geojson' | 'kml' | 'csv';
  raw: Array<{ name: string; geometryType: 'point' | 'line' | 'polygon'; points: Point2D[]; props: Record<string, string | number> }>;
  warnings: string[];
} {
  const ext = filename.toLowerCase();
  const warnings: string[] = [];
  const raw: Array<{ name: string; geometryType: 'point' | 'line' | 'polygon'; points: Point2D[]; props: Record<string, string | number> }> = [];

  if (ext.endsWith('.kml')) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const placemarks = Array.from(doc.getElementsByTagName('Placemark'));
    placemarks.forEach((pm, i) => {
      const name = pm.getElementsByTagName('name')[0]?.textContent?.trim() || `عوارض KML ${i + 1}`;
      const ptNodes = pm.getElementsByTagName('Point');
      const lsNodes = pm.getElementsByTagName('LineString');
      const pgNodes = pm.getElementsByTagName('Polygon');
      if (ptNodes.length > 0) {
        const c = ptNodes[0].getElementsByTagName('coordinates')[0]?.textContent ?? '';
        const pts = parseKmlCoords(c);
        if (pts.length > 0) raw.push({ name, geometryType: 'point', points: [pts[0]], props: {} });
      } else if (lsNodes.length > 0) {
        const c = lsNodes[0].getElementsByTagName('coordinates')[0]?.textContent ?? '';
        const pts = parseKmlCoords(c);
        if (pts.length >= 2) raw.push({ name, geometryType: 'line', points: pts, props: {} });
      } else if (pgNodes.length > 0) {
        const c = pgNodes[0].getElementsByTagName('coordinates')[0]?.textContent ?? '';
        const pts = parseKmlCoords(c);
        if (pts.length >= 3) raw.push({ name, geometryType: 'polygon', points: pts, props: {} });
      }
    });
    return { format: 'kml', raw, warnings };
  }

  if (ext.endsWith('.csv')) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      warnings.push('فایل CSV خالی یا فاقد ردیف داده است.');
      return { format: 'csv', raw, warnings };
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const idxLat = headers.findIndex((h) => h === 'lat' || h === 'latitude' || h === 'y');
    const idxLon = headers.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude' || h === 'x');
    const idxName = headers.findIndex((h) => h === 'name' || h === 'label' || h === 'title');
    if (idxLat < 0 || idxLon < 0) {
      warnings.push('ستون‌های lat/lon یا x/y در CSV پیدا نشد.');
      return { format: 'csv', raw, warnings };
    }
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      const lat = Number(cols[idxLat]);
      const lon = Number(cols[idxLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const props: Record<string, string | number> = {};
      headers.forEach((h, k) => {
        if (cols[k] !== undefined && cols[k] !== '') {
          const n = Number(cols[k]);
          props[h] = Number.isFinite(n) ? n : cols[k];
        }
      });
      const pt = headers[idxLat] === 'y' && headers[idxLon] === 'x' ? { x: lon, y: lat } : latLonToWorld(lat, lon);
      raw.push({
        name: (idxName >= 0 ? cols[idxName] : '') || `نقطه ${i}`,
        geometryType: 'point',
        points: [pt],
        props,
      });
    }
    return { format: 'csv', raw, warnings };
  }

  // Default: GeoJSON
  const obj = JSON.parse(text);
  const feats = obj.type === 'FeatureCollection' ? obj.features ?? [] : obj.type === 'Feature' ? [obj] : [{ geometry: obj, properties: {} }];
  feats.forEach((f: any, idx: number) => {
    const geom = f?.geometry;
    if (!geom) return;
    const props = (f.properties ?? {}) as Record<string, string | number>;
    const name = String(props.name ?? props.Name ?? props.label ?? props.title ?? `عارضه ${idx + 1}`);
    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      raw.push({ name, geometryType: 'point', points: [toLocalPoint(geom.coordinates[0], geom.coordinates[1])], props });
    } else if (geom.type === 'MultiPoint' && Array.isArray(geom.coordinates)) {
      for (const c of geom.coordinates) raw.push({ name, geometryType: 'point', points: [toLocalPoint(c[0], c[1])], props });
    } else if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
      const pts = geom.coordinates.map((c: number[]) => toLocalPoint(c[0], c[1]));
      if (pts.length >= 2) raw.push({ name, geometryType: 'line', points: pts, props });
    } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      for (const line of geom.coordinates) {
        const pts = line.map((c: number[]) => toLocalPoint(c[0], c[1]));
        if (pts.length >= 2) raw.push({ name, geometryType: 'line', points: pts, props });
      }
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      const pts = geom.coordinates[0].map((c: number[]) => toLocalPoint(c[0], c[1]));
      if (pts.length >= 3) raw.push({ name, geometryType: 'polygon', points: pts, props });
    }
  });
  return { format: 'geojson', raw, warnings };
}

/**
 * Pure-browser GIS importer (GeoJSON / KML / CSV) into specialized layers:
 * `gis_overlays`, `transit_routes`, `transit_stops`, or `utilities`.
 */
export function importGisIntoNetwork(
  net: ShirazNetwork,
  filename: string,
  text: string,
  opts: GisImportOptions
): GisImportResult {
  const { format, raw, warnings } = extractRawFeatures(filename, text);
  const stamp = Date.now().toString(36);
  const layerLabel = opts.layerName || filename.replace(/\.[^.]+$/, '');
  let featuresAdded = 0;

  if (opts.target === 'transit_routes') {
    const mode = opts.transitMode ?? 'bus';
    if (!net.transitRoutes) net.transitRoutes = {};
    raw.forEach((f, idx) => {
      if (f.geometryType !== 'line' || f.points.length < 2) return;
      const modeVal = (typeof f.props.mode === 'string' && f.props.mode in TRANSIT_MODE_META ? f.props.mode : mode) as TransitMode;
      const meta = TRANSIT_MODE_META[modeVal];
      const id = `gis_tr_${stamp}_${idx}`;
      net.transitRoutes![id] = {
        id,
        name: f.name,
        mode: modeVal,
        color: opts.color ?? meta.color,
        points: f.points,
        headwayMin: Number(f.props.headway ?? f.props.headwayMin ?? 10) || 10,
        capacity: Number(f.props.capacity ?? meta.capacity) || meta.capacity,
        enabled: true,
      };
      featuresAdded++;
    });
  } else if (opts.target === 'transit_stops') {
    const mode = opts.transitMode ?? 'bus';
    if (!net.transitStops) net.transitStops = {};
    raw.forEach((f, idx) => {
      const p = f.points[0];
      if (!p) return;
      const modeVal = (typeof f.props.mode === 'string' && f.props.mode in TRANSIT_MODE_META ? f.props.mode : mode) as TransitMode;
      const id = `gis_ts_${stamp}_${idx}`;
      net.transitStops![id] = {
        id,
        name: f.name,
        mode: modeVal,
        x: p.x,
        y: p.y,
        boardingsPerHr: Number(f.props.boardings ?? 60) || 60,
        enabled: true,
      };
      featuresAdded++;
    });
  } else if (opts.target === 'utilities') {
    const uKind = opts.utilityKind ?? 'water';
    if (!net.utilityLines) net.utilityLines = {};
    raw.forEach((f, idx) => {
      if (f.points.length < 2) return;
      const id = `gis_ut_${stamp}_${idx}`;
      net.utilityLines![id] = {
        id,
        name: f.name,
        kind: uKind,
        points: f.points,
        depthM: Number(f.props.depth ?? f.props.depthM ?? 2.5) || 2.5,
        enabled: true,
      };
      featuresAdded++;
    });
  } else {
    if (!net.gisOverlays) net.gisOverlays = {};
    raw.forEach((f, idx) => {
      const id = `gis_ov_${stamp}_${idx}`;
      const feat: GisOverlayFeature = {
        id,
        layerName: layerLabel,
        name: f.name,
        geometryType: f.geometryType,
        points: f.points,
        color: opts.color ?? '#0f766e',
        visible: true,
        props: f.props,
      };
      net.gisOverlays![id] = feat;
      featuresAdded++;
    });
  }

  return { format, featuresAdded, warnings };
}
