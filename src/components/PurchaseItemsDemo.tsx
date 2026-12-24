import React, { useId, useReducer, useRef, useState } from 'react';
import { createInlineItems, reduceInlineItems, validateInlineItems, type SamplePurchaseItem } from '../sim/purchaseDeliveryDemo';

const button = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 font-bold disabled:opacity-40 motion-safe:transition-colors hover:bg-teal-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700';
const field = 'min-h-[44px] w-full rounded border border-slate-400 bg-white p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700';
const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const columns = [
  { key: 'name', label: 'نام قلم', max: 70, width: 'min-w-[12rem]' },
  { key: 'quantity', label: 'تعداد', max: 4, width: 'min-w-[6rem]' },
  { key: 'unit', label: 'واحد شمارش', max: 30, width: 'min-w-[8rem]' },
  { key: 'note', label: 'توضیح', max: 100, width: 'min-w-[12rem]' },
] as const;
export function PurchaseItemsDemo() {
  const [state, dispatch] = useReducer(reduceInlineItems, undefined, createInlineItems);
  const [showErrors, setShowErrors] = useState(false);
  const [notice, setNotice] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const idPrefix = useId();
  const errorId = (id: number) => `${idPrefix}-item-error-${id}`;
  const validation = validateInlineItems(state.items);
  const edit = (id: number, key: keyof Omit<SamplePurchaseItem, 'id'>, value: string) => { dispatch({ type: 'edit', id, field: key, value }); setNotice(''); };
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setShowErrors(true);
    if (validation.empty) { setNotice('حداقل یک قلم کامل وارد کنید.'); return; }
    const firstError = state.items.find(item => validation.errors[item.id]);
    if (firstError) { setNotice('ردیف‌های ناقص یا نامعتبر را اصلاح کنید.'); requestAnimationFrame(() => document.getElementById(errorId(firstError.id))?.focus()); return; }
    dispatch({ type: 'submit' }); setShowErrors(false); setNotice(`${fa(validation.items.length)} قلم فرضی در جدول تأیید شد؛ درخواست واقعی ثبت نشده است.`);
  };
  return <details className="rounded-lg border p-2"><summary className="min-h-[44px] cursor-pointer font-bold">جدول اقلام فرضی</summary>
    <p>اقلام را مستقیماً در ردیف‌ها بنویسید؛ ردیف کاملاً خالی هنگام تأیید کنار گذاشته می‌شود. این نمونه فقط در حافظه است و درخواستی ثبت نمی‌کند.</p>
    <form onSubmit={submit} noValidate>
      <div className="mt-2 overflow-x-auto rounded border" tabIndex={0} role="region" aria-label="جدول اقلام؛ برای دیدن همه ستون‌ها پیمایش کنید"><table className="w-full text-right"><caption className="sr-only">ورود مستقیم اقلام فرضی</caption><thead className="bg-slate-100"><tr><th scope="col" className="p-2">ردیف</th>{columns.map(column => <th scope="col" className="p-2" key={column.key}>{column.label}</th>)}<th scope="col" className="p-2">عملیات</th></tr></thead><tbody>{state.items.map((item, index) => {
        const error = showErrors ? validation.errors[item.id] : undefined;
        return <React.Fragment key={item.id}><tr className="border-t align-top"><th scope="row" className="p-2">{fa(index + 1)}</th>{columns.map(column => <td className={`p-1 ${column.width}`} key={column.key}><input className={field} value={item[column.key]} maxLength={column.max} inputMode={column.key === 'quantity' ? 'numeric' : undefined} aria-label={`${column.label}، ردیف ${fa(index + 1)}`} aria-describedby={error ? errorId(item.id) : undefined} aria-invalid={error ? true : undefined} onChange={event => edit(item.id, column.key, event.currentTarget.value)} /></td>)}<td className="p-1"><button type="button" className={button} aria-label={`حذف ردیف ${fa(index + 1)}`} onClick={() => { dispatch({ type: 'delete', id: item.id }); setNotice(`ردیف ${fa(index + 1)} حذف شد؛ امکان بازگردانی حذف وجود دارد.`); requestAnimationFrame(() => addButton.current?.focus()); }}>حذف</button></td></tr>{error && <tr><td colSpan={6} className="px-2 pb-2 text-sm font-bold text-red-800"><span id={errorId(item.id)} tabIndex={-1}>ردیف {fa(index + 1)}: {error}</span></td></tr>}</React.Fragment>;
      })}</tbody></table></div>
      <div className="mt-2 flex flex-wrap gap-2"><button ref={addButton} type="button" className={button} onClick={() => { dispatch({ type: 'add' }); setNotice('یک ردیف خالی اضافه شد.'); }}>افزودن ردیف</button><button type="button" className={button} disabled={!state.deleted.length} onClick={() => { dispatch({ type: 'undoDelete' }); setNotice('آخرین ردیف حذف‌شده بازگردانده شد.'); }}>بازگردانی حذف</button><button type="submit" className={`${button} border-teal-700 bg-teal-50`}>تأیید همه اقلام فرضی</button></div>
      <p role="status" aria-live="polite" className="mt-2">{notice}</p>
    </form>
  </details>;
}
