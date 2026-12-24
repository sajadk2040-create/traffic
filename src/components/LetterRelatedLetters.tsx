import React, { useEffect, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { DemoInlineReference } from '../sim/letterInlineReferenceDemo';
import type { DemoLetterAttachment } from '../sim/letterAttachmentsDemo';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';
import { demoLetterSchema } from './letterEditorSchema';
import { demoInlineReferenceMatches } from './letterInlineReference';

type AddStatus = 'added' | 'duplicate' | 'invalid' | 'full';
type Props = { items: InboxDemoItem[]; currentId: string; document?: JSONContent; references: DemoInlineReference[]; attachments: DemoLetterAttachment[]; onAdd?: (item: InboxDemoItem) => AddStatus; onRemove?: (id: string) => void; onOpen?: (id: string) => void; compact?: boolean };
/** A derived view: never creates, removes or repairs a relationship automatically. */
export function LetterRelatedLetters({ items, currentId, document, references, attachments, onAdd, onRemove, onOpen, compact = false }: Props) {
  const [notice, setNotice] = useState<{ text: string; attachments: DemoLetterAttachment[] } | null>(null);
  useEffect(() => { if (notice && notice.attachments !== attachments) setNotice(null); }, [notice, attachments]);
  const schema = useMemo(() => demoLetterSchema(), []);
  const doc = useMemo<PMNode | null>(() => { try { if (!document) return null; const parsed = schema.nodeFromJSON(document); parsed.check(); return parsed; } catch { return null; } }, [schema, document]);
  const rows = useMemo(() => {
    const byId = new Map<string, { id: string; valid: number; invalid: number; attached: boolean }>();
    const row = (id: string) => { let value = byId.get(id); if (!value) { value = { id, valid: 0, invalid: 0, attached: false }; byId.set(id, value); } return value; };
    references.forEach(ref => { if (ref.targetId && ref.targetId !== currentId) { const entry = row(ref.targetId); if (doc && demoInlineReferenceMatches(doc, ref)) entry.valid++; else entry.invalid++; } });
    attachments.forEach(entry => { if (entry.kind === 'letter' && entry.linkedLetterId && entry.linkedLetterId !== currentId) row(entry.linkedLetterId).attached = true; });
    return [...byId.values()].map(entry => ({ ...entry, item: items.find(item => item.id === entry.id && item.resource.kind === 'letter') }));
  }, [items, currentId, references, attachments, doc]);
  if (!rows.length) return null;
  const action = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-sky-800 disabled:text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  return <section aria-label={compact ? 'نامه‌های مرتبط برای پیوست' : 'نامه‌های مرتبط کارتابل'} className={`rounded-lg border border-slate-200 bg-slate-50 p-2 ${compact ? 'mt-2' : 'mt-3'}`}>
    <p className="text-sm font-bold">{compact ? 'نامه‌های مرتبط در متن و پیوست‌ها' : 'نامه‌های مرتبط کارتابل'}</p>
    <p className="text-xs leading-6 text-slate-600">ارتباط متن و پیوست مستقل‌اند؛ هیچ نامه‌ای خودکار پیوست نمی‌شود. این داده‌ها نمونه‌اند و دسترسی واقعی بررسی نمی‌شود.</p>
    <ul className="space-y-1">{rows.map(row => <li key={row.id} className="space-y-1 rounded border bg-white p-2 text-xs">
      <p className="break-words font-bold">{row.item?.resource.kind === 'letter' ? row.item.resource.subject : 'نامهٔ مرتبط در دسترس نیست'}</p>
      {row.item && <p>شناسه: {row.item.letterId ?? '—'} · شماره ثبت: {row.item.registrationNumber ?? '—'}</p>}
      <p>{row.valid > 0 && `در متن: ${new Intl.NumberFormat('fa-IR').format(row.valid)} مورد · `}{row.attached ? 'پیوست شده' : 'پیوست نشده'}</p>
      {row.invalid > 0 && <p className="text-amber-800">{new Intl.NumberFormat('fa-IR').format(row.invalid)} اتصال متن تغییر کرده یا قابل بررسی نیست؛ در ویرایشگر بازبینی کنید.</p>}
      <div className="flex flex-wrap gap-1">{onOpen && row.item && (row.valid > 0 || row.attached) && <button type="button" className={action} onClick={() => onOpen(row.id)}>باز کردن نامه</button>}
      {onAdd && <button type="button" className={action} disabled={!row.item || row.attached || row.valid === 0} onClick={() => { if (!row.item || !row.valid || row.attached) return; const status = onAdd(row.item); setNotice(status === 'added' ? null : { attachments, text: status === 'duplicate' ? 'این نامه قبلاً پیوست شده است.' : status === 'full' ? 'سقف پیوست‌ها پر شده است.' : 'این نامه قابل انتخاب نیست.' }); }}>{row.attached ? 'پیوست شده ✓' : 'افزودن به پیوست'}</button>}
      {onRemove && row.attached && <button type="button" className={action} aria-label={`حذف پیوست ${row.item?.resource.kind === 'letter' ? row.item.resource.subject : 'نامهٔ در دسترس نیست'}`} onClick={() => { if (window.confirm('این نامه از پیوست‌ها حذف شود؟ متن و اتصال‌های درون نامه باقی می‌مانند.')) onRemove(row.id); }}>حذف از پیوست</button>}</div>
    </li>)}</ul>{notice && notice.attachments === attachments && <p role="status" className="mt-1 text-xs text-slate-700">{notice.text}</p>}
  </section>;
}
