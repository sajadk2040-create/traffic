import React, { useState } from 'react';
import { assignDemoGroup, moveDemoGroup, removeDemoGroup } from '../sim/workflowGroupsDemo';
import type { WorkflowDraft } from '../sim/workflowBuilderDemo';
const button = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 font-bold disabled:opacity-40 motion-safe:transition-colors hover:bg-indigo-50';
const field = 'mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2';
export function WorkflowGroupsDemo({ draft, update }: { draft: WorkflowDraft; update: (f: (d: WorkflowDraft) => WorkflowDraft) => void }) {
  const [name, setName] = useState(''); const [color, setColor] = useState('#6366f1'); const [next, setNext] = useState(1); const [status, setStatus] = useState('');
  const groups = draft.groups ?? [];
  function add(e: React.FormEvent) {
    e.preventDefault(); if (!name.trim()) { setStatus('نام گروه را وارد کنید.'); return; }
    const id = `group-${next}`; setNext(n => n + 1);
    update(d => ({ ...d, groups: [...(d.groups ?? []), { id, name: name.trim(), color, x: 30 + (groups.length % 4) * 230, y: 20 + Math.floor(groups.length / 4) * 140 }] }));
    setName(''); setStatus('گروه ساخته شد؛ عضویت مرحله‌ها را از فهرست مشخص کنید.');
  }
  return <details className="rounded-xl border border-indigo-300 bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-extrabold">گروه‌بندی نمایشی واحدها</summary><div className="space-y-3"><p>گروه فقط برای خوانایی است؛ واحد، مجوز یا ارجاع واقعی ایجاد نمی‌کند. عضویت را صریح انتخاب کنید؛ حرکت کارت روی مرز، عضویت را تغییر نمی‌دهد.</p>
    <form onSubmit={add} className="flex flex-wrap items-end gap-2"><label className="min-w-48 flex-1">نام گروه<input className={field} maxLength={50} value={name} onChange={e => setName(e.target.value)} placeholder="مثلاً منطقه ۸ فرضی" /></label><label>رنگ گروه<input type="color" className="mt-1 block h-11 w-20" value={color} onChange={e => setColor(e.target.value)} /></label><button className={button} disabled={groups.length >= 8}>ساخت گروه</button></form>
    <p role="status">{status}</p>
    {groups.length > 0 && <><h5 className="font-bold">عضویت مرحله‌ها</h5><div className="grid gap-2 sm:grid-cols-2">{draft.nodes.map(n => <label key={n.id} className="rounded border p-2">{n.name}<select className={field} value={n.groupId ?? ''} onChange={e => { const id = e.target.value || null; update(d => assignDemoGroup(d, n.id, id)); setStatus('عضویت مرحله تغییر کرد؛ امکان بازگردانی وجود دارد.'); }}><option value="">بدون گروه</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>)}</div><h5 className="font-bold">حرکت گروه بدون کشیدن</h5><div className="grid gap-2 sm:grid-cols-2">{groups.map(g => <div className="rounded-lg border p-2" key={g.id}><strong>{g.name}</strong> · {new Intl.NumberFormat('fa-IR').format(draft.nodes.filter(n => n.groupId === g.id).length)} مرحله<div className="flex flex-wrap gap-1">{([['بالا', 0, -30], ['پایین', 0, 30], ['چپ', -30, 0], ['راست', 30, 0]] as const).map(([label, dx, dy]) => <button type="button" key={label} className={button} aria-label={`حرکت ${g.name} به ${label}`} onClick={() => { update(d => moveDemoGroup(d, g.id, dx, dy)); setStatus('گروه و اعضایش حرکت کردند؛ امکان بازگردانی وجود دارد.'); }}>{label}</button>)}<button type="button" className={button} onClick={() => { update(d => removeDemoGroup(d, g.id)); setStatus('گروه حذف شد؛ مرحله‌ها و اتصال‌ها باقی ماندند.'); }}>حذف گروه</button></div></div>)}</div></>}
  </div></details>;
}
