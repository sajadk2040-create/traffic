import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  FileUp,
  GraduationCap,
  RefreshCw,
  Sliders,
  WifiOff,
  X,
} from 'lucide-react';
import {
  createAcademicInvoice,
  createDefaultPricingPolicy,
  verifyAcademicEmail,
  type AcademicTierId,
  type DynamicPricingPolicy,
} from '../sim/academicAndPricing';
import { importShapefileOrZipIntoNetwork } from '../sim/shapefileParser';
import {
  enqueueOfflineItem,
  flushOfflineQueue,
  listOfflineQueue,
  type OfflineOutboxItem,
} from '../sim/offlineQueue';
import type { PlanTierId } from '../sim/licensingEngine';
import type { ShirazNetwork } from '../sim/types';

export interface PricingAndAcademicModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const PricingAndAcademicModal: React.FC<PricingAndAcademicModalProps> = ({
  open,
  onClose,
  net,
  onUpdateNetwork,
  onToast,
}) => {
  const [tab, setTab] = useState<'pricing' | 'academic' | 'offline'>('pricing');
  const [policy, setPolicy] = useState<DynamicPricingPolicy>(() => createDefaultPricingPolicy());
  const [email, setEmail] = useState('student@shirazu.ac.ir');
  const [tierId, setTierId] = useState<AcademicTierId>('student_pro_thesis');
  const [coupon, setCoupon] = useState('SHIRAZ-UNI-65');
  const [walletCredit, setWalletCredit] = useState(100);
  const [queueItems, setQueueItems] = useState<OfflineOutboxItem[]>([]);
  const [policySyncState, setPolicySyncState] = useState<'local' | 'synced' | 'saving' | 'error'>('local');
  const apiBase = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? '';

  useEffect(() => {
    if (!open) return;
    listOfflineQueue().then(setQueueItems).catch(() => {});
    if (apiBase) {
      fetch(`${apiBase}/api/admin/policies`, {
        headers: { 'X-Org-Role': 'super_admin', 'X-Tenant-Id': net.tenantId ?? 'tenant_shiraz' },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.policy) {
            setPolicy((p) => ({
              ...p,
              publicReportRateLimitPerHour: data.policy.publicReportRateLimitPerHour ?? p.publicReportRateLimitPerHour,
              publicReportBurstPerMin: data.policy.publicReportBurstPerMin ?? p.publicReportBurstPerMin,
              academicDiscountPct: data.policy.academicDiscountPct ?? p.academicDiscountPct,
              vatPct: data.policy.vatPct ?? p.vatPct,
            }));
            setPolicySyncState('synced');
          }
        })
        .catch(() => setPolicySyncState('local'));
    }
  }, [open, apiBase, net.tenantId]);

  const emailVer = useMemo(() => verifyAcademicEmail(email), [email]);
  const invoice = useMemo(
    () =>
      createAcademicInvoice(policy, {
        tierId,
        email,
        couponCode: coupon,
        walletBalanceThousandToman: walletCredit,
      }),
    [policy, tierId, email, coupon, walletCredit],
  );

  if (!open) return null;

  const handleSavePolicy = async () => {
    if (!apiBase) {
      setPolicySyncState('local');
      onToast(`نرخ‌ها و Rate Limit (${policy.publicReportRateLimitPerHour}/ساعت) به‌صورت محلی ذخیره شد`);
      return;
    }
    setPolicySyncState('saving');
    try {
      const res = await fetch(`${apiBase}/api/admin/policies`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Org-Role': 'super_admin',
          'X-Tenant-Id': net.tenantId ?? 'tenant_shiraz',
        },
        body: JSON.stringify({
          publicReportRateLimitPerHour: policy.publicReportRateLimitPerHour,
          publicReportBurstPerMin: policy.publicReportBurstPerMin,
          academicDiscountPct: policy.academicDiscountPct,
          vatPct: policy.vatPct,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPolicySyncState('synced');
      onToast(`سیاست نرخ‌گذاری و Rate Limit (${policy.publicReportRateLimitPerHour}/ساعت) در سرور ثبت شد`);
    } catch (err) {
      setPolicySyncState('error');
      onToast(`ذخیره در سرور ناموفق بود (محلی نگه داشته شد): ${String((err as Error)?.message ?? err)}`, 'warn');
    }
  };

  const handleShpFile = async (file?: File) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const scratch: ShirazNetwork = { ...net, gisOverlays: { ...(net.gisOverlays ?? {}) } };
      const res = await importShapefileOrZipIntoNetwork(scratch, file.name, buf, { color: '#0284c7' });
      onUpdateNetwork((d) => {
        if (scratch.gisOverlays) d.gisOverlays = { ...d.gisOverlays, ...scratch.gisOverlays };
      }, true);
      onToast(
        res.featuresAdded > 0
          ? `${res.featuresAdded} عارضه از فایل ${file.name} (${res.format.toUpperCase()}) وارد شد`
          : res.warnings[0] || 'عارضه‌ای در فایل یافت نشد',
        res.featuresAdded > 0 ? 'ok' : 'warn',
      );
    } catch (err) {
      onToast(`خطا در خواندن فایل Shapefile: ${String((err as Error)?.message ?? err)}`, 'warn');
    }
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3">
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 safe-top">
          <div className="flex items-center gap-2 min-w-0">
            <Coins className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">پنل نرخ‌گذاری مدیر، پورتال دانشگاهی، Rate Limit و صف آفلاین</div>
              <div className="text-[10px] text-slate-300 truncate">
                محدودیت گزارش شهروندی: {policy.publicReportRateLimitPerHour}/ساعت · تخفیف دانشگاهی: {policy.academicDiscountPct}% · ارزش‌افزوده: {policy.vatPct}%
              </div>
            </div>
          </div>
          <button onClick={onClose} className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex gap-1 overflow-x-auto text-xs">
          {[
            { id: 'pricing' as const, label: 'نرخ‌گذاری و Rate Limit مدیر', icon: Sliders },
            { id: 'academic' as const, label: 'دانشجویان و اساتید', icon: GraduationCap },
            { id: 'offline' as const, label: `صف آفلاین و SHP (${queueItems.length})`, icon: WifiOff },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-2.5 font-bold border-b-2 min-h-[42px] ${
                  tab === t.id ? 'border-emerald-600 text-slate-900 bg-white rounded-t-lg' : 'border-transparent text-slate-500'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto studio-scroll flex-1 space-y-3 text-xs">
          {/* TAB 1: Super-Admin Dynamic Pricing & Rate Limit */}
          {tab === 'pricing' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-[10.5px]">
                <label className="space-y-1">
                  <span className="font-bold text-slate-800">گزارش شهروندی در ساعت: <strong className="text-amber-900">{policy.publicReportRateLimitPerHour}</strong></span>
                  <input
                    type="range" min={5} max={200} step={5} value={policy.publicReportRateLimitPerHour}
                    onChange={(e) => setPolicy((p) => ({ ...p, publicReportRateLimitPerHour: Number(e.target.value) }))}
                    className="w-full studio-range"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-800">سقف لحظه‌ای در دقیقه: <strong>{policy.publicReportBurstPerMin}</strong></span>
                  <input
                    type="range" min={2} max={40} step={1} value={policy.publicReportBurstPerMin}
                    onChange={(e) => setPolicy((p) => ({ ...p, publicReportBurstPerMin: Number(e.target.value) }))}
                    className="w-full studio-range"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-800">تخفیف دانشگاهی (%): <strong>{policy.academicDiscountPct}%</strong></span>
                  <input
                    type="range" min={0} max={100} step={5} value={policy.academicDiscountPct}
                    onChange={(e) => setPolicy((p) => ({ ...p, academicDiscountPct: Number(e.target.value) }))}
                    className="w-full studio-range"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-800">ضریب صندلی شناور: <strong>{policy.floatingSeatMultiplier}×</strong></span>
                  <input
                    type="range" min={1.2} max={3} step={0.05} value={policy.floatingSeatMultiplier}
                    onChange={(e) => setPolicy((p) => ({ ...p, floatingSeatMultiplier: Number(e.target.value) }))}
                    className="w-full studio-range"
                  />
                </label>
              </div>

              {/* Editable Municipal Rates */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                <table className="w-full text-[10.5px] border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="p-2 text-right">طرح سازمانی</th>
                      <th className="p-2">تعرفه پایه سالانه (م.ت)</th>
                      <th className="p-2">هر کاربر مازاد (م.ت)</th>
                      <th className="p-2">صندلی شامل‌شده</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Object.keys(policy.municipalRates) as PlanTierId[]).map((pid) => {
                      const r = policy.municipalRates[pid];
                      return (
                        <tr key={pid} className="border-t border-slate-200">
                          <td className="p-2 font-bold text-slate-900">{r.label}</td>
                          <td className="p-2 text-center">
                            <input
                              type="number" value={r.baseAnnualMillionToman}
                              onChange={(e) => setPolicy((p) => ({ ...p, municipalRates: { ...p.municipalRates, [pid]: { ...r, baseAnnualMillionToman: Math.max(0, Number(e.target.value)) } } }))}
                              className="w-24 rounded border border-slate-300 px-2 py-1 text-center tabular-nums"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number" value={r.seatPriceAnnualMillionToman}
                              onChange={(e) => setPolicy((p) => ({ ...p, municipalRates: { ...p.municipalRates, [pid]: { ...r, seatPriceAnnualMillionToman: Math.max(0, Number(e.target.value)) } } }))}
                              className="w-20 rounded border border-slate-300 px-2 py-1 text-center tabular-nums"
                            />
                          </td>
                          <td className="p-2 text-center tabular-nums font-bold">{r.includedSeats}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleSavePolicy}
                  disabled={policySyncState === 'saving'}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-60 min-h-[40px]"
                >
                  {policySyncState === 'saving' ? 'در حال ذخیره...' : 'ذخیره سیاست نرخ‌گذاری مدیر کل'}
                </button>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                    policySyncState === 'synced'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : policySyncState === 'error'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {policySyncState === 'synced'
                    ? 'همگام با API سرور'
                    : policySyncState === 'error'
                    ? 'خطای همگام‌سازی سرور (محلی)'
                    : 'حالت محلی / آفلاین'}
                </span>
              </div>
            </div>
          )}

          {/* TAB 2: Academic Portal (Students & Faculty) */}
          {tab === 'academic' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.keys(policy.academicTiers) as AcademicTierId[]).map((tid) => {
                  const t = policy.academicTiers[tid];
                  return (
                    <button
                      key={tid}
                      onClick={() => setTierId(tid)}
                      className={`text-right p-3 rounded-xl border transition ${
                        tierId === tid ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-300' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900">{t.label}</span>
                        <span className="font-bold text-indigo-800 tabular-nums text-[10.5px]">
                          {t.basePriceThousandToman === 0 ? 'رایگان' : `${t.basePriceThousandToman.toLocaleString('fa-IR')} ه.ت`}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-600 mt-1">{t.subtitle}</p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10.5px]">
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">ایمیل دانشگاهی (.ac.ir / .edu)</span>
                  <input value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2" />
                  <span className={`text-[9.5px] font-bold ${emailVer.verified ? 'text-emerald-700' : 'text-amber-700'}`}>{emailVer.reason}</span>
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">کد تخفیف / گرنت پژوهشی</span>
                  <input value={coupon} onChange={(e) => setCoupon(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">اعتبار کیف پول (هزار تومان)</span>
                  <input type="number" value={walletCredit} onChange={(e) => setWalletCredit(Math.max(0, Number(e.target.value)))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 tabular-nums" />
                </label>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="space-y-0.5 tabular-nums">
                  <div className="font-extrabold text-emerald-950">پیش‌فاکتور {invoice.invoiceCode} — {invoice.tierLabel}</div>
                  <div className="text-slate-700">
                    مبلغ پایه: {invoice.baseThousandToman.toLocaleString('fa-IR')} · تخفیف: {invoice.discountThousandToman.toLocaleString('fa-IR')} · کیف پول: {invoice.walletUsedThousandToman.toLocaleString('fa-IR')} · مالیات: {invoice.vatThousandToman.toLocaleString('fa-IR')} ه.ت
                  </div>
                </div>
                <div className="text-left">
                  <div className="text-[10px] text-slate-500">قابل پرداخت نهایی</div>
                  <div className="text-base font-extrabold text-emerald-800 tabular-nums">
                    {invoice.finalPayableThousandToman.toLocaleString('fa-IR')} هزار تومان
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Mobile Offline IndexedDB Queue + Offline .shp/.zip Importer */}
          {tab === 'offline' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-sky-950 flex items-center gap-1.5">
                    <FileUp className="w-4 h-4" /> ورود آفلاین فایل Shapefile (.shp یا .zip شامل .shp/.dbf)
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    مفسر باینری داخلی بدون کتابخانه خارجی — تبدیل خودکار مختصات WGS84 به نقشه محلی
                  </div>
                </div>
                <label className="px-3 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold cursor-pointer min-h-[38px] flex items-center">
                  انتخاب .shp / .zip
                  <input type="file" accept=".shp,.zip" className="hidden" onChange={(e) => handleShpFile(e.target.files?.[0])} />
                </label>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900">صف ارسال آفلاین موبایل (`IndexedDB`) — {queueItems.length} مورد</div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        await enqueueOfflineItem('citizen_report', { note: 'تست گزارش در زیرگذر بدون آنتن', edgeId: Object.keys(net.edges)[0] ?? '' });
                        setQueueItems(await listOfflineQueue());
                        onToast('گزارش نمونه در صف آفلاین ذخیره شد');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[10.5px]"
                    >
                      + ثبت نمونه آفلاین
                    </button>
                    <button
                      onClick={async () => {
                        const res = await flushOfflineQueue(async (item) => {
                          if (!apiBase) return true;
                          const r = await fetch(`${apiBase}/api/crashes`, {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              'X-Tenant-Id': net.tenantId ?? 'tenant_shiraz',
                              'X-Org-Role': net.activeOrgRole ?? 'field_inspector',
                            },
                            body: JSON.stringify({
                              source: item.kind,
                              edgeId: item.payload.edgeId ?? '',
                              causes: ['offline_sync'],
                            }),
                          });
                          return r.ok;
                        });
                        setQueueItems(await listOfflineQueue());
                        onToast(
                          res.failed > 0
                            ? `${res.sent} ارسال شد، ${res.failed} مورد در صف باقی ماند`
                            : `${res.sent} مورد ارسال و از صف خارج شد`,
                          res.failed > 0 ? 'warn' : 'ok',
                        );
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-bold text-[10.5px]"
                    >
                      <RefreshCw className="w-3 h-3" /> همگام‌سازی صف
                    </button>
                  </div>
                </div>
                {queueItems.length === 0 ? (
                  <div className="text-center py-4 text-slate-500 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" /> صف آفلاین خالی است (همه گزارش‌ها ارسال شده‌اند).
                  </div>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {queueItems.map((q) => (
                      <div key={q.id} className="rounded-lg border border-slate-200 px-2.5 py-1.5 flex items-center justify-between text-[10px]">
                        <span><strong>{q.kind}</strong> · {String(q.payload.note ?? q.id)}</span>
                        <span className="text-slate-400">{q.createdAtIso.slice(11, 19)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
