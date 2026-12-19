import React, { useEffect, useId, useRef, useState } from 'react';
import type { WorkflowDraft } from '../sim/workflowBuilderDemo';

type Point = { x: number; y: number };
const W = 900, H = 700, NW = 180, NH = 86;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
export function WorkflowBoardDemo({ draft, onEdit, onEndpoints, onEditEdge, onDeleteEdge }: { draft: WorkflowDraft; onEdit: (id: string) => void; onEndpoints: (from: string, to: string) => void; onEditEdge: (index: number) => void; onDeleteEdge: (index: number) => void }) {
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [mode, setMode] = useState<'edit' | 'source' | 'target'>('edit');
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null);
  const [panMode, setPanMode] = useState(false);
  useEffect(() => { setSelectedEdge(null); }, [draft.edges]);
  const viewport = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const connector = useRef<string | null>(null);
  const [source, setSource] = useState(''); const [focusId, setFocusId] = useState(''); const [notice, setNotice] = useState('');
  const pointer = useRef<{ id: string; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false); const marker = useId().replace(/:/g, '');
  const location = (id: string): Point => positions[id] ?? { x: 35 + (draft.nodes.findIndex(n => n.id === id) % 4) * 215, y: 70 + Math.floor(draft.nodes.findIndex(n => n.id === id) / 4) * 180 };
  const active = draft.nodes.some(n => n.id === focusId) ? focusId : (draft.nodes[0]?.id ?? '');
  const move = (id: string, p: Point) => setPositions(prev => ({ ...prev, [id]: { x: clamp(p.x, 0, W - NW), y: clamp(p.y, 0, H - NH) } }));
  const choose = (id: string) => {
    setFocusId(id);
    if (mode === 'edit') { onEdit(id); return; }
    if (mode === 'source') { setSource(id); setMode('target'); setNotice('اکنون مرحله مقصد را انتخاب کنید.'); return; }
    if (!draft.nodes.some(n => n.id === source)) { setSource(''); setMode('source'); setNotice('مبدأ دیگر موجود نیست؛ مبدأ را دوباره انتخاب کنید.'); return; }
    if (id === source) { setNotice('مقصد باید با مبدأ متفاوت باشد.'); return; }
    onEndpoints(source, id); setMode('edit'); setSource(''); setNotice('مبدأ و مقصد در فرم اتصال انتخاب شدند؛ عنوان شرط را وارد و اتصال را ثبت کنید.');
  };
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (mode !== 'edit' || panMode || e.button !== 0) return;
    const p = location(id); pointer.current = { id, startX: e.clientX, startY: e.clientY, x: p.x, y: p.y, moved: false }; e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = pointer.current; if (!p || p.id !== e.currentTarget.dataset.node) return;
    const dx = e.clientX - p.startX, dy = e.clientY - p.startY;
    if (Math.hypot(dx, dy) > 5) p.moved = true;
    if (p.moved) move(p.id, { x: p.x + dx, y: p.y + dy });
  };
  const finish = (e: React.PointerEvent<HTMLButtonElement>) => { const p = pointer.current; if (!p) return; suppressClick.current = p.moved; if (p.moved) { setFocusId(p.id); setNotice('جای مرحله در تخته نمونه تغییر کرد.'); } pointer.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); };
  const positionButtons = [['بالا', 0, -25], ['پایین', 0, 25], ['راست', 25, 0], ['چپ', -25, 0]] as const;
  return <section className="space-y-2 rounded-xl border border-indigo-300 bg-indigo-50 p-3" aria-label="تخته طراحی فرایند فرضی">
    <h4 className="font-extrabold">تخته طراحی نمونه</h4>
    <p>برای جابه‌جایی، مرحله را بکشید؛ برای جزئیات، روی آن بزنید. برای ساخت اتصال، ابتدا دکمه انتخاب مبدأ و سپس دو مرحله را انتخاب کنید.</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={btn} aria-pressed={panMode} onClick={() => { setPanMode(v => !v); setNotice(panMode ? 'حالت ویرایش فعال شد.' : 'حالت حرکت بوم فعال شد؛ روی فضای خالی بکشید.'); }}> {panMode ? 'پایان حرکت بوم' : 'حرکت بوم'}</button><button type="button" className={btn} aria-pressed={mode !== 'edit'} onClick={() => { setMode('source'); setSource(''); setNotice('مرحله مبدأ را انتخاب کنید.'); }}>انتخاب مبدأ و مقصد</button>{mode !== 'edit' && <button type="button" className={btn} onClick={() => { setMode('edit'); setSource(''); setNotice('انتخاب اتصال لغو شد.'); }}>لغو انتخاب اتصال</button>}<button type="button" className={btn} onClick={() => { setPositions({}); setNotice('چیدمان فرضی بازنشانی شد.'); }}>مرتب‌سازی اولیه</button></div>
    {selectedEdge !== null && draft.edges[selectedEdge] && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-300 bg-white p-2"><span>اتصال انتخاب‌شده: {draft.nodes.find(n => n.id === draft.edges[selectedEdge].from)?.name} ← {draft.nodes.find(n => n.id === draft.edges[selectedEdge].to)?.name} · {draft.edges[selectedEdge].condition}</span><button type="button" className={btn} onClick={() => onEditEdge(selectedEdge)}>ویرایش یا تغییر مقصد</button><button type="button" className={btn} onClick={() => { if (!window.confirm('این اتصال فرضی حذف شود؟')) return; onDeleteEdge(selectedEdge); setSelectedEdge(null); setNotice('اتصال فرضی حذف شد.'); }}>حذف اتصال</button></div>}
    <p role="status" className="min-h-[1.5em]">{notice || (mode === 'edit' ? 'حالت نمایش جزئیات و جابه‌جایی' : 'انتخاب اتصال')}</p>
    <div ref={viewport} dir="ltr" role="region" tabIndex={0} aria-label="تخته فرایند فرضی؛ برای مشاهده بقیه تخته جابه‌جا کنید" className="max-h-[65dvh] overflow-auto rounded-lg border bg-white" style={{ touchAction: panMode ? 'none' : 'pan-x pan-y' }} onPointerDown={e => { if (!panMode || e.button !== 0 || e.target !== e.currentTarget && !(e.target instanceof HTMLElement && e.target.dataset.canvas === 'true')) return; const el = e.currentTarget; pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; el.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (!pan.current) return; e.currentTarget.scrollLeft = pan.current.left - (e.clientX - pan.current.x); e.currentTarget.scrollTop = pan.current.top - (e.clientY - pan.current.y); }} onPointerUp={e => { pan.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }} onPointerCancel={() => { pan.current = null; }}><div data-canvas="true" style={{ width: W, height: H, position: 'relative' }}>
      <svg aria-hidden="true" width={W} height={H} className="absolute inset-0" style={{ pointerEvents: 'none' }}><defs><marker id={marker} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 Z" fill="#4338ca" /></marker></defs>{draft.edges.map((e, i) => { if (!draft.nodes.some(n => n.id === e.from) || !draft.nodes.some(n => n.id === e.to)) return null; const a = location(e.from), b = location(e.to); const x1 = a.x + NW / 2, y1 = a.y + NH / 2, x2 = b.x + NW / 2, y2 = b.y + NH / 2; const dx = x2 - x1, dy = y2 - y1; const t = Math.min(dx ? (NW / 2 + 4) / Math.abs(dx) : Infinity, dy ? (NH / 2 + 4) / Math.abs(dy) : Infinity, 1); return <g key={i}><line x1={x1} y1={y1} x2={x2 - dx * t} y2={y2 - dy * t} stroke={selectedEdge === i ? '#b45309' : '#4338ca'} strokeWidth={selectedEdge === i ? 4 : 2.5} markerEnd={`url(#${marker})`} pointerEvents="none" /><line x1={x1} y1={y1} x2={x2 - dx * t} y2={y2 - dy * t} stroke="transparent" strokeWidth="24" style={{ pointerEvents: panMode ? 'none' : 'stroke' }} onClick={() => { setSelectedEdge(i); setNotice('اتصال انتخاب شد؛ ویرایش یا حذف را انتخاب کنید.'); }} /></g>; })}</svg>
      {draft.nodes.map(n => { const p = location(n.id); return <button type="button" key={n.id} data-node={n.id} dir="rtl" style={{ position: 'absolute', left: p.x, top: p.y, width: NW, height: NH, touchAction: mode === 'edit' && !panMode ? 'none' : 'auto' }} className={`overflow-hidden rounded-2xl border-2 p-2 text-right shadow-sm focus-visible:outline focus-visible:outline-4 focus-visible:outline-indigo-800 ${source === n.id && mode === 'target' ? 'border-amber-600 bg-amber-50' : 'border-indigo-500 bg-indigo-50'}`} onPointerDown={e => startDrag(e, n.id)} onPointerMove={drag} onPointerUp={finish} onPointerCancel={() => { pointer.current = null; suppressClick.current = false; }} onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } choose(n.id); }}><strong className="block break-words">{n.name}</strong><span className="block break-words text-xs">{n.role}</span></button>; })}
      {draft.nodes.map(n => { const p = location(n.id); return <button key={`connector-${n.id}`} type="button" title="اتصال از این مرحله" aria-label={`کشیدن اتصال از ${n.name}`} style={{ position: 'absolute', left: p.x + NW - 20, top: p.y + NH - 20, width: 40, height: 40, touchAction: 'none' }} className="rounded-full border-2 border-white bg-indigo-700 font-bold text-white shadow focus-visible:outline focus-visible:outline-4 focus-visible:outline-amber-500 disabled:opacity-40" disabled={panMode || mode !== 'edit'} onPointerDown={e => { if (e.button !== 0) return; connector.current = n.id; e.currentTarget.setPointerCapture(e.pointerId); setNotice('دستگیره را روی مرحله مقصد رها کنید.'); }} onPointerUp={e => { const start = connector.current; connector.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-node]')?.dataset.node; if (!start || !target || start === target) { setNotice('اتصالی ثبت نشد؛ دستگیره را روی مرحله مقصد رها کنید یا از انتخاب مبدأ و مقصد استفاده کنید.'); return; } onEndpoints(start, target); setNotice('مبدأ و مقصد انتخاب شدند؛ عنوان شرط را در فرم اتصال وارد و ثبت کنید.'); }} onPointerCancel={() => { connector.current = null; setNotice('رسم اتصال لغو شد.'); }}>＋</button>; })}
    </div></div>
    <fieldset className="rounded-lg border bg-white p-2"><legend className="font-bold">جابه‌جایی بدون کشیدن</legend><label className="block">مرحله انتخابی<select className="mt-1 block min-h-[44px] w-full rounded border p-2" value={active} onChange={e => setFocusId(e.target.value)}>{draft.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label><div className="mt-2 flex flex-wrap gap-2">{positionButtons.map(([label, dx, dy]) => <button key={label} type="button" className={btn} disabled={!active} onClick={() => { const p = location(active); move(active, { x: p.x + dx, y: p.y + dy }); setNotice(`مرحله انتخابی به ${label} جابه‌جا شد.`); }}>{label}</button>)}</div></fieldset>
    <p className="text-xs">فلش‌ها جهت را نشان می‌دهند؛ برای نام شرط و اتصال‌های هم‌پوشان فهرست زیر را ببینید. محل شکل‌ها فقط نمای محلی است و با بازنشانی یا بستن پنجره پاک می‌شود.</p>
  </section>;
}
