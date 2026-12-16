import React, { useMemo, useState } from 'react';
import {
  Building,
  CheckCircle2,
  CreditCard,
  Download,
  Play,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import {
  computePermitFeeToman,
  createPermitPaymentInvoice,
  exportPaymentsLedgerCsv,
  getActiveTenantId,
  markPaymentPaid,
  reconcilePaidPayments,
} from '../sim/permitPayments';
import { downloadTextFile } from '../sim/safety';
import {
  TIS_LAND_USE_META,
  createTisStudy,
  toggleTisPreview,
} from '../sim/tisAnalyzer';
import type { ShirazNetwork, TisLandUseKind } from '../sim/types';

export interface TisAndFinanceModalProps {
  open: boolean;
  initialTab?: 'tis' | 'finance';
  onClose: () => void;
  net: ShirazNetwork;
  selectedEdgeId: string | null;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const TisAndFinanceModal: React.FC<TisAndFinanceModalProps> = ({
  open,
  initialTab = 'tis',
  onClose,
  net,
  selectedEdgeId,
  onUpdateNetwork,
  onToast,
}) => {
  const [tab, setTab] = useState<'tis' | 'finance'>(initialTab);
  const [landUse, setLandUse] = useState<TisLandUseKind>('commercial_mall');
  const [scaleVal, setScaleVal] = useState<string>(String(TIS_LAND_USE_META.commercial_mall.defaultScale));
  const [tisTitle, setTisTitle] = useState('');
  const [renewMonths, setRenewMonths] = useState(6);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const tenantId = getActiveTenantId(net);
  const studies = net.tisStudies ?? [];
  const permits = Object.values(net.fleetPermits ?? {});
  const payments = (net.permitPayments ?? []).filter((p) => p.tenantId === tenantId);
  const totalPaid = payments
    .filter((p) => p.status === 'paid' || p.status === 'reconciled')
    .reduce((s, p) => s + p.amountToman, 0);
  const totalPending = payments
    .filter((p) => p.status === 'pending')
    .reduce((s, p) => s + p.amountToman, 0);

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3">
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 safe-top">
          <div className="flex items-center gap-2">
            <Building className="w-5 h-5 text-amber-400" />
            <div>
              <div className="text-sm font-extrabold">مطالعه ترافیک‌زایی (TIS) و چرخه مالی مجوزهای بار</div>
              <div className="text-[10px] text-slate-300">
                مستأجر/شهر فعال: <strong className="text-sky-300">{tenantId}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex gap-1.5">
          <button
            onClick={() => setTab('tis')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-t-xl text-[11px] font-bold border-b-2 ${
              tab === 'tis' ? 'bg-white text-slate-900 border-amber-500' : 'text-slate-500 border-transparent'
            }`}
          >
            <Building className="w-3.5 h-3.5" /> TIS قبل/بعد ({studies.length})
          </button>
          <button
            onClick={() => setTab('finance')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-t-xl text-[11px] font-bold border-b-2 ${
              tab === 'finance' ? 'bg-white text-slate-900 border-emerald-600' : 'text-slate-500 border-transparent'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" /> پرداخت و تسویه مجوز ({payments.length})
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {tab === 'tis' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-amber-950">
                  تعریف کاربری ترافیک‌زا در کنار معبر منتخب ({selectedEdgeId ? net.edges[selectedEdgeId]?.name || selectedEdgeId : 'انتخاب خودکار اولین معبر'})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[10px]">
                  <select
                    value={landUse}
                    onChange={(e) => {
                      const k = e.target.value as TisLandUseKind;
                      setLandUse(k);
                      setScaleVal(String(TIS_LAND_USE_META[k].defaultScale));
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {Object.entries(TIS_LAND_USE_META).map(([k, m]) => (
                      <option key={k} value={k}>{m.label}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={scaleVal}
                    onChange={(e) => setScaleVal(e.target.value)}
                    placeholder={TIS_LAND_USE_META[landUse].unitLabel}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  />
                  <input
                    value={tisTitle}
                    onChange={(e) => setTisTitle(e.target.value)}
                    placeholder="نام پروژه (اختیاری)"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  />
                  <button
                    onClick={() => {
                      const target = selectedEdgeId ?? Object.keys(net.edges)[0];
                      if (!target) return;
                      onUpdateNetwork((d) => {
                        createTisStudy(d, {
                          title: tisTitle,
                          kind: landUse,
                          edgeId: target,
                          scaleValue: Number(scaleVal) || TIS_LAND_USE_META[landUse].defaultScale,
                        });
                      }, false);
                      setTisTitle('');
                      onToast('تحلیل TIS قبل/بعد با ارزیابی سرریز به کوچه‌ها ثبت شد');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                  >
                    تحلیل TIS
                  </button>
                </div>
                <div className="text-[9px] text-amber-900">
                  واحد ورودی: <strong>{TIS_LAND_USE_META[landUse].unitLabel}</strong>
                </div>
              </div>

              {studies.map((st) => (
                <div
                  key={st.id}
                  className={`rounded-xl border p-3 space-y-2 ${
                    st.previewActive ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-300' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-extrabold text-slate-900">{st.title}</div>
                      <div className="text-[9.5px] text-slate-600 tabular-nums">
                        تولید/جذب پیک: <strong>{st.totalPeakVehHr} veh/h</strong> (ورودی {st.inboundVehHr} · خروجی {st.outboundVehHr}) ·
                        پارکینگ لازم: <strong>{st.parkingSpacesRequired}</strong> · خلیج سوار/پیاده: <strong>{st.dropoffBaysRequired}</strong>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        let applied = false;
                        onUpdateNetwork((d) => { applied = toggleTisPreview(d, st.id); }, true);
                        onToast(applied ? 'بار ترافیکی این کاربری موقتاً به شبکه اعمال شد' : 'بار ترافیکی کاربری برداشته شد');
                      }}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] font-bold ${
                        st.previewActive ? 'bg-sky-700 text-white' : 'bg-white border border-sky-400 text-sky-900'
                      }`}
                    >
                      <Play className="w-3 h-3" />
                      {st.previewActive ? 'حذف اثر موقت' : 'تزریق به شبیه‌ساز'}
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-[9.5px] border-collapse">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th className="p-1.5 text-right">معبر مجاور</th>
                          <th className="p-1.5 text-center">افزوده (veh/h)</th>
                          <th className="p-1.5 text-center">V/C قبل→بعد</th>
                          <th className="p-1.5 text-center">LOS قبل→بعد</th>
                          <th className="p-1.5 text-center">ریسک سرریز به کوچه</th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.edgeImpacts.map((row) => (
                          <tr key={row.edgeId} className="border-t border-slate-100">
                            <td className="p-1.5 font-bold">{row.roadName}</td>
                            <td className="p-1.5 text-center tabular-nums">+{row.addedVehHr}</td>
                            <td className="p-1.5 text-center tabular-nums">{row.vcBefore} → {row.vcAfter}</td>
                            <td className="p-1.5 text-center font-extrabold">
                              {row.losBefore} → <span className={row.losAfter === 'E' || row.losAfter === 'F' ? 'text-rose-700' : 'text-emerald-700'}>{row.losAfter}</span>
                            </td>
                            <td className="p-1.5 text-center">
                              {row.isAlleySpilloverRisk ? (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">هشدار سرریز</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ul className="text-[9.5px] text-slate-700 space-y-0.5 pr-4 list-disc">
                    {st.mitigations.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {tab === 'finance' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                  <div className="text-sm font-extrabold text-emerald-800">{totalPaid.toLocaleString('fa-IR')}</div>
                  <div className="text-[8.5px] text-emerald-700">دریافتی/تسویه (تومان)</div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-2">
                  <div className="text-sm font-extrabold text-amber-800">{totalPending.toLocaleString('fa-IR')}</div>
                  <div className="text-[8.5px] text-amber-700">در انتظار پرداخت</div>
                </div>
                <button
                  onClick={() => {
                    let r = { reconciledCount: 0, totalReconciledToman: 0, pendingCount: 0, pendingToman: 0 };
                    onUpdateNetwork((d) => { r = reconcilePaidPayments(d); }, false);
                    onToast(`${r.reconciledCount} تراکنش پرداخت‌شده تسویه حساب (Reconcile) شد`);
                  }}
                  className="rounded-xl bg-slate-900 text-white font-bold text-[10px] hover:bg-slate-800 flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> تسویه حساب (Reconcile)
                </button>
                <button
                  onClick={() => {
                    downloadTextFile(`ledger_${tenantId}.csv`, exportPaymentsLedgerCsv(net), 'text/csv;charset=utf-8');
                    onToast('خروجی CSV دفتر مالی ذخیره شد');
                  }}
                  className="rounded-xl bg-white border border-slate-300 text-slate-800 font-bold text-[10px] hover:bg-slate-100 flex items-center justify-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> خروجی دفتر مالی
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-slate-800">صدور قبض تمدید از روی ناوگان دارای مجوز ({permits.length})</span>
                  <select
                    value={renewMonths}
                    onChange={(e) => setRenewMonths(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px]"
                  >
                    <option value={3}>تمدید ۳ ماهه</option>
                    <option value={6}>تمدید ۶ ماهه</option>
                    <option value={12}>تمدید ۱۲ ماهه</option>
                  </select>
                </div>
                {permits.length === 0 ? (
                  <div className="text-[10px] text-slate-400">
                    برای صدور قبض، ابتدا از بخش «پایش و بار» داده نمونه ناوگان/مجوز را بارگذاری کنید.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {permits.slice(0, 6).map((pm) => {
                      const fee = computePermitFeeToman(pm, renewMonths, 'renewal');
                      return (
                        <div key={pm.id} className="rounded-lg bg-white border border-slate-200 p-2 flex items-center justify-between gap-2">
                          <div className="text-[9.5px]">
                            <div className="font-extrabold">{pm.plate} · {pm.holderLabel}</div>
                            <div className="text-slate-500">تعرفه {renewMonths} ماهه: {fee.toLocaleString('fa-IR')} تومان</div>
                          </div>
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => { createPermitPaymentInvoice(d, pm.id, renewMonths, 'renewal'); }, false);
                              onToast(`قبض تمدید برای ${pm.plate} صادر شد`);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded bg-indigo-700 text-white text-[9px] font-bold"
                          >
                            <Receipt className="w-3 h-3" /> صدور قبض
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {payments.length > 0 && (
                <div className="space-y-1.5">
                  {payments.map((p) => (
                    <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-2.5 flex flex-wrap items-center justify-between gap-2 text-[9.5px]">
                      <div>
                        <strong>{p.plate}</strong> · {p.trackingCode} · <strong>{p.amountToman.toLocaleString('fa-IR')} ت</strong>
                        {p.gatewayRef && <span className="text-slate-400"> · درگاه: {p.gatewayRef}</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {p.status === 'pending' ? (
                          <button
                            onClick={() => {
                              let expiry = '';
                              onUpdateNetwork((d) => {
                                const r = markPaymentPaid(d, p.id);
                                if (r.newExpiryIso) expiry = r.newExpiryIso;
                              }, false);
                              onToast(`پرداخت تأیید و اعتبار مجوز تا ${expiry || 'به‌روز'} تمدید شد`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800"
                          >
                            پرداخت و تمدید خودکار
                          </button>
                        ) : (
                          <span className={`px-2 py-0.5 rounded font-bold ${p.status === 'reconciled' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            {p.status === 'reconciled' ? 'تسویه‌شده' : 'پرداخت‌شده'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export interface CommandPaletteItem {
  id: string;
  label: string;
  group: string;
  hint?: string;
  onRun: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  actions: CommandPaletteItem[];
  onFocusEdge: (edgeId: string) => void;
  onFocusPoint: (x: number, y: number) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  net,
  actions,
  onFocusEdge,
}) => {
  const [q, setQ] = useState('');

  const items = useMemo<CommandPaletteItem[]>(() => {
    const out: CommandPaletteItem[] = [...actions];
    for (const e of Object.values(net.edges)) {
      out.push({
        id: `edge_${e.id}`,
        label: e.name || e.id,
        group: 'معابر و زیرگذرها',
        hint: `${e.roadClass} · ${e.speedLimit} km/h`,
        onRun: () => onFocusEdge(e.id),
      });
    }
    for (const r of Object.values(net.transitRoutes ?? {})) {
      out.push({
        id: `rt_${r.id}`,
        label: `خط ${r.lineNumber ?? r.id} — ${r.name}`,
        group: 'خطوط حمل‌ونقل همگانی',
        hint: r.mode,
        onRun: () => {
          const firstEdge = r.edgeIds?.[0];
          if (firstEdge) onFocusEdge(firstEdge);
        },
      });
    }
    return out;
  }, [actions, net.edges, net.transitRoutes, onFocusEdge]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items.slice(0, 18);
    return items
      .filter((x) => x.label.toLowerCase().includes(needle) || x.group.toLowerCase().includes(needle) || (x.hint ?? '').toLowerCase().includes(needle))
      .slice(0, 20);
  }, [items, q]);

  if (!open) return null;

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-start justify-center pt-[8vh] sm:pt-[12vh] p-3 kb-safe-pad" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="جستجوی سریع معبر، خط اتوبوس/مترو یا دستور (Esc برای بستن)..."
            className="flex-1 text-xs outline-none bg-transparent"
          />
          <button onClick={onClose} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">ESC</button>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5 space-y-1">
          {filtered.length === 0 ? (
            <div className="text-center py-6 text-xs text-slate-400">موردی پیدا نشد</div>
          ) : (
            filtered.map((it) => (
              <button
                key={it.id}
                onClick={() => {
                  it.onRun();
                  onClose();
                }}
                className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-sky-50 flex items-center justify-between gap-2 text-xs transition"
              >
                <span className="font-bold text-slate-900 truncate">{it.label}</span>
                <span className="text-[9px] text-slate-500 shrink-0">{it.hint ? `${it.group} · ${it.hint}` : it.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
