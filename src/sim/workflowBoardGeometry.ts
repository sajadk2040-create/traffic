export type BoardPoint = { x: number; y: number };
/** Ports on rectangle edges and outward control vectors. Overlaps are explicitly flagged. */
export function boardEdgeGeometry(a: BoardPoint, b: BoardPoint, width: number, height: number) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) < width && Math.abs(dy) < height) return { overlap: true, path: '' };
  const horizontal = Math.abs(dx) / width >= Math.abs(dy) / height;
  const dir = horizontal ? Math.sign(dx) || 1 : Math.sign(dy) || 1;
  const start = horizontal ? { x: a.x + dir * width / 2, y: a.y } : { x: a.x, y: a.y + dir * height / 2 };
  const end = horizontal ? { x: b.x - dir * width / 2, y: b.y } : { x: b.x, y: b.y - dir * height / 2 };
  const bend = Math.max(35, Math.min(180, (horizontal ? Math.abs(end.x - start.x) : Math.abs(end.y - start.y)) * .45));
  const c1 = horizontal ? { x: start.x + dir * bend, y: start.y } : { x: start.x, y: start.y + dir * bend };
  const c2 = horizontal ? { x: end.x - dir * bend, y: end.y } : { x: end.x, y: end.y - dir * bend };
  return { overlap: false, start, end, path: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}` };
}
