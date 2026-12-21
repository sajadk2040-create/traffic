import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { TableMap, cellAround, isInTable, selectionCell } from '@tiptap/pm/tables';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TableView } from '@tiptap/extension-table';

/** Reset old widths before the standard view applies restored or partially unset widths. */
export class DemoTableView extends TableView {
  update(node: PMNode): boolean {
    if (!node.sameMarkup(this.node)) return false;
    for (const col of Array.from(this.colgroup.children) as HTMLElement[]) { col.style.removeProperty('width'); col.style.removeProperty('min-width'); }
    return super.update(node);
  }
}

const MIN_WIDTH = 80, MAX_WIDTH = 1000, MAX_HANDLES = 500;
const clamp = (value: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value)));

/** Apply widths to every occurrence, including spanned cells; one transaction per gesture. */
export function setDemoTableColumnWidths(view: EditorView, tableStart: number, expected: PMNode, widths: number[]): boolean {
  const table = view.state.doc.nodeAt(tableStart - 1);
  if (!table || table !== expected || table.type.spec.tableRole !== 'table') return false;
  const map = TableMap.get(table);
  if (map.problems?.length || widths.length !== map.width || widths.some(n => !Number.isInteger(n) || n < MIN_WIDTH || n > MAX_WIDTH)) return false;
  const tr = closeHistory(view.state.tr), seen = new Set<number>();
  for (const offset of map.map) {
    if (seen.has(offset)) continue;
    seen.add(offset);
    const cell = table.nodeAt(offset); if (!cell) return false;
    const rect = map.findCell(offset), values = widths.slice(rect.left, rect.right);
    if (values.length !== cell.attrs.colspan) return false;
    if (!Array.isArray(cell.attrs.colwidth) || values.some((n, i) => cell.attrs.colwidth[i] !== n)) tr.setNodeMarkup(tableStart + offset, undefined, { ...cell.attrs, colwidth: values });
  }
  if (!tr.docChanged) return false;
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}

/** Visual handles operate on the selected table only; widths are not free canvas positions. */
export const DemoTableColumnResize = Extension.create({
  name: 'demoTableColumnResize',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({ props: { decorations(state) {
      if (!editor.isEditable || !isInTable(state)) return null;
      const $cell = selectionCell(state), table = $cell.node(-1), start = $cell.start(-1), map = TableMap.get(table);
      if (map.problems?.length || map.width > 100 || map.height > 100) return null;
      const positions = [...new Set(map.map)]; if (positions.length > MAX_HANDLES) return null;
      const widgets = positions.map(offset => {
        const cell = table.nodeAt(offset)!; const col = map.findCell(offset).right - 1;
        return Decoration.widget(start + offset + cell.nodeSize - 1, () => {
          const handle = document.createElement('span');
          handle.className = 'demo-table-column-resize'; handle.contentEditable = 'false'; handle.tabIndex = 0;
          handle.setAttribute('role', 'slider'); handle.setAttribute('aria-label', `تغییر عرض ستون ${new Intl.NumberFormat('fa-IR').format(col + 1)} جدول`);
          handle.setAttribute('aria-valuemin', String(MIN_WIDTH)); handle.setAttribute('aria-valuemax', String(MAX_WIDTH));
          handle.setAttribute('aria-orientation', 'horizontal'); handle.title = 'برای تغییر عرض ستون بکشید یا کلیدهای جهت را بزنید';
          let drag: { pointer: number; startX: number; widths: number[]; width: number; cols: HTMLElement[]; tableEl: HTMLTableElement; oldColStyles: (string | null)[]; oldTableStyle: string | null; doc: PMNode } | null = null;
          const snapshot = () => {
            const view = editor.view, current = view.state.doc.nodeAt(start - 1);
            if (!current || current.type.spec.tableRole !== 'table' || !handle.isConnected) return null;
            const domCell = handle.closest('td,th'), tableEl = domCell?.closest('table');
            if (!tableEl || !view.dom.contains(tableEl)) return null;
            const cols = Array.from(tableEl.querySelectorAll<HTMLElement>(':scope > colgroup > col'));
            const currentMap = TableMap.get(current);
            if (cols.length !== currentMap.width || col >= cols.length || currentMap.problems?.length) return null;
            const widths = cols.map(element => clamp(element.getBoundingClientRect().width));
            return { widths, cols, tableEl, doc: current };
          };
          const label = (width: number) => { handle.setAttribute('aria-valuenow', String(width)); handle.setAttribute('aria-valuetext', `${new Intl.NumberFormat('fa-IR').format(width)} پیکسل`); };
          const restore = () => {
            if (!drag) return;
            drag.cols.forEach((element, i) => { const style = drag!.oldColStyles[i]; if (style === null) element.removeAttribute('style'); else element.setAttribute('style', style); });
            if (drag.oldTableStyle === null) drag.tableEl.removeAttribute('style'); else drag.tableEl.setAttribute('style', drag.oldTableStyle);
          };
          const finish = (commit: boolean) => {
            if (!drag) return;
            const active = drag; restore(); drag = null; handle.classList.remove('is-dragging');
            if (commit) { active.widths[col] = active.width; setDemoTableColumnWidths(editor.view, start, active.doc, active.widths); }
          };
          handle.addEventListener('pointerdown', event => {
            if (event.button !== 0 || drag) return;
            const data = snapshot(); if (!data) return;
            event.preventDefault(); event.stopPropagation(); handle.focus();
            drag = { pointer: event.pointerId, startX: event.clientX, widths: data.widths, width: data.widths[col], cols: data.cols, tableEl: data.tableEl, oldColStyles: data.cols.map(el => el.getAttribute('style')), oldTableStyle: data.tableEl.getAttribute('style'), doc: data.doc };
            label(drag.width); handle.classList.add('is-dragging'); handle.setPointerCapture(event.pointerId);
          });
          handle.addEventListener('pointermove', event => {
            if (!drag || event.pointerId !== drag.pointer) return;
            drag.width = clamp(drag.widths[col] + drag.startX - event.clientX); label(drag.width);
            drag.cols.forEach((element, i) => { element.style.width = `${i === col ? drag!.width : drag!.widths[i]}px`; element.style.minWidth = ''; });
            drag.tableEl.style.width = `${drag.widths.reduce((sum, n, i) => sum + (i === col ? drag!.width : n), 0)}px`;
            drag.tableEl.style.minWidth = '';
          });
          handle.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) finish(true); });
          handle.addEventListener('pointercancel', () => finish(false)); handle.addEventListener('lostpointercapture', () => finish(false));
          handle.addEventListener('keydown', event => {
            if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); finish(false); return; }
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || drag) return;
            event.preventDefault(); event.stopPropagation(); const data = snapshot(); if (!data) return;
            data.widths[col] = event.key === 'Home' ? MIN_WIDTH : event.key === 'End' ? MAX_WIDTH : clamp(data.widths[col] + (event.key === 'ArrowLeft' ? 1 : -1) * (event.shiftKey ? 10 : 1));
            label(data.widths[col]); setDemoTableColumnWidths(editor.view, start, data.doc, data.widths);
          });
          handle.addEventListener('focus', () => { const data = snapshot(); if (data) label(data.widths[col]); });
          return handle;
        }, { key: `demo-table-resize-${start}-${offset}`, side: -1, stopEvent: event => event.target instanceof Element && !!event.target.closest('.demo-table-column-resize'), ignoreSelection: true });
      });
      return DecorationSet.create(state.doc, widgets);
    } } })];
  },
});
