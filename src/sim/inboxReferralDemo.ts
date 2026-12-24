/** In-memory fictional referral receipts, not identity, authorization, or an audit log. */
export type DemoReferral = { id: string; itemId: string; recipient: string; sentLabel: string; current: boolean; unread: boolean; firstObservedAt: string | null };
export const initialDemoReferrals: DemoReferral[] = [
  { id: 'old-referral-1', itemId: 'letter-1', recipient: 'گیرنده قبلی فرضی', sentLabel: '۱۴۰۴/۰۳/۰۹، ۰۹:۱۵ فرضی', current: false, unread: false, firstObservedAt: '2025-05-30T06:00:00.000Z' },
  { id: 'current-referral-1', itemId: 'letter-1', recipient: 'کارمند نمونه ب · مدیر نمونه', sentLabel: '۱۴۰۴/۰۳/۱۱، ۱۰:۳۰ فرضی', current: true, unread: true, firstObservedAt: null },
];
export function openDemoReferral(referrals: DemoReferral[], id: string, now: string): DemoReferral[] {
  return referrals.map(ref => ref.id === id ? { ...ref, unread: false, firstObservedAt: ref.firstObservedAt ?? now } : ref);
}
export function markDemoReferralUnread(referrals: DemoReferral[], id: string): DemoReferral[] {
  return referrals.map(ref => ref.id === id ? { ...ref, unread: true } : ref);
}
/** Unread is determined only by the active referral; selection remains distinct. */
export function demoInboxRowTone(referrals: DemoReferral[], itemId: string, kind: 'letter' | 'task', selected: boolean, index: number): 'selected-unread' | 'selected' | 'unread' | 'stripe' | 'plain' {
  const unread = kind === 'letter' && referrals.some(ref => ref.itemId === itemId && ref.current && ref.unread);
  if (selected) return unread ? 'selected-unread' : 'selected';
  if (unread) return 'unread';
  return index % 2 ? 'stripe' : 'plain';
}
