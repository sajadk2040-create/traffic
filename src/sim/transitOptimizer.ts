import { getEdgeCurve, quadPoint } from './geometry';
import {
  analyzeTransitNetwork,
  applySuggestedReroute,
  extractLineNumber,
  revertSuggestedReroute,
  type RouteOverlapPair,
} from './transit';
import type { Point2D, ShirazNetwork, TransitMode } from './types';

/**
 * Operational speed & passenger fare assumptions per transit mode (Shiraz order of magnitude).
 * Metro runs grade-separated with zero surface congestion delay and acts as a high-speed transfer spine!
 */
export const TRANSIT_MODE_ECONOMICS: Record<
  TransitMode,
  { speedKmh: number; fareToman: number; transferPenaltyMin: number; label: string }
> = {
  metro: { speedKmh: 38, fareToman: 6000, transferPenaltyMin: 4.0, label: 'مترو' },
  brt: { speedKmh: 24, fareToman: 4500, transferPenaltyMin: 3.5, label: 'بی‌آرتی' },
  bus: { speedKmh: 16, fareToman: 3500, transferPenaltyMin: 4.0, label: 'اتوبوس' },
  midibus: { speedKmh: 18, fareToman: 5000, transferPenaltyMin: 3.5, label: 'میدل‌باس' },
  van: { speedKmh: 21, fareToman: 8000, transferPenaltyMin: 2.5, label: 'ون خطی' },
  shared_taxi: { speedKmh: 23, fareToman: 14000, transferPenaltyMin: 2.0, label: 'تاکسی خطی' },
  ebike: { speedKmh: 17, fareToman: 9000, transferPenaltyMin: 1.5, label: 'دوچرخه برقی' },
  emoto: { speedKmh: 28, fareToman: 13000, transferPenaltyMin: 1.5, label: 'موتور برقی' },
};

export interface PassengerNetworkEvaluation {
  odPairsEvaluated: number;
  avgTravelTimeMin: number;
  avgPassengerCostToman: number;
  /** % of OD trips that benefit from integrated transfer via Metro or BRT */
  metroBrtTransferSharePct: number;
  /** % of OD trips using ANY cross-modal 1-transfer chain across all 6 modes */
  allModeTransferSharePct: number;
  /** Dominant mode breakdown across all 6 modes + walk-only */
  modeTripCounts: Record<TransitMode | 'walk_only', number>;
}

export interface RerouteImpactScore {
  routeId: string;
  lineLabel: string;
  deltaOverlapCount: number;
  deltaOverlapPct: number;
  deltaCoveragePct: number;
  deltaAvgTravelTimeMin: number;
  deltaAvgCostToman: number;
  roadGraphPoints: Point2D[];
  isDijkstraRoadSnapped: boolean;
  summary: string;
}

/**
 * Directed Dijkstra shortest path across the REAL road network respecting one-way lanes & closed roads!
 * Soft-penalizes `avoidEdgeIds` by `avoidPenalty` (default 3.2×) so suggested bus/van/taxi reroutes
 * detour along real legal parallel streets instead of cutting diagonally across buildings.
 */
export function dijkstraRoadPath(
  net: ShirazNetwork,
  startPt: Point2D,
  endPt: Point2D,
  avoidEdgeIds: Set<string> = new Set(),
  avoidPenalty = 3.2
): Point2D[] | null {
  const nodes = Object.values(net.nodes);
  if (nodes.length < 2) return null;

  const nearestNode = (p: Point2D) => {
    let best: string | null = null;
    let bestD = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bestD) { bestD = d; best = n.id; }
    }
    return best;
  };
  const sId = nearestNode(startPt);
  const tId = nearestNode(endPt);
  if (!sId || !tId || sId === tId) return null;

  // Build directed adjacency list honoring one-way lanes & active closures
  const adj = new Map<string, Array<{ to: string; cost: number; edgeId: string }>>();
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    const len = c?.length ?? Math.hypot((net.nodes[e.toNodeId]?.x ?? 0) - (net.nodes[e.fromNodeId]?.x ?? 0), (net.nodes[e.toNodeId]?.y ?? 0) - (net.nodes[e.fromNodeId]?.y ?? 0));
    const cost = len * (avoidEdgeIds.has(e.id) ? avoidPenalty : 1.0);
    if (e.lanesForward > 0) {
      if (!adj.has(e.fromNodeId)) adj.set(e.fromNodeId, []);
      adj.get(e.fromNodeId)!.push({ to: e.toNodeId, cost, edgeId: e.id });
    }
    if (e.lanesBackward > 0) {
      if (!adj.has(e.toNodeId)) adj.set(e.toNodeId, []);
      adj.get(e.toNodeId)!.push({ to: e.fromNodeId, cost, edgeId: e.id });
    }
  }

  const dist = new Map<string, number>([[sId, 0]]);
  const prev = new Map<string, { nodeId: string; edgeId: string }>();
  const visited = new Set<string>();
  const pq: Array<{ id: string; d: number }> = [{ id: sId, d: 0 }];

  while (pq.length > 0) {
    pq.sort((a, b) => a.d - b.d);
    const cur = pq.shift()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    if (cur.id === tId) break;
    for (const nb of adj.get(cur.id) ?? []) {
      const nd = cur.d + nb.cost;
      if (nd < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, nd);
        prev.set(nb.to, { nodeId: cur.id, edgeId: nb.edgeId });
        pq.push({ id: nb.to, d: nd });
      }
    }
  }

  if (!prev.has(tId)) return null;
  const nodeIds: string[] = [tId];
  let curr = tId;
  while (curr !== sId) {
    const p = prev.get(curr);
    if (!p) break;
    nodeIds.push(p.nodeId);
    curr = p.nodeId;
  }
  nodeIds.reverse();
  return nodeIds
    .map((id) => net.nodes[id])
    .filter(Boolean)
    .map((n) => ({ x: Math.round(n.x), y: Math.round(n.y) }));
}

function collectEdgesNearPoints(net: ShirazNetwork, pts: Point2D[], tolM = 75): Set<string> {
  const hit = new Set<string>();
  if (pts.length === 0) return hit;
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
    for (const p of pts) {
      if (Math.hypot(mid.x - p.x, mid.y - p.y) <= tolM) {
        hit.add(e.id);
        break;
      }
    }
  }
  return hit;
}

const _dijkstraCache = new Map<string, { points: Point2D[]; snapped: boolean }>();

/**
 * Lightweight cached helper for canvas rendering: returns directed Dijkstra road-snapped reroute polyline
 * matching `scoreSuggestedReroute`, falling back to `pair.altPathPoints` when disconnected.
 */
export function getDijkstraReroutePoints(
  net: ShirazNetwork,
  pair: RouteOverlapPair
): { points: Point2D[]; snapped: boolean } {
  const target = net.transitRoutes?.[pair.targetRerouteId];
  if (!target || target.points.length < 2) {
    return { points: pair.altPathPoints, snapped: false };
  }
  const p0 = target.points[0];
  const p1 = target.points[target.points.length - 1];
  const closedCnt = Object.values(net.edges).reduce((acc, e) => acc + (e.closed ? 1 : 0), 0);
  const key = `${target.id}|${Math.round(p0.x)},${Math.round(p0.y)}|${Math.round(p1.x)},${Math.round(p1.y)}|${target.points.length}|${pair.overlapPoints.length}|${Object.keys(net.edges).length}|${closedCnt}`;
  const hit = _dijkstraCache.get(key);
  if (hit) return hit;

  const avoid = collectEdgesNearPoints(net, pair.overlapPoints, 80);
  const dijkstraPts = dijkstraRoadPath(net, p0, p1, avoid, 3.5);
  const res =
    dijkstraPts && dijkstraPts.length >= 2
      ? { points: dijkstraPts, snapped: true }
      : { points: pair.altPathPoints, snapped: false };
  if (_dijkstraCache.size > 48) _dijkstraCache.clear();
  _dijkstraCache.set(key, res);
  return res;
}

/**
 * Evaluates average door-to-door passenger travel time (min) & fare (toman) across ALL 6 transit modes,
 * including both spine transfers (Metro/BRT) AND general feeder/egress 1-transfer chains (Taxi↔Van↔Midibus↔Bus↔BRT↔Metro!).
 */
export function evaluatePassengerNetwork(net: ShirazNetwork): PassengerNetworkEvaluation {
  const nodes = Object.values(net.nodes);
  const buildings = Object.values(net.buildings ?? {});
  const routes = Object.values(net.transitRoutes ?? {}).filter((r) => r.enabled && r.points.length >= 2);
  const stops = Object.values(net.transitStops ?? {}).filter((s) => s.enabled);

  const modeTripCounts: Record<TransitMode | 'walk_only', number> = {
    metro: 0, brt: 0, bus: 0, midibus: 0, van: 0, shared_taxi: 0, ebike: 0, emoto: 0, walk_only: 0,
  };
  if (nodes.length < 2) {
    return { odPairsEvaluated: 0, avgTravelTimeMin: 0, avgPassengerCostToman: 0, metroBrtTransferSharePct: 0, allModeTransferSharePct: 0, modeTripCounts };
  }

  // Up to 14 evenly spread demand points combining road nodes + traffic-generating land-use zones
  const demandPool: Point2D[] = [
    ...nodes.map((n) => ({ x: n.x, y: n.y })),
    ...buildings.map((b) => ({ x: b.x, y: b.y })),
  ];
  const step = Math.max(1, Math.floor(demandPool.length / 14));
  const picks = demandPool.filter((_, idx) => idx % step === 0).slice(0, 14);

  // If no explicit stops exist on a route, synthesize waypoints so every route contributes
  const routePointsMap = new Map<string, Point2D[]>();
  for (const r of routes) {
    const rStops = stops.filter((s) => s.mode === r.mode && (!s.routeIds || s.routeIds.includes(r.id)));
    routePointsMap.set(r.id, rStops.length > 0 ? rStops.map((s) => ({ x: s.x, y: s.y })) : r.points);
  }
  const effectiveStops = stops.length > 0 ? stops : routes.flatMap((r) =>
    r.points.map((p, idx) => ({ id: `${r.id}_s${idx}`, name: r.name, mode: r.mode, x: p.x, y: p.y, routeIds: [r.id], enabled: true }))
  );

  // Precompute real cross-modal transfer hubs (any two distinct routes whose stops are within 420m)
  const transferHubs: Array<{ rA: typeof routes[number]; rB: typeof routes[number]; pt: Point2D }> = [];
  for (let a = 0; a < routes.length; a++) {
    const pA = routePointsMap.get(routes[a].id) ?? [];
    for (let b = a + 1; b < routes.length; b++) {
      const pB = routePointsMap.get(routes[b].id) ?? [];
      let bestDist = 420;
      let bestPt: Point2D | null = null;
      for (const x of pA) {
        for (const y of pB) {
          const dd = Math.hypot(x.x - y.x, x.y - y.y);
          if (dd < bestDist) {
            bestDist = dd;
            bestPt = { x: (x.x + y.x) * 0.5, y: (x.y + y.y) * 0.5 };
          }
        }
      }
      if (bestPt) transferHubs.push({ rA: routes[a], rB: routes[b], pt: bestPt });
    }
  }

  const WALK_M_PER_MIN = 75; // 4.5 km/h
  let timeSum = 0;
  let costSum = 0;
  let spineTransferWins = 0;
  let allTransferWins = 0;
  let pairs = 0;

  const nearestDist = (pts: Point2D[], p: Point2D) => {
    let best = Infinity;
    for (const q of pts) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best) best = d;
    }
    return best;
  };

  for (let i = 0; i < picks.length; i++) {
    for (let j = i + 1; j < picks.length; j++) {
      const o = picks[i];
      const d = picks[j];
      const straightM = Math.hypot(d.x - o.x, d.y - o.y);
      if (straightM < 120) continue;

      let bestTime = straightM / WALK_M_PER_MIN;
      let bestCost = 0;
      let bestMode: TransitMode | 'walk_only' = 'walk_only';
      let usedSpineTransfer = false;
      let usedAnyTransfer = false;

      // 1. Direct single-mode trip on any of the 6 transit modes
      for (const r of routes) {
        const econ = TRANSIT_MODE_ECONOMICS[r.mode];
        const pts = routePointsMap.get(r.id) ?? r.points;
        const nearO = nearestDist(pts, o);
        const nearD = nearestDist(pts, d);
        if (nearO > 900 || nearD > 900) continue;
        const waitMin = Math.min(12, Math.max(1.5, r.headwayMin * 0.5));
        const inVehMin = (straightM * 1.18) / ((econ.speedKmh * 1000) / 60);
        const totalMin = nearO / WALK_M_PER_MIN + waitMin + inVehMin + nearD / WALK_M_PER_MIN;
        if (totalMin < bestTime) {
          bestTime = totalMin;
          bestCost = econ.fareToman;
          bestMode = r.mode;
          usedSpineTransfer = false;
          usedAnyTransfer = false;
        }
      }

      // 2. General 1-transfer feeder/egress chains across ALL 6 mode pairs (Taxi↔Van↔Midibus↔Bus↔BRT↔Metro!)
      for (const hub of transferHubs) {
        const tryChain = (r1: typeof routes[number], r2: typeof routes[number]) => {
          const d1O = nearestDist(routePointsMap.get(r1.id) ?? r1.points, o);
          const d2D = nearestDist(routePointsMap.get(r2.id) ?? r2.points, d);
          if (d1O > 950 || d2D > 950) return;
          const e1 = TRANSIT_MODE_ECONOMICS[r1.mode];
          const e2 = TRANSIT_MODE_ECONOMICS[r2.mode];
          const leg1M = Math.hypot(hub.pt.x - o.x, hub.pt.y - o.y);
          const leg2M = Math.hypot(d.x - hub.pt.x, d.y - hub.pt.y);
          const t =
            d1O / WALK_M_PER_MIN +
            Math.min(8, r1.headwayMin * 0.5) +
            leg1M / ((e1.speedKmh * 1000) / 60) +
            e2.transferPenaltyMin +
            leg2M / ((e2.speedKmh * 1000) / 60) +
            d2D / WALK_M_PER_MIN;
          if (t < bestTime * 0.96) {
            const isSpine = r1.mode === 'metro' || r1.mode === 'brt' || r2.mode === 'metro' || r2.mode === 'brt';
            bestTime = t;
            bestCost = Math.round(e1.fareToman + e2.fareToman * (isSpine ? 0.6 : 0.85));
            bestMode = isSpine && (r2.mode === 'metro' || r2.mode === 'brt') ? r2.mode : r1.mode;
            usedAnyTransfer = true;
            usedSpineTransfer = isSpine;
          }
        };
        tryChain(hub.rA, hub.rB);
        tryChain(hub.rB, hub.rA);
      }

      // 3. Dedicated Metro/BRT spine access-egress trip when origin/dest lie far from direct stations
      const spineStops = effectiveStops.filter((s) => s.mode === 'metro' || s.mode === 'brt');
      if (spineStops.length >= 2) {
        let bestO = { stop: spineStops[0], d: Infinity };
        let bestD = { stop: spineStops[0], d: Infinity };
        for (const st of spineStops) {
          const dO = Math.hypot(st.x - o.x, st.y - o.y);
          const dD = Math.hypot(st.x - d.x, st.y - d.y);
          if (dO < bestO.d) bestO = { stop: st, d: dO };
          if (dD < bestD.d) bestD = { stop: st, d: dD };
        }
        if (bestO.stop.id !== bestD.stop.id) {
          const spineEcon = TRANSIT_MODE_ECONOMICS[bestO.stop.mode];
          const spineDist = Math.hypot(bestD.stop.x - bestO.stop.x, bestD.stop.y - bestO.stop.y);
          const feederMode: TransitMode | null =
            bestO.d > 450
              ? routes.find((r) => r.mode === 'midibus' || r.mode === 'van' || r.mode === 'shared_taxi' || r.mode === 'bus')?.mode ?? null
              : null;
          const egressMode: TransitMode | null =
            bestD.d > 450
              ? routes.find((r) => r.mode === 'shared_taxi' || r.mode === 'van' || r.mode === 'midibus' || r.mode === 'bus')?.mode ?? null
              : null;
          const leg1Min = feederMode
            ? 4 + bestO.d / ((TRANSIT_MODE_ECONOMICS[feederMode].speedKmh * 1000) / 60) + spineEcon.transferPenaltyMin
            : bestO.d / WALK_M_PER_MIN;
          const egressMin = egressMode
            ? 3.5 + bestD.d / ((TRANSIT_MODE_ECONOMICS[egressMode].speedKmh * 1000) / 60) + TRANSIT_MODE_ECONOMICS[egressMode].transferPenaltyMin
            : bestD.d / WALK_M_PER_MIN;
          const spineMin = 3 + spineDist / ((spineEcon.speedKmh * 1000) / 60);
          const intTime = leg1Min + spineMin + egressMin;
          const intCost = Math.round(
            (feederMode ? TRANSIT_MODE_ECONOMICS[feederMode].fareToman : 0) +
            spineEcon.fareToman * (feederMode ? 0.6 : 1.0) +
            (egressMode ? TRANSIT_MODE_ECONOMICS[egressMode].fareToman * 0.6 : 0)
          );
          if (intTime < bestTime * 0.96) {
            bestTime = intTime;
            bestCost = intCost;
            bestMode = bestO.stop.mode;
            usedSpineTransfer = true;
            usedAnyTransfer = true;
          }
        }
      }

      timeSum += bestTime;
      costSum += bestCost;
      modeTripCounts[bestMode]++;
      if (usedSpineTransfer) spineTransferWins++;
      if (usedAnyTransfer) allTransferWins++;
      pairs++;
    }
  }

  return {
    odPairsEvaluated: pairs,
    avgTravelTimeMin: Number((timeSum / Math.max(1, pairs)).toFixed(1)),
    avgPassengerCostToman: Math.round(costSum / Math.max(1, pairs)),
    metroBrtTransferSharePct: Math.round((spineTransferWins / Math.max(1, pairs)) * 100),
    allModeTransferSharePct: Math.round((allTransferWins / Math.max(1, pairs)) * 100),
    modeTripCounts,
  };
}

/**
 * Computes pre-apply multi-modal impact score (`ΔOverlap`, `ΔCoverage`, `ΔTravelTime`, `ΔCost`)
 * using directed Dijkstra road-constrained rerouting when the road graph connects start → end!
 */
export function scoreSuggestedReroute(
  net: ShirazNetwork,
  pair: RouteOverlapPair
): RerouteImpactScore {
  const target = net.transitRoutes?.[pair.targetRerouteId];
  if (!target || target.points.length < 2) {
    return {
      routeId: pair.targetRerouteId,
      lineLabel: pair.lineB,
      deltaOverlapCount: 0,
      deltaOverlapPct: 0,
      deltaCoveragePct: 0,
      deltaAvgTravelTimeMin: 0,
      deltaAvgCostToman: 0,
      roadGraphPoints: pair.altPathPoints,
      isDijkstraRoadSnapped: false,
      summary: 'اطلاعات مسیر برای امتیازدهی کافی نیست.',
    };
  }

  const avoid = collectEdgesNearPoints(net, pair.overlapPoints, 80);
  const dijkstraPts = dijkstraRoadPath(
    net,
    target.points[0],
    target.points[target.points.length - 1],
    avoid,
    3.5
  );
  const roadGraphPoints = dijkstraPts && dijkstraPts.length >= 2 ? dijkstraPts : pair.altPathPoints;
  const isDijkstraRoadSnapped = Boolean(dijkstraPts && dijkstraPts.length >= 2);

  const baseAn = analyzeTransitNetwork(net);
  const baseEv = evaluatePassengerNetwork(net);

  const clone: ShirazNetwork = JSON.parse(JSON.stringify(net));
  applySuggestedReroute(clone, pair.targetRerouteId, roadGraphPoints);
  const nextAn = analyzeTransitNetwork(clone);
  const nextEv = evaluatePassengerNetwork(clone);

  const dOvCnt = nextAn.overlaps.length - baseAn.overlaps.length;
  const dOvPct = Math.round(
    (nextAn.overlaps[0]?.overlapPct ?? 0) - (baseAn.overlaps[0]?.overlapPct ?? 0)
  );
  const dCov = nextAn.coveragePctAll - baseAn.coveragePctAll;
  const dTime = Number((nextEv.avgTravelTimeMin - baseEv.avgTravelTimeMin).toFixed(1));
  const dCost = nextEv.avgPassengerCostToman - baseEv.avgPassengerCostToman;

  const summary = `پوشش: ${dCov >= 0 ? '+' : ''}${dCov}% | همپوشانی: ${dOvCnt} جفت | زمان سفر: ${dTime >= 0 ? '+' : ''}${dTime} دقیقه | هزینه: ${dCost >= 0 ? '+' : ''}${dCost.toLocaleString('fa-IR')} تومان${isDijkstraRoadSnapped ? ' (منطبق بر گراف واقعی خیابان‌ها)' : ''}`;

  return {
    routeId: pair.targetRerouteId,
    lineLabel: pair.targetRerouteId === pair.routeAId ? pair.lineA : pair.lineB,
    deltaOverlapCount: dOvCnt,
    deltaOverlapPct: dOvPct,
    deltaCoveragePct: dCov,
    deltaAvgTravelTimeMin: dTime,
    deltaAvgCostToman: dCost,
    roadGraphPoints,
    isDijkstraRoadSnapped,
    summary,
  };
}


export interface BatchOptimizationResult {
  before: { coveragePct: number; overlapCount: number; avgTravelTimeMin: number; avgCostToman: number };
  after: { coveragePct: number; overlapCount: number; avgTravelTimeMin: number; avgCostToman: number };
  appliedChanges: Array<{ routeId: string; lineLabel: string; deltaOverlap: number; deltaCoverage: number; deltaTravelTimeMin: number; snapped: boolean; points: Point2D[] }>;
  compositeScoreDelta: number;
}

/**
 * Phase N: Batch greedy multi-modal optimizer across ALL 6 transit modes!
 * Ranks overlapping pairs by composite improvement (Coverage + Overlap reduction - TravelTime - Fare),
 * applies non-degrading Dijkstra road-snapped reroutes onto a clean clone, and returns full before/after KPIs.
 */
export function optimizeMultiModalNetwork(net: ShirazNetwork, maxMoves = 5): BatchOptimizationResult {
  const startAn = analyzeTransitNetwork(net);
  const startEv = evaluatePassengerNetwork(net);
  const before = {
    coveragePct: startAn.coveragePctAll,
    overlapCount: startAn.overlaps.length,
    avgTravelTimeMin: startEv.avgTravelTimeMin,
    avgCostToman: startEv.avgPassengerCostToman,
  };

  const work: ShirazNetwork = JSON.parse(JSON.stringify(net));
  const appliedChanges: BatchOptimizationResult["appliedChanges"] = [];
  const touched = new Set<string>();
  let totalScore = 0;

  for (let step = 0; step < maxMoves; step++) {
    const curAn = analyzeTransitNetwork(work);
    const candidates = curAn.overlaps.filter((ov) => !touched.has(ov.targetRerouteId));
    if (candidates.length === 0) break;

    let best: { pair: RouteOverlapPair; score: RerouteImpactScore; gain: number } | null = null;
    for (const ov of candidates.slice(0, 6)) {
      const sc = scoreSuggestedReroute(work, ov);
      const gain =
        sc.deltaCoveragePct * 1.6 +
        -sc.deltaOverlapCount * 8.0 +
        -sc.deltaAvgTravelTimeMin * 3.0 +
        -sc.deltaAvgCostToman / 3500;
      if (gain > 0.25 && (!best || gain > best.gain)) {
        best = { pair: ov, score: sc, gain };
      }
    }
    if (!best) break;
    applySuggestedReroute(work, best.pair.targetRerouteId, best.score.roadGraphPoints);
    touched.add(best.pair.targetRerouteId);
    totalScore += best.gain;
    appliedChanges.push({
      routeId: best.pair.targetRerouteId,
      lineLabel: best.score.lineLabel,
      deltaOverlap: best.score.deltaOverlapCount,
      deltaCoverage: best.score.deltaCoveragePct,
      deltaTravelTimeMin: best.score.deltaAvgTravelTimeMin,
      snapped: best.score.isDijkstraRoadSnapped,
      points: best.score.roadGraphPoints,
    });
  }

  const endAn = analyzeTransitNetwork(work);
  const endEv = evaluatePassengerNetwork(work);
  return {
    before,
    after: {
      coveragePct: endAn.coveragePctAll,
      overlapCount: endAn.overlaps.length,
      avgTravelTimeMin: endEv.avgTravelTimeMin,
      avgCostToman: endEv.avgPassengerCostToman,
    },
    appliedChanges,
    compositeScoreDelta: Number(totalScore.toFixed(1)),
  };
}

/** Reverts every transit route that currently carries `originalPoints` back to its pre-optimization alignment. */
export function revertAllOptimizedReroutes(net: ShirazNetwork): number {
  let count = 0;
  for (const r of Object.values(net.transitRoutes ?? {})) {
    if (r.originalPoints && r.originalPoints.length >= 2) {
      revertSuggestedReroute(net, r.id);
      count++;
    }
  }
  return count;
}

export interface CurbTransitConflict {
  edgeId: string;
  edgeName: string;
  hasDedicatedBusLane: boolean;
  affectedLines: string[];
  occupancy: number;
  doubleParkRisk: number;
  severity: "moderate" | "severe";
  estimatedSpeedLossPct: number;
}

/**
 * Phase N: Detects edges where curb parking / double-parking degrades surface transit (BRT/Bus/Midibus/Van/Taxi)
 * or dedicated bus lanes. Grade-separated Metro is excluded automatically!
 */
export function detectCurbTransitConflicts(net: ShirazNetwork, filterEdgeId?: string): CurbTransitConflict[] {
  const routes = Object.values(net.transitRoutes ?? {}).filter((r) => r.enabled && r.mode !== "metro" && r.points.length >= 2);
  const conflicts: CurbTransitConflict[] = [];
  const edges = filterEdgeId ? (net.edges[filterEdgeId] ? [net.edges[filterEdgeId]] : []) : Object.values(net.edges);

  for (const e of edges) {
    const activeCp = (e.curbParking ?? []).filter((cp) => cp.enabled && (cp.occupancy >= 0.45 || cp.doubleParkRisk >= 0.4));
    if (activeCp.length === 0) continue;
    const maxOcc = Math.max(...activeCp.map((c) => c.occupancy));
    const maxRisk = Math.max(...activeCp.map((c) => c.doubleParkRisk));
    const hasDedicatedBusLane = Boolean(e.busOnlyLane || (e.busLaneSegments ?? []).some((s) => s.exclusive));

    const c = getEdgeCurve(e, net.nodes);
    const affectedLines: string[] = [];
    if (c) {
      const samplePts = [0.2, 0.5, 0.8].map((t) => quadPoint(c.p0, c.p1, c.p2, t));
      for (const r of routes) {
        let near = false;
        for (const p of r.points) {
          if (samplePts.some((sp) => Math.hypot(sp.x - p.x, sp.y - p.y) <= 55)) {
            near = true;
            break;
          }
        }
        if (near) affectedLines.push(extractLineNumber(r));
      }
    }
    if (!hasDedicatedBusLane && affectedLines.length === 0) continue;
    const severity: "moderate" | "severe" =
      hasDedicatedBusLane || maxRisk >= 0.65 || maxOcc >= 0.85 ? "severe" : "moderate";
    const estimatedSpeedLossPct = Math.min(55, Math.round(maxOcc * 18 + maxRisk * 22 + (hasDedicatedBusLane ? 12 : 0)));
    conflicts.push({
      edgeId: e.id,
      edgeName: e.name || e.id,
      hasDedicatedBusLane,
      affectedLines,
      occupancy: maxOcc,
      doubleParkRisk: maxRisk,
      severity,
      estimatedSpeedLossPct,
    });
  }
  return conflicts;
}

/** Disables curb parking on an edge and adds a double-yellow `no_stopping_curb` marking across its length. */
export function applyNoStoppingEnforcement(net: ShirazNetwork, edgeId: string): boolean {
  const e = net.edges[edgeId];
  if (!e) return false;
  const c = getEdgeCurve(e, net.nodes);
  const len = Math.max(10, Math.round(c?.length ?? 100));
  e.curbParking = [];
  if (!e.safetyFeatures) e.safetyFeatures = [];
  const exists = e.safetyFeatures.some((f) => f.kind === "no_stopping_curb");
  if (!exists) {
    e.safetyFeatures.push(
      {
        id: `nsf_ns_r_${Date.now().toString(36)}`,
        kind: 'no_stopping_curb',
        startM: 0,
        endM: len,
        side: 1,
        enabled: true,
      },
      {
        id: `nsf_ns_l_${Date.now().toString(36)}`,
        kind: 'no_stopping_curb',
        startM: 0,
        endM: len,
        side: -1,
        enabled: true,
      }
    );
  }
  return true;
}
