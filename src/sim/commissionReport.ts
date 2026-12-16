import { computeWeightedCrashSummary, CRASH_SOURCE_META } from './crashRegistry';
import { computeEmergencyResponseCard } from './hazardMatrix';
import { CITY_PACKS, ORG_ROLES, getActiveOrgRole } from './orgRbac';
import { getActiveTenantId, reconcilePaidPayments } from './permitPayments';
import { CHANGE_CARD_STATUS_META } from './changeProposals';
import type { ShirazNetwork } from './types';

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates an official, signature-ready Persian RTL printable HTML dossier (Print -> Save as PDF)
 * uniting CityPack status, A/B Change Cards + BOQ cost, TIS Before/After, Crashes, Hazards & Permit Revenue.
 */
export function buildCommissionDossierHtml(net: ShirazNetwork): string {
  const packId = net.activeCityPackId ?? 'shiraz';
  const pack = CITY_PACKS.find((p) => p.id === packId);
  const role = ORG_ROLES[getActiveOrgRole(net)];
  const tenantId = getActiveTenantId(net);
  const nowStr = new Date().toLocaleDateString('fa-IR');

  const crashSum = computeWeightedCrashSummary(net.blackspots ?? []);
  const em = computeEmergencyResponseCard(net);
  const pay = reconcilePaidPayments(net);
  const cards = net.changeCards ?? [];
  const studies = net.tisStudies ?? [];

  const cardRows = cards.length
    ? cards
        .map(
          (c) => `<tr>
            <td>${escHtml(c.title)}</td>
            <td>${escHtml(CHANGE_CARD_STATUS_META[c.status].label)}</td>
            <td>${c.estimatedCostMillionToman.toLocaleString('fa-IR')}</td>
            <td>${c.kpiDelta.delayPct > 0 ? '+' : ''}${c.kpiDelta.delayPct}%</td>
            <td>${c.kpiDelta.speedDeltaKmh > 0 ? '+' : ''}${c.kpiDelta.speedDeltaKmh} km/h</td>
            <td>+${c.kpiDelta.safetyScoreDelta}</td>
          </tr>`,
        )
        .join('')
    : '<tr><td colspan="6" style="color:#64748b">کارت تغییری ثبت نشده است.</td></tr>';

  const tisRows = studies.length
    ? studies
        .map((st) => {
          const worst = st.edgeImpacts.slice().sort((a, b) => b.vcAfter - a.vcAfter)[0];
          const spillover = st.edgeImpacts.some((x) => x.isAlleySpilloverRisk) ? 'دارد' : 'ندارد';
          return `<tr>
            <td>${escHtml(st.title)}</td>
            <td>${st.totalPeakVehHr}</td>
            <td>${st.parkingSpacesRequired}</td>
            <td>${worst ? `${worst.losBefore} ← ${worst.losAfter}` : '—'}</td>
            <td>${spillover}</td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="5" style="color:#64748b">مطالعه TIS ثبت نشده است.</td></tr>';

  const recentCrashRows = (net.blackspots ?? []).slice(0, 8)
    .map(
      (r) => `<tr>
        <td>${escHtml(net.edges[r.edgeId]?.name || r.edgeId)}</td>
        <td>${escHtml(CRASH_SOURCE_META[r.source ?? 'police_official'].label)}</td>
        <td>${r.severity === 'fatal' ? 'فوتی' : r.severity === 'injury' ? 'جرحی' : 'مادی'}</td>
        <td>${r.estimatedDamageMillionToman ?? 0}</td>
        <td>${escHtml(r.caseCode ?? '—')}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>پرونده کمیسیون حمل‌ونقل و ترافیک — ${escHtml(pack?.cityName ?? packId)}</title>
<style>
  body { font-family: Vazirmatn, Tahoma, Arial, sans-serif; color: #0f172a; margin: 24px; line-height: 1.55; }
  header { border-bottom: 3px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; display:flex; justify-content:space-between; align-items:flex-end; }
  h1 { font-size: 18px; margin: 0; }
  h2 { font-size: 13.5px; margin: 18px 0 8px; padding-right: 8px; border-right: 4px solid #0284c7; }
  .meta { font-size: 11px; color: #475569; }
  .kpis { display:grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
  .kpi { border:1px solid #cbd5e1; border-radius:8px; padding:10px; background:#f8fafc; text-align:center; }
  .kpi b { display:block; font-size:15px; color:#0f172a; }
  .kpi span { font-size:10.5px; color:#475569; }
  table { width:100%; border-collapse:collapse; font-size:11px; margin-top:6px; }
  th, td { border:1px solid #cbd5e1; padding:6px 8px; text-align:center; }
  th { background:#0f172a; color:#fff; }
  .sigs { display:grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 32px; font-size:11px; text-align:center; }
  .sig-box { border-top:1px dashed #64748b; padding-top:8px; min-height:48px; color:#334155; }
  @media print { button.no-print { display:none; } body { margin: 10mm; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>گزارش رسمی کمیسیون حمل‌ونقل و ترافیک — ${escHtml(pack?.cityName ?? packId)}</h1>
      <div class="meta">مستأجر/پکیج: <b>${escHtml(tenantId)}</b> (${escHtml(net.cityPackStatus ?? 'baseline')}) · تهیه‌کننده: <b>${escHtml(role.label)}</b></div>
    </div>
    <div class="meta">تاریخ گزارش: <b>${nowStr}</b></div>
  </header>

  <button class="no-print" onclick="window.print()" style="margin-bottom:12px;padding:6px 14px;border-radius:6px;background:#0f172a;color:#fff;border:none;cursor:pointer;font-family:inherit">چاپ / ذخیره به PDF</button>

  <div class="kpis">
    <div class="kpi"><b>${Object.keys(net.edges).length}</b><span>تعداد معابر شبکه</span></div>
    <div class="kpi"><b>${Object.keys(net.transitRoutes ?? {}).length}</b><span>خطوط حمل‌ونقل همگانی</span></div>
    <div class="kpi"><b>${crashSum.weightedEpdo}</b><span>شاخص EPDO وزنی تصادفات</span></div>
    <div class="kpi"><b>${pay.totalReconciledToman.toLocaleString('fa-IR')}</b><span>درآمد تسویه‌شده مجوز (تومان)</span></div>
  </div>

  <h2>۱. خلاصه وضعیت بحران و انسداد زیرگذرها</h2>
  <p class="meta">معابر/زیرگذرهای مسدود: <b>${em.blockedEdges.length}</b> · خطوط اتوبوس/مترو متأثر: <b>${em.affectedTransitRoutes.length}</b> · تأخیر اضافی تخمینی: <b>+${em.estimatedExtraDelayMin} دقیقه</b> · ریسک امداد: <b>${em.ambulanceRiskLevel}</b></p>

  <h2>۲. پیشنهادهای اصلاح معابر (کارت‌های تغییر A/B و متره)</h2>
  <table>
    <thead><tr><th>عنوان طرح</th><th>وضعیت</th><th>برآورد (میلیون تومان)</th><th>تغییر تأخیر</th><th>تغییر سرعت</th><th>امتیاز ایمنی</th></tr></thead>
    <tbody>${cardRows}</tbody>
  </table>

  <h2>۳. ارزیابی کاربری‌های ترافیک‌زا (TIS قبل/بعد)</h2>
  <table>
    <thead><tr><th>نام کاربری / پروژه</th><th>سفر پیک (veh/h)</th><th>پارکینگ لازم</th><th>بدترین LOS</th><th>سرریز به کوچه</th></tr></thead>
    <tbody>${tisRows}</tbody>
  </table>

  <h2>۴. پایش تصادفات (رسمی راهور + بدون کروکی/مسیریاب)</h2>
  <p class="meta">رسمی با کروکی: <b>${crashSum.officialCount}</b> · کارشناسی: <b>${crashSum.expertCount}</b> · بدون کروکی/مسیریاب: <b>${crashSum.nonCroquisCount}</b> · فوتی/جرحی/مادی: <b>${crashSum.fatalSum}/${crashSum.injurySum}/${crashSum.pdoSum}</b> · خسارت برآوردی: <b>${crashSum.totalDamageMillionToman} میلیون تومان</b></p>
  <table>
    <thead><tr><th>معبر</th><th>منبع ثبت</th><th>شدت</th><th>خسارت (م‌ت)</th><th>کد کروکی</th></tr></thead>
    <tbody>${recentCrashRows || '<tr><td colspan="5" style="color:#64748b">تصادفی ثبت نشده است.</td></tr>'}</tbody>
  </table>

  <div class="sigs">
    <div class="sig-box">معاونت حمل‌ونقل و ترافیک</div>
    <div class="sig-box">مدیرکل ایمنی و ترافیک / مطالعات</div>
    <div class="sig-box">نماینده پلیس راهور و سازمان‌های سه‌گانه</div>
  </div>
</body>
</html>`;
}
