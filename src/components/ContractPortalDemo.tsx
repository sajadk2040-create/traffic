import React, { useState } from 'react';
import { DEMO_CONTRACTS, transitionDemoInvoice, resubmitDemoInvoice, reviewDemoFinance, recordDemoPayment, parseDemoAmount, summarizeDemoFinance, visibleDemoContracts, type DemoContract, type DemoViewer } from '../sim/contractPortalDemo';

const labels: Record<DemoViewer, string> = { contracts8: 'واحد قراردادهای منطقه ۸', supervisor: 'ناظر فرضی', contractor: 'پیمانکار الف', finance8: 'مالی فرضی منطقه ۸' };
const statuses = { submitted: 'ارسالی فرضی · در انتظار بررسی', returned: 'برگشت فرضی برای تکمیل مدارک', resubmitted: 'ارسال مجدد فرضی · در انتظار بررسی', technical_reviewed: 'بررسی فنی فرضی انجام شد', finance_pending: 'ارجاع فرضی برای بررسی مالی', finance_reviewed: 'بررسی مالی فرضی ثبت شد' };
const fa = (n: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(n);
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
export function ContractPortalDemo() {
  const [viewer, setViewer] = useState<DemoViewer>('contracts8');
  const [contracts, setContracts] = useState<DemoContract[]>(() => DEMO_CONTRACTS.map(c => ({ ...c })));
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<Record<string, string[]>>({});
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [deduction, setDeduction] = useState('0');
  const [reason, setReason] = useState('');
  const [payment, setPayment] = useState('');
  const [display, setDisplay] = useState<'cards' | 'list'>('cards');
  const accessible = visibleDemoContracts(contracts, viewer);
  const filtered = accessible.filter(c => `${c.title} ${c.id} ${c.company} ${c.agency}`.includes(query.trim()));
  const contract = accessible.find(c => c.id === selected);
  function record(next: DemoContract, message: string) {
    setContracts(prev => prev.map(c => c.id === next.id ? next : c));
    setHistory(prev => ({ ...prev, [next.id]: [...(prev[next.id] ?? []), message] }));
  }
  function act(action: 'return' | 'review' | 'finance') {
    if (!contract) return;
    const next = transitionDemoInvoice(contract, viewer, action);
    if (next === contract) return;
    record(next, action === 'return' ? 'ناظر فرضی: شرح کار نیاز به تکمیل دارد.' : action === 'review' ? 'بررسی فنی فرضی انجام شد؛ تأیید پرداخت نیست.' : 'واحد قراردادها به بررسی مالی فرضی ارجاع داد؛ پرداختی انجام نشد.');
  }
  function beginEdit() {
    if (!contract) return;
    const latest = contract.versions[contract.versions.length - 1];
    setAmount(String(latest.amount)); setDescription(latest.description); setError(''); setEditing(true);
  }
  function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!contract) return;
    const next = resubmitDemoInvoice(contract, viewer, parseDemoAmount(amount) ?? NaN, description);
    if (next === contract) { setError('شرح نمونه و مبلغ معتبر بزرگ‌تر از صفر تا ۱۰۰۰۰ میلیون وارد کنید.'); return; }
    record(next, `نسخه فرضی ${next.versions.length} برای بررسی مجدد ثبت شد.`);
    setEditing(false); setError('');
  }
  function submitFinance(e: React.FormEvent) {
    e.preventDefault(); if (!contract) return;
    const next = reviewDemoFinance(contract, viewer, parseDemoAmount(deduction) ?? NaN, reason);
    if (next === contract) { setError(`کسورات و علت فرضی را وارد کنید؛ کسورات باید از صفر تا ${fa(contract.invoiceAmount)} میلیون تومان باشد و حداکثر دو رقم اعشار داشته باشد.`); return; }
    record(next, 'بررسی و کسور فرضی ثبت شد؛ مبنای واقعی یا تأیید مالی نیست.'); setError(''); setDeduction('0'); setReason('');
  }
  function submitPayment(e: React.FormEvent) {
    e.preventDefault(); if (!contract) return;
    const next = recordDemoPayment(contract, viewer, parseDemoAmount(payment) ?? NaN);
    if (next === contract) { setError(`مبلغ باید بیشتر از صفر و حداکثر ${fa(contract.finance ? (contract.finance.netCents - contract.finance.paymentsCents.reduce((a, b) => a + b, 0)) / 100 : 0)} میلیون تومان و دارای حداکثر دو رقم اعشار باشد.`); return; }
    record(next, `پرداخت فرضی ${payment} میلیون تومان در نمونه ثبت شد؛ تراکنش بانکی نیست.`); setPayment(''); setError('');
  }
  return <section dir="rtl" className="space-y-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-3 text-sm" aria-label="کارتابل نمایشی قراردادها">
    <h3 className="font-extrabold text-base">کارتابل نمایشی قراردادها و پیمانکاران</h3>
    <p className="rounded-lg border border-amber-400 bg-amber-100 p-2 font-bold">تمام داده‌ها ساختگی‌اند. انتخاب نقش و محدودسازی فهرست فقط نمایش محلی است؛ احراز هویت یا کنترل دسترسی واقعی نیست. هیچ سند، ابلاغ یا پرداختی ارسال نمی‌شود. با بستن پنجره یا تازه‌سازی داده‌ها پاک می‌شوند.</p>
    <div className="flex flex-wrap gap-2">{(Object.keys(labels) as DemoViewer[]).map(role => <button key={role} className={`${btn} ${viewer === role ? '!bg-emerald-800 !text-white' : ''}`} aria-pressed={viewer === role} onClick={() => { setViewer(role); setSelected(null); setQuery(''); setEditing(false); setError(''); setReason(''); setDeduction('0'); setPayment(''); }}>{labels[role]}</button>)}</div>
    <p>{viewer === 'contracts8' ? 'این واحد نمونه، همه دو قرارداد فرضی منطقه ۸ را می‌بیند.' : viewer === 'supervisor' ? 'ناظر نمونه فقط قرارداد تخصیص‌یافته خود را می‌بیند.' : viewer === 'finance8' ? 'مالی فرضی فقط قراردادهای نمونه منطقه ۸ را می‌بیند.' : 'پیمانکار نمونه قراردادهای خود را در چند واحد یکجا می‌بیند؛ حساب‌ها مستقل‌اند.'}</p>
    <label className="block font-bold">جست‌وجو در فهرست نمایشی<input value={query} onChange={e => setQuery(e.target.value)} placeholder="عنوان، شناسه، دستگاه یا پیمانکار" className="mt-1 block w-full rounded-lg border border-slate-400 bg-white p-3 font-normal" /></label>
    <div className="flex flex-wrap gap-2" aria-label="نحوه نمایش قراردادها"><button className={btn} aria-pressed={display === 'cards'} onClick={() => setDisplay('cards')}>نمای کارتی</button><button className={btn} aria-pressed={display === 'list'} onClick={() => setDisplay('list')}>فهرست فشرده</button></div>
    {viewer === 'finance8' && <FinanceDemoDashboard contracts={filtered} />}
    <ul className={display === 'cards' ? 'grid gap-2 sm:grid-cols-2' : 'space-y-1'}>{filtered.map(c => <li key={c.id} className={display === 'cards' ? 'rounded-lg border bg-white p-3 space-y-2' : 'rounded-lg border bg-white p-2 flex flex-wrap items-center justify-between gap-2'}><h4 className="font-bold">{c.title} · {c.id.toUpperCase()}</h4><p>{c.agency} · {c.company}</p><p>وضعیت: {c.phase} · صورت‌وضعیت: {statuses[c.invoiceStatus]}</p><button className={btn} onClick={() => { setSelected(c.id); setEditing(false); setError(''); }}>مشاهده پرونده نمونه</button></li>)}</ul>
    {!filtered.length && <p>در این فهرست نمایشی نتیجه‌ای یافت نشد.</p>}
    {contract && <div className="space-y-3 rounded-xl border border-emerald-300 bg-white p-3" aria-live="polite"><h4 className="font-extrabold text-base">{contract.title} · {contract.company}</h4><p>{contract.agency} · فقط نمونه، فاقد اطلاعات واقعی</p>
      <div className="grid gap-2 sm:grid-cols-2"><p className="rounded bg-slate-50 p-2">پیشرفت گزارش‌شده فرضی: {contract.progressReported}٪<br />پیشرفت تأییدشده فرضی: {contract.progressApproved}٪<br /><span className="text-xs">این دو شاخص نمایشی‌اند و به معنی درصد پرداخت یا زمان نیستند.</span></p><p className="rounded bg-slate-50 p-2">صورت‌وضعیت فرضی: {contract.invoiceAmount} میلیون تومان<br />وضعیت: {statuses[contract.invoiceStatus]}<br /><span className="text-xs">{contract.finance ? 'ارقام مالی زیر فقط فرضی‌اند.' : 'بررسی مالی فرضی هنوز انجام نشده است.'}</span></p></div>
      {contract.finance && <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-1"><strong>خلاصه مالی فرضی · میلیون تومان</strong><p>مبلغ درخواست: {contract.invoiceAmount} · کسور: {contract.finance.deductionCents / 100} · علت: {contract.finance.reason}</p><p>خالص فرضی: {contract.finance.netCents / 100} · مجموع پرداخت‌های فرضی: {contract.finance.paymentsCents.reduce((a, b) => a + b, 0) / 100} · مانده فرضی: {(contract.finance.netCents - contract.finance.paymentsCents.reduce((a, b) => a + b, 0)) / 100}</p><p className="text-xs">هیچ دستور پرداخت، دریافت وجه یا تراکنش بانکی واقعی انجام نمی‌شود.</p>{contract.finance.paymentsCents.length > 0 && <ol className="list-decimal mr-5">{contract.finance.paymentsCents.map((p, i) => <li key={i}>پرداخت فرضی {p / 100} میلیون تومان</li>)}</ol>}</div>}
      {viewer === 'finance8' && contract.invoiceStatus === 'finance_pending' && <form noValidate onSubmit={submitFinance} className="rounded-lg border bg-slate-50 p-3 space-y-2"><h5 className="font-bold">بررسی مالی فرضی</h5><label className="block">کسورات فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={deduction} onChange={e => setDeduction(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><label className="block">علت یا مبنای فرضی کسورات<textarea required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><button className={btn} type="submit">ثبت بررسی مالی فرضی</button></form>}
      {viewer === 'finance8' && contract.finance && contract.finance.netCents > contract.finance.paymentsCents.reduce((a, b) => a + b, 0) && <form noValidate onSubmit={submitPayment} className="rounded-lg border bg-slate-50 p-3 space-y-2"><label className="block">مبلغ پرداخت فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={payment} onChange={e => setPayment(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><button className={btn} type="submit">ثبت پرداخت نمایشی</button></form>}
      {error && !editing && <p role="alert" className="text-red-800">{error}</p>}
      <div><strong>خط زمان پیشنهادی پرونده</strong><ol className="list-decimal mr-5 mt-1 space-y-1"><li>اعلام نیاز و برآورد فرضی</li><li>بررسی و انتخاب پیمانکار فرضی</li><li>قرارداد، بررسی حقوقی و ابلاغ فرضی</li><li>اجرای کار و صورت‌وضعیت · {statuses[contract.invoiceStatus]}</li><li>تحویل و تسویه · انجام نشده در این نمونه</li></ol></div>
      <p className="rounded border border-slate-200 p-2"><b>فرم نمونه صورت‌وضعیت:</b> فرم صرفاً نمایشی است، نه فرم مصوب ایزو یا سند واقعی. فایل، امضا و ثبت رسمی وجود ندارد.</p>
      <div className="rounded border p-2"><strong>نسخه‌های ثبت‌شده نمایشی</strong><ol className="space-y-1 mt-2">{contract.versions.map(v => <li key={v.version} className="rounded bg-slate-50 p-2">نسخه {v.version}: {v.description} · مبلغ {v.amount} میلیون تومان</li>)}</ol></div>
      {editing && viewer === 'contractor' && contract.invoiceStatus === 'returned' && <form noValidate onSubmit={submitEdit} className="rounded-lg border border-emerald-400 bg-emerald-50 p-3 space-y-2"><h5 className="font-bold">ویرایش نسخه جدید فرضی</h5><label className="block">شرح کار فرضی<textarea required maxLength={200} value={description} onChange={e => setDescription(e.target.value)} className="mt-1 block w-full rounded border border-slate-400 p-2" /></label><label className="block">مبلغ فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 block w-full rounded border border-slate-400 p-2" /></label>{error && <p role="alert" className="text-red-800">{error}</p>}<div className="flex flex-wrap gap-2"><button className={btn} type="submit">ثبت نسخه اصلاحی فرضی</button><button className={btn} type="button" onClick={() => { setEditing(false); setError(''); }}>انصراف از ویرایش</button></div></form>}
      <div className="flex flex-wrap gap-2">{viewer === 'supervisor' && <><button className={btn} disabled={!['submitted','resubmitted'].includes(contract.invoiceStatus)} onClick={() => act('return')}>بازگشت فرضی برای اصلاح</button><button className={btn} disabled={!['submitted','resubmitted'].includes(contract.invoiceStatus)} onClick={() => act('review')}>ثبت بررسی فنی فرضی</button></>}{viewer === 'contractor' && <button className={btn} disabled={contract.invoiceStatus !== 'returned' || editing} onClick={beginEdit}>ویرایش و ارسال نسخه اصلاحی</button>}{viewer === 'contracts8' && <button className={btn} disabled={contract.invoiceStatus !== 'technical_reviewed'} onClick={() => act('finance')}>ارجاع فرضی به بررسی مالی</button>}<button className={btn} onClick={() => { setSelected(null); setEditing(false); }}>بستن پرونده</button></div>
      <div><strong>سابقه تعامل نمایشی</strong>{history[contract.id]?.length ? <ol className="list-decimal mr-5">{history[contract.id].map((item, i) => <li key={i}>{item}</li>)}</ol> : <p>هنوز اقدامی در این نمونه انجام نشده است.</p>}</div>
    </div>}
  </section>;
}

/** Counts and values cover only the currently filtered synthetic finance view. */
function FinanceDemoDashboard({ contracts }: { contracts: DemoContract[] }) {
  const totals = summarizeDemoFinance(contracts);
  const max = Math.max(1, ...contracts.map(c => c.finance?.netCents ?? 0));
  return <section className="space-y-3 rounded-xl border border-sky-300 bg-white p-3" aria-label="داشبورد مالی فرضی">
    <h4 className="font-extrabold">داشبورد مالی فرضی · نتایج جست‌وجوی فعلی</h4>
    <p>فقط پرونده‌های دارای بررسی مالی فرضی در مبالغ آمده‌اند؛ سایر پرونده‌ها بدهی صفر فرض نمی‌شوند. واحد: میلیون تومان.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[
      ['بررسی‌شده', fa(totals.reviewed)], ['بررسی‌نشده', fa(totals.unreviewed)],
      ['خالص فرضی', fa(totals.netCents / 100)], ['مانده فرضی', fa(totals.balanceCents / 100)],
    ].map(([title, value]) => <div key={title} className="rounded-lg bg-slate-100 p-2"><div>{title}</div><strong>{value}</strong></div>)}</div>
    <p>مجموع پرداخت‌های نمایشی: <b>{fa(totals.paidCents / 100)}</b> میلیون تومان؛ هیچ تراکنش واقعی ثبت نشده است.</p>
    <div className="space-y-2"><strong>مقایسه خالص و پرداخت فرضی هر قرارداد</strong>{contracts.filter(c => c.finance).map(c => {
      const f = c.finance!; const paid = f.paymentsCents.reduce((a, b) => a + b, 0);
      return <div key={c.id} className="space-y-1"><div>{c.title}: خالص {fa(f.netCents / 100)}، پرداخت {fa(paid / 100)}</div><div className="h-4 rounded bg-slate-200 overflow-hidden" aria-hidden="true"><div className="h-full bg-sky-700" style={{ width: `${(f.netCents / max) * 100}%` }} /></div><div className="h-3 rounded bg-slate-200 overflow-hidden" aria-hidden="true"><div className="h-full bg-emerald-600" style={{ width: `${(paid / max) * 100}%` }} /></div></div>;
    })}{totals.reviewed === 0 && <p>هنوز بررسی مالی فرضی برای نتایج موجود ثبت نشده است.</p>}</div>
    <p className="text-xs">آبی: خالص فرضی · سبز: پرداخت فرضی. این اطلاعات محلی، فاقد تاریخ معامله و صرفاً برای نمایش هستند.</p>
  </section>;
}
