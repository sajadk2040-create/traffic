import React, { useEffect, useId, useRef, useState } from 'react';
import { WorkflowQuickAddDemo } from './WorkflowQuickAddDemo';
import { boardEdgeGeometry } from '../sim/workflowBoardGeometry';
import type { WorkflowDraft } from '../sim/workflowBuilderDemo';

type Point = { x: number; y: number };
const W = 1200, H = 900, NW = 180, NH = 90;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
function boundary(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return a;
  const t = Math.min(dx ? (NW / 2 + 3) / Math.abs(dx) : Infinity, dy ? (NH / 2 + 3) / Math.abs(dy) : Infinity, 1);
  return { x: b.x - dx * t, y: b.y - dy * t };
}
function curve(a: Point, b: Point) {
  const bend = clamp(Math.abs(b.x - a.x) * .45, 70, 220);
  const dir = b.x >= a.x ? 1 : -1;
  return `M ${a.x} ${a.y} C ${a.x + bend * dir} ${a.y}, ${b.x - bend * dir} ${b.y}, ${b.x} ${b.y}`;
}
export function WorkflowBoardDemo({ draft, onEdit, onEndpoints, onEditEdge, onDeleteEdge, onQuickAdd }: { draft: WorkflowDraft; onEdit: (id: string) => void; onEndpoints: (from: string, to: string) => void; onEditEdge: (index: number) => void; onDeleteEdge: (index: number) => void; onQuickAdd: (title: string, role: string) => string | null }) {
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [mode, setMode] = useState<'edit' | 'source' | 'target'>('edit');
  const [menu, setMenu] = useState<{ x: number; y: number; point: Point } | null>(null);
  const [quick, setQuick] = useState<{ kind: 'stage' | 'role' | 'person'; point: Point } | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longStart = useRef<Point | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null);
  const [edgeMenu, setEdgeMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [hoveredNode, setHoveredNode] = useState('');
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [source, setSource] = useState(''); const [focusId, setFocusId] = useState(''); const [notice, setNotice] = useState('');
  const [zoom, setZoom] = useState(1); const zoomRef = useRef(1);
  const viewport = useRef<HTMLDivElement>(null); const canvas = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const pointer = useRef<{ id: string; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false); const connector = useRef<string | null>(null); const [preview, setPreview] = useState<{ from: string; point: Point } | null>(null);
  const marker = useId().replace(/:/g, '');
  useEffect(() => { setSelectedEdge(null); setEdgeMenu(null); }, [draft.edges]);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);
  const location = (id: string): Point => positions[id] ?? { x: 50 + (draft.nodes.findIndex(n => n.id === id) % 4) * 260, y: 100 + Math.floor(draft.nodes.findIndex(n => n.id === id) / 4) * 220 };
  const center = (id: string) => { const p = location(id); return { x: p.x + NW / 2, y: p.y + NH / 2 }; };
  const overlaps = draft.edges.some(e => draft.nodes.some(n => n.id === e.from) && draft.nodes.some(n => n.id === e.to) && boardEdgeGeometry(center(e.from), center(e.to), NW, NH).overlap);
  const active = draft.nodes.some(n => n.id === focusId) ? focusId : (draft.nodes[0]?.id ?? '');
  const move = (id: string, p: Point) => setPositions(prev => ({ ...prev, [id]: { x: clamp(p.x, 0, W - NW), y: clamp(p.y, 0, H - NH) } }));
  function zoomAt(next: number, clientX?: number, clientY?: number) {
    const el = viewport.current; if (!el) return;
    const z = clamp(next, .5, 2); const rect = el.getBoundingClientRect();
    const x = clientX === undefined ? el.clientWidth / 2 : clientX - rect.left;
    const y = clientY === undefined ? el.clientHeight / 2 : clientY - rect.top;
    const worldX = (el.scrollLeft + x) / zoomRef.current, worldY = (el.scrollTop + y) / zoomRef.current;
    zoomRef.current = z; setZoom(z);
    requestAnimationFrame(() => { el.scrollLeft = worldX * z - x; el.scrollTop = worldY * z - y; });
  }
  useEffect(() => {
    const el = viewport.current; if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, []);
  const choose = (id: string) => {
    setFocusId(id);
    if (mode === 'edit') { onEdit(id); return; }
    if (mode === 'source') { setSource(id); setMode('target'); setNotice('اکنون مرحله مقصد را انتخاب کنید.'); return; }
    if (!draft.nodes.some(n => n.id === source)) { setSource(''); setMode('source'); setNotice('مبدأ دیگر موجود نیست؛ مبدأ را دوباره انتخاب کنید.'); return; }
    if (id === source) { setNotice('مقصد باید با مبدأ متفاوت باشد.'); return; }
    onEndpoints(source, id); setMode('edit'); setSource(''); setNotice('مسیر را در پنجره بازشده تکمیل کنید.');
  };
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (mode !== 'edit' || e.button !== 0) return;
    const p = location(id); pointer.current = { id, startX: e.clientX, startY: e.clientY, x: p.x, y: p.y, moved: false }; e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = pointer.current; if (!p || p.id !== e.currentTarget.dataset.node) return;
    const dx = e.clientX - p.startX, dy = e.clientY - p.startY;
    if (Math.hypot(dx, dy) > 5) p.moved = true;
    if (p.moved) move(p.id, { x: p.x + dx / zoomRef.current, y: p.y + dy / zoomRef.current });
  };
  const finish = (e: React.PointerEvent<HTMLButtonElement>) => { const p = pointer.current; if (!p) return; suppressClick.current = p.moved; if (p.moved) { setFocusId(p.id); setNotice('جای مرحله در تخته نمونه تغییر کرد.'); } pointer.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); };
  const worldPoint = (x: number, y: number) => { const r = canvas.current!.getBoundingClientRect(); return { x: (x - r.left) / zoomRef.current, y: (y - r.top) / zoomRef.current }; };
  const openMenu = (clientX: number, clientY: number) => { if (!canvas.current) return; setMenu({ x: clamp(clientX, 8, Math.max(8, window.innerWidth - 250)), y: clamp(clientY, 8, Math.max(8, window.innerHeight - 220)), point: worldPoint(clientX, clientY) }); };
  const showNode = (id: string) => { if (hoverTimer.current) clearTimeout(hoverTimer.current); setHoveredNode(id); };
  const hideNode = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => setHoveredNode(''), 180); };
  const deleteEdge = (index: number) => { if (!draft.edges[index] || !window.confirm('این اتصال فرضی حذف شود؟')) return; onDeleteEdge(index); setSelectedEdge(null); setEdgeMenu(null); setNotice('اتصال فرضی حذف شد.'); };
  const positionButtons = [['بالا', 0, -25], ['پایین', 0, 25], ['راست', 25, 0], ['چپ', -25, 0]] as const;
  return <section className="space-y-2 rounded-xl border border-indigo-300 bg-indigo-50 p-3" aria-label="تخته طراحی فرایند فرضی">
    <h4 className="font-extrabold">تخته طراحی نمونه</h4>
    <p>برای افزودن، روی فضای خالی کلیک راست یا لمس طولانی کنید. فضای خالی را بکشید تا بوم حرکت کند؛ چرخ ماوس اندازه را تغییر می‌دهد. مرحله را برای جابه‌جایی بکشید یا برای ویرایش انتخاب کنید. برای اتصال، نشانگر را روی مرحله ببرید و دستگیره موقت کنار آن را به مقصد بکشید. اتصال انتخاب‌شده را می‌توانید با کلید حذف پاک کنید.</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={() => { const r = viewport.current?.getBoundingClientRect(); if (r) openMenu(r.left + Math.min(r.width / 2, 250), r.top + Math.min(r.height / 2, 200)); }}>افزودن روی بوم</button><button type="button" className={btn} aria-pressed={mode !== 'edit'} onClick={() => { setMode('source'); setSource(''); setNotice('مرحله مبدأ را انتخاب کنید.'); }}>انتخاب مبدأ و مقصد بدون کشیدن</button>{mode !== 'edit' && <button type="button" className={btn} onClick={() => { setMode('edit'); setSource(''); setNotice('انتخاب اتصال لغو شد.'); }}>لغو انتخاب اتصال</button>}<button type="button" className={btn} onClick={() => zoomAt(zoomRef.current * 1.2)}>بزرگ‌نمایی</button><button type="button" className={btn} onClick={() => zoomAt(zoomRef.current / 1.2)}>کوچک‌نمایی</button><button type="button" className={btn} onClick={() => zoomAt(1)}>اندازه اولیه</button><button type="button" className={btn} onClick={() => { const el = viewport.current; if (!el) return; const z = clamp(Math.min(el.clientWidth / W, el.clientHeight / H), .5, 2); zoomRef.current = z; setZoom(z); requestAnimationFrame(() => { el.scrollLeft = 0; el.scrollTop = 0; }); }}>نمایش کل</button><button type="button" className={btn} onClick={() => { setPositions({}); setNotice('چیدمان فرضی بازنشانی شد.'); }}>مرتب‌سازی اولیه</button><span className="self-center">{new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 }).format(zoom * 100)}٪</span></div>
    {selectedEdge !== null && draft.edges[selectedEdge] && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-300 bg-white p-2"><span>اتصال انتخاب‌شده: {draft.nodes.find(n => n.id === draft.edges[selectedEdge].from)?.name} ← {draft.nodes.find(n => n.id === draft.edges[selectedEdge].to)?.name} · {draft.edges[selectedEdge].condition}</span><button type="button" className={btn} onClick={() => onEditEdge(selectedEdge)}>ویرایش یا تغییر مقصد</button><button type="button" className={btn} onClick={() => deleteEdge(selectedEdge)}>حذف اتصال</button></div>}
    {overlaps && <p role="status" className="rounded bg-amber-100 p-2">برخی مرحله‌های متصل روی هم قرار دارند؛ برای دیدن پیکان‌ها آنها را از هم دور کنید.</p>}
    <p role="status" className="min-h-[1.5em]">{notice || 'حالت نمایش جزئیات و جابه‌جایی'}</p>
    <div ref={viewport} dir="ltr" role="region" tabIndex={0} aria-label="بوم فرایند فرضی؛ با کشیدن فضای خالی جابه‌جا کنید" className="h-[min(65dvh,600px)] overflow-auto rounded-lg border bg-white" style={{ touchAction: 'none' }} onKeyDown={e => { if (e.key === 'Delete' && selectedEdge !== null && e.target === e.currentTarget) { e.preventDefault(); deleteEdge(selectedEdge); } else if (e.key === 'Escape') { setSelectedEdge(null); setEdgeMenu(null); } }} onContextMenu={e => { if (!(e.target instanceof HTMLElement && e.target.dataset.canvas === 'true')) return; e.preventDefault(); openMenu(e.clientX, e.clientY); }} onPointerDown={e => { if (e.button !== 0 || !(e.target instanceof HTMLElement && e.target.dataset.canvas === 'true')) return; const el = e.currentTarget; if (e.pointerType === 'touch') { longStart.current = { x: e.clientX, y: e.clientY }; longPress.current = setTimeout(() => { pan.current = null; openMenu(e.clientX, e.clientY); }, 650); } touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); if (touches.current.size === 2) { if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null; const [a, b] = Array.from(touches.current.values()); pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: zoomRef.current }; pan.current = null; } else if (touches.current.size === 1) pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; }} onPointerMove={e => { if (longStart.current && Math.hypot(e.clientX - longStart.current.x, e.clientY - longStart.current.y) > 8 && longPress.current) { clearTimeout(longPress.current); longPress.current = null; } if (!touches.current.has(e.pointerId)) return; touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch.current && touches.current.size === 2) { const [a, b] = Array.from(touches.current.values()); if (pinch.current.distance > 0) zoomAt(pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance, (a.x + b.x) / 2, (a.y + b.y) / 2); return; } if (!pan.current) return; e.currentTarget.scrollLeft = pan.current.left - (e.clientX - pan.current.x); e.currentTarget.scrollTop = pan.current.top - (e.clientY - pan.current.y); }} onPointerUp={e => { if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null; touches.current.delete(e.pointerId); pan.current = null; pinch.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }} onPointerCancel={e => { if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null; touches.current.delete(e.pointerId); pan.current = null; pinch.current = null; }}><div data-canvas="true" style={{ width: W * zoom, height: H * zoom, position: 'relative' }}><div ref={canvas} data-canvas="true" style={{ width: W, height: H, position: 'absolute', transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
      <svg aria-hidden="true" width={W} height={H} className="absolute inset-0" style={{ pointerEvents: 'none' }}><defs><marker id={marker} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 Z" fill="#4338ca" /></marker></defs>{draft.edges.map((e, i) => { if (!draft.nodes.some(n => n.id === e.from) || !draft.nodes.some(n => n.id === e.to)) return null; const a = center(e.from), b = center(e.to); const geometry = boardEdgeGeometry(a, b, NW, NH); if (geometry.overlap) return null; const d = geometry.path; return <g key={i}><path d={d} fill="none" stroke={selectedEdge === i ? '#b45309' : '#4338ca'} strokeWidth={selectedEdge === i ? 4 : 2.5} markerEnd={`url(#${marker})`} pointerEvents="none" /><path d={d} fill="none" stroke="transparent" strokeWidth="28" style={{ pointerEvents: 'stroke' }} onClick={() => { setSelectedEdge(i); setEdgeMenu(null); viewport.current?.focus({ preventScroll: true }); setNotice('اتصال انتخاب شد؛ ویرایش یا حذف را انتخاب کنید.'); }} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setSelectedEdge(i); setEdgeMenu({ index: i, x: clamp(event.clientX, 8, Math.max(8, window.innerWidth - 230)), y: clamp(event.clientY, 8, Math.max(8, window.innerHeight - 190)) }); }} /></g>; })}{preview && <path d={curve(boundary(preview.point, center(preview.from)), preview.point)} fill="none" stroke="#7c3aed" strokeWidth="3" strokeDasharray="8 6" markerEnd={`url(#${marker})`} />}</svg>
      {draft.nodes.map(n => { const p = location(n.id); return <button type="button" key={n.id} data-node={n.id} dir="rtl" style={{ position: 'absolute', left: p.x, top: p.y, width: NW, height: NH, touchAction: 'none' }} className={`overflow-hidden rounded-2xl border-2 p-2 text-right shadow-sm motion-safe:transition-colors focus-visible:outline focus-visible:outline-4 focus-visible:outline-indigo-800 ${source === n.id && mode === 'target' ? 'border-amber-600 bg-amber-50' : 'border-indigo-500 bg-indigo-50'}`} onPointerEnter={() => showNode(n.id)} onPointerLeave={hideNode} onFocus={() => showNode(n.id)} onBlur={hideNode} onPointerDown={e => startDrag(e, n.id)} onPointerMove={drag} onPointerUp={finish} onPointerCancel={() => { pointer.current = null; suppressClick.current = false; }} onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } choose(n.id); }}><strong className="block break-words">{n.name}</strong><span className="block break-words text-xs">{n.role}</span></button>; })}
      {draft.nodes.map(n => { const p = location(n.id); return <button key={`connector-${n.id}`} type="button" title="اتصال از این مرحله" aria-label={`کشیدن اتصال از ${n.name}`} style={{ position: 'absolute', left: p.x + NW - 20, top: p.y + NH / 2 - 20, width: 40, height: 40, touchAction: 'none' }} className={`rounded-md border-2 border-white bg-indigo-700 shadow focus-visible:opacity-100 focus-visible:outline focus-visible:outline-4 focus-visible:outline-amber-500 motion-safe:transition-opacity ${hoveredNode === n.id || focusId === n.id ? 'opacity-100' : 'pointer-events-none opacity-0'}`} disabled={mode !== 'edit'} onPointerEnter={() => showNode(n.id)} onPointerLeave={hideNode} onFocus={() => showNode(n.id)} onBlur={hideNode} onPointerDown={e => { if (e.button !== 0) return; connector.current = n.id; setPreview({ from: n.id, point: worldPoint(e.clientX, e.clientY) }); e.currentTarget.setPointerCapture(e.pointerId); setNotice('دستگیره را روی مرحله مقصد رها کنید.'); }} onPointerMove={e => { if (connector.current === n.id) setPreview({ from: n.id, point: worldPoint(e.clientX, e.clientY) }); }} onPointerUp={e => { const start = connector.current; connector.current = null; setPreview(null); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-node]')?.dataset.node; if (!start || !target || start === target) { setNotice('اتصالی ثبت نشد؛ دستگیره را روی مرحله مقصد رها کنید یا از انتخاب مبدأ و مقصد استفاده کنید.'); return; } onEndpoints(start, target); setNotice('مسیر را در پنجره بازشده تکمیل کنید.'); }} onPointerCancel={() => { connector.current = null; setPreview(null); setNotice('رسم اتصال لغو شد.'); }}><span aria-hidden="true" className="block h-2 w-2 rounded-sm bg-white mx-auto" /></button>; })}
    </div></div></div>
    {edgeMenu && draft.edges[edgeMenu.index] && <div dir="rtl" role="group" aria-label="گزینه‌های اتصال فرضی" style={{ position: 'fixed', left: edgeMenu.x, top: edgeMenu.y, zIndex: 10000 }} className="w-56 space-y-1 rounded-xl border border-indigo-300 bg-white p-2 shadow-xl"><button type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-indigo-50" onClick={() => { const i = edgeMenu.index; setEdgeMenu(null); onEditEdge(i); }}>ویرایش یا تغییر مقصد</button><button type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-rose-50" onClick={() => deleteEdge(edgeMenu.index)}>حذف اتصال</button><button type="button" className={btn} onClick={() => setEdgeMenu(null)}>بستن</button></div>}
    {menu && <div dir="rtl" role="group" aria-label="افزودن در بوم" style={{ position: 'fixed', left: menu.x, top: menu.y, zIndex: 10000 }} className="w-60 space-y-1 rounded-xl border border-indigo-300 bg-white p-2 shadow-xl">{([['stage', 'افزودن مرحله'], ['role', 'افزودن با سمت نمونه'], ['person', 'افزودن با شخص نمونه']] as const).map(([kind, title]) => <button key={kind} type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-indigo-50 focus-visible:outline focus-visible:outline-indigo-700" onClick={() => { setQuick({ kind, point: menu.point }); setMenu(null); }}>{title}</button>)}<button type="button" className={btn} onClick={() => setMenu(null)}>بستن</button></div>}
    {quick && <WorkflowQuickAddDemo kind={quick.kind} close={() => setQuick(null)} add={(title, role) => { const id = onQuickAdd(title, role); if (id) { move(id, { x: quick.point.x - NW / 2, y: quick.point.y - NH / 2 }); setNotice('مرحله ساختگی به بوم اضافه شد.'); } else setNotice('حداکثر تعداد مرحله‌های نمونه تکمیل شده است.'); setQuick(null); }} />}
    <fieldset className="rounded-lg border bg-white p-2"><legend className="font-bold">جابه‌جایی بدون کشیدن</legend><label className="block">مرحله انتخابی<select className="mt-1 block min-h-[44px] w-full rounded border p-2" value={active} onChange={e => setFocusId(e.target.value)}>{draft.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label><div className="mt-2 flex flex-wrap gap-2">{positionButtons.map(([label, dx, dy]) => <button key={label} type="button" className={btn} disabled={!active} onClick={() => { const p = location(active); move(active, { x: p.x + dx, y: p.y + dy }); setNotice(`مرحله انتخابی به ${label} جابه‌جا شد.`); }}>{label}</button>)}</div></fieldset>
    <p className="text-xs">برای نام شرط و اتصال‌های هم‌پوشان فهرست زیر را ببینید. چیدمان فقط محلی است؛ برای تغییر اندازه می‌توانید از دکمه‌ها یا حرکت دو انگشت روی فضای خالی استفاده کنید.</p>
  </section>;
}
