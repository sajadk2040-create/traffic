import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { DEMO_ATTACHMENT_EXTENSIONS, DEMO_ATTACHMENT_MAX_COUNT, DEMO_ATTACHMENT_MAX_SIZE, DEMO_ATTACHMENT_MAX_TOTAL, addDemoAttachmentLetter, searchDemoAttachmentLetterResults, type DemoLetterAttachment } from '../sim/letterAttachmentsDemo';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';
import type { JSONContent } from '@tiptap/core';
import type { DemoInlineReference } from '../sim/letterInlineReferenceDemo';
const LetterRelatedLetters = React.lazy(() => import('./LetterRelatedLetters').then(module => ({ default: module.LetterRelatedLetters })));


type Props = { value: DemoLetterAttachment[]; onChange: (value: DemoLetterAttachment[]) => void; has: boolean; onHasChange: (value: boolean) => void; items: InboxDemoItem[]; currentId: string; document?: JSONContent; references?: DemoInlineReference[] };
/** Temporary in-memory demonstration; no file is sent to a server. */
export function LetterAttachmentsEditor({ value, onChange, has, onHasChange, items, currentId, document: content, references = [] }: Props) {
  const [open, setOpen] = useState(false), [expanded, setExpanded] = useState(false), [searching, setSearching] = useState(false), [query, setQuery] = useState('');
  const [notice, setNotice] = useState<{ text: string; value: DemoLetterAttachment[] } | null>(null);
  useEffect(() => { if (notice && notice.value !== value) setNotice(null); }, [notice, value]);
  const root = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null), toggle = useRef<HTMLButtonElement>(null), valueRef = useRef(value);
  valueRef.current = value;
  const panelId = useId(), fileAction = useRef<HTMLButtonElement>(null), focusPanel = useRef(false);
  useEffect(() => { if (expanded && focusPanel.current) { focusPanel.current = false; fileAction.current?.focus(); } }, [expanded]);
  const update = (next: DemoLetterAttachment[]) => { valueRef.current = next; onChange(next); };
  const close = (restoreFocus = false) => { setOpen(false); setExpanded(false); if (restoreFocus) toggle.current?.focus(); };
  useEffect(() => {
    if (!open && !expanded) return;
    // Native file choosers do not dispatch a pointerdown into this document;
    // only a click in the document outside the whole control closes it.
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setExpanded(false); } };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, expanded]);
  const select = (next: boolean) => {
    if (!next && valueRef.current.length && !window.confirm('با انتخاب «ندارد»، پیوست‌های انتخاب‌شده از این نامه حذف می‌شوند. ادامه می‌دهید؟')) return;
    if (!next) { update([]); setSearching(false); setQuery(''); }
    onHasChange(next); setOpen(false); focusPanel.current = next; setExpanded(next); setNotice(null);
    if (!next) toggle.current?.focus();
  };
  const searchResults = searchDemoAttachmentLetterResults(items, currentId, query);
  const results = searchResults.items;
  const addFiles = (files: File[]) => {
    if (!files.length) return;
    const next = [...valueRef.current]; const rejected: Record<string, number> = {};
    const reject = (reason: string) => { rejected[reason] = (rejected[reason] ?? 0) + 1; };
    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!file.name.trim() || file.name.length > 255 || !DEMO_ATTACHMENT_EXTENSIONS.includes(ext)) { reject('نام یا نوع نامجاز'); continue; }
      if (file.size <= 0 || file.size > DEMO_ATTACHMENT_MAX_SIZE) { reject('فایل خالی یا بیش از ۱۰ مگابایت'); continue; }
      if (next.some(entry => entry.file && entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) { reject('فایل تکراری'); continue; }
      if (next.length >= DEMO_ATTACHMENT_MAX_COUNT) { reject('سقف تعداد پیوست'); continue; }
      if (next.reduce((sum, entry) => sum + (entry.size ?? 0), 0) + file.size > DEMO_ATTACHMENT_MAX_TOTAL) { reject('سقف حجم کل'); continue; }
      next.push({ id: `local:${Date.now()}:${Math.random().toString(36).slice(2)}`, name: file.name, kind: ['jpg', 'jpeg', 'png', 'tif', 'tiff'].includes(ext) ? 'image' : 'file', size: file.size, file });
    }
    const added = next.length - valueRef.current.length;
    update(next);
    const reasons = Object.entries(rejected).map(([reason, count]) => `${reason}: ${new Intl.NumberFormat('fa-IR').format(count)}`).join('؛ ');
    setNotice({ text: `${new Intl.NumberFormat('fa-IR').format(added)} فایل اضافه شد.${reasons ? ` اضافه‌نشده‌ها — ${reasons}.` : ''} فایل‌ها موقتی‌اند و با ثبت نامه در حافظه صفحه نگهداری می‌شوند.`, value: next });
  };
  const addLetter = (item: InboxDemoItem) => {
    const result = addDemoAttachmentLetter(valueRef.current, item, currentId);
    if (result.status === 'added') { update(result.value); setNotice({ text: `«${item.title}» انتخاب شد؛ تغییرات با ثبت نامه نگهداری می‌شوند.`, value: result.value }); }
    else setNotice({ text: result.status === 'duplicate' ? 'این نامه قبلاً انتخاب شده است.' : result.status === 'full' ? 'سقف پیوست‌ها پر شده است.' : 'این نامه قابل انتخاب نیست.', value: valueRef.current });
    return result.status;
  };
  const action = 'min-h-[44px] rounded px-2 text-sm text-sky-800 underline hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  return <div ref={root} className="relative px-4 py-2 text-sm text-slate-500" onKeyDown={event => { if (event.key === 'Escape' && (open || expanded)) { event.preventDefault(); event.stopPropagation(); close(true); } }}>
    <div className="relative inline-flex items-center gap-1"><span>پیوست:</span><button ref={toggle} type="button" aria-expanded={open || expanded} aria-controls={panelId} className="min-h-[44px] px-1 text-slate-500 hover:text-sky-800 hover:underline focus-visible:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={() => { if (has) setExpanded(!expanded); else setOpen(!open); }}>{has ? 'دارد' : 'ندارد'}</button>
      {open && !has && <div id={panelId} role="group" aria-label="وضعیت پیوست" className="absolute right-12 top-full z-30 w-28 rounded border bg-white p-1 shadow-lg"><button type="button" className={`${action} block w-full text-right`} onClick={() => select(false)}>ندارد</button><button type="button" className={`${action} block w-full text-right`} onClick={() => select(true)}>دارد</button></div>}
    </div>
    {has && expanded && <div id={panelId} role="region" aria-label="ویرایش پیوست‌های نامه" className="absolute right-4 top-full z-30 max-h-[min(28rem,65vh)] w-[min(26rem,90%)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 text-slate-700 shadow-lg">
      <div className="flex items-center justify-between gap-2"><span className="font-bold">پیوست‌ها ({value.length})</span><button type="button" className="grid min-h-[44px] min-w-[44px] place-items-center rounded hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" aria-label="بستن ویرایش پیوست‌ها" onClick={() => close(true)}><X size={18} aria-hidden="true" /></button></div>
      <div className="flex flex-wrap gap-2"><button ref={fileAction} type="button" className={action} onClick={() => fileInput.current?.click()}>فایل از سیستم</button><input ref={fileInput} type="file" hidden multiple accept=".pdf,.xls,.xlsx,.jpg,.jpeg,.png,.tif,.tiff,.zip,.docx" onChange={event => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} /><button type="button" className={action} aria-expanded={searching} onClick={() => setSearching(!searching)}>جست‌وجوی نامه</button></div>
      {(references.length > 0 || value.some(entry => entry.kind === 'letter' && !!entry.linkedLetterId)) && <React.Suspense fallback={<p role="status" className="text-xs">در حال آماده‌سازی نامه‌های مرتبط…</p>}><LetterRelatedLetters compact items={items} currentId={currentId} document={content} references={references} attachments={value} onAdd={addLetter} /></React.Suspense>}
      <p className="text-xs leading-5">فایل‌ها فقط در حافظه این صفحه‌اند، بدون ارسال یا ذخیره دائمی. هر فایل حداکثر ۱۰ مگابایت، مجموع ۴۰ مگابایت و حداکثر ۱۰ پیوست.</p>
      <p className="mt-1 text-xs leading-5 text-slate-700" aria-label="ظرفیت پیوست‌ها">تعداد: {new Intl.NumberFormat('fa-IR').format(value.length)} از {new Intl.NumberFormat('fa-IR').format(DEMO_ATTACHMENT_MAX_COUNT)} پیوست · حجم: {new Intl.NumberFormat('fa-IR').format(Math.ceil(value.reduce((sum, entry) => sum + (entry.size ?? 0), 0) / 1024))} از {new Intl.NumberFormat('fa-IR').format(DEMO_ATTACHMENT_MAX_TOTAL / 1024)} کیلوبایت (گرد شده به بالا). نامه‌های پیوندی در تعداد حساب می‌شوند و حجمی ندارند.</p>
      {searching && <div className="mt-2"><label className="block text-xs font-bold">شناسه، شماره ثبت یا موضوع نامه فرضی<input className="mt-1 block min-h-[44px] w-full rounded border bg-white p-2 text-sm font-normal" value={query} maxLength={100} onChange={event => setQuery(event.currentTarget.value)} /></label><p className="mt-1 text-xs">داده و دسترسی‌ها نمونه‌اند؛ کنترل دسترسی واقعی وجود ندارد.</p>{query.trim() && <ul className="mt-1 max-h-48 overflow-auto rounded border bg-white">{results.map(item => {
        if (item.resource.kind !== 'letter') return null;
        const chosen = value.some(entry => entry.linkedLetterId === item.id);
        return <li key={item.id} className="flex items-center gap-2 border-b p-2 last:border-0"><span className="min-w-0 flex-1 break-words text-sm">{item.resource.subject}<span className="block text-xs text-slate-500">شناسه: {item.letterId ?? '—'} · شماره ثبت: {item.registrationNumber ?? '—'}</span></span><button type="button" className={`${action} shrink-0 disabled:text-teal-800 disabled:no-underline`} disabled={chosen} aria-label={chosen ? `${item.resource.subject} انتخاب شد` : `افزودن ${item.resource.subject} به پیوست`} onClick={() => addLetter(item)}>{chosen ? 'انتخاب شد ✓' : 'افزودن'}</button></li>;
      })}{!results.length && <li className="p-2 text-xs">نتیجه‌ای یافت نشد.</li>}</ul>}{searchResults.truncated && <p role="status" className="mt-1 text-xs text-amber-800">فقط ۲۰ نتیجهٔ نخست نمایش داده شد؛ برای یافتن نامه، جست‌وجو را دقیق‌تر کنید.</p>}</div>}
      {!!value.length && <ul className="mt-2 space-y-1" aria-label="پیوست‌های انتخاب‌شده">{value.map(entry => <li key={entry.id} className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1 break-words">{entry.name} · {entry.kind === 'letter' ? 'پیوند نامه فرضی' : entry.file ? `فایل محلی · ${Math.ceil((entry.size ?? 0) / 1024)} کیلوبایت` : 'پیوست نمایشی'}</span><button type="button" className="min-h-[44px] px-2 text-red-800 underline" aria-label={`حذف ${entry.name}`} onClick={() => { const next = valueRef.current.filter(item => item.id !== entry.id); update(next); setNotice({ text: `«${entry.name}» از پیوست‌ها حذف شد؛ برای نگهداری تغییرات نامه را ثبت کنید.`, value: next }); }}>حذف</button></li>)}</ul>}
      <button type="button" className={`${action} mt-2 text-slate-600`} onClick={() => select(false)}>تغییر وضعیت به ندارد</button>
      <p className="mt-1 text-xs text-slate-600">بستن این بخش، پیوست‌ها را حذف یا ثبت نهایی نمی‌کند؛ برای نگهداری تغییرات، نامه را ثبت کنید.</p>
      {notice && notice.value === value && <p role="status" className="mt-1 text-xs text-amber-800">{notice.text}</p>}
    </div>}
  </div>;
}
