/**
 * Phase CD: Surface-Water Metal Grate Drainage Channel Designer (`EN 124`).
 * Pure hydraulic (Manning's formula + Rational runoff check), structural safety checks,
 * itemized BOQ takeoff, XSS-safe parametric SVG cross-section & CSV/HTML export.
 */

export type DrainageLoadClass = 'B125' | 'C250' | 'D400' | 'E600';
export type DrainageGrateMaterial = 'ductile_iron' | 'galvanized_steel' | 'stainless_304' | 'composite_frp';
export type DrainageChannelBody = 'polymer_concrete' | 'cast_in_situ_concrete' | 'precast_concrete';
export type DrainageSide = 'left' | 'right' | 'center' | 'both';

export const DRAINAGE_LOAD_META: Record<
  DrainageLoadClass,
  { label: string; maxTon: number; color: string; allowedRoads: string }
> = {
  B125: { label: 'B125 (۱۲.۵ تن — پیاده‌رو و پارک)', maxTon: 12.5, color: '#0ea5e9', allowedRoads: 'پیاده‌رو، مسیر دوچرخه و محوطه' },
  C250: { label: 'C250 (۲۵ تن — حاشیه جدول و پارکینگ)', maxTon: 25, color: '#0284c7', allowedRoads: 'حاشیه جدول، معبر محلی و پارکینگ' },
  D400: { label: 'D400 (۴۰ تن — سواره شهری و شریانی)', maxTon: 40, color: '#0d9488', allowedRoads: 'خیابان شریانی، بلوار و بزرگراه' },
  E600: { label: 'E600 (۶۰ تن — سنگین، BRT و بارانداز)', maxTon: 60, color: '#7c3aed', allowedRoads: 'کریدور بار سنگین، BRT و ترمینال' },
};

export const GRATE_MATERIAL_META: Record<
  DrainageGrateMaterial,
  { label: string; costPerMBaseToman: number; lifeYears: number; theftRisk: 'high' | 'medium' | 'low' }
> = {
  ductile_iron: { label: 'چدن نشکن داکتیل (GGG50)', costPerMBaseToman: 3_650_000, lifeYears: 20, theftRisk: 'high' },
  galvanized_steel: { label: 'فولاد گالوانیزه گرم ST37', costPerMBaseToman: 2_380_000, lifeYears: 12, theftRisk: 'medium' },
  stainless_304: { label: 'استیل ضدزنگ ۳۰۴ (خطی/شهری)', costPerMBaseToman: 5_400_000, lifeYears: 25, theftRisk: 'medium' },
  composite_frp: { label: 'کامپوزیت FRP (ضدسرقت و ضدخوردگی)', costPerMBaseToman: 2_950_000, lifeYears: 15, theftRisk: 'low' },
};

export const CHANNEL_BODY_META: Record<
  DrainageChannelBody,
  { label: string; manningN: number; bodyCostPerMBaseToman: number; wallMm: number }
> = {
  polymer_concrete: { label: 'بتن پلیمری پیش‌ساخته', manningN: 0.011, bodyCostPerMBaseToman: 2_250_000, wallMm: 30 },
  precast_concrete: { label: 'بتن پیش‌ساخته C35', manningN: 0.013, bodyCostPerMBaseToman: 1_650_000, wallMm: 60 },
  cast_in_situ_concrete: { label: 'بتن درجاریز مسلح', manningN: 0.014, bodyCostPerMBaseToman: 1_420_000, wallMm: 100 },
};

export interface DrainageChannelSpec {
  id: string;
  edgeId: string;
  label: string;
  startM: number;
  endM: number;
  side: DrainageSide;
  innerWidthMm: number;
  innerDepthMm: number;
  slopePct: number;
  loadClass: DrainageLoadClass;
  grateMaterial: DrainageGrateMaterial;
  bodyMaterial: DrainageChannelBody;
  catchBasinIntervalM: number;
  slotWidthMm: number;
  lockedBoltAntiTheft: boolean;
  /** Contributing runoff catchment width per channel line (m) */
  catchmentWidthM: number;
  enabled: boolean;
}

export interface DrainageHydraulicResult {
  areaM2: number;
  wettedPerimeterM: number;
  hydraulicRadiusM: number;
  velocityMs: number;
  capacityLs: number;
  designRunoffLs: number;
  utilizationPct: number;
  status: 'ok' | 'near_limit' | 'overcapacity';
  selfCleansingOk: boolean;
  antiErosionOk: boolean;
  warnings: string[];
}

export function evaluateDrainageHydraulics(
  spec: DrainageChannelSpec,
  rainfallIntensityMmH = 35,
  roadClass?: string,
): DrainageHydraulicResult {
  const warnings: string[] = [];
  const W = Math.max(0.1, spec.innerWidthMm / 1000);
  const H = Math.max(0.1, spec.innerDepthMm / 1000);
  const S = Math.max(0.001, spec.slopePct / 100);
  const body = CHANNEL_BODY_META[spec.bodyMaterial];
  const n = body.manningN;

  // Manning's open-channel formula at full bank height
  const areaM2 = W * H;
  const wettedPerimeterM = W + 2 * H;
  const hydraulicRadiusM = areaM2 / wettedPerimeterM;
  const velocityMs = (1 / n) * Math.pow(hydraulicRadiusM, 2 / 3) * Math.sqrt(S);
  const capacityM3s = areaM2 * velocityMs;
  const capacityLs = Math.round(capacityM3s * 1000 * 10) / 10;

  // Rational method runoff Q = C * I * A / 3600 (C=0.85 for urban asphalt)
  const channelLenM = Math.max(5, Math.abs(spec.endM - spec.startM));
  const catchmentAreaM2 = channelLenM * Math.max(2, spec.catchmentWidthM);
  const C = 0.85;
  const intensityMs = Math.max(5, rainfallIntensityMmH) / 1000 / 3600;
  const designRunoffLs = Math.round(C * intensityMs * catchmentAreaM2 * 1000 * 10) / 10;

  const utilizationPct = capacityLs > 0 ? Math.round((designRunoffLs / capacityLs) * 1000) / 10 : 999;
  const status: DrainageHydraulicResult['status'] =
    utilizationPct > 100 ? 'overcapacity' : utilizationPct >= 80 ? 'near_limit' : 'ok';

  const selfCleansingOk = velocityMs >= 0.6;
  const antiErosionOk = velocityMs <= 4.5;

  if (!selfCleansingOk) {
    warnings.push(`سرعت جریان (${velocityMs.toFixed(2)} m/s) زیر ۰.۶ m/s است — احتمال رسوب‌گذاری و گرفتگی وجود دارد؛ شیب را افزایش دهید.`);
  }
  if (!antiErosionOk) {
    warnings.push(`سرعت جریان (${velocityMs.toFixed(2)} m/s) بالاتر از ۴.۵ m/s است — خطر فرسایش بدنه و پاشش آب وجود دارد.`);
  }
  if (status === 'overcapacity') {
    warnings.push(`سرریز! دبی طراحی (${designRunoffLs} L/s) از ظرفیت کانال (${capacityLs} L/s) بیشتر است — عرض یا عمق کانال را افزایش دهید.`);
  } else if (status === 'near_limit') {
    warnings.push(`حاشیه اطمینان کم (${utilizationPct}٪) — پیشنهاد می‌شود برای طوفان‌های ناگهانی مقطع بزرگ‌تر انتخاب شود.`);
  }

  // Structural EN 124 mismatch warning
  if ((roadClass === 'arterial' || roadClass === 'expressway' || roadClass === 'highway') && (spec.loadClass === 'B125' || spec.loadClass === 'C250')) {
    warnings.push(`عدم تطابق باربری EN 124: برای معبر ${roadClass} حداقل کلاس D400 (۴۰ تن) الزامی است.`);
  }
  if (GRATE_MATERIAL_META[spec.grateMaterial].theftRisk === 'high' && !spec.lockedBoltAntiTheft) {
    warnings.push('گریتینگ چدن داکتیل بدون پیچ قفلی ضدسرقت در معرض خطر سرقت و سقوط خودرو است.');
  }
  if (spec.slotWidthMm > 14 && (spec.side === 'left' || spec.side === 'right')) {
    warnings.push(`عرض شکاف (${spec.slotWidthMm} mm) برای عبور دوچرخه و کفش پاشنه‌بلند ناایمن است — ≤۱۲mm توصیه می‌شود.`);
  }

  return {
    areaM2: Math.round(areaM2 * 1000) / 1000,
    wettedPerimeterM: Math.round(wettedPerimeterM * 1000) / 1000,
    hydraulicRadiusM: Math.round(hydraulicRadiusM * 1000) / 1000,
    velocityMs: Math.round(velocityMs * 100) / 100,
    capacityLs,
    designRunoffLs,
    utilizationPct,
    status,
    selfCleansingOk,
    antiErosionOk,
    warnings,
  };
}

export interface DrainageBoqItem {
  code: string;
  label: string;
  unit: string;
  quantity: number;
  unitCostToman: number;
  totalToman: number;
}

export interface DrainageBoqResult {
  totalLengthM: number;
  linesCount: 1 | 2;
  items: DrainageBoqItem[];
  capexTotalToman: number;
  annualDesiltMaintToman: number;
}

export function estimateDrainageChannelBoq(spec: DrainageChannelSpec, priceMultiplier = 1): DrainageBoqResult {
  const mult = Math.max(0.2, priceMultiplier);
  const linesCount: 1 | 2 = spec.side === 'both' ? 2 : 1;
  const segLenM = Math.max(1, Math.abs(spec.endM - spec.startM));
  const totalLengthM = Math.round(segLenM * linesCount * 10) / 10;

  const body = CHANNEL_BODY_META[spec.bodyMaterial];
  const grate = GRATE_MATERIAL_META[spec.grateMaterial];
  const widthFactor = Math.max(0.85, spec.innerWidthMm / 250);
  const loadFactor = spec.loadClass === 'E600' ? 1.38 : spec.loadClass === 'D400' ? 1.15 : spec.loadClass === 'C250' ? 0.95 : 0.78;

  // Excavation width includes 150mm concrete haunch on each side
  const trenchWidthM = (spec.innerWidthMm + body.wallMm * 2 + 300) / 1000;
  const trenchDepthM = (spec.innerDepthMm + 150) / 1000;
  const excavationM3 = Math.round(totalLengthM * trenchWidthM * trenchDepthM * 100) / 100;
  const concreteHaunchM3 = Math.round(Math.max(0.5, excavationM3 * 0.42) * 100) / 100;
  const sawCutM = Math.round(totalLengthM * 2);
  const gratePanels = Math.ceil(totalLengthM * 1.05); // 5% spare
  const lockBolts = spec.lockedBoltAntiTheft ? gratePanels * 4 : 0;
  const catchBasins = Math.max(linesCount, Math.ceil(segLenM / Math.max(10, spec.catchBasinIntervalM)) * linesCount);
  const outletPipeM = catchBasins * 6;

  const items: DrainageBoqItem[] = [
    {
      code: 'DR-01',
      label: 'برش آسفالت (Saw-cut) و مرمت لبه کانال',
      unit: 'متر',
      quantity: sawCutM,
      unitCostToman: Math.round(210_000 * mult),
      totalToman: Math.round(sawCutM * 210_000 * mult),
    },
    {
      code: 'DR-02',
      label: 'خاک‌برداری و حمل مصالح زائد',
      unit: 'مترمکعب',
      quantity: excavationM3,
      unitCostToman: Math.round(680_000 * mult),
      totalToman: Math.round(excavationM3 * 680_000 * mult),
    },
    {
      code: 'DR-03',
      label: 'بتن مگر بستر و بتن پشت‌چین مسلح (C25)',
      unit: 'مترمکعب',
      quantity: concreteHaunchM3,
      unitCostToman: Math.round(3_450_000 * mult),
      totalToman: Math.round(concreteHaunchM3 * 3_450_000 * mult),
    },
    {
      code: 'DR-04',
      label: `بدنه کانال (${body.label}) ${spec.innerWidthMm}×${spec.innerDepthMm}mm`,
      unit: 'متر',
      quantity: totalLengthM,
      unitCostToman: Math.round(body.bodyCostPerMBaseToman * widthFactor * mult),
      totalToman: Math.round(totalLengthM * body.bodyCostPerMBaseToman * widthFactor * mult),
    },
    {
      code: 'DR-05',
      label: `گریتینگ ${grate.label} کلاس ${spec.loadClass} (با ۵٪ یدکی)`,
      unit: 'متر',
      quantity: gratePanels,
      unitCostToman: Math.round(grate.costPerMBaseToman * widthFactor * loadFactor * mult),
      totalToman: Math.round(gratePanels * grate.costPerMBaseToman * widthFactor * loadFactor * mult),
    },
    {
      code: 'DR-06',
      label: 'حوضچه رسوب‌گیر (Sand Trap) با تله آشغال‌گیر',
      unit: 'عدد',
      quantity: catchBasins,
      unitCostToman: Math.round(8_900_000 * mult),
      totalToman: Math.round(catchBasins * 8_900_000 * mult),
    },
    {
      code: 'DR-07',
      label: 'لوله خروجی پلی‌اتیلن DN250 اتصال به شبکه اصلی',
      unit: 'متر',
      quantity: outletPipeM,
      unitCostToman: Math.round(920_000 * mult),
      totalToman: Math.round(outletPipeM * 920_000 * mult),
    },
  ];
  if (lockBolts > 0) {
    items.push({
      code: 'DR-08',
      label: 'پیچ قفلی استیل ضدسرقت M12 با واشر',
      unit: 'عدد',
      quantity: lockBolts,
      unitCostToman: Math.round(95_000 * mult),
      totalToman: Math.round(lockBolts * 95_000 * mult),
    });
  }

  const capexTotalToman = items.reduce((s, it) => s + it.totalToman, 0);
  const annualDesiltMaintToman = Math.round((totalLengthM * 95_000 + catchBasins * 1_200_000) * mult);
  return { totalLengthM, linesCount, items, capexTotalToman, annualDesiltMaintToman };
}

function escSvg(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates an XSS-safe parametric SVG engineering cross-section of the drainage channel.
 */
export function buildDrainageCrossSectionSvg(spec: DrainageChannelSpec, hyd: DrainageHydraulicResult): string {
  const fillPct = Math.min(1, Math.max(0.08, hyd.utilizationPct / 100));
  const waterH = Math.round(fillPct * 96);
  const waterY = 178 - waterH;
  const waterColor = hyd.status === 'overcapacity' ? '#ef4444' : hyd.status === 'near_limit' ? '#f59e0b' : '#0ea5e9';
  const bodyColor = spec.bodyMaterial === 'polymer_concrete' ? '#475569' : '#64748b';
  const loadMeta = DRAINAGE_LOAD_META[spec.loadClass];
  const safeLabel = escSvg(spec.label.slice(0, 38));

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 250" width="100%" height="230" role="img" aria-label="مقطع عرضی کانال زهکشی">
  <rect x="0" y="0" width="420" height="250" fill="#f8fafc" rx="10" />
  <rect x="10" y="52" width="100" height="32" fill="#334155" />
  <rect x="310" y="52" width="100" height="32" fill="#334155" />
  <text x="60" y="72" text-anchor="middle" font-size="11" fill="#f8fafc" font-family="Vazirmatn,sans-serif">آسفالت معبر</text>
  <text x="360" y="72" text-anchor="middle" font-size="11" fill="#f8fafc" font-family="Vazirmatn,sans-serif">آسفالت / جدول</text>
  <rect x="10" y="84" width="400" height="140" fill="#e2e8f0" />
  <rect x="110" y="52" width="200" height="156" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1" />
  <text x="210" y="200" text-anchor="middle" font-size="10" fill="#334155" font-family="Vazirmatn,sans-serif">بتن پشت‌چین مسلح C25 (۱۵cm)</text>
  <path d="M138 56 H282 V186 H138 Z" fill="${bodyColor}" />
  <rect x="154" y="74" width="112" height="104" fill="#ffffff" />
  <rect x="154" y="${waterY}" width="112" height="${waterH}" fill="${waterColor}" opacity="0.65" />
  <rect x="148" y="52" width="124" height="20" fill="#1e293b" rx="2" />
  <line x1="164" y1="54" x2="164" y2="70" stroke="#94a3b8" stroke-width="3" />
  <line x1="182" y1="54" x2="182" y2="70" stroke="#94a3b8" stroke-width="3" />
  <line x1="200" y1="54" x2="200" y2="70" stroke="#94a3b8" stroke-width="3" />
  <line x1="218" y1="54" x2="218" y2="70" stroke="#94a3b8" stroke-width="3" />
  <line x1="236" y1="54" x2="236" y2="70" stroke="#94a3b8" stroke-width="3" />
  <line x1="254" y1="54" x2="254" y2="70" stroke="#94a3b8" stroke-width="3" />
  ${spec.lockedBoltAntiTheft ? '<circle cx="154" cy="62" r="3" fill="#fde047" /><circle cx="266" cy="62" r="3" fill="#fde047" />' : ''}
  <line x1="154" y1="38" x2="266" y2="38" stroke="#0f172a" stroke-width="1.2" />
  <text x="210" y="33" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a" font-family="Vazirmatn,sans-serif">عرض مفید: ${spec.innerWidthMm} mm</text>
  <line x1="294" y1="74" x2="294" y2="178" stroke="#0f172a" stroke-width="1.2" />
  <text x="302" y="130" font-size="11" font-weight="700" fill="#0f172a" font-family="Vazirmatn,sans-serif">${spec.innerDepthMm} mm</text>
  <rect x="14" y="10" width="96" height="22" rx="6" fill="${loadMeta.color}" />
  <text x="62" y="25" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff" font-family="Vazirmatn,sans-serif">EN 124 ${spec.loadClass}</text>
  <text x="406" y="24" text-anchor="end" font-size="11" font-weight="700" fill="#0f172a" font-family="Vazirmatn,sans-serif">${safeLabel}</text>
  <text x="210" y="240" text-anchor="middle" font-size="10.5" fill="#0f172a" font-family="Vazirmatn,sans-serif">شیب ${spec.slopePct}٪ | ظرفیت ${hyd.capacityLs} L/s | دبی طرح ${hyd.designRunoffLs} L/s (${hyd.utilizationPct}٪)</text>
</svg>`;
}

export function exportDrainageBoqCsv(spec: DrainageChannelSpec, boq: DrainageBoqResult): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const hdr = ['کد', 'شرح عملیات', 'واحد', 'مقدار', 'بهای واحد (تومان)', 'جمع (تومان)'].map(esc).join(',');
  const rows = boq.items.map((it) => [it.code, it.label, it.unit, it.quantity, it.unitCostToman, it.totalToman].map(esc).join(','));
  rows.push(['', `جمع کل سرمایه گذاری (${spec.label} - ${boq.totalLengthM}m)`, '', '', '', boq.capexTotalToman].map(esc).join(','));
  rows.push(['', 'هزینه لایروبی و نگهداری سالانه', '', '', '', boq.annualDesiltMaintToman].map(esc).join(','));
  return '\uFEFF' + [hdr, ...rows].join('\n');
}

export function buildDrainagePrintHtml(
  spec: DrainageChannelSpec,
  hyd: DrainageHydraulicResult,
  boq: DrainageBoqResult,
): string {
  const svg = buildDrainageCrossSectionSvg(spec, hyd);
  const rows = boq.items
    .map(
      (it) =>
        `<tr><td>${escSvg(it.code)}</td><td>${escSvg(it.label)}</td><td>${escSvg(it.unit)}</td><td>${it.quantity}</td><td>${it.unitCostToman.toLocaleString('fa-IR')}</td><td><b>${it.totalToman.toLocaleString('fa-IR')}</b></td></tr>`,
    )
    .join('');
  const warnHtml = hyd.warnings.length
    ? `<ul>${hyd.warnings.map((w) => `<li style="color:#b45309">${escSvg(w)}</li>`).join('')}</ul>`
    : '<p style="color:#15803d">همه کنترل‌های هیدرولیکی و باربری EN 124 تأیید شد.</p>';
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>برگ فنی کانال زهکشی — ${escSvg(spec.label)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:20px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}@media print{.no-print{display:none}}</style></head><body><button class="no-print" onclick="window.print()" style="margin-bottom:10px;padding:6px 12px">چاپ / PDF</button><h2>گزارش طراحی کانال و گریتینگ فلزی آب‌های سطحی</h2><p>پروژه: <b>${escSvg(spec.label)}</b> | کلاس باربری: <b>EN 124 ${escSvg(spec.loadClass)}</b> | طول کل: <b>${boq.totalLengthM} متر</b></p><div style="max-width:460px;margin:10px auto">${svg}</div>${warnHtml}<table><thead><tr><th>کد</th><th>شرح</th><th>واحد</th><th>مقدار</th><th>بهای واحد</th><th>جمع (تومان)</th></tr></thead><tbody>${rows}</tbody></table><p>جمع کل سرمایه‌گذاری: <b>${boq.capexTotalToman.toLocaleString('fa-IR')} تومان</b> | نگهداری سالانه: <b>${boq.annualDesiltMaintToman.toLocaleString('fa-IR')} تومان</b></p></body></html>`;
}
