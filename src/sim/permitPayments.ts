import type {
  FleetPermitRecord,
  PermitPaymentKind,
  PermitPaymentRecord,
  ShirazNetwork,
} from './types';

export function getActiveTenantId(net: ShirazNetwork): string {
  return net.tenantId ?? `tenant_${net.activeCityPackId ?? 'shiraz'}`;
}

export function setActiveTenantForCityPack(net: ShirazNetwork, cityPackId: string): string {
  const tid = `tenant_${cityPackId}`;
  net.tenantId = tid;
  return tid;
}

/**
 * Computes renewal/new permit fee in Toman based on fleet category, gross tonnage & overdue days.
 */
export function computePermitFeeToman(
  permit: FleetPermitRecord,
  months = 6,
  kind: PermitPaymentKind = 'renewal',
  nowMs = Date.now(),
): number {
  const baseMonthly =
    permit.fleetCategory === 'truck_heavy'
      ? 650_000
      : permit.fleetCategory === 'truck_medium'
      ? 490_000
      : permit.fleetCategory === 'truck_light'
      ? 380_000
      : permit.fleetCategory === 'bus' || permit.fleetCategory === 'brt'
      ? 240_000
      : 160_000;
  const weightBonus = (permit.weightTons ?? 0) > 10 ? 220_000 * months : 0;
  const overdueDays = Math.max(0, Math.floor((nowMs - permit.permitExpiryMs) / 86_400_000));
  const penalty = kind === 'fine_settlement' ? 850_000 : overdueDays > 7 ? overdueDays * 25_000 : 0;
  if (kind === 'fine_settlement') return penalty;
  if (kind === 'refund') return Math.round(baseMonthly * months * 0.8);
  return Math.round(baseMonthly * months + weightBonus + penalty);
}

export function createPermitPaymentInvoice(
  net: ShirazNetwork,
  permitId: string,
  months = 6,
  kind: PermitPaymentKind = 'renewal',
  note?: string,
): PermitPaymentRecord | null {
  const permit = net.fleetPermits?.[permitId];
  if (!permit) return null;
  const tenantId = getActiveTenantId(net);
  const amountToman = computePermitFeeToman(permit, months, kind);
  const trackingCode = `SHZP-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const rec: PermitPaymentRecord = {
    id: `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId,
    permitId,
    plate: permit.plate,
    kind,
    amountToman,
    monthsAdded: kind === 'renewal' || kind === 'new' ? months : 0,
    status: 'pending',
    trackingCode,
    createdAtIso: new Date().toISOString(),
    note,
  };
  net.permitPayments = net.permitPayments ?? [];
  net.permitPayments.unshift(rec);
  permit.renewalPending = kind === 'renewal';
  return rec;
}

/**
 * Completes payment and atomically extends the linked permit expiry date & clears suspension!
 */
export function markPaymentPaid(
  net: ShirazNetwork,
  paymentId: string,
  gatewayRef?: string,
): { ok: boolean; newExpiryIso?: string } {
  const rec = (net.permitPayments ?? []).find((p) => p.id === paymentId);
  if (!rec || rec.status === 'paid' || rec.status === 'reconciled') return { ok: false };
  rec.status = 'paid';
  rec.paidAtIso = new Date().toISOString();
  rec.gatewayRef = gatewayRef ?? `GW-${Math.floor(100000 + Math.random() * 900000)}`;

  const permit = net.fleetPermits?.[rec.permitId];
  if (permit && rec.monthsAdded > 0) {
    const baseMs = Math.max(Date.now(), permit.permitExpiryMs);
    permit.permitExpiryMs = baseMs + rec.monthsAdded * 30 * 86_400_000;
    permit.suspended = false;
    permit.suspendReason = undefined;
    permit.renewalPending = false;
    return { ok: true, newExpiryIso: new Date(permit.permitExpiryMs).toISOString().slice(0, 10) };
  }
  return { ok: true };
}

export function reconcilePaidPayments(net: ShirazNetwork): {
  reconciledCount: number;
  totalReconciledToman: number;
  pendingCount: number;
  pendingToman: number;
} {
  const list = (net.permitPayments ?? []).filter((p) => p.tenantId === getActiveTenantId(net));
  let reconciledCount = 0;
  let totalReconciledToman = 0;
  let pendingCount = 0;
  let pendingToman = 0;
  const nowIso = new Date().toISOString();

  for (const p of list) {
    if (p.status === 'paid') {
      p.status = 'reconciled';
      p.reconciledAtIso = nowIso;
      reconciledCount++;
      totalReconciledToman += p.amountToman;
    } else if (p.status === 'reconciled') {
      totalReconciledToman += p.amountToman;
    } else if (p.status === 'pending') {
      pendingCount++;
      pendingToman += p.amountToman;
    }
  }
  return { reconciledCount, totalReconciledToman, pendingCount, pendingToman };
}

export function exportPaymentsLedgerCsv(net: ShirazNetwork): string {
  const tid = getActiveTenantId(net);
  const rows = (net.permitPayments ?? []).filter((p) => p.tenantId === tid);
  const header = ['شناسه', 'مستأجر/شهر', 'پلاک', 'نوع', 'مبلغ(تومان)', 'ماه‌های اضافه‌شده', 'وضعیت', 'کد رهگیری', 'مرجع درگاه', 'تاریخ'].join(',');
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [r.id, r.tenantId, r.plate, r.kind, r.amountToman, r.monthsAdded, r.status, r.trackingCode, r.gatewayRef ?? '', r.createdAtIso.slice(0, 10)]
      .map(esc)
      .join(','),
  );
  return `\uFEFF${header}\n${lines.join('\n')}`;
}
