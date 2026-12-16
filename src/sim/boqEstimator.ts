import { getEdgeCurve } from './geometry';
import type { BatchOptimizationResult } from './transitOptimizer';
import { ASPHALT_DISTRESS_META, type RoadEdge, type ShirazNetwork } from './types';

export type BoqItemKind =
  | 'lane_marking_thermo'
  | 'no_stopping_yellow'
  | 'curb_painting'
  | 'reflective_curb'
  | 'cat_eyes'
  | 'plastic_bollard'
  | 'speed_bump_paint'
  | 'ped_guardrail'
  | 'chevron_sign'
  | 'street_light_led'
  | 'street_light_repair'
  | 'asphalt_patch'
  | 'asphalt_resurface'
  | 'drain_cleaning'
  | 'sightline_trimming';

export interface BoqRateSpec {
  kind: BoqItemKind;
  label: string;
  unit: 'متر' | 'عدد' | 'پایه' | 'مترمربع';
  /** Indicative Shiraz municipal unit cost (Toman) incl. base materials */
  materialCostToman: number;
  /** Labor cost per unit (Toman) */
  laborCostToman: number;
  /** Machinery, epoxy, paint sprayer & work-zone traffic control per unit (Toman) */
  equipmentCostToman: number;
  /** Typical crew size working simultaneously */
  crewSize: number;
  /** Daily output per single crew (units / 8-hour shift) */
  dailyOutputPerCrew: number;
}

/**
 * Shiraz municipal indicative unit price & productivity catalog (Toman per meter / unit / pole).
 * Includes materials, labor crew, equipment/traffic-control & editable inflation/crew multipliers.
 */
export const BOQ_UNIT_RATES: Record<BoqItemKind, BoqRateSpec> = {
  lane_marking_thermo: {
    kind: 'lane_marking_thermo',
    label: 'خط‌کشی ترموپلاست معبر',
    unit: 'متر',
    materialCostToman: 95000,
    laborCostToman: 35000,
    equipmentCostToman: 25000,
    crewSize: 4,
    dailyOutputPerCrew: 600,
  },
  no_stopping_yellow: {
    kind: 'no_stopping_yellow',
    label: 'خط‌کشی زرد دوبل ممنوعیت توقف',
    unit: 'متر',
    materialCostToman: 120000,
    laborCostToman: 42000,
    equipmentCostToman: 28000,
    crewSize: 3,
    dailyOutputPerCrew: 450,
  },
  curb_painting: {
    kind: 'curb_painting',
    label: 'رنگ‌آمیزی و شست‌وشوی جدول',
    unit: 'متر',
    materialCostToman: 65000,
    laborCostToman: 48000,
    equipmentCostToman: 17000,
    crewSize: 4,
    dailyOutputPerCrew: 320,
  },
  reflective_curb: {
    kind: 'reflective_curb',
    label: 'شب‌نمای جدول / کانیو',
    unit: 'متر',
    materialCostToman: 85000,
    laborCostToman: 28000,
    equipmentCostToman: 15000,
    crewSize: 2,
    dailyOutputPerCrew: 400,
  },
  cat_eyes: {
    kind: 'cat_eyes',
    label: 'چشم‌گربه‌ای شب‌نما',
    unit: 'عدد',
    materialCostToman: 240000,
    laborCostToman: 85000,
    equipmentCostToman: 45000,
    crewSize: 3,
    dailyOutputPerCrew: 120,
  },
  plastic_bollard: {
    kind: 'plastic_bollard',
    label: 'جداکننده پلاستیکی / بولارد خط ویژه',
    unit: 'عدد',
    materialCostToman: 980000,
    laborCostToman: 210000,
    equipmentCostToman: 140000,
    crewSize: 4,
    dailyOutputPerCrew: 65,
  },
  speed_bump_paint: {
    kind: 'speed_bump_paint',
    label: 'رنگ‌آمیزی سرعت‌گیر آسفالتی',
    unit: 'عدد',
    materialCostToman: 1450000,
    laborCostToman: 550000,
    equipmentCostToman: 320000,
    crewSize: 3,
    dailyOutputPerCrew: 6,
  },
  ped_guardrail: {
    kind: 'ped_guardrail',
    label: 'نرده حائل عابر پیاده',
    unit: 'متر',
    materialCostToman: 2150000,
    laborCostToman: 420000,
    equipmentCostToman: 280000,
    crewSize: 4,
    dailyOutputPerCrew: 45,
  },
  chevron_sign: {
    kind: 'chevron_sign',
    label: 'تابلو جهت‌نمای قوس',
    unit: 'عدد',
    materialCostToman: 1850000,
    laborCostToman: 380000,
    equipmentCostToman: 240000,
    crewSize: 2,
    dailyOutputPerCrew: 14,
  },
  street_light_led: {
    kind: 'street_light_led',
    label: 'نصب پایه چراغ LED (کابل‌کشی و فونداسیون)',
    unit: 'پایه',
    materialCostToman: 22500000,
    laborCostToman: 4800000,
    equipmentCostToman: 3900000,
    crewSize: 5,
    dailyOutputPerCrew: 4,
  },
  street_light_repair: {
    kind: 'street_light_repair',
    label: 'بازسازی/تعویض چراغ خاموش یا کم‌نور',
    unit: 'پایه',
    materialCostToman: 6200000,
    laborCostToman: 1400000,
    equipmentCostToman: 1200000,
    crewSize: 2,
    dailyOutputPerCrew: 10,
  },
  asphalt_patch: {
    kind: 'asphalt_patch',
    label: 'لکه‌گیری و آسفالت‌تراشی چاله/نشست',
    unit: 'مترمربع',
    materialCostToman: 680000,
    laborCostToman: 210000,
    equipmentCostToman: 290000,
    crewSize: 5,
    dailyOutputPerCrew: 85,
  },
  asphalt_resurface: {
    kind: 'asphalt_resurface',
    label: 'روکش کامل آسفالت گرم (فینیشر و غلتک)',
    unit: 'مترمربع',
    materialCostToman: 460000,
    laborCostToman: 95000,
    equipmentCostToman: 185000,
    crewSize: 7,
    dailyOutputPerCrew: 650,
  },
  drain_cleaning: {
    kind: 'drain_cleaning',
    label: 'لایروبی و بازگشایی دریچه کانیو آب‌رو',
    unit: 'عدد',
    materialCostToman: 420000,
    laborCostToman: 650000,
    equipmentCostToman: 580000,
    crewSize: 3,
    dailyOutputPerCrew: 12,
  },
  sightline_trimming: {
    kind: 'sightline_trimming',
    label: 'هرس درخت / رفع مانع دید تابلو و چراغ',
    unit: 'عدد',
    materialCostToman: 180000,
    laborCostToman: 520000,
    equipmentCostToman: 450000,
    crewSize: 3,
    dailyOutputPerCrew: 10,
  },
};

const BOQ_RATES_STORAGE_KEY = "shiraz_boq_rates_v1";

/** Returns effective unit rates merging built-in catalog with user edits saved in localStorage. */
export function getEffectiveBoqRates(): Record<BoqItemKind, BoqRateSpec> {
  const base: Record<BoqItemKind, BoqRateSpec> = { ...BOQ_UNIT_RATES };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(BOQ_RATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<BoqItemKind, Partial<BoqRateSpec>>>;
        (Object.keys(parsed) as BoqItemKind[]).forEach((k) => {
          if (base[k] && parsed[k]) base[k] = { ...base[k], ...parsed[k] };
        });
      }
    }
  } catch { /* ignore storage errors */ }
  return base;
}

export function saveCustomBoqRate(kind: BoqItemKind, patch: Partial<BoqRateSpec>): void {
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(BOQ_RATES_STORAGE_KEY);
    const cur = raw ? (JSON.parse(raw) as Record<string, Partial<BoqRateSpec>>) : {};
    cur[kind] = { ...(cur[kind] ?? {}), ...patch };
    localStorage.setItem(BOQ_RATES_STORAGE_KEY, JSON.stringify(cur));
  } catch { /* ignore storage errors */ }
}

export function resetCustomBoqRates(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(BOQ_RATES_STORAGE_KEY);
  } catch { /* ignore storage errors */ }
}

export interface BoqOptions {
  /** Number of parallel field crews (default 1) */
  crewCount?: number;
  /** Price escalation multiplier (default 1.0) */
  priceMultiplier?: number;
  /** Overhead, traffic-control & contingency % (default 15) */
  contingencyPct?: number;
  /** Include baseline curb painting & lane line marking on every edge if missing */
  includeBaselineMarkings?: boolean;
}

export interface BoqLineItem {
  kind: BoqItemKind;
  label: string;
  unit: 'متر' | 'عدد' | 'پایه' | 'مترمربع';
  quantity: number;
  unitCostToman: number;
  materialToman: number;
  laborToman: number;
  equipmentToman: number;
  subtotalToman: number;
  personDays: number;
  calendarDays: number;
}

export interface BoqSummary {
  items: BoqLineItem[];
  materialTotalToman: number;
  laborTotalToman: number;
  equipmentTotalToman: number;
  contingencyToman: number;
  grandTotalToman: number;
  totalPersonDays: number;
  /** Parallel-crew estimated calendar execution days */
  estimatedCalendarDays: number;
  crewCount: number;
  priceMultiplier: number;
  contingencyPct: number;
}

function buildLine(kind: BoqItemKind, rawQty: number, opts: Required<Pick<BoqOptions, 'crewCount' | 'priceMultiplier'>>): BoqLineItem | null {
  const qty = Math.ceil(rawQty);
  if (qty <= 0) return null;
  const spec = getEffectiveBoqRates()[kind];
  const pm = opts.priceMultiplier;
  const crews = Math.max(1, opts.crewCount);
  const materialToman = Math.round(qty * spec.materialCostToman * pm);
  const laborToman = Math.round(qty * spec.laborCostToman * pm);
  const equipmentToman = Math.round(qty * spec.equipmentCostToman * pm);
  const subtotalToman = materialToman + laborToman + equipmentToman;
  const singleCrewDays = qty / spec.dailyOutputPerCrew;
  const personDays = Number((singleCrewDays * spec.crewSize).toFixed(1));
  const calendarDays = Number((singleCrewDays / crews).toFixed(2));
  return {
    kind,
    label: spec.label,
    unit: spec.unit,
    quantity: qty,
    unitCostToman: Math.round((spec.materialCostToman + spec.laborCostToman + spec.equipmentCostToman) * pm),
    materialToman,
    laborToman,
    equipmentToman,
    subtotalToman,
    personDays,
    calendarDays,
  };
}

function finalizeBoq(items: BoqLineItem[], opts: BoqOptions): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const contingencyPct = Math.max(0, Math.min(40, opts.contingencyPct ?? 15));
  const materialTotalToman = items.reduce((s, i) => s + i.materialToman, 0);
  const laborTotalToman = items.reduce((s, i) => s + i.laborToman, 0);
  const equipmentTotalToman = items.reduce((s, i) => s + i.equipmentToman, 0);
  const base = materialTotalToman + laborTotalToman + equipmentTotalToman;
  const contingencyToman = Math.round((base * contingencyPct) / 100);
  const totalPersonDays = Number(items.reduce((s, i) => s + i.personDays, 0).toFixed(1));
  // Sequential phases share crews smoothly -> sum calendar days rounded up to 0.5 day steps
  const estimatedCalendarDays = Number(Math.max(items.length > 0 ? 0.5 : 0, items.reduce((s, i) => s + i.calendarDays, 0)).toFixed(1));
  return {
    items,
    materialTotalToman,
    laborTotalToman,
    equipmentTotalToman,
    contingencyToman,
    grandTotalToman: base + contingencyToman,
    totalPersonDays,
    estimatedCalendarDays,
    crewCount,
    priceMultiplier,
    contingencyPct,
  };
}

/** Quick single-item calculator (e.g. "500m of plastic bollards" or "1200m of curb paint"). */
export function estimateQuickWorkItem(
  kind: BoqItemKind,
  lengthOrQty: number,
  opts: BoqOptions = {}
): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const line = buildLine(kind, lengthOrQty, { crewCount, priceMultiplier });
  return finalizeBoq(line ? [line] : [], opts);
}

/** Collects raw quantities for one road edge from existing safety features, bus lanes & lighting status. */
function accumulateEdgeQuantities(edge: RoadEdge, lenM: number, map: Map<BoqItemKind, number>, includeBaseline: boolean): void {
  const add = (k: BoqItemKind, q: number) => map.set(k, (map.get(k) ?? 0) + q);
  if (includeBaseline) {
    const lineCount = Math.max(1, (edge.lanesForward + edge.lanesBackward) - 1);
    add('lane_marking_thermo', lenM * lineCount * 0.45);
    add('curb_painting', lenM * 2);
  }
  for (const sf of edge.safetyFeatures ?? []) {
    if (!sf.enabled) continue;
    const span = Math.max(5, Math.abs(sf.endM - sf.startM));
    if (sf.kind === 'no_stopping_curb') add('no_stopping_yellow', span);
    else if (sf.kind === 'reflective_side_curb' || sf.kind === 'reflective_median_curb') add('reflective_curb', span);
    else if (sf.kind === 'cat_eyes') add('cat_eyes', Math.max(2, Math.ceil(span / 6)));
    else if (sf.kind === 'ped_guardrail') add('ped_guardrail', span);
    else if (sf.kind === 'colored_bump_paint') add('speed_bump_paint', Math.max(1, Math.round(span / 8)));
    else if (sf.kind === 'chevron_curve') add('chevron_sign', Math.max(2, Math.round(span / 18)));
  }
  for (const bl of edge.busLaneSegments ?? []) {
    if (!bl.hasPlasticSeparator) continue;
    const span = Math.max(10, Math.abs(bl.endM - bl.startM));
    // Bollards spaced every 2.5m along the separated bus lane
    add('plastic_bollard', Math.ceil(span / 2.5));
  }
  const spacing = Math.max(15, edge.lightingPoleSpacingM ?? (edge.roadClass === 'arterial' || edge.roadClass === 'expressway' ? 30 : 40));
  const poleCount = Math.max(1, Math.ceil(lenM / spacing));
  if (edge.lightingStatus === 'missing') add('street_light_led', poleCount);
  else if (edge.lightingStatus === 'out' || edge.lightingStatus === 'dim') add('street_light_repair', Math.max(1, Math.ceil(poleCount * (edge.lightingStatus === 'out' ? 0.8 : 0.45))));
  for (const d of edge.asphaltDistresses ?? []) {
    if (d.repaired) continue;
    const meta = ASPHALT_DISTRESS_META[d.type];
    add(meta.repairKind === "patch" ? "asphalt_patch" : "asphalt_resurface", Math.max(1, d.areaM2));
  }
  for (const inf of edge.infraDefects ?? []) {
    if (inf.resolved) continue;
    add(inf.kind === "clogged_grate" ? "drain_cleaning" : "sightline_trimming", 1);
  }
}

export function estimateEdgeBoq(edge: RoadEdge, lenM: number, opts: BoqOptions = {}): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const qMap = new Map<BoqItemKind, number>();
  accumulateEdgeQuantities(edge, Math.max(5, lenM), qMap, opts.includeBaselineMarkings ?? true);
  const items: BoqLineItem[] = [];
  for (const [k, q] of qMap) {
    const ln = buildLine(k, q, { crewCount, priceMultiplier });
    if (ln) items.push(ln);
  }
  return finalizeBoq(items, opts);
}

export function estimateNetworkBoq(net: ShirazNetwork, opts: BoqOptions = {}): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const qMap = new Map<BoqItemKind, number>();
  for (const e of Object.values(net.edges)) {
    const c = getEdgeCurve(e, net.nodes);
    const len = Math.max(5, Math.round(c?.length ?? 80));
    accumulateEdgeQuantities(e, len, qMap, opts.includeBaselineMarkings ?? false);
  }
  const items: BoqLineItem[] = [];
  for (const [k, q] of qMap) {
    const ln = buildLine(k, q, { crewCount, priceMultiplier });
    if (ln) items.push(ln);
  }
  return finalizeBoq(items, opts);
}

export function exportBoqCsv(sum: BoqSummary): string {
  const bom = '\uFEFF';
  const hdr = 'آیتم,واحد,مقدار,بهای واحد (تومان),مصالح (تومان),نیروی کار (تومان),ماشین‌آلات/تجهیزات (تومان),جمع جزء (تومان),نفر-روز,مدت تقویمی (روز)';
  const rows = sum.items.map((it) =>
    [it.label, it.unit, it.quantity, it.unitCostToman, it.materialToman, it.laborToman, it.equipmentToman, it.subtotalToman, it.personDays, it.calendarDays].join(',')
  );
  rows.push(`بالاسری و کنترل ترافیک (${sum.contingencyPct}%),,,,,,,${sum.contingencyToman},,`);
  rows.push(`جمع کل (${sum.crewCount} اکیپ | ضریب ${sum.priceMultiplier}),,,,,,,${sum.grandTotalToman},${sum.totalPersonDays},${sum.estimatedCalendarDays}`);
  return bom + [hdr, ...rows].join('\n');
}

export function buildPrintableBoqHtml(sum: BoqSummary, title = 'متره و برآورد هزینه و زمان اجرا — شیراز'): string {
  const rows = sum.items
    .map(
      (i) =>
        `<tr><td>${i.label}</td><td>${i.quantity.toLocaleString('fa-IR')} ${i.unit}</td><td>${i.materialToman.toLocaleString('fa-IR')}</td><td>${i.laborToman.toLocaleString('fa-IR')}</td><td>${i.equipmentToman.toLocaleString('fa-IR')}</td><td><b>${i.subtotalToman.toLocaleString('fa-IR')}</b></td><td>${i.personDays}</td><td>${i.calendarDays}</td></tr>`
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}.kpi{display:flex;gap:12px;margin:12px 0}.card{border:1px solid #cbd5e1;border-radius:8px;padding:10px;flex:1;background:#f8fafc}</style></head><body><h2>${title}</h2><div class="kpi"><div class="card">جمع کل (با ${sum.contingencyPct}٪ بالاسری): <b>${sum.grandTotalToman.toLocaleString('fa-IR')} تومان</b></div><div class="card">کل نفر-روز: <b>${sum.totalPersonDays}</b></div><div class="card">زمان اجرا (${sum.crewCount} اکیپ): <b>${sum.estimatedCalendarDays} روز کاری</b></div></div><table><thead><tr><th>شرح عملیات</th><th>مقدار</th><th>مصالح</th><th>نیروی کار</th><th>ماشین‌آلات</th><th>جمع (تومان)</th><th>نفر-روز</th><th>روز اکیپ</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

export function exportTransitOptCsv(opt: BatchOptimizationResult): string {
  const bom = '\uFEFF';
  const hdr = 'شاخص,قبل,بعد,تغییر';
  const rows = [
    `پوشش پیاده‌روی (%),${opt.before.coveragePct},${opt.after.coveragePct},${opt.after.coveragePct - opt.before.coveragePct}`,
    `تعداد همپوشانی,${opt.before.overlapCount},${opt.after.overlapCount},${opt.after.overlapCount - opt.before.overlapCount}`,
    `میانگین زمان سفر (دقیقه),${opt.before.avgTravelTimeMin},${opt.after.avgTravelTimeMin},${(opt.after.avgTravelTimeMin - opt.before.avgTravelTimeMin).toFixed(1)}`,
    `میانگین هزینه مسافر (تومان),${opt.before.avgCostToman},${opt.after.avgCostToman},${opt.after.avgCostToman - opt.before.avgCostToman}`,
    `تعداد خطوط اصلاح‌شده,,${opt.appliedChanges.length},+${opt.compositeScoreDelta}`,
  ];
  const chHdr = '\nخط اصلاح‌شده,تغییر همپوشانی,تغییر پوشش (%),تغییر زمان سفر (دقیقه),Dijkstra';
  const chRows = opt.appliedChanges.map((c) => `${c.lineLabel},${c.deltaOverlap},${c.deltaCoverage},${c.deltaTravelTimeMin},${c.snapped ? 'بله' : 'خیر'}`);
  return bom + [hdr, ...rows, chHdr, ...chRows].join('\n');
}

export function buildTransitOptReportHtml(opt: BatchOptimizationResult): string {
  const chRows = opt.appliedChanges
    .map((c) => `<tr><td>${c.lineLabel}</td><td>${c.deltaOverlap}</td><td>${c.deltaCoverage}%</td><td>${c.deltaTravelTimeMin}m</td><td>${c.snapped ? '✓ گراف واقعی' : 'تقریبی'}</td></tr>`)
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش بهینه‌سازی ۶ مد حمل‌ونقل همگانی</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#ecfdf5}</style></head><body><h2>گزارش مقایسه قبل و بعد بهینه‌سازی ۶ مد حمل‌ونقل همگانی شیراز</h2><p>همپوشانی: <b>${opt.before.overlapCount} ← ${opt.after.overlapCount}</b> | پوشش: <b>${opt.before.coveragePct}% ← ${opt.after.coveragePct}%</b> | زمان سفر: <b>${opt.before.avgTravelTimeMin} ← ${opt.after.avgTravelTimeMin} دقیقه</b> | هزینه مسافر: <b>${opt.before.avgCostToman.toLocaleString('fa-IR')} ← ${opt.after.avgCostToman.toLocaleString('fa-IR')} تومان</b> | امتیاز ترکیبی: <b>+${opt.compositeScoreDelta}</b></p><table><thead><tr><th>خط</th><th>Δ همپوشانی</th><th>Δ پوشش</th><th>Δ زمان سفر</th><th>مسیریابی</th></tr></thead><tbody>${chRows}</tbody></table></body></html>`;
}
