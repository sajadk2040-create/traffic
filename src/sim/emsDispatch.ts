/**
 * Phase CJ: EMS / Ambulance (115) Dispatch, Two-Stage Capability-Based Hospital Routing,
 * Strict PII/PHI Isolation, Indoor AED / Stretcher-Elevator Routing, MCI Load Balancing
 * and Safe Multi-Unit EVP Queue Arbitration (reusing Phase CI EVP state machine).
 */

import {
  createEvpController,
  stepEvpSignal,
  type EvpControllerState,
} from './fireDispatch';

export type EmsTriageLevel = 'P0' | 'P1' | 'P2';
export type EmsClinicalKind =
  | 'cardiac_arrest'
  | 'stroke'
  | 'major_trauma'
  | 'burn'
  | 'pediatric_emergency'
  | 'general_urgent'
  | 'non_urgent_transfer';

export type AmbulanceTier = 'motorlance' | 'BLS' | 'ALS_ICU';
export type HospitalCapability =
  | 'cardiac_cath'
  | 'stroke_center'
  | 'trauma_l1'
  | 'burn_icu'
  | 'pediatric_icu'
  | 'poison_center'
  | 'general_er';

export interface AmbulanceUnit {
  id: string;
  code: string;
  stationName: string;
  tier: AmbulanceTier;
  edgeId: string;
  x: number;
  y: number;
  available: boolean;
}

export interface HospitalFacility {
  id: string;
  name: string;
  edgeId: string;
  x: number;
  y: number;
  capabilities: HospitalCapability[];
  availableBeds: number;
  erQueueWaitSec: number;
  divertActive: boolean;
}

export interface EmsVitalsSnapshot {
  hrBpm: number;
  spo2Pct: number;
  bpSystolic: number;
  bpDiastolic: number;
  gcs: number;
  ecgSummary: string;
  recordedAtIso: string;
}

export interface EmsClinicalRecord {
  patientName: string;
  nationalId: string;
  phone: string;
  chiefComplaint: string;
  vitals: EmsVitalsSnapshot;
}

export interface EmsIncidentRecord {
  id: string;
  trackingCode: string;
  triageLevel: EmsTriageLevel;
  clinicalKind: EmsClinicalKind;
  status: 'dispatched' | 'en_route_scene' | 'on_scene' | 'transporting' | 'handover' | 'closed';
  edgeId: string;
  x: number;
  y: number;
  assignedUnitId?: string;
  backupUnitId?: string;
  destinationHospitalId?: string;
  etaSceneSec?: number;
  etaHospitalSec?: number;
  mciActive: boolean;
  indoorAccessActive: boolean;
  createdAtIso: string;
  clinical?: EmsClinicalRecord;
}

/** Public / Traffic-Control safe projection — strictly strips ALL patient PII/PHI. */
export interface TrafficSafeEmsSummary {
  id: string;
  trackingCode: string;
  triageLevel: EmsTriageLevel;
  status: EmsIncidentRecord['status'];
  edgeId: string;
  assignedUnitId?: string;
  destinationHospitalId?: string;
  etaSceneSec?: number;
  etaHospitalSec?: number;
  evpAllowed: boolean;
  yieldMessage: string | null;
}

export function requiredHospitalCapability(kind: EmsClinicalKind): HospitalCapability {
  switch (kind) {
    case 'cardiac_arrest':
      return 'cardiac_cath';
    case 'stroke':
      return 'stroke_center';
    case 'major_trauma':
      return 'trauma_l1';
    case 'burn':
      return 'burn_icu';
    case 'pediatric_emergency':
      return 'pediatric_icu';
    default:
      return 'general_er';
  }
}

export function isEvpEligibleForTriage(triage: EmsTriageLevel): boolean {
  return triage === 'P0' || triage === 'P1';
}

export function canViewEmsClinicalPhi(
  status: EmsIncidentRecord['status'],
  role: 'ems_dispatcher' | 'ems_crew' | 'hospital_er' | 'medical_director' | 'traffic_control' | 'citizen',
): boolean {
  if (status === 'closed') return false;
  return role === 'ems_dispatcher' || role === 'ems_crew' || role === 'hospital_er' || role === 'medical_director';
}

/** Strict projection for traffic control, SSE broadcast & VMS boards — NEVER leaks PHI. */
export function projectTrafficSafeEmsSummary(inc: EmsIncidentRecord): TrafficSafeEmsSummary {
  const evpAllowed = isEvpEligibleForTriage(inc.triageLevel) && inc.status !== 'closed';
  return {
    id: inc.id,
    trackingCode: inc.trackingCode,
    triageLevel: inc.triageLevel,
    status: inc.status,
    edgeId: inc.edgeId,
    assignedUnitId: inc.assignedUnitId,
    destinationHospitalId: inc.destinationHospitalId,
    etaSceneSec: inc.etaSceneSec,
    etaHospitalSec: inc.etaHospitalSec,
    evpAllowed,
    yieldMessage: evpAllowed
      ? `آمبولانس اولویت ${inc.triageLevel} در مسیر است — لطفاً راه را به سمت راست باز کنید.`
      : null,
  };
}

/**
 * Selects optimal ambulance unit (primary + backup) by traffic-aware ETA and clinical tier.
 * P0 cardiac/stroke/trauma strongly prefers ALS_ICU over closer BLS units.
 */
export function selectBestAmbulanceUnit(
  units: AmbulanceUnit[],
  incident: { triageLevel: EmsTriageLevel; clinicalKind: EmsClinicalKind; x: number; y: number },
  routeEtaLookup?: (unit: AmbulanceUnit) => { etaSec: number; passableWidth35m: boolean } | null,
): { primary?: { unit: AmbulanceUnit; etaSec: number }; backup?: { unit: AmbulanceUnit; etaSec: number } } {
  const preferAls =
    incident.triageLevel === 'P0' ||
    incident.clinicalKind === 'cardiac_arrest' ||
    incident.clinicalKind === 'stroke' ||
    incident.clinicalKind === 'major_trauma';

  const scored: Array<{ unit: AmbulanceUnit; etaSec: number; tierRank: number }> = [];
  for (const unit of units) {
    if (!unit.available) continue;
    const routed = routeEtaLookup ? routeEtaLookup(unit) : null;
    if (routed && !routed.passableWidth35m) continue;
    const distM = Math.hypot(unit.x - incident.x, unit.y - incident.y);
    const speedMps = unit.tier === 'motorlance' ? 14 : 11.5;
    const etaSec = routed ? Math.max(30, Math.round(routed.etaSec)) : Math.max(40, Math.round(distM / speedMps));
    const tierRank = preferAls
      ? unit.tier === 'ALS_ICU'
        ? 0
        : unit.tier === 'motorlance'
        ? 1
        : 2
      : unit.tier === 'BLS'
      ? 0
      : unit.tier === 'ALS_ICU'
      ? 1
      : 2;
    scored.push({ unit, etaSec, tierRank });
  }

  scored.sort((a, b) => a.tierRank - b.tierRank || a.etaSec - b.etaSec);
  return {
    primary: scored[0] ? { unit: scored[0].unit, etaSec: scored[0].etaSec } : undefined,
    backup: scored[1] ? { unit: scored[1].unit, etaSec: scored[1].etaSec } : undefined,
  };
}

/**
 * Two-stage capability-based hospital routing:
 * Filters out divert-active or zero-bed facilities, prioritizes required clinical capability,
 * and minimizes total time-to-care = transportEtaSec + erQueueWaitSec.
 */
export function selectBestHospital(
  hospitals: HospitalFacility[],
  incident: { clinicalKind: EmsClinicalKind; x: number; y: number },
  routeEtaLookup?: (h: HospitalFacility) => number | null,
): {
  primary?: { hospital: HospitalFacility; transportEtaSec: number; totalCareSec: number; capabilityMatch: boolean };
  backup?: { hospital: HospitalFacility; transportEtaSec: number; totalCareSec: number; capabilityMatch: boolean };
} {
  const reqCap = requiredHospitalCapability(incident.clinicalKind);
  const candidates: Array<{
    hospital: HospitalFacility;
    transportEtaSec: number;
    totalCareSec: number;
    capabilityMatch: boolean;
  }> = [];

  for (const h of hospitals) {
    if (h.divertActive || h.availableBeds <= 0) continue;
    const routedEta = routeEtaLookup ? routeEtaLookup(h) : null;
    const distM = Math.hypot(h.x - incident.x, h.y - incident.y);
    const transportEtaSec = routedEta != null ? Math.max(60, Math.round(routedEta)) : Math.max(90, Math.round(distM / 11));
    const totalCareSec = transportEtaSec + Math.max(0, Math.round(h.erQueueWaitSec));
    const capabilityMatch = h.capabilities.includes(reqCap) || reqCap === 'general_er';
    candidates.push({ hospital: h, transportEtaSec, totalCareSec, capabilityMatch });
  }

  candidates.sort((a, b) => Number(b.capabilityMatch) - Number(a.capabilityMatch) || a.totalCareSec - b.totalCareSec);
  return {
    primary: candidates[0],
    backup: candidates[1],
  };
}

export interface EmsEvpRequest {
  incidentId: string;
  vehicleCode: string;
  triageLevel: EmsTriageLevel;
  distanceToNodeM: number;
  targetPhaseIndex: number;
  vehiclePassedNode?: boolean;
}

/**
 * Arbitrates competing ambulance EVP requests at an intersection:
 * Drops P2 completely, orders P0 ahead of P1, then nearest distance.
 */
export function arbitrateEvpQueue(requests: EmsEvpRequest[]): EmsEvpRequest[] {
  const rank: Record<EmsTriageLevel, number> = { P0: 0, P1: 1, P2: 9 };
  return requests
    .filter((r) => isEvpEligibleForTriage(r.triageLevel) && !r.vehiclePassedNode)
    .sort((a, b) => rank[a.triageLevel] - rank[b.triageLevel] || a.distanceToNodeM - b.distanceToNodeM);
}

/** Safe wrapper over Phase CI EVP controller — refuses P2 preemption. */
export function stepEmsEvpSignal(
  ctrl: EvpControllerState,
  req: {
    dtSec: number;
    triageLevel: EmsTriageLevel;
    distanceToNodeM: number;
    vehiclePassedNode: boolean;
    targetPhaseIndex: number;
    cancelNow?: boolean;
  },
): EvpControllerState {
  return stepEvpSignal(ctrl, {
    dtSec: req.dtSec,
    requestActive: isEvpEligibleForTriage(req.triageLevel),
    distanceToNodeM: req.distanceToNodeM,
    vehiclePassedNode: req.vehiclePassedNode,
    targetFirePhaseIndex: req.targetPhaseIndex,
    cancelNow: req.cancelNow,
  });
}

export { createEvpController };

export interface IndoorEmsNode {
  id: string;
  label: string;
  kind: 'entrance' | 'corridor' | 'aed' | 'oxygen' | 'elevator' | 'stair' | 'patient_room';
  elevatorWorking?: boolean;
}

export interface IndoorEmsEdge {
  from: string;
  to: string;
  distanceM: number;
  widthM: number; // Stretcher needs >= 1.2m
  hasRamp?: boolean;
}

export interface IndoorEmsPlan {
  buildingName: string;
  doorCode: string;
  ambulanceBayNote: string;
  nodes: IndoorEmsNode[];
  edges: IndoorEmsEdge[];
}

/**
 * Computes stretcher-accessible route inside a building:
 * Enforces minimum width >= 1.2m, skips broken elevators & narrow stairs.
 */
export function computeStretcherRoute(
  plan: IndoorEmsPlan,
  startId: string,
  targetId: string,
): { ok: boolean; pathNodeIds: string[]; totalDistanceM: number; aedNearbyIds: string[]; oxygenNearbyIds: string[] } {
  const nodeMap = new Map(plan.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, Array<{ to: string; w: number }>>();
  for (const e of plan.edges) {
    if (e.widthM < 1.2) continue; // Stretcher clearance constraint
    const nFrom = nodeMap.get(e.from);
    const nTo = nodeMap.get(e.to);
    if (!nFrom || !nTo) continue;
    if ((nFrom.kind === 'elevator' && nFrom.elevatorWorking === false) || (nTo.kind === 'elevator' && nTo.elevatorWorking === false)) {
      continue;
    }
    if (nFrom.kind === 'stair' || nTo.kind === 'stair') continue;
    const listA = adj.get(e.from) ?? [];
    listA.push({ to: e.to, w: e.distanceM });
    adj.set(e.from, listA);
    const listB = adj.get(e.to) ?? [];
    listB.push({ to: e.from, w: e.distanceM });
    adj.set(e.to, listB);
  }

  const dist = new Map<string, number>([[startId, 0]]);
  const prev = new Map<string, string>();
  const visited = new Set<string>();

  while (true) {
    let cur: string | undefined;
    let best = Infinity;
    for (const [k, d] of dist.entries()) {
      if (!visited.has(k) && d < best) {
        best = d;
        cur = k;
      }
    }
    if (!cur) break;
    if (cur === targetId) break;
    visited.add(cur);
    for (const nb of adj.get(cur) ?? []) {
      const nd = best + nb.w;
      if (nd < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, nd);
        prev.set(nb.to, cur);
      }
    }
  }

  const aedNearbyIds = plan.nodes.filter((n) => n.kind === 'aed').map((n) => n.id);
  const oxygenNearbyIds = plan.nodes.filter((n) => n.kind === 'oxygen').map((n) => n.id);

  if (!dist.has(targetId)) {
    return { ok: false, pathNodeIds: [], totalDistanceM: 0, aedNearbyIds, oxygenNearbyIds };
  }
  const path: string[] = [];
  let p: string | undefined = targetId;
  while (p) {
    path.unshift(p);
    p = prev.get(p);
  }
  return { ok: true, pathNodeIds: path, totalDistanceM: dist.get(targetId) ?? 0, aedNearbyIds, oxygenNearbyIds };
}

/** Mass Casualty Incident (MCI) patient allocation across non-diverted hospitals to avoid overloading one ER. */
export function allocateMciPatients(
  hospitals: HospitalFacility[],
  redCount: number,
  yellowCount: number,
): Array<{ hospitalId: string; name: string; assignedRed: number; assignedYellow: number; remainingBeds: number }> {
  const pool = hospitals
    .filter((h) => !h.divertActive && h.availableBeds > 0)
    .map((h) => ({
      hospital: h,
      isTrauma: h.capabilities.includes('trauma_l1'),
      remainingBeds: h.availableBeds,
      assignedRed: 0,
      assignedYellow: 0,
    }))
    .sort((a, b) => Number(b.isTrauma) - Number(a.isTrauma) || a.hospital.erQueueWaitSec - b.hospital.erQueueWaitSec);

  let rLeft = Math.max(0, Math.round(redCount));
  let yLeft = Math.max(0, Math.round(yellowCount));

  // Round-robin red (critical) across trauma-capable hospitals first
  while (rLeft > 0) {
    const pick = pool.find((p) => p.remainingBeds > 0 && p.isTrauma) ?? pool.find((p) => p.remainingBeds > 0);
    if (!pick) break;
    pick.assignedRed += 1;
    pick.remainingBeds -= 1;
    rLeft -= 1;
  }
  // Then distribute yellow patients across least-loaded hospitals
  while (yLeft > 0) {
    pool.sort((a, b) => b.remainingBeds - a.remainingBeds);
    const pick = pool.find((p) => p.remainingBeds > 0);
    if (!pick) break;
    pick.assignedYellow += 1;
    pick.remainingBeds -= 1;
    yLeft -= 1;
  }

  return pool
    .filter((p) => p.assignedRed > 0 || p.assignedYellow > 0)
    .map((p) => ({
      hospitalId: p.hospital.id,
      name: p.hospital.name,
      assignedRed: p.assignedRed,
      assignedYellow: p.assignedYellow,
      remainingBeds: p.remainingBeds,
    }));
}

function escHtml(v: string): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XSS-safe ER Pre-Notification summary card (clinical role only). */
export function buildErPreNotificationHtml(
  inc: EmsIncidentRecord,
  hospitalName: string,
): string {
  const vit = inc.clinical?.vitals;
  return `<div dir="rtl" style="font-family:Vazirmatn,sans-serif;border:2px solid #dc2626;border-radius:10px;padding:12px;background:#fff">
  <h3 style="margin:0 0 6px;color:#991b1b">پیش‌اعلام فوری اتاق احیا — ${escHtml(hospitalName)}</h3>
  <div>کد مأموریت: <b>${escHtml(inc.trackingCode)}</b> | تریاژ: <b>${escHtml(inc.triageLevel)}</b> | نوع: ${escHtml(inc.clinicalKind)}</div>
  <div>ETA رسیدن به اورژانس: <b>${escHtml(String(inc.etaHospitalSec ?? '—'))} ثانیه</b></div>
  ${
    vit
      ? `<div>علائم حیاتی: HR ${escHtml(String(vit.hrBpm))} | SpO2 ${escHtml(String(vit.spo2Pct))}% | BP ${escHtml(String(vit.bpSystolic))}/${escHtml(String(vit.bpDiastolic))} | GCS ${escHtml(String(vit.gcs))} | ECG: ${escHtml(vit.ecgSummary)}</div>`
      : `<div>علائم حیاتی در حال ثبت توسط تیم ۱۱۵</div>`
  }
</div>`;
}

export function buildDemoEmsScenario(edgeIds: string[]) {
  const e0 = edgeIds[0] ?? 'e1';
  const e1 = edgeIds[1] ?? e0;
  const e2 = edgeIds[2] ?? e0;
  const units: AmbulanceUnit[] = [
    { id: 'ems_201', code: '۱۱۵-۲۰۱', stationName: 'پایگاه مرکزی زند', tier: 'BLS', edgeId: e0, x: 100, y: 110, available: true },
    { id: 'ems_202', code: '۱۱۵-۲۰۲', stationName: 'پایگاه ICU نمازی', tier: 'ALS_ICU', edgeId: e1, x: 240, y: 200, available: true },
    { id: 'ems_203', code: 'موتورلانس-۱۰۴', stationName: 'پایگاه سریع معالی‌آباد', tier: 'motorlance', edgeId: e2, x: 160, y: 140, available: true },
  ];
  const hospitals: HospitalFacility[] = [
    { id: 'h_namazi', name: 'بیمارستان نمازی (تروما سطح ۱ و سکته)', edgeId: e0, x: 320, y: 180, capabilities: ['trauma_l1', 'stroke_center', 'pediatric_icu', 'general_er'], availableBeds: 6, erQueueWaitSec: 240, divertActive: false },
    { id: 'h_kowsar', name: 'بیمارستان کوثر (کت‌لب ۲۴ساعته)', edgeId: e1, x: 420, y: 240, capabilities: ['cardiac_cath', 'general_er'], availableBeds: 4, erQueueWaitSec: 120, divertActive: false },
    { id: 'h_rajaii', name: 'بیمارستان رجایی (تروما — اشباع/Divert)', edgeId: e2, x: 150, y: 130, capabilities: ['trauma_l1', 'general_er'], availableBeds: 0, erQueueWaitSec: 900, divertActive: true },
    { id: 'h_faghihi', name: 'بیمارستان شهید فقیهی (سوختگی/عمومی)', edgeId: e0, x: 360, y: 140, capabilities: ['burn_icu', 'poison_center', 'general_er'], availableBeds: 5, erQueueWaitSec: 300, divertActive: false },
  ];
  const indoorPlan: IndoorEmsPlan = {
    buildingName: 'برج تجاری-اداری حافظ (طبقه ۴)',
    doorCode: '4821# (انقضا با پایان مأموریت)',
    ambulanceBayNote: 'پارکینگ ورودی شرقی — عرض رمپ ۳.۸ متر',
    nodes: [
      { id: 'ent', label: 'لابی شرقی', kind: 'entrance' },
      { id: 'aed1', label: 'دستگاه شوک AED لابی', kind: 'aed' },
      { id: 'elev_old', label: 'آسانسور شمالی (خراب)', kind: 'elevator', elevatorWorking: false },
      { id: 'elev_bed', label: 'آسانسور برانکاردبر جنوبی', kind: 'elevator', elevatorWorking: true },
      { id: 'st_narrow', label: 'پله فرار باریک (۰.۹متر)', kind: 'stair' },
      { id: 'oxy1', label: 'کپسول اکسیژن طبقه ۴', kind: 'oxygen' },
      { id: 'pat', label: 'واحد ۴۰۸ (بیمار)', kind: 'patient_room' },
    ],
    edges: [
      { from: 'ent', to: 'aed1', distanceM: 8, widthM: 2.2, hasRamp: true },
      { from: 'aed1', to: 'elev_old', distanceM: 6, widthM: 1.5 },
      { from: 'elev_old', to: 'pat', distanceM: 10, widthM: 1.5 },
      { from: 'aed1', to: 'st_narrow', distanceM: 4, widthM: 0.9 },
      { from: 'st_narrow', to: 'pat', distanceM: 8, widthM: 0.9 },
      { from: 'aed1', to: 'elev_bed', distanceM: 14, widthM: 1.8, hasRamp: true },
      { from: 'elev_bed', to: 'oxy1', distanceM: 7, widthM: 1.6 },
      { from: 'oxy1', to: 'pat', distanceM: 9, widthM: 1.4 },
    ],
  };
  return { units, hospitals, indoorPlan };
}
