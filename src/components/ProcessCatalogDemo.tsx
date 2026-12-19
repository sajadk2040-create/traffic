import React, { useState } from 'react';
import { ContractPortalDemo } from './ContractPortalDemo';
import { ArticleOversightDemo } from './ArticleOversightDemo';
import { ProcurementCaseDemo } from './ProcurementCaseDemo';
import { UnifiedInboxDemo } from './UnifiedInboxDemo';
import { WorkflowBuilderDemo } from './WorkflowBuilderDemo';
import { advanceDemoCase, DEMO_PROCESSES, handoverDemoCase, newDemoCase, returnDemoCase, type DemoCase, type DemoProcessId } from '../sim/processCatalogDemo';

const button = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 font-bold text-sm disabled:opacity-40';
/** Local demo only; never enter real names, files, plans or medical information. */
export function ProcessCatalogDemo() {
  const [selected, setSelected] = useState<DemoProcessId>('article');
  const [cases, setCases] = useState<Record<DemoProcessId, DemoCase>>(() => ({ article: newDemoCase(), underpass: newDemoCase(), health: newDemoCase() }));
  const [draft, setDraft] = useState(false);
  const process = DEMO_PROCESSES.find(p => p.id === selected)!;
  const current = cases[selected];
  const update = (next: DemoCase) => setCases(prev => ({ ...prev, [selected]: next }));
  return <div dir="rtl" className="space-y-4 text-sm text-slate-900">
    <div className="rounded-xl bg-amber-100 border border-amber-400 p-3 font-bold">همه اشخاص، واحدها، اطلاعات و اقدامات ساختگی و فقط در حافظه‌اند و با بستن پنجره یا تازه‌سازی پاک می‌شوند. این نمونه فرایندساز واقعی، احراز هویت، کنترل دسترسی، چت، فایل، مجوز یا پرداخت نیست. اطلاعات واقعی وارد نکنید.</div>
    <UnifiedInboxDemo />
    <section className="rounded-xl border bg-slate-50 p-3 space-y-2" aria-label="نقشه موضوعات فرایندی"><h3 className="font-extrabold text-base">نقشه پیشنهادی فرایندها</h3><p>محدوده‌ها و مالکان صرفاً پیشنهادند و به تأیید هر واحد نیاز دارند.</p><ul className="grid sm:grid-cols-2 gap-2">{['ملک و شهروند · شهرداری و دستگاه‌های ارجاعی', 'هماهنگی تعمیر و عملیات · دستگاه‌های انتخاب‌شده', 'رفاه و درمان · کارمند، رفاه و مالی مجاز', 'پژوهش و ارتقا · پژوهش، داوری و کارگزینی', 'مکاتبات · فرستنده و گیرندگان مجاز', 'خدمات شهری · دستگاه مالک و مخاطبان مجاز'].map(item => <li className="rounded-lg bg-white border p-2" key={item}>{item}</li>)}</ul></section>
    <section className="space-y-3" aria-label="سه فرایند فرضی"><h3 className="font-extrabold text-base">سه پرونده برای بررسی</h3><div className="flex flex-wrap gap-2">{DEMO_PROCESSES.map(p => <button key={p.id} aria-pressed={selected === p.id} className={`${button} ${selected === p.id ? '!bg-sky-800 !text-white' : ''}`} onClick={() => setSelected(p.id)}>{p.title}</button>)}</div>
      <div className="rounded-xl border border-sky-300 bg-sky-50 p-3 space-y-3"><h4 className="font-extrabold text-base">{process.title}</h4><p><b>مالک پیشنهادی:</b> {process.owner} · <b>محدوده:</b> {process.scope}</p><p><b>مشارکت‌کنندگان فرضی:</b> {process.participants}</p><p className="rounded bg-white p-2">{process.boundary}</p><p>نسخه اجرای نمونه: <b>{current.version}</b> · تغییرات پیش‌نویس بر پرونده جاری اعمال نمی‌شود.</p>
        <ol className="space-y-2">{process.stages.map((stage, i) => <li key={stage.name} className={`rounded-lg border p-2 ${i === current.stage ? 'bg-sky-800 text-white border-sky-800' : 'bg-white'}`}><span className="font-bold">{i + 1}. {stage.name}</span> · {i < current.stage ? 'گام پیشین' : i === current.stage ? 'گام فعلی' : 'گام بعدی'} · {i === current.stage && current.ownerOverride ? current.ownerOverride : stage.owner}</li>)}</ol>
        <p role="status"><b>اقدام بعدی نمونه:</b> {process.stages[current.stage].next}</p>
        <div className="flex flex-wrap gap-2"><button className={button} disabled={current.stage === 0} onClick={() => update(returnDemoCase(current, process))}>بازگشت یک گام</button><button className={button} disabled={current.stage === process.stages.length - 1} onClick={() => update(advanceDemoCase(current, process))}>گام بعدی نمونه</button><button className={button} disabled={!!current.ownerOverride} onClick={() => update(handoverDemoCase(current))}>انتقال فرضی به جانشین</button><button className={button} onClick={() => update(newDemoCase())}>بازنشانی پرونده</button></div>
        <details className="rounded-lg bg-white border p-3"><summary className="font-bold cursor-pointer">سابقه محلی نمونه ({current.history.length})</summary><ol className="list-decimal mr-5 mt-2 space-y-1">{current.history.map((item, i) => <li key={i}>{item}</li>)}</ol></details>
      </div>
    </section>
    {selected === 'article' && <ArticleOversightDemo />}
    <WorkflowBuilderDemo />
    <ProcurementCaseDemo />
    <ContractPortalDemo />
    <section className="rounded-xl border bg-white p-3 space-y-2"><h3 className="font-extrabold">نسخه و اجزای پیشنهادی</h3><p>چت، فایل، نقشه و مکاتبه در فرایند واقعی باید مجوز مستقل داشته باشند. در این نمونه ارسال یا بارگذاری وجود ندارد.</p><button className={button} onClick={() => setDraft(v => !v)}>{draft ? 'بستن پیش‌نویس فرضی' : 'نمایش پیش‌نویس نسخه بعدی'}</button>{draft && <p className="rounded bg-amber-50 border border-amber-300 p-2">نسخه ۲ صرفاً یک پیش‌نویس نمایشی است؛ قابل ویرایش، تأیید یا انتشار نیست و پرونده‌های نسخه ۱ را تغییر نمی‌دهد.</p>}</section>
  </div>;
}
