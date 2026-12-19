import React, { useState } from 'react';
import { moveSamplePurchase, samplePurchaseSteps, type SampleGoods } from '../sim/purchaseDeliveryDemo';
const button = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 font-bold disabled:opacity-40 motion-safe:transition-colors hover:bg-teal-50';
const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
export function PurchaseDeliveryDemo() {
  const [kind, setKind] = useState<SampleGoods>('consumable'); const [index, setIndex] = useState(0);
  const steps = samplePurchaseSteps(kind), current = steps[index];
  return <details className="rounded-xl border border-teal-400 bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-extrabold">نمونه آموزشی خرید و تحویل اقلام</summary><div className="space-y-3">
    <p className="rounded-lg border border-amber-300 bg-amber-50 p-2">فقط راهنمای فرضی است؛ خرید، بررسی اعتبار، موجودی، صدور کد اموال، ثبت فایل یا امضا انجام نمی‌شود. ترتیب واقعی به فرایند و اختیارات مصوب بستگی دارد.</p>
    <label className="block">نوع سناریوی فرضی<select className="mt-1 block min-h-[44px] w-full rounded border border-slate-400 bg-white p-2" value={kind} onChange={e => { setKind(e.target.value as SampleGoods); setIndex(0); }}><option value="consumable">قلم مصرفی</option><option value="asset">قلم اموالی</option></select></label>
    <div className="overflow-x-auto rounded-lg border"><table className="w-full min-w-[24rem] text-right"><caption className="p-2 text-right font-bold">جدول درخواست فرضی</caption><thead><tr className="bg-slate-100"><th className="p-2">قلم</th><th className="p-2">تعداد</th><th className="p-2">واحد</th><th className="p-2">نوع سناریو</th></tr></thead><tbody><tr><td className="p-2">{kind === 'asset' ? 'تجهیزات نمونه' : 'لوازم مصرفی نمونه'}</td><td className="p-2">{fa(2)}</td><td className="p-2">عدد</td><td className="p-2">{kind === 'asset' ? 'اموالی فرضی' : 'مصرفی فرضی'}</td></tr></tbody></table></div>
    <div role="status" className="rounded-xl border-2 border-teal-600 bg-teal-50 p-3 motion-safe:transition-colors"><p>گام {fa(index + 1)} از {fa(steps.length)} · صرفاً نمایش</p><h4 className="font-extrabold">{current.title}</h4><p>{current.description}</p><p><strong>فرم یا مدرک فرضی:</strong> {current.form}</p></div>
    <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={index === 0} onClick={() => setIndex(i => moveSamplePurchase(i, -1, kind))}>گام قبل</button><button type="button" className={button} disabled={index === steps.length - 1} onClick={() => setIndex(i => moveSamplePurchase(i, 1, kind))}>گام بعد</button></div>
    <details className="rounded-lg border p-2"><summary className="min-h-[44px] cursor-pointer font-bold">همه گام‌های فرضی</summary><ol className="space-y-1 pr-5">{steps.map((step, i) => <li key={step.id} className={i === index ? 'font-extrabold text-teal-800' : ''}>{fa(i + 1)}. {step.title}{i === index ? ' · گام نمایشی فعلی' : ''}</li>)}</ol></details>
    {kind === 'asset' && <p>برای جابه‌جایی متصدی، تحویل‌وتحول و صورت‌جلسه تسویه با حضور انبار در طراحی آینده بررسی می‌شود؛ این نمونه تسویه یا انتقال واقعی انجام نمی‌دهد.</p>}
  </div></details>;
}
