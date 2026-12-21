import { DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';
import React from 'react';
import { DEMO_MARGIN_VALUES, demoPageDimensions, type DemoPageLayout } from '../sim/letterPageLayoutDemo';
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
export const LetterPagePreviewContext = React.createContext(false);
const inputClass = 'mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal';
export function LetterPageSetupDemo({ layout, onChange }: { layout: DemoPageLayout; onChange: (layout: DemoPageLayout) => void }) {
  return <details className="rounded-xl border border-slate-200 bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-bold text-sky-800">تنظیم صفحه نمونه، سربرگ و پانوشت</summary><p className="mb-3 text-xs leading-6 text-slate-600">تنظیمات نمونه در حافظه است. شماره صفحه فقط در خروجی Word و بر اساس صفحه‌بندی همان برنامه محاسبه می‌شود؛ پیش‌نمایش این صفحه شماره واقعی ندارد. چاپ و PDF واقعی هنوز وجود ندارد. اطلاعات حساس وارد نکنید.</p><div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm font-bold">اندازه کاغذ<select className={inputClass} value={layout.size} onChange={event => onChange({ ...layout, size: event.currentTarget.value === 'A5' ? 'A5' : 'A4' })}><option value="A4">A4 · ۲۱۰ × ۲۹۷ میلی‌متر</option><option value="A5">A5 · ۱۴۸ × ۲۱۰ میلی‌متر</option></select></label>
    <label className="text-sm font-bold">جهت کاغذ<select className={inputClass} value={layout.orientation} onChange={event => onChange({ ...layout, orientation: event.currentTarget.value === 'landscape' ? 'landscape' : 'portrait' })}><option value="portrait">عمودی</option><option value="landscape">افقی</option></select></label>
    {([['top', 'بالا'], ['right', 'راست'], ['bottom', 'پایین'], ['left', 'چپ']] as const).map(([key, label]) => <label key={key} className="text-sm font-bold">حاشیه {label}<select className={inputClass} value={layout.margins[key]} onChange={event => onChange({ ...layout, margins: { ...layout.margins, [key]: Number(event.currentTarget.value) } })}>{DEMO_MARGIN_VALUES.map(value => <option key={value} value={value}>{fa(value)} میلی‌متر</option>)}</select></label>)}
    <p className="text-xs leading-6 text-slate-600 sm:col-span-2">متن سربرگ و پانوشت در این فرم قابل تغییر نیست؛ مدیریت متمرکز راهبر هنوز فعال نشده است. مقادیر ثبت‌شده قبلی بدون تغییر حفظ می‌شوند.</p>
    <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-sky-700" checked={layout.showPageNumber} onChange={event => onChange({ ...layout, showPageNumber: event.currentTarget.checked })} />شماره صفحه پویا در پانوشت خروجی Word</label>
  </div></details>;
}
/** One nominal paper origin, shared by both preview styles. Content can overflow it. */
export function LetterNominalPage({ layout, children }: { layout: DemoPageLayout; children: React.ReactNode }) {
  const { width, height } = demoPageDimensions(layout), pct = (mm: number) => `${mm / width * 100}%`;
  return <div className="mx-auto w-full max-w-[650px]"><div className="letter-ruler-page"><div data-page-size={layout.size} data-page-orientation={layout.orientation} className="relative flex w-full flex-col border border-slate-300 bg-white shadow-sm" style={{ aspectRatio: `${width} / ${height}`, paddingTop: pct(layout.margins.top), paddingRight: pct(layout.margins.right), paddingBottom: pct(layout.margins.bottom), paddingLeft: pct(layout.margins.left) }}>
    <LetterPagePreviewContext.Provider value={true}>{children}</LetterPagePreviewContext.Provider>
  </div><div className="letter-ruler-overlay" aria-hidden="true" style={{ aspectRatio: `${width} / ${height}` }} /></div></div>;
}
export function LetterPagePreviewDemo({ layout, children }: { layout: DemoPageLayout; children: React.ReactNode }) {
  return <section className="mt-3" aria-label="پیش‌نمایش شماتیک صفحه نمونه"><p className="mb-2 text-xs leading-6 text-slate-600">نمای شماتیک {layout.size}؛ اندازه روی صفحه دقیق نیست و شکست صفحه، شماره صفحه، چاپ یا PDF واقعی تولید نمی‌کند. تصویر شناور نسبت به این برگه نمایش داده می‌شود؛ جای آن در Word به صفحه‌بندی بستگی دارد.</p><LetterNominalPage layout={layout}>
    {layout.header && <header className="mb-3 whitespace-pre-wrap break-words border-b border-slate-200 pb-2 text-sm text-slate-600">{layout.header}</header>}
    <div className="min-w-0 flex-1" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.bodyPt}pt` }}>{children}</div>
    {(layout.footer || layout.showPageNumber) && <footer className="mt-3 whitespace-pre-wrap break-words border-t border-slate-200 pt-2 text-sm text-slate-600">{layout.footer && <div>{layout.footer}</div>}{layout.showPageNumber && <div className="mt-1 text-xs">شماره صفحه در Word پس از صفحه‌بندی محاسبه می‌شود.</div>}</footer>}
  </LetterNominalPage></section>;
}

export function LetterPagePreviewToggleDemo({ layout, children }: { layout: DemoPageLayout; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3" onToggle={event => setOpen(event.currentTarget.open)}><summary className="min-h-[44px] cursor-pointer font-bold text-sky-800">پیش‌نمایش شماتیک تغییرات ثبت‌نشده</summary>{open && <LetterPagePreviewDemo layout={layout}>{children}</LetterPagePreviewDemo>}</details>;
}
