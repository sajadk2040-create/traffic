import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import type { NodeView } from '@tiptap/pm/view';
import { demoImageAlignment } from './letterImageAlignment';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { demoFloatingAlignmentTargets, demoImageAlignmentTargets, nearestDemoAlignmentDelta, snapDemoFloatingImageWidth, snapDemoAlignedImageWidth } from './letterAlignmentGuide';
import { demoFloatingGeometry, demoFloatingPositionFromPoint, demoFloatingResizeLimit, isDemoFloatingPosition, type DemoFloatingPosition } from './letterFloatingImageGeometry';
import { demoPageDimensions } from '../sim/letterPageLayoutDemo';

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
  const mode = document.createElement('button'), floatMove = document.createElement('button');
  mode.type = floatMove.type = 'button'; mode.className = 'demo-image-float-toggle'; floatMove.className = 'demo-image-float-move';
  floatMove.textContent = '✥'; floatMove.setAttribute('aria-label', 'جابه‌جایی تصویر شناور');
  floatMove.title = 'تصویر شناور را بکشید یا با کلیدهای جهت جابه‌جا کنید';
  actions.append(up, down, mode, floatMove); frame.append(img, handle, actions); dom.append(frame);
  let drag: { pointer: number; startX: number; startWidth: number; width: number; flow?: { align: 'right' | 'center' | 'left'; anchor: number }; floating?: { position: DemoFloatingPosition; scale: number; max: number; expected: PMNode } } | null = null;
  const limit = (width: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
  let floatScale = 1;
  const showWidth = (width: number) => { img.style.width = `${width * floatScale}px`; handle.setAttribute('aria-valuenow', String(width)); handle.setAttribute('aria-valuetext', `${fa(width)} پیکسل`); };
  let moveDrag: { pointer: number; dx: number; dy: number; position: DemoFloatingPosition; expected: PMNode } | null = null;
  const pageContext = () => {
    const sheet = dom.closest<HTMLElement>('[data-page-size]'), page = dom.closest('.letter-ruler-page'), overlay = page?.querySelector<HTMLElement>('.letter-ruler-overlay');
    if (!sheet || !overlay) return null;
    const layout = { size: sheet.dataset.pageSize, orientation: sheet.dataset.pageOrientation };
    return { sheet, overlay, layout };
  };
  const topLevel = () => { const pos = getPos(); return pos !== undefined && !editor.isDestroyed && editor.state.doc.resolve(pos).depth === 0; };
  const geometry = (position: DemoFloatingPosition, widthOverride = widthValue(node.attrs.width)) => {
    const ctx = pageContext(); if (!ctx || !img.naturalWidth || !img.naturalHeight) return null;
    let width = limit(widthOverride), height = width * img.naturalHeight / img.naturalWidth;
    if (height > 800) { width *= 800 / height; height = 800; }
    const result = demoFloatingGeometry(ctx.layout, position, width, height), rect = ctx.overlay.getBoundingClientRect();
    if (!result || !rect.width || !rect.height) return null;
    const dimensions = demoPageDimensions(ctx.layout as Parameters<typeof demoPageDimensions>[0]);
    return { ...ctx, result, rect, scale: rect.width / (dimensions.width * 96 / 25.4) };
  };
  const paintFloat = (position: DemoFloatingPosition, widthOverride = widthValue(node.attrs.width)) => {
    const data = geometry(position, widthOverride); if (!data) return false;
    dom.style.position = 'absolute'; dom.style.margin = '0'; dom.style.zIndex = '11';
    const parent = dom.offsetParent as HTMLElement | null;
    if (!parent) return false;
    const parentRect = parent.getBoundingClientRect();
    dom.style.left = `${data.rect.left - parentRect.left - parent.clientLeft + data.result.position.x / 10000 * data.rect.width}px`;
    dom.style.top = `${data.rect.top - parentRect.top - parent.clientTop + data.result.position.y / 10000 * data.rect.height}px`;
    dom.style.width = `${data.result.widthPx * data.scale}px`;
    floatScale = data.scale * data.result.widthPx / limit(widthOverride);
    showWidth(limit(widthOverride)); return true;
  };
  const sync = () => {
    if (demoImageDataUrlAllowed(node.attrs.src)) { if (img.getAttribute('src') !== node.attrs.src) img.src = node.attrs.src; } else img.removeAttribute('src');
    img.alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
    if (typeof node.attrs.title === 'string') img.title = node.attrs.title; else img.removeAttribute('title');
    const align = demoImageAlignment(node.attrs.demoImageAlign); dom.dataset.demoImageAlign = align; dom.style.textAlign = align;
    const floating = isDemoFloatingPosition(node.attrs.demoFloatPosition) && topLevel() && !!pageContext();
    if (!floating) { dom.style.removeProperty('position'); dom.style.removeProperty('left'); dom.style.removeProperty('top'); dom.style.removeProperty('width'); dom.style.removeProperty('margin'); dom.style.removeProperty('z-index'); floatScale = 1; showWidth(limit(widthValue(node.attrs.width))); }
    else paintFloat(node.attrs.demoFloatPosition);
    dom.classList.toggle('is-floating', floating);
    mode.textContent = floating ? 'بازگشت به متن' : 'شناور'; mode.setAttribute('aria-label', floating ? 'بازگشت تصویر به جریان متن' : 'شناور کردن تصویر');
    mode.disabled = !floating && (!topLevel() || !pageContext() || !img.naturalWidth);
    mode.title = floating ? 'بازگرداندن به جریان متن' : 'جای‌گذاری آزمایشی روی متن؛ صفحه‌بندی Word ممکن است متفاوت باشد';
    floatMove.hidden = !floating; up.hidden = down.hidden = floating;
    handle.hidden = !editor.isEditable;
    const data = floating ? geometry(node.attrs.demoFloatPosition) : null;
    const max = data ? demoFloatingResizeLimit(data.layout, data.result.position, img.naturalHeight / img.naturalWidth) : MAX_WIDTH;
    handle.disabled = floating && (!data || max < MIN_WIDTH);
    handle.setAttribute('aria-valuemax', String(floating && max >= MIN_WIDTH ? max : MAX_WIDTH));
    if (data) { const currentWidth = Math.max(MIN_WIDTH, Math.min(max >= MIN_WIDTH ? max : MAX_WIDTH, Math.round(data.result.widthPx))); handle.setAttribute('aria-valuenow', String(currentWidth)); handle.setAttribute('aria-valuetext', `${fa(currentWidth)} پیکسل`); }
    handle.title = handle.disabled ? 'فضای کافی برای تغییر اندازه در این موقعیت نیست' : floating ? 'گوشه پایین راست را بکشید؛ کلیدهای جهت نیز قابل استفاده‌اند' : 'برای تغییر اندازه بکشید یا از کلیدهای جهت استفاده کنید';
  };
  const select = () => { const pos = getPos(); if (pos !== undefined && editor.state.doc.nodeAt(pos)?.type === node.type) editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos))); };
  const commit = (width: number, floating?: { position: DemoFloatingPosition; expected?: PMNode }) => {
    const pos = getPos(); if (pos === undefined || editor.isDestroyed) return;
    const current = editor.state.doc.nodeAt(pos); if (!current || current.type !== node.type || (floating?.expected && current !== floating.expected)) { sync(); return; }
    const value = limit(width), oldPosition = current.attrs.demoFloatPosition;
    const samePosition = !floating || (isDemoFloatingPosition(oldPosition) && oldPosition.x === floating.position.x && oldPosition.y === floating.position.y);
    if (value === widthValue(current.attrs.width) && current.attrs.height == null && samePosition) { sync(); return; }
    const tr = closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...current.attrs, width: value, height: null, ...(floating ? { demoFloatPosition: floating.position } : {}) });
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
  const commitPosition = (value: DemoFloatingPosition | null, expected?: PMNode) => {
    const pos = getPos(); if (pos === undefined || editor.isDestroyed) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.type !== node.type || (expected && expected !== current)) { sync(); return; }
    const old = current.attrs.demoFloatPosition;
    if ((value === null && old === null) || (value && isDemoFloatingPosition(old) && old.x === value.x && old.y === value.y)) { sync(); return; }
    const tr = closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...current.attrs, demoFloatPosition: value });
    editor.view.dispatch(tr); editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const toggleFloat = () => {
    if (!editor.isEditable || !topLevel()) return;
    if (isDemoFloatingPosition(node.attrs.demoFloatPosition)) { commitPosition(null); return; }
    const ctx = pageContext(); if (!ctx) return;
    const imageRect = img.getBoundingClientRect();
    const position = demoFloatingPositionFromPoint(ctx.overlay.getBoundingClientRect(), imageRect.left, imageRect.top);
    if (!position) return;
    const data = geometry(position); if (data) commitPosition(data.result.position);
  };
  const moveCancel = () => { if (moveDrag) { moveDrag = null; sync(); } };
  const floatingDown = (event: PointerEvent) => {
    if (event.button !== 0 || !isDemoFloatingPosition(node.attrs.demoFloatPosition) || !editor.isEditable || moveDrag) return;
    event.preventDefault(); event.stopPropagation(); select(); floatMove.focus();
    const rect = img.getBoundingClientRect();
    moveDrag = { pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, position: node.attrs.demoFloatPosition, expected: node };
    floatMove.setPointerCapture(event.pointerId);
  };
  const floatingMove = (event: PointerEvent) => {
    if (!moveDrag || event.pointerId !== moveDrag.pointer) return;
    const ctx = pageContext(); if (!ctx) return;
    const position = demoFloatingPositionFromPoint(ctx.overlay.getBoundingClientRect(), event.clientX - moveDrag.dx, event.clientY - moveDrag.dy);
    let data = position && geometry(position);
    if (!data) return;
    if (ctx.sheet.dataset.imageAlignmentSnap === 'on') {
      const targets = demoFloatingAlignmentTargets(img);
      if (targets) {
        const left = data.rect.left + data.result.position.x / 10000 * data.rect.width;
        const top = data.rect.top + data.result.position.y / 10000 * data.rect.height;
        const width = data.result.widthPx * data.scale, height = data.result.heightPx * data.scale;
        const matchX = nearestDemoAlignmentDelta([left, left + width / 2, left + width], targets.x, 6, data.rect.left - left, data.rect.right - left - width);
        const matchY = nearestDemoAlignmentDelta([top, top + height / 2, top + height], targets.y, 6, data.rect.top - top, data.rect.bottom - top - height);
        const adjusted = demoFloatingPositionFromPoint(data.rect, left + (matchX?.delta ?? 0), top + (matchY?.delta ?? 0));
        if (adjusted) data = geometry(adjusted) ?? data;
      }
    }
    moveDrag.position = data.result.position; paintFloat(data.result.position);
  };
  const floatingUp = (event: PointerEvent) => { if (!moveDrag || event.pointerId !== moveDrag.pointer) return; floatingMove(event); const current = moveDrag; moveDrag = null; commitPosition(current.position, current.expected); };
  const floatingKey = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.stopPropagation(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo(); return; }
    if (event.key === 'Escape' && moveDrag) { event.preventDefault(); event.stopPropagation(); moveCancel(); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || !isDemoFloatingPosition(node.attrs.demoFloatPosition)) return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 500 : 50, old = node.attrs.demoFloatPosition;
    const pos = { x: Math.min(10000, Math.max(0, old.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0))), y: Math.min(10000, Math.max(0, old.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0))) };
    const data = geometry(pos); if (data) commitPosition(data.result.position);
  };
  mode.addEventListener('click', toggleFloat); mode.addEventListener('mousedown', event => event.preventDefault());
  floatMove.addEventListener('pointerdown', floatingDown); floatMove.addEventListener('pointermove', floatingMove); floatMove.addEventListener('pointerup', floatingUp);
  floatMove.addEventListener('pointercancel', moveCancel); floatMove.addEventListener('lostpointercapture', moveCancel); floatMove.addEventListener('keydown', floatingKey);
  img.addEventListener('load', sync);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!moveDrag && !drag) sync(); });
  const attributeObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (!moveDrag && !drag) sync(); });
  const observerFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => {
    const ctx = pageContext();
    if (ctx) { observer?.observe(ctx.overlay); observer?.observe(editor.view.dom); attributeObserver?.observe(ctx.sheet, { attributes: true, attributeFilter: ['data-page-size', 'data-page-orientation'] }); }
    sync();
  }) : null;
  dom.addEventListener('dragstart', event => { if (isDemoFloatingPosition(node.attrs.demoFloatPosition)) event.preventDefault(); });
  const updateActions = () => { up.disabled = !moveInfo(-1); down.disabled = !moveInfo(1); actions.hidden = !editor.isEditable; if (!moveDrag && isDemoFloatingPosition(node.attrs.demoFloatPosition)) sync(); };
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
    if (event.button !== 0 || !editor.isEditable || drag || handle.disabled) return;
    event.preventDefault(); event.stopPropagation(); select(); handle.focus();
    const position = node.attrs.demoFloatPosition;
    if (dom.classList.contains('is-floating') && isDemoFloatingPosition(position)) {
      const data = geometry(position); if (!data) return;
      const max = demoFloatingResizeLimit(data.layout, data.result.position, img.naturalHeight / img.naturalWidth);
      if (max < MIN_WIDTH) return;
      drag = { pointer: event.pointerId, startX: event.clientX, startWidth: data.result.widthPx, width: Math.min(max, Math.max(MIN_WIDTH, Math.round(data.result.widthPx))), floating: { position: data.result.position, scale: data.scale, max, expected: node } };
    } else { const rect = img.getBoundingClientRect(), align = demoImageAlignment(node.attrs.demoImageAlign); drag = { pointer: event.pointerId, startX: event.clientX, startWidth: rect.width, width: widthValue(node.attrs.width), flow: { align, anchor: align === 'left' ? rect.left : align === 'center' ? (rect.left + rect.right) / 2 : rect.right } }; }
    handle.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (drag.floating) {
      const current = drag.floating;
      drag.width = Math.min(current.max, Math.max(MIN_WIDTH, Math.round(drag.startWidth + (event.clientX - drag.startX) / current.scale)));
      if (dom.closest('[data-image-alignment-snap]')?.getAttribute('data-image-alignment-snap') === 'on') {
        const targets = demoFloatingAlignmentTargets(img), data = geometry(current.position, drag.width);
        if (targets && data) {
          const left = data.rect.left + current.position.x / 10000 * data.rect.width, top = data.rect.top + current.position.y / 10000 * data.rect.height;
          drag.width = snapDemoFloatingImageWidth(drag.width, left, top, current.scale, img.naturalHeight / img.naturalWidth, targets.x, targets.y, MIN_WIDTH, current.max);
        }
      }
      paintFloat(current.position, drag.width); return;
    }
    // The moving handle follows the outer edge; a centered image grows symmetrically.
    const containerWidth = dom.getBoundingClientRect().width;
    const maxWidth = Math.min(MAX_WIDTH, containerWidth || MAX_WIDTH);
    const flow = drag.flow!; const delta = event.clientX - drag.startX;
    drag.width = limit(Math.min(maxWidth, drag.startWidth + delta * (flow.align === 'left' ? 1 : flow.align === 'center' ? -2 : -1)));
    if (dom.closest('[data-image-alignment-snap]')?.getAttribute('data-image-alignment-snap') === 'on') {
      const data = demoImageAlignmentTargets(img);
      if (data) drag.width = snapDemoAlignedImageWidth(drag.width, flow.anchor, flow.align, data.targets, MIN_WIDTH, maxWidth);
    }
    showWidth(drag.width);
  };
  const onPointerUp = (event: PointerEvent) => { if (!drag || event.pointerId !== drag.pointer) return; onPointerMove(event); const active = drag; drag = null; commit(active.width, active.floating); };
  const cancel = () => { if (drag) { drag = null; sync(); } };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.stopPropagation(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo(); return; }
    if (event.key === 'Escape' && drag) { event.preventDefault(); cancel(); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || handle.disabled) return;
    event.preventDefault(); event.stopPropagation(); select();
    const increment = event.shiftKey ? 10 : 1;
    const position = node.attrs.demoFloatPosition;
    if (dom.classList.contains('is-floating') && isDemoFloatingPosition(position)) {
      const data = geometry(position); if (!data) return;
      const max = demoFloatingResizeLimit(data.layout, data.result.position, img.naturalHeight / img.naturalWidth);
      if (max < MIN_WIDTH) return;
      const width = event.key === 'Home' ? MIN_WIDTH : event.key === 'End' ? max : Math.min(max, Math.max(MIN_WIDTH, Math.round(data.result.widthPx) + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? increment : -increment)));
      commit(width, { position: data.result.position }); return;
    }
    const grows = event.key === 'ArrowUp' || (demoImageAlignment(node.attrs.demoImageAlign) === 'left' ? event.key === 'ArrowRight' : event.key === 'ArrowLeft');
    const width = event.key === 'Home' ? MIN_WIDTH : event.key === 'End' ? MAX_WIDTH : widthValue(node.attrs.width) + (grows ? increment : -increment);
    commit(width);
  };
  handle.addEventListener('pointerdown', onPointerDown); handle.addEventListener('pointermove', onPointerMove); handle.addEventListener('pointerup', onPointerUp);
  handle.addEventListener('pointercancel', cancel); handle.addEventListener('lostpointercapture', cancel); handle.addEventListener('keydown', onKeyDown);
  if (editor.isEditable) dom.title = 'برای جابه‌جایی، تصویر را در مسیر متن بکشید';
  sync(); updateActions();
  return {
    dom,
    update(updated) { if (updated.type !== node.type) return false; node = updated; if (!drag) sync(); return true; },
    stopEvent(event) { return event.target === handle || event.target === up || event.target === down || event.target === mode || event.target === floatMove; },
    ignoreMutation() { return true; },
    destroy() { if (observerFrame !== null) cancelAnimationFrame(observerFrame); observer?.disconnect(); attributeObserver?.disconnect(); img.removeEventListener('load', sync); editor.off('transaction', updateActions); up.removeEventListener('click', moveUp); down.removeEventListener('click', moveDown); up.removeEventListener('mousedown', preventMoveMouseDown); down.removeEventListener('mousedown', preventMoveMouseDown); handle.removeEventListener('pointerdown', onPointerDown); handle.removeEventListener('pointermove', onPointerMove); handle.removeEventListener('pointerup', onPointerUp); handle.removeEventListener('pointercancel', cancel); handle.removeEventListener('lostpointercapture', cancel); handle.removeEventListener('keydown', onKeyDown); },
  };
}
