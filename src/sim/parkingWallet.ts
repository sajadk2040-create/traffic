import { cancelParkingReservation, reserveParkingSpot, type ParkingReservation } from './smartParking';
import type { ShirazNetwork } from './types';

export interface WalletTx {
  id: string;
  atMs: number;
  kind: 'topup' | 'deposit_hold' | 'wallet_refund' | 'operator_fee' | 'reschedule';
  amountToman: number; // positive = credit, negative = debit
  label: string;
  refCode?: string;
}

export interface ParkingWalletState {
  balanceToman: number;
  heldDepositByCode: Record<string, number>;
  operatorRetainedTotalToman: number;
  transactions: WalletTx[];
}

const WALLET_KEY = 'shiraz_parking_wallet_v1';

export const CANCELLATION_POLICY = {
  /** Upfront deposit percentage (capped at min 1-hour tariff) to deter no-shows without overcharging */
  depositSharePct: 35,
  /** Within first 5 minutes of booking: 100% credit return to in-app wallet (zero bank fee) */
  freeCancelGraceMin: 5,
  /** Late cancel: 80% returned as in-app mobility credit wallet, 20% compensates operator */
  lateCancelWalletCreditPct: 80,
  /** Hold expiry (no-show): 70% operator compensation, 30% goodwill wallet credit */
  noShowOperatorPct: 70,
} as const;

export function loadWalletState(): ParkingWalletState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(WALLET_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ParkingWalletState;
        if (typeof parsed?.balanceToman === 'number') return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {
    balanceToman: 150000, // Starter demo credit so citizens can immediately try paid reservation
    heldDepositByCode: {},
    operatorRetainedTotalToman: 0,
    transactions: [
      {
        id: 'tx_init',
        atMs: Date.now(),
        kind: 'topup',
        amountToman: 150000,
        label: 'موجودی هدیه اولیه کیف پول پارکینگ و تردد',
      },
    ],
  };
}

export function saveWalletState(st: ParkingWalletState): ParkingWalletState {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WALLET_KEY, JSON.stringify(st));
    }
  } catch {
    // ignore
  }
  return st;
}

export function topUpWallet(st: ParkingWalletState, amountToman: number): ParkingWalletState {
  const amt = Math.max(0, Math.round(amountToman));
  if (amt <= 0) return st;
  const next: ParkingWalletState = {
    ...st,
    balanceToman: st.balanceToman + amt,
    transactions: [
      { id: `tx_${Date.now().toString(36)}`, atMs: Date.now(), kind: 'topup', amountToman: amt, label: 'شارژ کیف پول اعتباری پارکینگ' },
      ...st.transactions.slice(0, 29),
    ],
  };
  return saveWalletState(next);
}

export function computeReservationDeposit(quotedPriceToman: number): number {
  const raw = Math.round(((quotedPriceToman * CANCELLATION_POLICY.depositSharePct) / 100) / 1000) * 1000;
  return Math.max(10000, Math.min(quotedPriceToman, raw));
}

export function payAndReserveWithWallet(
  net: ShirazNetwork,
  wallet: ParkingWalletState,
  lotId: string,
  plate: string,
  durationMin = 120,
  hourOfDay = 18,
  nowMs = Date.now(),
): { ok: true; reservation: ParkingReservation; depositToman: number; wallet: ParkingWalletState } | { ok: false; error: string } {
  // Quote first without mutating network
  const trialNet: ShirazNetwork = {
    ...net,
    parkingReservations: [...(net.parkingReservations ?? [])],
  };
  const q = reserveParkingSpot(trialNet, lotId, plate, durationMin, hourOfDay, nowMs);
  if (!q.ok) return q;

  const deposit = computeReservationDeposit(q.reservation.quotedPriceToman);
  if (wallet.balanceToman < deposit) {
    return {
      ok: false,
      error: `موجودی کیف پول (${wallet.balanceToman.toLocaleString('fa-IR')} تومان) برای بیعانه رزرو (${deposit.toLocaleString('fa-IR')} تومان) کافی نیست`,
    };
  }

  // Commit real reservation onto `net`
  const real = reserveParkingSpot(net, lotId, plate, durationMin, hourOfDay, nowMs);
  if (!real.ok) return real;

  const nextWallet: ParkingWalletState = {
    balanceToman: wallet.balanceToman - deposit,
    heldDepositByCode: { ...wallet.heldDepositByCode, [real.reservation.code]: deposit },
    operatorRetainedTotalToman: wallet.operatorRetainedTotalToman,
    transactions: [
      {
        id: `tx_${Date.now().toString(36)}`,
        atMs: nowMs,
        kind: 'deposit_hold',
        amountToman: -deposit,
        label: `بیعانه ضد عدم‌مراجعه رزرو ${real.reservation.code} (${real.reservation.lotName})`,
        refCode: real.reservation.code,
      },
      ...wallet.transactions.slice(0, 29),
    ],
  };
  saveWalletState(nextWallet);
  return { ok: true, reservation: real.reservation, depositToman: deposit, wallet: nextWallet };
}

/**
 * Cancels a reservation WITHOUT bank card refund overhead:
 * credits back directly to the in-app Mobility Wallet (100% within 5-min grace,
 * 80% wallet credit / 20% operator compensation after 5 min).
 */
export function cancelReservationToWallet(
  net: ShirazNetwork,
  wallet: ParkingWalletState,
  code: string,
  nowMs = Date.now(),
): { ok: boolean; walletCreditToman: number; operatorFeeToman: number; wallet: ParkingWalletState; message: string } {
  const rec = net.parkingReservations?.find((r) => r.code === code && r.status === 'held');
  if (!rec) {
    return { ok: false, walletCreditToman: 0, operatorFeeToman: 0, wallet, message: 'رزرو فعال یافت نشد' };
  }
  cancelParkingReservation(net, code);

  const deposit = wallet.heldDepositByCode[code] ?? 0;
  const elapsedMin = (nowMs - rec.createdAtMs) / 60_000;
  const isGrace = elapsedMin <= CANCELLATION_POLICY.freeCancelGraceMin;
  const credit = isGrace
    ? deposit
    : Math.round(((deposit * CANCELLATION_POLICY.lateCancelWalletCreditPct) / 100) / 1000) * 1000;
  const opFee = Math.max(0, deposit - credit);

  const nextHeld = { ...wallet.heldDepositByCode };
  delete nextHeld[code];
  const txs = [...wallet.transactions];
  if (credit > 0) {
    txs.unshift({
      id: `tx_ref_${Date.now().toString(36)}`,
      atMs: nowMs,
      kind: 'wallet_refund',
      amountToman: credit,
      label: isGrace
        ? `بازگشت ۱۰۰٪ فوری به کیف پول (لغو زیر ۵ دقیقه) — ${code}`
        : `بازگشت ۸۰٪ به اعتبار کیف پول (بدون عودت بانکی) — ${code}`,
      refCode: code,
    });
  }
  if (opFee > 0) {
    txs.unshift({
      id: `tx_fee_${Date.now().toString(36)}`,
      atMs: nowMs,
      kind: 'operator_fee',
      amountToman: 0,
      label: `جبران توقف ظرفیت برای بهره‌بردار پارکینگ: ${opFee.toLocaleString('fa-IR')} تومان`,
      refCode: code,
    });
  }

  const nextWallet: ParkingWalletState = {
    balanceToman: wallet.balanceToman + credit,
    heldDepositByCode: nextHeld,
    operatorRetainedTotalToman: wallet.operatorRetainedTotalToman + opFee,
    transactions: txs.slice(0, 30),
  };
  saveWalletState(nextWallet);

  const message =
    deposit === 0
      ? `رزرو ${code} لغو و ظرفیت آزاد شد`
      : isGrace
      ? `لغو رایگان (زیر ۵ دقیقه): ${credit.toLocaleString('fa-IR')} تومان فوری به کیف پول برگشت`
      : `${credit.toLocaleString('fa-IR')} تومان به اعتبار کیف پول برگشت (بدون کارمزد بانکی) · ${opFee.toLocaleString('fa-IR')} تومان سهم بهره‌بردار`;
  return { ok: true, walletCreditToman: credit, operatorFeeToman: opFee, wallet: nextWallet, message };
}

/** Shifts arrival hold window +15 min for FREE (max once) instead of forcing a cancellation! */
export function rescheduleReservationHold(
  net: ShirazNetwork,
  code: string,
  extraMin = 15,
  nowMs = Date.now(),
): { ok: boolean; newHoldExpiresAtMs?: number; message: string } {
  const rec = net.parkingReservations?.find((r) => r.code === code && r.status === 'held' && r.holdExpiresAtMs > nowMs);
  if (!rec) return { ok: false, message: 'رزرو قابل تمدید یافت نشد' };
  const maxAllowedMs = rec.createdAtMs + 45 * 60_000;
  const targetMs = Math.min(maxAllowedMs, rec.holdExpiresAtMs + extraMin * 60_000);
  if (targetMs <= rec.holdExpiresAtMs) {
    return { ok: false, message: 'سقف تمدید رایگان جابه‌جایی زمان ورود (۴۵ دقیقه) تکمیل شده است' };
  }
  rec.holdExpiresAtMs = targetMs;
  return {
    ok: true,
    newHoldExpiresAtMs: targetMs,
    message: `زمان ورود بدون لغو و بدون هزینه تا ${Math.round((targetMs - nowMs) / 60_000)} دقیقه دیگر تمدید شد`,
  };
}

/**
 * Transfers an active held reservation to a different vehicle plate WITHOUT cancelling or refunding!
 */
export function transferReservationPlate(
  net: ShirazNetwork,
  code: string,
  newPlate: string,
  nowMs = Date.now(),
): { ok: boolean; message: string } {
  const clean = newPlate.trim();
  if (clean.length < 3) return { ok: false, message: 'پلاک مقصد نامعتبر است' };
  const rec = net.parkingReservations?.find(
    (r) => r.code === code && r.status === 'held' && r.holdExpiresAtMs > nowMs,
  );
  if (!rec) return { ok: false, message: 'رزرو قابل انتقال یافت نشد' };
  if (rec.plate === clean) return { ok: false, message: 'پلاک جدید با پلاک فعلی یکی است' };
  const conflict = net.parkingReservations?.find(
    (r) => r.code !== code && r.plate === clean && r.status === 'held' && r.holdExpiresAtMs > nowMs,
  );
  if (conflict) return { ok: false, message: `پلاک ${clean} هم‌اکنون رزرو فعال دیگری دارد` };
  const old = rec.plate;
  rec.plate = clean;
  return {
    ok: true,
    message: `رزرو ${code} بدون لغو و بدون کارمزد از پلاک ${old} به ${clean} منتقل شد`,
  };
}

