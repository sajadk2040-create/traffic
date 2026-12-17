/**
 * Phase CG: Neshan-Inspired Navigator Enhancements
 * - Intercity Highway Amenities Strip (<=400m projection along remaining route, same-side check)
 * - Safety-Gated Geo-Targeted & General Ads Engine (<=8 km/h for >=3s, >150m from maneuver,
 *   no hazard/P0-P1, <300ms auto-hide above 12 km/h, 1/3min & 4/trip caps, Jalali schedule, CPM/CPC + LED bundle)
 * - 5-Mode Trip Selector, 3x3 Dark Report Grid, Provincial Offline Packs, Weather/AQI Chip & Share Links
 */

import { jalaliToGregorian, type JalaliDate } from './scheduledEvents';

export type HighwayAmenityKind =
  | 'fuel'
  | 'cng'
  | 'ev_charger'
  | 'rest_area'
  | 'wc'
  | 'prayer'
  | 'emergency'
  | 'repair'
  | 'shop';

export const HIGHWAY_AMENITY_META: Record<
  HighwayAmenityKind,
  { label: string; icon: string; color: string }
> = {
  fuel: { label: 'پمپ بنزین', icon: '⛽', color: '#dc2626' },
  cng: { label: 'CNG', icon: '🔵', color: '#0284c7' },
  ev_charger: { label: 'شارژ EV', icon: '⚡', color: '#16a34a' },
  rest_area: { label: 'استراحتگاه', icon: '☕', color: '#b45309' },
  wc: { label: 'سرویس بهداشتی', icon: '🚻', color: '#475569' },
  prayer: { label: 'نمازخانه', icon: '🕌', color: '#0f766e' },
  emergency: { label: 'اورژانس/هلال‌احمر', icon: '🚑', color: '#be123c' },
  repair: { label: 'تعمیرگاه/پنچرگیری', icon: '🔧', color: '#7c3aed' },
  shop: { label: 'سوپرمارکت/غذا', icon: '🛒', color: '#ea580c' },
};

export interface HighwayAmenity {
  id: string;
  kind: HighwayAmenityKind;
  name: string;
  x: number;
  y: number;
  open24h: boolean;
  rating: number;
  corridorName: string;
}

export interface ProjectedAmenity extends HighwayAmenity {
  distanceAheadM: number;
  lateralOffsetM: number;
  side: 'same_side_right' | 'opposite_side_left';
}

export function isIntercityRoute(routeLengthM: number, thresholdM = 10_000): boolean {
  return routeLengthM >= thresholdM;
}

/**
 * Projects amenities along the remaining route polyline, filtering by max lateral offset (<=400m)
 * and preferring same-side (right-hand traffic) stops ahead of the driver.
 */
export function projectHighwayAmenities(
  routePoints: Array<{ x: number; y: number }>,
  amenities: HighwayAmenity[],
  opts?: { maxLateralM?: number; sameSideOnly?: boolean; progressedM?: number; limit?: number },
): ProjectedAmenity[] {
  if (routePoints.length < 2 || amenities.length === 0) return [];
  const maxLat = opts?.maxLateralM ?? 400;
  const progressed = Math.max(0, opts?.progressedM ?? 0);
  const limit = opts?.limit ?? 8;

  // Build cumulative station lengths along route
  const cumLen: number[] = [0];
  for (let i = 1; i < routePoints.length; i++) {
    const dx = routePoints[i].x - routePoints[i - 1].x;
    const dy = routePoints[i].y - routePoints[i - 1].y;
    cumLen.push(cumLen[i - 1] + Math.hypot(dx, dy));
  }

  const out: ProjectedAmenity[] = [];
  for (const am of amenities) {
    let bestDist = Infinity;
    let bestAlong = 0;
    let bestSide: 'same_side_right' | 'opposite_side_left' = 'same_side_right';

    for (let i = 1; i < routePoints.length; i++) {
      const a = routePoints[i - 1];
      const b = routePoints[i];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLenSq = vx * vx + vy * vy;
      if (segLenSq < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((am.x - a.x) * vx + (am.y - a.y) * vy) / segLenSq));
      const px = a.x + vx * t;
      const py = a.y + vy * t;
      const d = Math.hypot(am.x - px, am.y - py);
      if (d < bestDist) {
        bestDist = d;
        bestAlong = cumLen[i - 1] + Math.sqrt(segLenSq) * t;
        // 2D cross product (in screen/canvas Y-down or world Y-up, positive/negative distinguishes sides consistently)
        const cross = vx * (am.y - a.y) - vy * (am.x - a.x);
        bestSide = cross >= 0 ? 'same_side_right' : 'opposite_side_left';
      }
    }

    const aheadM = Math.round(bestAlong - progressed);
    if (aheadM < 50 || bestDist > maxLat) continue;
    if (opts?.sameSideOnly && bestSide !== 'same_side_right') continue;
    out.push({
      ...am,
      distanceAheadM: aheadM,
      lateralOffsetM: Math.round(bestDist),
      side: bestSide,
    });
  }

  out.sort((a, b) => a.distanceAheadM - b.distanceAheadM);
  return out.slice(0, limit);
}

export function buildDemoShirazHighwayAmenities(routePoints: Array<{ x: number; y: number }>): HighwayAmenity[] {
  if (routePoints.length < 2) return [];
  const sampleAt = (frac: number) => {
    const idx = Math.min(routePoints.length - 1, Math.max(0, Math.floor(routePoints.length * frac)));
    const next = routePoints[Math.min(routePoints.length - 1, idx + 1)] ?? routePoints[idx];
    const p = routePoints[idx];
    const dx = next.x - p.x;
    const dy = next.y - p.y;
    const L = Math.max(1, Math.hypot(dx, dy));
    // Place ~90m on the right side of travel
    return { x: p.x + (-dy / L) * 90, y: p.y + (dx / L) * 90 };
  };
  const p1 = sampleAt(0.18);
  const p2 = sampleAt(0.36);
  const p3 = sampleAt(0.55);
  const p4 = sampleAt(0.72);
  const p5 = sampleAt(0.86);
  return [
    { id: 'am_fuel_1', kind: 'fuel', name: 'جایگاه سوخت خلیج‌فارس', x: p1.x, y: p1.y, open24h: true, rating: 4.3, corridorName: 'محور اصلی' },
    { id: 'am_cng_1', kind: 'cng', name: 'جایگاه CNG مهرگان', x: p2.x, y: p2.y, open24h: true, rating: 4.0, corridorName: 'محور اصلی' },
    { id: 'am_rest_1', kind: 'rest_area', name: 'مجتمع خدماتی و استراحتگاه حافظ', x: p3.x, y: p3.y, open24h: true, rating: 4.6, corridorName: 'محور اصلی' },
    { id: 'am_ev_1', kind: 'ev_charger', name: 'ایستگاه شارژ سریع خودرو برقی', x: p4.x, y: p4.y, open24h: true, rating: 4.5, corridorName: 'محور اصلی' },
    { id: 'am_wc_1', kind: 'wc', name: 'نمازخانه و سرویس بهداشتی بین‌راهی', x: p5.x, y: p5.y, open24h: true, rating: 4.2, corridorName: 'محور اصلی' },
  ];
}

// ---------------------------------------------------------------------------
// Safety-Gated Geo-Targeted & General Ads Engine
// ---------------------------------------------------------------------------

export type AdTargetMode = 'general' | 'city' | 'district' | 'radius_m' | 'intercity_corridor';

export interface GeoAdCampaign {
  id: string;
  advertiser: string;
  headline: string;
  offerText: string;
  targetMode: AdTargetMode;
  targetDistrict?: number;
  targetRadiusM?: number;
  billingModel: 'CPM' | 'CPC';
  rateToman: number; // per 1000 impressions (CPM) or per click (CPC)
  bundleWithLedBillboard: boolean;
  startJalali: JalaliDate;
  endJalali: JalaliDate;
  ctaLabel: string;
  placeCoord?: { x: number; y: number };
}

export interface AdSafetyGateInput {
  speedKmh: number;
  stoppedDwellMs: number;
  currentlyVisible: boolean;
  nextManeuverDistM: number;
  hasActiveHazard: boolean;
  hasEmergencyP0P1: boolean;
  msSinceLastAd: number;
  adsShownInTrip: number;
  userDismissed: boolean;
}

export interface AdSafetyGateResult {
  allowed: boolean;
  fadeOutMs: number;
  blockedReason?: string;
}

/**
 * STRICT 5-Gate Safety Lock for in-navigator ads:
 * 1) Auto-hide in <300ms (220ms) if speed > 12 km/h while visible
 * 2) Require speed <= 8 km/h steadily for >= 3000ms to show
 * 3) No maneuver within 150m
 * 4) No active road hazard or P0/P1 emergency alert
 * 5) Frequency cap: <= 1 ad per 3 min AND <= 4 ads per trip, and respect user dismiss
 */
export function evaluateAdEligibility(input: AdSafetyGateInput): AdSafetyGateResult {
  if (input.userDismissed) {
    return { allowed: false, fadeOutMs: 180, blockedReason: 'کاربر آگهی را بسته است' };
  }
  if (input.currentlyVisible && input.speedKmh > 12) {
    return { allowed: false, fadeOutMs: 220, blockedReason: 'بستن خودکار ایمنی: سرعت بالاتر از ۱۲ km/h' };
  }
  if (input.speedKmh > 8) {
    return { allowed: false, fadeOutMs: 220, blockedReason: 'آگهی فقط در توقف/ترافیک سنگین (≤۸ km/h) مجاز است' };
  }
  if (input.stoppedDwellMs < 3000) {
    return { allowed: false, fadeOutMs: 220, blockedReason: 'در انتظار پایداری توقف (≥۳ ثانیه)' };
  }
  if (input.nextManeuverDistM <= 150) {
    return { allowed: false, fadeOutMs: 150, blockedReason: 'نزدیکی به مانور گردش/تقاطع (≤۱۵۰m)' };
  }
  if (input.hasActiveHazard || input.hasEmergencyP0P1) {
    return { allowed: false, fadeOutMs: 120, blockedReason: 'وجود هشدار خطر جاده یا انسداد اضطراری P0/P1' };
  }
  if (!input.currentlyVisible && input.msSinceLastAd < 180_000) {
    return { allowed: false, fadeOutMs: 220, blockedReason: 'سقف زمانی آگهی: حداکثر ۱ آگهی در هر ۳ دقیقه' };
  }
  if (!input.currentlyVisible && input.adsShownInTrip >= 4) {
    return { allowed: false, fadeOutMs: 220, blockedReason: 'سقف نمایش در این سفر (۴ آگهی) تکمیل شده است' };
  }
  return { allowed: true, fadeOutMs: 220 };
}

export function isCampaignActiveOnDate(campaign: GeoAdCampaign, date: Date = new Date()): boolean {
  const s = jalaliToGregorian(campaign.startJalali).getTime();
  const e = jalaliToGregorian(campaign.endJalali).getTime() + 86_399_000;
  const now = date.getTime();
  return now >= s && now <= e;
}

export function computeAdCampaignQuote(
  campaign: Pick<GeoAdCampaign, 'billingModel' | 'rateToman' | 'bundleWithLedBillboard'>,
  units: number,
): { grossToman: number; bundleDiscountToman: number; netToman: number } {
  const safeUnits = Math.max(1, units);
  const grossToman = campaign.billingModel === 'CPM'
    ? Math.round((safeUnits / 1000) * campaign.rateToman)
    : Math.round(safeUnits * campaign.rateToman);
  const bundleDiscountToman = campaign.bundleWithLedBillboard ? Math.round(grossToman * 0.15) : 0;
  return { grossToman, bundleDiscountToman, netToman: grossToman - bundleDiscountToman };
}

export const DEMO_GEO_ADS: GeoAdCampaign[] = [
  {
    id: 'ad_cafe_1',
    advertiser: 'مجتمع خدماتی حافظ (بین‌راهی)',
    headline: 'تخفیف ۱۵٪ بنزین + قهوه ویژه مسافران شیراز',
    offerText: 'مخصوص توقف پشت چراغ قرمز / ترافیک سنگین — قابل ذخیره در مسیر',
    targetMode: 'intercity_corridor',
    billingModel: 'CPM',
    rateToman: 45_000,
    bundleWithLedBillboard: true,
    startJalali: { jy: 1405, jm: 1, jd: 1 },
    endJalali: { jy: 1406, jm: 12, jd: 29 },
    ctaLabel: 'مسیریابی به محل',
  },
  {
    id: 'ad_oil_2',
    advertiser: 'تعویض روغن و سرویس سریع پارس',
    headline: 'چکاپ رایگان لنت و باد لاستیک در بلوار چمران',
    offerText: 'نمایش ایمن فقط در سرعت ≤ ۸ km/h',
    targetMode: 'district',
    targetDistrict: 1,
    billingModel: 'CPC',
    rateToman: 3_500,
    bundleWithLedBillboard: false,
    startJalali: { jy: 1405, jm: 1, jd: 1 },
    endJalali: { jy: 1406, jm: 12, jd: 29 },
    ctaLabel: 'مشاهده جزئیات',
  },
];

// ---------------------------------------------------------------------------
// Neshan-Style Auxiliary Widgets (5 Trip Modes, 3x3 Reports, Offline Packs, Share)
// ---------------------------------------------------------------------------

export type TripTravelMode = 'car' | 'transit' | 'motorcycle' | 'bicycle' | 'walk';

export const TRIP_MODES_META: Array<{ id: TripTravelMode; label: string; icon: string }> = [
  { id: 'car', label: 'خودرو', icon: '🚗' },
  { id: 'transit', label: 'مترو/اتوبوس', icon: '🚌' },
  { id: 'motorcycle', label: 'موتور', icon: '🛵' },
  { id: 'bicycle', label: 'دوچرخه', icon: '🚲' },
  { id: 'walk', label: 'پیاده', icon: '🚶' },
];

export const DARK_REPORT_GRID_9 = [
  { id: 'police', label: 'پلیس', icon: '👮' },
  { id: 'camera', label: 'دوربین سرعت', icon: '📷' },
  { id: 'accident', label: 'تصادف', icon: '💥' },
  { id: 'traffic', label: 'ترافیک سنگین', icon: '🚦' },
  { id: 'pothole', label: 'دست‌انداز/چاله', icon: '🕳️' },
  { id: 'road_closed', label: 'مسیر بسته', icon: '🚧' },
  { id: 'missing_marking', label: 'خط‌کشی/نقص', icon: '🎨' },
  { id: 'flood', label: 'آب‌گرفتگی', icon: '🌊' },
  { id: 'encroachment', label: 'سدمعبر', icon: '🛍️' },
] as const;

export interface OfflineProvincePack {
  id: string;
  province: string;
  sizeMb: number;
  version: string;
  installed: boolean;
}

export const DEFAULT_PROVINCIAL_PACKS: OfflineProvincePack[] = [
  { id: 'fars', province: 'فارس (شیراز و محورهای بین‌راهی)', sizeMb: 142, version: '1405.09', installed: true },
  { id: 'isfahan', province: 'اصفهان', sizeMb: 128, version: '1405.09', installed: false },
  { id: 'bushehr', province: 'بوشهر', sizeMb: 64, version: '1405.08', installed: false },
  { id: 'tehran', province: 'تهران و البرز', sizeMb: 215, version: '1405.09', installed: false },
  { id: 'yazd', province: 'یزد', sizeMb: 58, version: '1405.08', installed: false },
];

export function buildShareLinks(title: string, lat = 29.6195, lon = 52.531): {
  deepText: string;
  whatsappUrl: string;
  snappUrl: string;
  tapsiUrl: string;
} {
  const safeCoords = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const deepText = `${title} — موقعیت: https://maps.shiraz.local/?ll=${safeCoords}`;
  return {
    deepText,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(deepText)}`,
    snappUrl: `https://app.snapp.taxi/pre-ride?dest_lat=${lat.toFixed(5)}&dest_lng=${lon.toFixed(5)}`,
    tapsiUrl: `https://app.tapsi.cab/?dest=${encodeURIComponent(safeCoords)}`,
  };
}
