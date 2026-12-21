import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { sameDemoImageTarget, type DemoImageTarget } from './letterImageReplace';

export type DemoImageAlignment = 'right' | 'center' | 'left';
export function demoImageAlignment(value: unknown): DemoImageAlignment {
  return value === 'left' || value === 'center' ? value : 'right';
}
/** Align only the unchanged selected flow image. Position is retained for later float/flow toggles. */
export function setDemoImageAlignment(view: EditorView, target: DemoImageTarget | null, value: unknown): boolean {
  if (!['right', 'center', 'left'].includes(value as string) || !sameDemoImageTarget(view, target) || !target || target.node.attrs.demoFloatPosition != null || demoImageAlignment(target.node.attrs.demoImageAlign) === value) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, demoImageAlign: value });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos));
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
