import React, { useId, useRef, useState } from 'react';
import { DEMO_CASE_ACTIONS, type DemoCaseAction, type DemoCaseNote, type DemoCaseNotes, type DemoInkPoint } from './letterCaseAnnotationModel';
import { DEMO_LETTER_CONTACTS } from '../sim/letterDirectoryDemo';
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
const clamp = (value: number) => Math.max(.03, Math.min(.97, value));
const templates = [
  { label: 'الگوی جناب آقا', text: 'جناب آقای [نام و نام خانوادگی]\nجهت اطلاع و اقدام', placeholder: '[نام و نام خانوادگی]' },
  { label: 'الگوی واحد محترم', text: 'واحد محترم [نام واحد]\nجهت اطلاع و اقدام وفق مقررات', placeholder: '[نام واحد]' },
  { label: 'الگوی مدیر محترم', text: 'مدیر محترم [نام یا سمت]\nجهت اطلاع و اقدام', placeholder: '[نام یا سمت]' },
] as const;

/** A single, deliberately schematic text sheet. The overlay never changes the source document. */
export function LetterCaseAnnotations({ title, body, value, onChange }: { title: string; body: string; value: DemoCaseNotes; onChange: React.Dispatch<React.SetStateAction<DemoCaseNotes>> }) {
  const textareaId = useId(), proposalHelpId = useId(), textarea = useRef<HTMLTextAreaElement>(null);
  const [penMode, setPenMode] = useState(false), [stroking, setStroking] = useState(false), [penNotice, setPenNotice] = useState('');
  const stroke = useRef<{ id: number; pointer: number; points: DemoInkPoint[]; remaining: number } | null>(null);
  const set = (patch: Partial<DemoCaseNotes>) => onChange(previous => ({ ...previous, ...patch }));
  const inkPoint = (event: React.PointerEvent<SVGSVGElement>): DemoInkPoint | null => {
    const rect = event.currentTarget.getBoundingClientRect(); if (!rect.width || !rect.height) return null;
    return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) };
  };
  const beginStroke = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!penMode || stroke.current || !event.isPrimary || !['pen', 'mouse'].includes(event.pointerType) || event.button !== 0) return;
    const point = inkPoint(event), total = value.strokes.reduce((sum, entry) => sum + entry.points.length, 0);
    if (!point) return;
    if (value.strokes.length >= 100 || total >= 12000) { setPenNotice('سقف خط‌ها یا نقطه‌های قلم پر شده است.'); return; }
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    const id = value.strokes.reduce((largest, item) => Math.max(largest, item.id), 0) + 1;
    stroke.current = { id, pointer: event.pointerId, points: [point], remaining: Math.min(1200, 12000 - total) };
    setStroking(true); setPenNotice('');
    onChange(previous => ({ ...previous, strokes: [...previous.strokes, { id, points: [point] }] }));
  };
  const moveStroke = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = stroke.current; if (!current || current.pointer !== event.pointerId) return;
    event.preventDefault(); const point = inkPoint(event), last = current.points[current.points.length - 1]; if (!point) return;
    if (Math.hypot(point.x - last.x, point.y - last.y) < .0015) return;
    if (current.points.length >= current.remaining) { setPenNotice('سقف نقطه‌های این خط یا کل خطوط رسیده است.'); return; }
    current.points.push(point); const points = [...current.points];
    onChange(previous => ({ ...previous, strokes: previous.strokes.map(entry => entry.id === current.id ? { ...entry, points } : entry) }));
  };
  const endStroke = (pointer: number) => { if (stroke.current?.pointer !== pointer) return; stroke.current = null; setStroking(false); };
  const reset = () => set({ text: '', point: null, editingId: null, placing: false, targetId: '', action: '' });
  const selectedTarget = DEMO_LETTER_CONTACTS.find(contact => contact.id === value.targetId);
  const incompleteProposal = (!!value.targetId !== !!value.action) || (!!value.targetId && !selectedTarget) || (!!value.action && !DEMO_CASE_ACTIONS.some(action => action === value.action));
  const useTemplate = (template: typeof templates[number]) => {
    if (value.text.trim() && !window.confirm('متن فعلی فرم با الگو جایگزین شود؟ یادداشت ثبت‌شده تا تأیید ویرایش تغییر نمی‌کند.')) return;
    set({ text: template.text });
    requestAnimationFrame(() => { const field = textarea.current; if (!field) return; const start = template.text.indexOf(template.placeholder); field.focus(); field.setSelectionRange(start, start + template.placeholder.length); });
  };
  const editNote = (note: DemoCaseNote) => {
    if (value.editingId === note.id) return;
    const current = value.notes.find(entry => entry.id === value.editingId);
    const pending = current ? value.text !== current.text || !value.point || value.point.x !== current.x || value.point.y !== current.y || value.targetId !== (current.referral?.contactId ?? '') || value.action !== (current.referral?.action ?? '') : !!value.text.trim() || !!value.targetId || !!value.action;
    if (pending && !window.confirm('تغییرات ویرایش‌نشدهٔ فرم، شامل متن، محل و پیشنهاد، کنار گذاشته شود؟')) return;
    set({ editingId: note.id, text: note.text, point: { x: note.x, y: note.y }, placing: false, targetId: note.referral?.contactId ?? '', action: note.referral?.action ?? '' });
  };
  const apply = () => {
    const text = value.text.trim(); if (!text || !value.point || incompleteProposal) return;
    const referral = selectedTarget && value.action ? { contactId: selectedTarget.id, action: value.action } : undefined;
    if (value.editingId !== null) {
      if (!value.notes.some(note => note.id === value.editingId)) return;
      onChange(previous => ({ ...previous, notes: previous.notes.map(note => note.id === value.editingId ? { ...note, text, ...value.point!, referral } : note), text: '', point: null, editingId: null, placing: false, targetId: '', action: '' }));
    } else {
      if (value.notes.length >= 30) return;
      const id = value.notes.reduce((largest, note) => Math.max(largest, note.id), 0) + 1;
      onChange(previous => ({ ...previous, notes: [...previous.notes, { id, text, ...value.point!, referral }], text: '', point: null, editingId: null, placing: false, targetId: '', action: '' }));
    }
  };
  return <details className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-amber-950">یادداشت و قلم روی شمای نامه · آزمایشی</summary>
    <p className="mb-2 text-xs leading-6 text-amber-950">این یک برگهٔ متنی شماتیک و تک‌صفحه‌ای است، نه صفحه‌بندی یا تصویر واقعی نامه؛ بخشی از متن ممکن است دیده نشود. یادداشت‌ها و خط‌های قلم فقط تا بستن جزئیات در حافظه‌اند، در نامه، چاپ یا Word درج نمی‌شوند و ارجاع یا امضا ایجاد نمی‌کنند. با بستن و بازکردن بوم باقی می‌مانند؛ با بارگذاری مجدد صفحه از بین می‌روند. برای دادهٔ حساس استفاده نشود.</p>
    <details aria-label="الگوهای آماده یادداشت" className="mb-2 rounded-lg border border-amber-200 bg-white p-2"><summary className="min-h-[44px] cursor-pointer text-sm font-bold">الگوهای آماده و قابل ویرایش</summary><p className="text-xs leading-6 text-slate-600">نام داخل الگو فقط متن آزاد است؛ فرد یا واحد واقعی انتخاب نمی‌شود و هیچ ارجاعی ایجاد نمی‌گردد. پس از انتخاب، متن و محل را بررسی کنید.</p><div className="mt-1 flex flex-wrap gap-1">{templates.map(template => <button key={template.label} type="button" className={button} onClick={() => useTemplate(template)}>{template.label}</button>)}</div></details>
    <label htmlFor={textareaId} className="block text-sm font-bold">متن یادداشت موقت</label><textarea ref={textarea} id={textareaId} maxLength={1000} value={value.text} onChange={event => set({ text: event.currentTarget.value })} className="mt-1 min-h-[76px] w-full rounded border bg-white p-2 text-sm" placeholder="یادداشت خود را بنویسید" />
    <details className="mt-2 rounded-lg border border-sky-200 bg-white p-2"><summary className="min-h-[44px] cursor-pointer text-sm font-bold">پیشنهاد مقصد و اقدام فرضی · اختیاری</summary><p className="text-xs leading-6 text-slate-600">فهرست و سمت‌ها ساختگی‌اند و مجوز یا سلسله‌مراتب واقعی بررسی نشده است. انتخاب فقط پیش‌نویس محلی است؛ متن یادداشت و مقصد مستقل‌اند و تطبیق نام خودکار نیست. هیچ ارجاعی ساخته یا ارسال نمی‌شود.</p><div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm font-bold">مقصد فرضی<select aria-label="مقصد فرضی یادداشت" className="mt-1 block min-h-[44px] w-full rounded border bg-white p-2 text-sm font-normal" value={value.targetId} onChange={event => set({ targetId: event.currentTarget.value })}><option value="">بدون انتخاب</option>{DEMO_LETTER_CONTACTS.map(contact => <option key={contact.id} value={contact.id}>{contact.name} · {contact.role} · {contact.unit}</option>)}</select></label><label className="text-sm font-bold">اقدام پیشنهادی<select aria-label="اقدام پیشنهادی یادداشت" className="mt-1 block min-h-[44px] w-full rounded border bg-white p-2 text-sm font-normal" value={value.action} onChange={event => set({ action: event.currentTarget.value as DemoCaseAction | '' })}><option value="">بدون انتخاب</option>{DEMO_CASE_ACTIONS.map(action => <option key={action} value={action}>{action}</option>)}</select></label></div>
      {selectedTarget && value.action && !incompleteProposal && <div role="region" aria-label="پیش‌نمایش پیشنهاد ارجاع فرضی" className="mt-2 rounded border border-sky-200 bg-sky-50 p-2 text-sm"><p className="font-bold">فقط پیش‌نویس محلی، نه ارجاع</p><p>{selectedTarget.name} · {selectedTarget.role} · {selectedTarget.unit}</p><p>اقدام پیشنهادی: {value.action}</p><p className="text-xs text-amber-900">تطابق با متن یادداشت بررسی نشده است؛ پیش از هر اقدام آینده باید دستی بررسی شود.</p></div>}
    </details>
    {incompleteProposal && <p id={proposalHelpId} role="status" className="mt-1 text-xs text-amber-800">برای نگهداری پیشنهاد، مقصد و اقدام را هر دو انتخاب کنید؛ یا هر دو را خالی بگذارید.</p>}
    <div className="my-2 flex flex-wrap gap-1"><button type="button" className={button} aria-pressed={value.placing} disabled={penMode} onClick={() => set({ placing: !value.placing })}>{value.placing ? 'انصراف از انتخاب محل' : 'انتخاب محل روی برگه'}</button><button type="button" className={button} onClick={() => set({ point: { x: .5, y: .5 }, placing: false })}>انتخاب مرکز برگه</button><button type="button" className={button} aria-describedby={incompleteProposal ? proposalHelpId : undefined} disabled={!value.text.trim() || !value.point || incompleteProposal || (value.editingId === null && value.notes.length >= 30)} onClick={apply}>{value.editingId === null ? 'افزودن یادداشت موقت' : 'ثبت ویرایش موقت'}</button>{(value.text || value.point || value.editingId !== null || value.targetId || value.action) && <button type="button" className={button} onClick={reset}>پاک‌کردن فرم</button>}</div>
    <div className="mb-2 flex flex-wrap gap-1"><button type="button" className={button} aria-pressed={penMode} disabled={stroking} onClick={() => { setPenMode(!penMode); set({ placing: false }); setPenNotice(''); }}>{penMode ? 'پایان نوشتن با قلم' : 'نوشتن با قلم یا ماوس'}</button><button type="button" className={button} disabled={!value.strokes.length || stroking} onClick={() => onChange(previous => ({ ...previous, strokes: previous.strokes.slice(0, -1) }))}>بازگردانی آخرین خط قلم</button><button type="button" className={button} disabled={!value.strokes.length || stroking} onClick={() => { if (window.confirm('همهٔ خط‌های قلم موقت پاک شوند؟ یادداشت‌های تایپی باقی می‌مانند.')) onChange(previous => ({ ...previous, strokes: [] })); }}>پاک‌کردن همهٔ خط‌های قلم</button></div>
    <p className="mb-2 text-xs leading-6 text-amber-900">قلم و ماوس خط با ضخامت ثابت می‌کشند؛ فشار قلم و تشخیص کف دست پشتیبانی نشده‌اند. لمس انگشت رسم نمی‌کند و هنگام فعال‌بودن قلم، پیمایش روی برگه غیرفعال است؛ برای پیمایش قلم را تمام کنید. سقف ۱۰۰ خط، ۱۲۰۰ نقطه برای هر خط و ۱۲۰۰۰ نقطه در مجموع است.</p>{penNotice && <p role="status" className="text-xs text-amber-900">{penNotice}</p>}
    <p role="status" className="mb-2 text-xs text-amber-900">{value.placing ? 'محل موردنظر را روی برگه انتخاب کنید.' : value.point ? 'محل انتخاب شده است؛ متن را وارد و یادداشت را اضافه کنید.' : 'برای تعیین محل، برگه یا مرکز آن را انتخاب کنید.'} سقف ۳۰ یادداشت و ۱۰۰۰ نویسه برای هر یادداشت است.</p>
    <div role="region" aria-label="برگه شماتیک یادداشت" dir="ltr" className={`relative mx-auto w-full max-w-[480px] overflow-hidden border border-slate-300 bg-white shadow-sm ${value.placing ? 'cursor-crosshair ring-2 ring-sky-600' : ''}`} style={{ aspectRatio: '210 / 297' }} onClick={event => { if (!value.placing) return; const rect = event.currentTarget.getBoundingClientRect(); if (!rect.width || !rect.height) return; set({ point: { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }, placing: false }); }}>
      <div dir="rtl" className="pointer-events-none absolute inset-[8%] overflow-hidden text-right text-xs leading-6 text-slate-700"><p className="mb-3 font-bold">{title}</p><p className="whitespace-pre-wrap break-words">{body.slice(0, 3500)}</p></div>
      {value.notes.map((note, index) => <button key={note.id} type="button" aria-label={`ویرایش یادداشت ${fa(index + 1)}`} title={note.text} className="absolute z-10 max-h-20 min-h-9 w-[150px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border-2 border-amber-700 bg-amber-100 p-1 text-right text-xs leading-5 text-amber-950 shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" dir="rtl" style={{ left: `clamp(75px, ${note.x * 100}%, calc(100% - 75px))`, top: `clamp(40px, ${note.y * 100}%, calc(100% - 40px))` }} onClick={event => { event.stopPropagation(); editNote(note); }}><strong>{fa(index + 1)}.</strong> <span className="whitespace-pre-wrap break-words">{note.text}</span></button>)}
      <svg aria-label="سطح قلم برگه شماتیک" viewBox="0 0 1000 1414" preserveAspectRatio="none" className={`absolute inset-0 z-30 h-full w-full ${penMode ? 'cursor-crosshair' : 'pointer-events-none'}`} style={{ touchAction: penMode ? 'none' : 'auto' }} onClick={event => event.stopPropagation()} onPointerDown={beginStroke} onPointerMove={moveStroke} onPointerUp={event => endStroke(event.pointerId)} onPointerCancel={event => endStroke(event.pointerId)} onLostPointerCapture={event => endStroke(event.pointerId)}>
        {penMode && <rect width="1000" height="1414" fill="transparent" />}
        {value.strokes.map(entry => { const points = entry.points.map(point => `${point.x * 1000},${point.y * 1414}`).join(' '); return <polyline key={entry.id} points={entry.points.length === 1 ? `${points} ${points}` : points} fill="none" stroke="#1d4ed8" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />; })}
      </svg>
      {value.point && <span aria-hidden="true" className="pointer-events-none absolute z-20 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-700 bg-sky-300" style={{ left: `${value.point.x * 100}%`, top: `${value.point.y * 100}%` }} />}
    </div>
    {value.notes.length > 0 && <ol aria-label="یادداشت‌های موقت" className="mt-3 space-y-2">{value.notes.map((note, index) => <li key={note.id} className="rounded border border-amber-200 bg-white p-2 text-sm"><p className="whitespace-pre-wrap break-words"><strong>{fa(index + 1)}.</strong> {note.text}</p>{note.referral && <div className="mt-1 rounded bg-sky-50 p-2 text-xs leading-6 text-sky-900"><p className="font-bold">پیشنهاد محلی، نه ارجاع ثبت‌شده</p><p>مقصد: {(() => { const person = DEMO_LETTER_CONTACTS.find(entry => entry.id === note.referral?.contactId); return person ? `${person.name} · ${person.role} · ${person.unit}` : 'در دسترس نیست'; })()}</p><p>اقدام: {note.referral.action}</p><p className="text-amber-900">تطابق مقصد با متن بررسی نشده است.</p></div>}<div className="mt-1 flex flex-wrap gap-1"><button type="button" className={button} onClick={() => editNote(note)}>ویرایش یادداشت {fa(index + 1)}</button><button type="button" className={button} onClick={() => { if (!window.confirm('این یادداشت موقت حذف شود؟')) return; const notes = value.notes.filter(entry => entry.id !== note.id); onChange(previous => value.editingId === note.id ? { ...previous, notes, text: '', point: null, editingId: null, placing: false, targetId: '', action: '' } : { ...previous, notes }); }}>حذف یادداشت {fa(index + 1)}</button></div></li>)}</ol>}
  </details>;
}
