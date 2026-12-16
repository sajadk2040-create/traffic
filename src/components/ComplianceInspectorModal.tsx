import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  MapPin,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import {
  buildDemoComplianceIntoNetwork,
  computeExpiryForecast,
  computeFreightAxleEsalFactor,
  computeLineComplianceMetrics,
  computePermitStatus,
  encodePermitQrCode,
  exportInspectionReportsCsv,
  exportPermitsSmsCsv,
  FLEET_CATEGORY_LABEL,
  INSPECTION_ISSUE_LABEL,
  loadPermitInquiryUrl,
  performRandomFreightPullOver,
  PERMIT_STATUS_META,
  queryPermitOnline,
  releaseDetainedTruck,
  savePermitInquiryUrl,
  submitInspectionReport,
  type PermitInquiryResult,
} from '../sim/permitsFleet';
import { extractLineNumber, getDistinctRouteColor } from '../sim/transit';
import type {
  InspectionIssueKind,
  PermitStatus,
  ShirazNetwork,
  Vehicle,
} from '../sim/types';
import { QrCodeView } from './QrCodeView';

interface ComplianceInspectorModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  getVehicles: () => Vehicle[];
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onStartFreightZoneDraw?: () => void;
}

type ModalTab = 'fleet' | 'inspect' | 'freight' | 'reminders';

function downloadCsv(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export const ComplianceInspectorModal: React.FC<ComplianceInspectorModalProps> = ({
  open,
  onClose,
  net,
  getVehicles,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onStartFreightZoneDraw,
}) => {
  const [tab, setTab] = useState<ModalTab>('fleet');
  const [statusFilter, setStatusFilter] = useState<'all' | PermitStatus>('all');
  const [searchQ, setSearchQ] = useState('');
  const [qrModalCode, setQrModalCode] = useState<{ plate: string; code: string } | null>(null);

  // Line Inspector state
  const [inspectorName, setInspectorName] = useState('بازرس میدانی ۱');
  const [inspPlate, setInspPlate] = useState('۶۳-ب-۸۰۱');
  const [inspRouteId, setInspRouteId] = useState('');
  const [inspIssue, setInspIssue] = useState<InspectionIssueKind>('on_time');
  const [inspNote, setInspNote] = useState('');

  // Freight Inquiry & Random Pull-Over state
  const [inquiryInput, setInquiryInput] = useState('۶۳-ک-۸۸۹');
  const [inquiryResult, setInquiryResult] = useState<PermitInquiryResult | null>(null);
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const [apiUrl, setApiUrl] = useState(() => loadPermitInquiryUrl());
  const [checkHour, setCheckHour] = useState(() => new Date().getHours());

  const forecast = useMemo(() => computeExpiryForecast(net.fleetPermits), [net.fleetPermits]);
  const permitsList = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return Object.values(net.fleetPermits ?? {})
      .map((rec) => ({ rec, ev: computePermitStatus(rec) }))
      .filter(({ rec, ev }) => {
        if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
        if (q && !rec.plate.toLowerCase().includes(q) && !(rec.lineNumber ?? '').toLowerCase().includes(q) && !rec.holderLabel.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.ev.daysLeft - b.ev.daysLeft);
  }, [net.fleetPermits, statusFilter, searchQ]);

  const liveVehicles = open ? getVehicles() : [];
  const routeMetrics = useMemo(
    () =>
      Object.values(net.transitRoutes ?? {})
        .map((r) => computeLineComplianceMetrics(net, r.id, liveVehicles))
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [net.transitRoutes, net.inspectionReports, net.transitStops, open, tab]
  );

  const esalSummary = useMemo(
    () => computeFreightAxleEsalFactor(net),
    [net.fleetPermits, net.freightCorridors]
  );

  const remindersList = useMemo(
    () =>
      Object.values(net.fleetPermits ?? {})
        .map((rec) => ({ rec, ev: computePermitStatus(rec) }))
        .filter(({ ev }) => ev.status === 'expiring_soon' || ev.status === 'grace' || ev.status === 'expired' || ev.status === 'suspended')
        .sort((a, b) => a.ev.daysLeft - b.ev.daysLeft),
    [net.fleetPermits]
  );

  const freightStopsList = useMemo(
    () => Object.values(net.freightStops ?? {}).sort((a, b) => b.checkedAtMs - a.checkedAtMs),
    [net.freightStops]
  );

  if (!open) return null;

  const handleSeedDemo = () => {
    onUpdateNetwork((d) => {
      const res = buildDemoComplianceIntoNetwork(d);
      onToast?.(`داده نمونه پایش اضافه شد: ${res.permits} پروانه، ${res.posts} پست بازرسی، ${res.zones} محدوده، ${res.corridors} کریدور، ${res.terminals} پایانه/باسکول`);
    });
  };

  const handleRunInquiry = async () => {
    if (!inquiryInput.trim()) return;
    setInquiryBusy(true);
    const res = await queryPermitOnline(net, inquiryInput, { hourOfDay: checkHour });
    setInquiryBusy(false);
    setInquiryResult(res);
    onToast?.(
      res.shouldDetain
        ? `⛔ استعلام ${res.plate}: فاقد مجوز یا خارج از ساعت مجاز — توقف لازم است`
        : `✅ استعلام ${res.plate}: مجاز به تردد (${res.source === 'online_api' ? 'برخط' : 'دیتابیس محلی'})`
    );
  };

  const handleRandomPullOver = async () => {
    const vehicles = getVehicles();
    const log = await performRandomFreightPullOver(net, vehicles, checkHour, inspectorName);
    if (!log) {
      onToast?.('در حال حاضر کامیون در حال تردد در شبیه‌ساز یافت نشد — چند لحظه صبر کنید تا خودروهای باری وارد شوند');
      return;
    }
    onUpdateNetwork((d) => {
      if (!d.freightStops) d.freightStops = {};
      d.freightStops[log.id] = log;
      if (log.permitId && d.fleetPermits?.[log.permitId]) {
        d.fleetPermits[log.permitId].lastCheckedMs = log.checkedAtMs;
      }
      d.showComplianceLayer = true;
    }, false);
    onFocusPoint?.(log.x, log.y);
    onToast?.(
      log.detained
        ? `🛑 توقف تصادفی کامیون ${log.plate}: متوقف شد (${PERMIT_STATUS_META[log.status].badge})`
        : `✅ بازرسی تصادفی کامیون ${log.plate}: مدارک معتبر و مجاز به ادامه مسیر`
    );
  };

  return (
    <div className="fixed inset-0 z-[1250] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden text-slate-900 safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-gradient-to-l from-indigo-900 via-slate-900 to-amber-950 text-white flex items-center justify-between gap-2 shrink-0 safe-top">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm truncate">پایش ناوگان، بازرسی خطوط و سازمان حمل‌ونقل بار</div>
              <div className="text-[9.5px] text-slate-300 truncate">
                کنترل سه‌تاریخه پروانه/معاینه فنی/بیمه · یادآور ۳۰/۱۴/۷/۳/۱ روزه · توقف تصادفی و استعلام برخط
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleSeedDemo}
              className="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[9.5px] flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              داده نمونه
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 text-[9.5px] font-extrabold shrink-0">
          {([
            { id: 'fleet', label: 'پروانه‌ها و پایش', icon: ShieldCheck },
            { id: 'inspect', label: 'بازرسی خطوط', icon: ClipboardCheck },
            { id: 'freight', label: 'بار و توقف تصادفی', icon: Truck },
            { id: 'reminders', label: `یادآور انقضا (${remindersList.length})`, icon: AlertTriangle },
          ] as Array<{ id: ModalTab; label: string; icon: React.ComponentType<{ className?: string }> }>).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition ${
                  active
                    ? 'border-indigo-600 text-indigo-900 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-3.5 space-y-3 text-[10px]">
          {tab === 'fleet' && (
            <>
              {/* 6-State Status Counters */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {(['active', 'expiring_soon', 'grace', 'expired', 'suspended', 'unregistered'] as PermitStatus[]).map((st) => {
                  const m = PERMIT_STATUS_META[st];
                  const cnt = forecast.byStatus[st];
                  return (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(statusFilter === st ? 'all' : st)}
                      className={`rounded-xl p-2 border text-center transition ${
                        statusFilter === st ? 'ring-2 ring-slate-900 scale-[1.02]' : ''
                      }`}
                      style={{ background: m.bg, borderColor: m.color }}
                    >
                      <div className="text-base font-black tabular-nums" style={{ color: m.color }}>{cnt}</div>
                      <div className="text-[8.2px] font-bold text-slate-800">{m.badge}</div>
                    </button>
                  );
                })}
              </div>

              {/* 30 / 60 / 90 day forecast + CSV SMS export */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-[9px] font-bold">
                  <span>انقضای پیش‌رو:</span>
                  <span className="text-rose-700">≤۳۰ روز: {forecast.within30Days}</span>
                  <span className="text-amber-700">≤۶۰ روز: {forecast.within60Days}</span>
                  <span className="text-sky-700">≤۹۰ روز: {forecast.within90Days}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex items-center gap-1 text-[8.8px] font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={net.showComplianceLayer !== false}
                      onChange={(e) => {
                        const chk = e.target.checked;
                        onUpdateNetwork((d) => { d.showComplianceLayer = chk; }, false);
                      }}
                      className="accent-indigo-600"
                    />
                    نمایش روی نقشه
                  </label>
                  <button
                    onClick={() => downloadCsv('shiraz_permits_sms_reminders.csv', exportPermitsSmsCsv(net.fleetPermits))}
                    disabled={forecast.total === 0}
                    className="px-2 py-1 rounded-lg bg-slate-900 text-white font-bold text-[8.5px] flex items-center gap-1 disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" /> CSV پیامک
                  </button>
                </div>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2" />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="جستجوی پلاک، شماره خط (مثلاً 80 یا T4) یا عنوان خودرو..."
                  className="w-full rounded-xl border border-slate-300 pr-8 pl-3 py-1.5 text-[9.5px]"
                />
              </div>

              {permitsList.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-dashed border-slate-300 p-6 text-center text-slate-500 font-bold">
                  پروانه‌ای یافت نشد — دکمه «داده نمونه» بالا را بزنید تا ناوگان آزمایشی با تمام ۶ وضعیت بارگذاری شود.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {permitsList.map(({ rec, ev }) => {
                    const meta = PERMIT_STATUS_META[ev.status];
                    return (
                      <div key={rec.id} className="rounded-xl border border-slate-200 p-2.5 bg-white space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-extrabold text-[9.5px] tabular-nums">{rec.plate}</span>
                            <span className="font-bold text-slate-800">{rec.holderLabel}</span>
                            <span className="text-[8.2px] text-slate-500">{FLEET_CATEGORY_LABEL[rec.fleetCategory]}{rec.weightTons ? ` · ${rec.weightTons}t` : ''}</span>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-full text-[8.4px] font-extrabold border"
                            style={{ background: meta.bg, color: meta.color, borderColor: meta.color }}
                          >
                            {meta.label} ({ev.daysLeft < 0 ? `${Math.abs(ev.daysLeft)} روز گذشته` : `${ev.daysLeft} روز مانده`})
                          </span>
                        </div>
                        <div className="text-[8.5px] text-slate-600">{ev.reminderMessage}</div>
                        <div className="flex flex-wrap gap-1 text-[8px] font-bold">
                          <button
                            onClick={() => setQrModalCode({ plate: rec.plate, code: encodePermitQrCode(rec) })}
                            className="px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 flex items-center gap-1"
                          >
                            <QrCode className="w-3 h-3" /> QR پروانه
                          </button>
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => {
                                const target = d.fleetPermits?.[rec.id];
                                if (target) {
                                  target.renewalPending = !target.renewalPending;
                                  onToast?.(target.renewalPending ? `درخواست تمدید برای ${rec.plate} ثبت شد (مهلت ارفاقی فعال)` : `درخواست تمدید ${rec.plate} لغو شد`);
                                }
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900"
                          >
                            {rec.renewalPending ? 'لغو درخواست تمدید' : 'ثبت درخواست تمدید (ارفاق)'}
                          </button>
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => {
                                const target = d.fleetPermits?.[rec.id];
                                if (target) {
                                  const now = Date.now();
                                  target.permitExpiryMs = now + 180 * 86_400_000;
                                  target.inspectionExpiryMs = now + 180 * 86_400_000;
                                  target.insuranceExpiryMs = now + 180 * 86_400_000;
                                  target.renewalPending = false;
                                  target.suspended = false;
                                }
                              });
                              onToast?.(`پروانه ${rec.plate} به مدت ۶ ماه تمدید شد`);
                            }}
                            className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800"
                          >
                            تمدید ۱۸۰ روز
                          </button>
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => {
                                const target = d.fleetPermits?.[rec.id];
                                if (target) {
                                  target.suspended = !target.suspended;
                                  target.suspendReason = target.suspended ? 'تخلف میدانی / ثبت بازرس' : undefined;
                                }
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-purple-50 border border-purple-300 text-purple-900"
                          >
                            {rec.suspended ? 'رفع تعلیق' : 'تعلیق اداری'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'inspect' && (
            <div className="space-y-3">
              {/* Line Compliance Scorecards */}
              <div className="space-y-1.5">
                <div className="font-extrabold text-[10px] text-slate-800">امتیاز انضباط خطوط (بازرسی تاکسی/اتوبوس/ون):</div>
                {routeMetrics.length === 0 ? (
                  <div className="text-[9px] text-slate-500">خطی تعریف نشده است — ابتدا از پنل حمل‌ونقل خطوط نمونه یا واقعی را بسازید.</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {routeMetrics.map((rm) => {
                      const rt = net.transitRoutes?.[rm.routeId];
                      const col = rm.scorePct >= 85 ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : rm.scorePct >= 65 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-rose-300 bg-rose-50 text-rose-900';
                      return (
                        <div key={rm.routeId} className={`rounded-xl border p-2 space-y-0.5 ${col}`}>
                          <div className="flex items-center justify-between">
                            <span
                              className="px-1.5 py-0.5 rounded-full text-white text-[8.2px] font-extrabold"
                              style={{ background: rt ? getDistinctRouteColor(rt) : '#334155' }}
                            >
                              {extractLineNumber(rt ?? { id: rm.routeId, name: rm.name, mode: 'bus', points: [], headwayMin: 8, capacity: 70, enabled: true })}
                            </span>
                            <span className="font-black text-sm tabular-nums">{rm.scorePct}</span>
                          </div>
                          <div className="text-[8px] font-bold truncate">{rm.name}</div>
                          <div className="text-[7.5px] opacity-80">گزارش: {rm.reportsCount} · تخلف: {rm.issuesCount} · ایستگاه: {rm.stopsCount}</div>
                          <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[7.3px] font-bold">
                            <span className="px-1.5 py-0.5 rounded bg-white/80 border border-black/10">فعال: {rm.activeVehicles}</span>
                            {rm.headwayStatus === 'bunching' && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white">قطاری: {rm.bunchingCount}</span>
                            )}
                            {rm.headwayStatus === 'gap' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white">شکاف: {rm.gapCount}</span>
                            )}
                            {rm.headwayStatus === 'balanced' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white">سرفاصله متوازن</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Inspector Report Form */}
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-2.5 space-y-2">
                <div className="font-extrabold text-indigo-950">ثبت سریع گزارش بازرس خط (سازگار با آفلاین)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <input value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} placeholder="نام بازرس" className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[9px]" />
                  <input value={inspPlate} onChange={(e) => setInspPlate(e.target.value)} placeholder="پلاک خودرو" className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[9px]" />
                  <select value={inspRouteId} onChange={(e) => setInspRouteId(e.target.value)} className="rounded-lg border border-indigo-200 bg-white px-1.5 py-1 text-[9px]">
                    <option value="">انتخاب خط...</option>
                    {Object.values(net.transitRoutes ?? {}).map((r) => (
                      <option key={r.id} value={r.id}>{extractLineNumber(r)} — {r.name}</option>
                    ))}
                  </select>
                  <select value={inspIssue} onChange={(e) => setInspIssue(e.target.value as InspectionIssueKind)} className="rounded-lg border border-indigo-200 bg-white px-1.5 py-1 text-[9px]">
                    {Object.entries(INSPECTION_ISSUE_LABEL).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <input value={inspNote} onChange={(e) => setInspNote(e.target.value)} placeholder="توضیحات میدانی..." className="flex-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[9px]" />
                  <button
                    onClick={() => {
                      const rt = inspRouteId ? net.transitRoutes?.[inspRouteId] : undefined;
                      onUpdateNetwork((d) => {
                        submitInspectionReport(d, {
                          inspectorName,
                          plate: inspPlate,
                          routeId: inspRouteId || undefined,
                          lineNumber: rt ? extractLineNumber(rt) : undefined,
                          issue: inspIssue,
                          note: inspNote,
                        });
                      });
                      setInspNote('');
                      onToast?.(`گزارش بازرس برای ${inspPlate} ثبت شد`);
                    }}
                    className="px-3 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold text-[9px]"
                  >
                    ثبت گزارش
                  </button>
                  <button
                    onClick={() => downloadCsv('shiraz_inspection_reports.csv', exportInspectionReportsCsv(net.inspectionReports))}
                    className="px-2 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-bold text-[8.8px]"
                  >
                    CSV
                  </button>
                </div>
              </div>

              {(net.inspectionReports?.length ?? 0) > 0 && (
                <div className="space-y-1 max-h-40 overflow-y-auto studio-scroll">
                  {net.inspectionReports!.slice(0, 12).map((rep) => (
                    <div key={rep.id} className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[8.8px]">
                      <div className="truncate">
                        <b>{rep.plate}</b> {rep.lineNumber ? `(${rep.lineNumber})` : ''} — {INSPECTION_ISSUE_LABEL[rep.issue]}
                        {rep.note && <span className="text-slate-500"> · {rep.note}</span>}
                      </div>
                      <span className="text-[7.8px] text-slate-400 shrink-0">{rep.synced ? 'آنلاین' : 'صف آفلاین'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'freight' && (
            <div className="space-y-3">
              {/* Freight Corridors, Terminals & ESAL Axle-Load Wear Summary */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[9px]">
                  <div className="font-extrabold text-stone-900">
                    کریدورها و پایانه‌های بار + پیوند مستقیم با سایش آسفالت (ESAL)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[8px] font-bold">
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950">
                      ضریب ESAL: ×{esalSummary.esalFactor}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-stone-300 text-stone-800">
                      میانگین محور: {esalSummary.avgAxleTons}t (مبنا {esalSummary.standardAxleTons}t)
                    </span>
                    {esalSummary.overloadCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-900">
                        اضافه‌بار: {esalSummary.overloadCount}
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {Object.values(net.freightCorridors ?? {}).map((fc) => {
                    const pt = fc.points[Math.floor(fc.points.length / 2)];
                    return (
                      <div key={fc.id} className="rounded-xl bg-white border border-amber-200 p-2 flex items-center justify-between gap-2 text-[8.4px]">
                        <div className="min-w-0">
                          <div className="font-bold text-amber-950 truncate">{fc.name}</div>
                          <div className="text-[7.7px] text-slate-600">
                            سقف وزن {fc.maxWeightTons}t · محور {fc.maxAxleTons}t · {fc.edgeIds.length} یال متصل
                          </div>
                        </div>
                        {pt && (
                          <button
                            onClick={() => onFocusPoint?.(pt.x, pt.y)}
                            className="p-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 shrink-0"
                            title="نمایش کریدور روی نقشه"
                          >
                            <MapPin className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {Object.values(net.freightTerminals ?? {}).map((ft) => (
                    <div key={ft.id} className="rounded-xl bg-white border border-stone-200 p-2 flex items-center justify-between gap-2 text-[8.4px]">
                      <div className="min-w-0">
                        <div className="font-bold text-stone-900 truncate">
                          {ft.kind === 'weigh_station' ? '⚖️ ' : ft.kind === 'staging' ? '🅿️ ' : '🏭 '}
                          {ft.name}
                        </div>
                        <div className="text-[7.7px] text-slate-600">
                          ظرفیت {ft.capacity} دستگاه · سکوی توقف {ft.stagingBays} · {ft.openStartHour}:00–{ft.openEndHour}:00
                        </div>
                      </div>
                      <button
                        onClick={() => onFocusPoint?.(ft.x, ft.y)}
                        className="p-1 rounded-lg bg-stone-100 border border-stone-300 text-stone-700 shrink-0"
                        title="نمایش پایانه روی نقشه"
                      >
                        <MapPin className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Prominent Random Field Pull-Over Card */}
              <div className="rounded-2xl bg-gradient-to-l from-amber-50 to-rose-50 border border-amber-300 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-[11px] text-amber-950">توقف تصادفی کامیون در میدان + استعلام و توقیف</div>
                    <div className="text-[8.6px] text-amber-900">
                      یک کامیون فعال از نقشه به‌صورت اتفاقی انتخاب، مدارک سه‌گانه و ساعت مجازش بررسی و در صورت فقدان مجوز متوقف می‌شود.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[8.4px] font-bold flex items-center gap-1">
                      ساعت:
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={checkHour}
                        onChange={(e) => setCheckHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                        className="w-11 rounded-lg border border-amber-300 bg-white px-1 py-0.5 text-center font-bold"
                      />
                    </label>
                    <button
                      onClick={handleRandomPullOver}
                      className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-[9.5px] flex items-center gap-1.5 shadow"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      توقف تصادفی کامیون
                    </button>
                    {onStartFreightZoneDraw && (
                      <button
                        onClick={() => {
                          onClose();
                          onStartFreightZoneDraw();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[9.5px] flex items-center gap-1 shadow"
                      >
                        <MapPin className="w-3.5 h-3.5 text-rose-400" />
                        رسم زون بار روی نقشه
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Online Permit Inquiry Box */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-2">
                <div className="font-extrabold text-slate-900 flex items-center justify-between">
                  <span>استعلام برخط پلاک / کد QR پروانه (SHZP1:)</span>
                  <span className="text-[7.8px] font-bold text-slate-500">
                    منبع: {apiUrl ? 'API برخط (با پشتیبان محلی)' : 'دیتابیس محلی (آفلاین)'}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={inquiryInput}
                    onChange={(e) => setInquiryInput(e.target.value)}
                    placeholder="مثال: ۶۳-ک-۸۸۹ یا کد SHZP1:..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-[9.5px]"
                  />
                  <button
                    onClick={handleRunInquiry}
                    disabled={inquiryBusy}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[9.5px] disabled:opacity-50"
                  >
                    {inquiryBusy ? 'استعلام...' : 'استعلام'}
                  </button>
                </div>
                {inquiryResult && (
                  <div
                    className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${
                      inquiryResult.shouldDetain
                        ? 'bg-rose-50 border-rose-300 text-rose-950'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-extrabold flex items-center gap-1">
                        {inquiryResult.shouldDetain ? <ShieldAlert className="w-4 h-4 text-rose-600" /> : <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                        {inquiryResult.plate} — {inquiryResult.shouldDetain ? '⛔ باید متوقف شود' : '✅ مجاز به تردد'}
                      </div>
                      <div className="text-[8.6px]">{inquiryResult.evalResult.reminderMessage}</div>
                      {inquiryResult.zoneReason && (
                        <div className="text-[8.4px] font-bold text-rose-800">{inquiryResult.zoneReason}</div>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white border text-[7.8px] font-bold shrink-0">
                      {inquiryResult.source === 'online_api' ? 'برخط API' : 'دیتابیس محلی'}
                    </span>
                  </div>
                )}
              </div>

              {/* Active Pull-Over / Detained Truck Logs */}
              <div className="space-y-1.5">
                <div className="font-extrabold text-slate-800">سوابق توقف و بازرسی میدانی خودروهای باری ({freightStopsList.length}):</div>
                {freightStopsList.length === 0 ? (
                  <div className="text-[8.8px] text-slate-500">هنوز بازرسی تصادفی ثبت نشده است.</div>
                ) : (
                  <div className="space-y-1 max-h-44 overflow-y-auto studio-scroll">
                    {freightStopsList.map((st) => (
                      <div
                        key={st.id}
                        className={`rounded-xl border p-2 flex items-center justify-between gap-2 text-[8.8px] ${
                          st.detained && !st.releasedAtMs ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold">
                            {st.plate} ({st.weightTons}t) — {PERMIT_STATUS_META[st.status].badge} ·{' '}
                            {st.detained ? (st.releasedAtMs ? 'ترخیص‌شده' : 'متوقف‌شده در میدان') : 'مجاز'}
                          </div>
                          <div className="text-[8px] text-slate-600 truncate">{st.reason}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => onFocusPoint?.(st.x, st.y)}
                            className="p-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700"
                            title="نمایش موقعیت روی نقشه"
                          >
                            <MapPin className="w-3 h-3" />
                          </button>
                          {st.detained && !st.releasedAtMs && (
                            <button
                              onClick={() => {
                                releaseDetainedTruck(net, getVehicles(), st.id);
                                onUpdateNetwork((d) => {
                                  if (d.freightStops?.[st.id]) d.freightStops[st.id].releasedAtMs = Date.now();
                                }, false);
                                onToast?.(`کامیون ${st.plate} رفع توقف شد`);
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[8.2px]"
                            >
                              رفع توقف
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'reminders' && (
            <div className="space-y-3">
              {/* Driver Pre-Expiry Ladder Banner Preview (Shown when vehicle stopped / shift start) */}
              <div className="space-y-1.5">
                <div className="font-extrabold text-slate-900">
                  پیش‌نمایش اعلان راننده پیش از انقضا (فقط در حالت توقف / شروع شیفت — نردبان ۳۰ / ۱۴ / ۷ / ۳ / ۱ روز):
                </div>
                {remindersList.length === 0 ? (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-800 font-bold">
                    هیچ پروانه‌ای در آستانه انقضا یا منقضی‌شده نیست.
                  </div>
                ) : (
                  remindersList.map(({ rec, ev }) => {
                    const m = PERMIT_STATUS_META[ev.status];
                    return (
                      <div
                        key={rec.id}
                        className="rounded-xl border p-2.5 flex items-center justify-between gap-2"
                        style={{ background: m.bg, borderColor: m.color }}
                      >
                        <div className="min-w-0">
                          <div className="font-extrabold text-[9.5px]" style={{ color: m.color }}>
                            {ev.reminderTier === 0 ? '⛔ ' : '⚠️ '}
                            {rec.plate} ({rec.holderLabel}) — {m.label}
                          </div>
                          <div className="text-[8.6px] text-slate-800 mt-0.5">{ev.reminderMessage}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-white border font-extrabold text-[8px] shrink-0" style={{ color: m.color }}>
                          {ev.daysLeft < 0 ? `${Math.abs(ev.daysLeft)}- روز` : `${ev.daysLeft} روز`}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Online REST Endpoint Config */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
                <div className="font-extrabold text-slate-800">نشانی API برخط استعلام پروانه (اختیاری — در صورت خالی بودن از دیتابیس محلی استفاده می‌شود):</div>
                <div className="flex gap-1.5">
                  <input
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    placeholder="https://example.ir/api/permits/check"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[9px]"
                  />
                  <button
                    onClick={() => {
                      savePermitInquiryUrl(apiUrl);
                      onToast?.(apiUrl.trim() ? 'نشانی API استعلام برخط ذخیره شد' : 'حالت دیتابیس محلی فعال شد');
                    }}
                    className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold text-[9px]"
                  >
                    ذخیره
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Signed SHZP1 QR Preview Overlay */}
      {qrModalCode && (
        <div className="fixed inset-0 z-[1350] bg-slate-950/65 flex items-center justify-center p-4" onClick={() => setQrModalCode(null)}>
          <div className="bg-white rounded-2xl p-4 space-y-2 text-center shadow-2xl max-w-xs w-full" onClick={(e) => e.stopPropagation()}>
            <div className="font-extrabold text-sm">QR امضاشده پروانه — {qrModalCode.plate}</div>
            <div className="flex justify-center">
              <QrCodeView value={qrModalCode.code} size={180} />
            </div>
            <div className="text-[7.5px] font-mono text-slate-500 break-all bg-slate-50 p-1.5 rounded border">{qrModalCode.code}</div>
            <button onClick={() => setQrModalCode(null)} className="w-full py-1.5 rounded-xl bg-slate-900 text-white font-bold text-xs">
              بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
