import { latLonToWorld, worldToLatLon } from './geo';
import { getEdgeCurve, quadPoint } from './geometry';
import type { LiveTrafficObservation, RoadClass, ShirazNetwork } from './types';

const PROFILE_CLASS_WEIGHT: Record<RoadClass, number> = {
  expressway: 0.75,
  bypass: 0.55,
  arterial: 0.95,
  collector: 0.78,
  service: 0.65,
  ramp_off: 0.7,
  ramp_on: 0.72,
  ramp: 0.7,
  local: 0.45,
};

/** O(1) Shiraz statistical hourly speed ratio [0.18..1.0] for any single road edge & hour. */
export function computeEdgeProfileRatio(
  roadClass: RoadClass,
  edgeId: string,
  hourOfDay: number,
  isHoliday = false
): number {
  const h = ((hourOfDay % 24) + 24) % 24;
  const amPeak = Math.exp(-Math.pow((h - 8.2) / 1.15, 2));
  const midPeak = Math.exp(-Math.pow((h - 13.6) / 1.1, 2));
  const pmPeak = Math.exp(-Math.pow((h - 19.0) / 1.65, 2));
  const baseLoad = Math.min(1, (isHoliday ? 0.42 : 1.0) * (0.18 + 0.72 * amPeak + 0.45 * midPeak + 0.85 * pmPeak));
  const w = PROFILE_CLASS_WEIGHT[roadClass] ?? 0.6;
  const hash = Math.abs(edgeId.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)) % 100;
  const jitter = ((hash / 100) - 0.5) * 0.16;
  return Number(Math.max(0.18, Math.min(1.0, 1 - baseLoad * w * 0.72 + jitter)).toFixed(2));
}

/**
 * Tier 3 (100% Free & Offline): Shiraz statistical hourly congestion profile.
 * Clearly tagged `source: 'profile'` so users never confuse historical estimates with live GPS!
 */
export function computeHourlyProfileTraffic(
  net: ShirazNetwork,
  hourOfDay: number,
  isHoliday = false
): Record<string, LiveTrafficObservation> {
  const out: Record<string, LiveTrafficObservation> = {};
  const now = Date.now();
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const ratio = computeEdgeProfileRatio(e.roadClass, e.id, hourOfDay, isHoliday);
    out[e.id] = {
      edgeId: e.id,
      freeFlowKmh: e.speedLimit,
      speedKmh: Math.round(e.speedLimit * ratio),
      ratio,
      timestamp: now,
      source: 'profile',
    };
  }
  return out;
}

function nearestEdgeId(net: ShirazNetwork, x: number, y: number, maxDistM = 80): string | null {
  let bestId: string | null = null;
  let bestD = maxDistM;
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    for (let i = 0; i <= 4; i++) {
      const p = quadPoint(c.p0, c.p1, c.p2, i / 4);
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < bestD) {
        bestD = d;
        bestId = e.id;
      }
    }
  }
  return bestId;
}

/**
 * Tier 1 (100% Free): Imports real floating-car / camera / loop-detector probe data (CSV or JSON).
 * Accepts `edgeId,speedKmh[,flowVehHr]` OR `lat,lon,speedKmh[,flowVehHr]` (auto-snapped to nearest road!).
 */
export function parseLiveTrafficCsvOrJson(
  net: ShirazNetwork,
  text: string,
  source: 'csv' | 'url' = 'csv'
): { observations: Record<string, LiveTrafficObservation>; matchedCount: number } {
  const obs: Record<string, LiveTrafficObservation> = {};
  const now = Date.now();
  const trimmed = text.trim();

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed);
    const rows: any[] = Array.isArray(data) ? data : data.features ?? data.observations ?? data.roads ?? [];
    for (const r of rows) {
      const p = r.properties ?? r;
      let eid = p.edgeId ?? p.id;
      if ((!eid || !net.edges[eid]) && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon))) {
        const wp = latLonToWorld(Number(p.lat), Number(p.lon));
        eid = nearestEdgeId(net, wp.x, wp.y);
      } else if ((!eid || !net.edges[eid]) && r.geometry?.type === 'Point') {
        const wp = latLonToWorld(r.geometry.coordinates[1], r.geometry.coordinates[0]);
        eid = nearestEdgeId(net, wp.x, wp.y);
      }
      const edge = eid ? net.edges[eid] : undefined;
      const spd = Number(p.speedKmh ?? p.speed);
      if (!edge || !Number.isFinite(spd)) continue;
      obs[edge.id] = {
        edgeId: edge.id,
        speedKmh: Math.max(2, Math.round(spd)),
        freeFlowKmh: edge.speedLimit,
        ratio: Number(Math.max(0.08, Math.min(1.25, spd / Math.max(10, edge.speedLimit))).toFixed(2)),
        flowVehHr: Number.isFinite(Number(p.flowVehHr ?? p.flow)) ? Number(p.flowVehHr ?? p.flow) : undefined,
        timestamp: now,
        source,
      };
    }
    return { observations: obs, matchedCount: Object.keys(obs).length };
  }

  // CSV format
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { observations: obs, matchedCount: 0 };
  const hdr = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const iEdge = hdr.findIndex((h) => h === 'edgeid' || h === 'edge_id' || h === 'id');
  const iLat = hdr.findIndex((h) => h === 'lat' || h === 'latitude');
  const iLon = hdr.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude');
  const iSpd = hdr.findIndex((h) => h === 'speedkmh' || h === 'speed_kmh' || h === 'speed');
  const iFlow = hdr.findIndex((h) => h === 'flowvehhr' || h === 'flow');
  if (iSpd < 0) return { observations: obs, matchedCount: 0 };

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const spd = Number(cols[iSpd]);
    if (!Number.isFinite(spd)) continue;
    let eid = iEdge >= 0 ? cols[iEdge] : '';
    if ((!eid || !net.edges[eid]) && iLat >= 0 && iLon >= 0) {
      const lat = Number(cols[iLat]);
      const lon = Number(cols[iLon]);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const wp = latLonToWorld(lat, lon);
        eid = nearestEdgeId(net, wp.x, wp.y) ?? '';
      }
    }
    const edge = eid ? net.edges[eid] : undefined;
    if (!edge) continue;
    obs[edge.id] = {
      edgeId: edge.id,
      speedKmh: Math.max(2, Math.round(spd)),
      freeFlowKmh: edge.speedLimit,
      ratio: Number(Math.max(0.08, Math.min(1.25, spd / Math.max(10, edge.speedLimit))).toFixed(2)),
      flowVehHr: iFlow >= 0 && Number.isFinite(Number(cols[iFlow])) ? Number(cols[iFlow]) : undefined,
      timestamp: now,
      source,
    };
  }
  return { observations: obs, matchedCount: Object.keys(obs).length };
}

/** Color ramp for live traffic corridors */
export function trafficRatioColor(ratio: number): string {
  if (ratio >= 0.78) return '#16a34a'; // Free flow (green)
  if (ratio >= 0.56) return '#eab308'; // Moderate (yellow)
  if (ratio >= 0.36) return '#ea580c'; // Heavy (orange)
  return '#b91c1c'; // Congested / jam (deep red)
}

// --- Phase U: Automatic GPS Probe Speed Logging & Simulator Calibration ---

export interface GpsProbeSample {
  id: string;
  edgeId: string;
  roadName: string;
  speedKmh: number;
  freeFlowKmh: number;
  /** Observed / freeFlow ratio clamped [0.08..1.25] */
  ratio: number;
  lat: number;
  lon: number;
  timestamp: number;
  mode: 'gps' | 'sim';
}

export interface EdgeCalibrationRow {
  edgeId: string;
  roadName: string;
  sampleCount: number;
  avgSpeedKmh: number;
  freeFlowKmh: number;
  avgRatio: number;
  deltaPct: number;
}

export interface CalibrationReport {
  totalSamples: number;
  gpsSamples: number;
  simSamples: number;
  coveredEdges: number;
  avgObservedKmh: number;
  avgFreeFlowKmh: number;
  avgRatio: number;
  suggestedDemandMultiplier: number;
  edges: EdgeCalibrationRow[];
}

export const PROBE_LOG_STORAGE_KEY = 'shiraz_gps_probe_log_v1';

export function loadProbeLog(): GpsProbeSample[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PROBE_LOG_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as GpsProbeSample[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProbeLog(samples: GpsProbeSample[]): GpsProbeSample[] {
  const capped = samples.slice(-1000);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROBE_LOG_STORAGE_KEY, JSON.stringify(capped));
    }
  } catch { /* ignore storage quota errors */ }
  return capped;
}

export function clearProbeLog(): GpsProbeSample[] {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PROBE_LOG_STORAGE_KEY);
    }
  } catch { /* ignore */ }
  return [];
}

export function snapPointToEdge(
  net: ShirazNetwork,
  x: number,
  y: number,
  maxDistM = 95
): { edgeId: string; roadName: string; speedLimit: number; distanceM: number } | null {
  let bestId: string | null = null;
  let bestD = maxDistM;
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    for (let i = 0; i <= 4; i++) {
      const p = quadPoint(c.p0, c.p1, c.p2, i / 4);
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < bestD) {
        bestD = d;
        bestId = e.id;
      }
    }
  }
  if (!bestId) return null;
  const edge = net.edges[bestId];
  return {
    edgeId: edge.id,
    roadName: edge.name || edge.id,
    speedLimit: Math.max(15, edge.speedLimit || 45),
    distanceM: Math.round(bestD),
  };
}

/** Computes realistic speed (km/h) between two world positions, filtering out GPS spikes (>160 km/h) or tiny dt (<0.5s). */
export function computeProbeSpeedKmh(
  prevX: number,
  prevY: number,
  prevMs: number,
  currX: number,
  currY: number,
  currMs: number
): number | null {
  const dtSec = (currMs - prevMs) / 1000;
  if (!Number.isFinite(dtSec) || dtSec < 0.5) return null;
  const distM = Math.hypot(currX - prevX, currY - prevY);
  const kmh = (distM / dtSec) * 3.6;
  if (!Number.isFinite(kmh) || kmh < 0 || kmh > 160) return null;
  return Number(kmh.toFixed(1));
}

/**
 * Snaps a navigation GPS (or simulated probe) reading to the nearest road edge,
 * appends it to the persistent probe log, and updates `net.liveTraffic.observations` via EWMA!
 */
export function recordProbeSampleIntoNetwork(
  net: ShirazNetwork,
  pt: { x: number; y: number },
  speedKmh: number,
  mode: 'gps' | 'sim',
  nowMs = Date.now(),
  existingLog?: GpsProbeSample[]
): { sample: GpsProbeSample | null; samples: GpsProbeSample[] } {
  const current = existingLog ?? loadProbeLog();
  const clampedSpd = Math.max(2, Math.min(160, Number(speedKmh.toFixed(1))));
  const snap = snapPointToEdge(net, pt.x, pt.y, 110);
  if (!snap) return { sample: null, samples: current };

  const ll = worldToLatLon(pt.x, pt.y);
  const ratio = Number(Math.max(0.08, Math.min(1.25, clampedSpd / Math.max(10, snap.speedLimit))).toFixed(2));
  const sample: GpsProbeSample = {
    id: `prb_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    edgeId: snap.edgeId,
    roadName: snap.roadName,
    speedKmh: clampedSpd,
    freeFlowKmh: snap.speedLimit,
    ratio,
    lat: Number(ll.lat.toFixed(6)),
    lon: Number(ll.lon.toFixed(6)),
    timestamp: nowMs,
    mode,
  };

  if (!net.liveTraffic) {
    net.liveTraffic = {
      enabled: true,
      source: 'probe',
      hourOfDay: new Date(nowMs).getHours(),
      lastUpdated: nowMs,
      observations: {},
    };
  }
  const prevObs = net.liveTraffic.observations[snap.edgeId];
  const mergedSpd =
    prevObs && prevObs.source === 'probe'
      ? Number((prevObs.speedKmh * 0.6 + clampedSpd * 0.4).toFixed(1))
      : clampedSpd;
  const mergedRatio = Number(Math.max(0.08, Math.min(1.25, mergedSpd / Math.max(10, snap.speedLimit))).toFixed(2));
  net.liveTraffic.enabled = true;
  net.liveTraffic.source = 'probe';
  net.liveTraffic.lastUpdated = nowMs;
  net.liveTraffic.observations[snap.edgeId] = {
    edgeId: snap.edgeId,
    speedKmh: Math.round(mergedSpd),
    freeFlowKmh: snap.speedLimit,
    ratio: mergedRatio,
    timestamp: nowMs,
    source: 'probe',
  };

  const nextSamples = saveProbeLog([...current, sample]);
  return { sample, samples: nextSamples };
}

/** Aggregates logged GPS Probe speeds into per-edge calibration metrics & a recommended demand multiplier. */
export function computeCalibrationReport(
  net: ShirazNetwork,
  samples: GpsProbeSample[] = loadProbeLog()
): CalibrationReport {
  const byEdge = new Map<string, GpsProbeSample[]>();
  let gpsSamples = 0;
  let simSamples = 0;
  for (const s of samples) {
    if (s.mode === 'gps') gpsSamples++;
    else simSamples++;
    if (!byEdge.has(s.edgeId)) byEdge.set(s.edgeId, []);
    byEdge.get(s.edgeId)!.push(s);
  }

  const edges: EdgeCalibrationRow[] = [];
  let sumObs = 0;
  let sumFree = 0;
  for (const [edgeId, list] of byEdge.entries()) {
    const edge = net.edges[edgeId];
    const freeFlowKmh = edge ? Math.max(15, edge.speedLimit || 45) : list[0].freeFlowKmh;
    const avgSpd = list.reduce((a, b) => a + b.speedKmh, 0) / list.length;
    const avgRatio = Math.max(0.08, Math.min(1.25, avgSpd / Math.max(10, freeFlowKmh)));
    const deltaPct = Math.round((avgRatio - 1) * 100);
    sumObs += avgSpd * list.length;
    sumFree += freeFlowKmh * list.length;
    edges.push({
      edgeId,
      roadName: edge?.name || list[0].roadName || edgeId,
      sampleCount: list.length,
      avgSpeedKmh: Number(avgSpd.toFixed(1)),
      freeFlowKmh,
      avgRatio: Number(avgRatio.toFixed(2)),
      deltaPct,
    });
  }

  edges.sort((a, b) => b.sampleCount - a.sampleCount || a.avgRatio - b.avgRatio);
  const total = samples.length;
  const avgObservedKmh = total > 0 ? Number((sumObs / total).toFixed(1)) : 0;
  const avgFreeFlowKmh = total > 0 ? Number((sumFree / total).toFixed(1)) : 0;
  const avgRatio = avgFreeFlowKmh > 0 ? Number((avgObservedKmh / avgFreeFlowKmh).toFixed(2)) : 1;
  // Simple BPR-inspired inverse calibration hint: lower observed speed ratio implies higher demand multiplier
  const suggestedDemandMultiplier = Number(
    Math.max(0.5, Math.min(2.2, total === 0 ? 1.0 : 0.65 + (1 - Math.min(1, avgRatio)) * 1.65)).toFixed(2)
  );

  return {
    totalSamples: total,
    gpsSamples,
    simSamples,
    coveredEdges: edges.length,
    avgObservedKmh,
    avgFreeFlowKmh,
    avgRatio,
    suggestedDemandMultiplier,
    edges,
  };
}

/** Applies averaged GPS Probe observations back into `net.liveTraffic` (non-destructive to legal speed limits). */
export function applyProbeCalibrationToNetwork(
  net: ShirazNetwork,
  samples: GpsProbeSample[] = loadProbeLog()
): CalibrationReport {
  const report = computeCalibrationReport(net, samples);
  const now = Date.now();
  if (!net.liveTraffic) {
    net.liveTraffic = {
      enabled: true,
      source: 'probe',
      hourOfDay: new Date(now).getHours(),
      lastUpdated: now,
      observations: {},
    };
  }
  for (const row of report.edges) {
    if (!net.edges[row.edgeId]) continue;
    net.liveTraffic.observations[row.edgeId] = {
      edgeId: row.edgeId,
      speedKmh: Math.round(row.avgSpeedKmh),
      freeFlowKmh: row.freeFlowKmh,
      ratio: row.avgRatio,
      timestamp: now,
      source: 'probe',
    };
  }
  net.liveTraffic.enabled = report.edges.length > 0;
  net.liveTraffic.source = 'probe';
  net.liveTraffic.lastUpdated = now;
  return report;
}

/** Exports logged GPS Probe samples as UTF-8 BOM CSV directly re-importable by `parseLiveTrafficCsvOrJson`. */
export function exportProbeLogCsv(samples: GpsProbeSample[] = loadProbeLog()): string {
  const bom = '\uFEFF';
  const hdr = 'edgeId,roadName,lat,lon,speedKmh,freeFlowKmh,ratio,mode,timestamp';
  const rows = samples.map(
    (s) =>
      `${s.edgeId},"${s.roadName.replace(/"/g, '')}",${s.lat},${s.lon},${s.speedKmh},${s.freeFlowKmh},${s.ratio},${s.mode},${s.timestamp}`
  );
  return bom + [hdr, ...rows].join('\n');
}

// --- Phase V: Hourly GPS Probe vs Simulator Baseline Speed Validation ---

export interface HourlyValidationBucket {
  hour: number;
  label: string;
  sampleCount: number;
  gpsCount: number;
  simCount: number;
  avgObservedKmh: number | null;
  avgBaselineKmh: number;
  biasKmh: number | null;
}

export interface ValidationComparisonReport {
  totalMatched: number;
  gpsSamples: number;
  simSamples: number;
  coveredHours: number;
  maeKmh: number;
  rmseKmh: number;
  biasKmh: number;
  mapePct: number;
  fitTier: 'excellent' | 'good' | 'needs_calibration' | 'no_data';
  fitLabelFa: string;
  buckets: HourlyValidationBucket[];
}

/**
 * Compares logged GPS Probe speeds against the simulator's Shiraz hourly congestion profile (0..23h).
 * Computes MAE, RMSE, Bias (observed - baseline), MAPE % and per-hour buckets in O(samples + sampledEdges).
 */
export function computeHourlyProbeVsSimComparison(
  net: ShirazNetwork,
  samples: GpsProbeSample[] = loadProbeLog(),
  isHoliday = false
): ValidationComparisonReport {
  const fallbackEdges = Object.values(net.edges)
    .filter((e) => !e.closed && (e.roadClass === 'arterial' || e.roadClass === 'expressway' || e.roadClass === 'collector'))
    .slice(0, 40);
  const samplePool = fallbackEdges.length > 0 ? fallbackEdges : Object.values(net.edges).filter((e) => !e.closed).slice(0, 40);

  const hourData: Array<{
    obs: number[];
    base: number[];
    gps: number;
    sim: number;
  }> = Array.from({ length: 24 }, () => ({ obs: [], base: [], gps: 0, sim: 0 }));

  let sumAbs = 0;
  let sumSq = 0;
  let sumBias = 0;
  let sumApe = 0;
  let totalMatched = 0;
  let gpsSamples = 0;
  let simSamples = 0;

  for (const s of samples) {
    const dt = new Date(s.timestamp);
    const hr = Number.isFinite(dt.getTime()) ? dt.getHours() : 12;
    const edge = net.edges[s.edgeId];
    const rClass: RoadClass = edge?.roadClass ?? 'arterial';
    const ff = edge ? Math.max(15, edge.speedLimit || 45) : Math.max(15, s.freeFlowKmh || 45);
    const ratio = computeEdgeProfileRatio(rClass, s.edgeId, hr, isHoliday);
    const simKmh = ff * ratio;

    hourData[hr].obs.push(s.speedKmh);
    hourData[hr].base.push(simKmh);
    if (s.mode === 'gps') {
      hourData[hr].gps++;
      gpsSamples++;
    } else {
      hourData[hr].sim++;
      simSamples++;
    }

    const diff = s.speedKmh - simKmh;
    sumAbs += Math.abs(diff);
    sumSq += diff * diff;
    sumBias += diff;
    sumApe += Math.abs(diff) / Math.max(5, s.speedKmh);
    totalMatched++;
  }

  const buckets: HourlyValidationBucket[] = hourData.map((hd, hr) => {
    let avgBaselineKmh = 0;
    if (hd.base.length > 0) {
      avgBaselineKmh = hd.base.reduce((a, b) => a + b, 0) / hd.base.length;
    } else if (samplePool.length > 0) {
      let sSum = 0;
      for (const e of samplePool) {
        sSum += Math.max(15, e.speedLimit || 45) * computeEdgeProfileRatio(e.roadClass, e.id, hr, isHoliday);
      }
      avgBaselineKmh = sSum / samplePool.length;
    } else {
      avgBaselineKmh = 45 * computeEdgeProfileRatio('arterial', 'city_avg', hr, isHoliday);
    }
    avgBaselineKmh = Number(avgBaselineKmh.toFixed(1));
    const avgObservedKmh =
      hd.obs.length > 0 ? Number((hd.obs.reduce((a, b) => a + b, 0) / hd.obs.length).toFixed(1)) : null;
    const biasKmh = avgObservedKmh !== null ? Number((avgObservedKmh - avgBaselineKmh).toFixed(1)) : null;
    return {
      hour: hr,
      label: String(hr).padStart(2, '0'),
      sampleCount: hd.obs.length,
      gpsCount: hd.gps,
      simCount: hd.sim,
      avgObservedKmh,
      avgBaselineKmh,
      biasKmh,
    };
  });

  const coveredHours = buckets.filter((b) => b.sampleCount > 0).length;
  if (totalMatched === 0) {
    return {
      totalMatched: 0,
      gpsSamples: 0,
      simSamples: 0,
      coveredHours: 0,
      maeKmh: 0,
      rmseKmh: 0,
      biasKmh: 0,
      mapePct: 0,
      fitTier: 'no_data',
      fitLabelFa: 'داده Probe ثبت نشده',
      buckets,
    };
  }

  const maeKmh = Number((sumAbs / totalMatched).toFixed(1)) || 0;
  const rmseKmh = Number(Math.sqrt(sumSq / totalMatched).toFixed(1)) || 0;
  const biasKmh = Number((sumBias / totalMatched).toFixed(1)) || 0;
  const mapePct = Number(((sumApe / totalMatched) * 100).toFixed(1)) || 0;

  const fitTier: ValidationComparisonReport['fitTier'] =
    mapePct <= 15 ? 'excellent' : mapePct <= 28 ? 'good' : 'needs_calibration';
  const fitLabelFa =
    fitTier === 'excellent'
      ? 'انطباق عالی با شبیه‌ساز'
      : fitTier === 'good'
      ? 'انطباق خوب (قابل بهبود)'
      : 'نیازمند کالیبراسیون ضریب تقاضا';

  return {
    totalMatched,
    gpsSamples,
    simSamples,
    coveredHours,
    maeKmh,
    rmseKmh,
    biasKmh,
    mapePct,
    fitTier,
    fitLabelFa,
    buckets,
  };
}

/** Exports 24-hour GPS Probe vs simulator validation table as UTF-8 BOM CSV for executive reports. */
export function exportHourlyValidationCsv(report: ValidationComparisonReport): string {
  const bom = '\uFEFF';
  const hdr = 'ساعت,تعداد نمونه,GPS واقعی,شبیه‌سازی,میانگین سرعت Probe (km/h),میانگین پایه شبیه‌ساز (km/h),اختلاف Bias (km/h)';
  const rows = report.buckets.map(
    (b) =>
      `${b.label}:00,${b.sampleCount},${b.gpsCount},${b.simCount},${b.avgObservedKmh ?? ''},${b.avgBaselineKmh},${b.biasKmh ?? ''}`
  );
  rows.push('');
  rows.push(`خلاصه کل,MAE=${report.maeKmh},RMSE=${report.rmseKmh},Bias=${report.biasKmh},MAPE=${report.mapePct}%,"${report.fitLabelFa}"`);
  return bom + [hdr, ...rows].join('\n');
}
