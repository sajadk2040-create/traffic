import type { OrgRoleId, ShirazNetwork, UiViewLevel } from './types';

export type OrgCapability =
  | 'view_all'
  | 'approve_changes'
  | 'edit_roads'
  | 'edit_rail'
  | 'edit_passenger'
  | 'edit_freight'
  | 'edit_safety'
  | 'edit_studies'
  | 'register_police_crash'
  | 'view_anpr_watch'
  | 'manage_citypack'
  | 'submit_crowd_report';

export interface OrgRoleMeta {
  id: OrgRoleId;
  label: string;
  shortLabel: string;
  orgGroup: string;
  badgeColor: string;
  defaultViewLevel: UiViewLevel;
  description: string;
  capabilities: OrgCapability[];
}

export const ORG_CAPABILITY_LABELS: Record<OrgCapability, string> = {
  view_all: 'دید کلان همه لایه‌ها',
  approve_changes: 'تصویب/رد نهایی طرح',
  edit_roads: 'ویرایش هندسه معابر',
  edit_rail: 'مدیریت مترو/ریلی',
  edit_passenger: 'مدیریت اتوبوس/تاکسی/BRT',
  edit_freight: 'مدیریت بار و مجوز',
  edit_safety: 'چراغ، آرام‌سازی و ایمنی',
  edit_studies: 'مطالعات، OD و کالیبراسیون',
  register_police_crash: 'ثبت رسمی تصادف راهور',
  view_anpr_watch: 'پایش ایزوله دوربین/سرقتی',
  manage_citypack: 'مدیریت CityPack و نسخه',
  submit_crowd_report: 'ثبت گزارش میدانی/QR',
};

export const ORG_ROLES: Record<OrgRoleId, OrgRoleMeta> = {
  deputy: {
    id: 'deputy',
    label: 'معاونت حمل‌ونقل و ترافیک',
    shortLabel: 'معاونت',
    orgGroup: 'ستاد عالی',
    badgeColor: '#0f172a',
    defaultViewLevel: 'executive',
    description: 'دید یکپارچه کل شهر، تصویب طرح‌ها، مدیریت بحران بارندگی و مقایسه سناریوها (بدون دسترسی به پلاک‌های سرقتی).',
    capabilities: ['view_all', 'approve_changes', 'manage_citypack'],
  },
  rail_org: {
    id: 'rail_org',
    label: 'سازمان حمل‌ونقل ریلی',
    shortLabel: 'ریلی',
    orgGroup: 'سازمان زیرمجموعه',
    badgeColor: '#dc2626',
    defaultViewLevel: 'operational',
    description: 'مدیریت خطوط مترو/تراموا، ایستگاه‌ها، کارگاه حفاری و طرح جایگزینی معابر درگیر.',
    capabilities: ['edit_rail', 'manage_citypack'],
  },
  passenger_org: {
    id: 'passenger_org',
    label: 'سازمان حمل‌ونقل مسافر',
    shortLabel: 'مسافر',
    orgGroup: 'سازمان زیرمجموعه',
    badgeColor: '#2563eb',
    defaultViewLevel: 'operational',
    description: 'مدیریت اتوبوس، BRT، مینی‌بوس، تاکسی، ون، خلیج توقف، سرفاصله و بازرسی مسافر.',
    capabilities: ['edit_passenger', 'manage_citypack'],
  },
  freight_org: {
    id: 'freight_org',
    label: 'سازمان حمل‌ونقل بار',
    shortLabel: 'بار',
    orgGroup: 'سازمان زیرمجموعه',
    badgeColor: '#b45309',
    defaultViewLevel: 'operational',
    description: 'مدیریت کریدور/پایانه بار، محدودیت ساعتی، مجوزها، تمدید، ESAL و بازرسی آنلاین کامیون.',
    capabilities: ['edit_freight', 'submit_crowd_report'],
  },
  safety_dir: {
    id: 'safety_dir',
    label: 'اداره‌کل ایمنی و ترافیک',
    shortLabel: 'ایمنی',
    orgGroup: 'اداره‌کل',
    badgeColor: '#ea580c',
    defaultViewLevel: 'engineering',
    description: 'چراغ راهنمایی، موج سبز، سرعت‌گیر، خط‌کشی، اصلاح هندسی، نقاط حادثه‌خیز و انسداد اضطراری زیرگذر.',
    capabilities: ['view_all', 'edit_roads', 'edit_safety'],
  },
  studies_dir: {
    id: 'studies_dir',
    label: 'اداره‌کل مطالعات ترافیک',
    shortLabel: 'مطالعات',
    orgGroup: 'اداره‌کل',
    badgeColor: '#0891b2',
    defaultViewLevel: 'engineering',
    description: 'مدل‌سازی OD، کالیبراسیون پیک از ترافیک زنده، ارزیابی TIS کاربری ترافیک‌زا و پروفایل رانندگی.',
    capabilities: ['view_all', 'edit_studies', 'manage_citypack'],
  },
  police: {
    id: 'police',
    label: 'پلیس راهنمایی و رانندگی (راهور)',
    shortLabel: 'پلیس راهور',
    orgGroup: 'نهاد همکار',
    badgeColor: '#1d4ed8',
    defaultViewLevel: 'operational',
    description: 'ثبت رسمی تصادفات (فوتی/جرحی/مادی + کروکی)، ارجاع نقطه پرخطر به ایمنی و دریافت هشدارهای پلاک.',
    capabilities: ['register_police_crash', 'view_anpr_watch', 'submit_crowd_report'],
  },
  control_center: {
    id: 'control_center',
    label: 'مرکز کنترل ترافیک',
    shortLabel: 'مرکز کنترل',
    orgGroup: 'نهاد عملیاتی',
    badgeColor: '#4338ca',
    defaultViewLevel: 'operational',
    description: 'پایش دوربین‌های نظارتی/سرعت‌سنج، ترافیک زنده و بررسی انسانی هشدارهای ایزوله پلاک/سرقتی.',
    capabilities: ['view_all', 'view_anpr_watch', 'edit_safety'],
  },
  field_inspector: {
    id: 'field_inspector',
    label: 'بازرس میدانی / شهروند مسیریاب',
    shortLabel: 'بازرس/شهروند',
    orgGroup: 'میدانی و عمومی',
    badgeColor: '#059669',
    defaultViewLevel: 'executive',
    description: 'ثبت عارضه‌ها و تصادفات بدون کروکی در مسیریاب، اسکن QR و استعلام پروانه.',
    capabilities: ['submit_crowd_report'],
  },
};

export const ORG_ROLE_ORDER: OrgRoleId[] = [
  'deputy',
  'rail_org',
  'passenger_org',
  'freight_org',
  'safety_dir',
  'studies_dir',
  'police',
  'control_center',
  'field_inspector',
];

export const UI_VIEW_LEVEL_META: Record<UiViewLevel, { label: string; hint: string }> = {
  executive: { label: 'مدیریتی (ساده)', hint: 'نمای کلان، KPIها و تأییدها' },
  operational: { label: 'عملیاتی (سازمانی)', hint: 'ابزارهای تخصصی سازمان فعال' },
  engineering: { label: 'مهندسی (پیشرفته)', hint: 'دسترسی کامل فنی و کالیبراسیون' },
};

export function getActiveOrgRole(net: ShirazNetwork): OrgRoleId {
  return net.activeOrgRole ?? 'deputy';
}

export function getActiveViewLevel(net: ShirazNetwork): UiViewLevel {
  return net.uiViewLevel ?? ORG_ROLES[getActiveOrgRole(net)].defaultViewLevel;
}

export function hasCapability(role: OrgRoleId, cap: OrgCapability): boolean {
  return ORG_ROLES[role].capabilities.includes(cap);
}

export function canViewAnprWatch(role: OrgRoleId): boolean {
  return hasCapability(role, 'view_anpr_watch');
}

export interface CityPackSpec {
  id: string;
  cityName: string;
  province: string;
  version: string;
  status: 'active_full' | 'editable_template';
  centerLat: number;
  centerLon: number;
  summary: string;
  transitLinesHint: string;
  osmPresetHint: string;
}

export const CITY_PACKS: CityPackSpec[] = [
  {
    id: 'shiraz',
    cityName: 'شیراز',
    province: 'فارس',
    version: '2026.1',
    status: 'active_full',
    centerLat: 29.6195,
    centerLon: 52.531,
    summary: 'پکیج کامل و قابل ویرایش شیراز شامل ۲۳ خط واقعی مترو/اتوبوس/تاکسی، زیرگذرها، محدوده بار و نقاط کنترل.',
    transitLinesHint: 'M1, M2 · ۱۶ خط اتوبوس · T1..T5',
    osmPresetHint: 'central_zand',
  },
  {
    id: 'isfahan',
    cityName: 'اصفهان',
    province: 'اصفهان',
    version: '2026.0-tpl',
    status: 'editable_template',
    centerLat: 32.6546,
    centerLon: 51.668,
    summary: 'پکیج الگوی قابل ویرایش برای کلان‌شهر اصفهان؛ آماده ورود OSM، خطوط مترو/BRT/اتوبوس و کریدورهای بار.',
    transitLinesHint: 'آماده تعریف خطوط اختصاصی اصفهان',
    osmPresetHint: 'viewport',
  },
  {
    id: 'mashhad',
    cityName: 'مشهد',
    province: 'خراسان رضوی',
    version: '2026.0-tpl',
    status: 'editable_template',
    centerLat: 36.2972,
    centerLon: 59.6067,
    summary: 'پکیج الگوی قابل ویرایش برای کلان‌شهر مشهد؛ مناسب تحلیل اوج بار زائرپذیر، خطوط ریلی و ایمنی معابر.',
    transitLinesHint: 'آماده تعریف خطوط اختصاصی مشهد',
    osmPresetHint: 'viewport',
  },
  {
    id: 'custom',
    cityName: 'شهر سفارشی',
    province: 'داخلی',
    version: '1.0-draft',
    status: 'editable_template',
    centerLat: 35.6892,
    centerLon: 51.389,
    summary: 'پکیج خام قابل ویرایش جهت واردکردن GeoJSON/OSM هر شهر جدید بدون تغییر کد سامانه.',
    transitLinesHint: 'ورود دستی یا GeoJSON/GTFS',
    osmPresetHint: 'viewport',
  },
];

export function switchOrgRole(net: ShirazNetwork, role: OrgRoleId, syncViewLevel = true): void {
  net.activeOrgRole = role;
  if (syncViewLevel) {
    net.uiViewLevel = ORG_ROLES[role].defaultViewLevel;
  }
}

export function switchCityPack(net: ShirazNetwork, packId: string): CityPackSpec | null {
  const pack = CITY_PACKS.find((p) => p.id === packId);
  if (!pack) return null;
  net.activeCityPackId = pack.id;
  net.tenantId = `tenant_${pack.id}`;
  net.cityPackStatus = 'draft';
  net.cityPackRevision = (net.cityPackRevision ?? 0) + 1;
  net.cityPackLastEditedBy = getActiveOrgRole(net);
  net.cityPackLastEditedAtIso = new Date().toISOString();
  return pack;
}

export function toggleCityPackStatus(net: ShirazNetwork, status: 'baseline' | 'draft'): void {
  net.cityPackStatus = status;
  net.cityPackRevision = (net.cityPackRevision ?? 0) + 1;
  net.cityPackLastEditedBy = getActiveOrgRole(net);
  net.cityPackLastEditedAtIso = new Date().toISOString();
}

export function summarizeCityPackDiff(net: ShirazNetwork): {
  edges: number;
  transitRoutes: number;
  transitStops: number;
  crashesTotal: number;
  officialCrashes: number;
  nonCroquisCrashes: number;
  freightPermits: number;
  busBays: number;
} {
  const edges = Object.values(net.edges);
  const busBays = edges.reduce(
    (s, e) => s + (e.modifiers ?? []).filter((m) => m.kind === 'bus_bay').length,
    0,
  );
  const crashes = net.blackspots ?? [];
  const officialCrashes = crashes.filter((c) => (c.source ?? 'police_official') === 'police_official').length;
  return {
    edges: edges.length,
    transitRoutes: Object.keys(net.transitRoutes ?? {}).length,
    transitStops: Object.keys(net.transitStops ?? {}).length,
    crashesTotal: crashes.length,
    officialCrashes,
    nonCroquisCrashes: crashes.length - officialCrashes,
    freightPermits: Object.keys(net.fleetPermits ?? {}).length,
    busBays,
  };
}
