import React, { useMemo, useState } from 'react';
import { XrayCoverageDemo } from './XrayCoverageDemo';
import {
  Building,
  Download,
  FileWarning,
  Gavel,
  Landmark,
  Lock,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { deterministicHex64 } from '../sim/interAgencyWorkflow';
import {
  buildPropertyDossierPrintHtml,
  buildSamplePropertyDossier,
  computeRegionalFeeBreakdown,
  createInstallmentPlan,
  evaluatePropertyClearanceGate,
  evaluateRevenueDashboard,
  exportRevenueDebtCsv,
  formatJalaliDisplay,
  issueArticle100Ruling,
  recordConstructionInspection,
  recordEncroachmentPatrol,
  REGIONAL_ZONING_TARIFFS,
  USAGE_MULTIPLIER,
  verifyDossierAuditChain,
  verifyReceivablePayment,
  type PropertyDossier,
  type RegionalZoneCode,
} from '../sim/propertyViolations';
import { downloadTextFile } from '../sim/safety';
import type { ShirazNetwork } from '../sim/types';

export interface PropertyViolationsTabProps {
  net: ShirazNetwork;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const ZONE_CODES = Object.keys(REGIONAL_ZONING_TARIFFS) as RegionalZoneCode[];

export const PropertyViolationsTab: React.FC<PropertyViolationsTabProps> = ({ net, onToast }) => {
  const edgeIds = useMemo(() => Object.keys(net.edges), [net.edges]);
  const [dossier, setDossier] = useState<PropertyDossier>(() => buildSamplePropertyDossier(edgeIds[0] ?? 'e1'));
  const [usedRefs, setUsedRefs] = useState<Set<string>>(() => new Set());
  const [usedHashes, setUsedHashes] = useState<Set<string>>(() => new Set());
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);

  const clearance = evaluatePropertyClearanceGate(dossier);
  const auditOk = verifyDossierAuditChain(dossier).ok;
  const revDash = evaluateRevenueDashboard([dossier]);
  const previewCalc = computeRegionalFeeBreakdown({
    zoneCode: dossier.regionalZoneCode,
    usageKind: dossier.usageKind,
    feeKind: 'article_100_fine',
    areaM2: 30,
    corridorWidthM: dossier.corridorWidthM,
    repeatCount: 1,
  });

  const handlePatrolEncroachment = () => {
    const seq = dossier.violations.length + 1;
    const res = recordEncroachmentPatrol(dossier, {
      description: `سدمعبر و چیدمان کالای صنفی روی پیاده‌رو (گزارش گشت شماره ${seq})`,
      inspectorActorId: 'patrol_officer_d3',
      inspectorDistrict: dossier.district,
      evidenceHashes: [
        deterministicHex64(`shop_sign_${seq}_${Date.now()}`),
        deterministicHex64(`sidewalk_goods_${seq}_${Date.now()}`),
      ],
      gpsDistanceM: 9,
      smsTrackingCode: `SMS-${10000 + seq}`,
      doorQrPhotoSha256: deterministicHex64(`qr_door_${seq}_${Date.now()}`),
      recipientStatus: seq % 2 === 0 ? 'refused_with_witness' : 'signed',
      witnessActorId: seq % 2 === 0 ? 'patrol_witness_2' : undefined,
      areaM2: 6,
    });
    onToast(
      res.ok
        ? `سدمعبر ثبت شد — پله جدید: ${res.violation?.stage}${res.receivable ? ' + ارجاع جریمه به واحد درآمد' : ''}`
        : res.reason ?? 'خطا',
      res.ok ? 'ok' : 'warn',
    );
    bump();
  };

  const handleConstructionInspection = () => {
    const seq = dossier.violations.length + 1;
    const res = recordConstructionInspection(dossier, {
      description: 'بازدید سرزده: احداث طبقه اضافه بدون پروانه شهرسازی',
      extraAreaM2: 45,
      floorLevel: dossier.permittedFloors + 1,
      phase: 'structure',
      inspectorActorId: 'viol_ins_d1_blind',
      inspectorDistrict: 1,
      evidenceHashes: [
        deterministicHex64(`con_a_${seq}_${Date.now()}`),
        deterministicHex64(`con_b_${seq}_${Date.now()}`),
      ],
      gpsDistanceM: 11,
      smsTrackingCode: `STP-${20000 + seq}`,
      doorQrPhotoSha256: deterministicHex64(`stp_qr_${seq}_${Date.now()}`),
      continuedAfterStopWork: true,
    });
    onToast(
      res.ok
        ? `تخلف ساختمانی ثبت شد: ${res.violation?.stage}${res.article100 ? ' ← ارجاع به کمیسیون ماده ۱۰۰' : ''}`
        : res.reason ?? 'خطا',
      res.ok ? 'ok' : 'warn',
    );
    bump();
  };

  const handleRuleArticle100 = (caseId: string) => {
    const res = issueArticle100Ruling(
      dossier,
      caseId,
      'fine',
      ['judge_member_1', 'interior_member_2', 'council_member_3'],
      'a100_clerk_1',
    );
    onToast(
      res.ok
        ? `رأی جریمه بر اساس فی منطقه‌بندی ${dossier.regionalZoneCode} صادر و به واحد درآمد ارجاع شد`
        : res.reason ?? 'خطا',
      res.ok ? 'ok' : 'warn',
    );
    bump();
  };

  const handleCollect = (receivableId: string, full: boolean) => {
    const r = dossier.receivables.find((x) => x.id === receivableId);
    if (!r) return;
    const rem = Math.max(0, r.principalToman + r.penaltyToman - r.paidToman);
    const payAmt = full ? rem : Math.max(1, Math.round(rem * 0.4));
    const refs = new Set(usedRefs);
    const hashes = new Set(usedHashes);
    const refCode = `REV-${Date.now().toString(36).toUpperCase()}`;
    const res = verifyReceivablePayment(
      dossier,
      receivableId,
      {
        amountToman: payAmt,
        treasuryRef: refCode,
        receiptSha256: deterministicHex64(`${refCode}|${payAmt}`),
        bankWebhookStatus: 'matched',
        verifiedByActorId: 'treasury_webhook_sys',
      },
      refs,
      hashes,
    );
    if (res.ok) {
      setUsedRefs(refs);
      setUsedHashes(hashes);
      onToast(`مبلغ ${payAmt.toLocaleString('fa-IR')} تومان با تطابق خزانه وصول شد`);
    } else {
      onToast(res.reason ?? 'خطا', 'warn');
    }
    bump();
  };

  const handleInstallment = (receivableId: string) => {
    const r = dossier.receivables.find((x) => x.id === receivableId);
    if (!r) return;
    const due = r.principalToman + r.penaltyToman - r.paidToman;
    const res = createInstallmentPlan(
      dossier,
      receivableId,
      6,
      Math.round(due * 0.3),
      { jy: 1405, jm: 10, jd: 1 },
      'revenue_officer_2',
    );
    onToast(res.ok ? 'تقسیط ۶ ماهه شمسی ثبت شد' : res.reason ?? 'خطا', res.ok ? 'ok' : 'warn');
    bump();
  };

  const handlePrint = () => {
    const html = buildPropertyDossierPrintHtml(dossier, true);
    const win = window.open('', '_blank', 'noopener,noreferrer');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      downloadTextFile(`dossier-${dossier.renovationCode}.html`, html, 'text/html;charset=utf-8');
    }
  };

  return (
    <div className="space-y-3 text-[11px]">
      <XrayCoverageDemo />
      {/* Dossier Header & Clearance Gate */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Building className="w-4 h-4 text-sky-700" />
              <span>پرونده جامع ملکی — کد نوسازی: <span className="tabular-nums">{dossier.renovationCode}</span> | پلاک ثبتی: <span className="tabular-nums">{dossier.cadastralPlate}</span></span>
            </div>
            <div className="text-[10px] text-slate-600">
              کاربری: <b>{USAGE_MULTIPLIER[dossier.usageKind].label}</b> · طبقات مجاز: <b>{dossier.permittedFloors}</b> · عقب‌نشینی املاک: <b>{dossier.hasSetbackRequirementM}m</b> · زنجیره ممیزی SHA-256: <b className={auditOk ? 'text-emerald-700' : 'text-rose-700'}>{auditOk ? 'سالم ✓' : 'مخدوش'}</b>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={dossier.regionalZoneCode}
              onChange={(e) => {
                setDossier({ ...dossier, regionalZoneCode: e.target.value as RegionalZoneCode });
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold"
            >
              {ZONE_CODES.map((zc) => (
                <option key={zc} value={zc}>{REGIONAL_ZONING_TARIFFS[zc].label}</option>
              ))}
            </select>
            <button onClick={handlePrint} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-300 font-bold text-[10px]">
              <Printer className="w-3.5 h-3.5" /> گزارش پرونده
            </button>
            <button
              onClick={() => downloadTextFile(`revenue-${dossier.renovationCode}.csv`, exportRevenueDebtCsv([dossier]), 'text/csv;charset=utf-8')}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-300 font-bold text-[10px]"
            >
              <Download className="w-3.5 h-3.5" /> CSV درآمد
            </button>
          </div>
        </div>

        {/* Clearance Gate Banner */}
        <div className={`rounded-lg border p-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${clearance.cleared ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'}`}>
          <div className="font-extrabold flex items-center gap-1">
            {clearance.cleared ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>
              {clearance.cleared
                ? 'وضعیت استعلام شهرسازی، املاک و مفاصاحساب: مجاز به صدور عدم خلاف / پایان‌کار / انتقال سند'
                : `مفاصاحساب و نقل‌وانتقال املاک مسدود است (${clearance.blockers.length} مانع فعال)`}
            </span>
          </div>
          <div className="text-[9.5px]">نمونه فی منطقه‌بندی (۳۰m² ماده ۱۰۰): <b>{previewCalc.principalToman.toLocaleString('fa-IR')} تومان</b></div>
        </div>
      </div>

      {/* Action Buttons: Encroachment Patrol + Surprise Construction Inspection */}
      <div className="flex flex-wrap gap-2">
        <button onClick={handlePatrolEncroachment} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold">
          <FileWarning className="w-3.5 h-3.5" /> ثبت گشت سدمعبر برخط (ضدحاشا + نردبان تکرار)
        </button>
        <button onClick={handleConstructionInspection} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold">
          <Gavel className="w-3.5 h-3.5" /> بازدید سرزده تخلف ساختمانی (توقف کار / ماده ۱۰۰)
        </button>
      </div>

      {/* Revenue & Debt Collection KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[10px]">
        <div className="rounded-xl bg-white border border-slate-200 p-2">
          <div className="text-slate-500">ارجاع‌شده ({revDash.referredCount})</div>
          <div className="font-extrabold text-amber-700">{Math.round(revDash.referredToman / 1e6).toLocaleString('fa-IR')} م.ت</div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-2">
          <div className="text-slate-500">فیش‌شده / تقسیط</div>
          <div className="font-extrabold text-sky-700">{Math.round((revDash.invoicedToman + revDash.installmentToman) / 1e6).toLocaleString('fa-IR')} م.ت</div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-2">
          <div className="text-slate-500">وصول‌شده تأییدخزانه</div>
          <div className="font-extrabold text-emerald-700">{Math.round(revDash.collectedToman / 1e6).toLocaleString('fa-IR')} م.ت</div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-2">
          <div className="text-slate-500">نرخ وصول مطالبات</div>
          <div className="font-extrabold text-slate-900">{revDash.collectionRatePct}%</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Left: Violations + Article 100 Commission */}
        <div className="space-y-2">
          <div className="font-extrabold text-slate-800">سوابق سدمعبر و تخلفات ساختمانی ({dossier.violations.length})</div>
          {dossier.violations.length === 0 ? (
            <div className="rounded-lg bg-slate-50 border border-dashed border-slate-300 p-3 text-[10px] text-slate-500">هنوز تخلفی روی این پلاک ثبت نشده است.</div>
          ) : (
            dossier.violations.map((v) => (
              <div key={v.id} className="rounded-lg bg-white border border-slate-200 p-2 text-[10px] space-y-0.5">
                <div className="flex justify-between font-bold">
                  <span>{v.category === 'sidewalk_encroachment' ? '🛍️ سدمعبر' : '🏗️ ساخت‌وساز غیرمجاز'} — <b>{v.stage}</b></span>
                  <span className="text-slate-500">{v.noticeProof.qrNoticeCode}</span>
                </div>
                <div className="text-slate-600">{v.description}</div>
                <div className="text-[9.5px] text-slate-500">GPS: {v.gpsDistanceM}m · عکس‌های SHA-256: {v.evidenceHashes.length} عدد · وضعیت ابلاغ: {v.noticeProof.recipientStatus}</div>
              </div>
            ))
          )}

          {dossier.article100Cases.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="font-extrabold text-indigo-950">پرونده‌های کمیسیون ماده ۱۰۰ ({dossier.article100Cases.length})</div>
              {dossier.article100Cases.map((c) => (
                <div key={c.id} className="rounded-lg bg-indigo-50/50 border border-indigo-200 p-2 text-[10px] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">{c.id} — {c.status} {c.rulingKind ? `(${c.rulingKind})` : ''}</div>
                    {c.fineAmountToman && <div>جریمه: <b>{c.fineAmountToman.toLocaleString('fa-IR')} تومان</b></div>}
                  </div>
                  {c.status === 'referred' && (
                    <button onClick={() => handleRuleArticle100(c.id)} className="px-2 py-1 rounded bg-indigo-700 text-white font-bold shrink-0">
                      صدور رأی ۳امضایی (فی منطقه‌ای)
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Revenue & Debt Collection Unit */}
        <div className="space-y-2">
          <div className="font-extrabold text-emerald-950 flex items-center gap-1">
            <Landmark className="w-4 h-4 text-emerald-700" />
            <span>دفترکل واحد درآمد و وصول مطالبات ({dossier.receivables.length})</span>
          </div>
          {dossier.receivables.length === 0 ? (
            <div className="rounded-lg bg-slate-50 border border-dashed border-slate-300 p-3 text-[10px] text-slate-500">مطالبه فعالی به واحد درآمد ارجاع نشده است.</div>
          ) : (
            dossier.receivables.map((r) => (
              <div key={r.id} className="rounded-lg bg-white border border-emerald-200 p-2 text-[10px] space-y-1">
                <div className="flex justify-between font-bold">
                  <span>{r.title}</span>
                  <span className="text-emerald-800">{r.principalToman.toLocaleString('fa-IR')} تومان</span>
                </div>
                <div className="text-[9.5px] text-slate-500">{r.calculation.formulaText}</div>
                <div className="text-slate-700">وضعیت: <b>{r.status}</b> · وصول‌شده: <b>{r.paidToman.toLocaleString('fa-IR')} تومان</b></div>
                {r.installments.length > 0 && (
                  <div className="text-[9px] text-indigo-800">تقسیط فعال: {r.installments.length} قسط (سررسید اول: {formatJalaliDisplay(r.installments[0].dueJalali)})</div>
                )}
                {r.status !== 'treasury_verified' && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    <button onClick={() => handleCollect(r.id, true)} className="px-2 py-0.5 rounded bg-emerald-700 text-white font-bold">وصول کامل (وب‌هوک خزانه)</button>
                    <button onClick={() => handleCollect(r.id, false)} className="px-2 py-0.5 rounded bg-sky-600 text-white font-bold">وصول ۴۰٪</button>
                    <button onClick={() => handleInstallment(r.id)} className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 font-bold">تقسیط ۶ماهه</button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
