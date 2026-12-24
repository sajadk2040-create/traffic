import { groupDemoFinanceByCompany } from '../sim/financeReportDemo';
import { summarizeDemoFinance, type DemoContract } from '../sim/contractPortalDemo';

/** Opens a print preview of the selected synthetic rows only. No real report authorization. */
export function openFinanceDemoPrint(rows: DemoContract[], filterLabel: string): boolean {
  const popup = window.open('', '_blank');
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.title = 'گزارش مالی فرضی';
  doc.documentElement.lang = 'fa'; doc.documentElement.dir = 'rtl';
  const meta = doc.createElement('meta'); meta.setAttribute('charset', 'utf-8'); doc.head.appendChild(meta);
  const style = doc.createElement('style');
  style.textContent = '@page{margin:15mm}body{font-family:Tahoma,Arial,sans-serif;color:#172033;line-height:1.8;max-width:1000px;margin:auto;padding:20px;direction:rtl}h1{font-size:20px}h2{font-size:16px;margin-top:24px}p{margin:8px 0}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #9ca3af;padding:6px;text-align:right}thead{display:table-header-group}tr{break-inside:avoid}button{font:inherit;padding:10px 16px;cursor:pointer}.notice{border:1px solid #b45309;background:#fffbeb;padding:8px}@media print{.no-print{display:none}body{padding:0}}';
  doc.head.appendChild(style);
  const addText = (parent: Element, tag: string, text: string, className = '') => {
    const el = doc.createElement(tag); el.textContent = text; if (className) el.className = className; parent.appendChild(el); return el;
  };
  const body = doc.body;
  const button = addText(body, 'button', 'چاپ یا ذخیره به صورت PDF', 'no-print') as HTMLButtonElement;
  button.type = 'button'; button.onclick = () => popup.print();
  addText(body, 'h1', 'گزارش مالی پیمانکاران · نمونه ساختگی');
  addText(body, 'p', `محدوده: نمای مالی فرضی منطقه ۸، نتایج جست‌وجوی فعلی · فیلتر: ${filterLabel}`);
  addText(body, 'p', 'این گزارش فقط شامل داده‌های ساختگی صفحه است، تاریخ تراکنش و اتصال مالی ندارد و برای تصمیم یا پرداخت واقعی معتبر نیست. بررسی‌نشده به معنی صفر یا تسویه نیست.', 'notice');
  const f = (n: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(n);
  const totals = summarizeDemoFinance(rows);
  const money = (cents: number, reviewed: number) => reviewed ? `${f(cents / 100)} میلیون تومان` : 'نامشخص';
  addText(body, 'p', `تعداد قرارداد: ${f(rows.length)} · بررسی‌نشده: ${f(totals.unreviewed)} · بدهی فرضی: ${money(totals.netCents, totals.reviewed)} · پرداخت فرضی: ${money(totals.paidCents, totals.reviewed)} · مانده فرضی: ${money(totals.balanceCents, totals.reviewed)}`);
  const table = doc.createElement('table');
  const head = doc.createElement('thead'); const headRow = doc.createElement('tr');
  for (const title of ['پیمانکار', 'قراردادهای فیلتر', 'بدهی بررسی‌شده فرضی', 'پرداخت فرضی', 'مانده فرضی', 'بررسی‌نشده']) { const th = addText(headRow, 'th', title); th.setAttribute('scope', 'col'); }
  head.appendChild(headRow); table.appendChild(head);
  const tbody = doc.createElement('tbody');
  for (const group of groupDemoFinanceByCompany(rows)) {
    const tr = doc.createElement('tr');
    for (const value of [group.company, f(group.contracts.length), money(group.totals.netCents, group.totals.reviewed), money(group.totals.paidCents, group.totals.reviewed), money(group.totals.balanceCents, group.totals.reviewed), f(group.totals.unreviewed)]) addText(tr, 'td', value);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody); body.appendChild(table);
  addText(body, 'h2', 'جزئیات قراردادها');
  for (const c of rows) {
    const paid = c.finance?.paymentsCents.reduce((sum, p) => sum + p, 0);
    const value = c.finance && paid !== undefined ? `بدهی فرضی: ${f(c.finance.netCents / 100)} · پرداخت فرضی: ${f(paid / 100)} · مانده فرضی: ${f((c.finance.netCents - paid) / 100)} میلیون تومان` : 'بررسی مالی نشده؛ مقادیر نامشخص';
    addText(body, 'p', `${c.company} · ${c.title} · ${c.agency}: ${value}`);
  }
  addText(body, 'p', 'مبالغ فقط از اقلام بررسی‌شده در فیلتر فعلی جمع شده‌اند؛ تصمیم‌گیری و اولویت پرداخت به بررسی انسانی و اطلاعات معتبر نیاز دارد.');
  popup.focus();
  return true;
}
