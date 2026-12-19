import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
const people = [
  { id: 'role-1', type: 'سمت فرضی', label: 'کارشناس فنی', unit: 'واحد فنی نمونه' },
  { id: 'role-2', type: 'سمت فرضی', label: 'مسئول واحد', unit: 'واحد قراردادهای نمونه' },
  { id: 'role-3', type: 'سمت فرضی', label: 'معاون مالی', unit: 'معاونت مالی نمونه' },
  { id: 'person-1', type: 'شخص فرضی', label: 'کارمند نمونه الف', unit: 'کارشناس فنی · واحد فنی نمونه' },
  { id: 'person-2', type: 'شخص فرضی', label: 'کارمند نمونه ب', unit: 'مسئول واحد · واحد قراردادهای نمونه' },
];
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 font-bold';
export function WorkflowQuickAddDemo({ kind, close, add }: { kind: 'stage' | 'role' | 'person'; close: () => void; add: (title: string, role: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null); const title = React.useId();
  const [name, setName] = useState(''); const [query, setQuery] = useState(''); const [selected, setSelected] = useState<string | null>(null); const [error, setError] = useState('');
  const selection = people.find(p => p.id === selected);
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const el = ref.current; if (el && !el.open) el.showModal(); return () => { if (el?.open) el.close(); if (previous?.isConnected) previous.focus(); }; }, []);
  function cancel() { if ((name.trim() || query.trim() || selected) && !window.confirm('اطلاعات واردشده به بوم اضافه نشده‌اند. خارج شوید؟')) return; close(); }
  function submit(e: React.FormEvent) { e.preventDefault(); if (!name.trim()) { setError('عنوان مرحله را وارد کنید.'); return; } if (!selection) { setError('یک سمت یا شخص ساختگی را از فهرست انتخاب کنید.'); return; } add(name.trim(), `${selection.label} · ${selection.unit} (${selection.type})`); }
  const list = people.filter(p => (kind === 'stage' || (kind === 'role' ? p.type === 'سمت فرضی' : p.type === 'شخص فرضی')) && `${p.label} ${p.unit}`.includes(query.trim()));
  return createPortal(<dialog ref={ref} dir="rtl" aria-labelledby={title} onCancel={e => { e.preventDefault(); cancel(); }} className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-y-auto bg-white p-0 text-right text-slate-900 backdrop:bg-slate-950/60 sm:h-auto sm:max-h-[90dvh] sm:w-[min(40rem,95vw)] sm:rounded-xl"><form onSubmit={submit} className="space-y-3 p-4"><h4 id={title} className="text-lg font-extrabold">افزودن مرحله نمونه</h4><p>فهرست زیر کاملاً ساختگی است؛ انتخاب، انتصاب یا دسترسی واقعی ایجاد نمی‌کند.</p><label className="block">عنوان مرحله<input autoFocus maxLength={70} value={name} onChange={e => setName(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded border p-2" /></label><label className="block">جست‌وجوی شخص یا سمت فرضی<input value={query} onChange={e => { setQuery(e.target.value); setSelected(null); }} className="mt-1 block min-h-[44px] w-full rounded border p-2" /></label><fieldset className="space-y-1"><legend className="font-bold">انتخاب یک نتیجه نمونه</legend>{list.map(p => <label key={p.id} className="flex min-h-[44px] items-center gap-2 rounded border p-2"><input type="radio" name="fictional-role" checked={selected === p.id} onChange={() => setSelected(p.id)} /><span>{p.label} · {p.unit} · {p.type}</span></label>)}{!list.length && <p>نتیجه ساختگی یافت نشد.</p>}</fieldset>{error && <p role="alert" className="text-red-800">{error}</p>}<div className="flex flex-wrap gap-2"><button type="submit" className={btn}>افزودن به بوم</button><button type="button" onClick={cancel} className={btn}>انصراف</button></div></form></dialog>, document.body);
}
