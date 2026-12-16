import { estimateQuickWorkItem } from './boqEstimator';
import { getActiveOrgRole, hasCapability } from './orgRbac';
import type {
  ChangeCardKind,
  ChangeCardStatus,
  OrgRoleId,
  RoadChangeCard,
  ShirazNetwork,
} from './types';

export const CHANGE_CARD_KIND_META: Record<
  ChangeCardKind,
  { label: string; defaultCostM: number; delayPct: number; speedDelta: number; safetyDelta: number }
> = {
  widen: { label: 'تعریض / افزودن لاین', defaultCostM: 4200, delayPct: -18, speedDelta: 9, safetyDelta: 4 },
  oneway: { label: 'یک‌طرفه‌سازی معبر', defaultCostM: 280, delayPct: -12, speedDelta: 7, safetyDelta: 8 },
  bus_lane: { label: 'احداث خط ویژه اتوبوس', defaultCostM: 950, delayPct: -9, speedDelta: 5, safetyDelta: 6 },
  speed_limit: { label: 'اصلاح سقف سرعت', defaultCostM: 95, delayPct: 2, speedDelta: -5, safetyDelta: 14 },
  speed_bump: { label: 'آرام‌سازی / سرعت‌گیر', defaultCostM: 140, delayPct: 4, speedDelta: -6, safetyDelta: 18 },
  close_underpass: { label: 'انسداد اضطراری زیرگذر', defaultCostM: 60, delayPct: 22, speedDelta: -11, safetyDelta: 25 },
  median_cut: { label: 'اصلاح برش دوربرگردان', defaultCostM: 620, delayPct: -8, speedDelta: 4, safetyDelta: 12 },
};

export const CHANGE_CARD_STATUS_META: Record<ChangeCardStatus, { label: string; badgeCls: string }> = {
  draft: { label: 'پیش‌نویس', badgeCls: 'bg-slate-100 text-slate-700 border-slate-300' },
  pending_review: { label: 'در انتظار تصویب معاونت', badgeCls: 'bg-amber-100 text-amber-900 border-amber-300' },
  approved: { label: 'مصوب', badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  rejected: { label: 'ردشده', badgeCls: 'bg-rose-100 text-rose-900 border-rose-300' },
};

export function createChangeCard(
  net: ShirazNetwork,
  input: {
    title: string;
    kind: ChangeCardKind;
    edgeIds: string[];
    notes?: string;
    targetSpeedLimit?: number;
    deltaLanes?: number;
    submitForReview?: boolean;
  },
): RoadChangeCard {
  net.changeCards = net.changeCards ?? [];
  const meta = CHANGE_CARD_KIND_META[input.kind];
  let estMillion = meta.defaultCostM * Math.max(1, input.edgeIds.length);
  try {
    const q = estimateQuickWorkItem(
      input.kind === 'speed_bump'
        ? 'speed_bump_paint'
        : input.kind === 'bus_lane'
        ? 'plastic_bollard'
        : input.kind === 'median_cut'
        ? 'reflective_curb'
        : 'lane_marking_thermo',
      1,
    );
    if (q && q.grandTotalToman > 0) estMillion = Math.max(estMillion * 0.25, Math.round(q.grandTotalToman / 1_000_000));
  } catch {
    // Fallback to static engineering benchmark
  }

  const card: RoadChangeCard = {
    id: `cc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    title: input.title.trim() || meta.label,
    kind: input.kind,
    edgeIds: input.edgeIds.filter((id) => Boolean(net.edges[id])),
    proposerRole: getActiveOrgRole(net),
    status: input.submitForReview ? 'pending_review' : 'draft',
    previewActive: false,
    targetSpeedLimit: input.targetSpeedLimit,
    deltaLanes: input.deltaLanes ?? (input.kind === 'widen' ? 1 : 0),
    estimatedCostMillionToman: Math.round(estMillion),
    kpiDelta: {
      delayPct: meta.delayPct,
      speedDeltaKmh: meta.speedDelta,
      safetyScoreDelta: meta.safetyDelta,
    },
    notes: input.notes?.trim() ?? '',
    createdAtIso: new Date().toISOString(),
  };
  net.changeCards.unshift(card);
  return card;
}

/**
 * Reversibly toggles A/B Diff preview on the live network without losing baseline geometry!
 */
export function toggleChangeCardPreview(net: ShirazNetwork, cardId: string): boolean {
  const card = (net.changeCards ?? []).find((c) => c.id === cardId);
  if (!card) return false;

  if (card.previewActive) {
    // Revert exact baseline snapshot
    if (card.beforeSnapshot) {
      for (const [eid, snap] of Object.entries(card.beforeSnapshot)) {
        const e = net.edges[eid];
        if (!e) continue;
        e.speedLimit = snap.speedLimit;
        e.lanesForward = snap.lanesForward;
        e.lanesBackward = snap.lanesBackward;
        e.closed = snap.closed;
      }
    }
    card.previewActive = false;
    return false;
  }

  // Save baseline snapshot then apply proposal preview
  const snap: NonNullable<RoadChangeCard['beforeSnapshot']> = {};
  for (const eid of card.edgeIds) {
    const e = net.edges[eid];
    if (!e) continue;
    snap[eid] = {
      speedLimit: e.speedLimit,
      lanesForward: e.lanesForward,
      lanesBackward: e.lanesBackward,
      closed: e.closed,
    };
    if (card.kind === 'widen') {
      e.lanesForward = Math.min(6, e.lanesForward + (card.deltaLanes ?? 1));
      e.speedLimit = Math.min(110, e.speedLimit + 5);
    } else if (card.kind === 'oneway') {
      e.lanesForward = Math.min(6, e.lanesForward + Math.max(0, e.lanesBackward));
      e.lanesBackward = 0;
    } else if (card.kind === 'speed_limit') {
      e.speedLimit = card.targetSpeedLimit ?? Math.max(30, e.speedLimit - 10);
    } else if (card.kind === 'speed_bump') {
      e.speedLimit = Math.max(25, Math.round(e.speedLimit * 0.8));
    } else if (card.kind === 'close_underpass') {
      e.closed = true;
    } else if (card.kind === 'bus_lane') {
      e.busLaneSegments = e.busLaneSegments ?? [];
    }
  }
  card.beforeSnapshot = snap;
  card.previewActive = true;
  return true;
}

export function transitionChangeCardStatus(
  net: ShirazNetwork,
  cardId: string,
  status: ChangeCardStatus,
  actorRole: OrgRoleId,
): { ok: boolean; reason?: string } {
  const card = (net.changeCards ?? []).find((c) => c.id === cardId);
  if (!card) return { ok: false, reason: 'کارت تغییر پیدا نشد' };
  if ((status === 'approved' || status === 'rejected') && !hasCapability(actorRole, 'approve_changes')) {
    return { ok: false, reason: 'تصویب یا رد نهایی صرفاً در اختیار معاونت حمل‌ونقل است' };
  }
  card.status = status;
  if (status === 'approved' || status === 'rejected') {
    card.reviewerRole = actorRole;
  }
  return { ok: true };
}

export function seedDemoChangeCards(net: ShirazNetwork): number {
  const edgeIds = Object.keys(net.edges);
  if (edgeIds.length === 0) return 0;
  const e1 = edgeIds[0];
  const e2 = edgeIds[Math.min(2, edgeIds.length - 1)];
  const e3 = edgeIds[Math.min(4, edgeIds.length - 1)];
  createChangeCard(net, {
    title: `گزینه A: تعریض مقطعی ${net.edges[e1]?.name || e1}`,
    kind: 'widen',
    edgeIds: [e1],
    deltaLanes: 1,
    notes: 'کاهش صف پیک عصر و افزایش ایمنی خروجی',
    submitForReview: true,
  });
  createChangeCard(net, {
    title: `گزینه B: آرام‌سازی و کاهش سرعت ${net.edges[e2]?.name || e2}`,
    kind: 'speed_bump',
    edgeIds: [e2],
    notes: 'پیشنهاد پس از ثبت تصادفات مکرر کم‌خسارت',
    submitForReview: true,
  });
  createChangeCard(net, {
    title: `طرح خط ویژه محور ${net.edges[e3]?.name || e3}`,
    kind: 'bus_lane',
    edgeIds: [e3],
    notes: 'پیشنهاد سازمان حمل‌ونقل مسافر',
    submitForReview: false,
  });
  return 3;
}
