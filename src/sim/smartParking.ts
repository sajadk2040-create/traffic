import type { ShirazNetwork } from './types';

export type ParkingKind = 'multistory' | 'underground' | 'surface_lot' | 'park_and_ride' | 'on_street_metered';

export interface SmartParkingLot {
  id: string;
  name: string;
  kind: ParkingKind;
  x: number;
  y: number;
  edgeId?: string;
  totalSpaces: number;
  /** Manual baseline occupied spaces (optional; otherwise derived by diurnal curve) */
  baseOccupied?: number;
  baseHourlyRateToman: number;
  dynamicPricingEnabled: boolean;
  reservationEnabled: boolean;
  /** Maximum share of total capacity reservable online (default 35%) so walk-ins always have spots */
  maxReservationSharePct?: number;
  evChargers: number;
  disabledSpots: number;
  /** If attached to a clinic/hospital corridor to absorb double-parking spillover */
  linkedClinicTitle?: string;
  createdAtIso: string;
}

export interface ParkingReservation {
  code: string;
  lotId: string;
  lotName: string;
  plate: string;
  durationMin: number;
  quotedPriceToman: number;
  createdAtMs: number;
  holdExpiresAtMs: number;
  status: 'held' | 'checked_in' | 'cancelled' | 'expired';
}

export interface ParkingFacilityView {
  id: string;
  source: 'smart_lot' | 'building_hub' | 'service_facility';
  name: string;
  kind: ParkingKind;
  x: number;
  y: number;
  edgeId?: string;
  totalSpaces: number;
  occupiedSpaces: number;
  reservedSpaces: number;
  availableSpaces: number;
  /** Quota cap for online reservations (default 35% of total spaces) */
  onlineReservationCap: number;
  onlineReservableLeft: number;
  occupancyPct: number;
  status: 'available' | 'limited' | 'full';
  effectiveHourlyRateToman: number;
  surgeActive: boolean;
  reservationEnabled: boolean;
  evChargers: number;
  disabledSpots: number;
  linkedClinicTitle?: string;
}

export function diurnalOccupancyFactor(hourOfDay: number): number {
  const h = ((hourOfDay % 24) + 24) % 24;
  if (h >= 10 && h <= 13) return 0.78;
  if (h >= 17 && h <= 21) return 0.88;
  if (h >= 7 && h < 10) return 0.56;
  if (h >= 14 && h < 17) return 0.68;
  if (h >= 22 || h <= 5) return 0.25;
  return 0.42;
}

function calcRate(base: number, occPct: number, dynamic: boolean): { rate: number; surge: boolean } {
  if (!dynamic) return { rate: base, surge: false };
  if (occPct >= 90) return { rate: Math.round((base * 1.45) / 1000) * 1000, surge: true };
  if (occPct >= 75) return { rate: Math.round((base * 1.2) / 1000) * 1000, surge: true };
  if (occPct <= 35) return { rate: Math.round((base * 0.8) / 1000) * 1000, surge: false };
  return { rate: base, surge: false };
}

/**
 * Unified read model combining:
 * 1) Explicit `net.smartParkingLots`
 * 2) `net.buildings` where `kind === 'parking_hub'` or `parkingCap >= 15`
 * 3) `net.serviceFacilities` where `kind === 'park_and_ride'`
 */
export function listAllParkingFacilities(
  net: ShirazNetwork,
  hourOfDay = 18,
  nowMs = Date.now(),
): ParkingFacilityView[] {
  const out: ParkingFacilityView[] = [];
  const activeResByLot = new Map<string, number>();
  for (const r of net.parkingReservations ?? []) {
    if (r.status === 'held' && r.holdExpiresAtMs > nowMs) {
      activeResByLot.set(r.lotId, (activeResByLot.get(r.lotId) ?? 0) + 1);
    } else if (r.status === 'checked_in') {
      activeResByLot.set(r.lotId, (activeResByLot.get(r.lotId) ?? 0) + 1);
    }
  }

  const dFactor = diurnalOccupancyFactor(hourOfDay);

  const pushView = (
    id: string,
    source: ParkingFacilityView['source'],
    name: string,
    kind: ParkingKind,
    x: number,
    y: number,
    totalSpaces: number,
    baseOcc: number | undefined,
    baseRate: number,
    dyn: boolean,
    resEnabled: boolean,
    maxResSharePct: number,
    ev: number,
    disabled: number,
    edgeId?: string,
    linkedClinicTitle?: string,
  ) => {
    const total = Math.max(1, Math.round(totalSpaces));
    const seedJitter = ((id.charCodeAt(0) + id.length * 7) % 15) / 100 - 0.07;
    const rawOcc = baseOcc != null ? baseOcc : Math.round(total * Math.max(0.1, Math.min(0.96, dFactor + seedJitter)));
    const reserved = activeResByLot.get(id) ?? 0;
    const occupied = Math.max(0, Math.min(total - reserved, rawOcc));
    const available = Math.max(0, total - occupied - reserved);
    const onlineReservationCap = Math.max(0, Math.floor((total * Math.max(0, Math.min(100, maxResSharePct))) / 100));
    const onlineReservableLeft = Math.max(0, Math.min(available, onlineReservationCap - reserved));
    const occPct = Math.min(100, Math.round(((occupied + reserved) / total) * 100));
    const status: ParkingFacilityView['status'] =
      available <= 0 || occPct >= 95 ? 'full' : occPct >= 75 ? 'limited' : 'available';
    const { rate, surge } = calcRate(baseRate, occPct, dyn);
    out.push({
      id,
      source,
      name,
      kind,
      x,
      y,
      edgeId,
      totalSpaces: total,
      occupiedSpaces: occupied,
      reservedSpaces: reserved,
      availableSpaces: available,
      onlineReservationCap,
      onlineReservableLeft,
      occupancyPct: occPct,
      status,
      effectiveHourlyRateToman: rate,
      surgeActive: surge,
      reservationEnabled: resEnabled,
      evChargers: ev,
      disabledSpots: disabled,
      linkedClinicTitle,
    });
  };

  for (const lot of Object.values(net.smartParkingLots ?? {})) {
    pushView(
      lot.id,
      'smart_lot',
      lot.name,
      lot.kind,
      lot.x,
      lot.y,
      lot.totalSpaces,
      lot.baseOccupied,
      lot.baseHourlyRateToman,
      lot.dynamicPricingEnabled,
      lot.reservationEnabled,
      lot.maxReservationSharePct ?? 35,
      lot.evChargers,
      lot.disabledSpots,
      lot.edgeId,
      lot.linkedClinicTitle,
    );
  }

  for (const b of Object.values(net.buildings ?? {})) {
    const ba = b as any;
    const cap = Number(ba.parkingCap ?? ba.parkingCapacity ?? 0);
    const isHub = ba.kind === 'parking_hub' || String(ba.name ?? '').includes('پارکینگ') || cap >= 25;
    if (!isHub || cap <= 0) continue;
    if (net.smartParkingLots?.[b.id]) continue;
    pushView(
      `bldg_${b.id}`,
      'building_hub',
      String(ba.name ?? ba.label ?? 'پارکینگ طبقاتی / پایانه'),
      'multistory',
      Number(ba.x ?? 0),
      Number(ba.y ?? 0),
      cap,
      undefined,
      20000,
      true,
      true,
      35,
      ba.kind === 'parking_hub' ? 4 : 0,
      Math.max(1, Math.round(cap * 0.03)),
      ba.attachedEdgeId,
    );
  }

  for (const sf of Object.values(net.serviceFacilities ?? {})) {
    const sfa = sf as any;
    if (sfa.kind !== 'park_and_ride') continue;
    const ed = sfa.edgeId ? net.edges[sfa.edgeId] : undefined;
    const mx = ed
      ? ed.cx ?? ((net.nodes[ed.fromNodeId]?.x ?? 0) + (net.nodes[ed.toNodeId]?.x ?? 0)) / 2
      : Number(sfa.x ?? 0);
    const my = ed
      ? ed.cy ?? ((net.nodes[ed.fromNodeId]?.y ?? 0) + (net.nodes[ed.toNodeId]?.y ?? 0)) / 2
      : Number(sfa.y ?? 0);
    pushView(
      `sf_${sf.id}`,
      'service_facility',
      String(sfa.name ?? 'پارکینگ Park & Ride'),
      'park_and_ride',
      mx,
      my,
      Number(sfa.totalBays ?? 80),
      undefined,
      12000,
      false,
      true,
      30,
      4,
      3,
      sfa.edgeId,
    );
  }

  return out;
}

export interface NearestParkingHit {
  facility: ParkingFacilityView;
  distM: number;
  walkMin: number;
}

export function findNearestAvailableParking(
  net: ShirazNetwork,
  x: number,
  y: number,
  maxDistM = 1200,
  hourOfDay = 18,
): NearestParkingHit[] {
  const hits: NearestParkingHit[] = [];
  for (const f of listAllParkingFacilities(net, hourOfDay)) {
    if (f.availableSpaces <= 0) continue;
    const d = Math.hypot(f.x - x, f.y - y);
    if (d > maxDistM) continue;
    hits.push({
      facility: f,
      distM: Math.round(d),
      walkMin: Math.max(1, Math.round(d / 75)),
    });
  }
  hits.sort((a, b) => a.distM - b.distM);
  return hits;
}

export function reserveParkingSpot(
  net: ShirazNetwork,
  lotId: string,
  plate: string,
  durationMin = 120,
  hourOfDay = 18,
  nowMs = Date.now(),
): { ok: true; reservation: ParkingReservation } | { ok: false; error: string } {
  const cleanPlate = plate.trim();
  if (cleanPlate.length < 3) {
    return { ok: false, error: 'پلاک خودرو نامعتبر است' };
  }
  const fac = listAllParkingFacilities(net, hourOfDay, nowMs).find((f) => f.id === lotId);
  if (!fac) return { ok: false, error: 'پارکینگ موردنظر یافت نشد' };
  if (!fac.reservationEnabled) return { ok: false, error: 'این پارکینگ قابلیت رزرو آنلاین ندارد' };
  if (fac.availableSpaces <= 0) return { ok: false, error: 'ظرفیت آزاد تکمیل است' };
  if (fac.onlineReservableLeft <= 0) {
    return {
      ok: false,
      error: `سهمیه رزرو آنلاین (${fac.onlineReservationCap} جای پارک) تکمیل شده — باقی ظرفیت ویژه مراجعه حضوری است`,
    };
  }

  if (!net.parkingReservations) net.parkingReservations = [];
  const dup = net.parkingReservations.find(
    (r) => r.plate === cleanPlate && r.status === 'held' && r.holdExpiresAtMs > nowMs,
  );
  if (dup) {
    return { ok: false, error: `این پلاک یک رزرو فعال در «${dup.lotName}» دارد (ضد احتکار جای پارک)` };
  }

  const hours = Math.max(0.5, durationMin / 60);
  const res: ParkingReservation = {
    code: `PK-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    lotId: fac.id,
    lotName: fac.name,
    plate: cleanPlate,
    durationMin,
    quotedPriceToman: Math.round((fac.effectiveHourlyRateToman * hours) / 1000) * 1000,
    createdAtMs: nowMs,
    holdExpiresAtMs: nowMs + 15 * 60_000, // 15-min arrival hold window
    status: 'held',
  };
  net.parkingReservations.unshift(res);
  return { ok: true, reservation: res };
}

export function cancelParkingReservation(net: ShirazNetwork, code: string): boolean {
  const r = net.parkingReservations?.find((x) => x.code === code && x.status === 'held');
  if (!r) return false;
  r.status = 'cancelled';
  return true;
}

/** Transitions a valid held reservation to checked-in upon gate arrival / ANPR match */
export function checkInParkingReservation(net: ShirazNetwork, code: string, nowMs = Date.now()): boolean {
  const r = net.parkingReservations?.find(
    (x) => x.code === code && x.status === 'held' && x.holdExpiresAtMs > nowMs,
  );
  if (!r) return false;
  r.status = 'checked_in';
  return true;
}

/** Marks elapsed arrival-hold reservations as expired so quota & spots are freed cleanly */
export function pruneExpiredReservations(net: ShirazNetwork, nowMs = Date.now()): number {
  if (!net.parkingReservations?.length) return 0;
  let expiredCount = 0;
  for (const r of net.parkingReservations) {
    if (r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
      r.status = 'expired';
      expiredCount++;
    }
  }
  return expiredCount;
}

/**
 * Returns both the nearest available parking lot AND the cheapest available lot
 * within comfortable walking distance (<= 600m / ~8 min walk) to reduce cruising & overpaying.
 */
export function findBestParkingOptions(
  net: ShirazNetwork,
  x: number,
  y: number,
  hourOfDay = 18,
  maxWalkM = 600,
): { nearest: NearestParkingHit | null; cheapestWalkable: NearestParkingHit | null; savingsToman: number } {
  const all = findNearestAvailableParking(net, x, y, 10000, hourOfDay);
  if (all.length === 0) return { nearest: null, cheapestWalkable: null, savingsToman: 0 };
  const nearest = all[0];
  const walkable = all.filter((h) => h.distM <= maxWalkM);
  const cheapestWalkable = walkable.length > 0
    ? [...walkable].sort((a, b) => a.facility.effectiveHourlyRateToman - b.facility.effectiveHourlyRateToman)[0]
    : nearest;
  const savingsToman = Math.max(
    0,
    nearest.facility.effectiveHourlyRateToman - cheapestWalkable.facility.effectiveHourlyRateToman,
  );
  return { nearest, cheapestWalkable: savingsToman > 0 ? cheapestWalkable : null, savingsToman };
}

/** Seeds 3 realistic Shiraz smart parking facilities anchored to loaded edges */
export function seedDemoParkingLots(net: ShirazNetwork): number {
  const edges = Object.values(net.edges);
  if (edges.length === 0) return 0;
  if (!net.smartParkingLots) net.smartParkingLots = {};
  const pickPos = (i: number, dx = 28, dy = -26) => {
    const e = edges[i % edges.length];
    const mx = e.cx ?? ((net.nodes[e.fromNodeId]?.x ?? 0) + (net.nodes[e.toNodeId]?.x ?? 0)) / 2;
    const my = e.cy ?? ((net.nodes[e.fromNodeId]?.y ?? 0) + (net.nodes[e.toNodeId]?.y ?? 0)) / 2;
    return { x: Math.round(mx + dx), y: Math.round(my + dy), edgeId: e.id };
  };
  const nowIso = new Date().toISOString();
  const p0 = pickPos(0, 32, -28);
  const p2 = pickPos(2, 36, 26);
  const p4 = pickPos(4, -30, 30);

  const demos: SmartParkingLot[] = [
    {
      id: 'pk_demo_mollasadra',
      name: 'پارکینگ طبقاتی هوشمند ملاصدرا',
      kind: 'multistory',
      x: p0.x,
      y: p0.y,
      edgeId: p0.edgeId,
      totalSpaces: 140,
      baseHourlyRateToman: 25000,
      dynamicPricingEnabled: true,
      reservationEnabled: true,
      evChargers: 8,
      disabledSpots: 6,
      createdAtIso: nowIso,
    },
    {
      id: 'pk_demo_clinic_shuttle',
      name: 'پارکینگ اقماری مراکز درمانی (شاتل)',
      kind: 'underground',
      x: p2.x,
      y: p2.y,
      edgeId: p2.edgeId,
      totalSpaces: 95,
      baseHourlyRateToman: 18000,
      dynamicPricingEnabled: true,
      reservationEnabled: true,
      evChargers: 4,
      disabledSpots: 8,
      linkedClinicTitle: 'مجموعه کلینیک و مطب فاقد پارکینگ',
      createdAtIso: nowIso,
    },
    {
      id: 'pk_demo_pr_ev',
      name: 'پارکینگ Park & Ride مترو (EV)',
      kind: 'park_and_ride',
      x: p4.x,
      y: p4.y,
      edgeId: p4.edgeId,
      totalSpaces: 180,
      baseHourlyRateToman: 10000,
      dynamicPricingEnabled: false,
      reservationEnabled: true,
      evChargers: 12,
      disabledSpots: 10,
      createdAtIso: nowIso,
    },
  ];

  let added = 0;
  for (const d of demos) {
    if (!net.smartParkingLots[d.id]) {
      net.smartParkingLots[d.id] = d;
      added++;
    }
  }
  return added;
}

export interface SavedParkedCar {
  x: number;
  y: number;
  note: string;
  lotName?: string;
  savedAtMs: number;
}

const PARKED_CAR_KEY = 'shiraz_saved_parked_car_v1';

export function saveParkedCarSpot(spot: SavedParkedCar): SavedParkedCar {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PARKED_CAR_KEY, JSON.stringify(spot));
    }
  } catch {
    // ignore storage quota errors
  }
  return spot;
}

export function loadParkedCarSpot(): SavedParkedCar | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PARKED_CAR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return parsed as SavedParkedCar;
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearParkedCarSpot(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PARKED_CAR_KEY);
    }
  } catch {
    // ignore
  }
}

