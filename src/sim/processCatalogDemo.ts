/** Synthetic, in-memory workflow illustration. Not an authorization or workflow engine. */
export type DemoProcessId = 'article' | 'underpass' | 'health';
export interface DemoStage { name: string; owner: string; next: string }
export interface DemoProcess { id: DemoProcessId; title: string; owner: string; scope: string; participants: string; boundary: string; stages: DemoStage[] }
export const DEMO_PROCESSES: DemoProcess[] = [
  { id: 'article', title: 'بررسی مقاله و ادامه ارتقا', owner: 'پژوهش نمونه', scope: 'چند واحد در یک دستگاه فرضی', participants: 'متقاضی، پژوهش، داور مجاز و کارگزینی', boundary: 'نظر محرمانه داور به متقاضی نمایش داده نمی‌شود؛ ارتقا تصمیم جداگانه است.', stages: [
    { name: 'ثبت مقاله فرضی', owner: 'متقاضی نمونه', next: 'پژوهش مدارک را بررسی می‌کند.' }, { name: 'بررسی و ارجاع', owner: 'کارشناس پژوهش نمونه', next: 'داور فرضی نظر می‌دهد.' }, { name: 'داوری و جمع‌بندی', owner: 'داور نمونه', next: 'پژوهش نتیجه را بررسی می‌کند.' }, { name: 'ارسال نتیجه به کارگزینی', owner: 'پژوهش نمونه', next: 'ارتقا در فرایند جداگانه بررسی می‌شود.' },
  ] },
  { id: 'underpass', title: 'هماهنگی تعمیر زیرگذر', owner: 'شهرداری نمونه', scope: 'چند دستگاه انتخاب‌شده فرضی', participants: 'شهرداری، برق و پلیس نمونه', boundary: 'هر دستگاه مستقل تصمیم می‌گیرد؛ هزینه و مجوز مستقل‌اند. این نمایش تأیید ایمنی یا اعزام نیست.', stages: [
    { name: 'تعریف کار فرضی', owner: 'شهرداری نمونه', next: 'درخواست همکاری آماده می‌شود.' }, { name: 'درخواست همکاری', owner: 'شهرداری نمونه', next: 'برق و پلیس جداگانه بررسی می‌کنند.' }, { name: 'ثبت پاسخ‌های فرضی', owner: 'برق و پلیس نمونه', next: 'شهرداری وضعیت پاسخ‌ها را بررسی می‌کند.' }, { name: 'جمع‌بندی برای بررسی انسانی', owner: 'شهرداری نمونه', next: 'شروع واقعی کار به مجوز و بررسی مستقل نیاز دارد.' },
  ] },
  { id: 'health', title: 'بازپرداخت هزینه درمان', owner: 'رفاه نمونه', scope: 'کارمند، رفاه و مالی مجاز همان دستگاه فرضی', participants: 'کارمند، کارشناس رفاه و مالی نمونه', boundary: 'مدارک پزشکی محرمانه‌اند؛ نه محاسبه مزایا، نه تأیید پرداخت و نه انتقال وجه واقعی انجام می‌شود.', stages: [
    { name: 'ثبت درخواست فرضی', owner: 'کارمند نمونه', next: 'رفاه مدارک را بررسی می‌کند.' }, { name: 'بررسی مدارک و سهم بیمه پایه', owner: 'کارشناس رفاه نمونه', next: 'مبلغ صرفاً برای بررسی فرضی ارجاع می‌شود.' }, { name: 'بررسی فرضی مالی', owner: 'مالی نمونه', next: 'نتیجه نمونه به کارمند اعلام می‌شود.' }, { name: 'اعلام نتیجه فرضی', owner: 'رفاه نمونه', next: 'این وضعیت اثبات تأیید یا پرداخت نیست.' },
  ] },
];
export interface DemoCase { stage: number; version: 1; ownerOverride: string | null; history: string[] }
export function newDemoCase(): DemoCase { return { stage: 0, version: 1, ownerOverride: null, history: ['پرونده فرضی آغاز شد · نسخه ۱'] }; }
export function advanceDemoCase(c: DemoCase, process: DemoProcess): DemoCase {
  if (c.stage >= process.stages.length - 1) return c;
  const stage = c.stage + 1;
  return { ...c, stage, ownerOverride: null, history: [...c.history, `انتقال نمایشی به: ${process.stages[stage].name}`] };
}
export function returnDemoCase(c: DemoCase, process: DemoProcess): DemoCase {
  if (c.stage <= 0) return c;
  const stage = c.stage - 1;
  return { ...c, stage, ownerOverride: null, history: [...c.history, `بازگشت نمایشی برای بررسی: ${process.stages[stage].name}`] };
}
export function handoverDemoCase(c: DemoCase): DemoCase {
  if (c.ownerOverride) return c;
  return { ...c, ownerOverride: 'جانشین فرضی همان مرحله', history: [...c.history, 'انتقال نمایشی به جانشین فرضی؛ مجوز واقعی بررسی نشده است.'] };
}
