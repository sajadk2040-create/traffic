import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartNoAxesCombined, CircleDollarSign, Clock3, FileCheck2, Wallet } from 'lucide-react';
import { filterDemoReport, exportDemoReportCsv, groupDemoFinanceByCompany, type DemoReportFilter } from '../sim/financeReportDemo';
import { demoDueStatus, validateDemoPriority, type DemoPriority, type DemoDispute, type DemoPriorityNote } from '../sim/financePriorityDemo';
import { downloadTextFile } from '../sim/safety';
import { DEMO_CONTRACTS, transitionDemoInvoice, resubmitDemoInvoice, reviewDemoFinance, recordDemoPayment, parseDemoAmount, summarizeDemoFinance, visibleDemoContracts, type DemoContract, type DemoViewer } from '../sim/contractPortalDemo';

const labels: Record<DemoViewer, string> = { contracts8: 'واحد قراردادهای منطقه ۸', supervisor: 'ناظر فرضی', contractor: 'پیمانکار الف', finance8: 'مالی فرضی منطقه ۸' };
const statuses = { submitted: 'ارسالی فرضی · در انتظار بررسی', returned: 'برگشت فرضی برای تکمیل مدارک', resubmitted: 'ارسال مجدد فرضی · در انتظار بررسی', technical_reviewed: 'بررسی فنی فرضی انجام شد', finance_pending: 'ارجاع فرضی برای بررسی مالی', finance_reviewed: 'بررسی مالی فرضی ثبت شد' };
const fa = (n: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(n);
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
export function ContractPortalDemo() {
  const detailsId = React.useId();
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
  function canDiscardEdit() {
    if (!contract) return true;
    const latest = contract.versions[contract.versions.length - 1];
    const invoiceChanged = editing && (parseDemoAmount(amount) !== latest.amount || description !== latest.description);
    const financeChanged = viewer === 'finance8' && ((contract.invoiceStatus === 'finance_pending' && (parseDemoAmount(deduction) !== 0 || reason.trim() !== '')) || (contract.invoiceStatus === 'finance_reviewed' && payment.trim() !== ''));
    return !(invoiceChanged || financeChanged) || window.confirm('تغییرات فرضی هنوز ثبت نشده‌اند. از پرونده خارج شوید؟');
  }
  function selectContract(id: string) {
    if (!canDiscardEdit()) return;
    setSelected(prev => prev === id ? null : id);
    setEditing(false); setError('');
  }
  function closeContract() {
    if (!canDiscardEdit()) return;
    setSelected(null); setEditing(false); setError(''); setReason(''); setDeduction('0'); setPayment('');
  }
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
    <div className="flex flex-wrap gap-2">{(Object.keys(labels) as DemoViewer[]).map(role => <button key={role} className={`${btn} ${viewer === role ? '!bg-emerald-800 !text-white' : ''}`} aria-pressed={viewer === role} onClick={() => { if (!canDiscardEdit()) return; setViewer(role); setSelected(null); setQuery(''); setEditing(false); setError(''); setReason(''); setDeduction('0'); setPayment(''); }}>{labels[role]}</button>)}</div>
    <p>{viewer === 'contracts8' ? 'این واحد نمونه، قراردادهای فرضی منطقه ۸ را می‌بیند.' : viewer === 'supervisor' ? 'ناظر نمونه فقط قرارداد تخصیص‌یافته خود را می‌بیند.' : viewer === 'finance8' ? 'مالی فرضی فقط قراردادهای نمونه منطقه ۸ را می‌بیند.' : 'پیمانکار نمونه قراردادهای خود را در چند واحد یکجا می‌بیند؛ حساب‌ها مستقل‌اند.'}</p>
    <label className="block font-bold">جست‌وجو در فهرست نمایشی<input value={query} onChange={e => setQuery(e.target.value)} placeholder="عنوان، شناسه، دستگاه یا پیمانکار" className="mt-1 block w-full rounded-lg border border-slate-400 bg-white p-3 font-normal" /></label>
    <div className="flex flex-wrap gap-2" aria-label="نحوه نمایش قراردادها"><button className={btn} aria-pressed={display === 'cards'} onClick={() => setDisplay('cards')}>نمای کارتی</button><button className={btn} aria-pressed={display === 'list'} onClick={() => setDisplay('list')}>فهرست فشرده</button></div>
    {viewer === 'finance8' && <><FinanceDemoDashboard contracts={filtered} /><FinanceDemoReport contracts={filtered} onOpen={selectContract} /></>}
    <ul className={display === 'cards' ? 'grid gap-2 sm:grid-cols-2' : 'space-y-2'}>{filtered.map(c => <li key={c.id}>
      <button type="button" aria-expanded={selected === c.id} aria-controls={selected === c.id ? detailsId : undefined} onClick={() => selectContract(c.id)} className={`w-full min-h-[44px] text-right rounded-lg border bg-white hover:border-emerald-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 ${selected === c.id ? 'border-emerald-700 ring-1 ring-emerald-700' : 'border-slate-300'} ${display === 'cards' ? 'p-3 space-y-2' : 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-2'}`}>
        <span className="block min-w-0 space-y-1 break-words"><span className="block font-bold">{c.title} · {c.id.toUpperCase()}</span><span className="block">{c.agency} · {c.company}</span><span className="block">وضعیت: {c.phase} · صورت‌وضعیت: {statuses[c.invoiceStatus]}</span></span>
        <span aria-hidden="true" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-400 px-3 py-2 text-sm font-bold">{selected === c.id ? 'بستن' : 'مشاهده'}</span>
      </button>
    </li>)}</ul>
    {!filtered.length && <p>در این فهرست نمایشی نتیجه‌ای یافت نشد.</p>}
    {contract && <DemoDetailDialog id={detailsId} title={`${contract.title} · ${contract.company}`} onClose={closeContract}><div className="space-y-3 text-sm text-slate-900"><p>{contract.agency} · فقط نمونه، فاقد اطلاعات واقعی</p>
      <div className="grid gap-2 sm:grid-cols-2"><p className="rounded bg-slate-50 p-2">پیشرفت گزارش‌شده فرضی: {contract.progressReported}٪<br />پیشرفت تأییدشده فرضی: {contract.progressApproved}٪<br /><span className="text-xs">این دو شاخص نمایشی‌اند و به معنی درصد پرداخت یا زمان نیستند.</span></p><p className="rounded bg-slate-50 p-2">صورت‌وضعیت فرضی: {contract.invoiceAmount} میلیون تومان<br />وضعیت: {statuses[contract.invoiceStatus]}<br /><span className="text-xs">{contract.finance ? 'ارقام مالی زیر فقط فرضی‌اند.' : 'بررسی مالی فرضی هنوز انجام نشده است.'}</span></p></div>
      {contract.finance && <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-1"><strong>خلاصه مالی فرضی · میلیون تومان</strong><p>مبلغ درخواست: {contract.invoiceAmount} · کسور: {contract.finance.deductionCents / 100} · علت: {contract.finance.reason}</p><p>خالص فرضی: {contract.finance.netCents / 100} · مجموع پرداخت‌های فرضی: {contract.finance.paymentsCents.reduce((a, b) => a + b, 0) / 100} · مانده فرضی: {(contract.finance.netCents - contract.finance.paymentsCents.reduce((a, b) => a + b, 0)) / 100}</p><p className="text-xs">هیچ دستور پرداخت، دریافت وجه یا تراکنش بانکی واقعی انجام نمی‌شود.</p>{contract.finance.paymentsCents.length > 0 && <ol className="list-decimal mr-5">{contract.finance.paymentsCents.map((p, i) => <li key={i}>پرداخت فرضی {p / 100} میلیون تومان</li>)}</ol>}</div>}
      {viewer === 'finance8' && contract.invoiceStatus === 'finance_pending' && <form noValidate onSubmit={submitFinance} className="rounded-lg border bg-slate-50 p-3 space-y-2"><h5 className="font-bold">بررسی مالی فرضی</h5><label className="block">کسورات فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={deduction} onChange={e => setDeduction(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><label className="block">علت یا مبنای فرضی کسورات<textarea required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><button className={btn} type="submit">ثبت بررسی مالی فرضی</button></form>}
      {viewer === 'finance8' && contract.finance && contract.finance.netCents > contract.finance.paymentsCents.reduce((a, b) => a + b, 0) && <form noValidate onSubmit={submitPayment} className="rounded-lg border bg-slate-50 p-3 space-y-2"><label className="block">مبلغ پرداخت فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={payment} onChange={e => setPayment(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label><button className={btn} type="submit">ثبت پرداخت نمایشی</button></form>}
      {error && !editing && <p role="alert" className="text-red-800">{error}</p>}
      <div><strong>خط زمان پیشنهادی پرونده</strong><ol className="list-decimal mr-5 mt-1 space-y-1"><li>اعلام نیاز و برآورد فرضی</li><li>بررسی و انتخاب پیمانکار فرضی</li><li>قرارداد، بررسی حقوقی و ابلاغ فرضی</li><li>اجرای کار و صورت‌وضعیت · {statuses[contract.invoiceStatus]}</li><li>تحویل و تسویه · انجام نشده در این نمونه</li></ol></div>
      <p className="rounded border border-slate-200 p-2"><b>فرم نمونه صورت‌وضعیت:</b> فرم صرفاً نمایشی است، نه فرم مصوب ایزو یا سند واقعی. فایل، امضا و ثبت رسمی وجود ندارد.</p>
      <div className="rounded border p-2"><strong>نسخه‌های ثبت‌شده نمایشی</strong><ol className="space-y-1 mt-2">{contract.versions.map(v => <li key={v.version} className="rounded bg-slate-50 p-2">نسخه {v.version}: {v.description} · مبلغ {v.amount} میلیون تومان</li>)}</ol></div>
      {editing && viewer === 'contractor' && contract.invoiceStatus === 'returned' && <form noValidate onSubmit={submitEdit} className="rounded-lg border border-emerald-400 bg-emerald-50 p-3 space-y-2"><h5 className="font-bold">ویرایش نسخه جدید فرضی</h5><label className="block">شرح کار فرضی<textarea required maxLength={200} value={description} onChange={e => setDescription(e.target.value)} className="mt-1 block w-full rounded border border-slate-400 p-2" /></label><label className="block">مبلغ فرضی (میلیون تومان)<input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 block w-full rounded border border-slate-400 p-2" /></label>{error && <p role="alert" className="text-red-800">{error}</p>}<div className="flex flex-wrap gap-2"><button className={btn} type="submit">ثبت نسخه اصلاحی فرضی</button><button className={btn} type="button" onClick={() => { setEditing(false); setError(''); }}>انصراف از ویرایش</button></div></form>}
      <div className="flex flex-wrap gap-2">{viewer === 'supervisor' && <><button className={btn} disabled={!['submitted','resubmitted'].includes(contract.invoiceStatus)} onClick={() => act('return')}>بازگشت فرضی برای اصلاح</button><button className={btn} disabled={!['submitted','resubmitted'].includes(contract.invoiceStatus)} onClick={() => act('review')}>ثبت بررسی فنی فرضی</button></>}{viewer === 'contractor' && <button className={btn} disabled={contract.invoiceStatus !== 'returned' || editing} onClick={beginEdit}>ویرایش و ارسال نسخه اصلاحی</button>}{viewer === 'contracts8' && <button className={btn} disabled={contract.invoiceStatus !== 'technical_reviewed'} onClick={() => act('finance')}>ارجاع فرضی به بررسی مالی</button>}<button className={btn} onClick={closeContract}>بستن پرونده</button></div>
      <div><strong>سابقه تعامل نمایشی</strong>{history[contract.id]?.length ? <ol className="list-decimal mr-5">{history[contract.id].map((item, i) => <li key={i}>{item}</li>)}</ol> : <p>هنوز اقدامی در این نمونه انجام نشده است.</p>}</div>
    </div></DemoDetailDialog>}
  </section>;
}

/** Native modal provides inert background and focus containment, including when nested in another dialog. */
function DemoDetailDialog({ id, title, onClose, children }: { id: string; title: string; onClose: () => void; children: React.ReactNode }) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    closeRef.current?.focus();
    return () => { if (dialog?.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return createPortal(<dialog ref={dialogRef} id={id} dir="rtl" aria-labelledby={`${id}-title`} onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }} onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }} className="m-auto h-[100dvh] max-h-none w-full max-w-none overflow-hidden bg-white p-0 text-slate-900 backdrop:bg-slate-950/70 sm:h-[90dvh] sm:max-h-[90dvh] sm:max-w-4xl sm:rounded-2xl sm:shadow-2xl">
    <div className="flex h-full min-h-0 flex-col"><header className="safe-top flex shrink-0 items-center justify-between gap-3 bg-slate-900 px-4 py-3 text-white"><div className="min-w-0"><p className="text-xs text-emerald-200">جزئیات پرونده · نمونه ساختگی</p><h2 id={`${id}-title`} className="break-words text-base font-extrabold">{title}</h2></div><button ref={closeRef} type="button" onClick={onClose} className="min-h-[44px] shrink-0 rounded-lg border border-slate-400 px-3 font-bold">بستن</button></header><div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">{children}</div></div>
  </dialog>, document.body);
}

/** Counts and values cover only the currently filtered synthetic finance view. */
function FinanceDemoDashboard({ contracts }: { contracts: DemoContract[] }) {
  const totals = summarizeDemoFinance(contracts);
  const max = Math.max(1, ...contracts.map(c => c.finance?.netCents ?? 0));
  const ratio = totals.netCents > 0 ? Math.round((totals.paidCents / totals.netCents) * 100) : null;
  const metrics = [
    { title: 'خالص بررسی‌شده', value: fa(totals.netCents / 100), icon: CircleDollarSign, unit: 'میلیون تومان', style: 'bg-sky-50 border-sky-200 text-sky-950' },
    { title: 'پرداخت نمایشی', value: fa(totals.paidCents / 100), icon: Wallet, unit: 'میلیون تومان', style: 'bg-emerald-50 border-emerald-200 text-emerald-950' },
    { title: 'مانده نمایشی', value: fa(totals.balanceCents / 100), icon: ChartNoAxesCombined, unit: 'میلیون تومان', style: 'bg-amber-50 border-amber-200 text-amber-950' },
    { title: 'بررسی‌نشده', value: fa(totals.unreviewed), icon: Clock3, unit: 'پرونده', style: 'bg-slate-50 border-slate-200 text-slate-900' },
  ];
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="داشبورد مالی فرضی">
    <div className="bg-gradient-to-l from-slate-900 via-sky-950 to-emerald-950 p-4 text-white"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold text-sky-200">گزارش تصویری · نمونه ساختگی</p><h4 className="mt-1 text-base font-extrabold">نمای مالی قراردادها</h4></div><span className="rounded-full border border-sky-300/40 bg-white/10 px-3 py-1 text-xs">{fa(contracts.length)} نتیجه جست‌وجو</span></div><p className="mt-2 text-xs text-slate-100">فقط داده‌های فیلتر فعلی و بررسی‌شده در مبالغ لحاظ شده‌اند؛ این گزارش مالی واقعی نیست.</p></div>
    <div className="space-y-4 p-3 sm:p-4"><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{metrics.map(({ title, value, icon: Icon, unit, style }) => <div key={title} className={`min-w-0 rounded-xl border p-3 ${style}`}><div className="flex items-center gap-1.5"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="text-xs font-bold">{title}</span></div><div className="mt-2 text-xl font-extrabold tabular-nums">{value}</div><div className="text-xs">{unit}</div></div>)}</div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"><div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="flex items-center gap-1.5 font-bold"><FileCheck2 className="h-4 w-4" aria-hidden="true" /> وضعیت پرداخت نمایشی</div><div className="mt-3 flex flex-wrap items-center justify-center gap-4"><div className="grid h-28 w-28 shrink-0 place-items-center rounded-full" aria-hidden="true" style={{ background: ratio === null ? '#cbd5e1' : `conic-gradient(#059669 ${ratio}%, #fbbf24 ${ratio}% 100%)` }}><div className="grid h-20 w-20 place-items-center rounded-full bg-slate-50 text-lg font-extrabold">{ratio === null ? '—' : `${fa(ratio)}٪`}</div></div><div className="space-y-1 text-xs"><p>پرداخت فرضی: <b>{fa(totals.paidCents / 100)}</b></p><p>مانده فرضی: <b>{fa(totals.balanceCents / 100)}</b></p><p>{ratio === null ? 'نسبت پرداخت قابل محاسبه نیست.' : `${fa(ratio)}٪ از خالص بررسی‌شده در نمونه پرداخت نمایشی دارد.`}</p></div></div><p className="mt-3 text-xs">{fa(totals.reviewed)} پرونده بررسی‌شده · {fa(totals.unreviewed)} پرونده بررسی‌نشده</p></div>
      <div className="rounded-xl border border-slate-200 p-3"><h5 className="font-bold">مقایسه قراردادهای بررسی‌شده</h5><p className="mt-1 text-xs text-slate-600">آبی: خالص فرضی · سبز: پرداخت فرضی · واحد: میلیون تومان</p><div className="mt-3 space-y-3">{contracts.filter(c => c.finance).map(c => {
        const f = c.finance!; const paid = f.paymentsCents.reduce((a, b) => a + b, 0);
        return <div key={c.id} className="space-y-1"><div className="text-xs font-bold">{c.title} · خالص {fa(f.netCents / 100)} · پرداخت {fa(paid / 100)}</div><div className="h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><div className="h-full rounded-full bg-sky-700" style={{ width: `${(f.netCents / max) * 100}%` }} /></div><div className="h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${(paid / max) * 100}%` }} /></div></div>;
      })}{totals.reviewed === 0 && <p className="rounded-lg bg-slate-50 p-3 text-xs">هنوز بررسی مالی فرضی برای نتایج موجود ثبت نشده است.</p>}</div></div></div>
      <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-950">پرونده بررسی‌نشده بدهی صفر فرض نمی‌شود. این اطلاعات محلی و فاقد تاریخ معامله‌اند؛ هیچ پرداخت واقعی انجام نشده است.</p>
    </div>
  </section>;
}

/** A local preview and CSV export; no real reporting service or access controls. */
function FinanceDemoReport({ contracts, onOpen }: { contracts: DemoContract[]; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<DemoReportFilter>('all');
  const rows = filterDemoReport(contracts, filter);
  const totals = summarizeDemoFinance(rows);
  const groups = groupDemoFinanceByCompany(rows);
  return <section className="space-y-3 rounded-xl border border-indigo-200 bg-white p-3" aria-label="گزارش مالی آزمایشی">
    <h4 className="text-base font-extrabold">گزارش‌ساز مالی · نمونه ساختگی</h4>
    <p>این گزارش از فهرست جست‌وجوشده همین صفحه تهیه می‌شود؛ داده‌ها محلی و بدون تاریخ تراکنش‌اند. بررسی‌نشده به معنی بدهی صفر یا تسویه نیست.</p>
    <label className="block font-bold">وضعیت گزارش<select value={filter} onChange={e => setFilter(e.target.value as DemoReportFilter)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2 font-normal"><option value="all">همه نتایج</option><option value="unreviewed">بررسی مالی نشده</option><option value="balance">دارای مانده فرضی</option><option value="settled">بدون مانده پس از بررسی فرضی</option></select></label>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div className="rounded-xl border border-amber-200 bg-amber-50 p-3"><div>مجموع مانده بررسی‌شده فرضی</div><strong className="text-xl">{fa(totals.balanceCents / 100)}</strong> میلیون تومان</div><div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><div>مجموع پرداخت‌های فرضی ثبت‌شده</div><strong className="text-xl">{fa(totals.paidCents / 100)}</strong> میلیون تومان</div></div>
    <p>پیمانکاران: <b>{fa(groups.length)}</b> · قراردادها: <b>{fa(rows.length)}</b> · بررسی‌نشده: <b>{fa(totals.unreviewed)}</b></p>
    <p className="rounded-lg bg-amber-50 p-2 text-xs">این جمع‌ها فقط قراردادهای بررسی‌شده در فیلتر فعلی‌اند و بدهی قطعی یا موجودی واقعی کل دستگاه نیستند. برای اولویت‌بندی، سررسید، اختلاف و مقررات باید جداگانه بررسی شوند؛ اولویت خودکار تعیین نمی‌شود.</p>
    <ul className="space-y-3">{groups.map(group => <li key={group.companyId} className="rounded-xl border border-slate-300 bg-slate-50 p-3 space-y-2"><h5 className="font-extrabold text-base">{group.company}</h5><p>{fa(group.contracts.length)} قرارداد در فیلتر · {fa(group.totals.unreviewed)} قرارداد بررسی‌نشده</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div className="rounded-lg bg-white p-2">پرداخت فرضی: <b>{group.totals.reviewed ? `${fa(group.totals.paidCents / 100)} میلیون تومان` : 'نامشخص؛ بدون بررسی'}</b></div><div className="rounded-lg bg-white p-2">مانده بررسی‌شده فرضی: <b>{group.totals.reviewed ? `${fa(group.totals.balanceCents / 100)} میلیون تومان` : 'نامشخص؛ بدون بررسی'}</b></div></div>
      {group.totals.unreviewed > 0 && <p className="text-xs text-amber-950">مانده {fa(group.totals.unreviewed)} قرارداد بررسی‌نشده در این جمع مشخص نیست.</p>}
      <details className="rounded-lg border bg-white p-2"><summary className="min-h-[44px] cursor-pointer font-bold">نمایش قراردادهای این پیمانکار</summary><ul className="space-y-2">{group.contracts.map(c => <li key={c.id} className="rounded-lg border border-slate-200 p-2"><div className="font-bold">{c.title} · {c.agency}</div><p>{c.finance ? `مانده فرضی: ${fa((c.finance.netCents - c.finance.paymentsCents.reduce((a, b) => a + b, 0)) / 100)} · پرداخت فرضی: ${fa(c.finance.paymentsCents.reduce((a, b) => a + b, 0) / 100)} میلیون تومان` : 'بررسی مالی نشده؛ مانده و پرداخت نامشخص'}</p><div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={() => onOpen(c.id)}>جزئیات {c.id.toUpperCase()}</button></div><PriorityDemo contract={c} /></li>)}</ul></details>
    </li>)}</ul>
    {!rows.length && <p>موردی برای این فیلتر یافت نشد.</p>}
    <button type="button" className={btn} disabled={!rows.length} onClick={() => downloadTextFile('synthetic-finance-report.csv', exportDemoReportCsv(rows), 'text/csv;charset=utf-8')}>دریافت CSV نمونه</button>
    <p className="text-xs">CSV نمونه در اکسل قابل باز کردن است؛ خروجی PDF یا اتصال مالی و احراز هویت واقعی وجود ندارد. مقادیر تأییدنشده در خروجی خالی می‌مانند.</p>
  </section>;
}

/** Manually entered imaginary data; it never changes a contract or authorizes a payment. */
function PriorityDemo({ contract }: { contract: DemoContract }) {
  const [assessment, setAssessment] = useState('2025-03-20');
  const [due, setDue] = useState('');
  const [dispute, setDispute] = useState<DemoDispute>('unknown');
  const [priority, setPriority] = useState<DemoPriority>('hold');
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState<DemoPriorityNote | null>(null);
  const [error, setError] = useState('');
  const dueLabels = { unknown: 'نامشخص', overdue: 'گذشته', today: 'همان روز', future: 'آینده' };
  const priorityLabels = { first: 'بررسی زودتر', normal: 'بررسی عادی', hold: 'در انتظار بررسی' };
  const disputeLabels = { unknown: 'نامشخص', reported: 'اختلاف ادعاشده', not_reported: 'اختلافی در این نمونه اعلام نشده' };
  const dirty = !!saved && (saved.assessment !== assessment || saved.due !== due || saved.dispute !== dispute || saved.priority !== priority || saved.reason !== reason.trim());
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: DemoPriorityNote = { assessment, due, dispute, priority, reason: reason.trim() };
    if (!validateDemoPriority(next)) { setError('تاریخ ارزیابی معتبر و دلیل فرضی را وارد کنید؛ سررسید می‌تواند نامشخص باشد.'); return; }
    setSaved(next); setError('');
  }
  return <details className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2"><summary className="min-h-[44px] cursor-pointer font-bold">بررسی اولویت فرضی این قرارداد</summary>
    <p>فقط داده ساختگی وارد کنید. تاریخ‌ها میلادی و نمونه‌اند؛ وضعیت اعتبار بودجه واقعی نامشخص است. این یادداشت پرداخت یا اولویت قطعی ایجاد نمی‌کند.</p>
    {!contract.finance && <p className="mt-1 font-bold text-amber-950">این قرارداد هنوز بررسی مالی فرضی نشده و مانده آن نامشخص است.</p>}
    <form noValidate onSubmit={submit} className="mt-2 space-y-2"><div className="grid gap-2 sm:grid-cols-2"><label className="block">تاریخ ارزیابی فرضی (میلادی)<input type="date" value={assessment} onChange={e => setAssessment(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2" /></label><label className="block">سررسید فرضی (میلادی؛ اختیاری)<input type="date" value={due} onChange={e => setDue(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2" /></label></div>
      <p>وضعیت سررسید نسبت به تاریخ نمونه: <b>{dueLabels[demoDueStatus(due, assessment)]}</b></p>
      <label className="block">وضعیت اختلاف فرضی<select className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2" value={dispute} onChange={e => setDispute(e.target.value as DemoDispute)}><option value="unknown">نامشخص</option><option value="reported">اختلاف ادعاشده</option><option value="not_reported">اختلافی اعلام نشده</option></select></label>
      <label className="block">انتخاب دستی برای بررسی<select className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2" value={priority} onChange={e => setPriority(e.target.value as DemoPriority)}><option value="hold">در انتظار بررسی</option><option value="first">بررسی زودتر</option><option value="normal">بررسی عادی</option></select></label>
      <label className="block">دلیل فرضی<textarea value={reason} maxLength={200} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-400 bg-white p-2" /></label>{error && <p role="alert" className="text-red-800">{error}</p>}
      <button type="submit" className={btn}>ثبت یادداشت محلی نمونه</button>
    </form>
    {saved && <div className="mt-2 rounded-lg bg-white p-2" role="status"><strong>آخرین یادداشت نمونه:</strong> {priorityLabels[saved.priority]} · {disputeLabels[saved.dispute]} · سررسید: {dueLabels[demoDueStatus(saved.due, saved.assessment)]} · دلیل: {saved.reason}{dirty && <p className="font-bold text-amber-950">تغییرات فرم هنوز ثبت نشده‌اند.</p>}</div>}
    <p className="mt-2 text-xs">یادداشت فقط در این نمایش است و با خروج از گزارش یا تازه‌سازی پاک می‌شود؛ در CSV و کارتابل‌های دیگر ثبت نمی‌شود.</p>
  </details>;
}
