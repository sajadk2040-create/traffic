import {
  DEFAULT_VEHICLE_MIX,
  type ChannelIsland,
  CornerFilletOverride,
  DualMedianCut,
  DualMedianStrip,
  ElevationLevel,
  LoopIslandOverride,
  MedianStyle,
  Point2D,
  RoadClass,
  RoadEdge,
  RoadNode,
  RoadWidthOverride,
  ShirazNetwork,
} from './types';
import {
  closestPointOnEdge,
  getEdgeCurve,
  getEdgeMedianGap,
  getEdgeTotalWidth,
  getIncidentEdges,
  isEdgeVisible,
  quadPoint,
  quadTangent,
  rightNormal,
  sToT,
  splitEdgeAt,
} from './geometry';
import { worldToLatLon } from './geo';

export interface PolyStats {
  area: number;
  perimeter: number;
  centroid: Point2D;
  width: number;
  height: number;
  edgeLengths: number[];
}

export function pointInPoly(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

export function computePolyStats(pts: Point2D[]): PolyStats {
  if (pts.length < 3) {
    return { area: 0, perimeter: 0, centroid: pts[0] ?? { x: 0, y: 0 }, width: 0, height: 0, edgeLengths: [] };
  }
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  let perim = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const edgeLengths: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    edgeLengths.push(l);
    perim += l;
    if (a.x < minX) minX = a.x;
    if (a.x > maxX) maxX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  }

  const area = Math.abs(twiceArea) * 0.5;
  const centroid =
    Math.abs(twiceArea) > 1e-5
      ? { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) }
      : {
          x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
          y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
        };

  return { area, perimeter: perim, centroid, width: maxX - minX, height: maxY - minY, edgeLengths };
}

/** Ensures polygon vertices are ordered clockwise (positive signed area in canvas +y down coords) */
function ensurePositiveWinding(pts: Point2D[]): Point2D[] {
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice < 0 ? [...pts].reverse() : [...pts];
}

/** Offsets each edge `i` of a simple polygon inward by `insets[i]` meters, preserving original vertex index order */
export function offsetPolygonPerEdge(pts: Point2D[], insets: number[]): Point2D[] {
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  const wasReversed = twice < 0;
  const ccw = wasReversed ? [...pts].reverse() : [...pts];
  const n = ccw.length;
  // When reversed, original edge (i -> i+1) maps to reversed edge ((n-2-i) -> (n-1-i))
  const edgeInset = (ri: number): number => {
    if (!wasReversed) return insets[ri] ?? insets[0] ?? 0;
    const origIdx = (n - 2 - ri + n) % n;
    return insets[origIdx] ?? insets[0] ?? 0;
  };
  const lines: Array<{ p: Point2D; d: Point2D; inset: number }> = [];

  for (let i = 0; i < n; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    // Inward normal for positive winding in canvas (+y down) is (-dy/l, dx/l)
    const nx = -dy / l;
    const ny = dx / l;
    const ins = edgeInset(i);
    lines.push({
      p: { x: a.x + nx * ins, y: a.y + ny * ins },
      d: { x: dx / l, y: dy / l },
      inset: ins,
    });
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i + n - 1) % n];
    const L2 = lines[i];
    const det = L1.d.x * L2.d.y - L1.d.y * L2.d.x;
    const orig = ccw[i];
    if (Math.abs(det) < 0.06) {
      out.push({ x: (L1.p.x + L2.p.x) * 0.5, y: (L1.p.y + L2.p.y) * 0.5 });
      continue;
    }
    const dx = L2.p.x - L1.p.x;
    const dy = L2.p.y - L1.p.y;
    const t = (dx * L2.d.y - dy * L2.d.x) / det;
    const hx = L1.p.x + L1.d.x * t;
    const hy = L1.p.y + L1.d.y * t;
    // Generous miter clamp (6×) so acute triangular gore tips reach their TRUE inner curb tip!
    const dist = Math.hypot(hx - orig.x, hy - orig.y);
    const maxShift = Math.max(Math.abs(L1.inset), Math.abs(L2.inset)) * 6.0;
    if (dist > maxShift && dist > 1e-5) {
      out.push({ x: orig.x + ((hx - orig.x) / dist) * maxShift, y: orig.y + ((hy - orig.y) / dist) * maxShift });
    } else {
      out.push({ x: hx, y: hy });
    }
  }
  return wasReversed ? out.reverse() : out;
}

/** Offsets a simple polygon inward (insetM > 0) or outward (insetM < 0) with miter clamp, preserving original vertex index order */
export function offsetPolygon(pts: Point2D[], insetM: number): Point2D[] {
  if (pts.length < 3 || Math.abs(insetM) < 0.05) return pts.map((p) => ({ ...p }));
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  const wasReversed = twice < 0;
  const ccw = wasReversed ? [...pts].reverse() : [...pts];
  const n = ccw.length;
  const lines: Array<{ p: Point2D; d: Point2D }> = [];

  for (let i = 0; i < n; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    // Inward normal for positive winding in canvas (+y down) is (-dy/l, dx/l)
    const nx = -dy / l;
    const ny = dx / l;
    lines.push({
      p: { x: a.x + nx * insetM, y: a.y + ny * insetM },
      d: { x: dx / l, y: dy / l },
    });
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i + n - 1) % n];
    const L2 = lines[i];
    const det = L1.d.x * L2.d.y - L1.d.y * L2.d.x;
    const orig = ccw[i];
    if (Math.abs(det) < 0.06) {
      out.push({ x: L2.p.x, y: L2.p.y });
      continue;
    }
    const dx = L2.p.x - L1.p.x;
    const dy = L2.p.y - L1.p.y;
    const t = (dx * L2.d.y - dy * L2.d.x) / det;
    const hx = L1.p.x + L1.d.x * t;
    const hy = L1.p.y + L1.d.y * t;
    // Miter clamp prevents extreme spikes on sharp triangles
    const dist = Math.hypot(hx - orig.x, hy - orig.y);
    const maxShift = Math.abs(insetM) * 3.0;
    if (dist > maxShift && dist > 1e-5) {
      out.push({ x: orig.x + ((hx - orig.x) / dist) * maxShift, y: orig.y + ((hy - orig.y) / dist) * maxShift });
    } else {
      out.push({ x: hx, y: hy });
    }
  }
  // Restore original winding so vertex index `i` stays locked 1:1 with `vertexRadii[i]` / `vertexModes[i]`!
  return wasReversed ? out.reverse() : out;
}

/** Resolves effective per-vertex rounding radii (falling back to global `curbRadius`) */
export function getIslandVertexRadii(island: ChannelIsland): number[] {
  return island.points.map((_, i) => {
    const v = island.vertexRadii?.[i];
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(25, v)) : Math.max(0, island.curbRadius ?? 0);
  });
}

/** Moves `points[(edgeIdx+1)%n]` along the exact direction of edge `edgeIdx` so its length equals `newLenM` */
export function setIslandEdgeLength(island: ChannelIsland, edgeIdx: number, newLenM: number): void {
  const n = island.points.length;
  if (n < 3 || !Number.isFinite(newLenM) || newLenM < 0.2) return;
  const i = ((edgeIdx % n) + n) % n;
  const j = (i + 1) % n;
  const a = island.points[i];
  const b = island.points[j];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const curLen = Math.hypot(dx, dy);
  const ux = curLen > 1e-4 ? dx / curLen : 1;
  const uy = curLen > 1e-4 ? dy / curLen : 0;
  island.points[j] = { x: a.x + ux * newLenM, y: a.y + uy * newLenM };
}

/** Rotates `points[(edgeIdx+1)%n]` around `points[edgeIdx]` to exact angle `angleDeg` (0° = East, 90° = North) */
export function setIslandEdgeAngle(island: ChannelIsland, edgeIdx: number, angleDeg: number): void {
  const n = island.points.length;
  if (n < 3 || !Number.isFinite(angleDeg)) return;
  const i = ((edgeIdx % n) + n) % n;
  const j = (i + 1) % n;
  const a = island.points[i];
  const b = island.points[j];
  const curLen = Math.max(0.2, Math.hypot(b.x - a.x, b.y - a.y));
  const rad = (angleDeg * Math.PI) / 180;
  island.points[j] = { x: a.x + Math.cos(rad) * curLen, y: a.y - Math.sin(rad) * curLen };
}

/** Sets exact bounding width/height in meters by updating directional `scaleX` / `scaleY` */
export function setIslandDimensions(island: ChannelIsland, targetWidthM?: number, targetHeightM?: number): void {
  const base = computePolyStats(island.points);
  if (targetWidthM !== undefined && Number.isFinite(targetWidthM) && targetWidthM >= 0.5 && base.width > 0.1) {
    island.scaleX = Math.max(0.1, Math.min(8, targetWidthM / base.width));
  }
  if (targetHeightM !== undefined && Number.isFinite(targetHeightM) && targetHeightM >= 0.5 && base.height > 0.1) {
    island.scaleY = Math.max(0.1, Math.min(8, targetHeightM / base.height));
  }
}

/** Computes signed winding area (>0 means positive winding in canvas +y-down coordinates) */
export function signedPolyArea(pts: Point2D[]): number {
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice * 0.5;
}

/** Returns exact outward unit normal & curve apex/control point for edge `edgeIdx` with `sagittaM` */
export function getPolyEdgeCurveInfo(
  pts: Point2D[],
  edgeIdx: number,
  sagittaM: number
): { mid: Point2D; outNormal: Point2D; apex: Point2D; ctrl: Point2D; len: number } {
  const n = pts.length;
  const a = pts[edgeIdx];
  const b = pts[(edgeIdx + 1) % n];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const sign = signedPolyArea(pts) >= 0 ? 1 : -1;
  // For positive winding in canvas (+y down), outward normal is (dy/len, -dx/len)
  const outNormal = { x: (dy / len) * sign, y: (-dx / len) * sign };
  const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
  const apex = { x: mid.x + outNormal.x * sagittaM, y: mid.y + outNormal.y * sagittaM };
  // For quadratic Bézier B(0.5) = 0.25*p0 + 0.5*ctrl + 0.25*p2 => ctrl = mid + 2*sagitta*outNormal
  const ctrl = { x: mid.x + outNormal.x * (sagittaM * 2), y: mid.y + outNormal.y * (sagittaM * 2) };
  return { mid, outNormal, apex, ctrl, len };
}

/** Applies directional scale, rotation around centroid, and inward/outward setback to compute final island geometry */
export function computeIslandPolygon(island: ChannelIsland): { points: Point2D[]; stats: PolyStats } {
  const base = island.points;
  if (base.length < 3) return { points: [], stats: computePolyStats([]) };
  const baseStats = computePolyStats(base);
  const c = baseStats.centroid;
  const sx = island.scaleX || 1;
  const sy = island.scaleY || 1;
  const rad = ((island.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transformed = base.map((p) => {
    const lx = (p.x - c.x) * sx;
    const ly = (p.y - c.y) * sy;
    return {
      x: c.x + lx * cos - ly * sin,
      y: c.y + lx * sin + ly * cos,
    };
  });

  const finalPts = Math.abs(island.setbackM || 0) > 0.05 ? offsetPolygon(transformed, island.setbackM) : transformed;
  const stats = computePolyStats(finalPts);
  return { points: finalPts, stats };
}

/** Permanently bakes scale/rotation/setback into an island's raw vertices (optional helper) */
export function getCornerFillet(node: RoadNode | undefined, edgeAId: string, edgeBId: string): CornerFilletOverride | undefined {
  if (!node?.cornerFillets || node.cornerFillets.length === 0) return undefined;
  return node.cornerFillets.find(
    (f) =>
      (f.fromEdgeId === edgeAId && f.toEdgeId === edgeBId) ||
      (f.fromEdgeId === edgeBId && f.toEdgeId === edgeAId)
  );
}

export interface DetectedIslandCandidate {
  key: string;
  boundaryEdgeIds: string[];
  boundaryNodeIds: string[];
  points: Point2D[];
  area: number;
  perimeter: number;
  centroid: Point2D;
  elevation: ElevationLevel;
}

/**
 * Computes the EXACT inner curb contour of a closed road loop (`edgeIds` / `nodeIds`) by
 * densely offsetting each quadratic Bézier edge inward along its TRUE curve normal by
 * `getEdgeTotalWidth(e) * 0.5 + curbMargin`, dropping samples clipped by adjacent curbs,
 * and intersecting adjacent curve tangents so acute gore tips stay razor sharp and curved
 * oval roundabouts hug the grey curb pixel-for-pixel.
 */
export function computeLoopInnerContour(
  net: ShirazNetwork,
  edgeIds: string[],
  nodeIds: string[],
  curbMargin = 0.9
): Point2D[] {
  const m = edgeIds.length;
  if (m < 3 || nodeIds.length !== m) return [];

  // 1) Dense centerline loop to determine exact winding & inside test
  const rawDense: Point2D[] = [];
  const edgeMeta: Array<{
    edge: RoadEdge;
    c: NonNullable<ReturnType<typeof getEdgeCurve>>;
    forward: boolean;
    ins: number;
    steps: number;
  }> = [];

  for (let i = 0; i < m; i++) {
    const edge = net.edges[edgeIds[i]];
    if (!edge) return [];
    const c = getEdgeCurve(edge, net.nodes);
    if (!c) return [];
    const forward = edge.fromNodeId === nodeIds[i];
    const ins = getEdgeTotalWidth(edge) * 0.5 + curbMargin;
    const steps = Math.max(4, Math.min(18, Math.ceil(c.length / 2.2)));
    edgeMeta.push({ edge, c, forward, ins, steps });
    for (let s = 0; s < steps; s++) {
      const t = forward ? s / steps : 1 - s / steps;
      rawDense.push(quadPoint(c.p0, c.p1, c.p2, t));
    }
  }
  if (rawDense.length < 3) return [];

  let twice = 0;
  for (let i = 0; i < rawDense.length; i++) {
    const a = rawDense[i];
    const b = rawDense[(i + 1) % rawDense.length];
    twice += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(twice) < 1e-3) return [];
  // In canvas coords (+y down), positive twice-area => inward normal is (-ty, tx)
  const sign = twice > 0 ? 1 : -1;

  // 2) For each edge, sample its exact inner curb curve & filter out points encroaching on any other edge's curb
  const edgeGroups: Array<Array<{ pt: Point2D; tx: number; ty: number }>> = [];
  for (let i = 0; i < m; i++) {
    const { c, forward, ins, steps } = edgeMeta[i];
    const pts: Array<{ pt: Point2D; tx: number; ty: number }> = [];
    for (let s = 0; s <= steps; s++) {
      const frac = s / steps;
      const t = forward ? frac : 1 - frac;
      const p = quadPoint(c.p0, c.p1, c.p2, t);
      const rawTan = quadTangent(c.p0, c.p1, c.p2, t);
      const tl = Math.hypot(rawTan.x, rawTan.y) || 1;
      const tx = (forward ? rawTan.x : -rawTan.x) / tl;
      const ty = (forward ? rawTan.y : -rawTan.y) / tl;
      const nx = -ty * sign;
      const ny = tx * sign;
      const q = { x: p.x + nx * ins, y: p.y + ny * ins };

      if (!pointInPoly(q, rawDense)) continue;
      let clear = true;
      for (let k = 0; k < m; k++) {
        const prj = closestPointOnEdge(edgeMeta[k].edge, net.nodes, q);
        if (prj && prj.dist < edgeMeta[k].ins - 0.08) {
          clear = false;
          break;
        }
      }
      if (clear) pts.push({ pt: q, tx, ty });
    }
    if (pts.length > 0) edgeGroups.push(pts);
  }

  if (edgeGroups.length < 2) return [];

  // 3) Stitch groups with exact tangent-ray intersections so sharp gore corners reach their TRUE curb apex!
  const out: Point2D[] = [];
  const pushClean = (p: Point2D) => {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.12) out.push(p);
  };

  for (let gi = 0; gi < edgeGroups.length; gi++) {
    const grp = edgeGroups[gi];
    for (const s of grp) pushClean(s.pt);

    // Try crisp corner intersection with the next surviving curb run
    const nextGrp = edgeGroups[(gi + 1) % edgeGroups.length];
    const a = grp[grp.length - 1];
    const b = nextGrp[0];
    const gap = Math.hypot(b.pt.x - a.pt.x, b.pt.y - a.pt.y);
    if (gap > 0.25 && gap < 14) {
      const det = a.tx * b.ty - a.ty * b.tx;
      if (Math.abs(det) > 0.15) {
        const dx = b.pt.x - a.pt.x;
        const dy = b.pt.y - a.pt.y;
        const t = (dx * b.ty - dy * b.tx) / det;
        const u = (dx * a.ty - dy * a.tx) / det;
        if (t >= -0.3 && t <= 10 && u <= 0.3 && u >= -10) {
          const hit = { x: a.pt.x + a.tx * t, y: a.pt.y + a.ty * t };
          if (pointInPoly(hit, rawDense)) {
            let ok = true;
            for (let k = 0; k < m; k++) {
              const prj = closestPointOnEdge(edgeMeta[k].edge, net.nodes, hit);
              if (prj && prj.dist < edgeMeta[k].ins - 0.12) {
                ok = false;
                break;
              }
            }
            if (ok) pushClean(hit);
          }
        }
      }
    }
  }

  // Close seam deduplication
  if (out.length >= 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 0.12) {
    out.pop();
  }
  return out.length >= 3 ? out : [];
}

/** How resizing a real road loop affects connected surrounding streets */
export type LoopSurroundingMode = 'fixed_roads' | 'along_axis' | 'free';

/** Exact circular-arc engineering metrics from chord length `L` and signed sagitta `s` */
export function computeArcMetrics(chordLenM: number, sagittaM: number): {
  radiusM: number | null;
  arcLengthM: number;
} {
  const s = Math.abs(sagittaM);
  if (chordLenM < 0.01 || s < 0.02) {
    return { radiusM: null, arcLengthM: chordLenM };
  }
  const R = (chordLenM * chordLenM) / (8 * s) + s / 2;
  const sinArg = Math.min(1, chordLenM / (2 * Math.max(R, chordLenM * 0.5001)));
  // Handle deep arcs (> semicircle) accurately via central angle
  const theta = s > chordLenM * 0.5 ? 2 * (Math.PI - Math.asin(sinArg)) : 2 * Math.asin(sinArg);
  return {
    radiusM: Number(R.toFixed(2)),
    arcLengthM: Number((R * theta).toFixed(2)),
  };
}

/**
 * Simplifies a dense curb contour (e.g. 43 points on an oval roundabout or 12 points on a curved triangle)
 * into clean CAD control vertices `P1..Pn` (typically 3–8 points!) with exact fitted `edgeSagittas` so
 * the contractor sees concise, real stakeout points while preserving the smooth curve pixel-for-pixel.
 */
export function extractLoopControlShape(densePts: Point2D[]): {
  points: Point2D[];
  edgeSagittas: number[];
} {
  const n = densePts.length;
  if (n <= 6) {
    return { points: densePts.map((p) => ({ ...p })), edgeSagittas: densePts.map(() => 0) };
  }
  // Compute signed area once for outward-normal convention matching `getPolyEdgeCurveInfo`
  const area = signedPolyArea(densePts);
  const sign = area >= 0 ? 1 : -1;

  // Pick salient corners where turn angle exceeds threshold OR keep evenly spaced stations around smooth ovals
  const isCorner = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const prev = densePts[(i + n - 1) % n];
    const cur = densePts[i];
    const next = densePts[(i + 1) % n];
    const ax = cur.x - prev.x;
    const ay = cur.y - prev.y;
    const bx = next.x - cur.x;
    const by = next.y - cur.y;
    const la = Math.hypot(ax, ay) || 1;
    const lb = Math.hypot(bx, by) || 1;
    const dot = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
    const turnDeg = (Math.acos(dot) * 180) / Math.PI;
    if (turnDeg >= 20) isCorner[i] = true;
  }

  let keyIndices: number[] = [];
  for (let i = 0; i < n; i++) if (isCorner[i]) keyIndices.push(i);

  // Merge overly close corner indices (e.g. clustered arc vertices)
  const merged: number[] = [];
  for (const idx of keyIndices) {
    if (merged.length === 0) {
      merged.push(idx);
    } else {
      const prev = densePts[merged[merged.length - 1]];
      const cur = densePts[idx];
      if (Math.hypot(cur.x - prev.x, cur.y - prev.y) >= 1.6) merged.push(idx);
    }
  }
  if (merged.length >= 2) {
    const first = densePts[merged[0]];
    const last = densePts[merged[merged.length - 1]];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1.6) merged.pop();
  }
  keyIndices = merged;

  // Ensure smooth ovals preserve their exact area & shape (no collapsing a semicircle into 1 flat chord!)
  const origArea = Math.abs(area) * 0.5;
  const fitSagittas = (indices: number[]) => {
    const pts = indices.map((idx) => ({ ...densePts[idx] }));
    const m = indices.length;
    const sags: number[] = new Array(m).fill(0);
    let maxErr = 0;
    for (let i = 0; i < m; i++) {
      const i0 = indices[i];
      const i1 = indices[(i + 1) % m];
      const a = pts[i];
      const b = pts[(i + 1) % m];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const chord = Math.hypot(dx, dy) || 1;
      const outNx = (dy / chord) * sign;
      const outNy = (-dx / chord) * sign;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      let bestSag = 0;
      let bestScore = Infinity;
      let steps = 0;
      for (let k = (i0 + 1) % n; k !== i1 && steps < n; k = (k + 1) % n) {
        steps++;
        const p = densePts[k];
        const projAlong = Math.abs((p.x - mx) * (dx / chord) + (p.y - my) * (dy / chord));
        if (projAlong < bestScore) {
          bestScore = projAlong;
          bestSag = (p.x - mx) * outNx + (p.y - my) * outNy;
        }
      }
      const clamped = Math.abs(bestSag) < 0.05 ? 0 : Math.max(-chord * 0.65, Math.min(chord * 0.65, Number(bestSag.toFixed(2))));
      sags[i] = clamped;
      // Measure max residual error between quadratic Bézier curve and true dense curb samples
      const ctrl = { x: mx + outNx * clamped * 2, y: my + outNy * clamped * 2 };
      steps = 0;
      for (let k = (i0 + 1) % n; k !== i1 && steps < n; k = (k + 1) % n) {
        steps++;
        const p = densePts[k];
        const u = Math.max(0.05, Math.min(0.95, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (chord * chord)));
        const bp = quadPoint(a, ctrl, b, u);
        const err = Math.hypot(p.x - bp.x, p.y - bp.y);
        if (err > maxErr) maxErr = err;
      }
    }
    return { points: pts, edgeSagittas: sags, maxErr };
  };

  let best = keyIndices.length >= 3 && keyIndices.length <= 10 ? fitSagittas(keyIndices) : null;
  if (!best || best.maxErr > 0.35 || origArea < 1) {
    for (const targetCount of [6, 8, 10, 12]) {
      if (targetCount > n) break;
      const even: number[] = [];
      for (let k = 0; k < targetCount; k++) even.push(Math.floor((k * n) / targetCount));
      const cand = fitSagittas(even);
      best = cand;
      if (cand.maxErr <= 0.25) break;
    }
  }
  return best ? { points: best.points, edgeSagittas: best.edgeSagittas } : { points: densePts.map((p) => ({ ...p })), edgeSagittas: densePts.map(() => 0) };
}

/** Ensures a `LoopIslandOverride` has clean editable `customPoints`, `vertexRadii`, `vertexModes`, and `edgeSagittas` */
export function ensureLoopOverrideControlShape(ov: LoopIslandOverride): {
  points: Point2D[];
  vertexRadii: number[];
  vertexModes: Array<'arc' | 'chamfer'>;
  edgeSagittas: number[];
} {
  if (!ov.customPoints || ov.customPoints.length < 3) {
    const ext = extractLoopControlShape(ov.baseContour);
    ov.customPoints = ext.points;
    ov.edgeSagittas = ext.edgeSagittas;
    if (ov.curbRadius === undefined) ov.curbRadius = 0;
    ov.vertexRadii = ext.points.map(() => 0);
    ov.vertexModes = ext.points.map(() => 'arc');
  }
  const n = ov.customPoints.length;
  if (!ov.vertexRadii || ov.vertexRadii.length !== n) {
    ov.vertexRadii = ov.customPoints.map((_, i) => ov.vertexRadii?.[i] ?? ov.curbRadius ?? 0);
  }
  if (!ov.vertexModes || ov.vertexModes.length !== n) {
    ov.vertexModes = ov.customPoints.map((_, i) => ov.vertexModes?.[i] ?? 'arc');
  }
  if (!ov.edgeSagittas || ov.edgeSagittas.length !== n) {
    ov.edgeSagittas = ov.customPoints.map((_, i) => ov.edgeSagittas?.[i] ?? 0);
  }
  return {
    points: ov.customPoints,
    vertexRadii: ov.vertexRadii,
    vertexModes: ov.vertexModes,
    edgeSagittas: ov.edgeSagittas,
  };
}

/** Single source of truth for transformed `LoopIslandOverride` geometry & contractor metrics */
export function computeLoopOverrideEffective(ov: LoopIslandOverride): {
  points: Point2D[];
  vertexRadii: number[];
  vertexModes: Array<'arc' | 'chamfer'>;
  edgeSagittas: number[];
  stats: PolyStats;
  widthM: number;
  heightM: number;
  totalArcLengthM: number;
  edgeRows: Array<{
    index: number;
    chordLenM: number;
    arcLenM: number;
    angleDeg: number;
    sagittaM: number;
    radiusM: number | null;
    cornerRadiusM: number;
    cornerMode: 'arc' | 'chamfer';
  }>;
} {
  const srcPts = ov.customPoints && ov.customPoints.length >= 3 ? ov.customPoints : ov.baseContour;
  const statsBase = computePolyStats(ov.baseContour.length >= 3 ? ov.baseContour : srcPts);
  const cx = statsBase.centroid.x;
  const cy = statsBase.centroid.y;
  const sx = ov.scaleX || 1;
  const sy = ov.scaleY || 1;
  const avgScale = (Math.abs(sx) + Math.abs(sy)) * 0.5;
  const off = ov.offsetM || 0;
  const rad = ((ov.rotDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = ov.dx || 0;
  const dy = ov.dy || 0;

  const base = Math.abs(off) > 0.02 ? offsetPolygon(srcPts, -off) : srcPts;
  const points = base.map((p) => {
    const lx = (p.x - cx) * sx;
    const ly = (p.y - cy) * sy;
    return {
      x: cx + lx * cos - ly * sin + dx,
      y: cy + lx * sin + ly * cos + dy,
    };
  });

  const n = points.length;
  const hasCustom = Boolean(ov.customPoints && ov.customPoints.length >= 3);
  const vertexRadii = points.map((_, i) =>
    hasCustom ? Math.max(0, (ov.vertexRadii?.[i] ?? ov.curbRadius ?? 0) * avgScale) : 0
  );
  const vertexModes: Array<'arc' | 'chamfer'> = points.map((_, i) =>
    hasCustom ? (ov.vertexModes?.[i] ?? 'arc') : 'arc'
  );
  const edgeSagittas = points.map((_, i) =>
    hasCustom ? (ov.edgeSagittas?.[i] ?? 0) * avgScale : 0
  );

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  let totalArcLengthM = 0;
  const edgeRows = points.map((a, i) => {
    const b = points[(i + 1) % n];
    const chordLenM = Math.hypot(b.x - a.x, b.y - a.y);
    const sagittaM = edgeSagittas[i] ?? 0;
    const arc = computeArcMetrics(chordLenM, sagittaM);
    totalArcLengthM += arc.arcLengthM;
    let angleDeg = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    if (angleDeg < 0) angleDeg += 360;
    return {
      index: i,
      chordLenM: Number(chordLenM.toFixed(2)),
      arcLenM: arc.arcLengthM,
      angleDeg: Number(angleDeg.toFixed(1)),
      sagittaM: Number(sagittaM.toFixed(2)),
      radiusM: arc.radiusM,
      cornerRadiusM: Number((vertexRadii[i] ?? 0).toFixed(2)),
      cornerMode: vertexModes[i] ?? 'arc',
    };
  });

  return {
    points,
    vertexRadii,
    vertexModes,
    edgeSagittas,
    stats: computePolyStats(points),
    widthM: Number((maxX - minX).toFixed(2)),
    heightM: Number((maxY - minY).toFixed(2)),
    totalArcLengthM: Number(totalArcLengthM.toFixed(2)),
    edgeRows,
  };
}

/** Transforms a `LoopIslandOverride`'s contour cleanly without touching ANY road edge or node */
export function computeLoopOverridePolygon(ov: LoopIslandOverride): Point2D[] {
  return computeLoopOverrideEffective(ov).points;
}

/**
 * Generates an Excel-ready UTF-8 BOM CSV execution schedule with exact WGS84 coordinates,
 * local (X, Y) meters, corner radii/chamfers, chord & arc lengths, azimuths, and arc radii.
 */
export function buildContractorScheduleCsv(
  title: string,
  shape: {
    points: Point2D[];
    vertexRadii: number[];
    vertexModes: Array<'arc' | 'chamfer'>;
    edgeSagittas: number[];
    areaM2: number;
    perimeterM: number;
    notes?: string;
    edgeIds?: string[];
  }
): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines: string[] = [];
  lines.push([esc('نام طرح'), esc(title)].join(','));
  lines.push([esc('مساحت دقیق (مترمربع)'), esc(shape.areaM2.toFixed(2))].join(','));
  lines.push([esc('محیط وتر (متر)'), esc(shape.perimeterM.toFixed(2))].join(','));
  lines.push([esc('تعداد نقاط'), esc(shape.points.length)].join(','));
  if (shape.edgeIds?.length) lines.push([esc('معابر مرزی'), esc(shape.edgeIds.join(' | '))].join(','));
  if (shape.notes) lines.push([esc('یادداشت اجرایی'), esc(shape.notes)].join(','));
  lines.push('');
  lines.push([
    esc('نقطه'),
    esc('X (متر)'),
    esc('Y (متر)'),
    esc('عرض جغرافیایی (Lat)'),
    esc('طول جغرافیایی (Lon)'),
    esc('نوع گوشه'),
    esc('شعاع گوشه R (متر)'),
    esc('ضلع خروجی'),
    esc('طول وتر L (متر)'),
    esc('طول کمان واقعی (متر)'),
    esc('زاویه آزیموت (درجه)'),
    esc('خیز/انحنا Sagitta (متر)'),
    esc('شعاع قوس ضلع R_arc (متر)'),
  ].join(','));

  const n = shape.points.length;
  for (let i = 0; i < n; i++) {
    const a = shape.points[i];
    const b = shape.points[(i + 1) % n];
    const ll = worldToLatLon(a.x, a.y);
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const sag = shape.edgeSagittas[i] ?? 0;
    const arc = computeArcMetrics(L, sag);
    let ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    const r = shape.vertexRadii[i] ?? 0;
    const modeLabel = r <= 0.01 ? 'تیز' : (shape.vertexModes[i] ?? 'arc') === 'chamfer' ? 'پخ' : 'گرد';
    lines.push([
      esc(`P${i + 1}`),
      esc(a.x.toFixed(3)),
      esc(a.y.toFixed(3)),
      esc(ll.lat.toFixed(7)),
      esc(ll.lon.toFixed(7)),
      esc(modeLabel),
      esc(r.toFixed(2)),
      esc(`E${i + 1} (P${i + 1}->P${((i + 1) % n) + 1})`),
      esc(L.toFixed(2)),
      esc(arc.arcLengthM.toFixed(2)),
      esc(ang.toFixed(1)),
      esc(sag.toFixed(2)),
      esc(arc.radiusM !== null ? arc.radiusM.toFixed(2) : 'مستقیم'),
    ].join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Generates an AutoCAD R12/AC1009-compatible ASCII `.DXF` file (1 unit = 1 meter, Y flipped to CAD North-up!)
 * with layers: `ISLAND_CURB`, `STAKEOUT_POINTS`, `DIMENSIONS`, and `ROADS_CENTERLINE`.
 */
export function buildContractorDxf(
  net: ShirazNetwork,
  shape: {
    points: Point2D[];
    edgeSagittas: number[];
    edgeIds?: string[];
  }
): string {
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '4',
    '0', 'LAYER', '2', 'ROADS_CENTERLINE', '70', '0', '62', '8', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ISLAND_CURB', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'STAKEOUT_POINTS', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'DIMENSIONS', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  // CAD uses Y-up (invert canvas Y-down!)
  const cadY = (y: number) => -y;
  const f = (v: number) => v.toFixed(3);

  // Surrounding reference road centerlines
  for (const eid of shape.edgeIds ?? []) {
    const e = net.edges[eid];
    const c = e ? getEdgeCurve(e, net.nodes) : null;
    if (!c) continue;
    out.push('0', 'POLYLINE', '8', 'ROADS_CENTERLINE', '66', '1', '70', '0');
    for (let s = 0; s <= 12; s++) {
      const p = quadPoint(c.p0, c.p1, c.p2, s / 12);
      out.push('0', 'VERTEX', '8', 'ROADS_CENTERLINE', '10', f(p.x), '20', f(cadY(p.y)), '30', '0');
    }
    out.push('0', 'SEQEND');
  }

  // Exact curved island curb polyline
  const pts = shape.points;
  const n = pts.length;
  if (n >= 3) {
    out.push('0', 'POLYLINE', '8', 'ISLAND_CURB', '66', '1', '70', '1');
    for (let i = 0; i < n; i++) {
      const info = getPolyEdgeCurveInfo(pts, i, shape.edgeSagittas[i] ?? 0);
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const sub = Math.abs(shape.edgeSagittas[i] ?? 0) > 0.04 ? 10 : 1;
      for (let s = 0; s < sub; s++) {
        const t = s / sub;
        const p = sub === 1 ? a : quadPoint(a, info.ctrl, b, t);
        out.push('0', 'VERTEX', '8', 'ISLAND_CURB', '10', f(p.x), '20', f(cadY(p.y)), '30', '0');
      }
    }
    out.push('0', 'SEQEND');

    // Stakeout points (POINT + TEXT P1..Pn) and dimension labels (L / R)
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const sag = shape.edgeSagittas[i] ?? 0;
      const arc = computeArcMetrics(L, sag);
      const info = getPolyEdgeCurveInfo(pts, i, sag);

      out.push('0', 'POINT', '8', 'STAKEOUT_POINTS', '10', f(a.x), '20', f(cadY(a.y)), '30', '0');
      out.push('0', 'TEXT', '8', 'STAKEOUT_POINTS', '10', f(a.x + 0.35), '20', f(cadY(a.y) + 0.35), '30', '0', '40', '0.55', '1', `P${i + 1}`);
      const dimTxt = arc.radiusM !== null ? `L=${arc.arcLengthM.toFixed(2)}m R=${arc.radiusM.toFixed(2)}m` : `L=${L.toFixed(2)}m`;
      out.push('0', 'TEXT', '8', 'DIMENSIONS', '10', f(info.apex.x + info.outNormal.x * 0.65), '20', f(cadY(info.apex.y + info.outNormal.y * 0.65)), '30', '0', '40', '0.45', '1', dimTxt);
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n');
}

export interface LoopOverrideBox {
  center: Point2D;
  /** Local rotated X/Y unit axes matching `rotDeg` */
  ux: number;
  uy: number;
  vx: number;
  vy: number;
  /** Unscaled half-extents (with `offsetM` included) */
  baseHalfW: number;
  baseHalfH: number;
  /** Effective half-extents (including `scaleX`/`scaleY`) */
  halfW: number;
  halfH: number;
  /** Corners in order: NW, NE, SE, SW */
  corners: Array<{ id: 'nw' | 'ne' | 'se' | 'sw'; sxSign: number; sySign: number; pt: Point2D }>;
  /** Edge midpoints in order: N, E, S, W */
  mids: Array<{ id: 'n' | 'e' | 's' | 'w'; axis: 'x' | 'y'; sign: number; pt: Point2D }>;
  /** Rotation knob above the top (`N`) edge */
  rotPt: Point2D;
  topMid: Point2D;
}

/** Exact oriented bounding box + 9 CAD handles shared by renderer & pointer hit-testing */
export function computeLoopOverrideBox(ov: LoopIslandOverride, invScale: number): LoopOverrideBox | null {
  const refPts = ov.baseContour;
  if (refPts.length < 3) return null;
  const stats = computePolyStats(refPts);
  const srcPts = ov.customPoints && ov.customPoints.length >= 3 ? ov.customPoints : refPts;
  const base = Math.abs(ov.offsetM || 0) > 0.02 ? offsetPolygon(srcPts, -(ov.offsetM || 0)) : srcPts;
  const sags = ov.customPoints && ov.customPoints.length >= 3 ? ov.edgeSagittas ?? [] : [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < base.length; i++) {
    const p = base[i];
    const lx = p.x - stats.centroid.x;
    const ly = p.y - stats.centroid.y;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (ly < minY) minY = ly;
    if (ly > maxY) maxY = ly;
    if (Math.abs(sags[i] ?? 0) > 0.05) {
      const info = getPolyEdgeCurveInfo(base, i, sags[i]);
      const ax = info.apex.x - stats.centroid.x;
      const ay = info.apex.y - stats.centroid.y;
      if (ax < minX) minX = ax;
      if (ax > maxX) maxX = ax;
      if (ay < minY) minY = ay;
      if (ay > maxY) maxY = ay;
    }
  }
  const baseHalfW = Math.max(0.8, Math.max(Math.abs(minX), Math.abs(maxX)));
  const baseHalfH = Math.max(0.8, Math.max(Math.abs(minY), Math.abs(maxY)));
  const sx = ov.scaleX || 1;
  const sy = ov.scaleY || 1;
  const halfW = baseHalfW * sx;
  const halfH = baseHalfH * sy;
  const rad = ((ov.rotDeg || 0) * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const vx = -Math.sin(rad);
  const vy = Math.cos(rad);
  const center = { x: stats.centroid.x + (ov.dx || 0), y: stats.centroid.y + (ov.dy || 0) };
  const toW = (lx: number, ly: number): Point2D => ({
    x: center.x + lx * ux + ly * vx,
    y: center.y + lx * uy + ly * vy,
  });
  const topMid = toW(0, -halfH);
  const rotDist = 24 * invScale;
  return {
    center,
    ux,
    uy,
    vx,
    vy,
    baseHalfW,
    baseHalfH,
    halfW,
    halfH,
    corners: [
      { id: 'nw', sxSign: -1, sySign: -1, pt: toW(-halfW, -halfH) },
      { id: 'ne', sxSign: 1, sySign: -1, pt: toW(halfW, -halfH) },
      { id: 'se', sxSign: 1, sySign: 1, pt: toW(halfW, halfH) },
      { id: 'sw', sxSign: -1, sySign: 1, pt: toW(-halfW, halfH) },
    ],
    mids: [
      { id: 'n', axis: 'y', sign: -1, pt: topMid },
      { id: 'e', axis: 'x', sign: 1, pt: toW(halfW, 0) },
      { id: 's', axis: 'y', sign: 1, pt: toW(0, halfH) },
      { id: 'w', axis: 'x', sign: -1, pt: toW(-halfW, 0) },
    ],
    topMid,
    rotPt: toW(0, -(halfH + rotDist)),
  };
}

/** Snapshot of a real road loop's nodes & curved control points for drift-free CAD sliders */
export interface RoadLoopSnapshot {
  centroid: Point2D;
  nodes: Record<string, Point2D>;
  /** For each boundary node with exactly 1 exterior edge: unit axis vector & far anchor point */
  nodeAxes: Record<string, { farNodeId: string; farPt: Point2D; origDist: number; ux: number; uy: number }>;
  /** Nodes touching >= 1 exterior street (kept completely frozen in 'fixed_roads' mode!) */
  attachedNodes: string[];
  edges: Record<
    string,
    {
      cx: number;
      cy: number;
      p0: Point2D;
      p2: Point2D;
      hasCustomMid: boolean;
      /** Signed perpendicular sagitta fraction of original chord (0 for straight roads) */
      sagittaRatio: number;
    }
  >;
}

export function snapshotRoadLoop(
  net: ShirazNetwork,
  nodeIds: string[],
  edgeIds: string[]
): RoadLoopSnapshot {
  const nodes: Record<string, Point2D> = {};
  const nodeAxes: RoadLoopSnapshot['nodeAxes'] = {};
  const attachedNodes: string[] = [];
  const edgeSet = new Set(edgeIds);
  let sx = 0;
  let sy = 0;
  let cnt = 0;
  for (const nid of nodeIds) {
    const n = net.nodes[nid];
    if (!n) continue;
    nodes[nid] = { x: n.x, y: n.y };
    sx += n.x;
    sy += n.y;
    cnt++;
  }
  const centroid = cnt > 0 ? { x: sx / cnt, y: sy / cnt } : { x: 0, y: 0 };

  for (const nid of nodeIds) {
    const n = net.nodes[nid];
    if (!n) continue;
    const extEdges = Object.values(net.edges).filter(
      (e) => !edgeSet.has(e.id) && (e.fromNodeId === nid || e.toNodeId === nid)
    );
    if (extEdges.length > 0) attachedNodes.push(nid);
    if (extEdges.length === 1) {
      const ee = extEdges[0];
      const farNodeId = ee.fromNodeId === nid ? ee.toNodeId : ee.fromNodeId;
      const far = net.nodes[farNodeId];
      if (far) {
        const dx = n.x - far.x;
        const dy = n.y - far.y;
        const d = Math.hypot(dx, dy);
        if (d > 1.0) {
          nodeAxes[nid] = { farNodeId, farPt: { x: far.x, y: far.y }, origDist: d, ux: dx / d, uy: dy / d };
        }
      }
    }
  }

  const edges: RoadLoopSnapshot['edges'] = {};
  for (const e of Object.values(net.edges)) {
    if (!edgeSet.has(e.id) && !nodes[e.fromNodeId] && !nodes[e.toNodeId]) continue;
    const a = net.nodes[e.fromNodeId];
    const b = net.nodes[e.toNodeId];
    if (!a || !b) continue;
    const cx = e.cx ?? (a.x + b.x) * 0.5;
    const cy = e.cy ?? (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy) || 1;
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const nx = -dy / chord;
    const ny = dx / chord;
    const sagittaRatio = ((cx - mx) * nx + (cy - my) * ny) / chord;
    edges[e.id] = {
      cx,
      cy,
      p0: { x: a.x, y: a.y },
      p2: { x: b.x, y: b.y },
      hasCustomMid: e.cx !== undefined && e.cy !== undefined,
      sagittaRatio,
    };
  }
  return { centroid, nodes, nodeAxes, attachedNodes, edges };
}

/**
 * Transforms a real road loop from `snap` with explicit protection for surrounding streets:
 * - `'fixed_roads'`: keeps EVERY node touching an exterior street 100% frozen (Δ=0m, Δθ=0°);
 *   only reshapes the loop's own curve control points & free interior ring nodes!
 * - `'along_axis'`: slides each attached node strictly along its exterior street centerline so
 *   surrounding streets keep their exact compass bearing (0.00° twist/bend!) while the loop grows/shrinks.
 * - `'free'`: moves all boundary nodes freely (for relocating/rotating the whole intersection).
 */
export function applyRoadLoopTransform(
  net: ShirazNetwork,
  snap: RoadLoopSnapshot,
  nodeIds: string[],
  edgeIds: string[],
  opts: {
    scaleX?: number;
    scaleY?: number;
    rotDeg?: number;
    offsetM?: number;
    dx?: number;
    dy?: number;
    mode?: LoopSurroundingMode;
  }
): void {
  const mode: LoopSurroundingMode = opts.mode ?? 'free';
  const sx = opts.scaleX ?? 1;
  const sy = opts.scaleY ?? 1;
  const rad = ((opts.rotDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const off = opts.offsetM ?? 0;
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  const c = snap.centroid;
  const attachedSet = new Set(snap.attachedNodes);

  const xf = (p: Point2D, offsetMult = 1): Point2D => {
    let lx = p.x - c.x;
    let ly = p.y - c.y;
    const len = Math.hypot(lx, ly);
    if (off !== 0 && len > 0.2) {
      const f = Math.max(0.2, (len + off * offsetMult) / len);
      lx *= f;
      ly *= f;
    }
    lx *= sx;
    ly *= sy;
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    return { x: c.x + rx + dx, y: c.y + ry + dy };
  };

  for (const nid of nodeIds) {
    const base = snap.nodes[nid];
    const n = net.nodes[nid];
    if (!base || !n) continue;

    if (mode === 'fixed_roads' && attachedSet.has(nid)) {
      // Surrounding streets stay 100.00% FROZEN!
      n.x = base.x;
      n.y = base.y;
      continue;
    }

    const desired = xf(base, 1);
    if (mode === 'along_axis' && attachedSet.has(nid)) {
      const axis = snap.nodeAxes[nid];
      if (axis) {
        // Project desired displacement onto original exterior street ray (far -> node0) => 0.00° twist!
        const proj = (desired.x - axis.farPt.x) * axis.ux + (desired.y - axis.farPt.y) * axis.uy;
        const clamped = Math.max(3.0, Math.min(axis.origDist + 60, proj));
        n.x = axis.farPt.x + axis.ux * clamped;
        n.y = axis.farPt.y + axis.uy * clamped;
      } else {
        // Junction with 2+ exterior roads: keep pinned so we never distort multiple streets
        n.x = base.x;
        n.y = base.y;
      }
      continue;
    }

    n.x = desired.x;
    n.y = desired.y;
  }

  const bEdgeSet = new Set(edgeIds);
  for (const [eid, es] of Object.entries(snap.edges)) {
    const e = net.edges[eid];
    if (!e) continue;
    const a = net.nodes[e.fromNodeId];
    const b = net.nodes[e.toNodeId];
    if (!a || !b) continue;
    if (bEdgeSet.has(eid)) {
      if (mode === 'fixed_roads') {
        // Because endpoints stay pinned, shift quadratic Bézier control point by 2× so the
        // actual asphalt curb midpoint tracks the full slider delta smoothly!
        const mid0 = { x: (es.p0.x + es.p2.x) * 0.5, y: (es.p0.y + es.p2.y) * 0.5 };
        const curvePt0 = { x: (mid0.x + es.cx) * 0.5, y: (mid0.y + es.cy) * 0.5 };
        const targetMid = xf(curvePt0, 1);
        e.cx = targetMid.x * 2 - mid0.x;
        e.cy = targetMid.y * 2 - mid0.y;
      } else {
        const nc = xf({ x: es.cx, y: es.cy }, 1);
        e.cx = nc.x;
        e.cy = nc.y;
      }
    } else if (es.hasCustomMid) {
      if (mode === 'fixed_roads') {
        // Exact original control point — ZERO change to surrounding streets!
        e.cx = es.cx;
        e.cy = es.cy;
      } else if (mode === 'along_axis') {
        // Recompute control point along the NEW chord using clamped sagitta ratio
        // => surrounding streets keep exact alignment AND tiny connectors never blister!
        const cdx = b.x - a.x;
        const cdy = b.y - a.y;
        const chord = Math.hypot(cdx, cdy) || 1;
        const nx = -cdy / chord;
        const ny = cdx / chord;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const clampedSag = Math.max(-chord * 0.42, Math.min(chord * 0.42, es.sagittaRatio * chord));
        e.cx = mx + nx * clampedSag;
        e.cy = my + ny * clampedSag;
      } else {
        const daX = a.x - es.p0.x;
        const daY = a.y - es.p0.y;
        const dbX = b.x - es.p2.x;
        const dbY = b.y - es.p2.y;
        e.cx = es.cx + (daX + dbX) * 0.5;
        e.cy = es.cy + (daY + dbY) * 0.5;
      }
    }
  }
}

/** Moves a single real node by (nx, ny) while smoothly preserving attached edge curve offsets */
export function moveRoadNodeSmooth(net: ShirazNetwork, nodeId: string, nx: number, ny: number): void {
  const n = net.nodes[nodeId];
  if (!n) return;
  const dx = nx - n.x;
  const dy = ny - n.y;
  if (Math.hypot(dx, dy) < 1e-5) return;
  n.x = nx;
  n.y = ny;
  for (const e of Object.values(net.edges)) {
    if (e.fromNodeId !== nodeId && e.toNodeId !== nodeId) continue;
    if (e.cx !== undefined && e.cy !== undefined) {
      e.cx += dx * 0.5;
      e.cy += dy * 0.5;
    }
  }
}

/** Adjusts real road edge length by moving `movingNodeId` along the edge vector from `fixedNodeId` */
export function setRoadLoopEdgeLength(
  net: ShirazNetwork,
  edgeId: string,
  fixedNodeId: string,
  movingNodeId: string,
  targetLenM: number
): void {
  const e = net.edges[edgeId];
  const pFix = net.nodes[fixedNodeId];
  const pMov = net.nodes[movingNodeId];
  if (!e || !pFix || !pMov) return;
  const dx = pMov.x - pFix.x;
  const dy = pMov.y - pFix.y;
  const cur = Math.hypot(dx, dy);
  if (cur < 0.05) return;
  const clamped = Math.max(1.5, Math.min(200, targetLenM));
  const ux = dx / cur;
  const uy = dy / cur;
  moveRoadNodeSmooth(net, movingNodeId, pFix.x + ux * clamped, pFix.y + uy * clamped);
}

/** Sets total asphalt width (via laneWidth) for one or more real road edges */
export function setRoadEdgeTotalWidth(net: ShirazNetwork, edgeIds: string[], targetTotalWidthM: number): void {
  const clamped = Math.max(2.2, Math.min(28, targetTotalWidthM));
  for (const eid of edgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    const laneCount = Math.max(1, e.lanesForward + e.lanesBackward);
    const hasMed = getEdgeMedianGap(e);
    const perLane = Math.max(2.0, (clamped - hasMed) / laneCount);
    e.laneWidth = Number(perLane.toFixed(2));
  }
}

/**
 * Automatically detects small closed road loops (triangular gore islands, slip-lane islands,
 * small oval roundabouts like میدان قدمگاه شرقی) inside the optional viewport bbox!
 */
export function detectChannelIslands(
  net: ShirazNetwork,
  elev: ElevationLevel = 0,
  bbox?: { minX: number; maxX: number; minY: number; maxY: number },
  maxResults = 250
): DetectedIslandCandidate[] {
  const existingKeys = new Set<string>();
  if (net.islands) {
    for (const isl of Object.values(net.islands)) {
      if (isl.boundaryEdgeIds?.length) {
        existingKeys.add([...isl.boundaryEdgeIds].sort().join('|'));
      }
    }
  }

  // Build adjacency strictly for visible edges at `elev` within bbox
  const adj = new Map<string, Array<{ edge: RoadEdge; nextNodeId: string; len: number; hw: number }>>();
  for (const e of Object.values(net.edges)) {
    if (e.elevation !== elev || !isEdgeVisible(net, e)) continue;
    const a = net.nodes[e.fromNodeId];
    const b = net.nodes[e.toNodeId];
    if (!a || !b) continue;
    if (bbox && (Math.max(a.x, b.x) < bbox.minX || Math.min(a.x, b.x) > bbox.maxX || Math.max(a.y, b.y) < bbox.minY || Math.min(a.y, b.y) > bbox.maxY)) {
      continue;
    }
    const c = getEdgeCurve(e, net.nodes);
    if (!c || c.length > 130) continue;
    const hw = getEdgeTotalWidth(e) * 0.5;
    if (!adj.has(e.fromNodeId)) adj.set(e.fromNodeId, []);
    if (!adj.has(e.toNodeId)) adj.set(e.toNodeId, []);
    adj.get(e.fromNodeId)!.push({ edge: e, nextNodeId: e.toNodeId, len: c.length, hw });
    adj.get(e.toNodeId)!.push({ edge: e, nextNodeId: e.fromNodeId, len: c.length, hw });
  }

  const seenLoops = new Set<string>();
  const results: DetectedIslandCandidate[] = [];

  // Run tight planar half-edge face walk (turn sharpest right/left at each vertex)
  for (const [startNode, links] of adj.entries()) {
    if (results.length >= maxResults) break;
    if (links.length < 2) continue;
    for (const first of links) {
      if (results.length >= maxResults) break;
      const walk = (turnSign: 1 | -1) => {
        const edgeIds: string[] = [first.edge.id];
        const nodes: string[] = [startNode, first.nextNodeId];
        let curNode = first.nextNodeId;
        let prevNode = startNode;
        let prevEdgeId = first.edge.id;
        let perim = first.len;
        let steps = 0;

        while (curNode !== startNode && steps < 7 && perim < 260) {
          steps++;
          const options = adj.get(curNode);
          if (!options || options.length < 2) return;
          const pCur = net.nodes[curNode];
          const pPrev = net.nodes[prevNode];
          const inAng = Math.atan2(pPrev.y - pCur.y, pPrev.x - pCur.x);

          let bestOpt = null;
          let bestDelta = Infinity;
          for (const opt of options) {
            if (opt.edge.id === prevEdgeId) continue;
            const pNxt = net.nodes[opt.nextNodeId];
            const outAng = Math.atan2(pNxt.y - pCur.y, pNxt.x - pCur.x);
            let dAng = turnSign * (outAng - inAng);
            while (dAng <= 0.001) dAng += Math.PI * 2;
            while (dAng > Math.PI * 2) dAng -= Math.PI * 2;
            if (dAng < bestDelta) {
              bestDelta = dAng;
              bestOpt = opt;
            }
          }
          if (!bestOpt) return;
          if (bestOpt.nextNodeId !== startNode && nodes.includes(bestOpt.nextNodeId)) return;
          edgeIds.push(bestOpt.edge.id);
          prevNode = curNode;
          prevEdgeId = bestOpt.edge.id;
          curNode = bestOpt.nextNodeId;
          perim += bestOpt.len;
          if (curNode !== startNode) nodes.push(curNode);
        }

        if (curNode !== startNode || edgeIds.length < 3 || edgeIds.length > 7) return;
        const key = [...edgeIds].sort().join('|');
        if (seenLoops.has(key) || existingKeys.has(key)) return;
        seenLoops.add(key);

        // Use exact inner-curb contour matching drawRoadLayer pixel-for-pixel (curbExtra = 1.8m => +0.90m)!
        const finalPts = computeLoopInnerContour(net, edgeIds, nodes, 0.9);
        if (finalPts.length < 3) return;
        const finalStats = computePolyStats(finalPts);
        if (finalStats.area < 0.3 || finalStats.area > 4200 || finalStats.perimeter > 280) return;

        results.push({
          key,
          boundaryEdgeIds: edgeIds,
          boundaryNodeIds: nodes,
          points: finalPts,
          area: finalStats.area,
          perimeter: finalStats.perimeter,
          centroid: finalStats.centroid,
          elevation: elev,
        });
      };

      walk(1);
    }
  }

  return results;
}

/** Traces a contiguous same-name/same-elevation one-way chain starting from `seedEdgeId` */
function traceOneWayChain(net: ShirazNetwork, seedEdgeId: string): string[] {
  const seed = net.edges[seedEdgeId];
  if (!seed) return [seedEdgeId];
  const sameChain = (a: RoadEdge, b: RoadEdge) =>
    a.id !== b.id &&
    a.elevation === b.elevation &&
    (a.name || '') === (b.name || '') &&
    a.lanesBackward === 0 &&
    b.lanesBackward === 0 &&
    a.roadClass === b.roadClass;

  const chain: string[] = [seedEdgeId];
  const used = new Set<string>([seedEdgeId]);

  // Walk forward from toNode (stop at major splits >= 3 one-ways or max 4 edges)
  let cur = seed;
  for (let i = 0; i < 4; i++) {
    const inc = getIncidentEdges(net, cur.toNodeId, cur.elevation);
    const nexts = inc.filter((e) => !used.has(e.id) && e.fromNodeId === cur.toNodeId && sameChain(cur, e));
    if (nexts.length !== 1) break;
    // Check angle is nearly straight (same carriageway continuation)
    const c1 = getEdgeCurve(cur, net.nodes);
    const c2 = getEdgeCurve(nexts[0], net.nodes);
    if (!c1 || !c2) break;
    const t1 = quadTangent(c1.p0, c1.p1, c1.p2, 0.96);
    const t2 = quadTangent(c2.p0, c2.p1, c2.p2, 0.04);
    if (t1.x * t2.x + t1.y * t2.y < 0.85) break;
    chain.push(nexts[0].id);
    used.add(nexts[0].id);
    cur = nexts[0];
  }

  // Walk backward from fromNode
  cur = seed;
  for (let i = 0; i < 4; i++) {
    const inc = getIncidentEdges(net, cur.fromNodeId, cur.elevation);
    const prevs = inc.filter((e) => !used.has(e.id) && e.toNodeId === cur.fromNodeId && sameChain(cur, e));
    if (prevs.length !== 1) break;
    const c1 = getEdgeCurve(prevs[0], net.nodes);
    const c2 = getEdgeCurve(cur, net.nodes);
    if (!c1 || !c2) break;
    const t1 = quadTangent(c1.p0, c1.p1, c1.p2, 0.96);
    const t2 = quadTangent(c2.p0, c2.p1, c2.p2, 0.04);
    if (t1.x * t2.x + t1.y * t2.y < 0.85) break;
    chain.unshift(prevs[0].id);
    used.add(prevs[0].id);
    cur = prevs[0];
  }

  return chain;
}

/** Auto-pairs a clicked one-way edge (e.g. انقلاب اسلامی `e2504`/`e975`) with its opposite parallel carriageway (`e1952`) */
export function findParallelDualPair(
  net: ShirazNetwork,
  seedEdgeId: string
): { sideAEdgeIds: string[]; sideBEdgeIds: string[]; avgGapM: number } | null {
  const seed = net.edges[seedEdgeId];
  const sc = seed ? getEdgeCurve(seed, net.nodes) : null;
  if (!seed || !sc) return null;

  const sideA = traceOneWayChain(net, seedEdgeId);
  const sideASet = new Set(sideA);
  const midA = quadPoint(sc.p0, sc.p1, sc.p2, 0.5);
  const tanA = quadTangent(sc.p0, sc.p1, sc.p2, 0.5);

  let bestEdge: RoadEdge | null = null;
  let bestDist = 42;

  for (const e of Object.values(net.edges)) {
    if (sideASet.has(e.id) || e.elevation !== seed.elevation || !isEdgeVisible(net, e)) continue;
    if (seed.name && e.name && e.name !== seed.name) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    // Project midA onto e
    let minD = Infinity;
    let bestT = 0.5;
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const p = quadPoint(c.p0, c.p1, c.p2, t);
      const d = Math.hypot(p.x - midA.x, p.y - midA.y);
      if (d < minD) {
        minD = d;
        bestT = t;
      }
    }
    if (minD < 3.5 || minD > bestDist) continue;
    const tanB = quadTangent(c.p0, c.p1, c.p2, bestT);
    const dot = tanA.x * tanB.x + tanA.y * tanB.y;
    // Parallel (either same or opposite direction, within ~25°)
    if (Math.abs(dot) < 0.88) continue;
    if (minD < bestDist) {
      bestDist = minD;
      bestEdge = e;
    }
  }

  if (!bestEdge) return null;
  const sideB = traceOneWayChain(net, bestEdge.id).filter((id) => !sideASet.has(id));
  if (sideB.length === 0) return null;

  return { sideAEdgeIds: sideA, sideBEdgeIds: sideB, avgGapM: bestDist };
}

interface SampledChainPt {
  s: number;
  p: Point2D;
  tan: Point2D;
  hw: number;
  edgeId: string;
  localS: number;
  dir: 'fwd' | 'bwd';
}

function sampleEdgeChain(net: ShirazNetwork, edgeIds: string[], stepM = 8): { pts: SampledChainPt[]; length: number } {
  const pts: SampledChainPt[] = [];
  let accS = 0;

  for (let ei = 0; ei < edgeIds.length; ei++) {
    const e = net.edges[edgeIds[ei]];
    const c = e ? getEdgeCurve(e, net.nodes) : null;
    if (!e || !c) continue;
    // Determine traversal direction matching neighboring edge if possible
    let forward = true;
    if (ei > 0) {
      const prev = net.edges[edgeIds[ei - 1]];
      if (prev && (e.toNodeId === prev.toNodeId || e.toNodeId === prev.fromNodeId)) forward = false;
    } else if (edgeIds.length > 1) {
      const next = net.edges[edgeIds[1]];
      if (next && (e.fromNodeId === next.fromNodeId || e.fromNodeId === next.toNodeId)) forward = false;
    }
    const hw = getEdgeTotalWidth(e) * 0.5;
    const count = Math.max(2, Math.round(c.length / stepM));
    for (let i = ei === 0 ? 0 : 1; i <= count; i++) {
      const f = i / count;
      const localS = f * c.length;
      const t = sToT(c, forward ? localS : c.length - localS);
      const p = quadPoint(c.p0, c.p1, c.p2, t);
      const rawT = quadTangent(c.p0, c.p1, c.p2, t);
      const tan = forward ? rawT : { x: -rawT.x, y: -rawT.y };
      pts.push({ s: accS + localS, p, tan, hw, edgeId: e.id, localS: forward ? localS : c.length - localS, dir: forward ? 'fwd' : 'bwd' });
    }
    accS += c.length;
  }

  return { pts, length: accS };
}

export interface DualMedianRun {
  sA: number;
  sB: number;
  style: MedianStyle;
  poly: Point2D[];
  centerLine: Point2D[];
  isCut: boolean;
  allowUTurn: boolean;
  uturnDirection: 'both' | 'fwd_to_bwd' | 'bwd_to_fwd';
  cutId?: string;
}

export interface DualMedianGeometry {
  totalLengthM: number;
  avgGapM: number;
  minGapM: number;
  maxGapM: number;
  runs: DualMedianRun[];
  fullPoly: Point2D[];
  midLine: Point2D[];
  pairLinks: Array<{
    s: number;
    pA: Point2D;
    pB: Point2D;
    edgeAId: string;
    localSA: number;
    dirA: 'fwd' | 'bwd';
    edgeBId: string;
    localSB: number;
    dirB: 'fwd' | 'bwd';
  }>;
}

/** Computes exact separator island polygons, skewed cuts, and U-turn crossing vectors between two parallel edges */
export function computeDualMedianGeometry(net: ShirazNetwork, strip: DualMedianStrip): DualMedianGeometry {
  if (strip.shapeMode === 'custom_poly' && strip.customPoints && strip.customPoints.length >= 3) {
    const st = computePolyStats(strip.customPoints);
    return {
      totalLengthM: Math.max(st.width, st.height),
      avgGapM: Math.min(st.width, st.height),
      minGapM: Math.min(st.width, st.height),
      maxGapM: Math.max(st.width, st.height),
      runs: [
        {
          sA: 0,
          sB: Math.max(st.width, st.height),
          style: strip.style,
          poly: strip.customPoints,
          centerLine: [st.centroid],
          isCut: false,
          allowUTurn: false,
          uturnDirection: 'both',
        },
      ],
      fullPoly: strip.customPoints,
      midLine: [st.centroid],
      pairLinks: [],
    };
  }

  const chainA = sampleEdgeChain(net, strip.sideAEdgeIds, 6);
  const chainB = sampleEdgeChain(net, strip.sideBEdgeIds, 6);
  if (chainA.pts.length < 2 || chainB.pts.length < 2) {
    return { totalLengthM: 0, avgGapM: 0, minGapM: 0, maxGapM: 0, runs: [], fullPoly: [], midLine: [], pairLinks: [] };
  }

  // Pair each sample on chainA to closest inner-curb point on chainB
  const skewRad = ((strip.angleDeg || 0) * Math.PI) / 180;
  const skewTan = Math.tan(Math.max(-1.0, Math.min(1.0, skewRad)));
  const trim0 = Math.max(0, strip.startOffsetM ?? 0);
  const trim1 = Math.max(trim0 + 2, chainA.length - Math.max(0, strip.endOffsetM ?? 0));

  const pairLinks: DualMedianGeometry['pairLinks'] = [];
  let sumGap = 0;
  let minGap = Infinity;
  let maxGap = 0;

  for (const a of chainA.pts) {
    if (a.s < trim0 - 0.5 || a.s > trim1 + 0.5) continue;
    let bestB = chainB.pts[0];
    let bestD = Infinity;
    for (const b of chainB.pts) {
      const d = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y);
      if (d < bestD) {
        bestD = d;
        bestB = b;
      }
    }
    const dx = bestB.p.x - a.p.x;
    const dy = bestB.p.y - a.p.y;
    const cDist = Math.hypot(dx, dy) || 1;
    const ux = dx / cDist;
    const uy = dy / cDist;
    // Inner curbs sit facing each other across the gap!
    const pA: Point2D = { x: a.p.x + ux * a.hw, y: a.p.y + uy * a.hw };
    const pB: Point2D = { x: bestB.p.x - ux * bestB.hw, y: bestB.p.y - uy * bestB.hw };
    const gap = Math.max(0, cDist - a.hw - bestB.hw);
    if (gap > 0.2 && gap < 50) {
      pairLinks.push({
        s: a.s,
        pA,
        pB,
        edgeAId: a.edgeId,
        localSA: a.localS,
        dirA: a.dir,
        edgeBId: bestB.edgeId,
        localSB: bestB.localS,
        dirB: bestB.dir,
      });
      sumGap += gap;
      if (gap < minGap) minGap = gap;
      if (gap > maxGap) maxGap = gap;
    }
  }

  if (pairLinks.length < 2) {
    return { totalLengthM: 0, avgGapM: 0, minGapM: 0, maxGapM: 0, runs: [], fullPoly: [], midLine: [], pairLinks: [] };
  }

  // Apply end-cap skew angle cleanly to first & last link
  const applySkew = (idx: number, sign: 1 | -1) => {
    const lk = pairLinks[idx];
    const gapW = Math.hypot(lk.pB.x - lk.pA.x, lk.pB.y - lk.pA.y);
    const ref = pairLinks[Math.min(pairLinks.length - 1, Math.max(0, idx + sign))];
    const tx = ref.pA.x - lk.pA.x;
    const ty = ref.pA.y - lk.pA.y;
    const tl = Math.hypot(tx, ty) || 1;
    const shift = Math.max(-gapW * 0.6, Math.min(gapW * 0.6, gapW * 0.5 * skewTan));
    lk.pB = { x: lk.pB.x + (tx / tl) * shift, y: lk.pB.y + (ty / tl) * shift };
  };
  if (Math.abs(skewRad) > 0.02 && pairLinks.length >= 2) {
    applySkew(0, 1);
    applySkew(pairLinks.length - 1, -1);
  }

  const fullPoly = [...pairLinks.map((l) => l.pA), ...[...pairLinks].reverse().map((l) => l.pB)];
  const midLine = pairLinks.map((l) => ({ x: (l.pA.x + l.pB.x) * 0.5, y: (l.pA.y + l.pB.y) * 0.5 }));

  // Partition into contiguous runs split by strip.cuts!
  const cuts: DualMedianCut[] = strip.cuts ?? [];
  const sMin = pairLinks[0].s;
  const sMax = pairLinks[pairLinks.length - 1].s;
  const breaks: number[] = [sMin, sMax];
  for (const c of cuts) {
    const a = Math.max(sMin, Math.min(sMax, Math.min(c.startM, c.endM)));
    const b = Math.max(sMin, Math.min(sMax, Math.max(c.startM, c.endM)));
    if (b - a > 0.5) breaks.push(a, b);
  }
  breaks.sort((x, y) => x - y);
  const uniq: number[] = [breaks[0]];
  for (let i = 1; i < breaks.length; i++) {
    if (breaks[i] - uniq[uniq.length - 1] > 0.25) uniq.push(breaks[i]);
  }

  const lerpLink = (targetS: number) => {
    for (let i = 0; i < pairLinks.length - 1; i++) {
      const a = pairLinks[i];
      const b = pairLinks[i + 1];
      if (targetS >= a.s && targetS <= b.s) {
        const f = b.s > a.s ? (targetS - a.s) / (b.s - a.s) : 0;
        return {
          s: targetS,
          pA: { x: a.pA.x + (b.pA.x - a.pA.x) * f, y: a.pA.y + (b.pA.y - a.pA.y) * f },
          pB: { x: a.pB.x + (b.pB.x - a.pB.x) * f, y: a.pB.y + (b.pB.y - a.pB.y) * f },
        };
      }
    }
    return targetS <= pairLinks[0].s ? pairLinks[0] : pairLinks[pairLinks.length - 1];
  };

  const runs: DualMedianRun[] = [];
  for (let i = 0; i < uniq.length - 1; i++) {
    const sA = uniq[i];
    const sB = uniq[i + 1];
    const mid = (sA + sB) * 0.5;
    let effStyle = strip.style;
    let isCut = false;
    let allowUTurn = false;
    let uturnDirection: 'both' | 'fwd_to_bwd' | 'bwd_to_fwd' = 'both';
    let cutId: string | undefined;

    for (const c of cuts) {
      if (mid >= Math.min(c.startM, c.endM) && mid <= Math.max(c.startM, c.endM)) {
        effStyle = c.style;
        isCut = true;
        allowUTurn = c.allowUTurn;
        uturnDirection = c.uturnDirection;
        cutId = c.id;
      }
    }

    const runLinks = [lerpLink(sA), ...pairLinks.filter((l) => l.s > sA + 0.1 && l.s < sB - 0.1), lerpLink(sB)];
    if (runLinks.length < 2) continue;
    const poly = [...runLinks.map((l) => l.pA), ...[...runLinks].reverse().map((l) => l.pB)];
    const centerLine = runLinks.map((l) => ({ x: (l.pA.x + l.pB.x) * 0.5, y: (l.pA.y + l.pB.y) * 0.5 }));
    runs.push({ sA, sB, style: effStyle, poly, centerLine, isCut, allowUTurn, uturnDirection, cutId });
  }

  return {
    totalLengthM: Math.max(0, sMax - sMin),
    avgGapM: sumGap / pairLinks.length,
    minGapM: minGap === Infinity ? 0 : minGap,
    maxGapM: maxGap,
    runs,
    fullPoly,
    midLine,
    pairLinks,
  };
}

/** Symmetrically pushes/pulls sideA & sideB control points (cx, cy) so gap equals exact `targetGapM` meters! */
export function applyDualMedianGapWidth(net: ShirazNetwork, strip: DualMedianStrip, targetGapM: number): boolean {
  const geo = computeDualMedianGeometry(net, strip);
  if (geo.pairLinks.length < 2) return false;
  const deltaPerSide = (targetGapM - geo.avgGapM) * 0.5;
  if (Math.abs(deltaPerSide) < 0.05) return false;

  const sideANodes = new Set<string>();
  const sideBNodes = new Set<string>();
  for (const eid of strip.sideAEdgeIds) {
    const e = net.edges[eid];
    if (e) { sideANodes.add(e.fromNodeId); sideANodes.add(e.toNodeId); }
  }
  for (const eid of strip.sideBEdgeIds) {
    const e = net.edges[eid];
    if (e) { sideBNodes.add(e.fromNodeId); sideBNodes.add(e.toNodeId); }
  }
  const nodeDegree = new Map<string, number>();
  for (const e of Object.values(net.edges)) {
    nodeDegree.set(e.fromNodeId, (nodeDegree.get(e.fromNodeId) ?? 0) + 1);
    nodeDegree.set(e.toNodeId, (nodeDegree.get(e.toNodeId) ?? 0) + 1);
  }
  const origNodePos = new Map<string, { x: number; y: number }>();
  for (const nid of [...sideANodes, ...sideBNodes]) {
    const nd = net.nodes[nid];
    if (nd) origNodePos.set(nid, { x: nd.x, y: nd.y });
  }
  const shiftedNodes = new Set<string>();

  const pickNormalFromAtoB = (refPt: { x: number; y: number }, tangentX: number, tangentY: number) => {
    const best = geo.pairLinks.reduce((acc, lk) =>
      Math.hypot((lk.pA.x + lk.pB.x) * 0.5 - refPt.x, (lk.pA.y + lk.pB.y) * 0.5 - refPt.y) <
      Math.hypot((acc.pA.x + acc.pB.x) * 0.5 - refPt.x, (acc.pA.y + acc.pB.y) * 0.5 - refPt.y)
        ? lk
        : acc
    );
    const tl = Math.hypot(tangentX, tangentY) || 1;
    const tx = tangentX / tl;
    const ty = tangentY / tl;
    // Project A->B vector onto the perpendicular of the road tangent so ends never drift longitudinally
    const rx = best.pB.x - best.pA.x;
    const ry = best.pB.y - best.pA.y;
    let nx = -ty;
    let ny = tx;
    if (rx * nx + ry * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { nx, ny };
  };

  const shiftChain = (edgeIds: string[], sign: 1 | -1, ownNodes: Set<string>, otherNodes: Set<string>) => {
    const edgeSet = new Set(edgeIds);
    const clampedDelta = Math.max(-18, Math.min(18, deltaPerSide));
    for (const eid of edgeIds) {
      const e = net.edges[eid];
      const a = e ? net.nodes[e.fromNodeId] : null;
      const b = e ? net.nodes[e.toNodeId] : null;
      if (!e || !a || !b) continue;
      const oa = origNodePos.get(e.fromNodeId) ?? a;
      const ob = origNodePos.get(e.toNodeId) ?? b;
      const mid = { x: (oa.x + ob.x) * 0.5, y: (oa.y + ob.y) * 0.5 };
      const { nx, ny } = pickNormalFromAtoB(mid, ob.x - oa.x, ob.y - oa.y);

      let movedA = false;
      let movedB = false;
      for (const nid of [e.fromNodeId, e.toNodeId]) {
        if (otherNodes.has(nid) || !ownNodes.has(nid)) continue;
        if (shiftedNodes.has(nid)) {
          if (nid === e.fromNodeId) movedA = true;
          if (nid === e.toNodeId) movedB = true;
          continue;
        }
        // Shift chain-only nodes (degree <= 2) so straight dual carriageways remain strictly parallel
        const deg = nodeDegree.get(nid) ?? 0;
        const incCount = Object.values(net.edges).filter((ed) => edgeSet.has(ed.id) && (ed.fromNodeId === nid || ed.toNodeId === nid)).length;
        if (deg <= incCount) {
          const nd = net.nodes[nid];
          nd.x += nx * clampedDelta * sign;
          nd.y += ny * clampedDelta * sign;
          shiftedNodes.add(nid);
          if (nid === e.fromNodeId) movedA = true;
          if (nid === e.toNodeId) movedB = true;
        }
      }

      if (movedA && movedB) {
        e.cx += nx * clampedDelta * sign;
        e.cy += ny * clampedDelta * sign;
      } else if (movedA || movedB) {
        // Endpoint moved on one side only: offset midpoint by average + remaining bow so midpoint tracks delta
        e.cx += nx * clampedDelta * sign * 1.5;
        e.cy += ny * clampedDelta * sign * 1.5;
      } else {
        // Both endpoints anchored to cross-street junctions: bow control point by exact 2× sagitta formula
        e.cx += nx * clampedDelta * sign * 2.0;
        e.cy += ny * clampedDelta * sign * 2.0;
      }
    }
  };

  shiftChain(strip.sideAEdgeIds, -1, sideANodes, sideBNodes);
  shiftChain(strip.sideBEdgeIds, 1, sideBNodes, sideANodes);
  strip.gapWidthM = targetGapM;
  return true;
}

export interface EdgeCurvatureMetrics {
  lengthM: number;
  chordLenM: number;
  sagittaM: number;
  approxRadiusM: number;
  deflectionDeg: number;
}

export function computeEdgeCurvatureMetrics(edge: RoadEdge, nodes: Record<string, RoadNode>): EdgeCurvatureMetrics | null {
  const c = getEdgeCurve(edge, nodes);
  if (!c) return null;
  const dx = c.p2.x - c.p0.x;
  const dy = c.p2.y - c.p0.y;
  const chordLenM = Math.hypot(dx, dy);
  const mx = (c.p0.x + c.p2.x) * 0.5;
  const my = (c.p0.y + c.p2.y) * 0.5;
  const n = chordLenM > 1e-4 ? rightNormal(dx / chordLenM, dy / chordLenM) : { x: 0, y: 1 };
  // For quadratic Bezier, midpoint curve height = 0.5 * signed perpendicular offset of control point!
  const sagittaM = ((c.p1.x - mx) * n.x + (c.p1.y - my) * n.y) * 0.5;
  const absS = Math.abs(sagittaM);
  const approxRadiusM = absS > 0.15 ? (chordLenM * chordLenM) / (8 * absS) + absS * 0.5 : 9999;

  const t0 = quadTangent(c.p0, c.p1, c.p2, 0.01);
  const t1 = quadTangent(c.p0, c.p1, c.p2, 0.99);
  const dot = Math.max(-1, Math.min(1, t0.x * t1.x + t0.y * t1.y));
  const deflectionDeg = (Math.acos(dot) * 180) / Math.PI;

  return { lengthM: c.length, chordLenM, sagittaM, approxRadiusM, deflectionDeg };
}

/** Sets exact perpendicular curve bow (sagitta in meters; positive curves right, negative left) */
export function setEdgeSagitta(edge: RoadEdge, nodes: Record<string, RoadNode>, sagittaM: number): void {
  const a = nodes[edge.fromNodeId];
  const b = nodes[edge.toNodeId];
  if (!a || !b) return;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy) || 1;
  const n = rightNormal(dx / chord, dy / chord);
  edge.cx = (a.x + b.x) * 0.5 + n.x * sagittaM * 2.0;
  edge.cy = (a.y + b.y) * 0.5 + n.y * sagittaM * 2.0;
}

/** Locks G1 tangent continuity at `nodeId`: aligns `targetEdge`'s control point along `refEdge`'s outgoing tangent */
export function lockTangentAtNode(
  net: ShirazNetwork,
  nodeId: string,
  refEdgeId: string,
  targetEdgeId: string
): boolean {
  const node = net.nodes[nodeId];
  const refE = net.edges[refEdgeId];
  const tgtE = net.edges[targetEdgeId];
  const refC = refE ? getEdgeCurve(refE, net.nodes) : null;
  const tgtC = tgtE ? getEdgeCurve(tgtE, net.nodes) : null;
  if (!node || !refE || !tgtE || !refC || !tgtC) return false;

  const refOut =
    refE.fromNodeId === nodeId
      ? quadTangent(refC.p0, refC.p1, refC.p2, 0.02)
      : (() => {
          const t = quadTangent(refC.p0, refC.p1, refC.p2, 0.98);
          return { x: -t.x, y: -t.y };
        })();
  // Target should leave node opposite to refOut (smooth continuation!)
  const desiredX = -refOut.x;
  const desiredY = -refOut.y;
  const armDist = Math.max(8, Math.min(tgtC.length * 0.55, Math.hypot(tgtE.cx - node.x, tgtE.cy - node.y)));
  tgtE.cx = node.x + desiredX * armDist;
  tgtE.cy = node.y + desiredY * armDist;
  return true;
}

/** Creates a preset rectangle/triangle polygon centered at `center` with exact width, height & rotation */
export function buildPresetIslandPolygon(
  center: Point2D,
  shape: 'triangle' | 'rect' | 'diamond',
  widthM: number,
  heightM: number,
  rotDeg = 0
): Point2D[] {
  const hw = widthM * 0.5;
  const hh = heightM * 0.5;
  const local =
    shape === 'triangle'
      ? [
          { x: 0, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh },
        ]
      : shape === 'diamond'
      ? [
          { x: 0, y: -hh },
          { x: hw, y: 0 },
          { x: 0, y: hh },
          { x: -hw, y: 0 },
        ]
      : [
          { x: -hw, y: -hh },
          { x: hw, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh },
        ];
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return local.map((p) => ({
    x: center.x + p.x * cos - p.y * sin,
    y: center.y + p.x * sin + p.y * cos,
  }));
}

/** Formats station distance in meters using civil-engineering notation (e.g. `12.5m` -> `0+012.5`) */
export function formatStation(sM: number): string {
  const s = Math.max(0, sM);
  const km = Math.floor(s / 1000);
  const rem = s - km * 1000;
  return `${km}+${rem.toFixed(1).padStart(5, '0')}`;
}

export interface WidthOverrideStrip {
  side: 'left' | 'right';
  /** 'widen' paints matching asphalt + outer curb; 'narrow' paints cream cut + inner curb */
  kind: 'widen' | 'narrow';
  /** Closed polygon in world meters (exact added asphalt bay for widen, removed cutout for narrow) */
  polygon: Point2D[];
  /** Closed outer/inner curb band (0.9m thick) positioned strictly OUTSIDE the asphalt so it never swallows ΔW! */
  outerCurbPolygon: Point2D[];
  /** Original road curb polyline at exact halfWidth `hw` */
  baseCurbLine: Point2D[];
  /** New asphalt edge polyline (where the new inner edge of the curb sits!) */
  newCurbLine: Point2D[];
  deltaM: number;
  sStart: number;
  sEnd: number;
  spanM: number;
  taperInM: number;
  taperOutM: number;
  baseWidthM: number;
  newWidthM: number;
  /** Outward unit normal at midpoint (points away from centerline into this side) */
  midNormal: Point2D;
  /** Tangent unit vector at midpoint (from S1 toward S2) */
  midTangent: Point2D;
  startBasePt: Point2D;
  endBasePt: Point2D;
  tInNewPt: Point2D;
  tOutNewPt: Point2D;
  midBasePt: Point2D;
  midNewPt: Point2D;
  /** Sampled centerline + outward normal along the bay for drawing parallel CAD dimension bars cleanly on curved roads */
  dimSamples: Array<{ s: number; p: Point2D; n: Point2D; offNew: number }>;
}

/**
 * Computes exact non-schematic world-space polygons & CAD dimensioning anchors for a two-point
 * asymmetric `RoadWidthOverride` with smooth linear transition tapers (`taperInM`, `taperOutM`).
 */
export function computeWidthOverrideSidePolygons(
  edge: RoadEdge,
  nodes: Record<string, RoadNode>,
  ov: RoadWidthOverride
): WidthOverrideStrip[] {
  const c = getEdgeCurve(edge, nodes);
  if (!c || c.length < 0.5) return [];
  const baseWidthM = getEdgeTotalWidth(edge);
  const hw = baseWidthM * 0.5;
  const curbW = 0.9; // Matches renderer `curbExtra * 0.5 = 0.9m`
  const sStart = Math.max(0, Math.min(c.length, Math.min(ov.startM, ov.endM)));
  const sEnd = Math.max(0, Math.min(c.length, Math.max(ov.startM, ov.endM)));
  const span = sEnd - sStart;
  if (span < 0.4) return [];

  const tIn = Math.max(0, Math.min(span * 0.48, ov.taperInM || 0));
  const tOut = Math.max(0, Math.min(span * 0.48, ov.taperOutM || 0));
  const samples = Math.max(6, Math.min(40, Math.ceil(span / 1.5)));

  // Build exact station sample list including taper breakpoints
  const sSet = new Set<number>([sStart, sEnd]);
  if (tIn > 0.05) sSet.add(sStart + tIn);
  if (tOut > 0.05) sSet.add(sEnd - tOut);
  for (let i = 1; i < samples; i++) sSet.add(sStart + (span * i) / samples);
  const stations = [...sSet].sort((a, b) => a - b);

  const rampAt = (s: number): number => {
    if (tIn > 0.05 && s < sStart + tIn) return (s - sStart) / tIn;
    if (tOut > 0.05 && s > sEnd - tOut) return (sEnd - s) / tOut;
    return 1;
  };

  const sampleAt = (s: number, sign: number) => {
    const t = sToT(c, Math.max(0, Math.min(c.length, s)));
    const p = quadPoint(c.p0, c.p1, c.p2, t);
    const tan = quadTangent(c.p0, c.p1, c.p2, t);
    const tl = Math.hypot(tan.x, tan.y) || 1;
    const rn = rightNormal(tan.x, tan.y);
    return { p, tan: { x: tan.x / tl, y: tan.y / tl }, n: { x: rn.x * sign, y: rn.y * sign } };
  };

  const buildSide = (side: 'left' | 'right', delta: number): WidthOverrideStrip | null => {
    if (Math.abs(delta) < 0.05) return null;
    const sign = side === 'right' ? 1 : -1;
    const kind: 'widen' | 'narrow' = delta > 0 ? 'widen' : 'narrow';
    const baseEdge: Point2D[] = [];
    const baseCutEdge: Point2D[] = [];
    const newEdge: Point2D[] = [];
    const curbOuter: Point2D[] = [];
    const dimSamples: Array<{ s: number; p: Point2D; n: Point2D; offNew: number }> = [];

    for (const s of stations) {
      const { p, n } = sampleAt(s, sign);
      const actualDelta = kind === 'widen' ? delta * rampAt(s) : Math.max(-(hw - 0.6), delta * rampAt(s));
      const offNew = hw + actualDelta;
      // Cover the old curb seam underneath when widening (pull base slightly inward by 0.25m for crisp anti-aliased merge),
      // and wipe completely over old curb (hw + 0.95m) when narrowing!
      baseEdge.push({ x: p.x + n.x * hw, y: p.y + n.y * hw });
      baseCutEdge.push({
        x: p.x + n.x * (kind === 'widen' ? Math.max(0, hw - 0.25) : hw + curbW + 0.12),
        y: p.y + n.y * (kind === 'widen' ? Math.max(0, hw - 0.25) : hw + curbW + 0.12),
      });
      newEdge.push({ x: p.x + n.x * offNew, y: p.y + n.y * offNew });
      // Outer curb band sits strictly OUTSIDE the asphalt edge (`offNew .. offNew + curbW` for widen,
      // `offNew - curbW .. offNew` for narrow), so ΔW is 100% pure visible asphalt!
      const offCurbFar = kind === 'widen' ? offNew + curbW : Math.max(0.15, offNew - curbW);
      curbOuter.push({ x: p.x + n.x * offCurbFar, y: p.y + n.y * offCurbFar });
      dimSamples.push({ s, p, n, offNew });
    }

    const sMid = (sStart + sEnd) * 0.5;
    const sm0 = sampleAt(sStart, sign);
    const sm1 = sampleAt(sEnd, sign);
    const smIn = sampleAt(sStart + tIn, sign);
    const smOut = sampleAt(sEnd - tOut, sign);
    const smMid = sampleAt(sMid, sign);
    const clampedDelta = kind === 'widen' ? delta : Math.max(-(hw - 0.6), delta);
    const midOff = hw + clampedDelta * rampAt(sMid);

    return {
      side,
      kind,
      polygon: [...baseCutEdge, ...[...newEdge].reverse()],
      outerCurbPolygon: [...newEdge, ...[...curbOuter].reverse()],
      baseCurbLine: baseEdge,
      newCurbLine: newEdge,
      deltaM: delta,
      sStart,
      sEnd,
      spanM: span,
      taperInM: tIn,
      taperOutM: tOut,
      baseWidthM,
      newWidthM: baseWidthM + clampedDelta,
      midNormal: smMid.n,
      midTangent: smMid.tan,
      startBasePt: { x: sm0.p.x + sm0.n.x * hw, y: sm0.p.y + sm0.n.y * hw },
      endBasePt: { x: sm1.p.x + sm1.n.x * hw, y: sm1.p.y + sm1.n.y * hw },
      tInNewPt: { x: smIn.p.x + smIn.n.x * (hw + clampedDelta), y: smIn.p.y + smIn.n.y * (hw + clampedDelta) },
      tOutNewPt: { x: smOut.p.x + smOut.n.x * (hw + clampedDelta), y: smOut.p.y + smOut.n.y * (hw + clampedDelta) },
      midBasePt: { x: smMid.p.x + smMid.n.x * hw, y: smMid.p.y + smMid.n.y * hw },
      midNewPt: { x: smMid.p.x + smMid.n.x * midOff, y: smMid.p.y + smMid.n.y * midOff },
      dimSamples,
    };
  };

  const out: WidthOverrideStrip[] = [];
  const L = buildSide('left', ov.leftDeltaM || 0);
  const R = buildSide('right', ov.rightDeltaM || 0);
  if (L) out.push(L);
  if (R) out.push(R);
  return out;
}

/**
 * Exact two-point road excision: splits `edgeId` at `startM` and `endM` (meters from `fromNode`)
 * and removes ONLY the middle segment `[startM..endM]`, preserving both flanking road stubs for
 * exact tangent-locked reconnection.
 */
export function cutRoadEdgeBetweenStations(
  net: ShirazNetwork,
  edgeId: string,
  startM: number,
  endM: number,
  makeId: (prefix: string) => string
): { cutNodeA: string | null; cutNodeB: string | null; deletedEdgeId: string | null } {
  const orig = net.edges[edgeId];
  if (!orig) return { cutNodeA: null, cutNodeB: null, deletedEdgeId: null };
  const c = getEdgeCurve(orig, net.nodes);
  if (!c || c.length < 2) return { cutNodeA: null, cutNodeB: null, deletedEdgeId: null };

  const s1 = Math.max(0.5, Math.min(c.length - 0.5, Math.min(startM, endM)));
  const s2 = Math.max(0.5, Math.min(c.length - 0.5, Math.max(startM, endM)));
  if (s2 - s1 < 1.0) return { cutNodeA: null, cutNodeB: null, deletedEdgeId: null };

  // Split at the FAR station first so `edgeIdA` still starts cleanly at `0`!
  const t2 = sToT(c, s2);
  const nBId = makeId('n_cut');
  const eLeftId = makeId('e_cl');
  const eRightId = makeId('e_cr');
  const nb = splitEdgeAt(net, edgeId, t2, nBId, eLeftId, eRightId);
  if (!nb || !net.edges[eLeftId]) return { cutNodeA: null, cutNodeB: null, deletedEdgeId: null };

  const cLeft = getEdgeCurve(net.edges[eLeftId], net.nodes);
  if (!cLeft) return { cutNodeA: null, cutNodeB: nBId, deletedEdgeId: null };
  const t1 = Math.max(0.03, Math.min(0.97, sToT(cLeft, s1)));
  const nAId = makeId('n_cut');
  const eKeepLeftId = makeId('e_ck');
  const eMidId = makeId('e_cm');
  const na = splitEdgeAt(net, eLeftId, t1, nAId, eKeepLeftId, eMidId);
  if (!na || !net.edges[eMidId]) return { cutNodeA: null, cutNodeB: nBId, deletedEdgeId: null };

  delete net.edges[eMidId];
  return { cutNodeA: nAId, cutNodeB: nBId, deletedEdgeId: eMidId };
}

/**
 * Aligns a newly drawn edge's quadratic Bézier control point `(cx, cy)` to be EXACTLY `G¹`-tangent
 * with the MOST COLLINEAR visible existing road meeting at `nodeId` (never a perpendicular side street!).
 */
export function alignEdgeStartTangent(net: ShirazNetwork, newEdgeId: string, nodeId: string): boolean {
  const ne = net.edges[newEdgeId];
  if (!ne) return false;
  const anchor = net.nodes[nodeId];
  const isStart = ne.fromNodeId === nodeId;
  const other = isStart ? net.nodes[ne.toNodeId] : net.nodes[ne.fromNodeId];
  if (!anchor || !other) return false;
  const chord = Math.hypot(other.x - anchor.x, other.y - anchor.y);
  if (chord < 0.5) return false;
  const dirX = (other.x - anchor.x) / chord;
  const dirY = (other.y - anchor.y) / chord;

  const candidates = getIncidentEdges(net, nodeId).filter((e) => e.id !== newEdgeId && isEdgeVisible(net, e));
  if (candidates.length === 0) return false;

  // Pick candidate whose outward tangent aligns MOST closely with the new edge chord direction!
  let bestHost: RoadEdge | null = null;
  let bestDot = -2;
  let bestU = { x: 1, y: 0 };
  for (const cand of candidates) {
    const hc = getEdgeCurve(cand, net.nodes);
    if (!hc) continue;
    const hostEndsAtNode = cand.toNodeId === nodeId;
    const rawTan = hostEndsAtNode ? quadTangent(hc.p0, hc.p1, hc.p2, 0.99) : quadTangent(hc.p0, hc.p1, hc.p2, 0.01);
    const sign = hostEndsAtNode ? 1 : -1;
    const tl = Math.hypot(rawTan.x, rawTan.y) || 1;
    const ux = (rawTan.x / tl) * sign;
    const uy = (rawTan.y / tl) * sign;
    const d = ux * dirX + uy * dirY;
    if (d > bestDot) {
      bestDot = d;
      bestHost = cand;
      bestU = { x: ux, y: uy };
    }
  }
  if (!bestHost) return false;

  // Place quadratic control point along exact tangent ray at ~45% of chord (clamped gently)
  const proj = (other.x - anchor.x) * bestU.x + (other.y - anchor.y) * bestU.y;
  const arm = Math.max(chord * 0.2, Math.min(chord * 0.65, proj > 0 ? proj * 0.55 : chord * 0.35));
  ne.cx = anchor.x + bestU.x * arm;
  ne.cy = anchor.y + bestU.y * arm;
  return true;
}

// =========================================================================
// EXACT CAD MULTI-POINT ROAD ALIGNMENT (PI / L / θ° / Circular Arc R / G¹)
// =========================================================================

export interface RoadAlignmentPoint {
  x: number;
  y: number;
  /** Exact horizontal circular curve radius (m) at interior PI vertex (0 = sharp corner) */
  radiusM: number;
  note?: string;
}

export interface RoadAlignmentSpec {
  points: RoadAlignmentPoint[];
  startNodeId?: string;
  startEdgeId?: string;
  endNodeId?: string;
  endEdgeId?: string;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  medianWidth: number;
  medianStyle: MedianStyle;
  roadClass: RoadClass;
  speedLimit: number;
  elevation: ElevationLevel;
  name: string;
  lockStartTangent: boolean;
  lockEndTangent: boolean;
  /** Controls which outer curb aligns flush when width differs from host road */
  curbAlign: 'center' | 'left' | 'right';
}

export interface AlignmentSegmentGeom {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  kind: 'straight' | 'arc' | 'hermite';
  lengthM: number;
}

export interface AlignmentLegInfo {
  index: number;
  lengthM: number;
  bearingDeg: number;
  /** Deflection angle relative to previous leg / host tangent (0° = perfectly straight/tangent!) */
  deflectDeg: number;
  arcRadiusM: number;
  tangentLenM: number;
  arcLenM: number;
  midPt: Point2D;
  curveCenterPt?: Point2D;
}

export interface ComputedRoadAlignment {
  segments: AlignmentSegmentGeom[];
  legs: AlignmentLegInfo[];
  totalLengthM: number;
  totalWidthM: number;
  startTangent?: Point2D;
  endTangent?: Point2D;
  startErrDeg: number;
  endErrDeg: number;
  curbOffsetM: number;
  warnings: string[];
}

function getHostTangentAtNode(net: ShirazNetwork, edgeId: string | undefined, nodeId: string | undefined, pointingIntoNew: boolean): Point2D | undefined {
  if (!nodeId) return undefined;
  const edge = edgeId ? net.edges[edgeId] : getIncidentEdges(net, nodeId).find((e) => isEdgeVisible(net, e));
  if (!edge) return undefined;
  const c = getEdgeCurve(edge, net.nodes);
  if (!c) return undefined;
  const endsAtNode = edge.toNodeId === nodeId;
  const raw = endsAtNode ? quadTangent(c.p0, c.p1, c.p2, 0.99) : quadTangent(c.p0, c.p1, c.p2, 0.01);
  const tl = Math.hypot(raw.x, raw.y) || 1;
  // Tangent leaving host across nodeId
  let ux = (raw.x / tl) * (endsAtNode ? 1 : -1);
  let uy = (raw.y / tl) * (endsAtNode ? 1 : -1);
  if (!pointingIntoNew) {
    ux = -ux;
    uy = -uy;
  }
  return { x: ux, y: uy };
}

/**
 * Computes an exact engineering road alignment from surveyor PI points `(X, Y, R)`:
 * - Straight tangents + EXACT circular horizontal curves (`T = R·tan(Δθ/2)`, `Arc = R·Δθ`)
 * - Optional exact `G¹` cubic Hermite transition when both start AND end tangents are locked
 * - Optional `curbAlign` (`left` / `right` / `center`) so unchanged curb stays 100% flush even when width changes!
 */
export function computeRoadAlignmentGeometry(
  net: ShirazNetwork,
  spec: RoadAlignmentSpec
): ComputedRoadAlignment {
  const warnings: string[] = [];
  const totalWidthM =
    (spec.lanesForward + spec.lanesBackward) * spec.laneWidth +
    (spec.medianStyle !== 'none' && spec.medianStyle !== 'double_yellow' ? spec.medianWidth : 0);
  const pts = spec.points;
  if (pts.length < 2) {
    return {
      segments: [],
      legs: [],
      totalLengthM: 0,
      totalWidthM,
      startErrDeg: 0,
      endErrDeg: 0,
      curbOffsetM: 0,
      warnings: ['حداقل ۲ نقطه (P1 و P2) برای ساخت مسیر لازم است.'],
    };
  }

  const startHostEdge = spec.startEdgeId ? net.edges[spec.startEdgeId] : undefined;
  const startHostW = startHostEdge ? getEdgeTotalWidth(startHostEdge) : totalWidthM;
  const curbOffsetM =
    spec.curbAlign === 'left'
      ? (totalWidthM - startHostW) * 0.5
      : spec.curbAlign === 'right'
      ? -(totalWidthM - startHostW) * 0.5
      : 0;

  const startTan = spec.lockStartTangent ? getHostTangentAtNode(net, spec.startEdgeId, spec.startNodeId, true) : undefined;
  const endTan = spec.lockEndTangent ? getHostTangentAtNode(net, spec.endEdgeId, spec.endNodeId, false) : undefined;

  // Compute raw bearing & deflection info per leg
  const legs: AlignmentLegInfo[] = [];
  let prevDir: Point2D | undefined = startTan;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ux = len > 1e-4 ? dx / len : 1;
    const uy = len > 1e-4 ? dy / len : 0;
    const bearingDeg = ((Math.atan2(-uy, ux) * 180) / Math.PI + 360) % 360;
    let deflectDeg = 0;
    if (prevDir) {
      const dot = Math.max(-1, Math.min(1, prevDir.x * ux + prevDir.y * uy));
      deflectDeg = (Math.acos(dot) * 180) / Math.PI;
    }
    legs.push({
      index: i,
      lengthM: len,
      bearingDeg,
      deflectDeg,
      arcRadiusM: 0,
      tangentLenM: 0,
      arcLenM: 0,
      midPt: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
    });
    prevDir = { x: ux, y: uy };
  }

  const segments: AlignmentSegmentGeom[] = [];
  const pushStraight = (a: Point2D, b: Point2D) => {
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 0.25) return;
    segments.push({ p0: a, p1: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 }, p2: b, kind: 'straight', lengthM: l });
  };

  // Special exact case: 2 points with G¹ tangent lock enabled on start/end -> subdivided Cubic Hermite!
  if (pts.length === 2 && (startTan || endTan)) {
    const p0 = { x: pts[0].x, y: pts[0].y };
    const p3 = { x: pts[1].x, y: pts[1].y };
    const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    const chU = chord > 0.1 ? { x: (p3.x - p0.x) / chord, y: (p3.y - p0.y) / chord } : { x: 1, y: 0 };
    const t0 = startTan ?? chU;
    const t3 = endTan ?? chU;
    const handle = Math.max(4, chord * 0.65);
    const sub = Math.max(4, Math.min(14, Math.ceil(chord / 16)));
    const hPts: Point2D[] = [];
    const hTans: Point2D[] = [];
    for (let i = 0; i <= sub; i++) {
      const u = i / sub;
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      hPts.push({
        x: h00 * p0.x + h10 * t0.x * handle + h01 * p3.x + h11 * t3.x * handle,
        y: h00 * p0.y + h10 * t0.y * handle + h01 * p3.y + h11 * t3.y * handle,
      });
      // Exact analytical Hermite derivative H'(u) for true 0.000° G¹ quadratic Bézier sub-segments!
      const dh00 = 6 * u2 - 6 * u;
      const dh10 = 3 * u2 - 4 * u + 1;
      const dh01 = -6 * u2 + 6 * u;
      const dh11 = 3 * u2 - 2 * u;
      const tx = dh00 * p0.x + dh10 * t0.x * handle + dh01 * p3.x + dh11 * t3.x * handle;
      const ty = dh00 * p0.y + dh10 * t0.y * handle + dh01 * p3.y + dh11 * t3.y * handle;
      const tl = Math.hypot(tx, ty) || 1;
      hTans.push({ x: tx / tl, y: ty / tl });
    }
    for (let i = 0; i < sub; i++) {
      const a = hPts[i];
      const b = hPts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.25) continue;
      // First segment's control point rides EXACTLY along `t0`, last segment's along `-t3` => 0.000° kink!
      let p1: Point2D;
      if (i === 0) {
        p1 = { x: a.x + t0.x * (len * 0.45), y: a.y + t0.y * (len * 0.45) };
      } else if (i === sub - 1) {
        p1 = { x: b.x - t3.x * (len * 0.45), y: b.y - t3.y * (len * 0.45) };
      } else {
        const ta = hTans[i];
        const tb = hTans[i + 1];
        const det = ta.x * (-tb.y) - ta.y * (-tb.x);
        if (Math.abs(det) > 0.05) {
          const r = ((b.x - a.x) * (-tb.y) - (b.y - a.y) * (-tb.x)) / det;
          p1 = r > 0 && r < len * 1.2
            ? { x: a.x + ta.x * r, y: a.y + ta.y * r }
            : { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
        } else {
          p1 = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
        }
      }
      segments.push({ p0: a, p1, p2: b, kind: 'hermite', lengthM: len });
    }
  } else {
    // General multi-PI alignment: exact Tangent – Circular Arc – Tangent (TC -> Arc -> CT)!
    let cursor: Point2D = { x: pts[0].x, y: pts[0].y };
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const next = pts[i + 1];
      const dx1 = prev.x - cur.x, dy1 = prev.y - cur.y;
      const dx2 = next.x - cur.x, dy2 = next.y - cur.y;
      const l1 = Math.hypot(dx1, dy1);
      const l2 = Math.hypot(dx2, dy2);
      if (l1 < 0.5 || l2 < 0.5) continue;
      const u1 = { x: dx1 / l1, y: dy1 / l1 };
      const u2 = { x: dx2 / l2, y: dy2 / l2 };
      const dot = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y));
      const interiorAng = Math.acos(dot); // radians
      const deflect = Math.PI - interiorAng;
      const Rreq = Math.max(0, cur.radiusM || 0);

      if (Rreq < 0.5 || deflect < 0.03) {
        pushStraight(cursor, cur);
        cursor = { x: cur.x, y: cur.y };
        continue;
      }
      const halfDef = deflect * 0.5;
      let T = Rreq * Math.tan(halfDef);
      const maxT = Math.min(l1, l2) * 0.48;
      let Reff = Rreq;
      if (T > maxT) {
        T = maxT;
        Reff = T / Math.max(1e-4, Math.tan(halfDef));
        warnings.push(`شعاع R در P${i + 1} به‌دلیل کوتاه بودن اضلاع به ${Reff.toFixed(1)}m محدود شد.`);
      }
      const tc = { x: cur.x + u1.x * T, y: cur.y + u1.y * T };
      const ct = { x: cur.x + u2.x * T, y: cur.y + u2.y * T };
      pushStraight(cursor, tc);

      // Center of exact circular curve along angle bisector
      const bx = u1.x + u2.x, by = u1.y + u2.y;
      const bl = Math.hypot(bx, by) || 1;
      const distC = Math.hypot(Reff, T);
      const center = { x: cur.x + (bx / bl) * distC, y: cur.y + (by / bl) * distC };
      const a0 = Math.atan2(tc.y - center.y, tc.x - center.x);
      let da = Math.atan2(ct.y - center.y, ct.x - center.x) - a0;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const arcLen = Math.abs(da) * Reff;
      const sub = Math.max(2, Math.min(16, Math.ceil((Math.abs(da) * 180) / Math.PI / 8)));
      for (let s = 0; s < sub; s++) {
        const angA = a0 + (da * s) / sub;
        const angB = a0 + (da * (s + 1)) / sub;
        const pa = { x: center.x + Math.cos(angA) * Reff, y: center.y + Math.sin(angA) * Reff };
        const pb = { x: center.x + Math.cos(angB) * Reff, y: center.y + Math.sin(angB) * Reff };
        const angM = a0 + (da * (s + 0.5)) / sub;
        const sec = Reff / Math.max(0.5, Math.cos(Math.abs(da) / (2 * sub)));
        const pm = { x: center.x + Math.cos(angM) * sec, y: center.y + Math.sin(angM) * sec };
        segments.push({ p0: pa, p1: pm, p2: pb, kind: 'arc', lengthM: arcLen / sub });
      }
      legs[i].arcRadiusM = Reff;
      legs[i].tangentLenM = T;
      legs[i].arcLenM = arcLen;
      legs[i].curveCenterPt = cur;
      cursor = ct;
    }
    pushStraight(cursor, pts[pts.length - 1]);
  }

  // Apply lateral curb alignment offset ONLY to interior vertices (leaving host anchors connected cleanly via gentle taper!)
  if (Math.abs(curbOffsetM) > 0.05 && segments.length >= 2) {
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const tan = { x: s.p2.x - s.p0.x, y: s.p2.y - s.p0.y };
      const rn = rightNormal(tan.x, tan.y);
      const frac0 = i / segments.length;
      const frac1 = (i + 1) / segments.length;
      // Smoothly ramp offset from 0 at anchor node to full curbOffsetM so outer curb stays 100% flush!
      const w0 = i === 0 ? 0 : Math.min(1, frac0 * 2);
      const w1 = i === segments.length - 1 ? 0 : Math.min(1, (1 - frac1) * 2);
      s.p0 = { x: s.p0.x + rn.x * curbOffsetM * w0, y: s.p0.y + rn.y * curbOffsetM * w0 };
      s.p1 = { x: s.p1.x + rn.x * curbOffsetM * ((w0 + w1) * 0.5), y: s.p1.y + rn.y * curbOffsetM * ((w0 + w1) * 0.5) };
      s.p2 = { x: s.p2.x + rn.x * curbOffsetM * w1, y: s.p2.y + rn.y * curbOffsetM * w1 };
    }
  }

  const totalLengthM = segments.reduce((sum, s) => sum + s.lengthM, 0);
  let startErrDeg = 0;
  let endErrDeg = 0;
  if (startTan && segments.length > 0) {
    const t0 = quadTangent(segments[0].p0, segments[0].p1, segments[0].p2, 0.01);
    const tl = Math.hypot(t0.x, t0.y) || 1;
    const d = Math.max(-1, Math.min(1, (t0.x / tl) * startTan.x + (t0.y / tl) * startTan.y));
    startErrDeg = (Math.acos(d) * 180) / Math.PI;
  }
  if (endTan && segments.length > 0) {
    const last = segments[segments.length - 1];
    const t1 = quadTangent(last.p0, last.p1, last.p2, 0.99);
    const tl = Math.hypot(t1.x, t1.y) || 1;
    const d = Math.max(-1, Math.min(1, (t1.x / tl) * endTan.x + (t1.y / tl) * endTan.y));
    endErrDeg = (Math.acos(d) * 180) / Math.PI;
  }
  if (startTan && startErrDeg > 2) {
    warnings.push(`اختلاف زاویه شروع با معبر مبدأ: ${startErrDeg.toFixed(1)}° — نقطه P2 را در امتداد خط مماس یا با θ=0° بگذارید.`);
  }
  if (endTan && endErrDeg > 2) {
    warnings.push(`اختلاف زاویه پایان با معبر مقصد: ${endErrDeg.toFixed(1)}°`);
  }

  return {
    segments,
    legs,
    totalLengthM,
    totalWidthM,
    startTangent: startTan,
    endTangent: endTan,
    startErrDeg,
    endErrDeg,
    curbOffsetM,
    warnings,
  };
}

/**
 * Commits a computed exact CAD road alignment into `net.nodes` & `net.edges`,
 * preserving exact host node connections & exact cross-section dimensions.
 */
export function commitRoadAlignment(
  net: ShirazNetwork,
  spec: RoadAlignmentSpec,
  makeId: (prefix: string) => string,
  layerId?: string
): { createdEdgeIds: string[]; totalLengthM: number } {
  const geom = computeRoadAlignmentGeometry(net, spec);
  if (geom.segments.length === 0) return { createdEdgeIds: [], totalLengthM: 0 };

  const nodeIds: string[] = [];
  for (let i = 0; i <= geom.segments.length; i++) {
    if (i === 0 && spec.startNodeId && net.nodes[spec.startNodeId]) {
      nodeIds.push(spec.startNodeId);
      continue;
    }
    if (i === geom.segments.length && spec.endNodeId && net.nodes[spec.endNodeId]) {
      nodeIds.push(spec.endNodeId);
      continue;
    }
    const pt = i === geom.segments.length ? geom.segments[i - 1].p2 : geom.segments[i].p0;
    const nid = makeId('n_al');
    net.nodes[nid] = {
      id: nid,
      x: pt.x,
      y: pt.y,
      elevation: spec.elevation,
      kind: i === 0 || i === geom.segments.length ? 'junction' : 'junction',
      control: 'none',
    };
    nodeIds.push(nid);
  }

  const createdEdgeIds: string[] = [];
  for (let i = 0; i < geom.segments.length; i++) {
    const seg = geom.segments[i];
    const eid = makeId('e_al');
    net.edges[eid] = {
      id: eid,
      fromNodeId: nodeIds[i],
      toNodeId: nodeIds[i + 1],
      cx: seg.p1.x,
      cy: seg.p1.y,
      lanesForward: spec.lanesForward,
      lanesBackward: spec.lanesBackward,
      laneWidth: spec.laneWidth,
      speedLimit: spec.speedLimit,
      elevation: spec.elevation,
      roadClass: spec.roadClass,
      name: spec.name || 'معبر طراحی‌شده',
      median: spec.medianStyle !== 'none' && spec.medianWidth > 0.05,
      medianStyle: spec.medianStyle,
      medianWidth: spec.medianWidth,
      layerId,
      noUTurn: false,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    };
    createdEdgeIds.push(eid);
  }
  return { createdEdgeIds, totalLengthM: geom.totalLengthM };
}

