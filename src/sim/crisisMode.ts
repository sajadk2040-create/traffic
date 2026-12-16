/**
 * Phase BP: Urban Crisis / Flood / Earthquake Mode.
 * 100% reversible & non-destructive: only closes edges it marks with `closedByWeather = true`
 * and stores original parking tariffs in memory map before setting shelter garages to FREE (0 Toman).
 */

import type { ShirazNetwork } from './types';

export type CrisisScenarioMode = 'normal' | 'flash_flood' | 'earthquake';

export interface CrisisStatusSummary {
  mode: CrisisScenarioMode;
  closedEdgesCount: number;
  freeShelterLotsCount: number;
  safeShelterCapacity: number;
  alertHeadline: string;
}

const savedTariffBackups = new WeakMap<ShirazNetwork, Map<string, number>>();

function getBackupMap(net: ShirazNetwork): Map<string, number> {
  let m = savedTariffBackups.get(net);
  if (!m) {
    m = new Map<string, number>();
    savedTariffBackups.set(net, m);
  }
  return m;
}

/**
 * Applies a reversible urban crisis mode onto a mutable ShirazNetwork draft.
 * Returning to 'normal' restores every edge closed by crisis mode & every saved parking tariff.
 */
export function applyCrisisMode(net: ShirazNetwork, mode: CrisisScenarioMode): CrisisStatusSummary {
  const backup = getBackupMap(net);

  // Step 1: Always cleanly restore previous crisis closures/tariffs before applying the target mode
  for (const e of Object.values(net.edges)) {
    if (e.closedByWeather) {
      e.closed = false;
      e.closedByWeather = false;
    }
  }
  for (const lot of Object.values(net.smartParkingLots ?? {})) {
    if (backup.has(lot.id)) {
      lot.baseHourlyRateToman = backup.get(lot.id)!;
      backup.delete(lot.id);
    }
  }

  let closedEdgesCount = 0;
  let freeShelterLotsCount = 0;
  let safeShelterCapacity = 0;

  if (mode === 'flash_flood') {
    for (const e of Object.values(net.edges)) {
      if ((e.elevation < 0 || e.isRiverbank) && !e.closed) {
        e.closed = true;
        e.closedByWeather = true;
        closedEdgesCount += 1;
      }
    }
    for (const lot of Object.values(net.smartParkingLots ?? {})) {
      // Only above-ground multistory & park-and-ride are safe shelters during flash floods (never underground!)
      if (lot.kind === 'multistory' || lot.kind === 'park_and_ride') {
        if (!backup.has(lot.id)) backup.set(lot.id, lot.baseHourlyRateToman);
        lot.baseHourlyRateToman = 0;
        freeShelterLotsCount += 1;
        safeShelterCapacity += lot.totalSpaces;
      }
    }
    return {
      mode,
      closedEdgesCount,
      freeShelterLotsCount,
      safeShelterCapacity,
      alertHeadline: `حالت سیلاب فعال: ${closedEdgesCount} زیرگذر/حاشیه رود مسدود · ${freeShelterLotsCount} پارکینگ امن رایگان شد`,
    };
  }

  if (mode === 'earthquake') {
    const blockedFrictionEdges = new Set<string>();
    for (const c of Object.values(net.urbanFrictionCases ?? {})) {
      if (c.active && (c.kind === 'alley_gate_closure' || c.kind === 'shop_repair_sidewalk')) {
        blockedFrictionEdges.add(c.edgeId);
      }
    }
    for (const e of Object.values(net.edges)) {
      const narrow = (e.lanesForward ?? 1) + (e.lanesBackward ?? 1) <= 2;
      if ((e.elevation < 0 || (narrow && blockedFrictionEdges.has(e.id))) && !e.closed) {
        e.closed = true;
        e.closedByWeather = true;
        closedEdgesCount += 1;
      }
    }
    for (const lot of Object.values(net.smartParkingLots ?? {})) {
      if (lot.kind === 'surface_lot' || lot.kind === 'park_and_ride' || lot.kind === 'multistory') {
        if (!backup.has(lot.id)) backup.set(lot.id, lot.baseHourlyRateToman);
        lot.baseHourlyRateToman = 0;
        freeShelterLotsCount += 1;
        safeShelterCapacity += lot.totalSpaces;
      }
    }
    return {
      mode,
      closedEdgesCount,
      freeShelterLotsCount,
      safeShelterCapacity,
      alertHeadline: `حالت زلزله فعال: ${closedEdgesCount} معبر پرریسک مسدود · ${freeShelterLotsCount} فضای امن رایگان برای اسکان/تجمع`,
    };
  }

  return {
    mode: 'normal',
    closedEdgesCount: 0,
    freeShelterLotsCount: 0,
    safeShelterCapacity: 0,
    alertHeadline: 'وضعیت عادی شهری برقرار است',
  };
}

/** Lightweight reader for UI badges/banners */
export function detectActiveCrisisSnapshot(net: ShirazNetwork): {
  activeClosedByCrisis: number;
  freeShelterLots: number;
} {
  let activeClosedByCrisis = 0;
  for (const e of Object.values(net.edges)) {
    if (e.closed && e.closedByWeather) activeClosedByCrisis += 1;
  }
  let freeShelterLots = 0;
  for (const lot of Object.values(net.smartParkingLots ?? {})) {
    if (lot.baseHourlyRateToman === 0) freeShelterLots += 1;
  }
  return { activeClosedByCrisis, freeShelterLots };
}
