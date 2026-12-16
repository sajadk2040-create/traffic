import type {
  ElevationLevel,
  MedianStyle,
  Point2D,
  RoadEdge,
  RoadNode,
  ShirazNetwork,
  UTurnDirection,
} from './types';

export interface EdgeCurve {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  length: number;
  lut: Array<{ t: number; s: number; x: number; y: number }>;
}

const curveCache = new WeakMap<
  RoadEdge,
  { key: string; curve: EdgeCurve }
>();

export function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normVec(x: number, y: number): Point2D {
  const len = Math.hypot(x, y);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: x / len, y: y / len };
}

/** Right-hand unit normal in screen/canvas coordinates (+x right, +y down) */
export function rightNormal(tx: number, ty: number): Point2D {
  return { x: -ty, y: tx };
}

export function quadPoint(p0: Point2D, p1: Point2D, p2: Point2D, t: number): Point2D {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

export function quadTangent(p0: Point2D, p1: Point2D, p2: Point2D, t: number): Point2D {
  const dx = 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  return normVec(dx, dy);
}

export function quadLength(p0: Point2D, p1: Point2D, p2: Point2D, steps = 28): number {
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const p = quadPoint(p0, p1, p2, i / steps);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

export function getEdgeCurve(edge: RoadEdge, nodes: Record<string, RoadNode>): EdgeCurve | null {
  const from = nodes[edge.fromNodeId];
  const to = nodes[edge.toNodeId];
  if (!from || !to) return null;

  const key = `${from.x.toFixed(2)},${from.y.toFixed(2)},${edge.cx.toFixed(2)},${edge.cy.toFixed(2)},${to.x.toFixed(2)},${to.y.toFixed(2)}`;
  const cached = curveCache.get(edge);
  if (cached && cached.key === key) return cached.curve;

  const p0 = { x: from.x, y: from.y };
  const p1 = { x: edge.cx, y: edge.cy };
  const p2 = { x: to.x, y: to.y };

  const steps = 32;
  const lut: Array<{ t: number; s: number; x: number; y: number }> = [
    { t: 0, s: 0, x: p0.x, y: p0.y },
  ];
  let total = 0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const p = quadPoint(p0, p1, p2, t);
    const prev = lut[lut.length - 1];
    total += Math.hypot(p.x - prev.x, p.y - prev.y);
    lut.push({ t, s: total, x: p.x, y: p.y });
  }

  const curve: EdgeCurve = { p0, p1, p2, length: Math.max(1, total), lut };
  curveCache.set(edge, { key, curve });
  return curve;
}

/** Convert arc length s in meters to curve parameter t [0..1] */
export function sToT(curve: EdgeCurve, s: number): number {
  if (s <= 0) return 0;
  if (s >= curve.length) return 1;
  const lut = curve.lut;
  let lo = 0;
  let hi = lut.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (lut[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = lut[lo];
  const b = lut[hi];
  const frac = b.s - a.s > 1e-6 ? (s - a.s) / (b.s - a.s) : 0;
  return a.t + (b.t - a.t) * frac;
}

export function tToS(curve: EdgeCurve, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return curve.length;
  const lut = curve.lut;
  const f = t * (lut.length - 1);
  const i = Math.min(lut.length - 2, Math.floor(f));
  const frac = f - i;
  return lut[i].s + (lut[i + 1].s - lut[i].s) * frac;
}

export function getEdgeMedianStyle(edge: RoadEdge): 'none' | 'double_yellow' | 'concrete' | 'boulevard_green' | 'curbed_wide' {
  if (edge.lanesForward <= 0 || edge.lanesBackward <= 0) return 'none';
  if (edge.medianStyle) return edge.medianStyle;
  return edge.median ? 'double_yellow' : 'none';
}

export function getEdgeMedianGap(edge: RoadEdge): number {
  const style = getEdgeMedianStyle(edge);
  if (style === 'none') return 0;
  if (edge.medianWidth !== undefined && edge.medianWidth > 0) return edge.medianWidth;
  if (style === 'boulevard_green') return 4.5;
  if (style === 'curbed_wide') return 3.4;
  if (style === 'concrete') return 2.0;
  return 0.7;
}

export function getMedianDefaultWidth(style: MedianStyle): number {
  if (style === 'boulevard_green') return 4.5;
  if (style === 'curbed_wide') return 3.4;
  if (style === 'concrete') return 2.0;
  if (style === 'double_yellow') return 0.7;
  return 0;
}

export interface MedianRun {
  sA: number;
  sB: number;
  style: MedianStyle;
  width: number;
  isUTurnGap: boolean;
  allowUTurn: boolean;
  uturnDirection?: UTurnDirection;
  segmentId?: string;
}

/** Partitions [sStart, sEnd] into exact contiguous median runs respecting medianSegments & U-turn cutouts */
export function getMedianRunsForEdge(
  edge: RoadEdge,
  sStart: number,
  sEnd: number,
  length: number
): MedianRun[] {
  const baseStyle = getEdgeMedianStyle(edge);
  const baseWidth = getEdgeMedianGap(edge);
  const segs = edge.medianSegments ?? [];
  const uturns = edge.uturns ?? [];

  if (segs.length === 0 && uturns.length === 0) {
    return [
      {
        sA: sStart,
        sB: sEnd,
        style: baseStyle,
        width: baseWidth,
        isUTurnGap: false,
        allowUTurn: false,
      },
    ];
  }

  const pts: number[] = [sStart, sEnd];
  for (const seg of segs) {
    const a = Math.max(sStart, Math.min(sEnd, Math.min(seg.startM, seg.endM)));
    const b = Math.max(sStart, Math.min(sEnd, Math.max(seg.startM, seg.endM)));
    if (b - a > 0.25) pts.push(a, b);
  }
  const gapBounds: Array<[number, number]> = [];
  for (const u of uturns) {
    if (u.blocked) continue;
    const openLen = u.openingLength ?? (u.kind === 'loop' ? 20 : 16);
    const centerS = u.t * length;
    const a = Math.max(sStart, Math.min(sEnd, centerS - openLen * 0.5));
    const b = Math.max(sStart, Math.min(sEnd, centerS + openLen * 0.5));
    if (b - a > 0.25) {
      pts.push(a, b);
      gapBounds.push([a, b]);
    }
  }
  pts.sort((x, y) => x - y);
  const uniq: number[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i] - uniq[uniq.length - 1] > 0.1) uniq.push(pts[i]);
  }

  const runs: MedianRun[] = [];
  for (let i = 0; i < uniq.length - 1; i++) {
    const sA = uniq[i];
    const sB = uniq[i + 1];
    const mid = (sA + sB) * 0.5;
    if (gapBounds.some(([ga, gb]) => mid >= ga && mid <= gb)) {
      runs.push({
        sA,
        sB,
        style: 'none',
        width: 0,
        isUTurnGap: true,
        allowUTurn: true,
      });
      continue;
    }
    let effStyle: MedianStyle = baseStyle;
    let effWidth = baseWidth;
    let allowUTurn = false;
    let uturnDirection: UTurnDirection | undefined;
    let segmentId: string | undefined;

    for (const seg of segs) {
      const a = Math.min(seg.startM, seg.endM);
      const b = Math.max(seg.startM, seg.endM);
      if (mid >= a && mid <= b) {
        effStyle = seg.style;
        if (seg.width !== undefined && seg.width > 0) {
          effWidth = seg.width;
        } else if (seg.style === 'none') {
          effWidth = 0;
        } else if (baseWidth >= 1.5 && seg.style !== 'double_yellow') {
          effWidth = baseWidth;
        } else {
          effWidth = Math.min(getMedianDefaultWidth(seg.style), seg.style === 'double_yellow' ? 0.7 : 2.0);
        }
        allowUTurn = Boolean(seg.allowUTurn) && (seg.style === 'none' || seg.style === 'double_yellow');
        uturnDirection = seg.uturnDirection ?? 'both';
        segmentId = seg.id;
      }
    }

    runs.push({
      sA,
      sB,
      style: effStyle,
      width: effWidth,
      isUTurnGap: false,
      allowUTurn,
      uturnDirection,
      segmentId,
    });
  }
  return runs;
}

/** Layer helper: returns the edge's NetworkLayer if layers are configured */
export function getEdgeLayer(net: ShirazNetwork, edge: RoadEdge) {
  if (!net.layers || !edge.layerId) return undefined;
  return net.layers[edge.layerId];
}

/** TRUE when the edge belongs to the active simulation network (routing, spawning, signals, KPIs) */
export function isEdgeActive(net: ShirazNetwork, edge: RoadEdge | undefined): boolean {
  if (!edge || edge.closed) return false;
  const lay = getEdgeLayer(net, edge);
  return lay ? lay.activeInSim : true;
}

/** TRUE when the edge should be drawn on the canvas */
export function isEdgeVisible(net: ShirazNetwork, edge: RoadEdge | undefined): boolean {
  if (!edge) return false;
  const lay = getEdgeLayer(net, edge);
  return lay ? lay.visible : true;
}

export function getEdgeTotalWidth(edge: RoadEdge): number {
  return (edge.lanesForward + edge.lanesBackward) * edge.laneWidth + getEdgeMedianGap(edge);
}

export function getEdgeDividerOffset(edge: RoadEdge): number {
  const total = getEdgeTotalWidth(edge);
  const halfW = total / 2;
  const med = getEdgeMedianGap(edge);
  return halfW - edge.lanesForward * edge.laneWidth - med / 2;
}

/** Signed lateral offset along the road's forward right-normal for a specific travel direction & lane */
export function getLaneOffset(edge: RoadEdge, dir: 'fwd' | 'bwd', lane: number): number {
  const halfW = getEdgeTotalWidth(edge) / 2;
  if (dir === 'fwd') {
    const clamped = Math.max(0, Math.min(Math.max(0, edge.lanesForward - 1), lane));
    return halfW - (clamped + 0.5) * edge.laneWidth;
  } else {
    const clamped = Math.max(0, Math.min(Math.max(0, edge.lanesBackward - 1), lane));
    return -halfW + (clamped + 0.5) * edge.laneWidth;
  }
}

export function sampleLanePoint(
  edge: RoadEdge,
  nodes: Record<string, RoadNode>,
  dir: 'fwd' | 'bwd',
  lane: number,
  sFromTravelStart: number
): { x: number; y: number; tx: number; ty: number; heading: number; t: number } | null {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve) return null;
  const sAlongEdge = dir === 'fwd' ? sFromTravelStart : curve.length - sFromTravelStart;
  const t = sToT(curve, Math.max(0, Math.min(curve.length, sAlongEdge)));
  const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
  const fwdTan = quadTangent(curve.p0, curve.p1, curve.p2, t);
  const n = rightNormal(fwdTan.x, fwdTan.y);
  const off = getLaneOffset(edge, dir, lane);
  const tx = dir === 'fwd' ? fwdTan.x : -fwdTan.x;
  const ty = dir === 'fwd' ? fwdTan.y : -fwdTan.y;
  return {
    x: p.x + n.x * off,
    y: p.y + n.y * off,
    tx,
    ty,
    heading: Math.atan2(ty, tx),
    t,
  };
}

/** Pullback distance (in meters) at each node so stop lines and markings cleanly clear intersections & roundabout rings */
export function getNodePullback(node: RoadNode, incidentEdges: RoadEdge[], currentEdge: RoadEdge): number {
  if (node.kind === 'roundabout' || node.control === 'roundabout') {
    const R = node.roundaboutRadius ?? 24;
    const rw = (node.roundaboutLanes ?? 2) * 3.5 + 1.8;
    return R + rw; // outer edge of circulating carriageway in real meters!
  }
  if (incidentEdges.length <= 1) return 1.5;
  if (incidentEdges.length === 2) {
    const other = incidentEdges.find((e) => e.id !== currentEdge.id);
    if (!other) return 1.5;
    if (other.elevation !== currentEdge.elevation) return 0;
    return 2.5;
  }
  // When a single slip/off/on ramp peels off a continuous through road (like انقلاب اسلامی × ramp_off),
  // keep the through boulevard's green median & lane markings flowing right past the diverge point!
  if (incidentEdges.length === 3) {
    const ramps = incidentEdges.filter((e) => e.roadClass === 'ramp' || e.roadClass === 'ramp_off' || e.roadClass === 'ramp_on');
    if (ramps.length === 1 && currentEdge.id !== ramps[0].id) {
      return 1.8;
    }
  }
  // Compute crossing width strictly from NON-COLLINEAR crossing roads (never from currentEdge itself or its straight continuation!)
  let maxCrossHalf = 0;
  for (const e of incidentEdges) {
    if (e.id === currentEdge.id || e.elevation !== currentEdge.elevation) continue;
    // Skip straight-through continuation edges of the SAME road class & width so a T-junction uses the SIDE street's width!
    const isSameThrough =
      e.roadClass === currentEdge.roadClass &&
      e.name &&
      currentEdge.name &&
      e.name === currentEdge.name &&
      Math.abs(getEdgeTotalWidth(e) - getEdgeTotalWidth(currentEdge)) < 2.0;
    if (isSameThrough && incidentEdges.length === 3) continue;
    const hw = getEdgeTotalWidth(e) / 2;
    if (hw > maxCrossHalf) maxCrossHalf = hw;
  }
  if (maxCrossHalf <= 0) return 1.8;
  return Math.min(18, maxCrossHalf + 0.9);
}

/** Exact arc-length range [sStart, sEnd] on an edge that lies strictly outside junctions/roundabouts */
export function getEdgeTrimmedRange(
  edge: RoadEdge,
  net: ShirazNetwork
): { sStart: number; sEnd: number; length: number } | null {
  const curve = getEdgeCurve(edge, net.nodes);
  if (!curve) return null;
  const fromNode = net.nodes[edge.fromNodeId];
  const toNode = net.nodes[edge.toNodeId];
  if (!fromNode || !toNode) return null;

  // Elevated bridges keep their markings right up to abutments (unless connected to a same-elev junction)
  const pbStart =
    edge.elevation > 0
      ? getIncidentEdges(net, fromNode.id, edge.elevation).length > 2
        ? 14
        : 2
      : getNodePullback(fromNode, getIncidentEdges(net, fromNode.id, edge.elevation), edge);
  const pbEnd =
    edge.elevation > 0
      ? getIncidentEdges(net, toNode.id, edge.elevation).length > 2
        ? 14
        : 2
      : getNodePullback(toNode, getIncidentEdges(net, toNode.id, edge.elevation), edge);

  const sStart = Math.min(curve.length * 0.45, pbStart);
  const sEnd = Math.max(sStart + 2, curve.length - Math.min(curve.length * 0.45, pbEnd));
  return { sStart, sEnd, length: curve.length };
}

/** World position & tangent of a movable U-turn opening along an edge */
export function getUTurnWorldPos(
  edge: RoadEdge,
  nodes: Record<string, RoadNode>,
  t: number
): { x: number; y: number; tx: number; ty: number; heading: number } | null {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve) return null;
  const clamped = Math.max(0.08, Math.min(0.92, t));
  const p = quadPoint(curve.p0, curve.p1, curve.p2, clamped);
  const tan = quadTangent(curve.p0, curve.p1, curve.p2, clamped);
  const n = rightNormal(tan.x, tan.y);
  const divOff = getEdgeDividerOffset(edge);
  return {
    x: p.x + n.x * divOff,
    y: p.y + n.y * divOff,
    tx: tan.x,
    ty: tan.y,
    heading: Math.atan2(tan.y, tan.x),
  };
}

const adjCache = new WeakMap<ShirazNetwork, Map<string, RoadEdge[]>>();

export function invalidateAdjacencyCache(net?: ShirazNetwork): void {
  if (net) adjCache.delete(net);
}

function getAdjacencyMap(net: ShirazNetwork): Map<string, RoadEdge[]> {
  const hit = adjCache.get(net);
  if (hit) return hit;
  const map = new Map<string, RoadEdge[]>();
  const edgesObj = net.edges;
  for (const eid in edgesObj) {
    const e = edgesObj[eid];
    if (!e) continue;
    let a = map.get(e.fromNodeId);
    if (!a) {
      a = [];
      map.set(e.fromNodeId, a);
    }
    a.push(e);
    if (e.toNodeId !== e.fromNodeId) {
      let b = map.get(e.toNodeId);
      if (!b) {
        b = [];
        map.set(e.toNodeId, b);
      }
      b.push(e);
    }
  }
  adjCache.set(net, map);
  return map;
}

export function getIncidentEdges(
  net: ShirazNetwork,
  nodeId: string,
  elevationFilter?: ElevationLevel
): RoadEdge[] {
  const list = getAdjacencyMap(net).get(nodeId);
  if (!list || list.length === 0) return [];
  if (elevationFilter === undefined) return list;
  const result: RoadEdge[] = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].elevation === elevationFilter) result.push(list[i]);
  }
  return result;
}

/** Outward tangent leaving a node along an incident edge */
export function getEdgeOutwardTangent(
  edge: RoadEdge,
  nodeId: string,
  nodes: Record<string, RoadNode>
): Point2D {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve) return { x: 1, y: 0 };
  if (edge.fromNodeId === nodeId) {
    return quadTangent(curve.p0, curve.p1, curve.p2, 0.04);
  }
  const tan = quadTangent(curve.p0, curve.p1, curve.p2, 0.96);
  return { x: -tan.x, y: -tan.y };
}

/** Closest point on a quadratic Bezier edge to world point (px, py) */
export function closestPointOnEdge(
  edge: RoadEdge,
  nodes: Record<string, RoadNode>,
  pt: Point2D,
  samples = 36
): { t: number; s: number; x: number; y: number; dist: number } | null {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve) return null;
  let bestT = 0;
  let bestD = Infinity;
  let bestP = curve.p0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
    const d = Math.hypot(p.x - pt.x, p.y - pt.y);
    if (d < bestD) {
      bestD = d;
      bestT = t;
      bestP = p;
    }
  }
  // Local ternary refinement around bestT
  let lo = Math.max(0, bestT - 1 / samples);
  let hi = Math.min(1, bestT + 1 / samples);
  for (let k = 0; k < 6; k++) {
    const t1 = lo + (hi - lo) / 3;
    const t2 = hi - (hi - lo) / 3;
    const p1 = quadPoint(curve.p0, curve.p1, curve.p2, t1);
    const p2 = quadPoint(curve.p0, curve.p1, curve.p2, t2);
    const d1 = Math.hypot(p1.x - pt.x, p1.y - pt.y);
    const d2 = Math.hypot(p2.x - pt.x, p2.y - pt.y);
    if (d1 < d2) {
      hi = t2;
      if (d1 < bestD) {
        bestD = d1;
        bestT = t1;
        bestP = p1;
      }
    } else {
      lo = t1;
      if (d2 < bestD) {
        bestD = d2;
        bestT = t2;
        bestP = p2;
      }
    }
  }
  return { t: bestT, s: tToS(curve, bestT), x: bestP.x, y: bestP.y, dist: bestD };
}

/** Find line-segment intersection between two segments AB and CD */
export function segmentIntersection(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D
): { x: number; y: number; u: number; v: number } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const u = (qpx * sy - qpy * sx) / denom;
  const v = (qpx * ry - qpy * rx) / denom;
  if (u > 0.04 && u < 0.96 && v > 0.04 && v < 0.96) {
    return { x: a.x + u * rx, y: a.y + u * ry, u, v };
  }
  return null;
}

/** Split a quadratic Bezier curve at parameter t using de Casteljau */
export function splitQuadBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  t: number
): [
  { p0: Point2D; p1: Point2D; p2: Point2D },
  { p0: Point2D; p1: Point2D; p2: Point2D }
] {
  const p01 = { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t };
  const p12 = { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
  const p012 = { x: p01.x + (p12.x - p01.x) * t, y: p01.y + (p12.y - p01.y) * t };
  return [
    { p0, p1: p01, p2: p012 },
    { p0: p012, p1: p12, p2 },
  ];
}

/** Construction cost estimation matching Trafficity tooltips ($ / km) */
export function estimateRoadCost(
  lengthMeters: number,
  lanesTotal: number,
  elevation: ElevationLevel
): number {
  const laneFactor = 0.65 + lanesTotal * 0.25;
  const elevMult =
    elevation === 0 ? 1.0 : elevation === 1 ? 2.4 : elevation === 2 ? 3.5 : 3.2;
  return Math.round(Math.max(40, lengthMeters * 0.95 * laneFactor * elevMult));
}

/** Compute turn angle between two vectors (entering vector vs leaving vector) */
export function classifyTurn(
  enterDir: Point2D,
  exitDir: Point2D
): 'right' | 'straight' | 'left' | 'uturn' {
  // Dot & cross in screen coords (+x right, +y down)
  // Cross > 0 means exit is turned clockwise = RIGHT turn!
  const dot = enterDir.x * exitDir.x + enterDir.y * exitDir.y;
  const cross = enterDir.x * exitDir.y - enterDir.y * exitDir.x;
  const ang = Math.atan2(cross, dot); // radians in [-pi, pi]
  const deg = (ang * 180) / Math.PI;
  if (Math.abs(deg) > 138) return 'uturn';
  if (deg > 28) return 'right';
  if (deg < -28) return 'left';
  return 'straight';
}

export interface SnapResult {
  x: number;
  y: number;
  kind: 'node' | 'edge' | 'none';
  nodeId?: string;
  edgeId?: string;
  edgeT?: number;
  angleDeg?: number;
  isPerpendicular?: boolean;
  isTangent?: boolean;
  hint?: string;
}

/**
 * Intelligent Trafficity-style snapping:
 * 1) Existing node magnet
 * 2) Existing edge T-junction snap
 * 3) Perpendicular (90°), straight (180°), and 45° guide snap from startNode!
 */
export function findSnapTarget(
  net: ShirazNetwork,
  cursor: Point2D,
  zoom: number,
  options: {
    startNode?: RoadNode | null;
    elevation: ElevationLevel;
    ignoreNodeId?: string;
    shiftHeld?: boolean;
  }
): SnapResult {
  const nodeSnapRadius = Math.max(18, 22 / Math.max(0.25, zoom));
  const edgeSnapRadius = Math.max(14, 17 / Math.max(0.25, zoom));

  // 1) Node snap
  let bestNode: RoadNode | null = null;
  let bestND = nodeSnapRadius;
  for (const n of Object.values(net.nodes)) {
    if (n.id === options.ignoreNodeId) continue;
    // Allow snapping to node on same elevation OR creating ramp to ground node
    const d = Math.hypot(n.x - cursor.x, n.y - cursor.y);
    if (d < bestND) {
      bestND = d;
      bestNode = n;
    }
  }
  if (bestNode) {
    let angleDeg: number | undefined;
    if (options.startNode) {
      const ang =
        (Math.atan2(bestNode.y - options.startNode.y, bestNode.x - options.startNode.x) * 180) /
        Math.PI;
      angleDeg = ((ang % 360) + 360) % 360;
    }
    return {
      x: bestNode.x,
      y: bestNode.y,
      kind: 'node',
      nodeId: bestNode.id,
      angleDeg,
      hint: 'اتصال به گره',
    };
  }

  // 2) Edge snap (only on same elevation or if ground road clicked to build ramp)
  let bestEdge: { edge: RoadEdge; t: number; x: number; y: number; dist: number } | null = null;
  for (const e of Object.values(net.edges)) {
    if (e.elevation !== options.elevation) continue;
    const hit = closestPointOnEdge(e, net.nodes, cursor);
    if (!hit) continue;
    if (hit.t < 0.06 || hit.t > 0.94) continue;
    const threshold = Math.max(edgeSnapRadius, getEdgeTotalWidth(e) * 0.6);
    if (hit.dist < threshold && (!bestEdge || hit.dist < bestEdge.dist)) {
      bestEdge = { edge: e, t: hit.t, x: hit.x, y: hit.y, dist: hit.dist };
    }
  }
  if (bestEdge) {
    let isPerpendicular = false;
    let angleDeg: number | undefined;
    let hint = 'تقاطع T';
    if (options.startNode) {
      const curve = getEdgeCurve(bestEdge.edge, net.nodes);
      if (curve) {
        const edgeTan = quadTangent(curve.p0, curve.p1, curve.p2, bestEdge.t);
        const dir = normVec(bestEdge.x - options.startNode.x, bestEdge.y - options.startNode.y);
        const dot = Math.abs(edgeTan.x * dir.x + edgeTan.y * dir.y);
        angleDeg = (Math.acos(Math.min(1, dot)) * 180) / Math.PI;
        if (Math.abs(angleDeg - 90) < 8) {
          isPerpendicular = true;
          angleDeg = 90;
          hint = 'عمود (90°)';
        }
      }
    }
    return {
      x: bestEdge.x,
      y: bestEdge.y,
      kind: 'edge',
      edgeId: bestEdge.edge.id,
      edgeT: bestEdge.t,
      angleDeg,
      isPerpendicular,
      hint,
    };
  }

  // 3) Free placement with perpendicular / tangent angle snap relative to startNode
  if (options.startNode) {
    const dx = cursor.x - options.startNode.x;
    const dy = cursor.y - options.startNode.y;
    const len = Math.hypot(dx, dy);
    if (len > 15) {
      const rawAng = Math.atan2(dy, dx);
      // Check against incident edges of startNode for 90° / 180° snap
      const incident = getIncidentEdges(net, options.startNode.id);
      if (incident.length > 0 && !options.shiftHeld) {
        for (const e of incident) {
          const out = getEdgeOutwardTangent(e, options.startNode.id, net.nodes);
          const baseAng = Math.atan2(out.y, out.x);
          for (const targetOff of [Math.PI, Math.PI / 2, -Math.PI / 2]) {
            const target = baseAng + targetOff;
            let diff = rawAng - target;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) < (7 * Math.PI) / 180) {
              const isPerp = Math.abs(targetOff) < 2;
              return {
                x: options.startNode.x + Math.cos(target) * len,
                y: options.startNode.y + Math.sin(target) * len,
                kind: 'none',
                angleDeg: isPerp ? 90 : 180,
                isPerpendicular: isPerp,
                isTangent: !isPerp,
                hint: isPerp ? 'عمود' : 'امتداد مستقیم',
              };
            }
          }
        }
      }
      // Shift = snap to 15° increments
      if (options.shiftHeld) {
        const snapStep = Math.PI / 12;
        const snapped = Math.round(rawAng / snapStep) * snapStep;
        return {
          x: options.startNode.x + Math.cos(snapped) * len,
          y: options.startNode.y + Math.sin(snapped) * len,
          kind: 'none',
          angleDeg: Math.abs(((snapped * 180) / Math.PI) % 360),
          hint: 'زاویه قفل‌شده',
        };
      }
      return {
        x: cursor.x,
        y: cursor.y,
        kind: 'none',
        angleDeg: ((rawAng * 180) / Math.PI + 360) % 360,
      };
    }
  }

  return { x: cursor.x, y: cursor.y, kind: 'none' };
}

/** Generate a smooth default quadratic control point between start and end (gentle arc matching incident tangent) */
export function computeSmoothControlPoint(
  startNode: RoadNode,
  endPt: Point2D,
  net: ShirazNetwork,
  straightMode = false
): Point2D {
  const mid = { x: (startNode.x + endPt.x) / 2, y: (startNode.y + endPt.y) / 2 };
  if (straightMode) return mid;
  const chordLen = dist(startNode, endPt);
  if (chordLen < 35) return mid;

  const incident = getIncidentEdges(net, startNode.id);
  if (incident.length === 1) {
    // Continue gently from previous road end!
    const out = getEdgeOutwardTangent(incident[0], startNode.id, net.nodes);
    const inv = { x: -out.x, y: -out.y };
    const chord = normVec(endPt.x - startNode.x, endPt.y - startNode.y);
    const dot = inv.x * chord.x + inv.y * chord.y;
    if (dot > 0.3 && dot < 0.995) {
      // Intersection of ray from start along inv and perpendicular bisector of chord
      const tProj = chordLen / (2 * Math.max(0.35, dot));
      const cp = {
        x: startNode.x + inv.x * Math.min(chordLen * 0.65, tProj),
        y: startNode.y + inv.y * Math.min(chordLen * 0.65, tProj),
      };
      return cp;
    }
  }
  return mid;
}

/** Split an existing edge at parameter t by inserting a new junction node */
export function splitEdgeAt(
  net: ShirazNetwork,
  edgeId: string,
  t: number,
  newNodeId: string,
  edgeIdA: string,
  edgeIdB: string
): RoadNode | null {
  const edge = net.edges[edgeId];
  if (!edge) return null;
  const from = net.nodes[edge.fromNodeId];
  const to = net.nodes[edge.toNodeId];
  if (!from || !to) return null;

  const [segA, segB] = splitQuadBezier(
    { x: from.x, y: from.y },
    { x: edge.cx, y: edge.cy },
    { x: to.x, y: to.y },
    t
  );

  const newNode: RoadNode = {
    id: newNodeId,
    x: segA.p2.x,
    y: segA.p2.y,
    elevation: edge.elevation,
    kind: 'junction',
    control: 'none',
  };
  net.nodes[newNodeId] = newNode;

  const edgeA: RoadEdge = {
    ...edge,
    id: edgeIdA,
    toNodeId: newNodeId,
    cx: segA.p1.x,
    cy: segA.p1.y,
    spawnRateBackward: 0,
  };
  const edgeB: RoadEdge = {
    ...edge,
    id: edgeIdB,
    fromNodeId: newNodeId,
    cx: segB.p1.x,
    cy: segB.p1.y,
    spawnRateForward: 0,
  };

  delete net.edges[edgeId];
  net.edges[edgeIdA] = edgeA;
  net.edges[edgeIdB] = edgeB;
  invalidateAdjacencyCache(net);

  // Update buildings attached to old edge
  for (const b of Object.values(net.buildings)) {
    if (b.attachedEdgeId === edgeId) {
      const bt = b.attachedT ?? 0.5;
      if (bt <= t) {
        b.attachedEdgeId = edgeIdA;
        b.attachedT = t > 0 ? bt / t : 0.5;
      } else {
        b.attachedEdgeId = edgeIdB;
        b.attachedT = 1 - t > 0 ? (bt - t) / (1 - t) : 0.5;
      }
    }
  }

  // Update injectors attached to old edge
  for (const inj of Object.values(net.injectors)) {
    if (inj.edgeId === edgeId) {
      if (inj.t <= t) {
        inj.edgeId = edgeIdA;
        inj.t = t > 0 ? inj.t / t : 0.5;
      } else {
        inj.edgeId = edgeIdB;
        inj.t = 1 - t > 0 ? (inj.t - t) / (1 - t) : 0.5;
      }
    }
  }

  return newNode;
}
