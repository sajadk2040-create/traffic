import { getReporterTrustScore } from './crowdReports';
import { findNearestAvailableParking } from './smartParking';
import type { CrowdReportRecord, ShirazNetwork } from './types';

export type UrbanFrictionKind =
  | 'street_vendor_encroachment'
  | 'shop_repair_sidewalk'
  | 'clinic_parking_spillover'
  | 'alley_gate_closure';

export type AlleyGateLegality = 'authorized_pass' | 'unauthorized_illegal' | 'emergency_risk';

export interface UrbanFrictionCase {
  id: string;
  kind: UrbanFrictionKind;
  edgeId: string;
  title: string;
  active: boolean;
  severity: 'low' | 'medium' | 'high';
  /** Active hour window [0..23] (wraps midnight when start > end) */
  peakStartHour: number;
  peakEndHour: number;
  /** Physical width stolen from curb/sidewalk (meters) */
  encroachedWidthM: number;
  /** Remaining clear pedestrian sidewalk width (meters); < 1.2m forces pedestrians into roadway */
  sidewalkClearM: number;
  /** Clinic / hospital parking supply vs estimated peak demand */
  parkingSupply?: number;
  parkingDemand?: number;
  /** Alley gate legality & emergency vehicle pass capability */
  gateLegality?: AlleyGateLegality;
  hasEmergencyPass?: boolean;
  note?: string;
  createdAtIso: string;
}

export const URBAN_FRICTION_META: Record<
  UrbanFrictionKind,
  {
    label: string;
    shortBadge: string;
    color: string;
    emoji: string;
    defaultStartHour: number;
    defaultEndHour: number;
    defaultEncroachedM: number;
    defaultSidewalkClearM: number;
    agency: string;
    mitigation: string;
  }
> = {
  street_vendor_encroachment: {
    label: 'سد معبر بارفروشان / وانت‌بار / دستفروش',
    shortBadge: 'بارفروش',
    color: '#ea580c',
    emoji: '🧺',
    defaultStartHour: 8,
    defaultEndHour: 22,
    defaultEncroachedM: 2.6,
    defaultSidewalkClearM: 0.9,
    agency: 'سامانه ۱۳۷ / سد معبر شهرداری',
    mitigation: 'ایجاد غرفه زمان‌بندی‌شده محله‌ای، خط‌کشی محدوده ممنوعیت توقف وانت‌بار و گشت ۱۳۷',
  },
  shop_repair_sidewalk: {
    label: 'مغازه / تعمیرگاه (اشغال پیاده‌راه و ورود عابر به خیابان)',
    shortBadge: 'اشغال پیاده‌راه',
    color: '#7e22ce',
    emoji: '🔧',
    defaultStartHour: 8,
    defaultEndHour: 21,
    defaultEncroachedM: 2.2,
    defaultSidewalkClearM: 0.5,
    agency: 'شهرداری منطقه + پلیس راهور (۱۱۰)',
    mitigation: 'نصب بولارد/گاردریل پیاده‌راه، اخطار و پلمب کاربری غیرمجاز تعمیرگاه و ایجاد پارکینگ حاشیه کوتاه‌مدت',
  },
  clinic_parking_spillover: {
    label: 'مرکز درمانی / کلینیک فاقد پارکینگ (پارک دوبل و انسداد کوچه)',
    shortBadge: 'درمانی دوبل',
    color: '#be123c',
    emoji: '🏥',
    defaultStartHour: 9,
    defaultEndHour: 21,
    defaultEncroachedM: 3.1,
    defaultSidewalkClearM: 1.4,
    agency: 'معاونت حمل‌ونقل + مدیریت بحران و اورژانس ۱۱۵',
    mitigation: 'تعریف خلیج پیاده/سوارشدن ۱۰ دقیقه‌ای (Drop-off)، پارکینگ اقماری با شاتل، محدودیت پارک دوبل و مسیر ویژه آمبولانس',
  },
  alley_gate_closure: {
    label: 'گیت ورود و خروج محلی / مسدودسازی کوچه',
    shortBadge: 'گیت کوچه',
    color: '#334155',
    emoji: '🚧',
    defaultStartHour: 0,
    defaultEndHour: 23,
    defaultEncroachedM: 3.5,
    defaultSidewalkClearM: 1.2,
    agency: 'شهرداری + آتش‌نشانی ۱۲۵ + اورژانس ۱۱۵',
    mitigation: 'بررسی مجوز قانونی، جمع‌آوری گیت‌های غیرمجاز یا الزام به قفل اضطراری یکپارچه آتش‌نشانی/اورژانس و کارت تردد ساکنین',
  },
};

function hourInWindow(hour: number, start: number, end: number): boolean {
  const h = ((Math.round(hour) % 24) + 24) % 24;
  if (start === 0 && end >= 23) return true;
  if (start <= end) return h >= start && h <= end;
  return h >= start || h <= end;
}

export interface EdgeFrictionImpact {
  speedFactor: number;
  effectiveLaneLossM: number;
  pedInRoadRiskMult: number;
  ambulanceBlocked: boolean;
  fireAccessDelayMin: number;
  activeCases: UrbanFrictionCase[];
}

/**
 * Computes real-time physics & safety impact of active urban friction cases on an edge.
 * Early-exits with zero overhead when `net.urbanFrictionCases` is empty.
 */
export function computeEdgeFrictionImpact(
  net: ShirazNetwork,
  edgeId: string,
  hourOfDay = 12,
): EdgeFrictionImpact {
  const map = net.urbanFrictionCases;
  if (!map) {
    return {
      speedFactor: 1,
      effectiveLaneLossM: 0,
      pedInRoadRiskMult: 1,
      ambulanceBlocked: false,
      fireAccessDelayMin: 0,
      activeCases: [],
    };
  }

  let speedFactor = 1;
  let effectiveLaneLossM = 0;
  let pedInRoadRiskMult = 1;
  let ambulanceBlocked = false;
  let fireAccessDelayMin = 0;
  const activeCases: UrbanFrictionCase[] = [];

  for (const c of Object.values(map)) {
    if (!c.active || c.edgeId !== edgeId) continue;
    if (!hourInWindow(hourOfDay, c.peakStartHour, c.peakEndHour)) continue;
    activeCases.push(c);

    const sevMult = c.severity === 'high' ? 1.0 : c.severity === 'medium' ? 0.72 : 0.45;
    effectiveLaneLossM += c.encroachedWidthM * sevMult;

    if (c.kind === 'street_vendor_encroachment') {
      speedFactor = Math.min(speedFactor, 1 - 0.36 * sevMult);
      if (c.sidewalkClearM < 1.2) {
        pedInRoadRiskMult = Math.max(pedInRoadRiskMult, 1 + 1.9 * sevMult);
      }
    } else if (c.kind === 'shop_repair_sidewalk') {
      speedFactor = Math.min(speedFactor, 1 - 0.25 * sevMult);
      // Blocked sidewalk forces pedestrians directly into live carriageway
      const clearPenalty = c.sidewalkClearM < 0.8 ? 3.2 : c.sidewalkClearM < 1.2 ? 2.1 : 1.2;
      pedInRoadRiskMult = Math.max(pedInRoadRiskMult, 1 + clearPenalty * sevMult);
    } else if (c.kind === 'clinic_parking_spillover') {
      const deficit = Math.max(0, (c.parkingDemand ?? 40) - (c.parkingSupply ?? 0));
      const defFactor = Math.min(1, deficit / 45);
      speedFactor = Math.min(speedFactor, 1 - (0.28 + 0.24 * defFactor) * sevMult);
      pedInRoadRiskMult = Math.max(pedInRoadRiskMult, 1 + 1.4 * sevMult);
      if (deficit >= 25 || c.severity === 'high') {
        ambulanceBlocked = true;
        fireAccessDelayMin = Math.max(fireAccessDelayMin, Number((1.5 + 3.5 * defFactor).toFixed(1)));
      }
    } else if (c.kind === 'alley_gate_closure') {
      speedFactor = Math.min(speedFactor, c.hasEmergencyPass ? 0.42 : 0.18);
      if (!c.hasEmergencyPass || c.gateLegality === 'unauthorized_illegal' || c.gateLegality === 'emergency_risk') {
        ambulanceBlocked = true;
        fireAccessDelayMin = Math.max(fireAccessDelayMin, c.gateLegality === 'unauthorized_illegal' ? 4.8 : 2.6);
      }
    }
  }

  return {
    speedFactor: Number(Math.max(0.18, speedFactor).toFixed(2)),
    effectiveLaneLossM: Number(Math.min(6.0, effectiveLaneLossM).toFixed(2)),
    pedInRoadRiskMult: Number(Math.min(4.5, pedInRoadRiskMult).toFixed(2)),
    ambulanceBlocked,
    fireAccessDelayMin,
    activeCases,
  };
}

export interface FrictionConsensusItem {
  category: 'street_vendor' | 'repair_sidewalk' | 'clinic_double_park' | 'alley_gate';
  x: number;
  y: number;
  reportCount: number;
  uniqueReporters: number;
  upvotesTotal: number;
  downvotesTotal: number;
  resolvedByCrowd: boolean;
  confidencePct: number;
  dispatchAction: 'none' | 'verify' | 'dispatch_137' | 'dispatch_police_110' | 'dispatch_ems_warning';
  actionLabel: string;
}

const FRICTION_CATS = new Set(['street_vendor', 'repair_sidewalk', 'clinic_double_park', 'alley_gate']);

/**
 * Aggregates crowdsourced navigator reports for vendors/repair shops/clinics/gates,
 * applying anti-spam unique-reporter checks, trust scores, and live upvotes/downvotes ("هنوز هست؟ / رفع شد")!
 */
export function computeCrowdFrictionConsensus(
  reports: CrowdReportRecord[],
  clusterRadiusM = 85,
  nowMs = Date.now(),
): FrictionConsensusItem[] {
  const relevant = reports.filter(
    (r) => FRICTION_CATS.has(r.category) && nowMs - r.createdAtMs <= 72 * 3_600_000,
  );
  const clusters: Array<{
    cat: FrictionConsensusItem['category'];
    xs: number[];
    ys: number[];
    reporters: Set<string>;
    trustSum: number;
    count: number;
    upvotes: number;
    downvotes: number;
  }> = [];

  for (const r of relevant) {
    const cat = r.category as FrictionConsensusItem['category'];
    let hit = clusters.find((cl) => {
      if (cl.cat !== cat) return false;
      const cx = cl.xs.reduce((a, b) => a + b, 0) / cl.xs.length;
      const cy = cl.ys.reduce((a, b) => a + b, 0) / cl.ys.length;
      return Math.hypot(r.x - cx, r.y - cy) <= clusterRadiusM;
    });
    if (!hit) {
      hit = { cat, xs: [], ys: [], reporters: new Set(), trustSum: 0, count: 0, upvotes: 0, downvotes: 0 };
      clusters.push(hit);
    }
    hit.xs.push(r.x);
    hit.ys.push(r.y);
    if (!hit.reporters.has(r.reporterId)) {
      hit.reporters.add(r.reporterId);
      hit.trustSum += getReporterTrustScore(r.reporterId);
    }
    hit.upvotes += r.upvotes ?? 0;
    hit.downvotes += r.downvotes ?? 0;
    hit.count++;
  }

  return clusters.map((cl) => {
    const x = Math.round(cl.xs.reduce((a, b) => a + b, 0) / cl.xs.length);
    const y = Math.round(cl.ys.reduce((a, b) => a + b, 0) / cl.ys.length);
    const uniqueReporters = cl.reporters.size;
    const resolvedByCrowd = cl.downvotes >= 2 && cl.downvotes > cl.upvotes;
    const netVoteAdj = (cl.upvotes * 0.25 - cl.downvotes * 0.45);
    const rawConf = Math.round(((cl.trustSum + netVoteAdj) / 2.2) * 100);
    const confidencePct = resolvedByCrowd ? 0 : Math.max(5, Math.min(99, rawConf));

    let dispatchAction: FrictionConsensusItem['dispatchAction'] = 'verify';
    let actionLabel = 'در انتظار تأیید دومین کاربر (ضد گزارش جعلی)';
    if (resolvedByCrowd) {
      dispatchAction = 'none';
      actionLabel = 'رفع‌شده توسط رانندگان (انقضای زودهنگام)';
    } else if (confidencePct >= 65 || (uniqueReporters >= 3 && cl.downvotes === 0)) {
      if (cl.cat === 'street_vendor') {
        dispatchAction = 'dispatch_137';
        actionLabel = 'ارجاع خودکار به سامانه ۱۳۷ (رفع سد معبر)';
      } else if (cl.cat === 'repair_sidewalk') {
        dispatchAction = 'dispatch_137';
        actionLabel = 'اعزام گشت ۱۳۷ + اخطار انسداد پیاده‌راه';
      } else if (cl.cat === 'clinic_double_park') {
        dispatchAction = 'dispatch_ems_warning';
        actionLabel = 'هشدار راهور (۱۱۰) + اولویت مسیر آمبولانس';
      } else {
        dispatchAction = 'dispatch_police_110';
        actionLabel = 'بررسی مجوز گیت محلی و دسترسی آتش‌نشانی';
      }
    } else if (uniqueReporters === 1 && confidencePct < 35) {
      dispatchAction = 'none';
      actionLabel = 'اطمینان پایین — صرفاً هشدار نرم درون مسیریاب';
    }

    return {
      category: cl.cat,
      x,
      y,
      reportCount: cl.count,
      uniqueReporters,
      upvotesTotal: cl.upvotes,
      downvotesTotal: cl.downvotes,
      resolvedByCrowd,
      confidencePct,
      dispatchAction,
      actionLabel,
    };
  });
}

export interface UrbanFrictionAudit {
  totalCases: number;
  activeNowCount: number;
  pedestrianHazardCount: number;
  ambulanceBlockedCount: number;
  illegalGateCount: number;
  totalClinicParkingDeficit: number;
  avgFireDelayMin: number;
  recommendations: Array<{ caseId: string; edgeId: string; edgeName: string; title: string; agency: string; action: string; priority: 'critical' | 'high' | 'medium' }>;
}

export function auditUrbanFrictionCity(net: ShirazNetwork, hourOfDay = 12): UrbanFrictionAudit {
  const cases = Object.values(net.urbanFrictionCases ?? {});
  let activeNowCount = 0;
  let pedestrianHazardCount = 0;
  let ambulanceBlockedCount = 0;
  let illegalGateCount = 0;
  let totalClinicParkingDeficit = 0;
  let fireDelaySum = 0;
  let fireDelayCnt = 0;
  const recommendations: UrbanFrictionAudit['recommendations'] = [];

  for (const c of cases) {
    if (!c.active) continue;
    const isNow = hourInWindow(hourOfDay, c.peakStartHour, c.peakEndHour);
    if (isNow) activeNowCount++;
    const meta = URBAN_FRICTION_META[c.kind];
    const edgeName = net.edges[c.edgeId]?.name || c.edgeId;

    if (c.sidewalkClearM < 1.2) pedestrianHazardCount++;
    const impact = computeEdgeFrictionImpact(net, c.edgeId, c.peakStartHour);
    if (impact.ambulanceBlocked) ambulanceBlockedCount++;
    if (impact.fireAccessDelayMin > 0) {
      fireDelaySum += impact.fireAccessDelayMin;
      fireDelayCnt++;
    }
    if (c.kind === 'clinic_parking_spillover') {
      totalClinicParkingDeficit += Math.max(0, (c.parkingDemand ?? 0) - (c.parkingSupply ?? 0));
    }
    if (c.kind === 'alley_gate_closure' && c.gateLegality === 'unauthorized_illegal') {
      illegalGateCount++;
    }

    const priority: 'critical' | 'high' | 'medium' =
      impact.ambulanceBlocked || c.sidewalkClearM < 0.7 || c.gateLegality === 'unauthorized_illegal'
        ? 'critical'
        : c.severity === 'high'
        ? 'high'
        : 'medium';

    recommendations.push({
      caseId: c.id,
      edgeId: c.edgeId,
      edgeName,
      title: c.title,
      agency: meta.agency,
      action: meta.mitigation,
      priority,
    });
  }

  return {
    totalCases: cases.length,
    activeNowCount,
    pedestrianHazardCount,
    ambulanceBlockedCount,
    illegalGateCount,
    totalClinicParkingDeficit,
    avgFireDelayMin: fireDelayCnt > 0 ? Number((fireDelaySum / fireDelayCnt).toFixed(1)) : 0,
    recommendations,
  };
}

/** 1-click Shiraz demo seeding covering all 4 authentic urban friction types on real edges */
export function seedDemoUrbanFriction(net: ShirazNetwork): number {
  const edgeIds = Object.keys(net.edges);
  if (edgeIds.length === 0) return 0;
  if (!net.urbanFrictionCases) net.urbanFrictionCases = {};
  const pick = (i: number) => edgeIds[i % edgeIds.length];
  const nowIso = new Date().toISOString();

  const demos: UrbanFrictionCase[] = [
    {
      id: 'uf_demo_vendor',
      kind: 'street_vendor_encroachment',
      edgeId: pick(0),
      title: 'سد معبر وانت‌بار میوه و بساط پیاده‌راه',
      active: true,
      severity: 'high',
      peakStartHour: 8,
      peakEndHour: 22,
      encroachedWidthM: 2.6,
      sidewalkClearM: 0.8,
      note: 'بارفروشی حاشیه معبر و اجبار عابران به ورود به لاین کندرو',
      createdAtIso: nowIso,
    },
    {
      id: 'uf_demo_repair',
      kind: 'shop_repair_sidewalk',
      edgeId: pick(1),
      title: 'تعمیرگاه و پارک خودرو روی پیاده‌راه',
      active: true,
      severity: 'high',
      peakStartHour: 8,
      peakEndHour: 21,
      encroachedWidthM: 2.3,
      sidewalkClearM: 0.4,
      note: 'مسدود شدن کامل پیاده‌رو و ریسک بالای برخورد عابر با خودرو',
      createdAtIso: nowIso,
    },
    {
      id: 'uf_demo_clinic',
      kind: 'clinic_parking_spillover',
      edgeId: pick(2),
      title: 'مجموعه کلینیک و مطب فاقد پارکینگ (پارک دوبل)',
      active: true,
      severity: 'high',
      peakStartHour: 9,
      peakEndHour: 21,
      encroachedWidthM: 3.1,
      sidewalkClearM: 1.4,
      parkingSupply: 8,
      parkingDemand: 65,
      note: 'کمبود شدید پارکینگ در ساعات ویزیت عصر و انسداد مسیر آمبولانس',
      createdAtIso: nowIso,
    },
    {
      id: 'uf_demo_gate',
      kind: 'alley_gate_closure',
      edgeId: pick(3),
      title: 'گیت ورود/خروج محلی بدون کارت تردد اضطراری',
      active: true,
      severity: 'high',
      peakStartHour: 0,
      peakEndHour: 23,
      encroachedWidthM: 3.5,
      sidewalkClearM: 1.2,
      gateLegality: 'unauthorized_illegal',
      hasEmergencyPass: false,
      note: 'ایجاد تأخیر ۴.۸ دقیقه‌ای برای خودروهای آتش‌نشانی و اورژانس',
      createdAtIso: nowIso,
    },
  ];

  let added = 0;
  for (const d of demos) {
    if (!net.urbanFrictionCases[d.id]) {
      net.urbanFrictionCases[d.id] = d;
      added++;
    }
  }
  return added;
}

export interface NearbyFrictionPrompt {
  report: CrowdReportRecord;
  distM: number;
  label: string;
  emoji: string;
}

/** Finds the closest active friction crowd report within `maxDistM` for in-navigation "Still there? / Resolved" prompt */
export function findNearbyFrictionPrompt(
  reports: CrowdReportRecord[] | undefined,
  pos: { x: number; y: number } | null | undefined,
  dismissedIds: Set<string>,
  maxDistM = 95,
  nowMs = Date.now(),
): NearbyFrictionPrompt | null {
  if (!reports?.length || !pos) return null;
  const resolvedClusters = computeCrowdFrictionConsensus(reports, 85, nowMs).filter(
    (cl) => cl.resolvedByCrowd,
  );
  let best: NearbyFrictionPrompt | null = null;
  for (const r of reports) {
    if (!FRICTION_CATS.has(r.category)) continue;
    if (dismissedIds.has(r.id)) continue;
    if ((r.downvotes ?? 0) >= 2 && (r.downvotes ?? 0) > (r.upvotes ?? 0)) continue;
    if (resolvedClusters.some((cl) => cl.category === r.category && Math.hypot(cl.x - r.x, cl.y - r.y) <= 90)) continue;
    if (nowMs - r.createdAtMs > 24 * 3_600_000) continue;
    const d = Math.hypot(r.x - pos.x, r.y - pos.y);
    if (d > maxDistM) continue;
    if (!best || d < best.distM) {
      const lbl =
        r.category === 'street_vendor'
          ? 'سد معبر بارفروش'
          : r.category === 'repair_sidewalk'
          ? 'تعمیرگاه روی پیاده‌راه'
          : r.category === 'clinic_double_park'
          ? 'پارک دوبل مرکز درمانی'
          : 'گیت / انسداد کوچه';
      const em =
        r.category === 'street_vendor'
          ? '🧺'
          : r.category === 'repair_sidewalk'
          ? '🔧'
          : r.category === 'clinic_double_park'
          ? '🏥'
          : '🚧';
      best = { report: r, distM: Math.round(d), label: lbl, emoji: em };
    }
  }
  return best;
}

export interface AlternativeParkingSuggestion {
  name: string;
  x: number;
  y: number;
  distM: number;
  walkMin: number;
  freeSpots?: number;
}

/**
 * Checks whether a point is near a clinic/hospital parking spillover case and returns
 * the closest public parking garage / lot building with estimated walking minutes.
 */
export function findClinicParkingAlert(
  net: ShirazNetwork,
  dest: { x: number; y: number } | null | undefined,
  maxAlertDistM = 180,
): { clinicTitle: string; deficit: number; suggestion: AlternativeParkingSuggestion | null } | null {
  if (!dest || !net.urbanFrictionCases) return null;
  let matched: UrbanFrictionCase | null = null;
  for (const uf of Object.values(net.urbanFrictionCases)) {
    if (!uf.active || uf.kind !== 'clinic_parking_spillover') continue;
    const ed = net.edges[uf.edgeId];
    if (!ed) continue;
    const mx = ed.cx ?? ((net.nodes[ed.fromNodeId]?.x ?? 0) + (net.nodes[ed.toNodeId]?.x ?? 0)) / 2;
    const my = ed.cy ?? ((net.nodes[ed.fromNodeId]?.y ?? 0) + (net.nodes[ed.toNodeId]?.y ?? 0)) / 2;
    if (Math.hypot(mx - dest.x, my - dest.y) <= maxAlertDistM) {
      matched = uf;
      break;
    }
  }
  if (!matched) return null;

  const deficit = Math.max(0, (matched.parkingDemand ?? 45) - (matched.parkingSupply ?? 0));
  const smartHits = findNearestAvailableParking(net, dest.x, dest.y, 1100);
  if (smartHits.length > 0) {
    const h = smartHits[0];
    return {
      clinicTitle: matched.title,
      deficit,
      suggestion: {
        name: `${h.facility.name} (${h.facility.availableSpaces} جای آزاد)`,
        x: h.facility.x,
        y: h.facility.y,
        distM: h.distM,
        walkMin: h.walkMin,
        freeSpots: h.facility.availableSpaces,
      },
    };
  }
  return { clinicTitle: matched.title, deficit, suggestion: null };
}

