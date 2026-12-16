/**
 * Phase BO: Weekly Urban Friction & Smart Parking Hotspot Digest.
 * Uses real ShirazNetwork record maps + computeEdgeFrictionImpact physics + listAllParkingFacilities
 * to rank chronic bottlenecks and saturated parking zones for traffic council review.
 */

import { listAllParkingFacilities } from './smartParking';
import type { ShirazNetwork } from './types';
import {
  computeEdgeFrictionImpact,
  URBAN_FRICTION_META,
  type UrbanFrictionCase,
} from './urbanFriction';

export interface HotspotCorridorItem {
  rank: number;
  edgeId: string;
  streetName: string;
  score: number;
  activeCaseCount: number;
  emergencyBlocked: boolean;
  fireDelayMin: number;
  dominantKind: string;
  agency: string;
  recommendation: string;
}

export interface SaturatedParkingItem {
  lotId: string;
  name: string;
  occupancyPct: number;
  capacity: number;
  availableNow: number;
}

export interface WeeklyHotspotDigest {
  generatedAtIso: string;
  cityLabel: string;
  referenceHour: number;
  totalActiveCases: number;
  totalEmergencyDelaySec: number;
  categoryBreakdown: Array<{ kind: string; label: string; count: number; sharePct: number }>;
  peakHours: Array<{ hour: number; activeCases: number }>;
  topCorridors: HotspotCorridorItem[];
  saturatedLots: SaturatedParkingItem[];
}

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isCaseActiveAtHour(c: UrbanFrictionCase, hour: number): boolean {
  if (!c.active) return false;
  if (c.peakStartHour <= c.peakEndHour) {
    return hour >= c.peakStartHour && hour <= c.peakEndHour;
  }
  return hour >= c.peakStartHour || hour <= c.peakEndHour;
}

export function buildWeeklyHotspotDigest(
  net: ShirazNetwork,
  referenceHour = 18,
  emergencyDelaySec = 0,
): WeeklyHotspotDigest {
  const cases = Object.values(net.urbanFrictionCases ?? {}).filter((c) => c.active);

  const catCounts = new Map<string, number>();
  for (const c of cases) catCounts.set(c.kind, (catCounts.get(c.kind) ?? 0) + 1);
  const categoryBreakdown = Array.from(catCounts.entries())
    .map(([kind, count]) => ({
      kind,
      label: URBAN_FRICTION_META[kind as keyof typeof URBAN_FRICTION_META]?.label ?? kind,
      count,
      sharePct: cases.length > 0 ? Math.round((count / cases.length) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const peakHours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    activeCases: cases.filter((c) => isCaseActiveAtHour(c, hour)).length,
  }))
    .filter((h) => h.activeCases > 0)
    .sort((a, b) => b.activeCases - a.activeCases || a.hour - b.hour)
    .slice(0, 5);

  const byEdge = new Map<string, UrbanFrictionCase[]>();
  for (const c of cases) {
    const list = byEdge.get(c.edgeId) ?? [];
    list.push(c);
    byEdge.set(c.edgeId, list);
  }

  const topCorridors: HotspotCorridorItem[] = Array.from(byEdge.entries())
    .map(([edgeId, list]) => {
      const impact = computeEdgeFrictionImpact(net, edgeId, referenceHour);
      const kindCounts = new Map<string, number>();
      let durationSum = 0;
      for (const c of list) {
        kindCounts.set(c.kind, (kindCounts.get(c.kind) ?? 0) + 1);
        const span =
          c.peakEndHour >= c.peakStartHour
            ? Math.max(1, c.peakEndHour - c.peakStartHour)
            : Math.max(1, 24 - c.peakStartHour + c.peakEndHour);
        durationSum += span;
      }
      const dominantKindKey = (Array.from(kindCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        list[0].kind) as keyof typeof URBAN_FRICTION_META;
      const meta = URBAN_FRICTION_META[dominantKindKey];
      const baseSeverity =
        (1 - impact.speedFactor) * 12 +
        Math.max(0, impact.pedInRoadRiskMult - 1) * 5 +
        impact.fireAccessDelayMin * 2.5 +
        (impact.ambulanceBlocked ? 10 : 0);
      const score = Math.round((baseSeverity + list.length * 2 + durationSum * 0.2) * 10) / 10;

      const recommendation = impact.ambulanceBlocked
        ? 'اولویت فوری: آزادسازی مسیر عبور امدادی، حذف موانع ثابت و تشدید نظارت ترافیکی'
        : meta?.mitigation ?? 'پایش هفتگی معبر و تنظیم ظرفیت پارکینگ مجاور';

      return {
        rank: 0,
        edgeId,
        streetName: net.edges[edgeId]?.name || edgeId,
        score,
        activeCaseCount: list.length,
        emergencyBlocked: impact.ambulanceBlocked,
        fireDelayMin: Math.round(impact.fireAccessDelayMin * 10) / 10,
        dominantKind: meta?.label ?? dominantKindKey,
        agency: meta?.agency ?? 'شهرداری منطقه',
        recommendation,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const facilities = listAllParkingFacilities(net, referenceHour);
  const saturatedLots: SaturatedParkingItem[] = facilities
    .filter((f) => f.occupancyPct >= 85)
    .map((f) => ({
      lotId: f.id,
      name: f.name,
      occupancyPct: f.occupancyPct,
      capacity: f.totalSpaces,
      availableNow: f.availableSpaces,
    }))
    .sort((a, b) => b.occupancyPct - a.occupancyPct);

  return {
    generatedAtIso: new Date().toISOString(),
    cityLabel: net.tenantId ? net.tenantId.replace(/^tenant_/, '') : 'shiraz',
    referenceHour,
    totalActiveCases: cases.length,
    totalEmergencyDelaySec: Math.round(emergencyDelaySec),
    categoryBreakdown,
    peakHours,
    topCorridors,
    saturatedLots,
  };
}

export function buildHotspotDigestPrintHtml(digest: WeeklyHotspotDigest): string {
  const corridorRows = digest.topCorridors.length
    ? digest.topCorridors
        .map(
          (c) => `<tr>
            <td>${c.rank}</td>
            <td><strong>${escHtml(c.streetName)}</strong></td>
            <td>${escHtml(c.dominantKind)}</td>
            <td>${c.activeCaseCount}</td>
            <td>${c.score}</td>
            <td>${c.emergencyBlocked ? `⚠️ انسداد آمبولانس (${c.fireDelayMin} د)` : 'عادی'}</td>
            <td>${escHtml(c.agency)}</td>
            <td>${escHtml(c.recommendation)}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="8" style="text-align:center;color:#64748b">هیچ نقطه داغ فعالی ثبت نشده است.</td></tr>`;

  const lotRows = digest.saturatedLots.length
    ? digest.saturatedLots
        .map(
          (l) => `<tr>
            <td>${escHtml(l.name)}</td>
            <td>${l.occupancyPct}٪</td>
            <td>${l.availableNow} از ${l.capacity}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="3" style="text-align:center;color:#64748b">هیچ پارکینگی در آستانه اشباع (۸۵٪+) نیست.</td></tr>`;

  const peakSummary =
    digest.peakHours.map((p) => `ساعت ${p.hour}:۰۰ (${p.activeCases} مورد)`).join(' · ') || 'ثبت نشده';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>گزارش هفتگی نقاط داغ — ${escHtml(digest.cityLabel)}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; margin: 24px; color: #0f172a; line-height: 1.6; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  .meta { font-size: 12px; color: #475569; margin-bottom: 16px; }
  .kpis { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; min-width: 140px; }
  .kpi .lbl { font-size: 11px; color: #64748b; }
  .kpi .val { font-size: 18px; font-weight: 800; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 20px; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: right; vertical-align: top; }
  th { background: #f1f5f9; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <button class="no-print" onclick="window.print()" style="margin-bottom:12px;padding:6px 12px;cursor:pointer">چاپ / ذخیره PDF</button>
  <h1>گزارش هفتگی نقاط داغ معارضات و فشار پارکینگ (${escHtml(digest.cityLabel)})</h1>
  <div class="meta">ساعت مرجع: ${digest.referenceHour}:۰۰ · تاریخ تولید: ${escHtml(digest.generatedAtIso.slice(0, 19).replace('T', ' '))} · ساعات اوج: ${escHtml(peakSummary)}</div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">معارضات فعال</div><div class="val">${digest.totalActiveCases}</div></div>
    <div class="kpi"><div class="lbl">تأخیر امدادی ثبت‌شده</div><div class="val">${digest.totalEmergencyDelaySec} ثانیه</div></div>
    <div class="kpi"><div class="lbl">کریدورهای اولویت‌دار</div><div class="val">${digest.topCorridors.length}</div></div>
    <div class="kpi"><div class="lbl">پارکینگ‌های اشباع (۸۵٪+)</div><div class="val">${digest.saturatedLots.length}</div></div>
  </div>
  <h2>۱. رتبه‌بندی معابر پرتعارض (بر اساس فیزیک ترافیک × مدت × خطر امداد)</h2>
  <table>
    <thead><tr><th>#</th><th>نام معبر</th><th>علت غالب</th><th>تعداد</th><th>امتیاز ریسک</th><th>وضعیت امداد</th><th>دستگاه متولی</th><th>پیشنهاد مهندسی</th></tr></thead>
    <tbody>${corridorRows}</tbody>
  </table>
  <h2>۲. پارکینگ‌های در آستانه اشباع (۸۵٪ یا بیشتر)</h2>
  <table>
    <thead><tr><th>نام پارکینگ</th><th>ضریب اشغال</th><th>جای خالی فعلی</th></tr></thead>
    <tbody>${lotRows}</tbody>
  </table>
</body>
</html>`;
}
