/**
 * Phase CA: Unplanned Emergency Overrides, Temporary Detour Plans,
 * Atomic/Staged Rollback Stack & Meterage-Based Work-Zone Equipment Estimator.
 *
 * Covers:
 *   - utility_rupture   (water/gas burst, subsidence)
 *   - major_crash_fire  (pileup, fire, hazmat spill)
 *   - weather_hazard    (flash flood, fallen tree, rockfall)
 *   - security_assembly (restricted/secret_pii cause — public sees generic detour only!)
 *   - signal_power_out  (dead intersection signal requiring flagger/police)
 *   - urgent_excavation (emergency utility trenching with full traffic-control BOQ!)
 *
 * Every override records a strict `preOverrideSnapshot` of ONLY the affected edges
 * (closed, lanesForward, lanesBackward, speedLimit) plus suspended scheduled event IDs,
 * enabling atomic one-click rollback, staged lane-by-lane reopen, or auto-revert at expiry.
 */

import type { RoadEdge, ShirazNetwork } from './types';
import { getEdgeCurve } from './geometry';

export type EmergencyOverrideKind =
  | 'utility_rupture'
  | 'major_crash_fire'
  | 'weather_hazard'
  | 'security_assembly'
  | 'signal_power_out'
  | 'urgent_excavation';

export type EmergencyPriority = 'P0' | 'P1' | 'P2';
export type EmergencyStatus = 'active' | 'staged_reopen' | 'reverted';

export const EMERGENCY_KIND_META: Record<
  EmergencyOverrideKind,
  { label: string; color: string; defaultPriority: EmergencyPriority; defaultHours: number; publicRedactedLabel: string }
> = {
  utility_rupture: {
    label: 'ترکیدگی لوله / نشست آسفالت',
    color: '#0369a1',
    defaultPriority: 'P1',
    defaultHours: 6,
    publicRedactedLabel: 'انسداد فنی موقت — از مسیر جایگزین تردد کنید',
  },
  major_crash_fire: {
    label: 'تصادف زنجیره‌ای / آتش‌سوزی',
    color: '#b91c1c',
    defaultPriority: 'P0',
    defaultHours: 3,
    publicRedactedLabel: 'حادثه ترافیکی — مسیر موقتاً مسدود است',
  },
  weather_hazard: {
    label: 'آب‌گرفتگی / سقوط درخت / سیلاب',
    color: '#0e7490',
    defaultPriority: 'P0',
    defaultHours: 4,
    publicRedactedLabel: 'خطر آب‌گرفتگی — مسیر جایگزین فعال',
  },
  security_assembly: {
    label: 'عملیات انتظامی / تجمع پیش‌بینی‌نشده',
    color: '#6b21a8',
    defaultPriority: 'P0',
    defaultHours: 4,
    publicRedactedLabel: 'محدودیت موقت ترافیکی — مسیر جایگزین فعال',
  },
  signal_power_out: {
    label: 'قطع برق چراغ راهنمایی',
    color: '#b45309',
    defaultPriority: 'P2',
    defaultHours: 2,
    publicRedactedLabel: 'خاموشی چراغ تقاطع — با احتیاط عبور کنید',
  },
  urgent_excavation: {
    label: 'حفاری و عملیات عمرانی فوری',
    color: '#c2410c',
    defaultPriority: 'P1',
    defaultHours: 24,
    publicRedactedLabel: 'عملیات عمرانی — مسیر جایگزین فعال',
  },
};

export interface EdgeRollbackSnapshot {
  edgeId: string;
  closed: boolean;
  closedByWeather?: boolean;
  lanesForward: number;
  lanesBackward: number;
  speedLimit: number;
}

export interface EmergencyOverrideRecord {
  id: string;
  kind: EmergencyOverrideKind;
  priority: EmergencyPriority;
  title: string;
  /** Sensitive internal cause; masked for public/VMS when kind === 'security_assembly' or confidential === true */
  confidential: boolean;
  status: EmergencyStatus;
  closedEdgeIds: string[];
  detourEdgeIds: string[];
  /** Temporary speed limit applied on detour edges */
  detourSpeedLimit?: number;
  /** Affected scheduled event IDs temporarily suspended by this emergency */
  suspendedEventIds: string[];
  /** Atomic rollback snapshot captured BEFORE applying override */
  preOverrideSnapshots: EdgeRollbackSnapshot[];
  startedAtIso: string;
  expiresAtIso: string;
  autoRevert: boolean;
  revertedAtIso?: string;
  createdByRole: string;
  /** Optional excavation/work-zone length (meters) for instant equipment estimate */
  workLengthM?: number;
}

/** Suggests safe open parallel detour edges excluding closed edges, work zones & low-clearance tunnels */
export function suggestTemporaryDetours(
  net: ShirazNetwork,
  blockedEdgeIds: string[],
  maxSuggestions = 3,
): string[] {
  const blocked = new Set(blockedEdgeIds);
  const anchorNodes = new Set<string>();
  for (const id of blockedEdgeIds) {
    const e = net.edges[id];
    if (e) {
      anchorNodes.add(e.fromNodeId);
      anchorNodes.add(e.toNodeId);
    }
  }
  const scored: Array<{ id: string; score: number }> = [];
  for (const e of Object.values(net.edges)) {
    if (blocked.has(e.id) || e.closed) continue;
    if ((e.workZones?.length ?? 0) > 0) continue;
    if (e.clearanceM !== undefined && e.clearanceM < 4.2) continue;
    const touchesAnchor = anchorNodes.has(e.fromNodeId) || anchorNodes.has(e.toNodeId);
    const totalLanes = Math.max(1, e.lanesForward + e.lanesBackward);
    const score = (touchesAnchor ? 10 : 0) + totalLanes * 2 + (e.speedLimit >= 40 ? 2 : 0);
    scored.push({ id: e.id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxSuggestions).map((s) => s.id);
}

/** Formats public-safe VMS banner text (never leaks confidential security causes!) */
export function formatEmergencyVmsMessage(rec: EmergencyOverrideRecord): string {
  const meta = EMERGENCY_KIND_META[rec.kind];
  if (rec.confidential || rec.kind === 'security_assembly') {
    return `⚠ ${meta.publicRedactedLabel}`;
  }
  if (rec.status === 'staged_reopen') {
    return `بازگشایی مرحله‌ای: ${rec.title} (عبور محدود)`;
  }
  return `⚠ ${rec.priority}: ${rec.title} — مسیر جایگزین`;
}

/** Captures atomic pre-override snapshot, closes target edges, applies detour speed guidance & suspends conflicting scheduled events */
export function applyEmergencyOverride(
  net: ShirazNetwork,
  input: {
    id?: string;
    kind: EmergencyOverrideKind;
    title: string;
    closedEdgeIds: string[];
    detourEdgeIds?: string[];
    durationHours?: number;
    autoRevert?: boolean;
    confidential?: boolean;
    createdByRole?: string;
    workLengthM?: number;
  },
  now: Date = new Date(),
): EmergencyOverrideRecord {
  const meta = EMERGENCY_KIND_META[input.kind];
  const detourEdgeIds = input.detourEdgeIds?.length
    ? input.detourEdgeIds
    : suggestTemporaryDetours(net, input.closedEdgeIds, 2);

  const touched = Array.from(new Set([...input.closedEdgeIds, ...detourEdgeIds]));
  const snapshots: EdgeRollbackSnapshot[] = [];
  for (const eid of touched) {
    const e: RoadEdge | undefined = net.edges[eid];
    if (!e) continue;
    snapshots.push({
      edgeId: eid,
      closed: Boolean(e.closed),
      closedByWeather: e.closedByWeather,
      lanesForward: e.lanesForward,
      lanesBackward: e.lanesBackward,
      speedLimit: e.speedLimit,
    });
  }

  // Apply non-destructive reversible state mutations
  for (const eid of input.closedEdgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    e.closed = true;
    if (input.kind === 'weather_hazard') e.closedByWeather = true;
  }
  for (const eid of detourEdgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    if (input.kind === 'signal_power_out') {
      e.speedLimit = Math.min(e.speedLimit, 30);
    }
  }

  // Suspend overlapping scheduled events temporarily
  const blockedSet = new Set(input.closedEdgeIds);
  const suspendedEventIds = (net.scheduledEvents ?? [])
    .filter((ev) => ev.edgeIds.some((id) => blockedSet.has(id)))
    .map((ev) => ev.id);

  // Compute total blocked length if excavation metrage not explicitly supplied
  let computedLen = input.workLengthM ?? 0;
  if (!computedLen) {
    for (const eid of input.closedEdgeIds) {
      const e = net.edges[eid];
      const c = e ? getEdgeCurve(e, net.nodes) : null;
      computedLen += Math.max(20, Math.round(c?.length ?? 80));
    }
  }

  const hours = Math.max(0.5, input.durationHours ?? meta.defaultHours);
  const rec: EmergencyOverrideRecord = {
    id: input.id ?? `emg_${Date.now().toString(36)}`,
    kind: input.kind,
    priority: meta.defaultPriority,
    title: input.title.trim() || meta.label,
    confidential: Boolean(input.confidential || input.kind === 'security_assembly'),
    status: 'active',
    closedEdgeIds: input.closedEdgeIds,
    detourEdgeIds,
    detourSpeedLimit: input.kind === 'signal_power_out' ? 30 : undefined,
    suspendedEventIds,
    preOverrideSnapshots: snapshots,
    startedAtIso: now.toISOString(),
    expiresAtIso: new Date(now.getTime() + hours * 3_600_000).toISOString(),
    autoRevert: input.autoRevert !== false,
    createdByRole: input.createdByRole ?? 'control_center',
    workLengthM: Math.round(computedLen),
  };

  net.emergencyOverrides = [rec, ...(net.emergencyOverrides ?? [])];
  return rec;
}

/** Staged reopen: reopens blocked edges at cautious speed (max 30 km/h) before full rollback */
export function stageReopenEmergencyOverride(net: ShirazNetwork, overrideId: string): boolean {
  const rec = (net.emergencyOverrides ?? []).find((x) => x.id === overrideId);
  if (!rec || rec.status === 'reverted') return false;
  for (const eid of rec.closedEdgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    e.closed = false;
    e.closedByWeather = false;
    e.speedLimit = Math.min(e.speedLimit || 40, 30);
  }
  rec.status = 'staged_reopen';
  return true;
}

/** Extends active override expiry window */
export function extendEmergencyOverride(net: ShirazNetwork, overrideId: string, addHours: number): EmergencyOverrideRecord | null {
  const rec = (net.emergencyOverrides ?? []).find((x) => x.id === overrideId);
  if (!rec || rec.status === 'reverted') return null;
  const base = Math.max(Date.now(), new Date(rec.expiresAtIso).getTime());
  rec.expiresAtIso = new Date(base + Math.max(0.5, addHours) * 3_600_000).toISOString();
  return rec;
}

/** Atomic rollback restoring EVERY affected edge EXACTLY to its pre-override snapshot */
export function revertEmergencyOverride(
  net: ShirazNetwork,
  overrideId: string,
  now: Date = new Date(),
): { ok: boolean; restoredEdges: number } {
  const rec = (net.emergencyOverrides ?? []).find((x) => x.id === overrideId);
  if (!rec || rec.status === 'reverted') return { ok: false, restoredEdges: 0 };
  let restoredEdges = 0;
  for (const snap of rec.preOverrideSnapshots) {
    const e = net.edges[snap.edgeId];
    if (!e) continue;
    e.closed = snap.closed;
    e.closedByWeather = snap.closedByWeather;
    e.lanesForward = snap.lanesForward;
    e.lanesBackward = snap.lanesBackward;
    e.speedLimit = snap.speedLimit;
    restoredEdges += 1;
  }
  rec.status = 'reverted';
  rec.revertedAtIso = now.toISOString();
  return { ok: true, restoredEdges };
}

/** Auto-reverts any expired overrides flagged `autoRevert: true` */
export function autoRevertExpiredOverrides(net: ShirazNetwork, now: Date = new Date()): number {
  let count = 0;
  for (const rec of net.emergencyOverrides ?? []) {
    if (rec.status !== 'reverted' && rec.autoRevert && now.getTime() >= new Date(rec.expiresAtIso).getTime()) {
      if (revertEmergencyOverride(net, rec.id, now).ok) count += 1;
    }
  }
  return count;
}

// ─────────────── Meterage-Based Work-Zone / Excavation Equipment Estimator ───────────────

export type WorkZoneTaskKind = 'excavation_trench' | 'asphalt_paving' | 'road_painting' | 'utility_manhole';

export interface WorkZoneEquipmentEstimate {
  taskKind: WorkZoneTaskKind;
  lengthM: number;
  widthM: number;
  approachSpeedKmh: number;
  durationDays: number;
  isNightWork: boolean;
  /** Transition taper length per standard MUTCD/Iranian Road Safety rules */
  taperLengthM: number;
  /** Buffer longitudinal safety space (m) */
  bufferLengthM: number;
  newJerseyBarriers: number;
  trafficCones: number;
  flashingBeacons: number;
  advanceWarningSigns: number;
  detourDirectionSigns: number;
  flaggersPerShift: number;
  temporaryPaintMeters: number;
  estimatedPaintLiters: number;
  restorationAsphaltTons: number;
  estimatedCostToman: number;
}

export function estimateWorkZoneEquipment(input: {
  taskKind: WorkZoneTaskKind;
  lengthM: number;
  widthM: number;
  approachSpeedKmh: number;
  durationDays: number;
  isNightWork?: boolean;
}): WorkZoneEquipmentEstimate {
  const lengthM = Math.max(5, input.lengthM);
  const widthM = Math.max(1.5, input.widthM);
  const v = Math.max(20, Math.min(120, input.approachSpeedKmh));
  const days = Math.max(1, Math.trunc(input.durationDays));
  const isNight = Boolean(input.isNightWork);

  // Standard taper length formula (km/h): V<=60 => L = W*V^2/155, V>60 => L = W*V/1.6
  const taperLengthM = Math.round(v <= 60 ? (widthM * v * v) / 155 : (widthM * v) / 1.6);
  const bufferLengthM = Math.round(Math.max(10, v * 0.55));

  // New Jersey concrete/plastic barriers (2m each): perimeter around excavation/paving
  const needsNj = input.taskKind === 'excavation_trench' || input.taskKind === 'asphalt_paving';
  const perimeterM = lengthM * 2 + widthM * 2;
  const newJerseyBarriers = needsNj ? Math.ceil(perimeterM / 2.0) : Math.ceil(widthM / 2.0) * 2;

  // Traffic cones: spaced every 3m on taper + every 6m along tangent/work zone
  const trafficCones = Math.ceil(taperLengthM / 3) + Math.ceil((lengthM + bufferLengthM) / 6) * (input.taskKind === 'road_painting' ? 2 : 1);

  // Flashing beacons (mandatory at night or on >1-day excavations)
  const flashingBeacons = isNight || days >= 2 ? Math.max(6, Math.ceil(newJerseyBarriers / 3) + 4) : 2;

  // Advance warning signs (e.g. 200m / 100m / 50m + speed reduction + lane shift)
  const advanceWarningSigns = v >= 60 ? 5 : 3;
  const detourDirectionSigns = input.taskKind === 'excavation_trench' ? 4 : 2;
  const flaggersPerShift = lengthM > 80 || v >= 60 || input.taskKind === 'utility_manhole' ? 2 : 1;

  // Paint & asphalt restoration quantities
  const temporaryPaintMeters = input.taskKind === 'road_painting' ? Math.round(lengthM * 2.5) : Math.round(taperLengthM * 1.5);
  const estimatedPaintLiters = Math.round(temporaryPaintMeters * 0.14 * 10) / 10;
  const restorationAsphaltTons =
    input.taskKind === 'excavation_trench'
      ? Math.round(lengthM * widthM * 0.08 * 2.35 * 10) / 10
      : input.taskKind === 'asphalt_paving'
      ? Math.round(lengthM * widthM * 0.05 * 2.35 * 10) / 10
      : 0;

  // Indicative cost (Toman)
  const equipmentRentCost =
    (newJerseyBarriers * 45_000 + trafficCones * 18_000 + flashingBeacons * 35_000 + (advanceWarningSigns + detourDirectionSigns) * 55_000) * days;
  const flaggerCost = flaggersPerShift * (isNight ? 1_650_000 : 1_150_000) * days;
  const materialCost = Math.round(estimatedPaintLiters * 420_000 + restorationAsphaltTons * 3_400_000);
  const estimatedCostToman = equipmentRentCost + flaggerCost + materialCost;

  return {
    taskKind: input.taskKind,
    lengthM,
    widthM,
    approachSpeedKmh: v,
    durationDays: days,
    isNightWork: isNight,
    taperLengthM,
    bufferLengthM,
    newJerseyBarriers,
    trafficCones,
    flashingBeacons,
    advanceWarningSigns,
    detourDirectionSigns,
    flaggersPerShift,
    temporaryPaintMeters,
    estimatedPaintLiters,
    restorationAsphaltTons,
    estimatedCostToman,
  };
}
