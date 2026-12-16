import type { NavigationRouteOption } from './navigator';

export interface SavedFamilyPlate {
  id: string;
  label: string;
  plate: string;
}

const PLATES_KEY = 'shiraz_family_plates_v1';

export function loadFamilyPlates(): SavedFamilyPlate[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PLATES_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length > 0) return arr as SavedFamilyPlate[];
      }
    }
  } catch {
    // ignore
  }
  return [
    { id: 'pl_1', label: 'خودروی خودم', plate: '۴۵ج۷۸۲-۶۳' },
    { id: 'pl_2', label: 'خودروی خانواده', plate: '۱۸ب۳۴۱-۶۳' },
  ];
}

export function saveFamilyPlate(label: string, plate: string): SavedFamilyPlate[] {
  const cleanP = plate.trim();
  if (cleanP.length < 3) return loadFamilyPlates();
  const cur = loadFamilyPlates().filter((x) => x.plate !== cleanP);
  const next = [{ id: `pl_${Date.now().toString(36)}`, label: label.trim() || 'خودرو', plate: cleanP }, ...cur].slice(0, 6);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PLATES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteFamilyPlate(id: string): SavedFamilyPlate[] {
  const next = loadFamilyPlates().filter((x) => x.id !== id);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PLATES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export interface RouteEcoMetrics {
  distanceKm: number;
  estFuelLiters: number;
  estFuelCostToman: number;
  estCo2Kg: number;
  ecoScore: number; // 0..100
  /** Fuel & CO2 saved compared to worst route option */
  savedLitersVsWorst: number;
  savedTomanVsWorst: number;
}

const FUEL_PRICE_PER_LITER_TOMAN = 3000;

/**
 * Computes realistic fuel burn (L), cost (Toman), CO2 (kg), and 0–100 Eco-Score
 * from route distance & average speed (stop-and-go congestion penalty below 28 km/h).
 */
export function computeRouteEcoMetrics(
  distanceM: number,
  etaMin: number,
  baselineFuelLiters?: number,
): RouteEcoMetrics {
  const distanceKm = Math.max(0.05, distanceM / 1000);
  const avgKmh = etaMin > 0 ? distanceKm / (etaMin / 60) : 35;
  // Base 8.2 L/100km, rises sharply in stop-and-go congestion (< 25 km/h)
  const congestionFactor = avgKmh < 15 ? 1.55 : avgKmh < 25 ? 1.32 : avgKmh < 38 ? 1.1 : avgKmh > 95 ? 1.18 : 1.0;
  const estFuelLiters = Number(((distanceKm * 0.082) * congestionFactor).toFixed(2));
  const estFuelCostToman = Math.round(estFuelLiters * FUEL_PRICE_PER_LITER_TOMAN);
  const estCo2Kg = Number((estFuelLiters * 2.31).toFixed(2));
  const ecoScore = Math.max(20, Math.min(99, Math.round(100 - (congestionFactor - 1) * 70 - Math.min(18, distanceKm * 1.1))));
  const base = baselineFuelLiters ?? estFuelLiters;
  const savedLitersVsWorst = Number(Math.max(0, base - estFuelLiters).toFixed(2));
  const savedTomanVsWorst = Math.round(savedLitersVsWorst * FUEL_PRICE_PER_LITER_TOMAN);
  return { distanceKm: Number(distanceKm.toFixed(2)), estFuelLiters, estFuelCostToman, estCo2Kg, ecoScore, savedLitersVsWorst, savedTomanVsWorst };
}

export function compareRoutesEco(routes: NavigationRouteOption[]): Map<string, RouteEcoMetrics> {
  const out = new Map<string, RouteEcoMetrics>();
  if (routes.length === 0) return out;
  const raw = routes.map((r) => computeRouteEcoMetrics(r.distanceM, r.etaMin));
  const worstFuel = Math.max(...raw.map((x) => x.estFuelLiters));
  routes.forEach((r, idx) => {
    out.set(String(idx), computeRouteEcoMetrics(r.distanceM, r.etaMin, worstFuel));
  });
  return out;
}

export function buildEtaShareText(destLabel: string, etaMin: number, distanceM: number): string {
  const arrival = new Date(Date.now() + Math.max(1, etaMin) * 60_000);
  const hh = String(arrival.getHours()).padStart(2, '0');
  const mm = String(arrival.getMinutes()).padStart(2, '0');
  const distKm = (distanceM / 1000).toFixed(1);
  return `📍 در مسیر «${destLabel}» هستم — فاصله: ${distKm} کیلومتر | زمان باقی‌مانده: ${Math.max(1, Math.round(etaMin))} دقیقه | ساعت رسیدن تقریبی: ${hh}:${mm}`;
}
