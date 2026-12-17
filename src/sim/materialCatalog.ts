/**
 * Phase CD: Parametric Material & Hardware Variant Catalog
 * (`کاتالوگ پارامتریک مصالح، مشخصات فنی، محاسبه تعداد بر اساس فواصل استاندارد و مقایسه LCC`).
 *
 * All unit costs are indicative Shiraz municipal planning defaults (Toman) and can be
 * overridden with an official annual price-book multiplier before contractual tendering.
 */

export type MaterialCategory =
  | 'road_marking'
  | 'barrier_guardrail'
  | 'lighting_pole'
  | 'sign_plate'
  | 'bollard_delineator'
  | 'road_stud'
  | 'drainage_grate';

export const MATERIAL_CATEGORY_META: Record<
  MaterialCategory,
  { label: string; defaultUnit: 'متر' | 'عدد' | 'پایه' | 'مترمربع'; defaultSpacingM: number; supportsBothSides: boolean }
> = {
  road_marking: {
    label: 'رنگ و خط‌کشی ترافیکی',
    defaultUnit: 'متر',
    defaultSpacingM: 1,
    supportsBothSides: true,
  },
  barrier_guardrail: {
    label: 'گاردریل و نیوجرسی',
    defaultUnit: 'متر',
    defaultSpacingM: 4,
    supportsBothSides: true,
  },
  lighting_pole: {
    label: 'پایه روشنایی و چراغ LED',
    defaultUnit: 'پایه',
    defaultSpacingM: 30,
    supportsBothSides: true,
  },
  sign_plate: {
    label: 'ورق تابلو و شبرنگ',
    defaultUnit: 'مترمربع',
    defaultSpacingM: 100,
    supportsBothSides: false,
  },
  bollard_delineator: {
    label: 'بولارد، استوانه و نرده عابر',
    defaultUnit: 'عدد',
    defaultSpacingM: 2.5,
    supportsBothSides: true,
  },
  road_stud: {
    label: 'چشم‌گربه‌ای و گل‌میخ بازتابی',
    defaultUnit: 'عدد',
    defaultSpacingM: 10,
    supportsBothSides: true,
  },
  drainage_grate: {
    label: 'گریتینگ فلزی و درپوش کانال',
    defaultUnit: 'متر',
    defaultSpacingM: 1,
    supportsBothSides: true,
  },
};

export interface FastenerRule {
  label: string;
  unit: string;
  qtyPerItem: number;
  unitCostToman: number;
}

export interface MaterialVariantSpec {
  id: string;
  code: string;
  category: MaterialCategory;
  name: string;
  grade: string;
  dimensions: string;
  color: string;
  standardRef: string;
  recommendedUse: string;
  unit: 'متر' | 'عدد' | 'پایه' | 'مترمربع';
  /** Base spacing along roadway (m) when quantity is derived from length */
  defaultSpacingM: number;
  /** Segment length for linear assemblies (e.g. 4m guardrail panel, 2m NJ block) */
  segmentLengthM?: number;
  unitWeightKg: number;
  materialCostToman: number;
  laborCostToman: number;
  equipmentCostToman: number;
  wastePct: number;
  spareStockPct: number;
  usefulLifeYears: number;
  warrantyMonths: number;
  annualMaintPctOfCapex: number;
  footingConcreteM3PerItem?: number;
  fasteners: FastenerRule[];
}

export const MATERIAL_CATALOG: MaterialVariantSpec[] = [
  // Road markings
  {
    id: 'mk_thermo_3mm',
    code: 'MAT-MK-01',
    category: 'road_marking',
    name: 'ترموپلاست گرم بازتابی',
    grade: 'EN 1871 / کلاس R3',
    dimensions: 'ضخامت ۳mm، عرض ۱۲cm',
    color: 'سفید / زرد',
    standardRef: 'نشریه ۱۰۱ / EN 1871',
    recommendedUse: 'معابر شریانی و بلوارهای اصلی',
    unit: 'متر',
    defaultSpacingM: 1,
    unitWeightKg: 0.72,
    materialCostToman: 95_000,
    laborCostToman: 35_000,
    equipmentCostToman: 25_000,
    wastePct: 5,
    spareStockPct: 5,
    usefulLifeYears: 2,
    warrantyMonths: 12,
    annualMaintPctOfCapex: 12,
    fasteners: [{ label: 'پرایمر قیری / گلاسبید پاششی', unit: 'کیلوگرم', qtyPerItem: 0.08, unitCostToman: 90_000 }],
  },
  {
    id: 'mk_cold_acrylic',
    code: 'MAT-MK-02',
    category: 'road_marking',
    name: 'رنگ سرد آکریلیک پایه حلال',
    grade: 'ترافیکی استاندارد',
    dimensions: 'ضخامت ۰.۶mm، عرض ۱۲cm',
    color: 'سفید / زرد',
    standardRef: 'ISIRI 13301',
    recommendedUse: 'معابر محلی و بازآرایی فصلی',
    unit: 'متر',
    defaultSpacingM: 1,
    unitWeightKg: 0.14,
    materialCostToman: 42_000,
    laborCostToman: 24_000,
    equipmentCostToman: 16_000,
    wastePct: 6,
    spareStockPct: 5,
    usefulLifeYears: 0.75,
    warrantyMonths: 4,
    annualMaintPctOfCapex: 20,
    fasteners: [{ label: 'تینر و گلاسبید بازتابی', unit: 'لیتر', qtyPerItem: 0.04, unitCostToman: 110_000 }],
  },
  {
    id: 'mk_two_part_4mm',
    code: 'MAT-MK-03',
    category: 'road_marking',
    name: 'دوجزئی کولدپلاستیک برجسته',
    grade: 'ضدلغزش S3 / R4',
    dimensions: 'ضخامت ۴mm، عرض ۱۵cm',
    color: 'سفید / زرد',
    standardRef: 'EN 1436',
    recommendedUse: 'بزرگراه‌ها، عابرپیاده پرتردد و تقاطع‌ها',
    unit: 'متر',
    defaultSpacingM: 1,
    unitWeightKg: 1.05,
    materialCostToman: 185_000,
    laborCostToman: 55_000,
    equipmentCostToman: 45_000,
    wastePct: 4,
    spareStockPct: 3,
    usefulLifeYears: 3.5,
    warrantyMonths: 24,
    annualMaintPctOfCapex: 7,
    fasteners: [{ label: 'هاردنر پراکساید و نوار چسب مرزی', unit: 'بسته', qtyPerItem: 0.05, unitCostToman: 140_000 }],
  },
  // Guardrails & barriers
  {
    id: 'br_w_beam_galv',
    code: 'MAT-BR-01',
    category: 'barrier_guardrail',
    name: 'گاردریل فولادی موج‌دار W-Beam گالوانیزه گرم',
    grade: 'ST37 گالوانیزه ۶۰۰g/m²',
    dimensions: 'پانل ۴m × ضخامت ۳mm + پایه IPE120',
    color: 'نقره‌ای گالوانیزه',
    standardRef: 'AASHTO M180 / EN 1317-N2',
    recommendedUse: 'بزرگراه‌ها، رمپ‌ها و قوس‌های پرخطر',
    unit: 'متر',
    defaultSpacingM: 2,
    segmentLengthM: 4,
    unitWeightKg: 28,
    materialCostToman: 2_350_000,
    laborCostToman: 480_000,
    equipmentCostToman: 320_000,
    wastePct: 3,
    spareStockPct: 5,
    usefulLifeYears: 18,
    warrantyMonths: 60,
    annualMaintPctOfCapex: 2.5,
    footingConcreteM3PerItem: 0.06,
    fasteners: [
      { label: 'پیچ و مهره سرگرد گالوانیزه M16', unit: 'عدد', qtyPerItem: 4, unitCostToman: 45_000 },
      { label: 'شبرنگ دوطرفه گاردریل (چشم‌گربه کناری)', unit: 'عدد', qtyPerItem: 0.5, unitCostToman: 85_000 },
      { label: 'پلیت فاصله‌انداز / کرپاس', unit: 'عدد', qtyPerItem: 0.5, unitCostToman: 320_000 },
    ],
  },
  {
    id: 'br_nj_concrete_f',
    code: 'MAT-BR-02',
    category: 'barrier_guardrail',
    name: 'نیوجرسی بتنی پیش‌ساخته تیپ F (مفصل‌دار)',
    grade: 'بتن C35 مسلح میلگرد AIII',
    dimensions: 'طول ۲m × ارتفاع ۱.۱۰m',
    color: 'بتنی + شبرنگ زرد/مشکی',
    standardRef: 'EN 1317-H2',
    recommendedUse: 'رفیوژ وسط بزرگراه و جداکننده دائم',
    unit: 'متر',
    defaultSpacingM: 2,
    segmentLengthM: 2,
    unitWeightKg: 720,
    materialCostToman: 3_100_000,
    laborCostToman: 420_000,
    equipmentCostToman: 860_000,
    wastePct: 1,
    spareStockPct: 2,
    usefulLifeYears: 25,
    warrantyMonths: 84,
    annualMaintPctOfCapex: 1.8,
    fasteners: [
      { label: 'پین فولادی اتصال مفصل نیوجرسی', unit: 'عدد', qtyPerItem: 0.5, unitCostToman: 260_000 },
      { label: 'شبرنگ لانه‌زنبوری دوطرفه', unit: 'عدد', qtyPerItem: 1, unitCostToman: 95_000 },
    ],
  },
  {
    id: 'br_ped_rail_galv',
    code: 'MAT-BR-03',
    category: 'barrier_guardrail',
    name: 'نرده محافظ عابرپیاده گالوانیزه با رنگ الکترواستاتیک',
    grade: 'قوطی ۴۰×۴۰ + لوله ۱ اینچ',
    dimensions: 'پانل ۲m × ارتفاع ۱.۱۰m',
    color: 'خاکستری ترافیکی / زرد',
    standardRef: 'ضوابط مناسب‌سازی شهری',
    recommendedUse: 'حاشیه مدارس، پل عابر و جداکننده پیاده‌رو',
    unit: 'متر',
    defaultSpacingM: 2,
    segmentLengthM: 2,
    unitWeightKg: 21,
    materialCostToman: 1_850_000,
    laborCostToman: 420_000,
    equipmentCostToman: 210_000,
    wastePct: 3,
    spareStockPct: 4,
    usefulLifeYears: 12,
    warrantyMonths: 36,
    annualMaintPctOfCapex: 4,
    footingConcreteM3PerItem: 0.04,
    fasteners: [{ label: 'رولبولت مکانیکی M12 استیل', unit: 'عدد', qtyPerItem: 4, unitCostToman: 55_000 }],
  },
  // Lighting poles
  {
    id: 'lt_oct_9m_led',
    code: 'MAT-LT-01',
    category: 'lighting_pole',
    name: 'پایه هشت‌ضلعی گالوانیزه ۹ متری + چراغ LED ۱۲۰W',
    grade: 'فولاد ST37 گالوانیزه گرم + IP66',
    dimensions: 'ارتفاع ۹m، ضخامت ورق ۳mm',
    color: 'نقره‌ای / خاکستری',
    standardRef: 'EN 40 / IESNA RP-8',
    recommendedUse: 'خیابان‌های شریانی درجه ۲ و بلوارها',
    unit: 'پایه',
    defaultSpacingM: 30,
    unitWeightKg: 145,
    materialCostToman: 26_500_000,
    laborCostToman: 4_800_000,
    equipmentCostToman: 3_900_000,
    wastePct: 1,
    spareStockPct: 3,
    usefulLifeYears: 15,
    warrantyMonths: 60,
    annualMaintPctOfCapex: 3.5,
    footingConcreteM3PerItem: 0.65,
    fasteners: [
      { label: 'انکربولت M24 سبدی با شابلون', unit: 'ست', qtyPerItem: 1, unitCostToman: 1_450_000 },
      { label: 'دریچه فیوز مینیاتوری و ارتینگ', unit: 'ست', qtyPerItem: 1, unitCostToman: 980_000 },
    ],
  },
  {
    id: 'lt_solar_6m_led',
    code: 'MAT-LT-02',
    category: 'lighting_pole',
    name: 'پایه روشنایی خورشیدی ۶ متری (آف‌گرید)',
    grade: 'باتری LiFePO4 + پنل مونوکریستال ۱۲۰W',
    dimensions: 'ارتفاع ۶m، چراغ ۶۰W سنسور حرکتی',
    color: 'مشکی مات',
    standardRef: 'IP65 / IK08',
    recommendedUse: 'مسیرهای پیاده، پارک‌سوار و کمربندی بدون کابل',
    unit: 'پایه',
    defaultSpacingM: 25,
    unitWeightKg: 92,
    materialCostToman: 34_000_000,
    laborCostToman: 3_400_000,
    equipmentCostToman: 2_600_000,
    wastePct: 0,
    spareStockPct: 5,
    usefulLifeYears: 10,
    warrantyMonths: 36,
    annualMaintPctOfCapex: 4.5,
    footingConcreteM3PerItem: 0.35,
    fasteners: [{ label: 'انکربولت M20 گالوانیزه', unit: 'ست', qtyPerItem: 1, unitCostToman: 920_000 }],
  },
  // Sign plates
  {
    id: 'sg_alu_diamond',
    code: 'MAT-SG-01',
    category: 'sign_plate',
    name: 'تابلو آلومینیوم ۲mm با شبرنگ Diamond Grade (DG3)',
    grade: 'ASTM D4956 Type XI',
    dimensions: 'ورق ۲mm + ریل تقویتی آلومینیومی',
    color: 'آبی/سبز/قرمز استاندارد',
    standardRef: 'ASTM D4956 / EN 12899',
    recommendedUse: 'تابلوهای بزرگراهی، جهت‌نما و دروازه‌ای',
    unit: 'مترمربع',
    defaultSpacingM: 120,
    unitWeightKg: 7.4,
    materialCostToman: 9_800_000,
    laborCostToman: 1_900_000,
    equipmentCostToman: 1_200_000,
    wastePct: 3,
    spareStockPct: 3,
    usefulLifeYears: 12,
    warrantyMonths: 84,
    annualMaintPctOfCapex: 2.0,
    fasteners: [{ label: 'بست کرپاس آلومینیومی و پیچ استیل ضدرسقت', unit: 'ست', qtyPerItem: 4, unitCostToman: 135_000 }],
  },
  {
    id: 'sg_alu_hip',
    code: 'MAT-SG-02',
    category: 'sign_plate',
    name: 'تابلو آلومینیوم ۲mm با شبرنگ HIP (لانه زنبوری)',
    grade: 'ASTM D4956 Type IV',
    dimensions: 'ورق ۲mm لبه خم‌شده',
    color: 'مطابق آیین‌نامه علائم',
    standardRef: 'ASTM D4956 Type IV',
    recommendedUse: 'تابلوهای انتظامی و اخطاری شهری',
    unit: 'مترمربع',
    defaultSpacingM: 80,
    unitWeightKg: 7.1,
    materialCostToman: 6_600_000,
    laborCostToman: 1_750_000,
    equipmentCostToman: 950_000,
    wastePct: 3,
    spareStockPct: 4,
    usefulLifeYears: 9,
    warrantyMonths: 60,
    annualMaintPctOfCapex: 2.5,
    fasteners: [{ label: 'بست لوله ۷۶mm گالوانیزه و پیچ M10', unit: 'ست', qtyPerItem: 2, unitCostToman: 115_000 }],
  },
  // Bollards / delineators
  {
    id: 'bl_pu_cylinder',
    code: 'MAT-BL-01',
    category: 'bollard_delineator',
    name: 'استوانه ترافیکی انعطاف‌پذیر پلی‌یورتان (PU) ۷۵cm',
    grade: 'مقاوم در برابر برخورد و UV',
    dimensions: 'ارتفاع ۷۵cm، قطر ۸cm، ۳ نوار شبرنگ',
    color: 'نارنجی / زرد',
    standardRef: 'EN 13422',
    recommendedUse: 'جداکننده خط ویژه اتوبوس و لاین دوچرخه',
    unit: 'عدد',
    defaultSpacingM: 2.5,
    unitWeightKg: 1.4,
    materialCostToman: 420_000,
    laborCostToman: 140_000,
    equipmentCostToman: 70_000,
    wastePct: 2,
    spareStockPct: 10,
    usefulLifeYears: 2.5,
    warrantyMonths: 12,
    annualMaintPctOfCapex: 14,
    fasteners: [{ label: 'رولپلاک و پیچ ۱۰cm آسفالتی', unit: 'عدد', qtyPerItem: 3, unitCostToman: 28_000 }],
  },
  {
    id: 'bl_cast_iron',
    code: 'MAT-BL-02',
    category: 'bollard_delineator',
    name: 'بولارد چدنی/فولادی شهری ضدپارک با نوار شبرنگ',
    grade: 'لوله فولادی ۴ اینچ ضخامت ۴mm',
    dimensions: 'ارتفاع ۸۵cm (۲۰cm مدفون)',
    color: 'طوسی متالیک / زرد',
    standardRef: 'استاندارد مبلمان شهری',
    recommendedUse: 'محدودیت پارک روی پیاده‌رو و ورودی کلینیک‌ها',
    unit: 'عدد',
    defaultSpacingM: 1.5,
    unitWeightKg: 14.5,
    materialCostToman: 1_950_000,
    laborCostToman: 480_000,
    equipmentCostToman: 240_000,
    wastePct: 1,
    spareStockPct: 5,
    usefulLifeYears: 12,
    warrantyMonths: 36,
    annualMaintPctOfCapex: 3.5,
    footingConcreteM3PerItem: 0.05,
    fasteners: [{ label: 'رولبولت M12 یا چسب کاشت میلگرد', unit: 'عدد', qtyPerItem: 4, unitCostToman: 65_000 }],
  },
  // Road studs / cat's eyes
  {
    id: 'st_solar_alu',
    code: 'MAT-ST-01',
    category: 'road_stud',
    name: 'چشم‌گربه‌ای سولار بدنه آلومینیوم دایکاست',
    grade: 'تحمل بار ۳۰ تن، IP68',
    dimensions: '۱۲×۱۲×۲.۵cm با ۲ یا ۶ LED',
    color: 'سفید / زرد / قرمز',
    standardRef: 'EN 1463-1',
    recommendedUse: 'قوس‌های خطرناک، جزیره تقاطع و ورودی زیرگذر',
    unit: 'عدد',
    defaultSpacingM: 10,
    unitWeightKg: 0.48,
    materialCostToman: 690_000,
    laborCostToman: 190_000,
    equipmentCostToman: 90_000,
    wastePct: 2,
    spareStockPct: 8,
    usefulLifeYears: 3.5,
    warrantyMonths: 18,
    annualMaintPctOfCapex: 6,
    fasteners: [{ label: 'چسب اپوکسی دوجزئی جاده‌ای (۱۵۰g)', unit: 'ست', qtyPerItem: 1, unitCostToman: 95_000 }],
  },
  {
    id: 'st_glass_prism',
    code: 'MAT-ST-02',
    category: 'road_stud',
    name: 'چشم‌گربه‌ای شیشه‌ای کروی ۳۶۰ درجه (مقاوم در برف‌روبی)',
    grade: 'شیشه تمپرد با تحمل بار ۴۵ تن',
    dimensions: 'قطر ۱۰cm، ارتفاع نصب ۱۹mm',
    color: 'شفاف / زرد',
    standardRef: 'EN 1463-2',
    recommendedUse: 'بزرگراه‌ها و معابر پرتردد سنگین',
    unit: 'عدد',
    defaultSpacingM: 12,
    unitWeightKg: 0.56,
    materialCostToman: 520_000,
    laborCostToman: 220_000,
    equipmentCostToman: 110_000,
    wastePct: 2,
    spareStockPct: 5,
    usefulLifeYears: 7,
    warrantyMonths: 36,
    annualMaintPctOfCapex: 3,
    fasteners: [{ label: 'چسب اپوکسی و دریل کرگیری', unit: 'ست', qtyPerItem: 1, unitCostToman: 120_000 }],
  },
  // Drainage grates
  {
    id: 'dr_ductile_d400',
    code: 'MAT-DR-01',
    category: 'drainage_grate',
    name: 'گریتینگ چدن نشکن داکتیل EN 124 — D400 (ضدسرقت)',
    grade: 'GGG50 (۴۰ تن)',
    dimensions: 'پنل ۵۰×۳۰cm ضخامت ۴۰mm',
    color: 'مشکی بیتومن / ضدزنگ',
    standardRef: 'EN 124 D400',
    recommendedUse: 'سطح سواره معابر شریانی و بزرگراهی',
    unit: 'متر',
    defaultSpacingM: 1,
    unitWeightKg: 38,
    materialCostToman: 3_650_000,
    laborCostToman: 540_000,
    equipmentCostToman: 310_000,
    wastePct: 2,
    spareStockPct: 5,
    usefulLifeYears: 20,
    warrantyMonths: 60,
    annualMaintPctOfCapex: 3,
    fasteners: [{ label: 'پیچ قفلی استیل ضدسرقت M12 + واشر', unit: 'عدد', qtyPerItem: 4, unitCostToman: 95_000 }],
  },
  {
    id: 'dr_galv_c250',
    code: 'MAT-DR-02',
    category: 'drainage_grate',
    name: 'گریتینگ فولادی گالوانیزه گرم — C250',
    grade: 'فولاد ST37 گالوانیزه ۷۰μm (۲۵ تن)',
    dimensions: 'پنل ۱۰۰×۲۵cm، باربر ۴۰×۴mm',
    color: 'نقره‌ای گالوانیزه',
    standardRef: 'EN 124 C250',
    recommendedUse: 'حاشیه جدول، پارکینگ و معابر محلی',
    unit: 'متر',
    defaultSpacingM: 1,
    unitWeightKg: 24,
    materialCostToman: 2_380_000,
    laborCostToman: 460_000,
    equipmentCostToman: 240_000,
    wastePct: 2,
    spareStockPct: 5,
    usefulLifeYears: 12,
    warrantyMonths: 36,
    annualMaintPctOfCapex: 4.5,
    fasteners: [{ label: 'گیره فیکسچر قفلی و پیچ گالوانیزه', unit: 'ست', qtyPerItem: 2, unitCostToman: 80_000 }],
  },
];

export interface SpacingQuantityResult {
  netCount: number;
  spareCount: number;
  totalWithSpare: number;
  sidesMultiplier: 1 | 2;
  spacingUsedM: number;
  concreteFootingM3: number;
  totalWeightKg: number;
}

export function computeSpacingQuantity(
  variant: MaterialVariantSpec,
  roadLengthM: number,
  options?: { spacingM?: number; bothSides?: boolean },
): SpacingQuantityResult {
  const safeLen = Math.max(1, roadLengthM);
  const spacingUsedM = Math.max(0.5, options?.spacingM ?? variant.defaultSpacingM);
  const sidesMultiplier: 1 | 2 = options?.bothSides ? 2 : 1;

  let perSide = 0;
  if (variant.unit === 'متر' || variant.unit === 'مترمربع') {
    perSide = Math.ceil(safeLen / Math.max(1, variant.segmentLengthM ?? 1)) * (variant.segmentLengthM ?? 1);
  } else {
    // Pole / bollard / stud count includes both boundary ends (floor(L/s) + 1)
    perSide = Math.floor(safeLen / spacingUsedM) + 1;
  }
  const netCount = perSide * sidesMultiplier;
  const spareCount = Math.ceil((netCount * variant.spareStockPct) / 100);
  const totalWithSpare = netCount + spareCount;
  const concreteFootingM3 = Math.round(netCount * (variant.footingConcreteM3PerItem ?? 0) * 100) / 100;
  const totalWeightKg = Math.round(totalWithSpare * variant.unitWeightKg * 10) / 10;

  return { netCount, spareCount, totalWithSpare, sidesMultiplier, spacingUsedM, concreteFootingM3, totalWeightKg };
}

export interface MaterialVariantEstimate {
  variant: MaterialVariantSpec;
  qty: SpacingQuantityResult;
  materialToman: number;
  wasteToman: number;
  laborToman: number;
  equipmentToman: number;
  fastenersToman: number;
  fastenersBreakdown: Array<{ label: string; unit: string; qty: number; totalToman: number }>;
  capexTotalToman: number;
  annualMaintToman: number;
  lcc10YearToman: number;
}

export function computeMaterialVariantEstimate(
  variantId: string,
  roadLengthM: number,
  options?: { spacingM?: number; bothSides?: boolean; priceMultiplier?: number },
): MaterialVariantEstimate | null {
  const variant = MATERIAL_CATALOG.find((v) => v.id === variantId);
  if (!variant) return null;
  const mult = Math.max(0.2, options?.priceMultiplier ?? 1);
  const qty = computeSpacingQuantity(variant, roadLengthM, options);

  const materialToman = Math.round(qty.netCount * variant.materialCostToman * mult);
  const wasteToman = Math.round((materialToman * variant.wastePct) / 100);
  const laborToman = Math.round(qty.netCount * variant.laborCostToman * mult);
  const equipmentToman = Math.round(qty.netCount * variant.equipmentCostToman * mult);

  const fastenersBreakdown = variant.fasteners.map((f) => {
    const fQty = Math.ceil(qty.netCount * f.qtyPerItem);
    const totalToman = Math.round(fQty * f.unitCostToman * mult);
    return { label: f.label, unit: f.unit, qty: fQty, totalToman };
  });
  const fastenersToman = fastenersBreakdown.reduce((s, x) => s + x.totalToman, 0);

  const capexTotalToman = materialToman + wasteToman + laborToman + equipmentToman + fastenersToman;
  const replacementCyclesIn10Y = Math.max(0, Math.floor(10 / Math.max(0.5, variant.usefulLifeYears)) - 0);
  // 10-year LCC includes initial capex, periodic replacements proportional to remaining life, and annual maintenance
  const annualMaintToman = Math.round((capexTotalToman * variant.annualMaintPctOfCapex) / 100);
  const renewalCount = Math.max(0, 10 / Math.max(0.5, variant.usefulLifeYears) - 1);
  const lcc10YearToman = Math.round(capexTotalToman * (1 + renewalCount) + annualMaintToman * 10);
  void replacementCyclesIn10Y;

  return {
    variant,
    qty,
    materialToman,
    wasteToman,
    laborToman,
    equipmentToman,
    fastenersToman,
    fastenersBreakdown,
    capexTotalToman,
    annualMaintToman,
    lcc10YearToman,
  };
}

export function compareMaterialVariants(
  category: MaterialCategory,
  roadLengthM: number,
  options?: { bothSides?: boolean; priceMultiplier?: number },
): MaterialVariantEstimate[] {
  return MATERIAL_CATALOG.filter((v) => v.category === category)
    .map((v) => computeMaterialVariantEstimate(v.id, roadLengthM, options))
    .filter((x): x is MaterialVariantEstimate => x !== null)
    .sort((a, b) => a.lcc10YearToman - b.lcc10YearToman);
}

export function searchMaterialCatalog(query: string, category?: MaterialCategory): MaterialVariantSpec[] {
  const q = query.trim().toLowerCase();
  return MATERIAL_CATALOG.filter((v) => {
    if (category && v.category !== category) return false;
    if (!q) return true;
    return (
      v.name.toLowerCase().includes(q) ||
      v.code.toLowerCase().includes(q) ||
      v.grade.toLowerCase().includes(q) ||
      v.standardRef.toLowerCase().includes(q)
    );
  });
}
