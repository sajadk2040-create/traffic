import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { demoInlineNumberAtCursor, searchDemoInlineLetters, type DemoInlineReference } from '../sim/letterInlineReferenceDemo';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';
import { normalizeDemoRegistrationDate, planDemoReferenceDate } from '../sim/letterReferenceDateDemo';
import { demoInlineReferenceMatches, demoInlineReferenceDateStatus, detachDemoInlineReference, insertDemoInlineReference, reattachDemoInlineReference } from './letterInlineReference';

type Candidate = { from: number; to: number; query: string; items: ReturnType<typeof searchDemoInlineLetters>; active: number; left: number; top: number };
export type InlineReferenceController = { refresh: (editor: Editor) => void; key: (editor: Editor, event: KeyboardEvent) => boolean; close: () => void };
let sequence = 0;
export function EditorInlineReferences({ editor, controller, container, items, currentId, references, onOpen }: { editor: Editor | null; controller: React.MutableRefObject<InlineReferenceController | null>; container: React.RefObject<HTMLDivElement>; items: InboxDemoItem[]; currentId: string; references: DemoInlineReference[]; onOpen: (id: string) => void }) {
  const [value, setValue] = useState<Candidate | null>(null), [notice, setNotice] = useState('');
  const current = useRef<Candidate | null>(null), popup = useRef<HTMLDivElement>(null);
  const set = (next: Candidate | null) => { current.current = next; setValue(next); };
  const choose = (instance: Editor, index: number) => {
    const chosen = current.current, result = chosen?.items[index];
    if (!chosen || !result || instance.isDestroyed) return;
    if (references.length >= 100) { setNotice('حداکثر ۱۰۰ اتصال شماره در نمونه مجاز است.'); return; }
    const registrationDate = normalizeDemoRegistrationDate(result.item.registrationDate) ? result.item.registrationDate!.trim() : null;
    const reference = { occurrenceId: `ref-${Date.now().toString(36)}-${(++sequence).toString(36)}`, targetId: result.item.id, number: result.number, registrationDate };
    const end = instance.state.doc.resolve(chosen.to);
    const suffix = end.parent.textBetween(end.parentOffset, end.parent.content.size, '\ufffc', '\ufffc');
    const plan = planDemoReferenceDate(suffix, registrationDate);
    let replacement: string | null = plan.kind === 'insert' || plan.kind === 'fill' ? plan.text : null;
    if (plan.kind === 'conflict' && window.confirm(`تاریخ موجود «${plan.existing}» با تاریخ ثبت «${registrationDate}» متفاوت است. جایگزین شود؟ با انصراف، تاریخ موجود حفظ می‌شود.`)) replacement = plan.text;
    if (plan.kind === 'ambiguous' && !window.confirm('متن پس از «مورخ» به‌صورت تاریخ عددی قابل تشخیص نیست. بدون تغییر حفظ و فقط شماره متصل شود؟')) return;
    try {
      const tr = insertDemoInlineReference(instance.state.tr, chosen.from, chosen.to, chosen.query, reference, { suffix, start: plan.start, end: plan.end, replacement });
      instance.view.dispatch(tr); instance.view.dispatch(closeHistory(instance.state.tr)); set(null); setNotice(registrationDate ? 'نامه فرضی متصل شد؛ تاریخ را بازبینی و برای ثبت، فرم را ذخیره کنید.' : 'نامه فرضی متصل شد؛ تاریخ ثبت معتبر موجود نیست و تاریخی درج نشد.'); instance.commands.focus();
    } catch { set(null); setNotice('متن تغییر کرده است؛ دوباره شماره را انتخاب کنید.'); }
  };
  controller.current = {
    close: () => set(null),
    refresh: instance => {
      if (instance.view.composing || !container.current) { set(null); return; }
      const { selection, doc } = instance.state, pos = selection.$from;
      if (!selection.empty || !pos.parent.isTextblock) { set(null); return; }
      const before = pos.parent.textBetween(0, pos.parentOffset, '\ufffc', '\ufffc');
      const after = pos.parent.textBetween(pos.parentOffset, pos.parent.content.size, '\ufffc', '\ufffc');
      const token = demoInlineNumberAtCursor(before, after);
      if (!token) { set(null); return; }
      const { query } = token, from = selection.from - token.left, to = selection.from + token.right;
      if (from < pos.start() || to > pos.end() || (doc.rangeHasMark(from, to, doc.type.schema.marks.demoInlineReference) || (doc.type.schema.marks.demoBookmarkLink && doc.rangeHasMark(from, to, doc.type.schema.marks.demoBookmarkLink)))) { set(null); return; }
      const found = searchDemoInlineLetters(items, currentId, query);
      if (!found.length) { set(null); return; }
      const rect = instance.view.coordsAtPos(selection.from), root = container.current.getBoundingClientRect(), width = Math.min(400, root.width * 0.9);
      set({ from, to, query, items: found, active: 0, left: Math.max(0, Math.min(rect.left - root.left, root.width - width)), top: rect.bottom - root.top + 4 });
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
  useEffect(() => { const outside = (event: PointerEvent) => { if (!popup.current?.contains(event.target as Node)) set(null); }; document.addEventListener('pointerdown', outside, true); return () => { document.removeEventListener('pointerdown', outside, true); controller.current = null; }; }, [controller]);
  const reattach = (ref: DemoInlineReference) => {
    if (!editor || editor.isDestroyed) return;
    try {
      editor.view.dispatch(reattachDemoInlineReference(editor.state.tr, ref));
      editor.view.dispatch(closeHistory(editor.state.tr));
      setNotice('اتصال همان نامه به شماره انتخاب‌شده بازگردانده شد؛ برای ثبت، فرم را ذخیره کنید.');
      editor.commands.focus();
    } catch { setNotice(`ابتدا شماره ${ref.number} را دقیقاً در متن انتخاب کنید؛ شماره نباید پیوند دیگری داشته باشد.`); }
  };
  const detach = (ref: DemoInlineReference) => {
    if (!editor || !window.confirm('اتصال این شماره برداشته شود؟ متن باقی می‌ماند.')) return;
    editor.view.dispatch(detachDemoInlineReference(editor.state.tr, ref)); editor.view.dispatch(closeHistory(editor.state.tr)); setNotice('اتصال برداشته شد؛ متن حذف نشد.');
  };
  return <>{value && editor && container.current && createPortal(<div ref={popup} role="listbox" aria-label="پیشنهاد نامه فرضی" style={{ left: value.left, top: value.top }} className="absolute z-30 max-h-56 w-[min(25rem,90%)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{value.items.map(({ item, number }, index) => <button type="button" role="option" aria-selected={index === value.active} tabIndex={-1} key={item.id} className={`block min-h-[44px] w-full rounded px-2 text-right text-sm ${index === value.active ? 'bg-sky-100' : 'hover:bg-slate-50'}`} onMouseDown={event => event.preventDefault()} onMouseEnter={() => set({ ...value, active: index })} onClick={() => choose(editor, index)}><strong>{number} · {item.resource.kind === 'letter' ? item.resource.subject : item.title}</strong><span className="block text-xs text-slate-600">فرستنده: {item.sender} · تاریخ: {item.registrationDate ?? item.date} · شناسه: {item.letterId ?? '—'} · ثبت: {item.registrationNumber ?? '—'}</span></button>)}</div>, container.current)}
    {notice && <p role="status" className="px-4 text-xs text-slate-700">{notice}</p>}
    {references.length > 0 && <div className="mt-3 rounded-lg border border-slate-200 p-2 text-xs"><p className="font-bold">شماره‌های متصل فرضی</p><ul>{references.map(ref => { const item = items.find(row => row.id === ref.targetId && row.resource.kind === 'letter'); const valid = !!editor && demoInlineReferenceMatches(editor.state.doc, ref); const dateStatus = editor ? demoInlineReferenceDateStatus(editor.state.doc, ref, item ? item.registrationDate ?? null : undefined) : { textMismatch: false, sourceChanged: false }; return <li key={ref.occurrenceId} className="mt-1 rounded bg-slate-50 p-2"><span>{ref.number} · {item?.title ?? 'نامه در دسترس نیست'}</span>{!valid && <p role="alert" className="text-amber-900">متن شماره تغییر کرده یا حذف شده است؛ اتصال خودکار تغییر نکرده است. شماره اصلی را در متن انتخاب و اتصال را بازگردانید، یا اتصال را بردارید.</p>}{valid && dateStatus.textMismatch && <p role="alert" className="text-amber-900">تاریخ پس از «مورخ» با تاریخ ثبت انتخاب‌شده «{ref.registrationDate}» مطابقت ندارد؛ متن خودکار تغییر نکرده است.</p>}{dateStatus.sourceChanged && <p role="alert" className="text-amber-900">تاریخ ثبت نامه مرتبط از زمان انتخاب تغییر کرده یا دیگر معتبر نیست؛ تاریخ متن خودکار به‌روزرسانی نشده است.</p>}<div className="flex flex-wrap gap-2">{!valid && item && <button type="button" className="min-h-[44px] underline" onMouseDown={event => event.preventDefault()} onClick={() => reattach(ref)}>بازگرداندن اتصال به شماره انتخاب‌شده</button>}{valid && item && <button type="button" className="min-h-[44px] underline" onClick={() => onOpen(item.id)}>باز کردن نامه فرضی</button>}<button type="button" className="min-h-[44px] underline" onClick={() => detach(ref)}>حذف اتصال، بدون حذف متن</button></div></li>; })}</ul></div>}
  </>;
}
