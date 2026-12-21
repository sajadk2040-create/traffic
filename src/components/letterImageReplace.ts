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
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, src, alt, title: null, height: null, demoCropOriginalSrc: null });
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

/** Parse a whole-pixel width in the same range as the resize handle. */
export function parseDemoImageWidth(value: string): number | null {
  const text = value.trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
  if (!/^\d{1,3}$/.test(text)) return null;
  const width = Number(text);
  return width >= 40 && width <= 480 ? width : null;
}
/** Set only the original selected flow image; floating geometry needs its own constraints. */
export function setDemoImageWidth(view: EditorView, target: DemoImageTarget | null, value: string): boolean {
  const width = parseDemoImageWidth(value);
  if (width === null || !sameDemoImageTarget(view, target) || !target || target.node.attrs.demoFloatPosition != null || (target.node.attrs.width === width && target.node.attrs.height == null)) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, width, height: null });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos));
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}

/** Calculate a proportional width from a desired pixel height, respecting flow-image limits. */
export function demoImageWidthForHeight(value: string, naturalWidth: number, naturalHeight: number): number | null {
  const text = value.trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
  if (!/^\d{1,11}$/.test(text) || !Number.isSafeInteger(naturalWidth) || !Number.isSafeInteger(naturalHeight) || naturalWidth < 1 || naturalHeight < 1) return null;
  const height = Number(text);
  if (!height) return null;
  const width = Math.round(height * naturalWidth / naturalHeight);
  return width >= 40 && width <= 480 ? width : null;
}

/** Clamp the browser-reported intrinsic width to the flow-image resize range. */
export function demoImageOriginalFlowWidth(naturalWidth: number): number | null {
  if (!Number.isSafeInteger(naturalWidth) || naturalWidth < 1) return null;
  return Math.max(40, Math.min(480, naturalWidth));
}
