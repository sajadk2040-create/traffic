import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import { ORG_ROLES, ORG_ROLE_ORDER } from '../sim/orgRbac';
import type { OrgRoleId, ShirazNetwork } from '../sim/types';
import {
  exportFullClientBackupJson,
  restoreFullClientBackupJson,
} from '../sim/clientMigrations';
import { downloadTextFile } from '../utils/format';

export type AuditSeverity = 'info' | 'warn' | 'security' | 'critical';
export type AuditCategory = 'auth' | 'licensing' | 'security' | 'admin' | 'finance' | 'crash' | 'anpr';
export type ActionableKind = 'kick_session' | 'lock_user' | 'unlock_user' | 'reset_risk' | 'approve_device_swap';

interface AuditLogRow {
  id: string;
  atIso: string;
  actorRole: string;
  targetUserId?: string;
  category: AuditCategory;
  severity: AuditSeverity;
  action: string;
  detail: string;
  ipAddr: string;
  deviceLabel?: string;
  actionableKind?: ActionableKind;
  actionableRef?: string;
  remediationStatus: 'open' | 'resolved';
  remediatedBy?: string;
}

interface ManagedUserRow {
  id: string;
  username: string;
  fullName: string;
  phone: string;
  email: string;
  roleId: OrgRoleId;
  active: boolean;
  locked: boolean;
  mustChangePassword: boolean;
  sharingRiskScore: number;
  deviceSwapCountMonth: number;
  activeSessionCount: number;
}

export interface SecurityAdminModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const SEAT_LIMIT = 10;
const SEVERITY_META: Record<AuditSeverity, { label: string; cls: string }> = {
  info: { label: 'اطلاعات', cls: 'bg-sky-100 text-sky-900 border-sky-200' },
  warn: { label: 'هشدار', cls: 'bg-amber-100 text-amber-900 border-amber-200' },
  security: { label: 'امنیتی', cls: 'bg-orange-100 text-orange-950 border-orange-300' },
  critical: { label: 'بحرانی', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
};

const ACTION_LABEL: Record<ActionableKind, string> = {
  kick_session: 'قطع نشست',
  lock_user: 'قفل کاربر',
  unlock_user: 'بازکردن قفل',
  reset_risk: 'صفرکردن ریسک',
  approve_device_swap: 'تأیید دستگاه',
};

export const SecurityAdminModal: React.FC<SecurityAdminModalProps> = ({ open, onClose, net, onToast }) => {
  const apiBase = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? '';
  const tenantId = net.tenantId ?? 'tenant_shiraz';

  const [tab, setTab] = useState<'logs' | 'users' | 'recovery'>('logs');
  const [sevFilter, setSevFilter] = useState<AuditSeverity | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [users, setUsers] = useState<ManagedUserRow[]>([
    {
      id: 'u_demo_1',
      username: 'deputy.mgr',
      fullName: 'مدیر معاونت حمل‌ونقل',
      phone: '09170000001',
      email: 'deputy@example.invalid',
      roleId: 'deputy',
      active: true,
      locked: false,
      mustChangePassword: false,
      sharingRiskScore: 0,
      deviceSwapCountMonth: 1,
      activeSessionCount: 1,
    },
    {
      id: 'u_demo_2',
      username: 'studies.eng1',
      fullName: 'کارشناس مطالعات ترافیک',
      phone: '09170000002',
      email: 'studies1@example.invalid',
      roleId: 'studies_dir',
      active: true,
      locked: false,
      mustChangePassword: false,
      sharingRiskScore: 45,
      deviceSwapCountMonth: 3,
      activeSessionCount: 1,
    },
    {
      id: 'u_demo_3',
      username: 'freight.insp1',
      fullName: 'بازرس میدانی حمل بار',
      phone: '09170000003',
      email: 'insp1@example.invalid',
      roleId: 'field_inspector',
      active: true,
      locked: true,
      mustChangePassword: false,
      sharingRiskScore: 20,
      deviceSwapCountMonth: 1,
      activeSessionCount: 0,
    },
  ]);

  const [logs, setLogs] = useState<AuditLogRow[]>([
    {
      id: 'log_01',
      atIso: new Date(Date.now() - 4 * 60_000).toISOString(),
      actorRole: 'studies_dir',
      targetUserId: 'u_demo_2',
      category: 'security',
      severity: 'security',
      action: 'auth.concurrent_blocked',
      detail: 'تلاش ورود هم‌زمان studies.eng1 از «لپ‌تاپ دوم» مسدود شد (نشست فعال روی «رایانه دفتر»)',
      ipAddr: '185.40.12.91',
      deviceLabel: 'لپ‌تاپ دوم',
      actionableKind: 'kick_session',
      actionableRef: 'sid_active_2',
      remediationStatus: 'open',
    },
    {
      id: 'log_02',
      atIso: new Date(Date.now() - 18 * 60_000).toISOString(),
      actorRole: 'field_inspector',
      targetUserId: 'u_demo_3',
      category: 'security',
      severity: 'critical',
      action: 'auth.account_locked',
      detail: 'قفل موقت حساب freight.insp1 پس از ۵ تلاش ناموفق رمز عبور',
      ipAddr: '5.114.22.14',
      deviceLabel: 'Android Chrome',
      actionableKind: 'unlock_user',
      actionableRef: 'u_demo_3',
      remediationStatus: 'open',
    },
    {
      id: 'log_03',
      atIso: new Date(Date.now() - 42 * 60_000).toISOString(),
      actorRole: 'deputy',
      targetUserId: 'u_demo_2',
      category: 'licensing',
      severity: 'warn',
      action: 'auth.device_swap_high',
      detail: 'تعداد تعویض دستگاه ماهانه studies.eng1 به ۳ از ۴ رسیده است',
      ipAddr: '185.40.12.14',
      actionableKind: 'reset_risk',
      actionableRef: 'u_demo_2',
      remediationStatus: 'open',
    },
  ]);

  // Edit user state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<ManagedUserRow>>({});
  const [newUserName, setNewUserName] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserRole, setNewUserRole] = useState<OrgRoleId>('studies_dir');

  // Self-service forgot/reset password state
  const [recIdentifier, setRecIdentifier] = useState('studies.eng1');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number>(0);
  const [otpInput, setOtpInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryTargetHint, setRecoveryTargetHint] = useState('');

  const filteredLogs = useMemo(
    () =>
      logs.filter(
        (l) =>
          (sevFilter === 'all' || l.severity === sevFilter) &&
          (statusFilter === 'all' || l.remediationStatus === statusFilter),
      ),
    [logs, sevFilter, statusFilter],
  );
  const activeSeatCount = useMemo(() => users.filter((u) => u.active).length, [users]);

  if (!open) return null;

  const appendLocalLog = (row: Omit<AuditLogRow, 'id' | 'atIso' | 'remediationStatus'>) => {
    setLogs((prev) => [
      {
        id: `log_${Date.now().toString(36)}`,
        atIso: new Date().toISOString(),
        remediationStatus: 'open',
        ...row,
      },
      ...prev,
    ]);
  };

  const handleRemediate = async (log: AuditLogRow) => {
    const kind = log.actionableKind;
    if (apiBase) {
      try {
        await fetch(`${apiBase}/api/audit-logs/${log.id}/remediate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tenant-Id': tenantId, 'X-Org-Role': 'deputy' },
          body: JSON.stringify({ action: kind }),
        });
      } catch {
        // Offline preview fallback continues seamlessly below
      }
    }
    if (kind === 'kick_session' && log.targetUserId) {
      setUsers((prev) => prev.map((u) => (u.id === log.targetUserId ? { ...u, activeSessionCount: 0 } : u)));
    } else if (kind === 'lock_user' && log.targetUserId) {
      setUsers((prev) => prev.map((u) => (u.id === log.targetUserId ? { ...u, active: false, activeSessionCount: 0 } : u)));
    } else if (kind === 'unlock_user' && log.targetUserId) {
      setUsers((prev) => prev.map((u) => (u.id === log.targetUserId ? { ...u, locked: false, active: true } : u)));
    } else if ((kind === 'reset_risk' || kind === 'approve_device_swap') && log.targetUserId) {
      setUsers((prev) => prev.map((u) => (u.id === log.targetUserId ? { ...u, sharingRiskScore: 0, deviceSwapCountMonth: 0 } : u)));
    }
    setLogs((prev) =>
      prev.map((l) => (l.id === log.id ? { ...l, remediationStatus: 'resolved', remediatedBy: 'deputy' } : l)),
    );
    appendLocalLog({
      actorRole: 'deputy',
      targetUserId: log.targetUserId,
      category: 'admin',
      severity: 'info',
      action: `audit.remediated.${kind ?? 'resolve'}`,
      detail: `اقدام مستقیم از لاگ ${log.id} (${kind ? ACTION_LABEL[kind] : 'بستن مورد'}) انجام شد`,
      ipAddr: '127.0.0.1',
    });
    onToast(`اقدام «${kind ? ACTION_LABEL[kind] : 'رسیدگی'}» مستقیماً از لاگ انجام شد`);
  };

  const handleSaveUserEdit = (u: ManagedUserRow) => {
    setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, ...editDraft } : x)));
    appendLocalLog({
      actorRole: 'deputy',
      targetUserId: u.id,
      category: 'admin',
      severity: 'info',
      action: 'user.updated',
      detail: `ویرایش مشخصات کاربر ${u.username} توسط مدیر`,
      ipAddr: '127.0.0.1',
    });
    setEditingId(null);
    onToast(`تغییرات کاربر «${u.username}» ذخیره و در لاگ ثبت شد`);
  };

  const handleForceReset = (u: ManagedUserRow) => {
    const tempPwd = `Tmp-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    setUsers((prev) =>
      prev.map((x) => (x.id === u.id ? { ...x, mustChangePassword: true, locked: false, activeSessionCount: 0 } : x)),
    );
    appendLocalLog({
      actorRole: 'deputy',
      targetUserId: u.id,
      category: 'admin',
      severity: 'warn',
      action: 'user.force_password_reset',
      detail: `صدور رمز موقت یک‌بارمصرف برای ${u.username} و قطع تمام نشست‌های قبلی`,
      ipAddr: '127.0.0.1',
    });
    onToast(`رمز موقت پیش‌نمایش برای ${u.username}: ${tempPwd} (تغییر در اولین ورود اجباری)`);
  };

  const handleAddUser = () => {
    if (activeSeatCount >= SEAT_LIMIT) {
      appendLocalLog({
        actorRole: 'deputy',
        category: 'licensing',
        severity: 'warn',
        action: 'seat.limit_reached',
        detail: `تلاش برای افزودن کاربر جدید مسدود شد — سقف ${SEAT_LIMIT} کاربر تکمیل است`,
        ipAddr: '127.0.0.1',
      });
      onToast(`سقف مجاز کاربران (${SEAT_LIMIT}) پر شده است`, 'warn');
      return;
    }
    const uname = newUserUsername.trim() || `user_${Date.now().toString(36).slice(-4)}`;
    const newRow: ManagedUserRow = {
      id: `u_${Date.now().toString(36)}`,
      username: uname,
      fullName: newUserName.trim() || 'کاربر جدید',
      phone: newUserPhone.trim() || '09170000000',
      email: `${uname}@example.invalid`,
      roleId: newUserRole,
      active: true,
      locked: false,
      mustChangePassword: true,
      sharingRiskScore: 0,
      deviceSwapCountMonth: 0,
      activeSessionCount: 0,
    };
    setUsers((prev) => [...prev, newRow]);
    appendLocalLog({
      actorRole: 'deputy',
      targetUserId: newRow.id,
      category: 'admin',
      severity: 'info',
      action: 'user.created',
      detail: `تعریف کاربر ${newRow.username} (${activeSeatCount + 1}/${SEAT_LIMIT} صندلی)`,
      ipAddr: '127.0.0.1',
    });
    setNewUserName('');
    setNewUserUsername('');
    setNewUserPhone('');
    onToast(`کاربر «${newRow.fullName}» ایجاد شد`);
  };

  const handleRequestOtp = async () => {
    const idf = recIdentifier.trim();
    const matched = users.find((u) => u.username === idf || u.phone === idf || u.email === idf);
    if (apiBase) {
      try {
        const r = await fetch(`${apiBase}/api/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tenant-Id': tenantId },
          body: JSON.stringify({ identifier: idf }),
        });
        const j = await r.json();
        if (j?.debugOtp) {
          setGeneratedOtp(String(j.debugOtp));
          setOtpExpiresAt(Date.now() + 10 * 60_000);
          setRecoveryTargetHint(String(j.maskedTarget ?? idf));
          onToast('کد یک‌بارمصرف از سرور دریافت شد');
          return;
        }
      } catch {
        // Fallback to local preview OTP below
      }
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    setGeneratedOtp(otp);
    setOtpExpiresAt(Date.now() + 10 * 60_000);
    setRecoveryTargetHint(matched ? `${matched.phone.slice(0, 4)}***${matched.phone.slice(-2)}` : idf);
    appendLocalLog({
      actorRole: matched?.roleId ?? 'deputy',
      targetUserId: matched?.id,
      category: 'auth',
      severity: 'info',
      action: 'auth.password_reset_requested',
      detail: `درخواست کد بازیابی رمز عبور برای ${idf}`,
      ipAddr: '127.0.0.1',
    });
    onToast(`کد پیش‌نمایش (۱۰ دقیقه اعتبار): ${otp}`);
  };

  const handleCompleteReset = () => {
    if (!generatedOtp || otpInput.trim() !== generatedOtp || Date.now() > otpExpiresAt) {
      onToast('کد یک‌بارمصرف نامعتبر یا منقضی است', 'warn');
      return;
    }
    if (newPassword.length < 8) {
      onToast('رمز عبور جدید باید حداقل ۸ کاراکتر باشد', 'warn');
      return;
    }
    const matched = users.find((u) => u.username === recIdentifier.trim() || u.phone === recIdentifier.trim() || u.email === recIdentifier.trim());
    if (matched) {
      setUsers((prev) =>
        prev.map((u) => (u.id === matched.id ? { ...u, locked: false, mustChangePassword: false, activeSessionCount: 0 } : u)),
      );
    }
    appendLocalLog({
      actorRole: matched?.roleId ?? 'deputy',
      targetUserId: matched?.id,
      category: 'auth',
      severity: 'warn',
      action: 'auth.password_reset_done',
      detail: `رمز عبور ${recIdentifier} بازیابی شد و تمام نشست‌های قبلی قطع شدند`,
      ipAddr: '127.0.0.1',
    });
    setGeneratedOtp(null);
    setOtpInput('');
    setNewPassword('');
    onToast('رمز عبور با موفقیت تغییر کرد و نشست‌های قبلی قطع شدند');
  };

  const exportLogsCsv = () => {
    const header = 'id,time,severity,category,action,actor_role,ip,status,detail';
    const rows = filteredLogs.map((l) =>
      [l.id, l.atIso, l.severity, l.category, l.action, l.actorRole, l.ipAddr, l.remediationStatus, l.detail]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(','),
    );
    downloadTextFile(`audit-logs-${tenantId}.csv`, '\uFEFF' + [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    onToast('خروجی CSV گزارش ممیزی دانلود شد');
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3">
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 safe-top">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">مرکز امنیت، لاگ‌های قابل اقدام و بازیابی رمز</div>
              <div className="text-[10px] text-slate-300 truncate">
                {apiBase ? `متصل به API: ${apiBase}` : 'حالت پیش‌نمایش محلی — آماده اتصال به backend/server.mjs'} · {tenantId}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                exportFullClientBackupJson().then((b) => {
                  downloadTextFile(`full-system-backup-${tenantId}-v${b.schemaVersion}.json`, JSON.stringify(b, null, 2), 'application/json');
                  onToast(`پشتیبان کامل (${b.keyCount} کلید + SHA-256) دانلود شد`);
                });
              }}
              className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
              title="خروجی کامل تمام داده‌های ذخیره‌شده با امضای یکپارچگی SHA-256"
            >
              پشتیبان کامل
            </button>
            <label className="px-2 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold cursor-pointer">
              بازیابی امن
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  f.text().then(async (txt) => {
                    const res = await restoreFullClientBackupJson(txt);
                    if (res.ok) onToast(`بازیابی امن انجام شد (${res.restoredKeys} کلید بدون حذف داده بازیابی و مهاجرت یافتند)`);
                    else onToast(res.error, 'warn');
                  });
                  e.target.value = '';
                }}
              />
            </label>
            <button onClick={onClose} className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex gap-1 overflow-x-auto text-xs">
          {[
            { id: 'logs' as const, label: `لاگ‌های قابل اقدام (${logs.filter((l) => l.remediationStatus === 'open').length} باز)` },
            { id: 'users' as const, label: `مدیریت کاربران (${activeSeatCount}/${SEAT_LIMIT})` },
            { id: 'recovery' as const, label: 'بازیابی رمز عبور' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 px-3 py-2.5 font-bold border-b-2 transition min-h-[42px] ${
                tab === t.id ? 'border-amber-600 text-slate-900 bg-white rounded-t-lg' : 'border-transparent text-slate-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto studio-scroll flex-1 space-y-3 text-xs">
          {/* TAB 1: Actionable Audit Logs */}
          {tab === 'logs' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {(['all', 'critical', 'security', 'warn', 'info'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setSevFilter(s)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[10.5px] font-bold min-h-[34px] ${
                        sevFilter === s ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {s === 'all' ? 'همه' : SEVERITY_META[s].label}
                    </button>
                  ))}
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'resolved')}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-bold"
                  >
                    <option value="all">همه وضعیت‌ها</option>
                    <option value="open">فقط موارد باز</option>
                    <option value="resolved">رسیدگی‌شده</option>
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={async () => {
                      if (!apiBase) {
                        onToast('برای بررسی ریاضی زنجیره هش (SHA-256) به بک‌اند متصل شوید (/api/audit-logs/verify)', 'warn');
                        return;
                      }
                      try {
                        const r = await fetch(`${apiBase}/api/audit-logs/verify`, {
                          headers: { 'X-Tenant-Id': tenantId, 'X-Org-Role': net.activeOrgRole ?? 'deputy' },
                        });
                        const data = await r.json();
                        if (data.ok) onToast(`زنجیره لاگ سالم است (${data.checked} رکورد بررسی شد)`);
                        else onToast(`هشدار دستکاری در لاگ ${data.brokenAtId ?? ''}!`, 'warn');
                      } catch {
                        onToast('خطا در اتصال به /api/audit-logs/verify', 'warn');
                      }
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10.5px] font-bold min-h-[34px]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" /> بررسی زنجیره هش
                  </button>
                  <button
                    onClick={exportLogsCsv}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[10.5px] font-bold min-h-[34px]"
                  >
                    <Download className="w-3.5 h-3.5" /> خروجی CSV
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {filteredLogs.map((l) => {
                  const meta = SEVERITY_META[l.severity];
                  return (
                    <div
                      key={l.id}
                      className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        l.remediationStatus === 'resolved' ? 'bg-slate-50 border-slate-200 opacity-80' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-bold ${meta.cls}`}>
                            {meta.label}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">{l.action}</span>
                          <span className="text-[10px] text-slate-400">
                            {l.atIso.slice(11, 19)} · IP {l.ipAddr}
                            {l.deviceLabel ? ` · ${l.deviceLabel}` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-slate-900 leading-relaxed">{l.detail}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {l.remediationStatus === 'resolved' ? (
                          <span className="flex items-center gap-1 text-emerald-700 font-bold text-[10.5px]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> رسیدگی شد
                          </span>
                        ) : (
                          <button
                            onClick={() => handleRemediate(l)}
                            className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10.5px] min-h-[38px]"
                          >
                            {l.actionableKind ? ACTION_LABEL[l.actionableKind] : 'بستن مورد'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* TAB 2: Admin User Management & Inline Edits */}
          {tab === 'users' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                <input
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="نام و نام خانوادگی"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                />
                <input
                  value={newUserUsername}
                  onChange={(e) => setNewUserUsername(e.target.value)}
                  placeholder="نام کاربری"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                />
                <input
                  value={newUserPhone}
                  onChange={(e) => setNewUserPhone(e.target.value)}
                  placeholder="شماره موبایل"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                />
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as OrgRoleId)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-2"
                >
                  {ORG_ROLE_ORDER.map((rid) => (
                    <option key={rid} value={rid}>{ORG_ROLES[rid].label}</option>
                  ))}
                </select>
                <button
                  onClick={handleAddUser}
                  className="flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold min-h-[40px]"
                >
                  <UserPlus className="w-3.5 h-3.5" /> افزودن ({activeSeatCount}/{SEAT_LIMIT})
                </button>
              </div>

              <div className="space-y-2">
                {users.map((u) => {
                  const isEditing = editingId === u.id;
                  return (
                    <div key={u.id} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-900">
                            <span>{u.fullName}</span>
                            <span className="font-mono text-[10px] text-slate-500">({u.username})</span>
                            {u.locked && <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9.5px]">قفل شده</span>}
                            {!u.active && <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9.5px]">غیرفعال</span>}
                            {u.mustChangePassword && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9.5px]">نیازمند تغییر رمز</span>}
                          </div>
                          <div className="text-[10px] text-slate-600 tabular-nums">
                            {ORG_ROLES[u.roleId]?.label} · {u.phone} · نشست باز: {u.activeSessionCount} · ریسک اشتراک: <strong className={u.sharingRiskScore >= 20 ? 'text-rose-700' : 'text-emerald-700'}>{u.sharingRiskScore}%</strong>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            onClick={() => {
                              setEditingId(isEditing ? null : u.id);
                              setEditDraft({ fullName: u.fullName, phone: u.phone, email: u.email, roleId: u.roleId, active: u.active });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[10.5px] flex items-center gap-1 min-h-[36px]"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> ویرایش
                          </button>
                          <button
                            onClick={() => handleForceReset(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[10.5px] flex items-center gap-1 min-h-[36px]"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> رمز موقت
                          </button>
                          {u.locked ? (
                            <button
                              onClick={() => {
                                setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, locked: false } : x)));
                                onToast(`قفل حساب «${u.username}» باز شد`);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold text-[10.5px] flex items-center gap-1 min-h-[36px]"
                            >
                              <Unlock className="w-3.5 h-3.5" /> بازکردن قفل
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, locked: true, activeSessionCount: 0 } : x)));
                                onToast(`حساب «${u.username}» قفل و نشست‌هایش قطع شد`, 'warn');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-[10.5px] flex items-center gap-1 min-h-[36px]"
                            >
                              <Lock className="w-3.5 h-3.5" /> قفل
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            value={editDraft.fullName ?? ''}
                            onChange={(e) => setEditDraft((d) => ({ ...d, fullName: e.target.value }))}
                            className="rounded-lg border border-slate-300 px-2.5 py-2"
                            placeholder="نام کامل"
                          />
                          <input
                            value={editDraft.phone ?? ''}
                            onChange={(e) => setEditDraft((d) => ({ ...d, phone: e.target.value }))}
                            className="rounded-lg border border-slate-300 px-2.5 py-2"
                            placeholder="موبایل"
                          />
                          <select
                            value={editDraft.roleId ?? u.roleId}
                            onChange={(e) => setEditDraft((d) => ({ ...d, roleId: e.target.value as OrgRoleId }))}
                            className="rounded-lg border border-slate-300 px-2 py-2 bg-white"
                          >
                            {ORG_ROLE_ORDER.map((rid) => (
                              <option key={rid} value={rid}>{ORG_ROLES[rid].label}</option>
                            ))}
                          </select>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleSaveUserEdit(u)}
                              className="flex-1 px-3 py-2 rounded-lg bg-emerald-700 text-white font-bold min-h-[38px]"
                            >
                              ذخیره
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="px-3 py-2 rounded-lg bg-slate-200 text-slate-800 font-bold min-h-[38px]"
                            >
                              لغو
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: Self-Service Password Recovery */}
          {tab === 'recovery' && (
            <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <ShieldCheck className="w-5 h-5 text-emerald-700" /> بازیابی خودکار رمز عبور (کد یک‌بارمصرف OTP)
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                کاربر بدون نیاز به تماس با پشتیبانی، با واردکردن نام کاربری/موبایل/ایمیل کد ۶رقمی ۱۰دقیقه‌ای دریافت می‌کند. پس از تغییر رمز، تمام نشست‌های فعال روی دستگاه‌های قبلی فوراً قطع می‌شوند.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={recIdentifier}
                  onChange={(e) => setRecIdentifier(e.target.value)}
                  placeholder="نام کاربری، شماره موبایل یا ایمیل"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5"
                />
                <button
                  onClick={handleRequestOtp}
                  className="flex items-center justify-center gap-1 px-3 py-2.5 rounded-lg bg-slate-900 text-white font-bold min-h-[42px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> ارسال کد یک‌بارمصرف
                </button>
              </div>

              {generatedOtp && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2.5">
                  <div className="text-[11px] text-amber-950 flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    ارسال‌شده به {recoveryTargetHint} · کد پیش‌نمایش محیط تست: <span className="font-mono text-sm">{generatedOtp}</span>
                  </div>
                  <input
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="کد ۶رقمی را وارد کنید"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono"
                    inputMode="numeric"
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
                  />
                  <button
                    onClick={handleCompleteReset}
                    className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold min-h-[44px]"
                  >
                    تأیید کد و تغییر رمز عبور (+ قطع همه نشست‌های قبلی)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
