import {
  DEFAULT_VEHICLE_MIX,
  defaultLayerIdForRoadClass,
  type RoadEdge,
  type RoadNode,
  type ShirazNetwork,
} from './types';
import {
  getEdgeCurve,
  getEdgeOutwardTangent,
  getEdgeTotalWidth,
  getIncidentEdges,
  closestPointOnEdge,
  invalidateAdjacencyCache,
  normVec,
  quadPoint,
  quadTangent,
  rightNormal,
  splitEdgeAt,
} from './geometry';
import {
  DEFAULT_BYPASS_SPEC,
  SERVICE_ROAD_PRESETS,
  type BypassSpec,
  type EngineeringDimension,
  type EngineeringGroup,
  type EngineeringSeparatorPoly,
  type Point2D,
  type ServiceAccessKind,
  type ServiceAccessOpeningMode,
  type ServiceAccessSpec,
  type ServiceRoadSpec,
  type UTurnDirection,
  type UTurnKind,
} from './types';
import { ensureNodeSignalConfig } from './signals';

let idSeq = 1;
function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(idSeq++).toString(36)}`;
}

/**
 * Convert any intersection into a crisp Trafficity-style Roundabout (میدان)
 */
export function convertNodeToRoundabout(
  net: ShirazNetwork,
  nodeId: string,
  radius = 26,
  lanes = 2
): { ok: boolean; message: string; cost: number } {
  const node = net.nodes[nodeId];
  if (!node) return { ok: false, message: 'گره پیدا نشد', cost: 0 };
  const incident = getIncidentEdges(net, nodeId);
  if (incident.length < 3) {
    return { ok: false, message: 'برای تبدیل به میدان حداقل ۳ شاخه معبر لازم است', cost: 0 };
  }
  node.kind = 'roundabout';
  node.control = 'roundabout';
  node.roundaboutRadius = radius;
  node.roundaboutLanes = lanes;
  ensureNodeSignalConfig(net, nodeId, true);
  const cost = Math.round(450 + radius * 18 + lanes * 180);
  net.budgetSpent += cost;
  return { ok: true, message: 'گره به میدان مدرن با اولویت گردش تبدیل شد', cost };
}

/**
 * Build a Diamond Interchange (روگذر الماسی با پل روگذر و ۴ رمپ دسترسی)
 */
export function buildDiamondInterchange(
  net: ShirazNetwork,
  nodeId: string
): { ok: boolean; message: string; cost: number } {
  const node = net.nodes[nodeId];
  if (!node) return { ok: false, message: 'گره پیدا نشد', cost: 0 };
  const incident = getIncidentEdges(net, nodeId).filter((e) => e.elevation === 0);
  if (incident.length < 3) {
    return { ok: false, message: 'برای ساخت روگذر الماسی حداقل ۳ شاخه هم‌سطح لازم است', cost: 0 };
  }

  const scored = incident.map((e) => ({
    edge: e,
    out: getEdgeOutwardTangent(e, nodeId, net.nodes),
    lanes: e.lanesForward + e.lanesBackward,
  }));

  let bestPair: [typeof scored[0], typeof scored[0]] | null = null;
  let bestScore = -1;
  for (let i = 0; i < scored.length; i++) {
    for (let j = i + 1; j < scored.length; j++) {
      const dot = scored[i].out.x * scored[j].out.x + scored[i].out.y * scored[j].out.y;
      if (dot > -0.45) continue;
      const score = (scored[i].lanes + scored[j].lanes) * (-dot);
      if (score > bestScore) {
        bestScore = score;
        bestPair = [scored[i], scored[j]];
      }
    }
  }
  if (!bestPair) {
    return { ok: false, message: 'دو شاخه هم‌امتداد برای عبور روگذر یافت نشد', cost: 0 };
  }

  const [mainA, mainB] = bestPair;
  const crossLegs = scored.filter((s) => s.edge.id !== mainA.edge.id && s.edge.id !== mainB.edge.id);

  const rampDistMain = 160;
  const rampDistCross = 105;

  function ensureSplitNode(item: typeof scored[0], distMeters: number): RoadNode | null {
    const e = item.edge;
    const otherId = e.fromNodeId === nodeId ? e.toNodeId : e.fromNodeId;
    const other = net.nodes[otherId];
    if (!other) return null;
    const totalLen = Math.hypot(other.x - node.x, other.y - node.y);
    if (totalLen < distMeters * 1.15) return other;
    const splitId = uid('n_dm');
    const splitNode: RoadNode = {
      id: splitId,
      x: node.x + item.out.x * distMeters,
      y: node.y + item.out.y * distMeters,
      elevation: 0,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[splitId] = splitNode;
    if (e.fromNodeId === nodeId) e.fromNodeId = splitId;
    else e.toNodeId = splitId;
    e.cx = (splitNode.x + other.x) / 2;
    e.cy = (splitNode.y + other.y) / 2;
    return splitNode;
  }

  const mNodeA = ensureSplitNode(mainA, rampDistMain);
  const mNodeB = ensureSplitNode(mainB, rampDistMain);
  if (!mNodeA || !mNodeB) {
    return { ok: false, message: 'خطا در تقسیم شاخه‌های اصلی', cost: 0 };
  }

  const overpassId = uid('e_ovp');
  net.edges[overpassId] = {
    id: overpassId,
    fromNodeId: mNodeA.id,
    toNodeId: mNodeB.id,
    cx: node.x,
    cy: node.y,
    lanesForward: Math.max(2, Math.min(3, mainA.edge.lanesForward)),
    lanesBackward: Math.max(2, Math.min(3, mainA.edge.lanesBackward)),
    laneWidth: 3.5,
    speedLimit: 90,
    elevation: 1,
    roadClass: 'expressway',
    name: `${mainA.edge.name ?? 'شریان اصلی'} (روگذر)`,
    median: true,
    medianStyle: 'concrete',
    noUTurn: true,
    busOnlyLane: false,
    spawnRateForward: 0,
    spawnRateBackward: 0,
    vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    layerId: defaultLayerIdForRoadClass('expressway'),
  };

  const crossNodes: RoadNode[] = [];
  for (const c of crossLegs) {
    const cn = ensureSplitNode(c, rampDistCross);
    if (cn) {
      const groundLink: RoadEdge = {
        id: uid('e_xlink'),
        fromNodeId: cn.id,
        toNodeId: node.id,
        cx: (cn.x + node.x) / 2,
        cy: (cn.y + node.y) / 2,
        lanesForward: Math.max(1, c.edge.lanesForward),
        lanesBackward: Math.max(1, c.edge.lanesBackward),
        laneWidth: 3.0,
        speedLimit: 50,
        elevation: 0,
        roadClass: 'collector',
        name: c.edge.name,
        median: false,
        medianStyle: 'none',
        noUTurn: false,
        busOnlyLane: false,
        spawnRateForward: 0,
        spawnRateBackward: 0,
        vehicleMix: { ...DEFAULT_VEHICLE_MIX },
        layerId: defaultLayerIdForRoadClass('collector'),
      };
      net.edges[groundLink.id] = groundLink;
      cn.control = 'yield';
      crossNodes.push(cn);
    }
  }

  for (const mN of [mNodeA, mNodeB]) {
    for (const cN of crossNodes) {
      const midX = (mN.x + cN.x) / 2;
      const midY = (mN.y + cN.y) / 2;
      const dirToCenter = normVec(node.x - midX, node.y - midY);
      const rampId = uid('e_ramp');
      net.edges[rampId] = {
        id: rampId,
        fromNodeId: mN.id,
        toNodeId: cN.id,
        cx: midX - dirToCenter.x * 22,
        cy: midY - dirToCenter.y * 22,
        lanesForward: 1,
        lanesBackward: 1,
        laneWidth: 3.5,
        speedLimit: 45,
        elevation: 0,
        roadClass: 'ramp_off',
        name: 'رمپ روگذر الماسی',
        median: false,
        medianStyle: 'none',
        noUTurn: true,
        busOnlyLane: false,
        spawnRateForward: 0,
        spawnRateBackward: 0,
        vehicleMix: { ...DEFAULT_VEHICLE_MIX },
        layerId: defaultLayerIdForRoadClass('ramp_off'),
      };
    }
    mN.control = 'none';
    ensureNodeSignalConfig(net, mN.id, true);
  }

  node.kind = 'junction';
  node.control = crossNodes.length >= 2 ? 'none' : 'yield';
  node.label = node.label ? `${node.label} (روگذر)` : 'روگذر الماسی';
  for (const cn of crossNodes) ensureNodeSignalConfig(net, cn.id, true);

  const cost = 3200;
  net.budgetSpent += cost;
  return { ok: true, message: 'تقاطع به روگذر الماسی دوطبقه با ۴ رمپ دسترسی تبدیل شد!', cost };
}

/**
 * Build a multi-level Stack Interchange (تقاطع چهارسطحی)
 */
export function buildStackInterchange(
  net: ShirazNetwork,
  nodeId: string
): { ok: boolean; message: string; cost: number } {
  const node = net.nodes[nodeId];
  if (!node) return { ok: false, message: 'گره پیدا نشد', cost: 0 };
  const incident = getIncidentEdges(net, nodeId).filter((e) => e.elevation === 0);
  if (incident.length < 4) {
    return { ok: false, message: 'برای تقاطع چهارسطحی حداقل ۴ شاخه معبر لازم است', cost: 0 };
  }

  const legs = incident
    .map((e) => {
      const out = getEdgeOutwardTangent(e, nodeId, net.nodes);
      return { edge: e, out, ang: Math.atan2(out.y, out.x) };
    })
    .sort((a, b) => a.ang - b.ang)
    .slice(0, 4);

  const splitDist = 175;
  const anchorNodes: RoadNode[] = [];
  for (const leg of legs) {
    const e = leg.edge;
    const otherId = e.fromNodeId === nodeId ? e.toNodeId : e.fromNodeId;
    const other = net.nodes[otherId];
    if (!other) continue;
    const len = Math.hypot(other.x - node.x, other.y - node.y);
    if (len < splitDist * 1.1) {
      anchorNodes.push(other);
      continue;
    }
    const sn: RoadNode = {
      id: uid('n_st'),
      x: node.x + leg.out.x * splitDist,
      y: node.y + leg.out.y * splitDist,
      elevation: 0,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[sn.id] = sn;
    if (e.fromNodeId === nodeId) e.fromNodeId = sn.id;
    else e.toNodeId = sn.id;
    e.cx = (sn.x + other.x) / 2;
    e.cy = (sn.y + other.y) / 2;

    const glId = uid('e_stlink');
    net.edges[glId] = {
      id: glId,
      fromNodeId: sn.id,
      toNodeId: node.id,
      cx: (sn.x + node.x) / 2,
      cy: (sn.y + node.y) / 2,
      lanesForward: Math.max(2, e.lanesForward),
      lanesBackward: Math.max(2, e.lanesBackward),
      laneWidth: 3.25,
      speedLimit: 65,
      elevation: 0,
      roadClass: 'arterial',
      name: e.name,
      median: true,
      medianStyle: 'concrete',
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: { ...DEFAULT_VEHICLE_MIX },
      layerId: defaultLayerIdForRoadClass('arterial'),
    };
    anchorNodes.push(sn);
  }

  if (anchorNodes.length < 4) {
    return { ok: false, message: 'فضای کافی برای رمپ‌های تقاطع چهارسطحی وجود ندارد', cost: 0 };
  }

  for (let i = 0; i < 4; i++) {
    const a = anchorNodes[i];
    const b = anchorNodes[(i + 1) % 4];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const toCenter = normVec(node.x - mid.x, node.y - mid.y);
    const fId = uid('e_fly');
    net.edges[fId] = {
      id: fId,
      fromNodeId: a.id,
      toNodeId: b.id,
      cx: mid.x + toCenter.x * 78,
      cy: mid.y + toCenter.y * 78,
      lanesForward: 1,
      lanesBackward: 1,
      laneWidth: 3.5,
      speedLimit: 60,
      elevation: i % 2 === 0 ? 1 : 2,
      roadClass: 'ramp',
      name: 'پل هوایی چهارسطحی',
      median: false,
      medianStyle: 'none',
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: { ...DEFAULT_VEHICLE_MIX },
      layerId: defaultLayerIdForRoadClass('ramp'),
    };
  }

  node.kind = 'junction';
  node.control = 'none';
  node.label = node.label ? `${node.label} (چهارسطحی)` : 'تقاطع چهارسطحی';
  ensureNodeSignalConfig(net, node.id, true);
  for (const an of anchorNodes) ensureNodeSignalConfig(net, an.id, true);

  const cost = 6400;
  net.budgetSpent += cost;
  return { ok: true, message: 'تقاطع چهارسطحی بدون توقف با ۴ پل هوایی لایه‌بندی‌شده ساخته شد!', cost };
}

/**
 * Add a channelized right-turn slip lane (راست‌گرد جداشده)
 */
export function addSlipLane(
  net: ShirazNetwork,
  nodeId: string
): { ok: boolean; message: string; cost: number } {
  const node = net.nodes[nodeId];
  if (!node) return { ok: false, message: 'گره پیدا نشد', cost: 0 };
  const incident = getIncidentEdges(net, nodeId).filter((e) => e.elevation === 0);
  if (incident.length < 3) {
    return { ok: false, message: 'برای راست‌گرد حداقل ۳ شاخه معبر لازم است', cost: 0 };
  }

  const legs = incident
    .map((e) => {
      const out = getEdgeOutwardTangent(e, nodeId, net.nodes);
      return { edge: e, out, ang: Math.atan2(out.y, out.x) };
    })
    .sort((a, b) => a.ang - b.ang);

  const slipDist = 72;
  const splitPoints: RoadNode[] = [];
  for (const leg of legs.slice(0, 2)) {
    const e = leg.edge;
    const otherId = e.fromNodeId === nodeId ? e.toNodeId : e.fromNodeId;
    const other = net.nodes[otherId];
    if (!other) continue;
    if (Math.hypot(other.x - node.x, other.y - node.y) < slipDist * 1.4) continue;
    const sn: RoadNode = {
      id: uid('n_sl'),
      x: node.x + leg.out.x * slipDist,
      y: node.y + leg.out.y * slipDist,
      elevation: 0,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[sn.id] = sn;
    if (e.fromNodeId === nodeId) e.fromNodeId = sn.id;
    else e.toNodeId = sn.id;
    e.cx = (sn.x + other.x) / 2;
    e.cy = (sn.y + other.y) / 2;
    const scId = uid('e_slconn');
    net.edges[scId] = {
      ...e,
      id: scId,
      fromNodeId: sn.id,
      toNodeId: node.id,
      cx: (sn.x + node.x) / 2,
      cy: (sn.y + node.y) / 2,
      spawnRateForward: 0,
      spawnRateBackward: 0,
    };
    splitPoints.push(sn);
  }

  if (splitPoints.length < 2) {
    return { ok: false, message: 'طول شاخه‌ها برای افزودن راست‌گرد کوتاه است', cost: 0 };
  }

  const [a, b] = splitPoints;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const away = normVec(mid.x - node.x, mid.y - node.y);
  const sId = uid('e_slip');
  net.edges[sId] = {
    id: sId,
    fromNodeId: a.id,
    toNodeId: b.id,
    cx: mid.x + away.x * 20,
    cy: mid.y + away.y * 20,
    lanesForward: 1,
    lanesBackward: 0,
    laneWidth: 6.0,
    speedLimit: 45,
    elevation: 0,
    roadClass: 'ramp_off',
    name: 'راست‌گرد جداشده',
    median: false,
    medianStyle: 'none',
    noUTurn: true,
    busOnlyLane: false,
    spawnRateForward: 0,
    spawnRateBackward: 0,
    vehicleMix: { ...DEFAULT_VEHICLE_MIX },
  };
  ensureNodeSignalConfig(net, a.id, true);
  ensureNodeSignalConfig(net, b.id, true);
  const cost = 380;
  net.budgetSpent += cost;
  return { ok: true, message: 'رمپ راست‌گرد آزاد (Slip Lane) اضافه شد', cost };
}

/**
 * Add a MOVABLE U-turn opening or side loop directly onto an edge!
 * Users can click and DRAG it along the road in Select (V) mode to reposition it seamlessly.
 */
export function addUTurnLoop(
  net: ShirazNetwork,
  edgeId: string,
  t = 0.5,
  kind: UTurnKind = 'median_cut',
  opts?: {
    side?: 1 | -1;
    direction?: UTurnDirection;
    openingLength?: number;
    laneWidth?: number;
    loopRadius?: number;
  }
): { ok: boolean; message: string; cost: number; uturnId?: string } {
  const edge = net.edges[edgeId];
  if (!edge) return { ok: false, message: 'معبر انتخاب نشده است', cost: 0 };
  if (edge.lanesForward <= 0 || edge.lanesBackward <= 0) {
    return { ok: false, message: 'دوربرگردان فقط روی معابر دوطرفه امکان‌پذیر است', cost: 0 };
  }
  const utId = uid('ut');
  edge.noUTurn = false;
  if (!edge.uturns) edge.uturns = [];
  edge.uturns.push({
    id: utId,
    t: Math.max(0.03, Math.min(0.97, t)),
    kind,
    side: opts?.side ?? 1,
    direction: opts?.direction ?? 'both',
    openingLength: opts?.openingLength ?? 16,
    laneWidth: opts?.laneWidth ?? 4.5,
    loopRadius: opts?.loopRadius ?? 14,
    blocked: false,
    label: 'دوربرگردان',
  });
  const cost = kind === 'loop' || kind === 'jug_handle' ? 420 : kind === 'signalized_cut' ? 320 : 180;
  net.budgetSpent += cost;
  return {
    ok: true,
    message: 'دوربرگردان قابل جابه‌جایی اضافه شد — با ابزار انتخاب (V) روی آن بکشید و جابه‌جا کنید',
    cost,
    uturnId: utId,
  };
}

export interface SpineSample {
  s: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  mainWidth: number;
  edgeId: string;
  edgeT: number;
}

export interface CorridorSpine {
  startNodeId: string;
  endNodeId: string;
  chainEdges: Array<{ edge: RoadEdge; reversed: boolean; sStart: number; sEnd: number; length: number }>;
  samples: SpineSample[];
  totalLength: number;
  segmentCount: number;
  maxMainWidth: number;
  minMainWidth: number;
  avgMainWidth: number;
  seed: RoadEdge;
  hasBackwardLanes: boolean;
}

export interface PlannedEdgeSegment {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  speedLimit: number;
  length: number;
}

export interface PlannedAccessSegment extends PlannedEdgeSegment {
  spec: ServiceAccessSpec;
  mainAnchorWorld: Point2D;
  serviceAnchorWorld: Point2D;
  /** Exact multi-point cubic Hermite S-curve samples (smooth_curve) or straight gap points (barrier_cut) */
  curveSamples?: Point2D[];
  angleDeg: number;
  taperRatio: number;
  blocked: boolean;
}

export interface ServiceRoadSidePlan {
  side: 1 | -1;
  flowsForward: boolean;
  centerOffset: number;
  sOffStart: number;
  sSvcStart: number;
  sSvcEnd: number;
  sOnEnd: number;
  parallelLength: number;
  mainHalfAtMid: number;
  serviceWidth: number;
  offRamp: PlannedEdgeSegment | null;
  offRampAngleDeg: number;
  offRampTaperRatio: number;
  offRampAnchorWorld: Point2D;
  serviceSegments: PlannedEdgeSegment[];
  onRamp: PlannedEdgeSegment | null;
  onRampAngleDeg: number;
  onRampTaperRatio: number;
  onRampAnchorWorld: Point2D;
  accessPlans: PlannedAccessSegment[];
  separatorPolygon: EngineeringSeparatorPoly | null;
  /** Physical separator polygons split cleanly around every `barrier_cut` opening! */
  separatorPolygons: EngineeringSeparatorPoly[];
  dimensions: EngineeringDimension[];
}

export interface CrossedJunctionInfo {
  nodeId: string;
  s: number;
  x: number;
  y: number;
  name?: string;
}

export interface ServiceRoadPlan {
  valid: boolean;
  error?: string;
  warnings: string[];
  seedEdgeId: string;
  spec: ServiceRoadSpec;
  spine: CorridorSpine | null;
  serviceWidth: number;
  mainAvgWidth: number;
  mainMaxWidth: number;
  totalAddedWidth: number;
  totalRowWidth: number;
  parallelLength: number;
  sOffStart?: number;
  sOnEnd?: number;
  startWorld?: Point2D;
  endWorld?: Point2D;
  startLabel?: string;
  endLabel?: string;
  crossedJunctions: CrossedJunctionInfo[];
  estimatedCost: number;
  sides: ServiceRoadSidePlan[];
  dimensions: EngineeringDimension[];
}

export interface BypassPlan {
  valid: boolean;
  error?: string;
  warnings: string[];
  seedEdgeId: string;
  spec: BypassSpec;
  spine: CorridorSpine | null;
  bypassWidth: number;
  centerOffset: number;
  startLabel: string;
  endLabel: string;
  startWorld: Point2D;
  endWorld: Point2D;
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  length: number;
  estimatedCost: number;
  dimensions: EngineeringDimension[];
}

function approxQuadLen(p0: Point2D, p1: Point2D, p2: Point2D, steps = 20): number {
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const p = quadPoint(p0, p1, p2, i / steps);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

/**
 * Builds an exact arc-length parameterized corridor spine following the real Bezier geometry
 * of consecutive connected segments along the same street/corridor.
 */
export function traceCorridorSpine(
  net: ShirazNetwork,
  seedEdgeId: string,
  targetLen = 240,
  maxTotalLen = 850
): CorridorSpine | null {
  const seed = net.edges[seedEdgeId];
  if (!seed) return null;
  const seedCurve = getEdgeCurve(seed, net.nodes);
  if (!seedCurve) return null;

  const isSeedRampLike =
    seed.roadClass === 'ramp' ||
    seed.roadClass === 'ramp_off' ||
    seed.roadClass === 'ramp_on' ||
    seed.roadClass === 'service' ||
    seed.roadClass === 'bypass';

  const used = new Set<string>([seed.id]);
  let totalLength = seedCurve.length;

  const walk = (
    fromNodeId: string,
    incomingDir: Point2D
  ): { endNodeId: string; items: Array<{ edge: RoadEdge; traversedFrom: string }> } => {
    let curNode = fromNodeId;
    let curDir = normVec(incomingDir.x, incomingDir.y);
    const items: Array<{ edge: RoadEdge; traversedFrom: string }> = [];

    for (let step = 0; step < 12 && totalLength < targetLen; step++) {
      const inc = getIncidentEdges(net, curNode, seed.elevation);
      let best: { edge: RoadEdge; nextNode: string; dir: Point2D; len: number; score: number } | null = null;
      for (const cand of inc) {
        if (used.has(cand.id)) continue;
        if (cand.engineeringGroupId) continue;
        if (!isSeedRampLike && (cand.roadClass === 'ramp' || cand.roadClass === 'ramp_off' || cand.roadClass === 'ramp_on' || cand.roadClass === 'service' || cand.roadClass === 'bypass')) {
          continue;
        }
        const cCurve = getEdgeCurve(cand, net.nodes);
        if (!cCurve) continue;
        if (totalLength + cCurve.length > maxTotalLen && totalLength >= Math.min(90, targetLen * 0.5)) continue;
        const outTan = getEdgeOutwardTangent(cand, curNode, net.nodes);
        const dot = curDir.x * outTan.x + curDir.y * outTan.y;
        if (dot < 0.72) continue;
        const sameName = Boolean(seed.name && cand.name && seed.name === cand.name);
        const sameClass = cand.roadClass === seed.roadClass;
        const score = dot + (sameName ? 0.6 : 0) + (sameClass ? 0.25 : 0);
        const nextNode = cand.fromNodeId === curNode ? cand.toNodeId : cand.fromNodeId;
        if (!best || score > best.score) {
          best = { edge: cand, nextNode, dir: outTan, len: cCurve.length, score };
        }
      }
      if (!best) break;
      used.add(best.edge.id);
      totalLength += best.len;
      items.push({ edge: best.edge, traversedFrom: curNode });
      curNode = best.nextNode;
      curDir = best.dir;
    }
    return { endNodeId: curNode, items };
  };

  const tStart = quadTangent(seedCurve.p0, seedCurve.p1, seedCurve.p2, 0.05);
  const tEnd = quadTangent(seedCurve.p0, seedCurve.p1, seedCurve.p2, 0.95);
  const back = walk(seed.fromNodeId, { x: -tStart.x, y: -tStart.y });
  const fwd = walk(seed.toNodeId, tEnd);

  // Order edges strictly from startNodeId -> endNodeId
  const ordered: Array<{ edge: RoadEdge; reversed: boolean }> = [];
  for (let i = back.items.length - 1; i >= 0; i--) {
    const it = back.items[i];
    // walked backward from seed.fromNodeId; forward along corridor is opposite of traversedFrom
    const forwardStartNode = it.edge.fromNodeId === it.traversedFrom ? it.edge.toNodeId : it.edge.fromNodeId;
    ordered.push({ edge: it.edge, reversed: it.edge.fromNodeId !== forwardStartNode });
  }
  ordered.push({ edge: seed, reversed: false });
  for (const it of fwd.items) {
    ordered.push({ edge: it.edge, reversed: it.edge.fromNodeId !== it.traversedFrom });
  }

  const samples: SpineSample[] = [];
  const chainEdges: CorridorSpine['chainEdges'] = [];
  let accumS = 0;
  let maxW = 0;
  let minW = Infinity;
  let weightedWSum = 0;
  let hasBackwardLanes = false;

  for (const item of ordered) {
    const c = getEdgeCurve(item.edge, net.nodes);
    if (!c) continue;
    const w = getEdgeTotalWidth(item.edge);
    maxW = Math.max(maxW, w);
    minW = Math.min(minW, w);
    weightedWSum += w * c.length;
    if (item.edge.lanesBackward > 0) hasBackwardLanes = true;

    const sStart = accumS;
    const steps = Math.max(8, Math.min(48, Math.ceil(c.length / 8)));
    let segArc = 0;
    let prevP: Point2D | null = null;
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const edgeT = item.reversed ? 1 - frac : frac;
      const p = quadPoint(c.p0, c.p1, c.p2, edgeT);
      if (prevP) segArc += Math.hypot(p.x - prevP.x, p.y - prevP.y);
      prevP = p;
      if (i === 0 && samples.length > 0) continue;
      const rawTan = quadTangent(c.p0, c.p1, c.p2, edgeT);
      const tx = item.reversed ? -rawTan.x : rawTan.x;
      const ty = item.reversed ? -rawTan.y : rawTan.y;
      const n = rightNormal(tx, ty);
      // TRUE cumulative arc-length `s` (never uniform Bezier parameter t, which warps off-center OSM curves up to 8×!)
      const s = sStart + segArc;
      samples.push({ s, x: p.x, y: p.y, tx, ty, nx: n.x, ny: n.y, mainWidth: w, edgeId: item.edge.id, edgeT });
    }
    accumS += segArc;
    chainEdges.push({ edge: item.edge, reversed: item.reversed, sStart, sEnd: accumS, length: segArc });
  }

  if (samples.length < 2 || accumS < 1 || back.endNodeId === fwd.endNodeId) return null;

  return {
    startNodeId: back.endNodeId,
    endNodeId: fwd.endNodeId,
    chainEdges,
    samples,
    totalLength: accumS,
    segmentCount: chainEdges.length,
    maxMainWidth: maxW,
    minMainWidth: minW === Infinity ? maxW : minW,
    avgMainWidth: weightedWSum / Math.max(1, accumS),
    seed,
    hasBackwardLanes,
  };
}

export function sampleSpineAt(spine: CorridorSpine, sInput: number): SpineSample {
  const s = Math.max(0, Math.min(spine.totalLength, sInput));
  const arr = spine.samples;
  if (s <= 0) return arr[0];
  if (s >= spine.totalLength) return arr[arr.length - 1];
  let lo = 0;
  let hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const span = Math.max(1e-6, b.s - a.s);
  const u = (s - a.s) / span;
  const tan = normVec(a.tx + (b.tx - a.tx) * u, a.ty + (b.ty - a.ty) * u);
  const n = rightNormal(tan.x, tan.y);
  return {
    s,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    tx: tan.x,
    ty: tan.y,
    nx: n.x,
    ny: n.y,
    mainWidth: a.mainWidth + (b.mainWidth - a.mainWidth) * u,
    edgeId: u < 0.5 ? a.edgeId : b.edgeId,
    edgeT: a.edgeId === b.edgeId ? a.edgeT + (b.edgeT - a.edgeT) * u : u < 0.5 ? a.edgeT : b.edgeT,
  };
}

export function projectWorldPointOntoSpine(
  spine: CorridorSpine,
  pt: Point2D
): { s: number; dist: number; sample: SpineSample } {
  let bestIdx = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < spine.samples.length; i++) {
    const sp = spine.samples[i];
    const d2 = (sp.x - pt.x) ** 2 + (sp.y - pt.y) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  const candIndices = [bestIdx - 1, bestIdx].filter((k) => k >= 0 && k < spine.samples.length - 1);
  let bestS = spine.samples[bestIdx].s;
  let bestDist = Math.sqrt(bestD2);
  for (const k of candIndices) {
    const a = spine.samples[k];
    const b = spine.samples[k + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    if (len2 < 1e-6) continue;
    const u = Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / len2));
    const px = a.x + vx * u;
    const py = a.y + vy * u;
    const d = Math.hypot(pt.x - px, pt.y - py);
    if (d < bestDist) {
      bestDist = d;
      bestS = a.s + (b.s - a.s) * u;
    }
  }
  return { s: bestS, dist: bestDist, sample: sampleSpineAt(spine, bestS) };
}

function fmtM(v: number): string {
  return Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Computes exact parametric service-road geometry, physical separator islands, and CAD dimensions.
 * Pure function — safe to run at 60fps for live interactive previews!
 */
export function computeServiceRoadPlan(
  net: ShirazNetwork,
  seedEdgeId: string,
  rawSpec: ServiceRoadSpec
): ServiceRoadPlan {
  // Unrestricted designer bounds: only guard against negative / NaN / absurd overflow
  const spec: ServiceRoadSpec = {
    ...rawSpec,
    separatorWidth: Math.max(0, Math.min(500, Number.isFinite(rawSpec.separatorWidth) ? rawSpec.separatorWidth : 3.5)),
    serviceLanesFwd: Math.max(1, Math.min(10, Math.round(rawSpec.serviceLanesFwd || 1))),
    serviceLanesBwd: Math.max(0, Math.min(10, Math.round(rawSpec.serviceLanesBwd || 0))),
    serviceLaneWidth: Math.max(1.0, Math.min(15.0, Number.isFinite(rawSpec.serviceLaneWidth) ? rawSpec.serviceLaneWidth : 3.0)),
    serviceSpeedLimit: Math.max(5, Math.min(160, rawSpec.serviceSpeedLimit || 40)),
    offRampLanes: Math.max(1, Math.min(6, Math.round(rawSpec.offRampLanes || 1))),
    offRampWidth: Math.max(1.0, Math.min(40.0, Number.isFinite(rawSpec.offRampWidth) ? rawSpec.offRampWidth : 4.0)),
    offRampLength: Math.max(0, Math.min(2000, Number.isFinite(rawSpec.offRampLength) ? rawSpec.offRampLength : 35)),
    offRampSpeed: Math.max(5, Math.min(160, rawSpec.offRampSpeed || 45)),
    onRampLanes: Math.max(1, Math.min(6, Math.round(rawSpec.onRampLanes || 1))),
    onRampWidth: Math.max(1.0, Math.min(40.0, Number.isFinite(rawSpec.onRampWidth) ? rawSpec.onRampWidth : 4.0)),
    onRampLength: Math.max(0, Math.min(2000, Number.isFinite(rawSpec.onRampLength) ? rawSpec.onRampLength : 35)),
    onRampSpeed: Math.max(5, Math.min(160, rawSpec.onRampSpeed || 45)),
    startOffset: Math.max(0, Math.min(3000, Number.isFinite(rawSpec.startOffset) ? rawSpec.startOffset : 0)),
    endOffset: Math.max(0, Math.min(3000, Number.isFinite(rawSpec.endOffset) ? rawSpec.endOffset : 0)),
    targetLength: Math.max(10, Math.min(10000, Number.isFinite(rawSpec.targetLength) ? rawSpec.targetLength : 220)),
  };

  const serviceWidth = (spec.serviceLanesFwd + spec.serviceLanesBwd) * spec.serviceLaneWidth;
  const warnings: string[] = [];

  if (spec.separatorWidth < 1.5) {
    warnings.push(`فاصله جداکننده (${fmtM(spec.separatorWidth)}m) کمتر از توصیه استاندارد نشریه ۴۱۵ (۱.۵m) است.`);
  }
  if (spec.serviceLaneWidth < 2.75 || spec.serviceLaneWidth > 3.75) {
    warnings.push(`عرض لاین کندرو (${fmtM(spec.serviceLaneWidth)}m) خارج از بازه متداول آیین‌نامه (۲.۷۵–۳.۷۵m) است.`);
  }

  const hasExplicitStart = Boolean(rawSpec.startNodeId || rawSpec.startTargetEdgeId);
  const hasExplicitEnd = Boolean(rawSpec.endNodeId || rawSpec.endTargetEdgeId);
  const traceReach = hasExplicitStart || hasExplicitEnd ? Math.max(spec.targetLength, 1600) : spec.targetLength;
  const spine = traceCorridorSpine(net, seedEdgeId, traceReach, Math.max(traceReach + 600, 1800));
  if (!spine) {
    return {
      valid: false,
      error: 'معبر انتخاب‌شده برای ساخت کندرو یافت نشد یا بسته است.',
      warnings,
      seedEdgeId,
      spec,
      spine: null,
      serviceWidth,
      mainAvgWidth: 0,
      mainMaxWidth: 0,
      totalAddedWidth: spec.separatorWidth + serviceWidth,
      totalRowWidth: 0,
      parallelLength: 0,
      crossedJunctions: [],
      estimatedCost: 0,
      sides: [],
      dimensions: [],
    };
  }

  const sidesList: Array<1 | -1> = spec.side === 'both' ? [1, -1] : [spec.side];
  const hasCustomAccesses = Array.isArray(spec.accesses);

  // True lateral distance from main road outer curb to service road centerline!
  const effectiveLat = Math.max(0.5, spec.separatorWidth + serviceWidth * 0.5);
  const angleToLong = (deg: number) => {
    const clamped = Math.max(3, Math.min(85, deg));
    return Math.max(2, effectiveLat / Math.tan((clamped * Math.PI) / 180));
  };

  // Derive ramp lengths automatically from exact angleDeg when specified!
  const offLenFromAngle =
    rawSpec.offRampAngleDeg !== undefined && Number.isFinite(rawSpec.offRampAngleDeg)
      ? angleToLong(rawSpec.offRampAngleDeg)
      : spec.offRampLength;
  const onLenFromAngle =
    rawSpec.onRampAngleDeg !== undefined && Number.isFinite(rawSpec.onRampAngleDeg)
      ? angleToLong(rawSpec.onRampAngleDeg)
      : spec.onRampLength;
  spec.offRampLength = Math.round(offLenFromAngle * 10) / 10;
  spec.onRampLength = Math.round(onLenFromAngle * 10) / 10;

  // Resolve exact start/end station from map-picked anchors (or startOffset/endOffset)!
  const resolveAnchorStation = (
    nodeId?: string,
    targetEdgeId?: string,
    targetT?: number
  ): { s: number; label: string } | null => {
    if (nodeId && net.nodes[nodeId]) {
      const n = net.nodes[nodeId];
      const prj = projectWorldPointOntoSpine(spine, n);
      return { s: prj.s, label: `گره ${nodeId} (متر ${Math.round(prj.s)})` };
    }
    if (targetEdgeId && net.edges[targetEdgeId]) {
      const ed = net.edges[targetEdgeId];
      const c = getEdgeCurve(ed, net.nodes);
      if (c) {
        const t = Math.max(0, Math.min(1, targetT ?? 0.5));
        const wp = quadPoint(c.p0, c.p1, c.p2, t);
        const prj = projectWorldPointOntoSpine(spine, wp);
        return { s: prj.s, label: `${ed.name || targetEdgeId} (متر ${Math.round(prj.s)})` };
      }
    }
    return null;
  };

  const pickedStart = resolveAnchorStation(spec.startNodeId, spec.startTargetEdgeId, spec.startTargetT);
  const pickedEnd = resolveAnchorStation(spec.endNodeId, spec.endTargetEdgeId, spec.endTargetT);

  let sOffStart = pickedStart ? pickedStart.s : spec.startOffset;
  let sOnEnd = pickedEnd ? pickedEnd.s : spine.totalLength - spec.endOffset;
  let startLabel = pickedStart ? pickedStart.label : `ابتدای کریدور + ${Math.round(spec.startOffset)}m`;
  let endLabel = pickedEnd ? pickedEnd.label : `انتهای کریدور - ${Math.round(spec.endOffset)}m`;
  if (sOffStart > sOnEnd) {
    [sOffStart, sOnEnd] = [sOnEnd, sOffStart];
    [startLabel, endLabel] = [endLabel, startLabel];
  }
  sOffStart = Math.max(0, Math.min(spine.totalLength, sOffStart));
  sOnEnd = Math.max(sOffStart, Math.min(spine.totalLength, sOnEnd));

  const isAutoBarrier = !hasCustomAccesses && spec.separatorWidth <= 1.2;
  const offLenEff = hasCustomAccesses || isAutoBarrier ? 0 : spec.includeOffRamp ? spec.offRampLength : 0;
  const onLenEff = hasCustomAccesses || isAutoBarrier ? 0 : spec.includeOnRamp ? spec.onRampLength : 0;
  const minParallel = 5;
  const spanAvail = sOnEnd - sOffStart;
  const requiredMin = offLenEff + minParallel + onLenEff;

  if (spanAvail < requiredMin) {
    return {
      valid: false,
      error: `فاصله انتخاب‌شده (${Math.round(spanAvail)}m) کمتر از حداقل لازم برای رمپ‌ها (${Math.round(requiredMin)}m = ${Math.round(offLenEff)}+${minParallel}+${Math.round(onLenEff)}) است. زاویه ورود/خروج را تندتر یا طول کندرو را بیشتر کنید.`,
      warnings,
      seedEdgeId,
      spec,
      spine,
      serviceWidth,
      mainAvgWidth: spine.avgMainWidth,
      mainMaxWidth: spine.maxMainWidth,
      totalAddedWidth: (spec.separatorWidth + serviceWidth) * sidesList.length,
      totalRowWidth: spine.avgMainWidth + (spec.separatorWidth + serviceWidth) * sidesList.length,
      parallelLength: Math.max(0, spanAvail - offLenEff - onLenEff),
      sOffStart,
      sOnEnd,
      startLabel,
      endLabel,
      crossedJunctions: [],
      estimatedCost: 0,
      sides: [],
      dimensions: [],
    };
  }

  const mainHalfRef = spine.maxMainWidth * 0.5;
  const centerOffset = mainHalfRef + spec.separatorWidth + serviceWidth * 0.5;

  // Baseline parallel bounds (primary side; each side also computes its own exact bounds from `flowsForward`!)
  const primaryFlowsForward = sidesList[0] === 1 || !spine.hasBackwardLanes;
  const sSvcStart = sOffStart + (primaryFlowsForward ? offLenEff : onLenEff);
  const sSvcEnd = sOnEnd - (primaryFlowsForward ? onLenEff : offLenEff);
  const parallelLength = Math.max(0, sSvcEnd - sSvcStart);

  // Detect ANY cross-road intersections strictly inside the parallel service span!
  const chainEdgeSet = new Set(spine.chainEdges.map((ce) => ce.edge.id));
  const crossedJunctions: CrossedJunctionInfo[] = [];
  const seenNodeIds = new Set<string>();
  for (const ce of spine.chainEdges) {
    for (const nid of [ce.edge.fromNodeId, ce.edge.toNodeId]) {
      if (seenNodeIds.has(nid)) continue;
      seenNodeIds.add(nid);
      const node = net.nodes[nid];
      if (!node) continue;
      const inc = getIncidentEdges(net, nid);
      const crossEdges = inc.filter((ie) => !chainEdgeSet.has(ie.id));
      if (crossEdges.length === 0) continue;
      const prj = projectWorldPointOntoSpine(spine, node);
      if (prj.s > sSvcStart + 4 && prj.s < sSvcEnd - 4) {
        const crossName = crossEdges.find((x) => x.name)?.name;
        crossedJunctions.push({
          nodeId: nid,
          s: prj.s,
          x: node.x,
          y: node.y,
          name: crossName || `تقاطع ${nid}`,
        });
      }
    }
  }
  crossedJunctions.sort((a, b) => a.s - b.s);
  if (crossedJunctions.length > 0) {
    const names = crossedJunctions.slice(0, 2).map((j) => j.name).join('، ');
    warnings.push(
      `کندرو از ${crossedJunctions.length} تقاطع (${names}) عبور می‌کند! با دکمه «انتخاب شروع/پایان از نقشه» محدوده را قبل یا بعد از تقاطع بگذارید.`
    );
  }

  // Pick clean station for main/gap/service width dimensions FURTHEST from any crossed junction!
  const pickClearStation = (preferredFrac: number, avoidRadius = 22): number => {
    const baseS = sSvcStart + parallelLength * preferredFrac;
    if (crossedJunctions.length === 0) return baseS;
    const minDistToJ = (s: number) =>
      Math.min(...crossedJunctions.map((j) => Math.abs(j.s - s)));
    if (minDistToJ(baseS) >= avoidRadius) return baseS;
    let bestS = baseS;
    let bestD = minDistToJ(baseS);
    for (let k = 1; k <= 24; k++) {
      const s = sSvcStart + (k / 25) * parallelLength;
      const d = minDistToJ(s);
      if (d > bestD) {
        bestD = d;
        bestS = s;
      }
    }
    return bestS;
  };

  const sides: ServiceRoadSidePlan[] = [];
  const allDims: EngineeringDimension[] = [];
  let totalRampLen = 0;

  // Main carriageway width dimension (away from intersections!)
  const sMainDim = pickClearStation(0.5);
  const mSample = sampleSpineAt(spine, sMainDim);
  allDims.push({
    id: `dim_main_${seedEdgeId}`,
    p1: { x: mSample.x - mSample.nx * mainHalfRef, y: mSample.y - mSample.ny * mainHalfRef },
    p2: { x: mSample.x + mSample.nx * mainHalfRef, y: mSample.y + mSample.ny * mainHalfRef },
    label: `اصلی ${fmtM(spine.maxMainWidth)} m`,
    color: '#334155',
    kind: 'width',
  });

  for (const side of sidesList) {
    // Respect Iranian right-hand driving on two-way main roads!
    const flowsForward = side === 1 || !spine.hasBackwardLanes;
    // Exact per-side parallel span matching traffic direction so off-ramp & on-ramp connect with 0.00m gap!
    let sSvcStartSide = sOffStart + (flowsForward ? offLenEff : onLenEff);
    let sSvcEndSide = sOnEnd - (flowsForward ? onLenEff : offLenEff);
    const sideCustomAccesses = hasCustomAccesses ? (spec.accesses ?? []).filter((a) => a.side === side) : [];

    // When custom accesses include an end-attached smooth exit/entry ramp, trim ANY dead parallel
    // service-road stub running past the ramp's service-road junction toward the main-road anchor!
    if (sideCustomAccesses.length > 0) {
      const enabledCustom = sideCustomAccesses.filter((a) => a.enabled && a.kind !== 'blocked');
      const resolveEffMode = (a: ServiceAccessSpec): ServiceAccessOpeningMode =>
        a.openingMode ?? (spec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve');

      // Low-station end (`sOffStart`): exit/entry ramp spanning into `sSvcStartSide`
      const lowRampCandidates = enabledCustom.filter((a) => {
        if (resolveEffMode(a) === 'barrier_cut' || a.kind === 'both') return false;
        const mCl = Math.max(0, Math.min(spine.totalLength, a.mainStation));
        const svCl = Math.max(sOffStart, Math.min(sOnEnd, a.serviceStation));
        return Math.min(mCl, svCl) <= sOffStart + 8 && svCl > sSvcStartSide + 0.5;
      });
      if (lowRampCandidates.length > 0) {
        const bestLow = lowRampCandidates.sort((a, b) => a.serviceStation - b.serviceStation)[0];
        const cutSv = Math.max(sOffStart, Math.min(sOnEnd, bestLow.serviceStation));
        const otherOccupiesStub = enabledCustom.some((a) => {
          if (a.id === bestLow.id) return false;
          const isCut = resolveEffMode(a) === 'barrier_cut';
          const loPt = isCut ? a.mainStation - a.width * 0.5 : Math.min(a.mainStation, a.serviceStation);
          return loPt < cutSv - 0.5;
        });
        if (!otherOccupiesStub && sSvcEndSide - cutSv >= 5) {
          sSvcStartSide = cutSv;
        }
      }

      // High-station end (`sOnEnd`): exit/entry ramp spanning out of `sSvcEndSide`
      const highRampCandidates = enabledCustom.filter((a) => {
        if (resolveEffMode(a) === 'barrier_cut' || a.kind === 'both') return false;
        const mCl = Math.max(0, Math.min(spine.totalLength, a.mainStation));
        const svCl = Math.max(sOffStart, Math.min(sOnEnd, a.serviceStation));
        return Math.max(mCl, svCl) >= sOnEnd - 8 && svCl < sSvcEndSide - 0.5;
      });
      if (highRampCandidates.length > 0) {
        const bestHigh = highRampCandidates.sort((a, b) => b.serviceStation - a.serviceStation)[0];
        const cutSv = Math.max(sOffStart, Math.min(sOnEnd, bestHigh.serviceStation));
        const otherOccupiesStub = enabledCustom.some((a) => {
          if (a.id === bestHigh.id) return false;
          const isCut = resolveEffMode(a) === 'barrier_cut';
          const hiPt = isCut ? a.mainStation + a.width * 0.5 : Math.max(a.mainStation, a.serviceStation);
          return hiPt > cutSv + 0.5;
        });
        if (!otherOccupiesStub && cutSv - sSvcStartSide >= 5) {
          sSvcEndSide = cutSv;
        }
      }
    }

    const parallelLengthSide = Math.max(0, sSvcEndSide - sSvcStartSide);

    const offsetAt = (s: number, lat: number): Point2D => {
      const sp = sampleSpineAt(spine, s);
      return { x: sp.x + sp.nx * side * lat, y: sp.y + sp.ny * side * lat };
    };

    // Build curved service road segments keeping lateral error <= ~0.5m along curves!
    const segSpan = Math.max(1, sSvcEndSide - sSvcStartSide);
    let maxDev = 0;
    {
      const a0 = offsetAt(sSvcStartSide, centerOffset);
      const a2 = offsetAt(sSvcEndSide, centerOffset);
      const aM = offsetAt(sSvcStartSide + segSpan * 0.5, centerOffset);
      const a1 = { x: 2 * aM.x - 0.5 * (a0.x + a2.x), y: 2 * aM.y - 0.5 * (a0.y + a2.y) };
      for (const f of [0.18, 0.35, 0.65, 0.82]) {
        const expected = offsetAt(sSvcStartSide + segSpan * f, centerOffset);
        const actual = quadPoint(a0, a1, a2, f);
        maxDev = Math.max(maxDev, Math.hypot(expected.x - actual.x, expected.y - actual.y));
      }
    }
    const segCount = maxDev > 0.6 ? Math.min(6, Math.max(2, Math.ceil(maxDev / 0.55))) : 1;
    const serviceSegments: PlannedEdgeSegment[] = [];
    for (let i = 0; i < segCount; i++) {
      const sa = flowsForward
        ? sSvcStartSide + (i / segCount) * segSpan
        : sSvcEndSide - (i / segCount) * segSpan;
      const sb = flowsForward
        ? sSvcStartSide + ((i + 1) / segCount) * segSpan
        : sSvcEndSide - ((i + 1) / segCount) * segSpan;
      const sm = (sa + sb) * 0.5;
      const p0 = offsetAt(sa, centerOffset);
      const p2 = offsetAt(sb, centerOffset);
      const pM = offsetAt(sm, centerOffset);
      const p1 = { x: 2 * pM.x - 0.5 * (p0.x + p2.x), y: 2 * pM.y - 0.5 * (p0.y + p2.y) };
      serviceSegments.push({
        p0,
        p1,
        p2,
        lanesForward: spec.serviceLanesFwd,
        lanesBackward: spec.serviceLanesBwd,
        laneWidth: spec.serviceLaneWidth,
        speedLimit: spec.serviceSpeedLimit,
        length: approxQuadLen(p0, p1, p2, 16),
      });
    }

    // Access ramps / openings (either explicit spec.accesses[] OR legacy offRamp/onRamp toggles!)
    const dims: EngineeringDimension[] = [];
    const accessPlans: PlannedAccessSegment[] = [];
    const barrierCuts: Array<[number, number]> = [];
    const accessTierEnds: number[] = [];

    let offRamp: PlannedEdgeSegment | null = null;
    let offRampAngleDeg = 0;
    let offRampTaperRatio = 0;
    const offAnchorS = flowsForward ? sOffStart : sOnEnd;
    const offTargetS = flowsForward ? sSvcStartSide : sSvcEndSide;
    const offAnchorSp = sampleSpineAt(spine, offAnchorS);

    let onRamp: PlannedEdgeSegment | null = null;
    let onRampAngleDeg = 0;
    let onRampTaperRatio = 0;
    const onOriginS = flowsForward ? sSvcEndSide : sSvcStartSide;
    const onAnchorS = flowsForward ? sOnEnd : sOffStart;
    const onAnchorSp = sampleSpineAt(spine, onAnchorS);

    // Build cubic Hermite S-curve with exact parallel unit tangents at both ends (zero kink / zero fishhook!)
    const buildCubicHermite = (
      p0: Point2D,
      t0: Point2D,
      p3: Point2D,
      t3: Point2D,
      handleLen: number,
      steps = 16
    ): { pts: Point2D[]; midCtrl: Point2D; len: number } => {
      const pts: Point2D[] = [];
      let len = 0;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const u2 = u * u;
        const u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1;
        const h10 = u3 - 2 * u2 + u;
        const h01 = -2 * u3 + 3 * u2;
        const h11 = u3 - u2;
        const pt = {
          x: h00 * p0.x + h10 * t0.x * handleLen + h01 * p3.x + h11 * t3.x * handleLen,
          y: h00 * p0.y + h10 * t0.y * handleLen + h01 * p3.y + h11 * t3.y * handleLen,
        };
        if (i > 0) len += Math.hypot(pt.x - pts[i - 1].x, pt.y - pts[i - 1].y);
        pts.push(pt);
      }
      const midCtrl = pts[Math.floor(pts.length * 0.5)];
      return { pts, midCtrl, len };
    };

    const buildOneAccess = (acc: ServiceAccessSpec): PlannedAccessSegment => {
      const effectiveMode: ServiceAccessOpeningMode =
        acc.openingMode ?? (spec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve');
      const blocked = !acc.enabled || acc.kind === 'blocked';
      const widthEff = Math.max(1.0, acc.width);

      // Allow main-road anchor across the FULL corridor `[0, spine.totalLength]` so users can start an
      // exit ramp upstream of the service road start OR merge an entry ramp downstream of the service road end!
      const mLo = hasCustomAccesses ? 0 : sOffStart;
      const mHi = hasCustomAccesses ? spine.totalLength : sOnEnd;
      const svLo = sOffStart;
      const svHi = sOnEnd;
      let mS = Math.max(mLo, Math.min(mHi, acc.mainStation));
      let svS = Math.max(svLo, Math.min(svHi, acc.serviceStation));

      const isBarrierCut = effectiveMode === 'barrier_cut';
      if (isBarrierCut) {
        // Pure barrier/boulevard removal: NO curved ramp, exact straight opening centered inside service span!
        const halfCut = Math.min(widthEff * 0.5, Math.max(0.5, (sSvcEndSide - sSvcStartSide) * 0.48));
        mS = Math.max(sSvcStartSide + halfCut, Math.min(sSvcEndSide - halfCut, mS));
        svS = mS;
        if (!blocked) barrierCuts.push([mS - widthEff * 0.5, mS + widthEff * 0.5]);
      } else if (!hasCustomAccesses) {
        // Legacy auto off/on ramp: endpoints are ALREADY exact (`offAnchorS -> offTargetS` and `onOriginS -> onAnchorS`)!
        // Never re-offset them by dirHint so changing angleDeg/lengthM ALWAYS keeps 0.00m connection gap!
      } else if (acc.lengthM === undefined && acc.angleDeg === undefined) {
        // Explicit user-placed anchors (`mainStation` & `serviceStation`): preserve BOTH exact endpoints!
      } else {
        // Smooth S-curve ramp: honor explicit `lengthM` first, else `angleDeg`, else current span
        const dirHint =
          acc.kind === 'entry'
            ? (mS !== svS ? (mS > svS ? 1 : -1) : (flowsForward ? 1 : -1))
            : (svS !== mS ? (svS > mS ? 1 : -1) : (flowsForward ? 1 : -1));
        const maxSpan = Math.max(4, mHi - mLo);
        const desiredLong =
          acc.lengthM !== undefined && Number.isFinite(acc.lengthM) && acc.lengthM >= 0
            ? Math.max(4, Math.min(maxSpan, acc.lengthM))
            : acc.angleDeg !== undefined && Number.isFinite(acc.angleDeg) && acc.angleDeg > 0
            ? Math.max(4, Math.min(maxSpan, angleToLong(acc.angleDeg)))
            : Math.max(4, Math.abs(svS - mS));
        if (acc.kind === 'exit') {
          if (svS - dirHint * desiredLong > mHi) svS = Math.max(svLo, Math.min(svHi, mHi + dirHint * desiredLong));
          if (svS - dirHint * desiredLong < mLo) svS = Math.max(svLo, Math.min(svHi, mLo + dirHint * desiredLong));
          mS = Math.max(mLo, Math.min(mHi, svS - dirHint * desiredLong));
        } else if (acc.kind === 'entry') {
          if (svS + dirHint * desiredLong > mHi) svS = Math.max(svLo, Math.min(svHi, mHi - dirHint * desiredLong));
          if (svS + dirHint * desiredLong < mLo) svS = Math.max(svLo, Math.min(svHi, mLo - dirHint * desiredLong));
          mS = Math.max(mLo, Math.min(mHi, svS + dirHint * desiredLong));
        } else {
          const mid = Math.max(mLo + desiredLong * 0.5, Math.min(mHi - desiredLong * 0.5, (mS + svS) * 0.5));
          mS = Math.max(mLo, Math.min(mHi, mid - desiredLong * 0.5));
          svS = Math.max(svLo, Math.min(svHi, mid + desiredLong * 0.5));
        }
      }

      const mSp = sampleSpineAt(spine, mS);
      const svSp = sampleSpineAt(spine, svS);
      const mainCenterPt = { x: mSp.x, y: mSp.y };
      const mainCurbPt = offsetAt(mS, mainHalfRef * 0.96);
      const svPt = offsetAt(svS, centerOffset);
      const longLen = Math.abs(svS - mS);

      const isExitLike = acc.kind === 'exit' || acc.kind === 'both' || acc.kind === 'blocked';
      const p0 = isExitLike ? mainCurbPt : svPt;
      const p2 = isExitLike ? svPt : mainCurbPt;
      // Forward tangent direction along the ramp ALWAYS points strictly in the direction of traffic!
      const travelSign = isExitLike
        ? (svS !== mS ? (svS > mS ? 1 : -1) : (flowsForward ? 1 : -1))
        : (mS !== svS ? (mS > svS ? 1 : -1) : (flowsForward ? 1 : -1));

      let p1: Point2D;
      let curveSamples: Point2D[];
      let len: number;

      if (isBarrierCut || effectiveMode === 'straight_diagonal' || longLen < 2.0) {
        p1 = { x: (p0.x + p2.x) * 0.5, y: (p0.y + p2.y) * 0.5 };
        curveSamples = [p0, p2];
        len = Math.hypot(p2.x - p0.x, p2.y - p0.y);
      } else if (effectiveMode === 'parallel_taper') {
        // Long parallel deceleration/acceleration lane (~42%) hugging main edge, then smooth Hermite peel-off!
        const splitS = mS + (svS - mS) * 0.42;
        const pMid = offsetAt(splitS, mainHalfRef * 0.96);
        const sMid = sampleSpineAt(spine, splitS);
        const tParStart = isExitLike
          ? { x: sMid.tx * travelSign, y: sMid.ty * travelSign }
          : { x: svSp.tx * travelSign, y: svSp.ty * travelSign };
        const tParEnd = isExitLike
          ? { x: svSp.tx * travelSign, y: svSp.ty * travelSign }
          : { x: sMid.tx * travelSign, y: sMid.ty * travelSign };
        const segLen = Math.max(4, Math.abs(svS - splitS));
        const herm = buildCubicHermite(
          isExitLike ? pMid : p0,
          tParStart,
          isExitLike ? p2 : pMid,
          tParEnd,
          Math.min(segLen * 0.65, Math.max(effectiveLat * 1.25, segLen * 0.54)),
          14
        );
        if (isExitLike) {
          curveSamples = [p0, ...herm.pts];
          len = Math.hypot(pMid.x - p0.x, pMid.y - p0.y) + herm.len;
        } else {
          curveSamples = [...herm.pts, p2];
          len = herm.len + Math.hypot(p2.x - pMid.x, p2.y - pMid.y);
        }
        p1 = herm.midCtrl;
      } else {
        // Silky-smooth tangent-aligned cubic Hermite S-curve between main outer curb & service road centerline!
        const tStart = isExitLike
          ? { x: mSp.tx * travelSign, y: mSp.ty * travelSign }
          : { x: svSp.tx * travelSign, y: svSp.ty * travelSign };
        const tEnd = isExitLike
          ? { x: svSp.tx * travelSign, y: svSp.ty * travelSign }
          : { x: mSp.tx * travelSign, y: mSp.ty * travelSign };
        const handle = Math.min(longLen * 0.64, Math.max(effectiveLat * 1.45, longLen * 0.54));
        const herm = buildCubicHermite(p0, tStart, p2, tEnd, handle, 18);
        curveSamples = herm.pts;
        p1 = herm.midCtrl;
        len = herm.len;
      }

      const lanesPerDir = Math.max(1, Math.round(acc.lanes));
      const fwdLanes = lanesPerDir;
      const bwdLanes = acc.kind === 'both' ? lanesPerDir : 0;
      const laneW = widthEff / Math.max(1, fwdLanes + bwdLanes);

      const angleDeg = isBarrierCut ? 0 : (Math.atan2(effectiveLat, Math.max(0.5, longLen)) * 180) / Math.PI;
      const taperRatio = isBarrierCut ? 0 : longLen / Math.max(0.5, effectiveLat);
      totalRampLen += isBarrierCut ? widthEff : len;
      if (!blocked && !isBarrierCut && angleDeg > 25) {
        warnings.push(
          `زاویه دسترسی «${acc.label ?? acc.id}» (${angleDeg.toFixed(1)}°) تند است — برای استاندارد نشریه ۴۱۵ زاویه ۱۰° تا ۱۸° توصیه می‌شود.`
        );
      }

      // Single crisp non-overlapping CAD callout per access, auto-staggered into clean vertical tiers!
      const sSpanMin = Math.min(mS, svS) - (isBarrierCut ? widthEff * 0.5 : 0);
      const sSpanMax = Math.max(mS, svS) + (isBarrierCut ? widthEff * 0.5 : 0);
      let tier = 0;
      while (tier < accessTierEnds.length && accessTierEnds[tier] + 18 > sSpanMin) {
        tier++;
      }
      accessTierEnds[tier] = sSpanMax;
      const tierLat = mainHalfRef + spec.separatorWidth + serviceWidth + 20 + tier * 12;

      const kindColor = blocked ? '#dc2626' : acc.kind === 'exit' ? '#c2410c' : acc.kind === 'entry' ? '#0284c7' : '#7c3aed';
      const kindText = blocked ? 'مسدود' : acc.kind === 'exit' ? 'خروجی' : acc.kind === 'entry' ? 'ورودی' : 'دوطرفه';

      if (isBarrierCut) {
        dims.push({
          id: `dim_acc_l_${acc.id}`,
          p1: offsetAt(sSpanMin, tierLat),
          p2: offsetAt(sSpanMax, tierLat),
          label: `برش ${kindText} ${fmtM(widthEff)}m`,
          sublabel: 'بدون انحنا',
          color: kindColor,
          kind: acc.kind === 'entry' ? 'ramp_on' : 'ramp_off',
        });
      } else {
        const modeLbl =
          effectiveMode === 'straight_diagonal'
            ? 'مستقیم'
            : effectiveMode === 'parallel_taper'
            ? 'موازی'
            : 'منحنی';
        dims.push({
          id: `dim_acc_l_${acc.id}`,
          p1: offsetAt(sSpanMin, tierLat),
          p2: offsetAt(sSpanMax, tierLat),
          label: `${kindText} ${modeLbl} ${fmtM(widthEff)}m · L=${Math.round(longLen)}m`,
          sublabel: `${angleDeg.toFixed(0)}° · 1:${taperRatio.toFixed(1)}`,
          color: kindColor,
          kind: acc.kind === 'entry' ? 'ramp_on' : 'ramp_off',
        });
      }

      return {
        spec: {
          ...acc,
          openingMode: effectiveMode,
          mainStation: mS,
          serviceStation: svS,
          width: widthEff,
          lengthM: isBarrierCut ? widthEff : Math.round(longLen),
          angleDeg: Number(angleDeg.toFixed(1)),
        },
        p0,
        p1,
        p2,
        curveSamples,
        lanesForward: fwdLanes,
        lanesBackward: bwdLanes,
        laneWidth: laneW,
        speedLimit: Math.max(5, acc.speedLimit),
        length: len,
        mainAnchorWorld: mainCenterPt,
        serviceAnchorWorld: svPt,
        angleDeg,
        taperRatio,
        blocked,
      };
    };

    if (hasCustomAccesses) {
      const sideAccesses = (spec.accesses ?? []).filter((a) => a.side === side);
      for (const acc of sideAccesses) {
        const built = buildOneAccess(acc);
        accessPlans.push(built);
        if (acc.kind === 'exit' && !offRamp) {
          offRamp = built;
          offRampAngleDeg = built.angleDeg;
          offRampTaperRatio = built.taperRatio;
        }
        if (acc.kind === 'entry' && !onRamp) {
          onRamp = built;
          onRampAngleDeg = built.angleDeg;
          onRampTaperRatio = built.taperRatio;
        }
      }
    } else {
      if (spec.includeOffRamp) {
        const built = buildOneAccess({
          id: `auto_off_${side}`,
          kind: 'exit',
          side,
          openingMode: spec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve',
          mainStation: offAnchorS,
          serviceStation: offTargetS,
          width: spec.offRampWidth,
          lengthM: spec.offRampLength,
          lanes: spec.offRampLanes,
          speedLimit: spec.offRampSpeed,
          enabled: true,
          label: 'خروجی اصلی به کندرو',
        });
        accessPlans.push(built);
        offRamp = built;
        offRampAngleDeg = built.angleDeg;
        offRampTaperRatio = built.taperRatio;
      }
      if (spec.includeOnRamp) {
        const built = buildOneAccess({
          id: `auto_on_${side}`,
          kind: 'entry',
          side,
          openingMode: spec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve',
          mainStation: onAnchorS,
          serviceStation: onOriginS,
          width: spec.onRampWidth,
          lengthM: spec.onRampLength,
          lanes: spec.onRampLanes,
          speedLimit: spec.onRampSpeed,
          enabled: true,
          label: 'ورودی کندرو به اصلی',
        });
        accessPlans.push(built);
        onRamp = built;
        onRampAngleDeg = built.angleDeg;
        onRampTaperRatio = built.taperRatio;
      }
    }

    // Physical separator island polygon(s) — cleanly split around EVERY `barrier_cut` opening!
    const separatorPolygons: EngineeringSeparatorPoly[] = [];
    if (spec.separatorWidth >= 0.4) {
      barrierCuts.sort((a, b) => a[0] - b[0]);
      const mergedCuts: Array<[number, number]> = [];
      for (const [c0, c1] of barrierCuts) {
        const a = Math.max(sSvcStartSide, c0);
        const b = Math.min(sSvcEndSide, c1);
        if (b - a < 0.3) continue;
        if (mergedCuts.length && a <= mergedCuts[mergedCuts.length - 1][1] + 0.5) {
          mergedCuts[mergedCuts.length - 1][1] = Math.max(mergedCuts[mergedCuts.length - 1][1], b);
        } else {
          mergedCuts.push([a, b]);
        }
      }
      const sepIntervals: Array<[number, number]> = [];
      let cursor = sSvcStartSide;
      for (const [c0, c1] of mergedCuts) {
        if (c0 - cursor > 1.2) sepIntervals.push([cursor, c0]);
        cursor = Math.max(cursor, c1);
      }
      if (sSvcEndSide - cursor > 1.2) sepIntervals.push([cursor, sSvcEndSide]);

      for (const [i0, i1] of sepIntervals) {
        const ivSpan = i1 - i0;
        const noseR = ivSpan > 3 ? Math.min(spec.separatorWidth * 0.5, Math.min(2.2, ivSpan * 0.22)) : 0;
        const body0 = i0 + noseR;
        const body1 = i1 - noseR;
        const bodySpan = Math.max(0.5, body1 - body0);
        const polySteps = Math.max(4, Math.min(24, Math.ceil(bodySpan / 16)));
        const midLat = mainHalfRef + spec.separatorWidth * 0.5;
        const innerPts: Point2D[] = [];
        const outerPts: Point2D[] = [];
        for (let i = 0; i <= polySteps; i++) {
          const s = body0 + (i / polySteps) * bodySpan;
          innerPts.push(offsetAt(s, mainHalfRef));
          outerPts.push(offsetAt(s, mainHalfRef + spec.separatorWidth));
        }
        const pts: Point2D[] = [...innerPts];
        // Semicircular bullnose cap at `i1` (inner -> tip -> outer)
        if (noseR > 0.25) {
          for (let k = 1; k <= 4; k++) {
            const ang = (k / 5) * Math.PI;
            const s = body1 + Math.sin(ang) * noseR;
            const lat = midLat - Math.cos(ang) * (spec.separatorWidth * 0.5);
            pts.push(offsetAt(s, lat));
          }
        }
        pts.push(...outerPts.reverse());
        // Semicircular bullnose cap at `i0` (outer -> tip -> inner)
        if (noseR > 0.25) {
          for (let k = 1; k <= 4; k++) {
            const ang = (k / 5) * Math.PI;
            const s = body0 - Math.sin(ang) * noseR;
            const lat = midLat + Math.cos(ang) * (spec.separatorWidth * 0.5);
            pts.push(offsetAt(s, lat));
          }
        }
        separatorPolygons.push({
          points: pts,
          style: spec.separatorStyle,
          width: spec.separatorWidth,
          elevation: spine.seed.elevation,
        });
      }
    }
    const separatorPolygon: EngineeringSeparatorPoly | null = separatorPolygons[0] ?? null;

    // Place overall parallel length dimension cleanly ABOVE all access dimension tiers!
    const topDimLat = mainHalfRef + spec.separatorWidth + serviceWidth + 22 + Math.max(1, accessTierEnds.length) * 12;

    // Core corridor dimensions (staggered well away from crossed intersections & from each other!)
    const sGap = pickClearStation(0.28);
    const sSvcDim = pickClearStation(0.72);
    const sideLabel = sidesList.length > 1 ? (side === 1 ? 'راست' : 'چپ') : '';

    if (spec.separatorWidth > 0.05) {
      dims.push({
        id: `dim_gap_${side}`,
        p1: offsetAt(sGap, mainHalfRef),
        p2: offsetAt(sGap, mainHalfRef + spec.separatorWidth),
        label: `فاصله ${fmtM(spec.separatorWidth)} m`,
        sublabel: sideLabel.trim() || undefined,
        color: '#0f766e',
        kind: 'gap',
      });
    }

    dims.push({
      id: `dim_svc_w_${side}`,
      p1: offsetAt(sSvcDim, mainHalfRef + spec.separatorWidth),
      p2: offsetAt(sSvcDim, mainHalfRef + spec.separatorWidth + serviceWidth),
      label: `کندرو ${fmtM(serviceWidth)} m`,
      color: '#0369a1',
      kind: 'width',
    });

    // Parallel corridor chord normal so `طول موازی` dimension line stays strictly parallel to the service road!
    const spA = sampleSpineAt(spine, sSvcStartSide);
    const spB = sampleSpineAt(spine, sSvcEndSide);
    const chDx = spB.x - spA.x;
    const chDy = spB.y - spA.y;
    const chLen = Math.hypot(chDx, chDy) || 1;
    const chNormal = rightNormal(chDx / chLen, chDy / chLen);
    dims.push({
      id: `dim_svc_len_${side}`,
      p1: { x: spA.x + chNormal.x * side * topDimLat, y: spA.y + chNormal.y * side * topDimLat },
      p2: { x: spB.x + chNormal.x * side * topDimLat, y: spB.y + chNormal.y * side * topDimLat },
      label: `طول موازی ${Math.round(parallelLengthSide)} m`,
      color: '#1e293b',
      kind: 'length',
    });

    allDims.push(...dims);
    sides.push({
      side,
      flowsForward,
      centerOffset,
      sOffStart,
      sSvcStart: sSvcStartSide,
      sSvcEnd: sSvcEndSide,
      sOnEnd,
      parallelLength: parallelLengthSide,
      mainHalfAtMid: mainHalfRef,
      serviceWidth,
      offRamp,
      offRampAngleDeg,
      offRampTaperRatio,
      offRampAnchorWorld: { x: offAnchorSp.x, y: offAnchorSp.y },
      serviceSegments,
      onRamp,
      onRampAngleDeg,
      onRampTaperRatio,
      onRampAnchorWorld: { x: onAnchorSp.x, y: onAnchorSp.y },
      accessPlans,
      separatorPolygon,
      separatorPolygons,
      dimensions: dims,
    });
  }

  // Cost estimate from actual paved asphalt area (m²) + separator strip area
  const asphaltArea = parallelLength * serviceWidth * sides.length + totalRampLen * ((spec.offRampWidth + spec.onRampWidth) * 0.5);
  const sepArea = parallelLength * spec.separatorWidth * sides.length;
  const estimatedCost = Math.round(280 + asphaltArea * 0.42 + sepArea * 0.16);
  // Align `شروع کندرو` / `پایان کندرو` pins strictly with actual traffic direction of the primary side!
  const sW = sampleSpineAt(spine, primaryFlowsForward ? sOffStart : sOnEnd);
  const eW = sampleSpineAt(spine, primaryFlowsForward ? sOnEnd : sOffStart);

  return {
    valid: true,
    warnings: Array.from(new Set(warnings)),
    seedEdgeId,
    spec,
    spine,
    serviceWidth,
    mainAvgWidth: spine.avgMainWidth,
    mainMaxWidth: spine.maxMainWidth,
    totalAddedWidth: (spec.separatorWidth + serviceWidth) * sides.length,
    totalRowWidth: spine.maxMainWidth + (spec.separatorWidth + serviceWidth) * sides.length,
    parallelLength,
    sOffStart,
    sOnEnd,
    startWorld: { x: sW.x, y: sW.y },
    endWorld: { x: eW.x, y: eW.y },
    startLabel,
    endLabel,
    crossedJunctions,
    estimatedCost,
    sides,
    dimensions: allDims,
  };
}

/** Ensures a real node exists on the live main corridor chain at target world point (splitting edge cleanly if inside) */
function resolveMainAnchorNode(
  net: ShirazNetwork,
  liveMainEdgeIds: Set<string>,
  targetPt: Point2D,
  fallbackNodeId: string,
  ownedNodeIds: string[]
): string {
  // 1) Reuse existing endpoint node on the corridor if within 9 meters
  let bestNodeId: string | null = null;
  let bestNodeD = 9.0;
  for (const eid of liveMainEdgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    for (const nid of [e.fromNodeId, e.toNodeId]) {
      const n = net.nodes[nid];
      if (!n) continue;
      const d = Math.hypot(n.x - targetPt.x, n.y - targetPt.y);
      if (d < bestNodeD) {
        bestNodeD = d;
        bestNodeId = nid;
      }
    }
  }
  if (bestNodeId) return bestNodeId;

  // 2) Otherwise split the exact live corridor edge at closest point!
  let bestEdge: { edgeId: string; t: number; dist: number } | null = null;
  for (const eid of liveMainEdgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    const hit = closestPointOnEdge(e, net.nodes, targetPt);
    if (!hit) continue;
    if (!bestEdge || hit.dist < bestEdge.dist) {
      bestEdge = { edgeId: eid, t: hit.t, dist: hit.dist };
    }
  }

  if (bestEdge && bestEdge.t > 0.06 && bestEdge.t < 0.94 && bestEdge.dist < 18) {
    const newNodeId = uid('n_div');
    const idA = uid('e_ma');
    const idB = uid('e_mb');
    const created = splitEdgeAt(net, bestEdge.edgeId, bestEdge.t, newNodeId, idA, idB);
    if (created) {
      liveMainEdgeIds.delete(bestEdge.edgeId);
      liveMainEdgeIds.add(idA);
      liveMainEdgeIds.add(idB);
      ownedNodeIds.push(newNodeId);
      return newNodeId;
    }
  }

  return net.nodes[fallbackNodeId] ? fallbackNodeId : Array.from(liveMainEdgeIds).map((id) => net.edges[id]?.fromNodeId).find(Boolean) ?? fallbackNodeId;
}

/**
 * Deletes an EngineeringGroup's built edges, orphaned owned nodes, separator polygons, and metadata cleanly.
 */
export function removeEngineeringGroup(
  net: ShirazNetwork,
  groupId: string
): { ok: boolean; fallbackSeedEdgeId?: string; message: string } {
  const group = net.engineeringGroups?.[groupId];
  if (!group) return { ok: false, message: 'گروه مهندسی پیدا نشد' };

  let fallbackSeed = group.mainEdgeIds.find((id) => Boolean(net.edges[id]));
  for (const eid of group.edgeIds) {
    delete net.edges[eid];
    for (const inj of Object.values(net.injectors)) {
      if (inj.edgeId === eid) delete net.injectors[inj.id];
    }
  }
  invalidateAdjacencyCache(net);

  for (const nid of group.ownedNodeIds) {
    if (!net.nodes[nid]) continue;
    const inc = getIncidentEdges(net, nid);
    if (inc.length === 0) {
      delete net.nodes[nid];
      continue;
    }
    // Heal degree-2 split nodes left behind on the main road when a service road/ramp is removed!
    if (inc.length === 2 && nid.startsWith('n_div')) {
      const [eA, eB] = inc;
      if (
        !eA.engineeringGroupId &&
        !eB.engineeringGroupId &&
        eA.elevation === eB.elevation &&
        eA.roadClass === eB.roadClass &&
        eA.lanesForward === eB.lanesForward &&
        eA.lanesBackward === eB.lanesBackward &&
        eA.laneWidth === eB.laneWidth &&
        eA.medianStyle === eB.medianStyle &&
        !['ramp', 'ramp_off', 'ramp_on', 'service'].includes(eA.roadClass)
      ) {
        const aAligned = eA.toNodeId === nid;
        const bAligned = eB.fromNodeId === nid;
        const canMergeSameDir = aAligned && bAligned;
        if (canMergeSameDir && eA.fromNodeId !== eB.toNodeId) {
          const nStart = net.nodes[eA.fromNodeId];
          const nMid = net.nodes[nid];
          const nEnd = net.nodes[eB.toNodeId];
          if (nStart && nMid && nEnd) {
            const v1x = nMid.x - nStart.x;
            const v1y = nMid.y - nStart.y;
            const v2x = nEnd.x - nMid.x;
            const v2y = nEnd.y - nMid.y;
            const l1 = Math.hypot(v1x, v1y);
            const l2 = Math.hypot(v2x, v2y);
            const dot = l1 > 0.1 && l2 > 0.1 ? (v1x * v2x + v1y * v2y) / (l1 * l2) : 1;
            if (dot >= 0.85) {
              // Merge eB into eA using exact quadratic control point passing through nMid
              eA.toNodeId = eB.toNodeId;
              eA.cx = 2 * nMid.x - 0.5 * (nStart.x + nEnd.x);
              eA.cy = 2 * nMid.y - 0.5 * (nStart.y + nEnd.y);
              if (eA.medianSegments?.length || eB.medianSegments?.length) {
                eA.medianSegments = [
                  ...(eA.medianSegments ?? []),
                  ...(eB.medianSegments ?? []).map((ms) => ({
                    ...ms,
                    startM: ms.startM + l1,
                    endM: ms.endM + l1,
                  })),
                ];
              }
              if (eA.workZones?.length || eB.workZones?.length) {
                eA.workZones = [
                  ...(eA.workZones ?? []),
                  ...(eB.workZones ?? []).map((wz) => ({
                    ...wz,
                    startM: wz.startM + l1,
                    endM: wz.endM + l1,
                  })),
                ];
              }
              if (eA.modifiers?.length || eB.modifiers?.length) {
                eA.modifiers = [
                  ...(eA.modifiers ?? []),
                  ...(eB.modifiers ?? []).map((md) => ({
                    ...md,
                    startM: md.startM + l1,
                    endM: md.endM + l1,
                  })),
                ];
              }
              if (fallbackSeed === eB.id) fallbackSeed = eA.id;
              for (const inj of Object.values(net.injectors)) {
                if (inj.edgeId === eB.id) inj.edgeId = eA.id;
              }
              for (const og of Object.values(net.engineeringGroups ?? {})) {
                if (og.id === groupId) continue;
                og.mainEdgeIds = og.mainEdgeIds.map((id) => (id === eB.id ? eA.id : id));
                if (og.seedEdgeId === eB.id) og.seedEdgeId = eA.id;
              }
              delete net.edges[eB.id];
              delete net.nodes[nid];
              invalidateAdjacencyCache(net);
            }
          }
        }
      }
    }
  }

  delete net.engineeringGroups![groupId];
  invalidateAdjacencyCache(net);
  return {
    ok: true,
    fallbackSeedEdgeId: fallbackSeed,
    message: group.kind === 'service_road' ? 'مجموعه کندرو و رمپ‌ها حذف شد' : 'کنارگذر حذف شد',
  };
}

/**
 * Atomically constructs a precisely dimensioned Service Road + Off-Ramp + On-Ramp + Separator Island!
 */
export function buildServiceRoadFromSpec(
  net: ShirazNetwork,
  seedEdgeId: string,
  spec: ServiceRoadSpec,
  replaceGroupId?: string
): { ok: boolean; message: string; cost: number; groupId?: string } {
  let effectiveSeed = seedEdgeId;
  if (replaceGroupId && net.engineeringGroups?.[replaceGroupId]) {
    const oldSeed = net.engineeringGroups[replaceGroupId].seedEdgeId;
    const rm = removeEngineeringGroup(net, replaceGroupId);
    if (!net.edges[effectiveSeed]) {
      effectiveSeed = net.edges[oldSeed] ? oldSeed : rm.fallbackSeedEdgeId ?? effectiveSeed;
    }
  }

  const plan = computeServiceRoadPlan(net, effectiveSeed, spec);
  if (!plan.valid || !plan.spine) {
    return { ok: false, message: plan.error ?? 'امکان ساخت کندرو با این ابعاد وجود ندارد', cost: 0 };
  }

  const spine = plan.spine;
  const edge = spine.seed;
  const groupId = uid('eng_svc');
  const createdEdgeIds: string[] = [];
  const ownedNodeIds: string[] = [];
  const accessEdgeMap: Record<string, string[]> = {};
  const separatorPolygons: EngineeringSeparatorPoly[] = [];
  const liveMainEdgeIds = new Set<string>(spine.chainEdges.map((c) => c.edge.id));
  const touchedNodeIds = new Set<string>();

  const splitAndTrack = (
    liveSet: Set<string>,
    targetPt: Point2D,
    fallbackNodeId: string,
    isServiceSet: boolean
  ): string => {
    let bestNodeId: string | null = null;
    let bestNodeD = 6.5;
    for (const eid of liveSet) {
      const e = net.edges[eid];
      if (!e) continue;
      for (const nid of [e.fromNodeId, e.toNodeId]) {
        const n = net.nodes[nid];
        if (!n) continue;
        const d = Math.hypot(n.x - targetPt.x, n.y - targetPt.y);
        if (d < bestNodeD) {
          bestNodeD = d;
          bestNodeId = nid;
        }
      }
    }
    if (bestNodeId) return bestNodeId;

    let bestEdge: { edgeId: string; t: number; dist: number } | null = null;
    for (const eid of liveSet) {
      const e = net.edges[eid];
      if (!e) continue;
      const hit = closestPointOnEdge(e, net.nodes, targetPt);
      if (!hit) continue;
      if (!bestEdge || hit.dist < bestEdge.dist) {
        bestEdge = { edgeId: eid, t: hit.t, dist: hit.dist };
      }
    }
    if (bestEdge && bestEdge.t > 0.04 && bestEdge.t < 0.96 && bestEdge.dist < 24) {
      const newNodeId = uid(isServiceSet ? 'n_svs' : 'n_div');
      const idA = uid(isServiceSet ? 'e_sva' : 'e_ma');
      const idB = uid(isServiceSet ? 'e_svb' : 'e_mb');
      const created = splitEdgeAt(net, bestEdge.edgeId, bestEdge.t, newNodeId, idA, idB);
      if (created) {
        liveSet.delete(bestEdge.edgeId);
        liveSet.add(idA);
        liveSet.add(idB);
        if (isServiceSet) {
          const idx = createdEdgeIds.indexOf(bestEdge.edgeId);
          if (idx >= 0) createdEdgeIds.splice(idx, 1);
          createdEdgeIds.push(idA, idB);
        }
        ownedNodeIds.push(newNodeId);
        return newNodeId;
      }
    }
    return fallbackNodeId;
  };

  for (const sidePlan of plan.sides) {
    if (sidePlan.separatorPolygons?.length) {
      separatorPolygons.push(...sidePlan.separatorPolygons);
    } else if (sidePlan.separatorPolygon) {
      separatorPolygons.push(sidePlan.separatorPolygon);
    }

    // Build chained service road nodes & segments
    const svcNodes: RoadNode[] = [];
    for (let i = 0; i <= sidePlan.serviceSegments.length; i++) {
      const pt =
        i === sidePlan.serviceSegments.length
          ? sidePlan.serviceSegments[i - 1].p2
          : sidePlan.serviceSegments[i].p0;
      const sn: RoadNode = {
        id: uid('n_sv'),
        x: pt.x,
        y: pt.y,
        elevation: edge.elevation,
        kind: 'junction',
        control: i === 0 || i === sidePlan.serviceSegments.length ? 'yield' : 'none',
      };
      net.nodes[sn.id] = sn;
      svcNodes.push(sn);
      ownedNodeIds.push(sn.id);
      touchedNodeIds.add(sn.id);
    }

    const liveSvcEdgeIds = new Set<string>();
    for (let i = 0; i < sidePlan.serviceSegments.length; i++) {
      const seg = sidePlan.serviceSegments[i];
      const sid = uid('e_svc');
      net.edges[sid] = {
        id: sid,
        fromNodeId: svcNodes[i].id,
        toNodeId: svcNodes[i + 1].id,
        cx: seg.p1.x,
        cy: seg.p1.y,
        lanesForward: seg.lanesForward,
        lanesBackward: seg.lanesBackward,
        laneWidth: seg.laneWidth,
        speedLimit: seg.speedLimit,
        elevation: edge.elevation,
        roadClass: 'service',
        name: `کندرو ${edge.name ?? 'شریان'}`,
        median: seg.lanesBackward > 0,
        medianStyle: seg.lanesBackward > 0 ? 'double_yellow' : 'none',
        noUTurn: true,
        busOnlyLane: false,
        spawnRateForward: 0,
        spawnRateBackward: 0,
        vehicleMix: { ...DEFAULT_VEHICLE_MIX },
        layerId: defaultLayerIdForRoadClass('service'),
        engineeringGroupId: groupId,
      };
      createdEdgeIds.push(sid);
      liveSvcEdgeIds.add(sid);
    }

    // Build every configured access opening (exit / entry / both / blocked) at exact stations!
    for (const acc of sidePlan.accessPlans) {
      const mainFallback = acc.spec.mainStation <= spine.totalLength * 0.5 ? spine.startNodeId : spine.endNodeId;
      const svcFallback = acc.spec.serviceStation <= (sidePlan.sSvcStart + sidePlan.sSvcEnd) * 0.5 ? svcNodes[0].id : svcNodes[svcNodes.length - 1].id;
      const mainAnchorId = splitAndTrack(liveMainEdgeIds, acc.mainAnchorWorld, mainFallback, false);
      const svcAnchorId = splitAndTrack(liveSvcEdgeIds, acc.serviceAnchorWorld, svcFallback, true);
      if (mainAnchorId === svcAnchorId) continue;

      const isExitLike = acc.spec.kind === 'exit' || acc.spec.kind === 'both' || acc.spec.kind === 'blocked';
      const eid = uid(acc.spec.kind === 'entry' ? 'e_ron' : acc.spec.kind === 'both' ? 'e_rboth' : 'e_roff');
      const roadClass = acc.spec.kind === 'entry' ? 'ramp_on' : acc.spec.kind === 'both' ? 'ramp' : 'ramp_off';
      const fromId = isExitLike ? mainAnchorId : svcAnchorId;
      const toId = isExitLike ? svcAnchorId : mainAnchorId;
      const nA = net.nodes[fromId];
      const nB = net.nodes[toId];
      const isCut = acc.spec.openingMode === 'barrier_cut' || !nA || !nB;
      const chordLen = nA && nB ? Math.hypot(nB.x - nA.x, nB.y - nA.y) : acc.length;
      const builtIds: string[] = [];

      const mkEdge = (
        id: string,
        fnId: string,
        tnId: string,
        cx: number,
        cy: number,
        labelName: string
      ) => {
        net.edges[id] = {
          id,
          fromNodeId: fnId,
          toNodeId: tnId,
          cx,
          cy,
          lanesForward: acc.lanesForward,
          lanesBackward: acc.lanesBackward,
          laneWidth: acc.laneWidth,
          speedLimit: acc.speedLimit,
          elevation: edge.elevation,
          roadClass,
          name: labelName,
          median: false,
          medianStyle: 'none',
          noUTurn: true,
          busOnlyLane: false,
          spawnRateForward: 0,
          spawnRateBackward: 0,
          vehicleMix: { ...DEFAULT_VEHICLE_MIX },
          layerId: defaultLayerIdForRoadClass(roadClass),
          engineeringGroupId: groupId,
          closed: acc.blocked,
        };
        createdEdgeIds.push(id);
        builtIds.push(id);
      };

      const rampLabel =
        acc.spec.label ??
        (acc.blocked ? 'دسترسی مسدود' : acc.spec.kind === 'entry' ? 'ورودی کندرو به اصلی' : acc.spec.kind === 'both' ? 'دسترسی دوطرفه' : 'خروجی اصلی به کندرو');

      const isStraight = acc.spec.openingMode === 'straight_diagonal';
      if (isCut || isStraight || chordLen < 8) {
        mkEdge(eid, fromId, toId, (nA?.x ?? acc.p0.x) * 0.5 + (nB?.x ?? acc.p2.x) * 0.5, (nA?.y ?? acc.p0.y) * 0.5 + (nB?.y ?? acc.p2.y) * 0.5, rampLabel);
      } else {
        // Re-solve exact G¹-tangent-continuous Cubic Hermite S-curve DIRECTLY between resolved centerline nodes (nA -> nB)
        // so built road edges NEVER kink, flatten, or jump sideways off their junction nodes!
        const mSp = sampleSpineAt(spine, acc.spec.mainStation);
        const svSp = sampleSpineAt(spine, acc.spec.serviceStation);
        const travelSign = isExitLike
          ? (acc.spec.serviceStation !== acc.spec.mainStation ? (acc.spec.serviceStation > acc.spec.mainStation ? 1 : -1) : (sidePlan.flowsForward ? 1 : -1))
          : (acc.spec.mainStation !== acc.spec.serviceStation ? (acc.spec.mainStation > acc.spec.serviceStation ? 1 : -1) : (sidePlan.flowsForward ? 1 : -1));
        const t0 = isExitLike
          ? { x: mSp.tx * travelSign, y: mSp.ty * travelSign }
          : { x: svSp.tx * travelSign, y: svSp.ty * travelSign };
        const t3 = isExitLike
          ? { x: svSp.tx * travelSign, y: svSp.ty * travelSign }
          : { x: mSp.tx * travelSign, y: mSp.ty * travelSign };

        // Smooth handle scaled strictly from actual node-to-node chord (`parallel_taper` uses longer hugging run!)
        const hLen = Math.max(4, chordLen * (acc.spec.openingMode === 'parallel_taper' ? 0.88 : 0.62));
        const sub = Math.max(5, Math.min(9, Math.ceil(chordLen / 6)));
        const pts: Point2D[] = [];
        const tans: Point2D[] = [];
        for (let k = 0; k <= sub; k++) {
          const u = k / sub;
          const u2 = u * u;
          const u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          pts.push({
            x: h00 * nA.x + h10 * t0.x * hLen + h01 * nB.x + h11 * t3.x * hLen,
            y: h00 * nA.y + h10 * t0.y * hLen + h01 * nB.y + h11 * t3.y * hLen,
          });
          const dh00 = 6 * u2 - 6 * u;
          const dh10 = 3 * u2 - 4 * u + 1;
          const dh01 = -6 * u2 + 6 * u;
          const dh11 = 3 * u2 - 2 * u;
          const tx = dh00 * nA.x + dh10 * t0.x * hLen + dh01 * nB.x + dh11 * t3.x * hLen;
          const ty = dh00 * nA.y + dh10 * t0.y * hLen + dh01 * t3.y * hLen;
          const tl = Math.hypot(tx, ty) || 1;
          tans.push({ x: tx / tl, y: ty / tl });
        }

        const chainNodes: string[] = [fromId];
        for (let k = 1; k < sub; k++) {
          const mnId = uid('n_rm');
          net.nodes[mnId] = {
            id: mnId,
            x: pts[k].x,
            y: pts[k].y,
            elevation: edge.elevation,
            kind: 'junction',
            control: 'none',
          };
          ownedNodeIds.push(mnId);
          chainNodes.push(mnId);
        }
        chainNodes.push(toId);

        for (let k = 0; k < sub; k++) {
          const a = pts[k];
          const b = pts[k + 1];
          const segL = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          let cx: number;
          let cy: number;
          if (k === 0) {
            cx = a.x + t0.x * (segL * 0.45);
            cy = a.y + t0.y * (segL * 0.45);
          } else if (k === sub - 1) {
            cx = b.x - t3.x * (segL * 0.45);
            cy = b.y - t3.y * (segL * 0.45);
          } else {
            const ta = tans[k];
            const tb = tans[k + 1];
            const det = ta.x * (-tb.y) - ta.y * (-tb.x);
            if (Math.abs(det) > 0.05) {
              const r = ((b.x - a.x) * (-tb.y) - (b.y - a.y) * (-tb.x)) / det;
              if (r > 0 && r < segL * 1.2) {
                cx = a.x + ta.x * r;
                cy = a.y + ta.y * r;
              } else {
                cx = (a.x + b.x) * 0.5;
                cy = (a.y + b.y) * 0.5;
              }
            } else {
              cx = (a.x + b.x) * 0.5;
              cy = (a.y + b.y) * 0.5;
            }
          }
          // Only attach the text label once (on the middle segment) so ramp name never repeats 4×!
          mkEdge(k === 0 ? eid : uid('e_rseg'), chainNodes[k], chainNodes[k + 1], cx, cy, k === Math.floor(sub / 2) ? rampLabel : '');
        }
      }

      accessEdgeMap[acc.spec.id] = builtIds;
      touchedNodeIds.add(mainAnchorId);
      touchedNodeIds.add(svcAnchorId);
    }
  }

  invalidateAdjacencyCache(net);
  for (const nid of touchedNodeIds) {
    if (net.nodes[nid]) ensureNodeSignalConfig(net, nid, true);
  }

  const totalAccesses = plan.sides.reduce((s, sp) => s + sp.accessPlans.length, 0);
  const blockedAccesses = plan.sides.reduce((s, sp) => s + sp.accessPlans.filter((a) => a.blocked).length, 0);
  const group: EngineeringGroup = {
    id: groupId,
    kind: 'service_road',
    name: `کندرو ${edge.name ?? 'شریان'}`,
    seedEdgeId: liveMainEdgeIds.has(effectiveSeed) ? effectiveSeed : Array.from(liveMainEdgeIds)[0],
    mainEdgeIds: Array.from(liveMainEdgeIds),
    edgeIds: createdEdgeIds,
    ownedNodeIds,
    accessEdgeMap,
    serviceSpec: { ...plan.spec },
    separatorPolygons,
    dimensions: plan.dimensions,
    summary: `فاصله ${fmtM(plan.spec.separatorWidth)}m · کندرو ${fmtM(plan.serviceWidth)}m · ${totalAccesses} دسترسی${blockedAccesses > 0 ? ` (${blockedAccesses} مسدود)` : ''}`,
    elevation: edge.elevation,
    createdAt: Date.now(),
  };

  if (!net.engineeringGroups) net.engineeringGroups = {};
  net.engineeringGroups[groupId] = group;
  net.budgetSpent += plan.estimatedCost;

  return {
    ok: true,
    groupId,
    cost: plan.estimatedCost,
    message: replaceGroupId
      ? `ابعاد کندرو به‌روزرسانی شد (${group.summary})`
      : `کندرو دقیق ساخته شد (${group.summary})`,
  };
}

/**
 * Convenience wrapper using Iranian Code 415 Arterial preset
 */
export function addServiceRoadAlongEdge(
  net: ShirazNetwork,
  edgeId: string,
  side: 1 | -1 = 1
): { ok: boolean; message: string; cost: number; groupId?: string } {
  const base = SERVICE_ROAD_PRESETS.iran_415_arterial.spec;
  return buildServiceRoadFromSpec(net, edgeId, { ...base, side });
}

/**
 * Computes exact parametric Bypass (کنارگذر سریع) geometry with exact edge-to-edge clearance & CAD dimensions.
 */
export function computeBypassPlan(
  net: ShirazNetwork,
  seedEdgeId: string,
  rawSpec: BypassSpec
): BypassPlan {
  // Unrestricted designer bounds! (0m clearance allowed, large values allowed!)
  const spec: BypassSpec = {
    ...rawSpec,
    offsetClearDist: Math.max(0, Math.min(2000, Number.isFinite(rawSpec.offsetClearDist) ? rawSpec.offsetClearDist : 55)),
    lanesForward: Math.max(1, Math.min(10, Math.round(rawSpec.lanesForward || 1))),
    lanesBackward: Math.max(0, Math.min(10, Math.round(rawSpec.lanesBackward || 0))),
    laneWidth: Math.max(1.0, Math.min(15.0, Number.isFinite(rawSpec.laneWidth) ? rawSpec.laneWidth : 3.6)),
    medianWidth: Math.max(0, Math.min(50, Number.isFinite(rawSpec.medianWidth) ? rawSpec.medianWidth : 2.4)),
    speedLimit: Math.max(5, Math.min(200, rawSpec.speedLimit || 95)),
    targetLength: Math.max(10, Math.min(10000, Number.isFinite(rawSpec.targetLength) ? rawSpec.targetLength : 320)),
    startOffset: Math.max(0, Math.min(3000, Number.isFinite(rawSpec.startOffset ?? 0) ? (rawSpec.startOffset ?? 0) : 0)),
    endOffset: Math.max(0, Math.min(3000, Number.isFinite(rawSpec.endOffset ?? 0) ? (rawSpec.endOffset ?? 0) : 0)),
  };

  const warnings: string[] = [];
  const hasMed = spec.lanesForward > 0 && spec.lanesBackward > 0 && spec.medianWidth > 0;
  const bypassWidth =
    (spec.lanesForward + spec.lanesBackward) * spec.laneWidth + (hasMed ? spec.medianWidth : 0);

  if (spec.laneWidth < 3.0 || spec.laneWidth > 4.0) {
    warnings.push(`عرض لاین کنارگذر (${fmtM(spec.laneWidth)}m) خارج از بازه متداول (۳.۰–۴.۰m) است.`);
  }

  const spine = traceCorridorSpine(net, seedEdgeId, spec.targetLength, Math.max(spec.targetLength + 400, 1400));
  if (!spine || spine.totalLength < 10) {
    return {
      valid: false,
      error: 'طول کریدور برای احداث کنارگذر بسیار کوتاه است (حداقل ۱۰ متر).',
      warnings,
      seedEdgeId,
      spec,
      spine: null,
      bypassWidth,
      centerOffset: 0,
      startLabel: '—',
      endLabel: '—',
      startWorld: { x: 0, y: 0 },
      endWorld: { x: 0, y: 0 },
      p0: { x: 0, y: 0 },
      p1: { x: 0, y: 0 },
      p2: { x: 0, y: 0 },
      length: 0,
      estimatedCost: 0,
      dimensions: [],
    };
  }

  // Resolve exact START connection point (node override > edge+t override > startOffset station along corridor)
  let p0: Point2D;
  let startLabel = 'ابتدای کریدور';
  if (spec.startNodeId && net.nodes[spec.startNodeId]) {
    const sn = net.nodes[spec.startNodeId];
    p0 = { x: sn.x, y: sn.y };
    startLabel = sn.label || `گره ${sn.id}`;
  } else if (spec.startTargetEdgeId && net.edges[spec.startTargetEdgeId]) {
    const te = net.edges[spec.startTargetEdgeId];
    const tc = getEdgeCurve(te, net.nodes);
    const tVal = Math.max(0.02, Math.min(0.98, spec.startTargetT ?? 0.5));
    p0 = tc ? quadPoint(tc.p0, tc.p1, tc.p2, tVal) : { x: net.nodes[spine.startNodeId].x, y: net.nodes[spine.startNodeId].y };
    startLabel = `نقطه دقیق روی «${te.name ?? te.id}»`;
  } else {
    const sStart = Math.max(0, Math.min(spine.totalLength - 4, spec.startOffset ?? 0));
    const sp = sampleSpineAt(spine, sStart);
    p0 = { x: sp.x, y: sp.y };
    startLabel = sStart > 0.5 ? `متر ${Math.round(sStart)} کریدور` : 'گره ابتدای کریدور';
  }

  // Resolve exact END connection point
  let p2: Point2D;
  let endLabel = 'انتهای کریدور';
  if (spec.endNodeId && net.nodes[spec.endNodeId]) {
    const en = net.nodes[spec.endNodeId];
    p2 = { x: en.x, y: en.y };
    endLabel = en.label || `گره ${en.id}`;
  } else if (spec.endTargetEdgeId && net.edges[spec.endTargetEdgeId]) {
    const te = net.edges[spec.endTargetEdgeId];
    const tc = getEdgeCurve(te, net.nodes);
    const tVal = Math.max(0.02, Math.min(0.98, spec.endTargetT ?? 0.5));
    p2 = tc ? quadPoint(tc.p0, tc.p1, tc.p2, tVal) : { x: net.nodes[spine.endNodeId].x, y: net.nodes[spine.endNodeId].y };
    endLabel = `نقطه دقیق روی «${te.name ?? te.id}»`;
  } else {
    const sEnd = Math.max(4, Math.min(spine.totalLength, spine.totalLength - (spec.endOffset ?? 0)));
    const sp = sampleSpineAt(spine, sEnd);
    p2 = { x: sp.x, y: sp.y };
    endLabel = (spec.endOffset ?? 0) > 0.5 ? `فاصله ${Math.round(spec.endOffset ?? 0)}m از انتها` : 'گره انتهای کریدور';
  }

  if (Math.hypot(p2.x - p0.x, p2.y - p0.y) < 3) {
    return {
      valid: false,
      error: 'نقطه شروع و پایان کنارگذر بیش از حد نزدیک است.',
      warnings,
      seedEdgeId,
      spec,
      spine,
      bypassWidth,
      centerOffset: 0,
      startLabel,
      endLabel,
      startWorld: p0,
      endWorld: p2,
      p0,
      p1: p0,
      p2,
      length: 0,
      estimatedCost: 0,
      dimensions: [],
    };
  }

  const midSp = sampleSpineAt(spine, spine.totalLength * 0.5);
  const mainHalf = spine.maxMainWidth * 0.5;
  const centerOffset = mainHalf + spec.offsetClearDist + bypassWidth * 0.5;

  const apex: Point2D = {
    x: midSp.x + midSp.nx * spec.side * centerOffset,
    y: midSp.y + midSp.ny * spec.side * centerOffset,
  };
  const p1 = {
    x: 2 * apex.x - 0.5 * (p0.x + p2.x),
    y: 2 * apex.y - 0.5 * (p0.y + p2.y),
  };
  const length = approxQuadLen(p0, p1, p2, 24);
  if (spec.elevation === 0) {
    warnings.push('کنارگذر هم‌سطح ممکن است با خیابان‌های عرضی تداخل داشته باشد؛ ارتفاع ۱ (پل روگذر) توصیه می‌شود.');
  }

  const dimensions: EngineeringDimension[] = [];
  if (spec.offsetClearDist > 0.05) {
    dimensions.push({
      id: 'dim_byp_gap',
      p1: { x: midSp.x + midSp.nx * spec.side * mainHalf, y: midSp.y + midSp.ny * spec.side * mainHalf },
      p2: {
        x: midSp.x + midSp.nx * spec.side * (mainHalf + spec.offsetClearDist),
        y: midSp.y + midSp.ny * spec.side * (mainHalf + spec.offsetClearDist),
      },
      label: `فاصله آزاد ${fmtM(spec.offsetClearDist)} m`,
      color: '#4338ca',
      kind: 'gap',
    });
  }
  dimensions.push(
    {
      id: 'dim_byp_w',
      p1: {
        x: midSp.x + midSp.nx * spec.side * (mainHalf + spec.offsetClearDist),
        y: midSp.y + midSp.ny * spec.side * (mainHalf + spec.offsetClearDist),
      },
      p2: {
        x: midSp.x + midSp.nx * spec.side * (mainHalf + spec.offsetClearDist + bypassWidth),
        y: midSp.y + midSp.ny * spec.side * (mainHalf + spec.offsetClearDist + bypassWidth),
      },
      label: `کنارگذر ${fmtM(bypassWidth)} m`,
      color: '#1e3a8a',
      kind: 'width',
    },
    {
      id: 'dim_byp_len',
      p1: { x: p0.x, y: p0.y },
      p2: { x: p2.x, y: p2.y },
      label: `طول کنارگذر ${Math.round(length)} m`,
      color: '#1e293b',
      kind: 'length',
    }
  );

  const estimatedCost = Math.round(
    900 + length * bypassWidth * (spec.elevation === 0 ? 0.55 : spec.elevation === 1 ? 1.1 : 1.5)
  );

  return {
    valid: true,
    warnings,
    seedEdgeId,
    spec,
    spine,
    bypassWidth,
    centerOffset,
    startLabel,
    endLabel,
    startWorld: p0,
    endWorld: p2,
    p0,
    p1,
    p2,
    length,
    estimatedCost,
    dimensions,
  };
}

/**
 * Builds a precisely dimensioned curved Bypass (کنارگذر سریع) with exact start/end connection nodes.
 */
export function buildBypassFromSpec(
  net: ShirazNetwork,
  seedEdgeId: string,
  spec: BypassSpec,
  replaceGroupId?: string
): { ok: boolean; message: string; cost: number; groupId?: string } {
  let effectiveSeed = seedEdgeId;
  if (replaceGroupId && net.engineeringGroups?.[replaceGroupId]) {
    const oldSeed = net.engineeringGroups[replaceGroupId].seedEdgeId;
    const rm = removeEngineeringGroup(net, replaceGroupId);
    if (!net.edges[effectiveSeed]) {
      effectiveSeed = net.edges[oldSeed] ? oldSeed : rm.fallbackSeedEdgeId ?? effectiveSeed;
    }
  }

  const plan = computeBypassPlan(net, effectiveSeed, spec);
  if (!plan.valid || !plan.spine) {
    return { ok: false, message: plan.error ?? 'امکان ساخت کنارگذر وجود ندارد', cost: 0 };
  }

  const spine = plan.spine;
  const edge = spine.seed;
  const groupId = uid('eng_byp');
  const bypassId = uid('e_byp');
  const ownedNodeIds: string[] = [];
  const liveMainEdgeIds = new Set<string>(spine.chainEdges.map((c) => c.edge.id));

  // Resolve exact start node (override node -> split override edge -> split main corridor -> spine startNode)
  const resolveEndpoint = (
    nodeOverride: string | undefined,
    edgeOverride: string | undefined,
    tOverride: number | undefined,
    worldPt: Point2D,
    fallbackNodeId: string
  ): string => {
    if (nodeOverride && net.nodes[nodeOverride]) return nodeOverride;
    if (edgeOverride && net.edges[edgeOverride]) {
      const te = net.edges[edgeOverride];
      const t = Math.max(0.02, Math.min(0.98, tOverride ?? 0.5));
      const newId = uid('n_byp');
      const idA = uid('e_ba');
      const idB = uid('e_bb');
      const sp = splitEdgeAt(net, te.id, t, newId, idA, idB);
      if (sp) {
        if (liveMainEdgeIds.has(te.id)) {
          liveMainEdgeIds.delete(te.id);
          liveMainEdgeIds.add(idA);
          liveMainEdgeIds.add(idB);
        }
        ownedNodeIds.push(newId);
        return newId;
      }
      return te.fromNodeId;
    }
    return resolveMainAnchorNode(net, liveMainEdgeIds, worldPt, fallbackNodeId, ownedNodeIds);
  };

  const fromNodeId = resolveEndpoint(
    plan.spec.startNodeId,
    plan.spec.startTargetEdgeId,
    plan.spec.startTargetT,
    plan.startWorld,
    spine.startNodeId
  );
  const toNodeId = resolveEndpoint(
    plan.spec.endNodeId,
    plan.spec.endTargetEdgeId,
    plan.spec.endTargetT,
    plan.endWorld,
    spine.endNodeId
  );

  const hasMed = plan.spec.lanesForward > 0 && plan.spec.lanesBackward > 0 && plan.spec.medianWidth > 0;
  net.edges[bypassId] = {
    id: bypassId,
    fromNodeId,
    toNodeId,
    cx: plan.p1.x,
    cy: plan.p1.y,
    lanesForward: plan.spec.lanesForward,
    lanesBackward: plan.spec.lanesBackward,
    laneWidth: plan.spec.laneWidth,
    speedLimit: plan.spec.speedLimit,
    elevation: plan.spec.elevation,
    roadClass: 'bypass',
    name: `کنارگذر ${edge.name ?? 'شریان'}`,
    median: hasMed,
    medianStyle: hasMed ? 'concrete' : 'none',
    medianWidth: hasMed ? plan.spec.medianWidth : 0,
    noUTurn: true,
    busOnlyLane: false,
    spawnRateForward: 0,
    spawnRateBackward: 0,
    vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    layerId: defaultLayerIdForRoadClass('bypass'),
    engineeringGroupId: groupId,
  };

  invalidateAdjacencyCache(net);
  ensureNodeSignalConfig(net, fromNodeId, true);
  ensureNodeSignalConfig(net, toNodeId, true);

  const group: EngineeringGroup = {
    id: groupId,
    kind: 'bypass',
    name: `کنارگذر ${edge.name ?? 'شریان'}`,
    seedEdgeId: liveMainEdgeIds.has(effectiveSeed) ? effectiveSeed : Array.from(liveMainEdgeIds)[0],
    mainEdgeIds: Array.from(liveMainEdgeIds),
    edgeIds: [bypassId],
    ownedNodeIds,
    bypassSpec: { ...plan.spec },
    separatorPolygons: [],
    dimensions: plan.dimensions,
    summary: `فاصله آزاد ${fmtM(plan.spec.offsetClearDist)}m · عرض ${fmtM(plan.bypassWidth)}m · طول ${Math.round(plan.length)}m`,
    elevation: plan.spec.elevation,
    createdAt: Date.now(),
  };

  if (!net.engineeringGroups) net.engineeringGroups = {};
  net.engineeringGroups[groupId] = group;
  net.budgetSpent += plan.estimatedCost;

  return {
    ok: true,
    groupId,
    cost: plan.estimatedCost,
    message: replaceGroupId
      ? `ابعاد کنارگذر به‌روزرسانی شد (${group.summary})`
      : `کنارگذر دقیق ساخته شد (${group.summary})`,
  };
}

/**
 * Connects ANY two existing adjacent roads (e.g. an existing main boulevard and an existing parallel service road)
 * with a precisely sized, movable/editable/blockable entrance/exit/two-way ramp!
 */
export function buildLinkBetweenEdges(
  net: ShirazNetwork,
  edgeAId: string,
  tA: number,
  edgeBId: string,
  tB: number,
  opts: {
    kind: ServiceAccessKind;
    width: number;
    lanes: number;
    speedLimit: number;
  }
): { ok: boolean; message: string; edgeId?: string } {
  const eA = net.edges[edgeAId];
  const eB = net.edges[edgeBId];
  if (!eA || !eB || eA.id === eB.id) {
    return { ok: false, message: 'دو معبر متمایز برای اتصال انتخاب کنید' };
  }
  const cA = getEdgeCurve(eA, net.nodes);
  const cB = getEdgeCurve(eB, net.nodes);
  if (!cA || !cB) return { ok: false, message: 'هندسه معابر نامعتبر است' };

  const ptA = quadPoint(cA.p0, cA.p1, cA.p2, Math.max(0.04, Math.min(0.96, tA)));
  const ptB = quadPoint(cB.p0, cB.p1, cB.p2, Math.max(0.04, Math.min(0.96, tB)));

  const ensureSplit = (edgeId: string, t: number, pt: Point2D, prefix: string): string => {
    const e = net.edges[edgeId];
    if (!e) return '';
    const fn = net.nodes[e.fromNodeId];
    const tn = net.nodes[e.toNodeId];
    if (fn && Math.hypot(fn.x - pt.x, fn.y - pt.y) < 5) return fn.id;
    if (tn && Math.hypot(tn.x - pt.x, tn.y - pt.y) < 5) return tn.id;
    const nid = uid(prefix);
    const id1 = uid('e_la');
    const id2 = uid('e_lb');
    const created = splitEdgeAt(net, edgeId, Math.max(0.04, Math.min(0.96, t)), nid, id1, id2);
    return created ? nid : e.fromNodeId;
  };

  const nA = ensureSplit(edgeAId, tA, ptA, 'n_la');
  const nB = ensureSplit(edgeBId, tB, ptB, 'n_lb');
  if (!nA || !nB || nA === nB) return { ok: false, message: 'نقطه اتصال تکراری یا نامعتبر است' };

  const isExitLike = opts.kind === 'exit' || opts.kind === 'both' || opts.kind === 'blocked';
  const fromId = isExitLike ? nA : nB;
  const toId = isExitLike ? nB : nA;
  const pA = net.nodes[fromId];
  const pB = net.nodes[toId];
  // Compute tangent-aligned smooth Bezier control point so the ramp sweeps cleanly out of the source road!
  const chordDx = pB.x - pA.x;
  const chordDy = pB.y - pA.y;
  const chordLen = Math.max(1, Math.hypot(chordDx, chordDy));
  const srcEdge = isExitLike ? eA : eB;
  const dstEdge = isExitLike ? eB : eA;
  const sC = getEdgeCurve(srcEdge, net.nodes);
  const dC = getEdgeCurve(dstEdge, net.nodes);
  let cx = (pA.x + pB.x) * 0.5;
  let cy = (pA.y + pB.y) * 0.5;
  if (sC && dC) {
    const sTan = quadTangent(sC.p0, sC.p1, sC.p2, isExitLike ? tA : tB);
    const dTan = quadTangent(dC.p0, dC.p1, dC.p2, isExitLike ? tB : tA);
    const sSign = sTan.x * chordDx + sTan.y * chordDy >= 0 ? 1 : -1;
    const dSign = dTan.x * chordDx + dTan.y * chordDy >= 0 ? 1 : -1;
    const k = Math.min(chordLen * 0.42, 42);
    const out1x = pA.x + sTan.x * sSign * k;
    const out1y = pA.y + sTan.y * sSign * k;
    const in2x = pB.x - dTan.x * dSign * k;
    const in2y = pB.y - dTan.y * dSign * k;
    cx = (out1x + in2x) * 0.5;
    cy = (out1y + in2y) * 0.5;
  }

  const lanes = Math.max(1, Math.round(opts.lanes));
  const fwdLanes = lanes;
  const bwdLanes = opts.kind === 'both' ? lanes : 0;
  const laneWidth = Math.max(1.0, opts.width) / (fwdLanes + bwdLanes);
  const rc = opts.kind === 'entry' ? 'ramp_on' : opts.kind === 'both' ? 'ramp' : 'ramp_off';
  const linkId = uid('e_lnk');

  net.edges[linkId] = {
    id: linkId,
    fromNodeId: fromId,
    toNodeId: toId,
    cx,
    cy,
    lanesForward: fwdLanes,
    lanesBackward: bwdLanes,
    laneWidth,
    speedLimit: opts.speedLimit,
    elevation: eA.elevation,
    roadClass: rc,
    name:
      opts.kind === 'blocked'
        ? 'رابط مسدود'
        : opts.kind === 'entry'
        ? 'ورودی به معبر'
        : opts.kind === 'both'
        ? 'رابط دوطرفه'
        : 'خروجی به معبر مجاور',
    median: false,
    medianStyle: 'none',
    noUTurn: true,
    busOnlyLane: false,
    spawnRateForward: 0,
    spawnRateBackward: 0,
    vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    layerId: defaultLayerIdForRoadClass(rc),
    closed: opts.kind === 'blocked',
  };

  invalidateAdjacencyCache(net);
  // Keep simple slip-ramp merge/diverge points free-flowing (yield instead of turning highways into traffic lights!)
  if (net.nodes[nA] && net.nodes[nA].control !== 'signal') net.nodes[nA].control = 'yield';
  if (net.nodes[nB] && net.nodes[nB].control !== 'signal') net.nodes[nB].control = 'yield';
  net.budgetSpent += Math.round(160 + Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y) * opts.width * 0.45);
  return {
    ok: true,
    edgeId: linkId,
    message: `دسترسی (${opts.width.toFixed(1)}m) بین دو معبر ساخته شد — برای تغییر نوع یا مسدودسازی روی آن کلیک کنید`,
  };
}

/** Convenience wrapper using default Bypass spec */
export function addBypassAroundEdge(
  net: ShirazNetwork,
  edgeId: string
): { ok: boolean; message: string; cost: number; groupId?: string } {
  return buildBypassFromSpec(net, edgeId, { ...DEFAULT_BYPASS_SPEC });
}
