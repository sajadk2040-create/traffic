import { getEdgeCurve, quadPoint, sToT } from './geometry';
import { getActiveTenantId } from './permitPayments';
import type {
  ServiceFacility,
  ServiceFacilityKind,
  ServiceFacilityStatus,
  ShirazNetwork,
} from './types';

export interface FacilityKindMeta {
  label: string;
  group: 'inspection' | 'fuel' | 'ev' | 'support';
  defaultBays: number;
  defaultServiceMin: number;
  defaultInternalCap: number;
  defaultDemandVehHr: number;
  badgeCls: string;
}

export const SERVICE_FACILITY_META: Record<ServiceFacilityKind, FacilityKindMeta> = {
  inspection_light: {
    label: 'معاینه فنی سبک',
    group: 'inspection',
    defaultBays: 4,
    defaultServiceMin: 18,
    defaultInternalCap: 16,
    defaultDemandVehHr: 12,
    badgeCls: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  inspection_heavy: {
    label: 'معاینه فنی سنگین/دیزل',
    group: 'inspection',
    defaultBays: 2,
    defaultServiceMin: 32,
    defaultInternalCap: 10,
    defaultDemandVehHr: 4,
    badgeCls: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  },
  inspection_cng: {
    label: 'تست هیدرواستاتیک مخزن CNG',
    group: 'inspection',
    defaultBays: 2,
    defaultServiceMin: 28,
    defaultInternalCap: 10,
    defaultDemandVehHr: 5,
    badgeCls: 'bg-teal-100 text-teal-900 border-teal-300',
  },
  fuel_gasoline: {
    label: 'جایگاه بنزین',
    group: 'fuel',
    defaultBays: 8,
    defaultServiceMin: 3.5,
    defaultInternalCap: 18,
    defaultDemandVehHr: 120,
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  fuel_diesel: {
    label: 'جایگاه گازوئیل (سنگین)',
    group: 'fuel',
    defaultBays: 4,
    defaultServiceMin: 6,
    defaultInternalCap: 10,
    defaultDemandVehHr: 32,
    badgeCls: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  fuel_cng: {
    label: 'جایگاه CNG',
    group: 'fuel',
    defaultBays: 6,
    defaultServiceMin: 7,
    defaultInternalCap: 12,
    defaultDemandVehHr: 52,
    badgeCls: 'bg-cyan-100 text-cyan-900 border-cyan-300',
  },
  ev_charging: {
    label: 'ایستگاه شارژ سریع EV',
    group: 'ev',
    defaultBays: 6,
    defaultServiceMin: 28,
    defaultInternalCap: 6,
    defaultDemandVehHr: 10,
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  park_and_ride: {
    label: 'پارکینگ طبقاتی / Park & Ride',
    group: 'support',
    defaultBays: 120,
    defaultServiceMin: 180,
    defaultInternalCap: 120,
    defaultDemandVehHr: 34,
    badgeCls: 'bg-slate-200 text-slate-900 border-slate-300',
  },
  wim_scale: {
    label: 'باسکول کنترل تناژ محور (WIM)',
    group: 'support',
    defaultBays: 2,
    defaultServiceMin: 2,
    defaultInternalCap: 8,
    defaultDemandVehHr: 42,
    badgeCls: 'bg-purple-100 text-purple-900 border-purple-300',
  },
  transit_depot: {
    label: 'دپو / توقفگاه شبانه ناوگان',
    group: 'support',
    defaultBays: 40,
    defaultServiceMin: 360,
    defaultInternalCap: 40,
    defaultDemandVehHr: 6,
    badgeCls: 'bg-blue-100 text-blue-900 border-blue-300',
  },
  impound_tow: {
    label: 'پارکینگ توقیفی / پایگاه جرثقیل',
    group: 'support',
    defaultBays: 30,
    defaultServiceMin: 240,
    defaultInternalCap: 30,
    defaultDemandVehHr: 5,
    badgeCls: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  fire_ems: {
    label: 'ایستگاه آتش‌نشانی / اورژانس',
    group: 'support',
    defaultBays: 4,
    defaultServiceMin: 20,
    defaultInternalCap: 4,
    defaultDemandVehHr: 3,
    badgeCls: 'bg-red-100 text-red-900 border-red-300',
  },
};

export interface FacilityQueueEval {
  capacityVehHr: number;
  utilization: number;
  queueVeh: number;
  overflowToRoadVeh: number;
  estimatedWaitMin: number;
  derivedStatus: ServiceFacilityStatus;
  intersectionConflictRisk: boolean;
}

/**
 * Deterministic queueing & spillback evaluation linking bays, service time & internal yard capacity.
 */
export function evaluateFacilityQueue(f: ServiceFacility, edgeLengthM = 400): FacilityQueueEval {
  if (f.status === 'closed' || f.activeBays <= 0) {
    return {
      capacityVehHr: 0,
      utilization: f.currentDemandVehHr > 0 ? 9.9 : 0,
      queueVeh: Math.min(40, Math.round(f.currentDemandVehHr * 0.25)),
      overflowToRoadVeh: Math.max(0, Math.round(f.currentDemandVehHr * 0.25) - 2),
      estimatedWaitMin: 99,
      derivedStatus: 'closed',
      intersectionConflictRisk: f.currentDemandVehHr > 0,
    };
  }

  const effectiveServiceMin =
    f.status === 'low_pressure_cng' ? f.avgServiceMin * 1.65 : f.avgServiceMin;
  const capacityVehHr = Math.max(1, (f.activeBays * 60) / Math.max(0.5, effectiveServiceMin));
  const utilization = Number((f.currentDemandVehHr / capacityVehHr).toFixed(2));

  // Smooth queue estimate including overload spillback
  let queueVeh = 0;
  if (utilization < 0.7) {
    queueVeh = Math.round(utilization * Math.min(f.activeBays, 6) * 0.8);
  } else if (utilization <= 1.0) {
    queueVeh = Math.round(Math.pow(utilization, 3) * f.internalQueueCap * 0.9);
  } else {
    queueVeh = Math.round(f.internalQueueCap + (f.currentDemandVehHr - capacityVehHr) * 0.45);
  }

  const overflowToRoadVeh = Math.max(0, queueVeh - f.internalQueueCap);
  const estimatedWaitMin = Math.max(
    1,
    Math.round((queueVeh / Math.max(1, capacityVehHr)) * 60 + effectiveServiceMin),
  );

  const derivedStatus: ServiceFacilityStatus =
    f.status === 'low_pressure_cng'
      ? 'low_pressure_cng'
      : overflowToRoadVeh > 0
      ? 'spillback'
      : utilization >= 0.78
      ? 'busy'
      : 'normal';

  const nearEnd = f.stationM < 65 || f.stationM > Math.max(65, edgeLengthM - 65);
  const intersectionConflictRisk = overflowToRoadVeh > 0 && nearEnd;

  return {
    capacityVehHr: Math.round(capacityVehHr),
    utilization,
    queueVeh,
    overflowToRoadVeh,
    estimatedWaitMin,
    derivedStatus,
    intersectionConflictRisk,
  };
}

export function createServiceFacility(
  net: ShirazNetwork,
  input: {
    kind: ServiceFacilityKind;
    name: string;
    edgeId: string;
    stationM?: number;
    totalBays?: number;
    activeBays?: number;
    avgServiceMin?: number;
    internalQueueCap?: number;
    currentDemandVehHr?: number;
    tankerWindowHours?: string;
    notes?: string;
  },
): ServiceFacility | null {
  const edge = net.edges[input.edgeId];
  if (!edge) return null;
  const curve = getEdgeCurve(edge, net.nodes);
  if (!curve || curve.length <= 0) return null;

  const meta = SERVICE_FACILITY_META[input.kind];
  const st = Math.max(0, Math.min(curve.length, input.stationM ?? curve.length * 0.5));
  const pt = quadPoint(curve.p0, curve.p1, curve.p2, sToT(curve, st));
  const totalBays = Math.max(1, input.totalBays ?? meta.defaultBays);
  const activeBays = Math.max(0, Math.min(totalBays, input.activeBays ?? totalBays));

  const rec: ServiceFacility = {
    id: `fac_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: getActiveTenantId(net),
    kind: input.kind,
    name: input.name.trim() || meta.label,
    edgeId: edge.id,
    stationM: Math.round(st),
    x: pt.x,
    y: pt.y,
    totalBays,
    activeBays,
    avgServiceMin: input.avgServiceMin ?? meta.defaultServiceMin,
    internalQueueCap: input.internalQueueCap ?? meta.defaultInternalCap,
    currentDemandVehHr: input.currentDemandVehHr ?? meta.defaultDemandVehHr,
    status: 'normal',
    cngHydroTestSupported: input.kind === 'inspection_cng',
    tankerWindowHours:
      input.tankerWindowHours ??
      (input.kind === 'fuel_gasoline' || input.kind === 'fuel_diesel' ? '۲۳:۰۰ تا ۰۵:۰۰' : undefined),
    passRatePct: meta.group === 'inspection' ? 78 : undefined,
    notes: input.notes?.trim(),
  };

  net.serviceFacilities = net.serviceFacilities ?? {};
  net.serviceFacilities[rec.id] = rec;
  return rec;
}

/**
 * Winter CNG pressure crisis: shifts CNG stations into `low_pressure_cng` and spills excess
 * demand to nearby gasoline stations! Fully reversible when `active === false`.
 */
export function toggleWinterCngPressureDrop(
  net: ShirazNetwork,
  active: boolean,
): { affectedCngCount: number; shiftedVehHr: number } {
  const tid = getActiveTenantId(net);
  const list = Object.values(net.serviceFacilities ?? {}).filter((f) => f.tenantId === tid);
  const cngList = list.filter((f) => f.kind === 'fuel_cng');
  const gasList = list.filter((f) => f.kind === 'fuel_gasoline');
  let shiftedVehHr = 0;

  for (const f of cngList) {
    if (active) {
      f.status = 'low_pressure_cng';
      f.activeBays = Math.max(1, Math.ceil(f.totalBays * 0.6));
      shiftedVehHr += Math.round(f.currentDemandVehHr * 0.3);
    } else {
      f.status = 'normal';
      f.activeBays = f.totalBays;
    }
  }
  if (gasList.length > 0 && cngList.length > 0) {
    const share = active
      ? Math.round(shiftedVehHr / gasList.length)
      : -Math.round(cngList.reduce((s, f) => s + f.currentDemandVehHr * 0.3, 0) / gasList.length);
    for (const g of gasList) {
      g.currentDemandVehHr = Math.max(20, g.currentDemandVehHr + share);
    }
  }
  return { affectedCngCount: cngList.length, shiftedVehHr };
}

/**
 * Directly updates `permit.inspectionExpiryMs` in `net.fleetPermits` when a vehicle passes inspection!
 */
export function recordInspectionPass(
  net: ShirazNetwork,
  permitId: string,
  addMonths = 12,
): { ok: boolean; newInspectionExpiryIso?: string } {
  const pm = net.fleetPermits?.[permitId];
  if (!pm) return { ok: false };
  const baseMs = Math.max(Date.now(), pm.inspectionExpiryMs);
  pm.inspectionExpiryMs = baseMs + addMonths * 30 * 86_400_000;
  return { ok: true, newInspectionExpiryIso: new Date(pm.inspectionExpiryMs).toISOString().slice(0, 10) };
}

/**
 * Navigator helper: finds the nearest open facility of a kind weighted by estimated wait time
 * (prevents routing every driver to one overloaded station!).
 */
export function findNearestLeastCrowdedFacility(
  net: ShirazNetwork,
  kind: ServiceFacilityKind,
  refX: number,
  refY: number,
): { facility: ServiceFacility; distanceM: number; eval: FacilityQueueEval } | null {
  const tid = getActiveTenantId(net);
  const candidates = Object.values(net.serviceFacilities ?? {}).filter(
    (f) => f.tenantId === tid && f.kind === kind && f.status !== 'closed' && f.activeBays > 0,
  );
  let best: { facility: ServiceFacility; distanceM: number; eval: FacilityQueueEval; score: number } | null = null;
  for (const f of candidates) {
    const d = Math.round(Math.hypot(f.x - refX, f.y - refY));
    const ev = evaluateFacilityQueue(f);
    // Score combines distance + wait penalty (1 min wait ≈ 180m detour)
    const score = d + ev.estimatedWaitMin * 180 + ev.overflowToRoadVeh * 90;
    if (!best || score < best.score) {
      best = { facility: f, distanceM: d, eval: ev, score };
    }
  }
  return best ? { facility: best.facility, distanceM: best.distanceM, eval: best.eval } : null;
}

export function seedDemoShirazFacilities(net: ShirazNetwork): number {
  const edgeIds = Object.keys(net.edges);
  if (edgeIds.length === 0) return 0;
  const pick = (i: number) => edgeIds[i % edgeIds.length];

  const demos: Array<Parameters<typeof createServiceFacility>[1]> = [
    { kind: 'inspection_light', name: 'مرکز معاینه فنی خودروهای سبک (نمونه)', edgeId: pick(0), totalBays: 4, activeBays: 3, currentDemandVehHr: 13 },
    { kind: 'inspection_heavy', name: 'مرکز معاینه فنی سنگین و دیزل', edgeId: pick(2), totalBays: 2, activeBays: 2, currentDemandVehHr: 5 },
    { kind: 'inspection_cng', name: 'مرکز تست هیدرواستاتیک مخزن CNG', edgeId: pick(4), totalBays: 2, activeBays: 2, currentDemandVehHr: 6 },
    { kind: 'fuel_gasoline', name: 'جایگاه بنزین مرکزی', edgeId: pick(6), totalBays: 8, activeBays: 8, currentDemandVehHr: 145 },
    { kind: 'fuel_cng', name: 'جایگاه CNG شریانی (مستعد صف)', edgeId: pick(8), stationM: 35, totalBays: 6, activeBays: 5, currentDemandVehHr: 68 },
    { kind: 'fuel_cng', name: 'جایگاه CNG کمربندی (خلوت)', edgeId: pick(10), totalBays: 8, activeBays: 8, currentDemandVehHr: 32 },
    { kind: 'ev_charging', name: 'ایستگاه شارژ سریع برقی EV', edgeId: pick(12), totalBays: 6, activeBays: 6, currentDemandVehHr: 11 },
    { kind: 'park_and_ride', name: 'پارکینگ Park & Ride مترو', edgeId: pick(14), totalBays: 160, activeBays: 160, currentDemandVehHr: 42 },
    { kind: 'wim_scale', name: 'باسکول محور WIM ورودی شهر', edgeId: pick(16), totalBays: 2, activeBays: 2, currentDemandVehHr: 48 },
    { kind: 'fire_ems', name: 'ایستگاه آتش‌نشانی و اورژانس', edgeId: pick(18), totalBays: 4, activeBays: 4, currentDemandVehHr: 2 },
  ];

  let added = 0;
  for (const d of demos) {
    if (createServiceFacility(net, d)) added++;
  }
  return added;
}
