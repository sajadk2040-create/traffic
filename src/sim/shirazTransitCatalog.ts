import { createOrUpdateCustomTransitRoute, extractLineNumber } from './transit';
import type { Point2D, ShirazNetwork, TransitMode } from './types';

export interface ShirazCatalogRouteDef {
  id: string;
  mode: TransitMode;
  lineNumber: string;
  name: string;
  color: string;
  headwayMin: number;
  dwellSec?: number;
  /** Real node IDs from `buildShirazFullScenario()` in order */
  nodeIds: string[];
  /** Real Shiraz station/stop names corresponding to the route corridor */
  stopNames: string[];
  /** Transparency note citing source or marking editable corridor approximation */
  sourceNote: string;
}

/**
 * Real public Shiraz transit lines compiled from:
 * - Shiraz Bus Organization public route list (https://shz.ir/bus-lines & Wikipedia)
 * - Shiraz Metro Line 1 & active Line 2 stations (Wikipedia / Digikala Mag 1405)
 * - Representative editable main trunk corridors for shared taxis
 *
 * Every loaded line is inserted directly into `net.transitRoutes` / `net.transitStops`
 * so planners can edit, reorder, rename, add/remove stops, change colors/headways, or delete lines.
 */
export const SHIRAZ_REAL_TRANSIT_CATALOG: ShirazCatalogRouteDef[] = [
  // ==================== METRO (Active Lines 1 & 2) ====================
  {
    id: 'shz_metro_1',
    mode: 'metro',
    lineNumber: 'M1',
    name: 'خط ۱ مترو (احسان ↔ شهید دستغیب / فرودگاه)',
    color: '#dc2626',
    headwayMin: 8,
    dwellSec: 25,
    nodeIds: [
      'n_ehsan', 'n_shariati', 'n_mirza', 'n_shahed', 'n_qasrodasht',
      'n_motahari', 'n_avini', 'n_namazi', 'n_setad', 'n_shahrdari',
      'n_vakil', 'n_valiasr', 'n_kaveh', 'n_fazilat', 'n_razi',
      'n_ghadir', 'n_janbazan', 'n_forsat', 'n_dastgheyb',
    ],
    stopNames: [
      'احسان', 'دکتر شریعتی', 'میرزای شیرازی', 'شاهد', 'قصردشت',
      'شهید مطهری', 'شهید آوینی', 'نمازی', 'امام حسین (ستاد)', 'زندیه',
      'وکیل‌الرعایا', 'میدان ولی‌عصر', 'کاوه', 'فضیلت', 'رازی',
      'غدیر', 'جانبازان', 'فرصت شیرازی', 'شهید دستغیب',
    ],
    sourceNote: 'ایستگاه‌های فعال خط ۱ مترو شیراز (ویکی‌پدیا / دیجی‌کالا مگ ۱۴۰۵)',
  },
  {
    id: 'shz_metro_2',
    mode: 'metro',
    lineNumber: 'M2',
    name: 'خط ۲ مترو — بخش فعال (قهرمانان ↔ امام حسین)',
    color: '#b91c1c',
    headwayMin: 12,
    dwellSec: 25,
    nodeIds: ['n_ghahremanan', 'n_adelabad', 'n_500dastgah', 'n_basij', 'n_esteghlal', 'n_setad'],
    stopNames: ['قهرمانان', 'شهدای عادل‌آباد', 'دولت / رحمت', 'بسیج (امیرکبیر)', 'استقلال', 'امام حسین (ستاد)'],
    sourceNote: 'بخش فعال خط ۲ مترو شیراز با احتساب ایستگاه استقلال (فروردین ۱۴۰۵)',
  },

  // ==================== BUS (16 Real Shiraz Bus Lines) ====================
  {
    id: 'shz_bus_80',
    mode: 'bus',
    lineNumber: '80',
    name: 'خط ۸۰ (پایانه نمازی ↔ فرزدقی)',
    color: '#2563eb',
    headwayMin: 8,
    nodeIds: ['n_namazi', 'n_mollasadra', 'n_kholdbarin', 'n_besat', 'n_deraki', 'n_adelabad'],
    stopNames: ['پایانه نمازی', 'چهارراه ملاصدرا', 'لشکری / هوابرد', 'بهزیستی / درکی', 'سر سراج', 'فرزدقی'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/80 (قابل ویرایش)',
  },
  {
    id: 'shz_bus_71',
    mode: 'bus',
    lineNumber: '71',
    name: 'خط ۷۱ (پایانه ولی‌عصر ↔ شاهچراغ ↔ پایانه نمازی)',
    color: '#0284c7',
    headwayMin: 9,
    nodeIds: ['n_valiasr', 'n_vakil', 'n_kazeroun', 'n_esteghlal', 'n_setad', 'n_namazi'],
    stopNames: ['پایانه ولی‌عصر', 'لطفعلی‌خان / مصدق', 'سه راه احمدی / مشیر', 'پارامونت / مشیر فاطمی', 'علوم پزشکی', 'پایانه نمازی'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/71 (قابل ویرایش)',
  },
  {
    id: 'shz_bus_70',
    mode: 'bus',
    lineNumber: '70',
    name: 'خط ۷۰ (پایانه ولی‌عصر ↔ دروازه سعدی ↔ پایانه نمازی)',
    color: '#0369a1',
    headwayMin: 8,
    nodeIds: ['n_valiasr', 'n_esfahangate', 'n_shahrdari', 'n_setad', 'n_namazi'],
    stopNames: ['پایانه ولی‌عصر', 'دروازه سعدی / بهارستان', 'چهارراه زند / آریانا', 'میدان امام حسین (ستاد)', 'پایانه نمازی'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/70 (قابل ویرایش)',
  },
  {
    id: 'shz_bus_26',
    mode: 'bus',
    lineNumber: '26',
    name: 'خط ۲۶ (پایانه شهید دستغیب ↔ شهرک دستغیب)',
    color: '#1d4ed8',
    headwayMin: 12,
    nodeIds: ['n_kazeroun', 'n_500dastgah', 'n_ghadir', 'n_janbazan'],
    stopNames: ['پایانه شهید دستغیب', 'شاهزاده قاسم / حسینی', 'سه راه دارالرحمه', 'شهرک دستغیب'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (مسیر تقریبی روی گراف)',
  },
  {
    id: 'shz_bus_31',
    mode: 'bus',
    lineNumber: '31',
    name: 'خط ۳۱ (پایانه شهید دستغیب ↔ قلعه شاهزاده بیگم)',
    color: '#4338ca',
    headwayMin: 14,
    nodeIds: ['n_kazeroun', 'n_fazilat', 'n_razi', 'n_forsat'],
    stopNames: ['پایانه شهید دستغیب', 'شاهزاده قاسم / آستانه', 'هلال احمر / دلاوران بسیج', 'قلعه شاهزاده بیگم'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/31 (مسیر تقریبی روی گراف)',
  },
  {
    id: 'shz_bus_33',
    mode: 'bus',
    lineNumber: '33',
    name: 'خط ۳۳ (پایانه شهید دستغیب ↔ کوشک میدان)',
    color: '#4f46e5',
    headwayMin: 13,
    nodeIds: ['n_kazeroun', 'n_500dastgah', 'n_adelabad'],
    stopNames: ['پایانه شهید دستغیب', 'سه راه شیشه‌گری', 'کوشک میدان'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (مسیر تقریبی روی گراف)',
  },
  {
    id: 'shz_bus_35',
    mode: 'bus',
    lineNumber: '35',
    name: 'خط ۳۵ (پایانه شهید دستغیب ↔ چهارراه لشکری)',
    color: '#6366f1',
    headwayMin: 12,
    nodeIds: ['n_kazeroun', 'n_basij', 'n_500dastgah', 'n_deraki'],
    stopNames: ['پایانه شهید دستغیب', 'قاآنی جنوبی', 'بلوار رحمت', 'چهارراه لشکری'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },
  {
    id: 'shz_bus_36',
    mode: 'bus',
    lineNumber: '36',
    name: 'خط ۳۶ (پایانه قصردشت ↔ شهرک بزین)',
    color: '#0891b2',
    headwayMin: 14,
    nodeIds: ['n_qasrodasht', 'n_sanaye', 'n_mirza', 'n_tachara', 'n_beheshti'],
    stopNames: ['پایانه قصردشت', 'میدان صنایع', 'میرزای شیرازی', 'تقاطع تاچارا', 'شهرک بزین'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },
  {
    id: 'shz_bus_72',
    mode: 'bus',
    lineNumber: '72',
    name: 'خط ۷۲ (پایانه ولی‌عصر ↔ بلوار جانبازان)',
    color: '#0e7490',
    headwayMin: 12,
    nodeIds: ['n_valiasr', 'n_kazeroun', 'n_kaveh', 'n_ghadir', 'n_janbazan'],
    stopNames: ['پایانه ولی‌عصر', 'دروازه کازرون', 'چهارراه دلگشا', 'پل پرویزی', 'خیابان جانبازان'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },
  {
    id: 'shz_bus_73',
    mode: 'bus',
    lineNumber: '73',
    name: 'خط ۷۳ (میدان کلبه ↔ خوابگاه ارم)',
    color: '#0f766e',
    headwayMin: 10,
    nodeIds: ['n_hafttanan', 'n_hafezieh', 'n_atlasi', 'n_azadi', 'n_eram'],
    stopNames: ['میدان کلبه', 'چهارراه حافظیه', 'میدان اطلسی', 'پل باغ صفا / آزادی', 'خوابگاه ارم'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },
  {
    id: 'shz_bus_91',
    mode: 'bus',
    lineNumber: '91',
    name: 'خط ۹۱ (پایانه نمازی ↔ باسکول نادر ↔ لشکری)',
    color: '#1e40af',
    headwayMin: 11,
    nodeIds: ['n_namazi', 'n_mollasadra', 'n_esteghlal', 'n_basij', 'n_deraki'],
    stopNames: ['پایانه نمازی', 'سر باغ شاه', 'باسکول نادر (استقلال)', 'چهارراه تحویلی', 'لشکری'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },
  {
    id: 'shz_bus_92',
    mode: 'bus',
    lineNumber: '92',
    name: 'خط ۹۲ (پایانه شهید دستغیب ↔ شهرک بهارستان)',
    color: '#3730a3',
    headwayMin: 13,
    nodeIds: ['n_kazeroun', 'n_basij', 'n_adelabad', 'n_ghahremanan'],
    stopNames: ['پایانه شهید دستغیب', 'دروازه کازرون / بسیج', 'بلوار عدالت', 'میدان قهرمانان / بهارستان'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/92 (قابل ویرایش)',
  },
  {
    id: 'shz_bus_96',
    mode: 'bus',
    lineNumber: '96',
    name: 'خط ۹۶ (پایانه قصردشت ↔ عفیف‌آباد ↔ پایانه شهید دستغیب)',
    color: '#2563eb',
    headwayMin: 10,
    nodeIds: ['n_qasrodasht', 'n_motahari', 'n_afifabad', 'n_mollasadra', 'n_esteghlal', 'n_kazeroun'],
    stopNames: ['پایانه قصردشت', 'مطهری / عفیف‌آباد', 'ملاصدرا', 'سه راه برق / سینما سعدی', 'پانزده خرداد', 'پایانه شهید دستغیب'],
    sourceNote: 'برگرفته از shz.ir/bus-lines/96 (قابل ویرایش)',
  },
  {
    id: 'shz_bus_24',
    mode: 'bus',
    lineNumber: '24',
    name: 'خط ۲۴ (میدان کلبه ↔ پایانه نمازی)',
    color: '#0d9488',
    headwayMin: 10,
    nodeIds: ['n_hafttanan', 'n_hafezieh', 'n_atlasi', 'n_setad', 'n_namazi'],
    stopNames: ['میدان کلبه', 'چهارراه حافظیه', 'میدان اطلسی', 'میدان امام حسین (ستاد)', 'پایانه نمازی'],
    sourceNote: 'برگرفته از ویکی‌پدیا اتوبوسرانی شیراز (قابل ویرایش)',
  },
  {
    id: 'shz_bus_68',
    mode: 'bus',
    lineNumber: '68',
    name: 'خط ۶۸ (پایانه نمازی ↔ بلوار امیرکبیر)',
    color: '#3b82f6',
    headwayMin: 11,
    nodeIds: ['n_namazi', 'n_kholdbarin', 'n_besat', 'n_basij', 'n_deraki'],
    stopNames: ['پایانه نمازی', 'خلدبرین', 'فلکه سنگی / بعثت', 'میدان بسیج', 'بلوار امیرکبیر / درکی'],
    sourceNote: 'برگرفته از ویکی‌پدیا اتوبوسرانی شیراز (قابل ویرایش)',
  },
  {
    id: 'shz_bus_196',
    mode: 'bus',
    lineNumber: '196',
    name: 'خط ۱۹۶ (پایانه ولی‌عصر ↔ سه راه برق ↔ قصردشت)',
    color: '#06b6d4',
    headwayMin: 10,
    nodeIds: ['n_valiasr', 'n_kazeroun', 'n_esteghlal', 'n_mollasadra', 'n_motahari', 'n_qasrodasht'],
    stopNames: ['پایانه ولی‌عصر', 'سه راه احمدی', 'سه راه برق', 'زرگری (مطهری)', 'پایانه قصردشت'],
    sourceNote: 'برگرفته از shz.ir/bus-lines (قابل ویرایش)',
  },

  // ==================== SHARED TAXI (Main Editable Trunk Corridors) ====================
  {
    id: 'shz_taxi_1',
    mode: 'shared_taxi',
    lineNumber: 'T1',
    name: 'تاکسی خطی ۱ (نمازی ↔ زند ↔ ولی‌عصر)',
    color: '#ca8a04',
    headwayMin: 3,
    nodeIds: ['n_namazi', 'n_setad', 'n_shahrdari', 'n_vakil', 'n_valiasr'],
    stopNames: ['پایانه نمازی', 'ستاد', 'شهرداری (شهدا)', 'وکیل‌الرعایا', 'ولی‌عصر'],
    sourceNote: 'الگوی کریدور اصلی قابل ویرایش تاکسی خطی شیراز',
  },
  {
    id: 'shz_taxi_2',
    mode: 'shared_taxi',
    lineNumber: 'T2',
    name: 'تاکسی خطی ۲ (قصردشت ↔ زرگری ↔ نمازی)',
    color: '#eab308',
    headwayMin: 4,
    nodeIds: ['n_qasrodasht', 'n_motahari', 'n_avini', 'n_namazi'],
    stopNames: ['میدان قصردشت', 'پل زرگری', 'آوینی / خلیلی', 'میدان نمازی'],
    sourceNote: 'الگوی کریدور اصلی قابل ویرایش تاکسی خطی شیراز',
  },
  {
    id: 'shz_taxi_3',
    mode: 'shared_taxi',
    lineNumber: 'T3',
    name: 'تاکسی خطی ۳ (احسان ↔ فرهنگ‌شهر ↔ معلم)',
    color: '#d97706',
    headwayMin: 4,
    nodeIds: ['n_ehsan', 'n_moallem', 'n_qodousi_w', 'n_sattarkhan'],
    stopNames: ['میدان احسان', 'فرهنگ‌شهر / معلم', 'قدوسی غربی', 'ستارخان'],
    sourceNote: 'الگوی کریدور اصلی قابل ویرایش تاکسی خطی شیراز',
  },
  {
    id: 'shz_taxi_4',
    mode: 'shared_taxi',
    lineNumber: 'T4',
    name: 'تاکسی خطی ۴ (ولی‌عصر ↔ مدرس ↔ فرودگاه)',
    color: '#f59e0b',
    headwayMin: 5,
    nodeIds: ['n_valiasr', 'n_kaveh', 'n_ghadir', 'n_janbazan', 'n_dastgheyb'],
    stopNames: ['میدان ولی‌عصر', 'کاوه', 'غدیر', 'جانبازان', 'میدان الله (فرودگاه)'],
    sourceNote: 'الگوی کریدور اصلی قابل ویرایش تاکسی خطی شیراز',
  },
  {
    id: 'shz_taxi_5',
    mode: 'shared_taxi',
    lineNumber: 'T5',
    name: 'تاکسی خطی ۵ (کلبه ↔ اطلسی ↔ آزادی ↔ نمازی)',
    color: '#a16207',
    headwayMin: 4,
    nodeIds: ['n_hafttanan', 'n_atlasi', 'n_azadi', 'n_daneshjoo', 'n_namazi'],
    stopNames: ['کلبه (هفت‌تنان)', 'اطلسی', 'آزادی (گاز)', 'دانشجو', 'میدان نمازی'],
    sourceNote: 'الگوی کریدور اصلی قابل ویرایش تاکسی خطی شیراز',
  },
];

/**
 * Loads the editable Shiraz metro, bus & shared-taxi catalog onto the network.
 * Snaps every route along real road edges using the existing Dijkstra road-snapper.
 * Removes previous `shz_*` catalog entries before re-inserting so re-running stays clean
 * while preserving user-drawn custom routes (unless edited directly).
 */
export function loadShirazRealTransitCatalog(
  net: ShirazNetwork,
  opts?: { modes?: TransitMode[]; clearDemo?: boolean }
): { routesAdded: number; stopsAdded: number; skippedNoNode: string[] } {
  const allowedModes = opts?.modes ? new Set(opts.modes) : null;
  if (!net.transitRoutes) net.transitRoutes = {};
  if (!net.transitStops) net.transitStops = {};

  if (opts?.clearDemo !== false) {
    for (const [rid, r] of Object.entries(net.transitRoutes)) {
      if (r.isDemo || rid.startsWith('shz_')) delete net.transitRoutes[rid];
    }
    for (const [sid, s] of Object.entries(net.transitStops)) {
      if (s.isDemo || (s.routeIds && s.routeIds.length > 0 && s.routeIds.every((id) => id.startsWith('shz_')))) {
        delete net.transitStops[sid];
      }
    }
  }

  let routesAdded = 0;
  let stopsAdded = 0;
  const skippedNoNode: string[] = [];

  for (const def of SHIRAZ_REAL_TRANSIT_CATALOG) {
    if (allowedModes && !allowedModes.has(def.mode)) continue;
    const waypoints: Point2D[] = [];
    const names: string[] = [];
    def.nodeIds.forEach((nid, i) => {
      const node = net.nodes[nid];
      if (node) {
        waypoints.push({ x: node.x, y: node.y });
        names.push(def.stopNames[i] ?? node.label ?? `ایستگاه ${def.lineNumber}-${i + 1}`);
      }
    });
    if (waypoints.length < 2) {
      skippedNoNode.push(extractLineNumber({ id: def.id, name: def.name, mode: def.mode, lineNumber: def.lineNumber, points: [], headwayMin: def.headwayMin, capacity: 70, enabled: true }));
      continue;
    }

    const built = createOrUpdateCustomTransitRoute(net, {
      id: def.id,
      mode: def.mode,
      lineNumber: def.lineNumber,
      name: def.name,
      color: def.color,
      headwayMin: def.headwayMin,
      dwellSec: def.dwellSec,
      waypoints,
      stopNames: names,
    });
    if (!built) continue;
    built.route.notes = def.sourceNote;
    routesAdded++;
    stopsAdded += built.stopsCreated;
  }

  // Default to corridor thickness mode when loading 10+ overlapping lines so the map stays super readable!
  if (routesAdded >= 10 && !net.transitRenderMode) {
    net.transitRenderMode = 'corridor_thickness';
  }
  return { routesAdded, stopsAdded, skippedNoNode };
}
