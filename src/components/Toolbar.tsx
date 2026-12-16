import React from 'react';
import {
  Building2,
  CircleDot,
  Compass,
  CornerUpRight,
  GitBranch,
  GitMerge,
  Layers,
  MousePointer2,
  PlusSquare,
  RotateCw,
  Route,
  Split,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  LAND_USE_META,
  MEDIAN_STYLE_META,
  ROAD_CLASS_META,
  type ElevationLevel,
  type InterchangeTool,
  type LandUseType,
  type RoadBuildOptions,
  type RoadClass,
  type ToolMode,
} from '../sim/types';

interface ToolbarProps {
  tool: ToolMode;
  onSelectTool: (t: ToolMode) => void;
  roadOpts: RoadBuildOptions;
  onChangeRoadOpts: (patch: Partial<RoadBuildOptions>) => void;
  interchangeTool: InterchangeTool;
  onSelectInterchange: (k: InterchangeTool) => void;
  buildingType: LandUseType;
  onSelectBuildingType: (b: LandUseType) => void;
  isSignalEditorOpen: boolean;
}

const TOOLS: Array<{ id: ToolMode; label: string; key: string; icon: React.ReactNode }> = [
  { id: 'select', label: 'انتخاب', key: 'V', icon: <MousePointer2 className="w-4 h-4" /> },
  { id: 'road', label: 'رسم معبر', key: 'R', icon: <Route className="w-4 h-4" /> },
  { id: 'lane', label: 'لاین‌ها', key: 'L', icon: <PlusSquare className="w-4 h-4" /> },
  { id: 'interchange', label: 'اصلاح هندسی', key: 'J', icon: <Layers className="w-4 h-4" /> },
  { id: 'geometry', label: 'ابزار دقیق CAD', key: 'G', icon: <Compass className="w-4 h-4 text-emerald-600" /> },
  { id: 'building', label: 'کاربری', key: 'B', icon: <Building2 className="w-4 h-4" /> },
  { id: 'injector', label: 'تزریق ترافیک', key: 'T', icon: <Zap className="w-4 h-4" /> },
  { id: 'bulldoze', label: 'حذف', key: 'X', icon: <Trash2 className="w-4 h-4" /> },
];

const ROAD_CLASSES: RoadClass[] = [
  'local',
  'collector',
  'arterial',
  'expressway',
  'service',
  'bypass',
  'ramp_off',
  'ramp_on',
  'ramp',
];

const INTERCHANGES: Array<{ id: InterchangeTool; label: string; desc: string; icon: React.ReactNode }> = [
  { id: 'roundabout', label: 'میدان', desc: 'کلیک روی تقاطع', icon: <CircleDot className="w-4 h-4 text-emerald-600" /> },
  { id: 'diamond', label: 'روگذر الماسی', desc: 'پل + ۴ رمپ', icon: <GitBranch className="w-4 h-4 text-sky-600" /> },
  { id: 'stack', label: 'چهارسطحی', desc: '۴ پل هوایی آزاد', icon: <Layers className="w-4 h-4 text-violet-600" /> },
  { id: 'slip', label: 'راست‌گرد آزاد', desc: 'رمپ گوشه', icon: <CornerUpRight className="w-4 h-4 text-amber-600" /> },
  { id: 'uturn', label: 'دوربرگردان', desc: 'قابل جابه‌جایی روی معبر', icon: <RotateCw className="w-4 h-4 text-rose-600" /> },
  { id: 'service_road', label: 'کندرو موازی', desc: 'اندازه‌گذاری دقیق فاصله و رمپ', icon: <Split className="w-4 h-4 text-cyan-600" /> },
  { id: 'bypass', label: 'کنارگذر سریع', desc: 'طراحی و فاصله‌گذاری دقیق', icon: <GitMerge className="w-4 h-4 text-indigo-600" /> },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  tool,
  onSelectTool,
  roadOpts,
  onChangeRoadOpts,
  interchangeTool,
  onSelectInterchange,
  buildingType,
  onSelectBuildingType,
  isSignalEditorOpen,
}) => {
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 pointer-events-none max-w-[97vw]">
      {!isSignalEditorOpen && tool === 'road' && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl px-3 py-2 shadow-pill pointer-events-auto text-xs max-w-[95vw]">
          <div className="flex flex-wrap items-center justify-center gap-1">
            {ROAD_CLASSES.map((rc) => (
              <button
                key={rc}
                onClick={() => {
                  const m = ROAD_CLASS_META[rc];
                  onChangeRoadOpts({
                    roadClass: rc,
                    lanesForward: m.defaultFwd,
                    lanesBackward: m.defaultBwd,
                    laneWidth: m.laneWidth,
                    speedLimit: m.speedLimit,
                    median: m.median,
                    medianStyle: m.medianStyle,
                    medianWidth: MEDIAN_STYLE_META[m.medianStyle].defaultWidth,
                  });
                }}
                title={ROAD_CLASS_META[rc].label}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition ${
                  roadOpts.roadClass === rc
                    ? 'bg-[#1a1e21] text-white'
                    : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                }`}
              >
                {ROAD_CLASS_META[rc].shortLabel}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-neutral-200 hidden sm:block" />

          <div className="flex items-center gap-1">
            <span className="text-[11px] text-neutral-500 font-semibold ml-0.5">ارتفاع:</span>
            {([-1, 0, 1, 2] as ElevationLevel[]).map((ev) => (
              <button
                key={ev}
                onClick={() => onChangeRoadOpts({ elevation: ev })}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition tabular-nums ${
                  roadOpts.elevation === ev
                    ? 'bg-[#54a5b8] text-white'
                    : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                }`}
                title="کلید Q / E برای تغییر ارتفاع"
              >
                {ev === -1 ? 'زیرگذر' : ev === 0 ? 'هم‌سطح' : `پل ${ev}`}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-neutral-200 hidden sm:block" />

          {(() => {
            const effLaneW = roadOpts.laneWidth ?? ROAD_CLASS_META[roadOpts.roadClass].laneWidth;
            const effMedW = roadOpts.median && roadOpts.medianStyle !== 'none' && roadOpts.medianStyle !== 'double_yellow' ? roadOpts.medianWidth : 0;
            const totalW = (roadOpts.lanesForward + roadOpts.lanesBackward) * effLaneW + effMedW;
            return (
              <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-semibold text-neutral-700">
                <div className="flex items-center gap-1" dir="ltr" title="تعداد لاین رفت">
                  <span className="text-[10px] text-neutral-500">F</span>
                  <button
                    onClick={() => onChangeRoadOpts({ lanesForward: Math.max(1, roadOpts.lanesForward - 1) })}
                    className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold"
                  >
                    -
                  </button>
                  <span className="font-extrabold tabular-nums w-3 text-center">{roadOpts.lanesForward}</span>
                  <button
                    onClick={() => onChangeRoadOpts({ lanesForward: Math.min(6, roadOpts.lanesForward + 1) })}
                    className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold"
                  >
                    +
                  </button>
                </div>
                <div className="flex items-center gap-1" dir="ltr" title="تعداد لاین برگشت">
                  <span className="text-[10px] text-neutral-500">B</span>
                  <button
                    onClick={() => onChangeRoadOpts({ lanesBackward: Math.max(0, roadOpts.lanesBackward - 1) })}
                    className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold"
                  >
                    -
                  </button>
                  <span className="font-extrabold tabular-nums w-3 text-center">{roadOpts.lanesBackward}</span>
                  <button
                    onClick={() => onChangeRoadOpts({ lanesBackward: Math.min(6, roadOpts.lanesBackward + 1) })}
                    className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold"
                  >
                    +
                  </button>
                </div>
                <label className="flex items-center gap-1">
                  <span className="text-[10px] text-neutral-500">عرض لاین:</span>
                  <input
                    type="number"
                    min={1.0}
                    max={15.0}
                    step={0.1}
                    value={effLaneW}
                    dir="ltr"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) onChangeRoadOpts({ laneWidth: Math.max(1.0, Math.min(15.0, v)) });
                    }}
                    className="w-14 px-1.5 py-0.5 rounded-lg border border-neutral-300 bg-white text-[11px] font-bold text-center tabular-nums outline-none focus:border-emerald-600"
                  />
                  <span className="text-[9.5px] text-neutral-400">m</span>
                </label>
                <label className="flex items-center gap-1">
                  <span className="text-[10px] text-neutral-500">رفوژ:</span>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={roadOpts.medianWidth}
                    dir="ltr"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      const cl = Math.max(0, Math.min(25, v));
                      onChangeRoadOpts({
                        medianWidth: cl,
                        median: cl > 0.05,
                        medianStyle: cl <= 0.05 ? 'none' : roadOpts.medianStyle === 'none' || roadOpts.medianStyle === 'double_yellow' ? 'concrete' : roadOpts.medianStyle,
                      });
                    }}
                    className="w-12 px-1.5 py-0.5 rounded-lg border border-neutral-300 bg-white text-[11px] font-bold text-center tabular-nums outline-none focus:border-emerald-600"
                  />
                  <span className="text-[9.5px] text-neutral-400">m</span>
                </label>
                <span dir="ltr" className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-extrabold text-[10.5px] tabular-nums">
                  {totalW.toFixed(1)} m
                </span>
              </div>
            );
          })()}
        </div>
      )}

      {!isSignalEditorOpen && tool === 'lane' && (
        <div className="bg-white/95 backdrop-blur-md border border-black/10 rounded-xl px-4 py-1.5 shadow-pill pointer-events-auto text-xs font-semibold text-neutral-700">
          روی هر معبر <span className="text-emerald-700 font-bold">چپ‌کلیک</span> کنید تا یک لاین اضافه شود ·{' '}
          <span className="text-rose-700 font-bold">راست‌کلیک</span> یا Alt+کلیک برای کاهش لاین
        </div>
      )}

      {!isSignalEditorOpen && tool === 'interchange' && (
        <div className="flex flex-wrap items-center justify-center gap-1 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl p-1.5 shadow-pill pointer-events-auto max-w-[95vw]">
          {INTERCHANGES.map((ic) => (
            <button
              key={ic.id}
              onClick={() => onSelectInterchange(ic.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-right transition border ${
                interchangeTool === ic.id
                  ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                  : 'bg-neutral-50 text-neutral-800 border-transparent hover:bg-neutral-100'
              }`}
            >
              {ic.icon}
              <div>
                <div className="text-[11px] font-bold leading-tight whitespace-nowrap">{ic.label}</div>
                <div
                  className={`text-[9px] whitespace-nowrap ${
                    interchangeTool === ic.id ? 'text-neutral-300' : 'text-neutral-500'
                  }`}
                >
                  {ic.desc}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {!isSignalEditorOpen && tool === 'building' && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl p-1.5 shadow-pill pointer-events-auto">
          {(Object.keys(LAND_USE_META) as LandUseType[]).map((bt) => {
            const meta = LAND_USE_META[bt];
            const active = buildingType === bt;
            return (
              <button
                key={bt}
                onClick={() => onSelectBuildingType(bt)}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-bold transition border ${
                  active
                    ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                    : 'bg-neutral-50 text-neutral-700 border-transparent hover:bg-neutral-100'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded shadow-sm border border-black/15"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      {!isSignalEditorOpen && tool === 'injector' && (
        <div className="bg-white/95 backdrop-blur-md border border-black/10 rounded-xl px-4 py-1.5 shadow-pill pointer-events-auto text-xs font-semibold text-neutral-700">
          روی هر بخش از معبر کلیک کنید تا نقطه <span className="text-blue-700 font-bold">تزریق جریان ترافیک</span> اضافه شود
        </div>
      )}

      <div className="flex items-center gap-1 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl p-1.5 shadow-hud pointer-events-auto">
        {TOOLS.map((t) => {
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onSelectTool(t.id)}
              title={`${t.label} (${t.key})`}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                active
                  ? t.id === 'bulldoze'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'bg-[#1a1e21] text-white shadow-sm'
                  : 'text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {t.icon}
              <span className="hidden sm:inline">{t.label}</span>
              <span
                className={`hidden md:inline text-[9.5px] px-1 rounded ${
                  active ? 'bg-white/20 text-white' : 'bg-neutral-200/70 text-neutral-500'
                }`}
              >
                {t.key}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
