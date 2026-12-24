import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state';
import { CellSelection, isInTable, selectionCell } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

type Direction = -1 | 1;
/** Move only within the table's existing parent; never flatten or cross containers. */
function tableMovePlan(state: EditorState, direction: Direction) {
  if ((direction !== -1 && direction !== 1) || !isInTable(state)) return null;
  const selection = state.selection;
  if (!(selection instanceof CellSelection || selection instanceof TextSelection || selection instanceof NodeSelection)) return null;
  try {
    const cell = selectionCell(state), table = cell.node(-1), pos = cell.before(-1);
    if (table.type.spec.tableRole !== 'table' || selection.from < pos || selection.to > pos + table.nodeSize) return null;
    const $table = state.doc.resolve(pos), index = $table.index(), parent = $table.parent;
    const adjacent = parent.maybeChild(index + direction);
    if (!adjacent) return null;
    // Keep the editable trailing paragraph after a final table. Crossing it
    // would cause Tiptap to append another blank on every move.
    if (direction === 1 && parent === state.doc && index + 1 === parent.childCount - 1 && adjacent.type.name === 'paragraph' && adjacent.content.size === 0) return null;
    const from = direction < 0 ? pos - adjacent.nodeSize : pos;
    const to = direction < 0 ? pos + table.nodeSize : pos + table.nodeSize + adjacent.nodeSize;
    const first = direction < 0 ? index - 1 : index;
    const content = Fragment.fromArray(direction < 0 ? [table, adjacent] : [adjacent, table]);
    if (!parent.canReplace(first, first + 2, content)) return null;
    return { selection, from, to, content, delta: direction < 0 ? -adjacent.nodeSize : adjacent.nodeSize };
  } catch { return null; }
}
export function canMoveDemoTable(state: EditorState, direction: Direction): boolean {
  return !!tableMovePlan(state, direction);
}
/** A single undoable transaction; selections inside the table move with it. */
export function moveDemoTable(view: EditorView, direction: Direction): boolean {
  if (!view.editable) return false;
  const plan = tableMovePlan(view.state, direction); if (!plan) return false;
  const { selection, from, to, content, delta } = plan;
  const tr = closeHistory(view.state.tr).replaceWith(from, to, content);
  try {
    if (selection instanceof CellSelection) tr.setSelection(CellSelection.create(tr.doc, selection.$anchorCell.pos + delta, selection.$headCell.pos + delta));
    else if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, selection.from + delta));
    else if (selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, selection.anchor + delta, selection.head + delta));
    else return false;
  } catch { return false; }
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}

/** Reorder a top-level table to an original document boundary in one history event. */
export function moveDemoTableToBoundary(view: EditorView, boundary: number, expectedDoc = view.state.doc): boolean {
  const state = view.state;
  if (!view.editable || state.doc !== expectedDoc || !Number.isInteger(boundary) || boundary < 0 || boundary > state.doc.childCount || !isInTable(state)) return false;
  const selection = state.selection;
  if (!(selection instanceof CellSelection || selection instanceof TextSelection || selection instanceof NodeSelection)) return false;
  try {
    const cell = selectionCell(state), table = cell.node(-1), pos = cell.before(-1), $table = state.doc.resolve(pos);
    if ($table.depth !== 0 || table.type.spec.tableRole !== 'table' || selection.from < pos || selection.to > pos + table.nodeSize) return false;
    const index = $table.index(), last = state.doc.lastChild;
    if (boundary === index || boundary === index + 1) return false;
    if (boundary === state.doc.childCount && last?.type.name === 'paragraph' && last.content.size === 0) return false;
    const insertIndex = boundary > index ? boundary - 1 : boundary;
    const tr = closeHistory(state.tr).delete(pos, pos + table.nodeSize);
    if (!tr.doc.canReplaceWith(insertIndex, insertIndex, table.type, table.marks)) return false;
    let insertPos = 0;
    for (let i = 0; i < insertIndex; i++) insertPos += tr.doc.child(i).nodeSize;
    tr.insert(insertPos, table);
    const delta = insertPos - pos;
    if (selection instanceof CellSelection) tr.setSelection(CellSelection.create(tr.doc, selection.$anchorCell.pos + delta, selection.$headCell.pos + delta));
    else if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, selection.from + delta));
    else tr.setSelection(TextSelection.create(tr.doc, selection.anchor + delta, selection.head + delta));
    view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
  } catch { return false; }
}
