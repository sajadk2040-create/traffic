import React, { useMemo, useState } from 'react';
import { IsolatedXrayDemo } from './IsolatedXrayDemo';
import { DEMO_AREA_BUILDINGS, selectDemoAreaBuildings, type AreaPoint } from '../sim/fireOperationalArea';

/** Isolated sample data only: no citizen reports, parcel records, incident access, or private plans. */
export function FireOperationalAreaDemo() {
  const [point, setPoint] = useState<AreaPoint>({ x: 47, y: 49 });
  const [radius, setRadius] = useState(35);
  const [uncertainty, setUncertainty] = useState(15);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const [viewerBuildingId, setViewerBuildingId] = useState<string | null>(null);
  const buildings = useMemo(() => selectDemoAreaBuildings(DEMO_AREA_BUILDINGS, point, radius, uncertainty, confirmedId), [point, radius, uncertainty, confirmedId]);
  const selectPoint = (p: AreaPoint) => { setPoint(p); setConfirmedId(null); };
  const viewerBuilding = DEMO_AREA_BUILDINGS.find(b => b.id === viewerBuildingId);
  if (viewerBuilding) return <IsolatedXrayDemo buildingLabel={viewerBuilding.label} onBack={() => setViewerBuildingId(null)} />;
  return <section dir="rtl" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 space-y-3 text-slate-900" aria-label="نمونه محدوده عملیاتی حادثه">
    <h3 className="font-extrabold text-sm">محدوده عملیاتی و ساختمان‌های مجاور · نمونه آزمایشی</h3>
    <p className="font-bold text-amber-950">تمام نقاط و ساختمان‌ها ساختگی هستند؛ این ابزار گزارش واقعی، نقشه املاک، انتخاب موقعیت جغرافیایی یا دسترسی تیم امداد را فراهم نمی‌کند و برای عملیات استفاده نشود.</p>
    <p>روی فضای خالی بوم نقطه تقریبی را انتخاب کنید؛ با انتخاب یک ساختمان، ماکت فرضی آن باز می‌شود. دایره کوچک میزان عدم‌قطعیت و دایره بزرگ محدوده بررسی است؛ این دایره‌ها مرز واقعی انتشار حریق نیستند.</p>
    <div className="grid md:grid-cols-2 gap-3">
      <svg viewBox="0 0 100 100" className="w-full max-w-sm border border-slate-400 bg-white touch-manipulation" role="group" aria-label="بوم نمونه ساختمان‌ها و محدوده حادثه" onClick={e => {
        const matrix = e.currentTarget.getScreenCTM(); if (!matrix) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        if (p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100) selectPoint({ x: Math.round(p.x), y: Math.round(p.y) });
      }}>
        <circle cx={point.x} cy={point.y} r={radius} fill="#fef3c7" stroke="#d97706" strokeWidth=".6" />
        <circle cx={point.x} cy={point.y} r={uncertainty} fill="#fee2e2" fillOpacity=".7" stroke="#dc2626" strokeWidth=".6" strokeDasharray="2 1" />
        {DEMO_AREA_BUILDINGS.map(b => <g key={b.id} transform={`translate(${b.x} ${b.y})`} role="button" tabIndex={0} aria-label={`نمای شماتیک ${b.label}`} style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); setViewerBuildingId(b.id); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setViewerBuildingId(b.id); } }}><rect x="-3" y="-3" width="6" height="6" rx="1" fill={b.id === confirmedId ? '#be123c' : '#475569'} /><text x="0" y="1" fontSize="3" textAnchor="middle" fill="white" pointerEvents="none">{b.id.toUpperCase()}</text></g>)}
        <circle cx={point.x} cy={point.y} r="1.5" fill="#dc2626" stroke="white" strokeWidth=".5" pointerEvents="none" />
      </svg>
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">{(['x', 'y'] as const).map(axis => <label key={axis}>مختصات نمونه {axis.toUpperCase()}<input className="w-full rounded border p-1" type="number" min="0" max="100" value={point[axis]} onChange={e => { if (e.target.value === '') return; const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 100) selectPoint({ ...point, [axis]: n }); }} /></label>)}</div>
        <label className="block">شعاع محدوده نمونه: {radius} متر<input type="range" className="w-full" min="10" max="80" value={radius} onChange={e => { const n = Number(e.target.value); setRadius(n); setUncertainty(prev => Math.min(prev, n)); setConfirmedId(null); }} /></label>
        <label className="block">عدم‌قطعیت موقعیت: {uncertainty} متر<input type="range" className="w-full" min="0" max={radius} value={uncertainty} onChange={e => { setUncertainty(Number(e.target.value)); setConfirmedId(null); }} /></label>
        <p>واحد و طبقه: <b>نامشخص</b>. {confirmedId ? 'انتخاب ساختمان صرفاً در این نمونه تأیید شده است.' : 'ساختمان حریق تأیید نشده است.'}</p>
        <ul className="space-y-1">{buildings.map(b => <li key={b.id} className="rounded border bg-white p-1.5 flex flex-wrap justify-between gap-2"><span>{b.label} ({b.id.toUpperCase()}) · فاصله تقریبی از مرکز: {Math.round(b.distanceM)} متر · {b.locationStatus === 'candidate' ? 'محل احتمالی، تأییدنشده' : b.locationStatus === 'confirmed' ? 'انتخاب‌شده در نمونه' : 'مجاور / نیازمند ارزیابی'}</span><div className="flex flex-wrap gap-2"><button className="min-h-[44px] rounded border border-slate-500 bg-white px-3 py-2" onClick={() => setViewerBuildingId(b.id)}>نمای شماتیک نمونه</button><button className="min-h-[44px] rounded bg-slate-700 px-3 py-2 text-white" onClick={() => setConfirmedId(b.id)}>انتخاب به‌عنوان محل نمونه</button></div></li>)}</ul>
        {!buildings.length && <p>در این نمونه ساختمانی در محدوده نیست؛ این نتیجه به معنی نبود خطر نیست.</p>}
        <button className="border rounded px-2 py-1 bg-white" onClick={() => setConfirmedId(null)}>پاک‌کردن انتخاب ساختمان</button>
      </div>
    </div>
    <p className="text-xs">فاصله‌ها فقط فاصله نقطه تا مرکز ساختمان فرضی‌اند، نه فاصله تا دیوار یا حدود ثبتی. خروج یک ساختمان از دایره به معنی ایمن‌بودن آن نیست. اطلاعات پلان، هیدرانت، باد و مواد خطرناک در این نمونه متصل نشده‌اند.</p>
  </section>;
}
