import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Selection } from '@tiptap/pm/state';

export type DemoTextStats = { words: number; characters: number };
// Count Unicode code points rather than UTF-16 units; embedded objects are not text.
// ZWNJ/ZWJ between letters or digits keeps a Persian word together.
export function demoTextStats(text: string): DemoTextStats {
  const words = text.match(/[\p{L}\p{M}\p{N}]+(?:[\u200c\u200d][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0;
  return { words, characters: Array.from(text).filter(character => character !== '\ufffc').length };
}
const leafText = (node: ProseMirrorNode) => node.type.name === 'hardBreak' ? '\n' : '\ufffc';
/** Block separators count as newlines; non-text objects separate words but aren't counted. */
export function demoDocumentText(doc: ProseMirrorNode): string {
  return doc.textBetween(0, doc.content.size, '\n', leafText);
}
/** Multiple ranges (such as table cell selections) are counted once per range. */
export function demoSelectedText(doc: ProseMirrorNode, selection: Selection): string | null {
  if (selection.empty) return null;
  return selection.ranges.map(range => doc.textBetween(range.$from.pos, range.$to.pos, '\n', leafText)).join('\n');
}
