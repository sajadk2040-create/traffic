import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PROCUREMENT_SNAPSHOT, PROCUREMENT_STAGES, PROCUREMENT_BRANCHES, procurementCounts, type ProcurementStage } from '../sim/procurementCaseDemo';

const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const button = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold';
const state = { done: 'پایان‌یافته فرضی', active: 'در جریان فرضی', future: 'مرحله پیشنهادی بعدی' };
type View = 'summary' | 'path' | 'tasks' | 'time';
const views: { id: View; title: string }[] = [{ id: 'summary', title: 'خلاصه پرونده' }, { id: 'path', title: 'مسیر فرایند' }, { id: 'tasks', title: 'وظایف و سوابق' }, { id: 'time', title: 'زمان مراحل' }];
function StageDialog({ stage, close }: { stage: ProcurementStage; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null); const title = React.useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const el = dialog.current; if (el && !el.open) el.showModal(); return () => { if (el?.open) el.close(); if (previous?.isConnected) previous.focus(); }; }, []);
  return createPortal(<dialog ref={dialog} dir="rtl" aria-labelledby={title} onCancel={e => { e.preventDefault(); close(); }} className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-y-auto bg-white p-0 text-right text-slate-900 backdrop:bg-slate-950/60 sm:h-auto sm:max-h-[90dvh] sm:w-[min(42rem,95vw)] sm:rounded-xl"><div className="space-y-3 p-4"><div className="flex items-start justify-between gap-3"><h4 id={title} className="text-lg font-extrabold">جزئیات مرحله فرضی: {stage.title}</h4><button type="button" autoFocus className={button} onClick={close}>بستن</button></div><p className="rounded bg-amber-50 p-2">اطلاعات ساختگی است؛ سند، مجوز یا تأیید واقعی وجود ندارد.</p><dl className="space-y-2">{[['واحد فرضی', stage.unit], ['مسئول فرضی', stage.actor], ['وضعیت', state[stage.status]], ['زمان ارجاع', stage.assigned], ['زمان تکمیل', stage.completed], ['مهلت فرضی', stage.due], ['نتیجه یا اقدام بعدی', stage.result], ['مدرک مرتبط', stage.document]].map(([label, value]) => <div key={label} className="rounded border p-2"><dt className="font-bold">{label}</dt><dd>{value}</dd></div>)}</dl></div></dialog>, document.body);
}
export function ProcurementCaseDemo() {
  const [view, setView] = useState<View>('summary'); const [selected, setSelected] = useState<string | null>(null);
  const counts = procurementCounts(PROCUREMENT_STAGES); const stage = [...PROCUREMENT_STAGES, ...PROCUREMENT_BRANCHES.map(b => b.stage)].find(s => s.id === selected);
  return <section dir="rtl" className="space-y-3 rounded-xl border-2 border-teal-500 bg-teal-50 p-3 text-sm" aria-label="پرونده نمونه خرید خدمات">
    <h3 className="text-base font-extrabold">پرونده نمونه خرید خدمات</h3>
    <p className="rounded-lg border border-amber-400 bg-amber-50 p-2 font-bold">همه اطلاعات و اقدام‌ها ساختگی و ثابت‌اند. ترتیب مراحل صرفاً نمونه است، فرایند قانونی مصوب، کنترل دسترسی، خرید یا قرارداد واقعی نیست. هر دستگاه باید روش و اختیارات خود را تصویب کند.</p>
    <div className="flex flex-wrap gap-2" aria-label="نماهای پرونده">{views.map(v => <button type="button" key={v.id} className={`${button} ${view === v.id ? '!bg-teal-800 !text-white' : ''}`} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.title}</button>)}</div>
    {view === 'summary' && <div className="space-y-2 rounded-lg border bg-white p-3"><h4 className="font-extrabold">درخواست فرضی پشتیبانی خدمات</h4><p>مالک: دستگاه نمونه · برآورد فرضی: ۲۰۰ میلیون تومان · اعتبار و روش واگذاری واقعی مشخص نیست.</p><p>وضعیت: در انتظار بررسی روش واگذاری · مسئول فعلی: واحد معاملات فرضی · مهلت فرضی: ۱۴۰۴/۰۳/۱۶ · ۱۲:۰۰</p><p>پایان‌یافته: {fa(counts.done)} · در جریان: {fa(counts.active)} · مراحل بعدی: {fa(counts.future)}</p><p>پیمانکاری انتخاب نشده و قراردادی منعقد نشده است.</p></div>}
    {view === 'path' && <><p>مسیر پیشنهادی مناقصه از بالا به پایین است؛ شاخه‌های کناری فقط حالت‌های ممکن‌اند و اجرا نشده‌اند. روش واگذاری هنوز انتخاب نشده است.</p>
      <div className="overflow-x-auto rounded-xl border bg-slate-50 p-3" tabIndex={0} role="region" aria-label="نمودار فرضی فرایند؛ در صورت نیاز افقی جابه‌جا کنید">
        <div className="mx-auto min-w-[620px] max-w-4xl">
          <div className="grid grid-cols-[1fr_80px_1fr] gap-2 text-center font-bold"><span>مسیر اصلی فرضی</span><span></span><span>شاخه‌های ممکن</span></div>
          {PROCUREMENT_STAGES.map((s, i) => { const branch = PROCUREMENT_BRANCHES.find(b => b.from === s.id); return <React.Fragment key={s.id}>
            {i > 0 && <div aria-hidden="true" className="grid grid-cols-[1fr_80px_1fr]"><div className="text-center text-xl font-bold text-teal-700">↓</div></div>}
            <div className="grid grid-cols-[1fr_80px_1fr] items-center gap-2">
              <button type="button" onClick={() => setSelected(s.id)} className={`min-h-[78px] rounded-xl border-2 p-2 text-right shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${s.status === 'active' ? 'border-teal-700 bg-teal-100 ring-2 ring-teal-300' : s.status === 'done' ? 'border-emerald-400 bg-emerald-50' : 'border-slate-300 bg-white'}`}><strong className="block">{fa(i + 1)}. {s.title}</strong><span className="block">{s.unit}</span><span className="block text-xs font-bold">{state[s.status]} · مشاهده جزئیات</span></button>
              {branch && <><span aria-hidden="true" className="text-center text-xl font-bold text-amber-700">←</span><button type="button" onClick={() => setSelected(branch.stage.id)} className="min-h-[78px] rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-2 text-right focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800"><strong className="block">{branch.stage.title}</strong><span className="block text-xs">{branch.connection}؛ اجرا نشده · مشاهده جزئیات</span></button></>}
            </div>
          </React.Fragment>; })}
        </div>
      </div>
      <p className="text-xs">پس از بررسی روش، مسیر مناقصه صرفاً به‌عنوان یک احتمال نشان داده شده؛ روش‌های دیگر و شاخه‌های موازی در این نمونه ترسیم یا اجرا نشده‌اند. فلش اصلاح، بازگشت به ثبت نیاز را نشان می‌دهد.</p>
      <details className="rounded-lg border bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-bold">فهرست متنی مراحل و شاخه‌ها</summary><ol className="space-y-2">{PROCUREMENT_STAGES.map((s, i) => <li key={s.id} className="rounded-lg border p-2"><strong>{fa(i + 1)}. {s.title}</strong> · {state[s.status]} · {s.unit}<br /><button type="button" className={`${button} mt-2`} onClick={() => setSelected(s.id)}>جزئیات مرحله</button>{PROCUREMENT_BRANCHES.filter(b => b.from === s.id).map(b => <div key={b.stage.id} className="mt-2 rounded border border-amber-300 bg-amber-50 p-2">شاخه ممکن: {b.connection}<br /><button type="button" className={`${button} mt-2`} onClick={() => setSelected(b.stage.id)}>جزئیات شاخه</button></div>)}</li>)}</ol></details>
    </>}
    {view === 'tasks' && <ul className="space-y-2">{PROCUREMENT_STAGES.map(s => <li key={s.id} className="rounded-lg border bg-white p-3"><strong>{s.title}</strong><p>{s.actor} · {s.unit} · {state[s.status]}</p><p>ارجاع: {s.assigned} · تکمیل: {s.completed}</p><p>{s.result}</p><button type="button" className={`${button} mt-2`} onClick={() => setSelected(s.id)}>جزئیات وظیفه</button></li>)}</ul>}
    {view === 'time' && <><p>تصویر ثابت فرضی تا {PROCUREMENT_SNAPSHOT}؛ زمان‌ها ساعت تقویمی هستند، نه ساعت کاری یا اثبات تأخیر. زمان مرحله جاری همچنان باز است.</p><ul className="space-y-2">{PROCUREMENT_STAGES.map(s => <li key={s.id} className="rounded-lg border bg-white p-3"><strong>{s.title}</strong><p>{s.elapsedHours === null ? 'زمان هنوز مشخص نیست' : `${fa(s.elapsedHours)} ساعت تقویمی${s.status === 'active' ? ' تا زمان تصویر نمونه' : ''}`}</p>{s.elapsedHours !== null && <div aria-hidden="true" className="mt-1 h-3 rounded bg-slate-100"><div className="h-3 rounded bg-teal-600" style={{ width: `${Math.max(4, s.elapsedHours / 96 * 100)}%` }} /></div>}<button type="button" className={`${button} mt-2`} onClick={() => setSelected(s.id)}>جزئیات مرحله</button></li>)}</ul><p>بررسی علت توقف نیازمند اطلاعات مهلت مصوب، تعطیلات، حجم کار و توضیح افراد است؛ این نمونه قضاوت خودکار ندارد.</p></>}
    {stage && <StageDialog stage={stage} close={() => setSelected(null)} />}
  </section>;
}
