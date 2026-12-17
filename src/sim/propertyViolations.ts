/**
 * Phase CH: Unified Property Dossier (کد نوسازی + پلاک ثبتی),
 * Sidewalk Encroachment Anti-Denial Escalation Ladder,
 * Surprise Construction Violations & Stop-Work Orders,
 * Article 100 Commission Workflow (کمیسیون ماده ۱۰۰),
 * Urban Planning / Real-Estate Clearance Gate (مفاصاحساب / عدم خلاف),
 * & Regional-Zoning Revenue / Debt Collection Unit (واحد درآمد و وصول مطالبات بر اساس فی منطقه‌بندی).
 */

import { deterministicHex64 } from './interAgencyWorkflow';
import { formatJalaliDisplay, type JalaliDate } from './scheduledEvents';
import { addJalaliMonths, redactPlateAndPhone } from './teamAccess';

export type RegionalZoneCode = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5';
export type PropertyUsageKind = 'residential' | 'commercial' | 'office' | 'industrial' | 'mixed';

export interface RegionalZoneTariff {
  code: RegionalZoneCode;
  label: string;
  /** Indicative regional valuation base rate `P` / `فی منطقه‌بندی` (Toman per m²) */
  baseRatePerM2Toman: number;
  /** Base sidewalk encroachment fine for 1st seizure / repeat citation (Toman) */
  encroachmentBaseFineToman: number;
}

export const REGIONAL_ZONING_TARIFFS: Record<RegionalZoneCode, RegionalZoneTariff> = {
  Z1: { code: 'Z1', label: 'منطقه ۱ (ممتاز / تجاری مرکزی)', baseRatePerM2Toman: 4_800_000, encroachmentBaseFineToman: 6_500_000 },
  Z2: { code: 'Z2', label: 'منطقه ۲ (شریانی / شمال‌غرب و بلوارهای اصلی)', baseRatePerM2Toman: 3_600_000, encroachmentBaseFineToman: 4_800_000 },
  Z3: { code: 'Z3', label: 'منطقه ۳ (مسکونی-تجاری میانی)', baseRatePerM2Toman: 2_600_000, encroachmentBaseFineToman: 3_400_000 },
  Z4: { code: 'Z4', label: 'منطقه ۴ (مسکونی استاندارد)', baseRatePerM2Toman: 1_850_000, encroachmentBaseFineToman: 2_500_000 },
  Z5: { code: 'Z5', label: 'منطقه ۵ (پیرامونی / کم‌تراکم)', baseRatePerM2Toman: 1_200_000, encroachmentBaseFineToman: 1_800_000 },
};

export const USAGE_MULTIPLIER: Record<PropertyUsageKind, { label: string; factor: number }> = {
  residential: { label: 'مسکونی', factor: 1.0 },
  office: { label: 'اداری', factor: 1.45 },
  mixed: { label: 'مسکونی-تجاری مختلط', factor: 1.65 },
  commercial: { label: 'تجاری / صنفی', factor: 2.2 },
  industrial: { label: 'صنعتی / کارگاهی', factor: 1.3 },
};

export type ViolationFeeKind =
  | 'article_100_fine'
  | 'encroachment_fine'
  | 'construction_dues'
  | 'change_of_use_fee'
  | 'towing_storage';

export interface RegionalFeeCalculation {
  zoneCode: RegionalZoneCode;
  baseZoneRateToman: number;
  usageFactor: number;
  corridorFactor: number;
  repeatMultiplier: number;
  areaM2: number;
  principalToman: number;
  formulaText: string;
}

/**
 * Transparent regional-zoning pricing formula (`فی منطقه‌بندی`) for revenue dues,
 * Article 100 penalties, change-of-use charges & repeated sidewalk encroachments.
 */
export function computeRegionalFeeBreakdown(input: {
  zoneCode: RegionalZoneCode;
  usageKind: PropertyUsageKind;
  feeKind: ViolationFeeKind;
  areaM2?: number;
  corridorWidthM?: number;
  repeatCount?: number;
}): RegionalFeeCalculation {
  const tariff = REGIONAL_ZONING_TARIFFS[input.zoneCode];
  const usageFactor = USAGE_MULTIPLIER[input.usageKind].factor;
  const widthM = Math.max(6, input.corridorWidthM ?? 14);
  const corridorFactor = widthM >= 35 ? 1.35 : widthM >= 20 ? 1.18 : 1.0;
  const repeats = Math.max(1, Math.round(input.repeatCount ?? 1));
  const repeatMultiplier = repeats === 1 ? 1.0 : repeats === 2 ? 1.5 : repeats === 3 ? 2.25 : 3.0;
  const areaM2 = Math.max(1, input.areaM2 ?? 1);

  if (input.feeKind === 'encroachment_fine') {
    const principalToman = Math.round(tariff.encroachmentBaseFineToman * corridorFactor * repeatMultiplier);
    return {
      zoneCode: input.zoneCode,
      baseZoneRateToman: tariff.encroachmentBaseFineToman,
      usageFactor: 1,
      corridorFactor,
      repeatMultiplier,
      areaM2: 0,
      principalToman,
      formulaText: `نرخ پایه سدمعبر ${tariff.code} (${tariff.encroachmentBaseFineToman.toLocaleString('fa-IR')}) × ضریب معبر ${corridorFactor} × ضریب تکرار ${repeatMultiplier}`,
    };
  }

  const kindRateFactor =
    input.feeKind === 'article_100_fine'
      ? 1.5
      : input.feeKind === 'change_of_use_fee'
      ? 1.8
      : input.feeKind === 'construction_dues'
      ? 0.35
      : 0.25;
  const principalToman = Math.round(tariff.baseRatePerM2Toman * areaM2 * usageFactor * corridorFactor * kindRateFactor * repeatMultiplier);
  return {
    zoneCode: input.zoneCode,
    baseZoneRateToman: tariff.baseRatePerM2Toman,
    usageFactor,
    corridorFactor,
    repeatMultiplier,
    areaM2,
    principalToman,
    formulaText: `فی ${tariff.code} (${tariff.baseRatePerM2Toman.toLocaleString('fa-IR')}) × ${areaM2}m² × کاربری ${usageFactor} × معبر ${corridorFactor} × ضریب نوع ${kindRateFactor} × تکرار ${repeatMultiplier}`,
  };
}

export type EncroachmentStage = 'warning_1' | 'warning_2' | 'seizure_report' | 'license_hold';
export type ConstructionStage = 'notice' | 'stop_work_order' | 'sealed_workshop' | 'referred_article_100';

export interface NoticeDeliveryProof {
  qrNoticeCode: string;
  doorQrPhotoSha256: string;
  smsTrackingCode: string;
  recipientStatus: 'signed' | 'refused_with_witness';
  witnessActorId?: string;
}

export interface ViolationRecord {
  id: string;
  category: 'sidewalk_encroachment' | 'unpermitted_construction' | 'change_of_use' | 'setback_violation';
  stage: EncroachmentStage | ConstructionStage;
  description: string;
  areaM2: number;
  floorLevel?: number;
  constructionPhase?: 'excavation' | 'structure' | 'rough_work' | 'finishing';
  inspectorActorId: string;
  inspectorDistrict: number;
  evidenceHashes: string[]; // SHA-256 of live photos (>= 2)
  gpsDistanceM: number;
  noticeProof: NoticeDeliveryProof;
  status: 'open' | 'complied' | 'escalated' | 'sent_to_article_100';
  createdAtIso: string;
  deadlineHours: number;
}

export type Article100Status =
  | 'referred'
  | 'defense_10d'
  | 'primary_ruling'
  | 'appeal_review'
  | 'final_executable'
  | 'closed';

export type Article100RulingKind = 'fine' | 'demolition' | 'close_business' | 'acquittal';

export interface Article100Case {
  id: string;
  violationId: string;
  status: Article100Status;
  defenseText?: string;
  rulingKind?: Article100RulingKind;
  fineAmountToman?: number;
  /** Anti-collusion: requires 3 distinct commission members (Judiciary, Interior, City Council) */
  panelMemberIds: string[];
  appealed: boolean;
  linkedReceivableId?: string;
  createdAtIso: string;
}

export type ReceivableStatus =
  | 'referred'
  | 'invoiced'
  | 'installment_active'
  | 'partial_collected'
  | 'treasury_verified'
  | 'overdue'
  | 'sent_to_article77'
  | 'disputed';

export interface InstallmentItem {
  index: number;
  dueJalali: JalaliDate;
  amountToman: number;
  paid: boolean;
}

export interface RevenueReceivable {
  id: string;
  sourceKind: ViolationFeeKind;
  sourceRefId: string;
  title: string;
  calculation: RegionalFeeCalculation;
  principalToman: number;
  penaltyToman: number;
  paidToman: number;
  status: ReceivableStatus;
  createdByActorId: string;
  installments: InstallmentItem[];
  treasuryRefs: string[];
  receiptHashes: string[];
  createdAtIso: string;
}

export interface DossierAuditEntry {
  seq: number;
  atIso: string;
  unit: 'encroachment' | 'violations' | 'article_100' | 'urban_planning' | 'revenue' | 'real_estate';
  actorId: string;
  action: string;
  detail: string;
  prevHash: string;
  hash: string;
}

export interface PropertyDossier {
  id: string;
  renovationCode: string; // کد نوسازی e.g. 3-14-208-01-002-001
  cadastralPlate: string; // پلاک ثبتی e.g. 245/1234-3
  edgeId: string;
  district: number;
  corridorWidthM: number;
  regionalZoneCode: RegionalZoneCode;
  usageKind: PropertyUsageKind;
  permittedFloors: number;
  approvedAreaM2: number;
  ownerName: string;
  ownerPhone: string;
  ownerNationalId: string;
  address: string;
  hasSetbackRequirementM: number;
  violations: ViolationRecord[];
  article100Cases: Article100Case[];
  receivables: RevenueReceivable[];
  auditChain: DossierAuditEntry[];
  createdAtIso: string;
}

function appendAudit(
  d: PropertyDossier,
  unit: DossierAuditEntry['unit'],
  actorId: string,
  action: string,
  detail: string,
): void {
  const prevHash = d.auditChain.length > 0 ? d.auditChain[d.auditChain.length - 1].hash : 'GENESIS';
  const seq = d.auditChain.length + 1;
  const atIso = new Date().toISOString();
  const hash = deterministicHex64(`${seq}|${atIso}|${unit}|${actorId}|${action}|${detail}|${prevHash}`);
  d.auditChain.push({ seq, atIso, unit, actorId, action, detail, prevHash, hash });
}

export function verifyDossierAuditChain(d: PropertyDossier): { ok: boolean; brokenAtSeq?: number } {
  let prev = 'GENESIS';
  for (const ev of d.auditChain) {
    if (ev.prevHash !== prev) return { ok: false, brokenAtSeq: ev.seq };
    const expected = deterministicHex64(`${ev.seq}|${ev.atIso}|${ev.unit}|${ev.actorId}|${ev.action}|${ev.detail}|${prev}`);
    if (ev.hash !== expected) return { ok: false, brokenAtSeq: ev.seq };
    prev = ev.hash;
  }
  return { ok: true };
}

/** Anti-denial sidewalk encroachment patrol record with automatic escalation ladder & revenue referral */
export function recordEncroachmentPatrol(
  dossier: PropertyDossier,
  input: {
    description: string;
    inspectorActorId: string;
    inspectorDistrict: number;
    evidenceHashes: string[];
    gpsDistanceM: number;
    smsTrackingCode: string;
    doorQrPhotoSha256: string;
    recipientStatus: 'signed' | 'refused_with_witness';
    witnessActorId?: string;
    areaM2?: number;
  },
): { ok: boolean; violation?: ViolationRecord; receivable?: RevenueReceivable; reason?: string } {
  if (input.evidenceHashes.length < 2 || input.evidenceHashes.some((h) => !/^[a-f0-9]{64}$/i.test(h))) {
    return { ok: false, reason: 'حداقل ۲ عکس مستند با هش SHA-256 معتبر (تابلوی صنف + سدمعبر) الزامی است.' };
  }
  if (input.gpsDistanceM > 25) {
    return { ok: false, reason: `فاصله GPS (${input.gpsDistanceM}m) خارج از محدوده ۲۵ متری ملک است.` };
  }
  if (!/^[a-f0-9]{64}$/i.test(input.doorQrPhotoSha256) || !input.smsTrackingCode.trim()) {
    return { ok: false, reason: 'اثبات ابلاغ (عکس QR روی درب + کد رهگیری پیامک) جهت جلوگیری از حاشا الزامی است.' };
  }
  if (input.recipientStatus === 'refused_with_witness' && (!input.witnessActorId || input.witnessActorId === input.inspectorActorId)) {
    return { ok: false, reason: 'در حالت استنکاف از امضا، ثبت شاهد دوم (غیر از مأمور) الزامی است.' };
  }

  const priorCount = dossier.violations.filter((v) => v.category === 'sidewalk_encroachment').length;
  const repeatCount = priorCount + 1;
  const stage: EncroachmentStage =
    repeatCount === 1 ? 'warning_1' : repeatCount === 2 ? 'warning_2' : repeatCount === 3 ? 'seizure_report' : 'license_hold';
  const deadlineHours = repeatCount === 1 ? 24 : repeatCount === 2 ? 12 : 0;

  const v: ViolationRecord = {
    id: `enc_${Date.now().toString(36)}_${repeatCount}`,
    category: 'sidewalk_encroachment',
    stage,
    description: input.description,
    areaM2: Math.max(1, input.areaM2 ?? 4),
    inspectorActorId: input.inspectorActorId,
    inspectorDistrict: input.inspectorDistrict,
    evidenceHashes: input.evidenceHashes,
    gpsDistanceM: input.gpsDistanceM,
    noticeProof: {
      qrNoticeCode: `QR-ENC-${dossier.renovationCode.slice(-5)}-${repeatCount}`,
      doorQrPhotoSha256: input.doorQrPhotoSha256,
      smsTrackingCode: input.smsTrackingCode,
      recipientStatus: input.recipientStatus,
      witnessActorId: input.witnessActorId,
    },
    status: repeatCount >= 3 ? 'escalated' : 'open',
    createdAtIso: new Date().toISOString(),
    deadlineHours,
  };
  dossier.violations.push(v);

  let receivable: RevenueReceivable | undefined;
  if (repeatCount >= 2) {
    const calc = computeRegionalFeeBreakdown({
      zoneCode: dossier.regionalZoneCode,
      usageKind: dossier.usageKind,
      feeKind: 'encroachment_fine',
      corridorWidthM: dossier.corridorWidthM,
      repeatCount,
    });
    receivable = {
      id: `rev_${v.id}`,
      sourceKind: 'encroachment_fine',
      sourceRefId: v.id,
      title: `جریمه سدمعبر (تکرار مرتبه ${repeatCount} — ${stage})`,
      calculation: calc,
      principalToman: calc.principalToman,
      penaltyToman: 0,
      paidToman: 0,
      status: 'referred',
      createdByActorId: input.inspectorActorId,
      installments: [],
      treasuryRefs: [],
      receiptHashes: [],
      createdAtIso: v.createdAtIso,
    };
    dossier.receivables.push(receivable);
  }
  appendAudit(dossier, 'encroachment', input.inspectorActorId, `encroachment_${stage}`, `ثبت سدمعبر مرتبه ${repeatCount} روی کد نوسازی ${dossier.renovationCode}`);
  return { ok: true, violation: v, receivable };
}

/** Surprise unpermitted construction inspection -> automatic stop-work order & escalation to Article 100 */
export function recordConstructionInspection(
  dossier: PropertyDossier,
  input: {
    description: string;
    extraAreaM2: number;
    floorLevel: number;
    phase: 'excavation' | 'structure' | 'rough_work' | 'finishing';
    inspectorActorId: string;
    inspectorDistrict: number;
    evidenceHashes: string[];
    gpsDistanceM: number;
    smsTrackingCode: string;
    doorQrPhotoSha256: string;
    continuedAfterStopWork?: boolean;
  },
): { ok: boolean; violation?: ViolationRecord; article100?: Article100Case; reason?: string } {
  if (input.evidenceHashes.length < 2 || input.evidenceHashes.some((h) => !/^[a-f0-9]{64}$/i.test(h))) {
    return { ok: false, reason: 'حداقل ۲ عکس مستند با هش SHA-256 معتبر الزامی است.' };
  }
  if (input.gpsDistanceM > 25) {
    return { ok: false, reason: 'مختصات GPS بازرس خارج از محدوده ۲۵ متری پلاک ثبتی است.' };
  }
  const hasPriorStopWork = dossier.violations.some(
    (x) => x.category === 'unpermitted_construction' && x.stage === 'stop_work_order',
  );
  const stage: ConstructionStage = input.continuedAfterStopWork && hasPriorStopWork
    ? 'sealed_workshop'
    : 'stop_work_order';

  const v: ViolationRecord = {
    id: `con_${Date.now().toString(36)}_${dossier.violations.length + 1}`,
    category: 'unpermitted_construction',
    stage,
    description: input.description,
    areaM2: Math.max(1, input.extraAreaM2),
    floorLevel: input.floorLevel,
    constructionPhase: input.phase,
    inspectorActorId: input.inspectorActorId,
    inspectorDistrict: input.inspectorDistrict,
    evidenceHashes: input.evidenceHashes,
    gpsDistanceM: input.gpsDistanceM,
    noticeProof: {
      qrNoticeCode: `QR-STP-${dossier.cadastralPlate.slice(-4)}-${dossier.violations.length + 1}`,
      doorQrPhotoSha256: input.doorQrPhotoSha256,
      smsTrackingCode: input.smsTrackingCode,
      recipientStatus: 'signed',
    },
    status: stage === 'sealed_workshop' ? 'sent_to_article_100' : 'open',
    createdAtIso: new Date().toISOString(),
    deadlineHours: 48,
  };
  dossier.violations.push(v);
  appendAudit(dossier, 'violations', input.inspectorActorId, stage, `گزارش تخلف ساختمانی (${input.extraAreaM2}m² طبقه ${input.floorLevel}) — ${stage}`);

  let article100: Article100Case | undefined;
  if (input.floorLevel > dossier.permittedFloors || stage === 'sealed_workshop') {
    article100 = {
      id: `a100_${v.id}`,
      violationId: v.id,
      status: 'referred',
      panelMemberIds: [],
      appealed: false,
      createdAtIso: v.createdAtIso,
    };
    dossier.article100Cases.push(article100);
    v.status = 'sent_to_article_100';
    appendAudit(dossier, 'article_100', 'system', 'article_100_referred', `ارجاع خودکار پرونده ${article100.id} به کمیسیون ماده ۱۰۰`);
  }
  return { ok: true, violation: v, article100 };
}

/** Records Article 100 panel ruling (requires 3 distinct members: Judiciary, Interior, Council) & issues regional-zoning receivable */
export function issueArticle100Ruling(
  dossier: PropertyDossier,
  caseId: string,
  rulingKind: Article100RulingKind,
  panelMemberIds: string[],
  actorId: string,
): { ok: boolean; receivable?: RevenueReceivable; reason?: string } {
  const c = dossier.article100Cases.find((x) => x.id === caseId);
  if (!c) return { ok: false, reason: 'پرونده کمیسیون ماده ۱۰۰ یافت نشد.' };
  const uniq = new Set(panelMemberIds.filter(Boolean));
  if (uniq.size < 3) {
    return { ok: false, reason: 'صدور رأی کمیسیون ماده ۱۰۰ نیازمند امضای حداقل ۳ عضو مستقل (قضائیه، وزارت کشور، شورای شهر) است.' };
  }
  const viol = dossier.violations.find((v) => v.id === c.violationId);
  if (viol && uniq.has(viol.inspectorActorId)) {
    return { ok: false, reason: 'تعارض منافع: بازرس ثبت‌کننده تخلف حق عضویت در هیأت رأی‌دهنده ماده ۱۰۰ را ندارد.' };
  }
  c.panelMemberIds = Array.from(uniq);
  c.rulingKind = rulingKind;
  c.status = 'primary_ruling';

  let receivable: RevenueReceivable | undefined;
  if (rulingKind === 'fine') {
    const calc = computeRegionalFeeBreakdown({
      zoneCode: dossier.regionalZoneCode,
      usageKind: dossier.usageKind,
      feeKind: 'article_100_fine',
      areaM2: viol?.areaM2 ?? 20,
      corridorWidthM: dossier.corridorWidthM,
      repeatCount: viol?.stage === 'sealed_workshop' ? 2 : 1,
    });
    c.fineAmountToman = calc.principalToman;
    receivable = {
      id: `rev_${c.id}`,
      sourceKind: 'article_100_fine',
      sourceRefId: c.id,
      title: `جریمه کمیسیون ماده ۱۰۰ (${viol?.areaM2 ?? 20}m² — ${dossier.regionalZoneCode})`,
      calculation: calc,
      principalToman: calc.principalToman,
      penaltyToman: 0,
      paidToman: 0,
      status: 'invoiced',
      createdByActorId: actorId,
      installments: [],
      treasuryRefs: [],
      receiptHashes: [],
      createdAtIso: new Date().toISOString(),
    };
    c.linkedReceivableId = receivable.id;
    dossier.receivables.push(receivable);
  }
  appendAudit(dossier, 'article_100', actorId, 'ruling_issued', `رأی ماده ۱۰۰ (${rulingKind}) با امضای ۳ عضو مستقل ثبت شد`);
  return { ok: true, receivable };
}

/** Creates a Jalali installment plan in the Revenue / Debt Collection unit (>= 25% down payment) */
export function createInstallmentPlan(
  dossier: PropertyDossier,
  receivableId: string,
  months: number,
  downPaymentToman: number,
  startJalali: JalaliDate,
  actorId: string,
): { ok: boolean; reason?: string } {
  const r = dossier.receivables.find((x) => x.id === receivableId);
  if (!r) return { ok: false, reason: 'ردیف بدهی یافت نشد.' };
  const totalDue = r.principalToman + r.penaltyToman - r.paidToman;
  if (totalDue <= 0) return { ok: false, reason: 'بدهی قبلاً تسویه شده است.' };
  const minDown = Math.round(totalDue * 0.25);
  if (downPaymentToman < minDown) {
    return { ok: false, reason: `پیش‌پرداخت (${downPaymentToman.toLocaleString('fa-IR')}) کمتر از حداقل ۲۵٪ (${minDown.toLocaleString('fa-IR')} تومان) است.` };
  }
  const count = Math.max(2, Math.min(12, Math.round(months)));
  const remaining = totalDue - downPaymentToman;
  const perMonth = Math.ceil(remaining / count);
  r.installments = Array.from({ length: count }, (_, idx) => ({
    index: idx + 1,
    dueJalali: addJalaliMonths(startJalali, idx + 1),
    amountToman: idx === count - 1 ? remaining - perMonth * (count - 1) : perMonth,
    paid: false,
  }));
  r.status = 'installment_active';
  appendAudit(dossier, 'revenue', actorId, 'installment_plan_created', `تقسیط ${count} ماهه برای ${r.id} (پیش‌پرداخت ${downPaymentToman.toLocaleString('fa-IR')})`);
  return { ok: true };
}

/** Two-source verified collection (Shaparak/Treasury webhook + Four-Eyes + unique treasuryRef/receiptSha256) */
export function verifyReceivablePayment(
  dossier: PropertyDossier,
  receivableId: string,
  proof: {
    amountToman: number;
    treasuryRef: string;
    receiptSha256: string;
    bankWebhookStatus: 'matched' | 'pending' | 'mismatch';
    verifiedByActorId: string;
  },
  knownTreasuryRefs: Set<string>,
  knownReceiptHashes: Set<string>,
): { ok: boolean; reason?: string } {
  const r = dossier.receivables.find((x) => x.id === receivableId);
  if (!r) return { ok: false, reason: 'ردیف مطالبه پیدا نشد.' };
  if (proof.verifiedByActorId === r.createdByActorId) {
    return { ok: false, reason: 'نقض تفکیک وظایف (Four-Eyes): ثبت‌کننده جریمه حق تأیید وصول ندارد.' };
  }
  if (!/^[a-f0-9]{64}$/i.test(proof.receiptSha256) || !proof.treasuryRef) {
    return { ok: false, reason: 'شناسه خزانه یا هش رسید بانکی معتبر نیست.' };
  }
  if (knownTreasuryRefs.has(proof.treasuryRef) || knownReceiptHashes.has(proof.receiptSha256)) {
    return { ok: false, reason: 'تقلب احتمالی: رسید/شناسه پرداخت قبلاً استفاده شده است!' };
  }
  if (proof.bankWebhookStatus !== 'matched' || proof.amountToman <= 0) {
    r.status = 'disputed';
    return { ok: false, reason: 'تطابق خودکار وب‌هوک بانکی انجام نشده است.' };
  }
  knownTreasuryRefs.add(proof.treasuryRef);
  knownReceiptHashes.add(proof.receiptSha256);
  r.treasuryRefs.push(proof.treasuryRef);
  r.receiptHashes.push(proof.receiptSha256);
  r.paidToman += proof.amountToman;
  const totalDue = r.principalToman + r.penaltyToman;
  r.status = r.paidToman >= totalDue ? 'treasury_verified' : 'partial_collected';
  appendAudit(dossier, 'revenue', proof.verifiedByActorId, 'debt_collected', `وصول تأییدخزانه ${proof.amountToman.toLocaleString('fa-IR')} تومان — ${proof.treasuryRef}`);
  return { ok: true };
}

/** Real-Estate / Urban-Planning Clearance Gate (`قفل مفاصاحساب، عدم خلاف، پایان‌کار و انتقال املاک`) */
export function evaluatePropertyClearanceGate(dossier: PropertyDossier): { cleared: boolean; blockers: string[] } {
  const blockers: string[] = [];
  for (const v of dossier.violations) {
    if (v.category === 'sidewalk_encroachment' && (v.stage === 'seizure_report' || v.stage === 'license_hold') && v.status !== 'complied') {
      blockers.push(`سابقه باز سدمعبر مکرر (${v.id} — ${v.stage})`);
    }
    if (v.category === 'unpermitted_construction' && v.status !== 'complied') {
      blockers.push(`پرونده باز تخلف ساختمانی / دستور توقف کار (${v.id} — ${v.stage})`);
    }
  }
  for (const c of dossier.article100Cases) {
    if (c.status !== 'closed' && c.rulingKind !== 'acquittal') {
      const paid = c.linkedReceivableId
        ? dossier.receivables.find((r) => r.id === c.linkedReceivableId)?.status === 'treasury_verified'
        : false;
      if (!paid) blockers.push(`پرونده/رأی باز کمیسیون ماده ۱۰۰ (${c.id} — ${c.status})`);
    }
  }
  for (const r of dossier.receivables) {
    if (r.status !== 'treasury_verified') {
      const rem = Math.max(0, r.principalToman + r.penaltyToman - r.paidToman);
      blockers.push(`مطالبه پرداخت‌نشده واحد درآمد (${r.title} — مانده ${rem.toLocaleString('fa-IR')} تومان)`);
    }
  }
  return { cleared: blockers.length === 0, blockers };
}

/** Summary KPIs for the Revenue & Debt Collection Unit */
export function evaluateRevenueDashboard(dossiers: PropertyDossier[]): {
  referredCount: number;
  referredToman: number;
  invoicedToman: number;
  installmentToman: number;
  collectedToman: number;
  overdueToman: number;
  enforcementToman: number;
  collectionRatePct: number;
} {
  let referredCount = 0;
  let referredToman = 0;
  let invoicedToman = 0;
  let installmentToman = 0;
  let collectedToman = 0;
  let overdueToman = 0;
  let enforcementToman = 0;
  let totalAll = 0;
  for (const d of dossiers) {
    for (const r of d.receivables) {
      const due = r.principalToman + r.penaltyToman;
      totalAll += due;
      collectedToman += r.paidToman;
      if (r.status === 'referred') {
        referredCount++;
        referredToman += due;
      } else if (r.status === 'invoiced') {
        invoicedToman += due - r.paidToman;
      } else if (r.status === 'installment_active' || r.status === 'partial_collected') {
        installmentToman += due - r.paidToman;
      } else if (r.status === 'overdue') {
        overdueToman += due - r.paidToman;
      } else if (r.status === 'sent_to_article77') {
        enforcementToman += due - r.paidToman;
      }
    }
  }
  const collectionRatePct = totalAll > 0 ? Math.round((collectedToman / totalAll) * 1000) / 10 : 100;
  return { referredCount, referredToman, invoicedToman, installmentToman, collectedToman, overdueToman, enforcementToman, collectionRatePct };
}

export function buildSamplePropertyDossier(edgeId = 'e1'): PropertyDossier {
  const d: PropertyDossier = {
    id: 'prop_3_14_208',
    renovationCode: '3-14-208-01-002-001',
    cadastralPlate: '245/1234-بخش3',
    edgeId,
    district: 3,
    corridorWidthM: 24,
    regionalZoneCode: 'Z2',
    usageKind: 'commercial',
    permittedFloors: 3,
    approvedAreaM2: 280,
    ownerName: 'مالک نمونه پلاک ثبتی',
    ownerPhone: '09179876543',
    ownerNationalId: '2290001122',
    address: 'شیراز، محدوده معبر منتخب، پلاک تجاری ۲۴',
    hasSetbackRequirementM: 2.5,
    violations: [],
    article100Cases: [],
    receivables: [],
    auditChain: [],
    createdAtIso: new Date().toISOString(),
  };
  appendAudit(d, 'real_estate', 're_registrar_1', 'dossier_opened', `تشکیل پرونده ملکی با کد نوسازی ${d.renovationCode} و پلاک ثبتی ${d.cadastralPlate}`);
  return d;
}

function escHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPropertyDossierPrintHtml(dossier: PropertyDossier, maskPii = true): string {
  const clr = evaluatePropertyClearanceGate(dossier);
  const integrity = verifyDossierAuditChain(dossier);
  const phone = maskPii ? redactPlateAndPhone(dossier.ownerPhone, 'masked_pii') : dossier.ownerPhone;
  const violRows = dossier.violations
    .map(
      (v) =>
        `<tr><td>${escHtml(v.id)}</td><td>${escHtml(v.category)}</td><td><b>${escHtml(v.stage)}</b></td><td>${escHtml(v.description)}</td><td>${escHtml(v.noticeProof.qrNoticeCode)}</td><td>${v.gpsDistanceM}m</td></tr>`,
    )
    .join('');
  const revRows = dossier.receivables
    .map(
      (r) =>
        `<tr><td>${escHtml(r.title)}</td><td>${escHtml(r.calculation.zoneCode)}</td><td>${r.principalToman.toLocaleString('fa-IR')}</td><td>${r.paidToman.toLocaleString('fa-IR')}</td><td><b>${escHtml(r.status)}</b></td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش پرونده ملکی ${escHtml(dossier.renovationCode)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:22px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:11px;margin-top:10px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}.box{border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin-top:10px;font-size:11px}@media print{.no-print{display:none}}</style></head><body><button class="no-print" onclick="window.print()" style="padding:6px 12px;margin-bottom:8px">چاپ / PDF</button><h2>پرونده جامع ملکی: تخلفات، سدمعبر، کمیسیون ماده ۱۰۰ و درآمد</h2><p>کد نوسازی: <b>${escHtml(dossier.renovationCode)}</b> | پلاک ثبتی: <b>${escHtml(dossier.cadastralPlate)}</b> | فی منطقه‌بندی: <b>${escHtml(REGIONAL_ZONING_TARIFFS[dossier.regionalZoneCode].label)}</b> | تماس: <b>${escHtml(phone)}</b></p><div class="box"><b>وضعیت مفاصاحساب و عدم خلاف:</b> ${clr.cleared ? '<b style="color:#15803d">✓ مجاز به صدور</b>' : `<b style="color:#b91c1c">🔒 مسدود (${clr.blockers.length} مانع)</b>`} | <b>زنجیره ممیزی SHA-256:</b> ${integrity.ok ? '✓ سالم' : '⚠ مخدوش'}</div><h3>سوابق اخطار، سدمعبر و توقف کار</h3><table><thead><tr><th>شناسه</th><th>نوع</th><th>پله</th><th>شرح</th><th>کد QR ابلاغ</th><th>GPS</th></tr></thead><tbody>${violRows || '<tr><td colspan="6">موردی ثبت نشده</td></tr>'}</tbody></table><h3>دفترکل مطالبات و درآمد (بر اساس فی منطقه‌بندی)</h3><table><thead><tr><th>عنوان</th><th>منطقه</th><th>اصل (تومان)</th><th>وصول‌شده</th><th>وضعیت</th></tr></thead><tbody>${revRows || '<tr><td colspan="5">موردی ثبت نشده</td></tr>'}</tbody></table></body></html>`;
}

export function exportRevenueDebtCsv(dossiers: PropertyDossier[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const hdr = ['کد نوسازی', 'پلاک ثبتی', 'منطقه ارزش', 'عنوان مطالبه', 'مبلغ اصل', 'وصول‌شده', 'وضعیت', 'فرمول فی منطقه‌بندی', 'تماس (ماسک)'].map(esc).join(',');
  const rows: string[] = [];
  for (const d of dossiers) {
    const maskedPhone = redactPlateAndPhone(d.ownerPhone, 'masked_pii');
    for (const r of d.receivables) {
      rows.push([
        d.renovationCode,
        d.cadastralPlate,
        r.calculation.zoneCode,
        r.title,
        r.principalToman,
        r.paidToman,
        r.status,
        r.calculation.formulaText,
        maskedPhone,
      ].map(esc).join(','));
    }
  }
  return '\uFEFF' + [hdr, ...rows].join('\n');
}

export { formatJalaliDisplay };
