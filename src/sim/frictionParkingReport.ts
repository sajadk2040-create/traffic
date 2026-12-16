import { listAllParkingFacilities } from './smartParking';
import {
  auditUrbanFrictionCity,
  computeEdgeFrictionImpact,
  URBAN_FRICTION_META,
} from './urbanFriction';
import type { ShirazNetwork } from './types';

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates Excel-friendly UTF-8 BOM CSV for Urban Friction cases (vendors, repair shops,
 * parkingless clinics, gated alleys) with computed physics & emergency delay metrics.
 */
export function exportUrbanFrictionCsv(net: ShirazNetwork, hourOfDay = 18): string {
  const header = [
    'شناسه',
    'نوع معارضه',
    'عنوان',
    'معبر',
    'فعال',
    'ساعت شروع',
    'ساعت پایان',
    'عرض اشغال (m)',
    'پیاده‌رو باقی‌مانده (m)',
    'کسری پارکینگ درمانی',
    'وضعیت گیت',
    'ضریب سرعت',
    'ریسک ورود عابر',
    'انسداد آمبولانس',
    'تأخیر آتش‌نشانی (دقیقه)',
    'دستگاه متولی',
    'راهکار اجرایی',
  ];
  const rows: string[] = [header.map(csvCell).join(',')];

  for (const c of Object.values(net.urbanFrictionCases ?? {})) {
    const meta = URBAN_FRICTION_META[c.kind];
    const edgeName = net.edges[c.edgeId]?.name || c.edgeId;
    const imp = computeEdgeFrictionImpact(net, c.edgeId, hourOfDay);
    const deficit = c.kind === 'clinic_parking_spillover'
      ? Math.max(0, (c.parkingDemand ?? 0) - (c.parkingSupply ?? 0))
      : '';
    rows.push(
      [
        c.id,
        meta.shortBadge,
        c.title,
        edgeName,
        c.active ? 'بله' : 'خیر',
        c.peakStartHour,
        c.peakEndHour,
        c.encroachedWidthM,
        c.sidewalkClearM,
        deficit,
        c.gateLegality ?? '',
        imp.speedFactor,
        imp.pedInRoadRiskMult,
        imp.ambulanceBlocked ? 'بله' : 'خیر',
        imp.fireAccessDelayMin,
        meta.agency,
        meta.mitigation,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return '\uFEFF' + rows.join('\n');
}

/**
 * Generates Excel-friendly UTF-8 BOM CSV for unified Smart Parking inventory,
 * occupancy, dynamic tariff, reservation quotas & EV chargers.
 */
export function exportSmartParkingCsv(net: ShirazNetwork, hourOfDay = 18): string {
  const header = [
    'شناسه',
    'نام پارکینگ',
    'منبع',
    'نوع',
    'ظرفیت کل',
    'اشغال فعلی',
    'رزرو آنلاین فعال',
    'جای خالی آزاد',
    'درصد اشغال',
    'نرخ ساعتی (تومان)',
    'نرخ پیک',
    'سقف سهمیه رزرو آنلاین',
    'سهمیه رزرو باقی‌مانده',
    'شارژر EV',
    'جایگاه معلولین',
    'متصل به کلینیک',
  ];
  const rows: string[] = [header.map(csvCell).join(',')];

  for (const f of listAllParkingFacilities(net, hourOfDay)) {
    rows.push(
      [
        f.id,
        f.name,
        f.source,
        f.kind,
        f.totalSpaces,
        f.occupiedSpaces,
        f.reservedSpaces,
        f.availableSpaces,
        `${f.occupancyPct}%`,
        f.effectiveHourlyRateToman,
        f.surgeActive ? 'بله' : 'خیر',
        f.onlineReservationCap,
        f.onlineReservableLeft,
        f.evChargers,
        f.disabledSpots,
        f.linkedClinicTitle ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return '\uFEFF' + rows.join('\n');
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Builds a clean, standalone RTL printable HTML/PDF executive report for the Municipal Traffic Council.
 */
export function buildFrictionAndParkingPrintHtml(
  net: ShirazNetwork,
  hourOfDay = 18,
  emergencyDelaySec = 0,
): string {
  const audit = auditUrbanFrictionCity(net, hourOfDay);
  const parkings = listAllParkingFacilities(net, hourOfDay);
  const totalCap = parkings.reduce((s, f) => s + f.totalSpaces, 0);
  const totalFree = parkings.reduce((s, f) => s + f.availableSpaces, 0);
  const avgOcc = totalCap > 0 ? Math.round(((totalCap - totalFree) / totalCap) * 100) : 0;
  const estHourlyRev = parkings.reduce((s, f) => s + (f.occupiedSpaces + f.reservedSpaces) * f.effectiveHourlyRateToman, 0);
  const dateFa = new Date().toLocaleDateString('fa-IR');

  const recRows = audit.recommendations
    .map(
      (r) =>
        `<tr><td>${escHtml(r.title)}</td><td>${escHtml(r.edgeName)}</td><td>${
          r.priority === 'critical' ? 'بحرانی' : r.priority === 'high' ? 'بالا' : 'متوسط'
        }</td><td>${escHtml(r.agency)}</td><td>${escHtml(r.action)}</td></tr>`,
    )
    .join('');

  const pkRows = parkings
    .map(
      (f) =>
        `<tr><td>${escHtml(f.name)}</td><td>${f.totalSpaces}</td><td>${f.availableSpaces}</td><td>${f.occupancyPct}%</td><td>${f.effectiveHourlyRateToman.toLocaleString('fa-IR')}</td><td>${f.evChargers}</td></tr>`,
    )
    .join('');

  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش اجرایی معارضات شهری و پارکینگ هوشمند</title>
<style>
  body { font-family: Vazirmatn, Tahoma, sans-serif; color: #0f172a; margin: 24px; line-height: 1.6; }
  h1 { font-size: 18px; margin: 0 0 6px; border-bottom: 2px solid #0f766e; padding-bottom: 6px; }
  h2 { font-size: 14px; margin: 18px 0 8px; color: #0f172a; }
  .meta { font-size: 11px; color: #475569; margin-bottom: 14px; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; text-align: center; }
  .kpi b { display: block; font-size: 16px; color: #0f766e; }
  .kpi.warn b { color: #be123c; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
  th { background: #e2e8f0; font-weight: 800; }
  @media print { button { display: none; } }
</style></head><body>
  <button onclick="window.print()" style="margin-bottom:12px;padding:6px 14px;background:#0f766e;color:#fff;border:0;border-radius:6px;cursor:pointer;">چاپ / ذخیره PDF</button>
  <h1>گزارش مدیریتی معارضات حاشیه معبر، دسترسی امدادی و پارکینگ هوشمند</h1>
  <div class="meta">تاریخ تهیه: ${dateFa} · ساعت ارزیابی: ${hourOfDay}:00 · مستأجر: ${escHtml(net.tenantId ?? 'shiraz')}</div>
  <div class="grid">
    <div class="kpi warn">معارضات فعال<b>${audit.activeNowCount} از ${audit.totalCases}</b></div>
    <div class="kpi warn">ریسک انسداد آمبولانس<b>${audit.ambulanceBlockedCount}</b></div>
    <div class="kpi warn">تأخیر شبیه‌سازی‌شده امدادی<b>${emergencyDelaySec.toFixed(1)} ثانیه</b></div>
    <div class="kpi warn">کسری پارکینگ مراکز درمانی<b>${audit.totalClinicParkingDeficit}</b></div>
    <div class="kpi">خطر ورود عابر به خیابان<b>${audit.pedestrianHazardCount}</b></div>
    <div class="kpi">ظرفیت کل پارکینگ‌ها<b>${totalCap}</b></div>
    <div class="kpi">جای خالی آزاد (میانگین اشغال)<b>${totalFree} (${avgOcc}%)</b></div>
    <div class="kpi">پتانسیل درآمد ساعتی پارکینگ<b>${estHourlyRev.toLocaleString('fa-IR')} ت</b></div>
  </div>
  <h2>۱. جدول اولویت ممیزی معارضات و دستگاه‌های متولی</h2>
  <table><thead><tr><th>عنوان</th><th>معبر</th><th>اولویت</th><th>متولی</th><th>راهکار اجرایی</th></tr></thead><tbody>${recRows || '<tr><td colspan="5">معارضه فعالی ثبت نشده است.</td></tr>'}</tbody></table>
  <h2>۲. وضعیت ظرفیت و تعرفه پارکینگ‌های هوشمند</h2>
  <table><thead><tr><th>نام پارکینگ</th><th>ظرفیت کل</th><th>جای خالی</th><th>اشغال</th><th>تعرفه ساعتی (تومان)</th><th>EV</th></tr></thead><tbody>${pkRows || '<tr><td colspan="6">پارکینگی ثبت نشده است.</td></tr>'}</tbody></table>
</body></html>`;
}
