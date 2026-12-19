/** Selection behaviour for a local diagram; does not alter workflow semantics. */
export function selectWorkflowNode(current: string[], id: string, control: boolean, shift: boolean): string[] {
  if (control) return current.includes(id) ? current.filter(value => value !== id) : [...current, id];
  if (shift) return current.includes(id) ? current : [...current, id];
  return [id];
}
export function movedPastClickThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > 5;
}
