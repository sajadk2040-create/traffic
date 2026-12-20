import { DEMO_LETTER_TEMPLATE } from './letterTemplateDemo';
import { DEMO_LETTER_CONTACTS, type DemoDirectorySelection, type DemoLetterContact } from './letterDirectoryDemo';
/** Display snapshots only; none of these imply real identity or delivery. */
export type DemoRecipient = { key: string; kind: 'directory' | 'external' | 'manual'; contactId?: string; name: string; role: string; salutation?: string };
export function demoLegacyRecipients(recipient: string, contactId: string | null, role = ''): DemoRecipient[] {
  if (!recipient.trim()) return [];
  const person = DEMO_LETTER_CONTACTS.find(entry => entry.id === contactId && entry.name === recipient.trim());
  return person ? [{ key: `directory:${person.id}`, kind: 'directory', contactId: person.id, name: person.name, role: person.role }] : [{ key: 'manual:legacy', kind: 'manual', name: recipient.trim(), role }];
}
export function demoDefaultSalutation(gender: 'female' | 'male' | 'unknown'): string { return gender === 'female' ? 'سرکار خانم' : gender === 'male' ? 'جناب آقای' : ''; }
export function demoRecipientFromContact(person: DemoLetterContact): DemoRecipient { return { key: `directory:${person.id}`, kind: 'directory', contactId: person.id, name: person.name, role: person.role, salutation: demoDefaultSalutation(person.gender) }; }
export function demoRecipientSummary(recipients: DemoRecipient[]): string { return recipients.map(item => item.name.trim()).join('، '); }
export function demoRecipientsValid(recipients: DemoRecipient[], selection: DemoDirectorySelection): boolean {
  if (!Array.isArray(recipients) || !recipients.length || recipients.length > 100 || selection.recipientId !== null) return false;
  const keys = new Set<string>(), ids = new Set<string>();
  for (const recipient of recipients) {
    if (!recipient || !recipient.key || keys.has(recipient.key) || typeof recipient.name !== 'string' || !recipient.name.trim() || recipient.name.length > 120 || typeof recipient.role !== 'string' || recipient.role.length > 120 || (recipient.salutation !== undefined && (typeof recipient.salutation !== 'string' || recipient.salutation.length > 60))) return false;
    keys.add(recipient.key);
    if (recipient.kind === 'directory') {
      const person = DEMO_LETTER_CONTACTS.find(contact => contact.id === recipient.contactId);
      if (!person || recipient.key !== `directory:${person.id}` || recipient.name !== person.name || recipient.role !== person.role || ids.has(person.id) || person.id === selection.senderId || selection.copies.some(copy => copy.id === person.id)) return false;
      ids.add(person.id);
    } else if ((recipient.kind !== 'external' && recipient.kind !== 'manual') || recipient.contactId !== undefined) return false;
  }
  return true;
}
export function moveDemoRecipientKeys(keys: string[], from: string, to: string): string[] {
  const copy = [...keys], a = copy.indexOf(from), b = copy.indexOf(to);
  if (a < 0 || b < 0 || a === b) return copy;
  copy.splice(a, 1); copy.splice(b, 0, from); return copy;
}

/** Produces editable paragraphs; later recipient changes do not rewrite text. */
export function demoRecipientAddressParagraphs(recipients: DemoRecipient[], fallback: string) {
  return recipients.flatMap(person => [
    [person.salutation ?? fallback, person.name].filter(Boolean).join(' '), person.role,
  ].filter(Boolean).map(text => ({ type: 'paragraph' as const, attrs: { demoSpaceBefore: '0px', demoSpaceAfter: '0px' }, content: [{ type: 'text' as const, text, marks: [{ type: 'bold' as const }, { type: 'textStyle' as const, attrs: { fontFamily: DEMO_LETTER_TEMPLATE.font, fontSize: `${DEMO_LETTER_TEMPLATE.addressPt}pt` } }] }] })));
}

export type DemoRecipientTextIssue = { recipient: DemoRecipient; kind: 'name_missing' | 'role_not_next_line' };
/** Approximate display check only; never updates recipient identities or letter text.
 * A role is expected on the immediately following line, not somewhere else in the body. */
export function demoRecipientTextIssues(body: string, recipients: DemoRecipient[]): DemoRecipientTextIssue[] {
  const normalize = (text: string) => text.normalize('NFC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200f]/g, ' ').replace(/\s+/g, ' ').trim();
  const lines = body.split(/\r\n?|\n/).map(normalize);
  return recipients.flatMap<DemoRecipientTextIssue>(recipient => {
    const name = normalize(recipient.name), role = normalize(recipient.role);
    if (!name) return [];
    const matches = lines.flatMap((line, index) => line.includes(name) ? [index] : []);
    if (!matches.length) return [{ recipient, kind: 'name_missing' as const }];
    if (role && !matches.some(index => lines[index + 1] === role)) return [{ recipient, kind: 'role_not_next_line' as const }];
    return [];
  });
}
