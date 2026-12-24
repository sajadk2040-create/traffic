import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { Search } from 'lucide-react';
import { demoSearchHighlightKey } from './letterEditorSearchHighlight';
import { DEMO_QUERY_MAX, DEMO_REPLACEMENT_MAX, findDemoLetterMatches, replaceDemoLetterMatches, navigateDemoLetterMatch } from './letterEditorSearch';

const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const control = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
export function LetterSearchDemo({ editor, openRequest = 0 }: { editor: Editor; openRequest?: number }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(''); const [replacement, setReplacement] = useState(''); const [notice, setNotice] = useState('');
  const { matches, truncated } = findDemoLetterMatches(editor.state.doc, query);
  useEffect(() => {
    if (!openRequest || !detailsRef.current) return;
    detailsRef.current.open = true;
    const timer = window.setTimeout(() => queryRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [openRequest]);
  useEffect(() => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(demoSearchHighlightKey, open ? query : '').setMeta('addToHistory', false));
  }, [editor, query, open]);
  useEffect(() => () => { if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(demoSearchHighlightKey, '').setMeta('addToHistory', false)); }, [editor]);
  const selection = editor.state.selection;
  const selectedIndex = matches.findIndex(match => match.from === selection.from && match.to === selection.to);
  const navigate = (direction: 1 | -1) => {
    const index = navigateDemoLetterMatch(matches, selection.from, selection.to, direction);
    if (index < 0) return;
    const match = matches[index];
    editor.chain().focus().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run();
    setNotice(`مورد ${fa(index + 1)} از ${fa(matches.length)}${truncated ? ' مورد نخست' : ' مورد'}`);
  };
  const replace = (all: boolean) => {
    if (!matches.length || (all && truncated)) return;
    const targets = all ? matches : [matches[selectedIndex >= 0 ? selectedIndex : 0]], transaction = closeHistory(editor.state.tr);
    if (!replaceDemoLetterMatches(transaction, targets, replacement)) { setNotice('جایگزینی انجام نشد.'); return; }
    editor.view.dispatch(transaction.scrollIntoView()); editor.view.dispatch(closeHistory(editor.state.tr)); editor.commands.focus();
    setNotice(`${fa(targets.length)} مورد در پیش‌نویس نمونه جایگزین شد؛ با بازگردانی قابل لغو است.`);
  };
  return <details ref={detailsRef} onKeyDown={event => { if (event.key === 'Escape' && detailsRef.current?.open) { event.preventDefault(); event.stopPropagation(); detailsRef.current.open = false; editor.commands.focus(); } }} onToggle={event => setOpen(event.currentTarget.open)} className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><Search size={17} aria-hidden="true" />جست‌وجو و جایگزینی</summary><div className="max-w-xl space-y-2 border-t p-2 text-sm">
    <p className="text-xs leading-6 text-slate-600">جست‌وجوی عبارت دقیق در هر بند یا خانه جدول؛ شکل‌های فارسی و عربی ی، ک و ارقام معادل‌اند. تطبیق از مرز بند یا خانه عبور نمی‌کند. نتایج فقط در نمای ویرایشگر مشخص می‌شوند و جزئی از قالب نامه نیستند. قالب متن جایگزین از ابتدای محل جایگزینی گرفته می‌شود.</p>
    <label className="block font-bold">عبارت جست‌وجو<input ref={queryRef} className="mt-1 block min-h-[44px] w-full rounded-lg border p-2 font-normal" value={query} maxLength={DEMO_QUERY_MAX} onChange={event => { setQuery(event.currentTarget.value); setNotice(''); }} /></label>
    <label className="block font-bold">جایگزین<input className="mt-1 block min-h-[44px] w-full rounded-lg border p-2 font-normal" value={replacement} maxLength={DEMO_REPLACEMENT_MAX} onChange={event => { setReplacement(event.currentTarget.value); setNotice(''); }} /></label>
    <p className="text-xs text-slate-600">{query ? `${fa(matches.length)} ${truncated ? 'مورد نخست؛ بیش از حد نمایش' : 'مورد'}` : 'برای جست‌وجو عبارتی وارد کنید.'}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={!matches.length} onClick={() => navigate(-1)}>مورد قبلی</button><button type="button" className={control} disabled={!matches.length} onClick={() => navigate(1)}>مورد بعدی</button><button type="button" className={control} disabled={!matches.length} onClick={() => replace(false)}>جایگزینی مورد {selectedIndex < 0 ? 'اول' : 'انتخاب‌شده'}</button><button type="button" className={control} disabled={!matches.length || truncated} onClick={() => replace(true)}>جایگزینی همه</button></div>
    {truncated && <p className="text-xs leading-6 text-amber-800">تعداد نتایج از حد نمونه بیشتر است؛ برای جلوگیری از جایگزینی ناقص، عبارت دقیق‌تری وارد کنید.</p>}{notice && <p role="status" className="text-xs leading-6 text-sky-800">{notice}</p>}
  </div></details>;
}
