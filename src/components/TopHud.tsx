import React, { useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Download,
  Droplets,
  Eye,
  HelpCircle,
  Map,
  Pause,
  Play,
  Redo2,
  Ruler,
  Tag,
  Undo2,
  Upload,
  Camera,
  RotateCcw,
  FileJson,
  Globe,
  Layers,
  Navigation,
  Building2,
  GitCompare,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  DEMAND_PRESET_META,
  DRIVER_BEHAVIOR_META,
  type DemandPreset,
  type DriverBehavior,
  type DriverMix,
  type OrgRoleId,
  type SimMetrics,
  type UiViewLevel,
  type ViewOptions,
} from '../sim/types';
import { SCENARIO_CATALOG } from '../sim/shirazData';
import { LOS_STYLE } from '../utils/format';

interface TopHudProps {
  scenarioId: string;
  onSelectScenario: (id: string) => void;
  onResetScenario: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  simSpeed: number;
  onSetSpeed: (s: number) => void;
  demandPreset: DemandPreset;
  demandMultiplier: number;
  driverMix: DriverMix;
  onSetDriverMix: (mix: DriverMix) => void;
  onSetDemandPreset: (preset: DemandPreset) => void;
  onSetDemandMultiplier: (val: number) => void;
  metrics: SimMetrics;
  view: ViewOptions;
  onToggleView: <K extends keyof ViewOptions>(key: K, val?: ViewOptions[K]) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  showAnalytics: boolean;
  onToggleAnalytics: () => void;
  showLayers: boolean;
  onToggleLayers: () => void;
  showDriverNav?: boolean;
  onOpenDriverNav?: () => void;
  showCompliance?: boolean;
  onOpenCompliance?: () => void;
  showGovernance?: boolean;
  onOpenGovernance?: () => void;
  activeRoleLabel?: string;
  showOpsLab?: boolean;
  onOpenOpsLab?: () => void;
  onOpenTisFinance?: () => void;
  onOpenFacilities?: () => void;
  onOpenGradeLoops?: () => void;
  onOpenSecurityAdmin?: () => void;
  onOpenPricingAcademic?: () => void;
  onOpenUrbanFriction?: () => void;
  onOpenFireResponse?: () => void;
  onOpenProcessCatalog?: () => void;
  crisisAlertCount?: number;
  onOpenPortalEntry?: () => void;
  onOpenPalette?: () => void;
  activeRoleId?: OrgRoleId;
  uiViewLevel?: UiViewLevel;
  onExportJson: () => void;
  onExportGeoJson: () => void;
  onExportPng: () => void;
  onImportJson: (text: string) => void;
  onShowHelp: () => void;
}

export const TopHud: React.FC<TopHudProps> = ({
  scenarioId,
  onSelectScenario,
  onResetScenario,
  isPlaying,
  onTogglePlay,
  simSpeed,
  onSetSpeed,
  demandPreset,
  demandMultiplier,
  driverMix,
  onSetDriverMix,
  onSetDemandPreset,
  onSetDemandMultiplier,
  metrics,
  view,
  onToggleView,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  showAnalytics,
  onToggleAnalytics,
  showLayers,
  onToggleLayers,
  showDriverNav = false,
  onOpenDriverNav,
  showCompliance = false,
  onOpenCompliance,
  showGovernance = false,
  onOpenGovernance,
  activeRoleLabel,
  showOpsLab = false,
  onOpenOpsLab,
  onOpenTisFinance,
  onOpenFacilities,
  onOpenGradeLoops,
  onOpenSecurityAdmin,
  onOpenPricingAcademic,
  onOpenUrbanFriction,
  onOpenFireResponse,
  onOpenProcessCatalog,
  crisisAlertCount = 0,
  onOpenPortalEntry,
  onOpenPalette,
  activeRoleId = 'deputy',
  uiViewLevel = 'engineering',
  onExportJson,
  onExportGeoJson,
  onExportPng,
  onImportJson,
  onShowHelp,
}) => {
  const [menuOpen, setMenuOpen] = useState<'none' | 'demand' | 'export'>('none');
  const [showAllTools, setShowAllTools] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const losStyle = LOS_STYLE[metrics.overallLos];
  const isCompactExec = uiViewLevel === 'executive' && !showAllTools;
  const showEngineeringStrip = showAllTools || uiViewLevel === 'engineering';
  const showComplianceBtn =
    showAllTools ||
    uiViewLevel === 'engineering' ||
    ['freight_org', 'police', 'control_center', 'field_inspector'].includes(activeRoleId);
  const showTisBtn =
    showAllTools ||
    uiViewLevel === 'engineering' ||
    ['studies_dir', 'freight_org', 'deputy'].includes(activeRoleId);

  return (
    <div className="fixed top-2 inset-x-2 sm:top-3 sm:inset-x-3 z-30 flex flex-wrap items-start justify-between gap-1.5 sm:gap-2 pointer-events-none safe-top">
      {/* Right (RTL Start): Brand Mark + Scenario + Undo/Redo */}
      <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto max-w-full">
        <div className="flex items-center gap-1.5 sm:gap-2.5 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 shadow-pill max-w-[calc(100vw-1rem)]">
          <div className="flex items-center gap-1.5 select-none shrink-0">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" fill="none" stroke="#1a1e21" strokeWidth="3.2" />
              <circle cx="12" cy="12" r="3.4" fill="#66c03b" />
            </svg>
            <span className="font-extrabold text-[13px] sm:text-[15px] tracking-tight text-[#1a1e21]">
              شیرازترافیک
            </span>
          </div>
          <div className="h-4 w-px bg-neutral-200 shrink-0" />
          <select
            value={scenarioId}
            onChange={(e) => onSelectScenario(e.target.value)}
            className="text-[11px] sm:text-xs font-semibold text-neutral-700 bg-transparent outline-none cursor-pointer max-w-[125px] sm:max-w-[160px] truncate"
            title="انتخاب سناریوی نقشه شیراز"
          >
            {SCENARIO_CATALOG.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            onClick={onResetScenario}
            title="بازنشانی سناریو"
            className="p-1 rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-0.5 bg-white/95 backdrop-blur-md border border-black/10 rounded-xl p-1 shadow-pill">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="واگرد (Ctrl+Z)"
            className="p-1.5 rounded-lg text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 transition"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="ازنو (Ctrl+Y)"
            className="p-1.5 rounded-lg text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 transition"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center: Compact Live Simulation Bar */}
      <div className="hidden md:flex items-center gap-2 bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl px-2.5 py-1.5 shadow-pill pointer-events-auto relative">
        <button
          onClick={onTogglePlay}
          className={`flex items-center justify-center w-8 h-8 rounded-xl transition ${
            isPlaying
              ? 'bg-[#1a1e21] text-white hover:bg-neutral-800'
              : 'bg-[#66c03b] text-white hover:bg-[#57ab2f]'
          }`}
          title={isPlaying ? 'توقف (Space)' : 'شروع شبیه‌سازی (Space)'}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 mr-0.5" />}
        </button>

        <div className="flex items-center bg-neutral-100 rounded-lg p-0.5 text-[11px] font-bold tabular-nums" dir="ltr">
          {[0.5, 1, 2, 4].map((spd) => (
            <button
              key={spd}
              onClick={() => onSetSpeed(spd)}
              className={`px-1.5 py-0.5 rounded-md transition ${
                simSpeed === spd ? 'bg-white text-[#1a1e21] shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              {spd}×
            </button>
          ))}
        </div>

        <div className="h-5 w-px bg-neutral-200 mx-0.5" />

        <div className="flex items-center gap-2.5 text-[11.5px] px-1 tabular-nums">
          <div className="flex items-center gap-1 text-neutral-600">
            <span className="font-bold text-[#1a1e21]">{metrics.activeVehicles}</span>
            <span>خودرو</span>
          </div>
          <div className="flex items-center gap-1 text-neutral-600">
            <span className="font-bold text-[#1a1e21]">{metrics.avgSpeedKmh}</span>
            <span>km/h</span>
          </div>
          <div className="flex items-center gap-1 text-neutral-600">
            <span className="font-bold text-[#1a1e21]">{metrics.avgDelaySec}s</span>
            <span>تأخیر</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold border ${losStyle.bg} ${losStyle.text} ${losStyle.border}`}
            title={losStyle.desc}
          >
            LOS {metrics.overallLos}
          </span>
        </div>

        <div className="h-5 w-px bg-neutral-200 mx-0.5" />

        {/* Demand + Driver Behavior Popover */}
        <div className="relative">
          <button
            onClick={() => setMenuOpen(menuOpen === 'demand' ? 'none' : 'demand')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50 text-blue-800 border border-blue-200/80 text-[11px] font-bold hover:bg-blue-100 transition"
          >
            <Activity className="w-3.5 h-3.5" />
            {DEMAND_PRESET_META[demandPreset].label}
          </button>

          {menuOpen === 'demand' && (
            <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 w-72 rounded-2xl bg-white border border-black/10 shadow-hud p-3 space-y-3 z-50 max-h-[75vh] overflow-y-auto studio-scroll">
              <div>
                <div className="text-xs font-bold text-neutral-800 mb-1.5">الگوی تقاضا و تزریق ترافیک</div>
                <div className="grid grid-cols-2 gap-1">
                  {(['morning', 'midday', 'evening', 'peak_crisis'] as DemandPreset[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => onSetDemandPreset(p)}
                      className={`text-right px-2 py-1.5 rounded-xl text-[11px] font-bold transition border ${
                        demandPreset === p
                          ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                          : 'bg-neutral-50 text-neutral-700 border-transparent hover:bg-neutral-100'
                      }`}
                    >
                      {DEMAND_PRESET_META[p].label}
                    </button>
                  ))}
                </div>
                <div className="pt-2">
                  <div className="flex justify-between text-[10.5px] font-semibold text-neutral-600 mb-1">
                    <span>ضریب شدت ترافیک</span>
                    <span className="tabular-nums font-bold text-neutral-900">{demandMultiplier.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    value={demandMultiplier}
                    onChange={(e) => onSetDemandMultiplier(Number(e.target.value))}
                    className="studio-range w-full"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-neutral-100 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-800">رفتار راننده‌ها</span>
                  <button
                    onClick={() =>
                      onSetDriverMix({
                        cautious: 0.08,
                        normal: 0.22,
                        impatient: 0.26,
                        reckless: 0.24,
                        rule_breaker: 0.2,
                      })
                    }
                    className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full hover:bg-rose-100"
                  >
                    حالت آشوب!
                  </button>
                </div>
                {(Object.keys(DRIVER_BEHAVIOR_META) as DriverBehavior[]).map((bk) => {
                  const meta = DRIVER_BEHAVIOR_META[bk];
                  return (
                    <div key={bk} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="flex items-center gap-1.5 font-semibold text-neutral-700">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: meta.color }} />
                          {meta.label}
                        </span>
                        <span className="tabular-nums font-bold">{Math.round(driverMix[bk] * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={driverMix[bk]}
                        onChange={(e) => {
                          onSetDriverMix({ ...driverMix, [bk]: Number(e.target.value) });
                        }}
                        className="studio-range w-full"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Left (RTL End): Scrollable Mobile Tool Strip + Non-Clipped Actions (Export / Help) */}
      <div className="flex items-center gap-1.5 pointer-events-auto relative max-w-[calc(100vw-1rem)]">
        <div className="flex items-center gap-1.5 flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible no-scrollbar py-0.5 min-w-0">
        {uiViewLevel !== 'engineering' && (
          <button
            onClick={() => setShowAllTools((v) => !v)}
            className="shrink-0 px-2 py-2 rounded-xl border text-[10px] font-bold shadow-pill transition bg-white/95 text-slate-600 border-black/10 hover:bg-slate-100"
            title="نمایش موقت همه ابزارهای مهندسی یا بازگشت به نمای نقش‌محور"
          >
            {showAllTools ? 'نمای ساده' : 'همه ابزارها'}
          </button>
        )}

        {showEngineeringStrip && (
        <div className="shrink-0 flex items-center gap-0.5 bg-white/95 backdrop-blur-md border border-black/10 rounded-xl p-1 shadow-pill">
          <button
            onClick={() => onToggleView('showHeatmap')}
            title="هیت‌مپ ترافیک و سطح سرویس (LOS)"
            className={`p-1.5 rounded-lg transition ${
              view.showHeatmap ? 'bg-amber-500 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Activity className="w-4 h-4" />
          </button>
          <button
            onClick={() => onToggleView('showBehaviorRings')}
            title="نمایش حلقه رنگی رفتار راننده‌ها (محتاط تا قانون‌گریز)"
            className={`p-1.5 rounded-lg transition ${
              view.showBehaviorRings ? 'bg-rose-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Eye className="w-4 h-4" />
          </button>
          <button
            onClick={() => onToggleView('showOsmUnderlay')}
            title="زیرلایه نقشه واقعی شیراز (نیازمند اینترنت)"
            className={`p-1.5 rounded-lg transition ${
              view.showOsmUnderlay ? 'bg-sky-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Map className="w-4 h-4" />
          </button>
          <button
            onClick={() => onToggleView('showRiverWater')}
            title="رودخانه خشک: حالت پرآب / خشک"
            className={`p-1.5 rounded-lg transition ${
              view.showRiverWater ? 'bg-[#3cbbe6] text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Droplets className="w-4 h-4" />
          </button>
          <button
            onClick={() => onToggleView('showLabels')}
            title="نمایش نام معابر و محلات شیراز"
            className={`p-1.5 rounded-lg transition ${
              view.showLabels ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Tag className="w-4 h-4" />
          </button>
          <button
            onClick={() => onToggleView('showDimensions', !(view.showDimensions ?? true))}
            title="نمایش اندازه‌گذاری‌های دقیق مهندسی (فاصله و عرض رمپ‌ها)"
            className={`p-1.5 rounded-lg transition ${
              (view.showDimensions ?? true) ? 'bg-[#0f766e] text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <Ruler className="w-4 h-4" />
          </button>
        </div>
        )}

        {onOpenDriverNav && !isCompactExec && (
          <button
            onClick={onOpenDriverNav}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
              showDriverNav
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-900 text-white border-slate-800 hover:bg-slate-800'
            }`}
            title="باز کردن سریع مسیریاب راننده، هشدارها و تنظیمات صوتی"
          >
            <Navigation className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">مسیریاب</span>
          </button>
        )}

        {onOpenCompliance && showComplianceBtn && (
          <button
            onClick={onOpenCompliance}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
              showCompliance
                ? 'bg-indigo-700 text-white border-indigo-700'
                : 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
            }`}
            title="پایش پروانه دیجیتال، بازرسی خطوط و توقف تصادفی خودروهای باری"
          >
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
            <span className="hidden sm:inline">پایش و بار</span>
          </button>
        )}

        {onOpenGovernance && (
          <button
            onClick={onOpenGovernance}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
              showGovernance
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200'
            }`}
            title="مرکز راهبری معاونت (نقش‌ها، CityPack قابل ویرایش، پایش تصادفات رسمی/بدون کروکی و هشدار پلاک مرکز کنترل)"
          >
            <Building2 className={`w-4 h-4 ${showGovernance ? 'text-sky-300' : 'text-sky-700'}`} />
            <span className="hidden sm:inline">{activeRoleLabel ? `راهبری · ${activeRoleLabel}` : 'راهبری'}</span>
          </button>
        )}

        {onOpenOpsLab && (
          <button
            onClick={onOpenOpsLab}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
              showOpsLab
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
            }`}
            title="آزمایشگاه عملیات: ماتریس آب‌گرفتگی و زیرگذر، کارت تغییر A/B و کالیبراسیون پیک BPR"
          >
            <GitCompare className={`w-4 h-4 ${showOpsLab ? 'text-emerald-200' : 'text-emerald-700'}`} />
            <span className="hidden sm:inline">بحران و A/B</span>
          </button>
        )}

        {onOpenTisFinance && showTisBtn && !isCompactExec && (
          <button
            onClick={onOpenTisFinance}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100"
            title="مطالعه ترافیک‌زایی (TIS قبل/بعد) و چرخه پرداخت/تمدید/تسویه مجوزهای بار"
          >
            <span className="hidden sm:inline">TIS و مالی</span>
            <span className="sm:hidden">TIS</span>
          </button>
        )}

        {onOpenFacilities && !isCompactExec && (
          <button
            onClick={onOpenFacilities}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-cyan-50 text-cyan-950 border-cyan-300 hover:bg-cyan-100"
            title="مدیریت مراکز معاینه فنی، جایگاه‌های سوخت/CNG/EV، پارکینگ Park & Ride و باسکول WIM"
          >
            <span className="hidden sm:inline">معاینه و سوخت</span>
            <span className="sm:hidden">CNG</span>
          </button>
        )}

        {onOpenGradeLoops && !isCompactExec && (
          <button
            onClick={onOpenGradeLoops}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-violet-50 text-violet-950 border-violet-300 hover:bg-violet-100"
            title="مدیریت لوپ، رمپ و سازه‌های زیرگذر/روگذر/تونل/پل + پلان اجرایی"
          >
            <span className="hidden sm:inline">لوپ و سازه</span>
            <span className="sm:hidden">لوپ</span>
          </button>
        )}

        {onOpenSecurityAdmin && !isCompactExec && (
          <button
            onClick={onOpenSecurityAdmin}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100"
            title="مرکز امنیت، لاگ‌های قابل اقدام، مدیریت کاربران و بازیابی رمز عبور"
          >
            <span className="hidden sm:inline">امنیت و لاگ</span>
            <span className="sm:hidden">لاگ</span>
          </button>
        )}

        {onOpenProcessCatalog && (
          <button onClick={onOpenProcessCatalog} className="shrink-0 min-h-[44px] px-3 rounded-xl border border-sky-300 bg-sky-50 text-sky-950 text-xs font-bold shadow-pill">فرایندهای نمونه</button>
        )}
        {onOpenFireResponse && (
          <button onClick={onOpenFireResponse} className="shrink-0 min-h-[44px] px-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-950 text-xs font-bold shadow-pill" title="آتش‌نشانی و ایمنی · نمونه آزمایشی">
            🚒 آتش‌نشانی
          </button>
        )}

        {onOpenUrbanFriction && crisisAlertCount > 0 && (
          <button
            onClick={onOpenUrbanFriction}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-extrabold shadow-pill transition bg-rose-700 text-white border-rose-800 hover:bg-rose-800 animate-pulse"
            title="وضعیت بحران فعال است — مشاهده معابر مسدود و پارکینگ‌های امن رایگان"
          >
            ⚠️ بحران ({crisisAlertCount})
          </button>
        )}

        {onOpenUrbanFriction && !isCompactExec && (
          <button
            onClick={onOpenUrbanFriction}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-orange-50 text-orange-950 border-orange-300 hover:bg-orange-100"
            title="مدیریت سد معبر بارفروشان، اشغال پیاده‌راه، پارک دوبل مراکز درمانی و گیت کوچه‌ها"
          >
            <span className="hidden sm:inline">سد معبر</span>
            <span className="sm:hidden">معارضه</span>
          </button>
        )}

        {onOpenPricingAcademic && !isCompactExec && (
          <button
            onClick={onOpenPricingAcademic}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-indigo-50 text-indigo-950 border-indigo-300 hover:bg-indigo-100"
            title="پنل نرخ‌گذاری مدیر، پورتال دانشجویان/اساتید، Rate Limit و صف آفلاین"
          >
            <span className="hidden sm:inline">نرخ و دانشگاه</span>
            <span className="sm:hidden">نرخ</span>
          </button>
        )}

        {onOpenPortalEntry && (
          <button
            onClick={onOpenPortalEntry}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-slate-900 text-white border-slate-900 hover:bg-slate-800"
            title="انتخاب درگاه: مسیریاب عمومی بدون ورود یا ورود سازمانی"
          >
            <span className="hidden sm:inline">درگاه / ورود</span>
            <span className="sm:hidden">ورود</span>
          </button>
        )}

        {onOpenPalette && (
          <button
            onClick={onOpenPalette}
            className="shrink-0 flex items-center gap-1 px-2 py-2 rounded-xl border text-xs font-bold shadow-pill transition bg-white/95 text-slate-700 border-black/10 hover:bg-slate-100"
            title="جستجوی فرمان سریع (Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[10px] font-mono text-slate-400">Ctrl+K</span>
          </button>
        )}

        <button
          onClick={onToggleLayers}
          className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
            showLayers
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white/95 backdrop-blur-md text-neutral-800 border-black/10 hover:bg-neutral-50'
          }`}
          title="لایه‌بندی، رنگ‌بندی، فعال/غیرفعال‌سازی در شبکه و دریافت نقشه واقعی شیراز (OSM)"
        >
          <Layers className="w-4 h-4" />
          <span className="hidden sm:inline">لایه‌ها</span>
        </button>

        <button
          onClick={onToggleAnalytics}
          className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-pill transition ${
            showAnalytics
              ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
              : 'bg-white/95 backdrop-blur-md text-neutral-800 border-black/10 hover:bg-neutral-50'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span className="hidden sm:inline">تحلیل</span>
        </button>
        </div>

        <div className="relative shrink-0">
          <button
            onClick={() => setMenuOpen(menuOpen === 'export' ? 'none' : 'export')}
            title="ذخیره و خروجی"
            className="p-2 rounded-xl bg-white/95 backdrop-blur-md border border-black/10 text-neutral-700 hover:bg-neutral-50 shadow-pill transition"
          >
            <Download className="w-4 h-4" />
          </button>
          {menuOpen === 'export' && (
            <div className="absolute top-full mt-2 left-0 w-52 rounded-2xl bg-white border border-black/10 shadow-hud p-2 space-y-1 z-50 text-xs">
              <button
                onClick={() => {
                  onExportJson();
                  setMenuOpen('none');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-neutral-100 text-neutral-800 font-semibold"
              >
                <FileJson className="w-4 h-4 text-emerald-600" />
                ذخیره پروژه (JSON)
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-neutral-100 text-neutral-800 font-semibold"
              >
                <Upload className="w-4 h-4 text-blue-600" />
                بارگذاری پروژه (JSON)
              </button>
              <button
                onClick={() => {
                  onExportGeoJson();
                  setMenuOpen('none');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-neutral-100 text-neutral-800 font-semibold"
              >
                <Globe className="w-4 h-4 text-violet-600" />
                خروجی GIS (GeoJSON)
              </button>
              <button
                onClick={() => {
                  onExportPng();
                  setMenuOpen('none');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-neutral-100 text-neutral-800 font-semibold"
              >
                <Camera className="w-4 h-4 text-amber-600" />
                تصویر نقشه (PNG)
              </button>
              {view.showOsmUnderlay && (
                <div className="px-3 pt-2 pb-1 border-t border-neutral-100">
                  <div className="flex justify-between text-[10.5px] text-neutral-500 mb-1">
                    <span>شفافیت زیرلایه واقعی</span>
                    <span>{Math.round(view.osmOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.85}
                    step={0.05}
                    value={view.osmOpacity}
                    onChange={(e) => onToggleView('osmOpacity', Number(e.target.value))}
                    className="studio-range w-full"
                  />
                </div>
              )}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') onImportJson(reader.result);
              };
              reader.readAsText(f);
              e.target.value = '';
              setMenuOpen('none');
            }}
          />
        </div>

        <button
          onClick={onShowHelp}
          title="راهنمای سریع و میانبرها"
          className="p-2 rounded-xl bg-white/95 backdrop-blur-md border border-black/10 text-neutral-600 hover:bg-neutral-50 shadow-pill transition"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
