import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { DEMO_IMAGE_MAX_PIXELS, demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { sameDemoImageTarget, type DemoImageTarget } from './letterImageReplace';

export type CropInsets = { left: number; right: number; top: number; bottom: number };
export const EMPTY_CROP: CropInsets = { left: 0, right: 0, top: 0, bottom: 0 };
export function cropPixelRect(crop: CropInsets, width: number, height: number): { x: number; y: number; width: number; height: number } | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > DEMO_IMAGE_MAX_PIXELS) return null;
  if (![crop.left, crop.right, crop.top, crop.bottom].every(x => Number.isInteger(x) && x >= 0 && x <= 95) || crop.left + crop.right > 95 || crop.top + crop.bottom > 95) return null;
  const x = Math.floor(width * crop.left / 100), y = Math.floor(height * crop.top / 100);
  const x2 = Math.ceil(width * (100 - crop.right) / 100), y2 = Math.ceil(height * (100 - crop.bottom) / 100);
  return { x, y, width: x2 - x, height: y2 - y };
}
/** Apply new pixels to the selected flow image and keep one original for later restoration. */
export function applyDemoImagePixelEdit(view: EditorView, target: DemoImageTarget | null, croppedSrc: unknown): boolean {
  if (!sameDemoImageTarget(view, target) || !target || target.node.attrs.demoFloatPosition != null || !demoImageDataUrlAllowed(croppedSrc) || !demoImageDataUrlAllowed(target.node.attrs.src) || croppedSrc === target.node.attrs.src) return false;
  const prior = target.node.attrs.demoCropOriginalSrc;
  if (prior != null && !demoImageDataUrlAllowed(prior)) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, src: croppedSrc, height: null, demoCropOriginalSrc: prior ?? target.node.attrs.src });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos)); view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
export function restoreDemoImagePixelEdit(view: EditorView, target: DemoImageTarget | null): boolean {
  if (!sameDemoImageTarget(view, target) || !target || target.node.attrs.demoFloatPosition != null || !demoImageDataUrlAllowed(target.node.attrs.demoCropOriginalSrc)) return false;
  const tr = closeHistory(view.state.tr).setNodeMarkup(target.pos, undefined, { ...target.node.attrs, src: target.node.attrs.demoCropOriginalSrc, height: null, demoCropOriginalSrc: null });
  tr.setSelection(NodeSelection.create(tr.doc, target.pos)); view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
