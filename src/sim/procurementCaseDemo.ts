/** One fictional, fixed workflow; not legal advice or an executing process. */
export type ProcurementStage = { id: string; title: string; unit: string; actor: string; status: 'done' | 'active' | 'future'; assigned: string; completed: string; elapsedHours: number | null; due: string; result: string; document: string };
export const PROCUREMENT_SNAPSHOT = '۱۴۰۴/۰۳/۱۵ · ۱۲:۰۰';
export const PROCUREMENT_STAGES: ProcurementStage[] = [
  { id: 'request', title: 'ثبت نیاز و برآورد', unit: 'واحد متقاضی فرضی', actor: 'کارشناس درخواست فرضی', status: 'done', assigned: '۱۴۰۴/۰۳/۱۰ · ۰۸:۰۰', completed: '۱۴۰۴/۰۳/۱۰ · ۱۲:۰۰', elapsedHours: 4, due: 'در نمونه تعیین نشده', result: 'نیاز و برآورد فرضی برای بررسی ارسال شد.', document: 'شرح نیاز نمونه؛ فایل واقعی وجود ندارد.' },
  { id: 'budget', title: 'بررسی اعتبار', unit: 'مالی فرضی', actor: 'کارشناس مالی فرضی', status: 'done', assigned: '۱۴۰۴/۰۳/۱۰ · ۱۲:۰۰', completed: '۱۴۰۴/۰۳/۱۱ · ۱۲:۰۰', elapsedHours: 24, due: 'در نمونه تعیین نشده', result: 'اعتبار صرفاً در این سناریوی ساختگی بررسی شد.', document: 'یادداشت مالی نمونه؛ تأمین اعتبار واقعی نیست.' },
  { id: 'method', title: 'بررسی روش واگذاری', unit: 'واحد معاملات فرضی', actor: 'مسئول معاملات فرضی', status: 'active', assigned: '۱۴۰۴/۰۳/۱۱ · ۱۲:۰۰', completed: 'هنوز تکمیل نشده', elapsedHours: 96, due: '۱۴۰۴/۰۳/۱۶ · ۱۲:۰۰', result: 'در انتظار بررسی انسانی؛ روش انتخاب نشده است.', document: 'درخواست بررسی فرضی؛ مدرک واقعی وجود ندارد.' },
  { id: 'evaluation', title: 'ارزیابی و انتخاب', unit: 'گروه ارزیابی فرضی', actor: 'هنوز تعیین نشده', status: 'future', assigned: 'هنوز ارجاع نشده', completed: 'هنوز تکمیل نشده', elapsedHours: null, due: 'در نمونه تعیین نشده', result: 'منتظر تصمیم درباره روش و طی مراحل مصوب است.', document: 'در این سناریو پیشنهادی دریافت نشده است.' },
  { id: 'legal', title: 'بررسی حقوقی و قرارداد', unit: 'حقوقی و قراردادهای فرضی', actor: 'هنوز تعیین نشده', status: 'future', assigned: 'هنوز ارجاع نشده', completed: 'هنوز تکمیل نشده', elapsedHours: null, due: 'در نمونه تعیین نشده', result: 'قراردادی منعقد نشده است.', document: 'قرارداد یا تضمین واقعی وجود ندارد.' },
];
export function procurementCounts(stages: ProcurementStage[]) {
  return { done: stages.filter(s => s.status === 'done').length, active: stages.filter(s => s.status === 'active').length, future: stages.filter(s => s.status === 'future').length };
}
