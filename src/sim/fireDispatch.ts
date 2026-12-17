/**
 * Phase CI: Fire Dispatch, Traffic-Aware Station Selection, Hydrant Registry,
 * Safe Green-Wave Intersection Signal Preemption (EVP) with Auto-Rollback & Watchdog,
 * Time-Boxed Property X-Ray Plans & Smoke/Blind-Mode Indoor Egress Navigation.
 */

export type FireIncidentKind = 'structure_fire' | 'highrise_fire' | 'chemical_fuel' | 'vehicle_fire';
export type FireIncidentStatus = 'preliminary' | 'confirmed_p0' | 'en_route' | 'on_scene' | 'closed' | 'false_alarm';
export type FireCapability = 'pumper' | 'ladder' | 'foam' | 'tanker' | 'rescue';

export interface FireStationSpec {
  id: string;
  name: string;
  edgeId: string;
  x: number;
  y: number;
  availableUnits: number;
  capabilities: FireCapability[];
}

export interface HydrantAsset {
  id: string;
  code: string;
  edgeId: string;
  x: number;
  y: number;
  flowLpm: number;
  pressureBar: number;
  status: 'healthy' | 'low_pressure' | 'broken' | 'maintenance';
  blockedByParkedCar?: boolean;
}

export interface FireIncident {
  id: string;
  trackingCode: string;
  status: FireIncidentStatus;
  kind: FireIncidentKind;
  renovationCode?: string;
  edgeId: string;
  x: number;
  y: number;
  reporterIds: string[];
  hasPhotoEvidence: boolean;
  dispatcherConfirmed: boolean;
  assignedStationId?: string;
  backupStationId?: string;
  etaSec?: number;
  nearestHydrantIds: string[];
  createdAtIso: string;
}

export function requiredCapabilityForFire(kind: FireIncidentKind): FireCapability {
  if (kind === 'highrise_fire') return 'ladder';
  if (kind === 'chemical_fuel') return 'foam';
  return 'pumper';
}

/** Anti-prank confirmation rule: 1 citizen report = preliminary; 2 independent reports OR photo OR 125 dispatcher = P0 */
export function evaluateFireConfirmation(inc: {
  reporterIds: string[];
  hasPhotoEvidence: boolean;
  dispatcherConfirmed: boolean;
}): 'preliminary' | 'confirmed_p0' {
  const uniqueReporters = new Set(inc.reporterIds.filter(Boolean)).size;
  if (inc.dispatcherConfirmed || inc.hasPhotoEvidence || uniqueReporters >= 2) {
    return 'confirmed_p0';
  }
  return 'preliminary';
}

/**
 * Selects primary + backup fire stations by traffic-aware ETA (never straight-line alone!),
 * filtering out unavailable stations and prioritizing required truck capabilities & passable routes.
 */
export function selectBestFireStation(
  stations: FireStationSpec[],
  incident: { kind: FireIncidentKind; x: number; y: number },
  routeEtaLookup?: (station: FireStationSpec) => { etaSec: number; passableWidth35m: boolean } | null,
): { primary?: { station: FireStationSpec; etaSec: number }; backup?: { station: FireStationSpec; etaSec: number } } {
  const reqCap = requiredCapabilityForFire(incident.kind);
  const scored: Array<{ station: FireStationSpec; etaSec: number; capMatch: boolean }> = [];

  for (const st of stations) {
    if (st.availableUnits <= 0) continue;
    const routed = routeEtaLookup ? routeEtaLookup(st) : null;
    if (routed && !routed.passableWidth35m) continue; // Reject blocked/narrow (<3.5m) approaches
    const fallbackDistM = Math.hypot(st.x - incident.x, st.y - incident.y);
    const etaSec = routed ? Math.max(30, Math.round(routed.etaSec)) : Math.max(45, Math.round(fallbackDistM / 11)); // ~40 km/h avg urban speed
    scored.push({ station: st, etaSec, capMatch: st.capabilities.includes(reqCap) });
  }

  // Prefer capability-matched stations first, then lowest ETA
  scored.sort((a, b) => {
    if (a.capMatch !== b.capMatch) return a.capMatch ? -1 : 1;
    return a.etaSec - b.etaSec;
  });

  return {
    primary: scored[0] ? { station: scored[0].station, etaSec: scored[0].etaSec } : undefined,
    backup: scored[1] ? { station: scored[1].station, etaSec: scored[1].etaSec } : undefined,
  };
}

/** Returns nearest healthy hydrants, flagging if parked vehicles obstruct the hydrant curb */
export function findNearestHealthyHydrants(
  hydrants: HydrantAsset[],
  x: number,
  y: number,
  limit = 2,
): Array<HydrantAsset & { distanceM: number; warning?: string }> {
  return hydrants
    .filter((h) => h.status === 'healthy')
    .map((h) => ({
      ...h,
      distanceM: Math.round(Math.hypot(h.x - x, h.y - y)),
      warning: h.blockedByParkedCar ? 'هشدار: احتمال مسدودی مقابل هیدرانت توسط خودروی پارک‌شده' : undefined,
    }))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Safe Green-Wave Intersection Signal Preemption (EVP) State Machine
// ---------------------------------------------------------------------------

export type EvpPhaseState = 'normal' | 'yellow_clear' | 'all_red_clear' | 'preempt_green' | 'rollback_sync';

export interface EvpControllerState {
  nodeId: string;
  state: EvpPhaseState;
  savedPhaseIndex: number;
  currentPhaseIndex: number;
  stateElapsedSec: number;
  totalPreemptSec: number;
  watchdogMaxSec: number;
  lastRollbackReason?: 'vehicle_passed' | 'watchdog_timeout' | 'manual_cancel' | 'incident_closed';
}

export const EVP_YELLOW_SEC = 3;
export const EVP_ALL_RED_SEC = 2;
export const EVP_DEFAULT_WATCHDOG_SEC = 90;

export function createEvpController(nodeId: string, currentPhaseIndex = 0): EvpControllerState {
  return {
    nodeId,
    state: 'normal',
    savedPhaseIndex: currentPhaseIndex,
    currentPhaseIndex,
    stateElapsedSec: 0,
    totalPreemptSec: 0,
    watchdogMaxSec: EVP_DEFAULT_WATCHDOG_SEC,
  };
}

/**
 * Advances the EVP signal controller deterministically.
 * SAFETY INVARIANT: Never jumps directly from `normal` to `preempt_green`!
 * Always enforces: normal -> yellow_clear (3s) -> all_red_clear (2s) -> preempt_green -> rollback_sync -> normal.
 */
export function stepEvpSignal(
  ctrl: EvpControllerState,
  input: {
    dtSec: number;
    requestActive: boolean;
    distanceToNodeM: number;
    vehiclePassedNode: boolean;
    targetFirePhaseIndex: number;
    cancelNow?: boolean;
  },
): EvpControllerState {
  const dt = Math.max(0, input.dtSec);
  const next: EvpControllerState = { ...ctrl };

  if (next.state === 'normal') {
    if (input.requestActive && input.distanceToNodeM <= 250 && !input.vehiclePassedNode && !input.cancelNow) {
      next.savedPhaseIndex = next.currentPhaseIndex;
      next.state = 'yellow_clear';
      next.stateElapsedSec = 0;
      next.totalPreemptSec = 0;
    }
    return next;
  }

  next.stateElapsedSec += dt;
  next.totalPreemptSec += dt;

  // Hard rollback triggers (except while already clearing safely through yellow/all-red/rollback)
  const triggerRollback = input.cancelNow
    ? 'manual_cancel'
    : input.vehiclePassedNode
    ? 'vehicle_passed'
    : next.totalPreemptSec >= next.watchdogMaxSec
    ? 'watchdog_timeout'
    : !input.requestActive
    ? 'incident_closed'
    : undefined;

  if (next.state === 'yellow_clear') {
    if (next.stateElapsedSec >= EVP_YELLOW_SEC) {
      next.state = 'all_red_clear';
      next.stateElapsedSec = 0;
    }
    return next;
  }

  if (next.state === 'all_red_clear') {
    if (next.stateElapsedSec >= EVP_ALL_RED_SEC) {
      if (triggerRollback) {
        next.state = 'rollback_sync';
        next.lastRollbackReason = triggerRollback;
      } else {
        next.state = 'preempt_green';
        next.currentPhaseIndex = input.targetFirePhaseIndex;
      }
      next.stateElapsedSec = 0;
    }
    return next;
  }

  if (next.state === 'preempt_green') {
    if (triggerRollback) {
      next.state = 'rollback_sync';
      next.lastRollbackReason = triggerRollback;
      next.stateElapsedSec = 0;
    }
    return next;
  }

  // rollback_sync restores the EXACT saved phase index & returns to normal
  if (next.state === 'rollback_sync') {
    if (next.stateElapsedSec >= 2) {
      next.currentPhaseIndex = next.savedPhaseIndex;
      next.state = 'normal';
      next.stateElapsedSec = 0;
      next.totalPreemptSec = 0;
    }
    return next;
  }

  return next;
}

// ---------------------------------------------------------------------------
// Time-Boxed Property X-Ray Plan & Smoke / Blind-Mode Indoor Navigation
// ---------------------------------------------------------------------------

export type XRayNodeKind =
  | 'entrance'
  | 'corridor'
  | 'stairwell'
  | 'exit'
  | 'gas_shutoff'
  | 'power_panel'
  | 'riser'
  | 'hazmat'
  | 'victim_zone';

export interface XRayNode {
  id: string;
  label: string;
  kind: XRayNodeKind;
  floor: number;
  x: number; // 0..100 local floorplan %
  y: number; // 0..100 local floorplan %
  blockedByFire?: boolean;
}

export interface XRayEdge {
  from: string;
  to: string;
  distanceM: number;
}

export interface XRayFloorPlan {
  renovationCode: string;
  floorLabel: string;
  nodes: XRayNode[];
  edges: XRayEdge[];
}

/** Strictly time-boxed access control: X-Ray floorplan is only visible during active fire response to authorized responders */
export function canViewXRayPlan(
  incidentStatus: FireIncidentStatus,
  requesterRole: 'fire_dept' | 'emergency_cmd' | 'gas_utility' | 'power_utility' | 'citizen' | 'other',
): boolean {
  const active = incidentStatus === 'confirmed_p0' || incidentStatus === 'en_route' || incidentStatus === 'on_scene';
  if (!active) return false;
  return (
    requesterRole === 'fire_dept' ||
    requesterRole === 'emergency_cmd' ||
    requesterRole === 'gas_utility' ||
    requesterRole === 'power_utility'
  );
}

export interface BlindNavStep {
  nodeId: string;
  label: string;
  distanceM: number;
  hapticPattern: '1x_short' | '2x_left' | '3x_right' | 'continuous_danger';
  voiceCue: string;
}

/**
 * Computes shortest safe indoor path in smoke/zero-visibility conditions using Dijkstra,
 * avoiding fire-blocked rooms and HAZMAT nodes.
 */
export function computeBlindEgressRoute(
  plan: XRayFloorPlan,
  startNodeId: string,
  targetKinds: XRayNodeKind[] = ['exit'],
): { ok: boolean; totalDistanceM: number; pathNodeIds: string[]; steps: BlindNavStep[]; reason?: string } {
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  if (!byId.has(startNodeId)) return { ok: false, totalDistanceM: 0, pathNodeIds: [], steps: [], reason: 'گره مبدأ نامعتبر است' };

  const adj = new Map<string, Array<{ to: string; dist: number }>>();
  for (const n of plan.nodes) adj.set(n.id, []);
  for (const e of plan.edges) {
    adj.get(e.from)?.push({ to: e.to, dist: Math.max(0.5, e.distanceM) });
    adj.get(e.to)?.push({ to: e.from, dist: Math.max(0.5, e.distanceM) });
  }

  const dist = new Map<string, number>([[startNodeId, 0]]);
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  const targetSet = new Set(targetKinds);

  let foundTarget: string | null = null;
  while (visited.size < plan.nodes.length) {
    let u: string | null = null;
    let best = Infinity;
    for (const [nid, d] of dist) {
      if (!visited.has(nid) && d < best) {
        best = d;
        u = nid;
      }
    }
    if (!u) break;
    visited.add(u);
    const uNode = byId.get(u)!;
    if (u !== startNodeId && targetSet.has(uNode.kind) && !uNode.blockedByFire) {
      foundTarget = u;
      break;
    }
    for (const nb of adj.get(u) ?? []) {
      const nbNode = byId.get(nb.to);
      if (!nbNode || nbNode.blockedByFire || nbNode.kind === 'hazmat') continue;
      const alt = best + nb.dist;
      if (alt < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, alt);
        prev.set(nb.to, u);
      }
    }
  }

  if (!foundTarget) {
    return {
      ok: false,
      totalDistanceM: 0,
      pathNodeIds: [],
      steps: [],
      reason: 'مسیر امن خروج مسدود است — وضعیت اضطراری (MAYDAY) و تهویه دود فعال شود!',
    };
  }

  const pathNodeIds: string[] = [];
  let cur: string | undefined = foundTarget;
  while (cur) {
    pathNodeIds.unshift(cur);
    cur = prev.get(cur);
  }

  const steps: BlindNavStep[] = [];
  for (let i = 1; i < pathNodeIds.length; i++) {
    const a = byId.get(pathNodeIds[i - 1])!;
    const b = byId.get(pathNodeIds[i])!;
    const edge = plan.edges.find((e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id));
    const dM = edge?.distanceM ?? Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 0.4);
    const dx = b.x - a.x;
    const hapticPattern: BlindNavStep['hapticPattern'] =
      b.kind === 'hazmat' ? 'continuous_danger' : Math.abs(dx) < 12 ? '1x_short' : dx > 0 ? '3x_right' : '2x_left';
    const dirTxt = hapticPattern === '1x_short' ? 'مستقیم' : hapticPattern === '3x_right' ? 'به سمت راست' : 'به سمت چپ';
    steps.push({
      nodeId: b.id,
      label: b.label,
      distanceM: dM,
      hapticPattern,
      voiceCue: `${dM} متر ${dirTxt} تا ${b.label}`,
    });
  }

  return { ok: true, totalDistanceM: Math.round((dist.get(foundTarget) ?? 0) * 10) / 10, pathNodeIds, steps };
}

function escSvg(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildXRayFloorSvg(plan: XRayFloorPlan, highlightPathIds: string[] = []): string {
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  const nodeColor = (n: XRayNode) =>
    n.blockedByFire
      ? '#dc2626'
      : n.kind === 'hazmat'
      ? '#9333ea'
      : n.kind === 'exit'
      ? '#22c55e'
      : n.kind === 'gas_shutoff'
      ? '#f59e0b'
      : n.kind === 'power_panel'
      ? '#eab308'
      : n.kind === 'riser'
      ? '#0ea5e9'
      : '#94a3b8';

  const edgeLines = plan.edges
    .map((e) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (!a || !b) return '';
      return `<line x1="${a.x * 3.8 + 20}" y1="${a.y * 2.1 + 25}" x2="${b.x * 3.8 + 20}" y2="${b.y * 2.1 + 25}" stroke="#334155" stroke-width="2" />`;
    })
    .join('');

  const hlPts = highlightPathIds
    .map((id) => byId.get(id))
    .filter((n): n is XRayNode => Boolean(n))
    .map((n) => `${(n.x * 3.8 + 20).toFixed(1)},${(n.y * 2.1 + 25).toFixed(1)}`)
    .join(' ');

  const nodeCircles = plan.nodes
    .map((n) => {
      const cx = n.x * 3.8 + 20;
      const cy = n.y * 2.1 + 25;
      return `<circle cx="${cx}" cy="${cy}" r="8" fill="${nodeColor(n)}" stroke="#0f172a" stroke-width="1.5" /><text x="${cx}" y="${cy - 11}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fde047" font-family="Vazirmatn,sans-serif">${escSvg(n.label)}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260" width="100%" height="230" role="img" aria-label="نقشه X-Ray ملک">
  <rect x="0" y="0" width="420" height="260" fill="#090d16" rx="10" />
  <rect x="14" y="20" width="392" height="222" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="5 3" rx="6" />
  ${edgeLines}
  ${hlPts ? `<polyline fill="none" stroke="#facc15" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" points="${hlPts}" />` : ''}
  ${nodeCircles}
  <text x="400" y="14" text-anchor="end" font-size="9.5" font-weight="700" fill="#7dd3fc" font-family="Vazirmatn,sans-serif">X-Ray · ${escSvg(plan.floorLabel)} (${escSvg(plan.renovationCode)})</text>
</svg>`;
}

export function buildDemoFireScenario(edgeIds: string[]): {
  stations: FireStationSpec[];
  hydrants: HydrantAsset[];
  xrayPlan: XRayFloorPlan;
} {
  return {
    stations: [
      { id: 'st_101', name: 'ایستگاه ۱ آتش‌نشانی (مرکزی)', edgeId: edgeIds[0] ?? 'e1', x: 100, y: 120, availableUnits: 2, capabilities: ['pumper', 'rescue'] },
      { id: 'st_102', name: 'ایستگاه ۵ (مجهز به نردبان و فوم)', edgeId: edgeIds[Math.min(1, edgeIds.length - 1)] ?? 'e1', x: 420, y: 180, availableUnits: 2, capabilities: ['pumper', 'ladder', 'foam'] },
      { id: 'st_103', name: 'ایستگاه ۸ (پشتیبان جنوب)', edgeId: edgeIds[Math.min(2, edgeIds.length - 1)] ?? 'e1', x: 680, y: 310, availableUnits: 1, capabilities: ['pumper', 'tanker'] },
    ],
    hydrants: [
      { id: 'hy_1', code: 'HYD-301', edgeId: edgeIds[0] ?? 'e1', x: 260, y: 160, flowLpm: 1400, pressureBar: 4.5, status: 'healthy', blockedByParkedCar: true },
      { id: 'hy_2', code: 'HYD-302', edgeId: edgeIds[1] ?? 'e1', x: 310, y: 205, flowLpm: 1600, pressureBar: 5.1, status: 'healthy' },
      { id: 'hy_3', code: 'HYD-303', edgeId: edgeIds[2] ?? 'e1', x: 240, y: 150, flowLpm: 0, pressureBar: 0, status: 'broken' },
    ],
    xrayPlan: {
      renovationCode: '3-14-208-01-002-001',
      floorLabel: 'همکف — تجاری/مسکونی',
      nodes: [
        { id: 'in', label: 'ورودی اصلی', kind: 'entrance', floor: 0, x: 15, y: 50 },
        { id: 'cor1', label: 'راهرو مرکزی', kind: 'corridor', floor: 0, x: 42, y: 50 },
        { id: 'gas', label: 'شیر قطع گاز', kind: 'gas_shutoff', floor: 0, x: 42, y: 18 },
        { id: 'pwr', label: 'تابلو برق اصلی', kind: 'power_panel', floor: 0, x: 42, y: 84 },
        { id: 'haz', label: 'مخزن سوخت/HAZMAT', kind: 'hazmat', floor: 0, x: 68, y: 24 },
        { id: 'riser', label: 'رایزر آب', kind: 'riser', floor: 0, x: 68, y: 52 },
        { id: 'stair', label: 'راه‌پله فرار', kind: 'stairwell', floor: 0, x: 70, y: 82 },
        { id: 'exit', label: 'خروج اضطراری', kind: 'exit', floor: 0, x: 92, y: 82 },
      ],
      edges: [
        { from: 'in', to: 'cor1', distanceM: 8 },
        { from: 'cor1', to: 'gas', distanceM: 5 },
        { from: 'cor1', to: 'pwr', distanceM: 6 },
        { from: 'cor1', to: 'haz', distanceM: 9 },
        { from: 'cor1', to: 'riser', distanceM: 7 },
        { from: 'pwr', to: 'stair', distanceM: 8 },
        { from: 'riser', to: 'stair', distanceM: 6 },
        { from: 'stair', to: 'exit', distanceM: 5 },
      ],
    },
  };
}
