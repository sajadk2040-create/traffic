import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { JSONContent } from '@tiptap/core';
import { LetterPageSetupDemo, LetterPagePreviewDemo, LetterPagePreviewToggleDemo } from './LetterPageLayoutDemo';
import { normalizeDemoPageLayout } from '../sim/letterPageLayoutDemo';
import { INBOX_DRAG_GHOST_Z_INDEX } from '../utils/inboxLayers';
import { CheckCircle2, ClipboardList, Clock3, FileText, Inbox, Plus, Search, SlidersHorizontal, X, Send, PenTool, Paperclip, History, Info, FolderOpen, ChevronUp, ChevronDown, Mail, RotateCcw, Image as ImageIcon, ZoomIn, ZoomOut } from 'lucide-react';
import { INBOX_COLUMNS, INBOX_COLUMN_MIN_WIDTH, INBOX_COLUMN_MAX_WIDTH, INBOX_CHECKBOX_WIDTH, INBOX_ROW_NUMBER_WIDTH, clampInboxWidth, defaultInboxLayout, normalizeInboxLayout, moveInboxColumn, previewInboxColumn, sortInboxItems, type InboxColumn, type InboxLayout, type InboxSort } from '../sim/inboxTableLayout';
import { initialDemoReferrals, openDemoReferral, markDemoReferralUnread, demoInboxRowTone, type DemoReferral } from '../sim/inboxReferralDemo';
import { filterInboxDemo, inboxDemoDateError, inboxDemoItems, editInboxDemoDraft, inboxDemoIndicators, inboxDemoCanOpenAttachments, inboxDemoImageZoom, type InboxDemoItem, type InboxDemoFilter } from '../sim/unifiedInboxDemo';

const LetterRichTextEditor = React.lazy(() => import('./LetterRichTextDemo').then(module => ({ default: module.LetterRichTextEditor })));
const LetterRichTextView = React.lazy(() => import('./LetterRichTextDemo').then(module => ({ default: module.LetterRichTextView })));

const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700';
const control = `min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 motion-safe:transition-colors ${focus}`;
const typeTitle = (item: InboxDemoItem) => item.kind === 'letter' ? 'نامه فرضی' : 'وظیفه فرایندی فرضی';
const demoTime = (iso: string) => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
const statusTitle = (item: InboxDemoItem) => item.status === 'needs-action' ? 'نیازمند اقدام فرضی' : 'در جریان فرضی';

function ColumnResizeHandle({ id, label, width, onPreview, onFinish }: { id: InboxColumn; label: string; width: number; onPreview: (id: InboxColumn, width: number) => void; onFinish: (id: InboxColumn, width: number | null) => void }) {
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => { cleanup.current?.(); }, []);
  return <div role="separator" aria-orientation="vertical" aria-label={`تغییر عرض ${label}`} aria-valuemin={INBOX_COLUMN_MIN_WIDTH} aria-valuemax={INBOX_COLUMN_MAX_WIDTH} aria-valuenow={width} aria-valuetext={`${fa(width)} پیکسل`} tabIndex={0} title="تغییر عرض ستون؛ بکشید یا از کلیدهای جهت‌نما استفاده کنید" style={{ touchAction: 'none' }} className="absolute bottom-0 left-0 top-0 z-10 flex w-7 cursor-col-resize items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onKeyDown={e => { const delta = e.key === 'ArrowLeft' ? 8 : e.key === 'ArrowRight' ? -8 : 0; if (delta) { e.preventDefault(); e.stopPropagation(); onFinish(id, clampInboxWidth(width + delta)); } }} onPointerDown={e => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); cleanup.current?.();
    const pointerId = e.pointerId, startX = e.clientX, initial = width; let current = initial;
    const remove = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', cancel); cleanup.current = null; };
    const move = (event: PointerEvent) => { if (event.pointerId !== pointerId) return; if (event.cancelable) event.preventDefault(); current = clampInboxWidth(initial + startX - event.clientX); onPreview(id, current); };
    const up = (event: PointerEvent) => { if (event.pointerId !== pointerId) return; remove(); onFinish(id, current); };
    const cancel = () => { remove(); onFinish(id, null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); } };
    cleanup.current = cancel;
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true); window.addEventListener('blur', cancel);
  }}><span aria-hidden="true" className="h-6 w-px bg-slate-400" /></div>;
}

/** Native touch listeners keep ordinary scrolling available until the long press activates. */
function SortableInboxHeader({ id, label, sort, setSort, preview, finishPreview, setDraggedColumn, width, onWidthPreview, onWidthFinish, scrollRef }: { id: InboxColumn; label: string; sort: InboxSort | null; setSort: React.Dispatch<React.SetStateAction<InboxSort | null>>; preview: (from: InboxColumn, ghostLeft: number, ghostRight: number, direction: -1 | 1) => InboxColumn | null; finishPreview: (commit: boolean) => void; setDraggedColumn: (id: InboxColumn | null) => void; width: number; onWidthPreview: (id: InboxColumn, width: number) => void; onWidthFinish: (id: InboxColumn, width: number | null) => void; scrollRef: React.RefObject<HTMLDivElement> }) {
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef({ preview, finishPreview, setDraggedColumn, scrollRef }); latest.current = { preview, finishPreview, setDraggedColumn, scrollRef };
  const suppressClickUntil = useRef(0);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const el = button.current; if (!el) return;
    let ghost: HTMLDivElement | null = null; let offsetX = 0, offsetY = 0;
    let session: { type: 'mouse' | 'touch'; touchId: number; startX: number; startY: number; x: number; y: number; anchor: number; active: boolean; timer: ReturnType<typeof setTimeout> | null; scrollTimer: ReturnType<typeof setInterval> | null } | null = null;
    const render = () => {
      if (!session?.active) return;
      const box = latest.current.scrollRef.current;
      const left = session.x - offsetX;
      if (ghost) { ghost.style.left = `${left}px`; ghost.style.top = `${session.y - offsetY}px`; }
      const bounds = box?.getBoundingClientRect();
      const relativeX = session.x + (box?.scrollLeft ?? 0), delta = relativeX - session.anchor;
      if (ghost && bounds && session.y >= bounds.top && session.y <= bounds.bottom && Math.abs(delta) >= 8) {
        const moved = latest.current.preview(id, left, left + ghost.getBoundingClientRect().width, delta < 0 ? -1 : 1);
        if (moved) session.anchor = relativeX;
      }
    };
    const createGhost = () => {
      const box = latest.current.scrollRef.current, header = el.closest<HTMLElement>('th');
      if (!session || !box || !header) return;
      const headerRect = header.getBoundingClientRect(), bounds = box.getBoundingClientRect();
      offsetX = session.startX - headerRect.left; offsetY = session.startY - headerRect.top;
      ghost = document.createElement('div'); ghost.setAttribute('aria-hidden', 'true'); ghost.setAttribute('inert', ''); ghost.dir = 'rtl';
      Object.assign(ghost.style, { position: 'fixed', pointerEvents: 'none', zIndex: String(INBOX_DRAG_GHOST_Z_INDEX), width: `${headerRect.width}px`, height: `${Math.max(headerRect.height, bounds.bottom - headerRect.top)}px`, overflow: 'hidden', boxShadow: '0 10px 25px rgba(15,23,42,.25)', opacity: '0.65', borderRadius: '6px', boxSizing: 'border-box', background: '#f8fafc' });
      const appendClone = (source: HTMLElement, top: number, height: number) => {
        const clone = source.cloneNode(true) as HTMLElement;
        clone.removeAttribute('id'); clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
        clone.querySelectorAll('button,input,a,[tabindex]').forEach(node => node.setAttribute('tabindex', '-1'));
        Object.assign(clone.style, { position: 'absolute', display: 'block', boxSizing: 'border-box', top: `${top}px`, left: '0', width: '100%', height: `${height}px`, overflow: 'hidden', background: 'white', transform: 'none', margin: '0' });
        ghost!.appendChild(clone);
      };
      box.querySelectorAll<HTMLElement>(`[data-inbox-column-id="${id}"]`).forEach(cell => { const rect = cell.getBoundingClientRect(); if (rect.bottom > headerRect.bottom && rect.top < bounds.bottom) appendClone(cell, rect.top - headerRect.top, rect.height); });
      appendClone(header, 0, headerRect.height); document.body.appendChild(ghost);
    };
    const activate = () => {
      if (!session) return; createGhost(); session.active = true; setDragging(true); latest.current.setDraggedColumn(id); suppressClickUntil.current = Date.now() + 1200; render();
      session.scrollTimer = setInterval(() => {
        if (!session?.active) return;
        const box = latest.current.scrollRef.current, rect = box?.getBoundingClientRect();
        if (!box || !rect || session.y < rect.top - 30 || session.y > rect.bottom + 30) return;
        const edge = Math.min(60, rect.width / 5);
        if (session.x < rect.left + edge) box.scrollBy({ left: -12 });
        else if (session.x > rect.right - edge) box.scrollBy({ left: 12 });
        render();
      }, 30);
    };
    const finish = (commit: boolean) => {
      const current = session; if (!current) return;
      if (current.timer) clearTimeout(current.timer); if (current.scrollTimer) clearInterval(current.scrollTimer);
      if (current.active) { suppressClickUntil.current = Date.now() + 700; latest.current.finishPreview(commit); latest.current.setDraggedColumn(null); }
      const departing = ghost; ghost = null;
      if (departing) {
        if (!current.active || window.matchMedia('(prefers-reduced-motion: reduce)').matches) departing.remove();
        else requestAnimationFrame(() => {
          const destination = el.closest('th')?.getBoundingClientRect(), origin = departing.getBoundingClientRect();
          if (!destination || !el.isConnected) { departing.remove(); return; }
          const animation = departing.animate([{ transform: 'translate(0, 0)', opacity: 0.65 }, { transform: `translate(${destination.left - origin.left}px, ${destination.top - origin.top}px)`, opacity: 0 }], { duration: 180, easing: 'ease-out' });
          animation.onfinish = () => departing.remove(); animation.oncancel = () => departing.remove();
        });
      }
      session = null; setDragging(false);
      window.removeEventListener('mousemove', mouseMove); window.removeEventListener('mouseup', mouseUp);
      window.removeEventListener('touchmove', touchMove); window.removeEventListener('touchend', touchEnd); window.removeEventListener('touchcancel', touchCancel);
      window.removeEventListener('keydown', keyDown, true); window.removeEventListener('blur', cancel);
    };
    const cancel = () => finish(false);
    const keyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && session?.active) { event.preventDefault(); event.stopPropagation(); finish(false); } };
    const update = (x: number, y: number) => {
      if (!session) return; session.x = x; session.y = y;
      const distance = Math.hypot(x - session.startX, y - session.startY);
      if (!session.active && session.type === 'mouse' && distance > 5) activate();
      else if (!session.active && session.type === 'touch' && distance > 8) { finish(false); return; }
      render();
    };
    const mouseMove = (event: MouseEvent) => { update(event.clientX, event.clientY); if (session?.active) event.preventDefault(); };
    const mouseUp = () => finish(true);
    const touchMove = (event: TouchEvent) => {
      if (!session || session.type !== 'touch') return;
      const touch = Array.from(event.touches).find(t => t.identifier === session?.touchId);
      if (!touch || event.touches.length !== 1) { finish(false); return; }
      update(touch.clientX, touch.clientY); if (session?.active && event.cancelable) event.preventDefault();
    };
    const touchEnd = (event: TouchEvent) => { if (session && Array.from(event.changedTouches).some(t => t.identifier === session?.touchId)) finish(true); };
    const touchCancel = () => finish(false);
    const start = (type: 'mouse' | 'touch', x: number, y: number, touchId = -1) => {
      if (session) finish(false);
      session = { type, touchId, startX: x, startY: y, x, y, anchor: x + (latest.current.scrollRef.current?.scrollLeft ?? 0), active: false, timer: null, scrollTimer: null };
      if (type === 'touch') { session.timer = setTimeout(activate, 450); window.addEventListener('touchmove', touchMove, { passive: false }); window.addEventListener('touchend', touchEnd); window.addEventListener('touchcancel', touchCancel); }
      else { window.addEventListener('mousemove', mouseMove); window.addEventListener('mouseup', mouseUp); }
      window.addEventListener('keydown', keyDown, true); window.addEventListener('blur', cancel);
    };
    const mouseDown = (event: MouseEvent) => { if (event.button === 0) start('mouse', event.clientX, event.clientY); };
    const touchStart = (event: TouchEvent) => { if (event.touches.length === 1) { const touch = event.touches[0]; start('touch', touch.clientX, touch.clientY, touch.identifier); } else finish(false); };
    const contextMenu = (event: MouseEvent) => { if (session?.active) event.preventDefault(); };
    el.addEventListener('mousedown', mouseDown); el.addEventListener('touchstart', touchStart, { passive: true }); el.addEventListener('contextmenu', contextMenu);
    return () => { finish(false); el.removeEventListener('mousedown', mouseDown); el.removeEventListener('touchstart', touchStart); el.removeEventListener('contextmenu', contextMenu); };
  }, [id]);
  return <th scope="col" data-inbox-column={id} aria-sort={sort?.column === id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'} className={`sticky top-0 z-20 overflow-hidden whitespace-nowrap bg-slate-100 p-1 pl-7 `}>
    <button ref={button} type="button" className={`${control} inline-flex w-full select-none items-center justify-center gap-1 overflow-hidden text-center ${dragging ? 'invisible' : ''}`} onClick={() => { if (Date.now() < suppressClickUntil.current) return; setSort(prev => ({ column: id, direction: prev?.column === id && prev.direction === 'asc' ? 'desc' : 'asc' })); }} title="برای مرتب‌سازی بزنید؛ برای جابه‌جایی بکشید (لمس: ابتدا نگه دارید)">{label}{sort?.column === id && (sort.direction === 'asc' ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />)}</button>
    <ColumnResizeHandle id={id} label={label} width={width} onPreview={onWidthPreview} onFinish={onWidthFinish} />
  </th>;
}
function DemoImageZoom({ label, children }: { label: string; children: React.ReactNode }) {
  const [zoom, setZoom] = useState(100);
  return <div className="mt-3"><div role="group" aria-label={`بزرگ‌نمایی ${label}`} className="flex flex-wrap items-center gap-2"><button type="button" className={`${control} inline-flex items-center gap-1 disabled:opacity-40`} disabled={zoom <= 100} onClick={() => setZoom(old => inboxDemoImageZoom(old - 25))}><ZoomOut size={16} aria-hidden="true" />کوچک‌تر</button><span role="status" className="text-sm">{fa(zoom)}٪</span><button type="button" className={`${control} inline-flex items-center gap-1 disabled:opacity-40`} disabled={zoom >= 200} onClick={() => setZoom(old => inboxDemoImageZoom(old + 25))}><ZoomIn size={16} aria-hidden="true" />بزرگ‌تر</button></div><div tabIndex={0} role="region" aria-label={`تصویر قابل پیمایش: ${label}`} className="mt-2 overflow-auto rounded-lg border bg-slate-100"><div style={{ width: `${zoom}%` }}>{children}</div></div></div>;
}

function AttachmentPreviewPanel({ item }: { item: InboxDemoItem }) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const attachments = item.resource.kind === 'letter' ? item.resource.attachments ?? [] : [];
  const preview = attachments.find(file => file.id === previewId);
  if (!attachments.length) return <p className="mt-2 text-sm text-slate-600">پیوست فرضی برای این نامه وجود ندارد. تصویر خود نامه، اگر وجود داشته باشد، در بخش متن نامه نمایش داده می‌شود.</p>;
  return <><p className="mt-2 text-xs leading-6 text-slate-600">نام‌ها و پیش‌نمایش‌ها ساختگی هستند؛ فایل، دریافت و ثبت مشاهده پیوست واقعی وجود ندارد.</p><ul className="mt-3 space-y-2">{attachments.map(file => <li key={file.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm">{file.kind === 'image' ? <ImageIcon size={18} aria-hidden="true" className="text-teal-700" /> : <FileText size={18} aria-hidden="true" className="text-sky-700" />}<span className="min-w-0 flex-1 break-words font-bold">{file.name}</span><span className="text-xs text-slate-500">{file.kind === 'image' ? 'تصویر فرضی' : 'فایل فرضی'}</span><button type="button" className={control} aria-expanded={previewId === file.id} onClick={() => setPreviewId(previous => previous === file.id ? null : file.id)}>{previewId === file.id ? 'بستن پیش‌نمایش' : 'پیش‌نمایش نمونه'}</button></li>)}</ul>{preview && <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3" role="region" aria-label={`پیش‌نمایش ساختگی ${preview.name}`}><p className="text-sm font-bold">پیش‌نمایش ساختگی: {preview.name}</p>{preview.kind === 'image' ? <DemoImageZoom label="تصویر پیوست فرضی"><svg role="img" aria-label="طرح شماتیک تصویر فرضی، فایل واقعی نیست" viewBox="0 0 360 160" className="block w-full bg-white"><rect width="360" height="160" fill="#f0f9ff" /><circle cx="275" cy="40" r="18" fill="#7dd3fc" /><path d="M20 130 L100 55 L155 105 L195 70 L340 130 Z" fill="#99f6e4" /><text x="180" y="150" textAnchor="middle" fontSize="12" fill="#334155">تصویر شماتیک، نه پیوست واقعی</text></svg></DemoImageZoom> : <p className="mt-2 rounded-lg bg-white p-3 text-sm leading-7">این متن فقط نمونه‌ای از محل پیش‌نمایش سند است و محتوای یک فایل واقعی نیست.</p>}</div>}</>;
}

function AttachmentDetail({ item, close }: { item: InboxDemoItem; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null); const titleId = useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const el = dialog.current; if (el && !el.open) el.showModal(); return () => { if (el?.open) el.close(); if (previous?.isConnected) previous.focus(); }; }, []);
  return createPortal(<dialog ref={dialog} dir="rtl" aria-labelledby={titleId} onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }} onCancel={e => { e.preventDefault(); close(); }} className="fixed inset-0 m-auto w-[min(95vw,32rem)] max-w-none rounded-2xl bg-white p-5 text-right text-slate-900 shadow-xl backdrop:bg-slate-950/60"><div className="flex items-center justify-between gap-3"><h4 id={titleId} className="flex items-center gap-2 font-extrabold"><Paperclip size={19} aria-hidden="true" />پیوست‌های فرضی</h4><button autoFocus type="button" onClick={close} className={control}>بستن</button></div><p className="mt-3 text-sm leading-6">{item.title}</p><AttachmentPreviewPanel item={item} /></dialog>, document.body);
}

function ItemDetail({ item, close, save, referrals }: { item: InboxDemoItem; close: () => void; save: (item: InboxDemoItem) => void; referrals: DemoReferral[] }) {
  const [editing, setEditing] = useState(false); const [sender, setSender] = useState(item.sender); const [recipient, setRecipient] = useState(item.recipient);
  const [subject, setSubject] = useState(item.resource.kind === 'letter' ? item.resource.subject : ''); const [body, setBody] = useState(item.resource.kind === 'letter' ? item.resource.body : ''); const [richBody, setRichBody] = useState<JSONContent | undefined>(item.resource.kind === 'letter' ? item.resource.richBody : undefined); const [cc, setCc] = useState(item.resource.kind === 'letter' ? item.resource.cc ?? '' : ''); const [error, setError] = useState('');
  const [pageLayout, setPageLayout] = useState(() => normalizeDemoPageLayout(item.resource.kind === 'letter' ? item.resource.pageLayout : undefined));
  const editable = item.resource.kind === 'letter' && !!item.resource.draft && !item.registrationNumber;
  const dialog = useRef<HTMLDialogElement>(null); const title = useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const el = dialog.current; if (el && !el.open) { el.showModal(); if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 160, easing: 'ease-out' }); } return () => { if (el?.open) el.close(); if (previous?.isConnected) previous.focus(); }; }, []);
  return createPortal(<dialog ref={dialog} dir="rtl" aria-labelledby={title} onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }} onCancel={e => { e.preventDefault(); if (editing && !window.confirm('تغییرات پیش‌نویس نمونه ثبت نشده است. خارج شوید؟')) return; close(); }} className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-y-auto bg-slate-50 p-0 text-right text-slate-900 backdrop:bg-slate-950/60 sm:h-auto sm:max-h-[90dvh] sm:w-[min(45rem,95vw)] sm:rounded-2xl">
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-white px-4 py-3 sm:px-6"><div><p className="text-xs font-bold text-sky-700">کارتابل نمونه / {typeTitle(item)}</p><h4 id={title} className="mt-1 text-base font-extrabold sm:text-lg">{item.title}</h4></div><button type="button" autoFocus onClick={() => { if (editing && !window.confirm('تغییرات پیش‌نویس نمونه ثبت نشده است. خارج شوید؟')) return; close(); }} aria-label="بستن جزئیات" className={`${control} grid min-w-[44px] place-items-center`}><X size={19} aria-hidden="true" /></button></div>
    <div className="space-y-4 p-4 sm:p-6"><p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-6 text-amber-900">این نما ساختگی است؛ بازکردن به معنی مشاهده، تأیید یا امضای واقعی نیست.</p>

      {item.resource.kind === 'letter' ? <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 font-extrabold text-sky-800"><FileText size={18} aria-hidden="true" /><h5>{item.resource.format === 'image' ? 'تصویر نامه فرضی' : 'متن نامه فرضی'}</h5></div>{editable && !editing && <button type="button" className={control} onClick={() => setEditing(true)}>ویرایش پیش‌نویس فرضی</button>}</div>
        {editing ? <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); const next = editInboxDemoDraft(item, { sender, recipient, subject, body, cc, richBody, pageLayout }); if (next === item) { setError('موضوع، فرستنده و گیرنده را وارد کنید.'); return; } save(next); setEditing(false); setError(''); }}><p className="text-xs">انتخاب اشخاص، پیوست و ارجاع واقعی در این نمونه وجود ندارد؛ فقط متن ساختگی وارد کنید.</p>{([['فرستنده و سمت فرضی', sender, setSender], ['گیرنده و سمت فرضی', recipient, setRecipient], ['رونوشت فرضی', cc, setCc], ['موضوع فرضی', subject, setSubject]] as const).map(([label, value, update]) => <label key={label} className="block font-bold">{label}<input className="mt-1 block min-h-[44px] w-full rounded border p-2 font-normal" maxLength={100} value={value} onChange={e => update(e.currentTarget.value)} /></label>)}{item.resource.format !== 'image' && <div><LetterPageSetupDemo layout={pageLayout} onChange={setPageLayout} /><p className="mb-1 mt-3 font-bold">متن نامه فرضی</p><React.Suspense fallback={<p role="status">در حال آماده‌سازی ویرایشگر نمونه…</p>}><LetterRichTextEditor initialText={body} initialDocument={richBody} pageLayout={pageLayout} onChange={(plain, document) => { setBody(plain); setRichBody(document); }} /></React.Suspense><LetterPagePreviewToggleDemo layout={pageLayout}>{richBody ? <React.Suspense fallback={<p role="status">در حال آماده‌سازی نمایش نمونه…</p>}><LetterRichTextView document={richBody} /></React.Suspense> : <p className="whitespace-pre-wrap break-words leading-7 text-slate-600">{body}</p>}</LetterPagePreviewToggleDemo><p className="mt-1 text-xs leading-6 text-slate-500">این ویرایشگر نمونه است؛ در چسباندنِ قالب‌دار فقط قالب‌های پشتیبانی‌شده حفظ می‌شوند؛ تصویر را از ابزار تصویر در متن انتخاب کنید. ورود Word، صفحه‌بندی و ذخیره دائمی هنوز پشتیبانی نمی‌شوند.</p></div>}{error && <p role="alert" className="text-red-800">{error}</p>}<button type="submit" className={control}>ثبت تغییر محلی</button> <button type="button" className={control} onClick={() => { setEditing(false); setSender(item.sender); setRecipient(item.recipient); if (item.resource.kind === 'letter') { setSubject(item.resource.subject); setBody(item.resource.body); setRichBody(item.resource.richBody); setPageLayout(normalizeDemoPageLayout(item.resource.pageLayout)); setCc(item.resource.cc ?? ''); } }}>انصراف</button></form> : <><p className="mt-3 font-bold">{item.resource.subject}</p>{item.resource.format === 'image' ? <DemoImageZoom label="تصویر نامه فرضی"><svg role="img" aria-label="تصویر شماتیک نامه فرضی، نه فایل یا اسکن واقعی" viewBox="0 0 500 330" className="block w-full bg-slate-100"><rect x="40" y="15" width="420" height="300" fill="white" stroke="#94a3b8" /><text x="250" y="60" textAnchor="middle" fontSize="18" fill="#334155">نامه تصویری فرضی</text><path d="M90 100 H410 M90 125 H390 M90 150 H410 M90 175 H360 M90 200 H405" stroke="#cbd5e1" strokeWidth="7" /><text x="250" y="270" textAnchor="middle" fontSize="14" fill="#64748b">تصویر نمایشی، نه سند واقعی</text></svg></DemoImageZoom> : <LetterPagePreviewDemo layout={normalizeDemoPageLayout(item.resource.pageLayout)}>{item.resource.richBody ? <React.Suspense fallback={<p role="status">در حال آماده‌سازی نمایش نمونه…</p>}><LetterRichTextView document={item.resource.richBody} /></React.Suspense> : <p className="whitespace-pre-wrap break-words leading-7 text-slate-600">{item.resource.body}</p>}</LetterPagePreviewDemo>}<p className="mt-2 text-sm">رونوشت فرضی: {item.resource.cc || 'تعیین نشده'}</p>{!editable && <p className="mt-2 text-xs text-amber-800">نامه ثبت‌شده فرضی برای جلوگیری از تغییر بی‌ردپای امضا در این نمونه قابل ویرایش نیست.</p>}</>}
      </section> : <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 font-extrabold text-teal-800"><ClipboardList size={18} aria-hidden="true" /><h5>جزئیات وظیفه فرضی</h5></div><p className="mt-3 font-bold">{item.resource.stage} · {item.resource.unit}</p><p className="mt-2 leading-7 text-slate-600">{item.resource.result}</p></section>}
      {item.resource.kind === 'letter' && <details className="rounded-2xl border border-slate-200 bg-white p-4"><summary className={`min-h-[44px] cursor-pointer font-extrabold text-sky-800 ${focus}`}><Paperclip className="ml-2 inline" size={18} aria-hidden="true" />پیوست‌ها و تصاویر فرضی ({fa(inboxDemoIndicators(item).attachmentCount)})</summary><AttachmentPreviewPanel item={item} /></details>}
      {item.resource.kind === 'letter' && <details className="rounded-2xl border border-slate-200 bg-white p-4"><summary className={`min-h-[44px] cursor-pointer font-extrabold text-teal-800 ${focus}`}><PenTool className="ml-2 inline" size={18} aria-hidden="true" />امضاهای فرضی</summary><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">وضعیت نمونه</dt><dd className="mt-1 font-bold">{item.signed}</dd></div><div><dt className="text-slate-500">فرستنده و امضاکننده پیشنهادی نمونه</dt><dd className="mt-1 font-bold">{item.sender}</dd></div><div><dt className="text-slate-500">زمان امضا</dt><dd className="mt-1 font-bold">در نمونه تعیین نشده</dd></div><div><dt className="text-slate-500">اعتبار امضا</dt><dd className="mt-1 font-bold">قابل بررسی نیست؛ امضای واقعی وجود ندارد</dd></div></dl><p className="mt-3 text-xs leading-6 text-slate-600">تصویر امضا در این نمونه وجود ندارد؛ تصویر امضا به‌تنهایی اثبات اعتبار نیست. تغییر محتوای امضاشده در این نمونه مجاز نیست.</p></details>}
      <details className="rounded-2xl border border-slate-200 bg-white p-4"><summary className={`min-h-[44px] cursor-pointer font-extrabold text-slate-800 ${focus}`}>مشخصات و رونوشت فرضی</summary><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">{statusTitle(item)}</span><span className="text-xs text-slate-500">{item.date}</span></div><dl className="mt-4 grid gap-4 sm:grid-cols-2">{[['پرونده مرتبط', item.caseLabel], ['شناسه نمونه', item.reference], ['فرستنده و سمت فرضی', item.sender], ['تهیه‌کننده فرضی', 'در نمونه تعیین نشده'], ['رونوشت فرضی', item.resource.kind === 'letter' ? item.resource.cc || 'تعیین نشده' : 'برای وظیفه تعیین نشده'], ['گیرنده و سمت فرضی', item.recipient], ['شناسه نامه فرضی', item.letterId ?? 'برای وظیفه وجود ندارد'], ['شماره ثبت فرضی', item.registrationNumber ?? 'ثبت نهایی نشده'], ['تاریخ ثبت فرضی', item.registrationDate ?? 'ثبت نهایی نشده'], ['تاریخ ارجاع فرضی', item.referralDate], ['واحد نمونه', item.source], ['اقدام پیشنهادی', item.action], ['وضعیت مشاهده', referrals.find(ref => ref.current)?.firstObservedAt ? 'بازشده در نمونه محلی' : item.kind === 'letter' && referrals.length ? 'هنوز باز نشده در نمونه' : item.read], ['وضعیت امضا', item.signed]].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 font-bold leading-6">{value}</dd></div>)}</dl></details>
      {referrals.length > 0 && <details className="rounded-2xl border bg-white p-4"><summary className={`min-h-[44px] cursor-pointer font-extrabold ${focus}`}><History className="ml-2 inline" size={18} aria-hidden="true" />سابقه ارجاع فرضی</summary><p className="mt-1 text-xs leading-6 text-slate-600">ارسال‌ها ساختگی‌اند؛ زمان بازکردن جدید از ساعت همین دستگاه است، نه سرور و نه سابقه واقعی. بازکردن به معنی مطالعه یا تأیید نیست.</p><ol className="mt-2 space-y-2">{referrals.map(ref => <li key={ref.id} className="rounded-lg border p-3 text-sm"><p className="font-bold">{ref.recipient}{ref.current ? ' · ارجاع جاری فرضی' : ' · ارجاع قبلی فرضی'}</p><p>ارسال: {ref.sentLabel}</p><p>نخستین بازکردن: {ref.firstObservedAt ? `${demoTime(ref.firstObservedAt)} ${ref.current ? 'بر اساس ساعت دستگاه' : 'فرضی'}` : 'ثبت نشده در نمونه'}</p></li>)}</ol></details>}
      <p className="text-xs leading-6 text-slate-500">پیوندها نمایشی‌اند؛ پرونده واقعی، ارجاع، بارگذاری یا امضا در این نمونه وجود ندارد.</p>
    </div></dialog>, document.body);
}
export function UnifiedInboxDemo() {
  const [items, setItems] = useState<InboxDemoItem[]>(() => inboxDemoItems.map(item => ({ ...item, resource: { ...item.resource } })));
  const [actionNotice, setActionNotice] = useState('');
  const [filter, setFilter] = useState<InboxDemoFilter>({ kind: 'all', status: 'all', query: '' });
  const [attachmentId, setAttachmentId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null); const [createHint, setCreateHint] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [referrals, setReferrals] = useState<DemoReferral[]>(() => initialDemoReferrals.map(ref => ({ ...ref })));
  const [draggedColumn, setDraggedColumn] = useState<InboxColumn | null>(null);
  const rowBackground = (item: InboxDemoItem, index: number) => ({ 'selected-unread': 'bg-teal-100', selected: 'bg-sky-200', unread: 'bg-teal-50', stripe: 'bg-slate-100', plain: 'bg-white' }[demoInboxRowTone(referrals, item.id, item.kind, selected.includes(item.id), index)]);
  const openItem = (id: string) => { const referral = referrals.find(ref => ref.itemId === id && ref.current); if (referral) setReferrals(previous => openDemoReferral(previous, referral.id, new Date().toISOString())); setOpenId(id); };

  const view = filter.kind;
  const [layouts, setLayouts] = useState<Record<string, InboxLayout>>(() => Object.fromEntries(['all', 'letter', 'task'].map(key => { try { const raw = window.localStorage.getItem(`inbox-layout-demo-v1-${key}`); return [key, raw ? normalizeInboxLayout(JSON.parse(raw)) : defaultInboxLayout()]; } catch { return [key, defaultInboxLayout()]; } })));
  const [layoutNotice, setLayoutNotice] = useState('');
  const [sort, setSort] = useState<InboxSort | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const layout = layouts[view] ?? defaultInboxLayout();
  const [previewWidth, setPreviewWidth] = useState<{ id: InboxColumn; width: number } | null>(null);
  const [previewOrder, setPreviewOrder] = useState<InboxColumn[] | null>(null);
  const previewRef = useRef<InboxColumn[] | null>(null);
  const columns = (previewOrder ?? layout.order).filter(id => !layout.hidden.includes(id));
  const saveLayout = (next: InboxLayout) => { const value = normalizeInboxLayout(next); setLayouts(previous => ({ ...previous, [view]: value })); try { window.localStorage.setItem(`inbox-layout-demo-v1-${view}`, JSON.stringify(value)); setLayoutNotice('چیدمان نمونه در همین مرورگر ذخیره شد.'); } catch { setLayoutNotice('ذخیره چیدمان در مرورگر ممکن نشد؛ چیدمان فعلی تا بستن صفحه باقی می‌ماند.'); } };
  const previewColumn = (from: InboxColumn, ghostLeft: number, ghostRight: number, direction: -1 | 1): InboxColumn | null => {
    const current = { ...layout, order: previewRef.current ?? layout.order };
    const visible = current.order.filter(id => !current.hidden.includes(id)), index = visible.indexOf(from);
    const target = visible[index + (direction === -1 ? 1 : -1)];
    if (index < 0 || !target) return null;
    const element = scrollRef.current?.querySelector<HTMLElement>(`[data-inbox-column="${target}"]`);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const next = previewInboxColumn(current, from, target, ghostLeft, ghostRight, rect.left, rect.right);
    if (next === current) return null;
    previewRef.current = next.order; setPreviewOrder(next.order); return target;
  };
  const finishColumnPreview = (commit: boolean) => {
    const order = previewRef.current;
    previewRef.current = null; setPreviewOrder(null);
    if (commit && order && order.some((id, index) => id !== layout.order[index])) saveLayout({ ...layout, order });
  };
  const finishWidth = (id: InboxColumn, width: number | null) => {
    setPreviewWidth(null);
    if (width !== null && width !== layout.widths[id]) saveLayout({ ...layout, widths: { ...layout.widths, [id]: clampInboxWidth(width) } });
  };
  const shiftColumn = (id: InboxColumn, direction: -1 | 1) => { const index = layout.order.indexOf(id), target = layout.order[index + direction]; if (!target) return; saveLayout(moveInboxColumn(layout, id, target)); };

  const dateError = inboxDemoDateError(filter);
  const results = sortInboxItems(filterInboxDemo(items, filter), sort), open = items.find(item => item.id === openId), attachmentItem = items.find(item => item.id === attachmentId);
  const attachmentsAvailable = inboxDemoCanOpenAttachments(items, selected);
  const previousCellPositions = useRef<{ scrollLeft: number; positions: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) { previousCellPositions.current = null; return; }
    const positions = new Map<string, number>();
    const previous = previousCellPositions.current;
    const animate = previous && previous.scrollLeft === container.scrollLeft && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.querySelectorAll<HTMLElement>('[data-inbox-cell]').forEach(cell => {
      cell.getAnimations().forEach(animation => animation.cancel());
      const key = cell.dataset.inboxCell!, left = cell.getBoundingClientRect().left;
      positions.set(key, left);
      const oldLeft = previous?.positions.get(key);
      if (animate && oldLeft !== undefined && Math.abs(oldLeft - left) > 1) cell.animate([{ transform: `translateX(${oldLeft - left}px)` }, { transform: 'translateX(0)' }], { duration: 150, easing: 'ease-out' });
    });
    previousCellPositions.current = { scrollLeft: container.scrollLeft, positions };
  }, [columns.join('|'), results.length]);
  const tabs: { id: InboxDemoFilter['status']; name: string; icon: typeof Inbox }[] = [{ id: 'all', name: 'همه موارد', icon: Inbox }, { id: 'needs-action', name: 'نیازمند اقدام', icon: Clock3 }, { id: 'in-progress', name: 'در جریان', icon: CheckCircle2 }];
  return <details dir="rtl" className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm"><summary className={`min-h-[52px] cursor-pointer px-4 py-4 font-extrabold text-slate-900 ${focus}`}>نمونه کارتابل مشترک نامه و فرایند</summary>
    <div className="border-t border-slate-100 bg-slate-50/80 p-3 sm:p-5"><div className="mx-auto max-w-5xl space-y-4">
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold leading-6 text-amber-900">اطلاعات ساختگی و ثابت‌اند؛ کارتابل به نامه یا پرونده واقعی متصل نیست و ثبت، ارجاع یا امضا انجام نمی‌دهد.</p>
      <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold text-sky-700">فضای کار فرضی</p><h3 className="mt-1 text-xl font-extrabold text-slate-900">کارتابل من</h3><p className="mt-1 text-sm text-slate-500">نامه‌ها و وظایف، کنار هم در یک نگاه</p></div><div><button type="button" className={`flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-700 px-4 font-bold text-white hover:bg-sky-800 motion-safe:transition-colors ${focus}`} aria-expanded={createHint} onClick={() => setCreateHint(v => !v)}><Plus size={18} aria-hidden="true" /> ایجاد</button></div></header>
      {createHint && <div role="status" className="rounded-xl border border-sky-200 bg-white p-3 text-sm leading-7 text-slate-700">ایجاد نامه یا درخواست از این کارتابل هنوز پیاده‌سازی نشده است. این دکمه تنها جایگاه پیشنهادی را نشان می‌دهد.</div>}
      <section aria-label="جست‌وجو و فیلتر کارتابل" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"><div className="flex flex-col gap-3 sm:flex-row"><label className="relative block flex-1"><span className="sr-only">جست‌وجوی عنوان، واحد یا شناسه</span><Search size={18} aria-hidden="true" className="pointer-events-none absolute right-3 top-3.5 text-slate-400" /><input className={`min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-10 text-sm ${focus}`} value={filter.query} onChange={e => { const query = e.currentTarget.value; setFilter(f => ({ ...f, query })); }} placeholder="جست‌وجوی عنوان، واحد یا شناسه" /></label><label className="relative block sm:w-48"><span className="sr-only">نوع مورد</span><SlidersHorizontal size={17} aria-hidden="true" className="pointer-events-none absolute right-3 top-3.5 text-slate-400" /><select className={`min-h-[46px] w-full rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-10 text-sm font-bold ${focus}`} value={filter.kind} onChange={e => { const kind = e.currentTarget.value as InboxDemoFilter['kind']; setFilter(f => ({ ...f, kind })); }}><option value="all">همه نوع‌ها</option><option value="letter">نامه فرضی</option><option value="task">وظیفه فرایندی فرضی</option></select></label></div>
        <details className="mt-3 rounded-xl border border-slate-200 p-3"><summary className={`min-h-[44px] cursor-pointer font-bold ${focus}`}>جست‌وجوی ترکیبی نمونه</summary><p className="mb-2 text-xs leading-6 text-slate-500">همه شرط‌های واردشده با هم اعمال می‌شوند؛ تاریخ‌ها بر اساس تاریخ ثبت فرضی‌اند.</p><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{([['sender', 'فرستنده یا سمت'], ['recipient', 'گیرنده یا سمت'], ['subject', 'موضوع شامل'], ['fromDate', 'تاریخ ثبت از'], ['toDate', 'تاریخ ثبت تا']] as const).map(([key, label]) => <label key={key} className="block text-sm font-bold">{label}<input value={filter[key] ?? ''} onChange={e => { const value = e.currentTarget.value; setFilter(f => ({ ...f, [key]: value })); }} placeholder={key.endsWith('Date') ? '۱۴۰۴/۰۳/۱۱' : 'بخشی از عبارت'} className={`mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal ${focus}`} /></label>)}</div>{dateError && <p role="alert" className="mt-2 text-sm font-bold text-red-800">{dateError}</p>}</details>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="فیلتر وضعیت">{tabs.map(tab => { const Icon = tab.icon, count = tab.id === 'all' ? items.length : items.filter(item => item.status === tab.id).length; return <button key={tab.id} type="button" aria-pressed={filter.status === tab.id} onClick={() => setFilter(f => ({ ...f, status: tab.id }))} className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-bold motion-safe:transition-colors ${filter.status === tab.id ? 'bg-sky-100 text-sky-900' : 'text-slate-600 hover:bg-slate-100'} ${focus}`}><Icon size={16} aria-hidden="true" />{tab.name}<span className="rounded-full bg-white px-2 py-0.5 text-xs">{fa(count)}</span></button>; })}</div>
      </section>
      <section aria-label="فهرست کارتابل فرضی" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h4 className="font-extrabold">موارد کارتابل</h4><p role="status" className="text-xs text-slate-500">{fa(results.length)} مورد فرضی</p></div>
        <div className="flex flex-wrap gap-2 border-b px-4 py-2" role="group" aria-label="اقدام‌های مورد انتخاب‌شده">{([{ label: 'ارجاع', icon: Send }, { label: 'امضا', icon: PenTool }, { label: 'پیوست', icon: Paperclip }, { label: 'سوابق', icon: History }, { label: 'مشخصات', icon: Info }] as const).map(({ label, icon: Icon }) => <button type="button" key={label} className={`${control} inline-flex items-center gap-2 disabled:opacity-40`} disabled={label === 'پیوست' ? !attachmentsAvailable : !selected.length} title={label === 'پیوست' ? (attachmentsAvailable ? 'نمایش فهرست پیوست‌های فرضی' : 'یک نامه دارای پیوست فرضی انتخاب کنید') : undefined} onClick={() => { if (label === 'پیوست') { if (attachmentsAvailable) setAttachmentId(selected[0]); return; } if (label === 'مشخصات' && selected.length === 1) { openItem(selected[0]); return; } setActionNotice(`«${label}» برای ${fa(selected.length)} مورد فقط جایگاه نمایشی است و هیچ عملی انجام نشد.`); }}><Icon size={16} aria-hidden="true" />{label}</button>)}<button type="button" className={`${control} inline-flex items-center gap-2 disabled:opacity-40`} disabled={selected.length !== 1 || !referrals.some(ref => ref.itemId === selected[0] && ref.current)} onClick={() => { const ref = referrals.find(ref => ref.itemId === selected[0] && ref.current); if (ref) { setReferrals(previous => markDemoReferralUnread(previous, ref.id)); setActionNotice('برای پیگیری در نمونه خوانده‌نشده شد؛ سابقه نخستین بازکردن حفظ می‌شود.'); } }}><Mail size={16} aria-hidden="true" />نشان‌گذاری خوانده‌نشده</button><button type="button" className={`${control} inline-flex items-center gap-2 disabled:opacity-40`} disabled={selected.length !== 1} onClick={() => { if (selected.length === 1) openItem(selected[0]); }}><FolderOpen size={16} aria-hidden="true" />بازکردن</button></div>{actionNotice && <p role="status" className="px-4 py-2 text-sm">{actionNotice}</p>}
        <details className="border-b px-4 py-2"><summary className={`min-h-[44px] cursor-pointer text-sm font-bold ${focus}`}>تنظیم ستون‌های جدول</summary><p className="text-xs leading-6 text-slate-600">ترتیب و نمایش هر نمای نمونه جداگانه و فقط در همین مرورگر نگهداری می‌شود؛ به حساب واقعی یا دستگاه دیگر متصل نیست.</p><ol className="space-y-1">{layout.order.map((id, index) => { const column = INBOX_COLUMNS.find(c => c.id === id)!; return <li key={id} className="flex flex-wrap items-center gap-2 rounded border p-2"><label className="flex min-h-[44px] flex-1 items-center gap-2"><input type="checkbox" checked={!layout.hidden.includes(id)} disabled={id === 'title'} onChange={e => { const visible = e.currentTarget.checked; saveLayout({ ...layout, hidden: visible ? layout.hidden.filter(c => c !== id) : [...layout.hidden, id] }); }} />{column.label}{id === 'title' ? ' · ضروری' : ''}</label><label className="flex min-h-[44px] items-center gap-2 text-xs">عرض {fa(layout.widths[id])} پیکسل<input type="range" min={INBOX_COLUMN_MIN_WIDTH} max={INBOX_COLUMN_MAX_WIDTH} value={layout.widths[id]} aria-label={`عرض ${column.label}`} onChange={e => saveLayout({ ...layout, widths: { ...layout.widths, [id]: clampInboxWidth(Number(e.currentTarget.value)) } })} /></label><button type="button" className={control} disabled={index === 0} aria-label={`انتقال ${column.label} به جایگاه قبلی`} onClick={() => shiftColumn(id, -1)}>قبلی</button><button type="button" className={control} disabled={index === layout.order.length - 1} aria-label={`انتقال ${column.label} به جایگاه بعدی`} onClick={() => shiftColumn(id, 1)}>بعدی</button></li>; })}</ol><button type="button" className={`${control} mt-2 inline-flex items-center gap-2`} onClick={() => saveLayout(defaultInboxLayout())}><RotateCcw size={16} aria-hidden="true" />بازگردانی چیدمان پیش‌فرض</button><p role="status" className="text-sm">{layoutNotice}</p></details>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm"><span role="status">انتخاب‌شده در همه فیلترها: {fa(selected.length)}</span><button type="button" className={control} disabled={!selected.length} onClick={() => setSelected([])}>لغو انتخاب</button></div>
        {results.length ? <><p className="px-4 py-2 text-xs leading-6 text-slate-500">یک کلیک برای انتخاب و دوبار کلیک یا Enter برای بازکردن است. برای تغییر عرض، مرز چپ عنوان را بکشید. عنوان ستون را برای مرتب‌سازی بزنید؛ برای جابه‌جایی با ماوس بکشید یا در لمس ابتدا نگه دارید و سپس بکشید. رنگ سبز روشن ردیف وضعیت خوانده‌نشده ارجاع نمونه را مشخص می‌کند؛ انتخاب به‌تنهایی نامه را خوانده‌شده نمی‌کند. گیره نشان پیوست فرضی و آیکون تصویر نشان محتوای تصویری، تصویر در متن یا پیوست تصویری است؛ نمایش پیوست با انتخاب یک نامه دارای پیوست فعال می‌شود. چک‌باکس‌ها انتخاب گروهی می‌کنند؛ عملیات واقعی انجام نمی‌شود.</p><div ref={scrollRef} tabIndex={0} role="region" aria-label="جدول کارتابل؛ قابل پیمایش افقی و عمودی" className="max-h-[min(60dvh,36rem)] overflow-auto overscroll-contain"><table style={{ width: INBOX_CHECKBOX_WIDTH + INBOX_ROW_NUMBER_WIDTH + columns.reduce((sum, id) => sum + (previewWidth?.id === id ? previewWidth.width : layout.widths[id]), 0) }} className="table-fixed border-separate border-spacing-0 text-right text-sm"><caption className="sr-only">نامه‌ها و وظایف فرضی</caption><colgroup><col style={{ width: INBOX_CHECKBOX_WIDTH }} /><col style={{ width: INBOX_ROW_NUMBER_WIDTH }} />{columns.map(id => <col key={id} style={{ width: previewWidth?.id === id ? previewWidth.width : layout.widths[id] }} />)}</colgroup><thead className="bg-slate-100 text-slate-700"><tr><th scope="col" style={{ right: 0, width: INBOX_CHECKBOX_WIDTH }} className="sticky top-0 z-40 box-border bg-slate-100 p-0"><label className="flex h-11 w-full items-center justify-center"><input type="checkbox" aria-label="انتخاب تمام ردیف‌های نمایش‌داده‌شده" checked={results.every(item => selected.includes(item.id))} ref={el => { if (el) el.indeterminate = results.some(item => selected.includes(item.id)) && !results.every(item => selected.includes(item.id)); }} onChange={e => { const checked = e.currentTarget.checked; const ids = results.map(item => item.id); setSelected(old => checked ? [...new Set([...old, ...ids])] : old.filter(id => !ids.includes(id))); }} /></label></th><th scope="col" style={{ right: INBOX_CHECKBOX_WIDTH, width: INBOX_ROW_NUMBER_WIDTH }} className="sticky top-0 z-40 box-border whitespace-nowrap bg-slate-100 py-2 pr-1 text-right text-xs shadow-[-3px_0_4px_-3px_#64748b]">ردیف</th>{columns.map(id => <SortableInboxHeader key={id} id={id} label={INBOX_COLUMNS.find(c => c.id === id)!.label} sort={sort} setSort={setSort} scrollRef={scrollRef} preview={previewColumn} finishPreview={finishColumnPreview} setDraggedColumn={setDraggedColumn} width={previewWidth?.id === id ? previewWidth.width : layout.widths[id]} onWidthPreview={(columnId, width) => setPreviewWidth({ id: columnId, width })} onWidthFinish={finishWidth} />)}</tr></thead><tbody>{results.map((item, index) => <tr key={item.id} tabIndex={0} aria-selected={selected.includes(item.id)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); setSelected([item.id]); openItem(item.id); } else if (e.key === ' ') { e.preventDefault(); setSelected([item.id]); } }} onClick={() => setSelected([item.id])} onDoubleClick={() => { setSelected([item.id]); openItem(item.id); }} className={`${rowBackground(item, index)} cursor-pointer motion-safe:transition-colors`}><td style={{ right: 0, width: INBOX_CHECKBOX_WIDTH }} className={`sticky z-10 box-border p-0 ${rowBackground(item, index)}`} onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}><label className="flex h-11 w-full items-center justify-center"><input type="checkbox" checked={selected.includes(item.id)} aria-label={`انتخاب ${item.title}`} onChange={e => { const checked = e.currentTarget.checked; setSelected(old => checked ? [...new Set([...old, item.id])] : old.filter(id => id !== item.id)); }} /></label></td><td style={{ right: INBOX_CHECKBOX_WIDTH, width: INBOX_ROW_NUMBER_WIDTH }} className={`sticky z-10 box-border py-2 pr-1 text-right shadow-[-3px_0_4px_-3px_#64748b] ${rowBackground(item, index)}`}>{fa(index + 1)}</td>{columns.map(id => <td key={id} data-inbox-cell={`${item.id}:${id}`} data-inbox-column-id={id} title={id === 'status' ? statusTitle(item) : id === 'title' ? `${typeTitle(item)} · ${item.title}` : item[id] ?? '—'} className={`overflow-hidden text-ellipsis whitespace-nowrap p-2 ${draggedColumn === id ? 'text-transparent [&>*]:invisible' : ''} ${item.kind === 'letter' && referrals.some(ref => ref.itemId === item.id && ref.current && ref.unread) && (id === 'sender' || id === 'title') ? 'font-bold' : ''}`}>{id === 'title' ? <span className="flex min-w-0 items-center gap-1"><span className="flex shrink-0 items-center gap-1 text-sky-700">{inboxDemoIndicators(item).hasAttachments && <span title={`${fa(inboxDemoIndicators(item).attachmentCount)} پیوست فرضی`}><Paperclip size={16} aria-hidden="true" /><span className="sr-only">دارای پیوست فرضی، </span></span>}{inboxDemoIndicators(item).hasImage && <span title="دارای تصویر فرضی"><ImageIcon size={16} aria-hidden="true" /><span className="sr-only">دارای تصویر فرضی، </span></span>}</span><span className="min-w-0 truncate"><span className="text-xs text-slate-500">{typeTitle(item)} · </span><span className={referrals.some(ref => ref.itemId === item.id && ref.current && ref.unread) ? 'font-extrabold' : 'font-normal'}>{item.title}</span>{item.kind === 'letter' && referrals.some(ref => ref.itemId === item.id && ref.current) && <span className="sr-only">{referrals.find(ref => ref.itemId === item.id && ref.current)?.unread ? '، خوانده‌نشده' : '، خوانده‌شده'}</span>}</span></span> : id === 'status' ? <span className={`rounded-full px-2 py-1 text-xs font-bold ${item.status === 'needs-action' ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-700'}`}>{statusTitle(item)}</span> : item[id] ?? '—'}</td>)}</tr>)}</tbody></table></div></> : <div className="px-4 py-10 text-center"><Search size={24} aria-hidden="true" className="mx-auto text-slate-400" /><p className="mt-2 font-bold text-slate-700">{dateError ? 'تاریخ جست‌وجو را اصلاح کنید' : 'مورد فرضی پیدا نشد'}</p><p className="mt-1 text-sm text-slate-500">عبارت جست‌وجو یا فیلترها را تغییر دهید.</p><button type="button" className={`${control} mt-3`} onClick={() => setFilter({ kind: 'all', status: 'all', query: '' })}>پاک‌کردن فیلترها</button></div>}
      </section>
      <p className="text-xs leading-6 text-slate-500">برای دیدن ستون‌های بیشتر روی موبایل جدول را به چپ یا راست بکشید. وضعیت مشاهده و امضا جدا از اقدام و صرفاً فرضی‌اند.</p>
    </div></div>{attachmentItem && <AttachmentDetail key={attachmentItem.id} item={attachmentItem} close={() => setAttachmentId(null)} />}{open && <ItemDetail key={open.id} item={open} referrals={referrals.filter(ref => ref.itemId === open.id)} close={() => setOpenId(null)} save={updated => setItems(previous => previous.map(item => item.id === updated.id ? updated : item))} />}</details>;
}
