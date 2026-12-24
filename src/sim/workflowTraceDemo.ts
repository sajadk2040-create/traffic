import type { WorkflowDraft } from './workflowBuilderDemo';
/** Manual local walkthrough only. Labels are not evaluated and no task is created. */
export type DemoTrace = { nodes: string[]; edges: number[] };
export function beginDemoTrace(draft: WorkflowDraft): DemoTrace | null {
  return draft.nodes[0] ? { nodes: [draft.nodes[0].id], edges: [] } : null;
}
export function advanceDemoTrace(draft: WorkflowDraft, trace: DemoTrace, edgeIndex: number): DemoTrace {
  const e = draft.edges[edgeIndex];
  if (!e || trace.nodes[trace.nodes.length - 1] !== e.from || !draft.nodes.some(n => n.id === e.to)) return trace;
  return { nodes: [...trace.nodes, e.to], edges: [...trace.edges, edgeIndex] };
}
export function backDemoTrace(trace: DemoTrace): DemoTrace {
  return trace.nodes.length <= 1 ? trace : { nodes: trace.nodes.slice(0, -1), edges: trace.edges.slice(0, -1) };
}

/** One pass; each packet starts later and the last reaches the end at completion. */
export function demoPacketProgress(progress: number, packet: number): number | null {
  const start = packet * 0.1;
  if (progress < start) return null;
  return Math.min(1, Math.max(0, (progress - start) / (1 - start)));
}
