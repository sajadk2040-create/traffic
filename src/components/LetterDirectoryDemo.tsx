import React, { useState } from 'react';
import { appendDemoCopyRecipient, demoLetterContactSearch, type DemoLetterContact } from '../sim/letterDirectoryDemo';

type Props = { onSender: (person: DemoLetterContact) => void; onRecipient: (person: DemoLetterContact) => void; cc: string; onCc: (value: string) => void };
export function LetterDirectoryDemo({ onSender, onRecipient, cc, onCc }: Props) {
  const [query, setQuery] = useState('');
  const [purpose, setPurpose] = useState('جهت اطلاع');
  const [notice, setNotice] = useState('');
  const matches = demoLetterContactSearch(query);
  const action = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  return <details className="rounded-xl border border-teal-200 bg-teal-50 p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-teal-900">انتخاب از فهرست ساختگی اشخاص و سمت‌ها</summary>
    <p className="text-xs leading-6 text-slate-700">نام‌ها کاملاً ساختگی‌اند؛ این انتخاب فقط متن فرم را تغییر می‌دهد و هویت، اختیار، ارجاع یا ارسال واقعی ایجاد نمی‌کند. امضاکننده مستقل است. با انتخاب گیرنده، سمت پیشنهادی در قالب ثبت می‌شود؛ تغییر دستی نام، سمت را تغییر نمی‌دهد.</p>
    <div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm font-bold">جست‌وجوی نام، سمت یا واحد<input className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal" value={query} maxLength={100} onChange={event => setQuery(event.currentTarget.value)} /></label><label className="text-sm font-bold">منظور رونوشت<select className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal" value={purpose} onChange={event => setPurpose(event.currentTarget.value)}><option>جهت اطلاع</option><option>جهت اقدام</option><option>جهت استحضار</option><option value="">بدون توضیح</option></select></label></div>
    <ul className="mt-3 space-y-2">{matches.map(person => <li key={person.id} className="rounded-lg border border-slate-200 bg-white p-2"><p className="text-sm font-bold">{person.name}</p><p className="text-xs leading-6 text-slate-600">{person.role} · {person.unit}</p><div className="mt-1 flex flex-wrap gap-1"><button type="button" className={action} onClick={() => { onSender(person); setNotice(`فرستنده به ${person.name} تغییر کرد؛ تا ثبت فرم ذخیره نمی‌شود.`); }}>انتخاب فرستنده</button><button type="button" className={action} onClick={() => { onRecipient(person); setNotice(`گیرنده به ${person.name} تغییر کرد؛ تا ثبت فرم ذخیره نمی‌شود.`); }}>انتخاب گیرنده</button><button type="button" className={action} onClick={() => { const result = appendDemoCopyRecipient(cc, person, purpose); if (result.status === 'added') onCc(result.value); setNotice(result.status === 'added' ? 'رونوشت به متن فرم اضافه شد؛ ارسالی انجام نشد.' : result.status === 'duplicate' ? 'این رونوشت با همین منظور از قبل وجود دارد.' : 'فضای رونوشت کافی نیست؛ متن را کوتاه کنید.'); }}>افزودن رونوشت</button></div></li>)}</ul>
    {!matches.length && <p className="mt-2 text-sm">مورد ساختگی یافت نشد.</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-teal-900">{notice}</p>}
  </details>;
}
