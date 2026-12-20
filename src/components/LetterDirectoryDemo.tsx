import React, { useEffect, useRef, useState } from 'react';
import { appendDemoCopyRecipient, demoLetterContactSearch, DEMO_LETTER_CONTACTS, DEMO_PIN_STORAGE_KEY, normalizeDemoPins, moveDemoPin, type DemoDirectorySelection, type DemoLetterContact } from '../sim/letterDirectoryDemo';

type Props = { onSender: (person: DemoLetterContact) => void; onRecipient: (person: DemoLetterContact) => void; selection: DemoDirectorySelection; cc: string; onRemoveCopy: (entry: { id: string; line: string }) => void; onCc: (value: string, entry: { id: string; line: string }) => void };
export function LetterDirectoryDemo({ onSender, onRecipient, selection, cc, onCc, onRemoveCopy }: Props) {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<'sender' | 'recipient' | 'copy'>('recipient');
  const [purpose, setPurpose] = useState('جهت اطلاع');
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [pins, setPins] = useState<string[]>(() => { try { return normalizeDemoPins(JSON.parse(localStorage.getItem(DEMO_PIN_STORAGE_KEY) ?? '[]')); } catch { return []; } });
  const drag = useRef<{ from: string; to: string } | null>(null);
  useEffect(() => { try { localStorage.setItem(DEMO_PIN_STORAGE_KEY, JSON.stringify(pins)); setStorageError(false); } catch { setStorageError(true); } }, [pins]);
  const matches = demoLetterContactSearch(query).filter(person => !pins.includes(person.id));
  const pinned = pins.flatMap(id => { const person = DEMO_LETTER_CONTACTS.find(candidate => candidate.id === id); return person ? [person] : []; });
  const action = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  const choose = (person: DemoLetterContact) => {
    if ((role === 'sender' && (selection.recipientId === person.id || selection.copies.some(entry => entry.id === person.id))) || (role === 'recipient' && (selection.senderId === person.id || selection.copies.some(entry => entry.id === person.id))) || (role === 'copy' && (selection.senderId === person.id || selection.recipientId === person.id || selection.copies.some(entry => entry.id === person.id)))) {
      setNotice('این شخص یا سمت قبلاً در نقش دیگری انتخاب شده است؛ ابتدا انتخاب قبلی را تغییر دهید.'); return;
    }
    if (role === 'sender') onSender(person);
    else if (role === 'recipient') onRecipient(person);
    else {
      const result = appendDemoCopyRecipient(cc, person, purpose);
      if (result.status !== 'added') { setNotice(result.status === 'duplicate' ? 'این رونوشت از قبل در متن وجود دارد.' : 'فضای رونوشت کافی نیست؛ متن را کوتاه کنید.'); return; }
      const lines = result.value.split('\n'); onCc(result.value, { id: person.id, line: lines[lines.length - 1] });
    }
    setNotice(`${person.name} برای ${role === 'sender' ? 'فرستنده' : role === 'recipient' ? 'گیرنده' : 'رونوشت'} انتخاب شد؛ برای ذخیره، فرم را ثبت کنید.`);
  };
  const row = (person: DemoLetterContact, pinnedRow: boolean, index = -1) => <li key={person.id} data-demo-pin={pinnedRow ? person.id : undefined} className="flex min-w-0 flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
    {pinnedRow && <button type="button" className={`${action} cursor-grab touch-none`} aria-label={`جابه‌جایی پین ${person.name} با کشیدن یا کلیدهای جهت بالا و پایین`} title="برای تغییر ترتیب بکشید یا از کلیدهای بالا و پایین استفاده کنید" onKeyDown={event => { if (event.key === 'Escape') { drag.current = null; return; } if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return; event.preventDefault(); const target = pins[index + (event.key === 'ArrowUp' ? -1 : 1)]; if (target) { setPins(old => moveDemoPin(old, person.id, target)); setNotice(`ترتیب پین ${person.name} تغییر کرد.`); } }} onPointerDown={event => { if (!event.isPrimary || event.button !== 0) return; drag.current = { from: person.id, to: person.id }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { if (!drag.current) return; const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-demo-pin]')?.dataset.demoPin; if (target && pins.includes(target)) drag.current.to = target; }} onPointerUp={event => { if (drag.current) { const { from, to } = drag.current; setPins(old => moveDemoPin(old, from, to)); if (from !== to) setNotice(`ترتیب پین ${person.name} تغییر کرد.`); drag.current = null; } if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { drag.current = null; }} onKeyUp={event => { if (event.key === 'Escape') drag.current = null; }}>↕</button>}
    <button type="button" className="min-h-[44px] min-w-0 flex-1 rounded-lg px-2 text-right hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={() => choose(person)}><span className="block truncate text-sm font-bold">{person.name}</span><span className="block truncate text-xs text-slate-600">{person.role} · {person.unit}</span></button>
    <button type="button" aria-pressed={pinnedRow} aria-label={`${pinnedRow ? 'برداشتن پین' : 'پین کردن'} ${person.name}`} title={pinnedRow ? 'برداشتن پین' : 'پین کردن'} className={action} onClick={() => setPins(old => pinnedRow ? old.filter(id => id !== person.id) : [...old, person.id])}>{pinnedRow ? '★' : '☆'}</button>
  </li>;
  return <details className="rounded-xl border border-teal-200 bg-teal-50 p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-teal-900">انتخاب از فهرست ساختگی اشخاص و سمت‌ها</summary>
    <p className="text-xs leading-6 text-slate-700">فهرست ساختگی است؛ انتخاب، مجوز یا ارسال واقعی نیست. پین‌ها فقط در مرورگر همین دستگاه ذخیره می‌شوند. متن دستی فاقد شناسه است و تکراری‌بودن آن قابل تشخیص نیست؛ امضاکننده مستقل است.</p>
    <div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm font-bold">نقش انتخاب<select className="mt-1 block min-h-[44px] w-full rounded-lg border bg-white p-2 font-normal" value={role} onChange={event => { setRole(event.currentTarget.value as typeof role); setNotice(''); }}><option value="sender">فرستنده</option><option value="recipient">گیرنده</option><option value="copy">رونوشت</option></select></label><label className="text-sm font-bold">جست‌وجوی نام، سمت یا واحد<input className="mt-1 block min-h-[44px] w-full rounded-lg border bg-white p-2 font-normal" value={query} maxLength={100} onChange={event => setQuery(event.currentTarget.value)} /></label>{role === 'copy' && <label className="text-sm font-bold">منظور رونوشت<select className="mt-1 block min-h-[44px] w-full rounded-lg border bg-white p-2 font-normal" value={purpose} onChange={event => setPurpose(event.currentTarget.value)}><option>جهت اطلاع</option><option>جهت اقدام</option><option>جهت استحضار</option><option value="">بدون توضیح</option></select></label>}</div>
    {selection.copies.length > 0 && <div className="mt-2"><p className="text-xs font-bold">رونوشت‌های انتخاب‌شده</p><ul className="mt-1 space-y-1">{selection.copies.map(entry => <li key={entry.id} className="flex items-center gap-2 rounded-lg border bg-white p-2 text-xs"><span className="min-w-0 flex-1 break-words">{entry.line}</span><button type="button" className={action} aria-label={`حذف رونوشت ${entry.line}`} onClick={() => { onRemoveCopy(entry); setNotice('رونوشت از فرم حذف شد.'); }}>حذف</button></li>)}</ul></div>}
    {pinned.length > 0 && <div className="mt-2"><p className="text-xs font-bold">پین‌شده‌ها</p><ul className="mt-1 space-y-1">{pinned.map((person, index) => row(person, true, index))}</ul></div>}
    {query.trim() && <div className="mt-2"><p className="text-xs font-bold">نتایج جست‌وجو</p>{matches.length ? <ul className="mt-1 space-y-1">{matches.map(person => row(person, false))}</ul> : <p className="mt-1 text-xs">مورد دیگری یافت نشد؛ پین‌شده‌ها در بخش بالا هستند.</p>}</div>}
    {!query.trim() && !pinned.length && <p className="mt-2 text-xs">برای انتخاب یا پین، نام، سمت یا واحد را جست‌وجو کنید.</p>}
    {storageError && <p role="status" className="mt-2 text-xs text-amber-800">ذخیره پین‌ها در مرورگر ممکن نشد؛ تغییرات فقط تا بستن این بخش باقی می‌مانند.</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-teal-900">{notice}</p>}
  </details>;
}
