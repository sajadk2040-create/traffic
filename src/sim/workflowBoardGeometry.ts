export type BoardPoint = { x: number; y: number };
export type BoardPort = 'top' | 'right' | 'bottom' | 'left';
export const BOARD_PORTS: BoardPort[] = ['top', 'right', 'bottom', 'left'];
const vectors: Record<BoardPort, BoardPoint> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export function boardPortPoint(center: BoardPoint, port: BoardPort, width: number, height: number): BoardPoint {
  const v = vectors[port]; return { x: center.x + v.x * width / 2, y: center.y + v.y * height / 2 };
}
/** Explicit ports stay attached when nodes move; default ports face one another. */
export function boardEdgeGeometry(a: BoardPoint, b: BoardPoint, width: number, height: number, fromPort?: BoardPort, toPort?: BoardPort, route: 'curve' | 'orthogonal' = 'curve', routeOffset = 0) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) < width && Math.abs(dy) < height) return { overlap: true, path: '' };
  const horizontal = Math.abs(dx) / width >= Math.abs(dy) / height;
  const startPort: BoardPort = fromPort ?? (horizontal ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top'));
  const endPort: BoardPort = toPort ?? (horizontal ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom'));
  const start = boardPortPoint(a, startPort, width, height), end = boardPortPoint(b, endPort, width, height);
  if (route === 'orthogonal') {
    const v1 = vectors[startPort], v2 = vectors[endPort], gap = 25;
    const s = { x: start.x + v1.x * gap, y: start.y + v1.y * gap }, t = { x: end.x + v2.x * gap, y: end.y + v2.y * gap };
    const horizontalRoute = v1.x !== 0;
    const offset = Number.isFinite(routeOffset) ? Math.max(-500, Math.min(500, routeOffset)) : 0;
    const mid = (horizontalRoute ? (s.x + t.x) / 2 : (s.y + t.y) / 2) + offset;
    const points = horizontalRoute ? [start, s, { x: mid, y: s.y }, { x: mid, y: t.y }, t, end] : [start, s, { x: s.x, y: mid }, { x: t.x, y: mid }, t, end];
    return { overlap: false, start, end, startPort, endPort, path: points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '), handle: horizontalRoute ? { x: mid, y: (s.y + t.y) / 2 } : { x: (s.x + t.x) / 2, y: mid }, horizontalRoute };
  }
  const bend = Math.max(35, Math.min(180, Math.hypot(end.x - start.x, end.y - start.y) * .4));
  const v1 = vectors[startPort], v2 = vectors[endPort];
  const c1 = { x: start.x + v1.x * bend, y: start.y + v1.y * bend };
  const c2 = { x: end.x + v2.x * bend, y: end.y + v2.y * bend };
  return { overlap: false, start, end, startPort, endPort, path: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}` };
}
/** Finds the nearest valid destination port within the supplied world-space radius. */
export function nearestBoardPort(point: BoardPoint, candidates: { id: string; center: BoardPoint }[], width: number, height: number, radius: number) {
  let best: { id: string; port: BoardPort; point: BoardPoint; distance: number } | null = null;
  for (const node of candidates) for (const port of BOARD_PORTS) {
    const p = boardPortPoint(node.center, port, width, height), distance = Math.hypot(point.x - p.x, point.y - p.y);
    if (distance <= radius && (!best || distance < best.distance)) best = { id: node.id, port, point: p, distance };
  }
  return best;
}
