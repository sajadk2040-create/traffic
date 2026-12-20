import type { JSONContent } from '@tiptap/core';
import { countDemoLetterImages } from './letterImageDemo';
import { normalizeDemoPageLayout, type DemoPageLayout } from './letterPageLayoutDemo';
import { jalaliMonthLength } from './scheduledEvents';
import { PROCUREMENT_STAGES } from './procurementCaseDemo';
/** Synthetic display model only. Neither visibility nor actor information authorizes access. */
export type InboxDemoItem = {
  id: string; kind: 'letter' | 'task'; title: string; reference: string; caseLabel: string;
  source: string; date: string; action: string; status: 'needs-action' | 'in-progress';
  sender: string; recipient: string; letterId: string | null; registrationNumber: string | null; registrationDate: string | null; referralDate: string;
  read: string; signed: string; resource: { kind: 'letter'; subject: string; body: string; richBody?: JSONContent; pageLayout?: DemoPageLayout; format?: 'text' | 'image'; draft?: boolean; cc?: string; attachments?: { id: string; name: string; kind: 'file' | 'image' }[] } | { kind: 'task'; stage: string; unit: string; result: string };
};
const sampleStage = PROCUREMENT_STAGES.find(stage => stage.id === 'method')!;
export const inboxDemoItems: InboxDemoItem[] = [
  { id: 'letter-1', kind: 'letter', title: 'نامه فرضی درخواست بررسی خرید', reference: 'نمونه-۱۰۱', caseLabel: 'پرونده خرید خدمات فرضی', source: 'واحد درخواست‌کننده فرضی', date: '۱۴۰۴/۰۳/۱۱', action: 'مشاهده نامه فرضی', status: 'in-progress', sender: 'کارشناس نمونه الف · مسئول نمونه', recipient: 'کارمند نمونه ب · مدیر نمونه', letterId: '۱۲۳۴۵۶', registrationNumber: '۱۴۰۴/۵۶۵۴۶۷', registrationDate: '۱۴۰۴/۰۳/۱۰', referralDate: '۱۴۰۴/۰۳/۱۱', read: 'مشاهده نشده فرضی', signed: 'امضاشده فرضی؛ امضای واقعی وجود ندارد', resource: { kind: 'letter', subject: 'درخواست بررسی خرید خدمات', body: 'نامه ساختگی برای نمایش ارتباط نامه با پرونده؛ سند یا ارسال واقعی وجود ندارد.', attachments: [{ id: 'sample-pdf', name: 'گزارش فرضی.pdf', kind: 'file' }, { id: 'sample-picture', name: 'تصویر فرضی.jpg', kind: 'image' }] } },
  { id: 'letter-draft', kind: 'letter', title: 'پیش‌نویس فرضی درخواست', reference: 'نمونه-۱۰۲', caseLabel: 'پرونده فرضی', source: 'واحد نمونه', date: '۱۴۰۴/۰۳/۱۲', action: 'تکمیل پیش‌نویس فرضی', status: 'in-progress', sender: 'سمت نمونه الف', recipient: 'سمت نمونه ب', letterId: '۱۲۳۴۵۷', registrationNumber: null, registrationDate: null, referralDate: '—', read: 'ثبت مشاهده واقعی وجود ندارد', signed: 'امضانشده فرضی', resource: { kind: 'letter', subject: 'پیش‌نویس فرضی درخواست', body: 'متن ساختگی برای ویرایش نمونه.', format: 'text', draft: true, cc: '' } },
  { id: 'letter-image', kind: 'letter', title: 'نامه تصویری فرضی', reference: 'نمونه-۱۰۳', caseLabel: 'پرونده فرضی تصویری', source: 'واحد نمونه', date: '۱۴۰۴/۰۳/۱۳', action: 'مشاهده تصویر نمایشی', status: 'in-progress', sender: 'سمت نمونه پ', recipient: 'سمت نمونه ت', letterId: '۱۲۳۴۵۸', registrationNumber: null, registrationDate: null, referralDate: '—', read: 'ثبت مشاهده واقعی وجود ندارد', signed: 'امضانشده فرضی', resource: { kind: 'letter', subject: 'نامه تصویری فرضی', body: '', format: 'image', draft: true, cc: '' } },
  { id: 'task-1', kind: 'task', title: 'بررسی روش واگذاری فرضی', reference: 'نمونه-۱۰۱', caseLabel: 'پرونده خرید خدمات فرضی', source: 'واحد معاملات فرضی', date: '۱۴۰۴/۰۳/۱۱', action: 'بررسی انسانی فرضی', status: 'needs-action', sender: 'واحد درخواست‌کننده فرضی', recipient: 'مسئول معاملات فرضی', letterId: null, registrationNumber: null, registrationDate: null, referralDate: '۱۴۰۴/۰۳/۱۱', read: 'مشاهده نشده فرضی', signed: 'در این مرحله امضای واقعی وجود ندارد', resource: { kind: 'task', stage: sampleStage.title, unit: sampleStage.unit, result: sampleStage.result } },
];
export type InboxDemoFilter = { kind: 'all' | InboxDemoItem['kind']; status: 'all' | InboxDemoItem['status']; query: string; sender?: string; recipient?: string; subject?: string; fromDate?: string; toDate?: string };
const normalize = (text: string) => text.trim().toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[\u200c\u200f]/g, ' ');
/** Accepts Persian, Arabic or Latin digits; empty is open-ended, invalid is null. */
export function inboxDemoDate(value: string): number | null {
  const match = normalize(value).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1200 || year > 1600 || month < 1 || month > 12 || day < 1 || day > jalaliMonthLength(year, month)) return null;
  return year * 10000 + month * 100 + day;
}
export function inboxDemoDateError(filter: InboxDemoFilter): string | null {
  const from = filter.fromDate?.trim(), to = filter.toDate?.trim();
  if ((from && inboxDemoDate(from) === null) || (to && inboxDemoDate(to) === null)) return 'تاریخ شمسی معتبر را به شکل ۱۴۰۴/۰۳/۱۱ وارد کنید.';
  if (from && to && inboxDemoDate(from)! > inboxDemoDate(to)!) return 'تاریخ آغاز نباید بعد از تاریخ پایان باشد.';
  return null;
}
export function filterInboxDemo(items: InboxDemoItem[], filter: InboxDemoFilter): InboxDemoItem[] {
  if (inboxDemoDateError(filter)) return [];
  const query = normalize(filter.query), from = filter.fromDate?.trim() ? inboxDemoDate(filter.fromDate) : null, to = filter.toDate?.trim() ? inboxDemoDate(filter.toDate) : null;
  const includes = (value: string, criterion?: string) => !criterion?.trim() || normalize(value).includes(normalize(criterion));
  return items.filter(item => {
    const date = item.registrationDate ? inboxDemoDate(item.registrationDate) : null;
    return (filter.kind === 'all' || item.kind === filter.kind) && (filter.status === 'all' || item.status === filter.status)
      && (!query || normalize(`${item.title} ${item.reference} ${item.letterId ?? ''} ${item.registrationNumber ?? ''} ${item.caseLabel} ${item.source} ${item.date} ${item.action} ${item.sender} ${item.recipient}`).includes(query))
      && includes(item.sender, filter.sender) && includes(item.recipient, filter.recipient) && includes(item.title, filter.subject)
      && (from === null || (date !== null && date >= from)) && (to === null || (date !== null && date <= to));
  });
}

/** Local draft edits only. Signed/registered samples remain unchanged. */
export function editInboxDemoDraft(item: InboxDemoItem, change: { sender: string; recipient: string; subject: string; body: string; cc: string; richBody?: JSONContent; pageLayout?: DemoPageLayout }): InboxDemoItem {
  if (item.resource.kind !== 'letter' || !item.resource.draft || item.registrationNumber !== null || !change.sender.trim() || !change.recipient.trim() || !change.subject.trim()) return item;
  return { ...item, title: change.subject.trim(), sender: change.sender.trim(), recipient: change.recipient.trim(), resource: { ...item.resource, subject: change.subject.trim(), body: item.resource.format === 'image' ? item.resource.body : change.body, richBody: item.resource.format === 'image' ? item.resource.richBody : change.richBody, pageLayout: item.resource.format === 'image' ? item.resource.pageLayout : change.pageLayout ? normalizeDemoPageLayout(change.pageLayout) : item.resource.pageLayout, cc: change.cc.trim() } };
}

/** UI-only sample metadata; never treats the image of a letter itself as an attachment. */
export function inboxDemoIndicators(item: InboxDemoItem): { hasAttachments: boolean; hasImage: boolean; attachmentCount: number } {
  if (item.resource.kind !== 'letter') return { hasAttachments: false, hasImage: false, attachmentCount: 0 };
  const attachments = item.resource.attachments ?? [];
  return { hasAttachments: attachments.length > 0, hasImage: item.resource.format === 'image' || attachments.some(file => file.kind === 'image') || countDemoLetterImages(item.resource.richBody) > 0, attachmentCount: attachments.length };
}
export function inboxDemoCanOpenAttachments(items: InboxDemoItem[], selectedIds: string[]): boolean {
  if (selectedIds.length !== 1) return false;
  const item = items.find(row => row.id === selectedIds[0]);
  return !!item && inboxDemoIndicators(item).hasAttachments;
}

/** Bounded sample image zoom, not a document renderer. */
export function inboxDemoImageZoom(value: number): number {
  return Number.isFinite(value) ? Math.min(200, Math.max(100, Math.round(value / 25) * 25)) : 100;
}
