import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BusFront, FileUp, Globe, MapPin, Plus, Radio, Repeat, Sparkles, Trash2 } from 'lucide-react';
import {
  TRANSIT_MODE_META,
  type Point2D,
  type ShirazNetwork,
  type TransitMode,
  type UtilityKind,
} from '../sim/types';
import {
  addDockStation,
  addStopToTransitRoute,
  analyzeTransitNetwork,
  applyBayDefaultsToAllStops,
  applySuggestedReroute,
  assignDistinctTransitColors,
  buildDemoTransitIntoNetwork,
  createOrUpdateCustomTransitRoute,
  detachStopFromBusBay,
  ensureBusBayForStop,
  extractLineNumber,
  findDuplicateLine,
  getDistinctRouteColor,
  getOrderedRouteStops,
  getTransitBayDefaults,
  removeStopFromTransitRoute,
  renameTransitStop,
  reverseRouteToInbound,
  revertSuggestedReroute,
  suggestNextLineColor,
  TRANSIT_DISTINCT_PALETTE,
  updateStopBusBayOverride,
  type TransitAnalysisResult,
} from '../sim/transit';
import {
  applyNoStoppingEnforcement,
  detectCurbTransitConflicts,
  evaluatePassengerNetwork,
  optimizeMultiModalNetwork,
  revertAllOptimizedReroutes,
  scoreSuggestedReroute,
  type BatchOptimizationResult,
  type CurbTransitConflict,
  type PassengerNetworkEvaluation,
  type RerouteImpactScore,
} from '../sim/transitOptimizer';
import { loadShirazRealTransitCatalog } from '../sim/shirazTransitCatalog';
import { buildTransitOptReportHtml, exportTransitOptCsv } from '../sim/boqEstimator';
import { importGisIntoNetwork, type GisImportTarget } from '../sim/gisImport';
import {
  computeHourlyProfileTraffic,
  parseLiveTrafficCsvOrJson,
} from '../sim/liveTraffic';

interface MobilityToolsPanelProps {
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onRequestTransitPick?: (kind: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto' | null) => void;
  transitPickKind?: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto' | null;
  pickedTransitPoint?: {
    seq: number;
    kind: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto';
    x: number;
    y: number;
    nodeId?: string;
  } | null;
}

export const MobilityToolsPanel: React.FC<MobilityToolsPanelProps> = ({
  net,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onRequestTransitPick,
  transitPickKind = null,
  pickedTransitPoint = null,
}) => {
  const [analysis, setAnalysis] = useState<TransitAnalysisResult | null>(null);
  const [passEval, setPassEval] = useState<PassengerNetworkEvaluation | null>(null);
  const [scores, setScores] = useState<Record<string, RerouteImpactScore>>({});
  const [batchRes, setBatchRes] = useState<BatchOptimizationResult | null>(null);
  const [curbConflicts, setCurbConflicts] = useState<CurbTransitConflict[]>([]);
  const [gisTarget, setGisTarget] = useState<GisImportTarget>('gis_overlays');
  const [gisMode, setGisMode] = useState<TransitMode>('bus');
  const [gisUtilKind, setGisUtilKind] = useState<UtilityKind>('water');
  const [gisMsg, setGisMsg] = useState<string>('');
  const [trafficUrl, setTrafficUrl] = useState(net.liveTraffic?.endpointUrl ?? '');
  const [trafficMsg, setTrafficMsg] = useState<string>('');
  const [fetchingUrl, setFetchingUrl] = useState(false);

  // Phase AC-2: Interactive real-road line & station/dock designer state
  const [newMode, setNewMode] = useState<TransitMode>('bus');
  const [newLineNum, setNewLineNum] = useState('80');
  const [newLineName, setNewLineName] = useState('خط ۸۰');
  const [newHeadway, setNewHeadway] = useState(8);
  const [newDwell, setNewDwell] = useState(8);
  const [newColor, setNewColor] = useState(TRANSIT_DISTINCT_PALETTE[1]);
  const [draftWaypoints, setDraftWaypoints] = useState<Point2D[]>([]);
  const [stopTargetRouteId, setStopTargetRouteId] = useState<string | null>(null);
  const [routeModeFilter, setRouteModeFilter] = useState<'all' | TransitMode>('all');
  const [editingBayStopId, setEditingBayStopId] = useState<string | null>(null);
  const [showBaySettings, setShowBaySettings] = useState(false);
  const lastPickSeqRef = useRef(0);

  useEffect(() => {
    if (!pickedTransitPoint || pickedTransitPoint.seq === lastPickSeqRef.current) return;
    lastPickSeqRef.current = pickedTransitPoint.seq;
    if (pickedTransitPoint.kind === 'waypoint') {
      setDraftWaypoints((prev) => [...prev, { x: pickedTransitPoint.x, y: pickedTransitPoint.y }]);
    } else if (pickedTransitPoint.kind === 'stop' && stopTargetRouteId) {
      onUpdateNetwork((d) => {
        const st = addStopToTransitRoute(d, stopTargetRouteId, pickedTransitPoint.x, pickedTransitPoint.y, '', 'stop');
        if (st) onToast?.(`ایستگاه «${st.name}» روی مسیر اسنپ و ثبت شد`);
      });
      setStopTargetRouteId(null);
    } else if (pickedTransitPoint.kind === 'dock_ebike' || pickedTransitPoint.kind === 'dock_emoto') {
      const m = pickedTransitPoint.kind === 'dock_ebike' ? 'ebike' : 'emoto';
      onUpdateNetwork((d) => {
        const st = addDockStation(
          d,
          m,
          pickedTransitPoint.x,
          pickedTransitPoint.y,
          m === 'ebike' ? 'ایستگاه دوچرخه برقی' : 'ایستگاه موتور برقی',
          10,
          7
        );
        onToast?.(`⚡ ${st.name} (۷/۱۰) روی نقشه ثبت شد`);
      });
    }
  }, [pickedTransitPoint]);

  const gisInputRef = useRef<HTMLInputElement>(null);
  const probeInputRef = useRef<HTMLInputElement>(null);

  const modeCounts = useMemo(() => {
    const routes = Object.values(net.transitRoutes ?? {});
    const stops = Object.values(net.transitStops ?? {});
    const modes: TransitMode[] = ['metro', 'brt', 'bus', 'midibus', 'van', 'shared_taxi', 'ebike', 'emoto'];
    return modes.map((m) => ({
      mode: m,
      routes: routes.filter((r) => r.mode === m).length,
      stops: stops.filter((s) => s.mode === m).length,
    }));
  }, [net.transitRoutes, net.transitStops]);

  const recomputeTransitStats = (targetNet: ShirazNetwork) => {
    const res = analyzeTransitNetwork(targetNet);
    const ev = evaluatePassengerNetwork(targetNet);
    setAnalysis(res);
    setPassEval(ev);
    const scMap: Record<string, RerouteImpactScore> = {};
    res.overlaps.slice(0, 5).forEach((ov) => {
      scMap[`${ov.routeAId}_${ov.routeBId}`] = scoreSuggestedReroute(targetNet, ov);
    });
    setScores(scMap);
    return { res, ev };
  };

  const handleRunAnalysis = () => {
    const { res, ev } = recomputeTransitStats(net);
    onToast?.(`تحلیل ۶ مد: پوشش ${res.coveragePctAll}٪ | زمان سفر ${ev.avgTravelTimeMin} دقیقه | هزینه ${ev.avgPassengerCostToman.toLocaleString("fa-IR")} تومان`);
  };

  const handleGisFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      let summary = '';
      onUpdateNetwork((d) => {
        const res = importGisIntoNetwork(d, f.name, text, {
          target: gisTarget,
          transitMode: gisMode,
          utilityKind: gisUtilKind,
        });
        summary = `${res.featuresAdded} عارضه (${res.format.toUpperCase()}) وارد شد.${res.warnings.length ? ` ⚠ ${res.warnings[0]}` : ''}`;
      });
      setGisMsg(summary);
      onToast?.(summary);
    } catch (err) {
      setGisMsg(`خطا در خواندن فایل: ${err instanceof Error ? err.message : 'نامعتبر'}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleProbeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      let matched = 0;
      onUpdateNetwork((d) => {
        const res = parseLiveTrafficCsvOrJson(d, text, 'csv');
        matched = res.matchedCount;
        d.liveTraffic = {
          enabled: true,
          source: 'csv',
          hourOfDay: d.liveTraffic?.hourOfDay ?? 18,
          isHoliday: d.liveTraffic?.isHoliday,
          lastUpdated: Date.now(),
          observations: res.observations,
        };
      });
      const msg = `${matched} معبر با داده سنسور/GPS رایگان رنگ‌آمیزی شد.`;
      setTrafficMsg(msg);
      onToast?.(msg);
    } catch (err) {
      setTrafficMsg(`خطای فایل ترافیک: ${err instanceof Error ? err.message : 'نامعتبر'}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyHourly = (hour: number, holiday: boolean) => {
    onUpdateNetwork((d) => {
      const obs = computeHourlyProfileTraffic(d, hour, holiday);
      d.liveTraffic = {
        enabled: true,
        source: 'profile',
        hourOfDay: hour,
        isHoliday: holiday,
        lastUpdated: Date.now(),
        observations: obs,
      };
    }, false);
    setTrafficMsg(`الگوی ساعتی تخمینی ساعت ${String(Math.round(hour)).padStart(2, '0')}:00 اعمال شد.`);
  };

  const handleFetchUrl = async () => {
    if (!trafficUrl.trim()) return;
    setFetchingUrl(true);
    try {
      const resp = await fetch(trafficUrl.trim());
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      let matched = 0;
      onUpdateNetwork((d) => {
        const res = parseLiveTrafficCsvOrJson(d, text, 'url');
        matched = res.matchedCount;
        d.liveTraffic = {
          enabled: true,
          source: 'url',
          endpointUrl: trafficUrl.trim(),
          hourOfDay: d.liveTraffic?.hourOfDay ?? 18,
          lastUpdated: Date.now(),
          observations: res.observations,
        };
      });
      setTrafficMsg(`داده زنده از آدرس باز بارگذاری شد (${matched} معبر).`);
    } catch (err) {
      setTrafficMsg(`دریافت از URL ناموفق بود (ممکن است CORS مسدود باشد): ${err instanceof Error ? err.message : ''}`);
    } finally {
      setFetchingUrl(false);
    }
  };

  const lt = net.liveTraffic;

  return (
    <div className="space-y-2.5 pt-1">
      {/* 1. Multi-Modal Public Transit Overlap & Coverage */}
      <details className="rounded-xl border border-rose-200 bg-rose-50/35 p-2.5" open>
        <summary className="cursor-pointer flex items-center gap-1.5 text-[11px] font-extrabold text-rose-950 select-none">
          <BusFront className="w-3.5 h-3.5 text-rose-600" />
          حمل‌ونقل عمومی واقعی (۶ خط‌ثابت + دوچرخه/موتور برقی)
        </summary>
        <div className="mt-2 space-y-2 text-[10px]">
          <div className="grid grid-cols-4 gap-1">
            {modeCounts.map((mc) => (
              <div
                key={mc.mode}
                className="rounded-lg bg-white border border-rose-100 px-1 py-1 flex items-center justify-between"
                title={TRANSIT_MODE_META[mc.mode].label}
              >
                <span className="inline-flex items-center gap-0.5 font-bold text-slate-800 text-[9px]">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: TRANSIT_MODE_META[mc.mode].color }} />
                  {TRANSIT_MODE_META[mc.mode].short}
                </span>
                <span className="text-[8.2px] text-slate-500 font-mono">
                  {TRANSIT_MODE_META[mc.mode].family === 'station_dock' ? mc.stops : `${mc.routes}/${mc.stops}`}
                </span>
              </div>
            ))}
          </div>

          {/* Phase AC-2: Real-Road Transit Line Designer & Electric Dock Builder */}
          <div className="rounded-xl bg-white border border-emerald-200 p-2 space-y-1.5">
            <div className="font-extrabold text-[9.6px] text-emerald-950 flex items-center justify-between">
              <span>طراح مسیر واقعی خط (اسنپ به خیابان + Dijkstra)</span>
              <span className="text-[8px] font-bold text-emerald-700">{draftWaypoints.length} نقطه</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <select
                value={newMode}
                onChange={(e) => {
                  const m = e.target.value as TransitMode;
                  setNewMode(m);
                  setNewColor(suggestNextLineColor(net));
                }}
                className="rounded-lg border border-slate-200 px-1 py-1 text-[8.8px] font-bold bg-slate-50"
              >
                <option value="bus">اتوبوس شهری</option>
                <option value="brt">BRT تندرو</option>
                <option value="metro">مترو</option>
                <option value="midibus">میدل‌باس</option>
                <option value="van">ون خطی</option>
                <option value="shared_taxi">تاکسی خطی</option>
              </select>
              <input
                value={newLineNum}
                onChange={(e) => setNewLineNum(e.target.value)}
                placeholder="شماره خط (80)"
                className="rounded-lg border border-slate-200 px-1.5 py-1 text-[8.8px] font-bold"
              />
              <input
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                title="رنگ اختصاصی خط"
                className="w-full h-7 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
              />
            </div>
            <div className="grid grid-cols-3 gap-1">
              <input
                value={newLineName}
                onChange={(e) => setNewLineName(e.target.value)}
                placeholder="نام مسیر (مثلاً خط ۸۰)"
                className="col-span-1 rounded-lg border border-slate-200 px-1.5 py-1 text-[8.6px]"
              />
              <input
                type="number"
                min={1}
                max={60}
                value={newHeadway}
                onChange={(e) => setNewHeadway(Number(e.target.value) || 8)}
                title="سرفاصله حرکت (دقیقه)"
                placeholder="سرفاصله"
                className="rounded-lg border border-slate-200 px-1.5 py-1 text-[8.6px]"
              />
              <input
                type="number"
                min={2}
                max={45}
                value={newDwell}
                onChange={(e) => setNewDwell(Number(e.target.value) || 8)}
                title="زمان توقف در ایستگاه (ثانیه)"
                placeholder="توقف ثانیه"
                className="rounded-lg border border-slate-200 px-1.5 py-1 text-[8.6px]"
              />
            </div>
            <div className="flex gap-1">
              <button
                onClick={() => onRequestTransitPick?.(transitPickKind === 'waypoint' ? null : 'waypoint')}
                className={`flex-1 py-1 rounded-lg border font-bold text-[8.6px] ${
                  transitPickKind === 'waypoint'
                    ? 'bg-emerald-600 text-white border-emerald-700 animate-pulse'
                    : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                }`}
              >
                {transitPickKind === 'waypoint' ? 'در حال انتخاب...' : 'چیدن مسیر روی نقشه'}
              </button>
              <button
                disabled={draftWaypoints.length < 2}
                onClick={() => {
                  const dup = findDuplicateLine(net, newMode, newLineNum);
                  if (dup) {
                    onUpdateNetwork((d) => { d.focusedTransitRouteId = dup.id; }, false);
                    onToast?.(`خط «${extractLineNumber(dup)}» در این نوع ناوگان قبلاً وجود دارد — شماره خط متفاوت وارد کنید یا همان خط را پایین ویرایش کنید`);
                    return;
                  }
                  let builtLabel = '';
                  onUpdateNetwork((d) => {
                    const res = createOrUpdateCustomTransitRoute(d, {
                      mode: newMode,
                      lineNumber: newLineNum,
                      name: newLineName,
                      color: newColor,
                      headwayMin: newHeadway,
                      dwellSec: newDwell,
                      waypoints: draftWaypoints,
                    });
                    if (res) {
                      d.focusedTransitRouteId = res.route.id;
                      builtLabel = `${res.route.lineNumber} (${res.stopsCreated} ایستگاه/پایانه · ${res.route.edgeIds?.length ?? 0} یال)`;
                      setNewColor(suggestNextLineColor(d));
                    }
                  });
                  onRequestTransitPick?.(null);
                  setDraftWaypoints([]);
                  if (builtLabel) onToast?.(`مسیر مستقل خط ${builtLabel} روی خیابان ساخته شد`);
                }}
                className="flex-1 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[8.6px] disabled:opacity-40"
              >
                ساخت مسیر واقعی
              </button>
              {draftWaypoints.length > 0 && (
                <button
                  onClick={() => setDraftWaypoints([])}
                  className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold text-[8.4px]"
                  title="پاک‌کردن نقاط موقت"
                >
                  پاک
                </button>
              )}
            </div>
            <div className="flex gap-1 pt-0.5 border-t border-slate-100">
              <button
                onClick={() => onRequestTransitPick?.(transitPickKind === 'dock_ebike' ? null : 'dock_ebike')}
                className={`flex-1 py-1 rounded-lg border font-bold text-[8.2px] ${
                  transitPickKind === 'dock_ebike'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                }`}
              >
                ⚡ ایستگاه دوچرخه برقی
              </button>
              <button
                onClick={() => onRequestTransitPick?.(transitPickKind === 'dock_emoto' ? null : 'dock_emoto')}
                className={`flex-1 py-1 rounded-lg border font-bold text-[8.2px] ${
                  transitPickKind === 'dock_emoto'
                    ? 'bg-teal-700 text-white border-teal-800'
                    : 'bg-teal-50 text-teal-900 border-teal-200'
                }`}
              >
                ⚡ ایستگاه موتور برقی
              </button>
            </div>
          </div>

          {/* Phase AF: Optional, Deduplicated Bus-Bay Defaults + One-Click Backfill */}
          {(() => {
            const busDef = getTransitBayDefaults(net, 'bus');
            const autoBay = net.autoCreateBusBays ?? true;
            return (
              <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-2 space-y-1.5 text-[8.4px]">
                <div className="flex items-center justify-between gap-1">
                  <label className="inline-flex items-center gap-1 font-extrabold text-rose-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoBay}
                      onChange={(e) => {
                        const chk = e.target.checked;
                        onUpdateNetwork((d) => { d.autoCreateBusBays = chk; }, false);
                      }}
                      className="accent-rose-600"
                    />
                    عقب‌نشینی و رنگ‌آمیزی خودکار خلیج اتوبوس (ضدتکرار)
                  </label>
                  <button
                    onClick={() => setShowBaySettings((s) => !s)}
                    className="px-1.5 py-0.5 rounded bg-white border border-rose-300 text-rose-800 font-bold text-[7.8px]"
                  >
                    {showBaySettings ? 'بستن اندازه' : 'تنظیم اندازه'}
                  </button>
                </div>
                {showBaySettings && (
                  <div className="grid grid-cols-4 gap-1 text-[7.8px] pt-0.5">
                    <label className="space-y-0.5">
                      <span className="text-slate-600 font-bold">عرض (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        min={1.5}
                        max={4.5}
                        value={busDef.extraWidth}
                        onChange={(e) => {
                          const v = Math.max(1.5, Math.min(4.5, Number(e.target.value) || 3));
                          onUpdateNetwork((d) => {
                            if (!d.transitBayDefaults) d.transitBayDefaults = {};
                            d.transitBayDefaults.bus = { ...getTransitBayDefaults(d, 'bus'), extraWidth: v };
                          }, false);
                        }}
                        className="w-full rounded border border-rose-200 bg-white px-1 py-0.5 font-bold text-center"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-600 font-bold">تک‌خط (m)</span>
                      <input
                        type="number"
                        min={12}
                        max={50}
                        value={busDef.singleLengthM}
                        onChange={(e) => {
                          const v = Math.max(12, Math.min(50, Number(e.target.value) || 26));
                          onUpdateNetwork((d) => {
                            if (!d.transitBayDefaults) d.transitBayDefaults = {};
                            d.transitBayDefaults.bus = { ...getTransitBayDefaults(d, 'bus'), singleLengthM: v };
                          }, false);
                        }}
                        className="w-full rounded border border-rose-200 bg-white px-1 py-0.5 font-bold text-center"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-600 font-bold">مشترک (m)</span>
                      <input
                        type="number"
                        min={20}
                        max={75}
                        value={busDef.sharedLengthM}
                        onChange={(e) => {
                          const v = Math.max(20, Math.min(75, Number(e.target.value) || 40));
                          onUpdateNetwork((d) => {
                            if (!d.transitBayDefaults) d.transitBayDefaults = {};
                            d.transitBayDefaults.bus = { ...getTransitBayDefaults(d, 'bus'), sharedLengthM: v };
                          }, false);
                        }}
                        className="w-full rounded border border-rose-200 bg-white px-1 py-0.5 font-bold text-center"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-600 font-bold">ادغام (m)</span>
                      <input
                        type="number"
                        min={8}
                        max={45}
                        value={busDef.mergeDistM}
                        onChange={(e) => {
                          const v = Math.max(8, Math.min(45, Number(e.target.value) || 22));
                          onUpdateNetwork((d) => {
                            if (!d.transitBayDefaults) d.transitBayDefaults = {};
                            d.transitBayDefaults.bus = { ...getTransitBayDefaults(d, 'bus'), mergeDistM: v };
                          }, false);
                        }}
                        className="w-full rounded border border-rose-200 bg-white px-1 py-0.5 font-bold text-center"
                      />
                    </label>
                  </div>
                )}
                <button
                  onClick={() => {
                    onUpdateNetwork((d) => {
                      const res = applyBayDefaultsToAllStops(d, ['bus', 'brt']);
                      onToast?.(`خلیج ایستگاه‌ها اعمال شد: ${res.created} خلیج جدید، ${res.merged} ادغام در خلیج مشترک (بدون تکرار)`);
                    });
                  }}
                  className="w-full py-1 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 font-bold text-[8px]"
                >
                  اعمال خلیج ضدتکرار روی ایستگاه‌های اتوبوس/BRT موجود
                </button>
              </div>
            );
          })()}

          <div className="flex gap-1">
            <button
              onClick={() => {
                onUpdateNetwork((d) => {
                  const res = loadShirazRealTransitCatalog(d, { clearDemo: true });
                  onToast?.(
                    `خطوط واقعی شیراز بارگذاری شد: ${res.routesAdded} خط (۲ مترو، ۱۶ اتوبوس، ۵ تاکسی) و ${res.stopsAdded} ایستگاه — کاملاً قابل ویرایش`
                  );
                });
              }}
              className="flex-1 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center justify-center gap-1 text-[9.2px]"
            >
              <BusFront className="w-3 h-3" />
              خطوط واقعی شیراز (۲۳ خط)
            </button>
            <button
              onClick={() => {
                onUpdateNetwork((d) => {
                  d.transitRenderMode =
                    d.transitRenderMode === 'corridor_thickness' ? 'per_line' : 'corridor_thickness';
                }, false);
                onToast?.(
                  net.transitRenderMode === 'corridor_thickness'
                    ? 'حالت نمایش: رنگ مجزا برای هر خط'
                    : 'حالت نمایش: ضخامت کریدور مشترک (بر اساس تعداد خطوط)'
                );
              }}
              className={`px-2 py-1.5 rounded-lg border font-bold text-[8.8px] ${
                net.transitRenderMode === 'corridor_thickness'
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-white text-slate-800 border-slate-300'
              }`}
              title="در حالت ضخامت کریدور، معابر پرتعداد ضخیم‌تر و پررنگ‌تر دیده می‌شوند تا نقشه شلوغ نشود"
            >
              {net.transitRenderMode === 'corridor_thickness' ? 'ضخامت کریدور ✓' : 'ضخامت کریدور'}
            </button>
          </div>

          <div className="flex gap-1">
            <button
              onClick={() => {
                onUpdateNetwork((d) => {
                  const res = buildDemoTransitIntoNetwork(d);
                  onToast?.(`شبکه واقعی نمونه: ${res.routesAdded} مسیر اسنپ‌شده به خیابان و ${res.stopsAdded} ایستگاه/پایانه/شارژ`);
                });
              }}
              className="flex-1 py-1.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 font-bold flex items-center justify-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              نمونه ۶ گانه (واقعی)
            </button>
            <button
              onClick={handleRunAnalysis}
              className="flex-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center justify-center gap-1"
            >
              <Activity className="w-3 h-3" />
              تحلیل همپوشانی
            </button>
          </div>

          <div className="flex gap-1">
            <button
              onClick={() => {
                onUpdateNetwork((d) => {
                  const n = assignDistinctTransitColors(d);
                  onToast?.(`رنگ مجزا و شماره خط برای ${n} مسیر اختصاص یافت`);
                });
              }}
              className="flex-1 py-1 rounded-lg bg-white border border-rose-300 text-rose-900 font-bold text-[9.2px]"
            >
              تفکیک رنگ تمام خطوط
            </button>
            <button
              onClick={() => {
                onUpdateNetwork((d) => {
                  d.highlightTransitOverlaps = !d.highlightTransitOverlaps;
                }, false);
                if (!analysis) handleRunAnalysis();
              }}
              className={`flex-1 py-1 rounded-lg border font-bold text-[9.2px] ${net.highlightTransitOverlaps ? "bg-fuchsia-700 text-white border-fuchsia-800" : "bg-white text-fuchsia-900 border-fuchsia-300"}`}
            >
              {net.highlightTransitOverlaps ? "خروج از نمایش همپوشانی" : "هایلایت همپوشانی و جایگزین"}
            </button>
          </div>
          {/* Phase L: Single-line isolation filter chips (all 6 modes) */}
          {Object.keys(net.transitRoutes ?? {}).length > 0 && (
            <div className="flex flex-wrap gap-1 items-center">
              <button
                onClick={() => {
                  const res = optimizeMultiModalNetwork(net, 5);
                  setBatchRes(res);
                  if (res.appliedChanges.length === 0) {
                    onToast?.("همه خطوط ۶ مد در وضعیت بهینه هستند یا بهبود بیشتری یافت نشد");
                    return;
                  }
                  let nextSnap: ShirazNetwork | null = null;
                  onUpdateNetwork((d) => {
                    for (const ch of res.appliedChanges) {
                      applySuggestedReroute(d, ch.routeId, ch.points);
                    }
                    nextSnap = JSON.parse(JSON.stringify(d));
                  });
                  if (nextSnap) recomputeTransitStats(nextSnap);
                  onToast?.(`بهینه‌سازی یک‌کلیکه: ${res.appliedChanges.length} خط اصلاح شد (امتیاز +${res.compositeScoreDelta})`);
                }}
                className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[9px] font-bold"
              >
                بهینه‌سازی یک‌کلیکه ۶ مد
              </button>
              {Object.values(net.transitRoutes ?? {}).some((rt) => rt.originalPoints?.length) && (
                <button
                  onClick={() => {
                    let restored = 0;
                    let nextSnap: ShirazNetwork | null = null;
                    onUpdateNetwork((d) => {
                      restored = revertAllOptimizedReroutes(d);
                      nextSnap = JSON.parse(JSON.stringify(d));
                    });
                    setBatchRes(null);
                    if (nextSnap) recomputeTransitStats(nextSnap);
                    onToast?.(`${restored} خط به مسیر اصلی بازگردانده شد`);
                  }}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[9px] font-bold"
                >
                  بازگشت همه
                </button>
              )}
            </div>
          )}
          {batchRes && batchRes.appliedChanges.length > 0 && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-1.5 space-y-1 text-[8.8px] text-emerald-950 font-semibold">
              <div>قبل → بعد ({batchRes.appliedChanges.length} تغییر): همپوشانی {batchRes.before.overlapCount}→{batchRes.after.overlapCount} | پوشش {batchRes.before.coveragePct}٪→{batchRes.after.coveragePct}٪ | زمان {batchRes.before.avgTravelTimeMin}→{batchRes.after.avgTravelTimeMin}m</div>
              <div className="flex gap-1">
                <button
                  onClick={() => {
                    const html = buildTransitOptReportHtml(batchRes);
                    const w = window.open("", "_blank");
                    if (w) { w.document.write(html); w.document.close(); }
                  }}
                  className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold text-[8.3px]"
                >
                  چاپ گزارش بهینه‌سازی
                </button>
                <button
                  onClick={() => {
                    const blob = new Blob([exportTransitOptCsv(batchRes)], { type: "text/csv;charset=utf-8;" });
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = "shiraz_transit_opt_report.csv";
                    a.click();
                  }}
                  className="px-1.5 py-0.5 rounded bg-white border border-emerald-400 text-emerald-900 font-bold text-[8.3px]"
                >
                  CSV
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1 items-center">
            <button
              onClick={() => {
                const list = detectCurbTransitConflicts(net);
                setCurbConflicts(list);
                onToast?.(list.length > 0 ? `${list.length} معبر دارای تداخل پارک دوبل با حمل‌ونقل سطحی شناسایی شد` : "تداخل پارک دوبل با خطوط ویژه یافت نشد");
              }}
              className="px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-900 text-[8.6px] font-bold"
            >
              اسکن سراسری تداخل پارک دوبل
            </button>
            {curbConflicts.length > 0 && (
              <button
                onClick={() => {
                  onUpdateNetwork((d) => {
                    for (const cf of curbConflicts) applyNoStoppingEnforcement(d, cf.edgeId);
                  });
                  setCurbConflicts([]);
                  onToast?.("خط‌کشی ممنوعیت توقف (زرد دوبل) روی همه معابر متداخل اعمال شد");
                }}
                className="px-2 py-0.5 rounded bg-yellow-500 text-slate-950 text-[8.6px] font-extrabold"
              >
                ممنوعیت توقف همه ({curbConflicts.length})
              </button>
            )}
          </div>
          {curbConflicts.length > 0 && (
            <div className="rounded bg-rose-50 border border-rose-200 p-1 space-y-0.5 text-[8.5px] max-h-24 overflow-y-auto studio-scroll">
              {curbConflicts.slice(0, 8).map((cf) => (
                <div key={cf.edgeId} className="flex items-center justify-between gap-1">
                  <span className="truncate"><b>{cf.edgeName}</b> ({cf.severity === "severe" ? "شدید" : "متوسط"} · افت {cf.estimatedSpeedLossPct}٪)</span>
                  <button
                    onClick={() => {
                      const e = net.edges[cf.edgeId];
                      if (e && onFocusPoint) onFocusPoint(e.cx, e.cy);
                    }}
                    className="px-1 py-0.5 rounded bg-white border border-rose-300 text-rose-900 font-bold"
                  >
                    پرش
                  </button>
                </div>
              ))}
            </div>
          )}
          {Object.keys(net.transitRoutes ?? {}).length > 0 && (() => {
            const allRoutes = Object.values(net.transitRoutes ?? {});
            const filteredRoutes = routeModeFilter === 'all' ? allRoutes : allRoutes.filter((r) => r.mode === routeModeFilter);
            const selectedIds =
              net.focusedTransitRouteIds && net.focusedTransitRouteIds.length > 0
                ? net.focusedTransitRouteIds
                : net.focusedTransitRouteId
                ? [net.focusedTransitRouteId]
                : [];
            const selectedSet = new Set(selectedIds);
            const focusedRoute =
              selectedIds.length > 0
                ? net.transitRoutes?.[selectedIds[selectedIds.length - 1]]
                : undefined;
            const focusedStops = focusedRoute ? getOrderedRouteStops(net, focusedRoute) : [];
            return (
              <div className="space-y-1.5">
                {/* Mode filter strip so users can inspect every line inside each mode cleanly */}
                <div className="flex flex-wrap gap-1 items-center">
                  <button
                    onClick={() => setRouteModeFilter('all')}
                    className={`px-1.5 py-0.5 rounded-md text-[8px] font-bold border ${routeModeFilter === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}
                  >
                    همه ({allRoutes.length})
                  </button>
                  {(['metro', 'brt', 'bus', 'midibus', 'van', 'shared_taxi'] as TransitMode[]).map((m) => {
                    const cnt = allRoutes.filter((r) => r.mode === m).length;
                    if (cnt === 0) return null;
                    return (
                      <button
                        key={m}
                        onClick={() => setRouteModeFilter(routeModeFilter === m ? 'all' : m)}
                        className={`px-1.5 py-0.5 rounded-md text-[8px] font-bold border flex items-center gap-0.5 ${routeModeFilter === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ background: TRANSIT_MODE_META[m].color }} />
                        {TRANSIT_MODE_META[m].short} ({cnt})
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-1 items-center">
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        d.focusedTransitRouteId = undefined;
                        d.focusedTransitRouteIds = undefined;
                      }, false)
                    }
                    className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-bold border ${selectedIds.length === 0 ? "bg-slate-800 text-white border-slate-900" : "bg-white text-slate-600 border-slate-300"}`}
                  >
                    {selectedIds.length > 0 ? `نمایش همه (${selectedIds.length} انتخاب)` : 'نمایش همه'}
                  </button>
                  {filteredRoutes.map((rt, idx) => {
                    const isSel = selectedSet.has(rt.id);
                    return (
                    <div
                      key={rt.id}
                      className={`inline-flex items-center gap-0.5 rounded-full border p-0.5 ${
                        isSel ? 'bg-slate-900 border-slate-900' : 'bg-white border-slate-200'
                      }`}
                    >
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const cur = new Set<string>(
                              d.focusedTransitRouteIds && d.focusedTransitRouteIds.length > 0
                                ? d.focusedTransitRouteIds
                                : d.focusedTransitRouteId
                                ? [d.focusedTransitRouteId]
                                : []
                            );
                            if (cur.has(rt.id)) cur.delete(rt.id);
                            else cur.add(rt.id);
                            const next = Array.from(cur);
                            d.focusedTransitRouteIds = next.length > 0 ? next : undefined;
                            d.focusedTransitRouteId = next.length === 1 ? next[0] : next[next.length - 1];
                          }, false)
                        }
                        className="px-1.5 py-0.5 rounded-full text-[8.3px] font-bold text-white"
                        style={{ background: getDistinctRouteColor(rt, idx), opacity: rt.enabled ? 1 : 0.45 }}
                        title={`${rt.name} (${getOrderedRouteStops(net, rt).length} ایستگاه) — کلیک برای انتخاب تکی یا چندخطی (مثلاً ۲۶ و ۳۳)`}
                      >
                        {extractLineNumber(rt)}
                      </button>
                      <button
                        onClick={() => {
                          setStopTargetRouteId(rt.id);
                          onRequestTransitPick?.('stop');
                          onToast?.(`روی مسیر خط ${extractLineNumber(rt)} کلیک کنید تا ایستگاه جدید اضافه شود`);
                        }}
                        className={`p-0.5 rounded-full ${isSel ? 'text-emerald-300 hover:bg-white/10' : 'text-emerald-700 hover:bg-emerald-50'}`}
                        title="افزودن ایستگاه روی همین خط"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick={() => {
                          onUpdateNetwork((d) => {
                            const ok = reverseRouteToInbound(d, rt.id);
                            onToast?.(ok ? `مسیر برگشت خط ${extractLineNumber(rt)} با رعایت یک‌طرفه‌ها ساخته شد` : 'ساخت مسیر برگشت ممکن نشد');
                          });
                        }}
                        className={`p-0.5 rounded-full ${isSel ? 'text-sky-300 hover:bg-white/10' : 'text-sky-700 hover:bg-sky-50'}`}
                        title="ساخت مسیر برگشت (معکوس روی گراف)"
                      >
                        <Repeat className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick={() => {
                          onUpdateNetwork((d) => {
                            delete d.transitRoutes?.[rt.id];
                            if (d.focusedTransitRouteId === rt.id) d.focusedTransitRouteId = undefined;
                            if (d.focusedTransitRouteIds) {
                              d.focusedTransitRouteIds = d.focusedTransitRouteIds.filter((id) => id !== rt.id);
                              if (d.focusedTransitRouteIds.length === 0) d.focusedTransitRouteIds = undefined;
                            }
                            if (d.transitStops) {
                              for (const [sid, st] of Object.entries(d.transitStops)) {
                                if (st.routeIds?.length === 1 && st.routeIds[0] === rt.id) delete d.transitStops[sid];
                              }
                            }
                          });
                          onToast?.(`خط ${extractLineNumber(rt)} حذف شد`);
                        }}
                        className={`p-0.5 rounded-full ${isSel ? 'text-rose-300 hover:bg-white/10' : 'text-rose-600 hover:bg-rose-50'}`}
                        title="حذف این خط"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );})}
                </div>
                {selectedIds.length > 1 && (
                  <div className="text-[7.8px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 font-bold">
                    مقایسه چندخطی فعال ({selectedIds.length} خط) — فقط خطوط انتخابی با رنگ مجزا روی نقشه نمایش داده می‌شوند.
                  </div>
                )}

                {/* Per-Line Dedicated Route & Ordered Stops Inspector */}
                {focusedRoute && (
                  <div className="rounded-xl bg-white border border-slate-300 p-2 space-y-1.5 text-[8.8px] shadow-sm">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className="px-1.5 py-0.5 rounded-full text-white font-extrabold text-[8.4px] shrink-0"
                          style={{ background: getDistinctRouteColor(focusedRoute) }}
                        >
                          {extractLineNumber(focusedRoute)}
                        </span>
                        <input
                          value={focusedRoute.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            onUpdateNetwork((d) => {
                              if (d.transitRoutes?.[focusedRoute.id]) d.transitRoutes[focusedRoute.id].name = val;
                            }, false);
                          }}
                          className="font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded px-1 py-0.5 min-w-0 flex-1 text-[8.6px]"
                        />
                      </div>
                      <label className="inline-flex items-center gap-0.5 text-[8px] font-bold text-slate-600 shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={focusedRoute.enabled}
                          onChange={(e) => {
                            const chk = e.target.checked;
                            onUpdateNetwork((d) => {
                              if (d.transitRoutes?.[focusedRoute.id]) d.transitRoutes[focusedRoute.id].enabled = chk;
                            }, false);
                          }}
                          className="accent-emerald-600"
                        />
                        فعال
                      </label>
                    </div>
                    {focusedRoute.notes && (
                      <div className="text-[7.5px] text-slate-500 bg-slate-50 border border-slate-100 rounded px-1.5 py-0.5 truncate" title={focusedRoute.notes}>
                        منبع: {focusedRoute.notes}
                      </div>
                    )}
                    <div className="grid grid-cols-4 gap-1 text-[8px]">
                      <div className="rounded bg-slate-50 border border-slate-200 px-1 py-0.5 text-center font-bold text-slate-700">
                        {focusedRoute.edgeIds?.length ?? 0} یال
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={focusedRoute.headwayMin}
                        onChange={(e) => {
                          const v = Math.max(1, Number(e.target.value) || 8);
                          onUpdateNetwork((d) => {
                            if (d.transitRoutes?.[focusedRoute.id]) d.transitRoutes[focusedRoute.id].headwayMin = v;
                          }, false);
                        }}
                        title="سرفاصله حرکت (دقیقه)"
                        className="rounded border border-slate-200 px-1 py-0.5 text-center font-bold"
                      />
                      <input
                        type="number"
                        min={2}
                        max={45}
                        value={focusedRoute.dwellSec ?? 8}
                        onChange={(e) => {
                          const v = Math.max(2, Number(e.target.value) || 8);
                          onUpdateNetwork((d) => {
                            if (d.transitRoutes?.[focusedRoute.id]) d.transitRoutes[focusedRoute.id].dwellSec = v;
                          }, false);
                        }}
                        title="توقف در هر ایستگاه (ثانیه)"
                        className="rounded border border-slate-200 px-1 py-0.5 text-center font-bold"
                      />
                      <input
                        type="color"
                        value={getDistinctRouteColor(focusedRoute)}
                        onChange={(e) => {
                          const col = e.target.value;
                          onUpdateNetwork((d) => {
                            if (d.transitRoutes?.[focusedRoute.id]) d.transitRoutes[focusedRoute.id].color = col;
                          }, false);
                        }}
                        title="تغییر رنگ اختصاصی این خط"
                        className="w-full h-5 rounded border border-slate-200 cursor-pointer p-0 bg-white"
                      />
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto studio-scroll pt-0.5 border-t border-slate-100">
                      <div className="flex items-center justify-between text-[8px] font-bold text-slate-500">
                        <span>ایستگاه‌های اختصاصی خط {extractLineNumber(focusedRoute)} ({focusedStops.length}):</span>
                        <button
                          onClick={() => {
                            setStopTargetRouteId(focusedRoute.id);
                            onRequestTransitPick?.('stop');
                            onToast?.(`روی مسیر خط ${extractLineNumber(focusedRoute)} کلیک کنید`);
                          }}
                          className="text-emerald-700 font-extrabold hover:underline"
                        >
                          + ایستگاه روی خط
                        </button>
                      </div>
                      {focusedStops.map((st, si) => {
                        const mod =
                          st.bayEdgeId && st.bayModifierId
                            ? net.edges[st.bayEdgeId]?.modifiers?.find((m) => m.id === st.bayModifierId)
                            : undefined;
                        const isSharedBay = (mod?.linkedStopIds?.length ?? 0) >= 2;
                        const isCustomBay = mod?.sizeSource === 'custom';
                        const isOpen = editingBayStopId === st.id;
                        const def = getTransitBayDefaults(net, st.mode);
                        return (
                        <div key={st.id} className="rounded bg-slate-50 border border-slate-200 px-1 py-0.5 space-y-1">
                        <div className="flex items-center gap-1">
                          <span className={`px-1 rounded text-[7.3px] font-extrabold shrink-0 ${
                            st.kind === 'origin_terminal'
                              ? 'bg-emerald-600 text-white'
                              : st.kind === 'dest_terminal'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}>
                            {st.kind === 'origin_terminal' ? 'مبدأ' : st.kind === 'dest_terminal' ? 'مقصد' : si}
                          </span>
                          <input
                            value={st.name}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              onUpdateNetwork((d) => { renameTransitStop(d, st.id, nextName); }, false);
                            }}
                            className="flex-1 min-w-0 bg-transparent text-[8.2px] font-semibold text-slate-800 outline-none"
                          />
                          {st.mode !== 'metro' && (
                            <button
                              onClick={() => setEditingBayStopId(isOpen ? null : st.id)}
                              className={`px-1 py-0.5 rounded text-[7px] font-bold border shrink-0 ${
                                isCustomBay
                                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                                  : isSharedBay
                                  ? 'bg-indigo-100 border-indigo-300 text-indigo-900'
                                  : mod
                                  ? 'bg-rose-100 border-rose-300 text-rose-900'
                                  : 'bg-white border-slate-200 text-slate-500'
                              }`}
                              title="تنظیم اندازه/رنگ سفارشی خلیج همین ایستگاه"
                            >
                              {isCustomBay ? 'سفارشی' : isSharedBay ? `مشترک(${mod!.linkedStopIds!.length})` : mod ? 'خلیج' : '+خلیج'}
                            </button>
                          )}
                          <button
                            onClick={() => onFocusPoint?.(st.x, st.y)}
                            className="p-0.5 text-sky-600 hover:bg-sky-50 rounded"
                            title="نمایش روی نقشه"
                          >
                            <MapPin className="w-2.5 h-2.5" />
                          </button>
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => { removeStopFromTransitRoute(d, focusedRoute.id, st.id); });
                              onToast?.(`ایستگاه «${st.name}» از خط ${extractLineNumber(focusedRoute)} حذف شد`);
                            }}
                            className="p-0.5 text-rose-500 hover:bg-rose-50 rounded"
                            title="حذف ایستگاه"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                        {isOpen && (
                          <div className="border-t border-slate-200 pt-1 space-y-1 text-[7.4px]">
                            <div className="grid grid-cols-4 gap-1">
                              <label className="space-y-0.5">
                                <span className="text-slate-500">عرض m</span>
                                <input
                                  type="number"
                                  step={0.1}
                                  min={1.5}
                                  max={4.5}
                                  value={st.customBayOverride?.extraWidth ?? mod?.extraWidth ?? def.extraWidth}
                                  onChange={(e) => {
                                    const v = Math.max(1.5, Math.min(4.5, Number(e.target.value) || def.extraWidth));
                                    onUpdateNetwork((d) => {
                                      updateStopBusBayOverride(d, st.id, { ...(st.customBayOverride ?? {}), extraWidth: v });
                                    });
                                  }}
                                  className="w-full rounded border border-slate-300 px-0.5 py-0.5 text-center font-bold bg-white"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-500">طول m</span>
                                <input
                                  type="number"
                                  min={12}
                                  max={75}
                                  value={Math.round(st.customBayOverride?.lengthM ?? (mod ? mod.endM - mod.startM : def.singleLengthM))}
                                  onChange={(e) => {
                                    const v = Math.max(12, Math.min(75, Number(e.target.value) || def.singleLengthM));
                                    onUpdateNetwork((d) => {
                                      updateStopBusBayOverride(d, st.id, { ...(st.customBayOverride ?? {}), lengthM: v });
                                    });
                                  }}
                                  className="w-full rounded border border-slate-300 px-0.5 py-0.5 text-center font-bold bg-white"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-500">تیپر ورود</span>
                                <input
                                  type="number"
                                  min={2}
                                  max={20}
                                  value={Math.round(st.customBayOverride?.taperInM ?? mod?.taperInM ?? def.taperInM)}
                                  onChange={(e) => {
                                    const v = Math.max(2, Math.min(20, Number(e.target.value) || def.taperInM));
                                    onUpdateNetwork((d) => {
                                      updateStopBusBayOverride(d, st.id, { ...(st.customBayOverride ?? {}), taperInM: v });
                                    });
                                  }}
                                  className="w-full rounded border border-slate-300 px-0.5 py-0.5 text-center font-bold bg-white"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-500">رنگ</span>
                                <input
                                  type="color"
                                  value={st.customBayOverride?.fillColor?.startsWith('#') ? st.customBayOverride.fillColor : '#fecaca'}
                                  onChange={(e) => {
                                    const col = e.target.value;
                                    onUpdateNetwork((d) => {
                                      updateStopBusBayOverride(d, st.id, { ...(st.customBayOverride ?? {}), fillColor: col, borderColor: col });
                                    });
                                  }}
                                  className="w-full h-4 rounded border border-slate-300 p-0 bg-white cursor-pointer"
                                />
                              </label>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <label className="inline-flex items-center gap-0.5 font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(st.customBayOverride?.lockSize ?? mod?.lockSize)}
                                  onChange={(e) => {
                                    const chk = e.target.checked;
                                    onUpdateNetwork((d) => {
                                      updateStopBusBayOverride(d, st.id, { ...(st.customBayOverride ?? {}), lockSize: chk });
                                    });
                                  }}
                                  className="accent-amber-600"
                                />
                                قفل اندازه
                              </label>
                              <div className="flex items-center gap-1">
                                {!mod && (
                                  <button
                                    onClick={() => {
                                      onUpdateNetwork((d) => {
                                        const cur = d.transitStops?.[st.id];
                                        if (cur) ensureBusBayForStop(d, cur, { force: true });
                                      });
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold"
                                  >
                                    ایجاد خلیج
                                  </button>
                                )}
                                {mod && (
                                  <>
                                    <button
                                      onClick={() => {
                                        onUpdateNetwork((d) => { updateStopBusBayOverride(d, st.id, null); });
                                        onToast?.('اندازه خلیج به پیش‌فرض سراسری بازگردانده شد');
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700 font-bold"
                                    >
                                      بازگشت به پیش‌فرض
                                    </button>
                                    <button
                                      onClick={() => {
                                        onUpdateNetwork((d) => { detachStopFromBusBay(d, st.id); });
                                        onToast?.('اتصال خلیج این ایستگاه برداشته شد');
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-white border border-rose-300 text-rose-700 font-bold"
                                    >
                                      حذف خلیج
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {analysis && (
            <div className="rounded-lg bg-white border border-rose-200 p-2 space-y-1.5">
              <div className="flex items-center justify-between font-bold text-slate-800">
                <span>پوشش پیاده‌روی کل شبکه:</span>
                <span className={analysis.coveragePctAll >= 70 ? 'text-emerald-700' : 'text-amber-700'}>
                  {analysis.coveragePctAll}٪ ({analysis.totalLengthKm} km)
                </span>
              </div>
              {passEval && (
                <div className="grid grid-cols-2 gap-1 text-[8.6px] text-center font-bold">
                  <div className="rounded bg-sky-50 border border-sky-200 py-0.5 text-sky-900">زمان: {passEval.avgTravelTimeMin} دقیقه ({passEval.odPairsEvaluated} OD)</div>
                  <div className="rounded bg-emerald-50 border border-emerald-200 py-0.5 text-emerald-900">هزینه: {passEval.avgPassengerCostToman.toLocaleString("fa-IR")} ت</div>
                  <div className="rounded bg-red-50 border border-red-200 py-0.5 text-red-900">مترو/BRT: {passEval.metroBrtTransferSharePct}٪</div>
                  <div className="rounded bg-indigo-50 border border-indigo-200 py-0.5 text-indigo-900">تبادل ۶ مد: {passEval.allModeTransferSharePct}٪</div>
                </div>
              )}
              {analysis.overlaps.length > 0 && (
                <div className="space-y-1 max-h-28 overflow-y-auto studio-scroll">
                  <div className="font-bold text-amber-900">همپوشانی‌های مهم ({analysis.overlaps.length}):</div>
                  {analysis.overlaps.slice(0, 4).map((ov, i) => (
                    <div key={i} className="rounded bg-amber-50 border border-amber-200 p-1 text-[9px] text-amber-950">
                      <div className="font-bold flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 truncate">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ov.highlightColor }} />
                          [{ov.lineA} ↔ {ov.lineB}] {ov.routeAName} ↔ {ov.routeBName}
                        </span>
                        <span className="shrink-0">{ov.overlapPct}٪ ({ov.overlapM}m)</span>
                      </div>
                      <div className="text-amber-800 mt-0.5">{ov.recommendation}</div>
                      {scores[`${ov.routeAId}_${ov.routeBId}`] && (
                        <div className="text-[8.5px] font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded px-1 py-0.5 mt-0.5">
                          {scores[`${ov.routeAId}_${ov.routeBId}`].summary}
                        </div>
                      )}
                      <div className="flex gap-1 mt-1">
                        <button
                          onClick={() => {
                            const sc = scores[`${ov.routeAId}_${ov.routeBId}`];
                            const pts = sc?.roadGraphPoints ?? ov.altPathPoints;
                            let nextSnap: ShirazNetwork | null = null;
                            onUpdateNetwork((d) => {
                              applySuggestedReroute(d, ov.targetRerouteId, pts);
                              nextSnap = JSON.parse(JSON.stringify(d));
                            });
                            if (nextSnap) recomputeTransitStats(nextSnap);
                            onToast?.(sc?.isDijkstraRoadSnapped ? "مسیر Dijkstra اعمال و تحلیل به‌روز شد" : "مسیر جایگزین اعمال و تحلیل به‌روز شد");
                          }}
                          className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold text-[8.5px]"
                        >
                          اعمال مسیر جایگزین
                        </button>
                        {net.transitRoutes?.[ov.targetRerouteId]?.originalPoints && (
                          <button
                            onClick={() => {
                              let nextSnap: ShirazNetwork | null = null;
                              onUpdateNetwork((d) => {
                                revertSuggestedReroute(d, ov.targetRerouteId);
                                nextSnap = JSON.parse(JSON.stringify(d));
                              });
                              if (nextSnap) recomputeTransitStats(nextSnap);
                              onToast?.("مسیر اصلی بازگردانده و تحلیل به‌روز شد");
                            }}
                            className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700 font-bold text-[8.5px]"
                          >
                            بازگشت اصلی
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {analysis.deserts.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-red-800 text-[9.5px]">نقاط کور پوشش (پرش روی نقشه):</div>
                  <div className="flex flex-wrap gap-1">
                    {analysis.deserts.slice(0, 4).map((d, idx) => (
                      <button
                        key={idx}
                        onClick={() => onFocusPoint?.(d.x, d.y)}
                        className="px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-red-800 font-bold text-[9px] hover:bg-red-100"
                      >
                        نقطه {idx + 1} ({d.nearestStopM}m)
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </details>

      {/* 2. Multi-Format GIS File Importer (GeoJSON / KML / CSV) */}
      <details className="rounded-xl border border-teal-200 bg-teal-50/40 p-2.5">
        <summary className="cursor-pointer flex items-center gap-1.5 text-[11px] font-extrabold text-teal-950 select-none">
          <FileUp className="w-3.5 h-3.5 text-teal-700" />
          ورود فایل GIS (GeoJSON / KML / CSV)
        </summary>
        <div className="mt-2 space-y-1.5 text-[10px]">
          <div className="grid grid-cols-2 gap-1">
            <select
              value={gisTarget}
              onChange={(e) => setGisTarget(e.target.value as GisImportTarget)}
              className="rounded-lg border border-teal-300 bg-white px-1.5 py-1 font-bold"
            >
              <option value="gis_overlays">لایه مرجع GIS</option>
              <option value="transit_routes">مسیر حمل‌ونقل</option>
              <option value="transit_stops">ایستگاه حمل‌ونقل</option>
              <option value="utilities">تأسیسات زیرزمینی</option>
            </select>
            {(gisTarget === 'transit_routes' || gisTarget === 'transit_stops') && (
              <select
                value={gisMode}
                onChange={(e) => setGisMode(e.target.value as TransitMode)}
                className="rounded-lg border border-teal-300 bg-white px-1.5 py-1 font-bold"
              >
                <option value="metro">مترو</option>
                <option value="brt">BRT</option>
                <option value="bus">اتوبوس</option>
                <option value="midibus">میدل‌باس</option>
                <option value="van">ون</option>
                <option value="shared_taxi">تاکسی خطی</option>
              </select>
            )}
            {gisTarget === 'utilities' && (
              <select
                value={gisUtilKind}
                onChange={(e) => setGisUtilKind(e.target.value as UtilityKind)}
                className="rounded-lg border border-teal-300 bg-white px-1.5 py-1 font-bold"
              >
                <option value="water">آب</option>
                <option value="sewer">فاضلاب</option>
                <option value="stormwater">آب‌های سطحی</option>
                <option value="metro_tunnel">تونل مترو</option>
                <option value="gas">گاز</option>
              </select>
            )}
          </div>
          <input
            ref={gisInputRef}
            type="file"
            accept=".geojson,.json,.kml,.csv"
            className="hidden"
            onChange={handleGisFile}
          />
          <button
            onClick={() => gisInputRef.current?.click()}
            className="w-full py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold"
          >
            انتخاب فایل GeoJSON / KML / CSV
          </button>
          {gisMsg && <div className="text-[9.5px] text-teal-900 font-semibold">{gisMsg}</div>}
          <div className="text-[9px] text-slate-500">
            تبدیل خودکار WGS84 (Lat/Lon) به مختصات متری شیراز انجام می‌شود.
          </div>
        </div>
      </details>

      {/* 3. Zero-Paid-API Live Traffic System */}
      <details className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
        <summary className="cursor-pointer flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950 select-none">
          <Radio className="w-3.5 h-3.5 text-emerald-700" />
          ترافیک زنده بدون API پولی
        </summary>
        <div className="mt-2 space-y-2 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-700">
              وضعیت:{' '}
              {lt?.enabled
                ? lt.source === 'profile'
                  ? 'تخمینی (الگوی ساعتی)'
                  : lt.source === 'probe'
                  ? 'کالیبره‌شده با GPS Probe'
                  : lt.source === 'csv'
                  ? 'فایل سنسور/GPS'
                  : 'URL باز'
                : 'خاموش'}
            </span>
            {lt?.enabled && (
              <button
                onClick={() =>
                  onUpdateNetwork((d) => {
                    if (d.liveTraffic) d.liveTraffic.enabled = false;
                  }, false)
                }
                className="px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-[9px] font-bold text-slate-700"
              >
                خاموش کردن
              </button>
            )}
          </div>

          {/* Tier 3: Free offline hourly profile */}
          <div className="rounded-lg bg-white border border-emerald-200 p-2 space-y-1">
            <div className="flex justify-between font-bold text-slate-700">
              <span>الگوی ساعتی شیراز (آفلاین / تخمینی)</span>
              <span dir="ltr">{String(Math.round(lt?.hourOfDay ?? 18)).padStart(2, '0')}:00</span>
            </div>
            <input
              type="range"
              min={0}
              max={23}
              step={1}
              value={lt?.hourOfDay ?? 18}
              onChange={(e) => handleApplyHourly(Number(e.target.value), Boolean(lt?.isHoliday))}
              className="w-full accent-emerald-600"
            />
            <label className="flex items-center gap-1.5 text-[9.5px] font-semibold text-slate-600">
              <input
                type="checkbox"
                checked={Boolean(lt?.isHoliday)}
                onChange={(e) => handleApplyHourly(lt?.hourOfDay ?? 18, e.target.checked)}
              />
              روز تعطیل / جمعه (کاهش بار ترافیک)
            </label>
          </div>

          {/* Tier 1: Free CSV/JSON GPS probe upload */}
          <input
            ref={probeInputRef}
            type="file"
            accept=".csv,.json,.geojson"
            className="hidden"
            onChange={handleProbeUpload}
          />
          <button
            onClick={() => probeInputRef.current?.click()}
            className="w-full py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
          >
            آپلود داده سنسور / GPS رایگان (CSV/JSON)
          </button>

          {/* Tier 2: Custom open JSON/GeoJSON feed URL */}
          <div className="flex gap-1">
            <input
              type="url"
              value={trafficUrl}
              onChange={(e) => setTrafficUrl(e.target.value)}
              placeholder="آدرس باز JSON/GeoJSON (بدون کلید)"
              className="flex-1 min-w-0 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[9.5px]"
              dir="ltr"
            />
            <button
              onClick={handleFetchUrl}
              disabled={fetchingUrl}
              className="px-2 py-1 rounded-lg bg-white border border-emerald-400 text-emerald-900 font-bold flex items-center gap-0.5"
            >
              <Globe className="w-3 h-3" />
              اتصال
            </button>
          </div>
          {trafficMsg && <div className="text-[9.5px] font-semibold text-emerald-900">{trafficMsg}</div>}
        </div>
      </details>
    </div>
  );
};
