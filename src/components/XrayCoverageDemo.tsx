import React, { useMemo, useRef, useState } from 'react';
import { addDemoCampaign, addDemoVisit, recordDemoOutreachResult, type DemoOutreach, type OutreachResult } from '../sim/xrayOutreachDemo';
import { buildXrayCoverage, type CoverageStatus, type CoverageReviewStatus, type ReviewStatus } from '../sim/xrayCoverage';

// Fictional data; the real property directory and submission service are not connected.
const regions = [
  { id: 'north', name: 'منطقه نمونه شمال', registerComplete: true, submissionsComplete: true },
  { id: 'south', name: 'منطقه نمونه جنوب', registerComplete: false, submissionsComplete: false },
  { id: 'west', name: 'منطقه نمونه غرب', registerComplete: true, submissionsComplete: true },
];
const properties = Array.from({ length: 18 }, (_, n) => ({ id: `sample-${n + 1}`, label: `ملک فرضی ${n + 1}`, address: `خیابان فرضی ${Math.floor(n / 6) + 1}، پلاک فرضی ${n + 1}`, regionId: regions[Math.floor(n / 6)].id }));
const submissions = [1, 2, 3, 7, 8, 13, 14, 15, 16].map((n, i) => ({ propertyId: `sample-${n}`, version: 1, status: (['received', 'needs_correction', 'approved', 'rejected', 'withdrawn'] as ReviewStatus[])[i % 5] }));
const reviewLabel: Record<CoverageReviewStatus, string> = { received: 'در انتظار بررسی', needs_correction: 'نیازمند اصلاح', approved: 'تأییدشده', rejected: 'ردشده', withdrawn: 'پس‌گرفته‌شده', none: 'بدون ارسال', unknown: 'نامشخص' };
const outreachLabels: Record<DemoOutreach['status'], string> = { planned: 'برنامه‌ریزی شده', informed: 'اطلاع‌رسانی شد', not_reached: 'مراجعه ناموفق', follow_up: 'نیازمند پیگیری' };
const statusLabel: Record<CoverageStatus, string> = { submitted: 'سابقه ارسال', not_submitted: 'فاقد سابقه ارسال در داده کامل نمونه', unknown: 'نامشخص؛ داده ناقص' };

export function XrayCoverageDemo() {
  const [region, setRegion] = useState('all');
  const [status, setStatus] = useState<'all' | CoverageStatus>('all');
  const [review, setReview] = useState<'all' | CoverageReviewStatus>('all');
  const [outreach, setOutreach] = useState<DemoOutreach[]>([]);
  const [feedback, setFeedback] = useState('');
  const sequence = useRef(0);
  const nextId = () => `demo-${++sequence.current}`;
  const { rows, summaries } = useMemo(() => buildXrayCoverage(regions, properties, submissions), []);
  const visible = rows.filter(r => (region === 'all' || r.regionId === region) && (status === 'all' || r.status === status) && (review === 'all' || r.reviewStatus === review));
  return <section dir="rtl" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 space-y-3 text-slate-900 text-xs" aria-label="پایش نمونه پوشش خوداظهاری">
    <h3 className="font-bold text-sm">پایش پوشش خوداظهاری نقشه ملک · نمونه آزمایشی</h3>
    <p className="font-bold text-amber-950">همه مناطق و املاک این صفحه ساختگی هستند. داده ملک، ارسال یا کارشناسان واقعی به این گزارش متصل نیست؛ از آن برای تصمیم یا اعزام استفاده نشود. برنامه‌ها فقط در حافظه صفحه‌اند و با بستن از بین می‌روند.</p>
    <p>سابقه ارسال به معنای تأیید نقشه نیست؛ وضعیت بررسی مربوط به آخرین نسخه ارسالی است و وجود تأیید نسخه قدیمی‌تر را نشان نمی‌دهد. برای منطقه‌ای که فهرست املاک یا داده ارسال‌ها ناقص است، فقدان ارسال و درصد پوشش قابل نتیجه‌گیری نیست.</p>
    <div className="grid sm:grid-cols-3 gap-2">{summaries.map(s => <article key={s.regionId} className="border rounded-lg bg-white p-2 space-y-1"><h4 className="font-bold">{s.name}</h4><div>املاک موجود در فهرست نمونه: {s.total}</div><div>دارای سابقه ارسال: {s.submitted}</div><div>فاقد سابقه ارسال: {s.notSubmitted ?? 'نامشخص'}</div><div>آخرین نسخه ارسالی تأییدشده: {s.latestApproved ?? 'نامشخص'}</div><div>در انتظار بررسی: {s.awaitingReview ?? 'نامشخص'}</div><div>نیازمند اصلاح: {s.needsCorrection ?? 'نامشخص'}</div><div>پوشش: {s.coveragePercent === null ? 'نامشخص' : `${s.coveragePercent}٪`}</div>{s.unknown > 0 && <div className="text-amber-800">{s.unknown} ملک با وضعیت نامشخص</div>}</article>)}</div>
    <div className="flex flex-wrap gap-3"><label>منطقه <select className="border rounded p-1 bg-white" value={region} onChange={e => setRegion(e.target.value)}><option value="all">همه مناطق نمونه</option>{regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>وضعیت <select className="border rounded p-1 bg-white" value={status} onChange={e => setStatus(e.target.value as 'all' | CoverageStatus)}><option value="all">همه</option><option value="submitted">سابقه ارسال</option><option value="not_submitted">فاقد سابقه ارسال</option><option value="unknown">نامشخص</option></select></label><label>بررسی آخرین نسخه <select className="border rounded p-1 bg-white" value={review} onChange={e => setReview(e.target.value as 'all' | CoverageReviewStatus)}><option value="all">همه</option>{(Object.keys(reviewLabel) as CoverageReviewStatus[]).map(k => <option key={k} value={k}>{reviewLabel[k]}</option>)}</select></label></div>
    <div className="overflow-auto max-h-48"><table className="w-full text-right bg-white border"><thead><tr><th className="p-1">ملک فرضی</th><th className="p-1">منطقه نمونه</th><th className="p-1">نشانی فرضی</th><th className="p-1">سابقه ارسال</th><th className="p-1">بررسی آخرین نسخه</th><th className="p-1">برنامه نمونه</th></tr></thead><tbody>{visible.map(row => <tr key={row.id} className="border-t"><td className="p-1">{row.label}</td><td className="p-1">{regions.find(r => r.id === row.regionId)?.name}</td><td className="p-1">{row.address}</td><td className="p-1">{statusLabel[row.status]}</td><td className="p-1">{reviewLabel[row.reviewStatus]}</td><td className="p-1"><button className="border rounded px-2 py-1 disabled:opacity-40" disabled={row.status !== 'not_submitted' && row.reviewStatus !== 'needs_correction'} onClick={() => { try { setOutreach(addDemoVisit(outreach, nextId(), row)); setFeedback('مراجعه فرضی در همین صفحه برنامه‌ریزی شد.'); } catch { setFeedback('مراجعه فعال تکراری یا وضعیت نامعتبر است.'); } }}>برنامه مراجعه فرضی</button></td></tr>)}</tbody></table>{visible.length === 0 && <p>داده نمونه‌ای برای این فیلتر وجود ندارد.</p>}</div>
    <div className="rounded-lg border bg-white p-2 space-y-2"><div className="flex flex-wrap gap-2 items-center"><strong>برنامه نمونه اطلاع‌رسانی و مراجعه</strong><button className="border rounded px-2 py-1 disabled:opacity-40" disabled={region === 'all'} onClick={() => { try { setOutreach(addDemoCampaign(outreach, nextId(), region, regions.map(r => r.id))); setFeedback('برنامه اطلاع‌رسانی فرضی در همین صفحه اضافه شد.'); } catch { setFeedback('ابتدا منطقه نمونه را انتخاب کنید.'); } }}>+ برنامه اطلاع‌رسانی منطقه انتخاب‌شده</button><span>ابتدا منطقه را از فیلتر بالا انتخاب کنید.</span></div>
      {outreach.length === 0 ? <p>هنوز برنامه نمونه‌ای ساخته نشده است.</p> : <ul className="space-y-1">{outreach.filter(o => region === 'all' || o.regionId === region).map(o => <li className="border rounded p-2 flex flex-wrap gap-2 items-center" key={o.id}><span>{o.kind === 'campaign' ? 'اطلاع‌رسانی فرضی' : 'مراجعه فرضی'} · {regions.find(r => r.id === o.regionId)?.name}{o.propertyId ? ` · ${properties.find(p => p.id === o.propertyId)?.label}` : ''} · {outreachLabels[o.status]}</span>{(o.status === 'planned' || o.status === 'follow_up') && (['informed', 'not_reached', 'follow_up'] as OutreachResult[]).map(result => <button key={result} className="border rounded px-2 py-1" onClick={() => { try { setOutreach(recordDemoOutreachResult(outreach, o.id, result)); setFeedback('نتیجه نمونه ثبت شد؛ تغییری در وضعیت نقشه ایجاد نمی‌کند.'); } catch { setFeedback('تغییر وضعیت ممکن نیست.'); } }}>{outreachLabels[result]}</button>)}</li>)}</ul>}
      {feedback && <p role="status">{feedback}</p>}<p>این اقدامات نمونه فقط برای نمایش‌اند، به کارشناسی ارجاع نمی‌شوند و وضعیت ارسال یا تأیید نقشه را تغییر نمی‌دهند.</p>
    </div>
    <p>برای نسخه واقعی، مشاهده فهرست املاک باید محدود به مدیر مجاز و محدوده مسئولیت او، همراه با ثبت مشاهده باشد؛ این گزارش نباید محتوای نقشه را نشان دهد.</p>
  </section>;
}
