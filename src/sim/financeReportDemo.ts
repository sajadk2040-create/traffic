import { summarizeDemoFinance, type DemoContract } from './contractPortalDemo';
/** Synthetic local reports only; caller supplies already-visible demo rows. Not authorization. */
export type DemoReportFilter = 'all' | 'unreviewed' | 'balance' | 'settled';
export function filterDemoReport(contracts: DemoContract[], filter: DemoReportFilter): DemoContract[] {
  return contracts.filter(c => {
    if (filter === 'all') return true;
    if (filter === 'unreviewed') return !c.finance;
    if (!c.finance) return false;
    const balance = c.finance.netCents - c.finance.paymentsCents.reduce((a, b) => a + b, 0);
    return filter === 'balance' ? balance > 0 : filter === 'settled' && balance === 0;
  });
}
function textCell(value: string): string {
  const safe = /^[\s]*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
/** Amounts are millions of toman; unknown financial values are blank, never zero. */
export function exportDemoReportCsv(contracts: DemoContract[]): string {
  const header = ['نمونه ساختگی؛ فاقد اعتبار مالی', 'شناسه', 'قرارداد', 'واحد', 'پیمانکار', 'وضعیت مالی', 'مبلغ درخواست (میلیون تومان)', 'خالص فرضی (میلیون تومان)', 'پرداخت فرضی (میلیون تومان)', 'مانده فرضی (میلیون تومان)'];
  const rows = contracts.map(c => {
    const paid = c.finance?.paymentsCents.reduce((a, b) => a + b, 0);
    return ['ساختگی', c.id, c.title, c.agency, c.company, c.finance ? 'بررسی‌شده فرضی' : 'بررسی‌نشده', String(c.invoiceAmount), c.finance ? String(c.finance.netCents / 100) : '', paid === undefined ? '' : String(paid / 100), c.finance && paid !== undefined ? String((c.finance.netCents - paid) / 100) : ''];
  });
  return '\uFEFF' + [header, ...rows].map(row => row.map(textCell).join(',')).join('\r\n');
}

/** Group only the rows supplied by the caller; synthetic IDs are stable in this demo. */
export function groupDemoFinanceByCompany(contracts: DemoContract[]) {
  const groups = new Map<string, { companyId: string; company: string; contracts: DemoContract[] }>();
  for (const c of contracts) {
    const existing = groups.get(c.companyId);
    if (existing) existing.contracts.push(c);
    else groups.set(c.companyId, { companyId: c.companyId, company: c.company, contracts: [c] });
  }
  return Array.from(groups.values()).map(group => ({ ...group, totals: summarizeDemoFinance(group.contracts) }));
}
