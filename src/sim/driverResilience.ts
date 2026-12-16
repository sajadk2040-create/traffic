import { getEdgeCurve, quadPoint } from './geometry';
import { worldToLatLon } from './geo';
import { loadFavoritePlaces, saveFavoritePlace, type FavoritePlace } from './navigator';
import { loadSyncEndpointUrl, saveSyncEndpointUrl, syncReportsToEndpoint } from './crowdReports';
import type { ShirazNetwork } from './types';

// ---------------------------------------------------------------------------
// 1. Offline Auto-Sync Queue (flushes automatically on `online` reconnect)
// ---------------------------------------------------------------------------

export const SYNC_QUEUE_STORAGE_KEY = 'shiraz_offline_sync_queue_v1';

export function loadPendingSyncQueueCount(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = JSON.parse(localStorage.getItem(SYNC_QUEUE_STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.length : 0;
  } catch {
    return 0;
  }
}

export function markOfflineReportPending(reportId: string): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw: string[] = JSON.parse(localStorage.getItem(SYNC_QUEUE_STORAGE_KEY) ?? '[]');
    const set = new Set(Array.isArray(raw) ? raw : []);
    set.add(reportId);
    const arr = Array.from(set).slice(-500);
    localStorage.setItem(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(arr));
    return arr.length;
  } catch {
    return 0;
  }
}

export function clearPendingSyncQueue(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SYNC_QUEUE_STORAGE_KEY);
    }
  } catch { /* ignore */ }
}

export async function flushOfflineSyncQueue(
  net: ShirazNetwork,
  endpointUrl?: string
): Promise<{ synced: boolean; sent: number; pendingLeft: number; message: string }> {
  const url = (endpointUrl ?? loadSyncEndpointUrl()).trim();
  const pending = loadPendingSyncQueueCount();
  if (!url) {
    return { synced: false, sent: 0, pendingLeft: pending, message: 'آدرس سرور همگام‌سازی تنظیم نشده است' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: false, sent: 0, pendingLeft: pending, message: 'دستگاه آفلاین است — صف نگه داشته شد' };
  }
  const res = await syncReportsToEndpoint(url, net);
  if (res.ok) {
    clearPendingSyncQueue();
    return { synced: true, sent: pending, pendingLeft: 0, message: res.message };
  }
  return { synced: false, sent: 0, pendingLeft: pending, message: res.message || 'خطا در همگام‌سازی خودکار' };
}

// ---------------------------------------------------------------------------
// 2. Trip Track Recorder + GPX 1.1 / GeoJSON Export (for QGIS & replay)
// ---------------------------------------------------------------------------

export interface TripTrackPoint {
  ts: number;
  x: number;
  y: number;
  lat: number;
  lon: number;
  speedKmh: number;
  speedLimitKmh: number | null;
  gpsState: 'sim' | 'strong' | 'weak' | 'lost' | 'approx';
  roadName: string;
}

export function createTripTrackPoint(
  x: number,
  y: number,
  speedKmh: number,
  speedLimitKmh: number | null,
  gpsState: TripTrackPoint['gpsState'],
  roadName: string,
  ts = Date.now()
): TripTrackPoint {
  const ll = worldToLatLon(x, y);
  return {
    ts,
    x: Math.round(x),
    y: Math.round(y),
    lat: Number(ll.lat.toFixed(6)),
    lon: Number(ll.lon.toFixed(6)),
    speedKmh: Number((speedKmh || 0).toFixed(1)),
    speedLimitKmh,
    gpsState,
    roadName,
  };
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function exportTripTrackGpx(points: TripTrackPoint[], tripName = 'مسیر شیراز'): string {
  const header = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Shiraz Traffic Studio" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${xmlEscape(tripName)}</name>\n    <trkseg>\n`;
  const body = points
    .map(
      (p) =>
        `      <trkpt lat="${p.lat}" lon="${p.lon}">\n        <time>${new Date(p.ts).toISOString()}</time>\n        <desc>${xmlEscape(p.roadName || p.gpsState)} | ${p.speedKmh} km/h${p.speedLimitKmh ? ` / ${p.speedLimitKmh}` : ''}</desc>\n      </trkpt>`
    )
    .join('\n');
  return `${header}${body}\n    </trkseg>\n  </trk>\n</gpx>\n`;
}

export function exportTripTrackGeoJson(points: TripTrackPoint[], tripName = 'مسیر شیراز'): string {
  const lineCoords = points.map((p) => [p.lon, p.lat]);
  const features: Array<Record<string, unknown>> = [];
  if (lineCoords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        name: tripName,
        pointCount: points.length,
        avgSpeedKmh:
          points.length > 0
            ? Number((points.reduce((a, p) => a + p.speedKmh, 0) / points.length).toFixed(1))
            : 0,
      },
      geometry: { type: 'LineString', coordinates: lineCoords },
    });
  }
  for (const p of points) {
    features.push({
      type: 'Feature',
      properties: {
        time: new Date(p.ts).toISOString(),
        speedKmh: p.speedKmh,
        speedLimitKmh: p.speedLimitKmh,
        gpsState: p.gpsState,
        roadName: p.roadName,
      },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    });
  }
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

// ---------------------------------------------------------------------------
// 3. Heading-Aware Map Matching (prevents jumps onto parallel service roads / overpasses)
// ---------------------------------------------------------------------------

export interface MapMatchResult {
  edgeId: string;
  roadName: string;
  speedLimit: number;
  elevation: number;
  distanceM: number;
  headingPenaltyM: number;
  scoreM: number;
  matchedX: number;
  matchedY: number;
}

function normalizeAngleDiffRad(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Matches a noisy GPS point to the most plausible Shiraz road edge using:
 *  - Perpendicular distance to edge curve samples
 *  - Heading alignment vs edge travel direction (prefers forward/valid carriageway)
 *  - Continuity hysteresis toward the previously matched edge & elevation (stops overpass/service flips)
 */
export function matchPointToRoadWithHeading(
  net: ShirazNetwork,
  x: number,
  y: number,
  headingDeg?: number | null,
  opts: {
    maxDistM?: number;
    preferredEdgeId?: string | null;
    preferredElevation?: number | null;
  } = {}
): MapMatchResult | null {
  const maxDistM = opts.maxDistM ?? 140;
  const hasHeading = typeof headingDeg === 'number' && Number.isFinite(headingDeg);
  const headingRad = hasHeading ? ((90 - headingDeg!) * Math.PI) / 180 : 0; // compass deg -> canvas math rad
  let best: MapMatchResult | null = null;

  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    // Sample 5 points along the quadratic curve for accurate tangent & closest point
    let localDist = Infinity;
    let localX = x;
    let localY = y;
    let localT = 0.5;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const p = quadPoint(c.p0, c.p1, c.p2, t);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < localDist) {
        localDist = d;
        localX = p.x;
        localY = p.y;
        localT = t;
      }
    }
    if (localDist > maxDistM) continue;

    let headingPenaltyM = 0;
    if (hasHeading) {
      const dt = 0.05;
      const pA = quadPoint(c.p0, c.p1, c.p2, Math.max(0, localT - dt));
      const pB = quadPoint(c.p0, c.p1, c.p2, Math.min(1, localT + dt));
      const edgeAng = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      let diff = normalizeAngleDiffRad(headingRad, edgeAng);
      if (e.lanesBackward > 0 && e.lanesForward > 0) {
        // Two-way road: allow either direction
        diff = Math.min(diff, Math.abs(Math.PI - diff));
      } else if (e.lanesBackward > 0 && e.lanesForward === 0) {
        diff = normalizeAngleDiffRad(headingRad, edgeAng + Math.PI);
      }
      // Steep penalty when driving perpendicular or wrong-way against a one-way carriageway!
      headingPenaltyM = (diff / Math.PI) * 65;
    }

    const elevPenaltyM =
      typeof opts.preferredElevation === 'number' && (e.elevation ?? 0) !== opts.preferredElevation ? 18 : 0;
    const continuityBonusM = opts.preferredEdgeId && e.id === opts.preferredEdgeId ? -16 : 0;
    const scoreM = localDist + headingPenaltyM + elevPenaltyM + continuityBonusM;

    if (!best || scoreM < best.scoreM) {
      best = {
        edgeId: e.id,
        roadName: e.name || e.id,
        speedLimit: Math.max(20, e.speedLimit || 50),
        elevation: e.elevation ?? 0,
        distanceM: Number(localDist.toFixed(1)),
        headingPenaltyM: Number(headingPenaltyM.toFixed(1)),
        scoreM: Number(scoreM.toFixed(1)),
        matchedX: Math.round(localX),
        matchedY: Math.round(localY),
      };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// 4. Portable Driver Profile Backup & Restore (favorites + voice + sync URL)
// ---------------------------------------------------------------------------

export interface DriverProfileBackup {
  schema: 'SHZ_PROFILE_V1';
  exportedAt: string;
  favorites: FavoritePlace[];
  voicePack: 'news' | 'warm';
  voiceRate: number;
  audioMode?: 'full' | 'alerts_only' | 'muted';
  syncEndpointUrl: string;
  hapticsOn: boolean;
  wakeLockOn: boolean;
}

export function buildDriverProfileBackup(opts: {
  voicePack: 'news' | 'warm';
  voiceRate: number;
  audioMode?: 'full' | 'alerts_only' | 'muted';
  hapticsOn: boolean;
  wakeLockOn: boolean;
}): string {
  const payload: DriverProfileBackup = {
    schema: 'SHZ_PROFILE_V1',
    exportedAt: new Date().toISOString(),
    favorites: loadFavoritePlaces(),
    voicePack: opts.voicePack,
    voiceRate: opts.voiceRate,
    audioMode: opts.audioMode,
    syncEndpointUrl: loadSyncEndpointUrl(),
    hapticsOn: opts.hapticsOn,
    wakeLockOn: opts.wakeLockOn,
  };
  return JSON.stringify(payload, null, 2);
}

export function restoreDriverProfileBackup(
  jsonText: string
): {
  ok: boolean;
  favoritesCount: number;
  voicePack?: 'news' | 'warm';
  voiceRate?: number;
  audioMode?: 'full' | 'alerts_only' | 'muted';
  hapticsOn?: boolean;
  wakeLockOn?: boolean;
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonText) as Partial<DriverProfileBackup>;
    if (parsed?.schema !== 'SHZ_PROFILE_V1' || !Array.isArray(parsed.favorites)) {
      return { ok: false, favoritesCount: 0, error: 'فرمت فایل پشتیبان نامعتبر است (SHZ_PROFILE_V1 مورد انتظار)' };
    }
    const existing = new Set(loadFavoritePlaces().map((f) => `${f.label}|${f.x}|${f.y}`));
    let added = 0;
    for (const fav of parsed.favorites) {
      if (!fav || typeof fav.label !== 'string' || typeof fav.x !== 'number' || typeof fav.y !== 'number') continue;
      const key = `${fav.label}|${fav.x}|${fav.y}`;
      if (!existing.has(key)) {
        saveFavoritePlace(fav.label, fav.x, fav.y, fav.nodeId);
        existing.add(key);
        added++;
      }
    }
    if (typeof parsed.syncEndpointUrl === 'string' && parsed.syncEndpointUrl.trim()) {
      saveSyncEndpointUrl(parsed.syncEndpointUrl.trim());
    }
    return {
      ok: true,
      favoritesCount: added,
      voicePack: parsed.voicePack === 'warm' ? 'warm' : parsed.voicePack === 'news' ? 'news' : undefined,
      voiceRate: typeof parsed.voiceRate === 'number' ? parsed.voiceRate : undefined,
      audioMode:
        parsed.audioMode === 'full' || parsed.audioMode === 'alerts_only' || parsed.audioMode === 'muted'
          ? parsed.audioMode
          : undefined,
      hapticsOn: typeof parsed.hapticsOn === 'boolean' ? parsed.hapticsOn : undefined,
      wakeLockOn: typeof parsed.wakeLockOn === 'boolean' ? parsed.wakeLockOn : undefined,
    };
  } catch {
    return { ok: false, favoritesCount: 0, error: 'خطا در خواندن فایل JSON پشتیبان' };
  }
}
