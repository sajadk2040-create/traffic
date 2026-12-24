import type { InboxDemoItem } from './unifiedInboxDemo';
/** In-memory only: a selected File is not uploaded to a server. */
export type DemoLetterAttachment = { id: string; name: string; kind: 'file' | 'image' | 'letter'; size?: number; file?: File; linkedLetterId?: string };
export const DEMO_ATTACHMENT_MAX_COUNT = 10;
export const DEMO_ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024;
export const DEMO_ATTACHMENT_MAX_TOTAL = 40 * 1024 * 1024;
export const DEMO_ATTACHMENT_EXTENSIONS = ['pdf', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'zip', 'docx'];
export function demoAttachmentFileAllowed(file: { name: string; size: number }): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return !!file.name.trim() && file.name.length <= 255 && DEMO_ATTACHMENT_EXTENSIONS.includes(ext) && file.size > 0 && file.size <= DEMO_ATTACHMENT_MAX_SIZE;
}
const normalize = (s: string) => s.toLowerCase().replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200f]/g, ' ').replace(/\s+/g, ' ').trim();
export const DEMO_ATTACHMENT_SEARCH_LIMIT = 20;
/** Return a bounded list and report whether additional matches were omitted. */
export function searchDemoAttachmentLetterResults(items: InboxDemoItem[], currentId: string, query: string): { items: InboxDemoItem[]; truncated: boolean } {
  const term = normalize(query), matches: InboxDemoItem[] = [];
  if (!term) return { items: matches, truncated: false };
  for (const item of items) {
    if (item.id === currentId || item.resource.kind !== 'letter' || !normalize(`${item.letterId ?? ''} ${item.registrationNumber ?? ''} ${item.resource.subject} ${item.title}`).includes(term)) continue;
    if (matches.length === DEMO_ATTACHMENT_SEARCH_LIMIT) return { items: matches, truncated: true };
    matches.push(item);
  }
  return { items: matches, truncated: false };
}
export function searchDemoAttachmentLetters(items: InboxDemoItem[], currentId: string, query: string): InboxDemoItem[] {
  return searchDemoAttachmentLetterResults(items, currentId, query).items;
}
/** Stable comparison for simulated signature invalidation; no file content is copied. */
export function demoAttachmentKey(items: DemoLetterAttachment[] = []): string {
  return JSON.stringify(items.map(({ id, name, kind, size, linkedLetterId }) => ({ id, name, kind, size: size ?? null, linkedLetterId: linkedLetterId ?? null })));
}
export function validDemoAttachments(items: DemoLetterAttachment[], currentId: string): boolean {
  if (!Array.isArray(items) || items.length > DEMO_ATTACHMENT_MAX_COUNT) return false;
  const ids = new Set<string>(), links = new Set<string>(); let total = 0;
  for (const entry of items) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 255 || !['file', 'image', 'letter'].includes(entry.kind)) return false;
    ids.add(entry.id);
    if (entry.kind === 'letter') {
      if (typeof entry.linkedLetterId !== 'string' || !entry.linkedLetterId || entry.linkedLetterId === currentId || links.has(entry.linkedLetterId) || entry.file || entry.size !== undefined) return false;
      links.add(entry.linkedLetterId);
    } else {
      if (entry.linkedLetterId !== undefined) return false;
      if (entry.file && (!demoAttachmentFileAllowed(entry.file) || entry.size !== entry.file.size || entry.name !== entry.file.name)) return false;
      if (entry.size !== undefined && (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > DEMO_ATTACHMENT_MAX_SIZE)) return false;
      total += entry.size ?? 0;
    }
  }
  return total <= DEMO_ATTACHMENT_MAX_TOTAL;
}
/** Add a single local link, rejecting duplicates and self-links without mutating state. */
export function addDemoAttachmentLetter(current: DemoLetterAttachment[], item: InboxDemoItem, currentId: string): { value: DemoLetterAttachment[]; status: 'added' | 'duplicate' | 'invalid' | 'full' } {
  if (item.resource.kind !== 'letter' || item.id === currentId) return { value: current, status: 'invalid' };
  if (current.some(entry => entry.linkedLetterId === item.id || entry.id === `letter:${item.id}`)) return { value: current, status: 'duplicate' };
  if (current.length >= DEMO_ATTACHMENT_MAX_COUNT) return { value: current, status: 'full' };
  return { value: [...current, { id: `letter:${item.id}`, name: item.resource.subject, kind: 'letter', linkedLetterId: item.id }], status: 'added' };
}
