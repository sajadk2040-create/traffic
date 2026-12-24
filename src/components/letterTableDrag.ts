import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type Selection } from '@tiptap/pm/state';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { isDemoFloatingPosition } from './letterFloatingImageGeometry';
import { moveDemoTable, moveDemoTableToBoundary } from './letterTableMove';

type Drop = { boundary: number; y: number; left: number; width: number };
/** Pick a flow-block edge; float images have no flow-box and are intentionally skipped. */
function findDrop(view: EditorView, doc: PMNode, tablePos: number, x: number, y: number): Drop | null {
  if (view.state.doc !== doc) return null;
  const editorRect = view.dom.getBoundingClientRect();
  if (x < editorRect.left - 24 || x > editorRect.right + 24 || y < editorRect.top - 24 || y > editorRect.bottom + 24) return null;
  const source = doc.resolve(tablePos).index(), sourceDom = view.nodeDOM(tablePos);
  if (sourceDom instanceof Element) { const sourceRect = sourceDom.getBoundingClientRect(); if (y >= sourceRect.top && y <= sourceRect.bottom) return null; }
  const candidates: Drop[] = [];
  const add = (boundary: number, y: number) => {
    if (boundary !== source && boundary !== source + 1) candidates.push({ boundary, y, left: editorRect.left, width: editorRect.width });
  };
  let position = 0;
  doc.forEach((node, _offset, index) => {
    const current = position; position += node.nodeSize;
    if (current === tablePos || (node.type.name === 'image' && isDemoFloatingPosition(node.attrs.demoFloatPosition))) return;
    const dom = view.nodeDOM(current); if (!(dom instanceof Element)) return;
    const rect = dom.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    add(index, rect.top);
    if (!(index === doc.childCount - 1 && node.type.name === 'paragraph' && node.content.size === 0)) add(index + 1, rect.bottom);
  });
  let best: Drop | null = null, distance = Infinity;
  for (const candidate of candidates) { const diff = Math.abs(candidate.y - y); if (diff < distance) { best = candidate; distance = diff; } }
  return best;
}

/** A pointer handle is exposed only for selected, top-level tables in edit mode. */
export const DemoTableDrag = Extension.create({
  name: 'demoTableDrag',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({ props: { decorations(state) {
      if (!editor.isEditable || !isInTable(state)) return null;
      const cell = selectionCell(state), table = cell.node(-1), start = cell.start(-1), tablePos = start - 1;
      if (state.doc.resolve(tablePos).depth !== 0) return null;
      const map = TableMap.get(table); if (map.problems?.length || !map.map.length) return null;
      const offset = map.map[0], first = table.nodeAt(offset); if (!first) return null;
      let dispose = () => {};
      const widget = Decoration.widget(start + offset + first.nodeSize - 1, () => {
        const handle = document.createElement('button'); handle.type = 'button'; handle.contentEditable = 'false';
        handle.className = 'demo-table-drag'; handle.textContent = '✥';
        handle.setAttribute('aria-label', 'جابه‌جایی جدول در جریان متن');
        handle.title = 'جدول را بکشید؛ کلیدهای بالا و پایین نیز آن را یک بلوک جابه‌جا می‌کنند';
        let drag: { pointer: number; x: number; y: number; lastX: number; lastY: number; doc: PMNode; selection: Selection; target: Drop | null; active: boolean } | null = null;
        let marker: HTMLElement | null = null;
        const removeMarker = () => { marker?.remove(); marker = null; handle.classList.remove('is-dragging'); };
        const reset = () => { drag = null; removeMarker(); window.removeEventListener('scroll', onScroll, true); };
        const draw = (target: Drop | null) => {
          const visible = editor.view.dom.closest('[data-insertion-marker]')?.getAttribute('data-insertion-marker') !== 'off';
          if (!target || !visible) { marker?.remove(); marker = null; return; }
          if (!marker) { marker = document.createElement('div'); marker.className = 'demo-table-drop-indicator'; marker.setAttribute('aria-hidden', 'true'); document.body.appendChild(marker); }
          Object.assign(marker.style, { left: `${target.left}px`, top: `${target.y}px`, width: `${target.width}px` });
        };
        const onScroll = () => { if (!drag?.active || editor.isDestroyed) return; drag.target = drag.selection.eq(editor.view.state.selection) ? findDrop(editor.view, drag.doc, tablePos, drag.lastX, drag.lastY) : null; draw(drag.target); };
        const move = (event: PointerEvent) => {
          if (!drag || drag.pointer !== event.pointerId) return;
          drag.lastX = event.clientX; drag.lastY = event.clientY;
          if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
          drag.active = true; handle.classList.add('is-dragging');
          drag.target = drag.selection.eq(editor.view.state.selection) ? findDrop(editor.view, drag.doc, tablePos, event.clientX, event.clientY) : null; draw(drag.target);
        };
        handle.addEventListener('pointerdown', event => {
          if (event.button !== 0 || drag || !editor.isEditable || editor.isDestroyed) return;
          event.preventDefault(); event.stopPropagation(); handle.focus();
          drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, doc: editor.view.state.doc, selection: editor.view.state.selection, target: null, active: false };
          window.addEventListener('scroll', onScroll, true); handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', event => {
          if (!drag || drag.pointer !== event.pointerId) return;
          move(event); const current = drag; reset();
          if (current.active && current.target && !editor.isDestroyed && current.selection.eq(editor.view.state.selection)) { moveDemoTableToBoundary(editor.view, current.target.boundary, current.doc); editor.view.focus(); }
        });
        handle.addEventListener('pointercancel', reset); handle.addEventListener('lostpointercapture', reset);
        handle.addEventListener('keydown', event => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !drag) { event.preventDefault(); event.stopPropagation(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo(); return; }
          if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); reset(); return; }
          if (!['ArrowUp', 'ArrowDown'].includes(event.key) || drag) return;
          event.preventDefault(); event.stopPropagation(); moveDemoTable(editor.view, event.key === 'ArrowUp' ? -1 : 1); editor.view.focus();
        });
        dispose = reset; return handle;
      }, { key: `demo-table-drag-${tablePos}`, side: -1, stopEvent: event => event.target instanceof Element && !!event.target.closest('.demo-table-drag'), ignoreSelection: true, destroy: () => dispose() });
      return DecorationSet.create(state.doc, [widget]);
    } } })];
  },
});
