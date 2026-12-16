import { getEdgeCurve, quadPoint, sToT } from './geometry';

function sampleEdgePoint(edge: ShirazNetwork['edges'][string], nodes: ShirazNetwork['nodes'], stationM: number) {
  const curve = getEdgeCurve(edge, nodes);
  if (!curve || curve.length <= 0) return null;
  const clamped = Math.max(0, Math.min(curve.length, stationM));
  const pt = quadPoint(curve.p0, curve.p1, curve.p2, sToT(curve, clamped));
  return { x: pt.x, y: pt.y, length: curve.length, stationM: clamped };
}
import { canViewAnprWatch } from './orgRbac';
import type {
  AnprAuditEntry,
  AnprHitEvent,
  AnprWatchCase,
  AnprWatchState,
  OrgRoleId,
  ShirazNetwork,
} from './types';

function ensureWatchState(net: ShirazNetwork): AnprWatchState {
  if (!net.anprWatch) {
    net.anprWatch = { cases: [], hits: [], auditLog: [] };
  }
  return net.anprWatch;
}

/** Always mask middle digits so lists never leak full license plates by default */
export function maskIranPlate(rawPlate: string): string {
  const cleaned = rawPlate.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= 4) return '****';
  const tokens = cleaned.split(' ');
  if (tokens.length >= 3) {
    const mid = tokens.length === 4 ? `${tokens[0]} ${tokens[1]} *** ${tokens[3]}` : `${tokens[0]} *** ${tokens[tokens.length - 1]}`;
    return mid;
  }
  return `${cleaned.slice(0, 2)}***${cleaned.slice(-2)}`;
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h_${(h >>> 0).toString(16)}`;
}

export function appendAnprAudit(
  net: ShirazNetwork,
  actorRole: OrgRoleId,
  action: AnprAuditEntry['action'],
  note: string,
  caseId?: string,
): AnprAuditEntry {
  const st = ensureWatchState(net);
  const entry: AnprAuditEntry = {
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    atMs: Date.now(),
    actorRole,
    action,
    caseId,
    note,
  };
  st.auditLog.unshift(entry);
  if (st.auditLog.length > 200) st.auditLog.length = 200;
  return entry;
}

export interface NetworkCameraPoint {
  cameraId: string;
  edgeId: string;
  roadName: string;
  stationM: number;
  x: number;
  y: number;
  dir: 'fwd' | 'bwd' | 'both';
  enabled: boolean;
}

export function listNetworkCameras(net: ShirazNetwork): NetworkCameraPoint[] {
  const out: NetworkCameraPoint[] = [];
  for (const edge of Object.values(net.edges)) {
    const cams = edge.speedCameras ?? [];
    if (cams.length === 0) continue;
    const curve = getEdgeCurve(edge, net.nodes);
    if (!curve || curve.length <= 0) continue;
    for (const c of cams) {
      const p = sampleEdgePoint(edge, net.nodes, c.stationM);
      if (!p) continue;
      out.push({
        cameraId: c.id,
        edgeId: edge.id,
        roadName: edge.name || edge.id,
        stationM: c.stationM,
        x: p.x,
        y: p.y,
        dir: c.dir,
        enabled: c.enabled,
      });
    }
  }
  return out;
}

/** Anonymized summary safe for deputy/public/other orgs — exposes zero plates or case codes */
export function getAnonymizedAnprSummary(net: ShirazNetwork): {
  totalOpenCases: number;
  hitsLast24h: number;
  pendingReviewCount: number;
  totalCameras: number;
  activeCameras: number;
  offlineCameras: number;
} {
  const st = net.anprWatch;
  const cams = listNetworkCameras(net);
  const activeCameras = cams.filter((c) => c.enabled).length;
  const cutoff = Date.now() - 24 * 3600_000;
  return {
    totalOpenCases: st ? st.cases.filter((c) => c.status === 'open' || c.status === 'dispatched_police').length : 0,
    hitsLast24h: st ? st.hits.filter((h) => h.timestampMs >= cutoff).length : 0,
    pendingReviewCount: st ? st.hits.filter((h) => h.reviewStatus === 'pending_human').length : 0,
    totalCameras: cams.length,
    activeCameras,
    offlineCameras: cams.length - activeCameras,
  };
}

export function createStolenVehicleWatchCase(
  net: ShirazNetwork,
  input: {
    rawPlate: string;
    caseRefCode: string;
    vehicleLabel: string;
    color: string;
    ttlHours?: number;
    note?: string;
  },
  actorRole: OrgRoleId,
): AnprWatchCase | null {
  if (!canViewAnprWatch(actorRole)) return null;
  const st = ensureWatchState(net);
  const masked = maskIranPlate(input.rawPlate);
  const item: AnprWatchCase = {
    id: `wc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    caseRefCode: input.caseRefCode.trim() || `REF-${Date.now().toString().slice(-5)}`,
    plateMasked: masked,
    plateInternalHash: simpleHash(input.rawPlate.trim()),
    vehicleLabel: input.vehicleLabel.trim() || 'سواری',
    color: input.color.trim() || 'سفید',
    status: 'open',
    createdAtMs: Date.now(),
    ttlHours: Math.max(6, Math.min(720, input.ttlHours ?? 72)),
    note: input.note?.trim(),
  };
  st.cases.unshift(item);
  appendAnprAudit(net, actorRole, 'create_case', `ثبت پرونده هشدار ${item.caseRefCode} (${masked})`, item.id);
  return item;
}

export function ingestAnprHit(
  net: ShirazNetwork,
  caseId: string,
  camera: NetworkCameraPoint,
  ocrConfidence: number,
  actorRole: OrgRoleId,
  timestampMs = Date.now(),
): AnprHitEvent | null {
  if (!canViewAnprWatch(actorRole)) return null;
  const st = ensureWatchState(net);
  const hit: AnprHitEvent = {
    id: `ah_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    caseId,
    cameraId: camera.cameraId,
    edgeId: camera.edgeId,
    stationM: camera.stationM,
    x: camera.x,
    y: camera.y,
    roadName: camera.roadName,
    dir: camera.dir,
    ocrConfidence: Math.max(0.1, Math.min(0.99, Number(ocrConfidence.toFixed(2)))),
    timestampMs,
    reviewStatus: 'pending_human',
  };
  st.hits.unshift(hit);
  appendAnprAudit(
    net,
    actorRole,
    'ingest_hit',
    `ثبت عبور دوربین ${camera.roadName} (اطمینان OCR: ${Math.round(hit.ocrConfidence * 100)}%)`,
    caseId,
  );
  return hit;
}

export function reviewAnprHit(
  net: ShirazNetwork,
  hitId: string,
  decision: 'confirmed_match' | 'ocr_false_positive',
  actorRole: OrgRoleId,
  note?: string,
): boolean {
  if (!canViewAnprWatch(actorRole)) return false;
  const st = ensureWatchState(net);
  const hit = st.hits.find((h) => h.id === hitId);
  if (!hit) return false;
  hit.reviewStatus = decision;
  hit.reviewedByRole = actorRole;
  hit.reviewNote = note;
  appendAnprAudit(
    net,
    actorRole,
    'review_hit',
    decision === 'confirmed_match'
      ? `تأیید انسانی تطابق پلاک در ${hit.roadName}`
      : `رد هشدار به‌دلیل خطای خوانش OCR در ${hit.roadName}`,
    hit.caseId,
  );
  return true;
}

export function updateWatchCaseStatus(
  net: ShirazNetwork,
  caseId: string,
  status: AnprWatchCase['status'],
  actorRole: OrgRoleId,
  note: string,
): boolean {
  if (!canViewAnprWatch(actorRole)) return false;
  const st = ensureWatchState(net);
  const item = st.cases.find((c) => c.id === caseId);
  if (!item) return false;
  item.status = status;
  appendAnprAudit(
    net,
    actorRole,
    status === 'dispatched_police' ? 'dispatch_police' : 'close_case',
    note,
    caseId,
  );
  return true;
}

export function computeWatchTrajectory(net: ShirazNetwork, caseId: string): AnprHitEvent[] {
  const st = net.anprWatch;
  if (!st) return [];
  return st.hits
    .filter((h) => h.caseId === caseId && h.reviewStatus !== 'ocr_false_positive')
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs);
}

/** Auto-purges expired raw ANPR hits beyond TTL to preserve privacy & data minimization */
export function purgeExpiredAnprHits(net: ShirazNetwork, actorRole: OrgRoleId, ttlHours = 72): number {
  if (!canViewAnprWatch(actorRole)) return 0;
  const st = ensureWatchState(net);
  const cutoff = Date.now() - ttlHours * 3600_000;
  const before = st.hits.length;
  st.hits = st.hits.filter((h) => h.timestampMs >= cutoff || h.reviewStatus === 'confirmed_match');
  const purged = before - st.hits.length;
  if (purged > 0) {
    appendAnprAudit(net, actorRole, 'purge_ttl', `پاکسازی خودکار ${purged} رویداد عبور قدیمی‌تر از ${ttlHours} ساعت`);
  }
  return purged;
}

/**
 * Seeds anonymized clearly-labeled demo watch cases using real cameras on the network
 * (or fallback edge midpoints if no camera is placed yet) for testing Control Center workflow.
 */
export function seedDemoAnprWatch(net: ShirazNetwork, actorRole: OrgRoleId): { cases: number; hits: number } {
  if (!canViewAnprWatch(actorRole)) return { cases: 0, hits: 0 };
  const cams = listNetworkCameras(net);
  const samplePoints: NetworkCameraPoint[] =
    cams.length >= 2
      ? cams.slice(0, 4)
      : Object.values(net.edges)
          .slice(0, 3)
          .map((e, idx) => {
            const curve = getEdgeCurve(e, net.nodes);
            const pt = curve ? sampleEdgePoint(e, net.nodes, curve.length * 0.5) : null;
            return {
              cameraId: `demo_cam_${idx + 1}`,
              edgeId: e.id,
              roadName: e.name || e.id,
              stationM: pt ? Math.round(pt.stationM) : 0,
              x: pt ? pt.x : 0,
              y: pt ? pt.y : 0,
              dir: 'both',
              enabled: true,
            };
          });

  const c1 = createStolenVehicleWatchCase(
    net,
    {
      rawPlate: '63 ب 482 19',
      caseRefCode: 'DEMO-ST-1405-01',
      vehicleLabel: 'پژو ۲۰۷ (نمونه آزمایشی)',
      color: 'سفید',
      note: 'داده آزمایشی بی‌نام جهت تست گردش‌کار مرکز کنترل',
    },
    actorRole,
  );
  const c2 = createStolenVehicleWatchCase(
    net,
    {
      rawPlate: '63 ص 917 42',
      caseRefCode: 'DEMO-ST-1405-02',
      vehicleLabel: 'وانت آریسان (نمونه آزمایشی)',
      color: 'نقره‌ای',
      note: 'بررسی خطای احتمالی خوانش پلاک OCR',
    },
    actorRole,
  );

  let hits = 0;
  const now = Date.now();
  if (c1 && samplePoints[0]) {
    ingestAnprHit(net, c1.id, samplePoints[0], 0.93, actorRole, now - 45 * 60_000);
    hits++;
  }
  if (c1 && samplePoints[1]) {
    ingestAnprHit(net, c1.id, samplePoints[1], 0.89, actorRole, now - 22 * 60_000);
    hits++;
  }
  if (c2 && samplePoints[2 % samplePoints.length]) {
    ingestAnprHit(net, c2.id, samplePoints[2 % samplePoints.length], 0.62, actorRole, now - 10 * 60_000);
    hits++;
  }
  return { cases: (c1 ? 1 : 0) + (c2 ? 1 : 0), hits };
}
