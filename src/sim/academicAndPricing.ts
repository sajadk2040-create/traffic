/**
 * Phase AV: Academic Portals (Students & Faculty), Accounting/Wallet Billing,
 * Dynamic Admin-Editable Pricing Panel & Configurable Public Report Rate Limits.
 */
import type { PlanTierId } from './licensingEngine';

export type AcademicTierId =
  | 'student_sandbox'
  | 'student_pro_thesis'
  | 'faculty_lab'
  | 'university_enterprise';

export interface AcademicTierSpec {
  id: AcademicTierId;
  label: string;
  subtitle: string;
  durationMonths: number;
  includedSeats: number;
  basePriceThousandToman: number; // Editable by Super-Admin
  watermarkOutputs: boolean;
  allowsApiExport: boolean;
  maxScenarioEdges: number;
}

export interface MunicipalEditableRate {
  planId: PlanTierId;
  label: string;
  baseAnnualMillionToman: number;
  seatPriceAnnualMillionToman: number;
  includedSeats: number;
}

export interface PromoCoupon {
  code: string;
  discountPct: number; // 0..100
  academicOnly: boolean;
  active: boolean;
}

export interface DynamicPricingPolicy {
  /** Configurable public citizen report rate limit (bumped from 5 to 30/hr default!) */
  publicReportRateLimitPerHour: number;
  publicReportBurstPerMin: number;
  vatPct: number;
  floatingSeatMultiplier: number;
  academicDiscountPct: number;
  academicTiers: Record<AcademicTierId, AcademicTierSpec>;
  municipalRates: Record<PlanTierId, MunicipalEditableRate>;
  coupons: PromoCoupon[];
}

export function createDefaultPricingPolicy(): DynamicPricingPolicy {
  return {
    publicReportRateLimitPerHour: 30,
    publicReportBurstPerMin: 10,
    vatPct: 10,
    floatingSeatMultiplier: 1.75,
    academicDiscountPct: 65,
    academicTiers: {
      student_sandbox: {
        id: 'student_sandbox',
        label: 'دانشجویی پایه (رایگان)',
        subtitle: 'ویژه درس‌های مهندسی ترافیک، پروژه‌های کلاسی و یادگیری شبیه‌ساز',
        durationMonths: 6,
        includedSeats: 1,
        basePriceThousandToman: 0,
        watermarkOutputs: true,
        allowsApiExport: false,
        maxScenarioEdges: 120,
      },
      student_pro_thesis: {
        id: 'student_pro_thesis',
        label: 'پایان‌نامه ارشد و دکتری (۶ماهه)',
        subtitle: 'تحلیل سناریو A/B، لوپ و رمپ، خروجی CSV/SVG بدون محدودیت گرافیکی و واترمارک پایان‌نامه',
        durationMonths: 6,
        includedSeats: 1,
        basePriceThousandToman: 1200,
        watermarkOutputs: true,
        allowsApiExport: true,
        maxScenarioEdges: 600,
      },
      faculty_lab: {
        id: 'faculty_lab',
        label: 'آزمایشگاه استاد / گروه آموزشی',
        subtitle: '۱۵ صندلی دانشجو + داشبورد ارزیابی تمرین و پروژه‌های کلاسی',
        durationMonths: 12,
        includedSeats: 15,
        basePriceThousandToman: 8900,
        watermarkOutputs: false,
        allowsApiExport: true,
        maxScenarioEdges: 1500,
      },
      university_enterprise: {
        id: 'university_enterprise',
        label: 'قرارداد سازمانی دانشگاه',
        subtitle: 'سهمیه ۵۰ تا ۲۰۰ کاربر، داده‌های ناشناس‌شده چندشهر و پشتیبانی پژوهشی',
        durationMonths: 12,
        includedSeats: 60,
        basePriceThousandToman: 29000,
        watermarkOutputs: false,
        allowsApiExport: true,
        maxScenarioEdges: 5000,
      },
    },
    municipalRates: {
      starter_city: { planId: 'starter_city', label: 'شهرداری پایه', baseAnnualMillionToman: 280, seatPriceAnnualMillionToman: 18, includedSeats: 5 },
      municipal_pro: { planId: 'municipal_pro', label: 'شهرداری حرفه‌ای', baseAnnualMillionToman: 690, seatPriceAnnualMillionToman: 24, includedSeats: 15 },
      metropolitan_enterprise: { planId: 'metropolitan_enterprise', label: 'کلان‌شهر سازمانی', baseAnnualMillionToman: 1650, seatPriceAnnualMillionToman: 32, includedSeats: 50 },
      consultant_project: { planId: 'consultant_project', label: 'مشاور ترافیک', baseAnnualMillionToman: 190, seatPriceAnnualMillionToman: 28, includedSeats: 3 },
    },
    coupons: [
      { code: 'SHIRAZ-UNI-65', discountPct: 65, academicOnly: true, active: true },
      { code: 'THESIS-GRANT-100', discountPct: 100, academicOnly: true, active: true },
    ],
  };
}

export function verifyAcademicEmail(email: string): { verified: boolean; domain: string; reason: string } {
  const cleaned = email.trim().toLowerCase();
  const atIdx = cleaned.lastIndexOf('@');
  if (atIdx < 1) return { verified: false, domain: '', reason: 'قالب ایمیل نامعتبر است' };
  const domain = cleaned.slice(atIdx + 1);
  const ok = domain.endsWith('.ac.ir') || domain.endsWith('.edu') || /\.edu\.[a-z]{2}$/.test(domain);
  return ok
    ? { verified: true, domain, reason: 'دامنه دانشگاهی معتبر شناسایی شد' }
    : { verified: false, domain, reason: 'برای تخفیف خودکار از ایمیل دانشگاهی (.ac.ir / .edu) یا بارگذاری کارت دانشجویی استفاده کنید' };
}

export interface AcademicInvoice {
  invoiceCode: string;
  tierId: AcademicTierId;
  tierLabel: string;
  email: string;
  academicVerified: boolean;
  baseThousandToman: number;
  discountThousandToman: number;
  walletUsedThousandToman: number;
  taxableThousandToman: number;
  vatThousandToman: number;
  finalPayableThousandToman: number;
  appliedCoupon?: string;
}

export function createAcademicInvoice(
  policy: DynamicPricingPolicy,
  input: { tierId: AcademicTierId; email: string; couponCode?: string; walletBalanceThousandToman?: number },
): AcademicInvoice {
  const tier = policy.academicTiers[input.tierId];
  const ver = verifyAcademicEmail(input.email);
  const base = Math.max(0, tier.basePriceThousandToman);

  let discountPct = ver.verified ? policy.academicDiscountPct : 0;
  let appliedCoupon: string | undefined;
  if (input.couponCode?.trim()) {
    const code = input.couponCode.trim().toUpperCase();
    const match = policy.coupons.find((c) => c.active && c.code.toUpperCase() === code);
    if (match && (!match.academicOnly || ver.verified)) {
      if (match.discountPct >= discountPct) {
        discountPct = match.discountPct;
        appliedCoupon = match.code;
      }
    }
  }
  const discount = Math.round((base * Math.min(100, discountPct)) / 100);
  const afterDiscount = Math.max(0, base - discount);
  const walletUsed = Math.min(afterDiscount, Math.max(0, input.walletBalanceThousandToman ?? 0));
  const taxable = Math.max(0, afterDiscount - walletUsed);
  const vat = Math.round((taxable * Math.max(0, policy.vatPct)) / 100);
  const finalPayable = taxable + vat;

  return {
    invoiceCode: `ACAD-${Date.now().toString(36).toUpperCase().slice(-6)}`,
    tierId: tier.id,
    tierLabel: tier.label,
    email: input.email.trim(),
    academicVerified: ver.verified,
    baseThousandToman: base,
    discountThousandToman: discount,
    walletUsedThousandToman: walletUsed,
    taxableThousandToman: taxable,
    vatThousandToman: vat,
    finalPayableThousandToman: finalPayable,
    appliedCoupon,
  };
}

/** Configurable sliding-window rate limiter using admin-editable limits */
export function checkConfigurableRateLimit(
  policy: DynamicPricingPolicy,
  buckets: Map<string, number[]>,
  userKey: string,
  nowMs = Date.now(),
): { allowed: boolean; usedLastHour: number; limitPerHour: number; usedLastMin: number; burstPerMin: number } {
  const hourAgo = nowMs - 3_600_000;
  const minAgo = nowMs - 60_000;
  const list = (buckets.get(userKey) ?? []).filter((t) => t > hourAgo);
  const usedLastHour = list.length;
  const usedLastMin = list.filter((t) => t > minAgo).length;
  const allowed =
    usedLastHour < policy.publicReportRateLimitPerHour &&
    usedLastMin < policy.publicReportBurstPerMin;
  if (allowed) {
    list.push(nowMs);
    buckets.set(userKey, list);
  }
  return {
    allowed,
    usedLastHour: allowed ? usedLastHour + 1 : usedLastHour,
    limitPerHour: policy.publicReportRateLimitPerHour,
    usedLastMin: allowed ? usedLastMin + 1 : usedLastMin,
    burstPerMin: policy.publicReportBurstPerMin,
  };
}
