/** Selection behaviour for a local diagram; does not alter workflow semantics. */
export function selectWorkflowNode(current: string[], id: string, control: boolean, shift: boolean): string[] {
  if (control) return current.includes(id) ? current.filter(value => value !== id) : [...current, id];
  if (shift) return current.includes(id) ? current : [...current, id];
  return [id];
}
export function movedPastClickThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > 5;
}
export type SelectionPoint = { x: number; y: number };
/** Select only nodes fully enclosed by the rectangle; direction of drag is irrelevant. */
export function nodesInsideSelection(start: SelectionPoint, end: SelectionPoint, nodes: { id: string; x: number; y: number; width: number; height: number }[]): string[] {
  const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
  return nodes.filter(n => n.x >= left && n.y >= top && n.x + n.width <= right && n.y + n.height <= bottom).map(n => n.id);
}
