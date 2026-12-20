import React, { useEffect, useId, useRef, useState } from 'react';
import { useDemoPinDrag } from './useDemoPinDrag';
import type { DemoRecipient } from '../sim/letterRecipientsDemo';
import { appendDemoCopyRecipient, demoLetterContactSearch, DEMO_LETTER_CONTACTS, DEMO_PIN_STORAGE_KEY, normalizeDemoPins, moveDemoPin, type DemoDirectorySelection, type DemoLetterContact } from '../sim/letterDirectoryDemo';

type Props = { inline?: boolean; onBeforeRecipient?: (person: DemoLetterContact) => boolean; inputRef?: React.MutableRefObject<HTMLInputElement | null>; sender: string; onSenderText: (value: string) => void; initialRole: 'sender' | 'recipient' | 'copy'; onSender: (person: DemoLetterContact) => void; onRecipient: (person: DemoLetterContact) => void; selection: DemoDirectorySelection; recipients: DemoRecipient[]; cc: string; onRemoveCopy: (entry: { id: string; line: string }) => void; onUpdateCopy: (entry: { id: string; line: string }, purpose: string) => void; onCc: (value: string, entry: { id: string; line: string }) => void };
export function LetterDirectoryDemo({ inline = false, onBeforeRecipient, inputRef, sender, onSenderText, initialRole, onSender, onRecipient, selection, recipients, cc, onCc, onRemoveCopy, onUpdateCopy }: Props) {
  const [localQuery, setLocalQuery] = useState('');
  const role = initialRole;
  const query = role === 'sender' ? sender : localQuery;
  const [purpose, setPurpose] = useState('جهت استحضار');
  const [resultsOpen, setResultsOpen] = useState(false);
  const resultsId = useId();
  const searchContainer = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const suppressFocusOpen = useRef(false);
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [pins, setPins] = useState<string[]>(() => { try { return normalizeDemoPins(JSON.parse(localStorage.getItem(DEMO_PIN_STORAGE_KEY) ?? '[]')); } catch { return []; } });
  const pinDrag = useDemoPinDrag(pins, setPins, setNotice);
  useEffect(() => { if (inline) searchInput.current?.focus(); }, [inline]);
  useEffect(() => {
    if (!resultsOpen) return;
    const outside = (event: PointerEvent) => {
      if (!searchContainer.current?.contains(event.target as Node)) { pinDrag.cancel(); setResultsOpen(false); }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [resultsOpen]);
  useEffect(() => {
    const sync = (event: Event) => { const raw = (event as CustomEvent<unknown>).detail; const next = normalizeDemoPins(raw); setPins(old => JSON.stringify(old) === JSON.stringify(next) ? old : next); };
    window.addEventListener('demo-letter-pin-update', sync); return () => window.removeEventListener('demo-letter-pin-update', sync);
  }, []);
  useEffect(() => { try { localStorage.setItem(DEMO_PIN_STORAGE_KEY, JSON.stringify(pins)); setStorageError(false); window.dispatchEvent(new CustomEvent('demo-letter-pin-update', { detail: pins })); } catch { setStorageError(true); } }, [pins]);
  const matches = demoLetterContactSearch(query).filter(person => !pins.includes(person.id));
  const displayedPins = pinDrag.preview ?? pins;
  const pinned = displayedPins.flatMap(id => { const person = DEMO_LETTER_CONTACTS.find(candidate => candidate.id === id); return person ? [person] : []; });
  const action = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  const choose = (person: DemoLetterContact) => {
    if ((role === 'sender' && (recipients.some(entry => entry.contactId === person.id) || selection.copies.some(entry => entry.id === person.id))) || (role === 'recipient' && (selection.senderId === person.id || recipients.some(entry => entry.contactId === person.id) || selection.copies.some(entry => entry.id === person.id))) || (role === 'copy' && (selection.senderId === person.id || recipients.some(entry => entry.contactId === person.id) || selection.copies.some(entry => entry.id === person.id)))) {
      setNotice('این شخص یا سمت قبلاً در نقش دیگری انتخاب شده است؛ ابتدا انتخاب قبلی را تغییر دهید.'); return;
    }
    if (role === 'recipient' && recipients.length >= 100) { setNotice('حداکثر ۱۰۰ گیرنده در نمونه مجاز است.'); return; }
    if (role === 'recipient' && onBeforeRecipient && !onBeforeRecipient(person)) { setNotice('درج خطاب انجام نشد؛ دوباره تلاش کنید.'); return; }
    if (role === 'sender') onSender(person);
    else if (role === 'recipient') onRecipient(person);
    else {
      const result = appendDemoCopyRecipient(cc, person, purpose);
      if (result.status !== 'added') { setNotice(result.status === 'duplicate' ? 'این رونوشت از قبل در متن وجود دارد.' : 'فضای رونوشت کافی نیست؛ متن را کوتاه کنید.'); return; }
      const lines = result.value.split('\n'); onCc(result.value, { id: person.id, line: lines[lines.length - 1] });
    }
    if (role !== 'sender') setLocalQuery('');
    setResultsOpen(false);
    setNotice(`${person.name} برای ${role === 'sender' ? 'فرستنده' : role === 'recipient' ? 'گیرنده' : 'رونوشت'} انتخاب شد؛ برای ذخیره، فرم را ثبت کنید.`);
  };
  const row = (person: DemoLetterContact, pinnedRow: boolean, index = -1) => <li key={person.id} data-demo-pin={pinnedRow ? person.id : undefined} className={`flex min-w-0 flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 ${pinDrag.dragging === person.id ? 'opacity-0' : ''}`}>
    {pinnedRow && <button type="button" className={`${action} cursor-grab`} aria-label={`جابه‌جایی پین ${person.name} با کشیدن یا کلیدهای جهت بالا و پایین`} title="با ماوس بکشید؛ در لمس ابتدا نگه دارید؛ با صفحه‌کلید بالا یا پایین را بزنید" onKeyDown={event => { if (pinDrag.dragging || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return; event.preventDefault(); const target = pins[index + (event.key === 'ArrowUp' ? -1 : 1)]; if (target) { setPins(old => moveDemoPin(old, person.id, target)); setNotice(`ترتیب پین ${person.name} تغییر کرد.`); } }} onMouseDown={event => { if (event.button === 0) pinDrag.start(person.id, event.currentTarget, 'mouse', event.clientX, event.clientY); }} onTouchStart={event => { if (event.touches.length === 1) { const touch = event.touches[0]; pinDrag.start(person.id, event.currentTarget, 'touch', touch.clientX, touch.clientY, touch.identifier); } else pinDrag.cancel(); }} onContextMenu={event => { if (pinDrag.dragging) event.preventDefault(); }}>↕</button>}
    <button type="button" className="min-h-[44px] min-w-0 flex-1 rounded-lg px-2 text-right hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" disabled={!!pinDrag.dragging} onClick={() => choose(person)}><span className="block truncate text-sm font-bold">{person.name}</span><span className="block truncate text-xs text-slate-600">{person.role} · {person.unit}</span></button>
    <button type="button" aria-pressed={pinnedRow} aria-label={`${pinnedRow ? 'برداشتن پین' : 'پین کردن'} ${person.name}`} title={pinnedRow ? 'برداشتن پین' : 'پین کردن'} disabled={!!pinDrag.dragging} className={action} onClick={() => setPins(old => pinnedRow ? old.filter(id => id !== person.id) : [...old, person.id])}>{pinnedRow ? '★' : '☆'}</button>
  </li>;
  return <div className="min-w-0">
    <div className="mt-1">
      <div ref={searchContainer} onKeyDown={event => { if (event.key !== 'Escape' || !resultsOpen) return; event.preventDefault(); event.stopPropagation(); pinDrag.cancel(); setResultsOpen(false); suppressFocusOpen.current = true; searchInput.current?.focus(); suppressFocusOpen.current = false; }}>
        <label className="block text-sm font-bold">{role === 'sender' ? 'فرستنده و سمت فرضی' : role === 'recipient' ? 'جست‌وجوی گیرنده فرضی' : 'جست‌وجوی رونوشت فرضی'}<input ref={node => { searchInput.current = node; if (inputRef) inputRef.current = node; }} className="mt-1 block min-h-[44px] w-full rounded-lg border bg-white p-2 font-normal" value={query} maxLength={100} aria-expanded={resultsOpen} aria-controls={resultsId} onFocus={() => { if (!suppressFocusOpen.current) setResultsOpen(true); }} onClick={() => setResultsOpen(true)} onChange={event => { if (role === 'sender') onSenderText(event.currentTarget.value); else setLocalQuery(event.currentTarget.value); setResultsOpen(true); }} /></label>
        <div id={resultsId} hidden={!resultsOpen} data-pin-scroll className="mt-1 max-h-72 overflow-y-auto rounded-lg border border-teal-200 bg-white p-2 shadow-sm" role="region" aria-label="پین‌ها و نتایج جست‌وجوی ساختگی">
          {pinned.length > 0 && <div><p className="text-xs font-bold">پین‌شده‌ها</p><ul ref={pinDrag.listRef} className="mt-1 space-y-1">{pinned.map((person, index) => row(person, true, index))}</ul></div>}
          {query.trim() && <div className="mt-2"><p className="text-xs font-bold">نتایج جست‌وجو</p>{matches.length ? <ul className="mt-1 space-y-1">{matches.map(person => row(person, false))}</ul> : <p className="mt-1 text-xs">مورد دیگری یافت نشد؛ پین‌شده‌ها در بخش بالا هستند.</p>}</div>}
          {!query.trim() && !pinned.length && <p className="text-xs">برای انتخاب یا پین، نام، سمت یا واحد را جست‌وجو کنید.</p>}
        </div>
      </div>
      {role === 'copy' && <label className="text-sm font-bold">منظور رونوشت (دلخواه)<input className="mt-1 block min-h-[44px] w-full rounded-lg border bg-white p-2 font-normal" value={purpose} maxLength={60} onChange={event => setPurpose(event.currentTarget.value)} /></label>}
    </div>
    {!inline && role === 'copy' && selection.copies.length > 0 && <div className="mt-2"><p className="text-xs font-bold">رونوشت‌های انتخاب‌شده</p><ul className="mt-1 space-y-1">{selection.copies.map(entry => <li key={entry.id} className="flex items-center gap-2 rounded-lg border bg-white p-2 text-xs"><div className="min-w-0 flex-1"><span className="block break-words">{entry.line.split(' — ')[0]}</span><label className="block text-xs">منظور رونوشت<input aria-label={`منظور رونوشت ${entry.line.split(' — ')[0]}`} className="mt-1 block min-h-[44px] w-full rounded border border-slate-300 px-2 text-sm" maxLength={60} value={entry.line.split(' — ').slice(1).join(' — ')} onChange={event => onUpdateCopy(entry, event.currentTarget.value)} /></label></div><button type="button" className={action} aria-label={`حذف رونوشت ${entry.line}`} onClick={() => { onRemoveCopy(entry); setNotice('رونوشت از فرم حذف شد.'); }}>حذف</button></li>)}</ul></div>}
    {storageError && <p role="status" className="mt-2 text-xs text-amber-800">ذخیره پین‌ها در مرورگر ممکن نشد؛ تغییرات فقط تا بستن این بخش باقی می‌مانند.</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-teal-900">{notice}</p>}
    {!inline && <p className="mt-1 text-xs text-slate-600">فهرست ساختگی است؛ انتخاب یا متن دستی مجوز و ارسال واقعی نیست. پین‌ها در مرورگر این دستگاه ذخیره می‌شوند.</p>}
  </div>;
}
