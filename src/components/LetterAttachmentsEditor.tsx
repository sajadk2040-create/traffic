import React, { useEffect, useRef, useState } from 'react';
import { DEMO_ATTACHMENT_MAX_COUNT, DEMO_ATTACHMENT_MAX_TOTAL, demoAttachmentFileAllowed, searchDemoAttachmentLetters, type DemoLetterAttachment } from '../sim/letterAttachmentsDemo';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';

type Props = { value: DemoLetterAttachment[]; onChange: (value: DemoLetterAttachment[]) => void; has: boolean; onHasChange: (value: boolean) => void; items: InboxDemoItem[]; currentId: string };
/** Temporary in-memory demonstration; no file is sent to a server. */
export function LetterAttachmentsEditor({ value, onChange, has, onHasChange, items, currentId }: Props) {
  const [open, setOpen] = useState(false), [searching, setSearching] = useState(false), [query, setQuery] = useState(''), [notice, setNotice] = useState('');
  const menu = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null), toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); };
    const focusOutside = (event: FocusEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', focusOutside, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', focusOutside, true); };
  }, [open]);
  const select = (next: boolean) => {
    if (!next && value.length && !window.confirm('با انتخاب «ندارد»، پیوست‌های انتخاب‌شده از این نامه حذف می‌شوند. ادامه می‌دهید؟')) { setOpen(false); return; }
    if (!next) { onChange([]); setSearching(false); setQuery(''); }
    onHasChange(next); setOpen(false); setNotice(''); toggle.current?.focus();
  };
  const results = searchDemoAttachmentLetters(items, currentId, query);
  const addFiles = (files: File[]) => {
    let next = [...value], rejected = 0;
    for (const file of files) {
      if (!demoAttachmentFileAllowed(file) || next.length >= DEMO_ATTACHMENT_MAX_COUNT || next.reduce((sum, entry) => sum + (entry.size ?? 0), 0) + file.size > DEMO_ATTACHMENT_MAX_TOTAL || next.some(entry => entry.file && entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) { rejected++; continue; }
      const ext = file.name.split('.').pop()?.toLowerCase();
      next.push({ id: `local:${Date.now()}:${Math.random().toString(36).slice(2)}`, name: file.name, kind: ['jpg', 'jpeg', 'png', 'tif', 'tiff'].includes(ext ?? '') ? 'image' : 'file', size: file.size, file });
    }
    onChange(next); setNotice(rejected ? `${rejected} فایل اضافه نشد؛ نوع، حجم، تکراری‌بودن یا سقف پیوست را بررسی کنید.` : 'فایل‌ها فقط در حافظه همین صفحه نگهداری می‌شوند؛ بارگذاری به سرور انجام نشده است.');
  };
  const addLetter = (item: InboxDemoItem) => {
    if (item.resource.kind !== 'letter' || item.id === currentId || value.some(entry => entry.linkedLetterId === item.id) || value.length >= DEMO_ATTACHMENT_MAX_COUNT) { setNotice('نامه تکراری است یا سقف پیوست‌ها پر شده است.'); return; }
    onChange([...value, { id: `letter:${item.id}`, name: item.resource.subject, kind: 'letter', linkedLetterId: item.id }]); setNotice('پیوند نمونه اضافه شد؛ نسخه‌ای از نامه ذخیره نشده است.');
  };
  const option = 'block min-h-[40px] w-full px-3 text-right text-sm hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  return <div className="px-4 py-2 text-sm text-slate-500" onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); toggle.current?.focus(); } }}>
    <div ref={menu} className="relative inline-flex items-center gap-1"><span>پیوست:</span><button ref={toggle} type="button" aria-haspopup="listbox" aria-expanded={open} className="min-h-[44px] px-1 text-slate-500 hover:text-sky-800 hover:underline focus-visible:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={() => setOpen(!open)}>{has ? 'دارد' : 'ندارد'}</button>{open && <div role="listbox" aria-label="وضعیت پیوست" className="absolute right-12 top-full z-30 w-28 rounded border bg-white p-1 shadow-lg"><button type="button" role="option" aria-selected={!has} className={option} onClick={() => select(false)}>ندارد</button><button type="button" role="option" aria-selected={has} className={option} onClick={() => select(true)}>دارد</button></div>}</div>
    {has && <div className="mt-1 text-slate-700"><div className="flex flex-wrap gap-2"><button type="button" className="min-h-[44px] px-1 text-sky-800 underline" onClick={() => fileInput.current?.click()}>بارگذاری از سیستم</button><input ref={fileInput} type="file" hidden multiple accept=".pdf,.xls,.xlsx,.jpg,.jpeg,.png,.tif,.tiff" onChange={event => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} /><button type="button" className="min-h-[44px] px-1 text-sky-800 underline" aria-expanded={searching} onClick={() => setSearching(!searching)}>جست‌وجوی نامه</button></div>
      <p className="text-xs leading-5">نمونه محلی: فایل‌ها حداکثر ۱۰ مگابایت، مجموع ۴۰ مگابایت و حداکثر ۱۰ پیوست؛ بدون ذخیره دائمی یا ارسال.</p>
      {searching && <div className="mt-2 max-w-md"><label className="block text-xs font-bold">شناسه، شماره ثبت یا موضوع نامه فرضی<input className="mt-1 block min-h-[44px] w-full rounded border bg-white p-2 text-sm font-normal" value={query} maxLength={100} onChange={event => setQuery(event.currentTarget.value)} /></label><p className="mt-1 text-xs">داده و دسترسی‌ها نمونه‌اند؛ کنترل دسترسی واقعی وجود ندارد.</p>{query.trim() && <ul className="mt-1 max-h-48 overflow-auto rounded border bg-white">{results.map(item => item.resource.kind === 'letter' && <li key={item.id}><button type="button" className={option} onClick={() => addLetter(item)}>{item.resource.subject}<span className="block text-xs text-slate-500">شناسه: {item.letterId ?? '—'} · شماره ثبت: {item.registrationNumber ?? '—'}</span></button></li>)}{!results.length && <li className="p-2 text-xs">نتیجه‌ای یافت نشد.</li>}</ul>}</div>}
      {!!value.length && <ul className="mt-2 space-y-1">{value.map(entry => <li key={entry.id} className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1 break-words">{entry.name} · {entry.kind === 'letter' ? 'پیوند نامه فرضی' : entry.file ? `فایل محلی · ${Math.ceil((entry.size ?? 0) / 1024)} کیلوبایت` : 'پیوست نمایشی'}</span><button type="button" className="min-h-[44px] px-2 text-red-800 underline" aria-label={`حذف ${entry.name}`} onClick={() => onChange(value.filter(item => item.id !== entry.id))}>حذف</button></li>)}</ul>}
    </div>}{notice && <p role="status" className="mt-1 text-xs text-amber-800">{notice}</p>}
  </div>;
}
