/** Fictional walkthrough only; no stock, budget, acquisition, property ID or signature. */
export type SampleGoods = 'consumable' | 'asset';
export type SamplePurchaseStep = { id: string; title: string; description: string; form: string };
export function samplePurchaseSteps(kind: SampleGoods): SamplePurchaseStep[] {
  const steps: SamplePurchaseStep[] = [
    { id: 'request', title: 'درخواست کارشناس', description: 'درخواست فرضی با جدول اقلام ثبت می‌شود.', form: 'نام قلم، تعداد، واحد و توضیح' },
    { id: 'unit', title: 'بررسی مسئول واحد', description: 'مسئول فرضی درخواست را بررسی می‌کند.', form: 'نظر فرضی مسئول واحد' },
    { id: 'deputy', title: 'بررسی معاون', description: 'معاون فرضی نظر خود را اعلام می‌کند.', form: 'نظر فرضی معاون' },
    { id: 'stock', title: 'استعلام موجودی انبار', description: 'موجودی و نیاز به خرید در نمونه بررسی می‌شود.', form: 'نتیجه فرضی استعلام' },
    { id: 'finance', title: 'بررسی ردیف و اعتبار', description: 'واحد مالی فرضی ردیف و اعتبار را بررسی می‌کند.', form: 'نتیجه فرضی بررسی مالی' },
    { id: 'buy', title: 'پیگیری خرید', description: 'کارپرداز فرضی نتیجه خرید را پیگیری می‌کند.', form: 'شرح و مدارک فرضی خرید' },
    { id: 'receive', title: 'دریافت و تطبیق انبار', description: 'انبار فرضی اقلام و مدارک را تطبیق می‌دهد؛ تحویل ناقص و مغایرت نیز باید بررسی شوند.', form: 'صورت‌جلسه دریافت فرضی' },
  ];
  if (kind === 'asset') steps.push({ id: 'property', title: 'بررسی و ثبت اموال', description: 'در صورت تأیید طبقه‌بندی، ثبت کد و نصب برچسب برای مال انجام می‌شود.', form: 'مشخصات مال و کد فرضی؛ در این نمونه کدی صادر نمی‌شود' });
  steps.push({ id: 'handover', title: 'تحویل به درخواست‌کننده یا واحد', description: 'تحویل همراه صورت‌جلسه و ثبت تحویل‌گیرنده و امضای مجاز انجام می‌شود.', form: 'صورت‌جلسه و امضای فرضی؛ فایل یا امضایی ثبت نمی‌شود' });
  return steps;
}
export function moveSamplePurchase(current: number, delta: number, kind: SampleGoods): number {
  return Math.max(0, Math.min(samplePurchaseSteps(kind).length - 1, Math.trunc(current + delta)));
}
export type SamplePurchaseItem = { id: number; name: string; quantity: string; unit: string; note: string };
/** Validate only the illustrative table, not a real order or financial document. */
export function sampleQuantity(value: string): number | null {
  const normalized = value.trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632));
  if (!/^\d{1,4}$/.test(normalized)) return null;
  const n = Number(normalized); return n >= 1 && n <= 9999 ? n : null;
}
export function samplePurchaseItemError(item: SamplePurchaseItem): string | null {
  if (!item.name.trim()) return 'نام قلم را وارد کنید.';
  if (sampleQuantity(item.quantity) === null) return 'تعداد باید عدد صحیح بین ۱ و ۹٬۹۹۹ باشد.';
  if (!item.unit.trim()) return 'واحد شمارش را وارد کنید.';
  return null;
}
export type SampleItemsState = { items: SamplePurchaseItem[]; past: SamplePurchaseItem[][]; nextId: number };
export type SampleItemsAction = { type: 'add'; value: Omit<SamplePurchaseItem, 'id'> } | { type: 'edit'; item: SamplePurchaseItem } | { type: 'delete'; id: number } | { type: 'undo' };
/** Bounded local history; IDs are monotonic, including across undo. */
export function reduceSampleItems(state: SampleItemsState, action: SampleItemsAction): SampleItemsState {
  if (action.type === 'undo') return state.past.length ? { ...state, items: state.past[state.past.length - 1], past: state.past.slice(0, -1) } : state;
  let next: SamplePurchaseItem[];
  if (action.type === 'add') {
    if (state.items.length >= 10 || samplePurchaseItemError({ id: state.nextId, ...action.value })) return state;
    next = [...state.items, { id: state.nextId, ...action.value }];
  } else if (action.type === 'edit') {
    const old = state.items.find(item => item.id === action.item.id);
    if (!old || samplePurchaseItemError(action.item) || (old.name === action.item.name && old.quantity === action.item.quantity && old.unit === action.item.unit && old.note === action.item.note)) return state;
    next = state.items.map(item => item.id === action.item.id ? action.item : item);
  } else {
    if (!state.items.some(item => item.id === action.id)) return state;
    next = state.items.filter(item => item.id !== action.id);
  }
  return { items: next, nextId: state.nextId + (action.type === 'add' ? 1 : 0), past: [...state.past, state.items].slice(-30) };
}

/** Inline table remains a local illustration, not a submitted order. */
export type InlineItemsState = { items: SamplePurchaseItem[]; nextId: number; deleted: { item: SamplePurchaseItem; index: number }[] };
export const createInlineItems = (): InlineItemsState => ({ items: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: '', quantity: '', unit: '', note: '' })), nextId: 11, deleted: [] });
export const inlineItemBlank = (item: SamplePurchaseItem) => ![item.name, item.quantity, item.unit, item.note].some(value => value.trim());
export function validateInlineItems(items: SamplePurchaseItem[]): { items: SamplePurchaseItem[]; errors: Record<number, string>; empty: boolean } {
  const filled = items.filter(item => !inlineItemBlank(item)).map(item => ({ ...item, name: item.name.trim(), quantity: item.quantity.trim(), unit: item.unit.trim(), note: item.note.trim() }));
  const errors: Record<number, string> = {};
  for (const item of filled) { const error = samplePurchaseItemError(item); if (error) errors[item.id] = error; }
  return { items: filled, errors, empty: filled.length === 0 };
}
type InlineAction = { type: 'edit'; id: number; field: 'name' | 'quantity' | 'unit' | 'note'; value: string } | { type: 'add' } | { type: 'delete'; id: number } | { type: 'undoDelete' } | { type: 'submit' };
export function reduceInlineItems(state: InlineItemsState, action: InlineAction): InlineItemsState {
  switch (action.type) {
    case 'edit': return { ...state, items: state.items.map(item => item.id === action.id ? { ...item, [action.field]: action.value } : item) };
    case 'add': return { ...state, items: [...state.items, { id: state.nextId, name: '', quantity: '', unit: '', note: '' }], nextId: state.nextId + 1 };
    case 'delete': {
      const index = state.items.findIndex(item => item.id === action.id);
      if (index < 0) return state;
      return { ...state, items: state.items.filter(item => item.id !== action.id), deleted: [...state.deleted, { item: state.items[index], index }].slice(-30) };
    }
    case 'undoDelete': {
      const deleted = state.deleted[state.deleted.length - 1]; if (!deleted) return state;
      const items = [...state.items]; items.splice(Math.min(deleted.index, items.length), 0, deleted.item);
      return { ...state, items, deleted: state.deleted.slice(0, -1) };
    }
    case 'submit': {
      const result = validateInlineItems(state.items);
      return result.empty || Object.keys(result.errors).length ? state : { ...state, items: result.items, deleted: [] };
    }
  }
}
