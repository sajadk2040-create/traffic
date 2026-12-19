import { PROCUREMENT_STAGES } from './procurementCaseDemo';
/** Synthetic display model only. Neither visibility nor actor information authorizes access. */
export type InboxDemoItem = {
  id: string; kind: 'letter' | 'task'; title: string; reference: string; caseLabel: string;
  source: string; date: string; action: string; status: 'needs-action' | 'in-progress';
  read: string; signed: string; resource: { kind: 'letter'; subject: string; body: string } | { kind: 'task'; stage: string; unit: string; result: string };
};
const sampleStage = PROCUREMENT_STAGES.find(stage => stage.id === 'method')!;
export const inboxDemoItems: InboxDemoItem[] = [
  { id: 'letter-1', kind: 'letter', title: 'نامه فرضی درخواست بررسی خرید', reference: 'نمونه-۱۰۱', caseLabel: 'پرونده خرید خدمات فرضی', source: 'واحد درخواست‌کننده فرضی', date: '۱۴۰۴/۰۳/۱۱', action: 'مشاهده نامه فرضی', status: 'in-progress', read: 'مشاهده نشده فرضی', signed: 'وضعیت امضا نامشخص؛ امضای واقعی وجود ندارد', resource: { kind: 'letter', subject: 'درخواست بررسی خرید خدمات', body: 'نامه ساختگی برای نمایش ارتباط نامه با پرونده؛ سند یا ارسال واقعی وجود ندارد.' } },
  { id: 'task-1', kind: 'task', title: 'بررسی روش واگذاری فرضی', reference: 'نمونه-۱۰۱', caseLabel: 'پرونده خرید خدمات فرضی', source: 'واحد معاملات فرضی', date: '۱۴۰۴/۰۳/۱۱', action: 'بررسی انسانی فرضی', status: 'needs-action', read: 'مشاهده نشده فرضی', signed: 'در این مرحله امضای واقعی وجود ندارد', resource: { kind: 'task', stage: sampleStage.title, unit: sampleStage.unit, result: sampleStage.result } },
];
export type InboxDemoFilter = { kind: 'all' | InboxDemoItem['kind']; status: 'all' | InboxDemoItem['status']; query: string };
const normalize = (text: string) => text.trim().toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[\u200c\u200f]/g, ' ');
export function filterInboxDemo(items: InboxDemoItem[], filter: InboxDemoFilter): InboxDemoItem[] {
  const query = normalize(filter.query);
  return items.filter(item => (filter.kind === 'all' || item.kind === filter.kind) && (filter.status === 'all' || item.status === filter.status) && (!query || normalize(`${item.title} ${item.reference} ${item.caseLabel} ${item.source} ${item.date} ${item.action}`).includes(query)));
}
