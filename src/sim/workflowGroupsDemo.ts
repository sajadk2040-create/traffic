import type { WorkflowDraft } from './workflowBuilderDemo';
export type DemoGroup = { id: string; name: string; color: string; unitId?: string; x: number; y: number };
export const BOARD_WIDTH = 1200, BOARD_HEIGHT = 900, NODE_WIDTH = 180, NODE_HEIGHT = 90;
export function demoNodePosition(draft: WorkflowDraft, id: string) {
  const index = draft.nodes.findIndex(n => n.id === id);
  return draft.positions?.[id] ?? { x: 50 + (index % 4) * 260, y: 100 + Math.floor(index / 4) * 220 };
}
export function assignDemoGroup(draft: WorkflowDraft, nodeId: string, groupId: string | null): WorkflowDraft {
  if (!draft.nodes.some(n => n.id === nodeId) || (groupId !== null && !draft.groups?.some(g => g.id === groupId))) return draft;
  const node = draft.nodes.find(n => n.id === nodeId)!;
  if ((node.groupId ?? null) === groupId) return draft;
  return { ...draft, nodes: draft.nodes.map(n => n.id === nodeId ? { ...n, groupId: groupId ?? undefined } : n) };
}
export function removeDemoGroup(draft: WorkflowDraft, id: string): WorkflowDraft {
  if (!draft.groups?.some(g => g.id === id)) return draft;
  return { ...draft, groups: draft.groups.filter(g => g.id !== id), nodes: draft.nodes.map(n => n.groupId === id ? { ...n, groupId: undefined } : n) };
}
/** One atomic change, preserving relative stage positions and all edge endpoints. */
export function moveDemoGroup(draft: WorkflowDraft, id: string, dx: number, dy: number): WorkflowDraft {
  const group = draft.groups?.find(g => g.id === id);
  if (!group || !Number.isFinite(dx) || !Number.isFinite(dy)) return draft;
  const members = draft.nodes.filter(n => n.groupId === id).map(n => ({ id: n.id, ...demoNodePosition(draft, n.id) }));
  const x = members.length ? Math.max(Math.max(...members.map(p => -p.x)), Math.min(Math.min(...members.map(p => BOARD_WIDTH - NODE_WIDTH - p.x)), dx)) : Math.max(-group.x, Math.min(BOARD_WIDTH - 200 - group.x, dx));
  const y = members.length ? Math.max(Math.max(...members.map(p => -p.y)), Math.min(Math.min(...members.map(p => BOARD_HEIGHT - NODE_HEIGHT - p.y)), dy)) : Math.max(-group.y, Math.min(BOARD_HEIGHT - 120 - group.y, dy));
  if (!x && !y) return draft;
  return { ...draft, groups: draft.groups!.map(g => g.id === id ? { ...g, x: Math.max(0, Math.min(BOARD_WIDTH - 200, g.x + x)), y: Math.max(0, Math.min(BOARD_HEIGHT - 120, g.y + y)) } : g), positions: { ...draft.positions, ...Object.fromEntries(members.map(p => [p.id, { x: p.x + x, y: p.y + y }])) } };
}
