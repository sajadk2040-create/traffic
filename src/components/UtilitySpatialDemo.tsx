import React, { useMemo, useState } from 'react';
import { screenSyntheticUtilities, type UtilityLine } from '../sim/utilitySpatialScreen';

const lines: UtilityLine[] = [
  { id: 'water', label: 'خط آب فرضی', agency: 'آب فرضی', uncertaintyM: 4, points: [{ x: 5, y: 18 }, { x: 85, y: 48 }] },
  { id: 'gas', label: 'خط گاز فرضی', agency: 'گاز فرضی', uncertaintyM: 6, points: [{ x: 12, y: 75 }, { x: 55, y: 50 }, { x: 92, y: 65 }] },
  { id: 'power', label: 'کابل برق فرضی', agency: 'برق فرضی', uncertaintyM: 3, points: [{ x: 28, y: 5 }, { x: 36, y: 93 }] },
  { id: 'storm', label: 'آبروی فرضی', agency: 'امور شهر فرضی', uncertaintyM: 2, points: [{ x: 12, y: 88 }, { x: 90, y: 88 }] },
];
const color: Record<string, string> = { water: '#0369a1', gas: '#c2410c', power: '#a16207', storm: '#047857' };

export function UtilitySpatialDemo() {
  const [x, setX] = useState(32); const [y, setY] = useState(28);
  const work = { minX: x, minY: y, maxX: x + 20, maxY: y + 20 };
  const result = useMemo(() => screenSyntheticUtilities({ minX: x, minY: y, maxX: x + 20, maxY: y + 20 }, lines), [x, y]);
  return <section dir="rtl" className="rounded border border-slate-300 bg-white p-2 space-y-2" aria-label="نمونه دوبعدی بررسی تأسیسات">
    <strong>نمای آموزشی دوبعدی محدوده حفاری و خطوط فرضی</strong>
    <p>مختصات محلی، خطوط و دستگاه‌ها ساختگی‌اند و به نقشه واقعی متصل نیستند. محدوده حفاری و عدم‌قطعیت مکانی به‌صورت ساده بررسی می‌شوند؛ عمق، دقت منابع و کامل‌بودن داده بررسی نشده است.</p>
    <div className="grid sm:grid-cols-2 gap-3"><svg className="w-full max-w-xs bg-slate-50 border" viewBox="0 0 100 100" role="img" aria-label="چهار خط فرضی و مستطیل فرضی حفاری">
      {lines.map(l => <polyline key={l.id} points={l.points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color[l.id]} strokeWidth="1.5"><title>{l.label}</title></polyline>)}
      <rect x={work.minX} y={work.minY} width="20" height="20" fill="#fca5a5" fillOpacity=".35" stroke="#b91c1c" strokeWidth="1" />
    </svg><div className="space-y-2"><label className="block">موقعیت افقی محدوده فرضی: {x}<input aria-label="موقعیت افقی محدوده فرضی" className="w-full" type="range" min="0" max="80" value={x} onChange={e => setX(Number(e.target.value))} /></label><label className="block">موقعیت عمودی محدوده فرضی: {y}<input aria-label="موقعیت عمودی محدوده فرضی" className="w-full" type="range" min="0" max="80" value={y} onChange={e => setY(Number(e.target.value))} /></label><strong>نامزدهای بررسی فرضی:</strong>
      {result.candidates.length ? <ul className="list-disc mr-5">{result.candidates.map(c => <li key={c.id}>{c.label} — {c.agency}</li>)}</ul> : <p>در داده ساختگی نامزدی پیدا نشد.</p>}</div></div>
    <p className="font-bold text-amber-900">در هر حالت، حتی بدون نامزد، کامل‌بودن داده نامشخص است؛ نتیجه مجوز حفاری یا تأیید ایمنی نیست. احتمال اعلام تداخل اضافی وجود دارد و استعلام و بررسی میدانی لازم‌اند.</p>
  </section>;
}
