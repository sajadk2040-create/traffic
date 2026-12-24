import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { demoUnits } from '../sim/workflowDirectoryDemo';
export function WorkflowUnitPickerDemo({ choose, close }: { choose: (unit: { id: string; name: string }) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null); const [query, setQuery] = useState(''); const title = React.useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const el = dialog.current; el?.showModal(); return () => { if (el?.open) el.close(); if (previous?.isConnected) previous.focus(); }; }, []);
  const units = demoUnits.filter(unit => unit.name.includes(query.trim()));
  return createPortal(<dialog ref={dialog} dir="rtl" aria-labelledby={title} onCancel={e => { e.preventDefault(); close(); }} className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-y-auto bg-white p-4 text-right backdrop:bg-slate-950/60 sm:h-auto sm:max-h-[90dvh] sm:w-[min(38rem,95vw)] sm:rounded-xl"><h4 id={title} className="font-extrabold">انتخاب واحد فرضی برای گروه</h4><p>فهرست ساختگی است و دسترسی واقعی ایجاد نمی‌کند.</p><label className="block">جست‌وجوی واحد<input autoFocus value={query} onChange={e => setQuery(e.target.value)} className="my-2 block min-h-[44px] w-full rounded-lg border p-2" /></label><div className="space-y-2">{units.map(unit => <button key={unit.id} type="button" onClick={() => choose(unit)} className="block min-h-[44px] w-full rounded-lg border p-2 text-right hover:bg-indigo-50">{unit.name}</button>)}{!units.length && <p>واحد فرضی پیدا نشد.</p>}</div><button type="button" onClick={close} className="mt-3 min-h-[44px] rounded-lg border px-3">بستن</button></dialog>, document.body);
}
