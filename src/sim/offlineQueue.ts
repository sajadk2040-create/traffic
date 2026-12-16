/**
 * Offline IndexedDB Outbox Queue for mobile field inspectors & citizen crash/hazard reports.
 * Gracefully falls back to an in-memory store when IndexedDB is unavailable (Node tests / private mode).
 */
export type OfflineQueueKind = 'crash_report' | 'citizen_report' | 'freight_stop' | 'inspection_log';

export interface OfflineOutboxItem {
  id: string;
  kind: OfflineQueueKind;
  payload: Record<string, unknown>;
  createdAtIso: string;
  retryCount: number;
  lastError?: string;
}

const DB_NAME = 'shiraz_traffic_offline_outbox_v1';
const STORE_NAME = 'outbox';
const memFallback: OfflineOutboxItem[] = [];

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineItem(
  kind: OfflineQueueKind,
  payload: Record<string, unknown>,
): Promise<OfflineOutboxItem> {
  const item: OfflineOutboxItem = {
    id: `obx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind,
    payload,
    createdAtIso: new Date().toISOString(),
    retryCount: 0,
  };
  if (!hasIdb()) {
    memFallback.push(item);
    return item;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return item;
}

export async function listOfflineQueue(): Promise<OfflineOutboxItem[]> {
  if (!hasIdb()) return [...memFallback];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result ?? []) as OfflineOutboxItem[]);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteOfflineItem(id: string): Promise<void> {
  if (!hasIdb()) {
    const idx = memFallback.findIndex((i) => i.id === id);
    if (idx >= 0) memFallback.splice(idx, 1);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function flushOfflineQueue(
  sender: (item: OfflineOutboxItem) => Promise<boolean>,
): Promise<{ sent: number; failed: number; remaining: number }> {
  const items = await listOfflineQueue();
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    try {
      const ok = await sender(item);
      if (ok) {
        await deleteOfflineItem(item.id);
        sent++;
      } else {
        failed++;
      }
    } catch (err) {
      item.retryCount += 1;
      item.lastError = String((err as Error)?.message ?? err);
      if (hasIdb()) {
        const db = await openDb();
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(item);
          tx.oncomplete = () => resolve();
        });
      }
      failed++;
    }
  }
  const remaining = (await listOfflineQueue()).length;
  return { sent, failed, remaining };
}
