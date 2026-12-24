import React, { useEffect, useId, useRef, useState } from 'react';
import { DEMO_LETTER_CONTACTS, demoLetterContactSearch, type DemoLetterContact } from '../sim/letterDirectoryDemo';
import { DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';
import type { DemoRecipient } from '../sim/letterRecipientsDemo';

import { demoSenderDisplay, demoSenderFromDisplay } from '../sim/letterSenderDemo';

export function LetterInlineSender({ value, senderId, recipients, copyIds, onChange, onSelect, onDetach }: {
  value: string; senderId: string | null; recipients: DemoRecipient[]; copyIds: string[];
  onChange: (value: string) => void; onSelect: (person: DemoLetterContact) => void; onDetach: () => void;
}) {
  const display = demoSenderDisplay(value), field = useRef<HTMLTextAreaElement>(null), id = useId();
  const blurTimer = useRef<number | null>(null);
  const clearBlurTimer = () => { if (blurTimer.current !== null) { window.clearTimeout(blurTimer.current); blurTimer.current = null; } };
  useEffect(() => () => { if (blurTimer.current !== null) window.clearTimeout(blurTimer.current); }, []);
  const [query, setQuery] = useState<string | null>(null), [active, setActive] = useState(0), [notice, setNotice] = useState('');
  const queryRef = useRef<string | null>(null);
  const setSearchQuery = (next: string | null) => { if (queryRef.current !== next) setActive(0); queryRef.current = next; setQuery(next); };
  const matches = query ? demoLetterContactSearch(query) : [];
  const selected = DEMO_LETTER_CONTACTS.find(person => person.id === senderId);
  const mismatch = !!senderId && (!selected || value.trim() !== `${selected.name} · ${selected.role}`);
  const refresh = (element: HTMLTextAreaElement) => {
    const text = element.value;
    if (element.selectionStart !== element.selectionEnd || element.selectionEnd !== text.length || text.includes('\n') || text !== text.trim() || text.length < 2 || text.length > 100) { setSearchQuery(null); return; }
    setSearchQuery(text);
  };
  const choose = (person: DemoLetterContact) => {
    if (!query || !field.current || field.current.value !== query) { setSearchQuery(null); return; }
    if (recipients.some(recipient => recipient.contactId === person.id) || copyIds.includes(person.id)) { setNotice('این شخص قبلاً به عنوان گیرنده یا رونوشت انتخاب شده است.'); return; }
    onSelect(person); setSearchQuery(null); setNotice(`${person.name} به عنوان فرستنده انتخاب شد؛ امضاکننده مستقل است.`);
    requestAnimationFrame(() => { const element = field.current; if (element) { element.focus(); element.setSelectionRange(element.value.length, element.value.length); } });
  };
  return <div className="relative mt-6" dir="rtl">
    <textarea ref={field} aria-label="نام و سمت فرستنده روی برگه" aria-autocomplete="list" aria-expanded={!!query && matches.length > 0} aria-controls={query && matches.length > 0 ? id : undefined} aria-activedescendant={query && matches.length > 0 ? `${id}-option-${active}` : undefined} value={display} rows={Math.max(2, Math.min(6, display.split('\n').length))} maxLength={200} placeholder="برای درج فرستنده اینجا کلیک و تایپ کنید" className="ml-0 mr-auto block w-full resize-y border-0 bg-transparent p-0 text-left font-bold outline-none placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-sky-600" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.addressPt}pt`, lineHeight: 1.25 }} onChange={event => { onChange(demoSenderFromDisplay(event.currentTarget.value)); setNotice(''); refresh(event.currentTarget); }} onClick={event => refresh(event.currentTarget)} onSelect={event => refresh(event.currentTarget)} onFocus={clearBlurTimer} onBlur={() => { clearBlurTimer(); blurTimer.current = window.setTimeout(() => { blurTimer.current = null; setSearchQuery(null); }, 100); }} onKeyDown={event => {
      if (event.nativeEvent.isComposing || !query || !matches.length) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSearchQuery(null); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(index => (index + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length); }
      else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); choose(matches[active] ?? matches[0]); }
    }} />
    {query && matches.length > 0 && <div id={id} role="listbox" aria-label="پیشنهاد فرستنده فرضی" className="absolute left-0 z-30 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{matches.map((person, index) => <button key={person.id} type="button" role="option" id={`${id}-option-${index}`} aria-selected={active === index} className={`block min-h-[44px] w-full rounded px-2 text-right text-sm ${active === index ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onClick={() => choose(person)}>{person.name} · {person.role} <span className="text-xs text-slate-600">{person.unit}</span></button>)}</div>}
    {notice && <p role="status" className="text-xs text-slate-700">{notice}</p>}
    {mismatch && <div role="alert" className="mt-1 rounded bg-amber-50 p-2 text-xs leading-6 text-amber-900">متن فرستنده با شخص انتخاب‌شده متفاوت است؛ شناسه خودکار تغییر نکرده است. متن را اصلاح کنید یا <button type="button" className="underline" onClick={onDetach}>فقط اتصال فرستنده را بردارید</button>.</div>}
  </div>;
}
