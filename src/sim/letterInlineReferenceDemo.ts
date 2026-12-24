import type { InboxDemoItem } from './unifiedInboxDemo';
import { normalizeDemoReferenceText } from './letterReferencesDemo';
import { normalizeDemoRegistrationDate } from './letterReferenceDateDemo';

/** Local demo records only: neither identifiers nor UI represent authorization. */
export type DemoInlineReference = { occurrenceId: string; targetId: string; number: string; registrationDate?: string | null };
export function validDemoInlineReferences(value: unknown, currentId: string): value is DemoInlineReference[] {
  if (!Array.isArray(value) || value.length > 100) return false;
  const ids = new Set<string>();
  return value.every(entry => {
    if (!entry || typeof entry.occurrenceId !== 'string' || !/^[a-z0-9-]{1,100}$/.test(entry.occurrenceId) || ids.has(entry.occurrenceId) || typeof entry.targetId !== 'string' || !entry.targetId || entry.targetId === currentId || entry.targetId.length > 100 || typeof entry.number !== 'string' || !/^[0-9۰-۹٠-٩/\-]{2,64}$/.test(entry.number)) return false;
    if (entry.registrationDate !== undefined && entry.registrationDate !== null && (typeof entry.registrationDate !== 'string' || !normalizeDemoRegistrationDate(entry.registrationDate))) return false;
    ids.add(entry.occurrenceId); return true;
  });
}
export function searchDemoInlineLetters(items: InboxDemoItem[], currentId: string, query: string): { item: InboxDemoItem; number: string }[] {
  const term = normalizeDemoReferenceText(query);
  if (!/^[0-9][0-9/\-]{1,63}$/.test(term)) return [];
  return items.flatMap(item => {
    if (item.id === currentId || item.resource.kind !== 'letter') return [];
    const number = [item.registrationNumber, item.letterId].find(value => value && /^[0-9۰-۹٠-٩][0-9۰-۹٠-٩/\-]{1,63}$/.test(value) && normalizeDemoReferenceText(value).includes(term));
    return number ? [{ item, number }] : [];
  }).slice(0, 20);
}

/** The entire digit/separator token containing the caret, including text after it.
 * UTF-16 offsets match ProseMirror's text positions. Do not truncate long tokens. */
export function demoInlineNumberAtCursor(before: string, after: string): { query: string; left: number; right: number } | null {
  const left = before.match(/[0-9۰-۹٠-٩/\-]+$/u)?.[0] ?? '';
  const right = after.match(/^[0-9۰-۹٠-٩/\-]+/u)?.[0] ?? '';
  const query = left + right;
  if (!left || !/^[0-9۰-۹٠-٩][0-9۰-۹٠-٩/\-]{1,63}$/u.test(query)) return null;
  return { query, left: left.length, right: right.length };
}
