import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { CellSelection, isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

/** Physical edges in top, right, bottom, left order; null means default. */
export function validDemoCellEdges(value: unknown): value is string { return typeof value === 'string' && /^[01]{4}$/.test(value); }
export type DemoEdgePreset = 'all' | 'none' | 'outer' | 'inner' | 'top' | 'right' | 'bottom' | 'left' | 'default';
type EdgePlan = { cells: { pos: number; outer: boolean[] }[] };
function edgePlan(state: EditorState): EdgePlan | null {
  if (!isInTable(state) || !(state.selection instanceof CellSelection || state.selection instanceof TextSelection)) return null;
  try {
    const cell = selectionCell(state), table = cell.node(-1), start = cell.start(-1), map = TableMap.get(table);
    if (map.problems?.length || map.width > 100 || map.height > 100) return null;
    let invalid = false;
    table.descendants(node => { if (['cell', 'header_cell'].includes(node.type.spec.tableRole || '') && (node.attrs.colspan !== 1 || node.attrs.rowspan !== 1)) invalid = true; });
    if (invalid) return null;
    const positions: number[] = [];
    let rect;
    if (state.selection instanceof CellSelection) {
      const { $anchorCell, $headCell } = state.selection;
      if ($anchorCell.start(-1) !== start || $headCell.start(-1) !== start) return null;
      rect = map.rectBetween($anchorCell.pos - start, $headCell.pos - start);
      state.selection.forEachCell((_node, pos) => positions.push(pos));
    } else {
      const node = cell.nodeAfter;
      if (!node || state.selection.from <= cell.pos || state.selection.to >= cell.pos + node.nodeSize) return null;
      rect = map.findCell(cell.pos - start); positions.push(cell.pos);
    }
    const cells = positions.map(pos => {
      const item = map.findCell(pos - start);
      // The editor and exported Word table are RTL: TableMap column zero is
      // the physical rightmost column, even though the API calls it left.
      return { pos, outer: [item.top === rect.top, item.left === rect.left, item.bottom === rect.bottom, item.right === rect.right] };
    });
    return cells.length ? { cells } : null;
  } catch { return null; }
}
export function canApplyDemoEdgePreset(state: EditorState): boolean { return !!edgePlan(state); }
export function applyDemoEdgePreset(view: EditorView, preset: DemoEdgePreset): boolean {
  if (!view.editable || !['all', 'none', 'outer', 'inner', 'top', 'right', 'bottom', 'left', 'default'].includes(preset)) return false;
  const state = view.state, plan = edgePlan(state); if (!plan) return false;
  const tr = closeHistory(state.tr); let changed = false;
  for (const { pos, outer } of plan.cells) {
    const node = tr.doc.nodeAt(pos); if (!node) return false;
    const sides: Record<string, number> = { top: 0, right: 1, bottom: 2, left: 3 };
    const bits = preset === 'default' ? null : outer.map((isOuter, index) => preset === 'all' || (preset === 'outer' && isOuter) || (preset === 'inner' && !isOuter) || (sides[preset] === index && isOuter) ? '1' : '0').join('');
    if (node.attrs.demoCellEdges !== bits) { tr.setNodeMarkup(pos, undefined, { ...node.attrs, demoCellEdges: bits }); changed = true; }
  }
  if (!changed) return false;
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
