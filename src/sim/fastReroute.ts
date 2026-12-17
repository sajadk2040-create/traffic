/**
 * Phase CC: Fast Wrong-Turn & Heading-Aware Auto-Reroute Engine
 *
 * Replaces sluggish static `>85m + 10s cooldown` off-route detection with:
 *   1. GPS accuracy guard (ignores weak multipath fixes >65m accuracy)
 *   2. Speed-adaptive lateral drift threshold (38m city / 48m expressway)
 *   3. Wrong-way heading mismatch detector (>105° off expected route bearing triggers faster!)
 *   4. 2-tick debounce for minor drift vs instant 1-tick reroute on large drift (>60m) or U-turn wrong way
 *   5. Crisp 2.5s cooldown so drivers get immediate recovery without thrashing
 *   6. Live-event edge-closure impact check (triggers immediate reroute on SSE road closure!)
 */

export interface OffRouteInput {
  driftM: number;
  gpsAccuracyM: number | null;
  speedKmh: number;
  /** Optional driver heading in degrees (0..360) */
  driverHeadingDeg?: number | null;
  /** Optional expected route forward heading in degrees (0..360) */
  routeHeadingDeg?: number | null;
  /** Consecutive off-route GPS ticks seen so far */
  prevOffRouteTicks: number;
  /** Elapsed ms since previous reroute */
  msSinceLastReroute: number;
}

export interface OffRouteDecision {
  shouldReroute: boolean;
  nextOffRouteTicks: number;
  reason: 'none' | 'noisy_gps' | 'cooldown' | 'large_drift' | 'wrong_heading' | 'sustained_drift';
  headingDiffDeg: number | null;
}

export function angularDiffDeg(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return Math.round(d);
}

export function evaluateFastReroute(input: OffRouteInput): OffRouteDecision {
  const cooldownMs = 2500;
  if (input.msSinceLastReroute < cooldownMs) {
    return { shouldReroute: false, nextOffRouteTicks: 0, reason: 'cooldown', headingDiffDeg: null };
  }

  // Filter wild urban-canyon GPS jumps (>65m accuracy)
  if (input.gpsAccuracyM !== null && input.gpsAccuracyM > 65) {
    return { shouldReroute: false, nextOffRouteTicks: input.prevOffRouteTicks, reason: 'noisy_gps', headingDiffDeg: null };
  }

  const lateralThresholdM = input.speedKmh >= 70 ? 48 : 38;
  const instantDriftM = input.speedKmh >= 70 ? 75 : 60;

  let headingDiff: number | null = null;
  if (
    input.driverHeadingDeg !== null &&
    input.driverHeadingDeg !== undefined &&
    input.routeHeadingDeg !== null &&
    input.routeHeadingDeg !== undefined &&
    input.speedKmh >= 12
  ) {
    headingDiff = angularDiffDeg(input.driverHeadingDeg, input.routeHeadingDeg);
  }

  // Immediate trigger: huge drift or sustained wrong-way heading
  if (input.driftM >= instantDriftM) {
    return { shouldReroute: true, nextOffRouteTicks: 0, reason: 'large_drift', headingDiffDeg: headingDiff };
  }
  if (headingDiff !== null && headingDiff >= 105 && input.driftM >= 18) {
    return { shouldReroute: true, nextOffRouteTicks: 0, reason: 'wrong_heading', headingDiffDeg: headingDiff };
  }

  // Two-tick debounce on moderate lateral drift (fast ~2s reaction at 1Hz GPS)
  if (input.driftM >= lateralThresholdM) {
    const nextTicks = input.prevOffRouteTicks + 1;
    if (nextTicks >= 2) {
      return { shouldReroute: true, nextOffRouteTicks: 0, reason: 'sustained_drift', headingDiffDeg: headingDiff };
    }
    return { shouldReroute: false, nextOffRouteTicks: nextTicks, reason: 'none', headingDiffDeg: headingDiff };
  }

  return { shouldReroute: false, nextOffRouteTicks: 0, reason: 'none', headingDiffDeg: headingDiff };
}

/** Checks if a live SSE/BroadcastChannel closure intersects the driver's currently active route */
export function doesLiveEventBlockRoute(
  activeRouteEdgeIds: string[],
  eventKind: string,
  eventEdgeIds: string[],
): boolean {
  if (eventKind !== 'emergency_applied' && eventKind !== 'event_published') return false;
  if (!activeRouteEdgeIds.length || !eventEdgeIds.length) return false;
  const evSet = new Set(eventEdgeIds);
  return activeRouteEdgeIds.some((id) => evSet.has(id));
}
