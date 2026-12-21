import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { JSONContent } from '@tiptap/core';

/** Restrict insertion to one ordinary top-level textblock and never split a linked reference or atom. */
export function canInsertDemoWord(state: EditorState): boolean {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || selection.$from.depth !== 1 || !selection.$from.sameParent(selection.$to) || !['paragraph', 'heading'].includes(selection.$from.parent.type.name)) return false;
  const blocked = (name: string) => name === 'demoInlineReference' || name === 'demoBookmarkLink';
  if (selection.$from.marks().some(mark => blocked(mark.type.name)) || selection.$to.marks().some(mark => blocked(mark.type.name))) return false;
  let valid = true;
  state.doc.nodesBetween(selection.from, selection.to, node => { if ((node.isInline && !node.isText) || node.marks.some(mark => blocked(mark.type.name))) valid = false; });
  return valid;
}
export function containsDemoWordImportReferences(doc: PMNode): boolean {
  let found = false;
  doc.descendants(node => { if (node.marks.some(mark => mark.type.name === 'demoInlineReference')) found = true; });
  return found;
}
/** One history event, with an unchanged-document guard for the confirmation step. */
export function applyDemoWordImport(view: EditorView, content: JSONContent[], mode: 'insert' | 'replace', expectedDoc: PMNode): boolean {
  if (!view.editable || view.state.doc !== expectedDoc || !content.length || (mode === 'insert' && !canInsertDemoWord(view.state)) || (mode === 'replace' && containsDemoWordImportReferences(view.state.doc))) return false;
  try {
    const nodes = content.map(item => view.state.schema.nodeFromJSON(item));
    const replacement = view.state.schema.topNodeType.createChecked(null, Fragment.fromArray(nodes)); replacement.check();
    let tr = closeHistory(view.state.tr);
    tr = mode === 'replace' ? tr.replaceWith(0, tr.doc.content.size, replacement.content) : tr.replaceSelection(new Slice(replacement.content, 0, 0));
    if (!tr.docChanged) return false;
    tr.doc.check(); view.dispatch(tr.scrollIntoView()); view.dispatch(closeHistory(view.state.tr)); return true;
  } catch { return false; }
}
