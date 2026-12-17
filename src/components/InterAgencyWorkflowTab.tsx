import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  AGENCY_META,
  advanceReferralStep,
  assignBlindRestorationInspector,
  awardThreeEnvelopeTender,
  buildCitizenSewerPermitCase,
  buildPermitCertificatePrintHtml,
  computeAgencySlaDashboard,
  detectCollusionAnomalies,
  detectDigOnceConflicts,
  deterministicHex64,
  exportPermitCasesCsv,
  readPermitCaseForAgency,
  reserveBudgetLine,
  verifyAgencyFeePayment,
  verifyCaseAuditChain,
  type AgencyId,
  type PermitCase,
} from '../sim/interAgencyWorkflow';
import { formatJalaliDisplay } from '../sim/scheduledEvents';
import { downloadTextFile } from '../sim/safety';
import type { ShirazNetwork } from '../sim/types';

export interface InterAgencyWorkflowTabProps {
  net: ShirazNetwork;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const VIEWER_AGENCIES: AgencyId[] = [
  'water_wastewater',
  'municipality',
  'gas_utility',
  'power_utility',
  'traffic_police',
  'audit_inspection',
];

const INSPECTOR_POOL: Array<{ actorId: string; district: number; agencyId: AgencyId }> = [
  { actorId: 'mun_ins_d1_ali', district: 1, agencyId: 'municipality' },
  { actorId: 'mun_ins_d4_reza', district: 4, agencyId: 'municipality' },
  { actorId: 'mun_ins_d7_mina', district: 7, agencyId: 'municipality' },
  { actorId: 'mun_ins_d3_local', district: 3, agencyId: 'municipality' },
];

export const InterAgencyWorkflowTab: React.FC<InterAgencyWorkflowTabProps> = ({ net, onToast }) => {
  const edgeIds = useMemo(() => Object.keys(net.edges), [net.edges]);
  const [viewerAgency, setViewerAgency] = useState<AgencyId>('water_wastewater');
  const [cases, setCases] = useState<PermitCase[]>(() => [
    buildCitizenSewerPermitCase({ id: 'case_sewer_01', edgeId: edgeIds[0] ?? 'e1', district: 3 }),
  ]);
  const [selectedId, setSelectedId] = useState<string>('case_sewer_01');
  const [usedRefs, setUsedRefs] = useState<Set<string>>(() => new Set());
  const [usedReceiptHashes, setUsedReceiptHashes] = useState<Set<string>>(() => new Set());
  const [usedPhotoHashes, setUsedPhotoHashes] = useState<Set<string>>(() => new Set());
  const [blockers, setBlockers] = useState<string[]>([]);
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);

  const selectedCase = cases.find((c) => c.id === selectedId) ?? cases[0];
  const projected = selectedCase ? readPermitCaseForAgency(selectedCase, viewerAgency) : null;
  const auditCheck = selectedCase ? verifyCaseAuditChain(selectedCase) : { ok: true };
  const digOnce = useMemo(() => detectDigOnceConflicts(cases), [cases, cases.length]);
  const anomalies = useMemo(() => detectCollusionAnomalies(cases), [cases, cases.length]);
  const slaRows = useMemo(() => computeAgencySlaDashboard(cases), [cases, cases.length]);

  const handleAddSewerCase = () => {
    const id = `case_sewer_${Date.now().toString(36).slice(-4)}`;
    const pc = buildCitizenSewerPermitCase({
      id,
      edgeId: edgeIds[Math.min(1, edgeIds.length - 1)] ?? 'e1',
      district: 3,
    });
    setCases((prev) => [pc, ...prev]);
    setSelectedId(id);
    setBlockers([]);
    onToast(`پرونده ارباب‌رجوع «${pc.trackingCode}» به مالکیت آبفا ثبت شد`);
  };

  const handleAddOverlappingGasCase = () => {
    const refEdge = selectedCase?.edgeId ?? edgeIds[0] ?? 'e1';
    const id = `case_gas_${Date.now().toString(36).slice(-4)}`;
    const base = buildCitizenSewerPermitCase({ id, edgeId: refEdge, district: 3 });
    base.ownerAgencyId = 'gas_utility';
    base.ownerPrivate.ownerAgencyId = 'gas_utility';
    base.caseKind = 'agency_capital_project';
    base.title = 'پروژه اصلاح خط تغذیه گاز (همپوشان جهت تست Dig Once)';
    base.trackingCode = `SHZ-GS-${id.slice(-4).toUpperCase()}`;
    setCases((prev) => [base, ...prev]);
    setSelectedId(id);
    onToast('پرونده همپوشان شرکت گاز ایجاد شد — هشدار تجمیع حفاری (Dig Once) را ببینید');
  };

  const handleVerifyFee = (entryId: string, simulateTamper?: 'same_actor' | 'wrong_amount' | 'duplicate_ref') => {
    if (!selectedCase) return;
    const entry = (selectedCase.agencyLedgers[viewerAgency] ?? []).find((x) => x.id === entryId);
    if (!entry) return;
    const refs = new Set(usedRefs);
    const rHashes = new Set(usedReceiptHashes);
    const refCode = simulateTamper === 'duplicate_ref' && refs.size > 0
      ? Array.from(refs)[0]
      : `SHAP-${Date.now().toString(36).toUpperCase()}-${entry.id.slice(-3)}`;
    const proof = {
      treasuryRef: refCode,
      bankWebhookStatus: 'matched' as const,
      paidAmountToman: simulateTamper === 'wrong_amount' ? Math.max(0, entry.amountToman - 500_000) : entry.amountToman,
      receiptSha256: simulateTamper === 'duplicate_ref' && rHashes.size > 0
        ? Array.from(rHashes)[0]
        : deterministicHex64(`${refCode}|${entry.amountToman}`),
      verifiedByActorId: simulateTamper === 'same_actor' ? entry.createdByActorId : `treasury_webhook_${viewerAgency}`,
      verifiedAtIso: new Date().toISOString(),
      gatewayChannel: 'shaparak_gov' as const,
    };
    const res = verifyAgencyFeePayment(selectedCase, viewerAgency, entryId, proof, refs, rHashes);
    if (!res.ok) {
      setBlockers([res.reason ?? 'تأیید واریز رد شد']);
      onToast(res.reason ?? 'تأیید واریز رد شد', 'warn');
    } else {
      setUsedRefs(refs);
      setUsedReceiptHashes(rHashes);
      setBlockers([]);
      onToast(`واریز ${entry.title} با تطابق وب‌هوک خزانه تأیید شد`);
    }
    bump();
  };

  const handleStep = (stepId: string, decision: 'approved' | 'approved_conditional' | 'returned_for_fix' | 'rejected') => {
    if (!selectedCase) return;
    const actor = viewerAgency === 'municipality' ? 'mun_officer_d3' : `${viewerAgency}_officer_1`;
    const res = advanceReferralStep(
      selectedCase,
      stepId,
      decision,
      viewerAgency,
      actor,
      decision === 'returned_for_fix' ? 'نیازمند اصلاح کروکی/تأمین شرط' : 'تأیید رسمی مرحله',
      decision === 'approved_conditional' ? ['حضور ناظر ایمنی حین حفاری'] : [],
      usedPhotoHashes,
    );
    if (!res.ok) {
      setBlockers(res.blockers ?? [res.reason ?? 'اقدام مسدود شد']);
      onToast(res.reason ?? 'اقدام مسدود شد', 'warn');
    } else {
      setBlockers([]);
      onToast(`مرحله با وضعیت «${decision}» در زنجیره ممیزی SHA-256 ثبت شد`);
    }
    bump();
  };

  const handleSimulateValidRestoration = () => {
    if (!selectedCase) return;
    const excFinish = Date.now() - 35 * 60_000;
    selectedCase.restoration.excavationFinishedAtIso = new Date(excFinish).toISOString();
    const resAssign = assignBlindRestorationInspector(selectedCase, INSPECTOR_POOL, ['wf_clerk_1', 'mun_officer_d3']);
    if (!resAssign.ok) {
      onToast(resAssign.reason ?? 'خطا در تخصیص بازرس', 'warn');
      return;
    }
    const nextPhotos = new Set(usedPhotoHashes);
    const phases: Array<'before' | 'during_backfill' | 'after_asphalt'> = ['before', 'during_backfill', 'after_asphalt'];
    selectedCase.restoration.evidence = phases.map((ph, idx) => {
      const sha = deterministicHex64(`${selectedCase.id}|${ph}|${Date.now()}|${idx}`);
      nextPhotos.add(sha);
      return {
        id: `ev_${ph}_${idx}`,
        phase: ph,
        sha256: sha,
        gpsDistanceM: 8 + idx * 4,
        capturedAtIso: new Date(excFinish + (idx + 1) * 5 * 60_000).toISOString(),
        uploadedByActorId: resAssign.inspectorId!,
      };
    });
    selectedCase.restoration.checklist = {
      compactionTestPassed: true,
      asphaltThicknessOk: true,
      flushLevelOk: true,
      sawCutSealed: true,
      debrisCleared: true,
    };
    selectedCase.restoration.inspectorSignedAtIso = new Date(excFinish + 25 * 60_000).toISOString();
    selectedCase.restoration.supervisorActorId = 'mun_supervisor_senior_2';
    selectedCase.restoration.supervisorSignedAtIso = new Date(excFinish + 30 * 60_000).toISOString();
    if (selectedCase.restoration.requiresIndependentAudit) {
      selectedCase.restoration.independentAuditorActorId = 'audit_supreme_inspector_9';
      selectedCase.restoration.auditorSignedAtIso = new Date(excFinish + 33 * 60_000).toISOString();
    }
    // Keep current case hashes out of "prior cases" conflict check while registering globally after approval
    void nextPhotos;
    setBlockers([]);
    onToast(`مستندات ضدتبانی مرمت آماده شد (بازرس غیرهم‌منطقه: ${resAssign.inspectorId})`);
    bump();
  };

  const handlePrint = () => {
    if (!selectedCase) return;
    const html = buildPermitCertificatePrintHtml(selectedCase, viewerAgency);
    const win = window.open('', '_blank', 'noopener,noreferrer');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      downloadTextFile(`permit-${selectedCase.trackingCode}.html`, html, 'text/html;charset=utf-8');
    }
  };

  return (
    <div className="space-y-3 text-[11px]">
      {/* Header + Agency Isolation Switcher */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>ارجاعات بین‌دستگاهی، مالکیت مستقل متولی و کنترل ضدتبانی مرمت شهرداری</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={handleAddSewerCase} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-700 text-white font-bold">
              <Plus className="w-3.5 h-3.5" /> پرونده انشعاب فاضلاب (آبفا)
            </button>
            <button onClick={handleAddOverlappingGasCase} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold">
              <Plus className="w-3.5 h-3.5" /> تست همپوشانی Dig Once
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-slate-600">نمای دستگاه فعال (تست جداسازی دسترسی):</span>
          {VIEWER_AGENCIES.map((ag) => (
            <button
              key={ag}
              onClick={() => {
                setViewerAgency(ag);
                setBlockers([]);
              }}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                viewerAgency === ag ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              {AGENCY_META[ag].shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Dig Once & Collusion Alerts */}
      {(digOnce.length > 0 || anomalies.length > 0 || blockers.length > 0) && (
        <div className="space-y-1.5">
          {blockers.length > 0 && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-rose-900 space-y-1">
              <div className="font-extrabold flex items-center gap-1"><ShieldAlert className="w-4 h-4" /> اقدام توسط کنترل‌های امنیتی/ضدتبانی مسدود شد:</div>
              {blockers.map((b, i) => <div key={i} className="text-[10px]">• {b}</div>)}
            </div>
          )}
          {digOnce.map((d, i) => (
            <div key={i} className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span><b>Dig Once:</b> {d.suggestion}</span>
            </div>
          ))}
          {anomalies.map((a, i) => (
            <div key={i} className="rounded-lg border border-rose-200 bg-rose-50/70 p-2 text-[10px] text-rose-900">
              ⚠ <b>ناهنجاری ضدتبانی:</b> {a.detail}
            </div>
          ))}
        </div>
      )}

      {selectedCase && projected && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Case List + Referral DAG */}
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 p-2.5">
              <div>
                <div className="font-extrabold text-slate-900">{projected.title}</div>
                <div className="text-[10px] text-slate-500">
                  کد رهگیری: <b>{projected.trackingCode}</b> · متولی: <b>{AGENCY_META[projected.ownerAgencyId].shortLabel}</b> · بازه: {formatJalaliDisplay(projected.startJalali)} تا {formatJalaliDisplay(projected.endJalali)} · زنجیره SHA-256: <b className={auditCheck.ok ? 'text-emerald-700' : 'text-rose-700'}>{auditCheck.ok ? 'سالم ✓' : 'مخدوش'}</b>
                </div>
              </div>
              <div className="flex gap-1.5">
                <button onClick={handlePrint} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[10px]">
                  <Printer className="w-3.5 h-3.5" /> گواهی مجوز
                </button>
                <button
                  onClick={() => downloadTextFile(`permit-cases-${viewerAgency}.csv`, exportPermitCasesCsv(cases, viewerAgency), 'text/csv;charset=utf-8')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[10px]"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            </div>

            {projected.applicant && (
              <div className="rounded-lg bg-sky-50/50 border border-sky-200 px-2.5 py-1.5 text-[10px] text-sky-950">
                <b>اطلاعات ارباب‌رجوع:</b> {projected.applicant.applicantName} · کد ملی: {projected.applicant.nationalId} · تماس: {projected.applicant.phone} · ملک: {projected.applicant.propertyCode}
              </div>
            )}

            <div className="space-y-2">
              {projected.steps.map((st) => {
                const isMyTurn = st.agencyId === viewerAgency;
                const settled = projected.agencySettlementStatus[st.agencyId] ?? true;
                return (
                  <div key={st.id} className={`rounded-xl border p-2.5 space-y-1.5 ${isMyTurn ? 'bg-white border-sky-400 shadow-sm' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="font-extrabold text-slate-900">
                        <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] text-white" style={{ backgroundColor: AGENCY_META[st.agencyId].color }}>
                          گروه {st.orderGroup} · {AGENCY_META[st.agencyId].shortLabel}
                        </span>
                        {st.title}
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 border border-slate-300">
                        {st.status} {st.requiresSettledAgencyFees && (settled ? '· خزانه ✓' : '· منتظر تسویه')}
                      </span>
                    </div>
                    {isMyTurn && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {st.kind === 'restoration_inspection' && (
                          <button
                            onClick={handleSimulateValidRestoration}
                            className="px-2 py-1 rounded-lg bg-teal-700 text-white text-[10px] font-bold"
                          >
                            شبیه‌سازی بازرسی غیرهم‌منطقه + ۳ عکس GPS + امضای دوگانه
                          </button>
                        )}
                        <button onClick={() => handleStep(st.id, 'approved')} className="px-2 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3 inline ml-1" />تأیید
                        </button>
                        <button onClick={() => handleStep(st.id, 'approved_conditional')} className="px-2 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-bold">
                          تأیید مشروط
                        </button>
                        <button onClick={() => handleStep(st.id, 'returned_for_fix')} className="px-2 py-1 rounded-lg bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                          برگشت جهت اصلاح
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right side: Owner-Private Isolation + Own Independent Fee Ledger */}
          <div className="lg:col-span-5 space-y-2.5">
            {/* Independent Per-Agency Fee Ledger */}
            <div className="rounded-xl border border-emerald-200 bg-white p-2.5 space-y-2">
              <div className="font-extrabold text-emerald-950 flex items-center gap-1">
                <FileCheck2 className="w-4 h-4 text-emerald-700" />
                <span>دفترکل مستقل «{AGENCY_META[viewerAgency].shortLabel}» ({projected.ownLedger.length} ردیف)</span>
              </div>
              {projected.ownLedger.length === 0 ? (
                <div className="text-[10px] text-slate-500">این دستگاه فیش مالی فعالی در این پرونده ندارد (دسترسی به دفترکل سایر دستگاه‌ها مسدود است).</div>
              ) : (
                projected.ownLedger.map((fe) => (
                  <div key={fe.id} className="rounded-lg bg-emerald-50/40 border border-emerald-200 p-2 space-y-1 text-[10px]">
                    <div className="flex justify-between font-bold">
                      <span>{fe.title}</span>
                      <span>{fe.amountToman.toLocaleString('fa-IR')} تومان</span>
                    </div>
                    <div className="text-slate-600">وضعیت: <b>{fe.status}</b> {fe.verification ? `· کد خزانه: ${fe.verification.treasuryRef}` : ''}</div>
                    {(fe.status === 'invoiced' || fe.status === 'awaiting_bank_webhook' || fe.status === 'disputed') && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        <button onClick={() => handleVerifyFee(fe.id)} className="px-2 py-0.5 rounded bg-emerald-700 text-white font-bold">
                          تطابق وب‌هوک شاپرک/خزانه ✓
                        </button>
                        <button onClick={() => handleVerifyFee(fe.id, 'same_actor')} className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 font-bold">
                          تست تقلب (تأیید خودی)
                        </button>
                        <button onClick={() => handleVerifyFee(fe.id, 'wrong_amount')} className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-bold">
                          تست مغایرت مبلغ
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Strictly Isolated Owner-Only Budget & 3-Envelope Tender Panel */}
            <div className="rounded-xl border border-indigo-200 bg-white p-2.5 space-y-2">
              <div className="font-extrabold text-indigo-950 flex items-center gap-1">
                <Lock className="w-4 h-4 text-indigo-700" />
                <span>بودجه، مناقصه ۳ پاکتی و پیمانکار (منحصراً دستگاه متولی)</span>
              </div>
              {!projected.ownerPrivate ? (
                <div className="rounded-lg bg-slate-100 border border-dashed border-slate-300 p-2.5 text-[10px] text-slate-600">
                  🔒 مسدود: شما با نقش «{AGENCY_META[viewerAgency].shortLabel}» در حال مشاهده هستید؛ ردیف اعتباری، پاکت‌های مناقصه و پیمانکار صرفاً برای دستگاه متولی («{AGENCY_META[projected.ownerAgencyId].shortLabel}») قابل مشاهده است.
                </div>
              ) : (
                <div className="space-y-2 text-[10px]">
                  {projected.ownerPrivate.budgetLines.map((bl) => {
                    const avail = bl.approvedToman - bl.committedToman - bl.spentToman;
                    return (
                      <div key={bl.id} className="rounded-lg bg-indigo-50/50 border border-indigo-200 p-2 space-y-1">
                        <div className="font-bold">{bl.code} — {bl.title}</div>
                        <div>موجودی قابل رزرو: <b>{avail.toLocaleString('fa-IR')} تومان</b></div>
                        <button
                          onClick={() => {
                            const r = reserveBudgetLine(bl, 25_000_000);
                            onToast(r.ok ? '۲۵ میلیون تومان به‌صورت اتمی رزرو شد' : r.reason ?? 'خطا', r.ok ? 'ok' : 'warn');
                            bump();
                          }}
                          className="px-2 py-0.5 rounded bg-indigo-700 text-white font-bold"
                        >
                          رزرو اتمی ۲۵ م.ت
                        </button>
                      </div>
                    );
                  })}
                  {projected.ownerPrivate.tenders.map((td) => (
                    <div key={td.id} className="rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1">
                      <div className="font-bold">{td.title} ({td.status})</div>
                      {td.winnerContractorName ? (
                        <div className="text-emerald-800 font-bold">
                          برنده: {td.winnerContractorName} — {td.awardedPriceToman?.toLocaleString('fa-IR')} تومان
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            const r = awardThreeEnvelopeTender(selectedCase, td.id, viewerAgency, 'wf_tender_chair');
                            onToast(r.ok ? `مناقصه به ${r.winner?.contractorName} واگذار شد` : r.reason ?? 'خطا', r.ok ? 'ok' : 'warn');
                            bump();
                          }}
                          className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold"
                        >
                          بازگشایی پاکت ج و واگذاری به حداقل قیمت مجاز فنی
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Per-Agency SLA & Unmerged Financial Summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
              <div className="font-extrabold text-slate-800 text-[10.5px]">پایش SLA و جمع تفکیک‌شده هر دستگاه (بدون ادغام حساب)</div>
              <div className="space-y-1 text-[9.5px]">
                {slaRows.map((r) => (
                  <div key={r.agencyId} className="flex items-center justify-between bg-white rounded border border-slate-200 px-2 py-1">
                    <b>{AGENCY_META[r.agencyId].shortLabel}</b>
                    <span>در انتظار: {r.pendingSteps} · تأیید: {r.approvedSteps} · برگشت: {r.returnedSteps}</span>
                    <span className="tabular-nums text-emerald-800 font-bold">وصولی: {Math.round(r.ownVerifiedToman / 1e6)} م.ت</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
