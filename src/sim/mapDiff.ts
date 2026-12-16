import type { OrgRoleId, ShirazNetwork } from './types';

export type DiffEntityKind = 'node' | 'edge' | 'transitRoute' | 'gradeLoop' | 'serviceFacility';
export type DiffChangeKind = 'added' | 'removed' | 'modified';

export interface MapSnapshot {
  id: string;
  label: string;
  authorRole: OrgRoleId;
  createdAtIso: string;
  payload: {
    nodes: Record<string, unknown>;
    edges: Record<string, unknown>;
    transitRoutes: Record<string, unknown>;
    gradeLoops: Record<string, unknown>;
    serviceFacilities: Record<string, unknown>;
  };
}

export interface MapDiffEntry {
  kind: DiffEntityKind;
  entityId: string;
  name: string;
  change: DiffChangeKind;
  changedFields: string[];
  beforeSummary?: string;
  afterSummary?: string;
}

export interface MapDiffReport {
  fromSnapshotId: string;
  toLabel: string;
  createdAtIso: string;
  counts: { added: number; removed: number; modified: number; total: number };
  entries: MapDiffEntry[];
}

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v ?? {}));
}

export function commitMapSnapshot(
  net: ShirazNetwork,
  label: string,
  authorRole: OrgRoleId = net.activeOrgRole ?? 'deputy',
): MapSnapshot {
  return {
    id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim() || 'نسخه بدون عنوان',
    authorRole,
    createdAtIso: new Date().toISOString(),
    payload: {
      nodes: cloneJson(net.nodes),
      edges: cloneJson(net.edges),
      transitRoutes: cloneJson(net.transitRoutes ?? {}),
      gradeLoops: cloneJson(net.gradeLoops ?? {}),
      serviceFacilities: cloneJson(net.serviceFacilities ?? {}),
    },
  };
}

function diffRecords(
  kind: DiffEntityKind,
  before: Record<string, Record<string, unknown>>,
  after: Record<string, Record<string, unknown>>,
  entries: MapDiffEntry[],
): void {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const id of keys) {
    const b = before[id];
    const a = after[id];
    const name = String((a?.name ?? b?.name ?? id) || id);
    if (!b && a) {
      entries.push({ kind, entityId: id, name, change: 'added', changedFields: ['*'], afterSummary: summarize(a) });
      continue;
    }
    if (b && !a) {
      entries.push({ kind, entityId: id, name, change: 'removed', changedFields: ['*'], beforeSummary: summarize(b) });
      continue;
    }
    const fieldKeys = new Set([...Object.keys(b), ...Object.keys(a)]);
    const changed: string[] = [];
    for (const fk of fieldKeys) {
      if (JSON.stringify(b[fk]) !== JSON.stringify(a[fk])) changed.push(fk);
    }
    if (changed.length > 0) {
      entries.push({
        kind,
        entityId: id,
        name,
        change: 'modified',
        changedFields: changed,
        beforeSummary: summarize(b, changed.slice(0, 3)),
        afterSummary: summarize(a, changed.slice(0, 3)),
      });
    }
  }
}

function summarize(obj: Record<string, unknown>, fields?: string[]): string {
  const keys = fields?.length ? fields : ['speedLimit', 'lanesForward', 'elevation', 'structureKind', 'clearanceM', 'enabled'].filter((k) => k in obj);
  return keys
    .map((k) => {
      const v = obj[k];
      return `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`;
    })
    .join(', ');
}

export function diffSnapshotAgainstNetwork(
  beforeSnap: MapSnapshot,
  currentNet: ShirazNetwork,
  toLabel = 'وضعیت فعلی نقشه',
): MapDiffReport {
  const afterPayload = {
    nodes: (currentNet.nodes ?? {}) as unknown as Record<string, Record<string, unknown>>,
    edges: (currentNet.edges ?? {}) as unknown as Record<string, Record<string, unknown>>,
    transitRoutes: (currentNet.transitRoutes ?? {}) as unknown as Record<string, Record<string, unknown>>,
    gradeLoops: (currentNet.gradeLoops ?? {}) as unknown as Record<string, Record<string, unknown>>,
    serviceFacilities: (currentNet.serviceFacilities ?? {}) as unknown as Record<string, Record<string, unknown>>,
  };
  const entries: MapDiffEntry[] = [];
  diffRecords('node', beforeSnap.payload.nodes as Record<string, Record<string, unknown>>, afterPayload.nodes, entries);
  diffRecords('edge', beforeSnap.payload.edges as Record<string, Record<string, unknown>>, afterPayload.edges, entries);
  diffRecords('transitRoute', beforeSnap.payload.transitRoutes as Record<string, Record<string, unknown>>, afterPayload.transitRoutes, entries);
  diffRecords('gradeLoop', beforeSnap.payload.gradeLoops as Record<string, Record<string, unknown>>, afterPayload.gradeLoops, entries);
  diffRecords('serviceFacility', beforeSnap.payload.serviceFacilities as Record<string, Record<string, unknown>>, afterPayload.serviceFacilities, entries);

  const counts = {
    added: entries.filter((e) => e.change === 'added').length,
    removed: entries.filter((e) => e.change === 'removed').length,
    modified: entries.filter((e) => e.change === 'modified').length,
    total: entries.length,
  };
  return { fromSnapshotId: beforeSnap.id, toLabel, createdAtIso: new Date().toISOString(), counts, entries };
}

/** Selective Git-like revert for a single entity back to its state in `snap` */
export function revertEntityFromSnapshot(
  net: ShirazNetwork,
  snap: MapSnapshot,
  kind: DiffEntityKind,
  entityId: string,
): boolean {
  const bucketMap: Record<DiffEntityKind, [Record<string, unknown>, Record<string, unknown>]> = {
    node: [snap.payload.nodes, net.nodes as unknown as Record<string, unknown>],
    edge: [snap.payload.edges, net.edges as unknown as Record<string, unknown>],
    transitRoute: [snap.payload.transitRoutes, (net.transitRoutes ??= {}) as unknown as Record<string, unknown>],
    gradeLoop: [snap.payload.gradeLoops, (net.gradeLoops ??= {}) as unknown as Record<string, unknown>],
    serviceFacility: [snap.payload.serviceFacilities, (net.serviceFacilities ??= {}) as unknown as Record<string, unknown>],
  };
  const [src, dst] = bucketMap[kind];
  if (entityId in src) {
    dst[entityId] = cloneJson(src[entityId]);
    return true;
  }
  if (entityId in dst) {
    delete dst[entityId];
    return true;
  }
  return false;
}

/** Full rollback to an earlier snapshot */
export function restoreMapSnapshot(net: ShirazNetwork, snap: MapSnapshot): void {
  net.nodes = cloneJson(snap.payload.nodes) as ShirazNetwork['nodes'];
  net.edges = cloneJson(snap.payload.edges) as ShirazNetwork['edges'];
  net.transitRoutes = cloneJson(snap.payload.transitRoutes) as ShirazNetwork['transitRoutes'];
  net.gradeLoops = cloneJson(snap.payload.gradeLoops) as ShirazNetwork['gradeLoops'];
  net.serviceFacilities = cloneJson(snap.payload.serviceFacilities) as ShirazNetwork['serviceFacilities'];
}

export function exportMapDiffReportCsv(report: MapDiffReport): string {
  const header = 'kind,entity_id,name,change,changed_fields,before,after';
  const rows = report.entries.map((e) =>
    [e.kind, e.entityId, e.name, e.change, e.changedFields.join('|'), e.beforeSummary ?? '', e.afterSummary ?? '']
      .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
      .join(','),
  );
  return '\uFEFF' + [header, ...rows].join('\n');
}
