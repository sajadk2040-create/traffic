import React, { useMemo, useState } from 'react';
import { UtilityReferralDemo } from './UtilityReferralDemo';
import { UtilitySpatialDemo } from './UtilitySpatialDemo';
import { DEMO_ACCESS_POINTS, DEMO_UTILITY_ASSETS, findDemoUtilityConflicts, type DemoAccessKind } from '../sim/utilityCoordinationDemo';

const accessType: Record<DemoAccessKind, string> = { surface_inlet: 'آبگیر سطحی', storm_inspection: 'بازدید شبکه آب سطحی', sewer_manhole: 'منهول فاضلاب' };
const stateLabel = { blocked: 'گزارش انسداد فرضی', unknown: 'نامشخص', reported_clear: 'گزارش فرضی باز بودن' };
const owners = ['شهرداری نمونه', 'آب نمونه', 'گاز نمونه', 'برق نمونه', 'مخابرات نمونه'];

/** Fully synthetic educational screen, isolated from projects, agencies and live infrastructure. */
export function UtilityCoordinationDemo() {
  const [start, setStart] = useState(20);
  const [end, setEnd] = useState(50);
  const [owner, setOwner] = useState(owners[0]);
  const conflicts = useMemo(() => findDemoUtilityConflicts({ corridor: 'demo-road', startM: start, endM: end }, DEMO_UTILITY_ASSETS), [start, end]);
  return <section dir="rtl" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 space-y-3 text-xs text-slate-900" aria-label="نمونه بررسی هماهنگی تأسیسات">
    <h3 className="font-bold text-sm">نمونه آموزشی تداخل حفاری، کانال مشترک و دسترسی آب سطحی</h3>
    <p className="font-bold text-amber-950">همه دستگاه‌ها، پروژه‌ها و تأسیسات این بخش فرضی‌اند. این صفحه به نقشه واقعی، مجوز، استعلام یا عملیات میدانی متصل نیست و برای حفاری یا تصمیم ایمنی قابل استفاده نیست.</p>
    <div className="flex flex-wrap gap-3 items-center"><label>متولی فرضی پروژه <select className="border rounded bg-white p-1" value={owner} onChange={e => setOwner(e.target.value)}>{owners.map(o => <option key={o}>{o}</option>)}</select></label><span>هزینه، مناقصه و قرارداد پروژه به متولی فرضی مربوط است؛ استعلام و هزینه هر دستگاه جداگانه‌اند.</span></div>
    <div className="grid sm:grid-cols-2 gap-2"><label>ابتدای بازه فرضی: {start} متر<input aria-label="ابتدای بازه فرضی" className="w-full" type="range" min="0" max="100" value={start} onChange={e => { const n = Number(e.target.value); setStart(n); setEnd(prev => Math.max(prev, n)); }} /></label><label>انتهای بازه فرضی: {end} متر<input aria-label="انتهای بازه فرضی" className="w-full" type="range" min="0" max="100" value={end} onChange={e => { const n = Number(e.target.value); setEnd(n); setStart(prev => Math.min(prev, n)); }} /></label></div>
    <div className="rounded border bg-white p-2"><strong>هم‌پوشانی احتمالی بر اساس زنجیره فرضی یک‌بعدی</strong><p>عمق، هندسه واقعی و کامل بودن اطلاعات بررسی نشده است. نبود نتیجه به معنی نبود تأسیسات نیست. استعلام رسمی و بررسی میدانی ضروری است.</p>
      {conflicts.length ? <ul className="list-disc mr-5">{conflicts.map(a => <li key={a.id}>{a.label} · متولی {a.agency} · بازه {a.startM} تا {a.endM} متر · عدم‌قطعیت فرضی {a.uncertaintyM} متر · تأیید نشده</li>)}</ul> : <p>در داده فرضی موردی پیدا نشد؛ این نتیجه تأیید ایمنی نیست.</p>}
      <p className="font-bold">هیچ استعلام یا مجوز واقعی صادر یا ارسال نشده است.</p>
    </div>
    <UtilitySpatialDemo />
    <UtilityReferralDemo key={`${owner}:${start}:${end}`} scopeRevision={`${owner}:${start}:${end}`} />
    <div className="rounded border bg-white p-2 space-y-1"><strong>بررسی مقدماتی کانال مشترک — بدون تأیید فنی</strong><p>نیازمند بررسی فضای زیرزمینی، آب زیرزمینی، دسترسی نگهداری، مسئولیت بهره‌برداری و نظر مستقل همه متولیان است. هم‌مکانی شبکه‌ها، به‌خصوص گاز و برق، به تأیید ضوابط و طراحی تخصصی نیاز دارد؛ این بخش چیدمان ایمن ارائه نمی‌کند.</p></div>
    <div className="rounded border bg-white p-2 space-y-1"><strong>نقاط دسترسی فرضی — آب سطحی و فاضلاب جداگانه</strong><ul className="list-disc mr-5">{DEMO_ACCESS_POINTS.map(p => <li key={p.id}>{p.label} · {accessType[p.kind]} · متر فرضی {p.locationM} · {stateLabel[p.state]}</li>)}</ul><p>جانمایی واقعی آبگیر یا دریچه نیازمند بررسی شیب، ظرفیت، ایمنی عابران، دسترسی نگهداری و تأیید متولی است. گزارش فرضی نشانه بازبودن واقعی نیست. به منهول فاضلاب به‌عنوان آبگیر سطحی اتکا نشود.</p></div>
  </section>;
}
