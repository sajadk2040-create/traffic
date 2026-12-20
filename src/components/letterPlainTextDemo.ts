import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export const DEMO_TEXT_FILE_MAX_BYTES = 256 * 1024;
export const DEMO_TEXT_FILE_MAX_LINES = 2000;
/** Strict UTF-8 plain text only; no HTML, rich document or embedded resources. */
export function decodeDemoPlainText(bytes: Uint8Array): string {
  if (!bytes.length || bytes.length > DEMO_TEXT_FILE_MAX_BYTES) throw new Error('size');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('encoding'); }
  text = text.replace(/\r\n?/g, '\n');
  if (text.split('\n').length > DEMO_TEXT_FILE_MAX_LINES) throw new Error('lines');
  if (!text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error('characters');
  return text;
}
/** Lossy text-only export: block/cell separation as line breaks, images omitted. */
export function exportDemoPlainText(doc: ProseMirrorNode): string {
  return doc.textBetween(0, doc.content.size, '\n', node => node.type.name === 'hardBreak' ? '\n' : '');
}
