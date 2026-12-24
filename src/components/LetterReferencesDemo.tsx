import React, { useState } from 'react';
import { DEMO_REFERENCE_DOCUMENTS, detectDemoReferences, searchDemoReferences } from '../sim/letterReferencesDemo';
export function LetterReferencesDemo({ body, linked, onChange }: { body: string; linked: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState('');
  const suggested = detectDemoReferences(body), results = searchDemoReferences(query);
  const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  const cards = (ids: string[], action: 'add' | 'remove') => ids.flatMap(id => { const doc = DEMO_REFERENCE_DOCUMENTS.find(entry => entry.id === id); return doc ? [<li key={id} className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-2 text-sm"><span className="min-w-0 flex-1 break-words">{doc.type} {doc.number} · {doc.title} · {doc.date}</span>{action === 'remove' && !suggested.includes(id) && <span className="text-xs text-amber-800">در متن فعلی تشخیص داده نشد</span>}<button type="button" className={button} onClick={() => onChange(action === 'add' ? [...linked, id] : linked.filter(value => value !== id))}>{action === 'add' ? 'اتصال فرضی' : 'حذف اتصال'}</button></li>] : []; });
  return <div className="mt-3 space-y-2 border-t pt-2"><p className="text-sm font-bold">ارجاعات مرتبط ساختگی</p><p className="text-xs leading-6 text-slate-600">فقط داده ساختگی در همین مرورگر؛ تشخیص تقریبی است و چیزی خودکار متصل نمی‌شود. حذف عبارت، اتصال تأییدشده را خودکار حذف نمی‌کند. با ثبت فرم ذخیره محلی می‌شود.</p>
    {linked.length ? <ul className="space-y-1">{cards(linked, 'remove')}</ul> : <p className="text-xs">اتصالی انتخاب نشده است.</p>}
    {suggested.some(id => !linked.includes(id)) && <><p className="text-xs font-bold">پیشنهاد بر اساس متن؛ مورد درست را بررسی کنید</p><ul className="space-y-1">{cards(suggested.filter(id => !linked.includes(id)), 'add')}</ul></>}
    <label className="block text-sm font-bold">جست‌وجوی دستی سند فرضی<input className="mt-1 block min-h-[44px] w-full rounded border bg-white p-2 font-normal" value={query} maxLength={100} onChange={event => setQuery(event.currentTarget.value)} /></label>
    {query.trim() && (results.some(doc => !linked.includes(doc.id)) ? <ul className="space-y-1">{cards(results.map(doc => doc.id).filter(id => !linked.includes(id)), 'add')}</ul> : <p className="text-xs">مورد ساختگی دیگری یافت نشد.</p>)}
  </div>;
}
