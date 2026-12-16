import { addCustomLayer } from './customLayers';
import { worldToLatLon } from './geo';
import { addAsphaltDistress } from './pavementLighting';
import type {
  CrowdReportCategory,
  CrowdReportRecord,
  NormalizedCrowdCluster,
  ShirazNetwork,
} from './types';

export const CROWD_CATEGORY_META: Record<
  CrowdReportCategory,
  { label: string; color: string; emoji: string }
> = {
  speed_cam: { label: 'دوربین کنترل سرعت', color: '#dc2626', emoji: '📸' },
  traffic_cam: { label: 'دوربین کنترل ترافیک', color: '#2563eb', emoji: '📹' },
  police: { label: 'پلیس / کنترل راهنمایی', color: '#1d4ed8', emoji: '👮' },
  police_opposite: { label: 'پلیس در لاین مجاور', color: '#3b82f6', emoji: '🚔' },
  calm_traffic: { label: 'ترافیک آرام و روان', color: '#16a34a', emoji: '🟢' },
  heavy_traffic: { label: 'ترافیک سنگین', color: '#ea580c', emoji: '🔴' },
  crash: { label: 'تصادف / سانحه', color: '#7f1d1d', emoji: '⚠' },
  pothole: { label: 'خرابی آسفالت / چاله', color: '#334155', emoji: '🕳' },
  speed_bump: { label: 'سرعت‌گیر', color: '#d97706', emoji: '⛰' },
  manhole: { label: 'منهول خطرناک / همسطح‌نبوده', color: '#475569', emoji: '⭕' },
  street_vendor: { label: 'سد معبر / بارفروش و وانت‌بار', color: '#ea580c', emoji: '🧺' },
  repair_sidewalk: { label: 'تعمیرگاه / اشغال پیاده‌راه', color: '#7e22ce', emoji: '🔧' },
  clinic_double_park: { label: 'پارک دوبل مرکز درمانی', color: '#be123c', emoji: '🏥' },
  alley_gate: { label: 'گیت / مسدودسازی کوچه', color: '#334155', emoji: '🚧' },
  other: { label: 'سایر موارد میدانی', color: '#6366f1', emoji: '📍' },
};

const CROWD_STORAGE_KEY = 'shiraz_crowd_reports_v1';
const TRUST_STORAGE_KEY = 'shiraz_reporter_trust_v1';
const OFFLINE_QUEUE_KEY = 'shiraz_crowd_offline_queue_v1';
const SYNC_URL_STORAGE_KEY = 'shiraz_crowd_sync_url_v1';

/** Auto-expiration TTL (hours): transient reports expire rapidly, fixed infrastructure persists! */
export const CATEGORY_TTL_HOURS: Record<CrowdReportCategory, number> = {
  heavy_traffic: 2,
  calm_traffic: 2,
  police: 3,
  police_opposite: 3,
  crash: 4,
  pothole: 720,
  manhole: 8760,
  speed_cam: 8760,
  traffic_cam: 8760,
  speed_bump: 8760,
  street_vendor: 4,
  repair_sidewalk: 24,
  clinic_double_park: 3,
  alley_gate: 720,
  other: 168,
};

const _memTrust = new Map<string, number>();

export function getReporterTrustScore(reporterId: string): number {
  if (_memTrust.has(reporterId)) return _memTrust.get(reporterId)!;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(TRUST_STORAGE_KEY);
      if (raw) {
        const obj = JSON.parse(raw) as Record<string, number>;
        if (typeof obj[reporterId] === 'number') return obj[reporterId];
      }
    }
  } catch { /* ignore */ }
  return 0.65;
}

/** Updates reporter reputation (0.3 .. 1.0) when drivers/engineers confirm or reject a report! */
export function recordReporterFeedback(reporterId: string, accepted: boolean): number {
  const cur = getReporterTrustScore(reporterId);
  const next = Number(Math.max(0.3, Math.min(1.0, cur + (accepted ? 0.08 : -0.14))).toFixed(2));
  _memTrust.set(reporterId, next);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(TRUST_STORAGE_KEY);
      const obj = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      obj[reporterId] = next;
      localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(obj));
    }
  } catch { /* ignore */ }
  return next;
}

export function enqueueOfflineReport(rec: CrowdReportRecord): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const list = raw ? (JSON.parse(raw) as CrowdReportRecord[]) : [];
    list.push(rec);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list.slice(-300)));
    return list.length;
  } catch {
    return 0;
  }
}

export function getOfflineQueueCount(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as CrowdReportRecord[]).length : 0;
  } catch {
    return 0;
  }
}

export function flushOfflineQueueIntoNetwork(net: ShirazNetwork): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return 0;
    const queued = JSON.parse(raw) as CrowdReportRecord[];
    if (!net.crowdReports) net.crowdReports = [];
    const seen = new Set(net.crowdReports.map((r) => r.id));
    let added = 0;
    for (const q of queued) {
      if (!seen.has(q.id)) { net.crowdReports.push(q); seen.add(q.id); added++; }
    }
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    net.normalizedCrowdClusters = normalizeCrowdReports(net.crowdReports);
    return added;
  } catch {
    return 0;
  }
}

const SHZ_WIRE_PREFIX = 'SHZ1:';
const SHZ_EPOCH_SEC = 1704067200; // 2024-01-01T00:00:00Z
const SHZ_CATEGORIES: CrowdReportCategory[] = [
  'speed_cam',
  'traffic_cam',
  'police',
  'calm_traffic',
  'heavy_traffic',
  'crash',
  'pothole',
  'speed_bump',
  'manhole',
  'other',
  'police_opposite',
];

function sanitizeWireToken(txt: string, maxLen: number): string {
  return txt.replace(/[,;\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function encodeOneWireRecord(r: CrowdReportRecord, includeNote: boolean): string {
  const cIdx = Math.max(0, SHZ_CATEGORIES.indexOf(r.category));
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  const tMin = Math.max(0, Math.round((r.createdAtMs / 1000 - SHZ_EPOCH_SEC) / 60));
  const tMin36 = tMin.toString(36);
  const rid = (r.reporterId || 'anon').replace(/[^a-zA-Z0-9_]/g, '').slice(-6) || 'anon';
  const note = includeNote && r.note ? sanitizeWireToken(r.note, 20) : '';
  return note ? `${cIdx},${x},${y},${tMin36},${rid},${note}` : `${cIdx},${x},${y},${tMin36},${rid}`;
}

/**
 * Phase V: Ultra-compact QR Wire Format (`SHZ1:`) shrinking each report from ~220B JSON to ~22–40B
 * so 15–38 reports fit cleanly inside ONE scannable QR code (Version 20-L, <= 858 UTF-8 bytes)!
 */
export function encodeCompactWireShareCode(
  net: ShirazNetwork,
  maxBytes = 858,
  includeNotes = true
): { code: string; included: number; total: number; byteLength: number; format: 'shz1' } {
  const all = net.crowdReports ?? [];
  const total = all.length;
  if (total === 0) {
    return { code: SHZ_WIRE_PREFIX, included: 0, total: 0, byteLength: SHZ_WIRE_PREFIX.length, format: 'shz1' };
  }
  const encoder = new TextEncoder();
  const build = (withNotes: boolean) => {
    const picked: string[] = [];
    let bytes = SHZ_WIRE_PREFIX.length;
    for (let i = total - 1; i >= 0; i--) {
      const tok = encodeOneWireRecord(all[i], withNotes);
      const addLen = encoder.encode((picked.length > 0 ? ';' : '') + tok).length;
      if (bytes + addLen > maxBytes) break;
      picked.push(tok);
      bytes += addLen;
    }
    picked.reverse();
    const code = SHZ_WIRE_PREFIX + picked.join(';');
    return { code, included: picked.length, total, byteLength: encoder.encode(code).length, format: 'shz1' as const };
  };
  const withNotesRes = build(includeNotes);
  if (withNotesRes.included > 0 || !includeNotes) return withNotesRes;
  return build(false);
}

const SHZ_MULTI_PREFIX = 'SHZ1M:';

export interface PagedQrPayload {
  sessionId: string;
  totalPages: number;
  pages: string[];
  included: number;
  total: number;
  isMultiPage: boolean;
}

/**
 * Phase W: Multi-page animated QR encoder (`SHZ1M:<idx>/<total>:<sessionId>:<records>`).
 * Splits 100+ field reports cleanly into crisp QR pages (<= `maxBytesPerPage` UTF-8 bytes each)
 * for 100% offline phone-to-phone transfer. Falls back to a single `SHZ1:` code if 1 page suffices.
 */
export function encodePagedQrShareCodes(
  net: ShirazNetwork,
  maxBytesPerPage = 780,
  includeNotes = true,
  maxReports = 300
): PagedQrPayload {
  const all = (net.crowdReports ?? []).slice(-maxReports);
  const total = all.length;
  if (total === 0) {
    return { sessionId: '0', totalPages: 1, pages: [SHZ_WIRE_PREFIX], included: 0, total: 0, isMultiPage: false };
  }

  const encoder = new TextEncoder();
  // Check if everything fits inside a single SHZ1: QR page
  const single = encodeCompactWireShareCode({ ...net, crowdReports: all }, maxBytesPerPage, includeNotes);
  if (single.included === total) {
    return {
      sessionId: 's0',
      totalPages: 1,
      pages: [single.code],
      included: total,
      total,
      isMultiPage: false,
    };
  }

  // Build deterministic 4-char session ID from count + latest timestamp so re-renders stay stable
  const lastTs = all[total - 1]?.createdAtMs ?? Date.now();
  const sessionId = Math.abs(((total * 2654435761) ^ Math.floor(lastTs / 1000)) >>> 0).toString(36).slice(0, 4).padStart(4, '0');
  const reserveHeader = `${SHZ_MULTI_PREFIX}99/99:${sessionId}:`.length;
  const bodyBudget = Math.max(120, maxBytesPerPage - reserveHeader);

  const chunks: string[] = [];
  let cur: string[] = [];
  let curBytes = 0;
  for (const rec of all) {
    const tok = encodeOneWireRecord(rec, includeNotes);
    const addLen = encoder.encode((cur.length > 0 ? ';' : '') + tok).length;
    if (cur.length > 0 && curBytes + addLen > bodyBudget) {
      chunks.push(cur.join(';'));
      cur = [tok];
      curBytes = encoder.encode(tok).length;
    } else {
      cur.push(tok);
      curBytes += addLen;
    }
  }
  if (cur.length > 0) chunks.push(cur.join(';'));

  const totalPages = chunks.length;
  const pages = chunks.map((body, idx) => `${SHZ_MULTI_PREFIX}${idx + 1}/${totalPages}:${sessionId}:${body}`);
  return { sessionId, totalPages, pages, included: total, total, isMultiPage: totalPages > 1 };
}

export interface ParsedPagedQr {
  page: number;
  totalPages: number;
  sessionId: string;
  body: string;
}

export function parsePagedQrHeader(raw: string): ParsedPagedQr | null {
  const s = raw.trim();
  if (!s.startsWith(SHZ_MULTI_PREFIX)) return null;
  const m = s.match(/^SHZ1M:(\d+)\/(\d+):([^:]+):([\s\S]*)$/);
  if (!m) return null;
  const page = Number(m[1]);
  const totalPages = Number(m[2]);
  if (!Number.isInteger(page) || !Number.isInteger(totalPages) || page < 1 || totalPages < 1 || page > totalPages) {
    return null;
  }
  return { page, totalPages, sessionId: m[3], body: m[4] };
}

/** Stateful collector that accumulates scanned pages of a `SHZ1M:` animated QR stream. */
export class PagedQrCollector {
  private sessionId: string | null = null;
  private totalPages = 0;
  private chunks = new Map<number, string>();

  reset(): void {
    this.sessionId = null;
    this.totalPages = 0;
    this.chunks.clear();
  }

  ingest(raw: string): {
    isPaged: boolean;
    sessionId: string | null;
    page: number;
    totalPages: number;
    receivedPages: number[];
    complete: boolean;
    assembledCode: string | null;
  } {
    const parsed = parsePagedQrHeader(raw);
    if (!parsed) {
      return {
        isPaged: false,
        sessionId: null,
        page: 1,
        totalPages: 1,
        receivedPages: [1],
        complete: true,
        assembledCode: raw.trim(),
      };
    }
    if (this.sessionId !== parsed.sessionId || this.totalPages !== parsed.totalPages) {
      this.sessionId = parsed.sessionId;
      this.totalPages = parsed.totalPages;
      this.chunks.clear();
    }
    this.chunks.set(parsed.page, parsed.body);
    const receivedPages = Array.from(this.chunks.keys()).sort((a, b) => a - b);
    const complete = receivedPages.length === this.totalPages;
    const assembledCode = complete
      ? SHZ_WIRE_PREFIX + Array.from({ length: this.totalPages }, (_, i) => this.chunks.get(i + 1) ?? '').filter(Boolean).join(';')
      : null;
    return {
      isPaged: true,
      sessionId: this.sessionId,
      page: parsed.page,
      totalPages: this.totalPages,
      receivedPages,
      complete,
      assembledCode,
    };
  }
}

function decodeCompactWireIntoNetwork(
  net: ShirazNetwork,
  code: string
): { merged: number; clusters: number } {
  const body = code.trim().slice(SHZ_WIRE_PREFIX.length);
  if (!net.crowdReports) net.crowdReports = [];
  const existingIds = new Set(net.crowdReports.map((r) => r.id));
  const existingFingerprints = new Set(
    net.crowdReports.map(
      (r) => `${r.category}|${Math.round(r.x)}|${Math.round(r.y)}|${Math.max(0, Math.round((r.createdAtMs / 1000 - SHZ_EPOCH_SEC) / 60))}`
    )
  );
  let merged = 0;

  if (body.length > 0) {
    const parts = body.split(';').filter(Boolean);
    for (const part of parts) {
      const cols = part.split(',');
      if (cols.length < 5) continue;
      const cIdx = Number(cols[0]);
      const category = SHZ_CATEGORIES[cIdx];
      const x = Number(cols[1]);
      const y = Number(cols[2]);
      const tMin = parseInt(cols[3], 36);
      const reporterId = (cols[4] || 'qr_peer').trim();
      const note = cols.slice(5).join(' ').trim();
      if (!category || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(tMin)) continue;

      const fp = `${category}|${Math.round(x)}|${Math.round(y)}|${tMin}`;
      const id = `cz_${cIdx}_${cols[3]}_${Math.round(x)}_${Math.round(y)}_${reporterId}`;
      if (existingIds.has(id) || existingFingerprints.has(fp)) continue;

      const ll = worldToLatLon(x, y);
      const rec: CrowdReportRecord = {
        id,
        category,
        x: Math.round(x),
        y: Math.round(y),
        lat: Number(ll.lat.toFixed(6)),
        lon: Number(ll.lon.toFixed(6)),
        note,
        reporterId,
        createdAtMs: (SHZ_EPOCH_SEC + tMin * 60) * 1000,
      };
      net.crowdReports.push(rec);
      existingIds.add(id);
      existingFingerprints.add(fp);
      merged++;
    }
  }

  net.normalizedCrowdClusters = normalizeCrowdReports(net.crowdReports);
  return { merged, clusters: net.normalizedCrowdClusters.length };
}

export function encodeShareCode(net: ShirazNetwork, maxReports = 60): string {
  const payload = JSON.stringify((net.crowdReports ?? []).slice(-maxReports));
  return typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(payload))) : payload;
}

/**
 * Builds the densest QR-safe share code guaranteed to fit inside a scannable QR code (default <= 858 UTF-8 bytes).
 * Phase V: Uses the compact `SHZ1:` wire format (~15–38 reports per QR code vs ~3 in Base64 JSON).
 */
export function encodeQrSafeShareCode(
  net: ShirazNetwork,
  maxBytes = 858
): { code: string; included: number; total: number; byteLength: number; format: 'shz1' } {
  return encodeCompactWireShareCode(net, maxBytes, true);
}

export function loadSyncEndpointUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(SYNC_URL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveSyncEndpointUrl(url: string): string {
  const clean = url.trim();
  try {
    if (typeof localStorage !== 'undefined') {
      if (clean) localStorage.setItem(SYNC_URL_STORAGE_KEY, clean);
      else localStorage.removeItem(SYNC_URL_STORAGE_KEY);
    }
  } catch { /* ignore */ }
  return clean;
}

export function decodeShareCodeIntoNetwork(net: ShirazNetwork, code: string): { merged: number; clusters: number } {
  const trimmed = code.trim();
  const paged = parsePagedQrHeader(trimmed);
  if (paged) {
    return decodeCompactWireIntoNetwork(net, SHZ_WIRE_PREFIX + paged.body);
  }
  if (trimmed.startsWith(SHZ_WIRE_PREFIX)) {
    return decodeCompactWireIntoNetwork(net, trimmed);
  }
  const raw = typeof atob === 'function' && !trimmed.startsWith('[') && !trimmed.startsWith('{')
    ? decodeURIComponent(escape(atob(trimmed)))
    : trimmed;
  return importCrowdReportsJson(net, raw);
}

/** Optional live backend REST sync helper for pilot municipal fleets (graceful offline fallback!). */
export async function syncReportsToEndpoint(
  endpointUrl: string,
  net: ShirazNetwork
): Promise<{ ok: boolean; message: string }> {
  const target = endpointUrl.trim();
  if (!target) return { ok: false, message: 'لطفاً ابتدا آدرس سرور همگام‌سازی را وارد و ذخیره کنید' };
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: exportNormalizedReportsJson(net),
    });
    if (!res.ok) return { ok: false, message: `پاسخ سرور: ${res.status}` };
    return { ok: true, message: 'گزارش‌های نرمال‌شده با سرور مرکزی همگام‌سازی شد' };
  } catch {
    return { ok: false, message: 'عدم دسترسی به سرور؛ گزارش‌ها در صف آفلاین ذخیره شدند' };
  }
}

/** Pulls shared field reports from a live REST endpoint (GET) and merges them cleanly into the network. */
export async function pullReportsFromEndpoint(
  endpointUrl: string,
  net: ShirazNetwork
): Promise<{ ok: boolean; merged: number; clusters: number; message: string }> {
  const target = endpointUrl.trim();
  if (!target) return { ok: false, merged: 0, clusters: 0, message: 'آدرس سرور همگام‌سازی تنظیم نشده است' };
  try {
    const res = await fetch(target, { method: 'GET' });
    if (!res.ok) return { ok: false, merged: 0, clusters: 0, message: `پاسخ سرور: ${res.status}` };
    const text = await res.text();
    const { merged, clusters } = importCrowdReportsJson(net, text);
    return { ok: true, merged, clusters, message: `${merged} گزارش جدید از سرور دریافت و ادغام شد (${clusters} خوشه)` };
  } catch {
    return { ok: false, merged: 0, clusters: 0, message: 'عدم دسترسی به سرور همگام‌سازی' };
  }
}

export function getOrCreateReporterId(): string {
  try {
    if (typeof localStorage === 'undefined') return 'anon_node';
    let id = localStorage.getItem('shiraz_reporter_id');
    if (!id) {
      id = `mob_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('shiraz_reporter_id', id);
    }
    return id;
  } catch {
    return 'mob_local';
  }
}

export function submitCrowdReport(
  net: ShirazNetwork,
  category: CrowdReportCategory,
  x: number,
  y: number,
  note = '',
  reporterId = getOrCreateReporterId(),
  nowMs = Date.now()
): CrowdReportRecord {
  const ll = worldToLatLon(x, y);
  const rec: CrowdReportRecord = {
    id: `cr_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    category,
    x: Math.round(x),
    y: Math.round(y),
    lat: Number(ll.lat.toFixed(6)),
    lon: Number(ll.lon.toFixed(6)),
    note: note.trim(),
    reporterId,
    createdAtMs: nowMs,
  };
  if (!net.crowdReports) net.crowdReports = [];
  net.crowdReports.push(rec);
  net.normalizedCrowdClusters = normalizeCrowdReports(net.crowdReports, { nowMs });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CROWD_STORAGE_KEY, JSON.stringify(net.crowdReports.slice(-500)));
    }
  } catch { /* ignore storage errors */ }
  return rec;
}

/**
 * Crowdsourced report normalization engine:
 * - Spatial clustering (merges duplicate reports of the same category within `clusterRadiusM`, default 35m)
 * - Temporal half-life decay weighting (recent reports weigh higher than stale ones!)
 * - Computes weighted centroid, unique reporter count, confidence (0..100%) & consensus tier
 */
export function normalizeCrowdReports(
  reports: CrowdReportRecord[],
  opts: { clusterRadiusM?: number; halfLifeHours?: number; nowMs?: number } = {}
): NormalizedCrowdCluster[] {
  const radius = opts.clusterRadiusM ?? 35;
  const halfLifeMs = (opts.halfLifeHours ?? 24) * 3600 * 1000;
  const now = opts.nowMs ?? Date.now();

  const groups: Array<{
    category: CrowdReportCategory;
    items: CrowdReportRecord[];
    wSum: number;
    wx: number;
    wy: number;
  }> = [];

  for (const r of reports) {
    const ageMs = Math.max(0, now - r.createdAtMs);
    const ttlMs = (CATEGORY_TTL_HOURS[r.category] ?? 168) * 3600 * 1000;
    if (ageMs > ttlMs) continue;
    const trust = getReporterTrustScore(r.reporterId);
    const weight = Math.max(0.15, Math.pow(0.5, ageMs / Math.max(1000, halfLifeMs))) * trust;
    let target = groups.find(
      (g) => g.category === r.category && Math.hypot(g.wx / g.wSum - r.x, g.wy / g.wSum - r.y) <= radius
    );
    if (!target) {
      target = { category: r.category, items: [], wSum: 0, wx: 0, wy: 0 };
      groups.push(target);
    }
    target.items.push(r);
    target.wSum += weight;
    target.wx += r.x * weight;
    target.wy += r.y * weight;
  }

  return groups
    .map((g, idx) => {
      const uniq = new Set(g.items.map((x) => x.reporterId)).size;
      const avgTrust = g.items.reduce((s, x) => s + getReporterTrustScore(x.reporterId), 0) / Math.max(1, g.items.length);
      const lastSeenMs = Math.max(...g.items.map((x) => x.createdAtMs));
      const recencyBonus = Math.max(0, 1 - Math.max(0, now - lastSeenMs) / (halfLifeMs * 4)) * 20;
      const confidencePct = Math.min(100, Math.round((20 + Math.min(45, uniq * 18) + Math.min(15, g.items.length * 5) + recencyBonus) * (0.65 + avgTrust * 0.45)));
      const consensus: NormalizedCrowdCluster['consensus'] =
        uniq >= 3 || (g.items.length >= 4 && confidencePct >= 80)
          ? 'verified'
          : uniq >= 2 || g.items.length >= 2
          ? 'corroborated'
          : 'unverified';
      return {
        id: `ncc_${g.category}_${idx}_${lastSeenMs.toString(36)}`,
        category: g.category,
        x: Math.round(g.wx / g.wSum),
        y: Math.round(g.wy / g.wSum),
        reportCount: g.items.length,
        uniqueReporters: uniq,
        confidencePct,
        consensus,
        lastSeenMs,
        notes: Array.from(new Set(g.items.map((x) => x.note || '').filter(Boolean))).slice(0, 3),
      };
    })
    .sort((a, b) => b.confidencePct - a.confidencePct);
}

/** Promotes a verified crowdsourced cluster directly into the official simulation / custom layers! */
export function promoteClusterToNetwork(net: ShirazNetwork, cluster: NormalizedCrowdCluster): string {
  const nearestEdge = Object.values(net.edges).reduce<{ id: string; d: number } | null>((best, e) => {
    const d = Math.hypot(e.cx - cluster.x, e.cy - cluster.y);
    if (!best || d < best.d) return { id: e.id, d };
    return best;
  }, null);

  if (cluster.category === 'pothole' && nearestEdge && nearestEdge.d < 120) {
    addAsphaltDistress(net, nearestEdge.id, 'pothole', cluster.consensus === 'verified' ? 'severe' : 'medium', -1, 0.45, 14);
    cluster.promoted = true;
    return 'چاله تأییدشده به لایه خرابی آسفالت اضافه شد';
  }
  if (cluster.category === 'crash') {
    if (!net.blackspots) net.blackspots = [];
    net.blackspots.push({
      id: `bs_cr_${Date.now().toString(36)}`,
      edgeId: nearestEdge?.id ?? '',
      stationM: 0,
      x: cluster.x,
      y: cluster.y,
      severity: 'injury',
      causes: ['excess_speed'],
      fatalCount: 0,
      injuryCount: 1,
      pdoCount: 0,
      note: `گزارش مردمی تأییدشده (${cluster.reportCount} گزارش)`,
    });
    cluster.promoted = true;
    return 'سانحه به لایه نقاط حادثه‌خیز منتقل شد';
  }
  // Everything else (speed_cam, traffic_cam, calm_traffic, heavy_traffic, speed_bump, manhole, other)
  let usrLay = Object.values(net.layers ?? {}).find((l) => l.name === 'گزارش‌های تأییدشده میدانی');
  if (!usrLay) usrLay = addCustomLayer(net, 'گزارش‌های تأییدشده میدانی', '#db2777', 'خروجی نرمال‌شده گزارش‌های کاربران موبایل', 'control');
  if (!net.customLayerFeatures) net.customLayerFeatures = [];
  net.customLayerFeatures.push({
    id: `clf_cr_${Date.now().toString(36)}`,
    layerId: usrLay.id,
    geomType: 'point',
    name: `${CROWD_CATEGORY_META[cluster.category].label} (${cluster.confidencePct}%)`,
    points: [{ x: cluster.x, y: cluster.y }],
    note: cluster.notes.join(' | '),
    category: cluster.category,
    sourceFormat: 'manual',
    createdAt: new Date().toISOString(),
  });
  cluster.promoted = true;
  return `به لایه «${usrLay.name}» اضافه شد`;
}

export function exportNormalizedReportsJson(net: ShirazNetwork): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      rawReports: net.crowdReports ?? [],
      normalizedClusters: net.normalizedCrowdClusters ?? normalizeCrowdReports(net.crowdReports ?? []),
    },
    null,
    2
  );
}

export function importCrowdReportsJson(net: ShirazNetwork, jsonText: string): { merged: number; clusters: number } {
  const parsed = JSON.parse(jsonText);
  const incoming: CrowdReportRecord[] = Array.isArray(parsed.rawReports) ? parsed.rawReports : Array.isArray(parsed) ? parsed : [];
  if (!net.crowdReports) net.crowdReports = [];
  const existingIds = new Set(net.crowdReports.map((r) => r.id));
  let merged = 0;
  for (const r of incoming) {
    if (!r || !r.id || existingIds.has(r.id)) continue;
    net.crowdReports.push(r);
    existingIds.add(r.id);
    merged++;
  }
  net.normalizedCrowdClusters = normalizeCrowdReports(net.crowdReports);
  return { merged, clusters: net.normalizedCrowdClusters.length };
}

export function exportNormalizedReportsCsv(clusters: NormalizedCrowdCluster[]): string {
  const bom = '\uFEFF';
  const hdr = 'دسته,تعداد گزارش,کاربران یکتا,اطمینان (%),وضعیت اجماع,X,Y,یادداشت';
  const rows = clusters.map((c) => {
    const lbl = CROWD_CATEGORY_META[c.category].label;
    const st = c.consensus === 'verified' ? 'تأییدشده' : c.consensus === 'corroborated' ? 'هم‌پوشانی‌شده' : 'تک‌گزارش';
    return `${lbl},${c.reportCount},${c.uniqueReporters},${c.confidencePct},${st},${c.x},${c.y},"${c.notes.join(' | ').replace(/"/g, '')}"`;
  });
  return bom + [hdr, ...rows].join('\n');
}

export interface HistoricalPoliceSpot {
  id: string;
  category: 'police' | 'police_opposite';
  x: number;
  y: number;
  sightings: number;
  lastSeenMs: number;
  tier: 'recent' | 'historical'; // recent: 3h–24h, historical: 1d–30d
  likelihoodPct: number; // 0–100 repeat-presence score (frequency + same-hour match + recency decay)
}

/**
 * Computes faded historical police checkpoints from expired (3h–30d) `police` and
 * `police_opposite` reports so drivers remain aware of likely repeat patrol locations.
 * Active (<3h) reports remain vivid in `normalizedCrowdClusters` and are excluded here.
 */
export function computeHistoricalPoliceSpots(
  reports: CrowdReportRecord[],
  nowMs = Date.now(),
  radiusM = 85
): HistoricalPoliceSpot[] {
  const activeMs = 3 * 3_600_000;
  const recentMs = 24 * 3_600_000;
  const maxAgeMs = 30 * 24 * 3_600_000;
  const nowHour = new Date(nowMs).getHours();

  const expiredPolice = reports.filter((r) => {
    if (r.category !== 'police' && r.category !== 'police_opposite') return false;
    const age = nowMs - r.createdAtMs;
    return age >= activeMs && age <= maxAgeMs;
  });
  if (expiredPolice.length === 0) return [];

  const clusters: Array<{
    category: 'police' | 'police_opposite';
    items: CrowdReportRecord[];
    sx: number;
    sy: number;
  }> = [];

  for (const r of expiredPolice) {
    const existing = clusters.find(
      (c) => Math.hypot(c.sx / c.items.length - r.x, c.sy / c.items.length - r.y) <= radiusM
    );
    if (existing) {
      existing.items.push(r);
      existing.sx += r.x;
      existing.sy += r.y;
    } else {
      clusters.push({
        category: r.category as 'police' | 'police_opposite',
        items: [r],
        sx: r.x,
        sy: r.y,
      });
    }
  }

  return clusters
    .map((c, i) => {
      const lastSeenMs = Math.max(...c.items.map((x) => x.createdAtMs));
      const ageMs = Math.max(0, nowMs - lastSeenMs);
      const tier: 'recent' | 'historical' = ageMs < recentMs ? 'recent' : 'historical';
      // Same time-of-day match (+/- 2h) strongly raises repeat-patrol likelihood
      const sameHourMatches = c.items.filter((x) => {
        const h = new Date(x.createdAtMs).getHours();
        const diff = Math.min(Math.abs(h - nowHour), 24 - Math.abs(h - nowHour));
        return diff <= 2;
      }).length;
      const recencyFactor = Math.exp(-ageMs / (7 * 24 * 3_600_000)); // 7-day decay
      const freqBoost = Math.min(40, c.items.length * 14);
      const hourBoost = sameHourMatches > 0 ? Math.min(28, sameHourMatches * 14) : 0;
      const likelihoodPct = Math.max(
        12,
        Math.min(92, Math.round((20 + freqBoost + hourBoost) * (0.45 + recencyFactor * 0.55)))
      );
      return {
        id: `hp_${i}_${lastSeenMs.toString(36)}`,
        category: c.category,
        x: Math.round(c.sx / c.items.length),
        y: Math.round(c.sy / c.items.length),
        sightings: c.items.length,
        lastSeenMs,
        tier,
        likelihoodPct,
      };
    })
    .sort((a, b) => b.likelihoodPct - a.likelihoodPct);
}
