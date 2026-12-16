import type { ShirazNetwork } from './types';

export type QuickSlotKey = 'home' | 'work' | 'school' | 'clinic';

export interface QuickShortcutPlace {
  slot: QuickSlotKey;
  label: string;
  x: number;
  y: number;
  nodeId?: string;
}

export const QUICK_SLOT_META: Record<QuickSlotKey, { title: string; emoji: string; color: string }> = {
  home: { title: 'منزل', emoji: '🏠', color: '#0ea5e9' },
  work: { title: 'محل کار', emoji: '🏢', color: '#6366f1' },
  school: { title: 'دانشگاه / مدرسه', emoji: '🎓', color: '#8b5cf6' },
  clinic: { title: 'کلینیک پرتردد', emoji: '🏥', color: '#e11d48' },
};

const QUICK_SLOTS_KEY = 'shiraz_quick_shortcuts_v1';

export function loadQuickShortcuts(): Record<Partial<QuickSlotKey>, QuickShortcutPlace | undefined> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(QUICK_SLOTS_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch {
    // ignore
  }
  return {} as Record<QuickSlotKey, QuickShortcutPlace | undefined>;
}

export function saveQuickShortcut(place: QuickShortcutPlace): Record<Partial<QuickSlotKey>, QuickShortcutPlace | undefined> {
  const cur = loadQuickShortcuts();
  const next = { ...cur, [place.slot]: place };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(QUICK_SLOTS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export function clearQuickShortcut(slot: QuickSlotKey): Record<Partial<QuickSlotKey>, QuickShortcutPlace | undefined> {
  const cur = loadQuickShortcuts();
  delete cur[slot];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(QUICK_SLOTS_KEY, JSON.stringify(cur));
    }
  } catch {
    // ignore
  }
  return { ...cur };
}

export type PoiCategory = 'attraction' | 'shopping' | 'clinic' | 'cafe_restaurant' | 'fuel_ev';

export interface NavigatorPoi {
  id: string;
  name: string;
  category: PoiCategory;
  shortDesc: string;
  address: string;
  phone: string;
  openingHours: string;
  rating: number;
  reviewCount: number;
  priceLevel: '$' | '$$' | '$$$';
  verified: boolean;
  tags: string[];
  linkedParkingNote: string;
  peakHint: string;
  /** Optional real uploaded photo URL; falls back cleanly to offline vector card SVG */
  imageUrl?: string;
  svgThumbDataUri: string;
  x: number;
  y: number;
}

export const POI_CATEGORY_META: Record<PoiCategory, { label: string; emoji: string; accent: string }> = {
  attraction: { label: 'جاذبه گردشگری', emoji: '🏛️', accent: '#d97706' },
  shopping: { label: 'کسب‌وکار / تجاری', emoji: '🛍️', accent: '#2563eb' },
  clinic: { label: 'مرکز درمانی', emoji: '🏥', accent: '#be123c' },
  cafe_restaurant: { label: 'کافه و رستوران', emoji: '☕', accent: '#9333ea' },
  fuel_ev: { label: 'سوخت و شارژ EV', emoji: '⚡', accent: '#0f766e' },
};

function makeOfflineSvgCard(bg1: string, bg2: string, emoji: string, subtitle: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="0 0 160 100">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="160" height="100" rx="12" fill="url(#g)"/>
    <circle cx="132" cy="24" r="32" fill="rgba(255,255,255,0.12)"/>
    <text x="80" y="50" font-size="34" text-anchor="middle" dominant-baseline="middle">${emoji}</text>
    <text x="80" y="82" font-family="sans-serif" font-size="11" font-weight="bold" fill="rgba(255,255,255,0.92)" text-anchor="middle">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const CUSTOM_POIS_KEY = 'shiraz_custom_pois_v1';

export function loadCustomPois(): NavigatorPoi[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CUSTOM_POIS_KEY);
      if (raw) return JSON.parse(raw) as NavigatorPoi[];
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveCustomPoi(poi: Omit<NavigatorPoi, 'id' | 'svgThumbDataUri'>): NavigatorPoi[] {
  const cm = POI_CATEGORY_META[poi.category];
  const created: NavigatorPoi = {
    ...poi,
    id: `poi_usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    svgThumbDataUri: makeOfflineSvgCard(cm.accent, '#0f172a', cm.emoji, poi.category),
  };
  const next = [created, ...loadCustomPois()].slice(0, 40);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_POIS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomPoi(poiId: string): NavigatorPoi[] {
  const next = loadCustomPois().filter((p) => p.id !== poiId);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_POIS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

/**
 * Compresses an uploaded image file client-side to a lightweight WebP/JPEG data URL
 * (max 420px edge, ~15–35 KB) so POI cards stay snappy even on weak mobile networks.
 */
export function compressImageFileToDataUrl(file: File, maxDim = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 6 * 1024 * 1024) {
      return reject(new Error('حجم تصویر نباید بیش از ۶ مگابایت باشد'));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('فرمت تصویر نامعتبر است'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.drawImage(img, 0, 0, w, h);
        const url = c.toDataURL('image/webp', 0.72);
        resolve(url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Generates a rich Shiraz POI directory anchored proportionally onto actual loaded network edges
 * (plus any user/business-registered custom POIs!) so every attraction & business is immediately routable!
 */
export function buildNetworkPoiCatalog(net: ShirazNetwork): NavigatorPoi[] {
  const custom = loadCustomPois();
  const edges = Object.values(net.edges ?? {});
  const pickXY = (idx: number, dx = 18, dy = -18): { x: number; y: number } => {
    if (edges.length === 0) return { x: idx * 80, y: idx * 30 };
    const e = edges[idx % edges.length];
    const mx = e.cx ?? ((net.nodes[e.fromNodeId]?.x ?? 0) + (net.nodes[e.toNodeId]?.x ?? 0)) / 2;
    const my = e.cy ?? ((net.nodes[e.fromNodeId]?.y ?? 0) + (net.nodes[e.toNodeId]?.y ?? 0)) / 2;
    return { x: Math.round(mx + dx), y: Math.round(my + dy) };
  };

  return [
    ...custom,
    {
      id: 'poi_hafezieh',
      name: 'آرامگاه حافظیه (جاذبه فرهنگی)',
      category: 'attraction',
      shortDesc: 'بنای تاریخی دوره زندیه و یکی از پربازدیدترین جاذبه‌های شیراز با باغ مصفا و نورپردازی شبانه.',
      address: 'بلوار گلستان، چهارراه ادبیات',
      phone: '071-32284552',
      openingHours: '۰۸:۳۰ تا ۲۲:۳۰',
      rating: 4.9,
      reviewCount: 18420,
      priceLevel: '$',
      verified: true,
      tags: ['تاریخی', 'نورپردازی شبانه', 'دسترسی معلولین', 'عکاسی'],
      linkedParkingNote: 'پارکینگ عمومی گلستان با فاصله ۲۲۰ متر (۳ دقیقه پیاده‌روی)',
      peakHint: 'پیک بازدید: عصر پنج‌شنبه و جمعه (۱۸ تا ۲۱)',
      svgThumbDataUri: makeOfflineSvgCard('#b45309', '#451a03', '🏛️', 'Hafezieh · Heritage'),
      ...pickXY(0, -18, 22),
    },
    {
      id: 'poi_arg',
      name: 'ارگ کریم‌خان و مجموعه زندیه',
      category: 'attraction',
      shortDesc: 'قلعه تاریخی مرکز شهر با حوض و نارنجستان، نزدیک بازار وکیل و حمام تاریخی.',
      address: 'میدان شهدا، خیابان کریم‌خان زند',
      phone: '071-32225365',
      openingHours: '۰۸:۰۰ تا ۲۱:۰۰',
      rating: 4.8,
      reviewCount: 11290,
      priceLevel: '$',
      verified: true,
      tags: ['مرکز تاریخی', 'مسیر پیاده‌راه', 'سرویس حمل‌ونقل عمومی'],
      linkedParkingNote: 'پارکینگ طبقاتی مجاور ایستگاه مترو زندیه توصیه می‌شود',
      peakHint: 'محدوده طرح ترافیک سبک در روزهای کاری',
      svgThumbDataUri: makeOfflineSvgCard('#92400e', '#78350f', '🏰', 'Karim Khan Citadel'),
      ...pickXY(1, 20, 20),
    },
    {
      id: 'poi_clinic_hub',
      name: 'کلینیک تخصصی و مرکز تصویربرداری ملاصدرا',
      category: 'clinic',
      shortDesc: 'مجموعه مطب‌ها، آزمایشگاه و داروخانه شبانه‌روزی با نوبت‌دهی آنلاین.',
      address: 'خیابان ملاصدرا، کوچه پزشکان',
      phone: '071-36474200',
      openingHours: '۰۷:۳۰ تا ۲۲:۰۰ (داروخانه ۲۴ساعته)',
      rating: 4.4,
      reviewCount: 1640,
      priceLevel: '$$',
      verified: true,
      tags: ['پارکینگ اقماری با شاتل', 'رمپ ویلچر', 'داروخانه شبانه‌روزی'],
      linkedParkingNote: 'پارکینگ اختصاصی محدود! پارکینگ اقماری با شاتل ۵ دقیقه‌ای پیشنهاد می‌شود.',
      peakHint: 'ساعات ویزیت شلوغ: ۱۶:۳۰ تا ۲۱:۰۰',
      svgThumbDataUri: makeOfflineSvgCard('#be123c', '#4c0519', '🏥', 'Medical Hub'),
      ...pickXY(2, -16, -24),
    },
    {
      id: 'poi_shopping',
      name: 'مجتمع تجاری و خدماتی ستاره فارس',
      category: 'shopping',
      shortDesc: 'پوشاک، لوازم دیجیتال، فودکورت و خدمات شهری با پارکینگ طبقاتی اختصاصی.',
      address: 'بلوار عفیف‌آباد',
      phone: '071-36291100',
      openingHours: '۱۰:۰۰ تا ۲۳:۰۰',
      rating: 4.6,
      reviewCount: 6820,
      priceLevel: '$$',
      verified: true,
      tags: ['کسب‌وکار تأییدشده', 'پارکینگ طبقاتی', 'فودکورت', 'کارت‌خوان'],
      linkedParkingNote: 'پارکینگ زیرزمینی ۲۴۰ واحدی با ورودی از لاین کندرو',
      peakHint: 'پیک خرید: ۱۹ تا ۲۲',
      svgThumbDataUri: makeOfflineSvgCard('#1d4ed8', '#1e1b4b', '🛍️', 'Retail & Mall'),
      ...pickXY(3, 24, -18),
    },
    {
      id: 'poi_cafe',
      name: 'کافه‌رستوران سنتی باغ زند',
      category: 'cafe_restaurant',
      shortDesc: 'فضای باز سنتی، غذای محلی شیرازی، اینترنت پرسرعت و فضای کار اشتراکی.',
      address: 'بلوار چمران، فرعی ۶',
      phone: '071-36249080',
      openingHours: '۰۹:۰۰ تا ۲۴:۰۰',
      rating: 4.7,
      reviewCount: 3420,
      priceLevel: '$$',
      verified: true,
      tags: ['غذای محلی', 'رزرو میز', 'Wi-Fi', 'جایگاه دوچرخه'],
      linkedParkingNote: 'پارک حاشیه‌ای هوشمند با سهمیه ۳۰ دقیقه‌ای رایگان',
      peakHint: 'پیک شام: ۲۰:۰۰ تا ۲۲:۳۰',
      svgThumbDataUri: makeOfflineSvgCard('#7e22ce', '#3b0764', '☕', 'Cafe & Dining'),
      ...pickXY(4, -22, 16),
    },
    {
      id: 'poi_ev_fuel',
      name: 'ایستگاه سوخت و شارژ سریع خودروهای برقی (EV)',
      category: 'fuel_ev',
      shortDesc: 'جایگاه بنزین، CNG و ۴ نازل شارژ سریع ۸۰kW خودروهای برقی به همراه کارواش.',
      address: 'بلوار شهید چمران',
      phone: '071-36258010',
      openingHours: '۲۴ ساعته',
      rating: 4.5,
      reviewCount: 980,
      priceLevel: '$',
      verified: true,
      tags: ['۲۴ ساعته', 'شارژ سریع EV', 'پمپ CNG', 'سوپرمارکت'],
      linkedParkingNote: 'صف تخلیه مجزا از معبر اصلی برای جلوگیری از ترافیک',
      peakHint: 'کم‌ترافیک‌ترین زمان: صبح زود و پس از ۲۳:۰۰',
      svgThumbDataUri: makeOfflineSvgCard('#0f766e', '#042f2e', '⚡', 'Fuel & EV Charge'),
      ...pickXY(5, 18, 22),
    },
  ];
}

export interface PoiCrowdStat {
  openVotes: number;
  closedVotes: number;
  parkingOkVotes: number;
  parkingFullVotes: number;
  updatedAtMs: number;
}

const POI_CROWD_KEY = 'shiraz_poi_crowd_checks_v1';

export function loadPoiCrowdChecks(): Record<string, PoiCrowdStat> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(POI_CROWD_KEY);
      if (raw) return JSON.parse(raw) as Record<string, PoiCrowdStat>;
    }
  } catch {
    // ignore
  }
  return {};
}

export function savePoiCrowdCheck(
  poiId: string,
  signal: 'open' | 'closed' | 'parking_ok' | 'parking_full',
): Record<string, PoiCrowdStat> {
  const all = loadPoiCrowdChecks();
  const cur: PoiCrowdStat = all[poiId] ?? {
    openVotes: 0,
    closedVotes: 0,
    parkingOkVotes: 0,
    parkingFullVotes: 0,
    updatedAtMs: Date.now(),
  };
  if (signal === 'open') cur.openVotes++;
  else if (signal === 'closed') cur.closedVotes++;
  else if (signal === 'parking_ok') cur.parkingOkVotes++;
  else cur.parkingFullVotes++;
  cur.updatedAtMs = Date.now();
  const next = { ...all, [poiId]: cur };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(POI_CROWD_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

