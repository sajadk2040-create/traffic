import type {
  LosGrade,
  ShirazNetwork,
  TisEdgeImpactRow,
  TisLandUseKind,
  TisLandUseStudy,
} from './types';

export interface TisRateMeta {
  label: string;
  unitLabel: string;
  defaultScale: number;
  /** Peak-hour trips per unit (or per 100 m² for GFA-based uses) */
  peakTripsPerScale: number;
  scaleDivisor: number;
  inShare: number;
  parkingPerScale: number;
  dropoffPerPeak100: number;
}

export const TIS_LAND_USE_META: Record<TisLandUseKind, TisRateMeta> = {
  commercial_mall: {
    label: 'مجتمع تجاری / مال',
    unitLabel: 'متر مربع زیربنا',
    defaultScale: 15000,
    peakTripsPerScale: 3.4,
    scaleDivisor: 100,
    inShare: 0.56,
    parkingPerScale: 3.2,
    dropoffPerPeak100: 1.8,
  },
  hospital_clinic: {
    label: 'بیمارستان / درمانگاه تخصصی',
    unitLabel: 'متر مربع زیربنا',
    defaultScale: 8000,
    peakTripsPerScale: 2.9,
    scaleDivisor: 100,
    inShare: 0.52,
    parkingPerScale: 2.6,
    dropoffPerPeak100: 2.4,
  },
  office_tower: {
    label: 'برج اداری / سازمان',
    unitLabel: 'متر مربع زیربنا',
    defaultScale: 10000,
    peakTripsPerScale: 1.8,
    scaleDivisor: 100,
    inShare: 0.28,
    parkingPerScale: 2.2,
    dropoffPerPeak100: 1.0,
  },
  residential_complex: {
    label: 'مجتمع مسکونی',
    unitLabel: 'واحد مسکونی',
    defaultScale: 240,
    peakTripsPerScale: 0.62,
    scaleDivisor: 1,
    inShare: 0.36,
    parkingPerScale: 1.2,
    dropoffPerPeak100: 0.8,
  },
  school_university: {
    label: 'مدرسه / دانشکده',
    unitLabel: 'دانش‌آموز / دانشجو',
    defaultScale: 900,
    peakTripsPerScale: 0.48,
    scaleDivisor: 1,
    inShare: 0.62,
    parkingPerScale: 0.14,
    dropoffPerPeak100: 2.8,
  },
  hypermarket_wholesale: {
    label: 'هایپرمارکت / میدان عرضه',
    unitLabel: 'متر مربع زیربنا',
    defaultScale: 6000,
    peakTripsPerScale: 4.8,
    scaleDivisor: 100,
    inShare: 0.51,
    parkingPerScale: 4.1,
    dropoffPerPeak100: 2.2,
  },
};

export function vcToLos(vc: number): LosGrade {
  if (vc <= 0.35) return 'A';
  if (vc <= 0.55) return 'B';
  if (vc <= 0.72) return 'C';
  if (vc <= 0.86) return 'D';
  if (vc <= 1.0) return 'E';
  return 'F';
}

function edgeCapacityVehHr(e: ShirazNetwork['edges'][string]): number {
  const lanes = Math.max(1, (e.lanesForward ?? 1) + (e.lanesBackward ?? 0));
  const perLane =
    e.roadClass === 'expressway'
      ? 1900
      : e.roadClass === 'arterial'
      ? 1450
      : e.roadClass === 'collector'
      ? 1050
      : 680;
  return lanes * perLane;
}

function findAdjacentEdges(net: ShirazNetwork, primaryEdgeId: string, limit = 6): ShirazNetwork['edges'][string][] {
  const host = net.edges[primaryEdgeId];
  if (!host) return [];
  const touchNodes = new Set([host.fromNodeId, host.toNodeId]);
  const out = [host];
  for (const e of Object.values(net.edges)) {
    if (e.id === host.id || e.closed) continue;
    if (touchNodes.has(e.fromNodeId) || touchNodes.has(e.toNodeId)) {
      out.push(e);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function createTisStudy(
  net: ShirazNetwork,
  input: {
    title?: string;
    kind: TisLandUseKind;
    edgeId: string;
    scaleValue: number;
  },
): TisLandUseStudy | null {
  const host = net.edges[input.edgeId];
  if (!host) return null;
  const meta = TIS_LAND_USE_META[input.kind];
  const scale = Math.max(1, input.scaleValue || meta.defaultScale);
  const factor = scale / meta.scaleDivisor;
  const totalPeakVehHr = Math.max(20, Math.round(factor * meta.peakTripsPerScale));
  const inboundVehHr = Math.round(totalPeakVehHr * meta.inShare);
  const outboundVehHr = totalPeakVehHr - inboundVehHr;
  const parkingSpacesRequired = Math.max(10, Math.round(factor * meta.parkingPerScale));
  const dropoffBaysRequired = Math.max(2, Math.ceil((totalPeakVehHr / 100) * meta.dropoffPerPeak100));

  const adj = findAdjacentEdges(net, host.id, 6);
  const edgeImpacts: TisEdgeImpactRow[] = adj.map((e, idx) => {
    const share = idx === 0 ? 0.55 : 0.45 / Math.max(1, adj.length - 1);
    const addedVehHr = Math.round(totalPeakVehHr * share);
    const cap = edgeCapacityVehHr(e);
    const existingFlow = Math.max(180, (e.spawnRateForward ?? 0) + (e.spawnRateBackward ?? 0) + cap * 0.42);
    const vcBefore = Number((existingFlow / cap).toFixed(2));
    const vcAfter = Number(((existingFlow + addedVehHr) / cap).toFixed(2));
    const losBefore = vcToLos(vcBefore);
    const losAfter = vcToLos(vcAfter);
    const isAlleySpilloverRisk =
      (e.roadClass === 'local' || e.roadClass === 'service' || e.roadClass === 'collector') &&
      vcAfter >= 0.72;
    return {
      edgeId: e.id,
      roadName: e.name || e.id,
      roadClass: e.roadClass,
      addedVehHr,
      vcBefore,
      vcAfter,
      losBefore,
      losAfter,
      isAlleySpilloverRisk,
    };
  });

  const mitigations: string[] = [
    `تأمین حداقل ${parkingSpacesRequired} واحد پارکینگ اختصاصی داخل ملک جهت جلوگیری از پارک حاشیه‌ای`,
    `ایجاد ${dropoffBaysRequired} خلیج پیاده/سوار و تاکسی‌ایست عقب‌نشینی‌شده در بر اصلی`,
  ];
  if (edgeImpacts.some((x) => x.losAfter === 'E' || x.losAfter === 'F')) {
    mitigations.push('اصلاح زمان‌بندی چراغ‌های تقاطع مجاور و احداث لاین گردش به راست مستقل (Right-Turn Taper)');
  }
  if (edgeImpacts.some((x) => x.isAlleySpilloverRisk)) {
    mitigations.push('کنترل دسترسی و جلوگیری از سرریز صف به کوچه‌ها و خیابان‌های فرعی مجاور (حفظ دقت و کاربری معابر محلی)');
  }

  const study: TisLandUseStudy = {
    id: `tis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    title: input.title?.trim() || `${meta.label} — ${host.name || host.id}`,
    kind: input.kind,
    edgeId: host.id,
    scaleValue: scale,
    inboundVehHr,
    outboundVehHr,
    totalPeakVehHr,
    parkingSpacesRequired,
    dropoffBaysRequired,
    previewActive: false,
    edgeImpacts,
    mitigations,
    createdAtIso: new Date().toISOString(),
  };

  net.tisStudies = net.tisStudies ?? [];
  net.tisStudies.unshift(study);
  return study;
}

/**
 * Reversibly injects or removes TIS generated peak-hour demand on affected road edges.
 */
export function toggleTisPreview(net: ShirazNetwork, studyId: string): boolean {
  const study = (net.tisStudies ?? []).find((s) => s.id === studyId);
  if (!study) return false;

  if (study.previewActive) {
    if (study.prevSpawnSnapshot) {
      for (const [eid, snap] of Object.entries(study.prevSpawnSnapshot)) {
        const e = net.edges[eid];
        if (!e) continue;
        e.spawnRateForward = snap.fwd;
        e.spawnRateBackward = snap.bwd;
      }
    }
    study.previewActive = false;
    return false;
  }

  const snap: Record<string, { fwd: number; bwd: number }> = {};
  for (const imp of study.edgeImpacts) {
    const e = net.edges[imp.edgeId];
    if (!e) continue;
    snap[e.id] = { fwd: e.spawnRateForward, bwd: e.spawnRateBackward };
    const halfAdd = Math.round(imp.addedVehHr * 0.5);
    e.spawnRateForward = e.spawnRateForward + halfAdd;
    e.spawnRateBackward = e.spawnRateBackward + (imp.addedVehHr - halfAdd);
  }
  study.prevSpawnSnapshot = snap;
  study.previewActive = true;
  return true;
}
