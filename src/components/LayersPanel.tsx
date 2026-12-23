import React, { useRef, useState } from 'react';
import {
  deleteCustomLayerView,
  loadSavedLayerViews,
  saveCustomLayerView,
  type SavedLayerView,
} from '../sim/layerViews';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  DownloadCloud,
  Eye,
  EyeOff,
  FileUp,
  Layers,
  Loader2,
  Lock,
  Palette,
  PenTool,
  Plus,
  Power,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  COLOR_MODE_META,
  ROAD_CLASS_COLORS,
  ROAD_CLASS_META,
  SPECIALIZED_LAYER_IDS,
  createSpecializedLayerList,
  type ColorMode,
  type NetworkLayer,
  type RoadClass,
  type ShirazNetwork,
  type SimMetrics,
} from '../sim/types';
import {
  buildOverpassQuery,
  SHIRAZ_OSM_PRESETS,
  type OsmBBox,
  type OsmRoadDetail,
} from '../sim/osmImport';
import {
  OFFLINE_SHIRAZ_DATASETS,
  type OfflineDatasetMeta,
} from '../sim/offlineShiraz';
import { MobilityToolsPanel } from './MobilityToolsPanel';
import { SafetyPanel } from './SafetyPanel';
import { CommunityLayersPanel } from './CommunityLayersPanel';
import type { NavMapPickRole, NavPickedPoint } from './DriverNavigatorModal';

interface LayersPanelProps {
  net: ShirazNetwork;
  metrics: SimMetrics;
  colorMode: ColorMode;
  onChangeColorMode: (m: ColorMode) => void;
  activeDrawLayerId: string;
  onSetDrawLayerId: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<NetworkLayer>) => void;
  onAddLayer: (name: string, color: string) => void;
  onDeleteLayer: (id: string) => void;
  onEnsureSpecializedLayers?: () => void;
  onUpdateNetwork?: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onRequestNavMapPick?: (role: NavMapPickRole) => void;
  navPickRole?: NavMapPickRole | null;
  pickedNavPoint?: NavPickedPoint | null;
  onRequestTransitPick?: (kind: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto' | null) => void;
  transitPickKind?: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto' | null;
  pickedTransitPoint?: {
    seq: number;
    kind: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto';
    x: number;
    y: number;
    nodeId?: string;
  } | null;
  onApplyCalibratedDemand?: (mult: number) => void;
  onOpenDriverNav?: () => void;
  onStartBlackspotPick?: () => void;
  onLoadOfflineDataset: (id: OfflineDatasetMeta['id']) => Promise<void>;
  onFetchOsm: (bbox: OsmBBox, detail: OsmRoadDetail) => Promise<void>;
  onImportGisFile: (filename: string, text: string) => void;
  getViewportBBox: () => OsmBBox;
  osmLoading: boolean;
  osmStatus: string | null;
  osmError: string | null;
  onClose: () => void;
}

const SWATCH_COLORS = ['#dc2626', '#2563eb', '#059669', '#d97706', '#9333ea', '#0891b2', '#e11d48', '#475569'];

export const LayersPanel: React.FC<LayersPanelProps> = ({
  net,
  metrics,
  colorMode,
  onChangeColorMode,
  activeDrawLayerId,
  onSetDrawLayerId,
  onUpdateLayer,
  onAddLayer,
  onDeleteLayer,
  onEnsureSpecializedLayers,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onRequestNavMapPick,
  navPickRole,
  pickedNavPoint,
  onRequestTransitPick,
  transitPickKind,
  pickedTransitPoint,
  onApplyCalibratedDemand,
  onOpenDriverNav,
  onStartBlackspotPick,
  onLoadOfflineDataset,
  onFetchOsm,
  onImportGisFile,
  getViewportBBox,
  osmLoading,
  osmStatus,
  osmError,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#0891b2');
  const [selectedPreset, setSelectedPreset] = useState<string>('central_zand');
  const [detail, setDetail] = useState<OsmRoadDetail>('standard');
  const [layerQuery, setLayerQuery] = useState('');
  const [onlyNonEmpty, setOnlyNonEmpty] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<'roads' | 'transit' | 'control' | 'utilities', boolean>>({
    roads: true,
    transit: false,
    control: false,
    utilities: false,
  });
  const [soloLayerId, setSoloLayerId] = useState<string | null>(null);
  const soloBackupRef = useRef<Record<string, boolean>>({});
  const [collapsedSubs, setCollapsedSubs] = useState<Record<string, boolean>>({});
  const [savedViews, setSavedViews] = useState<SavedLayerView[]>(() => loadSavedLayerViews());
  const [newViewName, setNewViewName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const layers = net.layers ?? {};
  const order = net.layerOrder ?? Object.keys(layers);

  const handleCreateLayer = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddLayer(trimmed, newColor);
    setNewName('');
  };

  const handleTriggerOsm = () => {
    if (selectedPreset === 'viewport') {
      void onFetchOsm(getViewportBBox(), detail);
      return;
    }
    const found = SHIRAZ_OSM_PRESETS.find((p) => p.id === selectedPreset) ?? SHIRAZ_OSM_PRESETS[0];
    void onFetchOsm(found, detail);
  };

  return (
    <div className="fixed top-[68px] left-3 z-30 w-[min(332px,calc(100vw-1.5rem))] max-h-[calc(100dvh-152px)] overflow-y-auto studio-scroll rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-black/5 bg-[#fafaf7] sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#1a1e21]" />
          <span className="text-xs font-extrabold text-[#1a1e21]">لایه‌بندی، رنگ‌بندی و شبکه واقعی</span>
        </div>
        <button type="button" aria-label="بستن پنل لایه‌ها" onClick={onClose} className="grid min-h-[44px] min-w-[44px] place-items-center text-neutral-400 hover:text-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-4 text-xs">
        {/* 1. Real Scale Standard Banner */}
        <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 px-3 py-2 text-[10.5px] text-emerald-900 leading-relaxed">
          <div className="font-bold">مقیاس واقعی ۱:۱ آیین‌نامه طراحی معابر ایران</div>
          <div className="opacity-85">
            بزرگراه ۳.۵m · شریانی ۳.۲۵m · جمع‌کننده و کندرو ۳.۰m · محلی ۲.۷۵m · رمپ ۳.۵m
          </div>
        </div>

        {/* 2. Color-Coding Mode Selector */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-700">
            <Palette className="w-3.5 h-3.5 text-neutral-500" />
            <span>حالت رنگ‌بندی معابر</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(COLOR_MODE_META) as ColorMode[]).map((cm) => (
              <button
                key={cm}
                onClick={() => onChangeColorMode(cm)}
                title={COLOR_MODE_META[cm].desc}
                className={`px-2 py-1.5 rounded-xl text-[10.5px] font-bold border transition ${
                  colorMode === cm
                    ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                    : 'bg-neutral-50 text-neutral-700 border-neutral-200/70 hover:bg-neutral-100'
                }`}
              >
                {COLOR_MODE_META[cm].label}
              </button>
            ))}
          </div>

          {/* Contextual Legend */}
          {colorMode === 'by_class' && (
            <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
              {(['expressway', 'bypass', 'arterial', 'collector', 'service', 'ramp_off', 'ramp_on', 'local'] as RoadClass[]).map((rc) => (
                <span key={rc} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ROAD_CLASS_COLORS[rc] }} />
                  {ROAD_CLASS_META[rc].shortLabel}
                </span>
              ))}
            </div>
          )}
          {colorMode === 'by_elevation' && (
            <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#0284c7]" />زیرگذر (-1)</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#64748b]" />هم‌سطح (0)</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" />پل سطح ۱</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" />پل سطح ۲</span>
            </div>
          )}
          {colorMode === 'by_speed' && (
            <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#38bdf8]" />کمتر از ۵۰</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" />۵۰ تا ۶۴</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" />۶۵ تا ۸۴</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100"><span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" />۸۵+ km/h</span>
            </div>
          )}
        </div>

        {/* 3. Interactive Layers List (Grouped: Roads / Transit / Control / Utilities!) */}
        <div className="space-y-2 pt-2 border-t border-neutral-100">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-neutral-700">لایه‌های شبکه (فعال/غیرفعال در شبیه‌سازی)</span>
            {onEnsureSpecializedLayers && createSpecializedLayerList().some((sl) => !layers[sl.id]) && (
              <button
                onClick={onEnsureSpecializedLayers}
                className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 hover:bg-sky-200 border border-sky-200"
                title="افزودن لایه‌های تخصصی اتوبوس، تاکسی، سرعت‌گیر، دوربین، تابلو، چراغ و تأسیسات"
              >
                + لایه‌های تخصصی
              </button>
            )}
          </div>
          {(() => {
            const specCount = (lid: string): number | null => {
              const edges = Object.values(net.edges);
              if (lid === SPECIALIZED_LAYER_IDS.busStops)
                return edges.reduce((s, e) => s + (e.modifiers?.filter((m) => m.kind === 'bus_bay').length ?? 0), 0);
              if (lid === SPECIALIZED_LAYER_IDS.busRoutes) return Object.keys(net.busRoutes ?? {}).length;
              if (lid === SPECIALIZED_LAYER_IDS.taxiStands) return Object.keys(net.taxiStands ?? {}).length;
              if (lid === SPECIALIZED_LAYER_IDS.busLanes) return edges.filter((e) => e.busOnlyLane).length;
              if (lid === SPECIALIZED_LAYER_IDS.speedBumps)
                return edges.reduce((s, e) => s + (e.speedBumps?.length ?? 0), 0);
              if (lid === SPECIALIZED_LAYER_IDS.cameras)
                return edges.reduce((s, e) => s + (e.speedCameras?.length ?? 0), 0);
              if (lid === SPECIALIZED_LAYER_IDS.signs)
                return edges.reduce((s, e) => s + (e.trafficSigns?.length ?? 0), 0);
              if (lid === SPECIALIZED_LAYER_IDS.signals)
                return Object.values(net.nodes).filter((n) => n.control === 'signal' || n.roundaboutMetered).length;
              if (lid === SPECIALIZED_LAYER_IDS.utilities) return Object.keys(net.utilityLines ?? {}).length;
              if (lid === SPECIALIZED_LAYER_IDS.trMetro)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'metro').length;
              if (lid === SPECIALIZED_LAYER_IDS.trBrt)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'brt').length;
              if (lid === SPECIALIZED_LAYER_IDS.trBus)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'bus').length;
              if (lid === SPECIALIZED_LAYER_IDS.trMidibus)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'midibus').length;
              if (lid === SPECIALIZED_LAYER_IDS.trVan)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'van').length;
              if (lid === SPECIALIZED_LAYER_IDS.trTaxi)
                return Object.values(net.transitRoutes ?? {}).filter((r) => r.mode === 'shared_taxi').length;
              if (lid === SPECIALIZED_LAYER_IDS.transitStops) return Object.keys(net.transitStops ?? {}).length;
              if (lid === SPECIALIZED_LAYER_IDS.gisOverlays) return Object.keys(net.gisOverlays ?? {}).length;
              if (lid === SPECIALIZED_LAYER_IDS.liveTraffic)
                return net.liveTraffic?.enabled ? Object.keys(net.liveTraffic.observations).length : 0;
              if (lid === SPECIALIZED_LAYER_IDS.blackspots) return (net.blackspots ?? []).filter((b) => !b.resolved).length;
              if (lid === SPECIALIZED_LAYER_IDS.markingsSafety)
                return edges.reduce((s, e) => s + (e.safetyFeatures?.length ?? 0), 0);
              if (lid === SPECIALIZED_LAYER_IDS.activeMobility) return (net.activePaths ?? []).length;
              return null;
            };
            const groups: Array<{
              id: 'roads' | 'transit' | 'control' | 'utilities';
              title: string;
              badgeCls: string;
              headerBg: string;
            }> = [
              { id: 'roads', title: 'معابر و شریان‌های پایه', badgeCls: 'text-slate-800', headerBg: 'bg-slate-100/90 border-slate-200' },
              { id: 'transit', title: 'حمل‌ونقل همگانی و خطوط ویژه', badgeCls: 'text-rose-900', headerBg: 'bg-rose-50/90 border-rose-200' },
              { id: 'control', title: 'کنترل، آرام‌سازی و تابلوها', badgeCls: 'text-amber-900', headerBg: 'bg-amber-50/90 border-amber-200' },
              { id: 'utilities', title: 'تأسیسات زیرزمینی (آب / فاضلاب / مترو)', badgeCls: 'text-cyan-900', headerBg: 'bg-cyan-50/90 border-cyan-200' },
            ];
            const q = layerQuery.trim().toLowerCase();
            const allOpen = groups.every((g) => openGroups[g.id]);
            const applyPreset = (preset: 'all' | 'roads' | 'transit' | 'control') => {
              for (const g of groups) {
                const wantVisible = preset === 'all' ? true : g.id === preset;
                order.forEach((lid) => {
                  const lay = layers[lid];
                  if (lay && (lay.group ?? 'roads') === g.id && lay.visible !== wantVisible) {
                    onUpdateLayer(lid, { visible: wantVisible });
                  }
                });
              }
              if (onUpdateNetwork && preset !== 'all') {
                onUpdateNetwork((d) => { d.showComplianceLayer = preset === 'control'; }, false);
              }
              setOpenGroups({
                roads: preset === 'all' || preset === 'roads',
                transit: preset === 'transit',
                control: preset === 'control',
                utilities: false,
              });
            };
            return (
              <div className="space-y-2">
                {/* Search, quick filter, expand/collapse all & discipline view presets */}
                <div className="space-y-1.5 rounded-xl bg-neutral-50 border border-neutral-200/80 p-2">
                  <div className="relative">
                    <Search className="w-3 h-3 text-neutral-400 absolute right-2 top-1.5" />
                    <input
                      value={layerQuery}
                      onChange={(e) => setLayerQuery(e.target.value)}
                      placeholder="جستجوی لایه (مثلاً اتوبوس، سرعت‌گیر، بزرگراه)..."
                      className="w-full rounded-lg border border-neutral-200 bg-white pr-7 pl-2 py-1 text-[9.5px] outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[8.8px] font-bold">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => applyPreset('all')}
                        className="px-1.5 py-0.5 rounded bg-slate-900 text-white hover:bg-slate-800"
                      >
                        همه
                      </button>
                      <button
                        onClick={() => applyPreset('roads')}
                        className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                      >
                        معابر
                      </button>
                      <button
                        onClick={() => applyPreset('transit')}
                        className="px-1.5 py-0.5 rounded bg-white border border-rose-200 text-rose-800 hover:bg-rose-50"
                      >
                        حمل‌ونقل
                      </button>
                      <button
                        onClick={() => applyPreset('control')}
                        className="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-amber-800 hover:bg-amber-50"
                      >
                        ایمنی
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setOnlyNonEmpty((v) => !v)}
                        className={`px-1.5 py-0.5 rounded border ${
                          onlyNonEmpty
                            ? 'bg-sky-700 text-white border-sky-800'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                        title="مخفی کردن لایه‌های خالی بدون عنصر"
                      >
                        فقط دارای داده
                      </button>
                      <button
                        onClick={() =>
                          setOpenGroups({
                            roads: !allOpen,
                            transit: !allOpen,
                            control: !allOpen,
                            utilities: !allOpen,
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                      >
                        {allOpen ? 'بستن همه' : 'باز کردن همه'}
                      </button>
                    </div>
                  </div>
                  {onUpdateNetwork && (
                    <div className="space-y-1">
                      <label className="flex items-center justify-between text-[9px] font-bold text-indigo-900 bg-indigo-50/70 border border-indigo-200 rounded-lg px-2 py-1 cursor-pointer">
                        <span>لایه پایش مجوز، بازرسان و بار</span>
                        <input
                          type="checkbox"
                          checked={net.showComplianceLayer !== false}
                          onChange={(e) => {
                            const chk = e.target.checked;
                            onUpdateNetwork((d) => { d.showComplianceLayer = chk; }, false);
                          }}
                          className="accent-indigo-600"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[9px] font-bold text-slate-800 bg-white border border-slate-200 rounded-lg px-2 py-1 cursor-pointer">
                        <span>Auto-LOD هوشمند بر اساس زوم</span>
                        <input
                          type="checkbox"
                          checked={Boolean(net.autoLodEnabled)}
                          onChange={(e) => {
                            const chk = e.target.checked;
                            onUpdateNetwork((d) => { d.autoLodEnabled = chk; }, false);
                          }}
                          className="accent-slate-800"
                        />
                      </label>
                    </div>
                  )}
                  {/* Saved Custom Layer Views */}
                  <div className="pt-1 border-t border-neutral-200/70 space-y-1">
                    <div className="flex flex-wrap gap-1">
                      {savedViews.map((sv) => (
                        <div key={sv.id} className="inline-flex items-center rounded border border-slate-200 bg-white overflow-hidden">
                          <button
                            onClick={() => {
                              Object.entries(sv.layers).forEach(([lid, cfg]) => {
                                if (layers[lid]) onUpdateLayer(lid, { visible: cfg.visible, opacity: cfg.opacity });
                              });
                              if (onUpdateNetwork && typeof sv.showComplianceLayer === 'boolean') {
                                onUpdateNetwork((d) => { d.showComplianceLayer = sv.showComplianceLayer; }, false);
                              }
                            }}
                            className="px-1.5 py-0.5 text-[8.5px] font-bold text-slate-700 hover:bg-sky-50"
                            title="اعمال این دید ذخیره‌شده"
                          >
                            {sv.name}
                          </button>
                          {!sv.isBuiltin && (
                            <button
                              onClick={() => setSavedViews(deleteCustomLayerView(sv.id))}
                              className="px-1 py-0.5 text-[8.5px] text-rose-500 hover:bg-rose-50 border-r border-slate-100"
                              title="حذف دید سفارشی"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        value={newViewName}
                        onChange={(e) => setNewViewName(e.target.value)}
                        placeholder="نام دید جدید..."
                        className="flex-1 min-w-0 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[8.8px] outline-none focus:border-sky-400"
                      />
                      <button
                        onClick={() => {
                          const nm = newViewName.trim();
                          if (!nm) return;
                          const snap: SavedLayerView['layers'] = {};
                          order.forEach((lid) => {
                            if (layers[lid]) snap[lid] = { visible: layers[lid].visible, opacity: layers[lid].opacity };
                          });
                          setSavedViews(
                            saveCustomLayerView({
                              id: `sv_${Date.now().toString(36)}`,
                              name: nm,
                              layers: snap,
                              showComplianceLayer: net.showComplianceLayer,
                            }),
                          );
                          setNewViewName('');
                        }}
                        className="px-2 py-0.5 rounded bg-sky-700 text-white text-[8.8px] font-bold hover:bg-sky-800 shrink-0"
                      >
                        ذخیره دید
                      </button>
                    </div>
                  </div>
                </div>

                {groups.map((grp) => {
                  const allGroupIds = order.filter((lid) => {
                    const lay = layers[lid];
                    return lay && (lay.group ?? 'roads') === grp.id;
                  });
                  if (allGroupIds.length === 0) return null;
                  const visibleCount = allGroupIds.filter((lid) => layers[lid]?.visible).length;
                  const groupItemsTotal = allGroupIds.reduce((sum, lid) => {
                    const sc = specCount(lid);
                    return sum + (sc !== null ? sc : metrics.layerStats?.[lid]?.edgeCount ?? 0);
                  }, 0);
                  const gIds = allGroupIds.filter((lid) => {
                    const lay = layers[lid];
                    if (!lay) return false;
                    if (q && !lay.name.toLowerCase().includes(q) && !(lay.description ?? '').toLowerCase().includes(q)) {
                      return false;
                    }
                    if (onlyNonEmpty) {
                      const sc = specCount(lid);
                      const cnt = sc !== null ? sc : metrics.layerStats?.[lid]?.edgeCount ?? 0;
                      if (cnt === 0 && activeDrawLayerId !== lid) return false;
                    }
                    return true;
                  });
                  if ((q || onlyNonEmpty) && gIds.length === 0) return null;
                  const isOpen = Boolean(q) || openGroups[grp.id];
                  const allVisible = visibleCount === allGroupIds.length;
                  return (
                    <div key={grp.id} className="rounded-xl border border-neutral-200/90 overflow-hidden bg-white">
                      {/* Collapsible Group Header with Eye Toggle & Counters */}
                      <div className={`flex items-center justify-between gap-1 px-2 py-1.5 border-b ${grp.headerBg} ${isOpen ? '' : 'border-b-0'}`}>
                        <button
                          onClick={() =>
                            setOpenGroups((prev) => ({ ...prev, [grp.id]: !prev[grp.id] }))
                          }
                          className="flex items-center gap-1 min-w-0 flex-1 text-right"
                        >
                          {isOpen ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          )}
                          <span className={`text-[10px] font-extrabold truncate ${grp.badgeCls}`}>
                            {grp.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0 tabular-nums">
                          <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-white/80 border border-black/10 text-slate-700">
                            {visibleCount}/{allGroupIds.length} · {groupItemsTotal}
                          </span>
                          <button
                            onClick={() => {
                              const nextVis = !allVisible;
                              allGroupIds.forEach((lid) => {
                                if (layers[lid]?.visible !== nextVis) {
                                  onUpdateLayer(lid, { visible: nextVis });
                                }
                              });
                            }}
                            title={allVisible ? 'مخفی کردن تمام لایه‌های این گروه' : 'نمایش تمام لایه‌های این گروه'}
                            className={`p-1 rounded-lg border transition ${
                              allVisible
                                ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                : 'bg-slate-200 text-slate-500 border-slate-300 hover:bg-slate-300'
                            }`}
                          >
                            {allVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>

                      {isOpen && (() => {
                        const classifySub = (gid: string, lid: string, nm: string): string => {
                          const s = `${lid} ${nm}`.toLowerCase();
                          if (gid === 'roads') {
                            if (s.includes('highway') || s.includes('بزرگراه') || s.includes('کمربندی') || s.includes('arterial') || s.includes('شریان')) return 'شریانی و بزرگراه';
                            if (s.includes('alley') || s.includes('کوچه') || s.includes('فرعی') || s.includes('service')) return 'کوچه، فرعی و کنارگذر';
                            if (s.includes('active') || s.includes('پیاده') || s.includes('دوچرخه')) return 'پیاده و دوچرخه';
                            return 'خیابان و جمع‌کننده';
                          }
                          if (gid === 'transit') {
                            if (s.includes('metro') || s.includes('مترو') || s.includes('brt')) return 'مترو و BRT';
                            if (s.includes('bus') || s.includes('اتوبوس') || s.includes('midi') || s.includes('مینی')) return 'اتوبوس و مینی‌بوس';
                            if (s.includes('stop') || s.includes('ایستگاه') || s.includes('bay')) return 'ایستگاه و خلیج توقف';
                            return 'تاکسی، ون و خرد‌تحرک';
                          }
                          return 'عمومی';
                        };
                        const buckets = new Map<string, string[]>();
                        for (const lid of gIds) {
                          const lay = layers[lid];
                          if (!lay) continue;
                          const sub = classifySub(grp.id, lid, lay.name);
                          const arr = buckets.get(sub) ?? [];
                          arr.push(lid);
                          buckets.set(sub, arr);
                        }
                        const showSubHeaders = buckets.size > 1;
                        const toggleSolo = (targetId: string) => {
                          if (soloLayerId === targetId) {
                            order.forEach((lid) => {
                              const prev = soloBackupRef.current[lid];
                              if (typeof prev === 'boolean' && layers[lid]?.visible !== prev) {
                                onUpdateLayer(lid, { visible: prev });
                              }
                            });
                            setSoloLayerId(null);
                            soloBackupRef.current = {};
                          } else {
                            if (!soloLayerId) {
                              const snap: Record<string, boolean> = {};
                              order.forEach((lid) => { if (layers[lid]) snap[lid] = layers[lid].visible; });
                              soloBackupRef.current = snap;
                            }
                            order.forEach((lid) => {
                              const want = lid === targetId;
                              if (layers[lid] && layers[lid].visible !== want) {
                                onUpdateLayer(lid, { visible: want });
                              }
                            });
                            setSoloLayerId(targetId);
                          }
                        };
                        return (
                          <div className="p-1.5 space-y-1.5 bg-neutral-50/40">
                            {Array.from(buckets.entries()).map(([subTitle, subIds]) => {
                              const subKey = `${grp.id}:${subTitle}`;
                              const subCollapsed = showSubHeaders && !q && Boolean(collapsedSubs[subKey]);
                              return (
                                <div key={subKey} className="space-y-1">
                                  {showSubHeaders && (
                                    <button
                                      onClick={() =>
                                        setCollapsedSubs((prev) => ({ ...prev, [subKey]: !prev[subKey] }))
                                      }
                                      className="w-full flex items-center justify-between px-1.5 py-0.5 rounded bg-white/80 border border-slate-200/70 text-[9px] font-bold text-slate-600 hover:bg-white"
                                    >
                                      <span className="flex items-center gap-1">
                                        {subCollapsed ? (
                                          <ChevronLeft className="w-2.5 h-2.5" />
                                        ) : (
                                          <ChevronDown className="w-2.5 h-2.5" />
                                        )}
                                        {subTitle}
                                      </span>
                                      <span className="tabular-nums text-[8.5px] text-slate-400">{subIds.length}</span>
                                    </button>
                                  )}
                                  {!subCollapsed &&
                                    subIds.map((lid) => {
                                      const lay = layers[lid];
                                      if (!lay) return null;
                                      const stats = metrics.layerStats?.[lid] ?? { edgeCount: 0, vehicleCount: 0, avgSpeedKmh: 0 };
                                      const sc = specCount(lid);
                                      const isDraw = activeDrawLayerId === lid;
                                      const isSolo = soloLayerId === lid;
                                      const isLocked = Boolean(lay.locked);

                                      return (
                                        <div
                                          key={lid}
                                          className={`rounded-xl border p-2 transition space-y-1.5 ${
                                            isSolo
                                              ? 'bg-amber-50/80 border-amber-400 ring-1 ring-amber-300'
                                              : lay.activeInSim
                                              ? 'bg-white border-neutral-200'
                                              : 'bg-neutral-50 border-dashed border-neutral-300 opacity-85'
                                          }`}
                                        >
                                          <div className="flex items-center gap-1">
                                            <label className={`relative shrink-0 ${isLocked ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`} title="تغییر رنگ لایه">
                                              <span
                                                className="block w-4 h-4 rounded-md border border-black/20 shadow-sm"
                                                style={{ backgroundColor: lay.color }}
                                              />
                                              <input
                                                type="color"
                                                disabled={isLocked}
                                                value={lay.color}
                                                onChange={(e) => onUpdateLayer(lid, { color: e.target.value })}
                                                className="absolute inset-0 opacity-0 cursor-pointer"
                                              />
                                            </label>
                                            <input
                                              type="text"
                                              disabled={isLocked}
                                              value={lay.name}
                                              onChange={(e) => onUpdateLayer(lid, { name: e.target.value })}
                                              className="flex-1 min-w-0 text-[10.5px] font-bold text-[#1a1e21] bg-transparent border-b border-transparent focus:border-[#2563eb] outline-none truncate disabled:opacity-75"
                                            />
                                            <button
                                              onClick={() => toggleSolo(lid)}
                                              title={isSolo ? 'خروج از حالت Solo و بازگردانی لایه‌ها' : 'حالت Solo (نمایش فقط همین لایه)'}
                                              className={`px-1 py-0.5 rounded text-[8.5px] font-extrabold border transition ${
                                                isSolo
                                                  ? 'bg-amber-500 text-white border-amber-600'
                                                  : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-800'
                                              }`}
                                            >
                                              S
                                            </button>
                                            <button
                                              onClick={() => onUpdateLayer(lid, { locked: !isLocked })}
                                              title={isLocked ? 'باز کردن قفل ویرایش' : 'قفل لایه (جلوگیری از تغییر تصادفی)'}
                                              className={`p-0.5 rounded transition ${
                                                isLocked
                                                  ? 'bg-slate-800 text-white'
                                                  : 'text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700'
                                              }`}
                                            >
                                              {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                                            </button>
                                            {grp.id === 'roads' && (
                                              <button
                                                disabled={isLocked}
                                                onClick={() => onSetDrawLayerId(lid)}
                                                title={isDraw ? 'لایه فعال برای رسم معبر جدید' : 'انتخاب به‌عنوان لایه رسم معابر جدید'}
                                                className={`p-1 rounded-lg transition disabled:opacity-35 ${
                                                  isDraw
                                                    ? 'bg-violet-600 text-white'
                                                    : 'text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700'
                                                }`}
                                              >
                                                <PenTool className="w-3 h-3" />
                                              </button>
                                            )}
                                            <button
                                              onClick={() => onUpdateLayer(lid, { visible: !lay.visible })}
                                              title={lay.visible ? 'مخفی کردن نمایش روی نقشه' : 'نمایش روی نقشه'}
                                              className={`p-1 rounded-lg transition ${
                                                lay.visible
                                                  ? 'text-neutral-700 hover:bg-neutral-100'
                                                  : 'bg-neutral-200 text-neutral-500'
                                              }`}
                                            >
                                              {lay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                                            </button>
                                            <button
                                              onClick={() => onUpdateLayer(lid, { activeInSim: !lay.activeInSim })}
                                              title={
                                                lay.activeInSim
                                                  ? 'این لایه در مسیریابی و شبیه‌سازی لحاظ می‌شود (برای حذف از شبکه کلیک کنید)'
                                                  : 'خارج از شبکه شبیه‌سازی است (برای فعال‌سازی کلیک کنید)'
                                              }
                                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg text-[9px] font-bold border transition ${
                                                lay.activeInSim
                                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                                  : 'bg-slate-100 text-slate-500 border-slate-300 hover:bg-slate-200'
                                              }`}
                                            >
                                              <Power className="w-2.5 h-2.5" />
                                              {lay.activeInSim ? 'در شبکه' : 'خارج'}
                                            </button>
                                            {!lay.isDefault && !isLocked && (
                                              <button
                                                onClick={() => onDeleteLayer(lid)}
                                                title="حذف لایه سفارشی"
                                                className="p-1 text-neutral-400 hover:text-red-600"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                              </button>
                                            )}
                                          </div>
                                          <div className="flex items-center justify-between gap-2 text-[9.5px] text-neutral-500 tabular-nums">
                                            <div className="flex items-center gap-2">
                                              {sc !== null ? (
                                                <span className="font-bold text-slate-700">{sc} عنصر</span>
                                              ) : (
                                                <>
                                                  <span>{stats.edgeCount} معبر</span>
                                                  <span className={stats.vehicleCount > 0 ? 'text-blue-700 font-bold' : ''}>
                                                    {stats.vehicleCount} خودرو
                                                  </span>
                                                  {stats.vehicleCount > 0 && <span>{stats.avgSpeedKmh} km/h</span>}
                                                </>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1 w-20" dir="ltr">
                                              <input
                                                type="range"
                                                min={0.2}
                                                max={1}
                                                step={0.05}
                                                value={lay.opacity}
                                                onChange={(e) => onUpdateLayer(lid, { opacity: Number(e.target.value) })}
                                                className="studio-range w-full"
                                                title="شفافیت لایه"
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Add New Custom Layer */}
          <div className="rounded-xl bg-neutral-50 border border-neutral-200/80 p-2 space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateLayer()}
                placeholder="نام لایه جدید (مثلاً: تونل پیشنهادی)"
                className="flex-1 min-w-0 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-blue-500"
              />
              <button
                onClick={handleCreateLayer}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1a1e21] text-white text-[11px] font-bold hover:bg-neutral-800 shrink-0"
              >
                <Plus className="w-3 h-3" />
                افزودن
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {SWATCH_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setNewColor(c)}
                  className="w-4 h-4 rounded-full border border-black/15 flex items-center justify-center"
                  style={{ backgroundColor: c }}
                >
                  {newColor === c && <Check className="w-2.5 h-2.5 text-white" />}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 4. Offline Pre-Cached Real Shiraz OpenStreetMap Datasets (No Overpass Needed!) */}
        <div className="space-y-2 pt-2 border-t border-neutral-100">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-800">
              <DownloadCloud className="w-3.5 h-3.5 text-emerald-600" />
              <span>شبکه واقعی شیراز (ذخیره دائم آفلاین)</span>
            </div>
            <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
              بدون اینترنت
            </span>
          </div>
          <p className="text-[10px] text-neutral-500 leading-relaxed">
            داده واقعی خیابان‌ها، پل‌ها، زیرگذرها و میدان‌های شیراز از OpenStreetMap یک‌بار داخل پروژه ذخیره شده و روی مرورگر (IndexedDB) کش می‌شود؛ هیچ نیازی به Overpass نیست.
          </p>

          <div className="space-y-1.5">
            {OFFLINE_SHIRAZ_DATASETS.map((ds) => {
              const active = net.id === `shiraz_real_${ds.id}`;
              return (
                <button
                  key={ds.id}
                  onClick={() => void onLoadOfflineDataset(ds.id)}
                  disabled={osmLoading}
                  className={`w-full text-right rounded-xl border px-2.5 py-2 transition disabled:opacity-60 ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white text-neutral-800 border-neutral-200 hover:bg-emerald-50 hover:border-emerald-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold">{ds.shortLabel}</span>
                    <span
                      className={`text-[9.5px] font-bold tabular-nums px-1.5 py-0.5 rounded-md ${
                        active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                      }`}
                    >
                      {ds.approxEdges} معبر · {ds.sizeLabel}
                    </span>
                  </div>
                  <div className={`text-[9.5px] mt-0.5 ${active ? 'text-emerald-50' : 'text-neutral-500'}`}>
                    {ds.description}
                  </div>
                </button>
              );
            })}
          </div>

          {osmStatus && (
            <div className="text-[10px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
              {osmStatus}
            </div>
          )}
          {osmError && (
            <div className="text-[10px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
              {osmError}
            </div>
          )}

          {/* Local GIS File Upload (also cached permanently in IndexedDB!) */}
          <button
            onClick={() => fileRef.current?.click()}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-[11px] font-semibold transition"
          >
            <FileUp className="w-3.5 h-3.5" />
            وارد کردن فایل دلخواه GeoJSON / .osm (ذخیره دائم)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".geojson,.json,.osm,.xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  onImportGisFile(f.name, reader.result);
                }
              };
              reader.readAsText(f);
              e.target.value = '';
            }}
          />

          {/* Optional Collapsed Live Overpass Fallback */}
          <details className="rounded-xl border border-neutral-200/80 bg-neutral-50 px-2.5 py-1.5 text-[10px]">
            <summary className="cursor-pointer font-semibold text-neutral-600 select-none">
              اختیاری: دریافت آنلاین مجدد از Overpass API
            </summary>
            <div className="space-y-2 pt-2">
              <select
                value={selectedPreset}
                onChange={(e) => setSelectedPreset(e.target.value)}
                className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1 text-[10.5px]"
              >
                {SHIRAZ_OSM_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="viewport">محدودهٔ فعلی نمایش روی نقشه (BBox)</option>
              </select>

              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'major', label: 'شریانی' },
                    { id: 'standard', label: 'استاندارد' },
                    { id: 'detailed', label: 'کامل' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setDetail(d.id)}
                    className={`py-1 rounded-md text-[10px] font-bold border ${
                      detail === d.id ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-neutral-600 border-neutral-200'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <button
                onClick={handleTriggerOsm}
                disabled={osmLoading}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-bold"
              >
                {osmLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <DownloadCloud className="w-3 h-3" />}
                {osmLoading ? 'در حال تلاش…' : 'تلاش آنلاین با Overpass'}
              </button>
              <a
                href={`https://overpass-turbo.eu/?Q=${encodeURIComponent(
                  buildOverpassQuery(
                    selectedPreset === 'viewport'
                      ? getViewportBBox()
                      : SHIRAZ_OSM_PRESETS.find((p) => p.id === selectedPreset) ?? SHIRAZ_OSM_PRESETS[0],
                    detail
                  )
                )}&R`}
                target="_blank"
                rel="noreferrer"
                className="block text-center text-[9.5px] text-sky-700 hover:underline"
              >
                باز کردن کوئری در Overpass Turbo
              </a>
            </div>
          </details>

          {onUpdateNetwork && (
            <>
              <MobilityToolsPanel
                net={net}
                onUpdateNetwork={onUpdateNetwork}
                onFocusPoint={onFocusPoint}
                onToast={onToast}
                onRequestTransitPick={onRequestTransitPick}
                transitPickKind={transitPickKind}
                pickedTransitPoint={pickedTransitPoint}
              />
              <SafetyPanel
                net={net}
                onUpdateNetwork={onUpdateNetwork}
                onFocusPoint={onFocusPoint}
                onToast={onToast}
                onStartBlackspotPick={onStartBlackspotPick}
              />
              <CommunityLayersPanel
                net={net}
                onUpdateNetwork={onUpdateNetwork}
                onFocusPoint={onFocusPoint}
                onToast={onToast}
                onRequestNavMapPick={onRequestNavMapPick}
                navPickRole={navPickRole}
                pickedNavPoint={pickedNavPoint}
                onApplyCalibratedDemand={onApplyCalibratedDemand}
                onOpenDriverNav={onOpenDriverNav}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
