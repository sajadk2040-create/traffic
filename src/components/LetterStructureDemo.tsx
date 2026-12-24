import { LetterSenderPreview } from './LetterSenderPreview';
import { DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';
import { LetterCopyPreview } from './LetterCopyPreview';
import React from 'react';
import type { DemoRecipient } from '../sim/letterRecipientsDemo';
import type { DemoLetterStructure } from '../sim/letterStructureDemo';
import type { DemoPageLayout } from '../sim/letterPageLayoutDemo';
import { LetterNominalPage } from './LetterPageLayoutDemo';

type Props = { value: DemoLetterStructure; onChange: (value: DemoLetterStructure) => void };
export function LetterStructureFields({ value, onChange }: Props) {
  const fields = [
    ['signerName', 'نام امضاکننده نمایشی'], ['signerRole', 'سمت امضاکننده نمایشی'],
  ] as const;
  return <details className="rounded-xl border border-sky-200 bg-sky-50 p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-sky-900">قالب ساختاریافته فرضی نامه</summary>
    <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold"><input type="checkbox" checked={value.enabled} onChange={event => onChange({ ...value, enabled: event.currentTarget.checked })} />نمایش قالب فرضی در پیش‌نمایش</label>
    <p className="text-xs leading-6 text-slate-700">اجزای مشترک سازمانی مانند نام و شعار از این فرم قابل تغییر نیستند؛ مدیریت متمرکز راهبر هنوز در نمونه پیاده نشده است. این نما محلی است و به خروجی Word یا TXT منتقل نمی‌شود؛ امضا و نشان واقعی نیستند.</p>
    {value.enabled && <div className="mt-2 grid gap-2 sm:grid-cols-2">{fields.map(([key, label]) => <label key={key} className="text-sm font-bold">{label}<input className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal" maxLength={120} value={value[key]} onChange={event => onChange({ ...value, [key]: event.currentTarget.value })} /></label>)}</div>}
  </details>;
}
export function LetterStructurePreview({ layout, sender, value, cc, registrationNumber, registrationDate, children }: { layout: DemoPageLayout; sender: string; value: DemoLetterStructure; recipient: string; recipients?: DemoRecipient[]; cc: string; registrationNumber: string | null; registrationDate: string | null; children: React.ReactNode }) {
  return <section aria-label="پیش‌نمایش ساختاریافته فرضی نامه" className="mt-3">
    <p className="mb-3 text-xs leading-6 text-amber-800">نمای شماتیک است، صفحه‌بندی واقعی و امضای واقعی ندارد و برخی اجزای قالب به خروجی Word یا TXT منتقل نمی‌شوند. تصویر شناور روی برگه شماتیک نشان داده می‌شود و ممکن است با Word متفاوت باشد.</p>
    <LetterNominalPage layout={layout}><div className="grid grid-cols-1 gap-2 border-b pb-3 sm:grid-cols-3"><div className="text-center sm:col-start-2"><p className="text-sm font-bold">{value.organization || 'نشان / نام سازمان فرضی'}</p><p className="mt-1 text-xs">{value.motto || 'محل شعار فرضی'}</p></div><div className="text-left text-xs leading-6 sm:col-start-1 sm:row-start-1"><p>شماره: {registrationNumber || 'ثبت نهایی نشده'}</p><p>تاریخ: {registrationDate || 'ثبت نهایی نشده'}</p></div></div>
    <div className="mt-3 min-w-0" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.bodyPt}pt` }}>{children}</div>
    <LetterSenderPreview value={sender} />
    <div className="mt-6 text-left text-sm leading-7"><p>{value.signerName || 'امضاکننده نمایشی تعیین نشده'}</p>{value.signerRole && <p>{value.signerRole}</p>}<p className="text-xs text-slate-500">بدون تصویر یا امضای واقعی</p></div>
    <LetterCopyPreview value={cc} />
    </LetterNominalPage>
  </section>;
}
