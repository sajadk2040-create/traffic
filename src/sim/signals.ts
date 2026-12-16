import type {
  LaneConnection,
  RoadEdge,
  RoadNode,
  ShirazNetwork,
  SignalConfig,
  SignalPhase,
} from './types';
import { classifyTurn, getEdgeOutwardTangent, getIncidentEdges, invalidateAdjacencyCache } from './geometry';

let connSeq = 1;
export function nextConnId(): string {
  return `lc_${Date.now().toString(36)}_${(connSeq++).toString(36)}`;
}

let phaseSeq = 1;
export function nextPhaseId(): string {
  return `ph_${Date.now().toString(36)}_${(phaseSeq++).toString(36)}`;
}

/**
 * Generates realistic, clean lane-to-lane connections for a node following right-hand driving (Iran):
 * - Rightmost lane (0): right turns + straight (if needed)
 * - Middle lanes: straight
 * - Innermost lane (max): straight + left turns (+ optional U-turn if allowed)
 */
export function generateDefaultConnections(
  net: ShirazNetwork,
  nodeId: string
): LaneConnection[] {
  const node = net.nodes[nodeId];
  if (!node) return [];
  const edges = getIncidentEdges(net, nodeId);
  const connections: LaneConnection[] = [];

  for (const inEdge of edges) {
    const inDir: 'fwd' | 'bwd' = inEdge.toNodeId === nodeId ? 'fwd' : 'bwd';
    const inLanes = inDir === 'fwd' ? inEdge.lanesForward : inEdge.lanesBackward;
    if (inLanes <= 0) continue;

    // Outward tangent of incoming edge at node; travel direction ENTERING node is opposite!
    const inOut = getEdgeOutwardTangent(inEdge, nodeId, net.nodes);
    const enterDir = { x: -inOut.x, y: -inOut.y };

    // Gather candidate exit edges
    const exits: Array<{
      edge: RoadEdge;
      dir: 'fwd' | 'bwd';
      lanes: number;
      turnType: 'right' | 'straight' | 'left' | 'uturn';
      angle: number;
    }> = [];

    for (const outEdge of edges) {
      // Any edges sharing this node are physically connected (e.g. ground approach -> bridge ramp)
      const outDir: 'fwd' | 'bwd' = outEdge.fromNodeId === nodeId ? 'fwd' : 'bwd';
      const outLanes = outDir === 'fwd' ? outEdge.lanesForward : outEdge.lanesBackward;
      if (outLanes <= 0) continue;

      if (outEdge.id === inEdge.id) {
        // U-turn only if node is dead-end OR edge allows it & >1 lane
        if (edges.length === 1 || (!inEdge.noUTurn && inLanes >= 2 && node.control !== 'signal')) {
          if (edges.length === 1) {
            exits.push({ edge: outEdge, dir: outDir, lanes: outLanes, turnType: 'uturn', angle: Math.PI });
          }
        }
        continue;
      }

      const exitDir = getEdgeOutwardTangent(outEdge, nodeId, net.nodes);
      const turnType = classifyTurn(enterDir, exitDir);
      const cross = enterDir.x * exitDir.y - enterDir.y * exitDir.x;
      const dot = enterDir.x * exitDir.x + enterDir.y * exitDir.y;
      const angle = Math.atan2(cross, dot);
      exits.push({ edge: outEdge, dir: outDir, lanes: outLanes, turnType, angle });
    }

    if (exits.length === 0) continue;

    // Assign lanes cleanly by turn type
    for (const ex of exits) {
      if (ex.turnType === 'uturn') {
        connections.push({
          id: nextConnId(),
          fromEdgeId: inEdge.id,
          fromDir: inDir,
          fromLane: inLanes - 1,
          toEdgeId: ex.edge.id,
          toDir: ex.dir,
          toLane: Math.min(ex.lanes - 1, inLanes - 1),
          turnType: 'uturn',
        });
      } else if (ex.turnType === 'right') {
        connections.push({
          id: nextConnId(),
          fromEdgeId: inEdge.id,
          fromDir: inDir,
          fromLane: 0,
          toEdgeId: ex.edge.id,
          toDir: ex.dir,
          toLane: 0,
          turnType: 'right',
        });
      } else if (ex.turnType === 'left') {
        connections.push({
          id: nextConnId(),
          fromEdgeId: inEdge.id,
          fromDir: inDir,
          fromLane: inLanes - 1,
          toEdgeId: ex.edge.id,
          toDir: ex.dir,
          toLane: ex.lanes - 1,
          turnType: 'left',
        });
      } else {
        // Straight: connect every matching lane!
        for (let l = 0; l < inLanes; l++) {
          const targetLane = Math.min(ex.lanes - 1, l);
          connections.push({
            id: nextConnId(),
            fromEdgeId: inEdge.id,
            fromDir: inDir,
            fromLane: l,
            toEdgeId: ex.edge.id,
            toDir: ex.dir,
            toLane: targetLane,
            turnType: 'straight',
          });
        }
        // If exit has extra lanes, let innermost feed into it
        if (ex.lanes > inLanes) {
          connections.push({
            id: nextConnId(),
            fromEdgeId: inEdge.id,
            fromDir: inDir,
            fromLane: inLanes - 1,
            toEdgeId: ex.edge.id,
            toDir: ex.dir,
            toLane: ex.lanes - 1,
            turnType: 'straight',
          });
        }
      }
    }
  }

  return deduplicateConnections(connections);
}

export function deduplicateConnections(list: LaneConnection[]): LaneConnection[] {
  const seen = new Set<string>();
  const out: LaneConnection[] = [];
  for (const c of list) {
    const key = `${c.fromEdgeId}:${c.fromDir}:${c.fromLane}->${c.toEdgeId}:${c.toDir}:${c.toLane}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/**
 * Generates conflict-free signal phases automatically by clustering opposing legs together
 * (e.g., E-W through+right, E-W protected left if present, N-S through+right, etc.).
 */
export function generateSmartPhases(
  net: ShirazNetwork,
  nodeId: string,
  connections: LaneConnection[],
  queueWeights?: Record<string, number>
): SignalPhase[] {
  const node = net.nodes[nodeId];
  if (!node || connections.length === 0) {
    return [
      { id: nextPhaseId(), duration: 15, yellowDuration: 3, greenConnectionIds: [] },
    ];
  }

  const edges = getIncidentEdges(net, nodeId);
  if (edges.length <= 2) {
    return [
      {
        id: nextPhaseId(),
        duration: 20,
        yellowDuration: 3,
        greenConnectionIds: connections.map((c) => c.id),
      },
    ];
  }

  // Group edges into orientation buckets modulo 180° (axes!)
  const axes: Array<{ baseAngle: number; edgeIds: Set<string> }> = [];
  for (const e of edges) {
    const out = getEdgeOutwardTangent(e, nodeId, net.nodes);
    let ang = Math.atan2(out.y, out.x);
    if (ang < 0) ang += Math.PI; // [0, pi)
    let matched = axes.find((a) => {
      const diff = Math.abs(a.baseAngle - ang);
      return diff < (32 * Math.PI) / 180 || Math.PI - diff < (32 * Math.PI) / 180;
    });
    if (!matched) {
      matched = { baseAngle: ang, edgeIds: new Set() };
      axes.push(matched);
    }
    matched.edgeIds.add(e.id);
  }

  const phases: SignalPhase[] = [];

  // Only split left-turns into a separate phase on large 4+ leg arterials with heavy queues; otherwise keep snappy 2-phase cycles so signals clear smoothly!
  for (const axis of axes) {
    const axisAll = connections.filter((c) => axis.edgeIds.has(c.fromEdgeId));
    if (axisAll.length === 0) continue;

    const axisLefts = axisAll.filter((c) => c.turnType === 'left' || c.turnType === 'uturn');
    const axisThroughRight = axisAll.filter((c) => c.turnType === 'straight' || c.turnType === 'right');

    const weight = axisAll.reduce(
      (sum, c) => sum + (queueWeights?.[`${c.fromEdgeId}:${c.fromDir}:${c.fromLane}`] ?? 2),
      0
    );

    if (axes.length <= 3 && axisLefts.length > 0 && axisThroughRight.length > 0 && axisAll.length > 6) {
      // Balanced concurrent approach phase (straight + right + protected share when short cycle)
      const dur = Math.max(10, Math.min(26, Math.round(12 + Math.min(12, weight * 0.9))));
      phases.push({
        id: nextPhaseId(),
        duration: dur,
        yellowDuration: 2.5,
        greenConnectionIds: axisAll.map((c) => c.id),
      });
    } else {
      const dur = Math.max(9, Math.min(28, Math.round(11 + Math.min(14, weight * 1.1))));
      phases.push({
        id: nextPhaseId(),
        duration: dur,
        yellowDuration: 2.5,
        greenConnectionIds: axisAll.map((c) => c.id),
      });
    }
  }

  if (phases.length === 0) {
    phases.push({
      id: nextPhaseId(),
      duration: 14,
      yellowDuration: 3,
      greenConnectionIds: connections.map((c) => c.id),
    });
  }

  return phases;
}

/** Ensure a node has an up-to-date SignalConfig matching current incident edges */
export function ensureNodeSignalConfig(
  net: ShirazNetwork,
  nodeId: string,
  forceRebuild = false
): SignalConfig {
  const node = net.nodes[nodeId];
  const existing = node.signal;
  if (!forceRebuild && existing && existing.connections.length > 0 && existing.phases.length > 0) {
    // Filter out stale connections whose edges no longer exist
    const validIds = new Set<string>();
    const validConns = existing.connections.filter((c) => {
      const fromE = net.edges[c.fromEdgeId];
      const toE = net.edges[c.toEdgeId];
      if (!fromE || !toE) return false;
      const inLanes = c.fromDir === 'fwd' ? fromE.lanesForward : fromE.lanesBackward;
      const outLanes = c.toDir === 'fwd' ? toE.lanesForward : toE.lanesBackward;
      const ok =
        c.fromLane < inLanes &&
        c.toLane < outLanes &&
        ((c.fromDir === 'fwd' && fromE.toNodeId === nodeId) ||
          (c.fromDir === 'bwd' && fromE.fromNodeId === nodeId)) &&
        ((c.toDir === 'fwd' && toE.fromNodeId === nodeId) ||
          (c.toDir === 'bwd' && toE.toNodeId === nodeId));
      if (ok) validIds.add(c.id);
      return ok;
    });
    if (validConns.length > 0) {
      node.signal = {
        ...existing,
        connections: validConns,
        phases: existing.phases.map((p) => ({
          ...p,
          greenConnectionIds: p.greenConnectionIds.filter((id) => validIds.has(id)),
        })),
      };
      return node.signal;
    }
  }

  const conns = generateDefaultConnections(net, nodeId);
  const phases = generateSmartPhases(net, nodeId, conns);
  const cfg: SignalConfig = {
    connections: conns,
    phases,
    cycleOffset: existing?.cycleOffset ?? 0,
    adaptive: existing?.adaptive ?? false,
  };
  node.signal = cfg;
  return cfg;
}

/** Returns true when a node actively runs traffic signals (intersection OR metered roundabout) */
export function isNodeSignalized(node: ShirazNetwork['nodes'][string] | undefined): boolean {
  if (!node) return false;
  return node.control === 'signal' || (node.control === 'roundabout' && Boolean(node.roundaboutMetered));
}

/** Total signal cycle duration in seconds including yellow and all-red clearance intervals */
export function getTotalCycleDuration(cfg: SignalConfig): number {
  return Math.max(
    1,
    cfg.phases.reduce((sum, p) => sum + Math.max(3, p.duration) + Math.max(1.5, p.yellowDuration ?? 2.5) + Math.max(0, p.allRedDuration ?? 0), 0)
  );
}

/**
 * Splits every approach axis into separate protected phases:
 *   1) Straight + Right movement (`مستقیم/راست محور i`)
 *   2) Protected Left + U-Turn movement (`چپ‌گرد مجزا محور i`)
 * with 1s all-red clearance between phases!
 */
export function buildSplitLeftTurnPhases(
  net: ShirazNetwork,
  nodeId: string,
  connections: LaneConnection[]
): SignalPhase[] {
  const node = net.nodes[nodeId];
  const incident = getIncidentEdges(net, nodeId);
  const axes: Array<{ baseAngle: number; edgeIds: Set<string> }> = [];

  for (const e of incident) {
    const otherId = e.fromNodeId === nodeId ? e.toNodeId : e.fromNodeId;
    const other = net.nodes[otherId];
    if (!other || !node) continue;
    let ang = Math.atan2(other.y - node.y, other.x - node.x);
    if (ang < 0) ang += Math.PI;
    let matched = axes.find((a) => {
      const d = Math.abs(a.baseAngle - ang);
      return d < 0.48 || Math.abs(d - Math.PI) < 0.48;
    });
    if (!matched) {
      matched = { baseAngle: ang, edgeIds: new Set() };
      axes.push(matched);
    }
    matched.edgeIds.add(e.id);
  }

  const phases: SignalPhase[] = [];
  const axisLabel = (ang: number) =>
    ang < Math.PI * 0.25 || ang > Math.PI * 0.75 ? 'شرق-غرب' : 'شمال-جنوب';

  for (const axis of axes) {
    const lbl = axisLabel(axis.baseAngle);
    const axisAll = connections.filter((c) => axis.edgeIds.has(c.fromEdgeId));
    if (axisAll.length === 0) continue;
    const thruRight = axisAll.filter((c) => c.turnType === 'straight' || c.turnType === 'right');
    const lefts = axisAll.filter((c) => c.turnType === 'left' || c.turnType === 'uturn');
    if (thruRight.length > 0) {
      phases.push({
        id: nextPhaseId(),
        duration: 18,
        yellowDuration: 2.5,
        allRedDuration: 1,
        label: `مستقیم/راست ${lbl}`,
        greenConnectionIds: thruRight.map((c) => c.id),
      });
    }
    if (lefts.length > 0) {
      phases.push({
        id: nextPhaseId(),
        duration: 10,
        yellowDuration: 2.5,
        allRedDuration: 1,
        label: `چپ‌گرد مجزا ${lbl}`,
        greenConnectionIds: lefts.map((c) => c.id),
      });
    }
  }
  return phases.length > 0 ? phases : generateSmartPhases(net, nodeId, connections);
}

/**
 * Synchronizes cycleOffset values along connected signalized intersections starting at `startNodeId`
 * so a platoon traveling at `targetSpeedKmh` hits coordinated green lights (Green Wave).
 */
export function computeGreenWaveOffsets(
  net: ShirazNetwork,
  startNodeId: string,
  targetSpeedKmh = 50
): number {
  const startNode = net.nodes[startNodeId];
  if (!startNode || !isNodeSignalized(startNode)) return 0;
  const startCfg = ensureNodeSignalConfig(net, startNodeId, false);
  const baseCycle = getTotalCycleDuration(startCfg);
  const baseOffset = startCfg.cycleOffset ?? 0;
  const speedMs = Math.max(5.5, targetSpeedKmh / 3.6);

  const visited = new Set<string>([startNodeId]);
  const queue: Array<{ id: string; offset: number }> = [{ id: startNodeId, offset: baseOffset }];
  let updated = 0;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const cNode = net.nodes[cur.id];
    if (!cNode) continue;
    for (const e of getIncidentEdges(net, cur.id)) {
      const nxtId = e.fromNodeId === cur.id ? e.toNodeId : e.fromNodeId;
      if (visited.has(nxtId)) continue;
      const nxtNode = net.nodes[nxtId];
      if (!nxtNode) continue;
      const dist = Math.hypot(nxtNode.x - cNode.x, nxtNode.y - cNode.y);
      const nextOffset = (cur.offset + dist / speedMs) % baseCycle;
      visited.add(nxtId);
      if (isNodeSignalized(nxtNode)) {
        const cfg = ensureNodeSignalConfig(net, nxtId, false);
        const nxtCycle = getTotalCycleDuration(cfg);
        cfg.cycleOffset = Number((nextOffset % nxtCycle).toFixed(1));
        updated++;
      }
      if (dist < 600) queue.push({ id: nxtId, offset: nextOffset });
    }
  }
  return updated;
}

/** Auto-configure controls & connections across entire network cleanly */
export function refreshNetworkConnections(net: ShirazNetwork, preserveExisting = true): void {
  invalidateAdjacencyCache(net);
  for (const node of Object.values(net.nodes)) {
    const incident = getIncidentEdges(net, node.id);
    if (incident.length <= 1) {
      if (node.kind !== 'portal') node.kind = 'end';
      node.control = 'none';
      continue;
    }
    if (isNodeSignalized(node)) {
      ensureNodeSignalConfig(net, node.id, !preserveExisting);
    } else if (node.control === 'roundabout' || node.kind === 'roundabout') {
      node.kind = 'roundabout';
      node.control = 'roundabout';
      node.roundaboutRadius = node.roundaboutRadius ?? 26;
      node.roundaboutLanes = node.roundaboutLanes ?? 2;
      ensureNodeSignalConfig(net, node.id, !preserveExisting);
    } else if (incident.length >= 3) {
      ensureNodeSignalConfig(net, node.id, !preserveExisting);
    }
  }
}
