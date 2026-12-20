/** Fictional labels only; this is not a directory, identity or authorization check. */
export const DEMO_LETTER_CONTACTS = [
  { id: 'person-a', name: 'کارمند نمونه الف', role: 'مدیر واحد نمونه', unit: 'واحد نمونه یک' },
  { id: 'person-b', name: 'کارمند نمونه ب', role: 'کارشناس نمونه', unit: 'واحد نمونه دو' },
  { id: 'role-c', name: 'دبیرخانه فرضی', role: 'واحد سازمانی نمونه', unit: 'سازمان نمونه' },
  { id: 'role-d', name: 'مسئول مالی فرضی', role: 'سمت سازمانی نمونه', unit: 'واحد مالی نمونه' },
] as const;
export type DemoLetterContact = (typeof DEMO_LETTER_CONTACTS)[number];
export const DEMO_CC_MAX = 500;
export function demoLetterContactSearch(query: string): DemoLetterContact[] {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
  const term = normalize(query);
  return DEMO_LETTER_CONTACTS.filter(contact => normalize(`${contact.name} ${contact.role} ${contact.unit}`).includes(term));
}
export function appendDemoCopyRecipient(current: string, contact: DemoLetterContact, purpose: string): { value: string; status: 'added' | 'duplicate' | 'full' } {
  const line = `${contact.name} · ${contact.role}${purpose.trim() ? ` — ${purpose.trim().slice(0, 60)}` : ''}`;
  const lines = current.split('\n').map(text => text.trim()).filter(Boolean);
  if (lines.includes(line)) return { value: current, status: 'duplicate' };
  const result = current.trim() ? `${current.replace(/\s+$/, '')}\n${line}` : line;
  return result.length > DEMO_CC_MAX ? { value: current, status: 'full' } : { value: result, status: 'added' };
}
