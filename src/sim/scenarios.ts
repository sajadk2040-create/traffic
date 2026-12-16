import {
  type DeadEndIssue,
  type DetourScenario,
  type ScenarioEdgeOp,
  type ShirazNetwork,
} from './types';
import { getEdgeCurve, getIncidentEdges, invalidateAdjacencyCache, quadPoint, sToT } from './geometry';

/**
 * Applies a reversible detour / metro-construction scenario atomically onto `net`:
 * - Saves exact original `{ closed, lanesForward, lanesBackward, median, medianStyle }` per edge.
 * - Converts roads to closed OR one-way (`oneway_fwd` / `oneway_bwd`, keeping total lane capacity!).
 * - Optionally places temporary amber `detour` advisory signs tagged `scn_sg_<scenarioId>_*`.
 */
export function applyScenarioToNetwork(
  net: ShirazNetwork,
  scenarioId: string
): { ok: boolean; appliedCount: number; deadEnds: DeadEndIssue[] } {
  const scn = net.scenarios?.[scenarioId];
  if (!scn) return { ok: false, appliedCount: 0, deadEnds: [] };

  // Revert any other currently active scenario first so snapshots stay cleanly stacked
  if (net.activeScenarioId && net.activeScenarioId !== scenarioId) {
    revertScenarioFromNetwork(net, net.activeScenarioId);
  }
  if (scn.applied) {
    revertScenarioFromNetwork(net, scenarioId);
  }

  const originals: NonNullable<DetourScenario['originals']> = {};
  let appliedCount = 0;

  for (const op of scn.ops) {
    const edge = net.edges[op.edgeId];
    if (!edge) continue;
    if (!originals[edge.id]) {
      originals[edge.id] = {
        closed: edge.closed,
        lanesForward: edge.lanesForward,
        lanesBackward: edge.lanesBackward,
        median: edge.median,
        medianStyle: edge.medianStyle,
      };
    }
    const totalLanes = Math.max(1, edge.lanesForward + edge.lanesBackward);
    if (op.op === 'close') {
      edge.closed = true;
    } else if (op.op === 'oneway_fwd') {
      edge.closed = false;
      edge.lanesForward = totalLanes;
      edge.lanesBackward = 0;
      edge.median = false;
      edge.medianStyle = 'none';
    } else if (op.op === 'oneway_bwd') {
      edge.closed = false;
      edge.lanesForward = 0;
      edge.lanesBackward = totalLanes;
      edge.median = false;
      edge.medianStyle = 'none';
    }
    if (op.addDetourSign !== false) {
      const curve = getEdgeCurve(edge, net.nodes);
      const len = curve?.length ?? 40;
      const sgId = `scn_sg_${scenarioId}_${edge.id}`;
      edge.trafficSigns = [
        ...(edge.trafficSigns ?? []).filter((s) => s.id !== sgId),
        {
          id: sgId,
          stationM: Math.max(4, Math.round(len * 0.2)),
          kind: op.op === 'close' ? 'detour' : 'oneway',
          side: 1,
          enabled: true,
        },
      ];
    }
    appliedCount++;
  }

  scn.originals = originals;
  scn.applied = true;
  net.activeScenarioId = scenarioId;
  invalidateAdjacencyCache(net);
  return { ok: true, appliedCount, deadEnds: detectDeadEnds(net) };
}

/**
 * Cleanly reverts all road closures, one-way conversions, and temporary detour signs created by `scenarioId`.
 */
export function revertScenarioFromNetwork(
  net: ShirazNetwork,
  scenarioId: string
): { ok: boolean; revertedCount: number } {
  const scn = net.scenarios?.[scenarioId];
  if (!scn) return { ok: false, revertedCount: 0 };

  let revertedCount = 0;
  const orig = scn.originals ?? {};
  for (const [edgeId, st] of Object.entries(orig)) {
    const edge = net.edges[edgeId];
    if (!edge) continue;
    edge.closed = st.closed;
    edge.lanesForward = st.lanesForward;
    edge.lanesBackward = st.lanesBackward;
    edge.median = st.median;
    edge.medianStyle = st.medianStyle;
    if (edge.trafficSigns?.length) {
      const prefix = `scn_sg_${scenarioId}_`;
      edge.trafficSigns = edge.trafficSigns.filter((s) => !s.id.startsWith(prefix));
    }
    revertedCount++;
  }

  scn.applied = false;
  scn.originals = undefined;
  if (net.activeScenarioId === scenarioId) net.activeScenarioId = undefined;
  invalidateAdjacencyCache(net);
  return { ok: true, revertedCount };
}

/** Upserts an edge operation into a scenario without duplicating the edge */
export function upsertScenarioOp(scn: DetourScenario, op: ScenarioEdgeOp): void {
  const idx = scn.ops.findIndex((x) => x.edgeId === op.edgeId);
  if (idx >= 0) scn.ops[idx] = op;
  else scn.ops.push(op);
}

/**
 * Scans all non-portal junctions with >= 2 incident edges to catch routing traps
 * caused by batch one-way flips or metro construction closures:
 * - `no_exit`: vehicles can enter the node, but ZERO outgoing lanes exist!
 * - `no_entry`: outgoing lanes exist, but ZERO incoming lanes reach the node!
 */
export function detectDeadEnds(net: ShirazNetwork): DeadEndIssue[] {
  const issues: DeadEndIssue[] = [];
  for (const node of Object.values(net.nodes)) {
    if (node.kind === 'portal') continue;
    const allInc = getIncidentEdges(net, node.id);
    const activeInc = allInc.filter((e) => !e.closed);
    if (activeInc.length === 0) continue;

    // Only flag junctions (degree >= 2 originally) so true cul-de-sacs don't spam warnings
    if (allInc.length < 2) continue;

    let hasIn = false;
    let hasOut = false;
    for (const e of activeInc) {
      if (e.toNodeId === node.id) {
        if (e.lanesForward > 0) hasIn = true;
        if (e.lanesBackward > 0) hasOut = true;
      } else if (e.fromNodeId === node.id) {
        if (e.lanesBackward > 0) hasIn = true;
        if (e.lanesForward > 0) hasOut = true;
      }
    }

    if (hasIn && !hasOut) {
      issues.push({ nodeId: node.id, x: node.x, y: node.y, kind: 'no_exit', incidentCount: activeInc.length });
    } else if (hasOut && !hasIn) {
      issues.push({ nodeId: node.id, x: node.x, y: node.y, kind: 'no_entry', incidentCount: activeInc.length });
    }
  }
  return issues;
}

/**
 * Checks whether an excavation/workZone on `edgeId` overlaps any underground utility line
 * (stormwater, sewer, metro_tunnel, water, gas) within `toleranceM`.
 */
export function findUtilityConflicts(
  net: ShirazNetwork,
  edgeId: string,
  startM: number,
  endM: number,
  toleranceM = 10
): Array<{ utilityId: string; name: string; kind: string; minDistM: number }> {
  const edge = net.edges[edgeId];
  if (!edge || !net.utilityLines) return [];
  const curve = getEdgeCurve(edge, net.nodes);
  if (!curve) return [];
  const s0 = Math.max(0, Math.min(curve.length, Math.min(startM, endM)));
  const s1 = Math.max(0, Math.min(curve.length, Math.max(startM, endM)));
  const samples: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 8; i++) {
    const s = s0 + (i / 8) * Math.max(1, s1 - s0);
    samples.push(quadPoint(curve.p0, curve.p1, curve.p2, sToT(curve, s)));
  }

  const hits: Array<{ utilityId: string; name: string; kind: string; minDistM: number }> = [];
  for (const ul of Object.values(net.utilityLines)) {
    if (!ul.enabled || ul.points.length < 2) continue;
    let best = Infinity;
    for (let i = 0; i < ul.points.length - 1; i++) {
      const a = ul.points[i];
      const b = ul.points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      for (const p of samples) {
        const u = lenSq > 1e-4 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)) : 0;
        const d = Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
        if (d < best) best = d;
      }
    }
    if (best <= toleranceM) {
      hits.push({ utilityId: ul.id, name: ul.name, kind: ul.kind, minDistM: Number(best.toFixed(1)) });
    }
  }
  return hits;
}

/**
 * Phase E: Computes longitudinal slope (%) between edge endpoints assuming 4.8m per grade level
 * (underpass `-1` = -4.8m, at-grade `0` = 0m, overpass `+1` = +4.8m).
 */
export function computeEdgeGradeInfo(
  edge: ShirazNetwork['edges'][string],
  nodes: ShirazNetwork['nodes']
): { riseM: number; runM: number; gradePct: number; status: 'ok' | 'steep' | 'critical' } {
  const nA = nodes[edge.fromNodeId];
  const nB = nodes[edge.toNodeId];
  const curve = getEdgeCurve(edge, nodes);
  const runM = Math.max(10, curve?.length ?? Math.hypot((nB?.x ?? 0) - (nA?.x ?? 0), (nB?.y ?? 0) - (nA?.y ?? 0)));
  const eA = (nA?.elevation ?? edge.elevation) * 4.8;
  const eB = (nB?.elevation ?? edge.elevation) * 4.8;
  const riseM = eB - eA;
  const gradePct = edge.gradeOverridePct !== undefined ? edge.gradeOverridePct : (riseM / runM) * 100;
  const absG = Math.abs(gradePct);
  const status: 'ok' | 'steep' | 'critical' = absG > 8 ? 'critical' : absG > 6 ? 'steep' : 'ok';
  return {
    riseM: Number(riseM.toFixed(1)),
    runM: Number(runM.toFixed(1)),
    gradePct: Number(gradePct.toFixed(2)),
    status,
  };
}

/**
 * Phase E: Computes total right-of-way (ROW) street cross-section breakdown from shopfront to shopfront.
 */
export function computeCrossSectionSummary(edge: ShirazNetwork['edges'][string]): {
  sidewalkLeftM: number;
  bikeLaneLeftM: number;
  carriageFwdM: number;
  medianM: number;
  carriageBwdM: number;
  bikeLaneRightM: number;
  sidewalkRightM: number;
  totalRowM: number;
} {
  const cs = edge.crossSection;
  const swL = cs?.sidewalkLeftM ?? 2.2;
  const bkL = cs?.bikeLaneLeftM ?? 0;
  const swR = cs?.sidewalkRightM ?? 2.2;
  const bkR = cs?.bikeLaneRightM ?? 0;
  const fwdM = Math.max(0, edge.lanesForward) * edge.laneWidth;
  const bwdM = Math.max(0, edge.lanesBackward) * edge.laneWidth;
  const medM = edge.median && edge.lanesForward > 0 && edge.lanesBackward > 0 ? edge.medianWidth ?? 2.4 : 0;
  const totalRowM = swL + bkL + fwdM + medM + bwdM + bkR + swR;
  return {
    sidewalkLeftM: Number(swL.toFixed(1)),
    bikeLaneLeftM: Number(bkL.toFixed(1)),
    carriageFwdM: Number(fwdM.toFixed(1)),
    medianM: Number(medM.toFixed(1)),
    carriageBwdM: Number(bwdM.toFixed(1)),
    bikeLaneRightM: Number(bkR.toFixed(1)),
    sidewalkRightM: Number(swR.toFixed(1)),
    totalRowM: Number(totalRowM.toFixed(1)),
  };
}
