import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

export type DemoTextMatch = { from: number; to: number };
export const DEMO_SEARCH_LIMIT = 1000;
export const DEMO_QUERY_MAX = 100;
export const DEMO_REPLACEMENT_MAX = 500;

/** One UTF-16 code unit stays one unit so matches map back to document positions. */
export function normalizeDemoSearch(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], code = ch.charCodeAt(0);
    if (ch === 'ي' || ch === 'ى') result += 'ی';
    else if (ch === 'ك') result += 'ک';
    else if (code >= 0x6f0 && code <= 0x6f9) result += String(code - 0x6f0);
    else if (code >= 0x660 && code <= 0x669) result += String(code - 0x660);
    else { const lower = ch.toLowerCase(); result += lower.length === 1 ? lower : ch; }
  }
  return result;
}
/** Literal non-overlapping matches; never cross a paragraph, table cell or inline atom. */
export function findDemoLetterMatches(doc: ProseMirrorNode, query: string, limit = DEMO_SEARCH_LIMIT): { matches: DemoTextMatch[]; truncated: boolean } {
  const matches: DemoTextMatch[] = [];
  const cap = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : DEMO_SEARCH_LIMIT;
  if (!query || query.length > DEMO_QUERY_MAX) return { matches, truncated: false };
  const needle = normalizeDemoSearch(query); let truncated = false;
  doc.descendants((node, pos) => {
    if (truncated) return false;
    if (!node.isTextblock) return;
    let run = '', start = -1;
    const flush = () => {
      if (!run || truncated) return;
      const haystack = normalizeDemoSearch(run); let cursor = 0;
      while (cursor <= haystack.length - needle.length) {
        const at = haystack.indexOf(needle, cursor); if (at === -1) break;
        if (matches.length === cap) { truncated = true; break; }
        matches.push({ from: start + at, to: start + at + needle.length });
        cursor = at + needle.length;
      }
      run = ''; start = -1;
    };
    node.forEach((child, offset) => {
      if (!child.isText || !child.text) { flush(); return; }
      if (start < 0) start = pos + 1 + offset;
      run += child.text;
    });
    flush(); return false;
  });
  return { matches, truncated };
}
/** Apply previously computed non-overlapping matches in reverse as one undoable transaction. */
export function replaceDemoLetterMatches(tr: Transaction, matches: DemoTextMatch[], replacement: string): boolean {
  if (!matches.length || matches.length > DEMO_SEARCH_LIMIT || replacement.length > DEMO_REPLACEMENT_MAX) return false;
  let lastEnd = -1;
  for (const match of matches) {
    if (!Number.isInteger(match.from) || !Number.isInteger(match.to) || match.from < 0 || match.to <= match.from || match.to > tr.doc.content.size || match.from < lastEnd) return false;
    lastEnd = match.to;
  }
  for (let index = matches.length - 1; index >= 0; index--) {
    const { from, to } = matches[index];
    if (!replacement) tr.deleteRange(from, to);
    else { const start = tr.doc.resolve(from); const marks = start.nodeAfter?.isText ? start.nodeAfter.marks : start.marks(); tr.replaceRangeWith(from, to, tr.doc.type.schema.text(replacement, marks)); }
  }
  return true;
}

/** Find next/previous hit from the current selection, wrapping at the ends. */
export function navigateDemoLetterMatch(matches: DemoTextMatch[], from: number, to: number, direction: 1 | -1): number {
  if (!matches.length) return -1;
  const selected = matches.findIndex(match => match.from === from && match.to === to);
  if (selected >= 0) return (selected + direction + matches.length) % matches.length;
  if (direction === 1) { const index = matches.findIndex(match => match.from >= to); return index >= 0 ? index : 0; }
  for (let index = matches.length - 1; index >= 0; index--) if (matches[index].to <= from) return index;
  return matches.length - 1;
}
