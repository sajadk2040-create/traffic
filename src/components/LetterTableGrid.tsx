import React, { useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';

/** An 8 × 8 picker, with a single tab stop and RTL-aware arrow navigation. */
export function LetterTableGrid({ editor }: { editor: Editor }) {
  const [size, setSize] = useState({ rows: 1, cols: 1 });
  const grid = useRef<HTMLDivElement>(null);
  const select = (rows: number, cols: number) => {
    if (editor.isActive('table')) return;
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    const details = grid.current?.closest('details');
    if (details) details.open = false;
  };
  const key = (event: React.KeyboardEvent) => {
    const { rows, cols } = size;
    let next = size;
    if (event.key === 'ArrowLeft') next = { rows, cols: Math.min(8, cols + 1) };
    else if (event.key === 'ArrowRight') next = { rows, cols: Math.max(1, cols - 1) };
    else if (event.key === 'ArrowDown') next = { rows: Math.min(8, rows + 1), cols };
    else if (event.key === 'ArrowUp') next = { rows: Math.max(1, rows - 1), cols };
    else return;
    event.preventDefault(); setSize(next);
    grid.current?.querySelector<HTMLButtonElement>(`[data-size="${next.rows}-${next.cols}"]`)?.focus();
  };
  return <div className="letter-table-grid-picker" aria-label="انتخاب اندازه جدول">
    <span className="text-xs font-bold text-slate-700">انتخاب اندازه جدول (حداکثر ۸×۸)</span>
    <div ref={grid} role="grid" aria-label="ابعاد جدول؛ با کلیدهای جهت انتخاب کنید" aria-disabled={editor.isActive('table')} onKeyDown={key} dir="rtl" className="letter-table-grid">
      {Array.from({ length: 8 }, (_, r) => <div role="row" key={r} className="letter-table-grid-row">
        {Array.from({ length: 8 }, (_, c) => <button key={c} type="button" role="gridcell" data-size={`${r + 1}-${c + 1}`} aria-label={`${r + 1} ردیف و ${c + 1} ستون`} aria-selected={r + 1 === size.rows && c + 1 === size.cols} disabled={editor.isActive('table')} tabIndex={r + 1 === size.rows && c + 1 === size.cols ? 0 : -1} className={r < size.rows && c < size.cols ? 'is-highlighted' : ''} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setSize({ rows: r + 1, cols: c + 1 })} onFocus={() => setSize({ rows: r + 1, cols: c + 1 })} onClick={() => select(r + 1, c + 1)} />)}
      </div>)}
    </div>
    <output aria-live="polite" className="text-xs text-slate-700">{new Intl.NumberFormat('fa-IR').format(size.rows)} ردیف × {new Intl.NumberFormat('fa-IR').format(size.cols)} ستون</output>
  </div>;
}
