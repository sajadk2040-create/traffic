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
