import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';

/** Avoid replacing selections, splitting inline references, or inserting into lists. */
export function canInsertDemoHorizontalRule(state: EditorState): boolean {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  if (!['paragraph', 'heading'].includes($from.parent.type.name)) return false;
  if ($from.marks().some(mark => ['demoInlineReference', 'demoBookmarkLink'].includes(mark.type.name))) return false;
  if ($from.depth === 1) return true;
  return $from.depth === 4 && ['tableCell', 'tableHeader'].includes($from.node(3).type.name) && $from.node(2).type.name === 'tableRow' && $from.node(1).type.name === 'table';
}
/** Insert as a single undo event without touching a selected text range. */
export function insertDemoHorizontalRule(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable || !canInsertDemoHorizontalRule(editor.state) || !editor.can().setHorizontalRule()) return false;
  editor.view.dispatch(closeHistory(editor.state.tr));
  const result = editor.chain().focus().setHorizontalRule().run();
  if (result) editor.view.dispatch(closeHistory(editor.state.tr));
  return result;
}
