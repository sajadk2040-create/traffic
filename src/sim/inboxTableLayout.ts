import { inboxDemoDate, type InboxDemoItem } from './unifiedInboxDemo';
export const INBOX_COLUMNS = [
  { id: 'title', label: 'نوع و موضوع' }, { id: 'letterId', label: 'شناسه نامه' }, { id: 'sender', label: 'فرستنده و سمت' }, { id: 'recipient', label: 'گیرنده و سمت' }, { id: 'registrationNumber', label: 'شماره ثبت' }, { id: 'registrationDate', label: 'تاریخ ثبت' }, { id: 'referralDate', label: 'تاریخ ارجاع' }, { id: 'status', label: 'وضعیت' },
] as const;
export type InboxColumn = typeof INBOX_COLUMNS[number]['id'];
export const INBOX_COLUMN_MIN_WIDTH = 96;
export const INBOX_COLUMN_MAX_WIDTH = 480;
export const INBOX_COLUMN_DEFAULT_WIDTH = 176;
export const INBOX_CHECKBOX_WIDTH = 48;
export const INBOX_ROW_NUMBER_WIDTH = 40;
export const clampInboxWidth = (value: number) => Number.isFinite(value) ? Math.round(Math.min(INBOX_COLUMN_MAX_WIDTH, Math.max(INBOX_COLUMN_MIN_WIDTH, value))) : INBOX_COLUMN_DEFAULT_WIDTH;
export type InboxLayout = { order: InboxColumn[]; hidden: InboxColumn[]; widths: Record<InboxColumn, number> };
export const defaultInboxLayout = (): InboxLayout => ({ order: INBOX_COLUMNS.map(c => c.id), hidden: [], widths: Object.fromEntries(INBOX_COLUMNS.map(c => [c.id, INBOX_COLUMN_DEFAULT_WIDTH])) as Record<InboxColumn, number> });
/** Discard unknown/duplicate columns and append new defaults; title stays visible. */
export function normalizeInboxLayout(raw: unknown): InboxLayout {
  const valid = new Set<string>(INBOX_COLUMNS.map(c => c.id));
  const obj = raw && typeof raw === 'object' ? raw as { order?: unknown; hidden?: unknown; widths?: unknown } : {};
  const order = Array.isArray(obj.order) ? obj.order.filter((x): x is InboxColumn => typeof x === 'string' && valid.has(x)) : [];
  const hidden = Array.isArray(obj.hidden) ? obj.hidden.filter((x): x is InboxColumn => typeof x === 'string' && valid.has(x) && x !== 'title') : [];
  const rawWidths = obj.widths && typeof obj.widths === 'object' && !Array.isArray(obj.widths) ? obj.widths as Record<string, unknown> : {};
  const widths = Object.fromEntries(INBOX_COLUMNS.map(c => [c.id, typeof rawWidths[c.id] === 'number' ? clampInboxWidth(rawWidths[c.id] as number) : INBOX_COLUMN_DEFAULT_WIDTH])) as Record<InboxColumn, number>;
  return { order: [...new Set([...order, ...INBOX_COLUMNS.map(c => c.id)])], hidden: [...new Set(hidden)], widths };
}
export function moveInboxColumn(layout: InboxLayout, from: InboxColumn, to: InboxColumn): InboxLayout {
  if (from === to || !layout.order.includes(from) || !layout.order.includes(to)) return layout;
  const index = layout.order.indexOf(to), next = layout.order.filter(id => id !== from);
  next.splice(index, 0, from); return { ...layout, order: next };
}
/** RTL overlap threshold is 25% of the narrower column; a fast pointer may cross it entirely. */
export function previewInboxColumn(layout: InboxLayout, from: InboxColumn, to: InboxColumn, ghostLeft: number, ghostRight: number, targetLeft: number, targetRight: number): InboxLayout {
  const fromIndex = layout.order.indexOf(from), toIndex = layout.order.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex || ![ghostLeft, ghostRight, targetLeft, targetRight].every(Number.isFinite) || ghostRight <= ghostLeft || targetRight <= targetLeft) return layout;
  const threshold = Math.min(ghostRight - ghostLeft, targetRight - targetLeft) * 0.25;
  const crossed = fromIndex < toIndex ? ghostLeft <= targetRight - threshold : ghostRight >= targetLeft + threshold;
  return crossed ? moveInboxColumn(layout, from, to) : layout;
}
export type InboxSort = { column: InboxColumn; direction: 'asc' | 'desc' };
const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
export function sortInboxItems(items: InboxDemoItem[], sort: InboxSort | null): InboxDemoItem[] {
  if (!sort) return items.slice();
  const value = (item: InboxDemoItem): string | number | null => {
    const raw = item[sort.column];
    if (sort.column === 'status') return item.status === 'needs-action' ? 'نیازمند اقدام فرضی' : 'در جریان فرضی';
    if (sort.column === 'registrationDate' || sort.column === 'referralDate') return raw ? inboxDemoDate(raw) : null;
    return raw && raw !== '—' ? raw : null;
  };
  return items.map((item, index) => ({ item, index })).sort((a, b) => {
    const av = value(a.item), bv = value(b.item);
    if (av === null || bv === null) return av === bv ? a.index - b.index : av === null ? 1 : -1;
    const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : collator.compare(String(av), String(bv));
    return cmp === 0 ? a.index - b.index : cmp * (sort.direction === 'asc' ? 1 : -1);
  }).map(entry => entry.item);
}
