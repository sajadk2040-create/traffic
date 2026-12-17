import React, { useMemo, useState } from 'react';
import { evaluateDemoReferralPrecheck, type DemoReferral, type DemoReferralStatus } from '../sim/utilityReferralDemo';

const agencies = ['آب و فاضلاب فرضی', 'شهرداری فرضی', 'گاز فرضی', 'برق فرضی', 'مخابرات فرضی'];
type Selection = DemoReferralStatus | 'expired';
const demoNow = 2_000_000;

/** No data is sent and no real permit, access control or field verification is created. */
export function UtilityReferralDemo({ scopeRevision }: { scopeRevision: string }) {
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [requirements, setRequirements] = useState(false);
  const [field, setField] = useState(false);
  const referrals: DemoReferral[] = useMemo(() => agencies.map(agencyId => {
    const choice = selections[agencyId] ?? 'pending';
    return { agencyId, scopeRevision, status: choice === 'expired' ? 'no_objection' : choice,
      evidenceReference: choice === 'pending' ? '' : 'مدرک-آموزشی', receivedAt: demoNow - 100, expiresAt: choice === 'expired' ? demoNow - 1 : demoNow + 100 };
  }), [scopeRevision, selections]);
  const result = evaluateDemoReferralPrecheck({ scopeRevision, requiredAgencies: agencies, requirementsReviewed: requirements, referrals,
    fieldRecord: { scopeRevision, documented: field, evidenceReference: field ? 'بازدید-آموزشی' : '' } }, demoNow);
  return <section className="rounded border border-slate-300 bg-white p-2 space-y-2" aria-label="آموزش استعلام مجزا">
    <strong>شبیه‌سازی آموزشی استعلام دستگاه‌ها</strong>
    <p>هیچ پاسخی ارسال یا از دستگاه واقعی دریافت نمی‌شود. این بررسی جایگزین مجوز یا تشخیص ایمنی نیست؛ با تغییر بازه یا متولی فرضی، پاسخ‌های نمونه پاک می‌شوند.</p>
    <label className="flex items-center gap-1"><input type="checkbox" checked={requirements} onChange={e => setRequirements(e.target.checked)} /> فرض آموزشی: فهرست دستگاه‌ها مستقل از نتیجه نقشه بررسی شده است</label>
    <div className="grid sm:grid-cols-2 gap-2">{agencies.map(agency => <label key={agency} className="flex gap-2 items-center">{agency}<select className="border rounded bg-white p-1" value={selections[agency] ?? 'pending'} onChange={e => setSelections(prev => ({ ...prev, [agency]: e.target.value as Selection }))}>
      <option value="pending">بدون پاسخ فرضی</option><option value="no_objection">عدم مخالفت فرضی</option><option value="conditional">مشروط فرضی</option><option value="rejected">مخالف فرضی</option><option value="expired">منقضی فرضی</option>
    </select></label>)}</div>
    <label className="flex items-center gap-1"><input type="checkbox" checked={field} onChange={e => setField(e.target.checked)} /> فرض آموزشی: بررسی میدانی برای همین بازه مستند شده است</label>
    <div className="bg-amber-50 border border-amber-300 rounded p-2"><b>{result.readyForHumanReview ? 'اطلاعات فرضی برای بازبینی انسانی کامل است؛ مجوز حفاری نیست.' : 'اطلاعات فرضی کامل نیست؛ بازبینی لازم است.'}</b>
      {result.blockers.length > 0 && <ul className="list-disc mr-5">{result.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>}</div>
    <p>پاسخ مشروط، مخالفت، پاسخ منقضی، عدم پاسخ یا تغییر محدوده برای تکمیل این شبیه‌سازی کافی نیست. حتی کامل‌بودن فرم به معنی تأیید واقعی یا ایمنی عملیات نیست.</p>
  </section>;
}
