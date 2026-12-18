import React, { useState } from 'react';
import { DEMO_CONTRACTS, transitionDemoInvoice, visibleDemoContracts, type DemoContract, type DemoViewer } from '../sim/contractPortalDemo';

const labels: Record<DemoViewer, string> = { contracts8: 'واحد قراردادهای منطقه ۸', supervisor: 'ناظر فرضی', contractor: 'پیمانکار الف' };
const statuses = { submitted: 'ارسالی فرضی · در انتظار بررسی', returned: 'برگشت فرضی برای تکمیل مدارک', resubmitted: 'ارسال مجدد فرضی · در انتظار بررسی' };
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
export function ContractPortalDemo() {
  const [viewer, setViewer] = useState<DemoViewer>('contracts8');
  const [contracts, setContracts] = useState<DemoContract[]>(() => DEMO_CONTRACTS.map(c => ({ ...c })));
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<Record<string, string[]>>({});
  const accessible = visibleDemoContracts(contracts, viewer);
  const filtered = accessible.filter(c => `${c.title} ${c.id} ${c.company} ${c.agency}`.includes(query.trim()));
  const contract = accessible.find(c => c.id === selected);
  function act(action: 'return' | 'resubmit') {
    if (!contract) return;
    const next = transitionDemoInvoice(contract, viewer, action);
    if (next === contract) return;
    setContracts(prev => prev.map(c => c.id === next.id ? next : c));
    setHistory(prev => ({ ...prev, [next.id]: [...(prev[next.id] ?? []), action === 'return' ? 'ناظر فرضی برای تکمیل مدرک بازگرداند.' : 'پیمانکار فرضی نسخه نمایشی را مجدداً ارسال کرد.'] }));
  }
  return <section dir="rtl" className="space-y-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-3 text-sm" aria-label="کارتابل نمایشی قراردادها">
    <h3 className="font-extrabold text-base">کارتابل نمایشی قراردادها و پیمانکاران</h3>
    <p className="rounded-lg border border-amber-400 bg-amber-100 p-2 font-bold">تمام داده‌ها ساختگی‌اند. انتخاب نقش و محدودسازی فهرست فقط نمایش محلی است؛ احراز هویت یا کنترل دسترسی واقعی نیست. هیچ سند، ابلاغ یا پرداختی ارسال نمی‌شود. با بستن پنجره یا تازه‌سازی داده‌ها پاک می‌شوند.</p>
    <div className="flex flex-wrap gap-2">{(Object.keys(labels) as DemoViewer[]).map(role => <button key={role} className={`${btn} ${viewer === role ? '!bg-emerald-800 !text-white' : ''}`} aria-pressed={viewer === role} onClick={() => { setViewer(role); setSelected(null); setQuery(''); }}>{labels[role]}</button>)}</div>
    <p>{viewer === 'contracts8' ? 'این واحد نمونه، همه دو قرارداد فرضی منطقه ۸ را می‌بیند.' : viewer === 'supervisor' ? 'ناظر نمونه فقط قرارداد تخصیص‌یافته خود را می‌بیند.' : 'پیمانکار نمونه قراردادهای خود را در چند واحد یکجا می‌بیند؛ حساب‌ها مستقل‌اند.'}</p>
    <label className="block font-bold">جست‌وجو در فهرست نمایشی<input value={query} onChange={e => setQuery(e.target.value)} placeholder="عنوان، شناسه، دستگاه یا پیمانکار" className="mt-1 block w-full rounded-lg border border-slate-400 bg-white p-3 font-normal" /></label>
    <ul className="grid gap-2 sm:grid-cols-2">{filtered.map(c => <li key={c.id} className="rounded-lg border bg-white p-3 space-y-2"><h4 className="font-bold">{c.title} · {c.id.toUpperCase()}</h4><p>{c.agency} · {c.company}</p><p>وضعیت: {c.phase} · صورت‌وضعیت: {statuses[c.invoiceStatus]}</p><button className={btn} onClick={() => setSelected(c.id)}>مشاهده پرونده نمونه</button></li>)}</ul>
    {!filtered.length && <p>در این فهرست نمایشی نتیجه‌ای یافت نشد.</p>}
    {contract && <div className="space-y-3 rounded-xl border border-emerald-300 bg-white p-3" aria-live="polite"><h4 className="font-extrabold text-base">{contract.title} · {contract.company}</h4><p>{contract.agency} · فقط نمونه، فاقد اطلاعات واقعی</p>
      <div className="grid gap-2 sm:grid-cols-2"><p className="rounded bg-slate-50 p-2">پیشرفت گزارش‌شده فرضی: {contract.progressReported}٪<br />پیشرفت تأییدشده فرضی: {contract.progressApproved}٪<br /><span className="text-xs">این دو شاخص نمایشی‌اند و به معنی درصد پرداخت یا زمان نیستند.</span></p><p className="rounded bg-slate-50 p-2">صورت‌وضعیت فرضی: {contract.invoiceAmount} میلیون تومان<br />وضعیت: {statuses[contract.invoiceStatus]}<br /><span className="text-xs">مبلغ تأییدشده و پرداخت: نامشخص؛ هیچ پرداختی شبیه‌سازی نشده است.</span></p></div>
      <div><strong>خط زمان پیشنهادی پرونده</strong><ol className="list-decimal mr-5 mt-1 space-y-1"><li>اعلام نیاز و برآورد فرضی</li><li>بررسی و انتخاب پیمانکار فرضی</li><li>قرارداد، بررسی حقوقی و ابلاغ فرضی</li><li>اجرای کار و صورت‌وضعیت · {statuses[contract.invoiceStatus]}</li><li>تحویل و تسویه · انجام نشده در این نمونه</li></ol></div>
      <p className="rounded border border-slate-200 p-2"><b>فرم نمونه صورت‌وضعیت:</b> فرم نمایشی نسخه ۱؛ فرم مصوب ایزو یا سند واقعی نیست. فایل، امضا و ثبت رسمی وجود ندارد.</p>
      <div className="flex flex-wrap gap-2">{viewer === 'supervisor' && <button className={btn} disabled={contract.invoiceStatus === 'returned'} onClick={() => act('return')}>بازگشت فرضی برای تکمیل مدرک</button>}{viewer === 'contractor' && <button className={btn} disabled={contract.invoiceStatus !== 'returned'} onClick={() => act('resubmit')}>ارسال مجدد فرضی</button>}<button className={btn} onClick={() => setSelected(null)}>بستن پرونده</button></div>
      <div><strong>سابقه تعامل نمایشی</strong>{history[contract.id]?.length ? <ol className="list-decimal mr-5">{history[contract.id].map((item, i) => <li key={i}>{item}</li>)}</ol> : <p>هنوز اقدامی در این نمونه انجام نشده است.</p>}</div>
    </div>}
  </section>;
}
