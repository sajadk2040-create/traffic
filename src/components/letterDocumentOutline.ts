import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

export const DEMO_OUTLINE_LIMIT = 500;
export type DemoOutlineEntry = { pos: number; level: 1 | 2 | 3; label: string; node: PMNode; doc: PMNode };

/** Document order, including headings in table cells; never infer headings from styling. */
export function demoDocumentOutline(doc: PMNode): { entries: DemoOutlineEntry[]; truncated: boolean } {
  const entries: DemoOutlineEntry[] = [];
  let truncated = false;
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading' || ![1, 2, 3].includes(node.attrs.level)) return;
    if (entries.length >= DEMO_OUTLINE_LIMIT) { truncated = true; return false; }
    const text = node.textBetween(0, node.content.size, ' ', child => child.type.name === 'hardBreak' ? ' ' : '').replace(/\s+/g, ' ').trim();
    const points = Array.from(text);
    const label = points.length > 120 ? `${points.slice(0, 120).join('')}…` : text || 'عنوان بدون متن';
    entries.push({ pos, level: node.attrs.level as 1 | 2 | 3, label, node, doc });
    return false;
  });
  return { entries, truncated };
}

/** Guard against stale targets; this is navigation only and creates no history entry. */
export function goToDemoOutlineEntry(editor: Editor, entry: DemoOutlineEntry): boolean {
  if (editor.isDestroyed || editor.state.doc !== entry.doc || entry.pos < 0 || entry.pos >= editor.state.doc.content.size) return false;
  const current = editor.state.doc.nodeAt(entry.pos);
  if (!current || current.type.name !== 'heading' || !current.eq(entry.node)) return false;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, entry.pos + 1)).scrollIntoView());
  editor.view.focus();
  return true;
}
