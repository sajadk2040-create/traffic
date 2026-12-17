/**
 * Phase CF: Civil Project Execution & Progress Engine
 * (WBS, Crew/Shift/Machinery Resource Loading, Jalali Gantt + CPM Critical Path,
 * Earned Value Management SPI/CPI, S-Curve SVG & Map-Linked Closure Export).
 */

import {
  formatJalaliDisplay,
  gregorianToJalali,
  jalaliToGregorian,
  type JalaliDate,
  type ScheduledTrafficEvent,
} from './scheduledEvents';

export type WbsPhaseKind =
  | 'mobilization'
  | 'traffic_control'
  | 'excavation'
  | 'utility_duct'
  | 'base_pavement'
  | 'marking_furniture'
  | 'qa_handover';

export const WBS_PHASE_META: Record<WbsPhaseKind, { label: string; color: string }> = {
  mobilization: { label: 'تجهیز کارگاه', color: '#64748b' },
  traffic_control: { label: 'ایمن‌سازی و کنترل ترافیک', color: '#ea580c' },
  excavation: { label: 'خاک‌برداری و کانال زهکشی', color: '#0284c7' },
  utility_duct: { label: 'جابه‌جایی/لوله‌گذاری معارضین', color: '#7c3aed' },
  base_pavement: { label: 'زیراساس و روکش آسفالت', color: '#0f172a' },
  marking_furniture: { label: 'خط‌کشی، تابلو و مبلمان', color: '#0d9488' },
  qa_handover: { label: 'آزمایشگاه، بازرسی و تحویل', color: '#16a34a' },
};

export interface WbsResourcePlan {
  crews: number;
  shiftsPerDay: 1 | 2 | 3;
  workersPerCrew: number;
  dumpTrucks: number;
  excavators: number;
  rollers: number;
  asphaltPavers: number;
}

export interface WbsTask {
  id: string;
  code: string;
  title: string;
  phase: WbsPhaseKind;
  dependsOnIds: string[];
  durationDays: number;
  plannedCostToman: number;
  actualCostToman: number;
  actualProgressPct: number; // 0..100
  resources: WbsResourcePlan;
  linkedEdgeIds: string[];
  createsClosure: boolean;
}

export interface CivilProjectPlan {
  id: string;
  title: string;
  ownerAgencyLabel: string;
  contractorName: string;
  startJalali: JalaliDate;
  tasks: WbsTask[];
}

export interface ScheduledWbsTask extends WbsTask {
  esDay: number;
  efDay: number;
  lsDay: number;
  lfDay: number;
  totalFloatDays: number;
  isCritical: boolean;
  startJalali: JalaliDate;
  endJalali: JalaliDate;
}

export interface CpmScheduleResult {
  tasks: ScheduledWbsTask[];
  totalDurationDays: number;
  endJalali: JalaliDate;
  criticalPathIds: string[];
  peakResources: {
    day: number;
    workers: number;
    dumpTrucks: number;
    excavators: number;
    rollers: number;
    asphaltPavers: number;
  };
  hasCycle: boolean;
}

function addDaysToJalali(base: JalaliDate, offsetDays: number): JalaliDate {
  const g = jalaliToGregorian(base);
  const shifted = new Date(g.getTime() + Math.round(offsetDays) * 86_400_000);
  return gregorianToJalali(shifted);
}

/** Exact Forward + Backward Pass Critical Path Method (CPM) with cycle protection */
export function computeCpmSchedule(project: CivilProjectPlan): CpmScheduleResult {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const t of project.tasks) {
    inDegree.set(t.id, 0);
    children.set(t.id, []);
  }
  for (const t of project.tasks) {
    for (const d of t.dependsOnIds) {
      if (!byId.has(d)) continue;
      inDegree.set(t.id, (inDegree.get(t.id) ?? 0) + 1);
      children.get(d)?.push(t.id);
    }
  }

  // Kahn topological sort
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  const topo: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    for (const ch of children.get(id) ?? []) {
      const next = (inDegree.get(ch) ?? 1) - 1;
      inDegree.set(ch, next);
      if (next === 0) queue.push(ch);
    }
  }
  const hasCycle = topo.length !== project.tasks.length;
  const order = hasCycle ? project.tasks.map((t) => t.id) : topo;

  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of order) {
    const t = byId.get(id)!;
    let start = 0;
    for (const dep of t.dependsOnIds) {
      const df = ef.get(dep);
      if (df !== undefined && df > start) start = df;
    }
    const dur = Math.max(1, Math.round(t.durationDays));
    es.set(id, start);
    ef.set(id, start + dur);
  }

  const totalDurationDays = Math.max(1, ...Array.from(ef.values()));
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const t = byId.get(id)!;
    const dur = Math.max(1, Math.round(t.durationDays));
    let finish = totalDurationDays;
    for (const ch of children.get(id) ?? []) {
      const cs = ls.get(ch);
      if (cs !== undefined && cs < finish) finish = cs;
    }
    lf.set(id, finish);
    ls.set(id, finish - dur);
  }

  const tasks: ScheduledWbsTask[] = project.tasks.map((t) => {
    const esDay = es.get(t.id) ?? 0;
    const efDay = ef.get(t.id) ?? Math.max(1, t.durationDays);
    const lsDay = ls.get(t.id) ?? esDay;
    const lfDay = lf.get(t.id) ?? efDay;
    const totalFloatDays = Math.max(0, lsDay - esDay);
    const isCritical = totalFloatDays === 0;
    return {
      ...t,
      esDay,
      efDay,
      lsDay,
      lfDay,
      totalFloatDays,
      isCritical,
      startJalali: addDaysToJalali(project.startJalali, esDay),
      endJalali: addDaysToJalali(project.startJalali, Math.max(esDay, efDay - 1)),
    };
  });

  // Daily peak resource loading across [0, totalDurationDays)
  const peakResources = { day: 0, workers: 0, dumpTrucks: 0, excavators: 0, rollers: 0, asphaltPavers: 0 };
  for (let d = 0; d < totalDurationDays; d++) {
    let workers = 0;
    let dumpTrucks = 0;
    let excavators = 0;
    let rollers = 0;
    let asphaltPavers = 0;
    for (const t of tasks) {
      if (d >= t.esDay && d < t.efDay) {
        workers += t.resources.crews * t.resources.shiftsPerDay * t.resources.workersPerCrew;
        dumpTrucks += t.resources.dumpTrucks;
        excavators += t.resources.excavators;
        rollers += t.resources.rollers;
        asphaltPavers += t.resources.asphaltPavers;
      }
    }
    if (workers > peakResources.workers) {
      peakResources.day = d + 1;
      peakResources.workers = workers;
    }
    peakResources.dumpTrucks = Math.max(peakResources.dumpTrucks, dumpTrucks);
    peakResources.excavators = Math.max(peakResources.excavators, excavators);
    peakResources.rollers = Math.max(peakResources.rollers, rollers);
    peakResources.asphaltPavers = Math.max(peakResources.asphaltPavers, asphaltPavers);
  }

  return {
    tasks,
    totalDurationDays,
    endJalali: addDaysToJalali(project.startJalali, totalDurationDays - 1),
    criticalPathIds: tasks.filter((t) => t.isCritical).map((t) => t.id),
    peakResources,
    hasCycle,
  };
}

export interface EvmSummary {
  dataDay: number;
  bacToman: number;
  pvToman: number;
  evToman: number;
  acToman: number;
  spi: number;
  cpi: number;
  eacToman: number;
  vacToman: number;
  plannedPct: number;
  actualPct: number;
  health: 'on_track' | 'schedule_delay' | 'cost_overrun' | 'critical_both';
  sCurve: Array<{ day: number; jalaliLabel: string; pvPct: number; evPct: number; acPct: number }>;
}

/** PMI Earned Value Management (PV, EV, AC, SPI, CPI, EAC) + S-Curve series */
export function computeEarnedValueAndSCurve(
  project: CivilProjectPlan,
  schedule: CpmScheduleResult,
  dataDay: number,
): EvmSummary {
  const safeDay = Math.max(0, Math.min(schedule.totalDurationDays, dataDay));
  const bacToman = schedule.tasks.reduce((s, t) => s + Math.max(0, t.plannedCostToman), 0);

  let pvToman = 0;
  let evToman = 0;
  let acToman = 0;
  for (const t of schedule.tasks) {
    const dur = Math.max(1, t.efDay - t.esDay);
    const frac = Math.max(0, Math.min(1, (safeDay - t.esDay) / dur));
    pvToman += t.plannedCostToman * frac;
    evToman += t.plannedCostToman * (Math.max(0, Math.min(100, t.actualProgressPct)) / 100);
    acToman += Math.max(0, t.actualCostToman);
  }
  const spi = pvToman > 0 ? Math.round((evToman / pvToman) * 100) / 100 : 1;
  const cpi = acToman > 0 ? Math.round((evToman / acToman) * 100) / 100 : 1;
  const eacToman = cpi > 0 ? Math.round(bacToman / cpi) : bacToman;
  const vacToman = Math.round(bacToman - eacToman);

  const behind = spi < 0.95;
  const over = cpi < 0.95;
  const health: EvmSummary['health'] =
    behind && over ? 'critical_both' : behind ? 'schedule_delay' : over ? 'cost_overrun' : 'on_track';

  const steps = Math.min(12, Math.max(4, schedule.totalDurationDays));
  const sCurve: EvmSummary['sCurve'] = [];
  for (let i = 0; i <= steps; i++) {
    const d = Math.round((schedule.totalDurationDays * i) / steps);
    let pvD = 0;
    for (const t of schedule.tasks) {
      const dur = Math.max(1, t.efDay - t.esDay);
      pvD += t.plannedCostToman * Math.max(0, Math.min(1, (d - t.esDay) / dur));
    }
    const jDate = addDaysToJalali(project.startJalali, d);
    const evD = d <= safeDay && safeDay > 0 ? evToman * (d / safeDay) : d === 0 ? 0 : NaN;
    const acD = d <= safeDay && safeDay > 0 ? acToman * (d / safeDay) : d === 0 ? 0 : NaN;
    sCurve.push({
      day: d,
      jalaliLabel: `${jDate.jm}/${jDate.jd}`,
      pvPct: bacToman > 0 ? Math.round((pvD / bacToman) * 1000) / 10 : 0,
      evPct: bacToman > 0 && Number.isFinite(evD) ? Math.round((evD / bacToman) * 1000) / 10 : NaN,
      acPct: bacToman > 0 && Number.isFinite(acD) ? Math.round((acD / bacToman) * 1000) / 10 : NaN,
    });
  }

  return {
    dataDay: safeDay,
    bacToman: Math.round(bacToman),
    pvToman: Math.round(pvToman),
    evToman: Math.round(evToman),
    acToman: Math.round(acToman),
    spi,
    cpi,
    eacToman,
    vacToman,
    plannedPct: bacToman > 0 ? Math.round((pvToman / bacToman) * 1000) / 10 : 0,
    actualPct: bacToman > 0 ? Math.round((evToman / bacToman) * 1000) / 10 : 0,
    health,
    sCurve,
  };
}

/** Converts WBS tasks flagged with `createsClosure` into map-ready `ScheduledTrafficEvent` records */
export function buildClosuresFromWbs(schedule: CpmScheduleResult, projectTitle: string): ScheduledTrafficEvent[] {
  return schedule.tasks
    .filter((t) => t.createsClosure && t.linkedEdgeIds.length > 0)
    .map((t) => ({
      id: `wbs_cl_${t.id}`,
      title: `انسداد کارگاه: ${t.title}`,
      archetype: 'static_road_closure',
      edgeIds: t.linkedEdgeIds,
      schedule: {
        mode: 'multi_day_range',
        startJalali: t.startJalali,
        endJalali: t.endJalali,
        startMin: 1320, // Night shift 22:00-06:00 default
        endMin: 360,
        preClearMin: 30,
        teardownMin: 45,
      },
      emergencyCorridorM: 3.5,
      approvalState: 'engineering_ok',
      classification: 'public',
      notes: `تولیدشده از WBS ${t.code} (${projectTitle.slice(0, 28)} · ${t.isCritical ? 'مسیر بحرانی' : 'شناور'})`,
    }));
}

function escSvg(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XSS-safe pure SVG S-Curve chart comparing Planned Value (PV), Earned Value (EV) & Actual Cost (AC) */
export function buildSCurveSvg(evm: EvmSummary, totalDays: number): string {
  const W = 420;
  const H = 200;
  const padL = 38;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxPct = Math.max(100, ...evm.sCurve.map((p) => (Number.isFinite(p.acPct) ? p.acPct : 0)));
  const xOf = (day: number) => padL + (day / Math.max(1, totalDays)) * plotW;
  const yOf = (pct: number) => padT + plotH - (Math.min(maxPct, Math.max(0, pct)) / maxPct) * plotH;

  const lineOf = (picker: (p: EvmSummary['sCurve'][number]) => number) =>
    evm.sCurve
      .filter((p) => Number.isFinite(picker(p)))
      .map((p) => `${xOf(p.day).toFixed(1)},${yOf(picker(p)).toFixed(1)}`)
      .join(' ');

  const pvPts = lineOf((p) => p.pvPct);
  const evPts = lineOf((p) => p.evPct);
  const acPts = lineOf((p) => p.acPct);
  const nowX = xOf(evm.dataDay);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="190" role="img" aria-label="منحنی S پیشرفت پروژه">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff" rx="8" />
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1" />
  <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1" />
  <line x1="${padL}" y1="${yOf(100).toFixed(1)}" x2="${padL + plotW}" y2="${yOf(100).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="4 3" />
  <line x1="${nowX.toFixed(1)}" y1="${padT}" x2="${nowX.toFixed(1)}" y2="${padT + plotH}" stroke="#f59e0b" stroke-dasharray="3 3" stroke-width="1.2" />
  <polyline fill="none" stroke="#0284c7" stroke-width="2.2" points="${pvPts}" />
  ${evPts ? `<polyline fill="none" stroke="#16a34a" stroke-width="2.2" points="${evPts}" />` : ''}
  ${acPts ? `<polyline fill="none" stroke="#dc2626" stroke-width="2" stroke-dasharray="5 3" points="${acPts}" />` : ''}
  <text x="${padL - 5}" y="${yOf(100) + 4}" text-anchor="end" font-size="9" fill="#475569">100%</text>
  <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" font-size="9" fill="#475569">0%</text>
  <text x="${padL}" y="${H - 12}" font-size="9.5" fill="#0284c7" font-weight="700">● برنامه (PV: ${evm.plannedPct}%)</text>
  <text x="${padL + 125}" y="${H - 12}" font-size="9.5" fill="#16a34a" font-weight="700">● واقعی (EV: ${evm.actualPct}%)</text>
  <text x="${padL + 245}" y="${H - 12}" font-size="9.5" fill="#dc2626" font-weight="700">┄ هزینه (AC)</text>
  <text x="${W / 2}" y="14" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">منحنی S پیشرفت تجمعی — SPI: ${evm.spi} | CPI: ${evm.cpi}</text>
</svg>`;
}

export function buildUrbanRoadRehabProject(edgeIds: string[], startJalali: JalaliDate = { jy: 1405, jm: 10, jd: 1 }): CivilProjectPlan {
  const e1 = edgeIds[0] ?? 'e1';
  const e2 = edgeIds[Math.min(1, edgeIds.length - 1)] ?? e1;
  return {
    id: 'proj_rehab_1405',
    title: 'بهسازی روکش، کانال زهکشی و خط‌کشی محور شریانی شیراز',
    ownerAgencyLabel: 'معاونت عمرانی / حمل‌ونقل شهرداری',
    contractorName: 'شرکت راه و عمران فارس',
    startJalali,
    tasks: [
      {
        id: 't1', code: '1.1', title: 'تجهیز کارگاه و نقشه‌برداری اجرایی', phase: 'mobilization',
        dependsOnIds: [], durationDays: 3, plannedCostToman: 45_000_000, actualCostToman: 44_000_000, actualProgressPct: 100,
        resources: { crews: 1, shiftsPerDay: 1, workersPerCrew: 5, dumpTrucks: 1, excavators: 0, rollers: 0, asphaltPavers: 0 },
        linkedEdgeIds: [e1], createsClosure: false,
      },
      {
        id: 't2', code: '1.2', title: 'ایمن‌سازی کارگاه، نیوجرسی و انحراف ترافیک', phase: 'traffic_control',
        dependsOnIds: ['t1'], durationDays: 2, plannedCostToman: 65_000_000, actualCostToman: 68_000_000, actualProgressPct: 100,
        resources: { crews: 2, shiftsPerDay: 1, workersPerCrew: 4, dumpTrucks: 2, excavators: 0, rollers: 0, asphaltPavers: 0 },
        linkedEdgeIds: [e1, e2], createsClosure: true,
      },
      {
        id: 't3', code: '2.1', title: 'برش آسفالت، خاک‌برداری و اجرای کانال زهکشی EN 124', phase: 'excavation',
        dependsOnIds: ['t2'], durationDays: 8, plannedCostToman: 480_000_000, actualCostToman: 310_000_000, actualProgressPct: 60,
        resources: { crews: 2, shiftsPerDay: 2, workersPerCrew: 6, dumpTrucks: 4, excavators: 2, rollers: 1, asphaltPavers: 0 },
        linkedEdgeIds: [e1], createsClosure: true,
      },
      {
        id: 't4', code: '2.2', title: 'حفاظت و جابه‌جایی لوله معارض آب/گاز (موازی)', phase: 'utility_duct',
        dependsOnIds: ['t2'], durationDays: 5, plannedCostToman: 210_000_000, actualCostToman: 165_000_000, actualProgressPct: 80,
        resources: { crews: 1, shiftsPerDay: 1, workersPerCrew: 5, dumpTrucks: 1, excavators: 1, rollers: 0, asphaltPavers: 0 },
        linkedEdgeIds: [e2], createsClosure: true,
      },
      {
        id: 't5', code: '3.1', title: 'زیراساس، تراش و روکش آسفالت بیندر و توپکا', phase: 'base_pavement',
        dependsOnIds: ['t3', 't4'], durationDays: 6, plannedCostToman: 620_000_000, actualCostToman: 0, actualProgressPct: 0,
        resources: { crews: 2, shiftsPerDay: 2, workersPerCrew: 7, dumpTrucks: 6, excavators: 1, rollers: 3, asphaltPavers: 1 },
        linkedEdgeIds: [e1, e2], createsClosure: true,
      },
      {
        id: 't6', code: '4.1', title: 'خط‌کشی ترموپلاست، تابلوها و چشم‌گربه‌ای سولار', phase: 'marking_furniture',
        dependsOnIds: ['t5'], durationDays: 3, plannedCostToman: 140_000_000, actualCostToman: 0, actualProgressPct: 0,
        resources: { crews: 2, shiftsPerDay: 1, workersPerCrew: 4, dumpTrucks: 1, excavators: 0, rollers: 0, asphaltPavers: 0 },
        linkedEdgeIds: [e1, e2], createsClosure: false,
      },
      {
        id: 't7', code: '5.1', title: 'آزمایش تراکم، بازرسی ضدتبانی و تحویل موقت', phase: 'qa_handover',
        dependsOnIds: ['t6'], durationDays: 2, plannedCostToman: 40_000_000, actualCostToman: 0, actualProgressPct: 0,
        resources: { crews: 1, shiftsPerDay: 1, workersPerCrew: 3, dumpTrucks: 0, excavators: 0, rollers: 0, asphaltPavers: 0 },
        linkedEdgeIds: [], createsClosure: false,
      },
    ],
  };
}

export function exportWbsCsv(project: CivilProjectPlan, schedule: CpmScheduleResult): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const hdr = ['کد WBS', 'شرح فعالیت', 'مدت (روز)', 'شروع شمسی', 'پایان شمسی', 'شناوری', 'مسیر بحرانی', 'پیشرفت (%)', 'بودجه برنامه‌ای', 'هزینه واقعی', 'نفرات کل/روز'].map(esc).join(',');
  const rows = schedule.tasks.map((t) => [
    t.code,
    t.title,
    t.durationDays,
    formatJalaliDisplay(t.startJalali),
    formatJalaliDisplay(t.endJalali),
    t.totalFloatDays,
    t.isCritical ? 'بحرانی' : 'عادی',
    t.actualProgressPct,
    t.plannedCostToman,
    t.actualCostToman,
    t.resources.crews * t.resources.shiftsPerDay * t.resources.workersPerCrew,
  ].map(esc).join(','));
  return '\uFEFF' + [hdr, ...rows].join('\n');
}

export function buildCivilReportPrintHtml(project: CivilProjectPlan, schedule: CpmScheduleResult, evm: EvmSummary): string {
  const svg = buildSCurveSvg(evm, schedule.totalDurationDays);
  const rows = schedule.tasks
    .map(
      (t) =>
        `<tr><td>${escSvg(t.code)}</td><td>${escSvg(t.title)}</td><td>${t.durationDays}</td><td>${escSvg(formatJalaliDisplay(t.startJalali))}</td><td>${escSvg(formatJalaliDisplay(t.endJalali))}</td><td>${t.isCritical ? '<b style="color:#b91c1c">بحرانی</b>' : `${t.totalFloatDays} روز`}</td><td>${t.actualProgressPct}%</td><td>${t.plannedCostToman.toLocaleString('fa-IR')}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش پیشرفت عمرانی — ${escSvg(project.title)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:22px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}@media print{.no-print{display:none}}</style></head><body><button class="no-print" onclick="window.print()" style="margin-bottom:8px;padding:6px 12px">چاپ / PDF</button><h2>گزارش WBS، مسیر بحرانی (CPM) و منحنی S پیشرفت عمرانی</h2><p>پروژه: <b>${escSvg(project.title)}</b> | متولی: <b>${escSvg(project.ownerAgencyLabel)}</b> | مدت کل: <b>${schedule.totalDurationDays} روز</b> | SPI: <b>${evm.spi}</b> | CPI: <b>${evm.cpi}</b> | EAC: <b>${evm.eacToman.toLocaleString('fa-IR')} تومان</b></p><div style="max-width:460px;margin:10px auto">${svg}</div><table><thead><tr><th>کد</th><th>فعالیت</th><th>مدت</th><th>شروع شمسی</th><th>پایان شمسی</th><th>شناوری</th><th>پیشرفت</th><th>بودجه (تومان)</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}
