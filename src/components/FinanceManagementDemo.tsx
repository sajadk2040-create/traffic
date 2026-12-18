import React, { useState } from 'react';
import { buildDemoManagementReport } from '../sim/financeManagementDemo';
import type { DemoContract } from '../sim/contractPortalDemo';
import { ContractOversightDemo } from './ContractOversightDemo';

const fa = (n: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(n);
const units = ['منطقه ۸ فرضی', 'معاونت حمل‌ونقل فرضی', 'معاونت خدمات شهری فرضی'];
const amount = (cents: number, reviewed: number) => reviewed ? `${fa(cents / 100)} میلیون تومان` : 'نامشخص؛ بدون بررسی';
export function FinanceManagementDemo({ contracts, onOpen }: { contracts: DemoContract[]; onOpen: (id: string) => void }) {
  const [selected, setSelected] = useState<string[]>(units);
  const report = buildDemoManagementReport(contracts, selected);
  const toggle = (unit: string) => setSelected(prev => prev.includes(unit) ? prev.filter(u => u !== unit) : [...prev, unit]);
  return <section dir="rtl" className="space-y-3 rounded-xl border-2 border-indigo-400 bg-indigo-50 p-3 text-sm" aria-label="نمای مدیریت مالی بالادست فرضی">
    <h3 className="text-base font-extrabold">نمای مدیریت مالی بالادست · نمونه فرضی</h3>
    <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 font-bold">فقط داده ساختگی و نقش نمایشی؛ نه گزارش کل شهرداری، نه مجوز واقعی و نه پرداخت. داده‌ها محدود به چند نمونه این صفحه و نتایج جست‌وجوی فعلی‌اند.</p>
    <fieldset className="rounded-lg border border-indigo-200 bg-white p-3"><legend className="font-bold">انتخاب یک یا چند حوزه فرضی</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{units.map(unit => <label key={unit} className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={selected.includes(unit)} onChange={() => toggle(unit)} />{unit}</label>)}</div></fieldset>
    {report.withheld > 0 && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-950">{fa(report.withheld)} شناسه تکراری از جمع حذف شد و نیازمند بررسی است؛ هیچ نسخه‌ای خودکار انتخاب نشده است.</p>}
    {!selected.length && <p>برای نمایش، حداقل یک حوزه فرضی انتخاب کنید.</p>}
    {selected.length > 0 && <><div className="grid gap-2 sm:grid-cols-3">{[['بدهی بررسی‌شده فرضی', report.totals.netCents], ['پرداخت فرضی', report.totals.paidCents], ['مانده بررسی‌شده فرضی', report.totals.balanceCents]].map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-3"><div>{label}</div><strong>{amount(value as number, report.totals.reviewed)}</strong></div>)}</div>
      <p>قراردادهای نمونه: {fa(report.rows.length)} · بررسی‌نشده: {fa(report.totals.unreviewed)}. موارد بررسی‌نشده صفر یا تسویه فرض نمی‌شوند.</p>
      <h4 className="font-extrabold">تفکیک حوزه‌های انتخاب‌شده</h4><ul className="grid gap-2 sm:grid-cols-2">{report.units.map(u => <li key={u.name} className="rounded-lg border bg-white p-2"><strong>{u.name}</strong><p>قرارداد: {fa(u.count)} · بررسی‌نشده: {fa(u.totals.unreviewed)}</p><p>بدهی فرضی: {amount(u.totals.netCents, u.totals.reviewed)}</p><p>پرداخت فرضی: {amount(u.totals.paidCents, u.totals.reviewed)}</p><p>مانده فرضی: {amount(u.totals.balanceCents, u.totals.reviewed)}</p></li>)}</ul>
      <h4 className="font-extrabold">تفکیک پیمانکار در حوزه‌های انتخاب‌شده</h4><ul className="space-y-2">{report.companies.map(g => <li key={g.companyId} className="rounded-lg border bg-white p-3"><strong>{g.company}</strong><p>بدهی فرضی: {amount(g.totals.netCents, g.totals.reviewed)} · پرداخت فرضی: {amount(g.totals.paidCents, g.totals.reviewed)} · مانده فرضی: {amount(g.totals.balanceCents, g.totals.reviewed)}</p><p>بررسی‌نشده: {fa(g.totals.unreviewed)} قرارداد؛ مانده آنها نامشخص است.</p><details className="mt-2"><summary className="min-h-[44px] cursor-pointer font-bold">قراردادهای نمونه این پیمانکار</summary><ul className="space-y-2">{g.contracts.map(c => <li key={c.id} className="rounded border p-2"><span>{c.title} · {c.agency} · {c.finance ? `مانده فرضی: ${fa((c.finance.netCents - c.finance.paymentsCents.reduce((a, b) => a + b, 0)) / 100)} میلیون تومان` : 'مانده نامشخص'}</span><br /><button type="button" className="min-h-[44px] rounded-lg border border-slate-400 px-3 font-bold" onClick={() => onOpen(c.id)}>مشاهده جزئیات قرارداد</button></li>)}</ul></details></li>)}</ul>
      {!report.rows.length && <p>در حوزه‌های انتخاب‌شده و جست‌وجوی فعلی داده نمونه‌ای وجود ندارد.</p>}
      <ContractOversightDemo contracts={report.rows} />
      <p className="rounded-lg bg-amber-50 p-2 text-xs">جمع نمایشی فقط اقلام بررسی‌شده نمونه است؛ به معنی تسویه، تهاتر یا جابه‌جایی بودجه بین واحدها نیست. اولویت یا پرداخت به‌صورت خودکار تعیین نمی‌شود.</p></>}
  </section>;
}
