import React, { useEffect, useRef, useState } from 'react';
import { calibrateXrayImage, makeXrayItem, snapOpeningToWall, validXrayItem, xrayWarnings, XRAY_SYMBOLS, type XrayPoint, type XrayImageBounds, type XrayFloor, type XrayItem, type XrayKind, type XrayLayer } from '../sim/propertyXrayBuilder';

const layers: { id: XrayLayer; label: string }[] = [
  { id: 'structure', label: 'ساختمان' }, { id: 'water', label: 'آب' }, { id: 'gas', label: 'گاز' },
  { id: 'power', label: 'برق' }, { id: 'emergency', label: 'امداد' },
];
const input = 'border border-slate-300 rounded-lg px-2 py-1 w-full text-slate-900 bg-white';

/** Session-only prototype: no ownership claim, upload to server or emergency sharing. */
export function PropertyXrayBuilder({ onClose }: { onClose: () => void }) {
  const [floors, setFloors] = useState<XrayFloor[]>([{ id: 'ground', name: 'همکف', items: [] }]);
  const [floorId, setFloorId] = useState('ground');
  const [newFloor, setNewFloor] = useState('');
  const [tool, setTool] = useState<XrayKind>('wall');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [visible, setVisible] = useState<XrayLayer[]>(layers.map(l => l.id));
  const [backgrounds, setBackgrounds] = useState<Record<string, { url: string; bounds: XrayImageBounds; calibrated: boolean }>>({});
  const [calibrating, setCalibrating] = useState(false);
  const [points, setPoints] = useState<XrayPoint[]>([]);
  const [knownLength, setKnownLength] = useState('');
  const urls = useRef<string[]>([]);
  const [renovationCode, setRenovationCode] = useState('');
  const [plate, setPlate] = useState('');
  const [message, setMessage] = useState('');
  const floor = floors.find(f => f.id === floorId)!;
  const selected = floor.items.find(i => i.id === selectedId);
  useEffect(() => () => { urls.current.forEach(URL.revokeObjectURL); }, []);
  const changeItems = (items: XrayItem[]) => setFloors(prev => prev.map(f => f.id === floorId ? { ...f, items } : f));
  const update = (patch: Partial<XrayItem>) => {
    if (!selected) return;
    const next = { ...selected, ...patch };
    if (!validXrayItem(next)) { setMessage('مقدار نامعتبر است؛ ابعاد باید مثبت و حداکثر ۱۰۰ متر باشند.'); return; }
    setMessage('');
    changeItems(floor.items.map(i => i.id === selected.id ? next : i));
  };
  const addFloor = () => {
    const name = newFloor.trim();
    if (!name || floors.some(f => f.name === name)) { setMessage('نام طبقه را وارد کنید؛ نام تکراری مجاز نیست.'); return; }
    const id = crypto.randomUUID();
    setFloors([...floors, { id, name, items: [] }]); setFloorId(id); setSelectedId(null); setNewFloor(''); setMessage('');
  };
  return <div dir="rtl" className="fixed inset-0 z-[1400] bg-slate-950/70 flex justify-center items-center p-2" role="dialog" aria-modal="true" aria-label="ویرایشگر نقشه شماتیک ملک">
    <div className="w-full max-w-5xl max-h-[96vh] overflow-auto rounded-2xl bg-white text-slate-900 p-4 space-y-3 shadow-xl">
      <header className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">نقشه شماتیک ملک · پیش‌نویس آزمایشی</h2><button className="border rounded-lg px-3 py-1" onClick={() => { if (window.confirm('پیش‌نویس ذخیره نشده و با بستن پاک می‌شود. ادامه می‌دهید؟')) onClose(); }}>بستن</button></header>
      <p className="bg-amber-50 text-amber-900 rounded-lg p-2 text-sm">فقط در حافظه این صفحه است و با بستن پاک می‌شود؛ به پرونده ملک یا امداد متصل نیست. خروجی فایل حاوی اطلاعات حساس است؛ آن را امن نگه دارید. تصویر پس‌زمینه در خروجی ذخیره نمی‌شود. نقشه خوداظهاری است؛ برای عملیات واقعی یا ناوبری در دود استفاده نشود.</p>
      <div className="flex flex-wrap gap-2 text-sm"><button className="border rounded-lg px-2 py-1" onClick={() => {
        const blob = new Blob([JSON.stringify({ version: 1, renovationCode, plate, floors })], { type: 'application/json' });
        const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'property-xray-draft.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>ذخیره فایل پیش‌نویس</button><label className="border rounded-lg px-2 py-1">بازکردن پیش‌نویس JSON<input type="file" accept=".json,application/json" className="block max-w-48 text-xs" onChange={async e => {
        const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
        try {
          if (file.size > 1024 * 1024) throw new Error('size');
          const data: unknown = JSON.parse(await file.text());
          if (!data || typeof data !== 'object') throw new Error('format');
          const d = data as Record<string, unknown>;
          if (d.version !== 1 || typeof d.renovationCode !== 'string' || d.renovationCode.length > 100 || typeof d.plate !== 'string' || d.plate.length > 100 || !Array.isArray(d.floors) || d.floors.length < 1 || d.floors.length > 50) throw new Error('format');
          const ids = new Set<string>();
          const parsed: XrayFloor[] = d.floors.map((f: unknown) => {
            if (!f || typeof f !== 'object') throw new Error('floor');
            const v = f as Record<string, unknown>;
            if (typeof v.id !== 'string' || !v.id || v.id.length > 100 || ids.has(v.id) || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 100 || !Array.isArray(v.items) || v.items.length > 1000) throw new Error('floor');
            ids.add(v.id); const itemIds = new Set<string>();
            const items: XrayItem[] = v.items.map((o: unknown) => {
              if (!o || typeof o !== 'object') throw new Error('item');
              const i = o as XrayItem;
              if (typeof i.id !== 'string' || !i.id || i.id.length > 100 || itemIds.has(i.id) || !validXrayItem(i)) throw new Error('item');
              itemIds.add(i.id); return { id: i.id, kind: i.kind, x: i.x, y: i.y, width: i.width, height: i.height, rotation: i.rotation };
            });
            return { id: v.id, name: v.name, items };
          });
          if (!window.confirm('پیش‌نویس فعلی جایگزین می‌شود. ادامه می‌دهید؟')) return;
          setFloors(parsed); setFloorId(parsed[0].id); setSelectedId(null); setBackgrounds({}); setRenovationCode(d.renovationCode); setPlate(d.plate); setMessage('پیش‌نویس باز شد؛ تصویر پس‌زمینه باید دوباره انتخاب شود.');
        } catch { setMessage('فایل نامعتبر یا بیش از حد بزرگ است.'); }
      }} /></label></div>
      <div className="grid sm:grid-cols-2 gap-2 text-sm"><label>کد نوسازی (صرفاً یادداشت)<input className={input} value={renovationCode} onChange={e => setRenovationCode(e.target.value)} /></label><label>پلاک ثبتی (صرفاً یادداشت)<input className={input} value={plate} onChange={e => setPlate(e.target.value)} /></label></div>
      <div className="flex flex-wrap items-end gap-2 text-sm"><label>طبقه <select className={input} value={floorId} onChange={e => { setFloorId(e.target.value); setSelectedId(null); setCalibrating(false); setPoints([]); }}>
        {floors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select></label><label>نام طبقه جدید <input className={input} value={newFloor} onChange={e => setNewFloor(e.target.value)} placeholder="مثلاً زیرزمین ۱" /></label><button className="rounded-lg bg-slate-800 text-white px-3 py-1.5" onClick={addFloor}>افزودن طبقه</button>
      <label className="border rounded-lg px-2 py-1 cursor-pointer">تصویر پس‌زمینه این طبقه (PNG/JPEG)<input className="block max-w-48 text-xs" type="file" accept="image/png,image/jpeg" onChange={e => {
        const file = e.target.files?.[0]; if (!file) return;
        if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) { setMessage('فقط تصویر PNG یا JPEG تا ۵ مگابایت مجاز است.'); e.target.value = ''; return; }
        const url = URL.createObjectURL(file); urls.current.push(url); const targetFloor = floorId;
        const image = new Image(); image.onload = () => {
          const scale = Math.min(20 / image.naturalWidth, 15 / image.naturalHeight);
          setBackgrounds(prev => ({ ...prev, [targetFloor]: { url, bounds: { x: 0, y: 0, width: image.naturalWidth * scale, height: image.naturalHeight * scale }, calibrated: false } }));
        }; image.onerror = () => setMessage('تصویر قابل خواندن نیست.'); image.src = url;
        setCalibrating(false); setPoints([]); setMessage('تصویر فقط در حافظه مرورگر است و مقیاس آن کالیبره نشده است.'); e.target.value = '';
      }} /></label>{backgrounds[floorId] && <button className="border rounded-lg px-2 py-1" onClick={() => { setBackgrounds(prev => { const n = { ...prev }; delete n[floorId]; return n; }); setCalibrating(false); setPoints([]); }}>حذف تصویر</button>}</div>
      {backgrounds[floorId] && <div className="flex flex-wrap items-end gap-2 text-sm rounded-lg bg-slate-100 p-2">
        <button className="border rounded-lg px-2 py-1" onClick={() => { setCalibrating(!calibrating); setPoints([]); }}>{calibrating ? 'لغو کالیبراسیون' : 'کالیبره کردن تصویر'}</button>
        <span>{backgrounds[floorId].calibrated ? 'مقیاس تخمینی تنظیم شده' : 'مقیاس تنظیم نشده'}</span>
        {calibrating && <><span>دو نقطه روی تصویر بزنید ({points.length}/۲)</span><label>فاصله واقعی (متر)<input type="number" min="0.01" step="0.01" className={input} value={knownLength} onChange={e => setKnownLength(e.target.value)} /></label>
          <button className="bg-sky-700 text-white rounded-lg px-2 py-1" onClick={() => {
            const bg = backgrounds[floorId]; const result = points.length === 2 ? calibrateXrayImage(bg.bounds, points[0], points[1], Number(knownLength)) : null;
            if (!result) { setMessage('دو نقطه مجزا و فاصله معتبر وارد کنید.'); return; }
            setBackgrounds(prev => ({ ...prev, [floorId]: { ...bg, bounds: result, calibrated: true } })); setCalibrating(false); setPoints([]); setMessage('مقیاس تقریبی تنظیم شد؛ دقت به صحت تصویر و اندازه واردشده بستگی دارد.');
          }}>اعمال مقیاس</button></>}
      </div>}
      <div className="flex flex-wrap gap-1" aria-label="المان‌های آماده">{(Object.keys(XRAY_SYMBOLS) as XrayKind[]).map(k => <button key={k} type="button" onClick={() => setTool(k)} aria-pressed={tool === k} className={`text-xs rounded-lg border px-2 py-1.5 ${tool === k ? 'bg-sky-700 text-white' : 'bg-slate-50'}`}>{XRAY_SYMBOLS[k].label}</button>)}</div>
      <div className="flex flex-wrap gap-3 text-xs">{layers.map(l => <label key={l.id}><input type="checkbox" checked={visible.includes(l.id)} onChange={e => setVisible(e.target.checked ? [...visible, l.id] : visible.filter(x => x !== l.id))} /> {l.label}</label>)}</div>
      <p className="text-xs text-slate-600">المان را انتخاب کنید و روی بوم بزنید؛ برای ویرایش، خود المان را انتخاب کنید. شبکه ۲۵ سانتی‌متری؛ بوم ۲۰ × ۱۵ متر. در و پنجره هنگام افزودن در نزدیکی دیوار به آن می‌چسبند؛ اتصال دائمی نیست.</p>
      <div className="grid md:grid-cols-[2fr_1fr] gap-3"><svg role="img" aria-label="بوم نقشه شماتیک" viewBox="0 0 20 15" className="w-full border border-slate-400 bg-slate-50 touch-manipulation" onClick={e => {
        const svg = e.currentTarget; const matrix = svg.getScreenCTM(); if (!matrix) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        if (p.x < 0 || p.y < 0 || p.x > 20 || p.y > 15) return;
        if (calibrating) {
          const bg = backgrounds[floorId]?.bounds;
          if (!bg || p.x < bg.x || p.y < bg.y || p.x > bg.x + bg.width || p.y > bg.y + bg.height) { setMessage('نقطه باید روی تصویر پس‌زمینه باشد.'); return; }
          setMessage(''); setPoints(prev => prev.length >= 2 ? [{ x: p.x, y: p.y }] : [...prev, { x: p.x, y: p.y }]); return;
        }
        const x = Math.min(19.75, p.x), y = Math.min(14.75, p.y);
        const initial = makeXrayItem(tool, x, y, crypto.randomUUID());
        const item = snapOpeningToWall(initial, floor.items) ?? initial;
        if ((tool === 'door' || tool === 'window') && item === initial) setMessage('دیوار مناسبی نزدیک این المان پیدا نشد؛ به صورت مستقل قرار گرفت.'); else setMessage('');
        changeItems([...floor.items, item]); setSelectedId(item.id);
      }}>
        <defs><pattern id="xray-grid" width="0.25" height="0.25" patternUnits="userSpaceOnUse"><path d="M .25 0 L 0 0 0 .25" fill="none" stroke="#cbd5e1" strokeWidth=".015" /></pattern></defs>
        {backgrounds[floorId] && <image href={backgrounds[floorId].url} {...backgrounds[floorId].bounds} preserveAspectRatio="none" opacity="0.55" />}
        <rect width="20" height="15" fill="url(#xray-grid)" />
        {floor.items.filter(i => visible.includes(XRAY_SYMBOLS[i.kind].layer)).map(i => <g key={i.id} transform={`translate(${i.x} ${i.y}) rotate(${i.rotation})`} onClick={e => { if (!calibrating) { e.stopPropagation(); setSelectedId(i.id); } }} style={{ cursor: 'pointer' }}>
          <rect width={i.width} height={i.height} fill={XRAY_SYMBOLS[i.kind].color} fillOpacity="0.65" stroke={selectedId === i.id ? '#dc2626' : '#0f172a'} strokeWidth="0.07" />
          {i.kind === 'stairs' && [1,2,3,4].map(n => <line key={n} x1="0" x2={i.width} y1={i.height*n/5} y2={i.height*n/5} stroke="white" strokeWidth="0.06" />)}
          <text x="0" y={Math.max(i.height + 0.22, 0.3)} fontSize="0.22" fill="#0f172a" stroke="white" strokeWidth="0.04" paintOrder="stroke" style={{ pointerEvents: 'none' }}>{XRAY_SYMBOLS[i.kind].label}</text>
          {i.kind === 'wall' && <text x={i.width / 2} y={-0.15} fontSize="0.27" textAnchor="middle" fill="#0f172a" stroke="white" strokeWidth="0.06" paintOrder="stroke" style={{ pointerEvents: 'none' }}>{i.width.toFixed(2)} m</text>}
          <title>{XRAY_SYMBOLS[i.kind].label}</title>
        </g>)}
        {calibrating && points.map((p, idx) => <circle key={idx} cx={p.x} cy={p.y} r="0.13" fill="#dc2626" pointerEvents="none" />)}
      </svg>
      <div className="space-y-2 text-sm">{selected ? <><strong>{XRAY_SYMBOLS[selected.kind].label}</strong><p className="text-xs">مختصات گوشه بالا-چپ، بر حسب متر</p>
        {(['x', 'y', 'width', 'height', 'rotation'] as const).map(key => <label key={key} className="block">{{x:'موقعیت افقی', y:'موقعیت عمودی', width:'عرض (متر)', height:'ارتفاع (متر)', rotation:'چرخش (درجه)'}[key]}<input className={input} type="number" step={key === 'rotation' ? 15 : 0.25} value={selected[key]} onChange={e => { if (e.target.value !== '') update({ [key]: Number(e.target.value) }); }} /></label>)}
        <button className="rounded-lg bg-red-700 text-white px-3 py-1" onClick={() => { changeItems(floor.items.filter(i => i.id !== selected.id)); setSelectedId(null); }}>حذف المان</button></> : <p>برای ویرایش ابعاد و موقعیت یک المان را انتخاب کنید.</p>}
        <div className="text-amber-800 text-xs">{xrayWarnings(floor.items).map(w => <p key={w}>⚠ {w}</p>)}</div>{message && <p role="status" className="text-rose-700">{message}</p>}
      </div></div>
    </div>
  </div>;
}
