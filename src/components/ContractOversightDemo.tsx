import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DemoContract } from '../sim/contractPortalDemo';
import { CONTRACT_OVERSIGHT_EVENTS, CONTRACT_OVERSIGHT_DETAILS, CONTRACT_OVERSIGHT_SUMMARIES, filterDemoOversightEvents, type DemoOversightEvent } from '../sim/contractOversightDemo';

function InteractionDialog({ event, contract, close }: { event: DemoOversightEvent; contract: DemoContract; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  const detail = CONTRACT_OVERSIGHT_DETAILS[event.id];
  const related = detail.related.map(id => CONTRACT_OVERSIGHT_EVENTS.find(e => e.id === id && e.contractId === event.contractId)).filter((e): e is DemoOversightEvent => !!e);
  return createPortal(<dialog ref={ref} dir="rtl" aria-labelledby={titleId} onCancel={e => { e.preventDefault(); close(); }} className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-y-auto bg-white p-0 text-right text-slate-900 backdrop:bg-slate-950/60 sm:h-auto sm:max-h-[90dvh] sm:w-[min(44rem,95vw)] sm:rounded-xl">
    <div className="space-y-3 p-4"><div className="flex items-start justify-between gap-3"><h4 id={titleId} className="text-lg font-extrabold">جزئیات تعامل فرضی</h4><button autoFocus type="button" onClick={close} className="min-h-[44px] rounded-lg border border-slate-400 px-4 font-bold">بستن</button></div>
      <p className="rounded-lg bg-amber-50 p-2">فقط شرح ساختگی؛ نامه، فایل یا مجوز واقعی وجود ندارد.</p>
      <dl className="space-y-2">{[['قرارداد و حوزه', `${contract.title} · ${contract.agency}`], ['موضوع', detail.subject], ['زمان فرضی', `${event.date} · ${detail.time}`], ['فرستنده و سمت نمونه', event.actor], ['گیرنده و سمت نمونه', event.recipient], ['متن فرضی', detail.text], ['وضعیت در سناریو', detail.status], ['مهلت فرضی', detail.due], ['پاسخ یا نتیجه ثبت‌شده', detail.response], ['سند و پیوست', detail.document], ['نسخه و اصلاحات', detail.version]].map(([label, value]) => <div key={label} className="rounded-lg border p-2"><dt className="font-bold">{label}</dt><dd>{value}</dd></div>)}</dl>
      <div className="rounded-lg border p-2"><strong>رویدادهای مرتبط در همین سناریو</strong>{related.length ? <ul className="list-disc pr-5">{related.map(r => <li key={r.id}>{r.date} · {r.action}</li>)}</ul> : <p>در نمونه ثبت نشده است.</p>}</div>
    </div>
  </dialog>, document.body);
}

/** Static sample, deliberately independent of local invoice transitions. */
export function ContractOversightDemo({ contracts }: { contracts: DemoContract[] }) {
  const [selected, setSelected] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const available = contracts.some(c => c.id === selected) ? selected : '';
  const events = filterDemoOversightEvents(CONTRACT_OVERSIGHT_EVENTS, contracts.map(c => c.id), available);
  const openEvent = events.find(e => e.id === openId);
  const openContract = openEvent && contracts.find(c => c.id === openEvent.contractId);
  useEffect(() => { if (openId && !openEvent) setOpenId(null); }, [openId, openEvent]);
  return <section dir="rtl" className="space-y-3 rounded-lg border border-violet-300 bg-violet-50 p-3" aria-label="تعاملات ساختگی قراردادها">
    <h4 className="font-extrabold">تعاملات قراردادی · نمونه مستقل</h4>
    <p className="rounded-lg bg-amber-50 p-2">رویدادها و وضعیت‌های این بخش ساختگی و ثابت‌اند و به گردش تعاملی صورت‌وضعیت‌ها متصل نیستند؛ فهرست کامل مکاتبات یا گزارش واقعی نیستند.</p>
    <label className="block font-bold">انتخاب قرارداد در حوزه‌های انتخاب‌شده
      <select className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2 font-normal" value={available} onChange={e => { setSelected(e.target.value); setOpenId(null); }}><option value="">همه قراردادهای فیلترشده</option>{contracts.map(c => <option key={c.id} value={c.id}>{c.title} · {c.agency} · {c.company}</option>)}</select>
    </label>
    <h5 className="font-extrabold">خلاصه وضعیت پرونده‌های نمونه</h5>
    <ul className="grid gap-2 sm:grid-cols-2">{contracts.filter(c => !available || c.id === available).map(c => { const s = CONTRACT_OVERSIGHT_SUMMARIES[c.id]; return <li key={c.id} className="rounded-lg border bg-white p-3"><strong>{c.title} · {c.agency}</strong>{s ? <><p>نزد: {s.holder}</p><p>اقدام بعدی: {s.next}</p><p>مهلت: {s.due}</p><p>بازگشت یا توضیح: {s.returns}</p></> : <p>وضعیت در این سناریو مشخص نشده است.</p>}</li>; })}</ul>
    <h5 className="font-extrabold">خط زمانی تعاملات</h5>
    <ol className="space-y-2">{events.map(e => { const contract = contracts.find(c => c.id === e.contractId); return <li key={e.id} className="rounded-lg border bg-white p-3"><time>{e.date}</time> · <strong>{contract?.title} · {contract?.agency}</strong><p>از: {e.actor} · به: {e.recipient}</p><p>{e.action}</p><button type="button" className="mt-2 min-h-[44px] rounded-lg border border-slate-400 px-3 font-bold" onClick={() => setOpenId(e.id)}>جزئیات تعامل</button></li>; })}</ol>
    {!events.length && <p>برای محدوده انتخاب‌شده رویداد ساختگی وجود ندارد؛ این به معنی نبود تعامل واقعی نیست.</p>}
    <p className="rounded-lg border bg-white p-2">این نمونه تخلف یا تبانی را تشخیص نمی‌دهد. در سامانه واقعی، نمایش محتوای نامه‌ها و مدارک محرمانه نیازمند مجوز مستقل و ثبت دسترسی است؛ بررسی و نتیجه‌گیری با انسان خواهد بود.</p>
    {openEvent && openContract && <InteractionDialog event={openEvent} contract={openContract} close={() => setOpenId(null)} />}
  </section>;
}
