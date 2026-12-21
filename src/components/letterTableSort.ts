import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { normalizeDemoSearch } from './letterEditorSearch';
import { normalizeDemoRegistrationDate } from '../sim/letterReferenceDateDemo';

type Direction = 'ascending' | 'descending';
export type DemoTableSortMode = 'text' | 'numeric' | 'jalali' | 'gregorian';
type Decimal = { negative: boolean; integer: string; fraction: string };
type Plan = { table: PMNode; pos: number; column: number; header: number; selectedRow: number; rowPos: number; rows: PMNode[] };
export type DemoTableSortInfo = { ok: true; column: number; header: boolean } | { ok: false; reason: string };
const unsupported = 'مرتب‌سازی فقط برای جدول ساده با خانه‌های متنی، بدون ادغام، تصویر، نشانه یا ارجاع درون‌متنی و با عنوان کامل یا بدون عنوان فعال است.';
function planSort(state: EditorState): Plan | string {
  if (!isInTable(state)) return 'ابتدا مکان‌نما را در خانه‌ای از ستون موردنظر قرار دهید.';
  if (!(state.selection instanceof TextSelection) || !state.selection.empty) return 'برای مرتب‌سازی، انتخاب گسترده را بردارید و مکان‌نما را در یک خانه بگذارید.';
  try {
    const cell = selectionCell(state), table = cell.node(-1), pos = cell.before(-1), start = pos + 1;
    const map = TableMap.get(table);
    if (map.problems?.length || map.width < 1 || map.width > 100 || map.height > 100 || map.height < 2) return unsupported;
    const column = map.findCell(cell.pos - start).left;
    const rows: PMNode[] = []; let invalid = false;
    table.forEach((row, _offset, rowIndex) => {
      if (row.type.spec.tableRole !== 'row' || row.childCount !== map.width) invalid = true;
      row.forEach(node => {
        if (node.attrs.colspan !== 1 || node.attrs.rowspan !== 1 || !['cell', 'header_cell'].includes(node.type.spec.tableRole || '')) invalid = true;
        if (rowIndex > 0 && node.type.spec.tableRole === 'header_cell') invalid = true;
        node.descendants(child => {
          if (child.marks.some(mark => ['demoInlineReference', 'demoBookmarkLink'].includes(mark.type.name))) invalid = true;
          if (!child.isText && child.type.name !== 'paragraph' && child.type.name !== 'heading' && child.type.name !== 'hardBreak') invalid = true;
        });
      });
      rows.push(row);
    });
    const first = rows[0]; let headerCount = 0;
    first.forEach(node => { if (node.type.spec.tableRole === 'header_cell') headerCount++; });
    if (headerCount && headerCount !== map.width) invalid = true;
    const header = headerCount === map.width ? 1 : 0;
    if (invalid) return unsupported;
    if (rows.length - header < 2) return 'برای مرتب‌سازی دست‌کم دو ردیف داده لازم است.';
    const selectedRow = cell.index(-1);
    if (selectedRow < 0 || selectedRow >= rows.length) return unsupported;
    let rowPos = start; for (let i = 0; i < selectedRow; i++) rowPos += rows[i].nodeSize;
    if (state.selection.from <= rowPos || state.selection.from >= rowPos + rows[selectedRow].nodeSize) return unsupported;
    return { table, pos, column, header, selectedRow, rowPos, rows };
  } catch { return unsupported; }
}
/** Parse only unambiguous signed decimals; never round via JavaScript Number. */
export function parseDemoTableDecimal(value: string): Decimal | null {
  const text = normalizeDemoSearch(value.trim());
  if (!text || text.length > 128) return null;
  let body = text, negative = false;
  if (/^[+−-]/.test(body)) { negative = body[0] !== '+'; body = body.slice(1); }
  const parts = body.split(/[.٫]/);
  if (parts.length > 2 || (parts.length === 2 && !/^[0-9]+$/.test(parts[1]))) return null;
  const rawInteger = parts[0];
  if (!rawInteger && parts.length !== 2) return null;
  if (rawInteger && !/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,3}(?:٬[0-9]{3})+)$/.test(rawInteger)) return null;
  const integer = (rawInteger.replace(/[,٬]/g, '').replace(/^0+/, '') || '0');
  const fraction = (parts[1] || '').replace(/0+$/, '');
  if (integer === '0' && !fraction) negative = false;
  return { negative, integer, fraction };
}
export function compareDemoTableDecimals(a: Decimal, b: Decimal): number {
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  const sign = a.negative ? -1 : 1;
  if (a.integer.length !== b.integer.length) return (a.integer.length < b.integer.length ? -1 : 1) * sign;
  if (a.integer !== b.integer) return (a.integer < b.integer ? -1 : 1) * sign;
  const width = Math.max(a.fraction.length, b.fraction.length);
  const left = a.fraction.padEnd(width, '0'), right = b.fraction.padEnd(width, '0');
  return (left === right ? 0 : left < right ? -1 : 1) * sign;
}
/** Explicitly interpreted as Jalali; no calendar inference or time zone conversion. */
export function parseDemoJalaliSortDate(value: string): string | null {
  if (value.length > 32) return null;
  return normalizeDemoRegistrationDate(value);
}
/** Gregorian calendar, independent of local time zone and DST. */
export function parseDemoGregorianSortDate(value: string): string | null {
  if (value.length > 32) return null;
  const text = normalizeDemoSearch(value.trim());
  const match = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[3]), day = Number(match[4]);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= length ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}
function cellValue(row: PMNode, column: number): string {
  const cell = row.child(column); return cell.textBetween(0, cell.content.size, ' ', ' ').trim();
}
function validateMode(plan: Plan, mode: DemoTableSortMode): string | null {
  if (!['text', 'numeric', 'jalali', 'gregorian'].includes(mode)) return 'نوع مرتب‌سازی معتبر نیست.';
  if (mode === 'numeric') {
    for (let index = plan.header; index < plan.rows.length; index++) {
      const value = cellValue(plan.rows[index], plan.column);
      if (value && !parseDemoTableDecimal(value)) return `ردیف ${new Intl.NumberFormat('fa-IR').format(index + 1)} در ستون انتخاب‌شده عدد معتبر نیست؛ آن را اصلاح کنید یا مرتب‌سازی متنی را انتخاب کنید.`;
    }
  }
  if (mode === 'jalali' || mode === 'gregorian') {
    const parse = mode === 'jalali' ? parseDemoJalaliSortDate : parseDemoGregorianSortDate;
    for (let index = plan.header; index < plan.rows.length; index++) {
      const value = cellValue(plan.rows[index], plan.column);
      if (value && !parse(value)) return `ردیف ${new Intl.NumberFormat('fa-IR').format(index + 1)} در ستون انتخاب‌شده تاریخ ${mode === 'jalali' ? 'شمسی' : 'میلادی'} معتبر نیست؛ آن را اصلاح کنید یا مرتب‌سازی متنی را انتخاب کنید.`;
    }
  }
  return null;
}
export function demoTableSortInfo(state: EditorState, mode: DemoTableSortMode = 'text'): DemoTableSortInfo {
  const plan = planSort(state);
  if (typeof plan === 'string') return { ok: false, reason: plan };
  const issue = validateMode(plan, mode);
  return issue ? { ok: false, reason: issue } : { ok: true, column: plan.column + 1, header: !!plan.header };
}
/** Stable ordering by the explicit mode; empty cells always follow nonempty cells. */
export function sortDemoTable(view: EditorView, direction: Direction, mode: DemoTableSortMode = 'text'): boolean {
  if (!view.editable || !['ascending', 'descending'].includes(direction)) return false;
  const state = view.state, plan = planSort(state); if (typeof plan === 'string' || validateMode(plan, mode)) return false;
  const { table, pos, column, header, rows, selectedRow, rowPos } = plan;
  const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
  const entries = rows.slice(header).map((row, offset) => { const value = cellValue(row, column); return { row, index: offset + header, value: normalizeDemoSearch(value), decimal: mode === 'numeric' && value ? parseDemoTableDecimal(value) : null, date: value && mode === 'jalali' ? parseDemoJalaliSortDate(value) : value && mode === 'gregorian' ? parseDemoGregorianSortDate(value) : null }; });
  entries.sort((a, b) => {
    if (!a.value || !b.value) return a.value ? -1 : b.value ? 1 : a.index - b.index;
    const comparison = mode === 'numeric' && a.decimal && b.decimal ? compareDemoTableDecimals(a.decimal, b.decimal) : (mode === 'jalali' || mode === 'gregorian') && a.date && b.date ? (a.date === b.date ? 0 : a.date < b.date ? -1 : 1) : collator.compare(a.value, b.value);
    const result = comparison * (direction === 'ascending' ? 1 : -1);
    return result || a.index - b.index;
  });
  const reordered = [...rows.slice(0, header), ...entries.map(entry => entry.row)];
  if (reordered.every((row, index) => row === rows[index])) return false;
  const selectedIndex = selectedRow < header ? selectedRow : header + entries.findIndex(entry => entry.index === selectedRow);
  let newRowPos = pos + 1; for (let i = 0; i < selectedIndex; i++) newRowPos += reordered[i].nodeSize;
  const tr = closeHistory(state.tr).replaceWith(pos + 1, pos + 1 + table.content.size, Fragment.fromArray(reordered));
  try { tr.setSelection(TextSelection.create(tr.doc, state.selection.from + newRowPos - rowPos)); } catch { return false; }
  view.dispatch(tr); view.dispatch(closeHistory(view.state.tr)); return true;
}
