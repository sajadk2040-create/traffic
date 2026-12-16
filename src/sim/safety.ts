import { getEdgeCurve, quadPoint } from './geometry';
import {
  CRASH_CAUSE_META,
  type BlackspotRecord,
  type CrashCause,
  type RoadEdge,
  type ShirazNetwork,
} from './types';

export interface BlackspotAnalysis {
  totalRecords: number;
  fatalTotal: number;
  injuryTotal: number;
  pdoTotal: number;
  /** Equivalent Property Damage Only index: 12*Fatal + 3*Injury + 1*PDO */
  epdoScore: number;
  topCauses: Array<{ cause: CrashCause; label: string; count: number; recommendation: string }>;
  highRiskEdges: Array<{ edgeId: string; name: string; epdo: number; suggestions: string[] }>;
}

/** Computes aggregate safety KPIs, ranked crash causes, and tailored engineering countermeasures. */
export function analyzeBlackspots(net: ShirazNetwork): BlackspotAnalysis {
  const list = (net.blackspots ?? []).filter((b) => !b.resolved);
  let fatalTotal = 0;
  let injuryTotal = 0;
  let pdoTotal = 0;
  const causeCounts = new Map<CrashCause, number>();
  const edgeEpdo = new Map<string, number>();
  const edgeCauses = new Map<string, Set<CrashCause>>();

  for (const b of list) {
    fatalTotal += b.fatalCount;
    injuryTotal += b.injuryCount;
    pdoTotal += b.pdoCount;
    const w = b.fatalCount * 12 + b.injuryCount * 3 + b.pdoCount;
    edgeEpdo.set(b.edgeId, (edgeEpdo.get(b.edgeId) ?? 0) + w);
    if (!edgeCauses.has(b.edgeId)) edgeCauses.set(b.edgeId, new Set());
    for (const c of b.causes) {
      causeCounts.set(c, (causeCounts.get(c) ?? 0) + 1);
      edgeCauses.get(b.edgeId)!.add(c);
    }
  }

  const topCauses = Array.from(causeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cause, count]) => ({
      cause,
      label: CRASH_CAUSE_META[cause].label,
      count,
      recommendation: CRASH_CAUSE_META[cause].recommendation,
    }));

  const highRiskEdges = Array.from(edgeEpdo.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([edgeId, epdo]) => {
      const edge = net.edges[edgeId];
      const causes = Array.from(edgeCauses.get(edgeId) ?? []);
      const suggestions = causes.map((c) => CRASH_CAUSE_META[c].recommendation);
      if (edge && !edge.safetyFeatures?.some((sf) => sf.kind === 'cat_eyes' || sf.kind === 'reflective_median_curb')) {
        suggestions.push('پیشنهاد تکمیلی: نصب چشم‌گربه‌ای و شب‌نما کردن کانیوهای رفوژ وسط/کنار.');
      }
      if (edge && causes.includes('pedestrian_violation') && !edge.safetyFeatures?.some((sf) => sf.kind === 'ped_guardrail')) {
        suggestions.push('نصب نرده عابر پیاده جهت جلوگیری از ورود غیرمجاز به سواره‌رو یا کاربری ترافیک‌زا.');
      }
      return { edgeId, name: edge?.name ?? edgeId, epdo, suggestions: Array.from(new Set(suggestions)) };
    });

  return {
    totalRecords: list.length,
    fatalTotal,
    injuryTotal,
    pdoTotal,
    epdoScore: fatalTotal * 12 + injuryTotal * 3 + pdoTotal,
    topCauses,
    highRiskEdges,
  };
}

/** Generates a UTF-8 BOM CSV string (opens Persian labels cleanly in Excel) of all blackspot records. */
export function exportBlackspotsCsv(net: ShirazNetwork): string {
  const header = ['id', 'edgeId', 'roadName', 'stationM', 'severity', 'fatal', 'injury', 'pdo', 'causes', 'recommendations', 'date', 'note', 'resolved'];
  const rows = (net.blackspots ?? []).map((b) => {
    const roadName = net.edges[b.edgeId]?.name ?? b.edgeId;
    const causeLabels = b.causes.map((c) => CRASH_CAUSE_META[c].label).join(' | ');
    const recs = b.causes.map((c) => CRASH_CAUSE_META[c].recommendation).join(' | ');
    const esc = (v: string | number | boolean | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [b.id, b.edgeId, roadName, b.stationM, b.severity, b.fatalCount, b.injuryCount, b.pdoCount, causeLabels, recs, b.date ?? '', b.note ?? '', Boolean(b.resolved)].map(esc).join(',');
  });
  return '\uFEFF' + [header.join(','), ...rows].join('\n');
}

/** Generates structured JSON report of blackspots + EPDO analysis. */
export function exportBlackspotsJson(net: ShirazNetwork): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      networkName: net.name,
      summary: analyzeBlackspots(net),
      records: net.blackspots ?? [],
    },
    null,
    2
  );
}

/** Helper to trigger browser file download safely. */
export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Creates a blackspot record anchored on an edge station (auto-computes world x,y). */
export function addBlackspotRecord(
  net: ShirazNetwork,
  input: {
    edgeId: string;
    stationM?: number;
    severity: BlackspotRecord['severity'];
    causes: CrashCause[];
    fatalCount: number;
    injuryCount: number;
    pdoCount: number;
    note?: string;
  }
): BlackspotRecord | null {
  const edge = net.edges[input.edgeId];
  if (!edge) return null;
  const c = getEdgeCurve(edge, net.nodes);
  const len = c?.length ?? 60;
  const stationM = Math.max(0, Math.min(len, input.stationM ?? Math.round(len * 0.5)));
  const pt = c ? quadPoint(c.p0, c.p1, c.p2, stationM / Math.max(1, len)) : { x: 0, y: 0 };
  const rec: BlackspotRecord = {
    id: `bs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    edgeId: edge.id,
    stationM: Math.round(stationM),
    x: Math.round(pt.x),
    y: Math.round(pt.y),
    severity: input.severity,
    causes: input.causes.length > 0 ? input.causes : ['driver_inattention'],
    fatalCount: Math.max(0, input.fatalCount),
    injuryCount: Math.max(0, input.injuryCount),
    pdoCount: Math.max(0, input.pdoCount),
    date: new Date().toISOString().slice(0, 10),
    note: input.note,
    resolved: false,
  };
  if (!net.blackspots) net.blackspots = [];
  net.blackspots.push(rec);
  return rec;
}

/**
 * Computes live physics modifiers contributed by road safety furniture (`cat_eyes`, reflective curbs,
 * `school_ahead_text`, `slow_text`, `ped_guardrail`, `colored_bump_paint`).
 */
export function getEdgeSafetyModifiers(
  edge: RoadEdge,
  stationM: number,
  isNight: boolean
): {
  speedMult: number;
  nightVisBonus: number;
  pedViolationRiskMult: number;
  crashRiskMult: number;
  bumpDetectBonusM: number;
} {
  let speedMult = 1.0;
  let nightVisBonus = 0;
  let pedViolationRiskMult = 1.0;
  let crashRiskMult = 1.0;
  let bumpDetectBonusM = 0;
  const sfs = edge.safetyFeatures;
  if (!sfs || sfs.length === 0) {
    return { speedMult, nightVisBonus, pedViolationRiskMult, crashRiskMult, bumpDetectBonusM };
  }
  for (const sf of sfs) {
    if (!sf.enabled) continue;
    if (stationM < sf.startM - 10 || stationM > sf.endM + 10) continue;
    if (sf.kind === 'school_ahead_text' || sf.kind === 'slow_text') {
      speedMult = Math.min(speedMult, sf.kind === 'school_ahead_text' ? 0.8 : 0.88);
      crashRiskMult *= 0.8;
    } else if (sf.kind === 'cat_eyes' || sf.kind === 'reflective_median_curb' || sf.kind === 'reflective_side_curb') {
      if (isNight) nightVisBonus = Math.min(0.14, nightVisBonus + 0.08);
      crashRiskMult *= 0.85;
    } else if (sf.kind === 'ped_guardrail') {
      pedViolationRiskMult *= 0.25;
      crashRiskMult *= 0.72;
    } else if (sf.kind === 'colored_bump_paint') {
      bumpDetectBonusM = Math.max(bumpDetectBonusM, 12);
      crashRiskMult *= 0.82;
    } else if (sf.kind === 'chevron_curve') {
      speedMult = Math.min(speedMult, 0.9);
      crashRiskMult *= 0.75;
    }
  }
  return { speedMult, nightVisBonus, pedViolationRiskMult, crashRiskMult, bumpDetectBonusM };
}

/**
 * Bollard Repair ROI: repairs all broken plastic delineator gaps across all bus-lane segments
 * and estimates reduction in illegal entries & side-swipe crashes.
 */
export function repairAllBrokenBollards(net: ShirazNetwork): {
  edgesAffected: number;
  gapsRepaired: number;
  estimatedViolationDropPct: number;
} {
  let edgesAffected = 0;
  let gapsRepaired = 0;
  for (const e of Object.values(net.edges)) {
    if (!e.busLaneSegments?.length) continue;
    let touched = false;
    for (const seg of e.busLaneSegments) {
      if (seg.brokenGapStationsM.length > 0) {
        gapsRepaired += seg.brokenGapStationsM.length;
        seg.brokenGapStationsM = [];
        touched = true;
      }
    }
    if (touched) edgesAffected++;
  }
  return {
    edgesAffected,
    gapsRepaired,
    estimatedViolationDropPct: gapsRepaired > 0 ? Math.min(92, 48 + gapsRepaired * 8) : 0,
  };
}

/** Generates a demo bike lane & pedestrian walkway along loaded network extent for immediate inspection. */
export function buildDemoActivePaths(net: ShirazNetwork): number {
  const nodes = Object.values(net.nodes);
  if (nodes.length < 2) return 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
  }
  const cy = (minY + maxY) * 0.5;
  const cx = (minX + maxX) * 0.5;
  const rx = Math.max(180, (maxX - minX) * 0.38);
  const ry = Math.max(180, (maxY - minY) * 0.35);
  if (!net.activePaths) net.activePaths = [];
  net.activePaths = [
    ...net.activePaths.filter((p) => !p.id.startsWith('demo_act_')),
    {
      id: 'demo_act_bike1',
      name: 'مسیر دوچرخه‌سواری ایمن (نمونه)',
      mode: 'bike_protected',
      points: [
        { x: cx - rx, y: cy + 35 },
        { x: cx, y: cy + 25 },
        { x: cx + rx, y: cy + 40 },
      ],
      widthM: 2.4,
      lightingOk: true,
      enabled: true,
    },
    {
      id: 'demo_act_ped1',
      name: 'پیاده‌راه مرکزی (نمونه)',
      mode: 'ped_walkway',
      points: [
        { x: cx - 30, y: cy - ry },
        { x: cx - 15, y: cy + ry },
      ],
      widthM: 4.0,
      lightingOk: true,
      enabled: true,
    },
  ];
  return 2;
}
