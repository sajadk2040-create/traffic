import { jalaliMonthLength } from './scheduledEvents';
import { normalizeDemoReferenceText } from './letterReferencesDemo';

/** Validate only the sample's Jalali registration date format; do not use the referral or display date. */
export function normalizeDemoRegistrationDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = normalizeDemoReferenceText(value).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1200 || year > 1600 || month < 1 || month > 12 || day < 1 || day > jalaliMonthLength(year, month)) return null;
  return `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

type Plan = { kind: 'no_date' | 'insert' | 'fill' | 'same' | 'conflict' | 'ambiguous'; start: number; end: number; text: string; existing?: string };
/** Pure plan, with offsets relative to the original number's end. Never rewrites text. */
export function planDemoReferenceDate(suffix: string, registrationDate: string | null): Plan {
  if (!registrationDate || !normalizeDemoRegistrationDate(registrationDate)) return { kind: 'no_date', start: 0, end: 0, text: '' };
  const date = registrationDate.trim();
  const match = suffix.match(/^([ \t\u00a0]*[،,:]?[ \t\u00a0]*)مورخ(?=$|[ \t\u00a0،.,:؛!؟])(?:([ \t\u00a0]+)([0-9۰-۹٠-٩][0-9۰-۹٠-٩/\-]*))?/u);
  if (!match) return { kind: 'insert', start: 0, end: 0, text: ` مورخ ${date}` };
  const existing = match[3];
  if (existing) {
    if (existing.length > 32 || (suffix[match[0].length] && !/[ \t\u00a0،.,:؛!؟]/u.test(suffix[match[0].length]))) return { kind: 'ambiguous', start: match[0].length, end: match[0].length, text: '' };
    const start = match[0].length - existing.length, end = match[0].length;
    return { kind: normalizeDemoRegistrationDate(existing) === normalizeDemoRegistrationDate(date) ? 'same' : 'conflict', start, end, text: date, existing };
  }
  // A textual date or other unknown content after «مورخ» is ambiguous. Preserve it.
  const remaining = suffix.slice(match[0].length).trimStart();
  if (remaining && !/^[،.,:؛!؟]/u.test(remaining)) return { kind: 'ambiguous', start: match[0].length, end: match[0].length, text: '' };
  return { kind: 'fill', start: match[0].length, end: match[0].length, text: ` ${date}` };
}

/** Compare the immediately following textual date only, never dates elsewhere. */
export function demoReferenceDateInSuffix(suffix: string): string | null {
  const match = suffix.match(/^[ \t\u00a0]*[،,:]?[ \t\u00a0]*مورخ[ \t\u00a0]+([0-9۰-۹٠-٩][0-9۰-۹٠-٩/\-]*)/u);
  return match ? normalizeDemoRegistrationDate(match[1]) : null;
}
