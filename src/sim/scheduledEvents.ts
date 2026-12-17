/**
 * Phase BY: Unified Scheduled Traffic Events & Jalali Recurrence Engine
 * Supports 7 urban event archetypes:
 *   1. static_road_closure  — Weekly markets, street night markets, Eid al-Fitr/Adha prayers
 *   2. moving_procession    — Muharram/Safar processions, rallies, marathons (rolling window!)
 *   3. pedestrian_surge     — Pedestrian-zone night markets, festivals (trip wave + double-parking spillover)
 *   4. directional_plan     — Friday prayer (Musalla ingress / reverse egress tidal switch)
 *   5. seasonal_override    — Nowruz multi-day one-way/shuttle/tourist restriction zone
 *   6. promo_cultural_zone  — Pop-up cultural, art & promotional booths with time-boxed permits
 *   7. reversible_tidal     — Temporary reversible lane reallocation requiring police + control_center approval
 *
 * Includes a pure zero-dependency Gregorian <-> Jalali (Solar Hijri) converter (Borkowski/Kazemi math),
 * weekly/annual/custom recurrence engine, setup/active/teardown phasing, skip/exception dates,
 * conflict & 3.5m emergency corridor safety checks, and non-destructive overlay evaluation.
 */

export type ScheduledEventArchetype =
  | 'static_road_closure'
  | 'moving_procession'
  | 'pedestrian_surge'
  | 'directional_plan'
  | 'seasonal_override'
  | 'promo_cultural_zone'
  | 'reversible_tidal';

export type RecurrenceMode =
  | 'once'
  | 'weekly'
  | 'jalali_annual'
  | 'multi_day_range'
  | 'lunar_custom';

export type EventApprovalState = 'draft' | 'engineering_ok' | 'police_ok' | 'published';

export type EventPhase = 'inactive' | 'pre_clear' | 'active' | 'teardown';

export interface JalaliDate {
  jy: number; // e.g. 1405
  jm: number; // 1..12
  jd: number; // 1..31
}

/** 0=Saturday .. 6=Friday (Iranian calendar week order) */
export type IranWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const IRAN_WEEKDAYS: ReadonlyArray<{ id: IranWeekday; label: string; short: string }> = [
  { id: 0, label: 'شنبه', short: 'ش' },
  { id: 1, label: 'یک‌شنبه', short: 'ی' },
  { id: 2, label: 'دوشنبه', short: 'د' },
  { id: 3, label: 'سه‌شنبه', short: 'س' },
  { id: 4, label: 'چهارشنبه', short: 'چ' },
  { id: 5, label: 'پنج‌شنبه', short: 'پ' },
  { id: 6, label: 'جمعه', short: 'ج' },
];

export const JALALI_MONTH_NAMES: ReadonlyArray<string> = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const EVENT_ARCHETYPE_META: Record<
  ScheduledEventArchetype,
  { label: string; color: string; shortTag: string; description: string }
> = {
  static_road_closure: {
    label: 'انسداد ثابت معبر (بازار هفتگی / نماز عید)',
    color: '#b91c1c',
    shortTag: 'انسداد',
    description: 'مسدودسازی سواره کامل یا جزئی با پاکسازی پارک حاشیه‌ای و انحراف جریان.',
  },
  moving_procession: {
    label: 'دسته/راهپیمایی متحرک (محرم و مناسبت‌ها)',
    color: '#7c2d12',
    shortTag: 'متحرک',
    description: 'انسداد موجی دنباله‌ای؛ معابر جلو بسته و پشت‌سر پس از عبور باز می‌شوند.',
  },
  pedestrian_surge: {
    label: 'موج ترافیکی پیاده‌راه (شب‌بازار / جشنواره)',
    color: '#6d28d9',
    shortTag: 'موج',
    description: 'خیابان بسته نمی‌شود اما جذب سفر، پارک دوبله و عبور عابر اطراف اوج می‌گیرد.',
  },
  directional_plan: {
    label: 'طرح ورودی/خروجی ساعتی (نماز جمعه مصلا)',
    color: '#0369a1',
    shortTag: 'نمازجمعه',
    description: 'قبل از شروع یک‌طرفه ورودی، پس از اتمام یک‌طرفه معکوس برای تخلیه سریع.',
  },
  seasonal_override: {
    label: 'طرح مناسبتی چندروزه (عید نوروز)',
    color: '#047857',
    shortTag: 'نوروز',
    description: 'بسته ترکیبی یک‌طرفه‌سازی، محدودیت سواری، پارکینگ توریستی و شاتل.',
  },
  promo_cultural_zone: {
    label: 'رویداد فرهنگی و تبلیغاتی',
    color: '#c2410c',
    shortTag: 'فرهنگی',
    description: 'غرفه و رویداد نقطه‌ای زمان‌دار با نیاز به مجوز، پارکینگ و مدیریت ازدحام.',
  },
  reversible_tidal: {
    label: 'تغییر معکوس موقت لاین (Tidal)',
    color: '#0f766e',
    shortTag: 'معکوس',
    description: 'تخصیص موقت لاین‌های رفت/برگشت بر اساس تقاضای مناسبتی با تأیید پلیس.',
  },
};

export interface EventScheduleRule {
  mode: RecurrenceMode;
  /** Interval between repeats (e.g. every 1 week or every 2 weeks) */
  interval?: number;
  /** Weekly days (0=Sat .. 6=Fri) */
  daysOfWeek?: IranWeekday[];
  /** Start Jalali date (for once, multi_day_range, annual anchor, or lunar anchor) */
  startJalali: JalaliDate;
  /** Optional end Jalali date (for multi_day_range or recurrence series end) */
  endJalali?: JalaliDate;
  /** Optional explicit Jalali dates list (ideal for lunar events like Muharram / Eid al-Fitr overrides) */
  explicitJalaliDates?: JalaliDate[];
  /** Excluded/skipped Jalali dates (e.g. holiday cancellation) as "1405-09-26" */
  exceptionDates?: string[];
  /** Active clock window in minutes from midnight (0..1439; supports overnight if endMin <= startMin) */
  startMin: number;
  endMin: number;
  /** Pre-event curb clearing / VMS warning lead time in minutes */
  preClearMin: number;
  /** Post-event cleanup / gradual reopen duration in minutes */
  teardownMin: number;
}

export interface ScheduledTrafficEvent {
  id: string;
  title: string;
  archetype: ScheduledEventArchetype;
  /** Ordered sequence of edges (for moving_procession order matters!) */
  edgeIds: string[];
  /** Optional alternate detour edges */
  detourEdgeIds?: string[];
  schedule: EventScheduleRule;
  /** For pedestrian_surge: surge radius in meters & demand multiplier */
  surgeRadiusM?: number;
  demandMultiplier?: number;
  /** For moving_procession: walking speed km/h & active tail window length (edges) */
  processionSpeedKmh?: number;
  windowEdgeCount?: number;
  /** Mandatory emergency break/corridor width (m) */
  emergencyCorridorM: number;
  /** Approval workflow stage (only 'published' goes live on VMS & Citizen Navigator) */
  approvalState: EventApprovalState;
  ownerTeamId?: string;
  classification: 'public' | 'internal_shared' | 'restricted_org';
  notes?: string;
}

export interface EvaluatedEventState {
  eventId: string;
  title: string;
  archetype: ScheduledEventArchetype;
  phase: EventPhase;
  /** Active blocked/affected edge IDs at the evaluated timestamp */
  activeEdgeIds: string[];
  /** Edges flagged only for curb-clearing / VMS warning */
  preClearEdgeIds: string[];
  /** Effective direction mode for directional_plan / reversible_tidal */
  directionMode?: 'ingress' | 'egress_reverse';
  /** Live Persian VMS banner message */
  vmsMessage: string;
  /** Surge demand multiplier (1.0 when not surging) */
  effectiveDemandMultiplier: number;
}

export interface EventConflictReport {
  eventId: string;
  title: string;
  severity: 'ok' | 'warn' | 'critical';
  issues: string[];
  requiredCones: number;
  requiredBarriers: number;
  requiredWarningSigns: number;
}

// ─────────────────────── Pure Zero-Dependency Jalali Converter ───────────────────────

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - Math.trunc(a / b) * b;
}

function jalCal(jy: number): { leap: number; gy: number; march: number } {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jump = 0;
  for (let i = 1; i < breaks.length; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): JalaliDate {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function isJalaliLeapYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function gregorianToJalali(date: Date): JalaliDate {
  return d2j(g2d(date.getFullYear(), date.getMonth() + 1, date.getDate()));
}

export function jalaliToGregorian(j: JalaliDate): Date {
  const g = d2g(j2d(j.jy, j.jm, j.jd));
  return new Date(g.gy, g.gm - 1, g.gd, 0, 0, 0, 0);
}

/** Converts JS Date weekday (0=Sun..6=Sat) to Iranian weekday (0=Sat..6=Fri) */
export function getIranWeekday(date: Date): IranWeekday {
  return ((date.getDay() + 1) % 7) as IranWeekday;
}

export function getJalaliWeekday(j: JalaliDate): IranWeekday {
  return getIranWeekday(jalaliToGregorian(j));
}

export function formatJalaliKey(j: JalaliDate): string {
  return `${j.jy}-${String(j.jm).padStart(2, '0')}-${String(j.jd).padStart(2, '0')}`;
}

export function formatJalaliDisplay(j: JalaliDate): string {
  return `${j.jd} ${JALALI_MONTH_NAMES[j.jm - 1] ?? ''} ${j.jy}`;
}

export function formatMinutesHHMM(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function compareJalali(a: JalaliDate, b: JalaliDate): number {
  return j2d(a.jy, a.jm, a.jd) - j2d(b.jy, b.jm, b.jd);
}

// ─────────────────────── Recurrence & Phase Evaluator ───────────────────────

export function doesEventOccurOnJalaliDate(rule: EventScheduleRule, j: JalaliDate): boolean {
  const key = formatJalaliKey(j);
  if (rule.exceptionDates?.includes(key)) return false;

  const targetD = j2d(j.jy, j.jm, j.jd);
  const startD = j2d(rule.startJalali.jy, rule.startJalali.jm, rule.startJalali.jd);
  const endD = rule.endJalali ? j2d(rule.endJalali.jy, rule.endJalali.jm, rule.endJalali.jd) : undefined;

  if (rule.mode === 'once') {
    return targetD === startD;
  }

  if (rule.mode === 'lunar_custom') {
    return (rule.explicitJalaliDates ?? []).some((d) => formatJalaliKey(d) === key);
  }

  if (rule.mode === 'multi_day_range') {
    if (endD === undefined) return targetD === startD;
    return targetD >= startD && targetD <= endD;
  }

  if (rule.mode === 'jalali_annual') {
    // Handles cross-year Nowruz ranges (e.g. 12/25 -> 01/15)
    const startMD = rule.startJalali.jm * 100 + rule.startJalali.jd;
    const endMD = rule.endJalali ? rule.endJalali.jm * 100 + rule.endJalali.jd : startMD;
    const curMD = j.jm * 100 + j.jd;
    if (startMD <= endMD) return curMD >= startMD && curMD <= endMD;
    return curMD >= startMD || curMD <= endMD;
  }

  // weekly recurrence
  if (targetD < startD) return false;
  if (endD !== undefined && targetD > endD) return false;
  const wk = getJalaliWeekday(j);
  const days = rule.daysOfWeek ?? [];
  if (!days.includes(wk)) return false;
  const interval = Math.max(1, Math.trunc(rule.interval ?? 1));
  if (interval > 1) {
    const weeksSince = Math.floor((targetD - startD) / 7);
    if (weeksSince % interval !== 0) return false;
  }
  return true;
}

export function evaluateEventAtDate(event: ScheduledTrafficEvent, when: Date): EvaluatedEventState {
  const j = gregorianToJalali(when);
  const nowMin = when.getHours() * 60 + when.getMinutes();
  const r = event.schedule;

  const overnight = r.endMin <= r.startMin;
  const durationMin = overnight ? 1440 - r.startMin + r.endMin : r.endMin - r.startMin;

  // Check if current minute falls inside today's occurrence OR tail of yesterday's overnight occurrence
  const computeOffset = (occursToday: boolean, occursYesterday: boolean): number | null => {
    if (occursToday) {
      const d = nowMin - r.startMin;
      if (d >= -r.preClearMin && d <= durationMin + r.teardownMin) return d;
    }
    if (overnight && occursYesterday) {
      const d = 1440 - r.startMin + nowMin;
      if (d <= durationMin + r.teardownMin) return d;
    }
    return null;
  };

  const prev = new Date(when.getTime() - 86_400_000);
  const offset = computeOffset(
    doesEventOccurOnJalaliDate(r, j),
    doesEventOccurOnJalaliDate(r, gregorianToJalali(prev)),
  );

  if (offset === null) {
    return {
      eventId: event.id,
      title: event.title,
      archetype: event.archetype,
      phase: 'inactive',
      activeEdgeIds: [],
      preClearEdgeIds: [],
      vmsMessage: '',
      effectiveDemandMultiplier: 1,
    };
  }

  let phase: EventPhase = 'active';
  if (offset < 0) phase = 'pre_clear';
  else if (offset > durationMin) phase = 'teardown';

  // Moving procession rolling window across orderedEdgeIds
  let activeEdgeIds = event.edgeIds;
  if (phase === 'active' && event.archetype === 'moving_procession' && event.edgeIds.length > 1) {
    const progress = Math.max(0, Math.min(1, offset / Math.max(1, durationMin)));
    const win = Math.max(1, Math.min(event.edgeIds.length, event.windowEdgeCount ?? 2));
    const headIdx = Math.min(event.edgeIds.length - 1, Math.floor(progress * event.edgeIds.length));
    const startIdx = Math.max(0, headIdx - win + 1);
    activeEdgeIds = event.edgeIds.slice(startIdx, headIdx + 1);
  }

  // Directional plan ingress/egress flip halfway through event
  let directionMode: 'ingress' | 'egress_reverse' | undefined;
  if (event.archetype === 'directional_plan' && phase === 'active') {
    directionMode = offset >= durationMin * 0.55 ? 'egress_reverse' : 'ingress';
  }

  const shortTag = EVENT_ARCHETYPE_META[event.archetype].shortTag;
  const vmsMessage =
    phase === 'pre_clear'
      ? `آماده‌باش ${event.title}: پارک ممنوع از ${formatMinutesHHMM(r.startMin)}`
      : phase === 'teardown'
      ? `پایان ${event.title}: بازگشایی تدریجی و نظافت`
      : directionMode === 'egress_reverse'
      ? `${event.title}: خروج یک‌طرفه فعال`
      : event.archetype === 'pedestrian_surge'
      ? `${event.title}: ازدحام عابر — از پارکینگ حاشیه‌ای استفاده کنید`
      : `${shortTag} فعال: ${event.title} (${formatMinutesHHMM(r.startMin)}-${formatMinutesHHMM(r.endMin)})`;

  return {
    eventId: event.id,
    title: event.title,
    archetype: event.archetype,
    phase,
    activeEdgeIds: phase === 'active' || phase === 'teardown' ? activeEdgeIds : [],
    preClearEdgeIds: phase === 'pre_clear' ? event.edgeIds : [],
    directionMode,
    vmsMessage,
    effectiveDemandMultiplier: phase === 'active' && event.archetype === 'pedestrian_surge' ? (event.demandMultiplier ?? 1.55) : 1,
  };
}

/** Lists upcoming occurrence Jalali dates within `horizonDays` starting from `fromDate` */
export function listUpcomingOccurrences(
  rule: EventScheduleRule,
  fromDate: Date,
  horizonDays = 30,
  maxItems = 8,
): JalaliDate[] {
  const out: JalaliDate[] = [];
  for (let i = 0; i < horizonDays && out.length < maxItems; i++) {
    const d = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate() + i);
    const j = gregorianToJalali(d);
    if (doesEventOccurOnJalaliDate(rule, j)) out.push(j);
  }
  return out;
}

// ─────────────────────── Conflict, Corridor & BOQ Checker ───────────────────────

export function checkScheduledEventConflicts(
  event: ScheduledTrafficEvent,
  allEvents: ScheduledTrafficEvent[],
  edgesWithWorkZones: Set<string>,
  transitEdgeIds: Set<string>,
): EventConflictReport {
  const issues: string[] = [];
  let severity: EventConflictReport['severity'] = 'ok';
  const bump = (s: 'warn' | 'critical') => {
    if (s === 'critical' || severity === 'ok') severity = s;
  };

  if (event.emergencyCorridorM < 3.5) {
    issues.push(`عرض کریدور امدادی (${event.emergencyCorridorM}m) کمتر از حداقل ۳.۵ متر آتش‌نشانی است.`);
    bump('critical');
  }

  for (const eId of event.edgeIds) {
    if (edgesWithWorkZones.has(eId)) {
      issues.push(`تداخل معبر ${eId} با کارگاه حفاری/عمرانی فعال.`);
      bump('critical');
    }
    if (transitEdgeIds.has(eId) && event.archetype !== 'pedestrian_surge') {
      issues.push(`تداخل معبر ${eId} با مسیر حمل‌ونقل همگانی (نیاز به ایستگاه موقت/شاتل).`);
      bump('warn');
    }
  }

  // Check overlapping schedule & shared edges against other events
  const horizon = listUpcomingOccurrences(event.schedule, jalaliToGregorian(event.schedule.startJalali), 14, 14);
  for (const other of allEvents) {
    if (other.id === event.id) continue;
    const shared = event.edgeIds.filter((x) => other.edgeIds.includes(x));
    if (shared.length === 0) continue;
    const sameDay = horizon.some((j) => doesEventOccurOnJalaliDate(other.schedule, j));
    if (!sameDay) continue;
    const timeOverlap =
      Math.max(event.schedule.startMin, other.schedule.startMin) <
      Math.min(
        event.schedule.endMin <= event.schedule.startMin ? event.schedule.endMin + 1440 : event.schedule.endMin,
        other.schedule.endMin <= other.schedule.startMin ? other.schedule.endMin + 1440 : other.schedule.endMin,
      );
    if (timeOverlap) {
      issues.push(`تداخل زمانی و مکانی با رویداد «${other.title}» روی معبر ${shared.join('، ')}.`);
      bump('critical');
    }
  }

  const edgeCount = Math.max(1, event.edgeIds.length);
  return {
    eventId: event.id,
    title: event.title,
    severity,
    issues,
    requiredCones: event.archetype === 'pedestrian_surge' ? edgeCount * 10 : edgeCount * 18,
    requiredBarriers: event.archetype === 'static_road_closure' || event.archetype === 'directional_plan' ? edgeCount * 6 : edgeCount * 2,
    requiredWarningSigns: edgeCount * 2 + (event.detourEdgeIds?.length ?? 0),
  };
}

// ─────────────────────── 7 Ready-to-Use Shiraz Event Presets ───────────────────────

export function buildEventPreset(
  preset: ScheduledEventArchetype,
  edgeIds: string[],
  baseDate: JalaliDate = gregorianToJalali(new Date()),
): ScheduledTrafficEvent {
  const id = `evt_${Date.now().toString(36)}_${preset.slice(0, 4)}`;
  const target = edgeIds.slice(0, 3);
  switch (preset) {
    case 'static_road_closure':
      return {
        id,
        title: 'بازار هفتگی / شب‌بازار معبر',
        archetype: 'static_road_closure',
        edgeIds: target,
        schedule: {
          mode: 'weekly',
          interval: 1,
          daysOfWeek: [5], // پنج‌شنبه
          startJalali: baseDate,
          startMin: 18 * 60,
          endMin: 23 * 60 + 30,
          preClearMin: 90,
          teardownMin: 45,
        },
        emergencyCorridorM: 3.5,
        approvalState: 'published',
        classification: 'public',
      };
    case 'moving_procession':
      return {
        id,
        title: 'دسته عزاداری محرم (مسیر موجی)',
        archetype: 'moving_procession',
        edgeIds: target,
        schedule: {
          mode: 'lunar_custom',
          startJalali: baseDate,
          explicitJalaliDates: [baseDate],
          startMin: 19 * 60 + 30,
          endMin: 22 * 60 + 30,
          preClearMin: 60,
          teardownMin: 30,
        },
        processionSpeedKmh: 2.8,
        windowEdgeCount: 2,
        emergencyCorridorM: 4.0,
        approvalState: 'published',
        classification: 'public',
      };
    case 'pedestrian_surge':
      return {
        id,
        title: 'شب‌بازار پیاده‌راه (موج عابر و پارک)',
        archetype: 'pedestrian_surge',
        edgeIds: target.slice(0, 1),
        schedule: {
          mode: 'weekly',
          interval: 1,
          daysOfWeek: [4, 5], // چهارشنبه و پنج‌شنبه
          startJalali: baseDate,
          startMin: 19 * 60,
          endMin: 23 * 60,
          preClearMin: 30,
          teardownMin: 30,
        },
        surgeRadiusM: 350,
        demandMultiplier: 1.65,
        emergencyCorridorM: 4.5,
        approvalState: 'published',
        classification: 'public',
      };
    case 'directional_plan':
      return {
        id,
        title: 'طرح ترافیکی نماز جمعه (مسیر مصلا)',
        archetype: 'directional_plan',
        edgeIds: target,
        schedule: {
          mode: 'weekly',
          interval: 1,
          daysOfWeek: [6], // جمعه
          startJalali: baseDate,
          startMin: 10 * 60,
          endMin: 14 * 60,
          preClearMin: 60,
          teardownMin: 30,
        },
        emergencyCorridorM: 3.8,
        approvalState: 'published',
        classification: 'public',
      };
    case 'seasonal_override':
      return {
        id,
        title: 'طرح یک‌طرفه عید نوروز (حافظیه/سعدیه)',
        archetype: 'seasonal_override',
        edgeIds: target,
        schedule: {
          mode: 'jalali_annual',
          startJalali: { jy: baseDate.jy, jm: 12, jd: 25 },
          endJalali: { jy: baseDate.jy + 1, jm: 1, jd: 15 },
          startMin: 8 * 60,
          endMin: 23 * 60,
          preClearMin: 60,
          teardownMin: 30,
        },
        emergencyCorridorM: 4.0,
        approvalState: 'published',
        classification: 'public',
      };
    case 'promo_cultural_zone':
      return {
        id,
        title: 'رویداد فرهنگی و غرفه تبلیغاتی',
        archetype: 'promo_cultural_zone',
        edgeIds: target.slice(0, 1),
        schedule: {
          mode: 'multi_day_range',
          startJalali: baseDate,
          endJalali: {
            jy: baseDate.jy,
            jm: baseDate.jm,
            jd: Math.min(jalaliMonthLength(baseDate.jy, baseDate.jm), baseDate.jd + 2),
          },
          startMin: 16 * 60,
          endMin: 22 * 60,
          preClearMin: 45,
          teardownMin: 30,
        },
        demandMultiplier: 1.35,
        emergencyCorridorM: 3.5,
        approvalState: 'draft',
        classification: 'internal_shared',
      };
    case 'reversible_tidal':
      return {
        id,
        title: 'لاین معکوس مناسبتی (Tidal Flow)',
        archetype: 'reversible_tidal',
        edgeIds: target.slice(0, 1),
        schedule: {
          mode: 'weekly',
          interval: 1,
          daysOfWeek: [5, 6],
          startJalali: baseDate,
          startMin: 17 * 60,
          endMin: 21 * 60,
          preClearMin: 45,
          teardownMin: 20,
        },
        emergencyCorridorM: 3.6,
        approvalState: 'engineering_ok',
        classification: 'internal_shared',
      };
  }
}
