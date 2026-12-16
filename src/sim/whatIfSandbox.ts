/**
 * Phase BP: Non-Destructive What-If Policy Sandbox.
 * Evaluates counterfactual interventions on a shallow cloned view WITHOUT modifying the live network.
 */

import { listAllParkingFacilities } from './smartParking';
import type { ShirazNetwork } from './types';
import { auditUrbanFrictionCity, computeEdgeFrictionImpact } from './urbanFriction';

export interface WhatIfOptions {
  removeIllegalGates: boolean;
  clearClinicDoubleParking: boolean;
  expandParkingCapacityPct: number;
}

export interface WhatIfComparisonResult {
  avgSpeedFactorBefore: number;
  avgSpeedFactorAfter: number;
  speedGainPct: number;
  ambulanceBlockedBefore: number;
  ambulanceBlockedAfter: number;
  fireDelayMinBefore: number;
  fireDelayMinAfter: number;
  fireDelaySavedMin: number;
  saturatedLotsBefore: number;
  saturatedLotsAfter: number;
  avgOccupancyBeforePct: number;
  avgOccupancyAfterPct: number;
  impactedEdgeCount: number;
}

function measureFrictionSnapshot(net: ShirazNetwork, hourOfDay: number) {
  const edgeIds = new Set<string>();
  for (const c of Object.values(net.urbanFrictionCases ?? {})) {
    if (c.active) edgeIds.add(c.edgeId);
  }
  let speedSum = 0;
  let ambBlocked = 0;
  let fireSum = 0;
  for (const id of edgeIds) {
    const imp = computeEdgeFrictionImpact(net, id, hourOfDay);
    speedSum += imp.speedFactor;
    if (imp.ambulanceBlocked) ambBlocked += 1;
    fireSum += imp.fireAccessDelayMin;
  }
  const n = Math.max(1, edgeIds.size);
  const audit = auditUrbanFrictionCity(net, hourOfDay);
  return {
    impactedEdgeCount: edgeIds.size,
    avgSpeedFactor: edgeIds.size > 0 ? speedSum / n : 1,
    ambBlocked,
    avgFireDelayMin: edgeIds.size > 0 ? fireSum / n : audit.avgFireDelayMin,
  };
}

export function evaluateWhatIfScenario(
  net: ShirazNetwork,
  options: WhatIfOptions,
  hourOfDay = 18,
): WhatIfComparisonResult {
  const beforeF = measureFrictionSnapshot(net, hourOfDay);
  const beforeLots = listAllParkingFacilities(net, hourOfDay);

  // Clone ONLY urbanFrictionCases & smartParkingLots so live net is NEVER touched
  const nextCases: ShirazNetwork['urbanFrictionCases'] = {};
  for (const [id, c] of Object.entries(net.urbanFrictionCases ?? {})) {
    const disableGate =
      options.removeIllegalGates &&
      c.kind === 'alley_gate_closure' &&
      (c.gateLegality === 'unauthorized_illegal' || c.gateLegality === 'emergency_risk');
    const disableClinic = options.clearClinicDoubleParking && c.kind === 'clinic_parking_spillover';
    nextCases[id] = disableGate || disableClinic ? { ...c, active: false } : c;
  }

  const capMult = 1 + Math.max(0, options.expandParkingCapacityPct) / 100;
  const nextLots: ShirazNetwork['smartParkingLots'] = {};
  for (const [id, lot] of Object.entries(net.smartParkingLots ?? {})) {
    nextLots[id] =
      capMult !== 1
        ? { ...lot, totalSpaces: Math.round(lot.totalSpaces * capMult) }
        : lot;
  }

  const clonedNet: ShirazNetwork = {
    ...net,
    urbanFrictionCases: nextCases,
    smartParkingLots: nextLots,
  };

  const afterF = measureFrictionSnapshot(clonedNet, hourOfDay);
  const afterLots = listAllParkingFacilities(clonedNet, hourOfDay);

  const avgOcc = (arr: typeof beforeLots) =>
    arr.length > 0 ? Math.round(arr.reduce((s, f) => s + f.occupancyPct, 0) / arr.length) : 0;

  const avgSpeedFactorBefore = Math.round(beforeF.avgSpeedFactor * 100) / 100;
  const avgSpeedFactorAfter = Math.round(afterF.avgSpeedFactor * 100) / 100;
  const speedGainPct =
    avgSpeedFactorBefore > 0
      ? Math.round(((avgSpeedFactorAfter - avgSpeedFactorBefore) / avgSpeedFactorBefore) * 1000) / 10
      : 0;

  return {
    avgSpeedFactorBefore,
    avgSpeedFactorAfter,
    speedGainPct,
    ambulanceBlockedBefore: beforeF.ambBlocked,
    ambulanceBlockedAfter: afterF.ambBlocked,
    fireDelayMinBefore: Math.round(beforeF.avgFireDelayMin * 10) / 10,
    fireDelayMinAfter: Math.round(afterF.avgFireDelayMin * 10) / 10,
    fireDelaySavedMin: Math.round(Math.max(0, beforeF.avgFireDelayMin - afterF.avgFireDelayMin) * 10) / 10,
    saturatedLotsBefore: beforeLots.filter((f) => f.occupancyPct >= 85).length,
    saturatedLotsAfter: afterLots.filter((f) => f.occupancyPct >= 85).length,
    avgOccupancyBeforePct: avgOcc(beforeLots),
    avgOccupancyAfterPct: avgOcc(afterLots),
    impactedEdgeCount: beforeF.impactedEdgeCount,
  };
}
