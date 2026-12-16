import { getEdgeCurve, invalidateAdjacencyCache, quadPoint } from './geometry';
import type { RoadEdge, RoadIncident, ShirazNetwork, VehicleMix, WeatherCondition } from './types';

const RIVERBANK_KEYWORDS = [
  'کنارگذر',
  'رودخانه',
  'خشک',
  'ساحلی',
  'سیلاب',
  'river',
  'khoshk',
  'riverbank',
  'floodway',
];

/** Identifies riverside bypass / floodway corridors (explicitly flagged OR matching Shiraz riverbank names). */
export function isRiverbankBypassEdge(edge: RoadEdge): boolean {
  if (edge.isRiverbank === true) return true;
  if (edge.isRiverbank === false) return false;
  const nm = (edge.name ?? '').toLowerCase();
  if (!nm) return false;
  return RIVERBANK_KEYWORDS.some((kw) => nm.includes(kw));
}

/** Identifies submerged underpass segments (`elevation === -1` or named `زیرگذر`). */
export function isUnderpassEdge(edge: RoadEdge): boolean {
  if (edge.elevation === -1) return true;
  const nm = (edge.name ?? '').toLowerCase();
  return nm.includes('زیرگذر') || nm.includes('underpass');
}

function edgeMidpoint(net: ShirazNetwork, edge: RoadEdge): { x: number; y: number } {
  const c = getEdgeCurve(edge, net.nodes);
  if (c) return quadPoint(c.p0, c.p1, c.p2, 0.5);
  const a = net.nodes[edge.fromNodeId];
  const b = net.nodes[edge.toNodeId];
  return { x: ((a?.x ?? 0) + (b?.x ?? 0)) * 0.5, y: ((a?.y ?? 0) + (b?.y ?? 0)) * 0.5 };
}

/** Applies realistic rain mode-shift: motorcycle riders move into taxis (60%) & private cars (40%). */
function shiftMixForRain(mix: VehicleMix): VehicleMix {
  const moto = mix.motorcycle ?? 0;
  const drop = moto * 0.75;
  return {
    car: Number(((mix.car ?? 0) + drop * 0.4).toFixed(3)),
    taxi: Number(((mix.taxi ?? 0) + drop * 0.6).toFixed(3)),
    motorcycle: Number((moto - drop).toFixed(3)),
    bus: mix.bus ?? 0,
    truck: mix.truck ?? 0,
  };
}

/** Cleanly restores all weather closures (riverbanks + underpasses), spawn rates, vehicleMix & signal green splits. */
export function restoreWeatherClosures(net: ShirazNetwork): { reopenedCount: number } {
  let reopenedCount = 0;
  const bk = net.weatherBackup;
  if (bk) {
    for (const eid of [...bk.closedEdges, ...(bk.closedUnderpassEdges ?? [])]) {
      const e = net.edges[eid];
      if (e && e.closedByWeather) {
        e.closed = false;
        e.closedByWeather = false;
        reopenedCount++;
      }
    }
    for (const [eid, rates] of Object.entries(bk.originalSpawnRates)) {
      const e = net.edges[eid];
      if (e) {
        e.spawnRateForward = rates.fwd;
        e.spawnRateBackward = rates.bwd;
      }
    }
    if (bk.originalVehicleMixes) {
      for (const [eid, mix] of Object.entries(bk.originalVehicleMixes)) {
        const e = net.edges[eid];
        if (e) e.vehicleMix = { ...mix };
      }
    }
    if (bk.originalSignalSplits) {
      for (const [nid, durs] of Object.entries(bk.originalSignalSplits)) {
        const sig = net.nodes[nid]?.signal;
        if (sig) {
          sig.phases.forEach((p, idx) => {
            if (durs[idx] !== undefined) p.duration = durs[idx];
          });
        }
      }
    }
  }
  for (const e of Object.values(net.edges)) {
    if (e.closedByWeather) {
      e.closed = false;
      e.closedByWeather = false;
      reopenedCount++;
    }
  }
  net.weatherBackup = undefined;
  invalidateAdjacencyCache(net);
  return { reopenedCount };
}

/**
 * Full Shiraz Rain Emergency Engine:
 * 1) Closes riverbank floodways (`کنارگذر رودخانه خشک`) and redistributes through-demand onto parallel upper arterials.
 * 2) Optionally closes flooded underpasses (`elevation === -1`) during `flood_curb`.
 * 3) Mode-shifts `vehicleMix` (motorcycles drop 75% → shift into taxis 60% / cars 40%).
 * 4) Smart Signal Re-timing (VMS): boosts green duration (+25%) on parallel receiver corridors near closed riverbanks!
 * 5) On `clear`, restores 100% original edges, inflows, vehicleMix, and signal splits!
 */
export function applyWeatherEmergency(
  net: ShirazNetwork,
  weather: WeatherCondition,
  autoCloseRiverbank?: boolean,
  autoCloseUnderpasses?: boolean
): {
  closedRiverbankCount: number;
  closedUnderpassCount: number;
  redistributedEdges: number;
  redirectedVehPerHr: number;
  retimedSignals: number;
  modeShiftedEdges: number;
} {
  restoreWeatherClosures(net);
  net.weather = weather;
  if (autoCloseRiverbank !== undefined) net.rainAutoCloseRiverbank = autoCloseRiverbank;
  if (autoCloseUnderpasses !== undefined) net.rainAutoCloseUnderpasses = autoCloseUnderpasses;

  if (weather === 'clear') {
    if (net.incidents) net.incidents = net.incidents.filter((inc) => inc.cause !== 'rain');
    return {
      closedRiverbankCount: 0,
      closedUnderpassCount: 0,
      redistributedEdges: 0,
      redirectedVehPerHr: 0,
      retimedSignals: 0,
      modeShiftedEdges: 0,
    };
  }

  const closedEdges: string[] = [];
  const closedUnderpassEdges: string[] = [];
  const originalSpawnRates: Record<string, { fwd: number; bwd: number }> = {};
  const originalVehicleMixes: Record<string, VehicleMix> = {};
  const originalSignalSplits: Record<string, number[]> = {};
  const redistributedSet = new Set<string>();
  let redirectedVehPerHr = 0;

  // (5) Rain mode shift across all active roads (motorcycles → taxis & cars)
  for (const e of Object.values(net.edges)) {
    if (!e.vehicleMix) continue;
    originalVehicleMixes[e.id] = { ...e.vehicleMix };
    e.vehicleMix = shiftMixForRain(e.vehicleMix);
  }

  const shouldCloseRb = weather === 'flood_curb' || (weather === 'rain' && (net.rainAutoCloseRiverbank ?? true));
  const shouldCloseUp = weather === 'flood_curb' && (net.rainAutoCloseUnderpasses ?? true);

  const toClose: Array<{ edge: RoadEdge; kind: 'rb' | 'up' }> = [];
  for (const e of Object.values(net.edges)) {
    if (e.closed) continue;
    if (shouldCloseRb && isRiverbankBypassEdge(e)) toClose.push({ edge: e, kind: 'rb' });
    else if (shouldCloseUp && isUnderpassEdge(e)) toClose.push({ edge: e, kind: 'up' });
  }

  const receiverCandidates = Object.values(net.edges).filter(
    (e) =>
      !e.closed &&
      !isRiverbankBypassEdge(e) &&
      !(shouldCloseUp && isUnderpassEdge(e)) &&
      (e.roadClass === 'expressway' || e.roadClass === 'arterial' || e.roadClass === 'collector')
  );

  for (const item of toClose) {
    const rb = item.edge;
    const midRb = edgeMidpoint(net, rb);
    const totalFlow = (rb.spawnRateForward ?? 0) + (rb.spawnRateBackward ?? 0);

    if (!(rb.id in originalSpawnRates)) {
      originalSpawnRates[rb.id] = { fwd: rb.spawnRateForward, bwd: rb.spawnRateBackward };
    }
    rb.closed = true;
    rb.closedByWeather = true;
    rb.spawnRateForward = 0;
    rb.spawnRateBackward = 0;
    if (item.kind === 'rb') closedEdges.push(rb.id);
    else closedUnderpassEdges.push(rb.id);

    if (totalFlow > 0 && receiverCandidates.length > 0) {
      const scored = receiverCandidates
        .map((cand) => ({ edge: cand, dist: Math.hypot(edgeMidpoint(net, cand).x - midRb.x, edgeMidpoint(net, cand).y - midRb.y) }))
        .filter((x) => x.dist <= 950)
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 2);

      if (scored.length > 0) {
        const share = Math.round(totalFlow / scored.length);
        for (const s of scored) {
          const t = s.edge;
          if (!(t.id in originalSpawnRates)) {
            originalSpawnRates[t.id] = { fwd: t.spawnRateForward, bwd: t.spawnRateBackward };
          }
          if (t.lanesForward > 0 && t.lanesBackward > 0) {
            t.spawnRateForward += Math.round(share * 0.5);
            t.spawnRateBackward += Math.round(share * 0.5);
          } else if (t.lanesForward > 0) {
            t.spawnRateForward += share;
          } else {
            t.spawnRateBackward += share;
          }
          redistributedSet.add(t.id);
          redirectedVehPerHr += share;
        }
      }
    }
  }

  // (2) Smart VMS signal re-timing on intersections touching redistributed corridors
  let retimedSignals = 0;
  const touchedNodes = new Set<string>();
  for (const eid of redistributedSet) {
    const e = net.edges[eid];
    if (e) {
      touchedNodes.add(e.fromNodeId);
      touchedNodes.add(e.toNodeId);
    }
  }
  for (const nid of touchedNodes) {
    const node = net.nodes[nid];
    if (!node?.signal?.phases?.length) continue;
    originalSignalSplits[nid] = node.signal.phases.map((p) => p.duration);
    node.signal.phases.forEach((p) => {
      if (!p.pedestrianOnly) p.duration = Math.min(75, Math.round(p.duration * 1.25));
    });
    retimedSignals++;
  }

  net.weatherBackup = {
    closedEdges,
    closedUnderpassEdges,
    originalSpawnRates,
    originalVehicleMixes,
    originalSignalSplits,
  };
  invalidateAdjacencyCache(net);
  return {
    closedRiverbankCount: closedEdges.length,
    closedUnderpassCount: closedUnderpassEdges.length,
    redistributedEdges: redistributedSet.size,
    redirectedVehPerHr,
    retimedSignals,
    modeShiftedEdges: Object.keys(originalVehicleMixes).length,
  };
}

/** Creates a lane-blocking traffic accident (`RoadIncident`) on a specific or randomly picked active road edge. */
export function createRoadIncident(
  net: ShirazNetwork,
  opts?: {
    edgeId?: string;
    stationM?: number;
    severity?: 'minor' | 'major';
    cause?: 'rain' | 'speed' | 'manual';
  }
): RoadIncident | null {
  let edge: RoadEdge | undefined = opts?.edgeId ? net.edges[opts.edgeId] : undefined;
  if (!edge) {
    const active = Object.values(net.edges).filter((e) => !e.closed && !e.isAlley);
    if (active.length === 0) return null;
    edge = active[Math.floor(Math.random() * active.length)];
  }
  const c = getEdgeCurve(edge, net.nodes);
  const len = c?.length ?? 60;
  const stationM =
    opts?.stationM !== undefined
      ? Math.max(5, Math.min(len - 5, opts.stationM))
      : Math.round(len * (0.25 + Math.random() * 0.5));
  const severity = opts?.severity ?? (Math.random() < 0.35 ? 'major' : 'minor');
  const maxLanes = Math.max(1, Math.max(edge.lanesForward, edge.lanesBackward));
  const blockedLanes = severity === 'major' && maxLanes >= 2 ? 2 : 1;

  const inc: RoadIncident = {
    id: `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    edgeId: edge.id,
    stationM,
    blockedLanes,
    severity,
    remainingSec: severity === 'major' ? 180 : 95,
    cause: opts?.cause ?? (net.weather && net.weather !== 'clear' ? 'rain' : 'manual'),
    createdAt: Date.now(),
  };
  if (!net.incidents) net.incidents = [];
  net.incidents.push(inc);
  return inc;
}
