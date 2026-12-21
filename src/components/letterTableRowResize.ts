import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin } from '@tiptap/pm/state';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

const MIN = 24, MAX = 1000;
const valid = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= MIN && value <= MAX;
const clamp = (value: number) => Math.round(Math.max(MIN, Math.min(MAX, value)));

/** Row height is a minimum: the browser and Word may grow it to fit content. */
export const DemoTableRowResize = Extension.create({
  name: 'demoTableRowResize',
  addGlobalAttributes() { return [{ types: ['tableRow'], attributes: {
    demoRowHeight: {
      default: null,
      parseHTML: element => { const value = element.getAttribute('data-demo-row-height'); const number = value === null ? null : Number(value); return valid(number) ? number : null; },
      renderHTML: attrs => valid(attrs.demoRowHeight) ? { 'data-demo-row-height': String(attrs.demoRowHeight), style: `height: ${attrs.demoRowHeight}px` } : {},
    },
  } }]; },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({ props: { decorations(state) {
      if (!editor.isEditable || !isInTable(state)) return null;
      const selected = selectionCell(state), table = selected.node(-1), start = selected.start(-1), map = TableMap.get(table);
      if (map.problems?.length || map.width > 100 || map.height > 100) return null;
      const widgets: Decoration[] = [];
      table.forEach((row, rowOffset, rowIndex) => {
        // Only expose a boundary with an unspanned cell in this row. A spanning
        // cell's bottom edge is not the boundary of its originating row.
        let cellOffset: number | null = null;
        row.forEach((cell, offset) => { if (cellOffset === null && cell.attrs.rowspan === 1) cellOffset = rowOffset + 1 + offset; });
        if (cellOffset === null) return;
        const offset: number = cellOffset, cell = table.nodeAt(offset); if (!cell) return;
        let dispose = () => {};
        widgets.push(Decoration.widget(start + offset + cell.nodeSize - 1, () => {
          const handle = document.createElement('span');
          handle.className = 'demo-table-row-resize'; handle.contentEditable = 'false'; handle.tabIndex = 0;
          handle.setAttribute('role', 'slider'); handle.setAttribute('aria-label', `تغییر ارتفاع ردیف ${new Intl.NumberFormat('fa-IR').format(rowIndex + 1)} جدول`);
          handle.setAttribute('aria-valuemin', String(MIN)); handle.setAttribute('aria-valuemax', String(MAX)); handle.setAttribute('aria-orientation', 'vertical');
          handle.title = 'برای تغییر حداقل ارتفاع ردیف بکشید یا کلیدهای جهت را بزنید';
          let drag: { pointer: number; y: number; initial: number; height: number; preview: HTMLStyleElement; table: PMNode } | null = null;
          const snapshot = () => {
            const current = editor.view.state.doc.nodeAt(start - 1), element = handle.closest('tr');
            if (!current || current.type.spec.tableRole !== 'table' || !element || !editor.view.dom.contains(element) || !handle.isConnected || !current.maybeChild(rowIndex)) return null;
            return { table: current, element, height: clamp(element.getBoundingClientRect().height) };
          };
          const label = (height: number) => { handle.setAttribute('aria-valuenow', String(height)); handle.setAttribute('aria-valuetext', `${new Intl.NumberFormat('fa-IR').format(height)} پیکسل`); };
          const commit = (expected: PMNode, height: number) => {
            const view = editor.view, current = view.state.doc.nodeAt(start - 1), node = current?.maybeChild(rowIndex);
            if (current !== expected || !node || node.attrs.demoRowHeight === height) return;
            const tr = closeHistory(view.state.tr).setNodeMarkup(start + rowOffset, undefined, { ...node.attrs, demoRowHeight: height });
            view.dispatch(tr); view.dispatch(closeHistory(view.state.tr));
          };
          const finish = (save: boolean) => {
            if (!drag) return;
            const active = drag; drag = null; handle.classList.remove('is-dragging');
            active.preview.remove();
            if (save && active.height !== active.initial) commit(active.table, active.height);
          };
          dispose = () => finish(false);
          handle.addEventListener('pointerdown', event => {
            if (event.button !== 0 || drag) return;
            const data = snapshot(); if (!data) return;
            event.preventDefault(); event.stopPropagation(); handle.focus();
            const preview = document.createElement('style'); document.head.appendChild(preview);
            drag = { pointer: event.pointerId, y: event.clientY, initial: data.height, height: data.height, preview, table: data.table };
            label(data.height); handle.classList.add('is-dragging'); handle.setPointerCapture(event.pointerId);
          });
          handle.addEventListener('pointermove', event => { if (!drag || event.pointerId !== drag.pointer) return; drag.height = clamp(drag.initial + event.clientY - drag.y); drag.preview.textContent = `.letter-rich-content tr:has(> td > .demo-table-row-resize.is-dragging, > th > .demo-table-row-resize.is-dragging) { height: ${drag.height}px !important; }`; label(drag.height); });
          handle.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) finish(true); });
          handle.addEventListener('pointercancel', () => finish(false)); handle.addEventListener('lostpointercapture', () => finish(false));
          handle.addEventListener('keydown', event => {
            if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); finish(false); return; }
            if (drag || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation(); const data = snapshot(); if (!data) return;
            const height = event.key === 'Home' ? MIN : event.key === 'End' ? MAX : clamp(data.height + (event.key === 'ArrowDown' ? 1 : -1) * (event.shiftKey ? 10 : 1));
            label(height); commit(data.table, height);
          });
          handle.addEventListener('focus', () => { const data = snapshot(); if (data) label(data.height); });
          return handle;
        }, { key: `demo-table-row-resize-${start}-${rowOffset}`, side: -1, stopEvent: event => event.target instanceof Element && !!event.target.closest('.demo-table-row-resize'), ignoreSelection: true, destroy: () => dispose() }));
      });
      return DecorationSet.create(state.doc, widgets);
    } } })];
  },
});
