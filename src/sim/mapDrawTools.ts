import { closestPointOnEdge } from './geometry';
import { addBlackspotRecord } from './safety';
import type {
  ActiveMobilityPath,
  ActivePathMode,
  CrashCause,
  CrashSeverity,
  FreightZone,
  Point2D,
  ShirazNetwork,
} from './types';

export type MapDrawMode = 'freight_zone' | 'blackspot' | 'active_path';

export interface MapDrawSession {
  mode: MapDrawMode;
  name: string;
  points: Point2D[];
  // freight_zone options
  maxWeightTons?: number;
  restrictedStartHour?: number;
  restrictedEndHour?: number;
  // blackspot options
  severity?: CrashSeverity;
  causes?: CrashCause[];
  // active_path options
  activeMode?: ActivePathMode;
  widthM?: number;
}

export interface MapDrawCommitResult {
  ok: boolean;
  id?: string;
  edgeId?: string;
  message: string;
}

export const MAP_DRAW_MODE_META: Record<
  MapDrawMode,
  { label: string; minPoints: number; color: string; hint: string }
> = {
  freight_zone: {
    label: 'محدوده ممنوعیت بار (Polygon)',
    minPoints: 3,
    color: '#dc2626',
    hint: 'حداقل ۳ راس روی نقشه بزنید و سپس «ذخیره و اتمام» را انتخاب کنید',
  },
  blackspot: {
    label: 'نقطه حادثه‌خیز (Blackspot)',
    minPoints: 1,
    color: '#b91c1c',
    hint: 'یک نقطه روی معبر مورد نظر کلیک/لمس کنید',
  },
  active_path: {
    label: 'مسیر دوچرخه / پیاده (Active Path)',
    minPoints: 2,
    color: '#059669',
    hint: 'حداقل ۲ نقطه روی مسیر کلیک/لمس کنید و سپس «ذخیره و اتمام» را بزنید',
  },
};

export function computePolylineLengthM(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return Math.round(sum);
}

/** Shoelace polygon area in square meters (world coordinates are metric) */
export function computePolygonAreaSqM(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.round(Math.abs(twice) * 0.5);
}

export function commitMapDrawSession(
  net: ShirazNetwork,
  session: MapDrawSession,
): MapDrawCommitResult {
  if (session.mode === 'freight_zone') {
    if (session.points.length < 3) {
      return { ok: false, message: 'برای ثبت محدوده بار حداقل ۳ راس لازم است' };
    }
    if (!net.freightZones) net.freightZones = {};
    const id = `fz_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const zone: FreightZone = {
      id,
      name: session.name.trim() || `زون محدودیت بار ${Object.keys(net.freightZones).length + 1}`,
      polygon: session.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      maxWeightTons: Math.max(1, session.maxWeightTons ?? 6),
      restrictedStartHour: Math.max(0, Math.min(23, session.restrictedStartHour ?? 7)),
      restrictedEndHour: Math.max(0, Math.min(23, session.restrictedEndHour ?? 21)),
      active: true,
    };
    net.freightZones[id] = zone;
    const areaHa = (computePolygonAreaSqM(zone.polygon) / 10000).toFixed(1);
    return {
      ok: true,
      id,
      message: `محدوده «${zone.name}» (${areaHa} هکتار · حداکثر ${zone.maxWeightTons} تن) ثبت شد`,
    };
  }

  if (session.mode === 'blackspot') {
    const pt = session.points[0];
    if (!pt) return { ok: false, message: 'ابتدا روی معبر مورد نظر کلیک کنید' };
    let bestEdgeId: string | null = null;
    let bestStationM = 0;
    let bestDist = Infinity;
    for (const ed of Object.values(net.edges)) {
      const hit = closestPointOnEdge(ed, net.nodes, pt);
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        bestEdgeId = ed.id;
        bestStationM = hit.s;
      }
    }
    if (!bestEdgeId) {
      return { ok: false, message: 'معبری در نزدیکی نقطه انتخاب‌شده یافت نشد' };
    }
    const sev = session.severity ?? 'injury';
    const rec = addBlackspotRecord(net, {
      edgeId: bestEdgeId,
      stationM: bestStationM,
      severity: sev,
      causes: session.causes?.length ? session.causes : ['driver_inattention'],
      fatalCount: sev === 'fatal' ? 1 : 0,
      injuryCount: sev === 'injury' ? 1 : 0,
      pdoCount: sev === 'pdo' ? 1 : 0,
      note: session.name.trim() || 'ثبت مستقیم از روی نقشه',
    });
    if (!rec) return { ok: false, message: 'ثبت نقطه حادثه‌خیز ناموفق بود' };
    return {
      ok: true,
      id: rec.id,
      edgeId: bestEdgeId,
      message: `نقطه حادثه‌خیز روی معبر «${net.edges[bestEdgeId]?.name || bestEdgeId}» (کیلومتراژ ${rec.stationM}m) ثبت شد`,
    };
  }

  // active_path
  if (session.points.length < 2) {
    return { ok: false, message: 'برای ثبت مسیر پیاده/دوچرخه حداقل ۲ نقطه لازم است' };
  }
  if (!net.activePaths) net.activePaths = [];
  const id = `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const activeMode = session.activeMode ?? 'bike_protected';
  const path: ActiveMobilityPath = {
    id,
    name: session.name.trim() || `مسیر فعال ${net.activePaths.length + 1}`,
    mode: activeMode,
    points: session.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    widthM: Math.max(1.5, Math.min(8, session.widthM ?? (activeMode === 'ped_walkway' ? 3.5 : 2.8))),
    lightingOk: true,
    enabled: true,
  };
  net.activePaths.push(path);
  const lenM = computePolylineLengthM(path.points);
  return {
    ok: true,
    id,
    message: `مسیر «${path.name}» (${lenM} متر) روی نقشه ثبت شد`,
  };
}
