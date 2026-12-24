/** Fixed fictional events. Filtering is presentation only, never authorization. */
export type DemoOversightEvent = { id: string; contractId: string; date: string; actor: string; recipient: string; action: string };
export const CONTRACT_OVERSIGHT_EVENTS: DemoOversightEvent[] = [
  { id: 'e1', contractId: 'c1', date: '۱۴۰۴/۰۲/۰۸', actor: 'پیمانکار نمونه', recipient: 'ناظر نمونه', action: 'ارسال صورت‌وضعیت فرضی برای بررسی' },
  { id: 'e2', contractId: 'c1', date: '۱۴۰۴/۰۲/۱۰', actor: 'ناظر نمونه', recipient: 'پیمانکار نمونه', action: 'درخواست توضیح درباره مدارک فرضی' },
  { id: 'e3', contractId: 'c1', date: '۱۴۰۴/۰۲/۱۲', actor: 'پیمانکار نمونه', recipient: 'ناظر نمونه', action: 'ارسال پاسخ فرضی' },
  { id: 'e4', contractId: 'c3', date: '۱۴۰۴/۰۲/۰۹', actor: 'پیمانکار نمونه', recipient: 'ناظر حوزه حمل‌ونقل فرضی', action: 'ارسال صورت‌وضعیت فرضی' },
  { id: 'e5', contractId: 'c3', date: '۱۴۰۴/۰۲/۱۴', actor: 'مسئول واحد فرضی', recipient: 'مالی حوزه فرضی', action: 'ارجاع برای بررسی مالی فرضی' },
];
export function filterDemoOversightEvents(events: DemoOversightEvent[], visibleContractIds: string[], selectedContract: string): DemoOversightEvent[] {
  const visible = new Set(visibleContractIds);
  return events.filter(e => visible.has(e.contractId) && (selectedContract === '' || e.contractId === selectedContract));
}

/** Curated illustrative details, not original letters, files, live status or permissions. */
export type DemoOversightDetail = { subject: string; text: string; status: string; due: string; response: string; related: string[]; document: string; version: string; time: string };
export const CONTRACT_OVERSIGHT_DETAILS: Record<string, DemoOversightDetail> = {
  e1: { subject: 'ارسال صورت‌وضعیت فرضی', text: 'پیمانکار نمونه درخواست بررسی صورت‌وضعیت فرضی را ارائه کرد.', status: 'برای توضیح به پیمانکار بازگشته است', due: 'در نمونه تعیین نشده', response: 'درخواست توضیح ناظر در رویداد بعدی نمونه ثبت شده است.', related: ['e2'], document: 'صورت‌وضعیت فرضی؛ فایل یا سند واقعی وجود ندارد.', version: 'نسخه نمونه ۱؛ سابقه اصلاح در این مثال موجود نیست.', time: '۰۹:۰۰' },
  e2: { subject: 'درخواست تکمیل توضیح', text: 'ناظر نمونه توضیح درباره مبنای مقدار درج‌شده در صورت‌وضعیت فرضی را درخواست کرد.', status: 'پاسخ فرضی دریافت شده؛ در انتظار بررسی ناظر', due: '۱۴۰۴/۰۲/۱۵', response: 'پیمانکار نمونه در ۱۴۰۴/۰۲/۱۲ پاسخ فرضی ارسال کرد.', related: ['e1', 'e3'], document: 'ارجاع به صورت‌وضعیت فرضی؛ پیوست واقعی وجود ندارد.', version: 'نسخه نمونه ۱؛ سابقه اصلاح در این مثال موجود نیست.', time: '۱۰:۳۰' },
  e3: { subject: 'پاسخ به درخواست ناظر', text: 'پیمانکار نمونه اعلام کرد مقدار کار بر اساس برآورد فرضی صورت‌وضعیت درج شده است.', status: 'در انتظار بررسی ناظر نمونه', due: 'در نمونه تعیین نشده', response: 'نتیجه بررسی پاسخ در این سناریو ثبت نشده است.', related: ['e2'], document: 'پاسخ فرضی؛ پیوست واقعی وجود ندارد.', version: 'نسخه نمونه ۱؛ سابقه اصلاح در این مثال موجود نیست.', time: '۱۴:۰۰' },
  e4: { subject: 'ارسال صورت‌وضعیت نمونه حمل‌ونقل', text: 'پیمانکار نمونه صورت‌وضعیت فرضی را برای ناظر حوزه ارسال کرد.', status: 'رویداد مالی بعدی در سناریو ثبت شده است', due: 'در نمونه تعیین نشده', response: 'نتیجه بررسی فنی در این نمونه مشخص نشده است.', related: ['e5'], document: 'صورت‌وضعیت فرضی؛ پیوست واقعی وجود ندارد.', version: 'نسخه نمونه ۱؛ سابقه اصلاح در این مثال موجود نیست.', time: '۰۸:۳۰' },
  e5: { subject: 'ارجاع به بررسی مالی نمونه', text: 'مسئول واحد فرضی پرونده را برای بررسی مالی فرضی ارجاع کرد.', status: 'در انتظار بررسی مالی فرضی', due: 'در نمونه تعیین نشده', response: 'پاسخ مالی در این خط زمانی ثبت نشده است.', related: ['e4'], document: 'ارجاع فرضی؛ سند یا پیوست واقعی وجود ندارد.', version: 'نسخه نمونه ۱؛ سابقه اصلاح در این مثال موجود نیست.', time: '۱۱:۰۰' },
};
export const CONTRACT_OVERSIGHT_SUMMARIES: Record<string, { holder: string; next: string; due: string; returns: string }> = {
  c1: { holder: 'ناظر نمونه', next: 'بررسی پاسخ فرضی پیمانکار', due: 'برای بررسی بعدی مشخص نشده', returns: 'یک درخواست توضیح فرضی' },
  c3: { holder: 'مالی حوزه فرضی', next: 'بررسی ارجاع مالی فرضی', due: 'مشخص نشده', returns: 'در این سناریو ثبت نشده' },
};
