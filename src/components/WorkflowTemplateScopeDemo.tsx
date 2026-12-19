import React, { useState } from 'react';
import { fictionalRegions, previewTemplateScope, type TemplateDemoCreator, type TemplateDemoScope } from '../sim/workflowTemplateScopeDemo';
const field = 'mt-1 min-h-[44px] w-full rounded-lg border border-slate-400 bg-white p-2';
export function WorkflowTemplateScopeDemo() {
  const [creator, setCreator] = useState<TemplateDemoCreator>('region8');
  const [scope, setScope] = useState<TemplateDemoScope>('owner');
  const [selected, setSelected] = useState<string[]>(['region8']);
  const preview = previewTemplateScope({ creator, scope, selected });
  return <details dir="rtl" className="rounded-xl border-2 border-indigo-400 bg-white p-3"><summary className="min-h-[44px] cursor-pointer text-base font-extrabold">نمونه فرضی الگو و دامنه اشتراک‌گذاری</summary><div className="space-y-3">
    <p className="rounded-lg border border-amber-400 bg-amber-50 p-2 font-bold">فقط پیش‌نمایش محلی و مستقل از بوم است. کاربر و مناطق ساختگی‌اند؛ عضویت بررسی، الگویی ذخیره یا منتشر و دسترسی واقعی ایجاد نمی‌شود.</p>
    <label className="block">مسیر طراحی فرضی<select className={field} value={creator} onChange={e => { const next = e.target.value as TemplateDemoCreator; setCreator(next); if (next === 'central' && scope === 'owner') setScope('selected'); }}><option value="region8">ایجاد از منطقه ۸ فرضی</option><option value="central">تعریف توسط مدیریت فرایندها</option></select></label>
    <label className="block">دامنه پیشنهادی الگو<select className={field} value={scope} onChange={e => setScope(e.target.value as TemplateDemoScope)}>{creator === 'region8' && <option value="owner">فقط منطقه ایجادکننده</option>}<option value="selected">مناطق فرضی انتخاب‌شده</option><option value="all">همه مناطق فرضی نمونه</option></select></label>
    {scope === 'selected' && <fieldset className="space-y-1 rounded-lg border p-2"><legend className="font-bold">مناطق فرضی</legend>{fictionalRegions.map(r => <label key={r.id} className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={selected.includes(r.id)} onChange={e => { const checked = e.currentTarget.checked; setSelected(previous => checked ? [...previous, r.id] : previous.filter(id => id !== r.id)); }} />{r.name}</label>)}</fieldset>}
    <div role="status" className="rounded-lg border bg-indigo-50 p-3">{preview.error ? <p>{preview.error}</p> : <><strong>پیش‌نمایش دامنه پیشنهادی:</strong><ul className="list-disc pr-5">{preview.targets.map(id => <li key={id}>{fictionalRegions.find(r => r.id === id)?.name}: نقش «مسئول واحد» باید به سمت مجاز همان منطقه نگاشت شود.</li>)}</ul></>}</div>
    <p>این انتخاب تأیید یا انتشار نیست. در سامانه واقعی، عضویت طراح منطقه و مجوز اشتراک‌گذاری باید در سرور بررسی شود؛ هر نسخه و تغییر مناطق نیازمند بررسی و تأییدهای لازم است. نسخه پرونده‌های جاری خودکار عوض نمی‌شود.</p>
  </div></details>;
}
