import { Node, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

export const validBookmarkId = (value: unknown): value is string => typeof value === 'string' && /^bm_[a-f0-9]{32}$/.test(value);
export function newDemoBookmarkId(): string | null {
  try { const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16)); const id = `bm_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`; return validBookmarkId(id) ? id : null; } catch { return null; }
}
export function hasDemoBookmarkId(doc: PMNode, id: string): boolean {
  let found = false; doc.descendants(node => { if (node.type.name === 'demoBookmark' && node.attrs.bookmarkId === id) found = true; }); return found;
}
export function validDemoBookmarkName(name: unknown): name is string {
  return typeof name === 'string' && name === name.trim() && name.length > 0 && name.length <= 40 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name);
}
export const DemoBookmark = Node.create({
  name: 'demoBookmark', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { name: { default: '', parseHTML: element => element.getAttribute('data-demo-bookmark') || '' }, bookmarkId: { default: null, parseHTML: () => null, renderHTML: () => ({}) } }; },
  parseHTML() { return [{ tag: 'span[data-demo-bookmark]', getAttrs: element => validDemoBookmarkName((element as HTMLElement).getAttribute('data-demo-bookmark')) ? {} : false }]; },
  renderHTML({ node }) {
    const name = validDemoBookmarkName(node.attrs.name) ? node.attrs.name : 'نامعتبر';
    return ['span', { 'data-demo-bookmark': name, class: 'demo-bookmark', contenteditable: 'false', title: `نشانه: ${name}`, 'aria-label': `نشانه: ${name}` }, '⚑'];
  },
  renderText() { return ''; },
});
export function demoBookmarks(doc: PMNode): { name: string; pos: number }[] {
  const bookmarks: { name: string; pos: number }[] = [];
  doc.descendants((node, pos) => { if (node.type.name === 'demoBookmark' && validDemoBookmarkName(node.attrs.name)) bookmarks.push({ name: node.attrs.name, pos }); });
  return bookmarks;
}
export function canInsertDemoBookmark(state: EditorState): boolean {
  const selection = state.selection;
  return selection instanceof TextSelection && selection.empty && selection.$from.parent.isTextblock && !selection.$from.marks().some(mark => ['demoInlineReference', 'demoBookmarkLink'].includes(mark.type.name));
}
export function insertDemoBookmark(editor: Editor, name: string): boolean {
  name = name.trim();
  if (editor.isDestroyed || !editor.isEditable || !validDemoBookmarkName(name) || !canInsertDemoBookmark(editor.state) || demoBookmarks(editor.state.doc).some(entry => entry.name === name)) return false;
  const id = newDemoBookmarkId(); if (id && hasDemoBookmarkId(editor.state.doc, id)) return false;
  const type = editor.state.schema.nodes.demoBookmark;
  if (!type || !editor.state.selection.$from.parent.canReplaceWith(editor.state.selection.$from.index(), editor.state.selection.$from.index(), type)) return false;
  editor.view.dispatch(closeHistory(editor.state.tr));
  const result = editor.chain().focus().insertContent({ type: 'demoBookmark', attrs: { name, bookmarkId: id } }).run();
  if (result) editor.view.dispatch(closeHistory(editor.state.tr));
  return result;
}
export function removeDemoBookmark(editor: Editor, pos: number, name: string): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'demoBookmark' || node.attrs.name !== name) return false;
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
  editor.view.dispatch(closeHistory(editor.state.tr));
  return true;
}
export function goToDemoBookmark(editor: Editor, pos: number, name: string): boolean {
  if (editor.isDestroyed) return false;
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'demoBookmark' || node.attrs.name !== name) return false;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)).scrollIntoView());
  editor.view.focus(); return true;
}

/** Names are based on document order, including markers in nested content. */
export function demoWordBookmarkNames(doc: PMNode): Map<number, string> {
  const names = new Map<number, string>();
  doc.descendants((node, pos) => {
    if (node.type.name === 'demoBookmark' && validDemoBookmarkName(node.attrs.name)) names.set(pos, `LetterMark_${names.size + 1}`);
  });
  return names;
}
