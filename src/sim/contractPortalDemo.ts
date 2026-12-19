/** Synthetic examples only. Role switching is not authentication or server authorization. */
export type DemoViewer = 'contracts8' | 'supervisor' | 'contractor' | 'finance8' | 'management';
export type InvoiceStatus = 'submitted' | 'returned' | 'resubmitted' | 'technical_reviewed' | 'finance_pending' | 'finance_reviewed';
export interface InvoiceVersion { version: number; amount: number; description: string }
export interface DemoFinance { deductionCents: number; reason: string; netCents: number; paymentsCents: number[] }
export interface DemoContract {
  id: string; title: string; agency: string; region8: boolean; company: string; companyId: string; assigned: boolean;
  phase: string; progressReported: number; progressApproved: number; invoiceAmount: number; invoiceStatus: InvoiceStatus; versions: InvoiceVersion[]; finance?: DemoFinance;
}
export const DEMO_CONTRACTS: DemoContract[] = [
  { id: 'c1', title: 'تعمیر معبر نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت الف فرضی', companyId: 'a', assigned: true, phase: 'اجرا', progressReported: 45, progressApproved: 40, invoiceAmount: 120, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 120, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c2', title: 'بهسازی فضای سبز نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت ب فرضی', companyId: 'b', assigned: false, phase: 'اجرا', progressReported: 25, progressApproved: 20, invoiceAmount: 70, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 70, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c3', title: 'اصلاح تقاطع نمونه', agency: 'معاونت حمل‌ونقل فرضی', region8: false, company: 'شرکت الف فرضی', companyId: 'a', assigned: false, phase: 'اجرا', progressReported: 60, progressApproved: 55, invoiceAmount: 90, invoiceStatus: 'finance_reviewed', finance: { deductionCents: 1000, reason: 'کسور فرضی', netCents: 8000, paymentsCents: [2000] }, versions: [{ version: 1, amount: 90, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c4', title: 'نگهداری خدمات شهری نمونه', agency: 'معاونت خدمات شهری فرضی', region8: false, company: 'شرکت الف فرضی', companyId: 'a', assigned: false, phase: 'در حال بررسی', progressReported: 10, progressApproved: 5, invoiceAmount: 50, invoiceStatus: 'finance_reviewed', finance: { deductionCents: 500, reason: 'کسور فرضی', netCents: 4500, paymentsCents: [1500] }, versions: [{ version: 1, amount: 50, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c5', title: 'مرمت پیاده‌رو نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت الف فرضی', companyId: 'a', assigned: false, phase: 'اجرا', progressReported: 30, progressApproved: 25, invoiceAmount: 80, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 80, description: 'شرح کار فرضی اولیه' }] },
];
export function visibleDemoContracts(contracts: DemoContract[], viewer: DemoViewer): DemoContract[] {
  if (viewer === 'management') return contracts;
  if (viewer === 'contracts8' || viewer === 'finance8') return contracts.filter(c => c.region8);
  if (viewer === 'supervisor') return contracts.filter(c => c.assigned && c.region8);
  if (viewer === 'contractor') return contracts.filter(c => c.companyId === 'a');
  return [];
}
export function transitionDemoInvoice(c: DemoContract, viewer: DemoViewer, action: 'return' | 'review' | 'finance'): DemoContract {
  if (!visibleDemoContracts([c], viewer).length) return c;
  if (viewer === 'supervisor' && action === 'return' && (c.invoiceStatus === 'submitted' || c.invoiceStatus === 'resubmitted')) return { ...c, invoiceStatus: 'returned' };
  if (viewer === 'supervisor' && action === 'review' && (c.invoiceStatus === 'submitted' || c.invoiceStatus === 'resubmitted')) return { ...c, invoiceStatus: 'technical_reviewed' };
  if (viewer === 'contracts8' && action === 'finance' && c.invoiceStatus === 'technical_reviewed') return { ...c, invoiceStatus: 'finance_pending' };
  return c;
}
export function resubmitDemoInvoice(c: DemoContract, viewer: DemoViewer, amount: number, description: string): DemoContract {
  const text = description.trim();
  if (viewer !== 'contractor' || !visibleDemoContracts([c], viewer).length || c.invoiceStatus !== 'returned' || toCents(amount) === null || amount <= 0 || amount > 10000 || !text || text.length > 200) return c;
  const version = c.versions[c.versions.length - 1].version + 1;
  return { ...c, invoiceAmount: amount, invoiceStatus: 'resubmitted', versions: [...c.versions, { version, amount, description: text }] };
}

// Hundredths of a million toman for this demo; not a production money implementation.
function toCents(amount: number): number | null {
  if (!Number.isFinite(amount) || amount < 0 || amount > 10000) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && Math.abs(amount * 100 - cents) < 1e-7 ? cents : null;
}
export function reviewDemoFinance(c: DemoContract, viewer: DemoViewer, deduction: number, reason: string): DemoContract {
  const cents = toCents(deduction), gross = toCents(c.invoiceAmount), text = reason.trim();
  if (viewer !== 'finance8' || !visibleDemoContracts([c], viewer).length || c.invoiceStatus !== 'finance_pending' || cents === null || gross === null || cents > gross || !text || text.length > 200) return c;
  return { ...c, invoiceStatus: 'finance_reviewed', finance: { deductionCents: cents, reason: text, netCents: gross - cents, paymentsCents: [] } };
}
export function recordDemoPayment(c: DemoContract, viewer: DemoViewer, amount: number): DemoContract {
  const cents = toCents(amount), f = c.finance;
  if (viewer !== 'finance8' || !visibleDemoContracts([c], viewer).length || c.invoiceStatus !== 'finance_reviewed' || !f || cents === null || cents <= 0) return c;
  const balance = f.netCents - f.paymentsCents.reduce((sum, n) => sum + n, 0);
  if (cents > balance) return c;
  return { ...c, finance: { ...f, paymentsCents: [...f.paymentsCents, cents] } };
}

/** Parse Persian, Arabic-Indic, or Latin digits; commas/٬ only as thousands separators. */
export function parseDemoAmount(raw: string): number | null {
  const normalized = raw.trim().replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/٫/g, '.').replace(/٬/g, ',');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized.replace(/,/g, ''));
  return toCents(amount) === null ? null : amount;
}
export function summarizeDemoFinance(contracts: DemoContract[]) {
  return contracts.reduce((acc, c) => {
    if (!c.finance) { acc.unreviewed++; return acc; }
    const paid = c.finance.paymentsCents.reduce((sum, p) => sum + p, 0);
    acc.reviewed++; acc.netCents += c.finance.netCents; acc.paidCents += paid;
    acc.balanceCents += c.finance.netCents - paid;
    return acc;
  }, { reviewed: 0, unreviewed: 0, netCents: 0, paidCents: 0, balanceCents: 0 });
}
