/** Synthetic projected-metre screening only; not a GIS, permit or clearance system. */
export interface Point2D { x: number; y: number }
export interface WorkRectangle { minX: number; minY: number; maxX: number; maxY: number }
export interface UtilityLine { id: string; agency: string; label: string; points: Point2D[]; uncertaintyM: number }
export interface SpatialCandidate { id: string; agency: string; label: string }
const coordinate = (n: number) => Number.isFinite(n) && Math.abs(n) <= 10_000_000;
const finitePoint = (p: Point2D) => p && coordinate(p.x) && coordinate(p.y);

// Liang–Barsky clip: a zero-length segment and boundary contact count as intersection.
function intersectsRectangle(a: Point2D, b: Point2D, rect: WorkRectangle): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  let first = 0, last = 1;
  for (const [p, q] of [[-dx, a.x - rect.minX], [dx, rect.maxX - a.x], [-dy, a.y - rect.minY], [dy, rect.maxY - a.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) first = Math.max(first, t); else last = Math.min(last, t);
    if (first > last) return false;
  }
  return true;
}

/**
 * Uses an axis-aligned buffer around the work rectangle: deliberately conservative and
 * can yield false positives. Dataset completeness, vertical position and physical clearance
 * are NOT established. Non-matches must never be interpreted as safe.
 */
export function screenSyntheticUtilities(work: WorkRectangle, lines: UtilityLine[]): { candidates: SpatialCandidate[]; datasetComplete: false } {
  if (!work || ![work.minX, work.minY, work.maxX, work.maxY].every(coordinate) || work.minX > work.maxX || work.minY > work.maxY) throw new Error('invalid_work');
  const ids = new Set<string>(); const candidates: SpatialCandidate[] = [];
  for (const line of lines) {
    if (!line.id || ids.has(line.id) || !line.agency || !line.label || !Array.isArray(line.points) || line.points.length < 2 || !line.points.every(finitePoint) || !Number.isFinite(line.uncertaintyM) || line.uncertaintyM < 0 || line.uncertaintyM > 1_000_000) throw new Error('invalid_line');
    ids.add(line.id);
    const u = line.uncertaintyM;
    const rect = { minX: work.minX - u, minY: work.minY - u, maxX: work.maxX + u, maxY: work.maxY + u };
    if (![rect.minX, rect.minY, rect.maxX, rect.maxY].every(Number.isFinite)) throw new Error('invalid_extent');
    if (line.points.slice(1).some((p, i) => intersectsRectangle(line.points[i], p, rect))) candidates.push({ id: line.id, agency: line.agency, label: line.label });
  }
  return { candidates, datasetComplete: false };
}
