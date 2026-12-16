import { applyPeakCalibrationToNetwork } from './peakCalibration';
import { getEdgeCurve, quadPoint } from './geometry';
import type { ShirazNetwork } from './types';

export interface BottleneckAdvice {
  edgeId: string;
  roadName: string;
  saturationRatio: number;
  recommendedAction: string;
  estimatedCostMillionToman: number;
  annualBenefitMillionToman: number;
  bcRatio: number;
}

/**
 * Optimization Advisor: ranks highest-saturation corridors and recommends low-cost fixes with B/C ratio.
 */
export function adviseBottleneckFixes(net: ShirazNetwork, limit = 5): BottleneckAdvice[] {
  const cal = net.peakCalibration ?? applyPeakCalibrationToNetwork(net, 'evening_peak', false);
  const out: BottleneckAdvice[] = [];

  for (const row of cal.rows.slice(0, limit * 2)) {
    if (out.length >= limit) break;
    const edge = net.edges[row.edgeId];
    if (!edge || edge.closed) continue;

    let action = 'بازتنظیم فاز چراغ و خط‌کشی راهنما';
    let costM = 120;
    let annualBenefitM = 860;
    if (edge.lanesForward >= 3 && !(edge.busLaneSegments?.length)) {
      action = 'احداث خلیج توقف و خط ویژه اتوبوس';
      costM = 650;
      annualBenefitM = 1950;
    } else if (row.saturationRatio >= 0.9 && edge.lanesForward < 4) {
      action = 'تعریض مقطعی دهانه تقاطع / لاین گردش راست';
      costM = 1400;
      annualBenefitM = 3100;
    } else if (edge.roadClass === 'local' || edge.roadClass === 'collector') {
      action = 'یک‌طرفه‌سازی جفت‌معبر یا کنترل دسترسی';
      costM = 280;
      annualBenefitM = 1120;
    }
    const bcRatio = Number((annualBenefitM / Math.max(1, costM)).toFixed(2));
    out.push({
      edgeId: row.edgeId,
      roadName: row.roadName,
      saturationRatio: row.saturationRatio,
      recommendedAction: action,
      estimatedCostMillionToman: costM,
      annualBenefitMillionToman: annualBenefitM,
      bcRatio,
    });
  }
  return out.sort((a, b) => b.bcRatio - a.bcRatio);
}

export interface TransitEquityReport {
  totalSampledEdges: number;
  within400mBusPct: number;
  within600mMetroPct: number;
  blindSpotEdgeIds: string[];
  blindSpotNames: string[];
}

/**
 * Transit Equity & Accessibility: share of network corridors within 400m of bus/BRT and 600m of metro.
 */
export function computeTransitAccessibility(net: ShirazNetwork): TransitEquityReport {
  const stops = Object.values(net.transitStops ?? {});
  const routes = net.transitRoutes ?? {};
  const busStops = stops.filter((s) =>
    (s.routeIds ?? []).some((rid) => {
      const m = routes[rid]?.mode;
      return m === 'bus' || m === 'brt' || m === 'midibus' || m === 'van';
    }),
  );
  const metroStops = stops.filter((s) =>
    (s.routeIds ?? []).some((rid) => routes[rid]?.mode === 'metro'),
  );

  const edges = Object.values(net.edges).filter((e) => !e.closed);
  let nearBus = 0;
  let nearMetro = 0;
  const blindIds: string[] = [];
  const blindNames: string[] = [];

  for (const e of edges) {
    const curve = getEdgeCurve(e, net.nodes);
    const mid = curve ? quadPoint(curve.p0, curve.p1, curve.p2, 0.5) : null;
    if (!mid) continue;
    const hitBus = busStops.some((s) => Math.hypot(s.x - mid.x, s.y - mid.y) <= 400);
    const hitMetro = metroStops.some((s) => Math.hypot(s.x - mid.x, s.y - mid.y) <= 600);
    if (hitBus) nearBus++;
    if (hitMetro) nearMetro++;
    if (!hitBus && !hitMetro) {
      blindIds.push(e.id);
      blindNames.push(e.name || e.id);
    }
  }

  const denom = Math.max(1, edges.length);
  return {
    totalSampledEdges: edges.length,
    within400mBusPct: Math.round((nearBus / denom) * 100),
    within600mMetroPct: Math.round((nearMetro / denom) * 100),
    blindSpotEdgeIds: blindIds.slice(0, 8),
    blindSpotNames: blindNames.slice(0, 8),
  };
}

export interface EmissionsEstimate {
  activeVehicles: number;
  avgSpeedKmh: number;
  fuelLitersPerHour: number;
  co2KgPerHour: number;
  noxGramsPerHour: number;
}

/**
 * Macroscopic Fuel, CO₂ & NOx estimate adjusted for stop-and-go congestion penalty.
 */
export function estimateEmissionsAndFuel(
  activeVehicles: number,
  avgSpeedKmh: number,
): EmissionsEstimate {
  const v = Math.max(5, avgSpeedKmh);
  // Congestion factor rises steeply under ~22 km/h due to idling/acceleration
  const congestionFactor = v < 22 ? 1 + (22 - v) * 0.045 : v > 75 ? 1 + (v - 75) * 0.012 : 1;
  const fuelPerVehHr = 0.92 * congestionFactor + 0.028 * Math.min(80, v);
  const fuelLitersPerHour = Number((activeVehicles * fuelPerVehHr).toFixed(1));
  const co2KgPerHour = Number((fuelLitersPerHour * 2.31).toFixed(1));
  const noxGramsPerHour = Number((fuelLitersPerHour * 6.4 * congestionFactor).toFixed(1));
  return {
    activeVehicles,
    avgSpeedKmh: Number(v.toFixed(1)),
    fuelLitersPerHour,
    co2KgPerHour,
    noxGramsPerHour,
  };
}

export interface PreemptionResult {
  corridorEdges: number;
  signalNodesPreempted: string[];
  estimatedSecondsSaved: number;
}

/**
 * Emergency Preemption preview: identifies signalized junctions along an emergency route.
 */
export function computeEmergencyPreemptionCorridor(
  net: ShirazNetwork,
  edgeIds: string[],
): PreemptionResult {
  const nodeIds = new Set<string>();
  let validEdges = 0;
  for (const eid of edgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    validEdges++;
    nodeIds.add(e.fromNodeId);
    nodeIds.add(e.toNodeId);
  }
  const signalNodesPreempted: string[] = [];
  for (const nid of nodeIds) {
    const n = net.nodes[nid];
    if (n && n.control === 'signal') signalNodesPreempted.push(nid);
  }
  const blockedPenaltySec = (net.hazardMatrix ? Object.values(net.hazardMatrix.floodOverrides).filter((f) => f.depthCm > 25).length : 0) * 15;
  return {
    corridorEdges: validEdges,
    signalNodesPreempted,
    estimatedSecondsSaved: Math.max(0, signalNodesPreempted.length * 28 - blockedPenaltySec),
  };
}
