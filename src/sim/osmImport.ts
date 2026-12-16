import {
  createDefaultLayers,
  DEFAULT_VEHICLE_MIX,
  defaultLayerIdForRoadClass,
  ROAD_CLASS_META,
  type ElevationLevel,
  type MapLabel,
  type RoadClass,
  type RoadEdge,
  type RoadNode,
  type ShirazNetwork,
  type TerrainPolygon,
} from './types';
import { latLonToWorld } from './geo';
import { refreshNetworkConnections } from './signals';
import { getIncidentEdges } from './geometry';

export interface OsmBBox {
  id: string;
  label: string;
  south: number;
  west: number;
  north: number;
  east: number;
  description: string;
}

export type OsmRoadDetail = 'major' | 'standard' | 'detailed';

export const SHIRAZ_OSM_PRESETS: OsmBBox[] = [
  {
    id: 'central_zand',
    label: 'هسته مرکزی شیراز (زند – نمازی – ولیعصر)',
    south: 29.602,
    west: 52.505,
    north: 29.640,
    east: 52.566,
    description: 'بلوار زند، ملاصدرا، عفیف‌آباد، حافظیه، امام حسین و ولیعصر',
  },
  {
    id: 'chamran_maali',
    label: 'شمال‌غرب (چمران – معالی‌آباد – صنایع)',
    south: 29.634,
    west: 52.448,
    north: 29.696,
    east: 52.526,
    description: 'بلوار چمران، میرزای شیرازی، معالی‌آباد، قصردشت و فرهنگ‌شهر',
  },
  {
    id: 'south_rahmat',
    label: 'جنوب و شرق (مدرس – رحمت – عدالت – امیرکبیر)',
    south: 29.555,
    west: 52.492,
    north: 29.615,
    east: 52.602,
    description: 'بزرگراه رحمت، مدرس، امیرکبیر، عدالت و میانرود',
  },
  {
    id: 'shiraz_arterial',
    label: 'کل شبکه شریانی شیراز (پهن)',
    south: 29.545,
    west: 52.415,
    north: 29.735,
    east: 52.615,
    description: 'تمام بزرگراه‌ها، بلوارها و شریانی‌های اصلی کل شهر (بدون کوچه‌های محلی)',
  },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

function highwayToRoadClass(hw: string): RoadClass | null {
  switch (hw) {
    case 'motorway':
    case 'trunk':
      return 'expressway';
    case 'primary':
      return 'arterial';
    case 'secondary':
      return 'arterial';
    case 'tertiary':
      return 'collector';
    case 'motorway_link':
    case 'trunk_link':
      return 'ramp';
    case 'primary_link':
    case 'secondary_link':
      return 'ramp_off';
    case 'tertiary_link':
      return 'ramp_on';
    case 'unclassified':
    case 'residential':
    case 'living_street':
      return 'local';
    case 'service':
      return 'service';
    default:
      return null;
  }
}

function parseNumberTag(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return undefined;
  const m = val.match(/[\d.]+/);
  if (!m) return undefined;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : undefined;
}

function parseElevation(tags: Record<string, string | undefined>): ElevationLevel {
  const layer = parseNumberTag(tags.layer);
  if (layer !== undefined) {
    if (layer <= -1) return -1;
    if (layer >= 2) return 2;
    if (layer >= 1) return 1;
  }
  if (tags.tunnel && tags.tunnel !== 'no') return -1;
  if (tags.bridge && tags.bridge !== 'no') return 1;
  return 0;
}

function parseLanesAndSpeed(
  tags: Record<string, string | undefined>,
  rc: RoadClass,
  isRoundabout: boolean
): {
  lanesFwd: number;
  lanesBwd: number;
  laneWidth: number;
  speedLimit: number;
  oneway: boolean;
} {
  const meta = ROAD_CLASS_META[rc];
  const hw = tags.highway ?? '';
  const onewayTag = (tags.oneway ?? '').toLowerCase();
  const oneway =
    isRoundabout ||
    onewayTag === 'yes' ||
    onewayTag === 'true' ||
    onewayTag === '1' ||
    hw === 'motorway' ||
    hw.endsWith('_link');

  const totalLanes = parseNumberTag(tags.lanes);
  const fLanes = parseNumberTag(tags['lanes:forward']);
  const bLanes = parseNumberTag(tags['lanes:backward']);

  let lanesFwd = meta.defaultFwd;
  let lanesBwd = oneway ? 0 : meta.defaultBwd;

  if (fLanes !== undefined && fLanes >= 1) {
    lanesFwd = Math.min(5, Math.round(fLanes));
    lanesBwd = oneway ? 0 : Math.max(0, Math.min(5, Math.round(bLanes ?? fLanes)));
  } else if (totalLanes !== undefined && totalLanes >= 1) {
    const tl = Math.round(totalLanes);
    if (oneway) {
      lanesFwd = Math.min(5, Math.max(1, tl));
      lanesBwd = 0;
    } else if (tl === 1) {
      lanesFwd = 1;
      lanesBwd = 1;
    } else {
      lanesFwd = Math.min(5, Math.ceil(tl / 2));
      lanesBwd = Math.min(5, Math.floor(tl / 2));
    }
  } else if (hw === 'primary') {
    lanesFwd = oneway ? 3 : 2;
    lanesBwd = oneway ? 0 : 2;
  } else if (hw === 'secondary') {
    lanesFwd = oneway ? 2 : 2;
    lanesBwd = oneway ? 0 : 2;
  }

  // Real width override when OSM explicitly provides carriageway width
  const rawWidth = parseNumberTag(tags.width);
  let laneWidth = meta.laneWidth;
  if (rawWidth !== undefined && rawWidth >= 2.5 && rawWidth <= 40) {
    const computed = rawWidth / Math.max(1, lanesFwd + lanesBwd);
    if (computed >= 2.4 && computed <= 4.6) {
      laneWidth = Number(computed.toFixed(2));
    }
  }

  const rawSpeed = parseNumberTag(tags.maxspeed);
  let speedLimit = meta.speedLimit;
  if (rawSpeed !== undefined && rawSpeed >= 20 && rawSpeed <= 130) {
    speedLimit = Math.round(rawSpeed);
  } else if (isRoundabout) {
    speedLimit = 35;
  }

  return { lanesFwd, lanesBwd, laneWidth, speedLimit, oneway };
}

export function buildOverpassQuery(bbox: OsmBBox, detail: OsmRoadDetail): string {
  const hwFilter =
    detail === 'major'
      ? '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link)$'
      : detail === 'standard'
      ? '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link)$'
      : '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service)$';
  return `[out:json][timeout:25];
way["highway"~"${hwFilter}"](${bbox.south.toFixed(5)},${bbox.west.toFixed(5)},${bbox.north.toFixed(5)},${bbox.east.toFixed(5)});
out tags;
>;
out skel qt;`;
}

interface OsmElementNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
}
interface OsmElementWay {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

/** Converts raw Overpass JSON elements into a clean, real-meter ShirazNetwork ready for live simulation */
export function buildNetworkFromOverpassElements(
  elements: Array<OsmElementNode | OsmElementWay>,
  meta: { id: string; name: string; description: string },
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] }
): { net: ShirazNetwork; stats: { nodes: number; edges: number; ways: number } } {
  const rawNodes = new Map<number, { lat: number; lon: number; x: number; y: number }>();
  const ways: OsmElementWay[] = [];

  for (const el of elements) {
    if (el.type === 'node') {
      const p = latLonToWorld(el.lat, el.lon);
      rawNodes.set(el.id, { lat: el.lat, lon: el.lon, x: p.x, y: p.y });
    } else if (el.type === 'way' && Array.isArray(el.nodes) && el.nodes.length >= 2) {
      ways.push(el);
    }
  }

  // Count references per OSM node so we split only at true intersections & endpoints!
  const refCount = new Map<number, number>();
  for (const w of ways) {
    const hw = w.tags?.highway;
    if (!hw || !highwayToRoadClass(hw)) continue;
    w.nodes.forEach((nid, i) => {
      const inc = i === 0 || i === w.nodes.length - 1 ? 2 : 1;
      refCount.set(nid, (refCount.get(nid) ?? 0) + inc);
    });
  }

  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: meta.id,
    name: meta.name,
    description: meta.description,
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain: preserveContext?.terrain ?? [],
    labels: preserveContext?.labels ?? [],
    budgetSpent: 0,
    layers,
    layerOrder,
  };

  const getOrAddNode = (osmId: number, elev: ElevationLevel): string | null => {
    const id = `osm_n_${osmId}`;
    if (net.nodes[id]) return id;
    const rn = rawNodes.get(osmId);
    if (!rn) return null;
    net.nodes[id] = {
      id,
      x: rn.x,
      y: rn.y,
      elevation: elev,
      kind: 'junction',
      control: 'none',
    };
    return id;
  };

  let edgeIdx = 0;
  let waysUsed = 0;

  for (const w of ways) {
    const tags = w.tags ?? {};
    const rc = highwayToRoadClass(tags.highway ?? '');
    if (!rc) continue;
    const isRoundabout = tags.junction === 'roundabout';
    const elev = parseElevation(tags);
    const { lanesFwd, lanesBwd, laneWidth, speedLimit, oneway } = parseLanesAndSpeed(
      tags,
      rc,
      isRoundabout
    );
    const reversed = (tags.oneway ?? '').toLowerCase() === '-1';
    const nodeSeq = reversed ? [...w.nodes].reverse() : w.nodes;
    const name = tags['name:fa'] || tags.name || tags['name:en'] || ROAD_CLASS_META[rc].shortLabel;
    const layerId = defaultLayerIdForRoadClass(rc);
    waysUsed++;

    // Split way at every shared intersection node (keeping crisp midpoint Bezier curves!)
    let segStartIdx = 0;
    for (let i = 1; i < nodeSeq.length; i++) {
      const isEnd = i === nodeSeq.length - 1;
      const isJunction = (refCount.get(nodeSeq[i]) ?? 0) >= 2;
      if (!isEnd && !isJunction) continue;

      const slice = nodeSeq.slice(segStartIdx, i + 1);
      segStartIdx = i;

      // Subdivide long curved polylines gently so curves stay geographically true!
      const chunkMaxPts = 5;
      for (let c = 0; c < slice.length - 1; c += chunkMaxPts - 1) {
        const sub = slice.slice(c, Math.min(slice.length, c + chunkMaxPts));
        if (sub.length < 2) continue;
        const aId = getOrAddNode(sub[0], elev);
        const bId = getOrAddNode(sub[sub.length - 1], elev);
        if (!aId || !bId || aId === bId) continue;

        const a = net.nodes[aId];
        const b = net.nodes[bId];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 4) continue;

        // Quadratic Bezier control point fitted to intermediate polyline point
        const midPt = rawNodes.get(sub[Math.floor(sub.length / 2)]);
        let cx = (a.x + b.x) / 2;
        let cy = (a.y + b.y) / 2;
        if (sub.length >= 3 && midPt) {
          cx = 2 * midPt.x - 0.5 * (a.x + b.x);
          cy = 2 * midPt.y - 0.5 * (a.y + b.y);
        }

        const eid = `osm_e_${edgeIdx++}`;
        const median =
          !oneway && (rc === 'expressway' || (rc === 'arterial' && lanesFwd >= 2));
        net.edges[eid] = {
          id: eid,
          fromNodeId: aId,
          toNodeId: bId,
          cx,
          cy,
          lanesForward: lanesFwd,
          lanesBackward: lanesBwd,
          laneWidth,
          speedLimit,
          elevation: elev,
          roadClass: rc,
          name,
          isAlley: tags.highway === 'living_street' || tags.highway === 'service',
          median,
          medianStyle: (() => {
            if (oneway || lanesFwd <= 0 || lanesBwd <= 0) return 'none';
            const nm = name ?? '';
            if (rc === 'expressway' || nm.includes('بزرگراه') || nm.includes('کمربندی') || nm.includes('آزادراه')) return 'concrete';
            if (nm.includes('بلوار')) return 'boulevard_green';
            return rc !== 'local' ? 'double_yellow' : 'none';
          })(),
          medianWidth: (() => {
            if (oneway || lanesFwd <= 0 || lanesBwd <= 0) return 0;
            const nm = name ?? '';
            if (rc === 'expressway' || nm.includes('بزرگراه') || nm.includes('کمربندی') || nm.includes('آزادراه')) return 2.0;
            if (nm.includes('بلوار')) return 4.0;
            return rc !== 'local' ? 0.7 : 0;
          })(),
          noUTurn: rc === 'expressway' || rc === 'ramp' || oneway,
          busOnlyLane: false,
          spawnRateForward: 0,
          spawnRateBackward: 0,
          vehicleMix: { ...DEFAULT_VEHICLE_MIX },
          layerId,
          osmId: String(w.id),
        };
      }
    }
  }

  // Classify junctions (signals on major 4-way, yield on 3-way, portals on dead ends)
  for (const n of Object.values(net.nodes)) {
    const inc = getIncidentEdges(net, n.id, 0);
    if (inc.length === 1) {
      n.kind = 'portal';
      n.control = 'none';
      const e = inc[0];
      const rate =
        e.roadClass === 'expressway'
          ? 760
          : e.roadClass === 'arterial'
          ? 480
          : e.roadClass === 'collector'
          ? 240
          : 0;
      if (rate > 0) {
        if (e.fromNodeId === n.id) e.spawnRateForward = Math.max(e.spawnRateForward, rate);
        else if (e.lanesBackward > 0) e.spawnRateBackward = Math.max(e.spawnRateBackward, rate);
      }
    } else if (inc.length >= 4 && inc.some((e) => e.roadClass === 'arterial' || e.roadClass === 'expressway')) {
      n.control = 'signal';
    } else if (inc.length >= 3) {
      n.control = 'yield';
    }
  }

  refreshNetworkConnections(net, false);

  return {
    net,
    stats: {
      nodes: Object.keys(net.nodes).length,
      edges: Object.keys(net.edges).length,
      ways: waysUsed,
    },
  };
}

/** Fetches live real OpenStreetMap Shiraz road geometry directly from Overpass API in the user's browser */
export async function fetchShirazFromOverpass(
  bbox: OsmBBox,
  detail: OsmRoadDetail,
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] },
  onStatus?: (msg: string) => void
): Promise<{ net: ShirazNetwork; stats: { nodes: number; edges: number; ways: number } }> {
  const query = buildOverpassQuery(bbox, detail);
  let lastErr: Error | null = null;
  const errors: string[] = [];

  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const url = OVERPASS_ENDPOINTS[i];
    const host = url.replace(/^https?:\/\//, '').split('/')[0];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 24000);
    try {
      onStatus?.(`در حال دریافت شبکه واقعی شیراز از ${host} (${i + 1}/${OVERPASS_ENDPOINTS.length})…`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`${host}: HTTP ${res.status}`);
      const json = (await res.json()) as {
        elements?: Array<OsmElementNode | OsmElementWay>;
        remark?: string;
      };
      if (!json.elements || json.elements.length === 0) {
        throw new Error(json.remark ? `${host}: ${json.remark}` : `${host}: داده‌ای برنگشت`);
      }
      onStatus?.('در حال تبدیل هندسه، عرض واقعی لاین‌ها و لایه‌بندی شبکه…');
      return buildNetworkFromOverpassElements(
        json.elements,
        {
          id: `osm_${bbox.id}`,
          name: `شیراز واقعی (OSM) · ${bbox.label}`,
          description: `داده‌های واقعی OpenStreetMap (${json.elements.length} عارضه) با عرض استاندارد معابر ایران`,
        },
        preserveContext
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = err instanceof Error ? err : new Error(msg);
      errors.push(msg);
      if (i < OVERPASS_ENDPOINTS.length - 1) {
        onStatus?.(`سرور ${host} پاسخ نداد (${msg}) — تلاش با سرور جایگزین…`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error(
    `تمام سرورهای OpenStreetMap با خطا مواجه شدند (${lastErr?.message ?? 'خطای شبکه'}). با دکمه «خروجی دستی Overpass Turbo» فایل GeoJSON بگیرید و آفلاین وارد کنید.`
  );
}

/** Parses local GeoJSON FeatureCollection (e.g. from Overpass Turbo / QGIS / Shiraz GIS) into ShirazNetwork */
export function importRoadsFromGeoJSON(
  text: string,
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] }
): { net: ShirazNetwork; stats: { nodes: number; edges: number; ways: number } } {
  const fc = JSON.parse(text) as {
    type?: string;
    name?: string;
    features?: Array<{
      geometry?: { type?: string; coordinates?: unknown };
      properties?: Record<string, unknown>;
    }>;
  };
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    throw new Error('فایل GeoJSON باید از نوع FeatureCollection باشد');
  }

  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: 'imported_geojson',
    name: fc.name ?? 'شبکه واردشده از GeoJSON',
    description: 'واردشده از فایل GIS/GeoJSON با مختصات واقعی شیراز',
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain: preserveContext?.terrain ?? [],
    labels: preserveContext?.labels ?? [],
    budgetSpent: 0,
    layers,
    layerOrder,
  };

  // Snap nodes within 2.5m so connected streets merge cleanly into junctions!
  const nodeBucket = new Map<string, string>();
  let nodeSeq = 0;
  let edgeSeq = 0;
  let wayCount = 0;

  const getNode = (lon: number, lat: number, elev: ElevationLevel): string => {
    const pt = latLonToWorld(lat, lon);
    const key = `${Math.round(pt.x / 2.5)}_${Math.round(pt.y / 2.5)}`;
    const existing = nodeBucket.get(key);
    if (existing) return existing;
    const id = `gj_n_${nodeSeq++}`;
    nodeBucket.set(key, id);
    net.nodes[id] = {
      id,
      x: pt.x,
      y: pt.y,
      elevation: elev,
      kind: 'junction',
      control: 'none',
    };
    return id;
  };

  for (const f of fc.features) {
    const g = f.geometry;
    if (!g || !Array.isArray(g.coordinates)) continue;
    const props = (f.properties ?? {}) as Record<string, string | undefined>;
    const rawHw = String(props.highway ?? props.roadClass ?? 'arterial');
    const rc = highwayToRoadClass(rawHw) ?? (rawHw in ROAD_CLASS_META ? (rawHw as RoadClass) : 'arterial');
    const elev = parseElevation(props);
    const { lanesFwd, lanesBwd, laneWidth, speedLimit, oneway } = parseLanesAndSpeed(
      props,
      rc,
      props.junction === 'roundabout'
    );
    const name = String(props['name:fa'] ?? props.name ?? ROAD_CLASS_META[rc].shortLabel);
    const layerId = defaultLayerIdForRoadClass(rc);

    const lines: number[][][] =
      g.type === 'LineString'
        ? [g.coordinates as number[][]]
        : g.type === 'MultiLineString'
        ? (g.coordinates as number[][][])
        : [];

    for (const line of lines) {
      if (line.length < 2) continue;
      wayCount++;
      for (let i = 0; i < line.length - 1; i++) {
        const [lon1, lat1] = line[i];
        const [lon2, lat2] = line[i + 1];
        if (!Number.isFinite(lon1) || !Number.isFinite(lat1) || !Number.isFinite(lon2) || !Number.isFinite(lat2)) continue;
        const aId = getNode(lon1, lat1, elev);
        const bId = getNode(lon2, lat2, elev);
        if (aId === bId) continue;
        const a = net.nodes[aId];
        const b = net.nodes[bId];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 3) continue;
        const eid = `gj_e_${edgeSeq++}`;
        const median = !oneway && (rc === 'expressway' || rc === 'arterial');
        net.edges[eid] = {
          id: eid,
          fromNodeId: aId,
          toNodeId: bId,
          cx: (a.x + b.x) / 2,
          cy: (a.y + b.y) / 2,
          lanesForward: lanesFwd,
          lanesBackward: lanesBwd,
          laneWidth,
          speedLimit,
          elevation: elev,
          roadClass: rc,
          name,
          isAlley: rawHw === 'living_street' || rawHw === 'service',
          median,
          medianStyle: (() => {
            if (oneway || lanesFwd <= 0 || lanesBwd <= 0) return 'none';
            const nm = name ?? '';
            if (rc === 'expressway' || nm.includes('بزرگراه') || nm.includes('کمربندی') || nm.includes('آزادراه')) return 'concrete';
            if (nm.includes('بلوار')) return 'boulevard_green';
            return rc !== 'local' ? 'double_yellow' : 'none';
          })(),
          medianWidth: (() => {
            if (oneway || lanesFwd <= 0 || lanesBwd <= 0) return 0;
            const nm = name ?? '';
            if (rc === 'expressway' || nm.includes('بزرگراه') || nm.includes('کمربندی') || nm.includes('آزادراه')) return 2.0;
            if (nm.includes('بلوار')) return 4.0;
            return rc !== 'local' ? 0.7 : 0;
          })(),
          noUTurn: rc === 'expressway' || oneway,
          busOnlyLane: false,
          spawnRateForward: 0,
          spawnRateBackward: 0,
          vehicleMix: { ...DEFAULT_VEHICLE_MIX },
          layerId,
        };
      }
    }
  }

  for (const n of Object.values(net.nodes)) {
    const inc = getIncidentEdges(net, n.id, 0);
    if (inc.length === 1) {
      n.kind = 'portal';
      const e = inc[0];
      if (e.fromNodeId === n.id) e.spawnRateForward = 420;
      else if (e.lanesBackward > 0) e.spawnRateBackward = 420;
    } else if (inc.length >= 4) n.control = 'signal';
    else if (inc.length === 3) n.control = 'yield';
  }
  refreshNetworkConnections(net, false);

  return {
    net,
    stats: {
      nodes: Object.keys(net.nodes).length,
      edges: Object.keys(net.edges).length,
      ways: wayCount,
    },
  };
}

/** Parses raw `.osm` XML export (from OpenStreetMap / JOSM / Overpass) offline directly in browser */
export function importRoadsFromOsmXml(
  xmlText: string,
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] }
): { net: ShirazNetwork; stats: { nodes: number; edges: number; ways: number } } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const elements: Array<OsmElementNode | OsmElementWay> = [];

  doc.querySelectorAll('node').forEach((nd) => {
    const id = Number(nd.getAttribute('id'));
    const lat = Number(nd.getAttribute('lat'));
    const lon = Number(nd.getAttribute('lon'));
    if (Number.isFinite(id) && Number.isFinite(lat) && Number.isFinite(lon)) {
      elements.push({ type: 'node', id, lat, lon });
    }
  });

  doc.querySelectorAll('way').forEach((wy) => {
    const id = Number(wy.getAttribute('id'));
    const nodes: number[] = [];
    const tags: Record<string, string> = {};
    wy.querySelectorAll('nd').forEach((r) => {
      const ref = Number(r.getAttribute('ref'));
      if (Number.isFinite(ref)) nodes.push(ref);
    });
    wy.querySelectorAll('tag').forEach((t) => {
      const k = t.getAttribute('k');
      const v = t.getAttribute('v');
      if (k && v !== null) tags[k] = v;
    });
    if (tags.highway && nodes.length >= 2) {
      elements.push({ type: 'way', id, nodes, tags });
    }
  });

  if (elements.length === 0) throw new Error('هیچ معبری در فایل OSM پیدا نشد');

  return buildNetworkFromOverpassElements(
    elements,
    {
      id: 'imported_osm',
      name: 'شبکه واقعی شیراز (فایل OSM)',
      description: 'واردشده از فایل .osm با عرض واقعی معابر',
    },
    preserveContext
  );
}
