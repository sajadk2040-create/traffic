import { applyWeatherEmergency, isUnderpassEdge, restoreWeatherClosures } from './weather';
import type {
  EdgeFloodOverride,
  HazardMatrixState,
  ShirazNetwork,
  StackedHazardFlag,
  WaterDepthBand,
} from './types';

export const STACKED_HAZARD_META: Record<
  StackedHazardFlag,
  { label: string; effectHint: string; badgeCls: string }
> = {
  rain_heavy: {
    label: 'بارندگی شدید',
    effectHint: 'لغزندگی شدید، کاهش سرعت و بستن حاشیه رودخانه',
    badgeCls: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  fog_dust: {
    label: 'مه‌گرفتگی / گردوغبار',
    effectHint: 'کاهش دید افقی و افت سرعت ایمن در محورها',
    badgeCls: 'bg-slate-200 text-slate-800 border-slate-300',
  },
  black_ice: {
    label: 'یخ‌زدگی سطح معبر',
    effectHint: 'افت شدید اصطکاک و افزایش فاصله ترمز',
    badgeCls: 'bg-cyan-100 text-cyan-900 border-cyan-300',
  },
  power_outage_signals: {
    label: 'قطعی برق چراغ‌ها',
    effectHint: 'تبدیل موقت تقاطع‌های چراغ‌دار به اولویت / احتیاط زرد',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  special_event_surge: {
    label: 'رویداد ویژه / موج تقاضا',
    effectHint: 'افزایش موقت فشار ورودی (ورزشگاه/نمایشگاه)',
    badgeCls: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300',
  },
};

export function waterDepthToBand(depthCm: number): WaterDepthBand {
  if (depthCm <= 0) return 'none';
  if (depthCm <= 10) return 'shallow_0_10';
  if (depthCm <= 25) return 'curb_10_25';
  return 'blocked_over_25';
}

export function waterBandLabel(band: WaterDepthBand): string {
  if (band === 'shallow_0_10') return '۰–۱۰ سانت (لغزندگی و افت سرعت)';
  if (band === 'curb_10_25') return '۱۰–۲۵ سانت (انسداد خط کنار و اختلال ایستگاه)';
  if (band === 'blocked_over_25') return 'بیش از ۲۵ سانت (انسداد کامل معبر/زیرگذر)';
  return 'خشک (عادی)';
}

export function ensureHazardState(net: ShirazNetwork): HazardMatrixState {
  if (!net.hazardMatrix) {
    net.hazardMatrix = {
      activeFlags: [],
      floodOverrides: {},
      updatedAtIso: new Date().toISOString(),
    };
  }
  return net.hazardMatrix;
}

/**
 * Sets point-specific water depth on an edge/underpass, reversibly storing previous closed & speedLimit.
 */
export function setEdgeWaterDepth(
  net: ShirazNetwork,
  edgeId: string,
  depthCm: number,
): EdgeFloodOverride | null {
  const edge = net.edges[edgeId];
  if (!edge) return null;
  const hz = ensureHazardState(net);
  const clamped = Math.max(0, Math.min(120, Math.round(depthCm)));
  const band = waterDepthToBand(clamped);

  if (band === 'none') {
    const prev = hz.floodOverrides[edgeId];
    if (prev) {
      edge.closed = prev.prevClosed;
      edge.speedLimit = prev.prevSpeedLimit;
      delete hz.floodOverrides[edgeId];
      hz.updatedAtIso = new Date().toISOString();
    }
    return null;
  }

  const existing = hz.floodOverrides[edgeId];
  const prevClosed = existing ? existing.prevClosed : Boolean(edge.closed);
  const prevSpeedLimit = existing ? existing.prevSpeedLimit : edge.speedLimit;

  if (band === 'blocked_over_25') {
    edge.closed = true;
    edge.speedLimit = Math.max(10, Math.round(prevSpeedLimit * 0.25));
  } else if (band === 'curb_10_25') {
    edge.closed = prevClosed;
    edge.speedLimit = Math.max(15, Math.round(prevSpeedLimit * 0.5));
  } else {
    edge.closed = prevClosed;
    edge.speedLimit = Math.max(20, Math.round(prevSpeedLimit * 0.75));
  }

  const rec: EdgeFloodOverride = { edgeId, depthCm: clamped, band, prevClosed, prevSpeedLimit };
  hz.floodOverrides[edgeId] = rec;
  hz.updatedAtIso = new Date().toISOString();
  return rec;
}

export function toggleStackedHazard(
  net: ShirazNetwork,
  flag: StackedHazardFlag,
  enable?: boolean,
): boolean {
  const hz = ensureHazardState(net);
  const has = hz.activeFlags.includes(flag);
  const next = enable !== undefined ? enable : !has;
  if (next === has) return next;

  if (next) hz.activeFlags.push(flag);
  else hz.activeFlags = hz.activeFlags.filter((f) => f !== flag);

  if (flag === 'rain_heavy') {
    applyWeatherEmergency(net, next ? 'flood_curb' : 'clear', true, true);
  }
  if (flag === 'power_outage_signals') {
    if (next) {
      const prevMap: Record<string, string> = {};
      for (const n of Object.values(net.nodes)) {
        if (n.control === 'signal') {
          prevMap[n.id] = n.control;
          n.control = 'yield';
        }
      }
      hz.prevSignalModes = prevMap;
    } else if (hz.prevSignalModes) {
      for (const [nid, mode] of Object.entries(hz.prevSignalModes)) {
        if (net.nodes[nid] && mode === 'signal') {
          net.nodes[nid].control = 'signal';
        }
      }
      delete hz.prevSignalModes;
    }
  }
  if (flag === 'special_event_surge') {
    const mult = next ? 1.35 : 1 / 1.35;
    for (const e of Object.values(net.edges)) {
      if (e.spawnRateForward > 0) e.spawnRateForward = Math.round(e.spawnRateForward * mult);
      if (e.spawnRateBackward > 0) e.spawnRateBackward = Math.round(e.spawnRateBackward * mult);
    }
  }
  hz.updatedAtIso = new Date().toISOString();
  return next;
}

export function clearAllHazards(net: ShirazNetwork): { restoredEdges: number; restoredSignals: number } {
  const hz = ensureHazardState(net);
  let restoredEdges = 0;
  for (const ov of Object.values(hz.floodOverrides)) {
    const e = net.edges[ov.edgeId];
    if (e) {
      e.closed = ov.prevClosed;
      e.speedLimit = ov.prevSpeedLimit;
      restoredEdges++;
    }
  }
  hz.floodOverrides = {};

  let restoredSignals = 0;
  if (hz.prevSignalModes) {
    for (const [nid, mode] of Object.entries(hz.prevSignalModes)) {
      if (net.nodes[nid] && mode === 'signal') {
        net.nodes[nid].control = 'signal';
        restoredSignals++;
      }
    }
    delete hz.prevSignalModes;
  }

  if (hz.activeFlags.includes('special_event_surge')) {
    for (const e of Object.values(net.edges)) {
      if (e.spawnRateForward > 0) e.spawnRateForward = Math.round(e.spawnRateForward / 1.35);
      if (e.spawnRateBackward > 0) e.spawnRateBackward = Math.round(e.spawnRateBackward / 1.35);
    }
  }
  hz.activeFlags = [];
  restoreWeatherClosures(net);
  net.weather = 'clear';
  hz.updatedAtIso = new Date().toISOString();
  return { restoredEdges, restoredSignals };
}

export interface EmergencyResponseCard {
  blockedEdges: Array<{ id: string; name: string; depthCm: number; isUnderpass: boolean }>;
  affectedTransitRoutes: Array<{ id: string; lineNumber: string; mode: string; name: string }>;
  suggestedDetourNames: string[];
  estimatedExtraDelayMin: number;
  ambulanceRiskLevel: 'low' | 'moderate' | 'high';
  activeHazardCount: number;
}

export function computeEmergencyResponseCard(net: ShirazNetwork): EmergencyResponseCard {
  const hz = net.hazardMatrix;
  const blockedIds = new Set<string>();
  const blockedEdges: EmergencyResponseCard['blockedEdges'] = [];

  for (const e of Object.values(net.edges)) {
    const ov = hz?.floodOverrides[e.id];
    const isBlocked = Boolean(e.closed && (ov?.band === 'blocked_over_25' || e.closedByWeather));
    if (isBlocked) {
      blockedIds.add(e.id);
      blockedEdges.push({
        id: e.id,
        name: e.name || e.id,
        depthCm: ov?.depthCm ?? 30,
        isUnderpass: isUnderpassEdge(e),
      });
    }
  }

  const affectedTransitRoutes: EmergencyResponseCard['affectedTransitRoutes'] = [];
  for (const r of Object.values(net.transitRoutes ?? {})) {
    const hits = (r.edgeIds ?? []).some((eid) => blockedIds.has(eid));
    if (hits) {
      affectedTransitRoutes.push({
        id: r.id,
        lineNumber: r.lineNumber ?? r.id,
        mode: r.mode,
        name: r.name,
      });
    }
  }

  const suggestedDetourNames = Object.values(net.edges)
    .filter((e) => !e.closed && !blockedIds.has(e.id) && (e.roadClass === 'arterial' || e.roadClass === 'expressway'))
    .slice(0, 4)
    .map((e) => e.name || e.id);

  const flagCount = hz?.activeFlags.length ?? 0;
  const estimatedExtraDelayMin = Math.round(
    blockedEdges.length * 4.5 + flagCount * 2.5 + affectedTransitRoutes.length * 1.2,
  );
  const ambulanceRiskLevel: EmergencyResponseCard['ambulanceRiskLevel'] =
    blockedEdges.length >= 2 || (blockedEdges.length >= 1 && hz?.activeFlags.includes('power_outage_signals'))
      ? 'high'
      : blockedEdges.length === 1 || flagCount >= 2
      ? 'moderate'
      : 'low';

  return {
    blockedEdges,
    affectedTransitRoutes,
    suggestedDetourNames,
    estimatedExtraDelayMin,
    ambulanceRiskLevel,
    activeHazardCount: flagCount + Object.keys(hz?.floodOverrides ?? {}).length,
  };
}
