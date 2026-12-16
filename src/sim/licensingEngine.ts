import type { OrgRoleId } from './types';

export type SaaSFeatureId =
  | 'core_map'
  | 'simulation'
  | 'transit_designer'
  | 'freight_compliance'
  | 'grade_loops'
  | 'tis_finance'
  | 'anpr_watch'
  | 'service_facilities'
  | 'live_traffic_iot'
  | 'api_export';

export type PlanTierId =
  | 'starter_city'
  | 'municipal_pro'
  | 'metropolitan_enterprise'
  | 'consultant_project';

export type ConcurrentSessionPolicy = 'reject_new' | 'kick_oldest';

export interface SaaSFeatureMeta {
  id: SaaSFeatureId;
  label: string;
  addonAnnualMillionToman: number;
}

export const SAAS_FEATURES: Record<SaaSFeatureId, SaaSFeatureMeta> = {
  core_map: { id: 'core_map', label: 'نقشه پایه و ویرایشگر معابر', addonAnnualMillionToman: 0 },
  simulation: { id: 'simulation', label: 'شبیه‌ساز میکروسکوپی و کالیبراسیون BPR', addonAnnualMillionToman: 120 },
  transit_designer: { id: 'transit_designer', label: 'طراحی خطوط اتوبوس/مترو/تاکسی و بهینه‌سازی', addonAnnualMillionToman: 95 },
  freight_compliance: { id: 'freight_compliance', label: 'مدیریت بار، پروانه دیجیتال و بازرسان میدانی', addonAnnualMillionToman: 110 },
  grade_loops: { id: 'grade_loops', label: 'لوپ و رمپ زیرگذر/روگذر/تونل + پلان اجرایی', addonAnnualMillionToman: 140 },
  tis_finance: { id: 'tis_finance', label: 'مطالعات TIS و تسویه مالی مجوزها', addonAnnualMillionToman: 85 },
  anpr_watch: { id: 'anpr_watch', label: 'پایش ایزوله مرکز کنترل (ANPR)', addonAnnualMillionToman: 160 },
  service_facilities: { id: 'service_facilities', label: 'معاینه فنی، سوخت/CNG/EV و WIM', addonAnnualMillionToman: 90 },
  live_traffic_iot: { id: 'live_traffic_iot', label: 'اتصال برخط SCATS / GPS / حسگر آب‌گرفتگی', addonAnnualMillionToman: 220 },
  api_export: { id: 'api_export', label: 'خروجی API، DXF/SHP و اتصال GIS سازمانی', addonAnnualMillionToman: 130 },
};

export interface SubscriptionPlanSpec {
  id: PlanTierId;
  label: string;
  baseAnnualMillionToman: number;
  seatPriceAnnualMillionToman: number;
  includedSeats: number;
  includedFeatures: SaaSFeatureId[];
  defaultMaxConcurrentSessions: number;
}

export const SUBSCRIPTION_PLANS: Record<PlanTierId, SubscriptionPlanSpec> = {
  starter_city: {
    id: 'starter_city',
    label: 'شهرداری پایه (شهر کوچک)',
    baseAnnualMillionToman: 280,
    seatPriceAnnualMillionToman: 18,
    includedSeats: 5,
    includedFeatures: ['core_map', 'simulation', 'transit_designer'],
    defaultMaxConcurrentSessions: 1,
  },
  municipal_pro: {
    id: 'municipal_pro',
    label: 'شهرداری حرفه‌ای (معاونت و سازمان‌ها)',
    baseAnnualMillionToman: 690,
    seatPriceAnnualMillionToman: 24,
    includedSeats: 15,
    includedFeatures: [
      'core_map', 'simulation', 'transit_designer', 'freight_compliance',
      'grade_loops', 'tis_finance', 'service_facilities',
    ],
    defaultMaxConcurrentSessions: 1,
  },
  metropolitan_enterprise: {
    id: 'metropolitan_enterprise',
    label: 'کلان‌شهر سازمانی (On-Prem / Private Cloud)',
    baseAnnualMillionToman: 1650,
    seatPriceAnnualMillionToman: 32,
    includedSeats: 50,
    includedFeatures: Object.keys(SAAS_FEATURES) as SaaSFeatureId[],
    defaultMaxConcurrentSessions: 1,
  },
  consultant_project: {
    id: 'consultant_project',
    label: 'مشاور ترافیک (پروژه‌محور)',
    baseAnnualMillionToman: 190,
    seatPriceAnnualMillionToman: 28,
    includedSeats: 3,
    includedFeatures: ['core_map', 'simulation', 'grade_loops', 'tis_finance', 'api_export'],
    defaultMaxConcurrentSessions: 1,
  },
};

export interface OrgQuotaPolicy {
  orgId: string;
  orgLabel: string;
  tenantId: string;
  seatLimit: number;
  enabledFeatures: SaaSFeatureId[];
  sessionPolicy: ConcurrentSessionPolicy;
  maxConcurrentSessionsPerUser: number;
  monthlyDeviceSwapLimit: number;
}

export interface LicensedUserAccount {
  userId: string;
  fullName: string;
  username: string;
  tenantId: string;
  orgId: string;
  roleId: OrgRoleId;
  active: boolean;
  /** Optional explicit per-user subset/overrides within parent org features */
  featureOverrides: Partial<Record<SaaSFeatureId, boolean>>;
  maxConcurrentSessions?: number;
  deviceSwapCountThisMonth: number;
  knownDeviceFingerprints: string[];
  sharingRiskScore: number; // 0..100
  createdAtIso: string;
}

export interface ActiveSessionRecord {
  sessionId: string;
  userId: string;
  deviceFingerprint: string;
  deviceLabel: string;
  ipHint: string;
  startedAtMs: number;
  lastSeenMs: number;
  revoked: boolean;
  revokedReason?: 'logout' | 'kicked_by_new_login' | 'admin_revoke' | 'idle_timeout';
}

export interface SharingAuditEvent {
  id: string;
  atIso: string;
  userId: string;
  kind: 'login_ok' | 'blocked_concurrent' | 'kicked_oldest' | 'device_swap_exceeded' | 'rapid_ip_jump' | 'seat_limit_blocked';
  detail: string;
}

export interface LicensingStoreState {
  tenantPlans: Record<string, { planId: PlanTierId; extraFeatures: SaaSFeatureId[]; disabledBySuperAdmin: SaaSFeatureId[] }>;
  orgPolicies: Record<string, OrgQuotaPolicy>;
  users: Record<string, LicensedUserAccount>;
  sessions: ActiveSessionRecord[];
  auditLog: SharingAuditEvent[];
}

export function createDemoLicensingState(tenantId = 'tenant_shiraz'): LicensingStoreState {
  return {
    tenantPlans: {
      [tenantId]: {
        planId: 'municipal_pro',
        extraFeatures: ['anpr_watch', 'api_export'],
        disabledBySuperAdmin: [],
      },
    },
    orgPolicies: {
      org_deputy: {
        orgId: 'org_deputy',
        orgLabel: 'معاونت حمل‌ونقل و ترافیک',
        tenantId,
        seatLimit: 10,
        enabledFeatures: [
          'core_map', 'simulation', 'transit_designer', 'freight_compliance',
          'grade_loops', 'tis_finance', 'service_facilities', 'api_export',
        ],
        sessionPolicy: 'reject_new',
        maxConcurrentSessionsPerUser: 1,
        monthlyDeviceSwapLimit: 4,
      },
      org_control: {
        orgId: 'org_control',
        orgLabel: 'مرکز کنترل ترافیک (ایزوله)',
        tenantId,
        seatLimit: 4,
        enabledFeatures: ['core_map', 'anpr_watch', 'live_traffic_iot'],
        sessionPolicy: 'reject_new',
        maxConcurrentSessionsPerUser: 1,
        monthlyDeviceSwapLimit: 2,
      },
    },
    users: {
      u_dep_mgr: {
        userId: 'u_dep_mgr',
        fullName: 'مدیر معاونت حمل‌ونقل',
        username: 'deputy.mgr',
        tenantId,
        orgId: 'org_deputy',
        roleId: 'deputy',
        active: true,
        featureOverrides: {},
        deviceSwapCountThisMonth: 0,
        knownDeviceFingerprints: ['dev_office_pc_01'],
        sharingRiskScore: 0,
        createdAtIso: new Date().toISOString(),
      },
      u_eng_01: {
        userId: 'u_eng_01',
        fullName: 'کارشناس مطالعات ترافیک',
        username: 'traffic.eng1',
        tenantId,
        orgId: 'org_deputy',
        roleId: 'studies_dir',
        active: true,
        featureOverrides: { tis_finance: true, freight_compliance: false },
        deviceSwapCountThisMonth: 1,
        knownDeviceFingerprints: ['dev_laptop_01'],
        sharingRiskScore: 0,
        createdAtIso: new Date().toISOString(),
      },
    },
    sessions: [],
    auditLog: [],
  };
}

/** Hierarchical feature intersection: Super-Admin Tenant Plan ∩ Org Policy ∩ Per-User Override */
export function resolveEffectiveFeatures(
  store: LicensingStoreState,
  userId: string,
): Record<SaaSFeatureId, boolean> {
  const user = store.users[userId];
  const out = {} as Record<SaaSFeatureId, boolean>;
  for (const fid of Object.keys(SAAS_FEATURES) as SaaSFeatureId[]) out[fid] = false;
  if (!user || !user.active) return out;

  const tenantPlan = store.tenantPlans[user.tenantId];
  const orgPolicy = store.orgPolicies[user.orgId];
  if (!tenantPlan || !orgPolicy) return out;

  const planSpec = SUBSCRIPTION_PLANS[tenantPlan.planId];
  const planAllowed = new Set<SaaSFeatureId>([...planSpec.includedFeatures, ...tenantPlan.extraFeatures]);
  for (const d of tenantPlan.disabledBySuperAdmin) planAllowed.delete(d);

  const orgAllowed = new Set<SaaSFeatureId>(orgPolicy.enabledFeatures);

  for (const fid of Object.keys(SAAS_FEATURES) as SaaSFeatureId[]) {
    const allowedByParent = planAllowed.has(fid) && orgAllowed.has(fid);
    if (!allowedByParent) {
      out[fid] = false;
    } else if (user.featureOverrides[fid] !== undefined) {
      out[fid] = Boolean(user.featureOverrides[fid]);
    } else {
      out[fid] = true;
    }
  }
  return out;
}

export function getOrgSeatUsage(store: LicensingStoreState, orgId: string): { used: number; limit: number; remaining: number } {
  const org = store.orgPolicies[orgId];
  if (!org) return { used: 0, limit: 0, remaining: 0 };
  const used = Object.values(store.users).filter((u) => u.orgId === orgId && u.active).length;
  return { used, limit: org.seatLimit, remaining: Math.max(0, org.seatLimit - used) };
}

/** Assigns a new licensed user strictly enforcing the org seat quota */
export function allocateUserSeat(
  store: LicensingStoreState,
  input: { fullName: string; username: string; orgId: string; roleId: OrgRoleId; featureOverrides?: Partial<Record<SaaSFeatureId, boolean>> },
): { ok: boolean; reason?: 'org_not_found' | 'seat_limit_reached'; user?: LicensedUserAccount; message: string } {
  const org = store.orgPolicies[input.orgId];
  if (!org) return { ok: false, reason: 'org_not_found', message: 'واحد سازمانی یافت نشد' };
  const usage = getOrgSeatUsage(store, input.orgId);
  if (usage.used >= usage.limit) {
    store.auditLog.unshift({
      id: `aud_${Date.now().toString(36)}`,
      atIso: new Date().toISOString(),
      userId: 'org_admin',
      kind: 'seat_limit_blocked',
      detail: `تلاش برای افزودن «${input.fullName}» به «${org.orgLabel}» مسدود شد (سقف ${org.seatLimit} کاربر پر شده است)`,
    });
    return {
      ok: false,
      reason: 'seat_limit_reached',
      message: `سقف مجاز کاربران «${org.orgLabel}» (${org.seatLimit} کاربر) تکمیل شده است — برای افزودن کاربر جدید سهمیه را ارتقا دهید`,
    };
  }
  const userId = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const user: LicensedUserAccount = {
    userId,
    fullName: input.fullName.trim(),
    username: input.username.trim(),
    tenantId: org.tenantId,
    orgId: org.orgId,
    roleId: input.roleId,
    active: true,
    featureOverrides: { ...(input.featureOverrides ?? {}) },
    deviceSwapCountThisMonth: 0,
    knownDeviceFingerprints: [],
    sharingRiskScore: 0,
    createdAtIso: new Date().toISOString(),
  };
  store.users[userId] = user;
  return {
    ok: true,
    user,
    message: `کاربر «${user.fullName}» ایجاد شد (${usage.used + 1} از ${org.seatLimit} صندلی مصرف شده)`,
  };
}

/** Anti-sharing concurrent device login guard (default: 1 active session per named seat) */
export function attemptUserLogin(
  store: LicensingStoreState,
  input: {
    userId: string;
    deviceFingerprint: string;
    deviceLabel: string;
    ipHint: string;
    nowMs?: number;
    idleTimeoutMin?: number;
  },
): {
  ok: boolean;
  reason?: 'user_inactive' | 'concurrent_session_blocked' | 'device_swap_limit_exceeded';
  session?: ActiveSessionRecord;
  kickedSessionId?: string;
  sharingRiskScore: number;
  message: string;
} {
  const nowMs = input.nowMs ?? Date.now();
  const idleMs = (input.idleTimeoutMin ?? 30) * 60_000;
  const user = store.users[input.userId];
  if (!user || !user.active) {
    return { ok: false, reason: 'user_inactive', sharingRiskScore: 0, message: 'حساب کاربری غیرفعال است' };
  }
  const org = store.orgPolicies[user.orgId];
  const maxSessions = user.maxConcurrentSessions ?? org?.maxConcurrentSessionsPerUser ?? 1;
  const policy: ConcurrentSessionPolicy = org?.sessionPolicy ?? 'reject_new';
  const swapLimit = org?.monthlyDeviceSwapLimit ?? 4;

  // Auto-expire idle sessions
  for (const s of store.sessions) {
    if (s.userId === user.userId && !s.revoked && nowMs - s.lastSeenMs > idleMs) {
      s.revoked = true;
      s.revokedReason = 'idle_timeout';
    }
  }

  // Track device swap anomalies (new device fingerprint not previously bound)
  const isNewDevice = !user.knownDeviceFingerprints.includes(input.deviceFingerprint);
  if (isNewDevice && user.knownDeviceFingerprints.length > 0) {
    if (user.deviceSwapCountThisMonth >= swapLimit) {
      user.sharingRiskScore = Math.min(100, user.sharingRiskScore + 30);
      store.auditLog.unshift({
        id: `aud_${Date.now().toString(36)}`,
        atIso: new Date(nowMs).toISOString(),
        userId: user.userId,
        kind: 'device_swap_exceeded',
        detail: `تعداد تعویض دستگاه در ماه از سقف (${swapLimit}) عبور کرد — دستگاه جدید: ${input.deviceLabel}`,
      });
      return {
        ok: false,
        reason: 'device_swap_limit_exceeded',
        sharingRiskScore: user.sharingRiskScore,
        message: `سقف تعویض دستگاه ماهانه (${swapLimit} بار) پر شده است — برای بررسی امنیتی با مدیر سامانه تماس بگیرید`,
      };
    }
  }

  // Check rapid IP jump in last 15 minutes
  const recentIps = new Set(
    store.sessions
      .filter((s) => s.userId === user.userId && nowMs - s.startedAtMs < 15 * 60_000)
      .map((s) => s.ipHint),
  );
  if (recentIps.size >= 2 && !recentIps.has(input.ipHint)) {
    user.sharingRiskScore = Math.min(100, user.sharingRiskScore + 25);
    store.auditLog.unshift({
      id: `aud_${Date.now().toString(36)}`,
      atIso: new Date(nowMs).toISOString(),
      userId: user.userId,
      kind: 'rapid_ip_jump',
      detail: `ورود از بیش از ۲ IP متفاوت در ۱۵ دقیقه اخیر (${input.ipHint})`,
    });
  }

  // Enforce concurrent session limit across different devices
  const activeOtherDevices = store.sessions
    .filter((s) => s.userId === user.userId && !s.revoked && s.deviceFingerprint !== input.deviceFingerprint)
    .sort((a, b) => a.startedAtMs - b.startedAtMs);

  let kickedSessionId: string | undefined;
  if (activeOtherDevices.length >= maxSessions) {
    if (policy === 'reject_new') {
      user.sharingRiskScore = Math.min(100, user.sharingRiskScore + 20);
      store.auditLog.unshift({
        id: `aud_${Date.now().toString(36)}`,
        atIso: new Date(nowMs).toISOString(),
        userId: user.userId,
        kind: 'blocked_concurrent',
        detail: `ورود هم‌زمان از «${input.deviceLabel}» مسدود شد — نشست فعال روی «${activeOtherDevices[0].deviceLabel}»`,
      });
      return {
        ok: false,
        reason: 'concurrent_session_blocked',
        sharingRiskScore: user.sharingRiskScore,
        message: `این کاربر هم‌اکنون روی دستگاه «${activeOtherDevices[0].deviceLabel}» فعال است (سقف نشست هم‌زمان: ${maxSessions})`,
      };
    } else {
      const oldest = activeOtherDevices[0];
      oldest.revoked = true;
      oldest.revokedReason = 'kicked_by_new_login';
      kickedSessionId = oldest.sessionId;
      user.sharingRiskScore = Math.min(100, user.sharingRiskScore + 15);
      store.auditLog.unshift({
        id: `aud_${Date.now().toString(36)}`,
        atIso: new Date(nowMs).toISOString(),
        userId: user.userId,
        kind: 'kicked_oldest',
        detail: `نشست قبلی روی «${oldest.deviceLabel}» با ورود از «${input.deviceLabel}» قطع شد`,
      });
    }
  }

  if (isNewDevice) {
    if (user.knownDeviceFingerprints.length > 0) user.deviceSwapCountThisMonth++;
    user.knownDeviceFingerprints.push(input.deviceFingerprint);
  }

  const session: ActiveSessionRecord = {
    sessionId: `ses_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    userId: user.userId,
    deviceFingerprint: input.deviceFingerprint,
    deviceLabel: input.deviceLabel,
    ipHint: input.ipHint,
    startedAtMs: nowMs,
    lastSeenMs: nowMs,
    revoked: false,
  };
  store.sessions.push(session);
  store.auditLog.unshift({
    id: `aud_${Date.now().toString(36)}`,
    atIso: new Date(nowMs).toISOString(),
    userId: user.userId,
    kind: 'login_ok',
    detail: `ورود موفق از «${input.deviceLabel}» (${input.ipHint})`,
  });
  return {
    ok: true,
    session,
    kickedSessionId,
    sharingRiskScore: user.sharingRiskScore,
    message: kickedSessionId
      ? 'ورود انجام شد و نشست دستگاه قبلی به‌طور خودکار قطع گردید'
      : 'ورود موفق و نشست به این دستگاه اختصاص یافت',
  };
}

export function estimateTenantAnnualRevenue(store: LicensingStoreState, tenantId: string): {
  planAnnualMillionToman: number;
  extraSeatsCostMillionToman: number;
  addonsCostMillionToman: number;
  totalAnnualMillionToman: number;
  totalSeatsAllocated: number;
} {
  const tp = store.tenantPlans[tenantId];
  if (!tp) {
    return { planAnnualMillionToman: 0, extraSeatsCostMillionToman: 0, addonsCostMillionToman: 0, totalAnnualMillionToman: 0, totalSeatsAllocated: 0 };
  }
  const spec = SUBSCRIPTION_PLANS[tp.planId];
  const totalSeatsAllocated = Object.values(store.orgPolicies)
    .filter((o) => o.tenantId === tenantId)
    .reduce((sum, o) => sum + o.seatLimit, 0);
  const extraSeats = Math.max(0, totalSeatsAllocated - spec.includedSeats);
  const extraSeatsCostMillionToman = extraSeats * spec.seatPriceAnnualMillionToman;
  const addonsCostMillionToman = tp.extraFeatures
    .filter((f) => !spec.includedFeatures.includes(f))
    .reduce((sum, f) => sum + SAAS_FEATURES[f].addonAnnualMillionToman, 0);
  const totalAnnualMillionToman = spec.baseAnnualMillionToman + extraSeatsCostMillionToman + addonsCostMillionToman;
  return {
    planAnnualMillionToman: spec.baseAnnualMillionToman,
    extraSeatsCostMillionToman,
    addonsCostMillionToman,
    totalAnnualMillionToman,
    totalSeatsAllocated,
  };
}
