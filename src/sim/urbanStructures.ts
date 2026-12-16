/**
 * Phase BT: Urban Structures (Pedestrian Overpass, Billboard, Urban LED Wall, VMS),
 * Heavy-Lift Crane Logistics & Tow-Away Enforcement / Municipal Impound Workflow.
 */

import type { RoadWorkZone, ShirazNetwork } from './types';

export type UrbanStructureKind = 'ped_overpass' | 'billboard' | 'urban_led_wall' | 'vms_sign';

export interface UrbanStructureAsset {
  id: string;
  kind: UrbanStructureKind;
  title: string;
  edgeId: string;
  areaM2: number;
  clearanceM: number;
  weightTon: number;
  hasEscalator?: boolean;
  escalatorOperational?: boolean;
  hasElevator?: boolean;
  elevatorOperational?: boolean;
  nightBrightnessPct?: number;
  distanceToSignalM?: number;
  monthlyAdRevenueToman: number;
  monthlyPowerMaintToman: number;
  installCostToman: number;
}

export interface StructureAuditResult {
  id: string;
  title: string;
  warnings: string[];
  pedestrianBypassRisk: 'low' | 'medium' | 'high';
  annualNetRoiToman: number;
  paybackYears: number | null;
}

export function auditUrbanStructure(asset: UrbanStructureAsset): StructureAuditResult {
  const warnings: string[] = [];
  let pedestrianBypassRisk: 'low' | 'medium' | 'high' = 'low';

  if (asset.kind === 'ped_overpass') {
    if (asset.clearanceM < 5.5) {
      warnings.push(`ارتفاع آزاد پل (${asset.clearanceM}m) کمتر از استاندارد ۵.۵ متر است — خطر برخورد خودروهای سنگین`);
    }
    if (asset.hasEscalator && asset.escalatorOperational === false) {
      warnings.push('پله‌برقی پل عابر خراب است — افزایش عبور عابر از عرض سواره');
      pedestrianBypassRisk = 'high';
    } else if (asset.hasElevator && asset.elevatorOperational === false) {
      warnings.push('آسانسور پل عابر از کار افتاده است — افت دسترسی‌پذیری سالمندان/معلولین');
      pedestrianBypassRisk = 'medium';
    }
  }

  if (asset.kind === 'billboard' || asset.kind === 'urban_led_wall') {
    if (typeof asset.distanceToSignalM === 'number' && asset.distanceToSignalM < 45) {
      warnings.push(`فاصله تا چراغ/تقاطع (${asset.distanceToSignalM}m) زیر ۴۵ متر است — ریسک حواس‌پرتی و انسداد دید (billboard_block)`);
    }
    if (asset.areaM2 >= 60) {
      warnings.push('سازه سنگین با بار باد بالا — الزام به بازدید سالانه جوشکاری و آمادگی حالت طوفان/بحران');
    }
  }

  if (asset.kind === 'urban_led_wall' && (asset.nightBrightnessPct ?? 30) > 35) {
    warnings.push(`روشنایی شبانه (${asset.nightBrightnessPct}٪) بالاتر از سقف مجاز ۳۵٪ است — خطر خیره‌شدن چشم راننده (Glare)`);
  }

  const annualNetRoiToman = Math.round((asset.monthlyAdRevenueToman - asset.monthlyPowerMaintToman) * 12);
  const paybackYears =
    annualNetRoiToman > 0 && asset.installCostToman > 0
      ? Math.round((asset.installCostToman / annualNetRoiToman) * 10) / 10
      : null;

  return { id: asset.id, title: asset.title, warnings, pedestrianBypassRisk, annualNetRoiToman, paybackYears };
}

export interface CraneLiftInput {
  loadWeightTon: number;
  liftRadiusM: number;
  liftHeightM: number;
  transportHeightM: number;
  nightShifts: number;
  escortVehicles: number;
  edgeId: string;
}

export interface CraneLiftPlan {
  recommendedCraneTons: 25 | 50 | 100 | 200;
  outriggerBlockedWidthM: number;
  trailerCount: number;
  clearanceConflicts: Array<{ edgeId: string; name: string; clearanceM: number }>;
  estimatedCostToman: number;
  breakdown: {
    mobilizationToman: number;
    craneShiftsToman: number;
    transportAndEscortToman: number;
    riggerAndWorkZoneToman: number;
  };
  permitsChecklist: string[];
}

export function estimateCraneOperation(net: ShirazNetwork, input: CraneLiftInput): CraneLiftPlan {
  const effectiveMoment = input.loadWeightTon * Math.max(4, input.liftRadiusM);
  const recommendedCraneTons: 25 | 50 | 100 | 200 =
    effectiveMoment <= 80 && input.loadWeightTon <= 8
      ? 25
      : effectiveMoment <= 220 && input.loadWeightTon <= 20
        ? 50
        : effectiveMoment <= 550 && input.loadWeightTon <= 45
          ? 100
          : 200;

  const shifts = Math.max(1, Math.round(input.nightShifts));
  const outriggerBlockedWidthM =
    recommendedCraneTons === 25 ? 4.0 : recommendedCraneTons === 50 ? 5.2 : recommendedCraneTons === 100 ? 6.5 : 8.0;
  const trailerCount = Math.max(1, Math.ceil(input.loadWeightTon / 24));

  const clearanceConflicts: Array<{ edgeId: string; name: string; clearanceM: number }> = [];
  for (const e of Object.values(net.edges)) {
    if (typeof e.clearanceM === 'number' && e.clearanceM < input.transportHeightM) {
      clearanceConflicts.push({ edgeId: e.id, name: e.name || e.id, clearanceM: e.clearanceM });
    }
  }

  const ratePerShift =
    recommendedCraneTons === 25
      ? 28_000_000
      : recommendedCraneTons === 50
        ? 46_000_000
        : recommendedCraneTons === 100
          ? 78_000_000
          : 135_000_000;

  const mobilizationToman = Math.round(ratePerShift * 0.45);
  const craneShiftsToman = Math.round(ratePerShift * shifts);
  const transportAndEscortToman = Math.round((trailerCount * 14_000_000 + Math.max(0, input.escortVehicles) * 5_500_000) * shifts);
  const riggerAndWorkZoneToman = Math.round(12_500_000 * shifts);

  return {
    recommendedCraneTons,
    outriggerBlockedWidthM,
    trailerCount,
    clearanceConflicts,
    estimatedCostToman: mobilizationToman + craneShiftsToman + transportAndEscortToman + riggerAndWorkZoneToman,
    breakdown: { mobilizationToman, craneShiftsToman, transportAndEscortToman, riggerAndWorkZoneToman },
    permitsChecklist: [
      'مجوز تردد شبانه سنگین (۲۲:۰۰ تا ۰۶:۰۰) از سامانه مجوزها',
      'بیمه مسئولیت مدنی و شخص ثالث عملیات بالابری',
      'هماهنگی برق هوایی، تأسیسات زیرسطحی و پلیت فولادی زیر جک',
      'طرح ترافیکی انسداد و ایمن‌سازی کارگاه (قیف ورود/خروج و چراغ چشمک‌زن)',
    ],
  };
}

export function buildCraneWorkZone(edgeId: string, startM: number, lengthM: number, plan: CraneLiftPlan): RoadWorkZone {
  return {
    id: `wz_crane_${Date.now().toString(36)}`,
    startM: Math.max(0, startM),
    endM: Math.max(startM + 10, startM + lengthM),
    anchor: 'right_curb',
    offsetFromAnchorM: 0,
    blockedWidthM: plan.outriggerBlockedWidthM,
    taperInM: 20,
    taperOutM: 15,
    barrier: 'new_jersey',
    enabled: true,
    label: `کارگاه شبانه جرثقیل ${plan.recommendedCraneTons} تن`,
  };
}

// === Tow-Away Enforcement & Municipal Impound Workflow ===

export type TowAwayStatus =
  | 'warned'
  | 'hooked_on_scene'
  | 'in_transit'
  | 'impounded'
  | 'released_on_scene'
  | 'released_paid'
  | 'disputed';

export type TowViolationReason =
  | 'blocking_ambulance_hydrant'
  | 'blocking_garage_ramp'
  | 'no_stopping_tow_zone'
  | 'double_parking_arterial';

export interface TowAwayRecord {
  id: string;
  releaseCode: string;
  plate: string;
  edgeId: string;
  streetName: string;
  reason: TowViolationReason;
  status: TowAwayStatus;
  towSignPresent: boolean;
  photoEvidenceAttached: boolean;
  ownerSmsSent: boolean;
  graceWaitMin: number;
  impoundLotId: string;
  impoundLotName: string;
  distanceKm: number;
  daysStored: number;
  baseFineToman: number;
  towFeeToman: number;
  storageFeeToman: number;
  totalDueToman: number;
  createdAtIso: string;
  disputeNote?: string;
}

export const TOW_POLICY = {
  regularGraceMin: 10,
  immediateEmergencyGraceMin: 0,
  baseFineToman: 250_000,
  hookDropFeePct: 50,
  towBaseToman: 550_000,
  towPerKmToman: 65_000,
  dailyStorageToman: 95_000,
} as const;

export const TOW_REASON_LABEL: Record<TowViolationReason, string> = {
  blocking_ambulance_hydrant: 'انسداد مسیر امدادی / شیر آتش‌نشانی (فوری)',
  blocking_garage_ramp: 'سد معبر ورودی پارکینگ / رمپ معلولین (فوری)',
  no_stopping_tow_zone: 'توقف در محدوده تابلو حمل با جرثقیل',
  double_parking_arterial: 'پارک دوبل در معبر شریانی پرتردد',
};

export interface ImpoundLotOption {
  id: string;
  name: string;
  distanceKm: number;
}

export function selectNearestImpoundLot(net: ShirazNetwork, edgeId: string): ImpoundLotOption {
  const lots = Object.values(net.smartParkingLots ?? {}).filter(
    (l) => l.kind === 'surface_lot' || l.kind === 'park_and_ride',
  );
  if (lots.length > 0) {
    const pick = lots[Math.abs(edgeId.split('').reduce((s, c) => s + c.charCodeAt(0), 0)) % lots.length];
    return { id: pick.id, name: `توقیفگاه / پارکینگ ${pick.name}`, distanceKm: 3.4 };
  }
  return { id: 'impound_central_shiraz', name: 'پارکینگ توقیفی مرکزی شهرداری', distanceKm: 4.2 };
}

export function computeTowFees(params: {
  reason: TowViolationReason;
  distanceKm: number;
  daysStored: number;
  releasedOnScene?: boolean;
}): { baseFineToman: number; towFeeToman: number; storageFeeToman: number; totalDueToman: number } {
  const baseFineToman =
    params.reason === 'blocking_ambulance_hydrant'
      ? Math.round(TOW_POLICY.baseFineToman * 1.6)
      : TOW_POLICY.baseFineToman;

  const fullTow = Math.round(TOW_POLICY.towBaseToman + Math.max(1, params.distanceKm) * TOW_POLICY.towPerKmToman);
  const towFeeToman = params.releasedOnScene
    ? Math.round((fullTow * TOW_POLICY.hookDropFeePct) / 100)
    : fullTow;

  const storageFeeToman = params.releasedOnScene ? 0 : Math.max(0, params.daysStored) * TOW_POLICY.dailyStorageToman;
  return { baseFineToman, towFeeToman, storageFeeToman, totalDueToman: baseFineToman + towFeeToman + storageFeeToman };
}

export function createTowAwayCase(
  net: ShirazNetwork,
  input: {
    plate: string;
    edgeId: string;
    reason: TowViolationReason;
    photoEvidenceAttached: boolean;
    distanceKm?: number;
    ownerArrivedBeforeDeparture?: boolean;
  },
): { ok: true; record: TowAwayRecord } | { ok: false; error: string } {
  const edge = net.edges[input.edgeId];
  const towSignPresent = Boolean(edge?.trafficSigns?.some((s) => s.enabled && s.kind === 'tow_away'));
  const isEmergencyBlock =
    input.reason === 'blocking_ambulance_hydrant' || input.reason === 'blocking_garage_ramp';

  // Legal safeguard: non-emergency tow REQUIRES active tow_away sign on the edge!
  if (!isEmergencyBlock && !towSignPresent) {
    return { ok: false, error: 'در این معبر تابلوی فعال «حمل با جرثقیل» وجود ندارد؛ بدون تابلو فقط برای انسداد امدادی/پارکینگ مجاز است' };
  }
  // Transparency safeguard: mandatory pre-tow photo evidence prevents disputes
  if (!input.photoEvidenceAttached) {
    return { ok: false, error: 'ثبت عکس مستند پیش از حمل (قبل از قلاب‌زدن) برای جلوگیری از شکایت الزامی است' };
  }

  const lot = selectNearestImpoundLot(net, input.edgeId);
  const distanceKm = input.distanceKm ?? lot.distanceKm;
  const releasedOnScene = Boolean(input.ownerArrivedBeforeDeparture);
  const daysStored = releasedOnScene ? 0 : 1;
  const fees = computeTowFees({ reason: input.reason, distanceKm, daysStored, releasedOnScene });
  const rand = Math.floor(100000 + Math.random() * 899999);

  return {
    ok: true,
    record: {
      id: `tow_${Date.now().toString(36)}_${rand.toString().slice(-3)}`,
      releaseCode: `REL-${rand}`,
      plate: input.plate.trim(),
      edgeId: input.edgeId,
      streetName: edge?.name || input.edgeId,
      reason: input.reason,
      status: releasedOnScene ? 'released_on_scene' : 'impounded',
      towSignPresent,
      photoEvidenceAttached: true,
      ownerSmsSent: true,
      graceWaitMin: isEmergencyBlock ? TOW_POLICY.immediateEmergencyGraceMin : TOW_POLICY.regularGraceMin,
      impoundLotId: lot.id,
      impoundLotName: lot.name,
      distanceKm,
      daysStored,
      ...fees,
      createdAtIso: new Date().toISOString(),
    },
  };
}

export function lookupImpoundedCarByPlate(records: TowAwayRecord[], queryPlate: string): TowAwayRecord[] {
  const norm = (s: string) => s.replace(/[\s\-_]/g, '').toLowerCase();
  const q = norm(queryPlate);
  if (!q) return [];
  return records.filter((r) => norm(r.plate).includes(q));
}

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTowReceiptPrintHtml(rec: TowAwayRecord): string {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8" /><title>قبض انتقال و ترخیص خودرو — ${escHtml(rec.releaseCode)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#0f172a;line-height:1.7}h1{font-size:18px;margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:7px;text-align:right}th{background:#f1f5f9}.badge{display:inline-block;padding:2px 8px;border-radius:6px;background:#e0f2fe;font-weight:bold}@media print{.no-print{display:none}}</style></head>
<body>
<button class="no-print" onclick="window.print()" style="margin-bottom:10px;padding:6px 12px;cursor:pointer">چاپ / ذخیره PDF</button>
<h1>قبض رسمی انتقال با جرثقیل و ترخیص از پارکینگ توقیفی</h1>
<div>کد ترخیص: <span class="badge">${escHtml(rec.releaseCode)}</span> · پلاک: <strong>${escHtml(rec.plate)}</strong> · وضعیت: <strong>${escHtml(rec.status)}</strong></div>
<div>محل تخلف: ${escHtml(rec.streetName)} · علت: ${escHtml(TOW_REASON_LABEL[rec.reason])}</div>
<div>توقیفگاه مقصد: <strong>${escHtml(rec.impoundLotName)}</strong> (فاصله حمل: ${rec.distanceKm} km · مدت نگهداری: ${rec.daysStored} روز)</div>
<div>مستندات پیش از حمل: عکس مستند (${rec.photoEvidenceAttached ? 'ثبت شد ✓' : 'ندارد'}) · پیامک به مالک (${rec.ownerSmsSent ? 'ارسال شد ✓' : 'خیر'}) · مهلت هشدار: ${rec.graceWaitMin} دقیقه</div>
<table>
  <thead><tr><th>شرح هزینه</th><th>مبلغ (تومان)</th></tr></thead>
  <tbody>
    <tr><td>جریمه انتظامی تخلف</td><td>${rec.baseFineToman.toLocaleString('fa-IR')}</td></tr>
    <tr><td>هزینه حمل با جرثقیل ${rec.status === 'released_on_scene' ? '(تعرفه آزادسازی در محل ۵۰٪)' : ''}</td><td>${rec.towFeeToman.toLocaleString('fa-IR')}</td></tr>
    <tr><td>حق نگهداری پارکینگ توقیفی (${rec.daysStored} روز)</td><td>${rec.storageFeeToman.toLocaleString('fa-IR')}</td></tr>
    <tr><th>جمع قابل پرداخت</th><th>${rec.totalDueToman.toLocaleString('fa-IR')} تومان</th></tr>
  </tbody>
</table>
</body></html>`;
}
