import { demoImageDataUrlAllowed, DEMO_IMAGE_MAX_COUNT } from '../sim/letterImageDemo';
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

/** Preview only bounded, local PNG/JPEG data URLs; preserve document order. */
export function demoWordImportPreviewImages(content: JSONContent[]): { src: string; alt: string }[] {
  const images: { src: string; alt: string }[] = [], pending = [...content].reverse();
  while (pending.length && images.length < DEMO_IMAGE_MAX_COUNT) {
    const node = pending.pop()!;
    if (node.type === 'image' && demoImageDataUrlAllowed(node.attrs?.src) && /^data:image\/(?:png|jpeg);base64,/.test(node.attrs.src)) {
      const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt.slice(0, 120) : '';
      images.push({ src: node.attrs.src, alt: alt || 'تصویر واردشده از Word' });
    }
    if (node.content) for (let index = node.content.length - 1; index >= 0; index--) pending.push(node.content[index]);
  }
  return images;
}

/** A plain-text preview of parsed content, capped independently of the import. */
export function demoWordImportPreviewText(content: JSONContent[], limit: number): { text: string; truncated: boolean } {
  let text = '';
  const append = (value: string) => { text += value.slice(0, Math.max(0, limit + 1 - text.length)); };
  const visit = (items: JSONContent[]) => {
    for (const node of items) {
      if (text.length > limit) return;
      if (node.type === 'text') append(node.text ?? '');
      else if (node.type === 'hardBreak') append('\n');
      else if (node.type === 'demoBookmark') append(`[نشانه: ${node.attrs?.name ?? ''}]`);
      else if (node.type === 'horizontalRule') append('[خط افقی]\n');
      else if (node.type === 'demoPageBreak') append('[شکست صفحه دستی]\n');
      else if (node.type === 'image') append(`[تصویر: ${node.attrs?.alt ?? 'تصویر'}]\n`);
      else if (node.content) { visit(node.content); if (['paragraph', 'heading', 'tableCell'].includes(node.type ?? '')) append('\n'); }
    }
  };
  visit(content);
  return { text: text.slice(0, limit), truncated: text.length > limit };
}
