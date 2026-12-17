/**
 * Phase CE: Owner-Isolated Inter-Agency Permit Referral Workflow,
 * Independent Per-Agency Fee Ledgers, Budget Lines, 3-Envelope Tendering,
 * Automated Dig-Once Conflict Detection & Anti-Collusion Restoration Approval Guards.
 *
 * Pure deterministic domain engine usable in both browser UI and Node smoke checks.
 */

import { formatJalaliDisplay, jalaliToGregorian, type JalaliDate } from './scheduledEvents';
import { redactPlateAndPhone } from './teamAccess';

export type AgencyId =
  | 'water_wastewater'
  | 'municipality'
  | 'traffic_police'
  | 'gas_utility'
  | 'power_utility'
  | 'telecom_utility'
  | 'traffic_org'
  | 'audit_inspection';

export const AGENCY_META: Record<AgencyId, { label: string; shortLabel: string; color: string }> = {
  water_wastewater: { label: 'اداره آب و فاضلاب (آبفا)', shortLabel: 'آبفا', color: '#0284c7' },
  municipality: { label: 'شهرداری منطقه / مرکز', shortLabel: 'شهرداری', color: '#0f766e' },
  traffic_police: { label: 'پلیس راهنمایی و رانندگی (راهور)', shortLabel: 'پلیس راهور', color: '#1d4ed8' },
  gas_utility: { label: 'شرکت گاز', shortLabel: 'گاز', color: '#d97706' },
  power_utility: { label: 'شرکت توزیع برق', shortLabel: 'برق', color: '#ca8a04' },
  telecom_utility: { label: 'مخابرات و فیبرنوری', shortLabel: 'مخابرات', color: '#7c3aed' },
  traffic_org: { label: 'سازمان حمل‌ونقل و ترافیک', shortLabel: 'ترافیک', color: '#334155' },
  audit_inspection: { label: 'بازرسی عالی و ناظر مستقل', shortLabel: 'بازرسی عالی', color: '#be123c' },
};

export type CaseKind = 'citizen_connection_permit' | 'agency_capital_project';
export type ReferralStepKind =
  | 'owner_intake'
  | 'municipality_excavation_permit'
  | 'utility_conflict_check'
  | 'traffic_police_plan'
  | 'restoration_inspection';

export type ReferralStepStatus =
  | 'pending'
  | 'in_review'
  | 'fee_pending'
  | 'returned_for_fix'
  | 'approved_conditional'
  | 'approved'
  | 'rejected'
  | 'expired_sla'
  | 'emergency_bypass';

export type FeeKind =
  | 'connection_fee'
  | 'service_share'
  | 'excavation_permit_fee'
  | 'asphalt_restoration_fee'
  | 'refundable_deposit'
  | 'utility_conflict_fee'
  | 'delay_penalty';

export type PayerMode = 'direct_applicant' | 'agency_clearing' | 'refundable_deposit';

export type LedgerEntryStatus =
  | 'invoiced'
  | 'awaiting_bank_webhook'
  | 'treasury_verified'
  | 'disputed'
  | 'deposit_held'
  | 'deposit_released'
  | 'deposit_forfeited';

export interface PaymentVerificationProof {
  treasuryRef: string;
  bankWebhookStatus: 'pending' | 'matched' | 'mismatch';
  paidAmountToman: number;
  receiptSha256: string;
  verifiedByActorId: string;
  verifiedAtIso: string;
  gatewayChannel: 'shaparak_gov' | 'treasury_paya' | 'pos_municipality';
}

/** Independent financial ledger item strictly owned by `agencyId` (never merged across agencies!) */
export interface AgencyFeeLedgerEntry {
  id: string;
  caseId: string;
  agencyId: AgencyId;
  feeKind: FeeKind;
  title: string;
  payerMode: PayerMode;
  amountToman: number;
  status: LedgerEntryStatus;
  createdByActorId: string;
  createdAtIso: string;
  verification?: PaymentVerificationProof;
}

export interface BudgetLine {
  id: string;
  agencyId: AgencyId;
  code: string;
  title: string;
  fiscalYearJalali: number;
  approvedToman: number;
  committedToman: number;
  spentToman: number;
}

export interface TenderBid {
  id: string;
  contractorId: string;
  contractorName: string;
  envelopeAGuaranteeOk: boolean;
  envelopeBTechnicalScore: number;
  envelopeCPriceToman: number;
  envelopeCSha256: string;
}

export interface TenderProcess {
  id: string;
  ownerAgencyId: AgencyId;
  title: string;
  minTechnicalScore: number;
  status: 'bidding' | 'opened' | 'awarded';
  bids: TenderBid[];
  winnerContractorId?: string;
  winnerContractorName?: string;
  awardedPriceToman?: number;
}

export interface DocumentAttachment {
  id: string;
  title: string;
  uploadedByAgencyId: AgencyId;
  sha256: string;
  visibility: 'owner_only' | 'referral_shared';
  sealed: boolean;
  uploadedAtIso: string;
}

export interface OwnerPrivateData {
  ownerAgencyId: AgencyId;
  budgetLines: BudgetLine[];
  tenders: TenderProcess[];
  contractorId?: string;
  contractorName?: string;
  contractValueToman?: number;
}

export interface RestorationPhotoEvidence {
  id: string;
  phase: 'before' | 'during_backfill' | 'after_asphalt';
  sha256: string;
  gpsDistanceM: number;
  capturedAtIso: string;
  uploadedByActorId: string;
}

export interface RestorationChecklist {
  compactionTestPassed: boolean;
  asphaltThicknessOk: boolean;
  flushLevelOk: boolean;
  sawCutSealed: boolean;
  debrisCleared: boolean;
}

export interface RestorationInspectionState {
  excavationFinishedAtIso?: string;
  assignedInspectorId?: string;
  assignedInspectorDistrict?: number;
  supervisorActorId?: string;
  independentAuditorActorId?: string;
  requiresIndependentAudit: boolean;
  independentAuditReason?: string;
  evidence: RestorationPhotoEvidence[];
  checklist: RestorationChecklist;
  inspectorSignedAtIso?: string;
  supervisorSignedAtIso?: string;
  auditorSignedAtIso?: string;
  defectCount: number;
  approved: boolean;
}

export interface ReferralStep {
  id: string;
  orderGroup: number; // Same group = parallel steps (e.g. Gas, Power, Telecom)
  kind: ReferralStepKind;
  agencyId: AgencyId;
  title: string;
  dependsOnStepIds: string[];
  slaHours: number;
  startedAtIso?: string;
  completedAtIso?: string;
  status: ReferralStepStatus;
  requiresSettledAgencyFees: boolean;
  decidedByActorId?: string;
  conditions: string[];
  note: string;
}

export interface CaseAuditEvent {
  seq: number;
  atIso: string;
  agencyId: AgencyId;
  actorId: string;
  action: string;
  detail: string;
  prevHash: string;
  hash: string;
}

export interface CitizenApplicantInfo {
  applicantName: string;
  nationalId: string;
  phone: string;
  propertyCode: string;
  address: string;
}

export interface PermitCase {
  id: string;
  trackingCode: string;
  title: string;
  caseKind: CaseKind;
  ownerAgencyId: AgencyId;
  edgeId: string;
  district: number;
  excavationLengthM: number;
  excavationWidthM: number;
  startJalali: JalaliDate;
  endJalali: JalaliDate;
  applicant?: CitizenApplicantInfo;
  /** Strictly isolated private records belonging only to ownerAgencyId */
  ownerPrivate: OwnerPrivateData;
  /** Independent per-agency financial ledgers — NEVER merged across agencies */
  agencyLedgers: Partial<Record<AgencyId, AgencyFeeLedgerEntry[]>>;
  attachments: DocumentAttachment[];
  steps: ReferralStep[];
  restoration: RestorationInspectionState;
  auditChain: CaseAuditEvent[];
  status: 'open' | 'in_referral' | 'approved_to_excavate' | 'restoration_review' | 'closed' | 'rejected';
  createdAtIso: string;
}

/** Deterministic SHA-256-like synchronous 64-hex digest (zero Node/crypto dependency for browser + smoke portability) */
export function deterministicHex64(input: string): string {
  const seeds = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    for (let s = 0; s < 8; s++) {
      let h = seeds[s];
      h ^= Math.imul(ch + i * 31 + s * 17, 0x9e3779b1);
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      seeds[s] = (h ^ (h >>> 16)) >>> 0;
    }
  }
  return seeds.map((n) => n.toString(16).padStart(8, '0')).join('');
}

export function appendCaseAudit(
  pc: PermitCase,
  agencyId: AgencyId,
  actorId: string,
  action: string,
  detail: string,
  atIso = new Date().toISOString(),
): CaseAuditEvent {
  const prevHash = pc.auditChain.length > 0 ? pc.auditChain[pc.auditChain.length - 1].hash : 'GENESIS';
  const seq = pc.auditChain.length + 1;
  const payload = `${seq}|${atIso}|${agencyId}|${actorId}|${action}|${detail}|${prevHash}`;
  const ev: CaseAuditEvent = { seq, atIso, agencyId, actorId, action, detail, prevHash, hash: deterministicHex64(payload) };
  pc.auditChain.push(ev);
  return ev;
}

export function verifyCaseAuditChain(pc: PermitCase): { ok: boolean; brokenAtSeq?: number } {
  let prev = 'GENESIS';
  for (const ev of pc.auditChain) {
    if (ev.prevHash !== prev) return { ok: false, brokenAtSeq: ev.seq };
    const expected = deterministicHex64(`${ev.seq}|${ev.atIso}|${ev.agencyId}|${ev.actorId}|${ev.action}|${ev.detail}|${prev}`);
    if (ev.hash !== expected) return { ok: false, brokenAtSeq: ev.seq };
    prev = ev.hash;
  }
  return { ok: true };
}

/** Atomic budget line reservation exclusively for the owner agency */
export function reserveBudgetLine(
  budget: BudgetLine,
  amountToman: number,
): { ok: boolean; availableBefore: number; availableAfter: number; reason?: string } {
  const availableBefore = budget.approvedToman - budget.committedToman - budget.spentToman;
  if (amountToman <= 0) return { ok: false, availableBefore, availableAfter: availableBefore, reason: 'مبلغ رزرو نامعتبر است' };
  if (amountToman > availableBefore) {
    return {
      ok: false,
      availableBefore,
      availableAfter: availableBefore,
      reason: `کسری اعتبار در ردیف ${budget.code}: موجودی ${availableBefore.toLocaleString('fa-IR')} تومان < درخواستی ${amountToman.toLocaleString('fa-IR')} تومان (نیازمند اصلاحیه/متمم بودجه)`,
    };
  }
  budget.committedToman += amountToman;
  return { ok: true, availableBefore, availableAfter: availableBefore - amountToman };
}

/** 3-Envelope Tender evaluation & awarding strictly inside ownerPrivate */
export function awardThreeEnvelopeTender(
  pc: PermitCase,
  tenderId: string,
  actorAgencyId: AgencyId,
  actorId: string,
): { ok: boolean; winner?: TenderBid; reason?: string } {
  if (actorAgencyId !== pc.ownerAgencyId) {
    return { ok: false, reason: 'فقط دستگاه متولی مجاز به بازگشایی و واگذاری مناقصه خود است.' };
  }
  const tender = pc.ownerPrivate.tenders.find((t) => t.id === tenderId);
  if (!tender) return { ok: false, reason: 'مناقصه پیدا نشد' };
  const qualified = tender.bids.filter(
    (b) => b.envelopeAGuaranteeOk && b.envelopeBTechnicalScore >= tender.minTechnicalScore,
  );
  if (qualified.length === 0) {
    return { ok: false, reason: 'هیچ پیشنهاددهنده‌ای حدنصاب پاکات الف (ضمانت‌نامه) و ب (فنی) را کسب نکرد.' };
  }
  qualified.sort((a, b) => a.envelopeCPriceToman - b.envelopeCPriceToman);
  const winner = qualified[0];
  tender.status = 'awarded';
  tender.winnerContractorId = winner.contractorId;
  tender.winnerContractorName = winner.contractorName;
  tender.awardedPriceToman = winner.envelopeCPriceToman;
  pc.ownerPrivate.contractorId = winner.contractorId;
  pc.ownerPrivate.contractorName = winner.contractorName;
  pc.ownerPrivate.contractValueToman = winner.envelopeCPriceToman;
  appendCaseAudit(
    pc,
    actorAgencyId,
    actorId,
    'tender_awarded',
    `واگذاری مناقصه ${tender.title} به ${winner.contractorName} (امتیاز فنی ${winner.envelopeBTechnicalScore})`,
  );
  return { ok: true, winner };
}

/** Calculates whether mandatory independent 3rd-party audit is triggered (high-value OR deterministic 15% sample) */
export function evaluateIndependentAuditTrigger(pc: PermitCase): { required: boolean; reason?: string } {
  const areaM2 = pc.excavationLengthM * pc.excavationWidthM;
  const munDeposit = (pc.agencyLedgers.municipality ?? [])
    .filter((l) => l.payerMode === 'refundable_deposit')
    .reduce((s, l) => s + l.amountToman, 0);
  if (areaM2 >= 20) return { required: true, reason: `سطح حفاری بالا (${areaM2.toFixed(1)} m² ≥ ۲۰ m²)` };
  if (munDeposit >= 50_000_000) return { required: true, reason: `سپرده حسن مرمت سنگین (${munDeposit.toLocaleString('fa-IR')} تومان)` };
  const sampleBucket = parseInt(deterministicHex64(pc.id).slice(0, 4), 16) % 100;
  if (sampleBucket < 15) return { required: true, reason: 'نمونه‌گیری تصادفی ۱۵٪ ضدتبانی بازرسی عالی' };
  return { required: false };
}

/** Assigns a restoration inspector from a DIFFERENT district than the permit-issuing district (anti-collusion rotation) */
export function assignBlindRestorationInspector(
  pc: PermitCase,
  inspectorPool: Array<{ actorId: string; district: number; agencyId: AgencyId }>,
  forbiddenActorIds: string[] = [],
): { ok: boolean; inspectorId?: string; district?: number; reason?: string } {
  const forbidden = new Set(forbiddenActorIds);
  const crossDistrict = inspectorPool.filter(
    (p) => p.agencyId === 'municipality' && p.district !== pc.district && !forbidden.has(p.actorId),
  );
  const candidates = crossDistrict.length > 0
    ? crossDistrict
    : inspectorPool.filter((p) => p.agencyId === 'municipality' && !forbidden.has(p.actorId));
  if (candidates.length === 0) {
    return { ok: false, reason: 'بازرس واجد شرایط و بدون تعارض منافع در دسترس نیست.' };
  }
  const idx = parseInt(deterministicHex64(`${pc.id}|${pc.trackingCode}`).slice(0, 6), 16) % candidates.length;
  const chosen = candidates[idx];
  pc.restoration.assignedInspectorId = chosen.actorId;
  pc.restoration.assignedInspectorDistrict = chosen.district;
  appendCaseAudit(
    pc,
    'audit_inspection',
    'system_blind_assign',
    'inspector_assigned',
    `تخصیص تصادفی بازرس غیرهم‌منطقه (${chosen.actorId} از منطقه ${chosen.district} برای پرونده منطقه ${pc.district})`,
  );
  return { ok: true, inspectorId: chosen.actorId, district: chosen.district };
}

/** Anti-fraud treasury receipt verification (Two-source webhook match + exact amount + Four-Eyes + no duplicate receipt) */
export function verifyAgencyFeePayment(
  pc: PermitCase,
  agencyId: AgencyId,
  entryId: string,
  proof: PaymentVerificationProof,
  knownTreasuryRefs: Set<string>,
  knownReceiptHashes: Set<string>,
): { ok: boolean; reason?: string } {
  const list = pc.agencyLedgers[agencyId] ?? [];
  const entry = list.find((e) => e.id === entryId);
  if (!entry) return { ok: false, reason: 'ردیف عوارض/سهم خدمات در دفترکل این دستگاه پیدا نشد.' };
  if (proof.verifiedByActorId === entry.createdByActorId) {
    return { ok: false, reason: 'نقض تفکیک وظایف (Four-Eyes): صادرکننده فیش حق تأیید دستی وصول را ندارد.' };
  }
  if (!/^[a-f0-9]{64}$/i.test(proof.receiptSha256)) {
    return { ok: false, reason: 'هش SHA-256 رسید بانکی معتبر نیست.' };
  }
  if (knownTreasuryRefs.has(proof.treasuryRef) || knownReceiptHashes.has(proof.receiptSha256)) {
    return { ok: false, reason: 'تقلب احتمالی: شناسه پرداخت خزانه یا هش رسید قبلاً در پرونده دیگری مصرف شده است!' };
  }
  if (proof.bankWebhookStatus !== 'matched') {
    entry.status = 'awaiting_bank_webhook';
    return { ok: false, reason: 'تأیید واریز بدون تطابق خودکار وب‌هوک شاپرک/خزانه مجاز نیست.' };
  }
  if (proof.paidAmountToman !== entry.amountToman) {
    entry.status = 'disputed';
    return {
      ok: false,
      reason: `مغایرت مبلغ واریزی (${proof.paidAmountToman.toLocaleString('fa-IR')}) با مبلغ فیش (${entry.amountToman.toLocaleString('fa-IR')} تومان).`,
    };
  }
  entry.verification = proof;
  entry.status = entry.payerMode === 'refundable_deposit' ? 'deposit_held' : 'treasury_verified';
  knownTreasuryRefs.add(proof.treasuryRef);
  knownReceiptHashes.add(proof.receiptSha256);
  appendCaseAudit(
    pc,
    agencyId,
    proof.verifiedByActorId,
    'payment_treasury_verified',
    `تطابق وب‌هوک ${proof.gatewayChannel} برای ${entry.title} — کد خزانه ${proof.treasuryRef}`,
  );
  return { ok: true };
}

export function areAgencyFeesSettled(pc: PermitCase, agencyId: AgencyId): boolean {
  const list = pc.agencyLedgers[agencyId] ?? [];
  if (list.length === 0) return true;
  return list.every(
    (e) => e.status === 'treasury_verified' || e.status === 'deposit_held' || e.status === 'deposit_released',
  );
}

/** Anti-collusion restoration approval guard (7 mandatory controls before closing & releasing deposit) */
export function evaluateRestorationApprovalGuard(
  pc: PermitCase,
  knownPhotoHashes: Set<string>,
  nowMs = Date.now(),
): { ok: boolean; blockers: string[] } {
  const blockers: string[] = [];
  const r = pc.restoration;

  // 1) All municipality fees & restoration charges verified via treasury webhook
  if (!areAgencyFeesSettled(pc, 'municipality')) {
    blockers.push('عوارض حفاری/مرمت یا سپرده شهرداری هنوز با تطابق خزانه تسویه نشده است.');
  }
  // 2) Distinct photo evidence for all 3 phases, valid SHA-256, no cross-case reuse, GPS <= 35m & timestamp sanity
  const phases: Array<RestorationPhotoEvidence['phase']> = ['before', 'during_backfill', 'after_asphalt'];
  const localHashes = new Set<string>();
  const excFinishMs = r.excavationFinishedAtIso ? Date.parse(r.excavationFinishedAtIso) : 0;
  for (const ph of phases) {
    const found = r.evidence.find((e) => e.phase === ph);
    if (!found) {
      blockers.push(`تصویر مستند مرحله «${ph}» ثبت نشده است.`);
      continue;
    }
    if (!/^[a-f0-9]{64}$/i.test(found.sha256)) {
      blockers.push(`هش SHA-256 تصویر مرحله «${ph}» نامعتبر است.`);
    }
    if (knownPhotoHashes.has(found.sha256) || localHashes.has(found.sha256)) {
      blockers.push(`تقلب احتمالی: تصویر مرحله «${ph}» تکراری یا استفاده‌شده در پرونده دیگر است!`);
    }
    localHashes.add(found.sha256);
    if (found.gpsDistanceM > 35) {
      blockers.push(`موقعیت GPS تصویر «${ph}» (${found.gpsDistanceM}m) خارج از محدوده ۳۵ متری محل حفاری است.`);
    }
    const capMs = Date.parse(found.capturedAtIso);
    if (Number.isFinite(capMs) && capMs > nowMs + 60_000) {
      blockers.push(`مهر زمانی تصویر «${ph}» در آینده است (دستکاری ساعت دستگاه).`);
    }
    if (ph === 'after_asphalt' && excFinishMs > 0 && Number.isFinite(capMs) && capMs < excFinishMs) {
      blockers.push('تصویر «بعد از آسفالت» قدیمی‌تر از زمان پایان حفاری است!');
    }
  }
  // 3) Mandatory technical checklist
  const cl = r.checklist;
  if (!cl.compactionTestPassed || !cl.asphaltThicknessOk || !cl.flushLevelOk || !cl.sawCutSealed || !cl.debrisCleared) {
    blockers.push('همه ۵ بند چک‌لیست فنی مرمت (تراکم، ضخامت، هم‌سطحی، درزگیری کاتر، نظافت) تأیید نشده است.');
  }
  // 4) Dual sign-off (Four-Eyes): inspector & supervisor must exist and be DIFFERENT people
  if (!r.assignedInspectorId || !r.inspectorSignedAtIso) {
    blockers.push('امضای بازرس میدانی غیرهم‌منطقه ثبت نشده است.');
  }
  if (!r.supervisorActorId || !r.supervisorSignedAtIso) {
    blockers.push('تأیید دوم سرپرست مرمت (Four-Eyes) ثبت نشده است.');
  }
  if (r.assignedInspectorId && r.supervisorActorId && r.assignedInspectorId === r.supervisorActorId) {
    blockers.push('نقض تفکیک امضا: بازرس میدانی و سرپرست مرمت نمی‌توانند یک نفر باشند!');
  }
  // 5) Conflict of interest: inspector cannot be the owner creator or step issuer
  const ownerActors = new Set(pc.auditChain.filter((a) => a.action === 'case_created' || a.action === 'permit_issued').map((a) => a.actorId));
  if (r.assignedInspectorId && ownerActors.has(r.assignedInspectorId)) {
    blockers.push('تعارض منافع: صادرکننده مجوز یا ثبت‌کننده پرونده حق بازرسی مرمت را ندارد.');
  }
  // 6) Minimum anti-rubber-stamp dwell time (>= 5 min after excavation completion)
  if (excFinishMs > 0 && r.inspectorSignedAtIso) {
    const signMs = Date.parse(r.inspectorSignedAtIso);
    if (Number.isFinite(signMs) && signMs - excFinishMs < 5 * 60_000) {
      blockers.push('هشدار تأیید صوری: فاصله پایان حفاری تا امضای بازرس کمتر از ۵ دقیقه است!');
    }
  }
  // 7) Mandatory 3rd-party audit sign-off when triggered
  if (r.requiresIndependentAudit && (!r.independentAuditorActorId || !r.auditorSignedAtIso)) {
    blockers.push(`امضای سوم «بازرسی عالی مستقل» الزامی است (${r.independentAuditReason || 'کنترل ضدتبانی'}).`);
  }
  if (
    r.independentAuditorActorId &&
    (r.independentAuditorActorId === r.assignedInspectorId || r.independentAuditorActorId === r.supervisorActorId)
  ) {
    blockers.push('نقض استقلال بازرسی: ناظر عالی باید شخصی غیر از بازرس و سرپرست باشد.');
  }

  return { ok: blockers.length === 0, blockers };
}

/** Completes a referral step with prerequisite DAG check, fee gate & restoration anti-collusion gate */
export function advanceReferralStep(
  pc: PermitCase,
  stepId: string,
  decision: 'approved' | 'approved_conditional' | 'returned_for_fix' | 'rejected',
  actorAgencyId: AgencyId,
  actorId: string,
  note = '',
  conditions: string[] = [],
  knownPhotoHashes: Set<string> = new Set(),
): { ok: boolean; reason?: string; blockers?: string[] } {
  const step = pc.steps.find((s) => s.id === stepId);
  if (!step) return { ok: false, reason: 'مرحله ارجاع پیدا نشد.' };
  if (step.agencyId !== actorAgencyId) {
    return { ok: false, reason: `فقط «${AGENCY_META[step.agencyId].shortLabel}» مجاز به ثبت نظر در این مرحله است.` };
  }
  // Check upstream DAG dependencies
  for (const depId of step.dependsOnStepIds) {
    const dep = pc.steps.find((s) => s.id === depId);
    if (!dep || (dep.status !== 'approved' && dep.status !== 'approved_conditional' && dep.status !== 'emergency_bypass')) {
      return { ok: false, reason: `پیش‌نیاز «${dep?.title ?? depId}» هنوز تأیید نشده است.` };
    }
  }
  if ((decision === 'approved' || decision === 'approved_conditional') && step.requiresSettledAgencyFees) {
    if (!areAgencyFeesSettled(pc, actorAgencyId)) {
      step.status = 'fee_pending';
      return { ok: false, reason: `تا قبل از تأیید خزانه/تسویه فیش‌های مستقل «${AGENCY_META[actorAgencyId].shortLabel}»، ثبت تأیید مسدود است.` };
    }
  }
  if (step.kind === 'restoration_inspection' && (decision === 'approved' || decision === 'approved_conditional')) {
    const guard = evaluateRestorationApprovalGuard(pc, knownPhotoHashes);
    if (!guard.ok) {
      return { ok: false, reason: 'کنترل ضدتبانی مرمت شهرداری رد شد.', blockers: guard.blockers };
    }
    pc.restoration.approved = true;
    // Release refundable municipality deposit automatically ONLY after all 7 guards pass
    for (const entry of pc.agencyLedgers.municipality ?? []) {
      if (entry.payerMode === 'refundable_deposit' && entry.status === 'deposit_held') {
        entry.status = 'deposit_released';
      }
    }
    pc.status = 'closed';
  }
  step.status = decision;
  step.decidedByActorId = actorId;
  step.completedAtIso = new Date().toISOString();
  step.note = note;
  step.conditions = conditions;

  if (decision === 'rejected') pc.status = 'rejected';
  else if (step.kind === 'traffic_police_plan' && (decision === 'approved' || decision === 'approved_conditional')) {
    pc.status = 'approved_to_excavate';
  } else if (step.kind !== 'restoration_inspection') {
    pc.status = 'in_referral';
  }

  appendCaseAudit(pc, actorAgencyId, actorId, `step_${decision}`, `${step.title}${note ? ` — ${note}` : ''}`);
  return { ok: true };
}

/**
 * STRICT READ PROJECTION: isolates ownerPrivate (budgets/tenders/contractors), masks citizen PII
 * and isolates each agency's fee ledger rows when viewed by another agency!
 */
export function readPermitCaseForAgency(
  pc: PermitCase,
  viewerAgencyId: AgencyId,
  viewerRole: 'agency_user' | 'deputy_kpi' = 'agency_user',
): Omit<PermitCase, 'ownerPrivate' | 'agencyLedgers' | 'applicant'> & {
  ownerPrivate: OwnerPrivateData | null;
  ownLedger: AgencyFeeLedgerEntry[];
  agencySettlementStatus: Partial<Record<AgencyId, boolean>>;
  applicant: CitizenApplicantInfo | null;
} {
  const isOwner = viewerAgencyId === pc.ownerAgencyId;
  const agencySettlementStatus: Partial<Record<AgencyId, boolean>> = {};
  for (const ag of Object.keys(pc.agencyLedgers) as AgencyId[]) {
    agencySettlementStatus[ag] = areAgencyFeesSettled(pc, ag);
  }
  const maskedApplicant = pc.applicant
    ? isOwner
      ? pc.applicant
      : {
          applicantName: 'ارباب‌رجوع (محفوظ نزد متولی)',
          nationalId: '***-******-*',
          phone: redactPlateAndPhone(pc.applicant.phone, 'masked_pii'),
          propertyCode: pc.applicant.propertyCode,
          address: pc.applicant.address,
        }
    : null;

  return {
    id: pc.id,
    trackingCode: pc.trackingCode,
    title: pc.title,
    caseKind: pc.caseKind,
    ownerAgencyId: pc.ownerAgencyId,
    edgeId: pc.edgeId,
    district: pc.district,
    excavationLengthM: pc.excavationLengthM,
    excavationWidthM: pc.excavationWidthM,
    startJalali: pc.startJalali,
    endJalali: pc.endJalali,
    status: pc.status,
    createdAtIso: pc.createdAtIso,
    steps: pc.steps,
    restoration: pc.restoration,
    auditChain: pc.auditChain,
    attachments: pc.attachments.filter((a) => (isOwner ? true : a.visibility === 'referral_shared')),
    ownerPrivate: isOwner ? pc.ownerPrivate : null,
    ownLedger: viewerRole === 'deputy_kpi' ? [] : pc.agencyLedgers[viewerAgencyId] ?? [],
    agencySettlementStatus,
    applicant: maskedApplicant,
  };
}

/** Automated Dig-Once overlap detector across different agencies on the same edge & Jalali range */
export function detectDigOnceConflicts(
  cases: PermitCase[],
): Array<{ edgeId: string; caseAId: string; caseBId: string; agencies: [AgencyId, AgencyId]; suggestion: string }> {
  const out: Array<{ edgeId: string; caseAId: string; caseBId: string; agencies: [AgencyId, AgencyId]; suggestion: string }> = [];
  const toMs = (j: JalaliDate) => jalaliToGregorian(j).getTime();
  for (let i = 0; i < cases.length; i++) {
    for (let j = i + 1; j < cases.length; j++) {
      const a = cases[i];
      const b = cases[j];
      if (a.status === 'closed' || a.status === 'rejected' || b.status === 'closed' || b.status === 'rejected') continue;
      if (a.edgeId !== b.edgeId || a.ownerAgencyId === b.ownerAgencyId) continue;
      const overlap = toMs(a.startJalali) <= toMs(b.endJalali) && toMs(b.startJalali) <= toMs(a.endJalali);
      if (overlap) {
        out.push({
          edgeId: a.edgeId,
          caseAId: a.id,
          caseBId: b.id,
          agencies: [a.ownerAgencyId, b.ownerAgencyId],
          suggestion: `تجمیع حفاری (Dig Once) روی معبر ${a.edgeId} بین ${AGENCY_META[a.ownerAgencyId].shortLabel} و ${AGENCY_META[b.ownerAgencyId].shortLabel} جهت جلوگیری از دوباره‌کاری آسفالت`,
        });
      }
    }
  }
  return out;
}

/** Statistical collusion anomaly detector across municipality restoration sign-offs */
export function detectCollusionAnomalies(cases: PermitCase[]): Array<{ kind: string; severity: 'warn' | 'critical'; detail: string }> {
  const flags: Array<{ kind: string; severity: 'warn' | 'critical'; detail: string }> = [];
  const inspectorCounts = new Map<string, number>();
  const inspectorZeroDefects = new Map<string, number>();
  const pairCounts = new Map<string, number>();
  const photoToCases = new Map<string, string[]>();

  for (const pc of cases) {
    const ins = pc.restoration.assignedInspectorId;
    if (ins && pc.restoration.approved) {
      inspectorCounts.set(ins, (inspectorCounts.get(ins) ?? 0) + 1);
      if (pc.restoration.defectCount === 0) {
        inspectorZeroDefects.set(ins, (inspectorZeroDefects.get(ins) ?? 0) + 1);
      }
      const key = `${ins}|${pc.ownerAgencyId}`;
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }
    for (const ev of pc.restoration.evidence) {
      const list = photoToCases.get(ev.sha256) ?? [];
      list.push(pc.trackingCode);
      photoToCases.set(ev.sha256, list);
    }
  }

  for (const [sha, codes] of photoToCases) {
    if (codes.length > 1) {
      flags.push({
        kind: 'duplicate_photo_hash',
        severity: 'critical',
        detail: `تصویر تکراری (${sha.slice(0, 10)}...) در چند پرونده: ${codes.join('، ')}`,
      });
    }
  }
  for (const [pair, cnt] of pairCounts) {
    const [ins, ag] = pair.split('|') as [string, AgencyId];
    const total = inspectorCounts.get(ins) ?? 1;
    if (total >= 4 && cnt / total >= 0.7) {
      flags.push({
        kind: 'pair_concentration',
        severity: 'warn',
        detail: `تمرکز مشکوک: بازرس ${ins} بیش از ${Math.round((cnt / total) * 100)}٪ (${cnt}/${total}) پرونده‌های ${AGENCY_META[ag].shortLabel} را تأیید کرده است.`,
      });
    }
  }
  for (const [ins, zeroCnt] of inspectorZeroDefects) {
    if (zeroCnt >= 10) {
      flags.push({
        kind: 'zero_defect_streak',
        severity: 'warn',
        detail: `بازرس ${ins} در ${zeroCnt} پرونده متوالی هیچ نقص مرمتی ثبت نکرده است (پیشنهاد بازرسی تصادفی).`,
      });
    }
  }
  return flags;
}

/** Per-agency SLA & independent financial summary (NEVER merges ledgers across agencies!) */
export function computeAgencySlaDashboard(cases: PermitCase[]): Array<{
  agencyId: AgencyId;
  pendingSteps: number;
  approvedSteps: number;
  returnedSteps: number;
  ownTotalInvoicedToman: number;
  ownVerifiedToman: number;
  ownDepositsHeldToman: number;
}> {
  const map = new Map<AgencyId, { pending: number; approved: number; returned: number; inv: number; ver: number; dep: number }>();
  const ensure = (ag: AgencyId) => {
    let x = map.get(ag);
    if (!x) {
      x = { pending: 0, approved: 0, returned: 0, inv: 0, ver: 0, dep: 0 };
      map.set(ag, x);
    }
    return x;
  };
  for (const pc of cases) {
    for (const s of pc.steps) {
      const a = ensure(s.agencyId);
      if (s.status === 'pending' || s.status === 'in_review' || s.status === 'fee_pending') a.pending++;
      else if (s.status === 'approved' || s.status === 'approved_conditional') a.approved++;
      else if (s.status === 'returned_for_fix') a.returned++;
    }
    for (const [ag, list] of Object.entries(pc.agencyLedgers) as Array<[AgencyId, AgencyFeeLedgerEntry[]]>) {
      const a = ensure(ag);
      for (const e of list) {
        a.inv += e.amountToman;
        if (e.status === 'treasury_verified' || e.status === 'deposit_released') a.ver += e.amountToman;
        if (e.status === 'deposit_held') a.dep += e.amountToman;
      }
    }
  }
  return Array.from(map.entries()).map(([agencyId, v]) => ({
    agencyId,
    pendingSteps: v.pending,
    approvedSteps: v.approved,
    returnedSteps: v.returned,
    ownTotalInvoicedToman: v.inv,
    ownVerifiedToman: v.ver,
    ownDepositsHeldToman: v.dep,
  }));
}

/** Prebuilt template: Citizen sewer connection case owned by Water & Wastewater Utility (آبفا) */
export function buildCitizenSewerPermitCase(opts: {
  id: string;
  edgeId: string;
  district?: number;
  startJalali?: JalaliDate;
  endJalali?: JalaliDate;
}): PermitCase {
  const startJalali = opts.startJalali ?? { jy: 1405, jm: 9, jd: 25 };
  const endJalali = opts.endJalali ?? { jy: 1405, jm: 9, jd: 28 };
  const now = new Date().toISOString();
  const pc: PermitCase = {
    id: opts.id,
    trackingCode: `SHZ-WF-${opts.id.slice(-4).toUpperCase()}`,
    title: 'اتصال انشعاب فاضلاب ملک مسکونی (پرونده ارباب‌رجوع)',
    caseKind: 'citizen_connection_permit',
    ownerAgencyId: 'water_wastewater',
    edgeId: opts.edgeId,
    district: opts.district ?? 3,
    excavationLengthM: 8,
    excavationWidthM: 1.5,
    startJalali,
    endJalali,
    applicant: {
      applicantName: 'شهروند متقاضی نمونه',
      nationalId: '2281234567',
      phone: '09171234567',
      propertyCode: '3-14-208-01',
      address: 'شیراز، محدوده معبر انتخاب‌شده',
    },
    ownerPrivate: {
      ownerAgencyId: 'water_wastewater',
      budgetLines: [
        {
          id: `bl_${opts.id}`,
          agencyId: 'water_wastewater',
          code: 'WF-1405-204',
          title: 'ردیف توسعه انشعابات فاضلاب آبفا',
          fiscalYearJalali: 1405,
          approvedToman: 900_000_000,
          committedToman: 120_000_000,
          spentToman: 80_000_000,
        },
      ],
      tenders: [
        {
          id: `td_${opts.id}`,
          ownerAgencyId: 'water_wastewater',
          title: 'پیمانکار اجرایی انشعاب فاضلاب منطقه ۳',
          minTechnicalScore: 70,
          status: 'bidding',
          bids: [
            { id: 'b1', contractorId: 'c_pars', contractorName: 'شرکت پارس‌آب شیراز', envelopeAGuaranteeOk: true, envelopeBTechnicalScore: 84, envelopeCPriceToman: 38_000_000, envelopeCSha256: deterministicHex64('bid1') },
            { id: 'b2', contractorId: 'c_kavir', contractorName: 'شرکت سازه‌کویر', envelopeAGuaranteeOk: true, envelopeBTechnicalScore: 62, envelopeCPriceToman: 29_000_000, envelopeCSha256: deterministicHex64('bid2') },
            { id: 'b3', contractorId: 'c_fars', contractorName: 'پیمانکاری عمران فارس', envelopeAGuaranteeOk: true, envelopeBTechnicalScore: 78, envelopeCPriceToman: 42_500_000, envelopeCSha256: deterministicHex64('bid3') },
          ],
        },
      ],
    },
    agencyLedgers: {
      water_wastewater: [
        {
          id: `fee_wf_${opts.id}`,
          caseId: opts.id,
          agencyId: 'water_wastewater',
          feeKind: 'connection_fee',
          title: 'حق انشعاب و سهم خدمات آبفا',
          payerMode: 'direct_applicant',
          amountToman: 24_000_000,
          status: 'invoiced',
          createdByActorId: 'wf_clerk_1',
          createdAtIso: now,
        },
      ],
      municipality: [
        {
          id: `fee_mun_${opts.id}`,
          caseId: opts.id,
          agencyId: 'municipality',
          feeKind: 'asphalt_restoration_fee',
          title: 'عوارض حفاری و سهم خدمات مرمت آسفالت شهرداری',
          payerMode: 'direct_applicant',
          amountToman: 18_500_000,
          status: 'invoiced',
          createdByActorId: 'mun_revenue_1',
          createdAtIso: now,
        },
        {
          id: `dep_mun_${opts.id}`,
          caseId: opts.id,
          agencyId: 'municipality',
          feeKind: 'refundable_deposit',
          title: 'سپرده حسن مرمت آسفالت (قابل آزادسازی پس از بازرسی)',
          payerMode: 'refundable_deposit',
          amountToman: 15_000_000,
          status: 'invoiced',
          createdByActorId: 'mun_revenue_1',
          createdAtIso: now,
        },
      ],
    },
    attachments: [
      {
        id: `att_plan_${opts.id}`,
        title: 'کروکی حفاری انشعاب فاضلاب (نسخه امضاشده)',
        uploadedByAgencyId: 'water_wastewater',
        sha256: deterministicHex64(`plan_${opts.id}`),
        visibility: 'referral_shared',
        sealed: false,
        uploadedAtIso: now,
      },
      {
        id: `att_bid_${opts.id}`,
        title: 'پاکت ج (قیمت پیشنهادی پیمانکاران آبفا — محرمانه)',
        uploadedByAgencyId: 'water_wastewater',
        sha256: deterministicHex64(`sealed_bid_${opts.id}`),
        visibility: 'owner_only',
        sealed: true,
        uploadedAtIso: now,
      },
    ],
    steps: [
      {
        id: 's1_water',
        orderGroup: 1,
        kind: 'owner_intake',
        agencyId: 'water_wastewater',
        title: 'ثبت درخواست، برآورد و دریافت حق انشعاب (آبفا)',
        dependsOnStepIds: [],
        slaHours: 24,
        status: 'in_review',
        requiresSettledAgencyFees: true,
        conditions: [],
        note: '',
      },
      {
        id: 's2_mun',
        orderGroup: 2,
        kind: 'municipality_excavation_permit',
        agencyId: 'municipality',
        title: 'بررسی حفاری، عوارض و سپرده حسن مرمت (شهرداری)',
        dependsOnStepIds: ['s1_water'],
        slaHours: 48,
        status: 'pending',
        requiresSettledAgencyFees: true,
        conditions: ['برش کاتر آسفالت قبل از حفاری', 'تحویل مرمت ظرف ۷۲ ساعت'],
        note: '',
      },
      {
        id: 's3_gas',
        orderGroup: 3,
        kind: 'utility_conflict_check',
        agencyId: 'gas_utility',
        title: 'استعلام معارض شبکه گاز (موازی)',
        dependsOnStepIds: ['s2_mun'],
        slaHours: 48,
        status: 'pending',
        requiresSettledAgencyFees: false,
        conditions: [],
        note: '',
      },
      {
        id: 's3_power',
        orderGroup: 3,
        kind: 'utility_conflict_check',
        agencyId: 'power_utility',
        title: 'استعلام معارض شبکه برق (موازی)',
        dependsOnStepIds: ['s2_mun'],
        slaHours: 48,
        status: 'pending',
        requiresSettledAgencyFees: false,
        conditions: [],
        note: '',
      },
      {
        id: 's4_police',
        orderGroup: 4,
        kind: 'traffic_police_plan',
        agencyId: 'traffic_police',
        title: 'تأیید طرح ایمن‌سازی و عبور اضطراری ۳.۵m (راهور)',
        dependsOnStepIds: ['s3_gas', 's3_power'],
        slaHours: 24,
        status: 'pending',
        requiresSettledAgencyFees: false,
        conditions: [],
        note: '',
      },
      {
        id: 's5_restore',
        orderGroup: 5,
        kind: 'restoration_inspection',
        agencyId: 'municipality',
        title: 'بازرسی ضدتبانی مرمت آسفالت و آزادسازی سپرده (شهرداری)',
        dependsOnStepIds: ['s4_police'],
        slaHours: 72,
        status: 'pending',
        requiresSettledAgencyFees: true,
        conditions: [],
        note: '',
      },
    ],
    restoration: {
      requiresIndependentAudit: false,
      evidence: [],
      checklist: {
        compactionTestPassed: false,
        asphaltThicknessOk: false,
        flushLevelOk: false,
        sawCutSealed: false,
        debrisCleared: false,
      },
      defectCount: 0,
      approved: false,
    },
    auditChain: [],
    status: 'open',
    createdAtIso: now,
  };
  const trig = evaluateIndependentAuditTrigger(pc);
  pc.restoration.requiresIndependentAudit = trig.required;
  pc.restoration.independentAuditReason = trig.reason;
  appendCaseAudit(pc, 'water_wastewater', 'wf_clerk_1', 'case_created', `تشکیل پرونده انشعاب فاضلاب روی معبر ${opts.edgeId}`);
  return pc;
}

function escHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XSS-safe official multi-stage permit & approval certificate honoring owner-agency isolation */
export function buildPermitCertificatePrintHtml(pc: PermitCase, viewerAgencyId: AgencyId): string {
  const view = readPermitCaseForAgency(pc, viewerAgencyId);
  const integrity = verifyCaseAuditChain(pc);
  const stepRows = view.steps
    .map(
      (s) =>
        `<tr><td>${s.orderGroup}</td><td>${escHtml(AGENCY_META[s.agencyId].label)}</td><td>${escHtml(s.title)}</td><td><b>${escHtml(s.status)}</b></td><td>${escHtml(s.decidedByActorId ?? '—')}</td><td>${escHtml(s.conditions.join(' | ') || '—')}</td></tr>`,
    )
    .join('');
  const ledgerRows = Object.entries(view.agencySettlementStatus)
    .map(
      ([ag, ok]) =>
        `<li>${escHtml(AGENCY_META[ag as AgencyId].label)}: <b>${ok ? 'تسویه/تأیید خزانه شده' : 'در انتظار تسویه/تطابق بانکی'}</b></li>`,
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گواهی زنجیره مجوز ${escHtml(view.trackingCode)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:22px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:11px;margin-top:10px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}.box{border:1px solid #cbd5e1;border-radius:8px;padding:10px;background:#f8fafc;margin-top:10px;font-size:11px}@media print{.no-print{display:none}}</style></head><body><button class="no-print" onclick="window.print()" style="margin-bottom:8px;padding:6px 12px">چاپ / PDF</button><h2>گواهی رسمی زنجیره مجوز و ارجاعات بین‌دستگاهی</h2><p>کد رهگیری: <b>${escHtml(view.trackingCode)}</b> | دستگاه متولی: <b>${escHtml(AGENCY_META[view.ownerAgencyId].label)}</b> | معبر: <b>${escHtml(view.edgeId)}</b> | بازه شمسی: <b>${escHtml(formatJalaliDisplay(view.startJalali))} تا ${escHtml(formatJalaliDisplay(view.endJalali))}</b></p><div class="box"><b>وضعیت صحت زنجیره ممیزی SHA-256:</b> ${integrity.ok ? '✓ سالم و دست‌نخورده' : '⚠ مخدوش'} | <b>اطلاعات بودجه و پیمانکار متولی:</b> ${view.ownerPrivate ? 'مشمول دستگاه متولی (در فایل داخلی)' : 'محرمانه / محفوظ نزد دستگاه متولی'}</div><table><thead><tr><th>گروه</th><th>دستگاه</th><th>شرح مرحله</th><th>وضعیت</th><th>تأییدکننده</th><th>شروط</th></tr></thead><tbody>${stepRows}</tbody></table><div class="box"><b>وضعیت مستقل تسویه عوارض هر دستگاه (دفترکل مجزا):</b><ul>${ledgerRows}</ul></div><div class="box"><b>وضعیت کنترل ضدتبانی مرمت شهرداری:</b> بازرس غیرهم‌منطقه: ${escHtml(view.restoration.assignedInspectorId ?? '—')} | تأیید دوم سرپرست: ${escHtml(view.restoration.supervisorActorId ?? '—')} | بازرسی عالی مستقل: ${view.restoration.requiresIndependentAudit ? escHtml(view.restoration.independentAuditorActorId ?? 'الزامی/در انتظار') : 'غیرالزامی'}</div></body></html>`;
}

/** Formula-injection-safe CSV export honoring owner-agency isolation & PII masking */
export function exportPermitCasesCsv(cases: PermitCase[], viewerAgencyId: AgencyId): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const hdr = ['کد رهگیری', 'عنوان', 'متولی', 'معبر', 'منطقه', 'شروع شمسی', 'پایان شمسی', 'وضعیت', 'تلفن متقاضی', 'مجموع فیش‌های خودی (تومان)'].map(esc).join(',');
  const rows = cases.map((pc) => {
    const v = readPermitCaseForAgency(pc, viewerAgencyId);
    const ownSum = v.ownLedger.reduce((s, e) => s + e.amountToman, 0);
    return [
      v.trackingCode,
      v.title,
      AGENCY_META[v.ownerAgencyId].shortLabel,
      v.edgeId,
      v.district,
      formatJalaliDisplay(v.startJalali),
      formatJalaliDisplay(v.endJalali),
      v.status,
      v.applicant?.phone ?? '—',
      ownSum,
    ].map(esc).join(',');
  });
  return '\uFEFF' + [hdr, ...rows].join('\n');
}
