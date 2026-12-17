import { getEdgeCurve } from './geometry';
import type { BatchOptimizationResult } from './transitOptimizer';
import { ASPHALT_DISTRESS_META, type RoadEdge, type ShirazNetwork } from './types';

export type BoqCategory =
  | 'markings'
  | 'directional_signs'
  | 'traffic_signs'
  | 'delineators_safety'
  | 'workzone_temp'
  | 'lighting_its'
  | 'civil_pavement';

export const BOQ_CATEGORY_META: Record<BoqCategory, { label: string }> = {
  markings: { label: 'خط‌کشی معابر و رنگ‌آمیزی' },
  directional_signs: { label: 'تابلوهای راهنمای مسیر و اطلاعاتی' },
  traffic_signs: { label: 'تابلوهای انتظامی، اخطاری و قوس' },
  delineators_safety: { label: 'استوانه، کله‌قندی، چشم‌گربه‌ای و تجهیزات ایمنی' },
  workzone_temp: { label: 'ایمن‌سازی موقت کارگاه و حفاری' },
  lighting_its: { label: 'روشنایی معابر' },
  civil_pavement: { label: 'آسفالت، زهکشی و رفع موانع دید' },
};

export type BoqItemKind =
  | 'lane_marking_thermo'
  | 'lane_marking_cold'
  | 'lane_marking_two_part'
  | 'no_stopping_yellow'
  | 'crosswalk_zebra_thermo'
  | 'road_text_marking'
  | 'stop_line_marking'
  | 'curb_painting'
  | 'reflective_curb'
  | 'speed_bump_paint'
  | 'directional_sign_overhead'
  | 'directional_sign_post'
  | 'regulatory_sign_post'
  | 'warning_sign_post'
  | 'chevron_sign'
  | 'cat_eyes'
  | 'cat_eyes_solar'
  | 'plastic_bollard'
  | 'flexible_cylinder'
  | 'traffic_cone'
  | 'rubber_speed_hump'
  | 'rumble_strip_thermo'
  | 'convex_mirror'
  | 'ped_guardrail'
  | 'new_jersey_barrier'
  | 'solar_flashing_beacon'
  | 'scaffolding_barricade'
  | 'street_light_led'
  | 'street_light_repair'
  | 'asphalt_patch'
  | 'asphalt_resurface'
  | 'drain_cleaning'
  | 'sightline_trimming'
  | 'tow_away_sign_post'
  | 'ped_overpass_steel'
  | 'overpass_escalator'
  | 'billboard_structure'
  | 'urban_led_wall'
  | 'vms_traffic_sign'
  | 'crane_night_shift'
  | 'drainage_channel_body'
  | 'drainage_grate_panel';

export interface BoqRateSpec {
  kind: BoqItemKind;
  /** Indicative internal reference code (maps cleanly to official municipal price books) */
  code: string;
  category: BoqCategory;
  label: string;
  /** Short technical specification shown in print reports & exports */
  spec: string;
  unit: 'متر' | 'عدد' | 'پایه' | 'مترمربع';
  /** Indicative unit cost (Toman) incl. base materials */
  materialCostToman: number;
  /** Labor cost per unit (Toman) */
  laborCostToman: number;
  /** Machinery, epoxy, sprayer & work-zone traffic control per unit (Toman) */
  equipmentCostToman: number;
  /** Material waste allowance % (default 0–8) */
  wasteFactorPct: number;
  /** Typical service life (months) for annual lifecycle maintenance (LCC) estimate */
  usefulLifeMonths: number;
  /** Typical crew size working simultaneously */
  crewSize: number;
  /** Daily output per single crew (units / 8-hour shift) */
  dailyOutputPerCrew: number;
}

/**
 * Indicative Shiraz municipal unit price & productivity catalog (Toman per meter / unit / pole / m²).
 * NOTE: Values are editable diagnostic defaults — import your official yearly municipal/plan-org CSV/JSON
 * in SafetyPanel for contractual tendering.
 */
export const BOQ_UNIT_RATES: Record<BoqItemKind, BoqRateSpec> = {
  // === 1. Road Markings & Curbs ===
  lane_marking_thermo: {
    kind: 'lane_marking_thermo',
    code: 'TR-MK-01',
    category: 'markings',
    label: 'خط‌کشی ترموپلاست گرم معبر (سفید)',
    spec: 'ضخامت ۳mm با گلاسبید بازتابی',
    unit: 'متر',
    materialCostToman: 95000,
    laborCostToman: 35000,
    equipmentCostToman: 25000,
    wasteFactorPct: 5,
    usefulLifeMonths: 24,
    crewSize: 4,
    dailyOutputPerCrew: 600,
  },
  lane_marking_cold: {
    kind: 'lane_marking_cold',
    code: 'TR-MK-02',
    category: 'markings',
    label: 'خط‌کشی رنگ ترافیکی سرد (آکریلیک)',
    spec: 'ضخامت ۰.۶mm برای معابر کم‌تردد و بازآرایی فصلی',
    unit: 'متر',
    materialCostToman: 42000,
    laborCostToman: 24000,
    equipmentCostToman: 16000,
    wasteFactorPct: 6,
    usefulLifeMonths: 8,
    crewSize: 3,
    dailyOutputPerCrew: 900,
  },
  lane_marking_two_part: {
    kind: 'lane_marking_two_part',
    code: 'TR-MK-03',
    category: 'markings',
    label: 'خط‌کشی دوجزئی برجسته (کولدپلاستیک)',
    spec: 'ضخامت ۴mm ضدسایش ویژه بزرگراه و خطوط پرتردد',
    unit: 'متر',
    materialCostToman: 185000,
    laborCostToman: 55000,
    equipmentCostToman: 45000,
    wasteFactorPct: 4,
    usefulLifeMonths: 36,
    crewSize: 4,
    dailyOutputPerCrew: 320,
  },
  no_stopping_yellow: {
    kind: 'no_stopping_yellow',
    code: 'TR-MK-04',
    category: 'markings',
    label: 'خط‌کشی زرد دوبل ممنوعیت توقف',
    spec: 'رنگ ترموپلاست زرد مقاوم به UV',
    unit: 'متر',
    materialCostToman: 120000,
    laborCostToman: 42000,
    equipmentCostToman: 28000,
    wasteFactorPct: 5,
    usefulLifeMonths: 18,
    crewSize: 3,
    dailyOutputPerCrew: 450,
  },
  crosswalk_zebra_thermo: {
    kind: 'crosswalk_zebra_thermo',
    code: 'TR-MK-05',
    category: 'markings',
    label: 'خط‌کشی عابر پیاده زبرا (ترموپلاست/دوجزئی)',
    spec: 'نوارهای ۵۰cm ضدلغزش با گلاسبید شبانه',
    unit: 'مترمربع',
    materialCostToman: 390000,
    laborCostToman: 145000,
    equipmentCostToman: 95000,
    wasteFactorPct: 5,
    usefulLifeMonths: 18,
    crewSize: 4,
    dailyOutputPerCrew: 55,
  },
  road_text_marking: {
    kind: 'road_text_marking',
    code: 'TR-MK-06',
    category: 'markings',
    label: 'خط‌کشی متن هشداری/پیکان («آهسته»، «مدرسه»، فلش)',
    spec: 'شابلون استاندارد دوجزئی روی آسفالت',
    unit: 'عدد',
    materialCostToman: 880000,
    laborCostToman: 320000,
    equipmentCostToman: 190000,
    wasteFactorPct: 4,
    usefulLifeMonths: 18,
    crewSize: 3,
    dailyOutputPerCrew: 12,
  },
  stop_line_marking: {
    kind: 'stop_line_marking',
    code: 'TR-MK-07',
    category: 'markings',
    label: 'خط ایست عرضی / هاشور باکس زرد تقاطع',
    spec: 'عرض خط ۴۰cm ترموپلاست گرم',
    unit: 'متر',
    materialCostToman: 165000,
    laborCostToman: 52000,
    equipmentCostToman: 33000,
    wasteFactorPct: 5,
    usefulLifeMonths: 18,
    crewSize: 3,
    dailyOutputPerCrew: 250,
  },
  curb_painting: {
    kind: 'curb_painting',
    code: 'TR-MK-08',
    category: 'markings',
    label: 'رنگ‌آمیزی و شست‌وشوی جدول',
    spec: 'واترجت + ۲ دست رنگ آکریلیک جدولی',
    unit: 'متر',
    materialCostToman: 65000,
    laborCostToman: 48000,
    equipmentCostToman: 17000,
    wasteFactorPct: 6,
    usefulLifeMonths: 12,
    crewSize: 4,
    dailyOutputPerCrew: 320,
  },
  reflective_curb: {
    kind: 'reflective_curb',
    code: 'TR-MK-09',
    category: 'markings',
    label: 'شب‌نمای جدول / کانیو',
    spec: 'رنگ شب‌نما یا شبرنگ لانه‌زنبوری مقاوم در برابر شست‌وشو',
    unit: 'متر',
    materialCostToman: 85000,
    laborCostToman: 28000,
    equipmentCostToman: 15000,
    wasteFactorPct: 4,
    usefulLifeMonths: 18,
    crewSize: 2,
    dailyOutputPerCrew: 400,
  },
  speed_bump_paint: {
    kind: 'speed_bump_paint',
    code: 'TR-MK-10',
    category: 'markings',
    label: 'رنگ‌آمیزی سرعت‌گیر آسفالتی',
    spec: 'الگوی شطرنجی زرد/مشکی دوجزئی بازتابی',
    unit: 'عدد',
    materialCostToman: 1450000,
    laborCostToman: 550000,
    equipmentCostToman: 320000,
    wasteFactorPct: 5,
    usefulLifeMonths: 12,
    crewSize: 3,
    dailyOutputPerCrew: 6,
  },

  // === 2. Directional & Overhead Guidance Signs ===
  directional_sign_overhead: {
    kind: 'directional_sign_overhead',
    code: 'TR-DS-01',
    category: 'directional_signs',
    label: 'تابلو راهنمای مسیر دروازه‌ای / پرچمی (با سازه)',
    spec: 'ورق آلومینیوم ۲mm + شبرنگ Diamond Grade + پایه/فونداسیون',
    unit: 'مترمربع',
    materialCostToman: 14800000,
    laborCostToman: 2900000,
    equipmentCostToman: 3400000,
    wasteFactorPct: 3,
    usefulLifeMonths: 96,
    crewSize: 5,
    dailyOutputPerCrew: 6,
  },
  directional_sign_post: {
    kind: 'directional_sign_post',
    code: 'TR-DS-02',
    category: 'directional_signs',
    label: 'تابلو راهنمای مسیر و نام معبر (پایه‌دار)',
    spec: 'ورق گالوانیزه/آلومینیوم + شبرنگ HIP دوزبانه',
    unit: 'مترمربع',
    materialCostToman: 5600000,
    laborCostToman: 1150000,
    equipmentCostToman: 950000,
    wasteFactorPct: 3,
    usefulLifeMonths: 72,
    crewSize: 3,
    dailyOutputPerCrew: 10,
  },

  // === 3. Regulatory, Warning & Curve Signs ===
  regulatory_sign_post: {
    kind: 'regulatory_sign_post',
    code: 'TR-SG-01',
    category: 'traffic_signs',
    label: 'تابلو انتظامی (توقف/ممنوع/یک‌طرفه/سرعت) با پایه',
    spec: 'قطر ۶۰–۹۰cm + شبرنگ HIP + لوله گالوانیزه و فونداسیون',
    unit: 'عدد',
    materialCostToman: 2450000,
    laborCostToman: 520000,
    equipmentCostToman: 360000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 2,
    dailyOutputPerCrew: 12,
  },
  warning_sign_post: {
    kind: 'warning_sign_post',
    code: 'TR-SG-02',
    category: 'traffic_signs',
    label: 'تابلو اخطاری / مدرسه / انحراف مسیر با پایه',
    spec: 'مثلثی ۹۰cm شبرنگ HIP فلورسنت + پایه گالوانیزه',
    unit: 'عدد',
    materialCostToman: 2650000,
    laborCostToman: 540000,
    equipmentCostToman: 380000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 2,
    dailyOutputPerCrew: 12,
  },
  chevron_sign: {
    kind: 'chevron_sign',
    code: 'TR-SG-03',
    category: 'traffic_signs',
    label: 'تابلو جهت‌نمای قوس (شورون)',
    spec: 'ابعاد ۴۰×۶۰cm شبرنگ HIP بازتابی + بست و پایه',
    unit: 'عدد',
    materialCostToman: 1850000,
    laborCostToman: 380000,
    equipmentCostToman: 240000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 2,
    dailyOutputPerCrew: 14,
  },

  // === 4. Delineators, Flexible Cylinders, Cones & Cat's Eyes ===
  cat_eyes: {
    kind: 'cat_eyes',
    code: 'TR-DL-01',
    category: 'delineators_safety',
    label: 'چشم‌گربه‌ای شب‌نما (پلیمری/سرامیکی)',
    spec: 'چسب اپوکسی دوجزئی + لنز دوطرفه مقاوم در برابر فشار',
    unit: 'عدد',
    materialCostToman: 240000,
    laborCostToman: 85000,
    equipmentCostToman: 45000,
    wasteFactorPct: 3,
    usefulLifeMonths: 24,
    crewSize: 3,
    dailyOutputPerCrew: 120,
  },
  cat_eyes_solar: {
    kind: 'cat_eyes_solar',
    code: 'TR-DL-02',
    category: 'delineators_safety',
    label: 'چشم‌گربه‌ای خورشیدی LED فعال',
    spec: 'آلومینیومی IP68 ویژه قوس، زیرگذر و عابر پیاده',
    unit: 'عدد',
    materialCostToman: 920000,
    laborCostToman: 165000,
    equipmentCostToman: 85000,
    wasteFactorPct: 2,
    usefulLifeMonths: 36,
    crewSize: 3,
    dailyOutputPerCrew: 65,
  },
  plastic_bollard: {
    kind: 'plastic_bollard',
    code: 'TR-DL-03',
    category: 'delineators_safety',
    label: 'جداکننده پلاستیکی / بولارد خط ویژه BRT',
    spec: 'مقاوم به ضربه با نوار شبرنگ و نصب رولپلاک',
    unit: 'عدد',
    materialCostToman: 980000,
    laborCostToman: 210000,
    equipmentCostToman: 140000,
    wasteFactorPct: 3,
    usefulLifeMonths: 18,
    crewSize: 4,
    dailyOutputPerCrew: 65,
  },
  flexible_cylinder: {
    kind: 'flexible_cylinder',
    code: 'TR-DL-04',
    category: 'delineators_safety',
    label: 'استوانه ترافیکی فلکسی/فنری (نوار شبرنگ)',
    spec: 'پلی‌یورتان ارتفاع ۷۵cm با ۳ رولپلاک انکربولت',
    unit: 'عدد',
    materialCostToman: 540000,
    laborCostToman: 145000,
    equipmentCostToman: 75000,
    wasteFactorPct: 4,
    usefulLifeMonths: 12,
    crewSize: 2,
    dailyOutputPerCrew: 80,
  },
  traffic_cone: {
    kind: 'traffic_cone',
    code: 'TR-DL-05',
    category: 'delineators_safety',
    label: 'کله‌قندی ترافیکی PVC شب‌نما (پایه سنگین)',
    spec: 'ارتفاع ۷۵cm دو نوار شبرنگ مقاوم به باد و UV',
    unit: 'عدد',
    materialCostToman: 480000,
    laborCostToman: 35000,
    equipmentCostToman: 25000,
    wasteFactorPct: 5,
    usefulLifeMonths: 18,
    crewSize: 2,
    dailyOutputPerCrew: 200,
  },
  rubber_speed_hump: {
    kind: 'rubber_speed_hump',
    code: 'TR-DL-06',
    category: 'delineators_safety',
    label: 'احداث و نصب سرعت‌گیر لاستیکی مدولار',
    spec: 'لاستیک فشرده با لنز بازتابی و پیچ مهاری',
    unit: 'متر',
    materialCostToman: 2400000,
    laborCostToman: 480000,
    equipmentCostToman: 260000,
    wasteFactorPct: 2,
    usefulLifeMonths: 36,
    crewSize: 3,
    dailyOutputPerCrew: 24,
  },
  rumble_strip_thermo: {
    kind: 'rumble_strip_thermo',
    code: 'TR-DL-07',
    category: 'delineators_safety',
    label: 'نوار لرزاننده عرضی / شانه‌ای (Rumble Strip)',
    spec: 'دوجزئی برجسته ۵mm برای هشدار صوتی و ارتعاشی',
    unit: 'متر',
    materialCostToman: 340000,
    laborCostToman: 125000,
    equipmentCostToman: 95000,
    wasteFactorPct: 5,
    usefulLifeMonths: 30,
    crewSize: 3,
    dailyOutputPerCrew: 140,
  },
  convex_mirror: {
    kind: 'convex_mirror',
    code: 'TR-DL-08',
    category: 'delineators_safety',
    label: 'آینه محدب تقاطع و خروجی پارکینگ (۸۰cm)',
    spec: 'پلی‌کربنات نشکن با کلاهک ضدآفتاب و پایه',
    unit: 'عدد',
    materialCostToman: 3100000,
    laborCostToman: 520000,
    equipmentCostToman: 310000,
    wasteFactorPct: 2,
    usefulLifeMonths: 48,
    crewSize: 2,
    dailyOutputPerCrew: 8,
  },
  ped_guardrail: {
    kind: 'ped_guardrail',
    code: 'TR-DL-09',
    category: 'delineators_safety',
    label: 'نرده حائل عابر پیاده',
    spec: 'فولادی رنگ الکترواستاتیک + شبرنگ ردیفی',
    unit: 'متر',
    materialCostToman: 2150000,
    laborCostToman: 420000,
    equipmentCostToman: 280000,
    wasteFactorPct: 3,
    usefulLifeMonths: 72,
    crewSize: 4,
    dailyOutputPerCrew: 45,
  },

  // === 5. Temporary Work-Zone Safety ===
  new_jersey_barrier: {
    kind: 'new_jersey_barrier',
    code: 'TR-WZ-01',
    category: 'workzone_temp',
    label: 'نیوجرسی پلاستیکی/بتنی موقت کارگاهی',
    spec: 'بلوک مدولار ۱.۵m آب‌ریز یا بتنی با شبرنگ هشدار',
    unit: 'عدد',
    materialCostToman: 3800000,
    laborCostToman: 450000,
    equipmentCostToman: 780000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 4,
    dailyOutputPerCrew: 35,
  },
  solar_flashing_beacon: {
    kind: 'solar_flashing_beacon',
    code: 'TR-WZ-02',
    category: 'workzone_temp',
    label: 'چراغ چشمک‌زن خورشیدی هشدار کارگاه / میدان',
    spec: 'LED کهربایی دید ۸۰۰m با باتری خورشیدی',
    unit: 'عدد',
    materialCostToman: 2250000,
    laborCostToman: 340000,
    equipmentCostToman: 210000,
    wasteFactorPct: 2,
    usefulLifeMonths: 36,
    crewSize: 2,
    dailyOutputPerCrew: 20,
  },
  scaffolding_barricade: {
    kind: 'scaffolding_barricade',
    code: 'TR-WZ-03',
    category: 'workzone_temp',
    label: 'حفاظ ایمنی و داربست شب‌نمای کارگاه',
    spec: 'حصار خط‌کشی‌شده زرد/مشکی ویژه پیاده‌رو و حفاری',
    unit: 'متر',
    materialCostToman: 1650000,
    laborCostToman: 380000,
    equipmentCostToman: 240000,
    wasteFactorPct: 4,
    usefulLifeMonths: 24,
    crewSize: 3,
    dailyOutputPerCrew: 50,
  },

  // === 6. Street Lighting ===
  street_light_led: {
    kind: 'street_light_led',
    code: 'TR-LT-01',
    category: 'lighting_its',
    label: 'نصب پایه چراغ LED (کابل‌کشی و فونداسیون)',
    spec: 'پایه گالوانیزه ۹–۱۲m با چراغ LED کم‌مصرف',
    unit: 'پایه',
    materialCostToman: 22500000,
    laborCostToman: 4800000,
    equipmentCostToman: 3900000,
    wasteFactorPct: 3,
    usefulLifeMonths: 120,
    crewSize: 5,
    dailyOutputPerCrew: 4,
  },
  street_light_repair: {
    kind: 'street_light_repair',
    code: 'TR-LT-02',
    category: 'lighting_its',
    label: 'بازسازی/تعویض چراغ خاموش یا کم‌نور',
    spec: 'تعویض درایور/ماژول LED با بالابر',
    unit: 'پایه',
    materialCostToman: 6200000,
    laborCostToman: 1400000,
    equipmentCostToman: 1200000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 2,
    dailyOutputPerCrew: 10,
  },

  // === 7. Civil Pavement & Sightline ===
  asphalt_patch: {
    kind: 'asphalt_patch',
    code: 'TR-CV-01',
    category: 'civil_pavement',
    label: 'لکه‌گیری و آسفالت‌تراشی چاله/نشست',
    spec: 'تراش، تک‌کت و آسفالت گرم توپکا کوبیده‌شده',
    unit: 'مترمربع',
    materialCostToman: 680000,
    laborCostToman: 210000,
    equipmentCostToman: 290000,
    wasteFactorPct: 6,
    usefulLifeMonths: 36,
    crewSize: 5,
    dailyOutputPerCrew: 85,
  },
  asphalt_resurface: {
    kind: 'asphalt_resurface',
    code: 'TR-CV-02',
    category: 'civil_pavement',
    label: 'روکش کامل آسفالت گرم (فینیشر و غلتک)',
    spec: 'ضخامت ۵cm بیندر/توپکا ماشینی',
    unit: 'مترمربع',
    materialCostToman: 460000,
    laborCostToman: 95000,
    equipmentCostToman: 185000,
    wasteFactorPct: 5,
    usefulLifeMonths: 72,
    crewSize: 7,
    dailyOutputPerCrew: 650,
  },
  drain_cleaning: {
    kind: 'drain_cleaning',
    code: 'TR-CV-03',
    category: 'civil_pavement',
    label: 'لایروبی و بازگشایی دریچه کانیو آب‌رو',
    spec: 'تخلیه رسوب و شست‌وشوی پرفشار آب‌رو',
    unit: 'عدد',
    materialCostToman: 420000,
    laborCostToman: 650000,
    equipmentCostToman: 580000,
    wasteFactorPct: 0,
    usefulLifeMonths: 12,
    crewSize: 3,
    dailyOutputPerCrew: 12,
  },
  sightline_trimming: {
    kind: 'sightline_trimming',
    code: 'TR-CV-04',
    category: 'civil_pavement',
    label: 'هرس درخت / رفع مانع دید تابلو و چراغ',
    spec: 'آزادسازی مثلث دید تقاطع و جلوی تابلو/چراغ',
    unit: 'عدد',
    materialCostToman: 180000,
    laborCostToman: 520000,
    equipmentCostToman: 450000,
    wasteFactorPct: 0,
    usefulLifeMonths: 12,
    crewSize: 3,
    dailyOutputPerCrew: 10,
  },
  // === 8. Phase BT: Tow-Away Sign, Pedestrian Overpass, Billboard, Urban LED/VMS & Crane Shift ===
  tow_away_sign_post: {
    kind: 'tow_away_sign_post',
    code: 'TR-SG-04',
    category: 'traffic_signs',
    label: 'تابلوی «توقف مطلقاً ممنوع — حمل با جرثقیل» با پایه',
    spec: 'صفحه شبرنگ HIP قرمز/زرد + لوله گالوانیزه و فونداسیون',
    unit: 'عدد',
    materialCostToman: 2750000,
    laborCostToman: 560000,
    equipmentCostToman: 390000,
    wasteFactorPct: 2,
    usefulLifeMonths: 60,
    crewSize: 2,
    dailyOutputPerCrew: 10,
  },
  ped_overpass_steel: {
    kind: 'ped_overpass_steel',
    code: 'TR-ST-01',
    category: 'civil_pavement',
    label: 'احداث/مونتاژ سازه فلزی پل عابر پیاده (عرشه و پله)',
    spec: 'سازه فولادی ضدزنگ + عرشه ضدلغزش + ارتفاع آزاد حداقل ۵.۵m',
    unit: 'متر',
    materialCostToman: 145000000,
    laborCostToman: 32000000,
    equipmentCostToman: 28000000,
    wasteFactorPct: 3,
    usefulLifeMonths: 360,
    crewSize: 8,
    dailyOutputPerCrew: 2,
  },
  overpass_escalator: {
    kind: 'overpass_escalator',
    code: 'TR-ST-02',
    category: 'civil_pavement',
    label: 'تأمین و نصب پله‌برقی / آسانسور پل عابر پیاده',
    spec: 'مقاوم به شرایط فضای باز IP55 همراه با تابلو برق',
    unit: 'عدد',
    materialCostToman: 2150000000,
    laborCostToman: 195000000,
    equipmentCostToman: 140000000,
    wasteFactorPct: 0,
    usefulLifeMonths: 180,
    crewSize: 5,
    dailyOutputPerCrew: 1,
  },
  billboard_structure: {
    kind: 'billboard_structure',
    code: 'TR-AD-01',
    category: 'directional_signs',
    label: 'سازه بیلبورد / استرابورد تبلیغاتی با فونداسیون',
    spec: 'ورق و اسکلت مقاوم در برابر بار باد + نورپردازی LED',
    unit: 'مترمربع',
    materialCostToman: 18500000,
    laborCostToman: 3600000,
    equipmentCostToman: 4200000,
    wasteFactorPct: 3,
    usefulLifeMonths: 120,
    crewSize: 4,
    dailyOutputPerCrew: 8,
  },
  urban_led_wall: {
    kind: 'urban_led_wall',
    code: 'TR-AD-02',
    category: 'lighting_its',
    label: 'تلویزیون شهری LED تمام‌رنگی فضای باز',
    spec: 'کابینت P6/P10 + دیمر خودکار شبانه (سقف ۳۵٪) + برق سه‌فاز و UPS',
    unit: 'مترمربع',
    materialCostToman: 68000000,
    laborCostToman: 6800000,
    equipmentCostToman: 7400000,
    wasteFactorPct: 1,
    usefulLifeMonths: 72,
    crewSize: 4,
    dailyOutputPerCrew: 4,
  },
  vms_traffic_sign: {
    kind: 'vms_traffic_sign',
    code: 'TR-LT-03',
    category: 'lighting_its',
    label: 'تابلوی پیام‌متغیر ترافیکی (VMS) متصل به مرکز کنترل',
    spec: 'نمایشگر ضدتابش + فیبر/۴G + اتصال خودکار به حالت بحران',
    unit: 'عدد',
    materialCostToman: 420000000,
    laborCostToman: 38000000,
    equipmentCostToman: 45000000,
    wasteFactorPct: 0,
    usefulLifeMonths: 84,
    crewSize: 4,
    dailyOutputPerCrew: 1,
  },
  crane_night_shift: {
    kind: 'crane_night_shift',
    code: 'TR-WZ-04',
    category: 'workzone_temp',
    label: 'شیفت شبانه جرثقیل سنگین + ریگر + اسکورت و مسدودسازی',
    spec: '۲۲:۰۰ تا ۰۶:۰۰ شامل استقرار، پلیت زیر جک و مجوز ترافیکی',
    unit: 'عدد',
    materialCostToman: 0,
    laborCostToman: 12500000,
    equipmentCostToman: 65500000,
    wasteFactorPct: 0,
    usefulLifeMonths: 12,
    crewSize: 5,
    dailyOutputPerCrew: 1,
  },
  drainage_channel_body: {
    kind: 'drainage_channel_body',
    code: 'TR-CV-05',
    category: 'civil_pavement',
    label: 'بدنه کانال زهکشی آب‌های سطحی (بتن پلیمری/پیش‌ساخته با بتن پشت‌چین)',
    spec: 'مقطع U شکل + برش آسفالت، خاک‌برداری و بتن پشت‌چین C25',
    unit: 'متر',
    materialCostToman: 2250000,
    laborCostToman: 780000,
    equipmentCostToman: 620000,
    wasteFactorPct: 3,
    usefulLifeMonths: 300,
    crewSize: 5,
    dailyOutputPerCrew: 18,
  },
  drainage_grate_panel: {
    kind: 'drainage_grate_panel',
    code: 'TR-CV-06',
    category: 'civil_pavement',
    label: 'گریتینگ فلزی چدن داکتیل/گالوانیزه EN 124 (با پیچ ضدسرقت)',
    spec: 'کلاس C250/D400/E600 + ۴ پیچ قفلی استیل M12 در هر متر',
    unit: 'متر',
    materialCostToman: 3650000,
    laborCostToman: 540000,
    equipmentCostToman: 310000,
    wasteFactorPct: 2,
    usefulLifeMonths: 240,
    crewSize: 3,
    dailyOutputPerCrew: 45,
  },
};

const BOQ_RATES_STORAGE_KEY = 'shiraz_boq_rates_v1';

/** Returns effective unit rates merging built-in catalog with user edits saved in localStorage (zero data loss). */
export function getEffectiveBoqRates(): Record<BoqItemKind, BoqRateSpec> {
  const base: Record<BoqItemKind, BoqRateSpec> = {} as Record<BoqItemKind, BoqRateSpec>;
  for (const k of Object.keys(BOQ_UNIT_RATES) as BoqItemKind[]) {
    base[k] = { ...BOQ_UNIT_RATES[k] };
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(BOQ_RATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<BoqItemKind, Partial<BoqRateSpec>>>;
        (Object.keys(parsed) as BoqItemKind[]).forEach((k) => {
          if (base[k] && parsed[k]) {
            base[k] = { ...base[k], ...parsed[k] };
          }
        });
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return base;
}

export function saveCustomBoqRate(kind: BoqItemKind, patch: Partial<BoqRateSpec>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(BOQ_RATES_STORAGE_KEY);
    const cur = raw ? (JSON.parse(raw) as Record<string, Partial<BoqRateSpec>>) : {};
    cur[kind] = { ...(cur[kind] ?? {}), ...patch };
    localStorage.setItem(BOQ_RATES_STORAGE_KEY, JSON.stringify(cur));
  } catch {
    /* ignore storage errors */
  }
}

export function resetCustomBoqRates(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(BOQ_RATES_STORAGE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Exports the entire editable unit-price catalog as UTF-8 BOM Excel CSV for official yearly updates. */
export function exportBoqCatalogCsv(): string {
  const rates = getEffectiveBoqRates();
  const hdr = [
    'kind',
    'code',
    'category',
    'label',
    'spec',
    'unit',
    'materialCostToman',
    'laborCostToman',
    'equipmentCostToman',
    'wasteFactorPct',
    'usefulLifeMonths',
    'crewSize',
    'dailyOutputPerCrew',
  ];
  const rows = (Object.values(rates) as BoqRateSpec[]).map((r) =>
    [
      r.kind,
      r.code,
      r.category,
      r.label,
      r.spec,
      r.unit,
      r.materialCostToman,
      r.laborCostToman,
      r.equipmentCostToman,
      r.wasteFactorPct,
      r.usefulLifeMonths,
      r.crewSize,
      r.dailyOutputPerCrew,
    ]
      .map(csvCell)
      .join(','),
  );
  return '\uFEFF' + [hdr.join(','), ...rows].join('\n');
}

/** Imports updated unit prices from CSV (matches by `kind` or `code`); preserves untouched entries safely. */
export function importBoqCatalogCsv(rawCsv: string): { updatedCount: number; skippedCount: number } {
  const clean = rawCsv.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { updatedCount: 0, skippedCount: 0 };

  const headers = parseCsvRow(lines[0]);
  const col = (name: string) => headers.indexOf(name);
  const byCode = new Map<string, BoqItemKind>();
  for (const r of Object.values(BOQ_UNIT_RATES)) byCode.set(r.code, r.kind);

  let updatedCount = 0;
  let skippedCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvRow(lines[i]);
    const rawKind = cells[col('kind')] ?? '';
    const rawCode = cells[col('code')] ?? '';
    const kind = (rawKind in BOQ_UNIT_RATES ? rawKind : byCode.get(rawCode)) as BoqItemKind | undefined;
    if (!kind) {
      skippedCount++;
      continue;
    }
    const patch: Partial<BoqRateSpec> = {};
    const num = (name: string, min = 0) => {
      const idx = col(name);
      if (idx < 0 || !cells[idx]) return undefined;
      const v = Number(cells[idx]);
      return Number.isFinite(v) && v >= min ? v : undefined;
    };
    const mat = num('materialCostToman');
    const lab = num('laborCostToman');
    const eqp = num('equipmentCostToman');
    const waste = num('wasteFactorPct');
    const life = num('usefulLifeMonths', 1);
    const crew = num('crewSize', 1);
    const out = num('dailyOutputPerCrew', 1);
    if (mat !== undefined) patch.materialCostToman = mat;
    if (lab !== undefined) patch.laborCostToman = lab;
    if (eqp !== undefined) patch.equipmentCostToman = eqp;
    if (waste !== undefined) patch.wasteFactorPct = Math.min(30, waste);
    if (life !== undefined) patch.usefulLifeMonths = life;
    if (crew !== undefined) patch.crewSize = Math.round(crew);
    if (out !== undefined) patch.dailyOutputPerCrew = out;
    if (Object.keys(patch).length > 0) {
      saveCustomBoqRate(kind, patch);
      updatedCount++;
    } else skippedCount++;
  }
  return { updatedCount, skippedCount };
}

export interface BoqOptions {
  /** Number of parallel field crews (default 1) */
  crewCount?: number;
  /** Price escalation / seasonal index multiplier (default 1.0) */
  priceMultiplier?: number;
  /** Overhead, traffic-control & contingency % (default 15) */
  contingencyPct?: number;
  /** VAT % (default 10) */
  vatPct?: number;
  /** Include baseline curb painting & lane line marking on every edge if missing */
  includeBaselineMarkings?: boolean;
  /** Optional category filter */
  categoryFilter?: BoqCategory | 'all';
}

export interface BoqLineItem {
  kind: BoqItemKind;
  code: string;
  category: BoqCategory;
  label: string;
  spec: string;
  unit: 'متر' | 'عدد' | 'پایه' | 'مترمربع';
  quantity: number;
  unitCostToman: number;
  materialToman: number;
  wasteToman: number;
  laborToman: number;
  equipmentToman: number;
  subtotalToman: number;
  /** Annualized replacement / maintenance reserve based on usefulLifeMonths */
  annualMaintenanceToman: number;
  personDays: number;
  calendarDays: number;
}

export interface BoqSummary {
  items: BoqLineItem[];
  materialTotalToman: number;
  wasteTotalToman: number;
  laborTotalToman: number;
  equipmentTotalToman: number;
  contingencyToman: number;
  vatPct: number;
  vatToman: number;
  grandTotalToman: number;
  /** Total annualized maintenance reserve (LCC) across all quantified assets */
  annualMaintenanceTotalToman: number;
  totalPersonDays: number;
  /** Parallel-crew estimated calendar execution days */
  estimatedCalendarDays: number;
  crewCount: number;
  priceMultiplier: number;
  contingencyPct: number;
}

function buildLine(
  kind: BoqItemKind,
  rawQty: number,
  opts: Required<Pick<BoqOptions, 'crewCount' | 'priceMultiplier'>>,
): BoqLineItem | null {
  const qty = Math.ceil(rawQty);
  if (qty <= 0) return null;
  const spec = getEffectiveBoqRates()[kind];
  const pm = opts.priceMultiplier;
  const crews = Math.max(1, opts.crewCount);
  const materialToman = Math.round(qty * spec.materialCostToman * pm);
  const wasteToman = Math.round((materialToman * (spec.wasteFactorPct ?? 0)) / 100);
  const laborToman = Math.round(qty * spec.laborCostToman * pm);
  const equipmentToman = Math.round(qty * spec.equipmentCostToman * pm);
  const subtotalToman = materialToman + wasteToman + laborToman + equipmentToman;
  const lifeMonths = Math.max(1, spec.usefulLifeMonths ?? 24);
  const annualMaintenanceToman = Math.round((subtotalToman * 12) / lifeMonths);
  const singleCrewDays = qty / Math.max(1, spec.dailyOutputPerCrew);
  const personDays = Number((singleCrewDays * spec.crewSize).toFixed(1));
  const calendarDays = Number((singleCrewDays / crews).toFixed(2));
  return {
    kind,
    code: spec.code,
    category: spec.category,
    label: spec.label,
    spec: spec.spec,
    unit: spec.unit,
    quantity: qty,
    unitCostToman: Math.round(
      (spec.materialCostToman * (1 + (spec.wasteFactorPct ?? 0) / 100) +
        spec.laborCostToman +
        spec.equipmentCostToman) *
        pm,
    ),
    materialToman,
    wasteToman,
    laborToman,
    equipmentToman,
    subtotalToman,
    annualMaintenanceToman,
    personDays,
    calendarDays,
  };
}

function finalizeBoq(items: BoqLineItem[], opts: BoqOptions): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const contingencyPct = Math.max(0, Math.min(40, opts.contingencyPct ?? 15));
  const vatPct = Math.max(0, Math.min(25, opts.vatPct ?? 0));
  const filtered =
    opts.categoryFilter && opts.categoryFilter !== 'all'
      ? items.filter((i) => i.category === opts.categoryFilter)
      : items;
  const materialTotalToman = filtered.reduce((s, i) => s + i.materialToman, 0);
  const wasteTotalToman = filtered.reduce((s, i) => s + i.wasteToman, 0);
  const laborTotalToman = filtered.reduce((s, i) => s + i.laborToman, 0);
  const equipmentTotalToman = filtered.reduce((s, i) => s + i.equipmentToman, 0);
  const base = materialTotalToman + wasteTotalToman + laborTotalToman + equipmentTotalToman;
  const contingencyToman = Math.round((base * contingencyPct) / 100);
  const vatToman = Math.round(((base + contingencyToman) * vatPct) / 100);
  const annualMaintenanceTotalToman = filtered.reduce((s, i) => s + i.annualMaintenanceToman, 0);
  const totalPersonDays = Number(filtered.reduce((s, i) => s + i.personDays, 0).toFixed(1));
  const estimatedCalendarDays = Number(
    Math.max(filtered.length > 0 ? 0.5 : 0, filtered.reduce((s, i) => s + i.calendarDays, 0)).toFixed(1),
  );
  return {
    items: filtered,
    materialTotalToman,
    wasteTotalToman,
    laborTotalToman,
    equipmentTotalToman,
    contingencyToman,
    vatPct,
    vatToman,
    grandTotalToman: base + contingencyToman + vatToman,
    annualMaintenanceTotalToman,
    totalPersonDays,
    estimatedCalendarDays,
    crewCount,
    priceMultiplier,
    contingencyPct,
  };
}

/** Quick single-item calculator (e.g. "500m of plastic bollards" or "50 traffic cones"). */
export function estimateQuickWorkItem(
  kind: BoqItemKind,
  lengthOrQty: number,
  opts: BoqOptions = {},
): BoqSummary {
  const crewCount = Math.max(1, Math.round(opts.crewCount ?? 1));
  const priceMultiplier = Math.max(0.2, opts.priceMultiplier ?? 1.0);
  const line = buildLine(kind, lengthOrQty, { crewCount, priceMultiplier });
  return finalizeBoq(line ? [line] : [], opts);
}

/** Collects raw quantities for one road edge from markings, signs, crosswalks, work zones, bus lanes & lighting. */
function accumulateEdgeQuantities(
  edge: RoadEdge,
  lenM: number,
  map: Map<BoqItemKind, number>,
  includeBaseline: boolean,
): void {
  const add = (k: BoqItemKind, q: number) => map.set(k, (map.get(k) ?? 0) + q);
  const totalLanes = Math.max(1, edge.lanesForward + edge.lanesBackward);
  const approxWidthM = totalLanes * 3.25;

  if (includeBaseline) {
    const lineCount = Math.max(1, totalLanes - 1);
    // Double-solid / dashed mix: 0.40 arterial dashed, 0.70 narrow solid feel
    const dashFactor = totalLanes >= 4 ? 0.5 : 0.42;
    add('lane_marking_thermo', lenM * lineCount * dashFactor);
    // Account for median island curbs (4 curb faces vs 2)
    const curbFaces = edge.median ? 4 : 2;
    add('curb_painting', lenM * curbFaces);
  }

  // Road safety features (markings, cat's eyes, text, guardrails, chevrons)
  for (const sf of edge.safetyFeatures ?? []) {
    if (!sf.enabled) continue;
    const span = Math.max(5, Math.abs(sf.endM - sf.startM));
    if (sf.kind === 'no_stopping_curb') add('no_stopping_yellow', span);
    else if (sf.kind === 'reflective_side_curb' || sf.kind === 'reflective_median_curb') add('reflective_curb', span);
    else if (sf.kind === 'cat_eyes') add('cat_eyes', Math.max(2, Math.ceil(span / 6)));
    else if (sf.kind === 'ped_guardrail') add('ped_guardrail', span);
    else if (sf.kind === 'colored_bump_paint') add('speed_bump_paint', Math.max(1, Math.round(span / 8)));
    else if (sf.kind === 'chevron_curve') add('chevron_sign', Math.max(2, Math.round(span / 18)));
    else if (sf.kind === 'school_ahead_text' || sf.kind === 'slow_text') {
      add('road_text_marking', Math.max(1, Math.round(span / 45)));
    }
  }

  // Traffic signs (tow-away vs warning vs regulatory)
  for (const ts of edge.trafficSigns ?? []) {
    if (!ts.enabled) continue;
    if (ts.kind === 'tow_away') add('tow_away_sign_post', 1);
    else if (ts.kind === 'detour' || ts.kind === 'school_zone') add('warning_sign_post', 1);
    else add('regulatory_sign_post', 1);
  }

  // Phase BS: Map-placed standalone furniture assets (directional signs, cones, cylinders, solar cat's eyes, mirrors, beacons)
  for (const fa of edge.furnitureAssets ?? []) {
    if (!fa.enabled) continue;
    add(fa.kind, Math.max(1, fa.quantity));
  }

  // Zebra crosswalks (painted stripe area ~50% of crosswalk rectangle + approach cat's eyes)
  for (const cw of edge.crosswalks ?? []) {
    if (!cw.enabled) continue;
    const zebraAreaM2 = Math.max(4, approxWidthM * Math.max(2, cw.widthM) * 0.5);
    add('crosswalk_zebra_thermo', zebraAreaM2);
    add('cat_eyes', Math.max(2, totalLanes));
  }

  // Temporary work zones (cones, New Jersey barriers, scaffolding + solar flashing beacons)
  for (const wz of edge.workZones ?? []) {
    if (!wz.enabled) continue;
    const wzSpan = Math.max(5, Math.abs(wz.endM - wz.startM) + Math.max(0, wz.taperInM) + Math.max(0, wz.taperOutM));
    if (wz.barrier === 'cones') add('traffic_cone', Math.max(4, Math.ceil(wzSpan / 6)));
    else if (wz.barrier === 'new_jersey') add('new_jersey_barrier', Math.max(2, Math.ceil(wzSpan / 1.5)));
    else if (wz.barrier === 'scaffolding') add('scaffolding_barricade', wzSpan);
    add('solar_flashing_beacon', 2);
  }

  // Bus-lane plastic separators + broken gaps replaced with flexible cylinders
  for (const bl of edge.busLaneSegments ?? []) {
    if (!bl.hasPlasticSeparator) continue;
    const span = Math.max(10, Math.abs(bl.endM - bl.startM));
    add('plastic_bollard', Math.ceil(span / 2.5));
    const brokenCount = bl.brokenGapStationsM?.length ?? 0;
    if (brokenCount > 0) add('flexible_cylinder', brokenCount * 2);
  }

  // Street lighting
  const spacing = Math.max(
    15,
    edge.lightingPoleSpacingM ?? (edge.roadClass === 'arterial' || edge.roadClass === 'expressway' ? 30 : 40),
  );
  const poleCount = Math.max(1, Math.ceil(lenM / spacing));
  if (edge.lightingStatus === 'missing') add('street_light_led', poleCount);
  else if (edge.lightingStatus === 'out' || edge.lightingStatus === 'dim') {
    add('street_light_repair', Math.max(1, Math.ceil(poleCount * (edge.lightingStatus === 'out' ? 0.8 : 0.45))));
  }

  // Asphalt distresses
  for (const d of edge.asphaltDistresses ?? []) {
    if (d.repaired) continue;
    const meta = ASPHALT_DISTRESS_META[d.type];
    add(meta.repairKind === 'patch' ? 'asphalt_patch' : 'asphalt_resurface', Math.max(1, d.areaM2));
  }

  // Drainage & sightline defects
  for (const inf of edge.infraDefects ?? []) {
    if (inf.resolved) continue;
    add(inf.kind === 'clogged_grate' ? 'drain_cleaning' : 'sightline_trimming', 1);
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
  // Phase BV: Auto-quantify map-placed urban structures (pedestrian overpasses, billboards, LED walls, VMS)
  for (const st of net.urbanStructures ?? []) {
    const add = (k: BoqItemKind, q: number) => qMap.set(k, (qMap.get(k) ?? 0) + q);
    if (st.kind === 'ped_overpass') {
      add('ped_overpass_steel', Math.max(12, Math.round(st.areaM2 / 3.5)));
      if (st.hasEscalator) add('overpass_escalator', 1);
      if (st.hasElevator) add('overpass_escalator', 1);
    } else if (st.kind === 'billboard') {
      add('billboard_structure', Math.max(6, st.areaM2));
    } else if (st.kind === 'urban_led_wall') {
      add('urban_led_wall', Math.max(4, st.areaM2));
    } else if (st.kind === 'vms_sign') {
      add('vms_traffic_sign', 1);
    }
  }
  // Phase CD: Auto-quantify map-placed surface-water drainage channels & metal grates (EN 124)
  for (const ch of net.drainageChannels ?? []) {
    if (!ch.enabled) continue;
    const add = (k: BoqItemKind, q: number) => qMap.set(k, (qMap.get(k) ?? 0) + q);
    const linesCount = ch.side === 'both' ? 2 : 1;
    const totalLen = Math.max(1, Math.abs(ch.endM - ch.startM) * linesCount);
    add('drainage_channel_body', Math.round(totalLen * 10) / 10);
    add('drainage_grate_panel', Math.ceil(totalLen * 1.05));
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
  const hdr = [
    'کد ردیف',
    'دسته',
    'آیتم',
    'مشخصات فنی',
    'واحد',
    'مقدار',
    'بهای واحد (تومان)',
    'مصالح (تومان)',
    'پرت مصالح (تومان)',
    'نیروی کار (تومان)',
    'ماشین‌آلات/تجهیزات (تومان)',
    'جمع جزء (تومان)',
    'نگهداری سالانه LCC (تومان)',
    'نفر-روز',
    'مدت تقویمی (روز)',
  ]
    .map(csvCell)
    .join(',');
  const rows = sum.items.map((it) =>
    [
      it.code,
      BOQ_CATEGORY_META[it.category]?.label ?? it.category,
      it.label,
      it.spec,
      it.unit,
      it.quantity,
      it.unitCostToman,
      it.materialToman,
      it.wasteToman,
      it.laborToman,
      it.equipmentToman,
      it.subtotalToman,
      it.annualMaintenanceToman,
      it.personDays,
      it.calendarDays,
    ]
      .map(csvCell)
      .join(','),
  );
  rows.push(
    ['', '', `بالاسری و کنترل ترافیک (${sum.contingencyPct}%)`, '', '', '', '', '', '', '', '', sum.contingencyToman, '', '', '']
      .map(csvCell)
      .join(','),
  );
  if (sum.vatPct > 0) {
    rows.push(
      ['', '', `مالیات ارزش افزوده (${sum.vatPct}%)`, '', '', '', '', '', '', '', '', sum.vatToman, '', '', '']
        .map(csvCell)
        .join(','),
    );
  }
  rows.push(
    [
      '',
      '',
      `جمع کل (${sum.crewCount} اکیپ | ضریب ${sum.priceMultiplier})`,
      '',
      '',
      '',
      '',
      sum.materialTotalToman,
      sum.wasteTotalToman,
      sum.laborTotalToman,
      sum.equipmentTotalToman,
      sum.grandTotalToman,
      sum.annualMaintenanceTotalToman,
      sum.totalPersonDays,
      sum.estimatedCalendarDays,
    ]
      .map(csvCell)
      .join(','),
  );
  return bom + [hdr, ...rows].join('\n');
}

export function buildPrintableBoqHtml(sum: BoqSummary, title = 'متره و برآورد هزینه و زمان اجرا — شیراز'): string {
  const rows = sum.items
    .map(
      (i) =>
        `<tr><td>${escHtml(i.code)}</td><td><strong>${escHtml(i.label)}</strong><div style="font-size:10px;color:#64748b">${escHtml(i.spec)}</div></td><td>${i.quantity.toLocaleString('fa-IR')} ${escHtml(i.unit)}</td><td>${i.materialToman.toLocaleString('fa-IR')}</td><td>${i.wasteToman.toLocaleString('fa-IR')}</td><td>${i.laborToman.toLocaleString('fa-IR')}</td><td>${i.equipmentToman.toLocaleString('fa-IR')}</td><td><b>${i.subtotalToman.toLocaleString('fa-IR')}</b></td><td>${i.annualMaintenanceToman.toLocaleString('fa-IR')}</td><td>${i.personDays}</td><td>${i.calendarDays}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:11px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#f1f5f9}.kpi{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}.card{border:1px solid #cbd5e1;border-radius:8px;padding:10px;flex:1;min-width:150px;background:#f8fafc}.note{font-size:11px;color:#475569;margin-top:6px}@media print{.no-print{display:none}}</style></head><body><button class="no-print" onclick="window.print()" style="margin-bottom:10px;padding:6px 12px;cursor:pointer">چاپ / ذخیره PDF</button><h2>${escHtml(title)}</h2><div class="note">توجه: نرخ‌های پیش‌فرض تشخیصی هستند؛ برای برآورد رسمی مناقصه، فایل CSV فهرست‌بهای سالانه را بارگذاری نمایید.</div><div class="kpi"><div class="card">جمع کل (با ${sum.contingencyPct}٪ بالاسری${sum.vatPct > 0 ? ` و ${sum.vatPct}٪ ارزش افزوده` : ''}): <b>${sum.grandTotalToman.toLocaleString('fa-IR')} تومان</b></div><div class="card">پرت مصالح: <b>${sum.wasteTotalToman.toLocaleString('fa-IR')} تومان</b></div><div class="card">نگهداری سالانه (LCC): <b>${sum.annualMaintenanceTotalToman.toLocaleString('fa-IR')} تومان</b></div><div class="card">زمان اجرا (${sum.crewCount} اکیپ): <b>${sum.estimatedCalendarDays} روز (${sum.totalPersonDays} نفر-روز)</b></div></div><table><thead><tr><th>کد</th><th>شرح عملیات و مشخصات فنی</th><th>مقدار</th><th>مصالح</th><th>پرت</th><th>نیروی کار</th><th>ماشین‌آلات</th><th>جمع (تومان)</th><th>نگهداری سالانه</th><th>نفر-روز</th><th>روز اکیپ</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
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
  const chRows = opt.appliedChanges.map((c) =>
    [c.lineLabel, c.deltaOverlap, c.deltaCoverage, c.deltaTravelTimeMin, c.snapped ? 'بله' : 'خیر'].map(csvCell).join(','),
  );
  return bom + [hdr, ...rows, chHdr, ...chRows].join('\n');
}

export function buildTransitOptReportHtml(opt: BatchOptimizationResult): string {
  const chRows = opt.appliedChanges
    .map(
      (c) =>
        `<tr><td>${escHtml(c.lineLabel)}</td><td>${c.deltaOverlap}</td><td>${c.deltaCoverage}%</td><td>${c.deltaTravelTimeMin}m</td><td>${c.snapped ? '✓ گراف واقعی' : 'تقریبی'}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش بهینه‌سازی ۶ مد حمل‌ونقل همگانی</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:center}th{background:#ecfdf5}</style></head><body><h2>گزارش مقایسه قبل و بعد بهینه‌سازی ۶ مد حمل‌ونقل همگانی شیراز</h2><p>همپوشانی: <b>${opt.before.overlapCount} ← ${opt.after.overlapCount}</b> | پوشش: <b>${opt.before.coveragePct}% ← ${opt.after.coveragePct}%</b> | زمان سفر: <b>${opt.before.avgTravelTimeMin} ← ${opt.after.avgTravelTimeMin} دقیقه</b> | هزینه مسافر: <b>${opt.before.avgCostToman.toLocaleString('fa-IR')} ← ${opt.after.avgCostToman.toLocaleString('fa-IR')} تومان</b> | امتیاز ترکیبی: <b>+${opt.compositeScoreDelta}</b></p><table><thead><tr><th>خط</th><th>Δ همپوشانی</th><th>Δ پوشش</th><th>Δ زمان سفر</th><th>مسیریابی</th></tr></thead><tbody>${chRows}</tbody></table></body></html>`;
}
