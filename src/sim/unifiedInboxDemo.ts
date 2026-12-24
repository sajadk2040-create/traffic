import { validDemoInlineReferences, type DemoInlineReference } from './letterInlineReferenceDemo';
import { demoAttachmentKey, validDemoAttachments, type DemoLetterAttachment } from './letterAttachmentsDemo';
import type { JSONContent } from '@tiptap/core';
import { validDemoReferenceIds } from './letterReferencesDemo';
import { demoLegacyRecipients, demoRecipientSummary, demoRecipientsValid, type DemoRecipient } from './letterRecipientsDemo';
import { demoDirectorySelectionValid, emptyDemoDirectorySelection, type DemoDirectorySelection } from './letterDirectoryDemo';
import { normalizeDemoLetterStructure, type DemoLetterStructure } from './letterStructureDemo';
import { countDemoLetterImages } from './letterImageDemo';
import { normalizeDemoPageLayout, demoPageLayoutKey, type DemoPageLayout } from './letterPageLayoutDemo';
import { jalaliMonthLength } from './scheduledEvents';
import { PROCUREMENT_STAGES } from './procurementCaseDemo';
/** Synthetic display model only. Neither visibility nor actor information authorizes access. */
export type InboxDemoItem = {
  id: string; kind: 'letter' | 'task'; title: string; reference: string; caseLabel: string;
  source: string; date: string; action: string; status: 'needs-action' | 'in-progress';
  sender: string; recipient: string; letterId: string | null; registrationNumber: string | null; registrationDate: string | null; referralDate: string;
  read: string; signed: string; signatureDemo?: { state: 'signed' | 'awaiting-resign'; signerId: string; signerName: string; events: { type: 'edit' | 'resign'; actor: string; at: string; reason?: string; invalidated: boolean }[] }; resource: { kind: 'letter'; subject: string; body: string; richBody?: JSONContent; pageLayout?: DemoPageLayout; structure?: DemoLetterStructure; directorySelection?: DemoDirectorySelection; recipients?: DemoRecipient[]; linkedReferences?: string[]; inlineReferences?: DemoInlineReference[]; format?: 'text' | 'image'; draft?: boolean; cc?: string; attachments?: DemoLetterAttachment[] } | { kind: 'task'; stage: string; unit: string; result: string };
};
const sampleStage = PROCUREMENT_STAGES.find(stage => stage.id === 'method')!;
export const inboxDemoItems: InboxDemoItem[] = [
  { id: 'letter-1', kind: 'letter', title: 'نامه فرضی درخواست بررسی خرید', reference: 'نمونه-۱۰۱', caseLabel: 'پرونده خرید خدمات فرضی', source: 'واحد درخواست‌کننده فرضی', date: '۱۴۰۴/۰۳/۱۱', action: 'مشاهده نامه فرضی', status: 'in-progress', sender: 'کارشناس نمونه الف · مسئول نمونه', recipient: 'کارمند نمونه ب · مدیر نمونه', letterId: '۱۲۳۴۵۶', registrationNumber: '۱۴۰۴/۵۶۵۴۶۷', registrationDate: '۱۴۰۴/۰۳/۱۰', referralDate: '۱۴۰۴/۰۳/۱۱', read: 'مشاهده نشده فرضی', signed: 'امضاشده فرضی؛ امضای واقعی وجود ندارد', signatureDemo: { state: 'signed', signerId: 'sample-signer', signerName: 'امضاکننده نمونه الف', events: [] }, resource: { kind: 'letter', subject: 'درخواست بررسی خرید خدمات', body: 'نامه ساختگی برای نمایش ارتباط نامه با پرونده؛ سند یا ارسال واقعی وجود ندارد.', attachments: [{ id: 'sample-pdf', name: 'گزارش فرضی.pdf', kind: 'file' }, { id: 'sample-picture', name: 'تصویر فرضی.jpg', kind: 'image' }] } },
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
export function editInboxDemoDraft(item: InboxDemoItem, change: { sender: string; recipient: string; subject: string; body: string; cc: string; richBody?: JSONContent; pageLayout?: DemoPageLayout; structure?: DemoLetterStructure; directorySelection?: DemoDirectorySelection; recipients?: DemoRecipient[]; linkedReferences?: string[]; inlineReferences?: DemoInlineReference[]; attachments?: DemoLetterAttachment[] }): InboxDemoItem {
  if (item.resource.kind !== 'letter' || !item.resource.draft || item.registrationNumber !== null || !change.sender.trim() || !change.recipient.trim() || !change.subject.trim() || (change.directorySelection && !demoDirectorySelectionValid(change.directorySelection, change.sender, change.recipient, change.cc))) return item;
  if (change.attachments && !validDemoAttachments(change.attachments, item.id)) return item;
  if (change.linkedReferences && !validDemoReferenceIds(change.linkedReferences)) return item;
  if (change.inlineReferences && !validDemoInlineReferences(change.inlineReferences, item.id)) return item;
  if (change.recipients && (!change.directorySelection || !demoRecipientsValid(change.recipients, change.directorySelection) || demoRecipientSummary(change.recipients) !== change.recipient.trim())) return item;
  return { ...item, title: change.subject.trim(), sender: change.sender.trim(), recipient: change.recipient.trim(), resource: { ...item.resource, subject: change.subject.trim(), body: item.resource.format === 'image' ? item.resource.body : change.body, richBody: item.resource.format === 'image' ? item.resource.richBody : change.richBody, pageLayout: item.resource.format === 'image' ? item.resource.pageLayout : change.pageLayout ? normalizeDemoPageLayout(change.pageLayout) : item.resource.pageLayout, directorySelection: change.directorySelection ?? item.resource.directorySelection, recipients: change.recipients ?? item.resource.recipients, linkedReferences: change.linkedReferences ?? item.resource.linkedReferences, inlineReferences: change.inlineReferences ?? item.resource.inlineReferences, attachments: change.attachments ?? item.resource.attachments, structure: item.resource.format === 'image' ? item.resource.structure : change.structure ? normalizeDemoLetterStructure(change.structure) : item.resource.structure, cc: change.cc.trim() } };
}

export const DEMO_EDITOR_ACTOR = 'ویرایشگر نمونه';
export const DEMO_SIGNER_ID = 'sample-signer';
type DemoLetterChange = { sender: string; recipient: string; subject: string; body: string; cc: string; richBody?: JSONContent; pageLayout?: DemoPageLayout; structure?: DemoLetterStructure; directorySelection?: DemoDirectorySelection; recipients?: DemoRecipient[]; linkedReferences?: string[]; inlineReferences?: DemoInlineReference[]; attachments?: DemoLetterAttachment[] };
// Only strips ProseMirror's empty/default fields; meaningful marks and attributes remain.
function comparableDocument(node: JSONContent): unknown {
  const attrs = Object.fromEntries(Object.entries(node.attrs ?? {}).filter(([, value]) => value !== null && value !== undefined));
  return { type: node.type, ...(node.text !== undefined ? { text: node.text } : {}), ...(Object.keys(attrs).length ? { attrs } : {}), ...(node.marks?.length ? { marks: node.marks } : {}), ...(node.content?.length ? { content: node.content.map(comparableDocument) } : {}) };
}
function documentKey(body: string, richBody?: JSONContent): string {
  const doc = richBody ?? { type: 'doc', content: body.split('\n').map(text => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })) };
  return JSON.stringify(comparableDocument(doc));
}
/** Simulated audit only: no authority, persistent storage, real signature or old document snapshot. */
export function editSignedInboxDemo(item: InboxDemoItem, change: DemoLetterChange, reason: string, at: string): InboxDemoItem {
  if (item.resource.kind !== 'letter' || item.resource.format === 'image' || !item.signatureDemo || !change.sender.trim() || !change.recipient.trim() || !change.subject.trim() || !Number.isFinite(Date.parse(at)) || (change.directorySelection && !demoDirectorySelectionValid(change.directorySelection, change.sender, change.recipient, change.cc))) return item;
  const old = item.resource;
  if (change.attachments && !validDemoAttachments(change.attachments, item.id)) return item;
  if (change.linkedReferences && !validDemoReferenceIds(change.linkedReferences)) return item;
  if (change.inlineReferences && !validDemoInlineReferences(change.inlineReferences, item.id)) return item;
  if (change.recipients && (!change.directorySelection || !demoRecipientsValid(change.recipients, change.directorySelection) || demoRecipientSummary(change.recipients) !== change.recipient.trim())) return item;
  if (item.sender === change.sender.trim() && item.recipient === change.recipient.trim() && old.subject === change.subject.trim() && (old.cc ?? '') === change.cc.trim() && documentKey(old.body, old.richBody) === documentKey(change.body, change.richBody) && demoPageLayoutKey(old.pageLayout) === demoPageLayoutKey(change.pageLayout ?? old.pageLayout) && JSON.stringify(normalizeDemoLetterStructure(old.structure)) === JSON.stringify(normalizeDemoLetterStructure(change.structure ?? old.structure)) && JSON.stringify(change.directorySelection ?? old.directorySelection ?? emptyDemoDirectorySelection()) === JSON.stringify(change.recipients ? { ...(old.directorySelection ?? emptyDemoDirectorySelection()), recipientId: null } : old.directorySelection ?? emptyDemoDirectorySelection()) && JSON.stringify(change.recipients ?? old.recipients ?? demoLegacyRecipients(item.recipient, old.directorySelection?.recipientId ?? null, normalizeDemoLetterStructure(old.structure).recipientRole)) === JSON.stringify(old.recipients ?? demoLegacyRecipients(item.recipient, old.directorySelection?.recipientId ?? null, normalizeDemoLetterStructure(old.structure).recipientRole)) && JSON.stringify(change.linkedReferences ?? old.linkedReferences ?? []) === JSON.stringify(old.linkedReferences ?? []) && JSON.stringify(change.inlineReferences ?? old.inlineReferences ?? []) === JSON.stringify(old.inlineReferences ?? []) && demoAttachmentKey(change.attachments ?? old.attachments) === demoAttachmentKey(old.attachments)) return item;
  const invalidated = item.signatureDemo.state === 'signed';
  return { ...item, title: change.subject.trim(), sender: change.sender.trim(), recipient: change.recipient.trim(), signed: 'امضای فرضی لغو شده؛ در انتظار امضای مجدد', action: 'در انتظار امضای مجدد فرضی', signatureDemo: { ...item.signatureDemo, state: 'awaiting-resign', events: [...item.signatureDemo.events, { type: 'edit', actor: DEMO_EDITOR_ACTOR, at, ...(reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}), invalidated }] }, resource: { ...old, subject: change.subject.trim(), body: change.body, richBody: change.richBody, pageLayout: normalizeDemoPageLayout(change.pageLayout ?? old.pageLayout), structure: change.structure ? normalizeDemoLetterStructure(change.structure) : old.structure, directorySelection: change.directorySelection ?? old.directorySelection, recipients: change.recipients ?? old.recipients, linkedReferences: change.linkedReferences ?? old.linkedReferences, inlineReferences: change.inlineReferences ?? old.inlineReferences, attachments: change.attachments ?? old.attachments, cc: change.cc.trim() } };
}
export function resignInboxDemo(item: InboxDemoItem, signerId: string, at: string): InboxDemoItem {
  const signature = item.signatureDemo;
  if (item.resource.kind !== 'letter' || !signature || signature.state !== 'awaiting-resign' || signature.signerId !== signerId || !Number.isFinite(Date.parse(at))) return item;
  return { ...item, signed: 'امضاشده فرضی؛ امضای واقعی وجود ندارد', action: 'مشاهده نامه فرضی', signatureDemo: { ...signature, state: 'signed', events: [...signature.events, { type: 'resign', actor: signature.signerName, at, invalidated: false }] } };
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
