import React, { useState } from 'react';
import type { DemoContract } from '../sim/contractPortalDemo';
import { CONTRACT_OVERSIGHT_EVENTS, filterDemoOversightEvents } from '../sim/contractOversightDemo';

/** Static sample, deliberately independent of local invoice transitions. */
export function ContractOversightDemo({ contracts }: { contracts: DemoContract[] }) {
  const [selected, setSelected] = useState('');
  const available = contracts.some(c => c.id === selected) ? selected : '';
  const events = filterDemoOversightEvents(CONTRACT_OVERSIGHT_EVENTS, contracts.map(c => c.id), available);
  return <section dir="rtl" className="space-y-3 rounded-lg border border-violet-300 bg-violet-50 p-3" aria-label="تعاملات ساختگی قراردادها">
    <h4 className="font-extrabold">خط زمانی تعاملات قراردادی · نمونه مستقل</h4>
    <p className="rounded-lg bg-amber-50 p-2">رویدادهای این بخش ساختگی و ثابت‌اند و به گردش تعاملی صورت‌وضعیت‌ها متصل نیستند؛ فهرست کامل مکاتبات یا گزارش واقعی نیستند.</p>
    <label className="block font-bold">انتخاب قرارداد در حوزه‌های انتخاب‌شده
      <select className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2 font-normal" value={available} onChange={e => setSelected(e.target.value)}><option value="">همه قراردادهای فیلترشده</option>{contracts.map(c => <option key={c.id} value={c.id}>{c.title} · {c.agency} · {c.company}</option>)}</select>
    </label>
    <ol className="space-y-2">{events.map(e => { const contract = contracts.find(c => c.id === e.contractId); return <li key={e.id} className="rounded-lg border bg-white p-3"><time>{e.date}</time> · <strong>{contract?.title} · {contract?.agency}</strong><p>از: {e.actor} · به: {e.recipient}</p><p>{e.action}</p></li>; })}</ol>
    {!events.length && <p>برای محدوده انتخاب‌شده رویداد ساختگی وجود ندارد؛ این به معنی نبود تعامل واقعی نیست.</p>}
    <p className="rounded-lg border bg-white p-2">این نمونه تخلف یا تبانی را تشخیص نمی‌دهد. در سامانه واقعی، نمایش محتوای نامه‌ها و مدارک محرمانه نیازمند مجوز مستقل و ثبت دسترسی است؛ بررسی و نتیجه‌گیری با انسان خواهد بود.</p>
  </section>;
}
