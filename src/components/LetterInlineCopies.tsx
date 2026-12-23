import React, { useEffect, useId, useRef, useState } from 'react';
import { DEMO_CC_MAX, DEMO_LETTER_CONTACTS, demoLetterContactSearch, type DemoDirectorySelection, type DemoLetterContact } from '../sim/letterDirectoryDemo';
import type { DemoRecipient } from '../sim/letterRecipientsDemo';
import { demoCopyHasHeading, DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';

type Copy = DemoDirectorySelection['copies'][number];
/** The editable area is the copy text itself; the list is only a transient suggestion. */
export function LetterInlineCopies({ value, copies, senderId, recipients, onChange, onSelect, onDetach }: {
  value: string; copies: Copy[]; senderId: string | null; recipients: DemoRecipient[];
  onChange: (value: string, copies: Copy[]) => void; onSelect: (value: string, entry: Copy) => void; onDetach: (id: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null), id = useId();
  const blurTimer = useRef<number | null>(null);
  const clearBlurTimer = () => { if (blurTimer.current !== null) { window.clearTimeout(blurTimer.current); blurTimer.current = null; } };
  useEffect(() => () => { if (blurTimer.current !== null) window.clearTimeout(blurTimer.current); }, []);
  const [query, setQuery] = useState<{ start: number; end: number; text: string } | null>(null);
  const [active, setActive] = useState(0), [notice, setNotice] = useState('');
  const queryRef = useRef<{ start: number; end: number; text: string } | null>(null);
  const setSearchQuery = (next: { start: number; end: number; text: string } | null) => { const old = queryRef.current; if (old?.start !== next?.start || old?.end !== next?.end || old?.text !== next?.text) setActive(0); queryRef.current = next; setQuery(next); };
  const results = query ? demoLetterContactSearch(query.text) : [];
  const refresh = (element: HTMLTextAreaElement) => {
    if (element.selectionStart !== element.selectionEnd) { setSearchQuery(null); return; }
    const pos = element.selectionStart, text = element.value;
    const start = text.lastIndexOf('\n', pos - 1) + 1;
    const next = text.indexOf('\n', pos), end = next < 0 ? text.length : next;
    let begin = start;
    if (start === 0) { const heading = text.slice(start, end).match(/^\s*رونوشت\s*[:：]\s*/u); if (heading) begin += heading[0].length; }
    const candidate = text.slice(begin, end);
    if (pos !== end || candidate !== candidate.trim() || candidate.length < 2 || candidate.length > 100) { setSearchQuery(null); return; }
    setSearchQuery({ start: begin, end, text: candidate });
  };
  const choose = (person: DemoLetterContact) => {
    if (!query || !field.current || value.slice(query.start, query.end) !== query.text) { setSearchQuery(null); return; }
    if (senderId === person.id || recipients.some(entry => entry.contactId === person.id) || copies.some(entry => entry.id === person.id)) { setNotice('این شخص قبلاً برای فرستنده، گیرنده یا رونوشت انتخاب شده است.'); return; }
    const line = `${person.name} · ${person.role} — جهت استحضار`;
    const rawPrefix = value.slice(0, query.start), suffix = value.slice(query.end);
    const prefix = /^\s*رونوشت\s*[:：][ \t]*$/u.test(rawPrefix) ? rawPrefix.trimEnd() + '\n' : rawPrefix;
    const separator = suffix.startsWith('\n') ? '' : '\n';
    const next = prefix + line + separator + suffix;
    if (next.length > DEMO_CC_MAX) { setNotice('فضای رونوشت کافی نیست.'); return; }
    onSelect(next, { id: person.id, line }); setSearchQuery(null); setNotice(`${person.name} به رونوشت اضافه شد. منظور را در همان خط ویرایش کنید.`);
    const cursor = prefix.length + line.length + 1;
    requestAnimationFrame(() => { const element = field.current; if (element) { element.focus(); element.setSelectionRange(cursor, cursor); } });
  };
  const change = (element: HTMLTextAreaElement) => {
    const next = element.value, lines = next.split('\n').map(line => line.trim().replace(/^رونوشت\s*[:：]\s*/u, ''));
    // Only synchronize purpose when the same known name and role remain intact
    // on exactly one line; a changed or removed identity stays selected and warns.
    const updated = copies.map(entry => {
      const person = DEMO_LETTER_CONTACTS.find(candidate => candidate.id === entry.id);
      if (!person) return entry;
      const base = `${person.name} · ${person.role}`;
      const matching = lines.filter(line => line === base || line.startsWith(`${base} — `));
      return matching.length === 1 ? { ...entry, line: matching[0] } : entry;
    });
    onChange(next, updated); setNotice(''); refresh(element);
  };
  const lines = value.split('\n').map(line => line.trim().replace(/^رونوشت\s*[:：]\s*/u, ''));
  const mismatches = copies.filter(entry => lines.filter(line => line === entry.line).length !== 1);
  return <div className="relative mt-5" dir="rtl">
    {!!value.trim() && !demoCopyHasHeading(value) && <div aria-hidden="true" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.copyPt}pt` }}>رونوشت:</div>}
    <textarea ref={field} aria-label="متن رونوشت روی برگه" aria-autocomplete="list" aria-expanded={!!query && results.length > 0} aria-controls={query && results.length > 0 ? id : undefined} aria-activedescendant={query && results.length > 0 ? `${id}-option-${active}` : undefined} maxLength={DEMO_CC_MAX} rows={Math.max(2, Math.min(8, value.split('\n').length + 1))} value={value} placeholder="برای افزودن رونوشت اینجا تایپ کنید" className="block w-full resize-y border-0 bg-transparent p-0 text-right outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-sky-600" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.copyPt}pt`, lineHeight: 1.5 }} onChange={event => change(event.currentTarget)} onClick={event => refresh(event.currentTarget)} onSelect={event => refresh(event.currentTarget)} onFocus={clearBlurTimer} onBlur={() => { clearBlurTimer(); blurTimer.current = window.setTimeout(() => { blurTimer.current = null; setSearchQuery(null); }, 100); }} onKeyDown={event => {
      if (event.nativeEvent.isComposing || !query || !results.length) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSearchQuery(null); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(index => (index + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length); }
      else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); choose(results[active] ?? results[0]); }
    }} />
    {query && results.length > 0 && <div id={id} role="listbox" aria-label="پیشنهاد رونوشت فرضی" className="absolute right-0 z-30 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{results.map((person, index) => <button key={person.id} type="button" role="option" id={`${id}-option-${index}`} aria-selected={active === index} className={`block min-h-[44px] w-full rounded px-2 text-right text-sm ${active === index ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onClick={() => choose(person)}>{person.name} · {person.role} <span className="text-xs text-slate-600">{person.unit}</span></button>)}</div>}
    {notice && <p role="status" className="text-xs text-slate-700">{notice}</p>}
    {mismatches.map(entry => <div key={entry.id} role="alert" className="mt-1 rounded bg-amber-50 p-2 text-xs leading-6 text-amber-900">متن رونوشت انتخاب‌شده «{DEMO_LETTER_CONTACTS.find(person => person.id === entry.id)?.name ?? entry.id}» تغییر کرده یا تکراری است؛ شناسه خودکار تغییر نکرده است. متن را اصلاح کنید یا <button type="button" className="underline" onClick={() => onDetach(entry.id)}>فقط اتصال این شخص را بردارید</button>.</div>)}
  </div>;
}
