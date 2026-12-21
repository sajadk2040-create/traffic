import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';

/** A semantic manual page break; the sheet preview remains deliberately schematic. */
export const DemoPageBreak = Node.create({
  name: 'demoPageBreak', group: 'block', atom: true, selectable: true,
  parseHTML() { return [{ tag: 'div[data-demo-page-break="true"]' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-demo-page-break': 'true', class: 'demo-page-break', role: 'separator', 'aria-label': 'شکست صفحه دستی', contenteditable: 'false' }), 'شکست صفحه دستی · نمای برگه صفحه‌بندی واقعی ندارد'];
  },
});

/** Only an unselected top-level text cursor, never a table/list or a linked number. */
export function canInsertDemoPageBreak(state: EditorState): boolean {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  return $from.depth === 1 && ['paragraph', 'heading'].includes($from.parent.type.name) && !$from.marks().some(mark => ['demoInlineReference', 'demoBookmarkLink'].includes(mark.type.name));
}
export function insertDemoPageBreak(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable || !canInsertDemoPageBreak(editor.state) || !editor.can().insertContent({ type: 'demoPageBreak' })) return false;
  editor.view.dispatch(closeHistory(editor.state.tr));
  const result = editor.chain().focus().insertContent({ type: 'demoPageBreak' }).run();
  if (result) editor.view.dispatch(closeHistory(editor.state.tr));
  return result;
}
