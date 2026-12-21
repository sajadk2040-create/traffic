import React, { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import { CellSelection, cellAround, isInTable } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { getDemoCellAttribute, selectDemoTableRange, setDemoCellAttribute } from './letterEditorSchema';
import { LetterCellBorderControls } from './LetterCellBorderControls';
import { canMoveDemoTable, moveDemoTable } from './letterTableMove';

export type TableMenuPosition = { x: number; y: number };
/** Keep a multi-cell selection when right-clicking it; otherwise target the clicked cell. */
export function prepareDemoTableContext(view: EditorView, target: EventTarget | null): boolean {
  const element = target instanceof Element ? target.closest('td,th') : null;
  if (!element || !view.dom.contains(element)) return false;
  try {
    const pos = view.posAtDOM(element, 0), $cell = cellAround(view.state.doc.resolve(pos));
    if (!$cell) return false;
    const selection = view.state.selection;
    let selected = false;
    if (selection instanceof CellSelection) selection.forEachCell((_node, cellPos) => { if (cellPos === $cell.pos) selected = true; });
    else selected = isInTable(view.state) && selection.$from.pos >= $cell.pos && selection.$from.pos < $cell.pos + ($cell.nodeAfter?.nodeSize ?? 0);
    if (!selected) view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, $cell.pos)));
    return true;
  } catch { return false; }
}

const buttonClass = 'min-h-[40px] rounded px-2 text-right text-sm text-slate-700 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-40';
export function EditorTableContextMenu({ editor, position, close }: { editor: Editor; position: TableMenuPosition; close: (focusEditor?: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const pointer = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) close(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } };
    const dismiss = () => close();
    const dismissOnScroll = (event: Event) => { if (!(event.target instanceof Node) || !ref.current?.contains(event.target)) close(); };
    document.addEventListener('mousedown', pointer); document.addEventListener('keydown', key, true);
    window.addEventListener('resize', dismiss); window.addEventListener('scroll', dismissOnScroll, true);
    return () => { document.removeEventListener('mousedown', pointer); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', dismiss); window.removeEventListener('scroll', dismissOnScroll, true); };
  }, [close]);
  const action = (fn: () => void) => { fn(); close(true); };
  const x = Math.max(8, Math.min(position.x, window.innerWidth - 288));
  const y = Math.max(8, Math.min(position.y, window.innerHeight - 390));
  const chooseRange = (kind: 'row' | 'column' | 'table') => editor.chain().focus().command(({ state, tr }) => selectDemoTableRange(state, tr, kind)).run();
  return <div ref={ref} role="dialog" aria-label="تنظیمات جدول" dir="rtl" className="fixed z-[70] w-[min(280px,calc(100vw-16px))] max-h-[min(380px,calc(100dvh-16px))] overflow-auto rounded-xl border border-slate-200 bg-white p-2 text-right shadow-xl" style={{ left: x, top: y }} onContextMenu={event => event.preventDefault()}>
    <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-1"><strong className="text-sm text-slate-800">تنظیمات جدول</strong><button type="button" className={buttonClass} aria-label="بستن تنظیمات جدول" onClick={() => close(true)}>×</button></div>
    <div className="grid grid-cols-2 gap-1 py-1">
      <button type="button" className={buttonClass} onClick={() => action(() => { chooseRange('row'); })}>انتخاب ردیف</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { chooseRange('column'); })}>انتخاب ستون</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { chooseRange('table'); })}>انتخاب جدول</button>
      <button type="button" className={buttonClass} disabled={!canMoveDemoTable(editor.state, -1)} onClick={() => action(() => { moveDemoTable(editor.view, -1); })}>جدول بالاتر</button>
      <button type="button" className={buttonClass} disabled={!canMoveDemoTable(editor.state, 1)} onClick={() => action(() => { moveDemoTable(editor.view, 1); })}>جدول پایین‌تر</button>
      <button type="button" className={buttonClass} disabled={!editor.can().mergeCells()} onClick={() => action(() => { editor.chain().focus().mergeCells().run(); })}>ادغام خانه‌ها</button>
      <button type="button" className={buttonClass} disabled={!editor.can().splitCell()} onClick={() => action(() => { editor.chain().focus().splitCell().run(); })}>تقسیم خانه</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { editor.chain().focus().addRowAfter().run(); })}>افزودن ردیف</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { editor.chain().focus().addColumnAfter().run(); })}>افزودن ستون</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { editor.chain().focus().deleteRow().run(); })}>حذف ردیف</button>
      <button type="button" className={buttonClass} onClick={() => action(() => { editor.chain().focus().deleteColumn().run(); })}>حذف ستون</button>
    </div>
    <div className="grid gap-1 border-t border-slate-100 pt-2">
      <label className="flex min-h-[40px] items-center justify-between gap-2 text-sm text-slate-700">رنگ خانه<select aria-label="رنگ خانه در تنظیمات جدول" className="min-h-[36px] rounded border border-slate-200 bg-white px-2" value={getDemoCellAttribute(editor.state, 'demoCellBackground')} onChange={event => { const value = event.currentTarget.value || null; action(() => { editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellBackground', value)).run(); }); }}><option value="mixed" disabled>متفاوت</option><option value="">پیش‌فرض</option><option value="white">سفید</option><option value="sky">آبی روشن</option><option value="teal">سبزآبی</option><option value="amber">کرم</option></select></label>
      <label className="flex min-h-[40px] items-center justify-between gap-2 text-sm text-slate-700">حاشیه خانه<select aria-label="حاشیه خانه در تنظیمات جدول" className="min-h-[36px] rounded border border-slate-200 bg-white px-2" value={getDemoCellAttribute(editor.state, 'demoCellBorder')} onChange={event => { const value = event.currentTarget.value || null; action(() => { editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellBorder', value)).run(); }); }}><option value="mixed" disabled>متفاوت</option><option value="">پیش‌فرض</option><option value="thin">نازک</option><option value="medium">متوسط</option><option value="thick">ضخیم</option></select></label>
      <LetterCellBorderControls editor={editor} context afterChange={() => close(true)} />
      <label className="flex min-h-[40px] items-center justify-between gap-2 text-sm text-slate-700">تراز عمودی<select aria-label="تراز خانه در تنظیمات جدول" className="min-h-[36px] rounded border border-slate-200 bg-white px-2" value={getDemoCellAttribute(editor.state, 'demoCellVerticalAlign')} onChange={event => { const value = event.currentTarget.value || null; action(() => { editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellVerticalAlign', value)).run(); }); }}><option value="mixed" disabled>متفاوت</option><option value="">پیش‌فرض</option><option value="top">بالا</option><option value="middle">وسط</option><option value="bottom">پایین</option></select></label>
    </div>
  </div>;
}
