import type { DemoGroup } from './workflowGroupsDemo';
import type { BoardPort } from './workflowBoardGeometry';
/** Local-only draft data; neither a workflow engine nor authorization. */
export type DemoStageForm = 'none' | 'items' | 'receipt';
export type DemoAttachment = 'none' | 'optional' | 'required';
export type DraftNode = { id: string; name: string; role: string; groupId?: string; form?: DemoStageForm; attachment?: DemoAttachment };
export type DraftEdge = { from: string; to: string; condition: string; fromPort?: BoardPort; toPort?: BoardPort; color?: string; route?: 'curve' | 'orthogonal'; routeOffset?: number };
export type WorkflowDraft = { nodes: DraftNode[]; edges: DraftEdge[]; positions?: Record<string, { x: number; y: number }>; groups?: DemoGroup[] };
export function validateWorkflowDraft(draft: WorkflowDraft): string[] {
  const errors: string[] = [];
  const ids = new Set(draft.nodes.map(n => n.id));
  if (ids.size !== draft.nodes.length) errors.push('شناسه مراحل تکراری است.');
  if (draft.nodes.length < 2) errors.push('حداقل دو مرحله لازم است.');
  if (draft.nodes.some(n => !n.name.trim() || !n.role.trim())) errors.push('عنوان و سمت مسئول همه مراحل الزامی است.');
  if (draft.edges.some(e => !ids.has(e.from) || !ids.has(e.to))) errors.push('اتصال به مرحله ناموجود است.');
  if (draft.edges.some(e => e.from === e.to)) errors.push('اتصال مستقیم مرحله به خودش مجاز نیست.');
  if (draft.edges.some(e => !e.condition.trim())) errors.push('شرط یا عنوان همه اتصال‌ها الزامی است.');
  if (new Set(draft.edges.map(e => JSON.stringify([e.from, e.to, e.condition.trim()]))).size !== draft.edges.length) errors.push('اتصال تکراری است.');
  const first = draft.nodes[0]; const last = draft.nodes[draft.nodes.length - 1];
  if (first && last && draft.nodes.length > 1) {
    const reachable = new Set([first.id]);
    for (let i = 0; i < draft.nodes.length; i++) for (const e of draft.edges) if (reachable.has(e.from) && ids.has(e.to)) reachable.add(e.to);
    if (!reachable.has(last.id)) errors.push('از مرحله آغاز به پایان مسیری وجود ندارد.');
    if (draft.nodes.some(n => !reachable.has(n.id))) errors.push('حداقل یک مرحله از آغاز قابل دسترسی نیست.');
    const toEnd = new Set([last.id]);
    for (let i = 0; i < draft.nodes.length; i++) for (const e of draft.edges) if (toEnd.has(e.to) && ids.has(e.from)) toEnd.add(e.from);
    if (draft.nodes.some(n => !toEnd.has(n.id))) errors.push('حداقل یک مرحله مسیری به پایان ندارد.');
  }
  return errors;
}
/** Rename only an existing stage, preserving its ID and all connections. */
export function renameDraftNode(draft: WorkflowDraft, id: string, name: string, role: string): WorkflowDraft {
  const title = name.trim(); const position = role.trim();
  if (!title || !position || title.length > 70 || position.length > 70 || !draft.nodes.some(n => n.id === id)) return draft;
  return { ...draft, nodes: draft.nodes.map(n => n.id === id ? { ...n, name: title, role: position } : n) };
}
/** Configure illustrative stage metadata as one undoable draft edit, not runtime enforcement. */
export function configureDraftNode(draft: WorkflowDraft, id: string, name: string, role: string, form: DemoStageForm, attachment: DemoAttachment): WorkflowDraft {
  const title = name.trim(), position = role.trim();
  if (!title || !position || title.length > 70 || position.length > 70 || !draft.nodes.some(n => n.id === id) || !['none', 'items', 'receipt'].includes(form) || !['none', 'optional', 'required'].includes(attachment)) return draft;
  const old = draft.nodes.find(n => n.id === id)!;
  if (old.name === title && old.role === position && (old.form ?? 'none') === form && (old.attachment ?? 'none') === attachment) return draft;
  return { ...draft, nodes: draft.nodes.map(n => n.id === id ? { ...n, name: title, role: position, form, attachment } : n) };
}
/** Return unchanged for invalid edits; conditions are labels and do not execute. */
export function editDraftEdge(draft: WorkflowDraft, index: number, edge: DraftEdge): WorkflowDraft {
  const condition = edge.condition.trim();
  if (!Number.isInteger(index) || index < 0 || index >= draft.edges.length || !condition || condition.length > 70 || edge.from === edge.to || !draft.nodes.some(n => n.id === edge.from) || !draft.nodes.some(n => n.id === edge.to)) return draft;
  if (draft.edges.some((e, i) => i !== index && e.from === edge.from && e.to === edge.to && e.condition.trim() === condition)) return draft;
  return { ...draft, edges: draft.edges.map((e, i) => i === index ? { ...edge, condition } : e) };
}
export type DraftHistory = { past: WorkflowDraft[]; present: WorkflowDraft; future: WorkflowDraft[] };
export type DraftHistoryAction = { type: 'change'; update: (draft: WorkflowDraft) => WorkflowDraft } | { type: 'undo' } | { type: 'redo' } | { type: 'reset'; draft: WorkflowDraft };
/** In-memory structural history only; no persistence or workflow execution. */
export function reduceDraftHistory(state: DraftHistory, action: DraftHistoryAction): DraftHistory {
  if (action.type === 'reset') return { past: [], present: action.draft, future: [] };
  if (action.type === 'undo') { if (!state.past.length) return state; return { past: state.past.slice(0, -1), present: state.past[state.past.length - 1], future: [state.present, ...state.future] }; }
  if (action.type === 'redo') { if (!state.future.length) return state; return { past: [...state.past, state.present].slice(-50), present: state.future[0], future: state.future.slice(1) }; }
  const next = action.update(state.present); if (next === state.present) return state;
  return { past: [...state.past, state.present].slice(-50), present: next, future: [] };
}
