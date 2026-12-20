import type { JSONContent } from '@tiptap/core';

/** Limits for the in-memory illustration; not server-side file validation. */
export const DEMO_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const DEMO_IMAGE_MAX_COUNT = 3;
export const DEMO_IMAGE_MAX_PIXELS = 16_000_000;
export const DEMO_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export function demoImageFileAllowed(type: string, size: number): boolean {
  return (DEMO_IMAGE_MIME_TYPES as readonly string[]).includes(type) && Number.isFinite(size) && size > 0 && size <= DEMO_IMAGE_MAX_BYTES;
}
export function demoImageDataUrlAllowed(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^data:image\/(?:png|jpeg|webp);base64,/.exec(value);
  if (!match) return false;
  const data = value.slice(match[0].length);
  if (!data.length || data.length > Math.ceil(DEMO_IMAGE_MAX_BYTES / 3) * 4 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return data.length / 4 * 3 - padding <= DEMO_IMAGE_MAX_BYTES;
}
export function countDemoLetterImages(document: JSONContent | undefined): number {
  if (!document || typeof document !== 'object') return 0;
  const pending = [document], seen = new WeakSet<object>(); let count = 0;
  while (pending.length) {
    const node = pending.pop(); if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node); if (node.type === 'image') count++;
    if (Array.isArray(node.content)) for (const child of node.content) pending.push(child);
  }
  return count;
}
