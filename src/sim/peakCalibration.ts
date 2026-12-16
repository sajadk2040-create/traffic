import { computeHourlyProfileTraffic } from './liveTraffic';
import type {
  EdgeDataSourceBadge,
  PeakCalibrationSummary,
  PeakEdgeCalibrationRow,
  PeakWindowId,
  ShirazNetwork,
} from './types';

export const PEAK_WINDOW_META: Record<
  PeakWindowId,
  { label: string; hour: number; rangeText: string }
> = {
  morning_peak: { label: 'پیک صبح', hour: 8, rangeText: '۰۷:۰۰ تا ۰۹:۰۰' },
  midday: { label: 'میان‌روز', hour: 13, rangeText: '۱۲:۰۰ تا ۱۴:۰۰' },
  evening_peak: { label: 'پیک عصر', hour: 18, rangeText: '۱۷:۰۰ تا ۲۰:۰۰' },
  night: { label: 'شب (تردد کم)', hour: 23, rangeText: '۲۲:۰۰ تا ۰۵:۰۰' },
};

export const DATA_SOURCE_BADGE_META: Record<
  EdgeDataSourceBadge,
  { label: string; badgeCls: string }
> = {
  live_api: { label: 'داده زنده', badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  probe_gps: { label: 'GPS / شمارشگر', badgeCls: 'bg-sky-100 text-sky-900 border-sky-300' },
  profile_est: { label: 'پروفایل تخمینی', badgeCls: 'bg-amber-100 text-amber-900 border-amber-300' },
};

/**
 * Inverse BPR curve: converts observed/profile speed ratio (v / v0) to estimated hourly volume (veh/h).
 * v / v0 = 1 / (1 + alpha * (q/c)^beta)  =>  q = c * ((v0/v - 1) / alpha)^(1/beta)
 */
export function invertBprFlowVehHr(speedRatio: number, capacityVehHr: number, alpha = 0.45, beta = 2.6): number {
  const r = Math.max(0.18, Math.min(0.99, speedRatio));
  const raw = Math.pow(Math.max(0, 1 / r - 1) / alpha, 1 / beta);
  const clampedSat = Math.max(0.08, Math.min(1.45, raw));
  return Math.round(capacityVehHr * clampedSat);
}

function estimateEdgeCapacityVehHr(edge: ShirazNetwork['edges'][string]): number {
  const totalLanes = Math.max(1, (edge.lanesForward ?? 1) + (edge.lanesBackward ?? 0));
  const perLane =
    edge.roadClass === 'expressway'
      ? 1900
      : edge.roadClass === 'arterial'
      ? 1450
      : edge.roadClass === 'collector'
      ? 1050
      : 700;
  return totalLanes * perLane;
}

/**
 * Estimates & applies peak-hour inflow demand across all active edges while keeping transparent
 * per-edge source labels (`live_api` / `probe_gps` / `profile_est`).
 */
export function applyPeakCalibrationToNetwork(
  net: ShirazNetwork,
  windowId: PeakWindowId,
  isHoliday = false,
): PeakCalibrationSummary {
  const meta = PEAK_WINDOW_META[windowId];
  const profileObs = computeHourlyProfileTraffic(net, meta.hour, isHoliday);
  const existingLive = net.liveTraffic?.observations ?? {};

  const rows: PeakEdgeCalibrationRow[] = [];
  let liveCount = 0;
  let probeCount = 0;
  let profileCount = 0;
  let totalFlowVehHr = 0;
  let multSum = 0;

  for (const edge of Object.values(net.edges)) {
    if (edge.closed) continue;
    const live = existingLive[edge.id];
    const obs = live ?? profileObs[edge.id];
    const speedRatio = obs ? obs.ratio : 0.75;
    const srcRaw = obs?.source ?? 'profile';
    const source: EdgeDataSourceBadge =
      srcRaw === 'csv' || srcRaw === 'probe'
        ? 'probe_gps'
        : srcRaw === 'profile'
        ? 'profile_est'
        : 'live_api';

    if (source === 'live_api') liveCount++;
    else if (source === 'probe_gps') probeCount++;
    else profileCount++;

    const cap = estimateEdgeCapacityVehHr(edge);
    const estFlow = invertBprFlowVehHr(speedRatio, cap);
    const sat = Number((estFlow / Math.max(1, cap)).toFixed(2));

    // Scale spawn rates gently only on edges already acting as entry/exit feeders
    const mult = Math.max(0.45, Math.min(1.6, 0.55 + sat * 0.9));
    if (edge.spawnRateForward > 0) {
      edge.spawnRateForward = Math.max(40, Math.round(edge.spawnRateForward * (0.7 + mult * 0.3)));
    }
    if (edge.spawnRateBackward > 0) {
      edge.spawnRateBackward = Math.max(40, Math.round(edge.spawnRateBackward * (0.7 + mult * 0.3)));
    }

    totalFlowVehHr += estFlow;
    multSum += mult;
    rows.push({
      edgeId: edge.id,
      roadName: edge.name || edge.id,
      source,
      speedRatio: Number(speedRatio.toFixed(2)),
      estimatedFlowVehHr: estFlow,
      capacityVehHr: cap,
      saturationRatio: sat,
    });
  }

  rows.sort((a, b) => b.saturationRatio - a.saturationRatio);
  const summary: PeakCalibrationSummary = {
    windowId,
    calibratedAtIso: new Date().toISOString(),
    totalEdges: rows.length,
    liveCount,
    probeCount,
    profileCount,
    totalFlowVehHr,
    avgSpeedMultiplier: rows.length > 0 ? Number((multSum / rows.length).toFixed(2)) : 1,
    rows,
  };
  net.peakCalibration = summary;
  return summary;
}
