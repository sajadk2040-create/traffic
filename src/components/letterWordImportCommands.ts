import { demoBookmarks, newDemoBookmarkId, validDemoBookmarkName } from './letterBookmark';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { JSONContent } from '@tiptap/core';
import { DEMO_IMAGE_MAX_COUNT } from '../sim/letterImageDemo';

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
export function demoWordImportImageCounts(doc: PMNode, content: JSONContent[]): { current: number; incoming: number } {
  let current = 0, incoming = 0, visited = 0;
  doc.descendants(node => { if (node.type.name === 'image') current++; });
  // Count occurrences, not object identities. A traversal cap also rejects cyclic input.
  const pending = [...content];
  while (pending.length) {
    if (++visited > 10_000) { incoming = DEMO_IMAGE_MAX_COUNT + 1; break; }
    const node = pending.pop(); if (!node || typeof node !== 'object') continue;
    if (node.type === 'image' && ++incoming > DEMO_IMAGE_MAX_COUNT) break;
    if (Array.isArray(node.content)) for (const child of node.content) pending.push(child);
  }
  return { current, incoming };
}
/** Imported link targets must identify an imported bookmark, never an existing document bookmark. */
export function demoWordBookmarkConflict(doc: PMNode, content: JSONContent[], mode: 'insert' | 'replace'): boolean {
  const used = new Set(mode === 'insert' ? demoBookmarks(doc).map(bookmark => bookmark.name.toLowerCase()) : []);
  const pending = [...content], imported = new Set<string>(), targets: string[] = []; let visited = 0;
  while (pending.length) {
    if (++visited > 10_000) return true;
    const node = pending.pop(); if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node.marks)) for (const mark of node.marks) if (mark.type === 'demoBookmarkLink') { const target = mark.attrs?.targetId; if (node.type !== 'text' || typeof target !== 'string') return true; targets.push(target.toLowerCase()); }
    if (node.type === 'demoBookmark') {
      const name = node.attrs?.name;
      if (!validDemoBookmarkName(name) || used.has(name.toLowerCase())) return true;
      used.add(name.toLowerCase()); imported.add(name.toLowerCase());
    }
    if (Array.isArray(node.content)) for (const child of node.content) pending.push(child);
  }
  return targets.some(target => !imported.has(target));
}
/** One history event, with an unchanged-document guard for the confirmation step. */
export function applyDemoWordImport(view: EditorView, content: JSONContent[], mode: 'insert' | 'replace', expectedDoc: PMNode): boolean {
  if (!view.editable || view.state.doc !== expectedDoc || !content.length || (mode === 'insert' && !canInsertDemoWord(view.state)) || (mode === 'replace' && containsDemoWordImportReferences(view.state.doc))) return false;
  const images = demoWordImportImageCounts(view.state.doc, content);
  if (images.incoming > DEMO_IMAGE_MAX_COUNT || (mode === 'insert' && images.current + images.incoming > DEMO_IMAGE_MAX_COUNT)) return false;
  if (demoWordBookmarkConflict(view.state.doc, content, mode)) return false;
  try {
    const existingIds = new Set<string>(); view.state.doc.descendants(node => { if (node.type.name === 'demoBookmark' && typeof node.attrs.bookmarkId === 'string') existingIds.add(node.attrs.bookmarkId); });
    const ids = new Map<string, string>(), stack = [...content];
    while (stack.length) {
      const node = stack.pop()!;
      if (node.type === 'demoBookmark') {
        const id = newDemoBookmarkId(); if (!id || existingIds.has(id)) throw new Error('bookmark');
        existingIds.add(id); ids.set(String(node.attrs?.name).toLowerCase(), id);
      }
      if (node.content) for (const child of node.content) stack.push(child);
    }
    const rekey = (node: JSONContent): JSONContent => {
      const marks = node.marks?.map(mark => mark.type === 'demoBookmarkLink' ? { ...mark, attrs: { ...mark.attrs, targetId: ids.get(String(mark.attrs?.targetId).toLowerCase()) } } : mark);
      if (node.type === 'demoBookmark') return { ...node, attrs: { ...node.attrs, bookmarkId: ids.get(String(node.attrs?.name).toLowerCase()) } };
      return { ...node, ...(marks ? { marks } : {}), ...(node.content ? { content: node.content.map(rekey) } : {}) };
    };
    const nodes = content.map(item => view.state.schema.nodeFromJSON(rekey(item)));
    const replacement = view.state.schema.topNodeType.createChecked(null, Fragment.fromArray(nodes)); replacement.check();
    let tr = closeHistory(view.state.tr);
    tr = mode === 'replace' ? tr.replaceWith(0, tr.doc.content.size, replacement.content) : tr.replaceSelection(new Slice(replacement.content, 0, 0));
    if (!tr.docChanged) return false;
    tr.doc.check(); view.dispatch(tr.scrollIntoView()); view.dispatch(closeHistory(view.state.tr)); return true;
  } catch { return false; }
}
