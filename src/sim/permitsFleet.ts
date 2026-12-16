import { getEdgeCurve } from './geometry';
import { getOrderedRouteStops } from './transit';
import type {
  FleetCategory,
  FleetPermitRecord,
  FreightCorridor,
  FreightStopLog,
  FreightTerminal,
  FreightZone,
  InspectionIssueKind,
  InspectionReport,
  PermitStatus,
  Point2D,
  ShirazNetwork,
  Vehicle,
} from './types';

export const REMINDER_LADDER_DAYS = [30, 14, 7, 3, 1] as const;
export const DEFAULT_GRACE_DAYS = 7;
export const PERMIT_INQUIRY_URL_KEY = 'shiraz_permit_inquiry_url_v1';
export const INSPECTION_QUEUE_KEY = 'shiraz_inspection_offline_queue_v1';

export const PERMIT_STATUS_META: Record<
  PermitStatus,
  { label: string; color: string; bg: string; badge: string }
> = {
  active: { label: 'فعال و مجاز', color: '#16a34a', bg: '#dcfce7', badge: 'فعال' },
  expiring_soon: { label: 'در آستانه انقضا', color: '#d97706', bg: '#fef3c7', badge: 'آستانه انقضا' },
  grace: { label: 'مهلت ارفاقی', color: '#ea580c', bg: '#ffedd5', badge: 'ارفاق' },
  expired: { label: 'منقضی‌شده', color: '#dc2626', bg: '#fee2e2', badge: 'منقضی' },
  suspended: { label: 'تعلیق اداری', color: '#7e22ce', bg: '#f3e8ff', badge: 'تعلیق' },
  unregistered: { label: 'بدون پروانه', color: '#64748b', bg: '#e2e8f0', badge: 'بی‌پروانه' },
};

export const FLEET_CATEGORY_LABEL: Record<FleetCategory, string> = {
  bus: 'اتوبوس شهری',
  brt: 'بی‌آرتی',
  midibus: 'میدل‌باس',
  van: 'ون خطی',
  taxi: 'تاکسی خطی',
  truck_light: 'وانت بار (≤2t)',
  truck_medium: 'کامیونت (2–6t)',
  truck_heavy: 'کامیون/تریلی (>6t)',
};

export const INSPECTION_ISSUE_LABEL: Record<InspectionIssueKind, string> = {
  on_time: 'مرتب و به‌موقع',
  delayed: 'تأخیر در سرفاصله',
  off_route: 'انحراف از مسیر مصوب',
  skip_stop: 'عدم توقف در ایستگاه',
  illegal_stop: 'توقف/مسافرگیری غیرمجاز',
  unauthorized_entry: 'ورود غیرمجاز به محدوده بار',
  expired_permit: 'پروانه منقضی‌شده',
  no_permit: 'فاقد پروانه تردد',
  safety_defect: 'نقص ایمنی / فنی',
};

export interface EvaluatedPermit {
  status: PermitStatus;
  daysLeft: number; // negative when past expiry
  worstDoc: 'permit' | 'inspection' | 'insurance';
  worstDocLabel: string;
  reminderTier: 30 | 14 | 7 | 3 | 1 | 0 | null;
  reminderMessage: string;
  shouldDetain: boolean;
}

const DAY_MS = 86_400_000;

/**
 * Evaluates a digital permit against ALL 3 expiry dates simultaneously (پروانه، معاینه فنی، بیمه),
 * applies the 30/14/7/3/1-day reminder ladder and configurable grace period.
 */
export function computePermitStatus(
  rec: FleetPermitRecord | null | undefined,
  nowMs = Date.now(),
  graceDaysOverride?: number
): EvaluatedPermit {
  if (!rec) {
    return {
      status: 'unregistered',
      daysLeft: -999,
      worstDoc: 'permit',
      worstDocLabel: 'پروانه فعالیت',
      reminderTier: 0,
      reminderMessage: 'این خودرو فاقد پروانه دیجیتال معتبر است — توقف و بررسی مدارک لازم است.',
      shouldDetain: true,
    };
  }
  if (rec.suspended) {
    return {
      status: 'suspended',
      daysLeft: Math.ceil((rec.permitExpiryMs - nowMs) / DAY_MS),
      worstDoc: 'permit',
      worstDocLabel: 'تعلیق اداری',
      reminderTier: 0,
      reminderMessage: `پروانه تعلیق شده است${rec.suspendReason ? `: ${rec.suspendReason}` : ''}.`,
      shouldDetain: true,
    };
  }

  const docs: Array<{ doc: 'permit' | 'inspection' | 'insurance'; label: string; exp: number }> = [
    { doc: 'permit', label: 'پروانه تردد/فعالیت', exp: rec.permitExpiryMs },
    { doc: 'inspection', label: 'معاینه فنی', exp: rec.inspectionExpiryMs },
    { doc: 'insurance', label: 'بیمه شخص ثالث/بار', exp: rec.insuranceExpiryMs },
  ];
  docs.sort((a, b) => a.exp - b.exp);
  const worst = docs[0];
  const daysLeft = Math.ceil((worst.exp - nowMs) / DAY_MS);
  const graceDays = graceDaysOverride ?? rec.graceDays ?? DEFAULT_GRACE_DAYS;

  if (daysLeft < 0) {
    if (rec.renewalPending && Math.abs(daysLeft) <= graceDays) {
      return {
        status: 'grace',
        daysLeft,
        worstDoc: worst.doc,
        worstDocLabel: worst.label,
        reminderTier: 0,
        reminderMessage: `${worst.label} منقضی شده ولی درخواست تمدید ثبت است (مهلت ارفاقی: ${graceDays + daysLeft} روز مانده).`,
        shouldDetain: false,
      };
    }
    return {
      status: 'expired',
      daysLeft,
      worstDoc: worst.doc,
      worstDocLabel: worst.label,
      reminderTier: 0,
      reminderMessage: `${worst.label} ${Math.abs(daysLeft)} روز پیش منقضی شده است — تا تمدید، تردد غیرمجاز است.`,
      shouldDetain: true,
    };
  }

  if (daysLeft <= 30) {
    const tier: 30 | 14 | 7 | 3 | 1 =
      daysLeft <= 1 ? 1 : daysLeft <= 3 ? 3 : daysLeft <= 7 ? 7 : daysLeft <= 14 ? 14 : 30;
    const msg =
      tier === 1
        ? `هشدار بحرانی: تنها ${daysLeft} روز تا انقضای ${worst.label} باقی است — همین امروز تمدید کنید.`
        : tier === 3
        ? `هشدار فوری: ${daysLeft} روز تا انقضای ${worst.label} باقی مانده است.`
        : tier === 7
        ? `اخطار تمدید: ${daysLeft} روز تا پایان اعتبار ${worst.label} باقی است.`
        : tier === 14
        ? `پیگیری اداری: ${daysLeft} روز تا انقضای ${worst.label} مانده — مدارک را آماده کنید.`
        : `یادآوری: ${daysLeft} روز تا انقضای ${worst.label} باقی مانده است.`;
    return {
      status: 'expiring_soon',
      daysLeft,
      worstDoc: worst.doc,
      worstDocLabel: worst.label,
      reminderTier: tier,
      reminderMessage: msg,
      shouldDetain: false,
    };
  }

  return {
    status: 'active',
    daysLeft,
    worstDoc: worst.doc,
    worstDocLabel: worst.label,
    reminderTier: null,
    reminderMessage: `همه مدارک معتبر هستند (${daysLeft} روز تا نزدیک‌ترین انقضا).`,
    shouldDetain: false,
  };
}

export interface ExpiryForecast {
  total: number;
  byStatus: Record<PermitStatus, number>;
  within30Days: number;
  within60Days: number;
  within90Days: number;
}

export function computeExpiryForecast(
  permits: Record<string, FleetPermitRecord> | undefined,
  nowMs = Date.now()
): ExpiryForecast {
  const byStatus: Record<PermitStatus, number> = {
    active: 0,
    expiring_soon: 0,
    grace: 0,
    expired: 0,
    suspended: 0,
    unregistered: 0,
  };
  let within30Days = 0;
  let within60Days = 0;
  let within90Days = 0;
  const list = Object.values(permits ?? {});
  for (const r of list) {
    const ev = computePermitStatus(r, nowMs);
    byStatus[ev.status]++;
    if (ev.daysLeft >= 0 && ev.daysLeft <= 30) within30Days++;
    if (ev.daysLeft >= 0 && ev.daysLeft <= 60) within60Days++;
    if (ev.daysLeft >= 0 && ev.daysLeft <= 90) within90Days++;
  }
  return { total: list.length, byStatus, within30Days, within60Days, within90Days };
}

// ---------------------------------------------------------------------------
// Signed Offline QR Wire Format (`SHZP1:`)
// ---------------------------------------------------------------------------

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function encodePermitQrCode(rec: FleetPermitRecord): string {
  const minExpSec = Math.floor(
    Math.min(rec.permitExpiryMs, rec.inspectionExpiryMs, rec.insuranceExpiryMs) / 1000
  );
  const body = `${rec.id}|${rec.plate}|${rec.fleetCategory}|${rec.lineNumber ?? ''}|${rec.weightTons ?? 0}|${minExpSec}|${rec.suspended ? 1 : 0}|${rec.renewalPending ? 1 : 0}`;
  const sig = fnv1aHex(`SHZ_PERMIT:${body}`);
  return `SHZP1:${body}|${sig}`;
}

export function decodePermitQrCode(raw: string): {
  validSig: boolean;
  id: string;
  plate: string;
  fleetCategory: FleetCategory;
  lineNumber?: string;
  weightTons: number;
  minExpiryMs: number;
  suspended: boolean;
  renewalPending: boolean;
} | null {
  const t = raw.trim();
  if (!t.startsWith('SHZP1:')) return null;
  const parts = t.slice(6).split('|');
  if (parts.length !== 9) return null;
  const body = parts.slice(0, 8).join('|');
  const sig = parts[8];
  const validSig = fnv1aHex(`SHZ_PERMIT:${body}`) === sig;
  return {
    validSig,
    id: parts[0],
    plate: parts[1],
    fleetCategory: parts[2] as FleetCategory,
    lineNumber: parts[3] || undefined,
    weightTons: Number(parts[4]) || 0,
    minExpiryMs: (Number(parts[5]) || 0) * 1000,
    suspended: parts[6] === '1',
    renewalPending: parts[7] === '1',
  };
}

// ---------------------------------------------------------------------------
// Online Permit Inquiry (REST API when configured, transparent local fallback)
// ---------------------------------------------------------------------------

export function loadPermitInquiryUrl(): string {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(PERMIT_INQUIRY_URL_KEY) ?? '' : '';
  } catch {
    return '';
  }
}

export function savePermitInquiryUrl(url: string): string {
  const clean = url.trim();
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PERMIT_INQUIRY_URL_KEY, clean);
  } catch { /* ignore */ }
  return clean;
}

export interface PermitInquiryResult {
  found: boolean;
  plate: string;
  permit: FleetPermitRecord | null;
  evalResult: EvaluatedPermit;
  allowedInZone: boolean;
  zoneReason?: string;
  shouldDetain: boolean;
  source: 'online_api' | 'local_registry';
  checkedAtMs: number;
}

function normalizePlateKey(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\s\-_]+/g, '')
    .toLowerCase();
}

export async function queryPermitOnline(
  net: ShirazNetwork,
  plateOrQr: string,
  opts: { hourOfDay?: number; point?: Point2D; weightTons?: number } = {}
): Promise<PermitInquiryResult> {
  const nowMs = Date.now();
  const decoded = decodePermitQrCode(plateOrQr);
  const queryPlate = decoded ? decoded.plate : plateOrQr.trim();
  const key = normalizePlateKey(queryPlate);
  const url = loadPermitInquiryUrl();
  let permit: FleetPermitRecord | null = null;
  let source: 'online_api' | 'local_registry' = 'local_registry';

  if (url && typeof fetch !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const sep = url.includes('?') ? '&' : '?';
      const resp = await fetch(`${url}${sep}plate=${encodeURIComponent(queryPlate)}`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as Partial<FleetPermitRecord>;
        if (data && data.plate && typeof data.permitExpiryMs === 'number') {
          permit = {
            id: data.id || `api_${key}`,
            plate: data.plate,
            fleetCategory: data.fleetCategory ?? 'truck_heavy',
            lineNumber: data.lineNumber,
            weightTons: data.weightTons,
            holderLabel: data.holderLabel ?? 'استعلام برخط',
            permitExpiryMs: data.permitExpiryMs,
            inspectionExpiryMs: data.inspectionExpiryMs ?? data.permitExpiryMs,
            insuranceExpiryMs: data.insuranceExpiryMs ?? data.permitExpiryMs,
            suspended: data.suspended,
            suspendReason: data.suspendReason,
            renewalPending: data.renewalPending,
            graceDays: data.graceDays,
          };
          source = 'online_api';
        }
      }
    } catch {
      // Network/timeout fallback -> query local registry transparently
    }
  }

  if (!permit && net.fleetPermits) {
    permit =
      Object.values(net.fleetPermits).find(
        (r) =>
          (decoded && r.id === decoded.id) ||
          normalizePlateKey(r.plate) === key ||
          (r.lineNumber && normalizePlateKey(r.lineNumber) === key)
      ) ?? null;
  }

  if (!permit && decoded && !decoded.validSig) {
    return {
      found: false,
      plate: queryPlate,
      permit: null,
      evalResult: {
        status: 'unregistered',
        daysLeft: -999,
        worstDoc: 'permit',
        worstDocLabel: 'امضای QR نامعتبر',
        reminderTier: 0,
        reminderMessage: 'امضای دیجیتال کد QR جعلی یا دستکاری‌شده است — توقف فوری!',
        shouldDetain: true,
      },
      allowedInZone: false,
      zoneReason: 'امضای QR نامعتبر',
      shouldDetain: true,
      source,
      checkedAtMs: nowMs,
    };
  }

  const evalResult = computePermitStatus(permit, nowMs);
  let allowedInZone = true;
  let zoneReason: string | undefined;
  const checkWeight = opts.weightTons ?? permit?.weightTons ?? 0;
  const hour = opts.hourOfDay ?? new Date(nowMs).getHours();

  if (checkWeight > 0 && net.freightZones) {
    for (const z of Object.values(net.freightZones)) {
      if (!z.active) continue;
      if (!isTruckRestrictedAtHour(z, checkWeight, hour)) continue;
      if (opts.point && !pointInPolygon(opts.point, z.polygon)) continue;
      // Only exempt if permit has explicit matching allowed window covering `hour`
      const exempted =
        permit?.allowedHours && hourMatchesWindow(hour, permit.allowedHours.start, permit.allowedHours.end);
      if (!exempted) {
        allowedInZone = false;
        zoneReason = `ممنوعیت تردد بالای ${z.maxWeightTons} تن در «${z.name}» (${z.restrictedStartHour}:00–${z.restrictedEndHour}:00)`;
        break;
      }
    }
  }

  return {
    found: Boolean(permit),
    plate: permit?.plate ?? queryPlate,
    permit,
    evalResult,
    allowedInZone,
    zoneReason,
    shouldDetain: evalResult.shouldDetain || !allowedInZone,
    source,
    checkedAtMs: nowMs,
  };
}

// ---------------------------------------------------------------------------
// Freight Restriction Zones & Random Field Pull-Over
// ---------------------------------------------------------------------------

export function hourMatchesWindow(hour: number, start: number, end: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (start === end) return true;
  if (start < end) return h >= start && h < end;
  return h >= start || h < end; // wraps midnight (e.g. 22 -> 06)
}

export function isTruckRestrictedAtHour(zone: FreightZone, weightTons: number, hourOfDay: number): boolean {
  if (!zone.active || weightTons <= zone.maxWeightTons) return false;
  return hourMatchesWindow(hourOfDay, zone.restrictedStartHour, zone.restrictedEndHour);
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Randomly selects an active truck in the simulation, runs document + zone inquiry,
 * detains it (`detainedByInspector = true`, halts on road) if permit invalid or restricted,
 * and appends a `FreightStopLog`.
 */
export async function performRandomFreightPullOver(
  net: ShirazNetwork,
  vehicles: Vehicle[],
  hourOfDay: number,
  inspectorName = 'بازرس میدانی سازمان بار'
): Promise<FreightStopLog | null> {
  const candidates = vehicles.filter((v) => v.type === 'truck' && !v.detainedByInspector);
  if (candidates.length === 0) return null;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];

  // Bind a demo/registry truck permit if not yet bound so field inspection always shows realistic outcome
  const truckPermits = Object.values(net.fleetPermits ?? {}).filter((p) =>
    p.fleetCategory.startsWith('truck_')
  );
  let plate = 'نامشخص';
  let weightTons = picked.weightTons ?? 12;
  if (picked.permitId && net.fleetPermits?.[picked.permitId]) {
    plate = net.fleetPermits[picked.permitId].plate;
    weightTons = picked.weightTons ?? net.fleetPermits[picked.permitId].weightTons ?? 12;
  } else if (truckPermits.length > 0 && Math.random() < 0.8) {
    const chosen = truckPermits[Math.floor(Math.random() * truckPermits.length)];
    picked.permitId = chosen.id;
    plate = chosen.plate;
    weightTons = chosen.weightTons ?? 12;
    picked.weightTons = weightTons;
    if (chosen.axleLoadTons) picked.axleLoadTons = chosen.axleLoadTons;
  } else {
    let h = 0;
    for (let i = 0; i < picked.id.length; i++) h = (h * 31 + picked.id.charCodeAt(i)) >>> 0;
    plate = `۶۳-ک-${100 + (h % 899)}`;
    weightTons = picked.weightTons ?? 14;
    picked.weightTons = weightTons;
  }

  const res = await queryPermitOnline(net, plate, {
    hourOfDay,
    point: { x: picked.wx, y: picked.wy },
    weightTons,
  });

  picked.permitStatus = res.evalResult.status;
  const reason = !res.allowedInZone && res.zoneReason
    ? res.zoneReason
    : res.evalResult.reminderMessage;

  if (res.shouldDetain) {
    picked.detainedByInspector = true;
    picked.detainReason = reason;
    picked.speed = 0;
    picked.isBraking = true;
  }

  const stopId = `fstop_${Date.now().toString(36)}_${picked.id}`;
  const log: FreightStopLog = {
    id: stopId,
    vehicleId: picked.id,
    plate: res.plate,
    weightTons,
    permitId: res.permit?.id,
    status: res.evalResult.status,
    detained: res.shouldDetain,
    reason,
    source: res.source,
    x: Math.round(picked.wx),
    y: Math.round(picked.wy),
    checkedAtMs: res.checkedAtMs,
    inspectorName,
  };
  if (!net.freightStops) net.freightStops = {};
  net.freightStops[stopId] = log;
  return log;
}

export function releaseDetainedTruck(
  net: ShirazNetwork,
  vehicles: Vehicle[],
  stopId: string
): boolean {
  const log = net.freightStops?.[stopId];
  if (!log) return false;
  log.releasedAtMs = Date.now();
  const v = vehicles.find((x) => x.id === log.vehicleId);
  if (v) {
    v.detainedByInspector = false;
    v.detainReason = undefined;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Freight Axle ESAL Wear Multiplier (AASHTO 4th-Power Law)
// ---------------------------------------------------------------------------

export interface FreightEsalSummary {
  avgAxleTons: number;
  standardAxleTons: number;
  esalFactor: number; // relative to 8.2t standard single axle
  overloadCount: number;
  truckPermitsCount: number;
  corridorId?: string;
  corridorName?: string;
  maxAxleTons?: number;
}

export function computeFreightAxleEsalFactor(
  net: ShirazNetwork,
  edgeId?: string
): FreightEsalSummary {
  const standardAxleTons = 8.2;
  let corridor: FreightCorridor | undefined;
  if (edgeId && net.freightCorridors) {
    corridor = Object.values(net.freightCorridors).find(
      (c) => c.active && c.edgeIds.includes(edgeId)
    );
  }
  const truckPermits = Object.values(net.fleetPermits ?? {}).filter((p) =>
    p.fleetCategory.startsWith('truck_')
  );
  const maxAxle = corridor?.maxAxleTons ?? 10;
  if (truckPermits.length === 0) {
    return {
      avgAxleTons: standardAxleTons * 0.85,
      standardAxleTons,
      esalFactor: corridor ? 1.35 : 1.0,
      overloadCount: 0,
      truckPermitsCount: 0,
      corridorId: corridor?.id,
      corridorName: corridor?.name,
      maxAxleTons: corridor?.maxAxleTons,
    };
  }
  let sumAxle = 0;
  let sumFourth = 0;
  let overloads = 0;
  for (const p of truckPermits) {
    const axle =
      p.axleLoadTons ??
      (p.fleetCategory === 'truck_heavy'
        ? (p.weightTons ?? 14) * 0.62
        : p.fleetCategory === 'truck_medium'
        ? (p.weightTons ?? 5) * 0.72
        : (p.weightTons ?? 2) * 0.75);
    sumAxle += axle;
    sumFourth += Math.pow(axle / standardAxleTons, 4);
    if (axle > maxAxle) overloads++;
  }
  const avgAxle = sumAxle / truckPermits.length;
  const meanEsal = sumFourth / truckPermits.length;
  // Slightly amplify when edge belongs to an active heavy freight corridor
  const corridorMult = corridor ? 1.25 : 1.0;
  return {
    avgAxleTons: Math.round(avgAxle * 10) / 10,
    standardAxleTons,
    esalFactor: Math.round(meanEsal * corridorMult * 100) / 100,
    overloadCount: overloads,
    truckPermitsCount: truckPermits.length,
    corridorId: corridor?.id,
    corridorName: corridor?.name,
    maxAxleTons: corridor?.maxAxleTons,
  };
}

// ---------------------------------------------------------------------------
// Transit Line Inspector Engine (AD-1)
// ---------------------------------------------------------------------------

export interface LineComplianceMetrics {
  routeId: string;
  lineNumber: string;
  name: string;
  scorePct: number;
  reportsCount: number;
  issuesCount: number;
  stopsCount: number;
  offRouteCount: number;
  skipStopCount: number;
  delayedCount: number;
  activeVehicles: number;
  bunchingCount: number;
  gapCount: number;
  headwayStatus: 'idle' | 'balanced' | 'bunching' | 'gap';
}

function projectPointProgressOnPolyline(pt: Point2D, poly: Point2D[]): number {
  if (poly.length < 2) return 0;
  let bestDist2 = Infinity;
  let bestS = 0;
  let cum = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen2 = dx * dx + dy * dy;
    const segLen = Math.sqrt(segLen2);
    const t =
      segLen2 > 1e-6
        ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / segLen2))
        : 0;
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    const d2 = (pt.x - px) ** 2 + (pt.y - py) ** 2;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestS = cum + t * segLen;
    }
    cum += segLen;
  }
  return bestS;
}

export function computeLineComplianceMetrics(
  net: ShirazNetwork,
  routeId: string,
  vehicles?: Vehicle[]
): LineComplianceMetrics | null {
  const rt = net.transitRoutes?.[routeId];
  if (!rt) return null;
  const reports = (net.inspectionReports ?? []).filter((r) => r.routeId === routeId);
  let issues = 0;
  let offRoute = 0;
  let skipStop = 0;
  let delayed = 0;
  let penalty = 0;
  for (const r of reports) {
    if (r.issue === 'on_time') continue;
    issues++;
    if (r.issue === 'off_route') { offRoute++; penalty += 14; }
    else if (r.issue === 'skip_stop') { skipStop++; penalty += 12; }
    else if (r.issue === 'delayed') { delayed++; penalty += 8; }
    else if (r.issue === 'expired_permit' || r.issue === 'no_permit') penalty += 18;
    else penalty += 10;
  }

  // Automatic Bunching & Gap detection from live fleet vehicles assigned to this line
  let activeVehicles = 0;
  let bunchingCount = 0;
  let gapCount = 0;
  if (vehicles && vehicles.length > 0 && rt.points.length >= 2) {
    const onLine = vehicles.filter((v) => v.assignedRouteId === routeId);
    activeVehicles = onLine.length;
    if (onLine.length >= 2) {
      let totalLen = 0;
      for (let i = 0; i < rt.points.length - 1; i++) {
        totalLen += Math.hypot(rt.points[i + 1].x - rt.points[i].x, rt.points[i + 1].y - rt.points[i].y);
      }
      // Compare consecutive vehicle spacings against route's ideal even spacing
      const idealSpacing = Math.max(85, totalLen / Math.max(2, onLine.length));
      const positions = onLine
        .map((v) => projectPointProgressOnPolyline({ x: v.wx, y: v.wy }, rt.points))
        .sort((a, b) => a - b);
      for (let i = 1; i < positions.length; i++) {
        const gapM = positions[i] - positions[i - 1];
        if (gapM < idealSpacing * 0.35) bunchingCount++;
        else if (gapM > idealSpacing * 1.85) gapCount++;
      }
      penalty += Math.min(27, bunchingCount * 9) + Math.min(21, gapCount * 7);
    }
  }

  const headwayStatus: LineComplianceMetrics['headwayStatus'] =
    activeVehicles < 2
      ? 'idle'
      : bunchingCount > 0
      ? 'bunching'
      : gapCount > 0
      ? 'gap'
      : 'balanced';

  return {
    routeId: rt.id,
    lineNumber: rt.lineNumber ?? rt.id,
    name: rt.name,
    scorePct: Math.max(20, Math.min(100, 100 - penalty)),
    reportsCount: reports.length,
    issuesCount: issues,
    stopsCount: getOrderedRouteStops(net, rt).length,
    offRouteCount: offRoute,
    skipStopCount: skipStop,
    delayedCount: delayed,
    activeVehicles,
    bunchingCount,
    gapCount,
    headwayStatus,
  };
}

export function submitInspectionReport(
  net: ShirazNetwork,
  input: Omit<InspectionReport, 'id' | 'createdAtMs'>
): InspectionReport {
  const rec: InspectionReport = {
    ...input,
    id: `insp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    createdAtMs: Date.now(),
    synced: typeof navigator !== 'undefined' ? navigator.onLine : true,
  };
  if (!net.inspectionReports) net.inspectionReports = [];
  net.inspectionReports.unshift(rec);
  if (!rec.synced && typeof localStorage !== 'undefined') {
    try {
      const prev = JSON.parse(localStorage.getItem(INSPECTION_QUEUE_KEY) ?? '[]') as string[];
      prev.push(rec.id);
      localStorage.setItem(INSPECTION_QUEUE_KEY, JSON.stringify(prev));
    } catch { /* ignore */ }
  }
  return rec;
}

// ---------------------------------------------------------------------------
// Demo Seeder (clearly marked `isDemo: true`)
// ---------------------------------------------------------------------------

export function buildDemoComplianceIntoNetwork(net: ShirazNetwork, nowMs = Date.now()): {
  permits: number;
  posts: number;
  zones: number;
  bays: number;
  corridors: number;
  terminals: number;
} {
  const nodes = Object.values(net.nodes);
  let minX = -300, maxX = 300, minY = -200, maxY = 200;
  if (nodes.length > 0) {
    minX = Math.min(...nodes.map((n) => n.x));
    maxX = Math.max(...nodes.map((n) => n.x));
    minY = Math.min(...nodes.map((n) => n.y));
    maxY = Math.max(...nodes.map((n) => n.y));
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = Math.max(180, (maxX - minX) * 0.25);
  const ry = Math.max(140, (maxY - minY) * 0.25);

  if (!net.fleetPermits) net.fleetPermits = {};
  if (!net.inspectionPosts) net.inspectionPosts = {};
  if (!net.freightZones) net.freightZones = {};
  if (!net.freightCorridors) net.freightCorridors = {};
  if (!net.freightTerminals) net.freightTerminals = {};
  if (!net.loadingBays) net.loadingBays = {};

  for (const [k, v] of Object.entries(net.fleetPermits)) if (v.isDemo) delete net.fleetPermits[k];
  for (const [k, v] of Object.entries(net.inspectionPosts)) if (v.isDemo) delete net.inspectionPosts[k];
  for (const [k, v] of Object.entries(net.freightZones)) if (v.isDemo) delete net.freightZones[k];
  for (const [k, v] of Object.entries(net.freightCorridors)) if (v.isDemo) delete net.freightCorridors[k];
  for (const [k, v] of Object.entries(net.freightTerminals)) if (v.isDemo) delete net.freightTerminals[k];
  for (const [k, v] of Object.entries(net.loadingBays)) if (v.isDemo) delete net.loadingBays[k];

  const demos: FleetPermitRecord[] = [
    { id: 'pm_bus80_1', plate: '۶۳-ب-۸۰۱', fleetCategory: 'bus', routeId: 'demo_tr_bus80', lineNumber: '80', holderLabel: 'اتوبوس خط ۸۰ #۱', permitExpiryMs: nowMs + 140 * DAY_MS, inspectionExpiryMs: nowMs + 95 * DAY_MS, insuranceExpiryMs: nowMs + 210 * DAY_MS, isDemo: true },
    { id: 'pm_bus71_1', plate: '۶۳-ب-۷۱۲', fleetCategory: 'bus', routeId: 'demo_tr_bus71', lineNumber: '71', holderLabel: 'اتوبوس خط ۷۱ #۱', permitExpiryMs: nowMs + 18 * DAY_MS, inspectionExpiryMs: nowMs + 120 * DAY_MS, insuranceExpiryMs: nowMs + 90 * DAY_MS, isDemo: true },
    { id: 'pm_taxi4_1', plate: '۶۳-ت-۴۰۴', fleetCategory: 'taxi', routeId: 'demo_tr_taxi4', lineNumber: 'T4', holderLabel: 'تاکسی خط ۴ #۴', permitExpiryMs: nowMs + 6 * DAY_MS, inspectionExpiryMs: nowMs + 45 * DAY_MS, insuranceExpiryMs: nowMs + 100 * DAY_MS, isDemo: true },
    { id: 'pm_van3_1', plate: '۶۳-و-۳۱۱', fleetCategory: 'van', routeId: 'demo_tr_van3', lineNumber: 'V3', holderLabel: 'ون خط ۳ #۱', permitExpiryMs: nowMs - 3 * DAY_MS, inspectionExpiryMs: nowMs + 60 * DAY_MS, insuranceExpiryMs: nowMs + 120 * DAY_MS, renewalPending: true, graceDays: 7, isDemo: true },
    { id: 'pm_trk_light', plate: '۶۳-ک-۲۱۵', fleetCategory: 'truck_light', weightTons: 1.8, axleLoadTons: 1.4, holderLabel: 'وانت بار سبک', permitExpiryMs: nowMs + 80 * DAY_MS, inspectionExpiryMs: nowMs + 40 * DAY_MS, insuranceExpiryMs: nowMs + 75 * DAY_MS, isDemo: true },
    { id: 'pm_trk_med', plate: '۶۳-ک-۵۱۲', fleetCategory: 'truck_medium', weightTons: 5, axleLoadTons: 3.8, holderLabel: 'کامیونت توزیع', permitExpiryMs: nowMs + 2 * DAY_MS, inspectionExpiryMs: nowMs + 10 * DAY_MS, insuranceExpiryMs: nowMs + 100 * DAY_MS, isDemo: true },
    { id: 'pm_trk_exp', plate: '۶۳-ک-۸۸۹', fleetCategory: 'truck_heavy', weightTons: 14, axleLoadTons: 9.8, holderLabel: 'کامیون باری سنگین', permitExpiryMs: nowMs - 12 * DAY_MS, inspectionExpiryMs: nowMs - 5 * DAY_MS, insuranceExpiryMs: nowMs + 30 * DAY_MS, allowedHours: { start: 22, end: 6 }, isDemo: true },
    { id: 'pm_trk_sus', plate: '۶۳-ک-۹۰۲', fleetCategory: 'truck_heavy', weightTons: 20, axleLoadTons: 11.4, holderLabel: 'تریلی باربری', permitExpiryMs: nowMs + 50 * DAY_MS, inspectionExpiryMs: nowMs + 50 * DAY_MS, insuranceExpiryMs: nowMs + 50 * DAY_MS, suspended: true, suspendReason: 'ورود مکرر در ساعت ممنوعه', allowedHours: { start: 22, end: 6 }, isDemo: true },
  ];
  demos.forEach((d) => { net.fleetPermits![d.id] = d; });

  net.inspectionPosts['post_central'] = { id: 'post_central', name: 'پست بازرسی پایانه مرکزی', postKind: 'terminal', x: Math.round(cx - rx * 0.4), y: Math.round(cy), routeIds: ['demo_tr_bus80', 'demo_tr_bus71'], active: true, isDemo: true };
  net.inspectionPosts['post_taxi_e'] = { id: 'post_taxi_e', name: 'پست بازرسی تاکسی شرق', postKind: 'mobile', x: Math.round(cx + rx * 0.7), y: Math.round(cy + ry * 0.2), routeIds: ['demo_tr_taxi4'], active: true, isDemo: true };
  net.inspectionPosts['post_freight_w'] = { id: 'post_freight_w', name: 'ایست بازرسی بار ورودی غرب', postKind: 'freight_checkpoint', x: Math.round(cx - rx * 1.1), y: Math.round(cy + ry * 0.35), active: true, isDemo: true };

  net.freightZones['fz_core'] = {
    id: 'fz_core',
    name: 'محدوده ممنوعیت بار هسته مرکزی',
    polygon: [
      { x: cx - rx * 0.85, y: cy - ry * 0.75 },
      { x: cx + rx * 0.85, y: cy - ry * 0.75 },
      { x: cx + rx * 0.85, y: cy + ry * 0.75 },
      { x: cx - rx * 0.85, y: cy + ry * 0.75 },
    ],
    maxWeightTons: 6,
    restrictedStartHour: 6,
    restrictedEndHour: 22,
    active: true,
    isDemo: true,
  };

  // Pick real highway/bypass/arterial edges on the southern/outer edge for the freight corridor
  const heavyEdges = Object.values(net.edges)
    .filter((e) => !e.closed && (e.roadClass === 'expressway' || e.roadClass === 'bypass' || e.roadClass === 'arterial'))
    .sort((a, b) => (b.cy - a.cy) || (b.lanesForward - a.lanesForward))
    .slice(0, 6);
  const corrPts: Point2D[] = [];
  for (const e of heavyEdges) {
    const c = getEdgeCurve(e, net.nodes);
    if (c) corrPts.push(c.p0, c.p1, c.p2);
  }
  const corridor: FreightCorridor = {
    id: 'fc_ring_heavy',
    name: 'کریدور عبوری بار کمربندی / رحمت',
    edgeIds: heavyEdges.map((e) => e.id),
    points: corrPts.length >= 2
      ? corrPts
      : [
          { x: cx - rx * 1.35, y: cy + ry * 1.0 },
          { x: cx, y: cy + ry * 1.1 },
          { x: cx + rx * 1.35, y: cy + ry * 0.95 },
        ],
    maxWeightTons: 26,
    maxAxleTons: 10,
    allowedStartHour: 0,
    allowedEndHour: 24,
    active: true,
    color: '#92400e',
    isDemo: true,
  };
  net.freightCorridors[corridor.id] = corridor;

  const terminals: FreightTerminal[] = [
    {
      id: 'ft_west_staging',
      name: 'پایانه بار و توقف‌گاه شبانه غرب',
      x: Math.round(cx - rx * 1.25),
      y: Math.round(cy + ry * 0.92),
      capacity: 45,
      stagingBays: 12,
      kind: 'staging',
      openStartHour: 0,
      openEndHour: 24,
      isDemo: true,
    },
    {
      id: 'ft_weigh_1',
      name: 'ایستگاه باسکول و کنترل بار محور جنوب',
      x: Math.round(cx + rx * 0.45),
      y: Math.round(cy + ry * 1.02),
      capacity: 12,
      stagingBays: 4,
      kind: 'weigh_station',
      openStartHour: 0,
      openEndHour: 24,
      isDemo: true,
    },
  ];
  terminals.forEach((t) => { net.freightTerminals![t.id] = t; });

  net.loadingBays['bay_1'] = { id: 'bay_1', name: 'خلیج تخلیه بازار مرکزی', x: Math.round(cx + rx * 0.15), y: Math.round(cy - ry * 0.18), capacity: 2, maxStayMin: 15, activeStartHour: 6, activeEndHour: 23, isDemo: true };
  net.loadingBays['bay_2'] = { id: 'bay_2', name: 'خلیج بارگیری شمالی', x: Math.round(cx - rx * 0.3), y: Math.round(cy - ry * 0.45), capacity: 3, maxStayMin: 20, activeStartHour: 6, activeEndHour: 23, isDemo: true };
  net.showComplianceLayer = true;

  return {
    permits: demos.length,
    posts: 3,
    zones: 1,
    bays: 2,
    corridors: 1,
    terminals: terminals.length,
  };
}

// ---------------------------------------------------------------------------
// CSV Exports (Bulk SMS Reminder Ready + Inspection Reports)
// ---------------------------------------------------------------------------

export function exportPermitsSmsCsv(permits: Record<string, FleetPermitRecord> | undefined, nowMs = Date.now()): string {
  const bom = '\uFEFF';
  const hdr = 'پلاک,کلاس ناوگان,شماره خط,وضعیت,روز باقی‌مانده,مدرک دارای اولویت,پیام پیشنهادی پیامک';
  const rows = Object.values(permits ?? {}).map((r) => {
    const ev = computePermitStatus(r, nowMs);
    return `${r.plate},${FLEET_CATEGORY_LABEL[r.fleetCategory]},${r.lineNumber ?? '-'},${PERMIT_STATUS_META[ev.status].label},${ev.daysLeft},${ev.worstDocLabel},"${ev.reminderMessage}"`;
  });
  return bom + [hdr, ...rows].join('\n');
}

export function exportInspectionReportsCsv(reports: InspectionReport[] | undefined): string {
  const bom = '\uFEFF';
  const hdr = 'زمان,بازرس,پلاک,شماره خط,نوع تخلف/وضعیت,یادداشت';
  const rows = (reports ?? []).map((r) => {
    const ts = new Date(r.createdAtMs).toLocaleString('fa-IR');
    return `"${ts}","${r.inspectorName}",${r.plate},${r.lineNumber ?? '-'},"${INSPECTION_ISSUE_LABEL[r.issue]}","${r.note.replace(/"/g, '')}"`;
  });
  return bom + [hdr, ...rows].join('\n');
}
