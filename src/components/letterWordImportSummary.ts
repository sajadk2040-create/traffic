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
