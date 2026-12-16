import { CROWD_CATEGORY_META, normalizeCrowdReports } from './crowdReports';
import { getEdgeCurve, quadPoint } from './geometry';
import { computeEdgePci } from './pavementLighting';
import { TRANSIT_MODE_ECONOMICS } from './transitOptimizer';
import type { Point2D, ShirazNetwork, TransitMode, TransitRouteSpec } from './types';

export type NavProfile = 'fastest' | 'safest' | 'smoothest' | 'multimodal';

export interface MultimodalLeg {
  mode: TransitMode | 'walk';
  label: string;
  routeId?: string;
  routeName?: string;
  lineNumber?: string;
  distanceM: number;
  durationMin: number;
  fareToman: number;
  fromLabel: string;
  toLabel: string;
}

export interface NavStep {
  instruction: string;
  roadName: string;
  distanceM: number;
  turn: 'start' | 'straight' | 'right' | 'left' | 'uturn' | 'exit_right' | 'exit_left' | 'arrive';
}

export interface NavHazardAlert {
  kind: string;
  label: string;
  x: number;
  y: number;
  clusterId?: string;
}

export interface NavigationRouteOption {
  profile: NavProfile;
  label: string;
  points: Point2D[];
  edgeIds: string[];
  distanceM: number;
  etaMin: number;
  avgPci: number;
  unlitEdges: number;
  hazardsOnRoute: NavHazardAlert[];
  steps: NavStep[];
  color: string;
  /** Estimated door-to-door integrated transit fare (Toman) when profile === 'multimodal' */
  fareToman?: number;
  /** Breakdown of walking + transit legs when profile === 'multimodal' */
  multimodalLegs?: MultimodalLeg[];
}

function nearestNodeId(net: ShirazNetwork, pt: Point2D): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const n of Object.values(net.nodes)) {
    const d = Math.hypot(n.x - pt.x, n.y - pt.y);
    if (d < bestD) { bestD = d; best = n.id; }
  }
  return best;
}

function turnInstruction(
  prev: Point2D,
  curr: Point2D,
  next: Point2D,
  nextRoadClass?: string,
  nextName?: string
): { txt: string; turn: NavStep['turn'] } {
  const v1x = curr.x - prev.x, v1y = curr.y - prev.y;
  const v2x = next.x - curr.x, v2y = next.y - curr.y;
  const a1 = Math.atan2(v1y, v1x);
  const a2 = Math.atan2(v2y, v2x);
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) >= 2.45) {
    return { txt: 'دور بزنید به سمت', turn: 'uturn' };
  }
  const isExitRoad =
    nextRoadClass === 'ramp_off' ||
    nextRoadClass === 'ramp' ||
    nextRoadClass === 'service' ||
    nextRoadClass === 'bypass' ||
    Boolean(nextName && /خروجی|رمپ/.test(nextName));
  if (isExitRoad && Math.abs(diff) >= 0.35) {
    return diff > 0
      ? { txt: 'از سمت راست خارج شوید به', turn: 'exit_right' }
      : { txt: 'از سمت چپ خارج شوید به', turn: 'exit_left' };
  }
  if (Math.abs(diff) < 0.45) return { txt: 'مستقیم ادامه دهید در', turn: 'straight' };
  if (diff > 0) return { txt: 'به راست برانید به سمت', turn: 'right' };
  return { txt: 'به چپ برانید به سمت', turn: 'left' };
}

function runWeightedNav(
  net: ShirazNetwork,
  startId: string,
  endId: string,
  profile: NavProfile,
  clusters: ReturnType<typeof normalizeCrowdReports>
): NavigationRouteOption | null {
  const isNight = net.timeOfDay === 'night';
  const isWet = (net.weather ?? 'clear') !== 'clear';

  const adj = new Map<string, Array<{ to: string; weight: number; timeSec: number; lenM: number; edgeId: string }>>();
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    const lenM = Math.max(10, c?.length ?? Math.hypot((net.nodes[e.toNodeId]?.x ?? 0) - (net.nodes[e.fromNodeId]?.x ?? 0), (net.nodes[e.toNodeId]?.y ?? 0) - (net.nodes[e.fromNodeId]?.y ?? 0)));
    const mid = c ? quadPoint(c.p0, c.p1, c.p2, 0.5) : { x: e.cx, y: e.cy };
    const pci = computeEdgePci(e, lenM).pci;

    // Effective speed factors from weather, lighting, pavement, calibrated live probes & active crowd reports
    let spdKmh = Math.max(15, e.speedLimit || 45);
    const liveObs = net.liveTraffic?.enabled ? net.liveTraffic.observations[e.id] : undefined;
    if (liveObs && (liveObs.source === 'probe' || liveObs.source === 'csv' || liveObs.source === 'url')) {
      spdKmh = Math.max(8, Math.min(e.speedLimit * 1.15, liveObs.speedKmh));
    }
    if (isWet) spdKmh *= 0.84;
    if (isNight && (e.lightingStatus === 'out' || e.lightingStatus === 'missing')) spdKmh *= 0.80;
    if (pci < 55) spdKmh *= 0.68;
    else if (pci < 75) spdKmh *= 0.86;

    let crowdHeavy = 0;
    let crowdCalm = 0;
    let crashNear = 0;
    let camOrBump = 0;
    let frictionVendor = 0;
    let frictionClinic = 0;
    let frictionGate = 0;
    let frictionRepair = 0;
    for (const cl of clusters) {
      if (Math.hypot(cl.x - mid.x, cl.y - mid.y) > 95) continue;
      if (cl.category === 'heavy_traffic') crowdHeavy++;
      else if (cl.category === 'calm_traffic') crowdCalm++;
      else if (cl.category === 'crash') crashNear++;
      else if (cl.category === 'speed_cam' || cl.category === 'speed_bump') camOrBump++;
      else if (cl.category === 'street_vendor') frictionVendor++;
      else if (cl.category === 'clinic_double_park') frictionClinic++;
      else if (cl.category === 'alley_gate') frictionGate++;
      else if (cl.category === 'repair_sidewalk') frictionRepair++;
    }
    if (crowdHeavy > 0) spdKmh *= 0.55;
    if (crowdCalm > 0) spdKmh = Math.min(e.speedLimit * 1.05, spdKmh * 1.15);
    if (crashNear > 0) spdKmh *= 0.45;
    if (frictionVendor > 0) spdKmh *= 0.68;
    if (frictionClinic > 0) spdKmh *= 0.62;
    if (frictionRepair > 0) spdKmh *= 0.78;
    if (frictionGate > 0) spdKmh *= 0.25;
    if (net.urbanFrictionCases) {
      for (const uf of Object.values(net.urbanFrictionCases)) {
        if (!uf.active || uf.edgeId !== e.id) continue;
        if (uf.kind === 'alley_gate_closure') {
          spdKmh *= uf.hasEmergencyPass ? 0.45 : 0.20;
          frictionGate++;
        } else if (uf.kind === 'clinic_parking_spillover') {
          spdKmh *= 0.60;
          frictionClinic++;
        } else if (uf.kind === 'street_vendor_encroachment') {
          spdKmh *= 0.68;
          frictionVendor++;
        } else if (uf.kind === 'shop_repair_sidewalk') {
          spdKmh *= 0.75;
          frictionRepair++;
        }
      }
    }

    const timeSec = lenM / ((spdKmh * 1000) / 3600);
    let weight = timeSec;

    if (profile === 'safest') {
      // Penalize dark roads at night, active crashes, blackspots, repair-shop sidewalk blocks & alley gates!
      const litPenalty = isNight && (e.lightingStatus === 'out' || e.lightingStatus === 'missing') ? 3.2 : e.lightingStatus === 'dim' ? 1.4 : 1.0;
      const blackspotHit = (net.blackspots ?? []).some((b) => !b.resolved && b.edgeId === e.id) ? 2.5 : 1.0;
      const crashPen = crashNear > 0 ? 3.0 : 1.0;
      const potholePen = pci < 55 ? 2.2 : 1.0;
      const pedSpillPen = frictionRepair > 0 ? 2.6 : frictionVendor > 0 ? 1.7 : 1.0;
      const gatePen = frictionGate > 0 ? 4.0 : 1.0;
      weight = timeSec * litPenalty * blackspotHit * crashPen * potholePen * pedSpillPen * gatePen;
    } else if (profile === 'smoothest') {
      // Strongly prefer smooth pavement (high PCI) & fewer bumps/cameras
      const roughPen = pci < 55 ? 3.8 : pci < 75 ? 2.0 : 0.85;
      const bumpPen = 1 + camOrBump * 0.65;
      weight = lenM * roughPen * bumpPen;
    }

    const pushDir = (u: string, v: string) => {
      if (!adj.has(u)) adj.set(u, []);
      adj.get(u)!.push({ to: v, weight, timeSec, lenM, edgeId: e.id });
    };
    if (e.lanesForward > 0) pushDir(e.fromNodeId, e.toNodeId);
    if (e.lanesBackward > 0) pushDir(e.toNodeId, e.fromNodeId);
  }

  const dist = new Map<string, number>([[startId, 0]]);
  const prev = new Map<string, { nodeId: string; edgeId: string; lenM: number; timeSec: number }>();
  const visited = new Set<string>();
  const pq: Array<{ id: string; w: number }> = [{ id: startId, w: 0 }];

  while (pq.length > 0) {
    pq.sort((a, b) => a.w - b.w);
    const cur = pq.shift()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    if (cur.id === endId) break;
    for (const nb of adj.get(cur.id) ?? []) {
      const nw = cur.w + nb.weight;
      if (nw < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, nw);
        prev.set(nb.to, { nodeId: cur.id, edgeId: nb.edgeId, lenM: nb.lenM, timeSec: nb.timeSec });
        pq.push({ id: nb.to, w: nw });
      }
    }
  }
  if (!prev.has(endId)) return null;

  const nodeSeq: string[] = [endId];
  const edgeIds: string[] = [];
  let totalM = 0;
  let totalSec = 0;
  let curId = endId;
  while (curId !== startId) {
    const p = prev.get(curId)!;
    edgeIds.push(p.edgeId);
    totalM += p.lenM;
    totalSec += p.timeSec;
    nodeSeq.push(p.nodeId);
    curId = p.nodeId;
  }
  nodeSeq.reverse();
  edgeIds.reverse();
  const points = nodeSeq.map((id) => net.nodes[id]).filter(Boolean).map((n) => ({ x: Math.round(n.x), y: Math.round(n.y) }));

  // Turn-by-turn Persian instructions
  const steps: NavStep[] = [];
  if (edgeIds.length > 0) {
    const firstNm = net.edges[edgeIds[0]]?.name || 'مسیر اصلی';
    steps.push({ instruction: `حرکت از مسیر ${firstNm}`, roadName: firstNm, distanceM: Math.round(totalM), turn: 'start' });
    for (let i = 1; i < edgeIds.length; i++) {
      const p0 = points[i - 1], p1 = points[i], p2 = points[i + 1];
      if (!p0 || !p1 || !p2) continue;
      const nextEdge = net.edges[edgeIds[i]];
      const t = turnInstruction(p0, p1, p2, nextEdge?.roadClass, nextEdge?.name);
      const rNm = nextEdge?.name || 'معبر بعدی';
      const segLen = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y));
      steps.push({ instruction: `${t.txt} ${rNm}`, roadName: rNm, distanceM: segLen, turn: t.turn });
    }
    steps.push({ instruction: 'به مقصد رسیدید', roadName: 'مقصد', distanceM: 0, turn: 'arrive' });
  }

  let pciSum = 0;
  let unlitEdges = 0;
  for (const eid of edgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    pciSum += computeEdgePci(e, 120).pci;
    if (e.lightingStatus === 'out' || e.lightingStatus === 'missing') unlitEdges++;
  }

  // Hazards along route from normalized crowd reports (sampled along every edge segment, not just endpoints!)
  const routeSamples: Point2D[] = [];
  for (const eid of edgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (c) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) routeSamples.push(quadPoint(c.p0, c.p1, c.p2, t));
    } else {
      routeSamples.push({ x: e.cx, y: e.cy });
    }
  }
  const hazardsOnRoute: NavHazardAlert[] = [];
  for (const cl of clusters) {
    const near = routeSamples.some((p) => Math.hypot(p.x - cl.x, p.y - cl.y) <= 90);
    if (!near) continue;
    hazardsOnRoute.push({
      kind: cl.category,
      label: `${CROWD_CATEGORY_META[cl.category].emoji} ${CROWD_CATEGORY_META[cl.category].label} (${cl.confidencePct}%)`,
      x: cl.x,
      y: cl.y,
      clusterId: cl.id,
    });
  }

  const meta: Record<NavProfile, { label: string; color: string }> = {
    fastest: { label: 'سریع‌ترین مسیر', color: '#2563eb' },
    safest: { label: 'ایمن‌ترین مسیر (روشن و کم‌خطر)', color: '#16a34a' },
    smoothest: { label: 'هموارترین (PCI بالا / بدون دست‌انداز)', color: '#7c3aed' },
    multimodal: { label: 'ترکیبی هوشمند (مترو + BRT + اتوبوس/ون/تاکسی)', color: '#dc2626' },
  };

  return {
    profile,
    label: meta[profile].label,
    color: meta[profile].color,
    points,
    edgeIds,
    distanceM: Math.round(totalM),
    etaMin: Number((totalSec / 60).toFixed(1)),
    avgPci: Math.round(pciSum / Math.max(1, edgeIds.length)),
    unlitEdges,
    hazardsOnRoute: hazardsOnRoute.slice(0, 6),
    steps,
  };
}

const WALK_SPEED_M_PER_MIN = 78; // ~4.7 km/h urban walking speed
const MAX_ACCESS_WALK_M = 1200;
const MAX_TRANSFER_WALK_M = 420;

function sampleRouteNearestPoint(
  pts: Point2D[],
  target: Point2D,
): { idx: number; pt: Point2D; distM: number } {
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - target.x, pts[i].y - target.y);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return { idx: bestIdx, pt: pts[bestIdx], distM: bestD };
}

function slicePolylineLengthM(pts: Point2D[], iA: number, iB: number): { slice: Point2D[]; distM: number } {
  const step = iA <= iB ? 1 : -1;
  const slice: Point2D[] = [];
  let distM = 0;
  for (let i = iA; ; i += step) {
    const cur = pts[i];
    if (slice.length > 0) {
      const prev = slice[slice.length - 1];
      distM += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    }
    slice.push({ x: Math.round(cur.x), y: Math.round(cur.y) });
    if (i === iB) break;
  }
  return { slice, distM };
}

function routeDisplayTag(r: TransitRouteSpec): string {
  const modeLabel = TRANSIT_MODE_ECONOMICS[r.mode]?.label ?? r.mode;
  return r.lineNumber ? `${modeLabel} خط ${r.lineNumber}` : `${modeLabel} ${r.name}`;
}

/**
 * Builds a genuine door-to-door multimodal transit option across all enabled transit lines
 * (Metro, BRT, Bus, Midibus, Van, Shared Taxi, E-Bike/E-Moto), evaluating direct lines and
 * 1-transfer feeder + spine chains with integrated fare discounting and stop-snapped geometry.
 */
export function buildMultimodalTransitRoute(
  net: ShirazNetwork,
  originPt: Point2D,
  destPt: Point2D,
  fallbackAvgPci = 78,
): NavigationRouteOption | null {
  const routes = Object.values(net.transitRoutes ?? {}).filter((r) => r.enabled && r.points.length >= 2);
  if (routes.length === 0) return null;

  interface Candidate {
    etaMin: number;
    fareToman: number;
    distanceM: number;
    points: Point2D[];
    steps: NavStep[];
    legs: MultimodalLeg[];
    label: string;
  }

  let best: Candidate | null = null;
  const consider = (cand: Candidate) => {
    const score = cand.etaMin + cand.fareToman / 25000;
    const bestScore = best ? best.etaMin + best.fareToman / 25000 : Infinity;
    if (score < bestScore) best = cand;
  };

  // Precompute nearest boarding & alighting point on every enabled route
  const routeHits = routes.map((r) => ({
    route: r,
    econ: TRANSIT_MODE_ECONOMICS[r.mode],
    board: sampleRouteNearestPoint(r.points, originPt),
    alight: sampleRouteNearestPoint(r.points, destPt),
  }));

  // 1) Direct single-line transit trips
  for (const h of routeHits) {
    if (h.board.distM > MAX_ACCESS_WALK_M || h.alight.distM > MAX_ACCESS_WALK_M) continue;
    if (h.board.idx === h.alight.idx) continue;
    const seg = slicePolylineLengthM(h.route.points, h.board.idx, h.alight.idx);
    if (seg.distM < 120) continue;

    const walk1Min = h.board.distM / WALK_SPEED_M_PER_MIN;
    const walk2Min = h.alight.distM / WALK_SPEED_M_PER_MIN;
    const waitMin = Math.min(12, Math.max(1.5, (h.route.headwayMin || 10) * 0.5));
    const rideMin = seg.distM / ((h.econ.speedKmh * 1000) / 60);
    const totalMin = walk1Min + waitMin + rideMin + walk2Min;
    const totalDist = Math.round(h.board.distM + seg.distM + h.alight.distM);
    const tag = routeDisplayTag(h.route);

    const legs: MultimodalLeg[] = [];
    const steps: NavStep[] = [];
    if (h.board.distM >= 20) {
      legs.push({
        mode: 'walk',
        label: 'پیاده‌روی',
        distanceM: Math.round(h.board.distM),
        durationMin: Number(walk1Min.toFixed(1)),
        fareToman: 0,
        fromLabel: 'مبدأ',
        toLabel: `ایستگاه ${tag}`,
      });
      steps.push({ instruction: `پیاده‌روی تا ${tag}`, roadName: tag, distanceM: Math.round(h.board.distM), turn: 'start' });
    }
    legs.push({
      mode: h.route.mode,
      label: h.econ.label,
      routeId: h.route.id,
      routeName: h.route.name,
      lineNumber: h.route.lineNumber,
      distanceM: Math.round(seg.distM),
      durationMin: Number((waitMin + rideMin).toFixed(1)),
      fareToman: h.econ.fareToman,
      fromLabel: `سوار شدن به ${tag}`,
      toLabel: `پیاده شدن از ${tag}`,
    });
    steps.push({ instruction: `سوار ${tag} شوید (انتظار حدود ${Math.round(waitMin)} دقیقه)`, roadName: h.route.name, distanceM: Math.round(seg.distM), turn: steps.length ? 'straight' : 'start' });
    if (h.alight.distM >= 20) {
      legs.push({
        mode: 'walk',
        label: 'پیاده‌روی',
        distanceM: Math.round(h.alight.distM),
        durationMin: Number(walk2Min.toFixed(1)),
        fareToman: 0,
        fromLabel: `ایستگاه ${tag}`,
        toLabel: 'مقصد',
      });
      steps.push({ instruction: 'پیاده‌روی نهایی تا مقصد', roadName: 'دسترسی مقصد', distanceM: Math.round(h.alight.distM), turn: 'straight' });
    }
    steps.push({ instruction: 'به مقصد رسیدید', roadName: 'مقصد', distanceM: 0, turn: 'arrive' });

    consider({
      etaMin: Number(totalMin.toFixed(1)),
      fareToman: h.econ.fareToman,
      distanceM: totalDist,
      points: [{ x: Math.round(originPt.x), y: Math.round(originPt.y) }, ...seg.slice, { x: Math.round(destPt.x), y: Math.round(destPt.y) }],
      steps,
      legs,
      label: `ترکیبی (${tag})`,
    });
  }

  // 2) 1-transfer multimodal chains (e.g. Feeder Van/Bus -> Metro/BRT -> Taxi/Walk)
  for (let i = 0; i < routeHits.length; i++) {
    const a = routeHits[i];
    if (a.board.distM > MAX_ACCESS_WALK_M) continue;
    for (let j = 0; j < routeHits.length; j++) {
      if (i === j) continue;
      const b = routeHits[j];
      if (b.alight.distM > MAX_ACCESS_WALK_M) continue;

      // Sample points on A & B (strided for speed) to detect closest realistic interchange
      let bestPair: { ia: number; ib: number; d: number } | null = null;
      const stepA = Math.max(1, Math.floor(a.route.points.length / 20));
      const stepB = Math.max(1, Math.floor(b.route.points.length / 20));
      for (let ia = 0; ia < a.route.points.length; ia += stepA) {
        const pa = a.route.points[ia];
        for (let ib = 0; ib < b.route.points.length; ib += stepB) {
          const pb = b.route.points[ib];
          const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
          if (d <= MAX_TRANSFER_WALK_M && (!bestPair || d < bestPair.d)) {
            bestPair = { ia, ib, d };
          }
        }
      }
      if (!bestPair) continue;
      const segA = slicePolylineLengthM(a.route.points, a.board.idx, bestPair.ia);
      const segB = slicePolylineLengthM(b.route.points, bestPair.ib, b.alight.idx);
      if (segA.distM < 120 || segB.distM < 120) continue;

      const walk1Min = a.board.distM / WALK_SPEED_M_PER_MIN;
      const walkMidMin = bestPair.d / WALK_SPEED_M_PER_MIN;
      const walk2Min = b.alight.distM / WALK_SPEED_M_PER_MIN;
      const waitAMin = Math.min(10, Math.max(1.5, (a.route.headwayMin || 10) * 0.5));
      const rideAMin = segA.distM / ((a.econ.speedKmh * 1000) / 60);
      const rideBMin = segB.distM / ((b.econ.speedKmh * 1000) / 60);
      const transferMin = walkMidMin + b.econ.transferPenaltyMin;
      const totalMin = walk1Min + waitAMin + rideAMin + transferMin + rideBMin + walk2Min;

      const hasSpine = a.route.mode === 'metro' || a.route.mode === 'brt' || b.route.mode === 'metro' || b.route.mode === 'brt';
      const fareB = Math.round(b.econ.fareToman * (hasSpine ? 0.6 : 0.85));
      const totalFare = a.econ.fareToman + fareB;
      const totalDist = Math.round(a.board.distM + segA.distM + bestPair.d + segB.distM + b.alight.distM);
      const tagA = routeDisplayTag(a.route);
      const tagB = routeDisplayTag(b.route);

      const legs: MultimodalLeg[] = [
        ...(a.board.distM >= 20 ? [{ mode: 'walk' as const, label: 'پیاده‌روی', distanceM: Math.round(a.board.distM), durationMin: Number(walk1Min.toFixed(1)), fareToman: 0, fromLabel: 'مبدأ', toLabel: tagA }] : []),
        { mode: a.route.mode, label: a.econ.label, routeId: a.route.id, routeName: a.route.name, lineNumber: a.route.lineNumber, distanceM: Math.round(segA.distM), durationMin: Number((waitAMin + rideAMin).toFixed(1)), fareToman: a.econ.fareToman, fromLabel: tagA, toLabel: 'محل تعویض خط' },
        { mode: b.route.mode, label: b.econ.label, routeId: b.route.id, routeName: b.route.name, lineNumber: b.route.lineNumber, distanceM: Math.round(segB.distM), durationMin: Number((transferMin + rideBMin).toFixed(1)), fareToman: fareB, fromLabel: 'محل تعویض خط', toLabel: tagB },
        ...(b.alight.distM >= 20 ? [{ mode: 'walk' as const, label: 'پیاده‌روی', distanceM: Math.round(b.alight.distM), durationMin: Number(walk2Min.toFixed(1)), fareToman: 0, fromLabel: tagB, toLabel: 'مقصد' }] : []),
      ];

      const steps: NavStep[] = [
        ...(a.board.distM >= 20 ? [{ instruction: `پیاده‌روی تا ایستگاه ${tagA}`, roadName: tagA, distanceM: Math.round(a.board.distM), turn: 'start' as const }] : []),
        { instruction: `سوار ${tagA} شوید تا ایستگاه تقاطع`, roadName: a.route.name, distanceM: Math.round(segA.distM), turn: a.board.distM >= 20 ? 'straight' : 'start' },
        { instruction: `تعویض خط به ${tagB}${bestPair.d >= 25 ? ` (${Math.round(bestPair.d)} متر پیاده‌روی)` : ''}`, roadName: b.route.name, distanceM: Math.round(bestPair.d), turn: 'right' },
        { instruction: `ادامه با ${tagB} تا نزدیک‌ترین ایستگاه به مقصد`, roadName: b.route.name, distanceM: Math.round(segB.distM), turn: 'straight' },
        ...(b.alight.distM >= 20 ? [{ instruction: 'پیاده‌روی نهایی تا مقصد', roadName: 'دسترسی مقصد', distanceM: Math.round(b.alight.distM), turn: 'straight' as const }] : []),
        { instruction: 'به مقصد رسیدید', roadName: 'مقصد', distanceM: 0, turn: 'arrive' },
      ];

      consider({
        etaMin: Number(totalMin.toFixed(1)),
        fareToman: totalFare,
        distanceM: totalDist,
        points: [{ x: Math.round(originPt.x), y: Math.round(originPt.y) }, ...segA.slice, ...segB.slice, { x: Math.round(destPt.x), y: Math.round(destPt.y) }],
        steps,
        legs,
        label: `ترکیبی (${a.econ.label} ← ${b.econ.label})`,
      });
    }
  }

  const chosen = best as Candidate | null;
  if (!chosen) return null;
  return {
    profile: 'multimodal',
    label: chosen.label,
    color: '#dc2626',
    points: chosen.points,
    edgeIds: [],
    distanceM: chosen.distanceM,
    etaMin: chosen.etaMin,
    avgPci: fallbackAvgPci,
    unlitEdges: 0,
    hazardsOnRoute: [],
    steps: chosen.steps,
    fareToman: chosen.fareToman,
    multimodalLegs: chosen.legs,
  };
}

/**
 * Phase S: Computes multi-criteria Shiraz navigation routes simultaneously (`fastest`, `safest`, `smoothest`, plus `multimodal` transit chain!)
 * factoring one-way lanes, closures, rain, street lighting, pavement PCI, blackspots & normalized crowd alerts!
 */
export function planNavigationRoutes(
  net: ShirazNetwork,
  origin: Point2D | string,
  destination: Point2D | string,
  includeMultimodal = true
): NavigationRouteOption[] {
  const sId = typeof origin === 'string' ? (net.nodes[origin] ? origin : null) : nearestNodeId(net, origin);
  const tId = typeof destination === 'string' ? (net.nodes[destination] ? destination : null) : nearestNodeId(net, destination);
  if (!sId || !tId || sId === tId) return [];

  const clusters = net.normalizedCrowdClusters ?? normalizeCrowdReports(net.crowdReports ?? []);
  const results: NavigationRouteOption[] = [];
  for (const prof of ['fastest', 'safest', 'smoothest'] as const) {
    const r = runWeightedNav(net, sId, tId, prof, clusters);
    if (r) results.push(r);
  }
  if (includeMultimodal && net.nodes[sId] && net.nodes[tId]) {
    const origPt = typeof origin === 'string' ? net.nodes[sId] : origin;
    const destPt = typeof destination === 'string' ? net.nodes[tId] : destination;
    const mm = buildMultimodalTransitRoute(net, origPt, destPt, results[0]?.avgPci ?? 78);
    if (mm) results.push(mm);
  }
  return results;
}


export interface PlaceSearchResult {
  id: string;
  label: string;
  kind: 'favorite' | 'node' | 'building' | 'edge' | 'station';
  x: number;
  y: number;
  nodeId?: string;
}

export interface FavoritePlace {
  id: string;
  label: string;
  x: number;
  y: number;
  nodeId?: string;
}

const FAV_STORAGE_KEY = 'shiraz_nav_favorites_v1';

export function loadFavoritePlaces(): FavoritePlace[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as FavoritePlace[]) : [];
  } catch {
    return [];
  }
}

export function saveFavoritePlace(label: string, x: number, y: number, nodeId?: string): FavoritePlace[] {
  const cur = loadFavoritePlaces();
  const rec: FavoritePlace = {
    id: 'fav_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
    label: label.trim() || 'مقصد دلخواه',
    x: Math.round(x),
    y: Math.round(y),
    nodeId,
  };
  const next = [rec, ...cur].slice(0, 30);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  return next;
}

export function deleteFavoritePlace(favId: string): FavoritePlace[] {
  const next = loadFavoritePlaces().filter((f) => f.id !== favId);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  return next;
}

/** Instant Persian search across favorites, intersections, named boulevards, buildings & transit stations! */
export function searchPlaces(
  net: ShirazNetwork,
  query: string,
  favorites: FavoritePlace[] = loadFavoritePlaces(),
  limit = 16
): PlaceSearchResult[] {
  const q = query.trim().toLowerCase();
  const all: PlaceSearchResult[] = [];

  for (const f of favorites) {
    all.push({ id: f.id, label: f.label, kind: 'favorite', x: f.x, y: f.y, nodeId: f.nodeId });
  }
  for (const n of Object.values(net.nodes)) {
    if (n.label) all.push({ id: n.id, label: n.label, kind: 'node', x: n.x, y: n.y, nodeId: n.id });
  }
  for (const b of Object.values(net.buildings ?? {})) {
    all.push({ id: b.id, label: b.name || b.id, kind: 'building', x: b.x, y: b.y });
  }
  for (const st of Object.values(net.transitStops ?? {})) {
    if (st.enabled) all.push({ id: st.id, label: 'ایستگاه ' + st.name, kind: 'station', x: st.x, y: st.y });
  }
  const seenEdge = new Set<string>();
  for (const e of Object.values(net.edges)) {
    if (!e.name || seenEdge.has(e.name)) continue;
    seenEdge.add(e.name);
    all.push({ id: e.id, label: e.name, kind: 'edge', x: e.cx, y: e.cy, nodeId: e.toNodeId });
  }

  const filtered = q ? all.filter((p) => p.label.toLowerCase().includes(q)) : all;
  return filtered.slice(0, limit);
}

/**
 * Multi-stop navigation chaining: origin -> waypoint[0] -> waypoint[1] -> ... -> destination!
 * Supports all 3 driving profiles AND optionally appends a 4th cheap multi-modal transit option.
 */
export function planMultiStopNavigation(
  net: ShirazNetwork,
  stops: Array<Point2D | string>,
  includeMultimodalSummary = true
): NavigationRouteOption[] {
  const cleanStops = stops.filter(Boolean);
  if (cleanStops.length < 2) return [];

  const profiles: NavProfile[] = ['fastest', 'safest', 'smoothest'];
  const clusters = net.normalizedCrowdClusters ?? normalizeCrowdReports(net.crowdReports ?? []);
  const combined: NavigationRouteOption[] = [];

  for (const prof of profiles) {
    const legPts: Point2D[] = [];
    const legEdges: string[] = [];
    const legSteps: NavStep[] = [];
    const legHazards: NavHazardAlert[] = [];
    let distM = 0;
    let etaMin = 0;
    let pciSum = 0;
    let unlitSum = 0;
    let ok = true;

    for (let i = 0; i < cleanStops.length - 1; i++) {
      const sPt = cleanStops[i];
      const tPt = cleanStops[i + 1];
      const sId = typeof sPt === 'string' ? (net.nodes[sPt] ? sPt : nearestNodeId(net, { x: 0, y: 0 })) : nearestNodeId(net, sPt);
      const tId = typeof tPt === 'string' ? (net.nodes[tPt] ? tPt : nearestNodeId(net, { x: 0, y: 0 })) : nearestNodeId(net, tPt);
      if (!sId || !tId || sId === tId) continue;
      const leg = runWeightedNav(net, sId, tId, prof, clusters);
      if (!leg) { ok = false; break; }
      if (i > 0 && leg.points.length > 0) legPts.push(...leg.points.slice(1));
      else legPts.push(...leg.points);
      legEdges.push(...leg.edgeIds);
      if (i < cleanStops.length - 2) {
        legSteps.push(...leg.steps.filter((st) => st.turn !== 'arrive'));
        legSteps.push({ instruction: 'رسیدن به مقصد میانی ' + (i + 1), roadName: 'توقف میانی', distanceM: 0, turn: 'straight' });
      } else {
        legSteps.push(...leg.steps);
      }
      legHazards.push(...leg.hazardsOnRoute);
      distM += leg.distanceM;
      etaMin += leg.etaMin;
      pciSum += leg.avgPci;
      unlitSum += leg.unlitEdges;
    }

    if (ok && legPts.length >= 2) {
      const meta: Record<NavProfile, { label: string; color: string }> = {
        fastest: { label: 'سریع‌ترین مسیر', color: '#2563eb' },
        safest: { label: 'ایمن‌ترین مسیر (روشن و کم‌خطر)', color: '#16a34a' },
        smoothest: { label: 'هموارترین (PCI بالا / بدون دست‌انداز)', color: '#7c3aed' },
        multimodal: { label: 'ترکیبی هوشمند (مترو + BRT + اتوبوس/ون/تاکسی)', color: '#dc2626' },
      };
      combined.push({
        profile: prof,
        label: meta[prof].label,
        color: meta[prof].color,
        points: legPts,
        edgeIds: legEdges,
        distanceM: Math.round(distM),
        etaMin: Number(etaMin.toFixed(1)),
        avgPci: Math.round(pciSum / Math.max(1, cleanStops.length - 1)),
        unlitEdges: unlitSum,
        hazardsOnRoute: legHazards.slice(0, 8),
        steps: legSteps,
      });
    }
  }

  // True 4th profile: door-to-door multimodal transit chain across all enabled lines
  if (includeMultimodalSummary && combined[0] && Object.keys(net.transitRoutes ?? {}).length > 0) {
    const firstStop = cleanStops[0];
    const lastStop = cleanStops[cleanStops.length - 1];
    const origPt = typeof firstStop === 'string' ? net.nodes[firstStop] : firstStop;
    const destPt = typeof lastStop === 'string' ? net.nodes[lastStop] : lastStop;
    const mm = origPt && destPt ? buildMultimodalTransitRoute(net, origPt, destPt, combined[0].avgPci) : null;
    if (mm) {
      combined.push(mm);
    }
  }
  return combined;
}

export interface RouteProgressState {
  progressPct: number;
  traveledM: number;
  remainingM: number;
  remainingEtaMin: number;
  currentPoint: Point2D;
  traveledPoints: Point2D[];
  remainingPoints: Point2D[];
  nextInstruction: string;
  nextTurnKind: NavStep['turn'];
  nextTurnDistM: number;
  stepIndex: number;
  upcomingHazard?: NavHazardAlert;
  upcomingHazardDistM?: number;
  followupTurn?: NavStep['turn'];
  followupDistM?: number;
  followupInstruction?: string;
}

/** Splits a navigation route at fractional progress (0..1) into traveled vs remaining polylines, ETA & next alert! */
export function computeRouteProgress(route: NavigationRouteOption, fraction: number): RouteProgressState {
  const f = Math.max(0, Math.min(1, fraction));
  const pts = route.points;
  if (pts.length < 2) {
    return {
      progressPct: 100, traveledM: route.distanceM, remainingM: 0, remainingEtaMin: 0,
      currentPoint: pts[0] ?? { x: 0, y: 0 }, traveledPoints: pts, remainingPoints: [],
      nextInstruction: 'به مقصد رسیدید',
      nextTurnKind: 'arrive',
      nextTurnDistM: 0,
      stepIndex: Math.max(0, route.steps.length - 1),
    };
  }
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = Math.max(1, cum[cum.length - 1]);
  const target = total * f;
  let seg = 0;
  for (let i = 0; i < cum.length - 1; i++) {
    if (cum[i] <= target && target <= cum[i + 1]) { seg = i; break; }
  }
  const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
  const localT = Math.max(0, Math.min(1, (target - cum[seg]) / segLen));
  const curPt = {
    x: Math.round(pts[seg].x + (pts[seg + 1].x - pts[seg].x) * localT),
    y: Math.round(pts[seg].y + (pts[seg + 1].y - pts[seg].y) * localT),
  };
  const traveledPoints = [...pts.slice(0, seg + 1), curPt];
  const remainingPoints = [curPt, ...pts.slice(seg + 1)];
  const stepIdx = f >= 0.99 ? Math.max(0, route.steps.length - 1) : Math.min(route.steps.length - 1, Math.floor(f * route.steps.length));
  const activeStep = route.steps[stepIdx];
  const nextTurnKind: NavStep['turn'] = f >= 0.99 ? 'arrive' : (activeStep?.turn ?? 'straight');
  const stepEndFrac = route.steps.length > 0 ? Math.min(1, (stepIdx + 1) / route.steps.length) : 1;
  const nextTurnDistM = f >= 0.99 ? 0 : Math.max(0, Math.round(route.distanceM * Math.max(0, stepEndFrac - f)));

  // Pick the closest upcoming hazard within 260m
  let upcomingHazard: NavHazardAlert | undefined;
  let upcomingHazardDistM: number | undefined;
  for (const h of route.hazardsOnRoute) {
    const d = Math.hypot(h.x - curPt.x, h.y - curPt.y);
    if (d <= 260 && (upcomingHazardDistM === undefined || d < upcomingHazardDistM)) {
      upcomingHazard = h;
      upcomingHazardDistM = Math.round(d);
    }
  }

  const traveledM = Math.round(route.distanceM * f);
  const remainingM = Math.max(0, route.distanceM - traveledM);
  // Look ahead for close nested maneuvers (`right then left`, `left then U-turn`, etc. within <= 180m)
  const nextStep = route.steps[stepIdx + 1];
  const hasCloseFollowup =
    nextStep &&
    nextStep.turn !== 'arrive' &&
    nextStep.turn !== 'start' &&
    nextStep.distanceM > 0 &&
    nextStep.distanceM <= 180 &&
    f < 0.96 &&
    nextTurnKind !== 'arrive' &&
    nextTurnKind !== 'start';
  return {
    progressPct: Math.round(f * 100),
    traveledM,
    remainingM,
    remainingEtaMin: Number(Math.max(0, route.etaMin * (1 - f)).toFixed(1)),
    currentPoint: curPt,
    traveledPoints,
    remainingPoints,
    nextInstruction: f >= 0.99 ? 'به مقصد رسیدید' : (activeStep?.instruction ?? 'مستقیم ادامه دهید'),
    nextTurnKind,
    nextTurnDistM,
    stepIndex: stepIdx,
    upcomingHazard,
    upcomingHazardDistM,
    followupTurn: hasCloseFollowup ? nextStep.turn : undefined,
    followupDistM: hasCloseFollowup ? nextStep.distanceM : undefined,
    followupInstruction: hasCloseFollowup ? nextStep.instruction : undefined,
  };
}

// --- Phase W: Crystal-Clear Natural Persian Voice Guidance Engine ---

export function formatDistancePersian(meters: number): string {
  const m = Math.max(0, Math.round(meters));
  if (m < 25) return 'چند متر';
  if (m < 100) return `${Math.round(m / 10) * 10} متر`;
  if (m < 950) return `${Math.round(m / 50) * 50} متر`;
  const km = m / 1000;
  const whole = Math.floor(km);
  const remM = Math.round((km - whole) * 10) * 100;
  if (remM === 0) return `${whole} کیلومتر`;
  if (remM === 1000) return `${whole + 1} کیلومتر`;
  return `${whole} کیلومتر و ${remM} متر`;
}

export function formatEtaPersian(etaMin: number): string {
  if (etaMin < 0.95) return 'کمتر از یک دقیقه';
  const rounded = Math.round(etaMin);
  if (rounded === 1) return 'یک دقیقه';
  return `${rounded} دقیقه`;
}

/** Cleans emojis, ASCII units & noisy punctuation so Persian TTS reads smoothly and clearly. */
export function normalizeForPersianSpeech(raw: string): string {
  return raw
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\bkm\/h\b/gi, ' کیلومتر بر ساعت ')
    .replace(/\bkm\b/gi, ' کیلومتر ')
    .replace(/\bm\b/gi, ' متر ')
    .replace(/%/g, ' درصد ')
    .replace(/[()[\]{}|•·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildHazardSpeechPersian(alert: NavHazardAlert, distM?: number): string {
  const distPhrase = typeof distM === 'number' && distM > 20 ? `، ${formatDistancePersian(distM)}` : '';
  switch (alert.kind) {
    case 'speed_cam':
      return `دوربین کنترل سرعت${distPhrase}.`;
    case 'traffic_cam':
      return `دوربین کنترل ترافیک${distPhrase}.`;
    case 'police':
      return `به پلیس نزدیک می‌شوید${distPhrase}.`;
    case 'police_opposite':
      return `پلیس در لاین مجاور${distPhrase}.`;
    case 'speed_bump':
      return `سرعت‌گیر جلوتر${distPhrase}.`;
    case 'pothole':
      return `احتیاط، چاله${distPhrase}.`;
    case 'manhole':
      return `احتیاط، منهول${distPhrase}.`;
    case 'crash':
      return `هشدار، تصادف جلوتر${distPhrase}.`;
    case 'heavy_traffic':
      return `ترافیک سنگین${distPhrase}.`;
    case 'calm_traffic':
      return `ترافیک روان است.`;
    default:
      return normalizeForPersianSpeech(`${alert.label}${distPhrase}.`);
  }
}

export function buildStepSpeechPersian(instruction: string, turnKind: NavStep['turn'], distToTurnM?: number): string {
  const clean = normalizeForPersianSpeech(instruction);
  if (turnKind === 'arrive') return 'به مقصد رسیدید.';
  if (turnKind === 'start') return 'مسیریاب آماده است.';
  if (typeof distToTurnM === 'number' && distToTurnM >= 75) {
    return `${formatDistancePersian(distToTurnM)}، ${clean}.`;
  }
  return clean;
}

export interface PersianVoiceInfo {
  uri: string;
  name: string;
  lang: string;
  isPersian: boolean;
}

export function listAvailablePersianVoices(): { hasPersian: boolean; voices: PersianVoiceInfo[] } {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { hasPersian: false, voices: [] };
    }
    const all = window.speechSynthesis.getVoices?.() ?? [];
    const mapped: PersianVoiceInfo[] = all
      .filter((v) => v.lang.toLowerCase().startsWith('fa') || v.lang.toLowerCase().startsWith('ar'))
      .map((v) => ({
        uri: v.voiceURI,
        name: v.name,
        lang: v.lang,
        isPersian: v.lang.toLowerCase().startsWith('fa'),
      }))
      .sort((a, b) => Number(b.isPersian) - Number(a.isPersian));
    return { hasPersian: mapped.some((v) => v.isPersian), voices: mapped };
  } catch {
    return { hasPersian: false, voices: [] };
  }
}

export interface SpeakPersianOptions {
  enabled?: boolean;
  rate?: number;
  pitch?: number;
  voiceUri?: string;
  priority?: 'urgent' | 'normal';
}

/** Detailed built-in Persian voice guidance with natural phrasing, anti-spam priority & voice selection. */
export function speakPersianDetailed(
  text: string,
  opts: SpeakPersianOptions = {}
): { spoken: boolean; hasPersianVoice: boolean; cleanText: string } {
  const cleanText = normalizeForPersianSpeech(text);
  if (opts.enabled === false || !cleanText) {
    return { spoken: false, hasPersianVoice: false, cleanText };
  }
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { spoken: false, hasPersianVoice: false, cleanText };
    }
    const synth = window.speechSynthesis;
    if (opts.priority === 'urgent' || !synth.speaking) {
      synth.cancel();
    } else if (synth.pending) {
      return { spoken: false, hasPersianVoice: listAvailablePersianVoices().hasPersian, cleanText };
    }
    const allVoices = synth.getVoices?.() ?? [];
    const selected =
      (opts.voiceUri ? allVoices.find((v) => v.voiceURI === opts.voiceUri) : undefined) ??
      allVoices.find((v) => v.lang.toLowerCase().startsWith('fa')) ??
      allVoices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    const u = new SpeechSynthesisUtterance(cleanText);
    if (selected) u.voice = selected;
    u.lang = selected?.lang ?? 'fa-IR';
    u.rate = Math.max(0.75, Math.min(1.5, opts.rate ?? 1.0));
    u.pitch = Math.max(0.8, Math.min(1.2, opts.pitch ?? 1.0));
    synth.speak(u);
    return {
      spoken: true,
      hasPersianVoice: Boolean(selected?.lang.toLowerCase().startsWith('fa')),
      cleanText,
    };
  } catch {
    return { spoken: false, hasPersianVoice: false, cleanText };
  }
}

/** Built-in Persian voice guidance via native Web Speech API (zero external dependency!). */
export function speakPersianNav(text: string, enabled = true): boolean {
  return speakPersianDetailed(text, { enabled, priority: 'urgent' }).spoken;
}

/** Shortest perpendicular distance (world units / ~meters) from a point to a polyline. */
export function computeMinDistanceToPolylineM(pt: Point2D, pts: Point2D[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
    const d = Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
    if (d < best) best = d;
  }
  return best;
}

/** Finds a connected real route with multiple turns inside the loaded network for 1-click live demo testing. */
export function findDemoNavigationRoute(
  net: ShirazNetwork
): { origin: { label: string; x: number; y: number; nodeId: string }; dest: { label: string; x: number; y: number; nodeId: string }; route: NavigationRouteOption } | null {
  const nodes = Object.values(net.nodes);
  if (nodes.length < 2) return null;
  const pool = nodes.slice(0, Math.min(36, nodes.length));
  let best: { origin: typeof pool[number]; dest: typeof pool[number]; route: NavigationRouteOption } | null = null;
  const step = Math.max(1, Math.floor(pool.length / 8));
  for (let i = 0; i < pool.length; i += step) {
    for (let j = pool.length - 1; j > i; j -= step) {
      const a = pool[i], b = pool[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 350) continue;
      const opts = planNavigationRoutes(net, a.id, b.id);
      const r = opts[0];
      if (!r || r.points.length < 4) continue;
      if (!best || r.points.length > best.route.points.length) {
        best = { origin: a, dest: b, route: r };
      }
      if (best && best.route.points.length >= 6) break;
    }
    if (best && best.route.points.length >= 6) break;
  }
  if (!best) {
    const a = nodes[0], b = nodes[nodes.length - 1];
    const opts = planNavigationRoutes(net, a.id, b.id);
    if (!opts[0]) return null;
    best = { origin: a, dest: b, route: opts[0] };
  }
  return {
    origin: { label: best.origin.label || best.origin.id, x: Math.round(best.origin.x), y: Math.round(best.origin.y), nodeId: best.origin.id },
    dest: { label: best.dest.label || best.dest.id, x: Math.round(best.dest.x), y: Math.round(best.dest.y), nodeId: best.dest.id },
    route: best.route,
  };
}

/** Formats wall-clock arrival time (HH:MM in 24h local time, Persian digits). */
export function formatClockEtaPersian(remainingEtaMin: number, nowMs = Date.now()): string {
  const arrive = new Date(nowMs + Math.max(0, remainingEtaMin) * 60_000);
  const hh = String(arrive.getHours()).padStart(2, '0');
  const mm = String(arrive.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

/** Projects a 2D point onto a route polyline and returns the closest fractional progress (0..1). */
export function projectPointToRouteFraction(pt: Point2D, route: NavigationRouteOption): number {
  const pts = route.points;
  if (pts.length < 2) return 0;
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = Math.max(1e-6, cum[cum.length - 1]);
  let bestDist = Infinity;
  let bestAlong = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
    const px = a.x + t * dx, py = a.y + t * dy;
    const d = Math.hypot(pt.x - px, pt.y - py);
    if (d < bestDist) {
      bestDist = d;
      bestAlong = cum[i] + t * Math.sqrt(lenSq);
    }
  }
  return Math.max(0, Math.min(1, bestAlong / total));
}

/** Estimates route progress advancement during brief GPS dropouts using last known speed. */
export function advanceDeadReckoningFraction(
  currentFraction: number,
  route: NavigationRouteOption,
  speedKmh: number,
  elapsedSec: number
): number {
  if (route.distanceM <= 1 || speedKmh <= 1 || elapsedSec <= 0) return currentFraction;
  const metersPerSec = Math.min(120, Math.max(5, speedKmh)) / 3.6;
  const deltaFrac = (metersPerSec * elapsedSec) / route.distanceM;
  return Math.max(0, Math.min(1, currentFraction + deltaFrac));
}
