import React, { useRef, useState } from 'react';
import { useDemoPinDrag } from './useDemoPinDrag';
import { moveDemoRecipientKeys, type DemoRecipient } from '../sim/letterRecipientsDemo';

export function LetterRecipientsDemo({ recipients, setRecipients, fallbackSalutation }: { recipients: DemoRecipient[]; setRecipients: React.Dispatch<React.SetStateAction<DemoRecipient[]>>; fallbackSalutation: string }) {
  const [name, setName] = useState(''); const [role, setRole] = useState(''); const [notice, setNotice] = useState('');
  const counter = useRef(0);
  const keys = recipients.map(item => item.key);
  const setOrder: React.Dispatch<React.SetStateAction<string[]>> = update => setRecipients(previous => {
    const old = previous.map(item => item.key), next = typeof update === 'function' ? update(old) : update;
    if (next.length !== old.length || new Set(next).size !== old.length || next.some(key => !old.includes(key))) return previous;
    const map = new Map(previous.map(item => [item.key, item])); return next.map(key => map.get(key)!);
  });
  const drag = useDemoPinDrag(keys, setOrder, setNotice, 'گیرندگان');
  const displayed = (drag.preview ?? keys).map(key => recipients.find(item => item.key === key)).filter((item): item is DemoRecipient => !!item);
  const action = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
  const add = () => {
    const cleanName = name.trim(), cleanRole = role.trim();
    if (!cleanName) { setNotice('نام گیرنده بیرونی را وارد کنید.'); return; }
    if (recipients.length >= 100) { setNotice('حداکثر ۱۰۰ گیرنده در نمونه مجاز است.'); return; }
    if (recipients.some(item => item.kind === 'external' && item.name === cleanName && item.role === cleanRole)) { setNotice('این گیرنده بیرونی با همین نام و سمت قبلاً افزوده شده است؛ هویت واقعی بررسی نمی‌شود.'); return; }
    let key: string; do { key = `external:${Date.now()}:${counter.current++}`; } while (keys.includes(key));
    setRecipients(old => [...old, { key, kind: 'external', name: cleanName, role: cleanRole }]); setName(''); setRole(''); setNotice('گیرنده بیرونی دستی اضافه شد؛ هویت و ارسال واقعی بررسی نمی‌شوند.');
  };
  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-3" aria-label="گیرندگان اصلی نمونه"><h6 className="font-bold text-slate-800">گیرندگان اصلی فرضی</h6><p className="text-xs leading-6 text-slate-600">افراد داخلی را از جست‌وجوی همین بخش اضافه کنید. عنوان خطاب پیشنهادی بر پایه اطلاعات فرضی است و می‌توانید آن را تغییر دهید. گیرندگان دستی هویت تأییدشده ندارند و نام مشابه ممکن است شناسایی نشود. ترتیب فقط با رهاکردن ثبت می‌شود.</p>
    <ul ref={drag.listRef} className="mt-2 space-y-1">{displayed.map((item, index) => <li key={item.key} data-demo-pin={item.key} className={`flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white p-1 ${drag.dragging === item.key ? 'opacity-0' : ''}`}>
      <button type="button" className={`${action} cursor-grab`} aria-label={`جابه‌جایی گیرنده ${item.name} با کشیدن یا کلیدهای بالا و پایین`} title="با ماوس بکشید؛ در لمس ابتدا نگه دارید؛ با صفحه‌کلید بالا یا پایین را بزنید" onKeyDown={event => { if (drag.dragging || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return; event.preventDefault(); const target = keys[index + (event.key === 'ArrowUp' ? -1 : 1)]; if (target) { setOrder(old => moveDemoRecipientKeys(old, item.key, target)); setNotice('ترتیب گیرندگان تغییر کرد.'); } }} onMouseDown={event => { if (event.button === 0) drag.start(item.key, event.currentTarget, 'mouse', event.clientX, event.clientY); }} onTouchStart={event => { if (event.touches.length === 1) { const touch = event.touches[0]; drag.start(item.key, event.currentTarget, 'touch', touch.clientX, touch.clientY, touch.identifier); } else drag.cancel(); }} onContextMenu={event => { if (drag.dragging) event.preventDefault(); }}>↕</button>
      <div className="min-w-0 flex-1"><p className="break-words text-sm font-bold">{item.name}</p><p className="break-words text-xs text-slate-600">{item.role}{item.kind !== 'directory' ? ' · دستی / تأییدنشده' : ' · فهرست ساختگی'}</p><label className="block text-xs text-slate-700">عنوان خطاب<input aria-label={`عنوان خطاب ${item.name}`} className="mt-1 block min-h-[44px] w-full rounded border border-slate-300 px-2 text-sm" maxLength={60} value={item.salutation ?? fallbackSalutation} onChange={event => { const value = event.currentTarget.value; setRecipients(old => old.map(entry => entry.key === item.key ? { ...entry, salutation: value } : entry)); }} /></label></div><button type="button" className={action} disabled={!!drag.dragging} aria-label={`حذف گیرنده ${item.name}`} onClick={() => setRecipients(old => old.filter(entry => entry.key !== item.key))}>حذف</button>
    </li>)}</ul>
    {!recipients.length && <p className="mt-2 text-xs text-amber-800">حداقل یک گیرنده انتخاب کنید.</p>}
    <details className="mt-2 rounded-lg border bg-white p-2"><summary className="min-h-[44px] cursor-pointer text-sm font-bold">افزودن گیرنده بیرونی دستی</summary><div className="grid gap-2 sm:grid-cols-2"><label className="text-sm font-bold">نام شخص یا سازمان<input className="mt-1 block min-h-[44px] w-full rounded border p-2 font-normal" value={name} maxLength={120} onChange={event => setName(event.currentTarget.value)} /></label><label className="text-sm font-bold">سمت یا سازمان (اختیاری)<input className="mt-1 block min-h-[44px] w-full rounded border p-2 font-normal" value={role} maxLength={120} onChange={event => setRole(event.currentTarget.value)} /></label></div><button type="button" className={`${action} mt-2`} onClick={add}>افزودن گیرنده دستی</button></details>
    {notice && <p role="status" className="mt-2 text-xs text-teal-900">{notice}</p>}
  </section>;
}
