import React, { useEffect, useState } from 'react';
import { DEMO_LETTER_CONTACTS } from '../sim/letterDirectoryDemo';
import { DEMO_CASE_ACTIONS, demoCaseFormChanged, type DemoCaseNotes } from './letterCaseAnnotationModel';
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);

/** Derived only from committed in-memory notes; never creates a referral. */
export function LetterCaseReferralReview({ value }: { value: DemoCaseNotes }) {
  const suggestions = value.notes.flatMap((note, index) => note.referral ? [{ note, index, proposal: note.referral }] : []);
  const [review, setReview] = useState<{ notes: DemoCaseNotes['notes']; strokes: DemoCaseNotes['strokes']; ids: Set<number> } | null>(null);
  const pending = demoCaseFormChanged(value);
  const current = !pending && review?.notes === value.notes && review.strokes === value.strokes ? review : null;
  useEffect(() => { setReview(previous => previous && (pending || previous.notes !== value.notes || previous.strokes !== value.strokes) ? null : previous); }, [pending, value.notes, value.strokes]);
  const markReviewed = (id: number, checked: boolean) => {
    if (pending) return;
    setReview(previous => { const ids = previous?.notes === value.notes && previous.strokes === value.strokes ? new Set(previous.ids) : new Set<number>(); if (checked) ids.add(id); else ids.delete(id); return { notes: value.notes, strokes: value.strokes, ids }; });
  };
  const counts = new Map<string, number>();
  suggestions.forEach(({ proposal }) => counts.set(proposal.contactId, (counts.get(proposal.contactId) ?? 0) + 1));
  const repeated = [...counts.values()].some(count => count > 1);
  return <details aria-label="جمع‌بندی پیشنهادهای فرضی" className="mb-3 rounded-xl border border-sky-200 bg-sky-50 p-3"><summary className="min-h-[44px] cursor-pointer text-sm font-extrabold text-sky-950">جمع‌بندی پیشنهادهای فرضی ({fa(suggestions.length)})</summary>
    <p className="text-xs leading-6 text-sky-950">فقط یادداشت‌های موقتِ افزوده‌شده در این بوم فهرست می‌شوند. این جمع‌بندی ارسال یا ثبت ارجاع نیست؛ افراد، سمت‌ها و دسترسی‌ها ساختگی‌اند و تطابق مقصد با متن به‌صورت خودکار بررسی نشده است.</p>
    {pending && <p role="status" className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs leading-6 text-amber-900">فرم یادداشت تغییرات اعمال‌نشده دارد؛ جمع‌بندی فقط آخرین یادداشت‌های افزوده‌شده را نشان می‌دهد.</p>}
    {suggestions.length > 0 && <p className="mt-2 text-xs leading-6 text-sky-950">علامت بررسی دستی فقط یادآور محلی است، نه احراز هویت، مجوز یا تأیید رسمی. با تغییر یادداشت‌ها، خط‌های قلم، ویرایش ناتمام یا بستن بوم پاک می‌شود. برای هر مورد، متن و مقصد را شخصاً مقایسه کنید.</p>}
    {suggestions.length > 0 && <p aria-live="polite" className="mt-1 text-xs font-bold text-sky-900">علامت بررسی محلی: {fa(suggestions.filter(({ note }) => current?.ids.has(note.id)).length)} از {fa(suggestions.length)} · ارسال نشده</p>}
    {repeated && <p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs leading-6 text-amber-900">برای دست‌کم یک مقصد چند پیشنهاد وجود دارد؛ ممکن است عمدی باشد. هیچ‌کدام خودکار ادغام یا ارسال نشده‌اند.</p>}
    {!suggestions.length ? <p className="mt-2 text-sm text-slate-600">هنوز پیشنهاد کاملی به یادداشت‌ها افزوده نشده است.</p> : <ol className="mt-2 space-y-2" aria-label="فهرست پیشنهادهای محلی">{suggestions.map(({ note, index, proposal }) => {
      const target = DEMO_LETTER_CONTACTS.find(contact => contact.id === proposal.contactId);
      const validAction = DEMO_CASE_ACTIONS.some(action => action === proposal.action);
      return <li key={note.id} className="rounded-lg border border-sky-200 bg-white p-3 text-sm"><p className="font-bold">یادداشت {fa(index + 1)}</p><p className="mt-1 whitespace-pre-wrap break-words">{note.text}</p><dl className="mt-2 space-y-1 text-xs leading-6"><div><dt className="inline font-bold">مقصد فرضی: </dt><dd className="inline">{target ? `${target.name} · ${target.role} · ${target.unit}` : 'در دسترس نیست؛ بازبینی لازم است'}</dd></div><div><dt className="inline font-bold">اقدام پیشنهادی: </dt><dd className="inline">{validAction ? proposal.action : 'نامعتبر؛ بازبینی لازم است'}</dd></div></dl>{(counts.get(proposal.contactId) ?? 0) > 1 && <p className="mt-1 text-xs text-amber-800">این مقصد در چند یادداشت پیشنهاد شده است.</p>}<p className="mt-1 text-xs text-amber-900">نام در متن و مقصد انتخاب‌شده به‌صورت خودکار تطبیق داده نشده‌اند.</p><label className="mt-2 flex min-h-[44px] items-center gap-2 text-xs font-bold text-sky-950"><input type="checkbox" className="h-5 w-5 accent-sky-700" aria-label={`بررسی دستی محلی یادداشت ${fa(index + 1)}`} checked={!!current?.ids.has(note.id)} disabled={pending || !target || !validAction} onChange={event => markReviewed(note.id, event.currentTarget.checked)} />متن، مقصد و اقدام این مورد را شخصاً بررسی کردم (فقط محلی)</label></li>;
    })}</ol>}
  </details>;
}
