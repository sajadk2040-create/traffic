import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import type { NodeView } from '@tiptap/pm/view';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { demoImageAlignmentTargets, snapDemoImageWidth } from './letterAlignmentGuide';

const MIN_WIDTH = 40, MAX_WIDTH = 480;
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const widthValue = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 320;

/** One flow image, resized proportionally; the document stores width, not a canvas position. */
export function demoImageNodeView(initial: PMNode, editor: Editor, getPos: () => number | undefined): NodeView {
  let node = initial;
  const dom = document.createElement('div'); dom.className = 'demo-resizable-image'; dom.contentEditable = 'false';
  const frame = document.createElement('div'); frame.className = 'demo-image-frame';
  const img = document.createElement('img'); img.draggable = false;
  const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'demo-image-resize';
  handle.setAttribute('aria-label', 'تغییر عرض تصویر انتخاب‌شده'); handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-valuemin', String(MIN_WIDTH)); handle.setAttribute('aria-valuemax', String(MAX_WIDTH));
  handle.title = 'برای تغییر اندازه بکشید یا از کلیدهای جهت استفاده کنید';
  const actions = document.createElement('div'); actions.className = 'demo-image-move-actions';
  const up = document.createElement('button'), down = document.createElement('button');
  up.type = down.type = 'button'; up.textContent = '↑'; down.textContent = '↓';
  up.setAttribute('aria-label', 'بردن تصویر به بند قبل'); down.setAttribute('aria-label', 'بردن تصویر به بند بعد');
  up.title = 'انتقال تصویر به قبل'; down.title = 'انتقال تصویر به بعد';
  actions.append(up, down); frame.append(img, handle, actions); dom.append(frame);
  let drag: { pointer: number; startX: number; startWidth: number; width: number } | null = null;
  const limit = (width: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
  const showWidth = (width: number) => { img.style.width = `${width}px`; handle.setAttribute('aria-valuenow', String(width)); handle.setAttribute('aria-valuetext', `${fa(width)} پیکسل`); };
  const sync = () => {
    if (demoImageDataUrlAllowed(node.attrs.src)) img.src = node.attrs.src; else img.removeAttribute('src');
    img.alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
    if (typeof node.attrs.title === 'string') img.title = node.attrs.title; else img.removeAttribute('title');
    showWidth(limit(widthValue(node.attrs.width)));
    handle.hidden = !editor.isEditable;
  };
  const select = () => { const pos = getPos(); if (pos !== undefined && editor.state.doc.nodeAt(pos)?.type === node.type) editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos))); };
  const commit = (width: number) => {
    const pos = getPos(); if (pos === undefined || editor.isDestroyed) return;
    const current = editor.state.doc.nodeAt(pos); if (!current || current.type !== node.type) return;
    const value = limit(width);
    if (value === widthValue(current.attrs.width) && current.attrs.height == null) { sync(); return; }
    const tr = closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...current.attrs, width: value, height: null });
    editor.view.dispatch(tr); editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const moveInfo = (direction: -1 | 1) => {
    const pos = getPos(); if (pos === undefined || editor.isDestroyed || !editor.isEditable) return null;
    const state = editor.state, current = state.doc.nodeAt(pos);
    if (!current || current.type !== node.type) return null;
    const $pos = state.doc.resolve(pos), index = $pos.index(), parent = $pos.parent;
    const adjacent = parent.maybeChild(index + direction); if (!adjacent) return null;
    const from = direction < 0 ? pos - adjacent.nodeSize : pos;
    const to = direction < 0 ? pos + current.nodeSize : pos + current.nodeSize + adjacent.nodeSize;
    const first = direction < 0 ? index - 1 : index;
    const content = Fragment.fromArray(direction < 0 ? [current, adjacent] : [adjacent, current]);
    if (!parent.canReplace(first, first + 2, content)) return null;
    return { pos: direction < 0 ? from : pos + adjacent.nodeSize, from, to, content };
  };
  const updateActions = () => { up.disabled = !moveInfo(-1); down.disabled = !moveInfo(1); actions.hidden = !editor.isEditable; };
  const move = (direction: -1 | 1) => {
    const info = moveInfo(direction); if (!info) return;
    const tr = closeHistory(editor.state.tr).replaceWith(info.from, info.to, info.content);
    tr.setSelection(NodeSelection.create(tr.doc, info.pos));
    editor.view.dispatch(tr); editor.view.dispatch(closeHistory(editor.state.tr)); editor.view.focus();
  };
  const moveUp = () => move(-1), moveDown = () => move(1);
  const preventMoveMouseDown = (event: MouseEvent) => event.preventDefault();
  up.addEventListener('click', moveUp); down.addEventListener('click', moveDown);
  up.addEventListener('mousedown', preventMoveMouseDown); down.addEventListener('mousedown', preventMoveMouseDown);
  editor.on('transaction', updateActions);
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !editor.isEditable || drag) return;
    event.preventDefault(); event.stopPropagation(); select(); handle.focus();
    drag = { pointer: event.pointerId, startX: event.clientX, startWidth: img.getBoundingClientRect().width, width: widthValue(node.attrs.width) };
    handle.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    // Handle is on the physical left; dragging left increases the width.
    const containerWidth = dom.getBoundingClientRect().width;
    const maxWidth = Math.min(MAX_WIDTH, containerWidth || MAX_WIDTH);
    drag.width = limit(Math.min(maxWidth, drag.startWidth + drag.startX - event.clientX));
    if (dom.closest('[data-image-alignment-snap]')?.getAttribute('data-image-alignment-snap') === 'on') {
      const data = demoImageAlignmentTargets(img);
      if (data) drag.width = snapDemoImageWidth(drag.width, img.getBoundingClientRect().right, data.targets, MIN_WIDTH, maxWidth);
    }
    showWidth(drag.width);
  };
  const onPointerUp = (event: PointerEvent) => { if (!drag || event.pointerId !== drag.pointer) return; onPointerMove(event); const value = drag.width; drag = null; commit(value); };
  const cancel = () => { if (drag) { drag = null; sync(); } };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.stopPropagation(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo(); return; }
    if (event.key === 'Escape' && drag) { event.preventDefault(); cancel(); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation(); select();
    const increment = event.shiftKey ? 10 : 1;
    const width = event.key === 'Home' ? MIN_WIDTH : event.key === 'End' ? MAX_WIDTH : widthValue(node.attrs.width) + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? increment : -increment);
    commit(width);
  };
  handle.addEventListener('pointerdown', onPointerDown); handle.addEventListener('pointermove', onPointerMove); handle.addEventListener('pointerup', onPointerUp);
  handle.addEventListener('pointercancel', cancel); handle.addEventListener('lostpointercapture', cancel); handle.addEventListener('keydown', onKeyDown);
  if (editor.isEditable) dom.title = 'برای جابه‌جایی، تصویر را در مسیر متن بکشید';
  sync(); updateActions();
  return {
    dom,
    update(updated) { if (updated.type !== node.type) return false; node = updated; if (!drag) sync(); return true; },
    stopEvent(event) { return event.target === handle || event.target === up || event.target === down; },
    ignoreMutation() { return true; },
    destroy() { editor.off('transaction', updateActions); up.removeEventListener('click', moveUp); down.removeEventListener('click', moveDown); up.removeEventListener('mousedown', preventMoveMouseDown); down.removeEventListener('mousedown', preventMoveMouseDown); handle.removeEventListener('pointerdown', onPointerDown); handle.removeEventListener('pointermove', onPointerMove); handle.removeEventListener('pointerup', onPointerUp); handle.removeEventListener('pointercancel', cancel); handle.removeEventListener('lostpointercapture', cancel); handle.removeEventListener('keydown', onKeyDown); },
  };
}
