import type { Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';

export type DemoImageTarget = { pos: number; node: PMNode };
/** Record exactly which selected image the user intended before opening a file picker. */
export function selectedDemoImage(view: EditorView): DemoImageTarget | null {
  if (!view.editable || !(view.state.selection instanceof NodeSelection)) return null;
  const selection = view.state.selection;
  return selection.node.type.name === 'image' ? { pos: selection.from, node: selection.node } : null;
}
export function sameDemoImageTarget(view: EditorView, target: DemoImageTarget | null): boolean {
  const current = selectedDemoImage(view);
  return !!current && !!target && current.pos === target.pos && current.node === target.node && view.state.doc.nodeAt(target.pos) === target.node;
}
/** Replace only the originally selected, unchanged image as one history event. */
export function replaceDemoSelectedImage(view: EditorView, target: DemoImageTarget | null, src: unknown, description: string): boolean {
  const alt = description.trim();
  if (!sameDemoImageTarget(view, target) || !target || !demoImageDataUrlAllowed(src) || !alt || alt.length > 120) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, src, alt, title: null, height: null });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos));
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}

/** Change alternative text only, without modifying the original image or layout. */
export function setDemoImageDescription(view: EditorView, target: DemoImageTarget | null, description: string): boolean {
  const alt = description.trim();
  if (!sameDemoImageTarget(view, target) || !target || !alt || alt.length > 120 || target.node.attrs.alt === alt) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, alt });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos));
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
