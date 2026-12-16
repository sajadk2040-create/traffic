import { normalizeCrowdReports } from './crowdReports';
import { getEdgeCurve, quadPoint, sToT } from './geometry';

function sampleEdgePoint(edge: ShirazNetwork['edges'][string], nodes: ShirazNetwork['nodes'], stationM: number) {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve || curve.length <= 0) return null;
  const clamped = Math.max(0, Math.min(curve.length, stationM));
  const pt = quadPoint(curve.p0, curve.p1, curve.p2, sToT(curve, clamped));
  return { x: pt.x, y: pt.y, length: curve.length, stationM: clamped };
}
import type {
  BlackspotRecord,
  CrashCause,
  CrashCollisionType,
  CrashLightingKind,
  CrashSeverity,
  CrashSourceKind,
  OrgRoleId,
  ShirazNetwork,
  WeatherCondition,
} from './types';

export type CrashSourceFilter = 'all' | 'official' | 'official_and_expert' | 'non_croquis';

export const CRASH_SOURCE_META: Record<
  CrashSourceKind,
  { label: string; badgeCls: string; defaultWeight: number }
> = {
  police_official: {
    label: 'رسمی راهور (کروکی)',
    badgeCls: 'bg-blue-100 text-blue-900 border-blue-300',
    defaultWeight: 1.0,
  },
  expert_field: {
    label: 'کارشناس میدانی',
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    defaultWeight: 0.85,
  },
  crowd_nav: {
    label: 'بدون کروکی / مسیریاب',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
    defaultWeight: 0.45,
  },
  insurance_anon: {
    label: 'بیمه (بی‌نام)',
    badgeCls: 'bg-purple-100 text-purple-900 border-purple-300',
    defaultWeight: 0.75,
  },
};

export const CRASH_COLLISION_LABELS: Record<CrashCollisionType, string> = {
  rear_end: 'برخورد از عقب',
  side_impact: 'برخورد جانبی / تقاطع',
  head_on: 'شاخ‌به‌شاخ',
  pedestrian: 'برخورد با عابر پیاده',
  single_vehicle: 'خروج از مسیر / واژگونی',
  fixed_object: 'برخورد با جسم ثابت',
};

export const CRASH_LIGHTING_LABELS: Record<CrashLightingKind, string> = {
  day: 'روز',
  dusk: 'گرگ‌ومیش',
  night_lit: 'شب (روشنایی مناسب)',
  night_dark: 'شب (کم‌نور/تاریک)',
};

export const CRASH_CAUSE_LABELS: Record<CrashCause, string> = {
  excess_speed: 'سرعت غیرمجاز',
  driver_inattention: 'عدم توجه به جلو',
  driver_fatigue: 'خستگی راننده',
  pedestrian_violation: 'تخلف عابر پیاده',
  poor_lighting: 'روشنایی ناکافی',
  sharp_curve: 'قوس/هندسه غیراستاندارد',
  missing_speed_bump: 'نبود آرام‌ساز',
  wet_road: 'لغزندگی / باران',
  broken_bollard: 'تخریب جداکننده',
  uncontrolled_access: 'دسترسی کنترل‌نشده',
};

function snapCoordsToNearestEdge(
  net: ShirazNetwork,
  x: number,
  y: number,
): { edgeId: string; stationM: number; sx: number; sy: number } | null {
  let best: { edgeId: string; stationM: number; sx: number; sy: number; dist: number } | null = null;
  for (const edge of Object.values(net.edges)) {
    const curve = getEdgeCurve(edge, net.nodes);
    if (!curve || curve.length <= 0) continue;
    const steps = Math.max(4, Math.min(20, Math.ceil(curve.length / 40)));
    for (let i = 0; i <= steps; i++) {
      const st = (i / steps) * curve.length;
      const s = sampleEdgePoint(edge, net.nodes, st);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (!best || d < best.dist) {
        best = { edgeId: edge.id, stationM: Math.round(st), sx: s.x, sy: s.y, dist: d };
      }
    }
  }
  return best ? { edgeId: best.edgeId, stationM: best.stationM, sx: best.sx, sy: best.sy } : null;
}

export interface RegisterCrashInput {
  edgeId?: string;
  stationM?: number;
  x?: number;
  y?: number;
  severity: CrashSeverity;
  causes: CrashCause[];
  source: CrashSourceKind;
  sourceWeight?: number;
  hasCroquis?: boolean;
  caseCode?: string;
  estimatedDamageMillionToman?: number;
  weatherAtCrash?: WeatherCondition;
  lightingAtCrash?: CrashLightingKind;
  collisionType?: CrashCollisionType;
  direction?: 'fwd' | 'bwd' | 'unknown';
  occurredAtIso?: string;
  note?: string;
  reportedByRole?: OrgRoleId;
  referToSafety?: boolean;
  linkedReportIds?: string[];
  dedupRadiusM?: number;
  dedupWindowMin?: number;
}

export interface RegisterCrashResult {
  record: BlackspotRecord;
  mergedIntoExistingId: string | null;
}

/**
 * Registers a crash record while deduplicating spatially (default 50m) & temporally (default 20 min).
 * When an official police record arrives near an existing crowd_nav crash report, it promotes/links
 * the existing record instead of double-counting it!
 */
export function registerCrashRecord(
  net: ShirazNetwork,
  input: RegisterCrashInput,
): RegisterCrashResult | null {
  net.blackspots = net.blackspots ?? [];

  let edgeId = input.edgeId ?? '';
  let stationM = input.stationM ?? 0;
  let x = input.x ?? 0;
  let y = input.y ?? 0;

  if (edgeId && net.edges[edgeId]) {
    const p = sampleEdgePoint(net.edges[edgeId], net.nodes, stationM);
    if (p) {
      stationM = p.stationM;
      x = p.x;
      y = p.y;
    }
  } else if (typeof input.x === 'number' && typeof input.y === 'number') {
    const snapped = snapCoordsToNearestEdge(net, input.x, input.y);
    if (!snapped) return null;
    edgeId = snapped.edgeId;
    stationM = snapped.stationM;
    x = snapped.sx;
    y = snapped.sy;
  } else {
    const firstEdge = Object.values(net.edges)[0];
    if (!firstEdge) return null;
    const curve = getEdgeCurve(firstEdge, net.nodes);
    if (!curve) return null;
    const p = sampleEdgePoint(firstEdge, net.nodes, curve.length * 0.5);
    if (!p) return null;
    edgeId = firstEdge.id;
    stationM = Math.round(p.stationM);
    x = p.x;
    y = p.y;
  }

  const nowIso = input.occurredAtIso ?? new Date().toISOString();
  const tsMs = Date.parse(nowIso) || Date.now();
  const radiusM = input.dedupRadiusM ?? 50;
  const windowMs = (input.dedupWindowMin ?? 20) * 60_000;

  // Deduplication check against existing unresolved records
  const match = net.blackspots.find((rec) => {
    if (rec.resolved) return false;
    const dist = Math.hypot(rec.x - x, rec.y - y);
    if (dist > radiusM) return false;
    const existingMs = rec.occurredAtIso ? Date.parse(rec.occurredAtIso) : NaN;
    if (Number.isFinite(existingMs) && Math.abs(existingMs - tsMs) > windowMs) return false;
    if (rec.direction && input.direction && rec.direction !== 'unknown' && input.direction !== 'unknown') {
      if (rec.direction !== input.direction) return false;
    }
    return true;
  });

  if (match) {
    const existingWeight = match.sourceWeight ?? CRASH_SOURCE_META[match.source ?? 'police_official'].defaultWeight;
    const incomingWeight = input.sourceWeight ?? CRASH_SOURCE_META[input.source].defaultWeight;
    match.linkedReportIds = Array.from(
      new Set([...(match.linkedReportIds ?? []), ...(input.linkedReportIds ?? []), `rep_${tsMs.toString(36)}`]),
    );
    match.causes = Array.from(new Set([...match.causes, ...input.causes]));

    // Promote crowd/non-croquis to official if police record arrives later
    if (incomingWeight > existingWeight || input.source === 'police_official') {
      match.source = input.source;
      match.sourceWeight = incomingWeight;
      match.hasCroquis = Boolean(input.hasCroquis || match.hasCroquis);
      match.verified = input.source === 'police_official' || input.source === 'expert_field';
      if (input.caseCode) match.caseCode = input.caseCode;
      if (typeof input.estimatedDamageMillionToman === 'number') {
        match.estimatedDamageMillionToman = input.estimatedDamageMillionToman;
      }
      if (input.severity === 'fatal' || (input.severity === 'injury' && match.severity === 'pdo')) {
        match.severity = input.severity;
      }
      if (input.referToSafety && match.safetyTicketStatus !== 'fixed') {
        match.safetyTicketStatus = 'referred';
      }
    }
    if (input.note) {
      match.note = match.note ? `${match.note} | ${input.note}` : input.note;
    }
    return { record: match, mergedIntoExistingId: match.id };
  }

  const record: BlackspotRecord = {
    id: `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    edgeId,
    stationM: Math.round(stationM),
    x,
    y,
    severity: input.severity,
    causes: input.causes.length > 0 ? Array.from(new Set(input.causes)) : ['driver_inattention'],
    fatalCount: input.severity === 'fatal' ? 1 : 0,
    injuryCount: input.severity === 'injury' ? 1 : 0,
    pdoCount: input.severity === 'pdo' ? 1 : 0,
    date: nowIso.slice(0, 10),
    occurredAtIso: nowIso,
    note: input.note,
    resolved: false,
    source: input.source,
    sourceWeight: input.sourceWeight ?? CRASH_SOURCE_META[input.source].defaultWeight,
    hasCroquis: input.hasCroquis ?? input.source === 'police_official',
    caseCode: input.caseCode,
    estimatedDamageMillionToman: input.estimatedDamageMillionToman,
    weatherAtCrash: input.weatherAtCrash ?? net.weather ?? 'clear',
    lightingAtCrash: input.lightingAtCrash ?? (net.timeOfDay === 'night' ? 'night_lit' : 'day'),
    collisionType: input.collisionType ?? 'rear_end',
    direction: input.direction ?? 'unknown',
    verified: input.source === 'police_official' || input.source === 'expert_field',
    linkedReportIds: input.linkedReportIds ?? [],
    reportedByRole: input.reportedByRole ?? net.activeOrgRole ?? 'police',
    safetyTicketStatus: input.referToSafety ? 'referred' : 'none',
  };
  net.blackspots.unshift(record);
  return { record, mergedIntoExistingId: null };
}

/**
 * Pulls navigator/crowd crash clusters (`category === 'crash'`) into the unified registry as
 * non-croquis records (`source: 'crowd_nav'`) with dynamic confidence weight and spatial/time dedup.
 */
export function mergeCrowdClustersAsNonCroquisCrashes(net: ShirazNetwork): {
  imported: number;
  deduplicated: number;
} {
  const clusters = normalizeCrowdReports(net.crowdReports ?? []).filter((c) => c.category === 'crash');
  let imported = 0;
  let deduplicated = 0;
  for (const cl of clusters) {
    const dynWeight = Math.min(0.7, Number((0.3 + cl.uniqueReporters * 0.12).toFixed(2)));
    const res = registerCrashRecord(net, {
      x: cl.x,
      y: cl.y,
      severity: 'pdo',
      causes: ['driver_inattention'],
      source: 'crowd_nav',
      sourceWeight: dynWeight,
      hasCroquis: false,
      note: `تجمیع ${cl.reportCount} گزارش مسیریاب (${cl.uniqueReporters} کاربر مستقل)`,
      occurredAtIso: new Date(cl.lastSeenMs).toISOString(),
      reportedByRole: 'field_inspector',
      linkedReportIds: [cl.id],
    });
    if (!res) continue;
    if (res.mergedIntoExistingId) deduplicated++;
    else imported++;
  }
  return { imported, deduplicated };
}

export function filterCrashesBySource(
  records: BlackspotRecord[],
  filter: CrashSourceFilter,
): BlackspotRecord[] {
  return records.filter((rec) => {
    const src: CrashSourceKind = rec.source ?? 'police_official';
    if (filter === 'all') return true;
    if (filter === 'official') return src === 'police_official';
    if (filter === 'official_and_expert') return src === 'police_official' || src === 'expert_field';
    return src === 'crowd_nav' || src === 'insurance_anon';
  });
}

export interface WeightedCrashSummary {
  total: number;
  officialCount: number;
  expertCount: number;
  nonCroquisCount: number;
  fatalSum: number;
  injurySum: number;
  pdoSum: number;
  weightedEpdo: number;
  totalDamageMillionToman: number;
  referredCount: number;
  recurringLowDamageEdges: Array<{ edgeId: string; count: number }>;
  topCauses: Array<{ cause: CrashCause; count: number }>;
}

export function computeWeightedCrashSummary(records: BlackspotRecord[]): WeightedCrashSummary {
  const causeCounts: Partial<Record<CrashCause, number>> = {};
  const pdoByEdge: Record<string, number> = {};
  let officialCount = 0;
  let expertCount = 0;
  let nonCroquisCount = 0;
  let fatalSum = 0;
  let injurySum = 0;
  let pdoSum = 0;
  let weightedEpdo = 0;
  let totalDamageMillionToman = 0;
  let referredCount = 0;

  for (const rec of records) {
    const src: CrashSourceKind = rec.source ?? 'police_official';
    const w = rec.sourceWeight ?? CRASH_SOURCE_META[src].defaultWeight;
    if (src === 'police_official') officialCount++;
    else if (src === 'expert_field') expertCount++;
    else nonCroquisCount++;

    fatalSum += rec.fatalCount;
    injurySum += rec.injuryCount;
    pdoSum += rec.pdoCount;
    weightedEpdo += (rec.fatalCount * 12 + rec.injuryCount * 3 + rec.pdoCount) * w;
    totalDamageMillionToman += rec.estimatedDamageMillionToman ?? 0;
    if (rec.safetyTicketStatus === 'referred') referredCount++;

    if (rec.severity === 'pdo' || rec.pdoCount > 0) {
      pdoByEdge[rec.edgeId] = (pdoByEdge[rec.edgeId] ?? 0) + Math.max(1, rec.pdoCount);
    }
    for (const c of rec.causes) {
      causeCounts[c] = (causeCounts[c] ?? 0) + 1;
    }
  }

  const recurringLowDamageEdges = Object.entries(pdoByEdge)
    .filter(([, cnt]) => cnt >= 2)
    .map(([edgeId, count]) => ({ edgeId, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const topCauses = (Object.entries(causeCounts) as Array<[CrashCause, number]>)
    .map(([cause, count]) => ({ cause, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    total: records.length,
    officialCount,
    expertCount,
    nonCroquisCount,
    fatalSum,
    injurySum,
    pdoSum,
    weightedEpdo: Number(weightedEpdo.toFixed(1)),
    totalDamageMillionToman: Number(totalDamageMillionToman.toFixed(1)),
    referredCount,
    recurringLowDamageEdges,
    topCauses,
  };
}

export function exportCrashesCsv(records: BlackspotRecord[]): string {
  const header = [
    'شناسه',
    'منبع',
    'کروکی',
    'شدت',
    'وزن اطمینان',
    'معبر',
    'علت‌ها',
    'فوتی',
    'جرحی',
    'مادی',
    'خسارت(میلیون تومان)',
    'کد پرونده',
    'تاریخ',
    'ارجاع ایمنی',
    'یادداشت',
  ].join(',');
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = records.map((r) =>
    [
      r.id,
      CRASH_SOURCE_META[r.source ?? 'police_official'].label,
      r.hasCroquis ? 'بله' : 'خیر',
      r.severity,
      r.sourceWeight ?? 1,
      r.edgeId,
      r.causes.map((c) => CRASH_CAUSE_LABELS[c] ?? c).join('؛ '),
      r.fatalCount,
      r.injuryCount,
      r.pdoCount,
      r.estimatedDamageMillionToman ?? 0,
      r.caseCode ?? '',
      r.date ?? '',
      r.safetyTicketStatus ?? 'none',
      r.note ?? '',
    ]
      .map(esc)
      .join(','),
  );
  return `\uFEFF${header}\n${rows.join('\n')}`;
}
