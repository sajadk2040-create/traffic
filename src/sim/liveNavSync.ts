/**
 * Phase CB: Real-Time Operator -> Citizen Navigator Live Sync Bus
 *
 * Dual-transport, zero-external-dependency instant propagation:
 *   1. BroadcastChannel('shiraz_live_nav_v1') — <5ms sync across tabs/windows on the same device
 *   2. Server-Sent Events (/api/live-events)   — live HTTP push to all connected citizen browsers
 *
 * Enforces confidentiality redaction before displaying any message inside the citizen navigator.
 */

export type LiveNavEventKind =
  | 'emergency_applied'
  | 'emergency_reverted'
  | 'event_published'
  | 'work_zone_added'
  | 'parking_updated'
  | 'tow_away_alert';

export interface LiveNavChangeEvent {
  id: string;
  rev: number;
  kind: LiveNavEventKind;
  edgeIds: string[];
  message: string;
  confidential?: boolean;
  priority: 'P0' | 'P1' | 'P2';
  atIso: string;
}

const CHANNEL_NAME = 'shiraz_live_nav_v1';
let localRev = 0;

/** Never leaks internal/security causes to citizen navigators */
export function sanitizePublicNavEvent(evt: LiveNavChangeEvent): LiveNavChangeEvent {
  if (!evt.confidential) return evt;
  return {
    ...evt,
    message:
      evt.kind === 'emergency_reverted'
        ? 'محدودیت موقت پایان یافت و مسیر بازگشایی شد.'
        : 'محدودیت موقت ترافیکی — مسیر جایگزین در مسیریاب فعال است.',
  };
}

export function publishLiveNavEvent(
  input: Omit<LiveNavChangeEvent, 'id' | 'rev' | 'atIso'>,
): LiveNavChangeEvent {
  localRev += 1;
  const evt: LiveNavChangeEvent = sanitizePublicNavEvent({
    ...input,
    id: `ln_${Date.now().toString(36)}_${localRev}`,
    rev: localRev,
    atIso: new Date().toISOString(),
  });
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(evt);
      ch.close();
    }
  } catch { /* ignore in non-browser/test envs */ }
  return evt;
}

/**
 * Subscribes to live operator updates from both BroadcastChannel (same browser)
 * and Server-Sent Events (`/api/live-events`, remote server push).
 * Returns an unsubscribe cleanup callback.
 */
export function subscribeLiveNavEvents(
  onEvent: (evt: LiveNavChangeEvent) => void,
  opts?: { sseUrl?: string },
): () => void {
  const seen = new Set<string>();
  const deliver = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const evt = raw as LiveNavChangeEvent;
    if (!evt.id || seen.has(evt.id)) return;
    seen.add(evt.id);
    if (seen.size > 200) {
      const first = seen.values().next().value;
      if (first) seen.delete(first);
    }
    onEvent(sanitizePublicNavEvent(evt));
  };

  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (e) => deliver(e.data);
    }
  } catch { /* ignore */ }

  let es: EventSource | null = null;
  try {
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(opts?.sseUrl ?? '/api/live-events');
      es.onmessage = (e) => {
        try {
          deliver(JSON.parse(e.data));
        } catch { /* ignore heartbeat/malformed */ }
      };
      es.onerror = () => {
        // Browser auto-reconnects SSE cleanly; silent when offline
      };
    }
  } catch { /* ignore */ }

  return () => {
    try { ch?.close(); } catch { /* ignore */ }
    try { es?.close(); } catch { /* ignore */ }
  };
}
