import React, { useEffect, useId, useRef, useState } from 'react';
import { DEMO_LETTER_CONTACTS, DEMO_PIN_STORAGE_KEY, demoLetterContactSearch, normalizeDemoPins } from '../sim/letterDirectoryDemo';
import { demoRecipientFromContact, type DemoRecipient } from '../sim/letterRecipientsDemo';

/** Transient input: never placed in ProseMirror or exported until a selection is confirmed. */
export function InlineRecipientAutocomplete({ onChoose, onPendingChange }: { onChoose: (person: DemoRecipient) => boolean; onPendingChange: (pending: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLSpanElement>(null), composing = useRef(false);
  const [query, setQuery] = useState(''), [focused, setFocused] = useState(false), [open, setOpen] = useState(false), [active, setActive] = useState(0), [notice, setNotice] = useState('');
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);
  const [pins, setPins] = useState<string[]>(() => { try { return normalizeDemoPins(JSON.parse(localStorage.getItem(DEMO_PIN_STORAGE_KEY) ?? '[]')); } catch { return []; } });
  const listId = useId();
  useEffect(() => {
    const sync = (event: Event) => setPins(normalizeDemoPins((event as CustomEvent<unknown>).detail));
    window.addEventListener('demo-letter-pin-update', sync); return () => window.removeEventListener('demo-letter-pin-update', sync);
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const focusOutside = (event: FocusEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', focusOutside, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', focusOutside, true); };
  }, [open]);
  const matching = query.trim() ? demoLetterContactSearch(query) : [];
  const pinned = pins.flatMap(id => { const person = DEMO_LETTER_CONTACTS.find(entry => entry.id === id); return person && (!query.trim() || matching.some(entry => entry.id === id)) ? [person] : []; });
  const options = [...pinned, ...matching.filter(person => !pins.includes(person.id))];
  const total = options.length + (query.trim() ? 1 : 0);
  const updateAnchor = () => {
    const container = box.current, field = input.current, selection = window.getSelection();
    if (!container || !field) return;
    const bounds = container.getBoundingClientRect();
    let caret = field.getBoundingClientRect();
    if (selection?.rangeCount && field.contains(selection.anchorNode)) {
      const range = selection.getRangeAt(0).cloneRange(); range.collapse(true);
      const rect = range.getBoundingClientRect(); if (rect.height || rect.width) caret = rect;
    }
    const width = Math.min(384, container.clientWidth * 0.9);
    setAnchor({ left: Math.max(0, Math.min(caret.left - bounds.left, container.clientWidth - width)), top: caret.bottom - bounds.top + 4 });
  };
  const update = () => {
    const raw = input.current?.textContent ?? '';
    const value = raw.replace(/[\r\n]+/g, ' ').slice(0, 100);
    if (input.current && value !== raw) { input.current.textContent = value; const selection = window.getSelection(); const range = document.createRange(); range.selectNodeContents(input.current); range.collapse(false); selection?.removeAllRanges(); selection?.addRange(range); }
    updateAnchor(); setQuery(value); setActive(0); setNotice(''); setOpen(true); onPendingChange(!!value.trim());
  };
  const select = (index: number) => {
    let person: DemoRecipient;
    if (index < options.length) person = demoRecipientFromContact(options[index]);
    else if (query.trim()) person = { key: `manual:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`, kind: 'manual', name: query.trim(), role: '', salutation: '' };
    else return;
    if (onChoose(person)) { if (input.current) input.current.textContent = ''; setQuery(''); setActive(0); onPendingChange(false); setOpen(false); }
    else setNotice('درج انجام نشد؛ انتخاب‌ها یا وضعیت ویرایشگر را بررسی کنید.');
  };
  return <div ref={box} className="relative px-4 py-1" onKeyDown={event => {
    if (composing.current || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); return; }
    if (event.key === 'ArrowDown' && total) { event.preventDefault(); setOpen(true); setActive(old => (old + 1) % total); return; }
    if (event.key === 'ArrowUp' && total) { event.preventDefault(); setOpen(true); setActive(old => (old + total - 1) % total); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (open && total) select(Math.min(active, total - 1)); }
  }}>
    <span ref={input} contentEditable suppressContentEditableWarning role="combobox" aria-label="نام یا سمت گیرنده در نامه" aria-autocomplete="list" aria-expanded={open && total > 0} aria-controls={listId} aria-activedescendant={open && total ? `${listId}-${Math.min(active, total - 1)}` : undefined} data-placeholder="برای افزودن گیرنده تایپ کنید" className="letter-inline-recipient block min-h-[44px] min-w-[12rem] rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-sky-700" onFocus={() => { setFocused(true); setOpen(true); updateAnchor(); }} onClick={updateAnchor} onKeyUp={updateAnchor} onBlur={() => setFocused(false)} onCompositionStart={() => { composing.current = true; onPendingChange(true); }} onCompositionEnd={() => { composing.current = false; update(); }} onInput={() => { if (!composing.current) update(); }} onPaste={event => {
      event.preventDefault(); const text = event.clipboardData.getData('text/plain').replace(/[\r\n]+/g, ' ').slice(0, 100);
      const selection = window.getSelection(); if (!selection?.rangeCount || !input.current?.contains(selection.anchorNode)) return;
      const range = selection.getRangeAt(0); range.deleteContents(); const node = document.createTextNode(text); range.insertNode(node); range.setStartAfter(node); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); update();
    }} />
    {open && total > 0 && <div id={listId} role="listbox" aria-label="پیشنهادهای گیرنده فرضی" style={anchor ? { left: anchor.left, top: anchor.top } : undefined} className={`absolute z-20 max-h-56 w-[min(24rem,90%)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg ${anchor ? '' : 'right-4 mt-1'}`}>{options.map((person, index) => <button key={person.id} id={`${listId}-${index}`} type="button" role="option" aria-selected={active === index} tabIndex={-1} className={`block min-h-[44px] w-full rounded px-2 py-1 text-right text-sm ${active === index ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => select(index)}><span className="font-bold">{person.name}</span><span className="mr-2 text-xs text-slate-600">{person.role} · {person.unit}{pins.includes(person.id) ? ' · ستاره‌دار' : ''}</span></button>)}{query.trim() && <button id={`${listId}-${options.length}`} type="button" role="option" aria-selected={active === options.length} tabIndex={-1} className={`block min-h-[44px] w-full rounded px-2 text-right text-sm ${active === options.length ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(options.length)} onClick={() => select(options.length)}>درج «{query.trim()}» به‌صورت دستی / تأییدنشده</button>}</div>}
    {notice && <p role="status" className="text-xs text-amber-800">{notice}</p>}{focused && <span className="sr-only">با کلیدهای بالا و پایین پیشنهاد را انتخاب و با Enter تأیید کنید؛ متن تایپ‌شده تا تأیید در نامه درج نمی‌شود.</span>}
  </div>;
}
