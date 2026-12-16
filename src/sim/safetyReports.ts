import { TrafficSimEngine } from './engine';
import { latLonToWorld } from './geo';
import { getEdgeCurve, quadPoint } from './geometry';
import { analyzeBlackspots } from './safety';
import {
  CRASH_CAUSE_META,
  type CrashCause,
  type CrashSeverity,
  type Point2D,
  type ShirazNetwork,
} from './types';

export interface BusLaneRemovalComparison {
  edgeId: string;
  segId: string;
  withBusLane: { carSpeedKmh: number; busSpeedKmh: number; congestion: number };
  withoutBusLane: { carSpeedKmh: number; busSpeedKmh: number; congestion: number };
  carDeltaPct: number;
  busDeltaPct: number;
  verdict: string;
}

/**
 * Instant headless A/B What-If experiment answering:
 * "If we remove this exclusive bus-lane segment (e.g. part of Setad-Namazi), does general traffic improve
 *  — and how much does it hurt bus/BRT speed?"
 */
export function compareBusLaneRemoval(
  net: ShirazNetwork,
  edgeId: string,
  segId: string
): BusLaneRemovalComparison | null {
  if (!net.edges[edgeId]?.busLaneSegments?.some((s) => s.id === segId)) return null;

  const runVariant = (exclusive: boolean) => {
    const clone: ShirazNetwork = JSON.parse(JSON.stringify(net));
    const ed = clone.edges[edgeId];
    const seg = ed?.busLaneSegments?.find((s) => s.id === segId);
    if (seg) seg.exclusive = exclusive;
    if (ed && ed.spawnRateForward < 600 && ed.lanesForward > 0) ed.spawnRateForward = 1400;
    const eng = new TrafficSimEngine(clone);
    let carSum = 0, carN = 0, busSum = 0, busN = 0;
    for (let i = 0; i < 400; i++) {
      eng.step(0.15);
      if (i > 120) {
        for (const v of eng.vehicles) {
          if (v.edgeId !== edgeId) continue;
          if (v.type === 'bus') { busSum += v.speed * 3.6; busN++; }
          else { carSum += v.speed * 3.6; carN++; }
        }
      }
    }
    const m = eng.getMetrics();
    return {
      carSpeedKmh: carN > 0 ? carSum / carN : m.avgSpeedKmh,
      busSpeedKmh: busN > 0 ? busSum / busN : m.avgSpeedKmh,
      congestion: m.congestionIndex,
    };
  };

  // Multi-seed (3 passes) average to suppress single-run random variance
  const avgRun = (exclusive: boolean) => {
    const runs = [runVariant(exclusive), runVariant(exclusive), runVariant(exclusive)];
    return {
      carSpeedKmh: +(runs.reduce((s, r) => s + r.carSpeedKmh, 0) / runs.length).toFixed(1),
      busSpeedKmh: +(runs.reduce((s, r) => s + r.busSpeedKmh, 0) / runs.length).toFixed(1),
      congestion: +(runs.reduce((s, r) => s + r.congestion, 0) / runs.length).toFixed(2),
    };
  };

  const withBusLane = avgRun(true);
  const withoutBusLane = avgRun(false);
  const carDeltaPct = Math.round(((withoutBusLane.carSpeedKmh - withBusLane.carSpeedKmh) / Math.max(1, withBusLane.carSpeedKmh)) * 100);
  const busDeltaPct = Math.round(((withoutBusLane.busSpeedKmh - withBusLane.busSpeedKmh) / Math.max(1, withBusLane.busSpeedKmh)) * 100);

  const verdict =
    carDeltaPct >= 10 && busDeltaPct >= -12
      ? `تبدیل موقت این قطعه به لاین عمومی، سرعت سواری را ${carDeltaPct >= 0 ? '+' : ''}${carDeltaPct}٪ بهبود می‌دهد و افت سرعت اتوبوس محدود (${busDeltaPct}٪) است.`
      : busDeltaPct < -15
      ? `حفظ خط ویژه توصیه می‌شود؛ برداشتن آن سرعت اتوبوس را ${busDeltaPct}٪ افت می‌دهد (سواری: ${carDeltaPct >= 0 ? '+' : ''}${carDeltaPct}٪).`
      : `اثر متوازن: سواری ${carDeltaPct >= 0 ? '+' : ''}${carDeltaPct}٪ | اتوبوس ${busDeltaPct >= 0 ? '+' : ''}${busDeltaPct}٪.`;

  return { edgeId, segId, withBusLane, withoutBusLane, carDeltaPct, busDeltaPct, verdict };
}

/** Calculates exact planar polygon area (m²) using the shoelace formula. */
export function computePolygonAreaM2(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.round(Math.abs(sum) * 0.5);
}

/** Audits bike lanes & pedestrian walkways for poor lighting or proximity to pedestrian blackspots. */
export function auditActiveMobility(net: ShirazNetwork): Array<{
  pathId: string;
  name: string;
  issues: string[];
}> {
  const paths = net.activePaths ?? [];
  const pedSpots = (net.blackspots ?? []).filter(
    (b) => !b.resolved && b.causes.includes('pedestrian_violation')
  );
  const findings: Array<{ pathId: string; name: string; issues: string[] }> = [];
  for (const p of paths) {
    if (!p.enabled) continue;
    const issues: string[] = [];
    if (!p.lightingOk) issues.push('نورپردازی شبانه ناکافی — ریسک تصادف در شب بالاست.');
    for (const bs of pedSpots) {
      const near = p.points.some((pt) => Math.hypot(pt.x - bs.x, pt.y - bs.y) <= 95);
      if (near) {
        issues.push(`مجاورت با کانون حادثه‌خیز عابر پیاده (فاصله < ۹۵m) — پیشنهاد نرده و خط عابر برجسته.`);
        break;
      }
    }
    if (issues.length > 0) findings.push({ pathId: p.id, name: p.name, issues });
  }
  return findings;
}

/** Imports police accident CSV (`lat,lon,severity,cause,fatal,injury,pdo,date,note`) snapping to nearest edge. */
export function importBlackspotsCsv(net: ShirazNetwork, text: string): number {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return 0;
  const hdr = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = (names: string[]) => hdr.findIndex((h) => names.includes(h));
  const iLat = idx(['lat', 'latitude']);
  const iLon = idx(['lon', 'lng', 'longitude']);
  const iSev = idx(['severity', 'sev']);
  const iCause = idx(['cause', 'causes']);
  const iFat = idx(['fatal', 'fatalcount']);
  const iInj = idx(['injury', 'injurycount']);
  const iPdo = idx(['pdo', 'pdocount']);
  const iDate = idx(['date']);
  const iNote = idx(['note']);
  if (iLat < 0 || iLon < 0) return 0;

  if (!net.blackspots) net.blackspots = [];
  let added = 0;
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(',').map((v) => v.trim());
    const lat = Number(c[iLat]);
    const lon = Number(c[iLon]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const wp = latLonToWorld(lat, lon);
    // Snap to closest road edge <= 95m
    let bestEdgeId = '';
    let bestStation = 0;
    let bestD = 95;
    for (const e of Object.values(net.edges)) {
      const cv = getEdgeCurve(e, net.nodes);
      if (!cv) continue;
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const p = quadPoint(cv.p0, cv.p1, cv.p2, t);
        const d = Math.hypot(wp.x - p.x, wp.y - p.y);
        if (d < bestD) { bestD = d; bestEdgeId = e.id; bestStation = Math.round(t * cv.length); }
      }
    }
    const rawSev = (iSev >= 0 ? c[iSev] : 'injury').toLowerCase();
    const severity: CrashSeverity = rawSev.includes('fat') ? 'fatal' : rawSev.includes('pdo') ? 'pdo' : 'injury';
    const rawCauses = (iCause >= 0 ? c[iCause] : 'driver_inattention').split('|').map((x) => x.trim());
    const causes = rawCauses.filter((x): x is CrashCause => x in CRASH_CAUSE_META);
    net.blackspots.push({
      id: `bs_csv_${Date.now().toString(36)}_${i}`,
      edgeId: bestEdgeId || Object.keys(net.edges)[0] || '',
      stationM: bestStation,
      x: Math.round(wp.x),
      y: Math.round(wp.y),
      severity,
      causes: causes.length > 0 ? causes : ['driver_inattention'],
      fatalCount: Math.max(0, Number(iFat >= 0 ? c[iFat] : severity === 'fatal' ? 1 : 0) || 0),
      injuryCount: Math.max(0, Number(iInj >= 0 ? c[iInj] : severity === 'injury' ? 1 : 0) || 0),
      pdoCount: Math.max(0, Number(iPdo >= 0 ? c[iPdo] : severity === 'pdo' ? 1 : 0) || 0),
      date: iDate >= 0 ? c[iDate] : undefined,
      note: iNote >= 0 ? c[iNote] : undefined,
      resolved: false,
    });
    added++;
  }
  return added;
}

/** Generates a crisp RTL printable HTML safety engineering report with Benefit-Cost Ratio (BCR) ranking. */
export function buildPrintableSafetyReportHtml(net: ShirazNetwork): string {
  const analysis = analyzeBlackspots(net);
  const rows = analysis.highRiskEdges
    .map((hr) => {
      const estFixCostM = Math.max(120, hr.suggestions.length * 180); // million tomans rough municipal order
      const annualSavingsM = hr.epdo * 95;
      const bcr = (annualSavingsM / estFixCostM).toFixed(2);
      return `<tr>
        <td>${hr.name}</td>
        <td>${hr.epdo}</td>
        <td>${hr.suggestions.join('؛ ')}</td>
        <td>${estFixCostM.toLocaleString('fa-IR')} م‌ت</td>
        <td><strong>${bcr}</strong></td>
      </tr>`;
    })
    .join('');

  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش ایمنی راه - ${net.name}</title>
  <style>body{font-family:Tahoma,sans-serif;padding:24px;color:#111}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px;font-size:12px;text-align:right}th{background:#f1f5f9}.kpi{display:flex;gap:12px;margin:14px 0}.card{padding:10px 16px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;font-weight:bold}</style></head>
  <body>
    <h1>گزارش جامع ایمنی راه و اولویت‌بندی کانون‌های حادثه‌خیز — ${net.name}</h1>
    <div class="kpi">
      <div class="card">فوتی: ${analysis.fatalTotal}</div>
      <div class="card">جرحی: ${analysis.injuryTotal}</div>
      <div class="card">مادی: ${analysis.pdoTotal}</div>
      <div class="card">EPDO کل: ${analysis.epdoScore}</div>
    </div>
    <table><thead><tr><th>معبر</th><th>EPDO</th><th>پیشنهادهای اصلاحی</th><th>برآورد هزینه (م‌ت)</th><th>نسبت سود به هزینه (BCR)</th></tr></thead><tbody>${rows || '<tr><td colspan="5">نقطه حادثه‌خیزی ثبت نشده است.</td></tr>'}</tbody></table>
    <p style="font-size:11px;color:#475569;margin-top:20px">تاریخ تهیه: ${new Date().toLocaleDateString('fa-IR')} — ارقام هزینه و BCR برآورد اولیه مهندسی جهت اولویت‌بندی بودجه شهرداری هستند.</p>
  </body></html>`;
}
