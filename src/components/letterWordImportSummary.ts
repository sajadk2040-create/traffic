import type { JSONContent } from '@tiptap/core';

/** Counts the parsed result, not the original Word file or dropped content. */
export function demoWordImportSummary(content: JSONContent[]) {
  const counts = { paragraphs: 0, headings: 0, tables: 0, lists: 0, images: 0, bookmarks: 0, pageBreaks: 0, horizontalRules: 0 };
  const pending = [...content];
  while (pending.length) {
    const node = pending.pop()!;
    switch (node.type) {
      case 'paragraph': counts.paragraphs++; break;
      case 'heading': counts.headings++; break;
      case 'table': counts.tables++; break;
      case 'orderedList': case 'bulletList': counts.lists++; break;
      case 'image': counts.images++; break;
      case 'demoBookmark': counts.bookmarks++; break;
      case 'demoPageBreak': counts.pageBreaks++; break;
      case 'horizontalRule': counts.horizontalRules++; break;
    }
    if (node.content) for (const child of node.content) pending.push(child);
  }
  return counts;
}
