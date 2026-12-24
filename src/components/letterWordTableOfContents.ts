import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';

/** A placeholder, not a page-layout preview or generated text in the editor. */
export const DemoWordTableOfContents = Node.create({
  name: 'demoWordTableOfContents', group: 'block', atom: true, selectable: true,
  parseHTML() { return [{ tag: 'div[data-demo-word-toc="true"]' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-demo-word-toc': 'true', class: 'demo-word-toc', contenteditable: 'false', role: 'note', 'aria-label': 'جای فهرست پویای Word' }), 'فهرست پویای Word · برای نمایش عنوان‌ها و شماره صفحه در Word به‌روزرسانی شود'];
  },
});
/** Insert only into an empty main-body paragraph, without replacing other content. */
export function canInsertDemoWordToc(state: EditorState): boolean {
  const selection = state.selection;
  return selection instanceof TextSelection && selection.empty && selection.$from.depth === 1 && selection.$from.parent.type.name === 'paragraph' && selection.$from.parent.content.size === 0;
}
export function insertDemoWordToc(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable || !canInsertDemoWordToc(editor.state)) return false;
  const state = editor.state, marker = state.schema.nodes.demoWordTableOfContents, paragraph = state.schema.nodes.paragraph;
  if (!marker || !paragraph) return false;
  const from = state.selection.$from.before(), to = state.selection.$from.after();
  const content = Fragment.fromArray([marker.create(), paragraph.create()]);
  editor.view.dispatch(closeHistory(state.tr));
  const tr = editor.state.tr.replaceWith(from, to, content);
  tr.setSelection(TextSelection.create(tr.doc, from + 2)).scrollIntoView();
  editor.view.dispatch(tr); editor.view.dispatch(closeHistory(editor.state.tr)); editor.view.focus();
  return true;
}
