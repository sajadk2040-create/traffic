/**
 * Phase BM: Zero-Data-Loss Client Storage Migration Runner & Full Checksummed Backup/Restore.
 * Protects all citizen & engineer localStorage records (wallet, shortcuts, plates, POIs, crowd reports,
 * maintenance logs, offline queues, preferences) across app upgrades.
 */

export const CLIENT_SCHEMA_VERSION_KEY = 'mt_client_schema_v';
export const PRE_MIGRATE_BACKUP_KEY = 'mt_pre_migrate_snapshot_v1';
export const CURRENT_CLIENT_SCHEMA_VERSION = 2;

export const MANAGED_STORAGE_KEYS = [
  'shiraz_maint_log_v1',
  'shiraz_reporter_id',
  'shiraz_crowd_reports_v1',
  'shiraz_reporter_trust_v1',
  'shiraz_crowd_offline_queue_v1',
  'shiraz_crowd_sync_url_v1',
  'shiraz_favorite_places_v1',
  'shiraz_quick_shortcuts_v1',
  'shiraz_custom_pois_v1',
  'shiraz_poi_crowd_checks_v1',
  'shiraz_saved_parked_car_v1',
  'shiraz_parking_wallet_v1',
  'shiraz_family_plates_v1',
  'shiraz_audio_mode_v1',
  'shiraz_voice_pack_v1',
  'shiraz_voice_rate_v1',
  'shiraz_probe_log_v1',
  'shiraz_boq_rates_v1',
] as const;

export interface FullClientBackupBundle {
  format: 'shiraz-traffic-backup';
  schemaVersion: number;
  exportedAtIso: string;
  keyCount: number;
  data: Record<string, string>;
  sha256: string;
}

/** Deterministic SHA-256 hex digest (uses WebCrypto when available; safe sync fallback for test runtimes) */
export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // FNV-1a double-width fallback only if subtle crypto is absent (e.g. non-secure HTTP origins)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `fnv:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export interface MigrationResult {
  fromVersion: number;
  toVersion: number;
  migratedSteps: string[];
  snapshotSaved: boolean;
}

/**
 * Runs forward-only, non-destructive localStorage migrations on app boot.
 * Never deletes user data; saves a snapshot before applying any schema transform.
 */
export function runClientMigrations(storage?: Storage): MigrationResult {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) {
    return { fromVersion: CURRENT_CLIENT_SCHEMA_VERSION, toVersion: CURRENT_CLIENT_SCHEMA_VERSION, migratedSteps: [], snapshotSaved: false };
  }

  const fromVersion = Number(store.getItem(CLIENT_SCHEMA_VERSION_KEY) ?? 0);
  if (fromVersion >= CURRENT_CLIENT_SCHEMA_VERSION) {
    return { fromVersion, toVersion: fromVersion, migratedSteps: [], snapshotSaved: false };
  }

  // 1) Take non-destructive snapshot of existing managed keys before modifying anything
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k || k === PRE_MIGRATE_BACKUP_KEY) continue;
    const v = store.getItem(k);
    if (v !== null) snapshot[k] = v;
  }
  let snapshotSaved = false;
  if (Object.keys(snapshot).length > 0) {
    try {
      store.setItem(PRE_MIGRATE_BACKUP_KEY, JSON.stringify({ version: fromVersion, atIso: new Date().toISOString(), snapshot }));
      snapshotSaved = true;
    } catch {
      // ignore quota failure — continue forward safely
    }
  }

  const migratedSteps: string[] = [];

  // Migration v0 -> v1: normalize wallet object & ensure reporter ID format is preserved
  if (fromVersion < 1) {
    const wRaw = store.getItem('shiraz_parking_wallet_v1');
    if (wRaw) {
      try {
        const w = JSON.parse(wRaw);
        if (typeof w.operatorRetainedTotalToman !== 'number') w.operatorRetainedTotalToman = 0;
        if (!Array.isArray(w.transactions)) w.transactions = [];
        store.setItem('shiraz_parking_wallet_v1', JSON.stringify(w));
      } catch {
        // leave untouched to avoid destroying raw payload
      }
    }
    migratedSteps.push('v0→v1:wallet_defaults');
  }

  // Migration v1 -> v2: ensure crowdReports entries carry safe numeric upvotes/downvotes fields
  if (fromVersion < 2) {
    const cRaw = store.getItem('shiraz_crowd_reports_v1');
    if (cRaw) {
      try {
        const arr = JSON.parse(cRaw);
        if (Array.isArray(arr)) {
          const normalized = arr.map((r: any) => ({
            ...r,
            upvotes: typeof r?.upvotes === 'number' ? r.upvotes : 0,
            downvotes: typeof r?.downvotes === 'number' ? r.downvotes : 0,
          }));
          store.setItem('shiraz_crowd_reports_v1', JSON.stringify(normalized));
        }
      } catch {
        // leave untouched
      }
    }
    migratedSteps.push('v1→v2:crowd_votes_backfill');
  }

  store.setItem(CLIENT_SCHEMA_VERSION_KEY, String(CURRENT_CLIENT_SCHEMA_VERSION));
  return { fromVersion, toVersion: CURRENT_CLIENT_SCHEMA_VERSION, migratedSteps, snapshotSaved };
}

export async function exportFullClientBackupJson(storage?: Storage): Promise<FullClientBackupBundle> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const data: Record<string, string> = {};
  if (store) {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || k === PRE_MIGRATE_BACKUP_KEY) continue;
      if (k.startsWith('shiraz_') || k.startsWith('mt_') || (MANAGED_STORAGE_KEYS as readonly string[]).includes(k)) {
        const v = store.getItem(k);
        if (v !== null) data[k] = v;
      }
    }
  }
  const canonical = JSON.stringify(Object.keys(data).sort().map((k) => [k, data[k]]));
  const sha256 = await sha256Hex(canonical);
  return {
    format: 'shiraz-traffic-backup',
    schemaVersion: CURRENT_CLIENT_SCHEMA_VERSION,
    exportedAtIso: new Date().toISOString(),
    keyCount: Object.keys(data).length,
    data,
    sha256,
  };
}

export async function restoreFullClientBackupJson(
  rawJson: string,
  storage?: Storage,
): Promise<{ ok: true; restoredKeys: number } | { ok: false; error: string }> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return { ok: false, error: 'مرورگر دسترسی به localStorage ندارد' };

  let parsed: FullClientBackupBundle;
  try {
    parsed = JSON.parse(rawJson) as FullClientBackupBundle;
  } catch {
    return { ok: false, error: 'فایل پشتیبان JSON نامعتبر است' };
  }
  if (parsed?.format !== 'shiraz-traffic-backup' || !parsed.data || typeof parsed.sha256 !== 'string') {
    return { ok: false, error: 'ساختار فایل پشتیبان شناسایی نشد' };
  }

  const canonical = JSON.stringify(Object.keys(parsed.data).sort().map((k) => [k, parsed.data[k]]));
  const computed = await sha256Hex(canonical);
  if (computed !== parsed.sha256) {
    return { ok: false, error: 'عدم تطابق Checksum (SHA-256) — فایل پشتیبان دستکاری یا ناقص است؛ هیچ داده‌ای تغییر نکرد' };
  }

  let restoredKeys = 0;
  for (const [k, v] of Object.entries(parsed.data)) {
    if (typeof v === 'string') {
      store.setItem(k, v);
      restoredKeys++;
    }
  }
  // Immediately migrate if restoring an older backup version
  runClientMigrations(store);
  return { ok: true, restoredKeys };
}
