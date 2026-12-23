import React, { useEffect, useId, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { DEMO_LETTER_CONTACTS, DEMO_PIN_STORAGE_KEY, demoLetterContactSearch, normalizeDemoPins, type DemoLetterContact } from '../sim/letterDirectoryDemo';
import { demoRecipientFromContact } from '../sim/letterRecipientsDemo';
import { DemoRecipientHistoryStep, replaceDemoRecipientQuery } from './letterInlineRecipient';

type Suggestion = { from: number; to: number; query: string; items: DemoLetterContact[]; pinned: string[]; active: number; left: number; top: number };
export type EditorSuggestionsController = { refresh: (editor: Editor) => void; key: (editor: Editor, event: KeyboardEvent) => boolean; close: () => void };
/** UI lives outside the document; only actual typing and confirmed choices change it. */
export function EditorRecipientSuggestions({ controller, editor, container, fallback, canApply }: { controller: React.MutableRefObject<EditorSuggestionsController | null>; editor: Editor | null; container: React.RefObject<HTMLDivElement>; fallback: string; canApply: (steps: DemoRecipientHistoryStep[]) => boolean }) {
  const [value, setValue] = useState<Suggestion | null>(null), [notice, setNotice] = useState('');
  const current = useRef<Suggestion | null>(null), popup = useRef<HTMLDivElement>(null);
  const listId = useId();
  const set = (next: Suggestion | null) => { current.current = next; setValue(next); };
  const choose = (instance: Editor, index: number) => {
    const selected = current.current, person = selected?.items[index];
    if (!selected || !person || instance.isDestroyed) return;
    const recipient = demoRecipientFromContact(person), step = new DemoRecipientHistoryStep(recipient, 'add');
    if (!canApply([step])) { setNotice('این شخص قبلاً انتخاب شده یا با نقش دیگری تعارض دارد.'); return; }
    try {
      const tr = replaceDemoRecipientQuery(instance.state.tr, selected.from, selected.to, selected.query, recipient, fallback).step(step);
      instance.view.dispatch(tr); instance.view.dispatch(closeHistory(instance.state.tr)); set(null); setNotice(''); instance.commands.focus();
    } catch { setNotice('متن تغییر کرده است؛ دوباره جست‌وجو کنید.'); set(null); }
  };
  controller.current = {
    close: () => set(null),
    refresh: instance => {
      if (instance.view.composing || !container.current) { set(null); return; }
      const { selection } = instance.state, pos = selection.$from;
      if (!selection.empty || pos.depth !== 1 || pos.parent.type.name !== 'paragraph' || pos.parentOffset !== pos.parent.content.size) { set(null); return; }
      const query = pos.parent.textContent;
      if (query.trim().length < 2 || query.length > 100 || query !== query.trim()) { set(null); return; }
      const matches = demoLetterContactSearch(query);
      if (!matches.length) { set(null); return; }
      let pinned: string[] = []; try { pinned = normalizeDemoPins(JSON.parse(localStorage.getItem(DEMO_PIN_STORAGE_KEY) ?? '[]')); } catch { /* storage is optional */ }
      const items = [...pinned.flatMap(id => matches.filter(item => item.id === id)), ...matches.filter(item => !pinned.includes(item.id))];
      const rect = instance.view.coordsAtPos(selection.from), root = container.current.getBoundingClientRect(), width = Math.min(384, root.width * 0.9);
      set({ from: pos.before(1), to: pos.after(1), query, items, pinned, active: 0, left: Math.max(0, Math.min(rect.left - root.left, root.width - width)), top: rect.bottom - root.top + 4 });
    },
    key: (instance, event) => {
      const selected = current.current;
      if (!selected || event.isComposing || instance.view.composing) return false;
      if (event.key === 'Escape') { set(null); event.preventDefault(); event.stopPropagation(); return true; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { set({ ...selected, active: (selected.active + (event.key === 'ArrowDown' ? 1 : selected.items.length - 1)) % selected.items.length }); event.preventDefault(); return true; }
      if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); choose(instance, selected.active); return true; }
      return false;
    },
  };
  useEffect(() => {
    if (!editor || editor.isDestroyed || !value) return;
    const target = editor.view.dom, active = value.items[value.active];
    if (!active) return;
    target.setAttribute('aria-autocomplete', 'list');
    target.setAttribute('aria-controls', listId);
    target.setAttribute('aria-activedescendant', `${listId}-${active.id}`);
    return () => {
      if (target.getAttribute('aria-controls') === listId) {
        target.removeAttribute('aria-controls'); target.removeAttribute('aria-autocomplete'); target.removeAttribute('aria-activedescendant');
      }
    };
  }, [editor, value, listId]);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!popup.current?.contains(event.target as Node)) set(null); };
    document.addEventListener('pointerdown', outside, true); return () => { document.removeEventListener('pointerdown', outside, true); controller.current = null; };
  }, [controller]);
  return <>{value && editor && <div ref={popup} id={listId} role="listbox" aria-label="پیشنهاد گیرنده فرضی" style={{ left: value.left, top: value.top }} className="absolute z-30 max-h-56 w-[min(24rem,90%)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{value.items.map((person, index) => <button type="button" role="option" id={`${listId}-${person.id}`} aria-selected={index === value.active} tabIndex={-1} key={person.id} className={`block min-h-[44px] w-full rounded px-2 text-right text-sm ${index === value.active ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onMouseEnter={() => set({ ...value, active: index })} onClick={() => choose(editor, index)}><strong>{person.name}</strong><span className="mr-2 text-xs text-slate-600">{person.role} · {person.unit}{value.pinned.includes(person.id) ? ' · ستاره‌دار' : ''}</span></button>)}</div>}{notice && <p role="status" className="px-4 text-xs text-amber-800">{notice}</p>}</>;
}
