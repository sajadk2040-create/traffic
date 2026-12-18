import React from 'react';
import { ARTICLE_ASSIGNMENTS, ARTICLE_SNAPSHOT, summarizeArticleWork } from '../sim/articleOversightDemo';

const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const events = [
  { date: '۱۴۰۴/۰۲/۱۰', actor: 'متقاضی نمونه', action: 'ثبت مقاله فرضی و ارجاع به واحد پژوهش' },
  { date: '۱۴۰۴/۰۲/۱۲', actor: 'مسئول پژوهش نمونه', action: 'ارجاع برای بررسی به کارشناس نمونه؛ مهلت فرضی پاسخ ۱۴۰۴/۰۲/۱۸' },
  { date: '۱۴۰۴/۰۲/۱۷', actor: 'کارشناس نمونه', action: 'شروع بررسی؛ توضیح ثبت‌شده فرضی: چند ارجاع هم‌زمان در دست بررسی است.' },
  { date: '۱۴۰۴/۰۲/۲۰', actor: 'سامانه نمونه', action: 'مهلت فرضی سپری شده است؛ یادآوری برای نمایش در این نمونه. هیچ اعلانی واقعاً ارسال نشده است.' },
];
export function ArticleOversightDemo() {
  const work = summarizeArticleWork(ARTICLE_ASSIGNMENTS);
  return <section dir="rtl" className="space-y-3 rounded-xl border-2 border-violet-400 bg-violet-50 p-3" aria-label="نمونه نظارت بر بررسی مقاله">
    <h3 className="text-base font-extrabold">نمونه نظارت بر بررسی مقاله و حجم کار</h3>
    <p className="rounded-lg border border-amber-400 bg-amber-50 p-2 font-bold">همه اشخاص، پرونده‌ها، تاریخ‌ها و توضیحات ساختگی‌اند و به شخص واقعی مربوط نیستند. این نمایش مستقل از پرونده تعاملی بالاست؛ ارجاع، یادآوری و نظارت واقعی انجام نمی‌دهد.</p>
    <p>تصویر ثابت فرضی در تاریخ {ARTICLE_SNAPSHOT} · مرحله جاری: بررسی کارشناس نمونه · مهلت پاسخ: ۱۴۰۴/۰۲/۱۸ · وضعیت: دو روز تقویمی پس از مهلت فرضی، پاسخ نهایی ثبت نشده است.</p>
    <h4 className="font-extrabold">خط زمانی پرونده نمونه الف</h4>
    <ol className="space-y-2">{events.map(e => <li key={e.date} className="rounded-lg border bg-white p-2"><time>{e.date}</time> · <strong>{e.actor}</strong><p>{e.action}</p></li>)}</ol>
    <h4 className="font-extrabold">تصویر بار کاری کارشناس نمونه</h4>
    <p>ارجاعات ساختگی همین مجموعه، نه همه کارها یا ظرفیت واقعی فرد؛ اولویت و مرخصی در این نمونه معلوم نیست.</p>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{[['در انتظار', work.pending], ['از مهلت گذشته و در انتظار', work.late], ['پایان‌یافته در مجموعه نمونه', work.done]].map(([label, value]) => <div key={label} className="rounded-lg border bg-white p-3"><span>{label}</span><strong className="block text-lg">{fa(value as number)}</strong></div>)}</div>
    <details className="rounded-lg border bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-bold">مشاهده ارجاعات ساختگی نمونه</summary><ul className="space-y-2">{ARTICLE_ASSIGNMENTS.map(a => <li key={a.id} className="rounded border p-2">{a.title} · مهلت {a.due} · {a.status === 'done' ? 'پایان‌یافته' : a.late ? 'در انتظار، پس از مهلت' : 'در انتظار، در مهلت'}</li>)}</ul></details>
    <p className="rounded-lg border border-violet-200 bg-white p-2">توضیح ثبت‌شده و تعداد ارجاعات به‌تنهایی اثبات علت تأخیر یا تخلف نیست. در سامانه واقعی، مدیر مجاز باید اولویت، مرخصی، مدت توقف و توضیح طرفین را بررسی کند؛ تغییر مهلت یا ارجاع مجدد نیز نیازمند اختیار و ثبت دلیل است.</p>
    <p className="text-xs">نمای نمونه بدون ورود و کنترل مجوز واقعی است. در سامانه عملیاتی نمایش محتوا و مدارک محرمانه منوط به مجوز مستقل و ثبت دسترسی خواهد بود.</p>
  </section>;
}
