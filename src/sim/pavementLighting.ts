import { estimateEdgeBoq, estimateQuickWorkItem, type BoqSummary } from './boqEstimator';
import { TrafficSimEngine } from './engine';
import { getEdgeCurve, quadPoint } from './geometry';
import { computeFreightAxleEsalFactor } from './permitsFleet';
import { applyNoStoppingEnforcement, detectCurbTransitConflicts } from './transitOptimizer';
import {
  ASPHALT_DISTRESS_META,
  type AsphaltDistressRecord,
  type AsphaltDistressType,
  type RoadEdge,
  type ShirazNetwork,
  type InfraDefectKind,
  type InfraDefectRecord,
  type MaintenanceLogEntry,
  type StreetLightFixture,
} from './types';

/**
 * Shared physics helper for asphalt pavement distress impact on vehicle speed & lateral dodging!
 * Returns the tightest speed factor (`0.34 .. 1.0`), lateral nudge (`m`), and whether vehicle must brake.
 */
export function getEdgePavementSpeedEffect(
  edge: RoadEdge,
  stationM: number,
  laneIndex: number,
  isWetOrFlooded: boolean
): { speedMult: number; dodgeLatM: number; hitPothole: boolean } {
  const list = edge.asphaltDistresses;
  if (!list || list.length === 0) return { speedMult: 1.0, dodgeLatM: 0, hitPothole: false };
  let mult = 1.0;
  let dodge = 0;
  let hit = false;
  for (const d of list) {
    if (d.repaired) continue;
    const s0 = Math.min(d.startM, d.endM) - 8;
    const s1 = Math.max(d.startM, d.endM) + 6;
    if (stationM < s0 || stationM > s1) continue;
    const laneHit = d.laneIndex === -1 || d.laneIndex === laneIndex;
    if (!laneHit) continue;
    const meta = ASPHALT_DISTRESS_META[d.type];
    const sevAdj = d.severity === 'severe' ? -0.1 : d.severity === 'low' ? 0.12 : 0;
    let eff = Math.max(0.32, Math.min(0.95, meta.speedFactor + sevAdj));
    // Water-filled hidden potholes in rain/curb flood force much harder braking!
    if (isWetOrFlooded && (d.type === 'pothole' || d.type === 'utility_patch_sink')) {
      eff = Math.max(0.28, eff * 0.82);
    }
    if (eff < mult) {
      mult = eff;
      hit = true;
      if (d.type === 'pothole' || d.type === 'utility_patch_sink') {
        dodge = laneIndex === 0 ? -0.65 : 0.45;
      }
    }
  }
  return { speedMult: mult, dodgeLatM: dodge, hitPothole: hit };
}

export function addAsphaltDistress(
  net: ShirazNetwork,
  edgeId: string,
  type: AsphaltDistressType,
  severity: 'low' | 'medium' | 'severe' = 'medium',
  laneIndex = 0,
  startFrac = 0.35,
  spanM = 18
): AsphaltDistressRecord | null {
  const e = net.edges[edgeId];
  if (!e) return null;
  const c = getEdgeCurve(e, net.nodes);
  const len = Math.max(20, Math.round(c?.length ?? 120));
  const s0 = Math.max(0, Math.round(len * startFrac));
  const s1 = Math.min(len, s0 + Math.max(4, Math.round(spanM)));
  const meta = ASPHALT_DISTRESS_META[type];
  const areaMult = severity === 'severe' ? 1.45 : severity === 'low' ? 0.65 : 1.0;
  const rec: AsphaltDistressRecord = {
    id: `asp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    type,
    startM: s0,
    endM: s1,
    laneIndex,
    severity,
    areaM2: Math.max(2, Math.round(meta.unitAreaM2 * areaMult)),
  };
  if (!e.asphaltDistresses) e.asphaltDistresses = [];
  e.asphaltDistresses.push(rec);
  return rec;
}

export function repairEdgeAsphalt(net: ShirazNetwork, edgeId: string): number {
  const e = net.edges[edgeId];
  if (!e?.asphaltDistresses?.length) return 0;
  let fixed = 0;
  for (const d of e.asphaltDistresses) {
    if (!d.repaired) { d.repaired = true; fixed++; }
  }
  return fixed;
}

export function addStreetLightFixture(
  net: ShirazNetwork,
  edgeId: string,
  status: 'ok' | 'flicker' | 'out' = 'out',
  tFrac = 0.5,
  note = ''
): StreetLightFixture | null {
  const e = net.edges[edgeId];
  if (!e) return null;
  const c = getEdgeCurve(e, net.nodes);
  const pt = c ? quadPoint(c.p0, c.p1, c.p2, tFrac) : { x: e.cx, y: e.cy };
  if (!net.streetLights) net.streetLights = {};
  const nextNum = Object.keys(net.streetLights).length + 101;
  const fix: StreetLightFixture = {
    id: `sl_${Date.now().toString(36)}_${nextNum}`,
    code: `LP-${nextNum}`,
    edgeId,
    x: Math.round(pt.x),
    y: Math.round(pt.y),
    status,
    wattage: 150,
    note,
  };
  net.streetLights[fix.id] = fix;
  return fix;
}

export function exportStreetLightWorkOrderCsv(net: ShirazNetwork, onlyFailed = true): string {
  const bom = '\uFEFF';
  const hdr = 'کد پایه,شناسه معبر,نام معبر,وضعیت,توان (W),X,Y,توضیحات';
  const rows = Object.values(net.streetLights ?? {})
    .filter((f) => (!onlyFailed || f.status !== 'ok'))
    .map((f) => {
      const eName = f.edgeId ? net.edges[f.edgeId]?.name || f.edgeId : '-';
      const stLbl = f.status === 'out' ? 'خاموش' : f.status === 'flicker' ? 'چشمک‌زن/کم‌نور' : 'سالم';
      return `${f.code},${f.edgeId ?? ''},${eName},${stLbl},${f.wattage ?? 150},${f.x},${f.y},${(f.note ?? '').replace(/,/g, ' ')}`;
    });
  return bom + [hdr, ...rows].join('\n');
}

export interface BudgetCandidate {
  id: string;
  kind: 'lighting' | 'asphalt' | 'no_stopping' | 'bollard_repair';
  edgeId: string;
  label: string;
  costToman: number;
  /** Weighted benefit combining crash-risk drop + delay reduction (higher = better priority) */
  benefitScore: number;
  /** Benefit per 100M Toman (BCR efficiency ranking metric) */
  bcrPer100M: number;
  estimatedDays: number;
}

export interface BudgetAllocationResult {
  budgetToman: number;
  spentToman: number;
  remainingToman: number;
  selected: BudgetCandidate[];
  skipped: BudgetCandidate[];
  totalBenefitScore: number;
}

/**
 * Phase P: Capital Budget Allocator (Greedy BCR Knapsack) across lighting, asphalt distress,
 * no-stopping yellow lines on conflicted bus corridors & broken bollard repairs!
 */
export function allocateMunicipalBudget(
  net: ShirazNetwork,
  budgetToman: number,
  crewCount = 2
): BudgetAllocationResult {
  const cands: BudgetCandidate[] = [];
  for (const e of Object.values(net.edges)) {
    const c = getEdgeCurve(e, net.nodes);
    const len = Math.max(20, Math.round(c?.length ?? 120));
    const nm = e.name || e.id;

    // 1. Lighting upgrades / repairs
    if (e.lightingStatus === 'missing' || e.lightingStatus === 'out' || e.lightingStatus === 'dim') {
      const sp = Math.max(15, e.lightingPoleSpacingM ?? 30);
      const poles = Math.max(1, Math.ceil(len / sp));
      const boq = estimateQuickWorkItem(
        e.lightingStatus === 'missing' ? 'street_light_led' : 'street_light_repair',
        e.lightingStatus === 'missing' ? poles : Math.max(1, Math.ceil(poles * (e.lightingStatus === 'out' ? 0.8 : 0.45))),
        { crewCount }
      );
      const benefit = e.lightingStatus === 'missing' ? 90 : e.lightingStatus === 'out' ? 75 : 42;
      cands.push({
        id: `lit_${e.id}`,
        kind: 'lighting',
        edgeId: e.id,
        label: `روشنایی ${nm} (${e.lightingStatus === 'missing' ? 'نصب LED' : 'بازسازی'})`,
        costToman: boq.grandTotalToman,
        benefitScore: benefit,
        bcrPer100M: Number(((benefit / Math.max(1, boq.grandTotalToman)) * 1e8).toFixed(2)),
        estimatedDays: boq.estimatedCalendarDays,
      });
    }

    // 2. Asphalt pavement distress repairs
    const openDist = (e.asphaltDistresses ?? []).filter((d) => !d.repaired);
    if (openDist.length > 0) {
      const patchArea = openDist.filter((d) => ASPHALT_DISTRESS_META[d.type].repairKind === 'patch').reduce((s, d) => s + d.areaM2, 0);
      const resArea = openDist.filter((d) => ASPHALT_DISTRESS_META[d.type].repairKind === 'resurface').reduce((s, d) => s + d.areaM2, 0);
      const bPatch = patchArea > 0 ? estimateQuickWorkItem('asphalt_patch', patchArea, { crewCount }) : null;
      const bRes = resArea > 0 ? estimateQuickWorkItem('asphalt_resurface', resArea, { crewCount }) : null;
      const cost = (bPatch?.grandTotalToman ?? 0) + (bRes?.grandTotalToman ?? 0);
      const days = Number(((bPatch?.estimatedCalendarDays ?? 0) + (bRes?.estimatedCalendarDays ?? 0)).toFixed(1));
      const severeBonus = openDist.some((d) => d.severity === 'severe') ? 28 : 10;
      const benefit = 35 + openDist.length * 14 + severeBonus;
      cands.push({
        id: `asp_${e.id}`,
        kind: 'asphalt',
        edgeId: e.id,
        label: `ترمیم آسفالت ${nm} (${openDist.length} نقطه)`,
        costToman: cost,
        benefitScore: benefit,
        bcrPer100M: Number(((benefit / Math.max(1, cost)) * 1e8).toFixed(2)),
        estimatedDays: days,
      });
    }

    // 3. Broken plastic bollards
    const gapCnt = (e.busLaneSegments ?? []).reduce((s, bl) => s + bl.brokenGapStationsM.length, 0);
    if (gapCnt > 0) {
      const boq = estimateQuickWorkItem('plastic_bollard', gapCnt * 3, { crewCount });
      const benefit = gapCnt * 22;
      cands.push({
        id: `bol_${e.id}`,
        kind: 'bollard_repair',
        edgeId: e.id,
        label: `ترمیم ${gapCnt} گپ بولارد ${nm}`,
        costToman: boq.grandTotalToman,
        benefitScore: benefit,
        bcrPer100M: Number(((benefit / Math.max(1, boq.grandTotalToman)) * 1e8).toFixed(2)),
        estimatedDays: boq.estimatedCalendarDays,
      });
    }
  }

  // 4. Double-parking yellow curb markings on conflicted bus/BRT corridors
  for (const cf of detectCurbTransitConflicts(net)) {
    const c = getEdgeCurve(net.edges[cf.edgeId], net.nodes);
    const len = Math.max(20, Math.round(c?.length ?? 120));
    const boq = estimateQuickWorkItem('no_stopping_yellow', len, { crewCount });
    const benefit = cf.severity === 'severe' ? 68 : 40;
    cands.push({
      id: `ns_${cf.edgeId}`,
      kind: 'no_stopping',
      edgeId: cf.edgeId,
      label: `خط‌کشی زرد دوبل ${cf.edgeName}`,
      costToman: boq.grandTotalToman,
      benefitScore: benefit,
      bcrPer100M: Number(((benefit / Math.max(1, boq.grandTotalToman)) * 1e8).toFixed(2)),
      estimatedDays: boq.estimatedCalendarDays,
    });
  }

  // Rank strictly by BCR efficiency (highest benefit per Toman first!)
  cands.sort((a, b) => b.bcrPer100M - a.bcrPer100M);
  let remaining = Math.max(0, budgetToman);
  const selected: BudgetCandidate[] = [];
  const skipped: BudgetCandidate[] = [];
  for (const cand of cands) {
    if (cand.costToman <= remaining) {
      selected.push(cand);
      remaining -= cand.costToman;
    } else {
      skipped.push(cand);
    }
  }

  return {
    budgetToman,
    spentToman: budgetToman - remaining,
    remainingToman: remaining,
    selected,
    skipped,
    totalBenefitScore: selected.reduce((s, x) => s + x.benefitScore, 0),
  };
}

export function applyBudgetPackage(net: ShirazNetwork, alloc: BudgetAllocationResult): number {
  let applied = 0;
  for (const s of alloc.selected) {
    if (s.kind === 'lighting') {
      const e = net.edges[s.edgeId];
      if (e) { e.lightingStatus = 'good'; applied++; }
    } else if (s.kind === 'asphalt') {
      if (repairEdgeAsphalt(net, s.edgeId) > 0) applied++;
    } else if (s.kind === 'no_stopping') {
      if (applyNoStoppingEnforcement(net, s.edgeId)) applied++;
    } else if (s.kind === 'bollard_repair') {
      const e = net.edges[s.edgeId];
      if (e?.busLaneSegments) {
        e.busLaneSegments.forEach((bl) => { bl.brokenGapStationsM = []; });
        applied++;
      }
    }
  }
  return applied;
}

export interface GanttTaskBar {
  id: string;
  label: string;
  startDay: number;
  endDay: number;
  durationDays: number;
  weekIndex: number;
  crewSlot: number;
  costToman: number;
  shiftMode: 'day' | 'night';
}

export interface ProjectGanttSchedule {
  tasks: GanttTaskBar[];
  totalCalendarDays: number;
  totalWeeks: number;
  shiftMode: 'day' | 'night';
  trafficDisruptionNote: string;
}

/**
 * Builds a multi-crew phased Gantt schedule from a BOQ summary with Day vs Night shift trade-off!
 * Night shift finishes ~20% faster with ~35% less daytime peak traffic disruption.
 */
export function buildProjectGanttSchedule(
  boq: BoqSummary,
  shiftMode: 'day' | 'night' = 'night'
): ProjectGanttSchedule {
  const crews = Math.max(1, boq.crewCount);
  const crewEnd = new Array(crews).fill(0);
  const speedMult = shiftMode === 'night' ? 0.8 : 1.0;
  const tasks: GanttTaskBar[] = [];

  for (const it of boq.items) {
    // Pick earliest available crew slot for balanced parallel scheduling
    let bestSlot = 0;
    for (let c = 1; c < crews; c++) if (crewEnd[c] < crewEnd[bestSlot]) bestSlot = c;
    const dur = Number(Math.max(0.5, it.calendarDays * crews * speedMult).toFixed(1));
    const st = Number(crewEnd[bestSlot].toFixed(1));
    const en = Number((st + dur).toFixed(1));
    crewEnd[bestSlot] = en;
    tasks.push({
      id: it.kind,
      label: it.label,
      startDay: st,
      endDay: en,
      durationDays: dur,
      weekIndex: Math.floor(st / 6) + 1,
      crewSlot: bestSlot + 1,
      costToman: it.subtotalToman,
      shiftMode,
    });
  }
  const totalCalendarDays = Number(Math.max(0, ...crewEnd).toFixed(1));
  return {
    tasks,
    totalCalendarDays,
    totalWeeks: Math.max(1, Math.ceil(totalCalendarDays / 6)),
    shiftMode,
    trafficDisruptionNote:
      shiftMode === 'night'
        ? 'شیفت شبانه (۲۲ تا ۵ صبح): حدود ۲۰٪ سریع‌تر و ۳۵٪ افت کمتر ترافیک روزانه'
        : 'شیفت روزانه: نیازمند طرح انسداد مقطعی و ایمنی اوج بار ترافیکی',
  };
}


export interface EdgePciResult {
  pci: number;
  grade: "عالی" | "خوب" | "متوسط" | "ضعیف" | "بحرانی";
  color: string;
  recommendation: string;
  repairStrategy: "none" | "patch" | "resurface" | "reconstruct";
}

/**
 * Phase Q: Pavement Condition Index (PCI 0..100) inspired by ASTM D6433.
 * Maps active asphalt distress types, severities & surface area fraction to actionable maintenance grades.
 */
export function computeEdgePci(edge: RoadEdge, lenM = 120): EdgePciResult {
  const open = (edge.asphaltDistresses ?? []).filter((d) => !d.repaired);
  const roadArea = Math.max(200, lenM * Math.max(1, edge.lanesForward + edge.lanesBackward) * Math.max(2.8, edge.laneWidth));
  let deduct = 0;
  for (const d of open) {
    const sevW = d.severity === "severe" ? 1.55 : d.severity === "low" ? 0.6 : 1.0;
    const typeW =
      d.type === "pothole" ? 18 :
      d.type === "utility_patch_sink" ? 16 :
      d.type === "alligator_crack" ? 14 :
      d.type === "rutting" ? 12 : 8;
    const areaBonus = Math.min(18, (d.areaM2 / roadArea) * 280);
    deduct += typeW * sevW + areaBonus;
  }
  const pci = Math.max(0, Math.min(100, Math.round(100 - deduct)));
  if (pci >= 85) return { pci, grade: "عالی", color: "#16a34a", recommendation: "نگهداری پیشگیرانه", repairStrategy: "none" };
  if (pci >= 70) return { pci, grade: "خوب", color: "#65a30d", recommendation: "درزگیری و لکه‌گیری جزئی", repairStrategy: "patch" };
  if (pci >= 55) return { pci, grade: "متوسط", color: "#eab308", recommendation: "لکه‌گیری هدفمند یا ترمیم موضعی", repairStrategy: "patch" };
  if (pci >= 40) return { pci, grade: "ضعیف", color: "#f97316", recommendation: "روکش آسفالت گرم توصیه می‌شود", repairStrategy: "resurface" };
  return { pci, grade: "بحرانی", color: "#dc2626", recommendation: "تراش و روکش کامل / بازسازی فوری", repairStrategy: "reconstruct" };
}

export interface PavementLifecycleForecast {
  currentPci: number;
  pci6m: number;
  pci12m: number;
  heavyLoadFactor: number;
  esalOverloadMult: number;
  freightCorridorName?: string;
  costNowToman: number;
  costDelayed12mToman: number;
  delayPenaltyToman: number;
}

/**
 * Phase Q + Phase AD: Traffic-load deterioration forecast over 6 & 12 months based on heavy-vehicle share
 * AND real permitted/overloaded axle ESAL (AASHTO 4th-power law `(axle / 8.2)^4`) + FreightCorridor link.
 */
export function forecastPavementLifecycle(
  edge: RoadEdge,
  lenM = 120,
  freightCtx?: { net?: ShirazNetwork }
): PavementLifecycleForecast {
  const cur = computeEdgePci(edge, lenM);
  const flowPerHr = Math.max(10, (edge.spawnRateForward ?? 0) + (edge.spawnRateBackward ?? 0));
  const heavyShare = (edge.vehicleMix?.bus ?? 0.03) + (edge.vehicleMix?.truck ?? 0.02);
  const esal = freightCtx?.net ? computeFreightAxleEsalFactor(freightCtx.net, edge.id) : null;
  const esalOverloadMult = esal ? Math.max(0.85, Math.min(3.5, esal.esalFactor)) : 1.0;
  // Heavy vehicles + axle overload dominate pavement fatigue damage (AASHTO ESAL proxy)
  const heavyLoadFactor = Number(
    (1 + (flowPerHr / 300) * 0.45 + heavyShare * 8.5 * esalOverloadMult).toFixed(2)
  );
  const annualDrop = Math.round((7 + (100 - cur.pci) * 0.22) * Math.min(3.6, heavyLoadFactor));
  const pci6m = Math.max(5, Math.round(cur.pci - annualDrop * 0.5));
  const pci12m = Math.max(5, Math.round(cur.pci - annualDrop));

  const open = (edge.asphaltDistresses ?? []).filter((d) => !d.repaired);
  const patchNowArea = open.filter((d) => ASPHALT_DISTRESS_META[d.type].repairKind === "patch").reduce((s, d) => s + d.areaM2, 0);
  const resNowArea = open.filter((d) => ASPHALT_DISTRESS_META[d.type].repairKind === "resurface").reduce((s, d) => s + d.areaM2, 0);
  const nowBoq =
    (patchNowArea > 0 ? estimateQuickWorkItem("asphalt_patch", patchNowArea).grandTotalToman : 0) +
    (resNowArea > 0 ? estimateQuickWorkItem("asphalt_resurface", resNowArea).grandTotalToman : 0);

  // Delayed 12m: if PCI drops below 55, patch escalates to partial/full resurfacing (~2.2×–3.8× higher!)
  const roadArea = Math.max(60, lenM * Math.max(1, edge.lanesForward) * 3.3);
  const delayedCost =
    nowBoq === 0
      ? 0
      : pci12m < 55
      ? Math.max(Math.round(nowBoq * 2.1), estimateQuickWorkItem("asphalt_resurface", Math.min(roadArea, Math.max(40, (patchNowArea + resNowArea) * 2.8))).grandTotalToman)
      : Math.round(nowBoq * 1.45);

  return {
    currentPci: cur.pci,
    pci6m,
    pci12m,
    heavyLoadFactor,
    esalOverloadMult: Number(esalOverloadMult.toFixed(2)),
    freightCorridorName: esal?.corridorName,
    costNowToman: nowBoq,
    costDelayed12mToman: delayedCost,
    delayPenaltyToman: Math.max(0, delayedCost - nowBoq),
  };
}

export function addInfraDefect(
  net: ShirazNetwork,
  edgeId: string,
  kind: InfraDefectKind,
  stationFrac = 0.5,
  note = ""
): InfraDefectRecord | null {
  const e = net.edges[edgeId];
  if (!e) return null;
  const c = getEdgeCurve(e, net.nodes);
  const len = Math.max(20, Math.round(c?.length ?? 120));
  const rec: InfraDefectRecord = {
    id: `inf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    kind,
    stationM: Math.max(0, Math.min(len, Math.round(len * stationFrac))),
    note,
  };
  if (!e.infraDefects) e.infraDefects = [];
  e.infraDefects.push(rec);
  return rec;
}

export function resolveEdgeInfraDefects(net: ShirazNetwork, edgeId: string): number {
  const e = net.edges[edgeId];
  if (!e?.infraDefects?.length) return 0;
  let fixed = 0;
  for (const inf of e.infraDefects) {
    if (!inf.resolved) { inf.resolved = true; fixed++; }
  }
  return fixed;
}

/**
 * Shared physics helper for clogged drainage grates (rain curb ponding) & tree/billboard sign obstructions!
 */
export function getEdgeInfraDefectEffect(
  edge: RoadEdge,
  stationM: number,
  laneIndex: number,
  isWetOrFlooded: boolean
): { speedMult: number; dodgeLatM: number; obstructed: boolean } {
  const list = edge.infraDefects;
  if (!list || list.length === 0) return { speedMult: 1.0, dodgeLatM: 0, obstructed: false };
  let mult = 1.0;
  let dodge = 0;
  let obstructed = false;
  for (const inf of list) {
    if (inf.resolved) continue;
    if (Math.abs(stationM - inf.stationM) > 28) continue;
    if (inf.kind === "clogged_grate" && isWetOrFlooded && laneIndex === 0) {
      mult = Math.min(mult, 0.58);
      dodge = -0.7;
      obstructed = true;
    } else if (inf.kind === "tree_sign_block" || inf.kind === "billboard_block") {
      mult = Math.min(mult, 0.84);
      obstructed = true;
    }
  }
  return { speedMult: mult, dodgeLatM: dodge, obstructed };
}

export function exportGanttCsv(gantt: ProjectGanttSchedule): string {
  const bom = "\uFEFF";
  const hdr = "شرح عملیات,شماره اکیپ,هفته,روز شروع,روز پایان,مدت (روز),شیفت,هزینه (تومان)";
  const rows = gantt.tasks.map((t) =>
    [t.label, t.crewSlot, t.weekIndex, t.startDay, t.endDay, t.durationDays, t.shiftMode === "night" ? "شبانه" : "روزانه", t.costToman].join(",")
  );
  return bom + [hdr, ...rows].join("\n");
}

export function buildPrintableGanttHtml(gantt: ProjectGanttSchedule): string {
  const maxD = Math.max(1, gantt.totalCalendarDays);
  const rows = gantt.tasks
    .map(
      (t) => `<tr><td>${t.label}</td><td>اکیپ ${t.crewSlot}</td><td>هفته ${t.weekIndex}</td><td>${t.startDay} تا ${t.endDay}</td><td><div style="background:#e2e8f0;height:14px;position:relative;border-radius:4px"><div style="position:absolute;left:${((t.startDay / maxD) * 100).toFixed(1)}%;width:${Math.max(4, (t.durationDays / maxD) * 100).toFixed(1)}%;height:14px;background:${t.shiftMode === "night" ? "#4338ca" : "#d97706"};border-radius:4px"></div></div></td></tr>`
    )
    .join("");
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>برنامه زمان‌بندی گانت</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}</style></head><body><h2>برنامه زمان‌بندی اجرایی (گانت) — ${gantt.shiftMode === "night" ? "شیفت شبانه" : "شیفت روزانه"}</h2><p>مدت کل: <b>${gantt.totalCalendarDays} روز کاری (${gantt.totalWeeks} هفته)</b> — ${gantt.trafficDisruptionNote}</p><table><thead><tr><th>شرح فعالیت</th><th>اکیپ</th><th>فاز</th><th>بازه زمانی</th><th>نمودار گانت</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

export function buildPrintableBudgetHtml(alloc: BudgetAllocationResult): string {
  const rows = alloc.selected
    .map((s) => `<tr><td>${s.label}</td><td>${(s.costToman / 1e6).toFixed(1)} م.ت</td><td>${s.benefitScore}</td><td><b>${s.bcrPer100M}</b></td><td>${s.estimatedDays} روز</td></tr>`)
    .join("");
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش تخصیص بهینه بودجه</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#eef2ff}</style></head><body><h2>گزارش بسته بهینه سرمایه‌گذاری ترافیکی (روش BCR)</h2><p>سقف بودجه: <b>${(alloc.budgetToman / 1e6).toFixed(1)} م.ت</b> | هزینه انتخاب‌شده: <b>${(alloc.spentToman / 1e6).toFixed(1)} م.ت</b> | باقیمانده: <b>${(alloc.remainingToman / 1e6).toFixed(1)} م.ت</b> | مجموع امتیاز فایده: <b>${alloc.totalBenefitScore}</b></p><table><thead><tr><th>عنوان پروژه</th><th>هزینه</th><th>امتیاز فایده</th><th>نسبت BCR</th><th>زمان اجرا</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}


export interface CityPciAuditRow {
  edgeId: string;
  edgeName: string;
  pci: number;
  grade: EdgePciResult["grade"];
  openDistresses: number;
  openInfraDefects: number;
  lightingStatus: string;
  delayPenaltyToman: number;
  x: number;
  y: number;
}

/** Phase R: City-wide PCI & Infrastructure Audit ranked by lowest PCI & highest delay penalty. */
export function auditCityPavementAndInfra(net: ShirazNetwork): CityPciAuditRow[] {
  const rows: CityPciAuditRow[] = [];
  for (const e of Object.values(net.edges)) {
    const c = getEdgeCurve(e, net.nodes);
    const len = Math.max(20, Math.round(c?.length ?? 120));
    const pci = computeEdgePci(e, len);
    const openDist = (e.asphaltDistresses ?? []).filter((d) => !d.repaired).length;
    const openInf = (e.infraDefects ?? []).filter((x) => !x.resolved).length;
    const litBad = e.lightingStatus === "missing" || e.lightingStatus === "out" || e.lightingStatus === "dim";
    if (openDist === 0 && openInf === 0 && !litBad) continue;
    const lf = forecastPavementLifecycle(e, len, { net });
    rows.push({
      edgeId: e.id,
      edgeName: e.name || e.id,
      pci: pci.pci,
      grade: pci.grade,
      openDistresses: openDist,
      openInfraDefects: openInf,
      lightingStatus: e.lightingStatus ?? "good",
      delayPenaltyToman: lf.delayPenaltyToman,
      x: Math.round(e.cx),
      y: Math.round(e.cy),
    });
  }
  return rows.sort((a, b) => a.pci - b.pci || b.delayPenaltyToman - a.delayPenaltyToman);
}

export function exportCityPciCsv(rows: CityPciAuditRow[]): string {
  const bom = "\uFEFF";
  const hdr = "نام معبر,PCI,وضعیت,خرابی آسفالت,نقص زیرساخت,روشنایی,جریمه تأخیر ۱۲ماه (تومان)";
  const lines = rows.map((r) => `${r.edgeName},${r.pci},${r.grade},${r.openDistresses},${r.openInfraDefects},${r.lightingStatus},${r.delayPenaltyToman}`);
  return bom + [hdr, ...lines].join("\n");
}

export function addMaintenanceLogEntry(
  net: ShirazNetwork,
  entry: Omit<MaintenanceLogEntry, "id" | "createdAt">
): MaintenanceLogEntry {
  const rec: MaintenanceLogEntry = {
    ...entry,
    id: `mlog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    createdAt: new Date().toISOString(),
  };
  if (!net.maintenanceLog) net.maintenanceLog = [];
  net.maintenanceLog.unshift(rec);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("shiraz_maint_log_v1", JSON.stringify(net.maintenanceLog.slice(0, 200)));
    }
  } catch { /* ignore */ }
  return rec;
}

export interface CorridorRehabComparison {
  edgeId: string;
  edgeName: string;
  speedBeforeKmh: number;
  speedAfterKmh: number;
  speedGainPct: number;
  rehabCostToman: number;
  annualTimeValueSavedToman: number;
  paybackMonths: number;
}

/**
 * Phase R: Corridor Rehab A/B Test comparing current damaged/unlit/clogged edge vs fully repaired edge!
 * Runs a fast 2-pass TrafficSimEngine benchmark and estimates real ROI payback period in months.
 */
export function compareCorridorRehab(net: ShirazNetwork, edgeId: string): CorridorRehabComparison | null {
  const e = net.edges[edgeId];
  if (!e) return null;
  const c = getEdgeCurve(e, net.nodes);
  const len = Math.max(40, Math.round(c?.length ?? 200));
  const boq = estimateEdgeBoq(e, len, { includeBaselineMarkings: false });

  const runCorridor = (repaired: boolean) => {
    let sum = 0;
    const passes = 2;
    for (let p = 0; p < passes; p++) {
      const mini: ShirazNetwork = JSON.parse(JSON.stringify({
        id: "ab_rehab", name: "ab", description: "",
        timeOfDay: net.timeOfDay ?? "day", weather: net.weather ?? "clear",
        nodes: {
          n0: { id: "n0", x: 0, y: 0, elevation: 0, kind: "portal", control: "none" },
          n1: { id: "n1", x: len, y: 0, elevation: 0, kind: "portal", control: "none" },
        },
        edges: {
          e0: {
            ...e, id: "e0", fromNodeId: "n0", toNodeId: "n1", cx: len * 0.5, cy: 0,
            spawnRateForward: Math.max(300, e.spawnRateForward || 480),
            spawnRateBackward: 0,
          },
        },
        buildings: {}, injectors: {}, terrain: [], labels: [],
        budgetSpent: 0, layers: net.layers, layerOrder: net.layerOrder,
        islands: {}, dualMedians: {}, engineeringGroups: {},
      }));
      if (repaired) {
        const te = mini.edges.e0;
        te.lightingStatus = "good";
        te.asphaltDistresses = (te.asphaltDistresses ?? []).map((d) => ({ ...d, repaired: true }));
        te.infraDefects = (te.infraDefects ?? []).map((x) => ({ ...x, resolved: true }));
      }
      const eng = new TrafficSimEngine(mini);
      let s = 0, n = 0;
      for (let i = 0; i < 360; i++) {
        eng.step(0.1);
        const m = eng.getMetrics();
        if (i > 90 && m.avgSpeedKmh > 0) { s += m.avgSpeedKmh; n++; }
      }
      sum += s / Math.max(1, n);
    }
    return Number((sum / passes).toFixed(1));
  };

  const speedBeforeKmh = runCorridor(false);
  const speedAfterKmh = runCorridor(true);
  const speedGainPct = speedBeforeKmh > 0 ? Number((((speedAfterKmh - speedBeforeKmh) / speedBeforeKmh) * 100).toFixed(1)) : 0;

  // Indicative Shiraz VOT: 95,000 Toman/veh-hr × 10 peak-equivalent hrs/day × 300 days/yr
  const dailyVeh = Math.max(300, e.spawnRateForward || 480) * 10;
  const hrsBefore = len / Math.max(5000, speedBeforeKmh * 1000);
  const hrsAfter = len / Math.max(5000, speedAfterKmh * 1000);
  const annualHrsSaved = Math.max(0, (hrsBefore - hrsAfter) * dailyVeh * 300);
  const annualTimeValueSavedToman = Math.round(annualHrsSaved * 95000);
  const paybackMonths =
    annualTimeValueSavedToman > 0 && boq.grandTotalToman > 0
      ? Number(((boq.grandTotalToman / annualTimeValueSavedToman) * 12).toFixed(1))
      : 0;

  return {
    edgeId,
    edgeName: e.name || edgeId,
    speedBeforeKmh,
    speedAfterKmh,
    speedGainPct,
    rehabCostToman: boq.grandTotalToman,
    annualTimeValueSavedToman,
    paybackMonths,
  };
}
