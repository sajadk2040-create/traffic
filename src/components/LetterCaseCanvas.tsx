import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';
import type { DemoReferral } from '../sim/inboxReferralDemo';
import { DEMO_REFERENCE_DOCUMENTS } from '../sim/letterReferencesDemo';
import { demoLetterSchema } from './letterEditorSchema';
import { demoInlineReferenceMatches } from './letterInlineReference';

type Card = { id: string; label: string; title: string; description: string; openId?: string };
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';

/** Read-only, in-memory overview. It does not create links or send referrals. */
export function LetterCaseCanvas({ item, items, referrals, onOpen }: { item: InboxDemoItem; items: InboxDemoItem[]; referrals: DemoReferral[]; onOpen: (id: string) => void }) {
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const resource = item.resource.kind === 'letter' ? item.resource : null;
  const cards = useMemo(() => {
    if (!resource) return [];
    const result: Card[] = [];
    const byTarget = new Map<string, { valid: number; invalid: number; attached: boolean }>();
    let doc: ReturnType<ReturnType<typeof demoLetterSchema>['nodeFromJSON']> | null = null;
    try { if (resource.richBody) { doc = demoLetterSchema().nodeFromJSON(resource.richBody); doc.check(); } } catch { doc = null; }
    const entry = (id: string) => { let found = byTarget.get(id); if (!found) { found = { valid: 0, invalid: 0, attached: false }; byTarget.set(id, found); } return found; };
    (resource.inlineReferences ?? []).forEach(ref => { if (ref.targetId && ref.targetId !== item.id) { const row = entry(ref.targetId); if (doc && demoInlineReferenceMatches(doc, ref)) row.valid++; else row.invalid++; } });
    (resource.attachments ?? []).forEach(attachment => {
      if (attachment.kind === 'letter' && attachment.linkedLetterId && attachment.linkedLetterId !== item.id) entry(attachment.linkedLetterId).attached = true;
      else result.push({ id: `attachment:${attachment.id}`, label: attachment.kind === 'image' ? 'پیوست تصویر' : 'پیوست فایل', title: attachment.name, description: attachment.file ? 'فایل محلی موقت؛ پیش‌نمایش در بوم هنوز فعال نیست.' : 'پیوست نمایشی؛ پیش‌نمایش در بوم هنوز فعال نیست.' });
    });
    byTarget.forEach((row, id) => {
      const target = items.find(value => value.id === id && value.resource.kind === 'letter');
      const descriptions = [row.attached ? 'پیوست نامه' : '', row.valid ? `اتصال معتبر در متن: ${fa(row.valid)}` : '', row.invalid ? `اتصال تغییرکرده یا قابل بررسی نیست: ${fa(row.invalid)}` : ''].filter(Boolean);
      result.push({ id: `letter:${id}`, label: 'نامه مرتبط', title: target?.resource.kind === 'letter' ? target.resource.subject : 'نامهٔ مرتبط در دسترس نیست', description: descriptions.join(' · '), ...(target && (row.valid || row.attached) ? { openId: id } : {}) });
    });
    (resource.linkedReferences ?? []).forEach(id => {
      const ref = DEMO_REFERENCE_DOCUMENTS.find(value => value.id === id);
      result.push({ id: `reference:${id}`, label: 'ارجاع ساختگی قدیمی', title: ref ? `${ref.type} ${ref.number} · ${ref.title}` : 'ارجاع در دسترس نیست', description: 'دادهٔ مستقل نمونه؛ نامهٔ کارتابل یا ارجاع واقعی نیست.' });
    });
    referrals.forEach(ref => result.push({ id: `referral:${ref.id}`, label: 'سابقه ارجاع فرضی', title: ref.recipient, description: `${ref.current ? 'ارجاع جاری' : 'ارجاع قبلی'} · ${ref.sentLabel} · ارسال واقعی نیست` }));
    let images = 0;
    const visit = (node: JSONContent) => { if (node.type === 'image') images++; node.content?.forEach(visit); };
    if (resource.richBody) visit(resource.richBody);
    if (images) result.push({ id: 'inline-images', label: 'تصاویر در متن', title: `${fa(images)} تصویر در متن نامه`, description: 'برای مشاهدهٔ تصویرها از نمای نامه استفاده کنید؛ این کارت فایل جداگانه نیست.' });
    return result;
  }, [resource, item.id, items, referrals]);
  const width = 1200, rowHeight = 190, height = Math.max(540, Math.ceil(cards.length / 2) * rowHeight + 40), centerY = (height - 340) / 2;
  useLayoutEffect(() => { const el = viewport.current; if (el) { el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2); el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2); } }, []);
  if (!resource) return null;
  const move = (x: number, y: number) => viewport.current?.scrollBy({ left: x, top: y, behavior: 'auto' });
  return <section className="rounded-2xl border border-sky-200 bg-white p-3" aria-label="بوم پرونده نامه">
    <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="font-extrabold text-sky-900">بوم پروندهٔ نامه · نمونه</h5><div className="flex flex-wrap items-center gap-1"><button type="button" className={button} onClick={() => setZoom(value => Math.max(.5, Math.round((value - .1) * 10) / 10))} disabled={zoom <= .5} aria-label="کوچک‌نمایی بوم">−</button><span className="min-w-12 text-center text-sm" aria-live="polite">{fa(Math.round(zoom * 100))}٪</span><button type="button" className={button} onClick={() => setZoom(value => Math.min(1.5, Math.round((value + .1) * 10) / 10))} disabled={zoom >= 1.5} aria-label="بزرگ‌نمایی بوم">+</button><button type="button" className={button} onClick={() => { setZoom(1); const el = viewport.current; if (el) requestAnimationFrame(() => { el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2); el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2); }); }}>مرکز بوم</button></div></div>
    <p className="my-2 text-xs leading-6 text-slate-600">نمای فقط‌خواندنی از اطلاعات ثبت‌شدهٔ همین نمونه است؛ فایل‌ها و چیدمان دائمی نیستند و کنترل دسترسی، ارسال، قلم و برچسب هنوز پیاده‌سازی نشده‌اند. متن کارت نامه خلاصهٔ ساده است، نه صفحه‌بندی واقعی.</p>
    <div className="mb-2 flex flex-wrap gap-1" aria-label="حرکت در بوم"><button type="button" className={button} onClick={() => move(-240, 0)}>چپ</button><button type="button" className={button} onClick={() => move(240, 0)}>راست</button><button type="button" className={button} onClick={() => move(0, -180)}>بالا</button><button type="button" className={button} onClick={() => move(0, 180)}>پایین</button></div>
    <div ref={viewport} role="region" aria-label="نمای قابل پیمایش بوم نامه" tabIndex={0} dir="ltr" className="h-[min(60vh,500px)] overflow-auto rounded-xl border border-slate-300 bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onPointerDown={event => { if (event.pointerType !== 'mouse' || event.button !== 0 || !(event.target as HTMLElement).hasAttribute('data-canvas-background')) return; const el = viewport.current; if (!el) return; drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }; el.setPointerCapture(event.pointerId); event.preventDefault(); }} onPointerMove={event => { const start = drag.current, el = viewport.current; if (start && el && start.id === event.pointerId) { el.scrollLeft = start.left - (event.clientX - start.x); el.scrollTop = start.top - (event.clientY - start.y); } }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div style={{ width: width * zoom, height: height * zoom, position: 'relative' }}><div data-canvas-background style={{ width, height, transform: `scale(${zoom})`, transformOrigin: 'top left', position: 'absolute', backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '20px 20px' }}>
        <svg aria-hidden="true" width={width} height={height} className="pointer-events-none absolute inset-0">{cards.map((card, index) => { const left = index % 2 === 0, y = 20 + Math.floor(index / 2) * rowHeight; return <line key={card.id} x1={left ? 350 : 850} y1={y + 75} x2={left ? 420 : 780} y2={centerY + 170} stroke="#64748b" strokeWidth="2" />; })}</svg>
        <article dir="rtl" aria-label="نامه مرکزی" className="absolute flex flex-col rounded-xl border-2 border-sky-500 bg-white p-4 shadow-md" style={{ left: 420, top: centerY, width: 360, height: 340 }}><p className="text-xs font-bold text-sky-800">نامهٔ مرکزی · نمای متنی ساده</p><h6 className="mt-1 break-words font-extrabold">{resource.subject}</h6><p className="mt-1 text-xs text-slate-600">از: {item.sender} · به: {item.recipient}</p><div tabIndex={0} aria-label="متن ساده نامه در بوم" className="mt-3 min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded border bg-slate-50 p-2 text-sm leading-7">{resource.body || 'متنی برای نمایش وجود ندارد.'}</div></article>
        {cards.map((card, index) => { const left = index % 2 === 0, y = 20 + Math.floor(index / 2) * rowHeight; return <article key={card.id} dir="rtl" className="absolute flex flex-col rounded-xl border border-slate-300 bg-white p-3 shadow-sm" style={{ left: left ? 50 : 850, top: y, width: 300, height: 150 }}><p className="text-xs font-bold text-teal-800">{card.label}</p><div className="min-h-0 flex-1 overflow-auto break-words"><h6 className="text-sm font-extrabold">{card.title}</h6><p className="mt-1 text-xs leading-5 text-slate-600">{card.description}</p></div>{card.openId && <button type="button" className={`${button} self-start`} onClick={() => onOpen(card.openId!)}>باز کردن نامه مرتبط</button>}</article>; })}
      </div></div>
    </div>
    {!cards.length && <p className="mt-2 text-xs text-slate-600">هنوز پیوست، ارتباط یا سابقهٔ ارجاعی برای نمایش وجود ندارد.</p>}
  </section>;
}
