/** Isolated training model; caller-supplied records are not verified agency approvals. */
export type DemoReferralStatus = 'pending' | 'no_objection' | 'conditional' | 'rejected';
export interface DemoReferral { agencyId: string; scopeRevision: string; status: DemoReferralStatus; evidenceReference?: string; receivedAt?: number; expiresAt?: number }
export interface DemoPrecheck { scopeRevision: string; requiredAgencies: string[]; requirementsReviewed: boolean; referrals: DemoReferral[]; fieldRecord?: { scopeRevision: string; documented: boolean; evidenceReference: string } }
export function evaluateDemoReferralPrecheck(input: DemoPrecheck, now: number): { readyForHumanReview: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!Number.isSafeInteger(now) || now < 0 || !input.scopeRevision) return { readyForHumanReview: false, blockers: ['پارامترهای بررسی نامعتبر است.'] };
  if (input.requirementsReviewed !== true || !input.requiredAgencies.length || input.requiredAgencies.some(a => !a) || new Set(input.requiredAgencies).size !== input.requiredAgencies.length) blockers.push('فهرست دستگاه‌های لازم باید مستقل از نتایج نقشه بررسی شود.');
  for (const agency of input.requiredAgencies) {
    const matches = input.referrals.filter(r => r.agencyId === agency);
    if (matches.length !== 1) { blockers.push(`${agency}: پاسخ یکتا موجود نیست.`); continue; }
    const r = matches[0];
    if (r.status !== 'no_objection' || r.scopeRevision !== input.scopeRevision || !r.evidenceReference?.trim() ||
      !Number.isSafeInteger(r.receivedAt) || !Number.isSafeInteger(r.expiresAt) || r.receivedAt! > now || r.receivedAt! < 0 || r.expiresAt! <= now || r.expiresAt! <= r.receivedAt!) {
      blockers.push(`${agency}: پاسخ معتبر و بدون شرط برای بازه فعلی موجود نیست.`);
    }
  }
  const field = input.fieldRecord;
  if (!field || field.documented !== true || field.scopeRevision !== input.scopeRevision || typeof field.evidenceReference !== 'string' || !field.evidenceReference.trim()) blockers.push('بررسی میدانی مستند برای محدوده فعلی موجود نیست.');
  return { readyForHumanReview: blockers.length === 0, blockers };
}
