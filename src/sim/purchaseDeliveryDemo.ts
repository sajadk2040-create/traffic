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
