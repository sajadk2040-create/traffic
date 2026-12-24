import React, { useId } from 'react';
import type { DemoCaseNote, DemoCaseNotes } from './letterCaseAnnotationModel';
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
const clamp = (value: number) => Math.max(.03, Math.min(.97, value));

/** A single, deliberately schematic text sheet. The overlay never changes the source document. */
export function LetterCaseAnnotations({ title, body, value, onChange }: { title: string; body: string; value: DemoCaseNotes; onChange: (next: DemoCaseNotes) => void }) {
  const textareaId = useId();
  const set = (patch: Partial<DemoCaseNotes>) => onChange({ ...value, ...patch });
  const reset = () => set({ text: '', point: null, editingId: null, placing: false });
  const editNote = (note: DemoCaseNote) => {
    if (value.editingId === note.id) return;
    const current = value.notes.find(entry => entry.id === value.editingId);
    const pending = current ? value.text !== current.text || !value.point || value.point.x !== current.x || value.point.y !== current.y : !!value.text.trim();
    if (pending && !window.confirm('متن یا محل ویرایش‌نشدهٔ فرم کنار گذاشته شود؟')) return;
    set({ editingId: note.id, text: note.text, point: { x: note.x, y: note.y }, placing: false });
  };
  const apply = () => {
    const text = value.text.trim(); if (!text || !value.point) return;
    if (value.editingId !== null) {
      if (!value.notes.some(note => note.id === value.editingId)) return;
      onChange({ notes: value.notes.map(note => note.id === value.editingId ? { ...note, text, ...value.point! } : note), text: '', point: null, editingId: null, placing: false });
    } else {
      if (value.notes.length >= 30) return;
      const id = value.notes.reduce((largest, note) => Math.max(largest, note.id), 0) + 1;
      onChange({ notes: [...value.notes, { id, text, ...value.point }], text: '', point: null, editingId: null, placing: false });
    }
  };
  return <details className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-amber-950">یادداشت تایپی روی شمای نامه · آزمایشی</summary>
    <p className="mb-2 text-xs leading-6 text-amber-950">این یک برگهٔ متنی شماتیک و تک‌صفحه‌ای است، نه صفحه‌بندی یا تصویر واقعی نامه؛ بخشی از متن ممکن است دیده نشود. یادداشت‌ها فقط تا بستن جزئیات در حافظه‌اند، در نامه، چاپ یا Word درج نمی‌شوند و ارجاع یا امضا ایجاد نمی‌کنند. با بستن و بازکردن بوم باقی می‌مانند؛ با بارگذاری مجدد صفحه از بین می‌روند. برای دادهٔ حساس استفاده نشود.</p>
    <label htmlFor={textareaId} className="block text-sm font-bold">متن یادداشت موقت</label><textarea id={textareaId} maxLength={1000} value={value.text} onChange={event => set({ text: event.currentTarget.value })} className="mt-1 min-h-[76px] w-full rounded border bg-white p-2 text-sm" placeholder="یادداشت خود را بنویسید" />
    <div className="my-2 flex flex-wrap gap-1"><button type="button" className={button} aria-pressed={value.placing} onClick={() => set({ placing: !value.placing })}>{value.placing ? 'انصراف از انتخاب محل' : 'انتخاب محل روی برگه'}</button><button type="button" className={button} onClick={() => set({ point: { x: .5, y: .5 }, placing: false })}>انتخاب مرکز برگه</button><button type="button" className={button} disabled={!value.text.trim() || !value.point || (value.editingId === null && value.notes.length >= 30)} onClick={apply}>{value.editingId === null ? 'افزودن یادداشت موقت' : 'ثبت ویرایش موقت'}</button>{(value.text || value.point || value.editingId !== null) && <button type="button" className={button} onClick={reset}>پاک‌کردن فرم</button>}</div>
    <p role="status" className="mb-2 text-xs text-amber-900">{value.placing ? 'محل موردنظر را روی برگه انتخاب کنید.' : value.point ? 'محل انتخاب شده است؛ متن را وارد و یادداشت را اضافه کنید.' : 'برای تعیین محل، برگه یا مرکز آن را انتخاب کنید.'} سقف ۳۰ یادداشت و ۱۰۰۰ نویسه برای هر یادداشت است.</p>
    <div role="region" aria-label="برگه شماتیک یادداشت" dir="ltr" className={`relative mx-auto w-full max-w-[480px] overflow-hidden border border-slate-300 bg-white shadow-sm ${value.placing ? 'cursor-crosshair ring-2 ring-sky-600' : ''}`} style={{ aspectRatio: '210 / 297' }} onClick={event => { if (!value.placing) return; const rect = event.currentTarget.getBoundingClientRect(); if (!rect.width || !rect.height) return; set({ point: { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }, placing: false }); }}>
      <div dir="rtl" className="pointer-events-none absolute inset-[8%] overflow-hidden text-right text-xs leading-6 text-slate-700"><p className="mb-3 font-bold">{title}</p><p className="whitespace-pre-wrap break-words">{body.slice(0, 3500)}</p></div>
      {value.notes.map((note, index) => <button key={note.id} type="button" aria-label={`ویرایش یادداشت ${fa(index + 1)}`} title={note.text} className="absolute z-10 max-h-20 min-h-9 w-[150px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border-2 border-amber-700 bg-amber-100 p-1 text-right text-xs leading-5 text-amber-950 shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" dir="rtl" style={{ left: `clamp(75px, ${note.x * 100}%, calc(100% - 75px))`, top: `clamp(40px, ${note.y * 100}%, calc(100% - 40px))` }} onClick={event => { event.stopPropagation(); editNote(note); }}><strong>{fa(index + 1)}.</strong> <span className="whitespace-pre-wrap break-words">{note.text}</span></button>)}
      {value.point && <span aria-hidden="true" className="pointer-events-none absolute z-20 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-700 bg-sky-300" style={{ left: `${value.point.x * 100}%`, top: `${value.point.y * 100}%` }} />}
    </div>
    {value.notes.length > 0 && <ol aria-label="یادداشت‌های موقت" className="mt-3 space-y-2">{value.notes.map((note, index) => <li key={note.id} className="rounded border border-amber-200 bg-white p-2 text-sm"><p className="whitespace-pre-wrap break-words"><strong>{fa(index + 1)}.</strong> {note.text}</p><div className="mt-1 flex flex-wrap gap-1"><button type="button" className={button} onClick={() => editNote(note)}>ویرایش یادداشت {fa(index + 1)}</button><button type="button" className={button} onClick={() => { if (!window.confirm('این یادداشت موقت حذف شود؟')) return; const notes = value.notes.filter(entry => entry.id !== note.id); onChange(value.editingId === note.id ? { notes, text: '', point: null, editingId: null, placing: false } : { ...value, notes }); }}>حذف یادداشت {fa(index + 1)}</button></div></li>)}</ol>}
  </details>;
}
