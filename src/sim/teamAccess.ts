/**
 * Phase BZ: Dynamic Teams, 4-Tier Data Classification, Resource Sharing ACL,
 * PII Redaction / k-Anonymity & Jalali Subscription Window Engine.
 *
 * Powers real multi-unit collaboration between Engineering, Traffic Police (راهور),
 * Deputy Office, Municipal Districts (مناطق), Consultants & Academic teams.
 */
import {
  formatJalaliDisplay,
  gregorianToJalali,
  jalaliMonthLength,
  jalaliToGregorian,
  type JalaliDate,
} from './scheduledEvents';

export type DataClassification =
  | 'public'
  | 'internal_shared'
  | 'restricted_org'
  | 'secret_pii';

export const CLASSIFICATION_META: Record<
  DataClassification,
  { label: string; badgeCls: string; description: string }
> = {
  public: {
    label: 'عمومی',
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    description: 'قابل نمایش برای شهروندان، مسیریاب و تمام واحدها.',
  },
  internal_shared: {
    label: 'داخلی مشترک',
    badgeCls: 'bg-sky-100 text-sky-900 border-sky-300',
    description: 'قابل دسترسی برای همه تیم‌های رسمی در محدوده مجاز.',
  },
  restricted_org: {
    label: 'محدود به واحد/تیم',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
    description: 'فقط اعضای تیم مالک یا تیم‌هایی که اشتراک صریح گرفته‌اند.',
  },
  secret_pii: {
    label: 'محرمانه / هویتی (PII)',
    badgeCls: 'bg-rose-100 text-rose-900 border-rose-300',
    description: 'پلاک، اطلاعات هویتی و هشدارهای انتظامی — فقط نقش‌های مصرح با ممیزی.',
  },
};

export type TeamMemberRole = 'viewer' | 'analyst' | 'editor' | 'lead';
export type SharePermission = 'view' | 'comment' | 'propose' | 'edit';
export type AnonymizationMode = 'raw_pii' | 'masked_pii' | 'aggregated_only';

export interface OrgTeam {
  id: string;
  tenantId: string;
  name: string;
  unitKind: 'engineering' | 'police' | 'deputy' | 'district' | 'consultant' | 'committee';
  /** Optional municipal districts scope (empty = all city) */
  districtScope: number[];
  /** Allowed classification ceiling for this team */
  maxClassification: DataClassification;
  anonymizationMode: AnonymizationMode;
  /** Minimum group size for aggregated exports (k-anonymity) */
  minKAnonymity: number;
  /** Allowed module keys (empty = all assigned plan modules) */
  moduleScope: string[];
  memberCount: number;
  createdAtIso: string;
}

export interface ResourceShareGrant {
  id: string;
  resourceId: string;
  resourceType: 'scenario' | 'scheduled_event' | 'boq_report' | 'stats_dashboard' | 'corridor_plan';
  resourceTitle: string;
  ownerTeamId: string;
  targetTeamId: string;
  classification: DataClassification;
  permission: SharePermission;
  redactPii: boolean;
  /** Optional expiration date in Jalali format (e.g. for temporary consultants) */
  expiresAtJalali?: JalaliDate;
  createdAtIso: string;
}

export const CLASSIFICATION_RANK: Record<DataClassification, number> = {
  public: 0,
  internal_shared: 1,
  restricted_org: 2,
  secret_pii: 3,
};

export function seedDefaultTeams(tenantId = 'tenant_shiraz'): OrgTeam[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'team_deputy',
      tenantId,
      name: 'معاونت حمل‌ونقل و ترافیک (ستاد)',
      unitKind: 'deputy',
      districtScope: [],
      maxClassification: 'restricted_org',
      anonymizationMode: 'aggregated_only',
      minKAnonymity: 5,
      moduleScope: [],
      memberCount: 6,
      createdAtIso: now,
    },
    {
      id: 'team_engineering',
      tenantId,
      name: 'اداره‌کل مهندسی و ایمنی',
      unitKind: 'engineering',
      districtScope: [],
      maxClassification: 'restricted_org',
      anonymizationMode: 'masked_pii',
      minKAnonymity: 3,
      moduleScope: ['core_map', 'simulation', 'grade_loops', 'boq', 'events'],
      memberCount: 12,
      createdAtIso: now,
    },
    {
      id: 'team_police',
      tenantId,
      name: 'پلیس راهور و مرکز کنترل',
      unitKind: 'police',
      districtScope: [],
      maxClassification: 'secret_pii',
      anonymizationMode: 'raw_pii',
      minKAnonymity: 1,
      moduleScope: ['core_map', 'anpr_watch', 'tow_away', 'events', 'crashes'],
      memberCount: 9,
      createdAtIso: now,
    },
    {
      id: 'team_district3',
      tenantId,
      name: 'شهرداری منطقه ۳ (محدوده محدود)',
      unitKind: 'district',
      districtScope: [3],
      maxClassification: 'internal_shared',
      anonymizationMode: 'aggregated_only',
      minKAnonymity: 5,
      moduleScope: ['core_map', 'events'],
      memberCount: 4,
      createdAtIso: now,
    },
  ];
}

export interface AccessDecision {
  allowed: boolean;
  permission: SharePermission | 'owner' | 'none';
  redactPii: boolean;
  reason: string;
}

/** Strict authorization check comparing owner, explicit time-boxed share grants, classification ceiling & district scope */
export function evaluateTeamAccess(
  team: OrgTeam,
  resource: {
    ownerTeamId: string;
    classification: DataClassification;
    visibility: 'private_team' | 'shared_selected' | 'org_published' | 'public';
    district?: number;
  },
  grants: ResourceShareGrant[],
  evalDate: Date = new Date(),
): AccessDecision {
  // District scope guard (if team is limited to specific districts)
  if (
    resource.district !== undefined &&
    team.districtScope.length > 0 &&
    !team.districtScope.includes(resource.district)
  ) {
    return {
      allowed: false,
      permission: 'none',
      redactPii: true,
      reason: `خارج از محدوده جغرافیایی مجاز تیم (${team.districtScope.join('، ')})`,
    };
  }

  // Hard classification ceiling check
  const teamCeil = CLASSIFICATION_RANK[team.maxClassification];
  const resRank = CLASSIFICATION_RANK[resource.classification];
  if (resRank > teamCeil) {
    return {
      allowed: false,
      permission: 'none',
      redactPii: true,
      reason: `سطح محرمانگی منبع (${CLASSIFICATION_META[resource.classification].label}) بالاتر از سقف مجاز تیم است.`,
    };
  }

  const mustRedact = team.anonymizationMode !== 'raw_pii' || resource.classification !== 'secret_pii';

  if (team.id === resource.ownerTeamId) {
    return { allowed: true, permission: 'owner', redactPii: mustRedact, reason: 'تیم مالک منبع' };
  }

  // Check active (non-expired) explicit share grant
  const activeGrant = grants.find((g) => {
    if (g.targetTeamId !== team.id) return false;
    if (g.expiresAtJalali) {
      const exp = jalaliToGregorian(g.expiresAtJalali);
      exp.setHours(23, 59, 59, 999);
      if (evalDate.getTime() > exp.getTime()) return false;
    }
    return true;
  });

  if (activeGrant) {
    return {
      allowed: true,
      permission: activeGrant.permission,
      redactPii: mustRedact || activeGrant.redactPii,
      reason: activeGrant.expiresAtJalali
        ? `اشتراک صریح تا ${formatJalaliDisplay(activeGrant.expiresAtJalali)}`
        : 'اشتراک صریح سازمانی',
    };
  }

  if (resource.visibility === 'public' || (resource.visibility === 'org_published' && resRank <= CLASSIFICATION_RANK.internal_shared)) {
    return {
      allowed: true,
      permission: 'view',
      redactPii: true,
      reason: resource.visibility === 'public' ? 'منبع عمومی' : 'نسخه رسمی منتشرشده سازمان',
    };
  }

  return {
    allowed: false,
    permission: 'none',
    redactPii: true,
    reason: 'پیش‌نویس یا منبع محدود بدون مجوز اشتراک برای این تیم',
  };
}

/** Masks Iranian license plates & phone numbers for non-PII teams */
export function redactPlateAndPhone(input: string, mode: AnonymizationMode): string {
  if (mode === 'raw_pii') return input;
  return input
    .replace(/\b09\d{9}\b/g, '09*******')
    .replace(/(\d{2})([آ-یa-zA-Z])(\d{3})(-?\d{2})/g, '$1$2***-$4');
}

/** Applies k-anonymity suppression so small subgroups cannot re-identify citizens */
export function suppressSmallCounts(count: number, minK = 5): number | '<k' {
  return count > 0 && count < minK ? '<k' : count;
}

// ─────────────────────── Jalali Subscription & Seat Billing Engine ───────────────────────

export type BillingCycle = 'daily_event' | 'monthly_jalali' | 'quarterly_jalali' | 'annual_jalali';
export type SubscriptionScope = 'individual' | 'team_group' | 'organization' | 'academic_cohort';

export interface JalaliSubscriptionQuote {
  cycle: BillingCycle;
  scope: SubscriptionScope;
  seats: number;
  startJalali: JalaliDate;
  endJalali: JalaliDate;
  durationDays: number;
  baseToman: number;
  volumeDiscountPct: number;
  annualDiscountPct: number;
  subtotalToman: number;
  vatToman: number;
  totalToman: number;
  graceDays: number;
  prorationPerSeatDayToman: number;
}

export function addJalaliMonths(j: JalaliDate, monthsToAdd: number): JalaliDate {
  const total = j.jy * 12 + (j.jm - 1) + monthsToAdd;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(j.jd, jalaliMonthLength(ny, nm));
  return { jy: ny, jm: nm, jd: nd };
}

export function computeJalaliSubscriptionQuote(input: {
  cycle: BillingCycle;
  scope: SubscriptionScope;
  seats: number;
  startJalali?: JalaliDate;
  eventDays?: number;
  unitMonthlyToman?: number;
  vatPct?: number;
}): JalaliSubscriptionQuote {
  const seats = Math.max(1, Math.trunc(input.seats));
  const start = input.startJalali ?? gregorianToJalali(new Date());
  const unitMonth = input.unitMonthlyToman ?? (input.scope === 'academic_cohort' ? 350_000 : 1_800_000);
  const vatPct = input.vatPct ?? 10;

  let end: JalaliDate;
  let monthsEquiv = 1;
  let annualDiscountPct = 0;
  let graceDays = 7;

  if (input.cycle === 'daily_event') {
    const days = Math.max(1, Math.min(30, Math.trunc(input.eventDays ?? 3)));
    const startG = jalaliToGregorian(start);
    const endG = new Date(startG.getTime() + (days - 1) * 86_400_000);
    end = gregorianToJalali(endG);
    monthsEquiv = days / 22; // Event short-term multiplier
    graceDays = 0;
  } else if (input.cycle === 'monthly_jalali') {
    end = addJalaliMonths(start, 1);
    monthsEquiv = 1;
    graceDays = 5;
  } else if (input.cycle === 'quarterly_jalali') {
    end = addJalaliMonths(start, 3);
    monthsEquiv = 3;
    annualDiscountPct = 8;
    graceDays = 7;
  } else {
    end = addJalaliMonths(start, 12);
    monthsEquiv = 12;
    annualDiscountPct = 18;
    graceDays = 14;
  }

  const durationDays = Math.max(
    1,
    Math.round((jalaliToGregorian(end).getTime() - jalaliToGregorian(start).getTime()) / 86_400_000) + 1,
  );

  // Seat volume discount for teams & organizations
  const volumeDiscountPct =
    seats >= 50 ? 25 : seats >= 20 ? 18 : seats >= 10 ? 12 : seats >= 5 ? 7 : 0;

  const baseToman = Math.round(unitMonth * monthsEquiv * seats);
  const afterVol = Math.round(baseToman * (1 - volumeDiscountPct / 100));
  const subtotalToman = Math.round(afterVol * (1 - annualDiscountPct / 100));
  const vatToman = Math.round(subtotalToman * (vatPct / 100));
  const totalToman = subtotalToman + vatToman;
  const prorationPerSeatDayToman = Math.round(subtotalToman / (seats * durationDays));

  return {
    cycle: input.cycle,
    scope: input.scope,
    seats,
    startJalali: start,
    endJalali: end,
    durationDays,
    baseToman,
    volumeDiscountPct,
    annualDiscountPct,
    subtotalToman,
    vatToman,
    totalToman,
    graceDays,
    prorationPerSeatDayToman,
  };
}
