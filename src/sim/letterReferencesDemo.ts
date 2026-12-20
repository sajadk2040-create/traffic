/** Fictional, local-only examples; not a real index or access-control check. */
export const DEMO_REFERENCE_DOCUMENTS = [
  { id: 'sample-letter-5678', type: 'نامه', number: '۵۶۷۸', title: 'درخواست فرضی بررسی', date: '۱۴۰۴/۰۳/۰۵' },
  { id: 'sample-minutes-8790', type: 'صورت‌جلسه', number: '۸۷۹۰', title: 'صورت‌جلسه فرضی هماهنگی', date: '۱۴۰۴/۰۳/۰۸' },
  { id: 'sample-letter-5678-other', type: 'نامه', number: '۵۶۷۸', title: 'نامه فرضی واحد دیگر', date: '۱۴۰۳/۱۰/۰۱' },
] as const;
export function normalizeDemoReferenceText(value: string): string {
  return value.toLowerCase().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200f]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** Matches only explicit type plus nearby number; never attaches automatically. */
export function detectDemoReferences(body: string): string[] {
  const text = normalizeDemoReferenceText(body).slice(0, 200000);
  const found = new Set<string>();
  const pattern = /(نامه|صورت[\s-]*جلسه)\s*(?:شماره\s*)?([0-9][0-9/\-]{1,30})/g;
  for (const match of text.matchAll(pattern)) {
    const type = match[1].startsWith('نامه') ? 'نامه' : 'صورت‌جلسه';
    for (const doc of DEMO_REFERENCE_DOCUMENTS) if (doc.type === type && normalizeDemoReferenceText(doc.number) === match[2]) found.add(doc.id);
  }
  return [...found];
}
export function searchDemoReferences(query: string) {
  const term = normalizeDemoReferenceText(query);
  return term ? DEMO_REFERENCE_DOCUMENTS.filter(doc => normalizeDemoReferenceText(`${doc.type} ${doc.number} ${doc.title} ${doc.date}`).includes(term)) : [];
}
export function validDemoReferenceIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length <= DEMO_REFERENCE_DOCUMENTS.length && new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && DEMO_REFERENCE_DOCUMENTS.some(doc => doc.id === id));
}
