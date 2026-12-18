/** Synthetic examples only. Role switching is not authentication or server authorization. */
export type DemoViewer = 'contracts8' | 'supervisor' | 'contractor';
export type InvoiceStatus = 'submitted' | 'returned' | 'resubmitted';
export interface DemoContract {
  id: string; title: string; agency: string; region8: boolean; company: string; assigned: boolean;
  phase: string; progressReported: number; progressApproved: number; invoiceAmount: number; invoiceStatus: InvoiceStatus;
}
export const DEMO_CONTRACTS: DemoContract[] = [
  { id: 'c1', title: 'تعمیر معبر نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت الف فرضی', assigned: true, phase: 'اجرا', progressReported: 45, progressApproved: 40, invoiceAmount: 120, invoiceStatus: 'submitted' },
  { id: 'c2', title: 'بهسازی فضای سبز نمونه', agency: 'منطقه ۸ فرضی', region8: true, company: 'شرکت ب فرضی', assigned: false, phase: 'اجرا', progressReported: 25, progressApproved: 20, invoiceAmount: 70, invoiceStatus: 'submitted' },
  { id: 'c3', title: 'اصلاح تقاطع نمونه', agency: 'معاونت حمل‌ونقل فرضی', region8: false, company: 'شرکت الف فرضی', assigned: false, phase: 'اجرا', progressReported: 60, progressApproved: 55, invoiceAmount: 90, invoiceStatus: 'submitted' },
  { id: 'c4', title: 'نگهداری خدمات شهری نمونه', agency: 'معاونت خدمات شهری فرضی', region8: false, company: 'شرکت الف فرضی', assigned: false, phase: 'در حال بررسی', progressReported: 10, progressApproved: 5, invoiceAmount: 50, invoiceStatus: 'submitted' },
];
export function visibleDemoContracts(contracts: DemoContract[], viewer: DemoViewer): DemoContract[] {
  if (viewer === 'contracts8') return contracts.filter(c => c.region8);
  if (viewer === 'supervisor') return contracts.filter(c => c.assigned && c.region8);
  if (viewer === 'contractor') return contracts.filter(c => c.company === 'شرکت الف فرضی');
  return [];
}
export function transitionDemoInvoice(c: DemoContract, viewer: DemoViewer, action: 'return' | 'resubmit'): DemoContract {
  if (!visibleDemoContracts([c], viewer).length) return c;
  if (viewer === 'supervisor' && action === 'return' && (c.invoiceStatus === 'submitted' || c.invoiceStatus === 'resubmitted')) return { ...c, invoiceStatus: 'returned' };
  if (viewer === 'contractor' && action === 'resubmit' && c.invoiceStatus === 'returned') return { ...c, invoiceStatus: 'resubmitted' };
  return c;
}
