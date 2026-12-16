import { getEdgeCurve, quadPoint, quadTangent, rightNormal } from './geometry';
import { ensureHazardState } from './hazardMatrix';
import type {
  ElevationLevel,
  GradeLoopBoqItem,
  GradeLoopPresetKind,
  GradeLoopRecord,
  ShirazNetwork,
  StructureKind,
} from './types';

export interface GradeLoopPresetMeta {
  id: GradeLoopPresetKind;
  label: string;
  shortLabel: string;
  recommendedFor: StructureKind[];
  description: string;
  defaultFromElev: ElevationLevel;
  defaultToElev: ElevationLevel;
  defaultRadiusM: number;
  defaultWidthM: number;
  defaultGradePct: number;
  defaultClearanceM: number;
  defaultPortalLengthM: number;
  speedLimit: number;
  color: string;
}

export const STRUCTURE_KIND_META: Record<
  StructureKind,
  { label: string; defaultElev: ElevationLevel; defaultClearanceM: number; defaultGradePct: number; badge: string }
> = {
  at_grade: { label: 'هم‌سطح', defaultElev: 0, defaultClearanceM: 5.5, defaultGradePct: 0, badge: 'سطح ۰' },
  underpass: { label: 'زیرگذر', defaultElev: -1, defaultClearanceM: 4.5, defaultGradePct: 6, badge: 'زیرگذر -۱' },
  tunnel: { label: 'تونل شهری', defaultElev: -1, defaultClearanceM: 4.8, defaultGradePct: 4, badge: 'تونل' },
  bridge: { label: 'پل / تقاطع غیرهم‌سطح', defaultElev: 1, defaultClearanceM: 5.2, defaultGradePct: 3.5, badge: 'پل +۱' },
  overpass: { label: 'روگذر', defaultElev: 1, defaultClearanceM: 5.2, defaultGradePct: 5, badge: 'روگذر +۱' },
  portal_ramp: { label: 'رمپ دهانه', defaultElev: 0, defaultClearanceM: 4.8, defaultGradePct: 6.5, badge: 'رمپ' },
  underpass_bypass: { label: 'کنارگذر زیرگذر', defaultElev: 0, defaultClearanceM: 5.5, defaultGradePct: 1, badge: 'کنارگذر' },
};

export const GRADE_LOOP_PRESETS: Record<GradeLoopPresetKind, GradeLoopPresetMeta> = {
  underpass_bypass: {
    id: 'underpass_bypass',
    label: 'کنارگذر زیرگذر',
    shortLabel: 'کنارگذر زیرگذر',
    recommendedFor: ['underpass', 'tunnel'],
    description: 'مسیر سطحی موازی برای حفظ دسترسی تقاطع هم‌سطح، خودروهای مرتفع و عبور در زمان آب‌گرفتگی زیرگذر',
    defaultFromElev: 0,
    defaultToElev: 0,
    defaultRadiusM: 18,
    defaultWidthM: 6.5,
    defaultGradePct: 1.0,
    defaultClearanceM: 5.5,
    defaultPortalLengthM: 28,
    speedLimit: 40,
    color: '#0d9488',
  },
  portal_uturn: {
    id: 'portal_uturn',
    label: 'لوپ دوربرگردان دهانه زیرگذر',
    shortLabel: 'لوپ دهانه',
    recommendedFor: ['underpass', 'portal_ramp'],
    description: 'چرخش برگشتی روی دهانه هم‌سطح پیش از ورود به زیرگذر برای جلوگیری از تداخل و دورزدن ناایمن',
    defaultFromElev: 0,
    defaultToElev: 0,
    defaultRadiusM: 14,
    defaultWidthM: 4.8,
    defaultGradePct: 1.5,
    defaultClearanceM: 5.5,
    defaultPortalLengthM: 18,
    speedLimit: 30,
    color: '#0284c7',
  },
  cloverleaf_loop: {
    id: 'cloverleaf_loop',
    label: 'لوپ شبدر (روگذر ↔ زمین)',
    shortLabel: 'لوپ شبدر',
    recommendedFor: ['overpass', 'bridge'],
    description: 'لوپ ۲۷۰ درجه استاندارد برای انتقال گردش به چپ بدون تقاطع بین روگذر/پل و معبر پایین',
    defaultFromElev: 1,
    defaultToElev: 0,
    defaultRadiusM: 28,
    defaultWidthM: 5.5,
    defaultGradePct: 5.0,
    defaultClearanceM: 5.2,
    defaultPortalLengthM: 35,
    speedLimit: 35,
    color: '#7c3aed',
  },
  deck_to_grade_ramp: {
    id: 'deck_to_grade_ramp',
    label: 'رمپ پل/روگذر به سطح زمین',
    shortLabel: 'رمپ پل',
    recommendedFor: ['overpass', 'bridge'],
    description: 'رمپ مستقیم دسترسی یا خروج با کنترل شیب طولی و دیوار حائل بتنی از عرشه پل به محور هم‌سطح',
    defaultFromElev: 1,
    defaultToElev: 0,
    defaultRadiusM: 45,
    defaultWidthM: 4.2,
    defaultGradePct: 5.5,
    defaultClearanceM: 5.2,
    defaultPortalLengthM: 42,
    speedLimit: 45,
    color: '#ea580c',
  },
  diamond_ramp: {
    id: 'diamond_ramp',
    label: 'رمپ الماسی (ورودی/خروجی غیرهم‌سطح)',
    shortLabel: 'رمپ الماسی',
    recommendedFor: ['overpass', 'bridge', 'underpass'],
    description: 'رمپ مورب کم‌فضا مناسب معابر شهری پرتراکم برای اتصال زیرگذر یا روگذر به تقاطع بالا',
    defaultFromElev: -1,
    defaultToElev: 0,
    defaultRadiusM: 35,
    defaultWidthM: 4.5,
    defaultGradePct: 6.0,
    defaultClearanceM: 4.8,
    defaultPortalLengthM: 30,
    speedLimit: 40,
    color: '#d97706',
  },
  under_deck_uturn: {
    id: 'under_deck_uturn',
    label: 'دوربرگردان زیر عرشه پل',
    shortLabel: 'لوپ زیر پل',
    recommendedFor: ['bridge', 'overpass'],
    description: 'حلقه برگشتی هم‌سطح زیر دهانه پل با کنترل فاصله آزاد از ستون‌ها و دید مناسب عابر',
    defaultFromElev: 0,
    defaultToElev: 0,
    defaultRadiusM: 12.5,
    defaultWidthM: 5.0,
    defaultGradePct: 0.5,
    defaultClearanceM: 4.8,
    defaultPortalLengthM: 15,
    speedLimit: 25,
    color: '#4f46e5',
  },
  emergency_portal_uturn: {
    id: 'emergency_portal_uturn',
    label: 'دوربرگردان اضطراری دهانه تونل',
    shortLabel: 'لوپ اضطراری تونل',
    recommendedFor: ['tunnel'],
    description: 'گالری برگشت اضطراری پیش از دهانه تونل برای بازگرداندن خودروهای مرتفع، کالای خطرناک و امدادی',
    defaultFromElev: 0,
    defaultToElev: 0,
    defaultRadiusM: 16,
    defaultWidthM: 5.5,
    defaultGradePct: 1.5,
    defaultClearanceM: 5.5,
    defaultPortalLengthM: 25,
    speedLimit: 30,
    color: '#dc2626',
  },
};

export interface CreateGradeLoopOptions {
  name?: string;
  side?: 1 | -1;
  radiusM?: number;
  widthM?: number;
  gradePct?: number;
  clearanceM?: number;
  portalLengthM?: number;
  fromElev?: ElevationLevel;
  toElev?: ElevationLevel;
}

export function detectTransitWarningsForEdges(net: ShirazNetwork, edgeIds: string[]): string[] {
  const set = new Set(edgeIds);
  const warnings: string[] = [];
  for (const rt of Object.values(net.transitRoutes ?? {})) {
    if (!rt.enabled) continue;
    if ((rt.edgeIds ?? []).some((eid) => set.has(eid))) {
      warnings.push(`${rt.lineNumber ? `خط ${rt.lineNumber}` : rt.name} (${rt.mode})`);
    }
  }
  return warnings;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function buildGradeLoopBoq(
  preset: GradeLoopPresetKind,
  lengthM: number,
  widthM: number,
  gradePct: number,
  portalLengthM: number,
  fromElev: ElevationLevel,
  toElev: ElevationLevel,
): { items: GradeLoopBoqItem[]; total: number } {
  const areaM2 = Math.max(20, lengthM * widthM);
  const isElevated = fromElev > 0 || toElev > 0;
  const isUnder = fromElev < 0 || toElev < 0 || preset === 'underpass_bypass' || preset === 'emergency_portal_uturn';
  const items: GradeLoopBoqItem[] = [];

  const push = (code: string, label: string, unit: string, qty: number, unitCost: number) => {
    const q = round1(qty);
    const total = Math.round(q * unitCost * 10) / 10;
    items.push({ code, label, unit, qty: q, unitCostMillionToman: unitCost, totalMillionToman: total });
  };

  // Asphalt pavement (subbase + binder + wearing course)
  push('ASP-01', 'اساس، زیربنا و آسفالت توپکا/بیندر رمپ یا لوپ', 'مترمربع', areaM2, 2.4);
  // Concrete curb & safety barrier
  push('CRB-02', 'جدول بتنی، نیوجرسی و گاردریل حفاظتی طرفین', 'مترطول', lengthM * 2, 3.2);
  // Markings, cat eyes, reflective chevrons
  push('SGN-03', 'خط‌کشی، گل‌میخ، تابلوهای جهت‌نما و محدودیت ارتفاع', 'مترطول', lengthM, 0.85);
  // Lighting poles
  push('LGT-04', 'پایه چراغ LED و روشنایی دهانه/قوس (فاصله ۲۵ متر)', 'دستگاه', Math.max(2, Math.ceil(lengthM / 25)), 48);

  if (isUnder) {
    const excavM3 = Math.max(80, areaM2 * (Math.abs(gradePct) * 0.35 + 1.1));
    push('EXC-05', 'خاکبرداری، پایدارسازی جداره و سپرکوبی دهانه/کنارگذر', 'مترمکعب', excavM3, 1.35);
    push('DRN-06', 'کانال جمع‌آوری آب‌های سطحی، گریتینگ و چاهک پمپاژ اضطراری', 'مترطول', Math.max(15, portalLengthM * 1.4), 6.5);
  }
  if (isElevated) {
    const deckArea = areaM2 * 0.85;
    push('BRG-07', 'عرشه بتنی/فلزی رمپ، کوله‌سازی، پایه‌ها و درز انبساط', 'مترمربع', deckArea, 34);
    push('RMP-08', 'دیوار حائل خاک مسلح (MSE) در بخش رمپ ورودی/خروجی', 'مترمربع', Math.max(30, portalLengthM * 3.8), 11.5);
  }
  if (preset === 'emergency_portal_uturn') {
    push('EMG-09', 'سامانه چراغ قرمز خودکار دهانه، تابلوی LED و سنسور ارتفاع (لیزری)', 'سامانه', 1, 890);
  }

  const total = Math.round(items.reduce((s, it) => s + it.totalMillionToman, 0) * 10) / 10;
  return { items, total };
}

export function buildGradeLoopExecPlanSteps(rec: Pick<
  GradeLoopRecord,
  'preset' | 'targetStructure' | 'radiusM' | 'widthM' | 'lengthM' | 'gradePct' | 'clearanceM' | 'portalLengthM' | 'fromElev' | 'toElev'
>): string[] {
  const meta = GRADE_LOOP_PRESETS[rec.preset];
  const steps = [
    `فاز ۱ — نقشه‌برداری و تعیین حریم: برداشت توپوگرافی دقیق محور، کنترل تاسیسات زیرسطحی (آب، گاز، برق، فیبر) و خط‌کشی محدوده طول ${round1(rec.lengthM)}m با عرض مفید ${round1(rec.widthM)}m.`,
    `فاز ۲ — مدیریت ترافیک موقت و انحراف مسیر: نصب تابلوهای کارگاهی، چراغ چشمک‌زن، نیوجرسی موقت و حفظ حداقل یک لاین عبور امن در تراز ${rec.fromElev}.`,
    `فاز ۳ — آماده‌سازی هندسی و سازه: اجرای قوس با شعاع طراحی R=${round1(rec.radiusM)}m، شیب طولی ${round1(rec.gradePct)}% و طول دهانه/دیوار حائل ${round1(rec.portalLengthM)}m.`,
    rec.fromElev < 0 || rec.toElev < 0 || rec.preset === 'underpass_bypass'
      ? `فاز ۴ — زهکشی و پمپاژ اضطراری: اجرای گریتینگ عرضی پیش از دهانه زیرگذر/تونل و اتصال به مخزن تخلیه تا آب‌گرفتگی بارش شدید به داخل رمپ نفوذ نکند.`
      : `فاز ۴ — پایه‌ها، عرشه و درز انبساط: آرماتوربندی، بتن‌ریزی، نصب درزهای انبساطی و کنترل ارتفاع آزاد حداقل ${round1(rec.clearanceM)}m در زیر دهانه.`,
    `فاز ۵ — روسازی، تجهیزات ایمنی و علائم: اجرای آسفالت بیندر/توپکا، جدول و گاردریل ضربه‌گیر، روشنایی LED قوس، تابلو محدودیت سرعت ${meta.speedLimit} km/h و ارتفاع آزاد ${round1(rec.clearanceM)}m.`,
    `فاز ۶ — تست بهره‌برداری و تحویل (QA): عبور آزمایشی اتوبوس/کامیون استاندارد برای کنترل شعاع گردش، تست دید شبانه، ثبت در پایش TIS و آزادسازی نهایی ترافیک.`,
  ];
  return steps;
}

export function suggestGradeLoopImprovements(net: ShirazNetwork, anchorEdgeId: string): string[] {
  const edge = net.edges[anchorEdgeId];
  if (!edge) return [];
  const sk: StructureKind =
    edge.structureKind ?? (edge.elevation === -1 ? 'underpass' : edge.elevation >= 1 ? 'overpass' : 'at_grade');
  const tips: string[] = [];
  const widthM = (edge.lanesForward + edge.lanesBackward) * edge.laneWidth;

  if (sk === 'underpass' || edge.elevation === -1) {
    tips.push('پیشنهاد ۱: افزودن «کنارگذر زیرگذر» برای تداوم تردد خودروهای سنگین و حفظ عبور هم‌سطح در هنگام آب‌گرفتگی زیرگذر.');
    tips.push('پیشنهاد ۲: ایجاد «لوپ دوربرگردان دهانه» پیش از ورود به شیب منفی تا از دورزدن ناایمن روی دهانه جلوگیری شود.');
    if ((edge.clearanceM ?? 4.5) < 4.7) {
      tips.push(`هشدار ارتفاع آزاد: ارتفاع آزاد فعلی (${edge.clearanceM ?? 4.5}m) برای کامیون بلند و برخی اتوبوس‌ها بحرانی است — سنسور ارتفاع و کنارگذر سطحی الزامی است.`);
    }
    const flood = net.hazardMatrix?.floodOverrides[anchorEdgeId];
    if (flood && flood.depthCm > 15) {
      tips.push(`هشدار آب‌گرفتگی: عمق آب ثبت‌شده ${flood.depthCm}cm است — بازگشایی کنارگذر و کنترل گریتینگ دهانه اولویت فوری دارد.`);
    }
  } else if (sk === 'tunnel') {
    tips.push('پیشنهاد ۱: افزودن «دوربرگردان اضطراری دهانه تونل» جهت بازگرداندن خودروهای مرتفع و محموله‌های خطرناک.');
    tips.push('پیشنهاد ۲: اتصال «کنارگذر سطحی» برای تردد ناوگان سوخت/گاز و خودروهای خارج از محدودیت ارتفاع تونل.');
  } else if (sk === 'overpass' || sk === 'bridge' || edge.elevation >= 1) {
    tips.push('پیشنهاد ۱: افزودن «لوپ شبدر (روگذر ↔ زمین)» یا «رمپ پل به سطح زمین» برای حذف ترافیک دوربرگردان تقاطع‌های بعدی.');
    tips.push('پیشنهاد ۲: ایجاد «دوربرگردان زیر عرشه پل» با شعاع کنترل‌شده R≥12.5m در صورت فاصله کافی بین ستون‌ها.');
    if (edge.speedLimit >= 70 && widthM >= 10) {
      tips.push('پیشنهاد ایمنی: به‌دلیل سرعت مجاز بالای محور (≥70 km/h)، طول رمپ کاهش سرعت/شتاب‌گیری و گاردریل ضربه‌گیر را افزایش دهید.');
    }
  } else {
    tips.push('این معبر هم‌سطح است؛ برای کاهش صف تقاطع می‌توانید آن را به «زیرگذر/روگذر» تبدیل کرده یا «رمپ الماسی / لوپ زیر پل» اضافه کنید.');
  }

  const transitHits = detectTransitWarningsForEdges(net, [anchorEdgeId]);
  if (transitHits.length > 0) {
    tips.push(`توجه ناوگان عمومی: خطوط فعال روی این محور (${transitHits.join('، ')}) — پیش از حذف یا مسدودسازی لوپ، مسیر جایگزین اتوبوس/تاکسی تعریف شود.`);
  }
  return tips;
}

export function createGradeLoop(
  net: ShirazNetwork,
  anchorEdgeId: string,
  preset: GradeLoopPresetKind,
  opts: CreateGradeLoopOptions = {},
): { ok: boolean; message: string; record?: GradeLoopRecord } {
  const anchor = net.edges[anchorEdgeId];
  if (!anchor) return { ok: false, message: 'معبر مبنا یافت نشد' };
  const curve = getEdgeCurve(anchor, net.nodes);
  if (!curve) return { ok: false, message: 'هندسه معبر مبنا نامعتبر است' };

  const meta = GRADE_LOOP_PRESETS[preset];
  const side: 1 | -1 = opts.side ?? 1;
  const radiusM = Math.max(8, Math.min(90, opts.radiusM ?? meta.defaultRadiusM));
  const widthM = Math.max(3.5, Math.min(12, opts.widthM ?? meta.defaultWidthM));
  const gradePct = Math.max(0, Math.min(12, opts.gradePct ?? meta.defaultGradePct));
  const clearanceM = Math.max(3.2, Math.min(7.5, opts.clearanceM ?? meta.defaultClearanceM));
  const portalLengthM = Math.max(10, Math.min(120, opts.portalLengthM ?? meta.defaultPortalLengthM));
  const fromElev: ElevationLevel = opts.fromElev ?? meta.defaultFromElev;
  const toElev: ElevationLevel = opts.toElev ?? meta.defaultToElev;

  const id = `gl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const pStart = quadPoint(curve.p0, curve.p1, curve.p2, 0.22);
  const pMid = quadPoint(curve.p0, curve.p1, curve.p2, 0.5);
  const pEnd = quadPoint(curve.p0, curve.p1, curve.p2, 0.78);
  const tan = quadTangent(curve.p0, curve.p1, curve.p2, 0.5);
  const nrm = rightNormal(tan.x, tan.y);

  const lateral = side * Math.max(12, radiusM + widthM * 0.5);
  const nodeAId = `${id}_n0`;
  const nodeBId = `${id}_n1`;
  const nodeCId = `${id}_n2`;

  const isLoop =
    preset === 'cloverleaf_loop' ||
    preset === 'portal_uturn' ||
    preset === 'under_deck_uturn' ||
    preset === 'emergency_portal_uturn';

  const ownedNodeIds: string[] = [nodeAId, nodeBId, nodeCId];
  const edgeIds: string[] = [];

  if (isLoop) {
    // 2-edge curved teardrop / cloverleaf loop connecting around the anchor edge
    net.nodes[nodeAId] = {
      id: nodeAId,
      x: Math.round(pStart.x),
      y: Math.round(pStart.y),
      elevation: fromElev,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[nodeBId] = {
      id: nodeBId,
      x: Math.round(pMid.x + nrm.x * lateral * 1.45),
      y: Math.round(pMid.y + nrm.y * lateral * 1.45),
      elevation: toElev,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[nodeCId] = {
      id: nodeCId,
      x: Math.round(pEnd.x),
      y: Math.round(pEnd.y),
      elevation: toElev,
      kind: 'junction',
      control: 'none',
    };
    const e1 = `${id}_e1`;
    const e2 = `${id}_e2`;
    edgeIds.push(e1, e2);
    const baseMix = { ...anchor.vehicleMix };
    net.edges[e1] = {
      id: e1,
      fromNodeId: nodeAId,
      toNodeId: nodeBId,
      cx: Math.round(pStart.x + nrm.x * lateral * 1.15 - tan.x * radiusM * 0.35),
      cy: Math.round(pStart.y + nrm.y * lateral * 1.15 - tan.y * radiusM * 0.35),
      lanesForward: widthM >= 6.5 ? 2 : 1,
      lanesBackward: 0,
      laneWidth: Math.min(5, widthM / (widthM >= 6.5 ? 2 : 1)),
      speedLimit: meta.speedLimit,
      elevation: fromElev,
      roadClass: 'ramp_off',
      name: opts.name || `${meta.shortLabel} (خروجی)`,
      median: false,
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: baseMix,
      layerId: 'lay_ramps',
      structureKind: preset === 'under_deck_uturn' ? 'at_grade' : 'portal_ramp',
      gradeOverridePct: gradePct,
      clearanceM,
      portalLengthM,
      deckWidthM: widthM + 1.2,
    };
    net.edges[e2] = {
      id: e2,
      fromNodeId: nodeBId,
      toNodeId: nodeCId,
      cx: Math.round(pEnd.x + nrm.x * lateral * 1.15 + tan.x * radiusM * 0.35),
      cy: Math.round(pEnd.y + nrm.y * lateral * 1.15 + tan.y * radiusM * 0.35),
      lanesForward: widthM >= 6.5 ? 2 : 1,
      lanesBackward: 0,
      laneWidth: Math.min(5, widthM / (widthM >= 6.5 ? 2 : 1)),
      speedLimit: meta.speedLimit,
      elevation: toElev,
      roadClass: 'ramp_on',
      name: opts.name || `${meta.shortLabel} (ورودی)`,
      median: false,
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: baseMix,
      layerId: 'lay_ramps',
      structureKind: preset === 'under_deck_uturn' ? 'at_grade' : 'portal_ramp',
      gradeOverridePct: -gradePct,
      clearanceM,
      portalLengthM,
      deckWidthM: widthM + 1.2,
    };
  } else {
    // Parallel bypass or straight-curved deck-to-grade / diamond ramp
    const spanOffset = Math.max(12, Math.abs(lateral) * 0.72) * side;
    net.nodes[nodeAId] = {
      id: nodeAId,
      x: Math.round(pStart.x),
      y: Math.round(pStart.y),
      elevation: fromElev,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[nodeBId] = {
      id: nodeBId,
      x: Math.round(pMid.x + nrm.x * spanOffset),
      y: Math.round(pMid.y + nrm.y * spanOffset),
      elevation: toElev,
      kind: 'junction',
      control: 'none',
    };
    net.nodes[nodeCId] = {
      id: nodeCId,
      x: Math.round(pEnd.x),
      y: Math.round(pEnd.y),
      elevation: toElev,
      kind: 'junction',
      control: 'none',
    };
    const e1 = `${id}_e1`;
    const e2 = `${id}_e2`;
    edgeIds.push(e1, e2);
    const lanes = widthM >= 6.0 ? 2 : 1;
    const sKind: StructureKind = preset === 'underpass_bypass' ? 'underpass_bypass' : 'portal_ramp';
    const baseMix = { ...anchor.vehicleMix };
    net.edges[e1] = {
      id: e1,
      fromNodeId: nodeAId,
      toNodeId: nodeBId,
      cx: Math.round((pStart.x + net.nodes[nodeBId].x) * 0.5 + nrm.x * side * 3),
      cy: Math.round((pStart.y + net.nodes[nodeBId].y) * 0.5 + nrm.y * side * 3),
      lanesForward: lanes,
      lanesBackward: 0,
      laneWidth: round1(widthM / lanes),
      speedLimit: meta.speedLimit,
      elevation: toElev,
      roadClass: preset === 'underpass_bypass' ? 'service' : 'ramp_off',
      name: opts.name || `${meta.shortLabel} — بخش ۱`,
      median: false,
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: baseMix,
      layerId: 'lay_ramps',
      structureKind: sKind,
      gradeOverridePct: gradePct,
      clearanceM,
      portalLengthM,
      deckWidthM: widthM + 1.0,
    };
    net.edges[e2] = {
      id: e2,
      fromNodeId: nodeBId,
      toNodeId: nodeCId,
      cx: Math.round((net.nodes[nodeBId].x + pEnd.x) * 0.5 + nrm.x * side * 3),
      cy: Math.round((net.nodes[nodeBId].y + pEnd.y) * 0.5 + nrm.y * side * 3),
      lanesForward: lanes,
      lanesBackward: 0,
      laneWidth: round1(widthM / lanes),
      speedLimit: meta.speedLimit,
      elevation: toElev,
      roadClass: preset === 'underpass_bypass' ? 'service' : 'ramp_on',
      name: opts.name || `${meta.shortLabel} — بخش ۲`,
      median: false,
      noUTurn: true,
      busOnlyLane: false,
      spawnRateForward: 0,
      spawnRateBackward: 0,
      vehicleMix: baseMix,
      layerId: 'lay_ramps',
      structureKind: sKind,
      gradeOverridePct: -gradePct,
      clearanceM,
      portalLengthM,
      deckWidthM: widthM + 1.0,
    };
  }

  // Approximate total arc length (sum of chord estimates + curvature factor)
  const chordLen = edgeIds.reduce((sum, eid) => {
    const c = getEdgeCurve(net.edges[eid], net.nodes);
    return sum + (c ? c.length : 0);
  }, 0);
  const lengthM = round1(Math.max(24, chordLen));
  const { items: boqItems, total: boqTotalMillionToman } = buildGradeLoopBoq(
    preset,
    lengthM,
    widthM,
    gradePct,
    portalLengthM,
    fromElev,
    toElev,
  );
  const targetStructure: StructureKind =
    anchor.structureKind ?? (anchor.elevation === -1 ? 'underpass' : anchor.elevation >= 1 ? 'overpass' : 'at_grade');

  const record: GradeLoopRecord = {
    id,
    name: opts.name?.trim() || `${meta.label} — ${anchor.name || anchor.id}`,
    preset,
    anchorEdgeId,
    targetStructure,
    fromElev,
    toElev,
    side,
    radiusM,
    widthM,
    lengthM,
    gradePct,
    clearanceM,
    portalLengthM,
    enabled: true,
    edgeIds,
    nodeIds: [...ownedNodeIds],
    ownedNodeIds,
    transitRouteWarnings: detectTransitWarningsForEdges(net, [anchorEdgeId, ...edgeIds]),
    boqItems,
    boqTotalMillionToman,
    execPlanSteps: [],
    recommendations: suggestGradeLoopImprovements(net, anchorEdgeId),
    createdAtIso: new Date().toISOString(),
  };
  record.execPlanSteps = buildGradeLoopExecPlanSteps(record);

  if (!net.gradeLoops) net.gradeLoops = {};
  net.gradeLoops[id] = record;

  // Register any sub-grade portal edge in hazardMatrix floodOverrides (depth=0 ready for rain toggle)
  if (fromElev < 0 || toElev < 0) {
    const hz = ensureHazardState(net);
    const e0 = net.edges[edgeIds[0]];
    if (e0 && !hz.floodOverrides[edgeIds[0]]) {
      hz.floodOverrides[edgeIds[0]] = {
        edgeId: edgeIds[0],
        depthCm: 0,
        band: 'none',
        prevClosed: Boolean(e0.closed),
        prevSpeedLimit: e0.speedLimit,
      };
      hz.updatedAtIso = new Date().toISOString();
    }
  }

  net.budgetSpent = round1((net.budgetSpent ?? 0) + boqTotalMillionToman);
  return {
    ok: true,
    message: `«${record.name}» با طول ${lengthM}m و برآورد ${boqTotalMillionToman.toLocaleString('fa-IR')} میلیون تومان اضافه شد`,
    record,
  };
}

export function updateGradeLoopParams(
  net: ShirazNetwork,
  loopId: string,
  patch: Partial<Pick<GradeLoopRecord, 'name' | 'radiusM' | 'widthM' | 'gradePct' | 'clearanceM' | 'portalLengthM'>>,
): boolean {
  const rec = net.gradeLoops?.[loopId];
  if (!rec) return false;
  if (patch.name !== undefined) rec.name = patch.name.trim() || rec.name;
  if (patch.radiusM !== undefined) rec.radiusM = Math.max(8, Math.min(90, patch.radiusM));
  if (patch.widthM !== undefined) rec.widthM = Math.max(3.5, Math.min(12, patch.widthM));
  if (patch.gradePct !== undefined) rec.gradePct = Math.max(0, Math.min(12, patch.gradePct));
  if (patch.clearanceM !== undefined) rec.clearanceM = Math.max(3.2, Math.min(7.5, patch.clearanceM));
  if (patch.portalLengthM !== undefined) rec.portalLengthM = Math.max(10, Math.min(120, patch.portalLengthM));

  for (const eid of rec.edgeIds) {
    const ed = net.edges[eid];
    if (!ed) continue;
    const lanes = Math.max(1, ed.lanesForward);
    ed.laneWidth = round1(rec.widthM / lanes);
    ed.gradeOverridePct = ed.gradeOverridePct !== undefined && ed.gradeOverridePct < 0 ? -rec.gradePct : rec.gradePct;
    ed.clearanceM = rec.clearanceM;
    ed.portalLengthM = rec.portalLengthM;
    ed.deckWidthM = round1(rec.widthM + 1.0);
  }
  const { items, total } = buildGradeLoopBoq(
    rec.preset,
    rec.lengthM,
    rec.widthM,
    rec.gradePct,
    rec.portalLengthM,
    rec.fromElev,
    rec.toElev,
  );
  rec.boqItems = items;
  rec.boqTotalMillionToman = total;
  rec.execPlanSteps = buildGradeLoopExecPlanSteps(rec);
  return true;
}

/** Non-destructive toggle for A/B comparison in TIS and live simulator */
export function toggleGradeLoopSoft(net: ShirazNetwork, loopId: string, enabled?: boolean): boolean {
  const rec = net.gradeLoops?.[loopId];
  if (!rec) return false;
  const next = enabled !== undefined ? enabled : !rec.enabled;
  rec.enabled = next;
  for (const eid of rec.edgeIds) {
    const ed = net.edges[eid];
    if (ed) ed.closed = !next;
  }
  return next;
}

/** Clean removal with transit-route safety guard, hazardMatrix cleanup, orphan node sweep & collinear edge stitching */
export function removeGradeLoopCleanly(
  net: ShirazNetwork,
  loopId: string,
  opts: { force?: boolean } = {},
): { ok: boolean; blockedByTransit?: string[]; removedEdges: number; removedNodes: number; stitchedEdges: number; message: string } {
  const rec = net.gradeLoops?.[loopId];
  if (!rec) return { ok: false, removedEdges: 0, removedNodes: 0, stitchedEdges: 0, message: 'لوپ/رمپ مورد نظر یافت نشد' };

  const transitHits = detectTransitWarningsForEdges(net, rec.edgeIds);
  if (transitHits.length > 0 && !opts.force) {
    return {
      ok: false,
      blockedByTransit: transitHits,
      removedEdges: 0,
      removedNodes: 0,
      stitchedEdges: 0,
      message: `عبور خطوط حمل‌ونقل عمومی (${transitHits.join('، ')}) از روی این لوپ — برای حذف اجباری تأیید کنید`,
    };
  }

  const touchedNodeIds = new Set<string>(rec.ownedNodeIds);
  let removedEdges = 0;
  for (const eid of rec.edgeIds) {
    const ed = net.edges[eid];
    if (ed) {
      touchedNodeIds.add(ed.fromNodeId);
      touchedNodeIds.add(ed.toNodeId);
      delete net.edges[eid];
      removedEdges++;
    }
    if (net.hazardMatrix?.floodOverrides?.[eid]) {
      delete net.hazardMatrix.floodOverrides[eid];
    }
  }

  let removedNodes = 0;
  let remainingEdges = Object.values(net.edges);
  for (const nid of rec.ownedNodeIds) {
    const stillUsed = remainingEdges.some((e) => e.fromNodeId === nid || e.toNodeId === nid);
    if (!stillUsed && net.nodes[nid]) {
      delete net.nodes[nid];
      removedNodes++;
    }
  }

  // Collinear edge stitch: merge any split intermediate degree-2 node left behind by the loop
  let stitchedEdges = 0;
  const activeOtherLoopEdges = new Set<string>();
  for (const [otherId, otherRec] of Object.entries(net.gradeLoops ?? {})) {
    if (otherId === loopId) continue;
    for (const eid of otherRec.edgeIds) activeOtherLoopEdges.add(eid);
  }

  for (const nid of touchedNodeIds) {
    const mid = net.nodes[nid];
    if (!mid) continue;
    if (mid.label || mid.kind === 'roundabout' || mid.control === 'signal' || mid.control === 'stop') continue;
    remainingEdges = Object.values(net.edges);
    const inc = remainingEdges.filter((e) => e.fromNodeId === nid || e.toNodeId === nid);
    if (inc.length !== 2) continue;
    const [e1, e2] = inc;
    if (activeOtherLoopEdges.has(e1.id) || activeOtherLoopEdges.has(e2.id)) continue;
    // Require matching structural & cross-section attributes and head-to-tail orientation
    const headTailA = e1.toNodeId === nid && e2.fromNodeId === nid;
    const headTailB = e2.toNodeId === nid && e1.fromNodeId === nid;
    if (!headTailA && !headTailB) continue;
    const ea = headTailA ? e1 : e2;
    const eb = headTailA ? e2 : e1;
    if (
      ea.fromNodeId === eb.toNodeId ||
      ea.roadClass !== eb.roadClass ||
      ea.lanesForward !== eb.lanesForward ||
      ea.lanesBackward !== eb.lanesBackward ||
      (ea.elevation ?? 0) !== (eb.elevation ?? 0) ||
      (ea.structureKind ?? 'at_grade') !== (eb.structureKind ?? 'at_grade') ||
      Boolean(ea.closed) !== Boolean(eb.closed)
    ) {
      continue;
    }
    const nStart = net.nodes[ea.fromNodeId];
    const nEnd = net.nodes[eb.toNodeId];
    if (!nStart || !nEnd) continue;
    // Collinearity check (<= ~16° angle deviation)
    const v1x = mid.x - nStart.x, v1y = mid.y - nStart.y;
    const v2x = nEnd.x - mid.x, v2y = nEnd.y - mid.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 1 || l2 < 1) continue;
    const cosTheta = (v1x * v2x + v1y * v2y) / (l1 * l2);
    if (cosTheta < 0.96) continue;

    // Stitch eb into ea and remove intermediate node mid
    ea.toNodeId = eb.toNodeId;
    ea.cx = Math.round((nStart.x + nEnd.x) / 2);
    ea.cy = Math.round((nStart.y + nEnd.y) / 2);
    ea.spawnRateForward = Math.max(ea.spawnRateForward ?? 0, eb.spawnRateForward ?? 0);
    ea.spawnRateBackward = Math.max(ea.spawnRateBackward ?? 0, eb.spawnRateBackward ?? 0);
    if (!ea.name && eb.name) ea.name = eb.name;
    if (net.hazardMatrix?.floodOverrides?.[eb.id]) {
      if (!net.hazardMatrix.floodOverrides[ea.id]) {
        net.hazardMatrix.floodOverrides[ea.id] = { ...net.hazardMatrix.floodOverrides[eb.id], edgeId: ea.id };
      }
      delete net.hazardMatrix.floodOverrides[eb.id];
    }
    delete net.edges[eb.id];
    delete net.nodes[nid];
    stitchedEdges++;
    removedNodes++;
  }

  net.budgetSpent = Math.max(0, round1((net.budgetSpent ?? 0) - rec.boqTotalMillionToman));
  delete net.gradeLoops![loopId];
  const stitchNote = stitchedEdges > 0 ? ` و ${stitchedEdges} معبر هم‌خط دوخته شد` : '';
  return {
    ok: true,
    removedEdges,
    removedNodes,
    stitchedEdges,
    message: `«${rec.name}» حذف تمیز شد (${removedEdges} یال و ${removedNodes} گره اختصاصی${stitchNote})`,
  };
}

/** One-click conversion of an existing edge into underpass/tunnel/bridge/overpass/at_grade */
export function convertEdgeStructureKind(
  net: ShirazNetwork,
  edgeId: string,
  kind: StructureKind,
  opts: { clearanceM?: number; gradePct?: number; portalLengthM?: number } = {},
): { ok: boolean; recommendations: string[]; message: string } {
  const ed = net.edges[edgeId];
  if (!ed) return { ok: false, recommendations: [], message: 'معبر یافت نشد' };
  const meta = STRUCTURE_KIND_META[kind];
  ed.structureKind = kind;
  ed.elevation = meta.defaultElev;
  ed.clearanceM = opts.clearanceM ?? meta.defaultClearanceM;
  ed.gradeOverridePct = opts.gradePct ?? meta.defaultGradePct;
  if (kind === 'underpass' || kind === 'tunnel') {
    ed.portalLengthM = opts.portalLengthM ?? 30;
    const hz = ensureHazardState(net);
    if (!hz.floodOverrides[edgeId]) {
      hz.floodOverrides[edgeId] = {
        edgeId,
        depthCm: 0,
        band: 'none',
        prevClosed: Boolean(ed.closed),
        prevSpeedLimit: ed.speedLimit,
      };
      hz.updatedAtIso = new Date().toISOString();
    }
  } else if (net.hazardMatrix?.floodOverrides?.[edgeId] && net.hazardMatrix.floodOverrides[edgeId].depthCm === 0) {
    delete net.hazardMatrix.floodOverrides[edgeId];
  }
  const recommendations = suggestGradeLoopImprovements(net, edgeId);
  return {
    ok: true,
    recommendations,
    message: `نوع سازه «${ed.name || ed.id}» به «${meta.label}» (تراز ${meta.defaultElev}، ارتفاع آزاد ${ed.clearanceM}m) تغییر یافت`,
  };
}

/** Computes translucent Ghost Preview geometry on canvas before committing a GradeLoop */
export interface GradeLoopPreviewGeometry {
  color: string;
  label: string;
  arcs: Array<{ p0: { x: number; y: number }; p1: { x: number; y: number }; p2: { x: number; y: number } }>;
  midPoint: { x: number; y: number };
  widthM: number;
  radiusM: number;
  gradePct: number;
  clearanceM: number;
}

export function computeGradeLoopPreviewGeometry(
  net: ShirazNetwork,
  anchorEdgeId: string | null,
  preset: GradeLoopPresetKind,
  opts: CreateGradeLoopOptions = {},
): GradeLoopPreviewGeometry | null {
  if (!anchorEdgeId) return null;
  const anchor = net.edges[anchorEdgeId];
  if (!anchor) return null;
  const curve = getEdgeCurve(anchor, net.nodes);
  if (!curve) return null;

  const meta = GRADE_LOOP_PRESETS[preset];
  const side: 1 | -1 = opts.side ?? 1;
  const radiusM = Math.max(8, Math.min(90, opts.radiusM ?? meta.defaultRadiusM));
  const widthM = Math.max(3.5, Math.min(12, opts.widthM ?? meta.defaultWidthM));
  const gradePct = Math.max(0, Math.min(12, opts.gradePct ?? meta.defaultGradePct));
  const clearanceM = Math.max(3.2, Math.min(7.5, opts.clearanceM ?? meta.defaultClearanceM));

  const pStart = quadPoint(curve.p0, curve.p1, curve.p2, 0.22);
  const pMid = quadPoint(curve.p0, curve.p1, curve.p2, 0.5);
  const pEnd = quadPoint(curve.p0, curve.p1, curve.p2, 0.78);
  const tan = quadTangent(curve.p0, curve.p1, curve.p2, 0.5);
  const nrm = rightNormal(tan.x, tan.y);
  const lateral = side * Math.max(12, radiusM + widthM * 0.5);
  const isLoop =
    preset === 'cloverleaf_loop' ||
    preset === 'portal_uturn' ||
    preset === 'under_deck_uturn' ||
    preset === 'emergency_portal_uturn';

  if (isLoop) {
    const apex = { x: pMid.x + nrm.x * lateral * 1.45, y: pMid.y + nrm.y * lateral * 1.45 };
    const c1 = { x: pStart.x + nrm.x * lateral * 1.15 - tan.x * radiusM * 0.35, y: pStart.y + nrm.y * lateral * 1.15 - tan.y * radiusM * 0.35 };
    const c2 = { x: pEnd.x + nrm.x * lateral * 1.15 + tan.x * radiusM * 0.35, y: pEnd.y + nrm.y * lateral * 1.15 + tan.y * radiusM * 0.35 };
    return {
      color: meta.color,
      label: `${meta.shortLabel} · R=${radiusM}m · W=${widthM}m · ${gradePct}% · H≥${clearanceM}m`,
      arcs: [{ p0: pStart, p1: c1, p2: apex }, { p0: apex, p1: c2, p2: pEnd }],
      midPoint: apex,
      widthM, radiusM, gradePct, clearanceM,
    };
  }
  const spanOffset = Math.max(12, Math.abs(lateral) * 0.72) * side;
  const apex = { x: pMid.x + nrm.x * spanOffset, y: pMid.y + nrm.y * spanOffset };
  const c1 = { x: (pStart.x + apex.x) * 0.5 + nrm.x * side * 3, y: (pStart.y + apex.y) * 0.5 + nrm.y * side * 3 };
  const c2 = { x: (apex.x + pEnd.x) * 0.5 + nrm.x * side * 3, y: (apex.y + pEnd.y) * 0.5 + nrm.y * side * 3 };
  return {
    color: meta.color,
    label: `${meta.shortLabel} · R=${radiusM}m · W=${widthM}m · ${gradePct}% · H≥${clearanceM}m`,
    arcs: [{ p0: pStart, p1: c1, p2: apex }, { p0: apex, p1: c2, p2: pEnd }],
    midPoint: apex,
    widthM, radiusM, gradePct, clearanceM,
  };
}

/** Generates a printable Persian engineering Execution Plan + dimensional schedule + BoQ HTML sheet */
export function buildGradeLoopPrintableHtml(rec: GradeLoopRecord): string {
  const meta = GRADE_LOOP_PRESETS[rec.preset];
  const rows = rec.boqItems
    .map(
      (it) => `<tr>
        <td>${it.code}</td>
        <td>${it.label}</td>
        <td>${it.qty.toLocaleString('fa-IR')}</td>
        <td>${it.unit}</td>
        <td>${it.unitCostMillionToman.toLocaleString('fa-IR')}</td>
        <td><b>${it.totalMillionToman.toLocaleString('fa-IR')}</b></td>
      </tr>`,
    )
    .join('');
  const steps = rec.execPlanSteps.map((s) => `<li>${s}</li>`).join('');
  const tips = rec.recommendations.map((t) => `<li>${t}</li>`).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>پلان اجرایی — ${rec.name}</title>
<style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px;color:#0f172a;line-height:1.7}
table{width:100%;border-collapse:collapse;margin:14px 0;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:right}
th{background:#f1f5f9}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}.card{border:1px solid #cbd5e1;border-radius:8px;padding:8px;font-size:12px;background:#f8fafc}</style></head><body>
<h2>پلان اجرایی و جزئیات اندازه: ${rec.name}</h2>
<p>الگو: <b>${meta.label}</b> · وضعیت: <b>${rec.enabled ? 'فعال' : 'غیرفعال (مقایسه A/B)'}</b> · تاریخ ثبت: ${rec.createdAtIso.slice(0, 10)}</p>
<div class="grid">
  <div class="card">طول کل مسیر<br><b>${rec.lengthM} متر</b></div>
  <div class="card">عرض مفید<br><b>${rec.widthM} متر</b></div>
  <div class="card">شعاع طراحی<br><b>R = ${rec.radiusM} متر</b></div>
  <div class="card">شیب طولی<br><b>${rec.gradePct}%</b></div>
  <div class="card">ارتفاع آزاد<br><b>${rec.clearanceM} متر</b></div>
  <div class="card">طول دهانه/دیوار<br><b>${rec.portalLengthM} متر</b></div>
  <div class="card">تراز شروع → پایان<br><b>${rec.fromElev} → ${rec.toElev}</b></div>
  <div class="card">جمع برآورد<br><b>${rec.boqTotalMillionToman.toLocaleString('fa-IR')} م.تومان</b></div>
</div>
<h3>جدول متره و برآورد هزینه (BoQ)</h3>
<table><thead><tr><th>کد</th><th>شرح آیتم</th><th>مقدار</th><th>واحد</th><th>نرخ واحد (م.ت)</th><th>جمع (م.ت)</th></tr></thead><tbody>${rows}</tbody></table>
<h3>مراحل اجرای کارگاهی و کنترل کیفیت</h3><ol>${steps}</ol>
<h3>پیشنهادات فنی و ایمنی</h3><ul>${tips}</ul>
</body></html>`;
}
