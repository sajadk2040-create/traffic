import React, { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Flame,
  Gauge,
  Leaf,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DRIVER_BEHAVIOR_META,
  DRIVER_QUIRK_PRESETS,
  type DriverBehavior,
  type DriverQuirkPreset,
  type LosGrade,
  type ShirazNetwork,
  type SimMetrics,
  type SnapshotStats,
} from '../sim/types';
import {
  applyScenarioToNetwork,
  detectDeadEnds,
  revertScenarioFromNetwork,
  upsertScenarioOp,
} from '../sim/scenarios';
import { applyWeatherEmergency, createRoadIncident } from '../sim/weather';
import { formatMoney, LOS_STYLE } from '../utils/format';

interface AnalyticsDrawerProps {
  net?: ShirazNetwork;
  selectedEdgeId?: string | null;
  onUpdateNetwork?: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  metrics: SimMetrics;
  baseline: SnapshotStats | null;
  onCaptureBaseline: () => void;
  onClearBaseline: () => void;
  onFocusPoint: (x: number, y: number, nodeId?: string) => void;
  onClose: () => void;
}

export const AnalyticsDrawer: React.FC<AnalyticsDrawerProps> = ({
  net,
  selectedEdgeId,
  onUpdateNetwork,
  metrics,
  baseline,
  onCaptureBaseline,
  onClearBaseline,
  onFocusPoint,
  onClose,
}) => {
  const [newScnName, setNewScnName] = useState('');
  const [draftScnId, setDraftScnId] = useState<string | null>(null);
  const losGrades: LosGrade[] = ['A', 'B', 'C', 'D', 'E', 'F'];
  const totalEdges = Math.max(
    1,
    losGrades.reduce((s, g) => s + (metrics.losDistribution[g] ?? 0), 0)
  );
  const overallStyle = LOS_STYLE[metrics.overallLos];
  const totalVeh = Math.max(1, metrics.activeVehicles);

  const diffBadge = (cur: number, prev: number, higherBetter: boolean, suffix = '') => {
    const delta = cur - prev;
    if (Math.abs(delta) < 0.2) return null;
    const good = higherBetter ? delta > 0 : delta < 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
          good ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
        }`}
      >
        {delta > 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
        {delta > 0 ? '+' : ''}
        {delta.toFixed(1)}
        {suffix}
      </span>
    );
  };

  return (
    <div className="fixed top-[68px] left-3 z-30 w-[min(320px,calc(100vw-1.5rem))] max-h-[calc(100dvh-155px)] overflow-y-auto studio-scroll rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-black/5 bg-[#fafaf7] sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <Gauge className="w-4 h-4 text-[#1a1e21]" />
          <span className="text-xs font-extrabold text-[#1a1e21]">تحلیل زنده و KPI ترافیک</span>
        </div>
        <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-3.5 text-xs">
        <div className={`rounded-xl border p-3 flex items-center justify-between ${overallStyle.bg} ${overallStyle.border}`}>
          <div>
            <div className="text-[11px] font-semibold opacity-80">سطح سرویس کلی شبکه</div>
            <div className={`text-sm font-extrabold ${overallStyle.text}`}>{overallStyle.desc}</div>
          </div>
          <div className={`w-11 h-11 rounded-xl bg-white/80 flex items-center justify-center text-xl font-black border ${overallStyle.text} ${overallStyle.border}`}>
            {metrics.overallLos}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 tabular-nums">
          <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-2.5">
            <div className="text-[10.5px] text-neutral-500">میانگین سرعت</div>
            <div className="flex items-center justify-between mt-0.5">
              <span className="text-base font-extrabold text-neutral-900">{metrics.avgSpeedKmh}</span>
              {baseline && diffBadge(metrics.avgSpeedKmh, baseline.avgSpeedKmh, true)}
            </div>
            <div className="text-[10px] text-neutral-400">km/h</div>
          </div>
          <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-2.5">
            <div className="text-[10.5px] text-neutral-500">میانگین تأخیر</div>
            <div className="flex items-center justify-between mt-0.5">
              <span className="text-base font-extrabold text-neutral-900">{metrics.avgDelaySec}s</span>
              {baseline && diffBadge(metrics.avgDelaySec, baseline.avgDelaySec, false, 's')}
            </div>
            <div className="text-[10px] text-neutral-400">به ازای هر خودرو</div>
          </div>
          <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-2.5">
            <div className="text-[10.5px] text-neutral-500">خروجی شبکه</div>
            <div className="flex items-center justify-between mt-0.5">
              <span className="text-base font-extrabold text-neutral-900">{metrics.throughputPerHour}</span>
              {baseline && diffBadge(metrics.throughputPerHour, baseline.throughputPerHour, true)}
            </div>
            <div className="text-[10px] text-neutral-400">سفر / ساعت</div>
          </div>
          <div className="rounded-xl bg-rose-50/70 border border-rose-200/70 p-2.5">
            <div className="text-[10.5px] text-rose-700 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              عبور از قرمز
            </div>
            <div className="text-base font-extrabold text-rose-800 mt-0.5">{metrics.violationsCount}</div>
            <div className="text-[10px] text-rose-600/80">تخلف ثبت‌شده</div>
          </div>
        </div>

        {/* Driver Behavior Distribution */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-neutral-700">توزیع رفتار راننده‌ها</div>
          <div className="flex h-3 rounded-full overflow-hidden bg-neutral-100 border border-black/5">
            {(Object.keys(DRIVER_BEHAVIOR_META) as DriverBehavior[]).map((bk) => {
              const cnt = metrics.behaviorCounts[bk] ?? 0;
              if (!cnt) return null;
              return (
                <div
                  key={bk}
                  style={{ width: `${(cnt / totalVeh) * 100}%`, backgroundColor: DRIVER_BEHAVIOR_META[bk].color }}
                  title={`${DRIVER_BEHAVIOR_META[bk].label}: ${cnt}`}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-neutral-600 tabular-nums">
            {(Object.keys(DRIVER_BEHAVIOR_META) as DriverBehavior[]).map((bk) => (
              <span key={bk} className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: DRIVER_BEHAVIOR_META[bk].color }} />
                {DRIVER_BEHAVIOR_META[bk].label}: {metrics.behaviorCounts[bk] ?? 0}
              </span>
            ))}
          </div>
        </div>

        {/* Fleet Vehicle Mix */}
        <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-2.5 text-[10.5px] tabular-nums">
          <div className="font-bold text-neutral-700 mb-1">ترکیب ناوگان فعال</div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-1 text-neutral-600">
            <span>سواری: <strong>{metrics.vehicleTypeCounts.sedan + metrics.vehicleTypeCounts.hatchback}</strong></span>
            <span>تاکسی: <strong>{metrics.vehicleTypeCounts.taxi}</strong></span>
            <span>موتور: <strong>{metrics.vehicleTypeCounts.motorcycle}</strong></span>
            <span>SUV/ون: <strong>{metrics.vehicleTypeCounts.suv + metrics.vehicleTypeCounts.van}</strong></span>
            <span>اتوبوس: <strong>{metrics.vehicleTypeCounts.bus}</strong></span>
            <span>کامیون: <strong>{metrics.vehicleTypeCounts.truck}</strong></span>
          </div>
        </div>

        {/* Driver Behavior & Road Events (Phase 1 & 2 Telemetry) */}
        <div className="rounded-xl bg-sky-50/55 border border-sky-200/70 p-2.5 text-[10px] tabular-nums space-y-1.5">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="font-bold text-sky-950 text-[10.5px]">رفتار واقعی راننده‌ها و رویدادهای جاده‌ای</div>
            {net && onUpdateNetwork && (
              <div className="flex items-center gap-0.5 text-[8.5px] font-bold">
                {(['disciplined', 'shiraz_normal', 'chaotic'] as DriverQuirkPreset[]).map((p) => {
                  const active = (net.driverQuirkPreset ?? 'shiraz_normal') === p;
                  return (
                    <button
                      key={p}
                      onClick={() => onUpdateNetwork((d) => { d.driverQuirkPreset = p; }, false)}
                      className={`px-1.5 py-0.5 rounded-md border transition ${
                        active
                          ? 'bg-sky-700 text-white border-sky-800'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {p === 'disciplined' ? 'منظم' : p === 'shiraz_normal' ? 'شیراز عادی' : 'تنش بالا'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {net && (
            <div className="text-[8.5px] text-sky-900/80">
              پروفایل فعال: <strong>{DRIVER_QUIRK_PRESETS[net.driverQuirkPreset ?? 'shiraz_normal'].label}</strong>
            </div>
          )}
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-slate-700">
            <span>عبور از زرد: <strong className="text-amber-700">{metrics.yellowRunsCount ?? 0}</strong></span>
            <span>سبقت از خط ممتد: <strong className="text-orange-700">{metrics.medianCrossCount ?? 0}</strong></span>
            <span>دوربرگردان لاین ۲: <strong className="text-rose-700">{metrics.secondLaneUTurnsCount ?? 0}</strong></span>
            <span>دوربرگردان لاین ۳+: <strong className="text-rose-800">{metrics.allLaneUTurnCount ?? 0}</strong></span>
            <span>راه ندادن در بریدگی: <strong className="text-red-700">{metrics.uturnNoYieldCount ?? 0}</strong></span>
            <span>تغییر لاین وسط دور: <strong className="text-purple-700">{metrics.midUTurnSwitchCount ?? 0}</strong></span>
            <span>سبقت کوتاه‌بینانه: <strong className="text-indigo-700">{metrics.shortHorizonOvertakesCount ?? 0}</strong></span>
            <span>معطل دوربرگردان: <strong className="text-violet-700">{metrics.uturnYieldBlocksCount ?? 0}</strong></span>
            <span>مکث شروع حرکت: <strong className="text-sky-800">{(metrics.avgStartupDelaySec ?? 0).toFixed(2)}s</strong></span>
            <span>پارک دوبل فعال: <strong className="text-red-700">{metrics.doubleParkedActive ?? 0}</strong></span>
            <span>صف کاربری‌ها: <strong className="text-indigo-700">{metrics.generatorQueuedTotal ?? 0}</strong></span>
            <span>پس‌زدگی فعال: <strong className={(metrics.spillbackQueuesActive ?? 0) > 0 ? 'text-red-700' : 'text-emerald-700'}>{metrics.spillbackQueuesActive ?? 0}</strong></span>
            <span>قفل تقاطع (Box): <strong className="text-orange-700">{metrics.blockingBoxCount ?? 0}</strong></span>
            <span>توقف عابر پیاده: <strong className="text-teal-700">{metrics.pedestrianYieldsCount ?? 0}</strong></span>
            <span>تخلف دوربین سرعت: <strong className="text-rose-700">{metrics.speedCameraViolationsCount ?? 0}</strong></span>
            <span>ترمز ناگهانی دوربین: <strong className="text-amber-700">{metrics.kangarooBrakesCount ?? 0}</strong></span>
            <span>عبور از سرعت‌گیر: <strong className="text-slate-800">{metrics.speedBumpSlowdownsCount ?? 0}</strong></span>
            <span>تعداد سبقت‌ها: <strong className="text-indigo-700">{metrics.overtakesCount ?? 0}</strong></span>
            <span>سرویس خطی اعزام‌شده: <strong className="text-sky-700">{metrics.transitDispatchedCount ?? 0}</strong></span>
            <span className="col-span-2">کاهش سرعت حفاری/انسداد: <strong className="text-amber-800">{metrics.workZoneSlowdownsCount ?? 0}</strong></span>
          </div>
        </div>

        {/* Before / After Snapshot */}
        <div className="rounded-xl border border-neutral-200 p-2.5 space-y-2 bg-[#fafaf7]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-neutral-700 text-[11px]">مقایسه قبل / بعد از اصلاح</span>
            {baseline && (
              <button onClick={onClearBaseline} className="text-[10px] text-neutral-500 hover:text-red-600">
                حذف مرجع
              </button>
            )}
          </div>
          {baseline && (
            <div className="text-[10.5px] text-neutral-600 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
              <span>مرجع: <strong>LOS {baseline.overallLos}</strong></span>
              <span>سرعت: <strong>{baseline.avgSpeedKmh}</strong></span>
              <span>تأخیر: <strong>{baseline.avgDelaySec}s</strong></span>
            </div>
          )}
          <button
            onClick={onCaptureBaseline}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#1a1e21] text-white font-semibold hover:bg-neutral-800 transition text-[11px]"
          >
            <Camera className="w-3.5 h-3.5" />
            {baseline ? 'به‌روزرسانی وضعیت مرجع' : 'ثبت وضعیت مرجع (قبل)'}
          </button>
        </div>

        {/* Phase E + G + H: Weather, Night Visibility, Riverbank/Underpass Closure & Rain Accidents */}
        {net && onUpdateNetwork && (() => {
          const activeIncs = net.incidents ?? [];
          const closedRb = metrics.closedRiverbankCount ?? 0;
          const closedUp = metrics.closedUnderpassesCount ?? 0;
          return (
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] font-extrabold text-sky-950">
                <span>آب‌وهوا، دید شب، کنارگذر و تصادفات</span>
                <span className="text-[9px] font-bold text-sky-700">
                  {closedRb + closedUp > 0 ? `${closedRb} کنارگذر / ${closedUp} زیرگذر` : ''}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 text-[9.5px] font-bold">
                {(
                  [
                    ['clear', 'آفتابی'],
                    ['rain', 'بارانی'],
                    ['flood_curb', 'سیلاب / آب‌گرفتگی'],
                  ] as const
                ).map(([mode, label]) => {
                  const active = (net.weather ?? 'clear') === mode;
                  return (
                    <button
                      key={mode}
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          applyWeatherEmergency(d, mode);
                        })
                      }
                      className={`py-1 rounded-lg border transition ${
                        active
                          ? mode === 'flood_curb'
                            ? 'bg-sky-700 text-white border-sky-800'
                            : mode === 'rain'
                            ? 'bg-blue-600 text-white border-blue-700'
                            : 'bg-amber-500 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-sky-200 hover:bg-sky-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-3 gap-1 text-[9.5px] font-bold">
                {(
                  [
                    ['day', 'روز'],
                    ['dusk', 'غروب'],
                    ['night', 'شب (کاهش دید)'],
                  ] as const
                ).map(([tod, label]) => {
                  const active = (net.timeOfDay ?? 'day') === tod;
                  return (
                    <button
                      key={tod}
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          d.timeOfDay = tod;
                        }, false)
                      }
                      className={`py-0.5 rounded-md border transition ${
                        active ? 'bg-slate-800 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-[9.5px] font-semibold text-sky-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={net.rainAutoCloseRiverbank ?? true}
                  onChange={(e) =>
                    onUpdateNetwork((d) => {
                      applyWeatherEmergency(d, d.weather ?? 'clear', e.target.checked, d.rainAutoCloseUnderpasses);
                    })
                  }
                  className="accent-sky-700"
                />
                بستن خودکار کنارگذرهای رودخانه + تغییر ترکیب ناوگان و زمان چراغ
              </label>
              <label className="flex items-center gap-1.5 text-[9.5px] font-semibold text-sky-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={net.rainAutoCloseUnderpasses ?? true}
                  onChange={(e) =>
                    onUpdateNetwork((d) => {
                      applyWeatherEmergency(d, d.weather ?? 'clear', d.rainAutoCloseRiverbank, e.target.checked);
                    })
                  }
                  className="accent-sky-700"
                />
                بستن خودکار زیرگذرها (تراز -۱) در سیلاب شدید
              </label>
              <div className="flex items-center justify-between gap-1.5 text-[9.5px]">
                <span className="text-slate-700">
                  تصادف فعال: <strong className="text-rose-700">{activeIncs.length}</strong> · بارانی: <strong className="text-amber-700">{metrics.weatherIncidentsCount ?? 0}</strong> · تخلف خط ویژه: <strong className="text-purple-700">{metrics.busLaneViolationsCount ?? 0}</strong> ({metrics.busLaneDodgesCount ?? 0} ورود/خروج)
                </span>
                <button
                  onClick={() =>
                    onUpdateNetwork((d) => {
                      createRoadIncident(d, { cause: (d.weather ?? 'clear') === 'clear' ? 'manual' : 'rain' });
                    })
                  }
                  className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold"
                >
                  + تصادف
                </button>
              </div>
              {activeIncs.length > 0 && (
                <div className="space-y-1 max-h-20 overflow-y-auto studio-scroll">
                  {activeIncs.map((inc) => {
                    const e = net.edges[inc.edgeId];
                    const nA = e ? net.nodes[e.fromNodeId] : undefined;
                    return (
                      <div key={inc.id} className="flex items-center justify-between rounded bg-white border border-rose-200 px-1.5 py-0.5 text-[9px]">
                        <button
                          onClick={() => nA && onFocusPoint(nA.x, nA.y)}
                          className="truncate font-bold text-rose-900 hover:underline"
                        >
                          {e?.name ?? inc.edgeId} · {inc.severity === 'major' ? 'سنگین' : 'جزئی'} ({Math.max(1, Math.ceil(inc.remainingSec))}s)
                        </button>
                        <button
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              if (d.incidents) d.incidents = d.incidents.filter((x) => x.id !== inc.id);
                            })
                          }
                          className="text-slate-500 hover:text-red-700 font-bold"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {(net.weather ?? 'clear') === 'flood_curb' && (
                <div className="text-[9px] text-sky-800">
                  کاهش موتور (-۷۵٪) و انتقال به تاکسی/سواری، افزایش سبز محورهای موازی (+۲۵٪) و کاهش سرعت پاک‌سازی تصادف در ترافیک قفل فعال است.
                </div>
              )}
            </div>
          );
        })()}

        {/* Phase D: Reversible Metro Construction / Detour Scenarios */}
        {net && onUpdateNetwork && (() => {
          const scenarios = Object.values(net.scenarios ?? {});
          const activeId = net.activeScenarioId;
          const focusScnId = draftScnId && net.scenarios?.[draftScnId] ? draftScnId : activeId ?? scenarios[0]?.id ?? null;
          const focusScn = focusScnId ? net.scenarios?.[focusScnId] : undefined;
          const deadEnds = activeId ? detectDeadEnds(net) : [];

          return (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-extrabold text-amber-950">
                <span>سناریوی انسداد / یک‌طرفه‌سازی (قطار شهری)</span>
                {activeId && (
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        revertScenarioFromNetwork(d, activeId);
                      })
                    }
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white border border-amber-300 text-[9.5px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    بازگشت به عادی
                  </button>
                )}
              </div>

              <div className="flex gap-1">
                <input
                  type="text"
                  value={newScnName}
                  onChange={(e) => setNewScnName(e.target.value)}
                  placeholder="نام سناریو (مثلاً فاز ۱ مترو)"
                  className="flex-1 min-w-0 rounded-lg border border-amber-300 bg-white px-2 py-1 text-[10.5px] outline-none"
                />
                <button
                  onClick={() => {
                    const nm = newScnName.trim() || `سناریو ${scenarios.length + 1}`;
                    const id = `scn_${Date.now().toString(36)}`;
                    onUpdateNetwork((d) => {
                      if (!d.scenarios) d.scenarios = {};
                      d.scenarios[id] = { id, name: nm, ops: [], applied: false, createdAt: Date.now() };
                    });
                    setDraftScnId(id);
                    setNewScnName('');
                  }}
                  className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" />
                  جدید
                </button>
              </div>

              {scenarios.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {scenarios.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setDraftScnId(s.id)}
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                        s.id === focusScnId
                          ? 'bg-amber-700 text-white border-amber-800'
                          : s.applied
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {s.name} ({s.ops.length}){s.applied ? ' ✓' : ''}
                    </button>
                  ))}
                </div>
              )}

              {focusScn && (
                <div className="space-y-1.5 rounded-lg bg-white border border-amber-200 p-2 text-[10px]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">{focusScn.name}</span>
                    <button
                      onClick={() => {
                        onUpdateNetwork((d) => {
                          if (focusScn.applied) revertScenarioFromNetwork(d, focusScn.id);
                          if (d.scenarios) delete d.scenarios[focusScn.id];
                        });
                        setDraftScnId(null);
                      }}
                      className="text-red-600 hover:text-red-800"
                      title="حذف سناریو"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  {selectedEdgeId && net.edges[selectedEdgeId] ? (
                    <div className="grid grid-cols-3 gap-1 text-[9.5px] font-bold">
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const s = d.scenarios?.[focusScn.id];
                            if (s) upsertScenarioOp(s, { edgeId: selectedEdgeId, op: 'close', addDetourSign: true });
                          })
                        }
                        className="py-1 rounded bg-red-50 hover:bg-red-100 text-red-800 border border-red-200"
                      >
                        مسدود کامل
                      </button>
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const s = d.scenarios?.[focusScn.id];
                            if (s) upsertScenarioOp(s, { edgeId: selectedEdgeId, op: 'oneway_fwd', addDetourSign: true });
                          })
                        }
                        className="py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200"
                      >
                        یک‌طرفه →
                      </button>
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const s = d.scenarios?.[focusScn.id];
                            if (s) upsertScenarioOp(s, { edgeId: selectedEdgeId, op: 'oneway_bwd', addDetourSign: true });
                          })
                        }
                        className="py-1 rounded bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200"
                      >
                        یک‌طرفه ←
                      </button>
                    </div>
                  ) : (
                    <div className="text-[9.5px] text-slate-500">
                      برای افزودن معبر به این سناریو، روی آن در نقشه کلیک کنید.
                    </div>
                  )}

                  {focusScn.ops.length > 0 && (
                    <div className="space-y-0.5 max-h-24 overflow-y-auto studio-scroll">
                      {focusScn.ops.map((op) => (
                        <div key={op.edgeId} className="flex items-center justify-between text-[9.5px] px-1.5 py-0.5 rounded bg-slate-50">
                          <span className="truncate font-semibold text-slate-700">
                            {net.edges[op.edgeId]?.name ?? op.edgeId} ·{' '}
                            {op.op === 'close' ? 'مسدود' : op.op === 'oneway_fwd' ? 'یک‌طرفه →' : 'یک‌طرفه ←'}
                          </span>
                          <button
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const s = d.scenarios?.[focusScn.id];
                                if (s) s.ops = s.ops.filter((x) => x.edgeId !== op.edgeId);
                              })
                            }
                            className="text-red-500"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-1.5 pt-0.5">
                    <button
                      disabled={focusScn.ops.length === 0}
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          if (focusScn.applied) revertScenarioFromNetwork(d, focusScn.id);
                          else applyScenarioToNetwork(d, focusScn.id);
                        })
                      }
                      className={`flex-1 py-1.5 rounded-lg font-bold text-[10px] text-white disabled:opacity-40 ${
                        focusScn.applied ? 'bg-slate-700 hover:bg-slate-800' : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {focusScn.applied ? 'بازگرداندن تغییرات' : `اعمال دسته‌ای (${focusScn.ops.length} معبر)`}
                    </button>
                  </div>
                </div>
              )}

              {deadEnds.length > 0 && (
                <div className="rounded-lg bg-red-50 border border-red-300 p-2 space-y-1 text-[9.5px] text-red-900">
                  <div className="font-extrabold">⚠ هشدار {deadEnds.length} گره بن‌بست / قطع جریان!</div>
                  <div className="flex flex-wrap gap-1">
                    {deadEnds.map((de) => (
                      <button
                        key={de.nodeId}
                        onClick={() => onFocusPoint(de.x, de.y, de.nodeId)}
                        className="px-1.5 py-0.5 rounded bg-white border border-red-300 font-bold hover:bg-red-100"
                      >
                        {de.kind === 'no_exit' ? 'بن‌بست خروجی' : 'بدون ورودی'} ({de.nodeId})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* LOS Distribution Bar */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-neutral-700">توزیع سطح سرویس معابر</div>
          <div className="flex h-3 rounded-full overflow-hidden bg-neutral-100 border border-black/5">
            {losGrades.map((g) => {
              const count = metrics.losDistribution[g] ?? 0;
              if (count === 0) return null;
              return (
                <div
                  key={g}
                  style={{ width: `${(count / totalEdges) * 100}%`, backgroundColor: LOS_STYLE[g].hex }}
                  title={`LOS ${g}: ${count} معبر`}
                />
              );
            })}
          </div>
          <div className="flex justify-between text-[10px] text-neutral-500 tabular-nums">
            {losGrades.map((g) => (
              <span key={g} className="flex items-center gap-0.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: LOS_STYLE[g].hex }} />
                {g}:{metrics.losDistribution[g] ?? 0}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[10.5px] tabular-nums">
          <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/60 px-2.5 py-2 flex items-center gap-2">
            <Leaf className="w-4 h-4 text-emerald-700 shrink-0" />
            <div>
              <div className="text-emerald-800 font-bold">{metrics.co2KgPerHour} kg/h</div>
              <div className="text-[9.5px] text-emerald-700/80">تولید CO₂</div>
            </div>
          </div>
          <div className="rounded-xl bg-amber-50/60 border border-amber-200/60 px-2.5 py-2 flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-700 shrink-0" />
            <div>
              <div className="text-amber-900 font-bold">{formatMoney(metrics.totalBudget)}</div>
              <div className="text-[9.5px] text-amber-800/80">هزینه پروژه‌ها</div>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-neutral-700">گلوگاه‌های ترافیکی</div>
          {metrics.topBottlenecks.length === 0 ? (
            <div className="text-[11px] text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2 border border-emerald-100">
              در حال حاضر گره بحرانی در شبکه وجود ندارد!
            </div>
          ) : (
            <div className="space-y-1">
              {metrics.topBottlenecks.map((bn) => {
                const st = LOS_STYLE[bn.los];
                return (
                  <button
                    key={bn.id}
                    onClick={() => onFocusPoint(bn.x, bn.y, bn.kind === 'node' ? bn.id : undefined)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-neutral-50 hover:bg-neutral-100 border border-neutral-100 transition text-right"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      <span className="font-semibold truncate text-neutral-800">{bn.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[10.5px]">
                      <span className="text-neutral-500">صف {bn.queue}</span>
                      <span className={`px-1.5 py-0.5 rounded font-bold border ${st.bg} ${st.text} ${st.border}`}>
                        {bn.los}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
