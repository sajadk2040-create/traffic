import React, { useEffect, useRef, useState } from 'react';
import { DEMO_XRAY_FLOORS, visibleDemoXrayMarks, type DemoXrayLayer } from '../sim/xrayViewDemo';

const layers: { id: DemoXrayLayer; label: string; color: string }[] = [
  { id: 'egress', label: 'خروج و راه‌پله', color: '#34d399' },
  { id: 'gas', label: 'گاز', color: '#fb923c' },
  { id: 'water', label: 'آب', color: '#38bdf8' },
];
const colors: Record<DemoXrayLayer, string> = { egress: '#34d399', gas: '#fb923c', water: '#38bdf8' };

/** Synthetic 2.5D visualization; contains no property records or authorization. */
export function IsolatedXrayDemo({ buildingLabel, onBack }: { buildingLabel: string; onBack: () => void }) {
  const [yaw, setYaw] = useState(32);
  const [pitch, setPitch] = useState(-30);
  const [zoom, setZoom] = useState(1);
  const [floorId, setFloorId] = useState<string | null>(null);
  const [visible, setVisible] = useState<DemoXrayLayer[]>(['egress', 'gas', 'water']);
  const [reducedMotion, setReducedMotion] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [spinning, setSpinning] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const floor = DEMO_XRAY_FLOORS.find(f => f.id === floorId);
  const marks = visibleDemoXrayMarks(floorId, visible);

  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => { setReducedMotion(e.matches); if (e.matches) setSpinning(false); };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!spinning || reducedMotion) return;
    let frame = 0, last: number | null = null;
    const tick = (time: number) => {
      if (last !== null) setYaw(value => (value + Math.min(time - last!, 100) * 0.009) % 360);
      last = time; frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [spinning, reducedMotion]);
  const stop = () => setSpinning(false);
  const move = (dyaw: number, dpitch: number) => { stop(); setYaw(v => (v + dyaw + 360) % 360); setPitch(v => Math.max(-75, Math.min(25, v + dpitch))); };

  return <section dir="rtl" className="rounded-2xl overflow-hidden bg-slate-950 text-white border border-slate-700 shadow-xl space-y-3 p-3" aria-label="نمای جداگانه ساختمان نمونه">
    <header className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-[10px] font-bold text-sky-300">X-RAY · نمای شماتیک آزمایشی</div><h3 className="font-extrabold text-base">{buildingLabel}</h3></div><button className="rounded-lg min-h-[44px] border border-slate-500 px-3 py-2 text-xs" onClick={onBack}>بازگشت به محدوده و ساختمان‌های مجاور</button></header>
    <p className="rounded-lg bg-amber-100 text-amber-950 p-2 text-xs font-bold">ساختمان و تمام جزئیات ساختگی‌اند و برای همه ساختمان‌های نمونه یکسان نمایش داده می‌شوند؛ داده واقعی، وضعیت تأیید، مجوز دسترسی یا مسیر امدادی در این نمایش وجود ندارد. برای عملیات استفاده نشود.</p>
    <div className="grid md:grid-cols-[minmax(0,1fr)_220px] gap-3">
      <div className="space-y-2"><div className="relative rounded-xl overflow-hidden border border-slate-700" role="img" aria-label="ماکت شماتیک فرضی؛ جهت دید با دکمه‌ها یا کشیدن قابل تغییر است" style={{ height: 290, perspective: '700px', touchAction: 'none', background: 'radial-gradient(ellipse at 50% 75%, #164e63 0%, #0f172a 55%, #020617 100%)', cursor: 'grab' }}
        onPointerDown={e => { stop(); drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={e => { if (!drag.current) return; const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y; drag.current = { x: e.clientX, y: e.clientY }; setYaw(v => (v + dx * 0.5 + 360) % 360); setPitch(v => Math.max(-75, Math.min(25, v - dy * 0.3))); }}
        onPointerUp={e => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
        <div aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '66%', width: 200, height: 140, transformStyle: 'preserve-3d', transform: `translate(-50%, -50%) rotateX(${pitch}deg) rotateY(${yaw}deg) scale(${zoom})` }}>
          {DEMO_XRAY_FLOORS.map((f, i) => <div key={f.id} style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `translateY(${-i * 38}px) rotateX(90deg)`, border: f.id === floorId ? '2px solid #38bdf8' : '1px solid #64748b', background: f.id === floorId ? 'rgba(14,116,144,.75)' : 'rgba(51,65,85,.48)', boxShadow: f.id === floorId ? '0 0 22px rgba(34,211,238,.65)' : '0 0 9px rgba(56,189,248,.15)' }}>
            <svg viewBox="0 0 100 100" width="100%" height="100%" preserveAspectRatio="none">
              <rect x="3" y="3" width="94" height="94" fill="none" stroke="#bae6fd" strokeWidth="1" strokeDasharray="3 2" />
              {f.id === floorId && marks.map(mark => <g key={mark.id}><circle cx={mark.x} cy={mark.y} r="3.6" fill={colors[mark.layer]} stroke="#fff" strokeWidth=".8" /><text x={mark.x + 4} y={mark.y + 1} fill="#fff" fontSize="4" stroke="#0f172a" strokeWidth=".7" paintOrder="stroke">{mark.label}</text></g>)}
            </svg>
          </div>)}
        </div>
        <div className="absolute bottom-2 left-2 text-[9px] text-slate-200 pointer-events-none">مدل مفهومی، نه هندسه واقعی</div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs"><button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500 disabled:opacity-50" disabled={reducedMotion} onClick={() => setSpinning(v => !v)}>{spinning && !reducedMotion ? 'توقف چرخش' : 'شروع چرخش'}</button>
        <button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500" onClick={() => move(-30, 0)}>چرخش چپ</button><button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500" onClick={() => move(30, 0)}>چرخش راست</button><button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500" onClick={() => { stop(); setPitch(-75); }}>نمای بالا</button><button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500" onClick={() => { stop(); setPitch(-30); setYaw(0); }}>نمای روبه‌رو</button><button className="border rounded-lg min-h-[44px] px-3 py-2 border-slate-500" onClick={() => { stop(); setYaw(32); setPitch(-30); setZoom(1); }}>بازنشانی</button>
        <label className="flex items-center gap-2">بزرگ‌نمایی<input type="range" min="0.7" max="1.4" step="0.1" value={zoom} onChange={e => { stop(); setZoom(Number(e.target.value)); }} /></label></div>
      {reducedMotion && <p className="text-xs text-amber-200">به دلیل تنظیم کاهش حرکت دستگاه، چرخش خودکار خاموش است.</p>}</div>
      <div className="rounded-xl bg-slate-900 border border-slate-700 p-3 space-y-3 text-xs"><div><strong>انتخاب طبقه</strong><div className="flex flex-wrap gap-1 mt-2">{DEMO_XRAY_FLOORS.map(f => <button key={f.id} aria-pressed={floorId === f.id} className={`rounded-lg min-h-[44px] px-3 py-2 border ${floorId === f.id ? 'bg-sky-700 border-sky-400' : 'border-slate-600'}`} onClick={() => { stop(); setFloorId(f.id); }}>{f.label}</button>)}</div></div>
        <div><strong>لایه‌های اطلاعاتی فرضی</strong><div className="space-y-1 mt-2">{layers.map(l => <label key={l.id} className="flex items-center gap-2"><input type="checkbox" checked={visible.includes(l.id)} onChange={e => { stop(); setVisible(prev => e.target.checked ? [...prev, l.id] : prev.filter(id => id !== l.id)); }} /><span style={{ color: l.color }}>{l.label}</span></label>)}</div></div>
        <div className="rounded-lg bg-slate-800 p-2 space-y-1"><strong>{floor ? floor.label : 'طبقه‌ای انتخاب نشده'}</strong>{!floor ? <p>یک طبقه را انتخاب کنید.</p> : floor.information === 'missing' ? <p className="text-amber-200">اطلاعات این طبقه موجود نیست؛ به معنی نبود خطر نیست.</p> : <><p className="text-amber-200">داده فرضی و تأییدنشده</p>{marks.length ? <ul className="list-disc mr-4">{marks.map(m => <li key={m.id}>{m.label}</li>)}</ul> : <p>در لایه‌های انتخاب‌شده المانی نمایش داده نمی‌شود؛ این نتیجه نشانه نبود خطر نیست.</p>}</>}</div>
      </div>
    </div>
  </section>;
}
