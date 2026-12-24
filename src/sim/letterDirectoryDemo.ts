/** Fictional labels only; this is not a directory, identity or authorization check. */
export const DEMO_LETTER_CONTACTS = [
  { id: 'person-a', gender: 'female', name: 'کارمند نمونه الف', role: 'مدیر واحد نمونه', unit: 'واحد نمونه یک' },
  { id: 'person-b', gender: 'male', name: 'کارمند نمونه ب', role: 'کارشناس نمونه', unit: 'واحد نمونه دو' },
  { id: 'role-c', gender: 'unknown', name: 'دبیرخانه فرضی', role: 'واحد سازمانی نمونه', unit: 'سازمان نمونه' },
  { id: 'role-d', gender: 'unknown', name: 'مسئول مالی فرضی', role: 'سمت سازمانی نمونه', unit: 'واحد مالی نمونه' },
] as const;
export type DemoLetterContact = (typeof DEMO_LETTER_CONTACTS)[number];
export const DEMO_CC_MAX = 500;
export function demoLetterContactSearch(query: string): DemoLetterContact[] {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
  const term = normalize(query);
  return term ? DEMO_LETTER_CONTACTS.filter(contact => normalize(`${contact.name} ${contact.role} ${contact.unit}`).includes(term)) : [];
}
export function appendDemoCopyRecipient(current: string, contact: DemoLetterContact, purpose: string): { value: string; status: 'added' | 'duplicate' | 'full' } {
  const line = `${contact.name} · ${contact.role}${purpose.trim() ? ` — ${purpose.trim().slice(0, 60)}` : ''}`;
  const lines = current.split('\n').map(text => text.trim()).filter(Boolean);
  if (lines.includes(line)) return { value: current, status: 'duplicate' };
  const result = current.trim() ? `${current.replace(/\s+$/, '')}\n${line}` : line;
  return result.length > DEMO_CC_MAX ? { value: current, status: 'full' } : { value: result, status: 'added' };
}
export type DemoDirectorySelection = { senderId: string | null; recipientId: string | null; copies: { id: string; line: string }[] };
export const DEMO_PIN_STORAGE_KEY = 'letter-demo-pinned-contacts-v1';
export function normalizeDemoPins(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && DEMO_LETTER_CONTACTS.some(person => person.id === id)))];
}
export function moveDemoPin(pins: string[], from: string, to: string): string[] {
  const result = normalizeDemoPins(pins), start = result.indexOf(from), end = result.indexOf(to);
  if (start < 0 || end < 0 || start === end) return result;
  result.splice(start, 1); result.splice(end, 0, from); return result;
}
export function emptyDemoDirectorySelection(): DemoDirectorySelection { return { senderId: null, recipientId: null, copies: [] }; }
export function demoDirectorySelectionValid(selection: DemoDirectorySelection, sender: string, recipient: string, cc: string): boolean {
  const lookup = (id: string | null) => DEMO_LETTER_CONTACTS.find(person => person.id === id);
  const s = lookup(selection.senderId), r = lookup(selection.recipientId);
  if ((selection.senderId && (!s || sender.trim() !== `${s.name} · ${s.role}`)) || (selection.recipientId && (!r || recipient.trim() !== r.name))) return false;
  if (selection.senderId && selection.senderId === selection.recipientId) return false;
  const ids = new Set<string>();
  const lines = cc.split('\n').map(line => line.trim().replace(/^رونوشت\s*[:：]\s*/u, ''));
  for (const entry of selection.copies) {
    const person = lookup(entry.id);
    if (!person || ids.has(entry.id) || entry.id === selection.senderId || entry.id === selection.recipientId || lines.filter(line => line === entry.line.trim()).length !== 1 || !(entry.line === `${person.name} · ${person.role}` || entry.line.startsWith(`${person.name} · ${person.role} — `))) return false;
    ids.add(entry.id);
  }
  return true;
}
/** Preview only, based on partial rectangle overlap and movement direction. */
export function previewDemoPinMove(pins: string[], from: string, ghost: { left: number; right: number; top: number; bottom: number }, targets: { id: string; left: number; right: number; top: number; bottom: number }[], direction: -1 | 1): string[] {
  const current = [...pins], index = current.indexOf(from);
  if (index < 0 || ghost.bottom <= ghost.top || ghost.right <= ghost.left) return current;
  const candidates = targets.filter(target => {
    const targetIndex = current.indexOf(target.id);
    if (targetIndex < 0 || (targetIndex - index) * direction <= 0 || target.bottom <= target.top) return false;
    const width = Math.min(ghost.right, target.right) - Math.max(ghost.left, target.left);
    const height = Math.min(ghost.bottom, target.bottom) - Math.max(ghost.top, target.top);
    return width > 0 && height >= Math.min(ghost.bottom - ghost.top, target.bottom - target.top) * 0.25;
  });
  if (!candidates.length) return current;
  candidates.sort((a, b) => {
    const overlap = (r: typeof a) => Math.min(ghost.bottom, r.bottom) - Math.max(ghost.top, r.top);
    return overlap(b) - overlap(a);
  });
  const result = [...current], start = result.indexOf(from), end = result.indexOf(candidates[0].id);
  result.splice(start, 1); result.splice(end, 0, from); return result;
}
