/** Visual-only alignment; coordinates are CSS viewport pixels. */
export function nearestDemoAlignment(edge: number, targets: number[], tolerance = 4): number | null {
  if (!Number.isFinite(edge) || !Number.isFinite(tolerance) || tolerance < 0) return null;
  let best: number | null = null, distance = Infinity;
  for (const target of targets) {
    const delta = Math.abs(target - edge);
    if (Number.isFinite(target) && delta <= tolerance && delta < distance) { best = target; distance = delta; }
  }
  return best;
}
