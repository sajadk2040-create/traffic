import { getEdgeCurve, quadPoint, sToT } from './geometry';
import {
  TRANSIT_MODE_META,
  type Point2D,
  type RoadSegmentModifier,
  type ShirazNetwork,
  type TransitBayDefaults,
  type TransitDirectionBranch,
  type TransitMode,
  type TransitRouteSpec,
  type TransitStopKind,
  type TransitStopSpec,
} from './types';

/** Phase AF: Global default recessed bay specs per transit mode (overridable globally & per stop). */
export const DEFAULT_TRANSIT_BAY_SETTINGS: Partial<Record<TransitMode, TransitBayDefaults>> = {
  bus: { enabled: true, extraWidth: 3.0, singleLengthM: 26, sharedLengthM: 40, taperInM: 10, taperOutM: 10, mergeDistM: 22, fillColor: 'rgba(254, 226, 226, 0.92)', borderColor: '#dc2626', dashColor: '#f59e0b' },
  brt: { enabled: true, extraWidth: 3.2, singleLengthM: 32, sharedLengthM: 48, taperInM: 12, taperOutM: 12, mergeDistM: 26, fillColor: 'rgba(255, 237, 213, 0.92)', borderColor: '#ea580c', dashColor: '#f59e0b' },
  midibus: { enabled: false, extraWidth: 2.6, singleLengthM: 18, sharedLengthM: 28, taperInM: 7, taperOutM: 7, mergeDistM: 18, fillColor: 'rgba(207, 250, 254, 0.92)', borderColor: '#0891b2', dashColor: '#0e7490' },
  van: { enabled: false, extraWidth: 2.4, singleLengthM: 14, sharedLengthM: 22, taperInM: 6, taperOutM: 6, mergeDistM: 16, fillColor: 'rgba(237, 233, 254, 0.92)', borderColor: '#7c3aed', dashColor: '#6d28d9' },
  shared_taxi: { enabled: false, extraWidth: 2.3, singleLengthM: 14, sharedLengthM: 22, taperInM: 6, taperOutM: 6, mergeDistM: 16, fillColor: 'rgba(254, 249, 195, 0.92)', borderColor: '#ca8a04', dashColor: '#a16207' },
};

export function getTransitBayDefaults(net: ShirazNetwork, mode: TransitMode): TransitBayDefaults {
  const base = DEFAULT_TRANSIT_BAY_SETTINGS[mode] ?? DEFAULT_TRANSIT_BAY_SETTINGS.bus!;
  const ov = net.transitBayDefaults?.[mode];
  return ov ? { ...base, ...ov } : { ...base };
}

function formatSharedBayLabel(net: ShirazNetwork, stopIds: string[]): string {
  const lineNums = new Set<string>();
  for (const sid of stopIds) {
    const st = net.transitStops?.[sid];
    if (!st) continue;
    for (const rid of st.routeIds ?? []) {
      const rt = net.transitRoutes?.[rid];
      if (rt) lineNums.add(extractLineNumber(rt));
    }
  }
  const arr = Array.from(lineNums);
  if (arr.length === 0) return 'خلیج ایستگاه اتوبوس';
  if (arr.length === 1) return `خلیج خط ${arr[0]}`;
  return `خلیج مشترک: ${arr.join('، ')}`;
}

function findNearestEdgeStation(
  net: ShirazNetwork,
  pt: Point2D,
  hintEdgeIds?: string[]
): { edgeId: string; stationM: number; lenM: number; side: 1 | -1; dist: number } | null {
  let best: { edgeId: string; stationM: number; lenM: number; side: 1 | -1; dist: number } | null = null;
  const edgeList =
    hintEdgeIds && hintEdgeIds.length > 0
      ? hintEdgeIds.map((id) => net.edges[id]).filter((e): e is NonNullable<typeof e> => Boolean(e && !e.closed))
      : Object.values(net.edges).filter((e) => !e.closed);
  const candidates = edgeList.length > 0 ? edgeList : Object.values(net.edges).filter((e) => !e.closed);

  for (const e of candidates) {
    const c = getEdgeCurve(e, net.nodes);
    if (!c || c.length < 18) continue;
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const qp = quadPoint(c.p0, c.p1, c.p2, t);
      const d = Math.hypot(pt.x - qp.x, pt.y - qp.y);
      if (!best || d < best.dist) {
        const qpNext = quadPoint(c.p0, c.p1, c.p2, Math.min(1, t + 0.02));
        const tx = qpNext.x - qp.x;
        const ty = qpNext.y - qp.y;
        const cross = tx * (pt.y - qp.y) - ty * (pt.x - qp.x);
        const side: 1 | -1 = cross >= 0 ? 1 : -1;
        best = {
          edgeId: e.id,
          stationM: Math.max(0, Math.min(c.length, t * c.length)),
          lenM: c.length,
          side,
          dist: d,
        };
      }
    }
  }
  return best;
}

/**
 * Ensures a single deduplicated `bus_bay` modifier on the nearest road edge for `stop`.
 * If another stop/line already created a bay on the same edge & side within `mergeDistM`,
 * both stops share that single modifier (reference-counted & auto-expanded unless locked).
 */
export function ensureBusBayForStop(
  net: ShirazNetwork,
  stop: TransitStopSpec,
  opts?: { force?: boolean }
): { edgeId: string; modifierId: string; merged: boolean } | null {
  if (stop.kind === 'dock_station' || stop.mode === 'metro') return null;
  if (stop.useBusBay === false && !opts?.force) return null;

  const def = getTransitBayDefaults(net, stop.mode);
  const route = stop.routeIds?.[0] ? net.transitRoutes?.[stop.routeIds[0]] : undefined;
  const snap = findNearestEdgeStation(net, { x: stop.x, y: stop.y }, route?.edgeIds);
  if (!snap) return null;

  const edge = net.edges[snap.edgeId];
  if (!edge) return null;
  if (!edge.modifiers) edge.modifiers = [];

  const ov = stop.customBayOverride;
  const reqLen = ov?.lengthM ?? def.singleLengthM;
  const reqWidth = ov?.extraWidth ?? def.extraWidth;
  const reqTin = ov?.taperInM ?? def.taperInM;
  const reqTout = ov?.taperOutM ?? def.taperOutM;
  const safeMargin = 6;
  const maxUsable = Math.max(12, snap.lenM - safeMargin * 2);

  // Deduplication check: reuse an existing `bus_bay` on the SAME edge & side within mergeDistM,
  // OR any existing `bus_bay` whose world point is within `mergeDistM` (e.g. converging lines at a terminal node!).
  let existing = edge.modifiers.find((m) => {
    if (m.kind !== 'bus_bay') return false;
    if (m.side !== snap.side && m.side !== 'both') return false;
    const center = (m.startM + m.endM) * 0.5;
    return (
      Math.abs(center - snap.stationM) <= def.mergeDistM ||
      (snap.stationM >= m.startM - 4 && snap.stationM <= m.endM + 4)
    );
  });
  let targetEdge = edge;
  let targetLenM = snap.lenM;
  if (!existing && net.transitStops) {
    for (const other of Object.values(net.transitStops)) {
      if (other.id === stop.id || !other.bayEdgeId || !other.bayModifierId) continue;
      if (Math.hypot(other.x - stop.x, other.y - stop.y) <= def.mergeDistM) {
        const oe = net.edges[other.bayEdgeId];
        const om = oe?.modifiers?.find((m) => m.id === other.bayModifierId);
        if (oe && om && om.kind === 'bus_bay') {
          existing = om;
          targetEdge = oe;
          targetLenM = getEdgeCurve(oe, net.nodes)?.length ?? snap.lenM;
          break;
        }
      }
    }
  }
  const targetMaxUsable = Math.max(12, targetLenM - safeMargin * 2);

  if (existing) {
    if (!existing.linkedStopIds) existing.linkedStopIds = [];
    if (!existing.linkedStopIds.includes(stop.id)) existing.linkedStopIds.push(stop.id);
    existing.label = formatSharedBayLabel(net, existing.linkedStopIds);
    // Auto-expand shared bay ONLY if size is not manually locked/customized
    if (!existing.lockSize && existing.sizeSource !== 'custom' && existing.linkedStopIds.length >= 2) {
      const targetSpan = Math.min(targetMaxUsable, Math.max(existing.endM - existing.startM, def.sharedLengthM));
      const mid = (existing.startM + existing.endM) * 0.5;
      const startM = Math.max(safeMargin, Math.min(targetLenM - safeMargin - targetSpan, mid - targetSpan * 0.5));
      existing.startM = Math.round(startM * 10) / 10;
      existing.endM = Math.round((startM + targetSpan) * 10) / 10;
    }
    stop.hasBay = true;
    stop.useBusBay = true;
    stop.bayEdgeId = targetEdge.id;
    stop.bayModifierId = existing.id;
    stop.bayStationM = Math.round(((existing.startM + existing.endM) * 0.5) * 10) / 10;
    return { edgeId: targetEdge.id, modifierId: existing.id, merged: true };
  }

  const span = Math.min(maxUsable, Math.max(10, reqLen));
  const startM = Math.max(safeMargin, Math.min(snap.lenM - safeMargin - span, snap.stationM - span * 0.5));
  const modId = `bay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const mod: RoadSegmentModifier = {
    id: modId,
    kind: 'bus_bay',
    side: snap.side,
    startM: Math.round(startM * 10) / 10,
    endM: Math.round((startM + span) * 10) / 10,
    extraWidth: reqWidth,
    taperInM: Math.min(reqTin, span * 0.4),
    taperOutM: Math.min(reqTout, span * 0.4),
    label: formatSharedBayLabel(net, [stop.id]),
    linkedStopIds: [stop.id],
    autoCreatedForTransit: true,
    sizeSource: ov ? 'custom' : 'default',
    lockSize: Boolean(ov?.lockSize),
    fillColor: ov?.fillColor ?? def.fillColor,
    borderColor: ov?.borderColor ?? def.borderColor,
    dashColor: ov?.dashColor ?? def.dashColor,
  };
  edge.modifiers.push(mod);

  stop.hasBay = true;
  stop.useBusBay = true;
  stop.bayEdgeId = edge.id;
  stop.bayModifierId = modId;
  stop.bayStationM = Math.round((mod.startM + mod.endM) * 0.5 * 10) / 10;
  return { edgeId: edge.id, modifierId: modId, merged: false };
}

/** Reference-counted cleanup: removes auto-created bay only when the LAST linked stop detaches. */
export function detachStopFromBusBay(net: ShirazNetwork, stopId: string): boolean {
  const stop = net.transitStops?.[stopId];
  if (!stop || !stop.bayEdgeId || !stop.bayModifierId) return false;
  const edge = net.edges[stop.bayEdgeId];
  if (edge?.modifiers) {
    const idx = edge.modifiers.findIndex((m) => m.id === stop.bayModifierId);
    if (idx >= 0) {
      const m = edge.modifiers[idx];
      if (m.linkedStopIds) {
        m.linkedStopIds = m.linkedStopIds.filter((id) => id !== stopId);
        if (m.linkedStopIds.length === 0 && m.autoCreatedForTransit) {
          edge.modifiers.splice(idx, 1);
        } else {
          m.label = formatSharedBayLabel(net, m.linkedStopIds);
        }
      }
    }
  }
  stop.bayEdgeId = undefined;
  stop.bayModifierId = undefined;
  stop.bayStationM = undefined;
  stop.hasBay = false;
  return true;
}

/** Updates one stop's custom bay dimensions/color/lock, OR resets to global defaults when `override === null`. */
export function updateStopBusBayOverride(
  net: ShirazNetwork,
  stopId: string,
  override: TransitStopSpec['customBayOverride'] | null
): boolean {
  const stop = net.transitStops?.[stopId];
  if (!stop) return false;
  stop.customBayOverride = override ?? undefined;
  if (!stop.bayEdgeId || !stop.bayModifierId) {
    const res = ensureBusBayForStop(net, stop, { force: true });
    return Boolean(res);
  }
  const edge = net.edges[stop.bayEdgeId];
  const mod = edge?.modifiers?.find((m) => m.id === stop.bayModifierId);
  if (!edge || !mod) return false;
  const c = getEdgeCurve(edge, net.nodes);
  const lenM = c?.length ?? 80;
  const def = getTransitBayDefaults(net, stop.mode);
  const isShared = (mod.linkedStopIds?.length ?? 0) >= 2;
  const targetLen = override?.lengthM ?? (isShared ? def.sharedLengthM : def.singleLengthM);
  const mid = (mod.startM + mod.endM) * 0.5;
  const span = Math.max(10, Math.min(lenM - 12, targetLen));
  const startM = Math.max(6, Math.min(lenM - 6 - span, mid - span * 0.5));
  mod.startM = Math.round(startM * 10) / 10;
  mod.endM = Math.round((startM + span) * 10) / 10;
  mod.extraWidth = override?.extraWidth ?? def.extraWidth;
  mod.taperInM = Math.min(override?.taperInM ?? def.taperInM, span * 0.4);
  mod.taperOutM = Math.min(override?.taperOutM ?? def.taperOutM, span * 0.4);
  mod.fillColor = override?.fillColor ?? def.fillColor;
  mod.borderColor = override?.borderColor ?? def.borderColor;
  mod.dashColor = override?.dashColor ?? def.dashColor;
  mod.sizeSource = override ? 'custom' : 'default';
  mod.lockSize = Boolean(override?.lockSize);
  return true;
}

/** One-click backfill: applies deduplicated recessed bays to existing stops without bays. */
export function applyBayDefaultsToAllStops(
  net: ShirazNetwork,
  modes?: TransitMode[]
): { created: number; merged: number } {
  const modeSet = modes ? new Set(modes) : null;
  let created = 0;
  let merged = 0;
  for (const st of Object.values(net.transitStops ?? {})) {
    if (!st.enabled || st.kind === 'dock_station' || st.mode === 'metro') continue;
    if (st.useBusBay === false) continue;
    if (modeSet && !modeSet.has(st.mode)) continue;
    if (!modeSet && !getTransitBayDefaults(net, st.mode).enabled) continue;
    if (st.bayModifierId) continue;
    const res = ensureBusBayForStop(net, st, { force: true });
    if (!res) continue;
    if (res.merged) merged++;
    else created++;
  }
  return { created, merged };
}

/** 16 high-contrast distinct colors so every individual transit route is visually unmistakable. */
export const TRANSIT_DISTINCT_PALETTE = [
  '#dc2626', '#2563eb', '#059669', '#d97706',
  '#7c3aed', '#0891b2', '#db2777', '#4f46e5',
  '#b45309', '#15803d', '#9333ea', '#0e7490',
  '#be123c', '#1d4ed8', '#65a30d', '#334155',
];

/** Returns a stable distinct color for a transit route (respects explicit color, else assigns unique palette slot). */
export function getDistinctRouteColor(route: TransitRouteSpec, indexFallback = 0): string {
  if (route.color && route.color.startsWith('#') && route.color !== TRANSIT_MODE_META[route.mode].color) {
    return route.color;
  }
  const h = Math.abs(route.id.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 11));
  return TRANSIT_DISTINCT_PALETTE[(indexFallback > 0 ? indexFallback : h) % TRANSIT_DISTINCT_PALETTE.length];
}

/** Auto-assigns unique distinct colors across ALL routes in the network (zero duplicate colors while <= 16 lines). */
export function assignDistinctTransitColors(net: ShirazNetwork): number {
  const routes = Object.values(net.transitRoutes ?? {});
  routes.forEach((r, i) => {
    r.color = TRANSIT_DISTINCT_PALETTE[i % TRANSIT_DISTINCT_PALETTE.length];
    if (!r.lineNumber) r.lineNumber = extractLineNumber(r);
  });
  return routes.length;
}

/** Normalizes Persian/Arabic digits & whitespace for duplicate line checks (`"۸۰"` === `"80"`). */
export function normalizeLineKey(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toLowerCase();
}

/** Finds an existing route with the exact same `(mode, lineNumber)` so every line stays uniquely numbered. */
export function findDuplicateLine(
  net: ShirazNetwork,
  mode: TransitMode,
  lineNumber: string,
  excludeRouteId?: string
): TransitRouteSpec | null {
  const key = normalizeLineKey(lineNumber);
  if (!key) return null;
  for (const r of Object.values(net.transitRoutes ?? {})) {
    if (excludeRouteId && r.id === excludeRouteId) continue;
    if (r.mode === mode && normalizeLineKey(extractLineNumber(r)) === key) {
      return r;
    }
  }
  return null;
}

/** Picks the first unused high-contrast color from the 16-slot palette so every new line looks distinct. */
export function suggestNextLineColor(net: ShirazNetwork): string {
  const used = new Set(
    Object.values(net.transitRoutes ?? {})
      .map((r) => r.color?.toLowerCase())
      .filter((c): c is string => Boolean(c))
  );
  for (const c of TRANSIT_DISTINCT_PALETTE) {
    if (!used.has(c.toLowerCase())) return c;
  }
  return TRANSIT_DISTINCT_PALETTE[Object.keys(net.transitRoutes ?? {}).length % TRANSIT_DISTINCT_PALETTE.length];
}

/** Returns the exact ordered stops exclusively assigned to a single route (origin -> intermediates -> destination). */
export function getOrderedRouteStops(net: ShirazNetwork, route: TransitRouteSpec): TransitStopSpec[] {
  const allStops = net.transitStops ?? {};
  const explicitIds = route.directions?.outbound.stopIds ?? [];
  const list: TransitStopSpec[] = [];
  const seen = new Set<string>();
  for (const sid of explicitIds) {
    const st = allStops[sid];
    if (st) { list.push(st); seen.add(sid); }
  }
  for (const st of Object.values(allStops)) {
    if (seen.has(st.id)) continue;
    if (st.routeIds?.includes(route.id)) {
      list.push(st);
      seen.add(st.id);
    }
  }
  if (list.length <= 1 || route.points.length < 2) return list;
  const idxOnPoly = (st: TransitStopSpec): number => {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < route.points.length; i++) {
      const d = Math.hypot(route.points[i].x - st.x, route.points[i].y - st.y);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    return bestI;
  };
  return list.sort((a, b) => {
    if (a.kind === 'origin_terminal' && b.kind !== 'origin_terminal') return -1;
    if (b.kind === 'origin_terminal' && a.kind !== 'origin_terminal') return 1;
    if (a.kind === 'dest_terminal' && b.kind !== 'dest_terminal') return 1;
    if (b.kind === 'dest_terminal' && a.kind !== 'dest_terminal') return -1;
    return idxOnPoly(a) - idxOnPoly(b);
  });
}

/** Removes a stop from a specific route (deletes the stop record if no other route references it). */
export function removeStopFromTransitRoute(net: ShirazNetwork, routeId: string, stopId: string): boolean {
  const route = net.transitRoutes?.[routeId];
  const st = net.transitStops?.[stopId];
  if (!route || !st) return false;
  if (route.directions?.outbound) {
    route.directions.outbound.stopIds = route.directions.outbound.stopIds.filter((id) => id !== stopId);
    if (route.directions.outbound.originTerminalId === stopId) route.directions.outbound.originTerminalId = undefined;
    if (route.directions.outbound.destTerminalId === stopId) route.directions.outbound.destTerminalId = undefined;
  }
  if (route.directions?.inbound) {
    route.directions.inbound.stopIds = route.directions.inbound.stopIds.filter((id) => id !== stopId);
  }
  const rem = (st.routeIds ?? []).filter((rid) => rid !== routeId);
  if (rem.length === 0) {
    detachStopFromBusBay(net, stopId);
    delete net.transitStops![stopId];
  } else {
    st.routeIds = rem;
  }
  return true;
}

/** Renames an existing stop or terminal cleanly. */
export function renameTransitStop(net: ShirazNetwork, stopId: string, nextName: string): boolean {
  const st = net.transitStops?.[stopId];
  if (!st || !nextName.trim()) return false;
  st.name = nextName.trim();
  return true;
}

/** Extracts compact line number badge (`"80"`, `"M1"`, `"BRT"`, `"T4"`) from route metadata or Persian name. */
export function extractLineNumber(route: TransitRouteSpec): string {
  if (route.lineNumber) return route.lineNumber;
  const faDigits = route.name.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const num = faDigits.match(/\d+/);
  const prefix =
    route.mode === 'metro' ? 'M' :
    route.mode === 'brt' ? 'B' :
    route.mode === 'midibus' ? 'MB' :
    route.mode === 'van' ? 'V' :
    route.mode === 'shared_taxi' ? 'T' :
    route.mode === 'ebike' ? 'EB' :
    route.mode === 'emoto' ? 'EM' : '';
  return num ? `${prefix}${num[0]}` : TRANSIT_MODE_META[route.mode].short;
}

export interface RouteOverlapPair {
  routeAId: string;
  routeAName: string;
  lineA: string;
  modeA: TransitMode;
  routeBId: string;
  routeBName: string;
  lineB: string;
  modeB: TransitMode;
  /** Distinct highlight color for this specific overlap pair */
  highlightColor: string;
  overlapM: number;
  overlapPct: number;
  sampleMid?: Point2D;
  /** Exact shared corridor points where both lines overlap */
  overlapPoints: Point2D[];
  /** Suggested alternative reroute polyline shifting the lower-hierarchy line away from overlap */
  altPathPoints: Point2D[];
  targetRerouteId: string;
  suggestedAction: 'parallel_offset' | 'curtail_to_hub' | 'feeder_perpendicular';
  recommendation: string;
}

export interface CoverageDesert {
  x: number;
  y: number;
  nearestStopM: number;
  roadDensity: number;
}

export interface TransitAnalysisResult {
  totalRoutes: number;
  totalStops: number;
  totalLengthKm: number;
  overlaps: RouteOverlapPair[];
  coveragePctAll: number;
  coveragePctByMode: Record<TransitMode, number>;
  deserts: CoverageDesert[];
  suggestions: string[];
}

const OVERLAP_COLORS = ['#e11d48', '#f59e0b', '#9333ea', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];

function resamplePolyline(points: Point2D[], stepM = 25): Point2D[] {
  if (points.length === 0) return [];
  if (points.length === 1) return [points[0]];
  const out: Point2D[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const segs = Math.max(1, Math.ceil(d / stepM));
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function polylineLen(points: Point2D[]): number {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return len;
}

/** Shifts a route corridor perpendicular away from shared overlap (or toward nearest desert / parallel road!). */
function buildAlternativePath(
  net: ShirazNetwork,
  targetRoute: TransitRouteSpec,
  sharedPts: Point2D[],
  deserts: CoverageDesert[]
): { pts: Point2D[]; action: RouteOverlapPair['suggestedAction'] } {
  const src = targetRoute.points;
  if (src.length < 2) return { pts: src, action: 'parallel_offset' };

  // Compute average tangent & perpendicular normal
  const p0 = src[0];
  const p1 = src[src.length - 1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  let nx = -dy / len;
  let ny = dx / len;

  // Bias shift side toward the highest-density uncovered desert if one exists!
  if (deserts.length > 0) {
    const d0 = deserts[0];
    const mx = (p0.x + p1.x) * 0.5;
    const my = (p0.y + p1.y) * 0.5;
    const sideDot = (d0.x - mx) * nx + (d0.y - my) * ny;
    if (sideDot < 0) { nx = -nx; ny = -ny; }
  }

  const shiftM = 180;
  const shifted = src.map((p) => {
    const inOverlap = sharedPts.some((sp) => Math.hypot(sp.x - p.x, sp.y - p.y) <= 95);
    if (!inOverlap) return { ...p };
    const candX = p.x + nx * shiftM;
    const candY = p.y + ny * shiftM;
    // Gently pull candidate toward nearest active non-closed road node within 140m
    let bestX = candX, bestY = candY, bestD = 140;
    for (const n of Object.values(net.nodes)) {
      const dist = Math.hypot(n.x - candX, n.y - candY);
      if (dist < bestD) { bestD = dist; bestX = n.x; bestY = n.y; }
    }
    return { x: Math.round(bestX), y: Math.round(bestY) };
  });

  const action: RouteOverlapPair['suggestedAction'] =
    targetRoute.mode === 'van' || targetRoute.mode === 'shared_taxi' ? 'feeder_perpendicular' : 'parallel_offset';
  return { pts: shifted, action };
}

function makeRecommendation(a: TransitRouteSpec, b: TransitRouteSpec, pct: number, action: RouteOverlapPair['suggestedAction']): string {
  const rank: Record<TransitMode, number> = { metro: 8, brt: 7, bus: 6, midibus: 5, van: 4, shared_taxi: 3, emoto: 2, ebike: 1 };
  const hi = rank[a.mode] >= rank[b.mode] ? a : b;
  const lo = rank[a.mode] >= rank[b.mode] ? b : a;
  if (action === 'feeder_perpendicular' && (hi.mode === 'metro' || hi.mode === 'brt')) {
    return `همپوشانی ${pct}٪ با ${TRANSIT_MODE_META[hi.mode].label}: تبدیل «${lo.name}» به مسیر فیدر/جایگزین (خط‌چین سبز) برای تغذیه ایستگاه «${hi.name}» پیشنهاد می‌شود.`;
  }
  return `همپوشانی ${pct}٪: انحراف «${lo.name}» به مسیر جایگزین موازی (خط‌چین سبز) باعث کاهش تراکم و پوشش بیشتر مناطق کور می‌شود.`;
}

/**
 * Computes pairwise route overlap (corridor proximity <= corridorTolM), walk-shed city coverage
 * per mode & combined, distinct overlap highlight paths, and suggested alternative reroutes!
 */
export function analyzeTransitNetwork(
  net: ShirazNetwork,
  corridorTolM = 45,
  gridStepM = 160
): TransitAnalysisResult {
  const routes = Object.values(net.transitRoutes ?? {}).filter((r) => r.enabled && r.points.length >= 2);
  const stops = Object.values(net.transitStops ?? {}).filter((s) => s.enabled);

  const stepM = 25;
  const samples = new Map<string, Point2D[]>();
  const lengths = new Map<string, number>();
  let totalLengthM = 0;
  for (const r of routes) {
    samples.set(r.id, resamplePolyline(r.points, stepM));
    const l = polylineLen(r.points);
    lengths.set(r.id, l);
    totalLengthM += l;
  }

  // 1. Compute coverage & uncovered demand deserts first so reroute proposals steer toward real gaps!
  const nodes = Object.values(net.nodes);
  const coveragePctByMode: Record<TransitMode, number> = { metro: 0, brt: 0, bus: 0, midibus: 0, van: 0, shared_taxi: 0, ebike: 0, emoto: 0 };
  const deserts: CoverageDesert[] = [];
  let coveragePctAll = 0;

  if (nodes.length > 0 && (stops.length > 0 || routes.length > 0)) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const span = Math.max(maxX - minX, maxY - minY, 200);
    const adaptiveStep = Math.max(gridStepM, span / 24);
    const cells: Array<{ x: number; y: number; weight: number }> = [];
    for (let x = minX; x <= maxX; x += adaptiveStep) {
      for (let y = minY; y <= maxY; y += adaptiveStep) {
        let weight = 0;
        for (const n of nodes) {
          if (Math.abs(n.x - x) <= adaptiveStep && Math.abs(n.y - y) <= adaptiveStep) weight++;
        }
        if (weight > 0) cells.push({ x, y, weight });
      }
    }
    const totalWeight = Math.max(1, cells.reduce((s, c) => s + c.weight, 0));
    const modes: TransitMode[] = ['metro', 'brt', 'bus', 'midibus', 'van', 'shared_taxi', 'ebike', 'emoto'];
    let coveredWeightAll = 0;
    const modeCovered: Record<TransitMode, number> = { metro: 0, brt: 0, bus: 0, midibus: 0, van: 0, shared_taxi: 0, ebike: 0, emoto: 0 };
    for (const cell of cells) {
      let anyCov = false;
      let nearestAll = Infinity;
      for (const m of modes) {
        const radius = TRANSIT_MODE_META[m].walkShedM;
        const mStops = stops.filter((s) => s.mode === m);
        const mPts = mStops.length > 0 ? mStops : routes.filter((r) => r.mode === m).flatMap((r) => samples.get(r.id) ?? []);
        let hit = false;
        for (const p of mPts) {
          const d = Math.hypot(cell.x - p.x, cell.y - p.y);
          if (d < nearestAll) nearestAll = d;
          if (d <= radius) { hit = true; break; }
        }
        if (hit) { modeCovered[m] += cell.weight; anyCov = true; }
      }
      if (anyCov) coveredWeightAll += cell.weight;
      else deserts.push({ x: Math.round(cell.x), y: Math.round(cell.y), nearestStopM: Number.isFinite(nearestAll) ? Math.round(nearestAll) : 9999, roadDensity: cell.weight });
    }
    coveragePctAll = Math.round((coveredWeightAll / totalWeight) * 100);
    for (const m of modes) coveragePctByMode[m] = Math.round((modeCovered[m] / totalWeight) * 100);
    deserts.sort((a, b) => b.roadDensity - a.roadDensity || b.nearestStopM - a.nearestStopM);
  }

  // 2. Pairwise overlap detection + distinct highlight colors + alternative reroutes
  const rank: Record<TransitMode, number> = { metro: 8, brt: 7, bus: 6, midibus: 5, van: 4, shared_taxi: 3, emoto: 2, ebike: 1 };
  const overlaps: RouteOverlapPair[] = [];
  let ovColorIdx = 0;
  for (let i = 0; i < routes.length; i++) {
    for (let j = i + 1; j < routes.length; j++) {
      const a = routes[i];
      const b = routes[j];
      const ptsA = samples.get(a.id) ?? [];
      const ptsB = samples.get(b.id) ?? [];
      const shorterPts = ptsA.length <= ptsB.length ? ptsA : ptsB;
      const longerPts = ptsA.length <= ptsB.length ? ptsB : ptsA;
      const hitPts: Point2D[] = [];
      for (const p of shorterPts) {
        let close = false;
        for (const q of longerPts) {
          if (Math.abs(p.x - q.x) <= corridorTolM && Math.abs(p.y - q.y) <= corridorTolM) {
            if (Math.hypot(p.x - q.x, p.y - q.y) <= corridorTolM) { close = true; break; }
          }
        }
        if (close) hitPts.push(p);
      }
      const overlapM = Math.min(Math.min(lengths.get(a.id) ?? 0, lengths.get(b.id) ?? 0), hitPts.length * stepM);
      const minLen = Math.max(1, Math.min(lengths.get(a.id) ?? 1, lengths.get(b.id) ?? 1));
      const overlapPct = Math.round((overlapM / minLen) * 100);
      if (overlapPct >= 20 && overlapM >= 60) {
        const lower = rank[a.mode] >= rank[b.mode] ? b : a;
        const alt = buildAlternativePath(net, lower, hitPts, deserts);
        overlaps.push({
          routeAId: a.id,
          routeAName: a.name,
          lineA: extractLineNumber(a),
          modeA: a.mode,
          routeBId: b.id,
          routeBName: b.name,
          lineB: extractLineNumber(b),
          modeB: b.mode,
          highlightColor: OVERLAP_COLORS[ovColorIdx++ % OVERLAP_COLORS.length],
          overlapM: Math.round(overlapM),
          overlapPct,
          sampleMid: hitPts[Math.floor(hitPts.length * 0.5)],
          overlapPoints: hitPts,
          altPathPoints: alt.pts,
          targetRerouteId: lower.id,
          suggestedAction: alt.action,
          recommendation: makeRecommendation(a, b, overlapPct, alt.action),
        });
      }
    }
  }
  overlaps.sort((x, y) => y.overlapPct - x.overlapPct || y.overlapM - x.overlapM);

  const suggestions: string[] = [];
  if (overlaps.length > 0) {
    suggestions.push(`${overlaps.length} جفت مسیر دارای همپوشانی بالای ۲۰٪ هستند؛ بیشترین تداخل: ${overlaps[0].overlapPct}٪ (${overlaps[0].lineA} ↔ ${overlaps[0].lineB}).`);
  }
  if (coveragePctAll < 65 && deserts.length > 0) {
    suggestions.push(`پوشش فعلی ${coveragePctAll}٪ است؛ ${deserts.length} نقطه کور شناسایی شد. پیشنهاد: گسترش میدل‌باس یا ون به متراکم‌ترین نقطه کور.`);
  }

  return {
    totalRoutes: routes.length,
    totalStops: stops.length,
    totalLengthKm: Number((totalLengthM / 1000).toFixed(2)),
    overlaps,
    coveragePctAll,
    coveragePctByMode,
    deserts: deserts.slice(0, 6),
    suggestions,
  };
}

/** Applies a suggested alternative reroute safely (backing up original points for 1-click revert). */
export function applySuggestedReroute(
  net: ShirazNetwork,
  routeId: string,
  newPoints: Point2D[]
): boolean {
  const r = net.transitRoutes?.[routeId];
  if (!r || newPoints.length < 2) return false;
  if (!r.originalPoints) r.originalPoints = r.points.map((p) => ({ ...p }));
  r.points = newPoints.map((p) => ({ ...p }));
  r.edgeIds = undefined; // re-snap cleanly along the new corridor
  return true;
}

export function revertSuggestedReroute(net: ShirazNetwork, routeId: string): boolean {
  const r = net.transitRoutes?.[routeId];
  if (!r || !r.originalPoints) return false;
  r.points = r.originalPoints.map((p) => ({ ...p }));
  r.originalPoints = undefined;
  r.edgeIds = undefined;
  return true;
}

export interface RoadSnappedPathResult {
  edgeIds: string[];
  dirPairs: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }>;
  points: Point2D[];
  snappedWaypoints: Point2D[];
  lengthM: number;
  snapped: boolean;
}

/** Finds the closest connected road node to a clicked world point. */
export function snapPointToNearestNode(net: ShirazNetwork, pt: Point2D): string | null {
  let bestId: string | null = null;
  let bestD = Infinity;
  for (const n of Object.values(net.nodes)) {
    const d = Math.hypot(n.x - pt.x, n.y - pt.y);
    if (d < bestD) {
      bestD = d;
      bestId = n.id;
    }
  }
  return bestId;
}

/** Samples smooth curved world points along an ordered sequence of `{ edgeId, dir }` pairs. */
export function sampleEdgeChainPoints(
  net: ShirazNetwork,
  chain: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }>,
  samplesPerEdge = 6
): { points: Point2D[]; lengthM: number } {
  const pts: Point2D[] = [];
  let lengthM = 0;
  for (const seg of chain) {
    const e = net.edges[seg.edgeId];
    if (!e) continue;
    const curve = getEdgeCurve(e, net.nodes);
    if (!curve) continue;
    lengthM += curve.length;
    for (let s = 0; s <= samplesPerEdge; s++) {
      const tRaw = s / samplesPerEdge;
      const t = seg.dir === 'fwd' ? tRaw : 1 - tRaw;
      const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(prev.x - p.x, prev.y - p.y) > 2) {
        pts.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
      }
    }
  }
  return { points: pts, lengthM: Math.round(lengthM) };
}

function dijkstraNodes(
  net: ShirazNetwork,
  fromId: string,
  toId: string,
  allowIgnoreOneway: boolean,
  preferArterials: boolean
): Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> | null {
  if (fromId === toId) return [];
  // Build lightweight adjacency once per leg
  const adj = new Map<string, Array<{ to: string; edgeId: string; dir: 'fwd' | 'bwd'; cost: number }>>();
  const push = (u: string, v: string, edgeId: string, dir: 'fwd' | 'bwd', cost: number) => {
    let arr = adj.get(u);
    if (!arr) { arr = []; adj.set(u, arr); }
    arr.push({ to: v, edgeId, dir, cost });
  };
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const nA = net.nodes[e.fromNodeId];
    const nB = net.nodes[e.toNodeId];
    if (!nA || !nB) continue;
    const curve = getEdgeCurve(e, net.nodes);
    const len = Math.max(10, curve?.length ?? Math.hypot(nB.x - nA.x, nB.y - nA.y));
    const totalLanes = Math.max(1, e.lanesForward + e.lanesBackward);
    const roadPenalty = preferArterials
      ? totalLanes >= 4 ? 0.85 : totalLanes >= 2 ? 1.0 : 1.45
      : 1.0;
    const cost = len * roadPenalty;
    if (e.lanesForward > 0 || allowIgnoreOneway) {
      push(e.fromNodeId, e.toNodeId, e.id, 'fwd', cost * (e.lanesForward > 0 ? 1 : 1.8));
    }
    if (e.lanesBackward > 0 || allowIgnoreOneway) {
      push(e.toNodeId, e.fromNodeId, e.id, 'bwd', cost * (e.lanesBackward > 0 ? 1 : 1.8));
    }
  }

  const dist = new Map<string, number>([[fromId, 0]]);
  const prev = new Map<string, { node: string; edgeId: string; dir: 'fwd' | 'bwd' }>();
  const visited = new Set<string>();
  const pq: Array<{ id: string; d: number }> = [{ id: fromId, d: 0 }];

  while (pq.length > 0) {
    let bestI = 0;
    for (let i = 1; i < pq.length; i++) if (pq[i].d < pq[bestI].d) bestI = i;
    const cur = pq.splice(bestI, 1)[0];
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    if (cur.id === toId) break;
    const edges = adj.get(cur.id);
    if (!edges) continue;
    for (const nx of edges) {
      if (visited.has(nx.to)) continue;
      const nd = cur.d + nx.cost;
      if (nd < (dist.get(nx.to) ?? Infinity)) {
        dist.set(nx.to, nd);
        prev.set(nx.to, { node: cur.id, edgeId: nx.edgeId, dir: nx.dir });
        pq.push({ id: nx.to, d: nd });
      }
    }
  }

  if (!prev.has(toId)) return null;
  const rev: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> = [];
  let walk = toId;
  while (walk !== fromId) {
    const p = prev.get(walk);
    if (!p) return null;
    rev.push({ edgeId: p.edgeId, dir: p.dir });
    walk = p.node;
  }
  return rev.reverse();
}

/**
 * Snaps arbitrary waypoints onto the real Shiraz road graph via Dijkstra and samples smooth curved
 * `quadPoint` coordinates along every traversed road edge (zero straight diagonal shortcuts!).
 */
export function computeRoadSnappedTransitPath(
  net: ShirazNetwork,
  waypoints: Point2D[],
  opts: { allowIgnoreOneway?: boolean; preferArterials?: boolean } = {}
): RoadSnappedPathResult {
  if (waypoints.length < 2) {
    return { edgeIds: [], dirPairs: [], points: waypoints, snappedWaypoints: waypoints, lengthM: 0, snapped: false };
  }
  const nodeIds = waypoints.map((w) => snapPointToNearestNode(net, w)).filter((x): x is string => Boolean(x));
  if (nodeIds.length < 2) {
    return { edgeIds: [], dirPairs: [], points: waypoints, snappedWaypoints: waypoints, lengthM: Math.round(polylineLen(waypoints)), snapped: false };
  }

  const allPairs: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> = [];
  let anyUnsnapped = false;
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const a = nodeIds[i];
    const b = nodeIds[i + 1];
    if (a === b) continue;
    let leg = dijkstraNodes(net, a, b, Boolean(opts.allowIgnoreOneway), opts.preferArterials ?? true);
    if (!leg) {
      // Fall back to undirected path so disconnected one-way fragments still link cleanly
      leg = dijkstraNodes(net, a, b, true, opts.preferArterials ?? true);
    }
    if (!leg) {
      anyUnsnapped = true;
      continue;
    }
    for (const seg of leg) {
      if (allPairs[allPairs.length - 1]?.edgeId !== seg.edgeId) {
        allPairs.push(seg);
      }
    }
  }

  const snappedWaypoints = nodeIds.map((id) => ({ x: net.nodes[id].x, y: net.nodes[id].y }));
  if (allPairs.length === 0) {
    return { edgeIds: [], dirPairs: [], points: snappedWaypoints, snappedWaypoints, lengthM: Math.round(polylineLen(snappedWaypoints)), snapped: false };
  }

  const { points, lengthM } = sampleEdgeChainPoints(net, allPairs, 6);
  return {
    edgeIds: allPairs.map((p) => p.edgeId),
    dirPairs: allPairs,
    points,
    snappedWaypoints,
    lengthM,
    snapped: !anyUnsnapped && points.length >= 2,
  };
}

/** Ensures a stop record is attached to a route with proper terminal/stop kind. */
export function addStopToTransitRoute(
  net: ShirazNetwork,
  routeId: string,
  x: number,
  y: number,
  name: string,
  kind: TransitStopKind = 'stop',
  opts?: { createBay?: boolean; customBayOverride?: TransitStopSpec['customBayOverride'] }
): TransitStopSpec | null {
  const route = net.transitRoutes?.[routeId];
  if (!route) return null;
  if (!net.transitStops) net.transitStops = {};
  // Snap stop onto nearest point of the route polyline for crisp placement
  let sx = x;
  let sy = y;
  let bestD = Infinity;
  for (const p of route.points) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; sx = p.x; sy = p.y; }
  }
  const sid = `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const wantBay =
    opts?.createBay !== undefined
      ? opts.createBay
      : net.autoCreateBusBays !== undefined
      ? net.autoCreateBusBays && getTransitBayDefaults(net, route.mode).enabled
      : getTransitBayDefaults(net, route.mode).enabled;
  const stop: TransitStopSpec = {
    id: sid,
    name: name.trim() || `ایستگاه ${extractLineNumber(route)}`,
    mode: route.mode,
    kind,
    side: 'right',
    hasShelter: route.mode === 'brt' || route.mode === 'metro' || kind !== 'stop',
    hasBay: wantBay,
    useBusBay: wantBay,
    customBayOverride: opts?.customBayOverride,
    x: Math.round(sx * 10) / 10,
    y: Math.round(sy * 10) / 10,
    routeIds: [routeId],
    boardingsPerHr: route.mode === 'metro' ? 420 : route.mode === 'brt' ? 210 : 80,
    enabled: true,
  };
  net.transitStops[sid] = stop;
  if (route.directions?.outbound) {
    if (!route.directions.outbound.stopIds.includes(sid)) {
      route.directions.outbound.stopIds.push(sid);
    }
    // Re-sort stopIds along the route polyline so origin stays first and destination stays last
    route.directions.outbound.stopIds = getOrderedRouteStops(net, route).map((s) => s.id);
    if (kind === 'origin_terminal') route.directions.outbound.originTerminalId = sid;
    if (kind === 'dest_terminal') route.directions.outbound.destTerminalId = sid;
  }
  if (wantBay) {
    ensureBusBayForStop(net, stop);
  }
  return stop;
}

/** Creates a brand-new road-snapped fixed-line transit route with origin/dest terminals & optional intermediate stops! */
export function createOrUpdateCustomTransitRoute(
  net: ShirazNetwork,
  input: {
    id?: string;
    mode: TransitMode;
    lineNumber: string;
    name: string;
    color?: string;
    headwayMin: number;
    dwellSec?: number;
    waypoints: Point2D[];
    stopNames?: string[];
  }
): { route: TransitRouteSpec; snapped: boolean; stopsCreated: number } | null {
  if (TRANSIT_MODE_META[input.mode].family === 'station_dock') return null;
  if (input.waypoints.length < 2) return null;
  if (!net.transitRoutes) net.transitRoutes = {};
  if (!net.transitStops) net.transitStops = {};

  const res = computeRoadSnappedTransitPath(net, input.waypoints, {
    allowIgnoreOneway: input.mode === 'metro',
    preferArterials: input.mode === 'metro' || input.mode === 'brt' || input.mode === 'bus',
  });
  const id = input.id || `tr_${input.mode}_${input.lineNumber.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '') || 'x'}_${Date.now().toString(36).slice(-4)}`;
  const meta = TRANSIT_MODE_META[input.mode];
  const color = input.color || TRANSIT_DISTINCT_PALETTE[Object.keys(net.transitRoutes).length % TRANSIT_DISTINCT_PALETTE.length];

  const stopIds: string[] = [];
  let originTerminalId: string | undefined;
  let destTerminalId: string | undefined;

  res.snappedWaypoints.forEach((pt, idx) => {
    const isOrigin = idx === 0;
    const isDest = idx === res.snappedWaypoints.length - 1;
    const kind: TransitStopKind = isOrigin ? 'origin_terminal' : isDest ? 'dest_terminal' : 'stop';
    const label =
      input.stopNames?.[idx]?.trim() ||
      (isOrigin ? `پایانه مبدأ ${input.lineNumber}` : isDest ? `پایانه مقصد ${input.lineNumber}` : `ایستگاه ${idx} خط ${input.lineNumber}`);
    const sid = `${id}_st_${idx}`;
    net.transitStops![sid] = {
      id: sid,
      name: label,
      mode: input.mode,
      kind,
      side: 'right',
      hasShelter: isOrigin || isDest || input.mode === 'brt' || input.mode === 'metro',
      hasBay: input.mode === 'bus' || input.mode === 'brt',
      x: Math.round(pt.x * 10) / 10,
      y: Math.round(pt.y * 10) / 10,
      routeIds: [id],
      boardingsPerHr: input.mode === 'metro' ? 420 : input.mode === 'brt' ? 210 : 85,
      enabled: true,
    };
    stopIds.push(sid);
    if (isOrigin) originTerminalId = sid;
    if (isDest) destTerminalId = sid;
  });

  const outbound: TransitDirectionBranch = {
    originTerminalId,
    destTerminalId,
    waypoints: res.snappedWaypoints,
    edgeIds: res.edgeIds,
    stopIds,
    points: res.points,
  };

  const route: TransitRouteSpec = {
    id,
    name: input.name.trim() || `${meta.label} خط ${input.lineNumber}`,
    lineNumber: input.lineNumber.trim() || meta.short,
    mode: input.mode,
    color,
    points: res.points,
    edgeIds: res.edgeIds,
    directions: { outbound },
    headwayMin: Math.max(1, input.headwayMin || 8),
    dwellSec: Math.max(2, input.dwellSec ?? (input.mode === 'brt' || input.mode === 'bus' ? 8 : 5)),
    capacity: meta.capacity,
    enabled: true,
  };
  net.transitRoutes[id] = route;
  return { route, snapped: res.snapped, stopsCreated: stopIds.length };
}

/** Synthesizes the road-snapped inbound (return) direction branch respecting real one-way streets! */
export function reverseRouteToInbound(net: ShirazNetwork, routeId: string): boolean {
  const route = net.transitRoutes?.[routeId];
  if (!route) return false;
  const srcWps = route.directions?.outbound.waypoints ?? [route.points[0], route.points[route.points.length - 1]];
  const revWps = [...srcWps].reverse();
  const res = computeRoadSnappedTransitPath(net, revWps, {
    allowIgnoreOneway: route.mode === 'metro',
    preferArterials: route.mode === 'metro' || route.mode === 'brt' || route.mode === 'bus',
  });
  if (res.points.length < 2) return false;
  const ob = route.directions?.outbound;
  route.directions = {
    outbound: ob ?? {
      waypoints: srcWps,
      edgeIds: route.edgeIds ?? [],
      stopIds: [],
      points: route.points,
    },
    inbound: {
      originTerminalId: ob?.destTerminalId,
      destTerminalId: ob?.originTerminalId,
      waypoints: res.snappedWaypoints,
      edgeIds: res.edgeIds,
      stopIds: [...(ob?.stopIds ?? [])].reverse(),
      points: res.points,
    },
  };
  return true;
}

/** Adds an extensible shared electric bike or e-moto docking/charging station. */
export function addDockStation(
  net: ShirazNetwork,
  mode: 'ebike' | 'emoto',
  x: number,
  y: number,
  name: string,
  capacity = 10,
  available = 6
): TransitStopSpec {
  if (!net.transitStops) net.transitStops = {};
  const id = `dock_${mode}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const st: TransitStopSpec = {
    id,
    name: name.trim() || (mode === 'ebike' ? 'ایستگاه دوچرخه برقی' : 'ایستگاه موتور برقی'),
    mode,
    kind: 'dock_station',
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    dockInfo: {
      capacity: Math.max(1, capacity),
      available: Math.max(0, Math.min(capacity, available)),
      chargingBays: Math.ceil(capacity * 0.5),
    },
    boardingsPerHr: mode === 'ebike' ? 35 : 22,
    enabled: true,
  };
  net.transitStops[id] = st;
  return st;
}

/** Detects multi-route transfer hubs where 2+ distinct fixed-line routes meet within `tolM`. */
export function detectTransferHubs(net: ShirazNetwork, tolM = 45): Array<{ x: number; y: number; routeIds: string[]; colors: string[] }> {
  const stops = Object.values(net.transitStops ?? {}).filter((s) => s.enabled && s.kind !== 'dock_station');
  const hubs: Array<{ x: number; y: number; routeIds: Set<string>; colors: Set<string> }> = [];
  for (const s of stops) {
    const rId = s.routeIds?.[0];
    const col = rId && net.transitRoutes?.[rId] ? getDistinctRouteColor(net.transitRoutes[rId]) : TRANSIT_MODE_META[s.mode].color;
    const hit = hubs.find((h) => Math.hypot(h.x - s.x, h.y - s.y) <= tolM);
    if (hit) {
      if (rId) hit.routeIds.add(rId);
      hit.colors.add(col);
    } else {
      hubs.push({ x: s.x, y: s.y, routeIds: new Set(rId ? [rId] : []), colors: new Set([col]) });
    }
  }
  return hubs
    .filter((h) => h.routeIds.size >= 2)
    .map((h) => ({ x: h.x, y: h.y, routeIds: Array.from(h.routeIds), colors: Array.from(h.colors) }));
}

/**
 * Generates a clearly marked road-snapped demo transit network (Metro, BRT, Bus 80, Midibus, Van, Shared Taxi)
 * routed along REAL curved Shiraz streets via Dijkstra + 2 demo e-bike/e-moto charging docks!
 */
export function buildDemoTransitIntoNetwork(net: ShirazNetwork): { routesAdded: number; stopsAdded: number } {
  const nodes = Object.values(net.nodes);
  if (nodes.length < 2) return { routesAdded: 0, stopsAdded: 0 };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = Math.max(250, (maxX - minX) * 0.44);
  const ry = Math.max(250, (maxY - minY) * 0.44);

  if (!net.transitRoutes) net.transitRoutes = {};
  if (!net.transitStops) net.transitStops = {};
  for (const [id, r] of Object.entries(net.transitRoutes)) if (r.isDemo) delete net.transitRoutes[id];
  for (const [id, s] of Object.entries(net.transitStops)) if (s.isDemo) delete net.transitStops[id];

  const defs: Array<{
    id: string;
    name: string;
    lineNumber: string;
    mode: TransitMode;
    color: string;
    headwayMin: number;
    waypoints: Point2D[];
    stopNames: string[];
  }> = [
    {
      id: 'demo_tr_metro1',
      name: 'مترو خط ۱ (نمونه)',
      lineNumber: 'M1',
      mode: 'metro',
      color: '#dc2626',
      headwayMin: 6,
      waypoints: [
        { x: cx - rx * 0.92, y: cy - ry * 0.08 },
        { x: cx - rx * 0.35, y: cy - ry * 0.05 },
        { x: cx + rx * 0.25, y: cy + ry * 0.05 },
        { x: cx + rx * 0.92, y: cy + ry * 0.14 },
      ],
      stopNames: ['پایانه غرب مترو', 'ایستگاه نمازی/زند', 'ایستگاه ولی‌عصر', 'پایانه شرق مترو'],
    },
    {
      id: 'demo_tr_brt1',
      name: 'بی‌آرتی خط ۱ (نمونه)',
      lineNumber: 'B1',
      mode: 'brt',
      color: '#ea580c',
      headwayMin: 5,
      waypoints: [
        { x: cx - rx * 0.85, y: cy - ry * 0.06 },
        { x: cx - rx * 0.25, y: cy - ry * 0.02 },
        { x: cx + rx * 0.25, y: cy + ry * 0.07 },
        { x: cx + rx * 0.82, y: cy + ry * 0.16 },
      ],
      stopNames: ['پایانه BRT غرب', 'ایستگاه BRT مرکزی', 'ایستگاه BRT ستاد', 'پایانه BRT شرق'],
    },
    {
      id: 'demo_tr_bus80',
      name: 'اتوبوس خط ۸۰ (نمونه)',
      lineNumber: '80',
      mode: 'bus',
      color: '#2563eb',
      headwayMin: 8,
      waypoints: [
        { x: cx - rx * 0.72, y: cy - ry * 0.05 },
        { x: cx - rx * 0.1, y: cy + ry * 0.02 },
        { x: cx + rx * 0.45, y: cy + ry * 0.35 },
        { x: cx + rx * 0.76, y: cy + ry * 0.12 },
      ],
      stopNames: ['پایانه مبدأ خط ۸۰', 'ایستگاه ۸۰ مرکز', 'ایستگاه ۸۰ فرعی', 'پایانه مقصد خط ۸۰'],
    },
    {
      id: 'demo_tr_bus71',
      name: 'اتوبوس خط ۷۱ (نمونه)',
      lineNumber: '71',
      mode: 'bus',
      color: '#db2777',
      headwayMin: 10,
      waypoints: [
        { x: cx - rx * 0.52, y: cy - ry * 0.65 },
        { x: cx - rx * 0.12, y: cy - ry * 0.05 },
        { x: cx + rx * 0.18, y: cy + ry * 0.18 },
        { x: cx + rx * 0.62, y: cy + ry * 0.68 },
      ],
      stopNames: ['پایانه مبدأ خط ۷۱', 'ایستگاه ۷۱ شمال‌غرب', 'ایستگاه ۷۱ مرکز', 'پایانه مقصد خط ۷۱'],
    },
    {
      id: 'demo_tr_midi15',
      name: 'میدل‌باس ۱۵ (نمونه)',
      lineNumber: 'MB15',
      mode: 'midibus',
      color: '#0891b2',
      headwayMin: 10,
      waypoints: [
        { x: cx - rx * 0.18, y: cy - ry * 0.85 },
        { x: cx - rx * 0.08, y: cy },
        { x: cx + rx * 0.08, y: cy + ry * 0.82 },
      ],
      stopNames: ['پایانه میدل‌باس شمال', 'ایستگاه میدل‌باس مرکز', 'پایانه میدل‌باس جنوب'],
    },
    {
      id: 'demo_tr_van3',
      name: 'ون خط ۳ (نمونه)',
      lineNumber: 'V3',
      mode: 'van',
      color: '#7c3aed',
      headwayMin: 4,
      waypoints: [
        { x: cx + rx * 0.18, y: cy - ry * 0.68 },
        { x: cx + rx * 0.48, y: cy - ry * 0.12 },
        { x: cx + rx * 0.28, y: cy + ry * 0.62 },
      ],
      stopNames: ['پایانه ون شمال‌شرق', 'ایستگاه ون شرق', 'پایانه ون جنوب'],
    },
    {
      id: 'demo_tr_taxi4',
      name: 'تاکسی خطی ۴ (نمونه)',
      lineNumber: 'T4',
      mode: 'shared_taxi',
      color: '#ca8a04',
      headwayMin: 3,
      waypoints: [
        { x: cx - rx * 0.4, y: cy - ry * 0.03 },
        { x: cx + rx * 0.22, y: cy + ry * 0.05 },
        { x: cx + rx * 0.66, y: cy + ry * 0.15 },
      ],
      stopNames: ['پایانه تاکسی مرکز', 'ایستگاه تاکسی میانی', 'پایانه تاکسی شرق'],
    },
  ];

  let routesAdded = 0;
  let stopsAdded = 0;
  for (const d of defs) {
    const built = createOrUpdateCustomTransitRoute(net, {
      id: d.id,
      mode: d.mode,
      lineNumber: d.lineNumber,
      name: d.name,
      color: d.color,
      headwayMin: d.headwayMin,
      waypoints: d.waypoints,
      stopNames: d.stopNames,
    });
    if (!built) continue;
    built.route.isDemo = true;
    for (const sid of built.route.directions?.outbound.stopIds ?? []) {
      if (net.transitStops[sid]) net.transitStops[sid].isDemo = true;
    }
    stopsAdded += built.stopsCreated;
    routesAdded++;
  }

  // Also add 2 extensible electric micromobility dock stations (clearly marked demo!)
  const ebikeNode = snapPointToNearestNode(net, { x: cx - rx * 0.22, y: cy - ry * 0.04 });
  if (ebikeNode && net.nodes[ebikeNode]) {
    const eb = addDockStation(net, 'ebike', net.nodes[ebikeNode].x + 12, net.nodes[ebikeNode].y - 10, 'دوچرخه برقی مرکزی (نمونه)', 12, 8);
    eb.isDemo = true;
    stopsAdded++;
  }
  const emotoNode = snapPointToNearestNode(net, { x: cx + rx * 0.24, y: cy + ry * 0.08 });
  if (emotoNode && net.nodes[emotoNode]) {
    const em = addDockStation(net, 'emoto', net.nodes[emotoNode].x - 10, net.nodes[emotoNode].y + 12, 'موتور برقی شرق (نمونه)', 8, 5);
    em.isDemo = true;
    stopsAdded++;
  }

  return { routesAdded, stopsAdded };
}

/** Resolves a fixed-line `TransitRouteSpec` into an ordered sequence of connected road edges `{ edgeId, dir }`. */
export function resolveRouteEdgeChain(
  net: ShirazNetwork,
  route: TransitRouteSpec,
  branch: 'outbound' | 'inbound' = 'outbound'
): Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> {
  const sourceIds =
    branch === 'inbound' && route.directions?.inbound?.edgeIds?.length
      ? route.directions.inbound.edgeIds
      : branch === 'inbound' && route.edgeIds && route.edgeIds.length > 0
      ? [...route.edgeIds].reverse()
      : route.directions?.outbound?.edgeIds?.length
      ? route.directions.outbound.edgeIds
      : route.edgeIds;

  if (sourceIds && sourceIds.length > 0) {
    const out: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> = [];
    for (let i = 0; i < sourceIds.length; i++) {
      const e = net.edges[sourceIds[i]];
      if (!e || e.closed) continue;
      let dir: 'fwd' | 'bwd' =
        branch === 'inbound' && !route.directions?.inbound?.edgeIds?.length
          ? e.lanesBackward > 0 ? 'bwd' : 'fwd'
          : e.lanesForward > 0 ? 'fwd' : 'bwd';
      if (i > 0) {
        const prev = out[out.length - 1];
        const pe = prev ? net.edges[prev.edgeId] : undefined;
        if (pe) {
          const prevEnd = prev.dir === 'fwd' ? pe.toNodeId : pe.fromNodeId;
          if (e.fromNodeId === prevEnd && e.lanesForward > 0) dir = 'fwd';
          else if (e.toNodeId === prevEnd && e.lanesBackward > 0) dir = 'bwd';
        }
      }
      out.push({ edgeId: e.id, dir });
    }
    if (out.length > 0) return out;
  }

  const chain: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }> = [];
  const edges = Object.values(net.edges).filter((e) => !e.closed);
  for (let i = 0; i < route.points.length; i++) {
    const p = route.points[i];
    const nextP = route.points[Math.min(route.points.length - 1, i + 1)];
    let bestE: typeof edges[number] | null = null;
    let bestD = 120;
    for (const e of edges) {
      const nA = net.nodes[e.fromNodeId];
      const nB = net.nodes[e.toNodeId];
      if (!nA || !nB) continue;
      const d = Math.hypot((nA.x + nB.x) * 0.5 - p.x, (nA.y + nB.y) * 0.5 - p.y);
      if (d < bestD) { bestD = d; bestE = e; }
    }
    if (!bestE) continue;
    const nA = net.nodes[bestE.fromNodeId];
    const nB = net.nodes[bestE.toNodeId];
    const dot = ((nextP?.x ?? p.x) - p.x) * (nB.x - nA.x) + ((nextP?.y ?? p.y) - p.y) * (nB.y - nA.y);
    let dir: 'fwd' | 'bwd' = dot >= 0 ? 'fwd' : 'bwd';
    if (dir === 'fwd' && bestE.lanesForward === 0) dir = 'bwd';
    if (dir === 'bwd' && bestE.lanesBackward === 0) dir = 'fwd';
    if (chain[chain.length - 1]?.edgeId !== bestE.id) chain.push({ edgeId: bestE.id, dir });
  }
  return chain;
}

/**
 * Repositions a transit stop onto a target edge/station and keeps its linked `bus_bay`
 * RoadSegmentModifier geometrically synchronized (drag-and-drop / precision nudge ready!).
 */
export function moveTransitStopToStation(
  net: ShirazNetwork,
  stopId: string,
  targetEdgeId: string,
  stationM: number,
): { ok: boolean; x: number; y: number; baySynced: boolean } {
  const stop = net.transitStops?.[stopId];
  const edge = net.edges[targetEdgeId];
  if (!stop || !edge) return { ok: false, x: 0, y: 0, baySynced: false };
  const curve = getEdgeCurve(edge, net.nodes);
  if (!curve || curve.length <= 0) return { ok: false, x: 0, y: 0, baySynced: false };

  const clampedM = Math.max(0, Math.min(curve.length, stationM));
  const pt = quadPoint(curve.p0, curve.p1, curve.p2, sToT(curve, clampedM));
  stop.x = pt.x;
  stop.y = pt.y;
  stop.bayEdgeId = edge.id;
  stop.bayStationM = Math.round(clampedM);

  let baySynced = false;
  if (stop.bayModifierId) {
    // Move bay modifier across edges if dragged onto a different road
    for (const e of Object.values(net.edges)) {
      const idx = (e.modifiers ?? []).findIndex((m) => m.id === stop.bayModifierId);
      if (idx === -1) continue;
      const mod = e.modifiers![idx];
      const bayLen = Math.max(12, mod.endM - mod.startM);
      const half = bayLen * 0.5;
      const nextStart = Math.max(0, Math.min(curve.length - bayLen, clampedM - half));
      const nextEnd = Math.min(curve.length, nextStart + bayLen);
      mod.startM = Math.round(nextStart);
      mod.endM = Math.round(nextEnd);
      if (e.id !== edge.id) {
        e.modifiers!.splice(idx, 1);
        edge.modifiers = edge.modifiers ?? [];
        edge.modifiers.push(mod);
      }
      baySynced = true;
      break;
    }
  }
  return { ok: true, x: pt.x, y: pt.y, baySynced };
}
