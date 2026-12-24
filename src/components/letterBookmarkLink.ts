import { Mark } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { validDemoBookmarkName, validBookmarkId, newDemoBookmarkId, hasDemoBookmarkId } from './letterBookmark';

export const DemoBookmarkLink = Mark.create({
  name: 'demoBookmarkLink', inclusive: false,
  addAttributes() { return { targetId: { default: null } }; },
  parseHTML() { return []; },
  renderHTML({ HTMLAttributes }) { return ['span', { 'data-demo-bookmark-link': HTMLAttributes.targetId, class: 'demo-bookmark-link', title: 'پیوند به نشانه؛ در ویرایش با Ctrl و کلیک یا ابزار نشانه‌ها بروید' }, 0]; },
});
export function findDemoBookmarkById(doc: PMNode, id: unknown): { pos: number; node: PMNode } | null {
  if (!validBookmarkId(id)) return null;
  let result: { pos: number; node: PMNode } | null = null, count = 0;
  doc.descendants((node, pos) => { if (node.type.name === 'demoBookmark' && node.attrs.bookmarkId === id) { count++; if (validDemoBookmarkName(node.attrs.name)) result = { pos, node }; } });
  return count === 1 ? result : null;
}
/** Single-block text only; avoid overlapping existing links or embedded objects. */
export function canLinkDemoBookmarkSelection(state: EditorState): boolean {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || selection.empty || !selection.$from.sameParent(selection.$to) || !selection.$from.parent.isTextblock || selection.to - selection.from > 500) return false;
  let valid = true, sawText = false;
  state.doc.nodesBetween(selection.from, selection.to, node => {
    if (node.isText) { sawText = true; if (node.marks.some(mark => ['demoBookmarkLink', 'demoInlineReference'].includes(mark.type.name))) valid = false; }
    else if (node.isInline) valid = false;
  });
  return valid && sawText;
}
/** Identity is persisted separately from a changeable name. Legacy markers acquire one in the same undo event. */
export function linkDemoBookmarkSelection(view: EditorView, doc: PMNode, pos: number, target: PMNode): boolean {
  if (!view.editable || view.state.doc !== doc || doc.nodeAt(pos) !== target || target.type.name !== 'demoBookmark' || !validDemoBookmarkName(target.attrs.name) || !canLinkDemoBookmarkSelection(view.state)) return false;
  const type = view.state.schema.marks.demoBookmarkLink; if (!type) return false;
  let id = target.attrs.bookmarkId;
  if (id != null && (!validBookmarkId(id) || !findDemoBookmarkById(doc, id))) return false;
  if (id == null) { id = newDemoBookmarkId(); if (!id || hasDemoBookmarkId(doc, id)) return false; }
  const { from, to } = view.state.selection;
  const tr = closeHistory(view.state.tr);
  if (target.attrs.bookmarkId == null) tr.setNodeMarkup(pos, undefined, { ...target.attrs, bookmarkId: id });
  tr.addMark(from, to, type.create({ targetId: id })).setSelection(TextSelection.create(tr.doc, from, to));
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
export function selectedDemoBookmarkLink(state: EditorState): string | null {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.$from.sameParent(selection.$to)) return null;
  const type = state.schema.marks.demoBookmarkLink; if (!type) return null;
  if (selection.empty) {
    const node = selection.$from.nodeAfter;
    const mark = node?.isText ? node.marks.find(mark => mark.type === type) : selection.$from.marks().find(mark => mark.type === type);
    return validBookmarkId(mark?.attrs.targetId) ? mark.attrs.targetId : null;
  }
  const ids = new Set<string>(); let any = false, invalid = false;
  state.doc.nodesBetween(selection.from, selection.to, node => { if (!node.isText) { if (node.isInline) invalid = true; return; } any = true; const mark = node.marks.find(mark => mark.type === type); if (!validBookmarkId(mark?.attrs.targetId)) invalid = true; else ids.add(mark.attrs.targetId); });
  return any && !invalid && ids.size === 1 ? [...ids][0] : null;
}
export function removeDemoBookmarkLink(view: EditorView): boolean {
  const { state } = view, selection = state.selection;
  if (!view.editable || !(selection instanceof TextSelection) || selection.empty || !selectedDemoBookmarkLink(state)) return false;
  const tr = closeHistory(state.tr).removeMark(selection.from, selection.to, state.schema.marks.demoBookmarkLink);
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
export function goToDemoBookmarkLink(view: EditorView, id: unknown): boolean {
  const target = findDemoBookmarkById(view.state.doc, id); if (!target) return false;
  if (!view.editable) { const element = view.nodeDOM(target.pos); if (!(element instanceof HTMLElement)) return false; element.scrollIntoView({ block: 'center', inline: 'nearest' }); return true; }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target.pos)).scrollIntoView()); view.focus(); return true;
}
export function brokenDemoBookmarkLinkCount(doc: PMNode): number {
  const counts = new Map<string, number>(), valid = new Set<string>(), targets = new Set<string>();
  doc.descendants(node => {
    if (node.type.name === 'demoBookmark' && validBookmarkId(node.attrs.bookmarkId)) {
      counts.set(node.attrs.bookmarkId, (counts.get(node.attrs.bookmarkId) ?? 0) + 1);
      if (validDemoBookmarkName(node.attrs.name)) valid.add(node.attrs.bookmarkId);
    }
    if (node.isText) node.marks.filter(mark => mark.type.name === 'demoBookmarkLink').forEach(mark => targets.add(String(mark.attrs.targetId)));
  });
  return [...targets].filter(id => !validBookmarkId(id) || counts.get(id) !== 1 || !valid.has(id)).length;
}

/** In the read-only preview, expose only resolvable links to keyboard users. */
export function syncDemoBookmarkLinksInPreview(root: HTMLElement, doc: PMNode): void {
  root.querySelectorAll<HTMLElement>('[data-demo-bookmark-link]').forEach(element => {
    const valid = !!findDemoBookmarkById(doc, element.getAttribute('data-demo-bookmark-link'));
    element.classList.toggle('demo-bookmark-link-invalid', !valid);
    if (valid) { element.setAttribute('role', 'link'); element.tabIndex = 0; element.setAttribute('aria-label', `رفتن به نشانه: ${element.textContent ?? ''}`); element.title = 'رفتن به نشانه در پیش‌نمایش'; }
    else { element.removeAttribute('role'); element.removeAttribute('tabindex'); element.removeAttribute('aria-label'); element.title = 'مقصد پیوند پیدا نشد یا تکراری است'; }
  });
}
