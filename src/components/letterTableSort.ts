import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { normalizeDemoSearch } from './letterEditorSearch';

type Direction = 'ascending' | 'descending';
type Plan = { table: PMNode; pos: number; column: number; header: number; selectedRow: number; rowPos: number; rows: PMNode[] };
export type DemoTableSortInfo = { ok: true; column: number; header: boolean } | { ok: false; reason: string };
const unsupported = 'مرتب‌سازی فقط برای جدول ساده با خانه‌های متنی، بدون ادغام، تصویر یا ارجاع درون‌متنی و با عنوان کامل یا بدون عنوان فعال است.';
function planSort(state: EditorState): Plan | string {
  if (!isInTable(state)) return 'ابتدا مکان‌نما را در خانه‌ای از ستون موردنظر قرار دهید.';
  if (!(state.selection instanceof TextSelection) || !state.selection.empty) return 'برای مرتب‌سازی، انتخاب گسترده را بردارید و مکان‌نما را در یک خانه بگذارید.';
  try {
    const cell = selectionCell(state), table = cell.node(-1), pos = cell.before(-1), start = pos + 1;
    const map = TableMap.get(table);
    if (map.problems?.length || map.width < 1 || map.width > 100 || map.height > 100 || map.height < 2) return unsupported;
    const column = map.findCell(cell.pos - start).left;
    const rows: PMNode[] = []; let invalid = false;
    table.forEach((row, _offset, rowIndex) => {
      if (row.type.spec.tableRole !== 'row' || row.childCount !== map.width) invalid = true;
      row.forEach(node => {
        if (node.attrs.colspan !== 1 || node.attrs.rowspan !== 1 || !['cell', 'header_cell'].includes(node.type.spec.tableRole || '')) invalid = true;
        if (rowIndex > 0 && node.type.spec.tableRole === 'header_cell') invalid = true;
        node.descendants(child => {
          if (child.marks.some(mark => mark.type.name === 'demoInlineReference')) invalid = true;
          if (!child.isText && child.type.name !== 'paragraph' && child.type.name !== 'heading' && child.type.name !== 'hardBreak') invalid = true;
        });
      });
      rows.push(row);
    });
    const first = rows[0]; let headerCount = 0;
    first.forEach(node => { if (node.type.spec.tableRole === 'header_cell') headerCount++; });
    if (headerCount && headerCount !== map.width) invalid = true;
    const header = headerCount === map.width ? 1 : 0;
    if (invalid) return unsupported;
    if (rows.length - header < 2) return 'برای مرتب‌سازی دست‌کم دو ردیف داده لازم است.';
    const selectedRow = cell.index(-1);
    if (selectedRow < 0 || selectedRow >= rows.length) return unsupported;
    let rowPos = start; for (let i = 0; i < selectedRow; i++) rowPos += rows[i].nodeSize;
    if (state.selection.from <= rowPos || state.selection.from >= rowPos + rows[selectedRow].nodeSize) return unsupported;
    return { table, pos, column, header, selectedRow, rowPos, rows };
  } catch { return unsupported; }
}
export function demoTableSortInfo(state: EditorState): DemoTableSortInfo {
  const plan = planSort(state);
  return typeof plan === 'string' ? { ok: false, reason: plan } : { ok: true, column: plan.column + 1, header: !!plan.header };
}
/** Stable, locale-aware ordering; empty cells always remain after nonempty cells. */
export function sortDemoTable(view: EditorView, direction: Direction): boolean {
  if (!view.editable || !['ascending', 'descending'].includes(direction)) return false;
  const state = view.state, plan = planSort(state); if (typeof plan === 'string') return false;
  const { table, pos, column, header, rows, selectedRow, rowPos } = plan;
  const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
  const entries = rows.slice(header).map((row, offset) => ({ row, index: offset + header, value: normalizeDemoSearch(row.child(column).textBetween(0, row.child(column).content.size, ' ', ' ').trim()) }));
  entries.sort((a, b) => {
    if (!a.value || !b.value) return a.value ? -1 : b.value ? 1 : a.index - b.index;
    const result = collator.compare(a.value, b.value) * (direction === 'ascending' ? 1 : -1);
    return result || a.index - b.index;
  });
  const reordered = [...rows.slice(0, header), ...entries.map(entry => entry.row)];
  if (reordered.every((row, index) => row === rows[index])) return false;
  const selectedIndex = selectedRow < header ? selectedRow : header + entries.findIndex(entry => entry.index === selectedRow);
  let newRowPos = pos + 1; for (let i = 0; i < selectedIndex; i++) newRowPos += reordered[i].nodeSize;
  const tr = closeHistory(state.tr).replaceWith(pos + 1, pos + 1 + table.content.size, Fragment.fromArray(reordered));
  try { tr.setSelection(TextSelection.create(tr.doc, state.selection.from + newRowPos - rowPos)); } catch { return false; }
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
