import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  CloudRain,
  GitCompare,
  Leaf,
  Play,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  adviseBottleneckFixes,
  computeEmergencyPreemptionCorridor,
  computeTransitAccessibility,
  estimateEmissionsAndFuel,
} from '../sim/advancedAnalytics';
import {
  CHANGE_CARD_KIND_META,
  CHANGE_CARD_STATUS_META,
  createChangeCard,
  seedDemoChangeCards,
  toggleChangeCardPreview,
  transitionChangeCardStatus,
} from '../sim/changeProposals';
import {
  STACKED_HAZARD_META,
  clearAllHazards,
  computeEmergencyResponseCard,
  setEdgeWaterDepth,
  toggleStackedHazard,
  waterBandLabel,
} from '../sim/hazardMatrix';
import { getActiveOrgRole } from '../sim/orgRbac';
import {
  DATA_SOURCE_BADGE_META,
  PEAK_WINDOW_META,
  applyPeakCalibrationToNetwork,
} from '../sim/peakCalibration';
import { isUnderpassEdge } from '../sim/weather';
import type {
  ChangeCardKind,
  PeakWindowId,
  ShirazNetwork,
  StackedHazardFlag,
} from '../sim/types';

export interface OperationsLabModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  selectedEdgeId: string | null;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onApplyPeakMultiplier?: (mult: number) => void;
  onFocusEdge?: (edgeId: string) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

type TabId = 'hazards' | 'ab_diff' | 'peak_bpr' | 'advisor';

const ALL_HAZARD_FLAGS: StackedHazardFlag[] = [
  'rain_heavy',
  'fog_dust',
  'black_ice',
  'power_outage_signals',
  'special_event_surge',
];

export const OperationsLabModal: React.FC<OperationsLabModalProps> = ({
  open,
  onClose,
  net,
  selectedEdgeId,
  onUpdateNetwork,
  onApplyPeakMultiplier,
  onFocusEdge,
  onToast,
}) => {
  const [tab, setTab] = useState<TabId>('hazards');

  // Change Card creation state
  const [ccTitle, setCcTitle] = useState('');
  const [ccKind, setCcKind] = useState<ChangeCardKind>('widen');
  const [ccNotes, setCcNotes] = useState('');
  const [ccSubmit, setCcSubmit] = useState(true);

  // Peak calibration state
  const [windowId, setWindowId] = useState<PeakWindowId>(
    net.peakCalibration?.windowId ?? 'evening_peak',
  );
  const [isHoliday, setIsHoliday] = useState(false);

  const activeRole = getActiveOrgRole(net);
  const emergencyCard = useMemo(() => computeEmergencyResponseCard(net), [net]);
  const candidateUnderpasses = useMemo(
    () =>
      Object.values(net.edges)
        .filter((e) => isUnderpassEdge(e) || e.id === selectedEdgeId)
        .slice(0, 8),
    [net.edges, selectedEdgeId],
  );
  const fallbackEdge = candidateUnderpasses.length > 0 ? candidateUnderpasses : Object.values(net.edges).slice(0, 6);

  if (!open) return null;

  const activeFlags = net.hazardMatrix?.activeFlags ?? [];
  const floodOverrides = net.hazardMatrix?.floodOverrides ?? {};
  const cards = net.changeCards ?? [];
  const cal = net.peakCalibration;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3"
    >
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitCompare className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                آزمایشگاه عملیات: بحران و آب‌گرفتگی · کارت تغییر A/B · کالیبراسیون پیک
              </div>
              <div className="text-[10px] text-slate-300 truncate">
                بحران فعال: <strong>{emergencyCard.activeHazardCount}</strong> · پیشنهاد تغییر: <strong>{cards.length}</strong> · وضعیت پیک:{' '}
                <strong>{cal ? PEAK_WINDOW_META[cal.windowId].label : 'تنظیم‌نشده'}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5">
          {[
            { id: 'hazards' as TabId, label: 'آب‌گرفتگی و بحران‌ها', icon: CloudRain },
            { id: 'ab_diff' as TabId, label: `کارت تغییر A/B (${cards.length})`, icon: GitCompare },
            { id: 'peak_bpr' as TabId, label: 'کالیبراسیون پیک BPR', icon: Activity },
            { id: 'advisor' as TabId, label: 'هوشمند و محیط‌زیست', icon: Leaf },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-t-xl text-[11px] font-bold border-b-2 transition ${
                  active
                    ? 'bg-white text-slate-900 border-emerald-600'
                    : 'text-slate-500 border-transparent hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* TAB 1: Hazard Matrix & Underpass Flooding */}
          {tab === 'hazards' && (
            <div className="space-y-3">
              {/* Emergency Response Summary Card */}
              <div
                className={`rounded-xl border p-3 space-y-2 ${
                  emergencyCard.ambulanceRiskLevel === 'high'
                    ? 'bg-rose-50 border-rose-300 text-rose-950'
                    : emergencyCard.ambulanceRiskLevel === 'moderate'
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
                    <ShieldAlert className="w-4 h-4" />
                    کارت پاسخ اضطراری (برخط)
                  </div>
                  <button
                    onClick={() => {
                      let r = { restoredEdges: 0, restoredSignals: 0 };
                      onUpdateNetwork((d) => { r = clearAllHazards(d); }, true);
                      onToast(`تمام بحران‌ها پاک شد (${r.restoredEdges} معبر و ${r.restoredSignals} چراغ بازیابی شد)`);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/15 text-[9.5px] font-bold hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3 h-3" /> بازگردانی به حالت عادی
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                  <div className="bg-white/80 rounded-lg p-1.5 border border-black/5">
                    <div className="text-sm font-extrabold">{emergencyCard.blockedEdges.length}</div>
                    <div className="text-[8.5px]">معبر/زیرگذر مسدود</div>
                  </div>
                  <div className="bg-white/80 rounded-lg p-1.5 border border-black/5">
                    <div className="text-sm font-extrabold">{emergencyCard.affectedTransitRoutes.length}</div>
                    <div className="text-[8.5px]">خط اتوبوس/مترو متأثر</div>
                  </div>
                  <div className="bg-white/80 rounded-lg p-1.5 border border-black/5">
                    <div className="text-sm font-extrabold">+{emergencyCard.estimatedExtraDelayMin} دقیقه</div>
                    <div className="text-[8.5px]">تأخیر اضافی تخمینی</div>
                  </div>
                  <div className="bg-white/80 rounded-lg p-1.5 border border-black/5">
                    <div className="text-sm font-extrabold">
                      {emergencyCard.ambulanceRiskLevel === 'high'
                        ? 'بحرانی'
                        : emergencyCard.ambulanceRiskLevel === 'moderate'
                        ? 'متوسط'
                        : 'کم'}
                    </div>
                    <div className="text-[8.5px]">ریسک امداد و آمبولانس</div>
                  </div>
                </div>
                {emergencyCard.affectedTransitRoutes.length > 0 && (
                  <div className="text-[9.5px]">
                    <strong>خطوط نیازمند بازمسیریابی:</strong>{' '}
                    {emergencyCard.affectedTransitRoutes.slice(0, 6).map((r) => `${r.lineNumber} (${r.name})`).join(' · ')}
                  </div>
                )}
              </div>

              {/* Stacked Hazard Toggles */}
              <div className="space-y-2">
                <div className="text-[11px] font-extrabold text-slate-800">
                  شرایط ترکیبی قابل هم‌زمان‌سازی (Stacked Scenarios)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {ALL_HAZARD_FLAGS.map((flag) => {
                    const active = activeFlags.includes(flag);
                    const meta = STACKED_HAZARD_META[flag];
                    return (
                      <button
                        key={flag}
                        onClick={() => {
                          let next = false;
                          onUpdateNetwork((d) => { next = toggleStackedHazard(d, flag); }, true);
                          onToast(next ? `حالت «${meta.label}» فعال شد` : `حالت «${meta.label}» غیرفعال شد`);
                        }}
                        className={`text-right rounded-xl border p-2.5 transition ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-sky-400'
                        }`}
                      >
                        <div className="text-[11px] font-extrabold">{meta.label}</div>
                        <div className={`text-[9.5px] mt-0.5 ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                          {meta.effectHint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Point-level Underpass / Road Water Depth */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-sky-950">
                  عمق آب‌گرفتگی نقطه‌ای روی زیرگذرها و معبر منتخب
                </div>
                <div className="space-y-2">
                  {fallbackEdge.map((edge) => {
                    const ov = floodOverrides[edge.id];
                    const depth = ov?.depthCm ?? 0;
                    return (
                      <div
                        key={edge.id}
                        className="rounded-xl bg-white border border-sky-200 p-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[10.5px] font-extrabold text-slate-900 flex items-center gap-1.5">
                            <span>{edge.name || edge.id}</span>
                            {isUnderpassEdge(edge) && (
                              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                                زیرگذر
                              </span>
                            )}
                            {depth > 25 && (
                              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                                مسدود
                              </span>
                            )}
                          </div>
                          <div className="text-[9px] text-slate-500">
                            {waterBandLabel(ov?.band ?? 'none')}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5" dir="ltr">
                          {[0, 8, 18, 35].map((cm) => (
                            <button
                              key={cm}
                              onClick={() => {
                                onUpdateNetwork((d) => { setEdgeWaterDepth(d, edge.id, cm); }, true);
                                onToast(
                                  cm === 0
                                    ? `آب‌گرفتگی ${edge.name || edge.id} پاک شد`
                                    : cm > 25
                                    ? `${edge.name || edge.id} با عمق ${cm}cm مسدود شد`
                                    : `عمق آب ${edge.name || edge.id}: ${cm}cm`,
                                );
                              }}
                              className={`px-2 py-1 rounded-lg text-[9.5px] font-bold border transition ${
                                depth === cm
                                  ? cm > 25
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : cm > 0
                                    ? 'bg-sky-700 text-white border-sky-800'
                                    : 'bg-slate-800 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {cm === 0 ? 'Dry' : `${cm}cm`}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: A/B Diff Road Change Cards & Deputy Approval Queue */}
          {tab === 'ab_diff' && (
            <div className="space-y-3">
              {/* Create Proposal Form */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-extrabold text-emerald-950">
                    ثبت «کارت تغییر» جدید بدون تخریب شبکه پایه (مقایسه A/B)
                  </div>
                  <button
                    onClick={() => {
                      let n = 0;
                      onUpdateNetwork((d) => { n = seedDemoChangeCards(d); }, false);
                      onToast(`${n} کارت تغییر نمونه برای بررسی A/B اضافه شد`);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[9.5px] font-bold hover:bg-emerald-800"
                  >
                    افزودن ۳ گزینه نمونه
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[10px]">
                  <input
                    value={ccTitle}
                    onChange={(e) => setCcTitle(e.target.value)}
                    placeholder="عنوان طرح (مثلاً تعریض محور چمران)"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  />
                  <select
                    value={ccKind}
                    onChange={(e) => setCcKind(e.target.value as ChangeCardKind)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {Object.entries(CHANGE_CARD_KIND_META).map(([k, m]) => (
                      <option key={k} value={k}>{m.label}</option>
                    ))}
                  </select>
                  <input
                    value={ccNotes}
                    onChange={(e) => setCcNotes(e.target.value)}
                    placeholder="توضیح کارشناسی..."
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  />
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[9px] font-bold text-slate-700 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={ccSubmit}
                        onChange={(e) => setCcSubmit(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      ارسال برای تصویب
                    </label>
                    <button
                      onClick={() => {
                        const target = selectedEdgeId ?? Object.keys(net.edges)[0];
                        if (!target) return;
                        onUpdateNetwork((d) => {
                          createChangeCard(d, {
                            title: ccTitle || CHANGE_CARD_KIND_META[ccKind].label,
                            kind: ccKind,
                            edgeIds: [target],
                            notes: ccNotes,
                            submitForReview: ccSubmit,
                          });
                        }, false);
                        setCcTitle('');
                        setCcNotes('');
                        onToast('کارت تغییر ثبت شد (با برآورد هزینه و اثر KPI)');
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                    >
                      ثبت طرح
                    </button>
                  </div>
                </div>
              </div>

              {/* Cards List */}
              <div className="space-y-2">
                {cards.length === 0 ? (
                  <div className="text-center py-6 text-slate-400">
                    هنوز کارت تغییری ثبت نشده است.
                  </div>
                ) : (
                  cards.map((card) => {
                    const sm = CHANGE_CARD_STATUS_META[card.status];
                    const km = CHANGE_CARD_KIND_META[card.kind];
                    return (
                      <div
                        key={card.id}
                        className={`rounded-xl border p-3 space-y-2 transition ${
                          card.previewActive
                            ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-400'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-extrabold text-slate-900">{card.title}</span>
                              <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded border ${sm.badgeCls}`}>
                                {sm.label}
                              </span>
                              <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                {km.label}
                              </span>
                            </div>
                            <div className="text-[9.5px] text-slate-600 tabular-nums">
                              برآورد: <strong>{card.estimatedCostMillionToman.toLocaleString('fa-IR')} م‌ت</strong> ·
                              تأخیر: <strong className={card.kpiDelta.delayPct <= 0 ? 'text-emerald-700' : 'text-rose-700'}>{card.kpiDelta.delayPct > 0 ? `+${card.kpiDelta.delayPct}` : card.kpiDelta.delayPct}%</strong> ·
                              سرعت: <strong>{card.kpiDelta.speedDeltaKmh > 0 ? `+${card.kpiDelta.speedDeltaKmh}` : card.kpiDelta.speedDeltaKmh} km/h</strong> ·
                              ایمنی: <strong className="text-emerald-700">+{card.kpiDelta.safetyScoreDelta}</strong>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              onClick={() => {
                                let applied = false;
                                onUpdateNetwork((d) => { applied = toggleChangeCardPreview(d, card.id); }, true);
                                onToast(applied ? 'پیش‌نمایش گزینه پیشنهادی روی نقشه فعال شد' : 'به وضعیت موجود (Baseline) بازگشت');
                              }}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] font-bold transition ${
                                card.previewActive
                                  ? 'bg-sky-700 text-white hover:bg-sky-800'
                                  : 'bg-white border border-sky-400 text-sky-900 hover:bg-sky-50'
                              }`}
                            >
                              <Play className="w-3 h-3" />
                              {card.previewActive ? 'بازگشت به موجود' : 'پیش‌نمایش A/B'}
                            </button>
                            <button
                              onClick={() => {
                                let res: { ok: boolean; reason?: string } = { ok: false };
                                onUpdateNetwork((d) => { res = transitionChangeCardStatus(d, card.id, 'approved', activeRole); }, false);
                                onToast(res.ok ? 'طرح توسط معاونت تصویب شد' : res.reason || 'غیرمجاز', res.ok ? 'ok' : 'warn');
                              }}
                              className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              title="تصویب (فقط معاونت)"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                let res: { ok: boolean; reason?: string } = { ok: false };
                                onUpdateNetwork((d) => { res = transitionChangeCardStatus(d, card.id, 'rejected', activeRole); }, false);
                                onToast(res.ok ? 'طرح رد شد' : res.reason || 'غیرمجاز', res.ok ? 'ok' : 'warn');
                              }}
                              className="p-1.5 rounded-lg bg-rose-100 text-rose-800 hover:bg-rose-200"
                              title="رد طرح (فقط معاونت)"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {card.notes && <div className="text-[9.5px] text-slate-500">{card.notes}</div>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 3: BPR Peak-Hour Flow Calibration & Source Transparency */}
          {tab === 'peak_bpr' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-cyan-200 bg-cyan-50/50 p-3 space-y-2.5">
                <div className="text-[11px] font-extrabold text-cyan-950">
                  تبدیل ترافیک فعلی به نرخ جریان ساعتی (`veh/h`) با وارون‌سازی تابع BPR
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(PEAK_WINDOW_META) as PeakWindowId[]).map((wid) => {
                      const m = PEAK_WINDOW_META[wid];
                      const active = windowId === wid;
                      return (
                        <button
                          key={wid}
                          onClick={() => setWindowId(wid)}
                          className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {m.label} ({m.rangeText})
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[9.5px] font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isHoliday}
                        onChange={(e) => setIsHoliday(e.target.checked)}
                        className="accent-cyan-700"
                      />
                      روز تعطیل
                    </label>
                    <button
                      onClick={() => {
                        let outMult = 1;
                        let total = 0;
                        onUpdateNetwork((d) => {
                          const s = applyPeakCalibrationToNetwork(d, windowId, isHoliday);
                          outMult = s.avgSpeedMultiplier;
                          total = s.totalEdges;
                        }, true);
                        onApplyPeakMultiplier?.(outMult);
                        onToast(`کالیبراسیون ${PEAK_WINDOW_META[windowId].label} روی ${total} معبر اعمال شد (×${outMult.toFixed(2)})`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-700 text-white text-[10px] font-bold hover:bg-cyan-800"
                    >
                      محاسبه و اعمال نرخ پیک
                    </button>
                  </div>
                </div>
              </div>

              {cal && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center tabular-nums">
                    <div className="rounded-xl bg-white border border-slate-200 p-2">
                      <div className="text-sm font-extrabold text-emerald-700">{cal.liveCount}</div>
                      <div className="text-[8.5px] text-slate-500">داده زنده</div>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-2">
                      <div className="text-sm font-extrabold text-sky-700">{cal.probeCount}</div>
                      <div className="text-[8.5px] text-slate-500">GPS / شمارشگر</div>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-2">
                      <div className="text-sm font-extrabold text-amber-700">{cal.profileCount}</div>
                      <div className="text-[8.5px] text-slate-500">پروفایل تخمینی</div>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-2">
                      <div className="text-sm font-extrabold text-slate-900">{cal.totalFlowVehHr.toLocaleString('fa-IR')}</div>
                      <div className="text-[8.5px] text-slate-500">حجم برآوردی (veh/h)</div>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-2">
                      <div className="text-sm font-extrabold text-indigo-800">×{cal.avgSpeedMultiplier}</div>
                      <div className="text-[8.5px] text-slate-500">ضریب تقاضای شبیه‌ساز</div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-[9.5px] border-collapse">
                      <thead className="bg-slate-900 text-white">
                        <tr>
                          <th className="p-2 text-right">معبر</th>
                          <th className="p-2 text-center">منبع داده</th>
                          <th className="p-2 text-center">نسبت سرعت</th>
                          <th className="p-2 text-center">حجم (veh/h)</th>
                          <th className="p-2 text-center">درجه اشباع</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cal.rows.slice(0, 15).map((r, i) => {
                          const bm = DATA_SOURCE_BADGE_META[r.source];
                          return (
                            <tr
                              key={r.edgeId}
                              onClick={() => {
                                onFocusEdge?.(r.edgeId);
                                onClose();
                              }}
                              className={`cursor-pointer hover:bg-sky-50 ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}`}
                            >
                              <td className="p-2 font-bold text-slate-900">{r.roadName}</td>
                              <td className="p-2 text-center">
                                <span className={`px-1.5 py-0.5 rounded border text-[8.5px] font-bold ${bm.badgeCls}`}>
                                  {bm.label}
                                </span>
                              </td>
                              <td className="p-2 text-center tabular-nums">{Math.round(r.speedRatio * 100)}%</td>
                              <td className="p-2 text-center font-bold tabular-nums">{r.estimatedFlowVehHr.toLocaleString('fa-IR')}</td>
                              <td className="p-2 text-center tabular-nums">
                                <span className={r.saturationRatio >= 0.85 ? 'text-rose-700 font-extrabold' : 'text-emerald-700 font-bold'}>
                                  {r.saturationRatio}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: Optimization Advisor (B/C), Transit Equity (400m/600m), Emissions & Emergency Preemption */}
          {tab === 'advisor' && (() => {
            const advice = adviseBottleneckFixes(net, 5);
            const equity = computeTransitAccessibility(net);
            const em = estimateEmissionsAndFuel(Math.max(40, Object.keys(net.edges).length * 4), 26);
            const pre = computeEmergencyPreemptionCorridor(
              net,
              selectedEdgeId ? [selectedEdgeId] : Object.keys(net.edges).slice(0, 5),
            );
            return (
              <div className="space-y-3">
                {/* Equity + Emissions + Preemption Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5">
                    <div className="text-base font-extrabold text-sky-900">{equity.within400mBusPct}%</div>
                    <div className="text-[8.8px] text-sky-800">پوشش ۴۰۰ متری اتوبوس</div>
                  </div>
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5">
                    <div className="text-base font-extrabold text-rose-900">{equity.within600mMetroPct}%</div>
                    <div className="text-[8.8px] text-rose-800">پوشش ۶۰۰ متری مترو</div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
                    <div className="text-base font-extrabold text-emerald-900">{em.co2KgPerHour} kg/h</div>
                    <div className="text-[8.8px] text-emerald-800">CO₂ ({em.fuelLitersPerHour} L/h سوخت)</div>
                  </div>
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                    <div className="text-base font-extrabold text-amber-900 flex items-center justify-center gap-1">
                      <Zap className="w-3.5 h-3.5" /> {pre.estimatedSecondsSaved}s
                    </div>
                    <div className="text-[8.8px] text-amber-800">صرفه‌جویی امداد ({pre.signalNodesPreempted.length} چراغ)</div>
                  </div>
                </div>

                {/* Bottleneck B/C Advisor Table */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-900 text-white text-[11px] font-extrabold">
                    پیشنهاددهنده خودکار اصلاح گلوگاه‌ها (مرتب‌شده بر اساس نسبت فایده به هزینه B/C)
                  </div>
                  <table className="w-full text-[9.5px] border-collapse">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="p-2 text-right">معبر گلوگاهی</th>
                        <th className="p-2 text-center">اشباع</th>
                        <th className="p-2 text-right">پیشنهاد اصلاح کم‌هزینه</th>
                        <th className="p-2 text-center">هزینه (م‌ت)</th>
                        <th className="p-2 text-center">B/C</th>
                      </tr>
                    </thead>
                    <tbody>
                      {advice.map((a, i) => (
                        <tr
                          key={a.edgeId}
                          onClick={() => { onFocusEdge?.(a.edgeId); onClose(); }}
                          className={`cursor-pointer hover:bg-sky-50 border-t border-slate-100 ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}`}
                        >
                          <td className="p-2 font-bold text-slate-900">{a.roadName}</td>
                          <td className="p-2 text-center tabular-nums font-bold text-rose-700">{a.saturationRatio}</td>
                          <td className="p-2 text-slate-700">{a.recommendedAction}</td>
                          <td className="p-2 text-center tabular-nums">{a.estimatedCostMillionToman.toLocaleString('fa-IR')}</td>
                          <td className="p-2 text-center tabular-nums font-extrabold text-emerald-700">{a.bcRatio}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {equity.blindSpotNames.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[9.5px] text-amber-950">
                    <strong>نقاط کور پوشش حمل‌ونقل همگانی (خارج از ۴۰۰م اتوبوس و ۶۰۰م مترو):</strong>{' '}
                    {equity.blindSpotNames.join(' · ')}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
