/** Synthetic examples only. Role switching is not authentication or server authorization. */
export type DemoViewer = 'contracts8' | 'supervisor' | 'contractor';
export type InvoiceStatus = 'submitted' | 'returned' | 'resubmitted' | 'technical_reviewed' | 'finance_pending';
export interface InvoiceVersion { version: number; amount: number; description: string }
export interface DemoContract {
  id: string; title: string; agency: string; region8: boolean; company: string; assigned: boolean;
  phase: string; progressReported: number; progressApproved: number; invoiceAmount: number; invoiceStatus: InvoiceStatus; versions: InvoiceVersion[];
}
export const DEMO_CONTRACTS: DemoContract[] = [
  { id: 'c1', title: 'تعمیر معبر نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت الف فرضی', assigned: true, phase: 'اجرا', progressReported: 45, progressApproved: 40, invoiceAmount: 120, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 120, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c2', title: 'بهسازی فضای سبز نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت ب فرضی', assigned: false, phase: 'اجرا', progressReported: 25, progressApproved: 20, invoiceAmount: 70, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 70, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c3', title: 'اصلاح تقاطع نمونه', agency: 'معاونت حمل‌ونقل فرضی', region8: false, company: 'شرکت الف فرضی', assigned: false, phase: 'اجرا', progressReported: 60, progressApproved: 55, invoiceAmount: 90, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 90, description: 'شرح کار فرضی اولیه' }] },
  { id: 'c4', title: 'نگهداری خدمات شهری نمونه', agency: 'معاونت خدمات شهری فرضی', region8: false, company: 'شرکت الف فرضی', assigned: false, phase: 'در حال بررسی', progressReported: 10, progressApproved: 5, invoiceAmount: 50, invoiceStatus: 'submitted', versions: [{ version: 1, amount: 50, description: 'شرح کار فرضی اولیه' }] },
];
export function visibleDemoContracts(contracts: DemoContract[], viewer: DemoViewer): DemoContract[] {
  if (viewer === 'contracts8') return contracts.filter(c => c.region8);
  if (viewer === 'supervisor') return contracts.filter(c => c.assigned && c.region8);
  if (viewer === 'contractor') return contracts.filter(c => c.company === 'شرکت الف فرضی');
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
  if (viewer !== 'contractor' || !visibleDemoContracts([c], viewer).length || c.invoiceStatus !== 'returned' || !Number.isFinite(amount) || amount <= 0 || amount > 10000 || !text || text.length > 200) return c;
  const version = c.versions[c.versions.length - 1].version + 1;
  return { ...c, invoiceAmount: amount, invoiceStatus: 'resubmitted', versions: [...c.versions, { version, amount, description: text }] };
}
