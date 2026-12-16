import React, { useState } from 'react';
import {
  Ban,
  Bus,
  FlipHorizontal,
  GitMerge,
  Link2,
  Maximize2,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Spline,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import {
  LAND_USE_META,
  MEDIAN_STYLE_META,
  ROAD_CLASS_META,
  ROAD_MODIFIER_META,
  SAFETY_FEATURE_META,
  TRAFFIC_FURNITURE_META,
  UTURN_KIND_META,
  type ElevationLevel,
  type LandUseType,
  type MedianStyle,
  type RoadClass,
  type RoadModifierKind,
  type RoadSafetyFeatureKind,
  type RoadSegmentModifier,
  type ShirazNetwork,
  type SimMetrics,
  type TrafficFurnitureKind,
  type UTurnDirection,
  type UTurnKind,
} from '../sim/types';
import { getEdgeCurve, getEdgeMedianGap, getEdgeMedianStyle, getEdgeTotalWidth } from '../sim/geometry';
import { computeCrossSectionSummary, computeEdgeGradeInfo, findUtilityConflicts } from '../sim/scenarios';
import { createRoadIncident, isRiverbankBypassEdge } from '../sim/weather';
import { compareBusLaneRemoval, computePolygonAreaM2, type BusLaneRemovalComparison } from '../sim/safetyReports';
import { applyNoStoppingEnforcement, detectCurbTransitConflicts } from '../sim/transitOptimizer';
import { BOQ_UNIT_RATES, estimateEdgeBoq, estimateQuickWorkItem, type BoqItemKind } from '../sim/boqEstimator';
import { addAsphaltDistress, addInfraDefect, addMaintenanceLogEntry, addStreetLightFixture, compareCorridorRehab, computeEdgePci, forecastPavementLifecycle, repairEdgeAsphalt, resolveEdgeInfraDefects, type CorridorRehabComparison } from '../sim/pavementLighting';
import { ASPHALT_DISTRESS_META, type AsphaltDistressType } from '../sim/types';
import { LOS_STYLE } from '../utils/format';

interface InspectorPanelProps {
  net: ShirazNetwork;
  metrics: SimMetrics;
  selectedEdgeId: string | null;
  selectedBuildingId: string | null;
  selectedInjectorId: string | null;
  selectedUTurn: { edgeId: string; uturnId: string } | null;
  onUpdateNetwork: (mutator: (net: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onDeleteSelected: () => void;
  onStraightenEdge: (edgeId: string) => void;
  onEdgeAction: (action: 'uturn' | 'service_road' | 'bypass' | 'link_edges', edgeId: string) => void;
  onEditEngineeringGroup?: (groupId: string) => void;
  onQuickServiceAction?: (groupId: string, action: 'exit' | 'entry' | 'both' | 'sep_cut') => void;
  onDeleteEngineeringGroup?: (groupId: string) => void;
  onStartMedianPick?: (edgeId: string) => void;
  onStartTwoPointPick?: (edgeId: string, kind: 'median_cut' | 'width_override' | 'road_cut' | 'bus_bay' | 'parking_bay') => void;
  drawingPolygonBuildingId?: string | null;
  onToggleDrawPolygon?: (buildingId: string) => void;
  onOpenCurveEditor?: (edgeId: string) => void;
  onOpenExecPlan?: () => void;
  onClose: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  net,
  metrics,
  selectedEdgeId,
  selectedBuildingId,
  selectedInjectorId,
  selectedUTurn,
  onUpdateNetwork,
  onDeleteSelected,
  onStraightenEdge,
  onEdgeAction,
  onEditEngineeringGroup,
  onQuickServiceAction,
  onDeleteEngineeringGroup,
  onStartMedianPick,
  onStartTwoPointPick,
  drawingPolygonBuildingId,
  onToggleDrawPolygon,
  onOpenCurveEditor,
  onOpenExecPlan,
  onClose,
}) => {
  const [blCompare, setBlCompare] = useState<BusLaneRemovalComparison | null>(null);
  const [boqItem, setBoqItem] = useState<BoqItemKind>("plastic_bollard");
  const [boqCrews, setBoqCrews] = useState(1);
  const [rehabCmp, setRehabCmp] = useState<CorridorRehabComparison | null>(null);
  const [logPhoto, setLogPhoto] = useState("");
  if (!selectedEdgeId && !selectedBuildingId && !selectedInjectorId && !selectedUTurn) return null;

  // --- Movable, Directional, Resizable, Blockable U-Turn Opening Inspector ---
  if (selectedUTurn && net.edges[selectedUTurn.edgeId]) {
    const edge = net.edges[selectedUTurn.edgeId];
    const ut = edge.uturns?.find((u) => u.id === selectedUTurn.uturnId);
    const eCurve = getEdgeCurve(edge, net.nodes);
    const eLen = Math.max(1, eCurve?.length ?? 100);
    if (ut) {
      const openLen = ut.openingLength ?? 16;
      const uLaneW = ut.laneWidth ?? 4.5;
      const loopR = ut.loopRadius ?? 14;
      const dir: UTurnDirection = ut.direction ?? 'both';
      return (
        <div className="fixed top-[68px] right-3 z-30 w-[min(320px,calc(100vw-1.5rem))] max-h-[calc(100dvh-146px)] overflow-y-auto studio-scroll rounded-2xl bg-white/97 backdrop-blur-md border border-black/15 shadow-hud">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5 bg-[#fafaf7] sticky top-0">
            <div className="flex items-center gap-2">
              <RotateCw className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-extrabold text-[#1a1e21]">تنظیم کامل دوربرگردان</span>
            </div>
            <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3.5 space-y-3 text-xs">
            {/* Block / Unblock U-turn */}
            <button
              onClick={() =>
                onUpdateNetwork((d) => {
                  const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                  if (target) target.blocked = !target.blocked;
                })
              }
              className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl font-bold border transition ${
                ut.blocked
                  ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                  : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-red-50 hover:text-red-700'
              }`}
            >
              <Ban className="w-3.5 h-3.5" />
              {ut.blocked ? 'دوربرگردان مسدود است (کلیک برای باز کردن)' : 'مسدودسازی دوربرگردان'}
            </button>

            {/* Position along corridor (free 3%-97% or exact meters) */}
            <div className="space-y-1">
              <div className="flex justify-between items-center text-[10.5px] font-semibold text-neutral-600">
                <span>موقعیت روی معبر (متر از ابتدا)</span>
                <div className="flex items-center gap-1" dir="ltr">
                  <input
                    type="number"
                    min={0}
                    max={Math.round(eLen)}
                    step={1}
                    value={Math.round(ut.t * eLen)}
                    onChange={(e) => {
                      const m = Number(e.target.value);
                      if (Number.isFinite(m)) {
                        const nt = Math.max(0.03, Math.min(0.97, m / eLen));
                        onUpdateNetwork((d) => {
                          const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                          if (target) target.t = nt;
                        }, false);
                      }
                    }}
                    className="w-16 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums"
                  />
                  <span className="text-[10px] text-neutral-400">/{Math.round(eLen)}m</span>
                </div>
              </div>
              <input
                type="range"
                min={0.03}
                max={0.97}
                step={0.005}
                value={ut.t}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateNetwork((d) => {
                    const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                    if (target) target.t = val;
                  }, false);
                }}
                className="studio-range w-full"
              />
            </div>

            {/* Kind: all 4 types */}
            <div className="space-y-1">
              <div className="text-[10.5px] font-semibold text-neutral-600">نوع دوربرگردان</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(UTURN_KIND_META) as UTurnKind[]).map((uk) => (
                  <button
                    key={uk}
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                        if (target) target.kind = uk;
                      })
                    }
                    className={`py-1.5 px-1 rounded-xl text-[10.5px] font-bold border transition ${
                      ut.kind === uk
                        ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                        : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                    }`}
                  >
                    {UTURN_KIND_META[uk]}
                  </button>
                ))}
              </div>
            </div>

            {/* Direction control */}
            <div className="space-y-1">
              <div className="text-[10.5px] font-semibold text-neutral-600">جهت مجاز گردش</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'both', label: 'دوطرفه' },
                    { id: 'fwd_to_bwd', label: 'رفت←برگشت' },
                    { id: 'bwd_to_fwd', label: 'برگشت←رفت' },
                  ] as const
                ).map((dopt) => (
                  <button
                    key={dopt.id}
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                        if (target) target.direction = dopt.id;
                      })
                    }
                    className={`py-1.5 rounded-lg text-[9.5px] font-bold border transition ${
                      dir === dopt.id
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                    }`}
                  >
                    {dopt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exact unrestricted dimensions */}
            <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-2.5 space-y-2">
              <div className="text-[10.5px] font-bold text-neutral-800">ابعاد دقیق دوربرگردان (متر)</div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-neutral-600">طول بازشو</span>
                <input
                  type="number"
                  min={2}
                  max={200}
                  step={0.5}
                  value={openLen}
                  onChange={(e) => {
                    const v = Math.max(2, Math.min(200, Number(e.target.value) || 16));
                    onUpdateNetwork((d) => {
                      const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                      if (target) target.openingLength = v;
                    }, false);
                  }}
                  className="w-20 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums"
                  dir="ltr"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-neutral-600">عرض مسیر گردش</span>
                <input
                  type="number"
                  min={1.5}
                  max={40}
                  step={0.25}
                  value={uLaneW}
                  onChange={(e) => {
                    const v = Math.max(1.5, Math.min(40, Number(e.target.value) || 4.5));
                    onUpdateNetwork((d) => {
                      const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                      if (target) target.laneWidth = v;
                    }, false);
                  }}
                  className="w-20 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums"
                  dir="ltr"
                />
              </div>
              {(ut.kind === 'loop' || ut.kind === 'jug_handle') && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-neutral-600">شعاع حلقه جانبی</span>
                  <input
                    type="number"
                    min={3}
                    max={150}
                    step={0.5}
                    value={loopR}
                    onChange={(e) => {
                      const v = Math.max(3, Math.min(150, Number(e.target.value) || 14));
                      onUpdateNetwork((d) => {
                        const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                        if (target) target.loopRadius = v;
                      }, false);
                    }}
                    className="w-20 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums"
                    dir="ltr"
                  />
                </div>
              )}
            </div>

            {(ut.kind === 'loop' || ut.kind === 'jug_handle') && (
              <button
                onClick={() =>
                  onUpdateNetwork((d) => {
                    const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                    if (target) target.side = target.side === 1 ? -1 : 1;
                  })
                }
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-semibold"
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
                تغییر سمت ({ut.side === 1 ? 'راست به چپ' : 'چپ به راست'})
              </button>
            )}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-1.5 space-y-1">
              <div className="text-[9.5px] font-bold text-slate-700 flex justify-between">
                <span>جابه‌جایی زنده دوربرگردان روی معبر</span>
                <span className="font-mono">{Math.round(ut.t * 100)}%</span>
              </div>
              <div className="grid grid-cols-4 gap-1 text-[9.5px] font-bold" dir="ltr">
                {([-0.05, -0.01, 0.01, 0.05] as const).map((dt) => (
                  <button
                    key={dt}
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const target = d.edges[edge.id]?.uturns?.find((x) => x.id === ut.id);
                        if (target) target.t = Math.max(0.05, Math.min(0.95, Number((target.t + dt).toFixed(3))));
                      })
                    }
                    className="py-1 rounded bg-white border border-slate-300 hover:bg-slate-100"
                  >
                    {dt > 0 ? `+${Math.round(dt * 100)}%` : `${Math.round(dt * 100)}%`}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={onDeleteSelected}
              className="w-full py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-semibold flex items-center justify-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف دوربرگردان
            </button>
          </div>
        </div>
      );
    }
  }

  // --- Edge Inspector ---
  if (selectedEdgeId && net.edges[selectedEdgeId]) {
    const edge = net.edges[selectedEdgeId];
    const em = metrics.edgeMetrics[edge.id];
    const curve = getEdgeCurve(edge, net.nodes);
    const lenM = Math.round(curve?.length ?? 0);
    const los = em?.los ?? 'A';
    const losStyle = LOS_STYLE[los];
    const currentMedianStyle = getEdgeMedianStyle(edge);
    const currentMedianW = getEdgeMedianGap(edge);

    return (
      <div className="fixed top-[68px] right-3 z-30 w-[min(288px,calc(100vw-1.5rem))] max-h-[calc(100dvh-155px)] overflow-y-auto studio-scroll rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5 bg-[#fafaf7] sticky top-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${losStyle.bg} ${losStyle.text} ${losStyle.border}`}>
              {los}
            </span>
            <input
              type="text"
              value={edge.name ?? ''}
              placeholder={ROAD_CLASS_META[edge.roadClass].label}
              onChange={(e) => {
                const v = e.target.value;
                onUpdateNetwork((d) => {
                  if (d.edges[edge.id]) d.edges[edge.id].name = v;
                }, false);
              }}
              className="text-xs font-bold text-[#1a1e21] bg-transparent border-b border-transparent focus:border-[#5bc13d] outline-none w-36 truncate"
            />
          </div>
          <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-4 gap-1 text-center tabular-nums">
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 py-1.5">
              <div className="text-[9.5px] text-neutral-500">سرعت</div>
              <div className="font-extrabold text-neutral-900">{em?.avgSpeedKmh ?? edge.speedLimit}</div>
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 py-1.5">
              <div className="text-[9.5px] text-neutral-500">خودرو</div>
              <div className="font-extrabold text-neutral-900">{em?.vehicleCount ?? 0}</div>
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 py-1.5">
              <div className="text-[9.5px] text-neutral-500">طول</div>
              <div className="font-extrabold text-neutral-900">{lenM}m</div>
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 py-1.5">
              <div className="text-[9.5px] text-neutral-500">عرض کل</div>
              <div className="font-extrabold text-neutral-900">{getEdgeTotalWidth(edge).toFixed(1)}m</div>
            </div>
          </div>

          {/* Block / Unblock ANY road, service road, ramp, entrance or exit! */}
          <button
            onClick={() =>
              onUpdateNetwork((d) => {
                const ed = d.edges[edge.id];
                if (ed) ed.closed = !ed.closed;
              })
            }
            className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
              edge.closed
                ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-red-50 hover:text-red-700'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            {edge.closed ? 'این معبر/رمپ مسدود است (باز کردن)' : 'مسدودسازی این معبر / ورودی / خروجی'}
          </button>

          {/* Direct 1-click access to Precision Curve/Corner CAD tab, 2-point corridor edits & Printable Exec Plan */}
          {(onOpenCurveEditor || onStartTwoPointPick || onOpenExecPlan) && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold text-emerald-950">
                  انحنا/گوشه و عملیات دقیق ۲ نقطه‌ای
                </span>
                {onOpenExecPlan && (
                  <button
                    onClick={onOpenExecPlan}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1a1e21] hover:bg-neutral-800 text-white text-[9.5px] font-bold"
                  >
                    <Printer className="w-3 h-3" />
                    پلان چاپی
                  </button>
                )}
              </div>
              {onOpenCurveEditor && (
                <button
                  onClick={() => onOpenCurveEditor(edge.id)}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[10.5px] font-bold"
                >
                  <Spline className="w-3.5 h-3.5" />
                  باز کردن تب «انحنا/گوشه» و قفل مماس (CAD)
                </button>
              )}
              {onStartTwoPointPick && (
                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => onStartTwoPointPick(edge.id, 'width_override')}
                    className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[9.5px] font-bold"
                  >
                    <Maximize2 className="w-3 h-3" />
                    تغییر عرض ۲ نقطه‌ای
                  </button>
                  <button
                    onClick={() => onStartTwoPointPick(edge.id, 'road_cut')}
                    className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[9.5px] font-bold"
                  >
                    <Trash2 className="w-3 h-3" />
                    برش/حذف تکه معبر
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Engineering Group Banner (parametric Service Road / Bypass — visible on BOTH service/ramp AND main road!) */}
          {(() => {
            const linkedGroup =
              (edge.engineeringGroupId ? net.engineeringGroups?.[edge.engineeringGroupId] : undefined) ??
              Object.values(net.engineeringGroups ?? {}).find((g) => g.mainEdgeIds?.includes(edge.id));
            if (!linkedGroup) return null;
            return (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1.5 text-[10.5px] font-extrabold text-teal-900">
                <span className="flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-teal-700" />
                  <span>{linkedGroup.name}</span>
                </span>
                {!edge.engineeringGroupId && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 text-[9px] font-bold">شریان اصلی</span>
                )}
              </div>
              <div className="text-[10px] text-teal-800 leading-relaxed tabular-nums">
                {linkedGroup.summary}
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => onEditEngineeringGroup?.(linkedGroup.id)}
                  className="flex-1 py-1.5 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-[10.5px] font-bold"
                >
                  ویرایش / جابه‌جایی ورودی و خروجی‌ها
                </button>
                <button
                  onClick={() => onDeleteEngineeringGroup?.(linkedGroup.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[10.5px] font-bold"
                >
                  حذف
                </button>
              </div>
              {linkedGroup.kind === 'service_road' && onQuickServiceAction && (
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <button
                    onClick={() => onQuickServiceAction(linkedGroup.id, 'exit')}
                    className="py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[9.5px] font-bold"
                  >
                    + خروجی ۲ نقطه‌ای
                  </button>
                  <button
                    onClick={() => onQuickServiceAction(linkedGroup.id, 'entry')}
                    className="py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[9.5px] font-bold"
                  >
                    + ورودی ۲ نقطه‌ای
                  </button>
                  <button
                    onClick={() => onQuickServiceAction(linkedGroup.id, 'both')}
                    className="py-1 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[9.5px] font-bold"
                  >
                    + دوطرفه ۲ نقطه‌ای
                  </button>
                  <button
                    onClick={() => onQuickServiceAction(linkedGroup.id, 'sep_cut')}
                    className="py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[9.5px] font-bold"
                  >
                    ✂ برش ۲ نقطه‌ای جداکننده
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {/* Layer Assignment */}
          {net.layers && (
            <div>
              <div className="text-[10.5px] text-neutral-500 font-semibold mb-1">لایه شبکه</div>
              <select
                value={edge.layerId ?? ''}
                onChange={(e) => {
                  const lid = e.target.value;
                  onUpdateNetwork((d) => {
                    if (d.edges[edge.id]) d.edges[edge.id].layerId = lid || undefined;
                  });
                }}
                className="w-full rounded-xl border border-neutral-200 px-2.5 py-1.5 bg-white font-semibold"
              >
                {(net.layerOrder ?? Object.keys(net.layers)).map((lid) => {
                  const l = net.layers![lid];
                  if (!l) return null;
                  return (
                    <option key={lid} value={lid}>
                      {l.name} {l.activeInSim ? '' : '(خارج از شبکه)'}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Unrestricted Lane Width (with Iranian Standard note) */}
          <div>
            <div className="flex justify-between items-center text-[10.5px] font-semibold text-neutral-600 mb-1">
              <span>عرض هر لاین (آزاد، متر)</span>
              <input
                type="number"
                min={1.0}
                max={15.0}
                step={0.05}
                value={edge.laneWidth}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateNetwork((d) => {
                      if (d.edges[edge.id]) d.edges[edge.id].laneWidth = Math.max(1.0, Math.min(15.0, v));
                    }, false);
                  }
                }}
                className="w-16 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums text-neutral-900"
                dir="ltr"
              />
            </div>
            <input
              type="range"
              min={Math.min(2.0, edge.laneWidth)}
              max={Math.max(5.5, edge.laneWidth)}
              step={0.05}
              value={edge.laneWidth}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateNetwork((d) => {
                  if (d.edges[edge.id]) d.edges[edge.id].laneWidth = v;
                }, false);
              }}
              className="studio-range w-full"
            />
          </div>

          {/* Road class selector */}
          <div>
            <div className="text-[10.5px] text-neutral-500 font-semibold mb-1">نوع معبر</div>
            <select
              value={edge.roadClass}
              onChange={(e) => {
                const rc = e.target.value as RoadClass;
                onUpdateNetwork((d) => {
                  const ed = d.edges[edge.id];
                  if (!ed) return;
                  ed.roadClass = rc;
                  ed.speedLimit = ROAD_CLASS_META[rc].speedLimit;
                });
              }}
              className="w-full rounded-xl border border-neutral-200 px-2.5 py-1.5 bg-white font-semibold"
            >
              {(Object.keys(ROAD_CLASS_META) as RoadClass[]).map((rc) => (
                <option key={rc} value={rc}>
                  {ROAD_CLASS_META[rc].label}
                </option>
              ))}
            </select>
          </div>

          {/* Lane count steppers */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-neutral-200 p-2 flex flex-col items-center gap-1">
              <span className="text-[10.5px] text-neutral-500 font-semibold">لاین رفت</span>
              <div className="flex items-center gap-2 tabular-nums" dir="ltr">
                <button
                  onClick={() => onUpdateNetwork((d) => { const e = d.edges[edge.id]; if (e) e.lanesForward = Math.max(1, e.lanesForward - 1); })}
                  className="w-6 h-6 rounded-lg bg-neutral-100 hover:bg-neutral-200 font-bold"
                >
                  -
                </button>
                <span className="font-extrabold text-sm">{edge.lanesForward}</span>
                <button
                  onClick={() => onUpdateNetwork((d) => { const e = d.edges[edge.id]; if (e) e.lanesForward = Math.min(5, e.lanesForward + 1); })}
                  className="w-6 h-6 rounded-lg bg-neutral-100 hover:bg-neutral-200 font-bold"
                >
                  +
                </button>
              </div>
            </div>
            <div className="rounded-xl border border-neutral-200 p-2 flex flex-col items-center gap-1">
              <span className="text-[10.5px] text-neutral-500 font-semibold">لاین برگشت</span>
              <div className="flex items-center gap-2 tabular-nums" dir="ltr">
                <button
                  onClick={() => onUpdateNetwork((d) => { const e = d.edges[edge.id]; if (e) e.lanesBackward = Math.max(0, e.lanesBackward - 1); })}
                  className="w-6 h-6 rounded-lg bg-neutral-100 hover:bg-neutral-200 font-bold"
                >
                  -
                </button>
                <span className="font-extrabold text-sm">
                  {edge.lanesBackward === 0 ? 'یک‌طرفه' : edge.lanesBackward}
                </span>
                <button
                  onClick={() => onUpdateNetwork((d) => { const e = d.edges[edge.id]; if (e) e.lanesBackward = Math.min(5, e.lanesBackward + 1); })}
                  className="w-6 h-6 rounded-lg bg-neutral-100 hover:bg-neutral-200 font-bold"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Central Boulevard / Median Editor */}
          {edge.lanesForward > 0 && edge.lanesBackward > 0 && (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5 space-y-2">
              <div className="text-[10.5px] font-bold text-emerald-900">اصلاح بلوار / رفوژ وسط معبر</div>
              <select
                value={currentMedianStyle}
                onChange={(e) => {
                  const st = e.target.value as MedianStyle;
                  onUpdateNetwork((d) => {
                    const ed = d.edges[edge.id];
                    if (!ed) return;
                    ed.medianStyle = st;
                    ed.median = st !== 'none';
                    ed.medianWidth = MEDIAN_STYLE_META[st].defaultWidth;
                  });
                }}
                className="w-full rounded-lg border border-emerald-200 px-2 py-1 bg-white font-semibold text-[11px]"
              >
                {(Object.keys(MEDIAN_STYLE_META) as MedianStyle[]).map((ms) => (
                  <option key={ms} value={ms}>
                    {MEDIAN_STYLE_META[ms].label}
                  </option>
                ))}
              </select>
              {currentMedianStyle !== 'none' && currentMedianStyle !== 'double_yellow' && (
                <div>
                  <div className="flex justify-between items-center text-[10px] font-semibold text-neutral-600 mb-0.5">
                    <span>عرض رفوژ وسط (آزاد، متر)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.25}
                      value={currentMedianW}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          onUpdateNetwork((d) => {
                            if (d.edges[edge.id]) d.edges[edge.id].medianWidth = Math.max(0, Math.min(50, v));
                          }, false);
                        }
                      }}
                      className="w-16 text-center rounded border border-emerald-300 bg-white px-1 py-0.5 text-[10.5px] font-extrabold tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(18, currentMedianW)}
                    step={0.25}
                    value={currentMedianW}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onUpdateNetwork((d) => {
                        if (d.edges[edge.id]) d.edges[edge.id].medianWidth = v;
                      }, false);
                    }}
                    className="studio-range w-full"
                  />
                </div>
              )}

              {/* Localized Median Cuts & Segment-Range Overrides (2-point picker OR exact meters) */}
              <div className="pt-2 mt-1 border-t border-emerald-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-emerald-950">برش یا تغییر موضعی بین دو نقطه</span>
                  <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full tabular-nums">
                    {(edge.medianSegments ?? []).length} بازه
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => onStartMedianPick?.(edge.id)}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold transition"
                  >
                    <Scissors className="w-3 h-3" />
                    انتخاب دو نقطه
                  </button>
                  <button
                    onClick={() => {
                      const half = Math.max(8, Math.min(14, lenM * 0.16));
                      const mid = lenM * 0.5;
                      const startM = Math.max(4, Math.round(mid - half));
                      const endM = Math.min(Math.max(startM + 6, lenM - 4), Math.round(mid + half));
                      const segId = `mseg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        ed.medianSegments = [
                          ...(ed.medianSegments ?? []),
                          {
                            id: segId,
                            startM,
                            endM,
                            style: 'none',
                            allowUTurn: true,
                            uturnDirection: 'both',
                          },
                        ];
                      });
                    }}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold transition"
                  >
                    <Plus className="w-3 h-3" />
                    برش دستی
                  </button>
                </div>

                {(edge.medianSegments ?? []).length > 0 && (
                  <div className="space-y-1.5">
                    {(edge.medianSegments ?? []).map((seg, idx) => {
                      const sLen = Math.max(0, Math.round(Math.abs(seg.endM - seg.startM)));
                      const canUTurn = seg.style === 'none' || seg.style === 'double_yellow';
                      const isPhys = seg.style === 'concrete' || seg.style === 'boulevard_green' || seg.style === 'curbed_wide';
                      return (
                        <div key={seg.id} className="rounded-lg bg-white border border-emerald-200 p-2 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-extrabold text-neutral-800">
                              بازه {idx + 1} · <span className="text-blue-700 tabular-nums">{sLen}m</span>
                            </span>
                            <button
                              onClick={() =>
                                onUpdateNetwork((d) => {
                                  const ed = d.edges[edge.id];
                                  if (ed?.medianSegments) {
                                    ed.medianSegments = ed.medianSegments.filter((x) => x.id !== seg.id);
                                  }
                                })
                              }
                              className="p-0.5 text-neutral-400 hover:text-red-600"
                              title="حذف بازه"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 text-[9.5px] font-semibold text-neutral-600">
                            <label className="flex items-center justify-between gap-1 bg-neutral-50 border border-neutral-200 rounded px-1.5 py-0.5">
                              <span>شروع</span>
                              <input
                                type="number"
                                min={0}
                                max={Math.round(lenM)}
                                step={1}
                                value={Math.round(seg.startM)}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (!Number.isFinite(v)) return;
                                  onUpdateNetwork((d) => {
                                    const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                    if (t) t.startM = Math.max(0, Math.min(lenM, v));
                                  }, false);
                                }}
                                className="w-12 text-center font-extrabold text-neutral-900 bg-transparent outline-none tabular-nums"
                                dir="ltr"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-1 bg-neutral-50 border border-neutral-200 rounded px-1.5 py-0.5">
                              <span>پایان</span>
                              <input
                                type="number"
                                min={0}
                                max={Math.round(lenM)}
                                step={1}
                                value={Math.round(seg.endM)}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (!Number.isFinite(v)) return;
                                  onUpdateNetwork((d) => {
                                    const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                    if (t) t.endM = Math.max(0, Math.min(lenM, v));
                                  }, false);
                                }}
                                className="w-12 text-center font-extrabold text-neutral-900 bg-transparent outline-none tabular-nums"
                                dir="ltr"
                              />
                            </label>
                          </div>

                          <select
                            value={seg.style}
                            onChange={(e) => {
                              const st = e.target.value as MedianStyle;
                              onUpdateNetwork((d) => {
                                const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                if (!t) return;
                                t.style = st;
                                if (st === 'none') {
                                  t.width = undefined;
                                  if (t.allowUTurn === undefined) t.allowUTurn = true;
                                } else if (st === 'double_yellow') {
                                  t.width = 0.7;
                                } else {
                                  t.allowUTurn = false;
                                  t.width = currentMedianW >= 1.5 ? currentMedianW : Math.min(MEDIAN_STYLE_META[st].defaultWidth, 2.2);
                                }
                              });
                            }}
                            className="w-full rounded border border-neutral-200 px-1.5 py-1 bg-white font-semibold text-[10.5px]"
                          >
                            {(Object.keys(MEDIAN_STYLE_META) as MedianStyle[]).map((ms) => (
                              <option key={ms} value={ms}>
                                {ms === 'none' ? 'حذف / برش رفوژ (باز)' : MEDIAN_STYLE_META[ms].label}
                              </option>
                            ))}
                          </select>

                          {isPhys && (
                            <div className="flex items-center justify-between text-[9.5px] font-semibold text-neutral-600">
                              <span>عرض این بازه (متر)</span>
                              <input
                                type="number"
                                min={0.5}
                                max={20}
                                step={0.25}
                                value={Number((seg.width ?? Math.max(1.5, currentMedianW)).toFixed(2))}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (!Number.isFinite(v)) return;
                                  onUpdateNetwork((d) => {
                                    const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                    if (t) t.width = Math.max(0.5, Math.min(20, v));
                                  }, false);
                                }}
                                className="w-14 text-center rounded border border-neutral-200 px-1 py-0.5 font-extrabold tabular-nums"
                                dir="ltr"
                              />
                            </div>
                          )}

                          {canUTurn && (
                            <div className="space-y-1">
                              <button
                                onClick={() =>
                                  onUpdateNetwork((d) => {
                                    const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                    if (t) t.allowUTurn = !t.allowUTurn;
                                  })
                                }
                                className={`w-full flex items-center justify-center gap-1 py-1 rounded-md text-[10px] font-bold border transition ${
                                  seg.allowUTurn
                                    ? 'bg-blue-600 text-white border-blue-700'
                                    : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-blue-50'
                                }`}
                              >
                                <RotateCw className="w-3 h-3" />
                                {seg.allowUTurn ? 'دور زدن خودروها مجاز است' : 'فعال‌سازی دور زدن در این برش'}
                              </button>
                              {seg.allowUTurn && (
                                <div className="grid grid-cols-3 gap-1">
                                  {(
                                    [
                                      { id: 'both', label: 'دوطرفه' },
                                      { id: 'fwd_to_bwd', label: 'رفت←برگشت' },
                                      { id: 'bwd_to_fwd', label: 'برگشت←رفت' },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      onClick={() =>
                                        onUpdateNetwork((d) => {
                                          const t = d.edges[edge.id]?.medianSegments?.find((x) => x.id === seg.id);
                                          if (t) t.uturnDirection = opt.id;
                                        })
                                      }
                                      className={`py-0.5 rounded text-[9px] font-bold border ${
                                        (seg.uturnDirection ?? 'both') === opt.id
                                          ? 'bg-blue-100 text-blue-800 border-blue-300'
                                          : 'bg-white text-neutral-600 border-neutral-200'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Elevation */}
          <div>
            <div className="text-[10.5px] text-neutral-500 font-semibold mb-1">سطح ارتفاع معبر</div>
            <div className="grid grid-cols-4 gap-1">
              {([-1, 0, 1, 2] as ElevationLevel[]).map((ev) => (
                <button
                  key={ev}
                  onClick={() => onUpdateNetwork((d) => { if (d.edges[edge.id]) d.edges[edge.id].elevation = ev; })}
                  className={`py-1 rounded-lg text-[10.5px] font-bold transition ${
                    edge.elevation === ev ? 'bg-[#54a5b8] text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                  }`}
                >
                  {ev === -1 ? 'زیرگذر' : ev === 0 ? 'زمین' : `پل ${ev}`}
                </button>
              ))}
            </div>
          </div>

          {/* Speed Limit (unrestricted) */}
          <div>
            <div className="flex justify-between items-center text-[10.5px] font-semibold text-neutral-600 mb-1">
              <span>محدودیت سرعت (km/h)</span>
              <input
                type="number"
                min={5}
                max={200}
                step={5}
                value={edge.speedLimit}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateNetwork((d) => {
                      if (d.edges[edge.id]) d.edges[edge.id].speedLimit = Math.max(5, Math.min(200, v));
                    }, false);
                  }
                }}
                className="w-16 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums text-neutral-900"
                dir="ltr"
              />
            </div>
            <input
              type="range"
              min={Math.min(10, edge.speedLimit)}
              max={Math.max(140, edge.speedLimit)}
              step={5}
              value={edge.speedLimit}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateNetwork((d) => {
                  if (d.edges[edge.id]) d.edges[edge.id].speedLimit = v;
                }, false);
              }}
              className="studio-range w-full"
            />
          </div>

          {/* One-click Geometric Add-ons + Connect Access to Adjacent Road! */}
          <div className="grid grid-cols-3 gap-1">
            <button
              onClick={() => onEdgeAction('uturn', edge.id)}
              className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-bold"
            >
              <RotateCw className="w-3.5 h-3.5" />
              دوربرگردان
            </button>
            <button
              onClick={() => onEdgeAction('service_road', edge.id)}
              className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 text-[10px] font-bold"
            >
              <Split className="w-3.5 h-3.5" />
              کندرو موازی
            </button>
            <button
              onClick={() => onEdgeAction('bypass', edge.id)}
              className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold"
            >
              <GitMerge className="w-3.5 h-3.5" />
              کنارگذر
            </button>
          </div>

          <button
            onClick={() => onEdgeAction('link_edges', edge.id)}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-900 border border-violet-200 text-[10.5px] font-bold"
          >
            <Link2 className="w-3.5 h-3.5" />
            اتصال ورودی / خروجی جدید به معبر مجاور
          </button>

          {/* Road Segment Modifiers: widening, sidewalk reallocation, bus bay, parking bay, narrowing */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/45 p-2.5 space-y-2">
            <div className="text-[10.5px] font-extrabold text-amber-950">
              تعریض موضعی / خلیج عقب‌نشینی / انتقال از پیاده‌راه
            </div>
            {onStartTwoPointPick && (
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() => onStartTwoPointPick(edge.id, 'bus_bay')}
                  className="py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[9.5px] font-bold"
                >
                  + خلیج اتوبوس ۲ نقطه‌ای
                </button>
                <button
                  onClick={() => onStartTwoPointPick(edge.id, 'parking_bay')}
                  className="py-1 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-[9.5px] font-bold"
                >
                  + خلیج پارک ۲ نقطه‌ای
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-1">
              {(Object.keys(ROAD_MODIFIER_META) as RoadModifierKind[]).map((mk) => (
                <button
                  key={mk}
                  onClick={() => {
                    const mStart = Math.round(lenM * 0.2);
                    const mEnd = Math.max(mStart + 10, Math.round(lenM * 0.65));
                    const mod: RoadSegmentModifier = {
                      id: `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                      kind: mk,
                      side: 1,
                      startM: Math.min(lenM, mStart),
                      endM: Math.min(lenM, mEnd),
                      extraWidth: ROAD_MODIFIER_META[mk].defaultWidth,
                      taperInM: mk === 'bus_bay' ? 8 : 6,
                      taperOutM: mk === 'bus_bay' ? 8 : 6,
                      sidewalkOrigWidth: mk === 'sidewalk_convert' ? 4.5 : undefined,
                      blocked: false,
                    };
                    onUpdateNetwork((d) => {
                      const ed = d.edges[edge.id];
                      if (!ed) return;
                      ed.modifiers = [...(ed.modifiers ?? []), mod];
                    });
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[9.5px] font-bold text-amber-950"
                >
                  <Plus className="w-2.5 h-2.5" />
                  {ROAD_MODIFIER_META[mk].label}
                </button>
              ))}
            </div>

            {(edge.modifiers ?? []).length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto studio-scroll pr-0.5">
                {(edge.modifiers ?? []).map((mod) => {
                  const remSw =
                    mod.kind === 'sidewalk_convert'
                      ? (mod.sidewalkOrigWidth ?? 4.5) - mod.extraWidth
                      : null;
                  const mutateMod = (patch: Partial<RoadSegmentModifier>) => {
                    onUpdateNetwork((d) => {
                      const list = d.edges[edge.id]?.modifiers;
                      const hit = list?.find((x) => x.id === mod.id);
                      if (hit) Object.assign(hit, patch);
                    }, false);
                  };
                  return (
                    <div key={mod.id} className={`rounded-lg p-2 border space-y-1.5 ${mod.blocked ? 'bg-red-50 border-red-200' : 'bg-white border-amber-200'}`}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-extrabold text-neutral-900">
                          {ROAD_MODIFIER_META[mod.kind].label}
                        </span>
                        <div className="flex items-center gap-1">
                          <select
                            value={String(mod.side)}
                            onChange={(e) => {
                              const v = e.target.value;
                              mutateMod({ side: v === 'both' ? 'both' : v === '-1' ? -1 : 1 });
                            }}
                            className="text-[9.5px] font-bold rounded border border-neutral-200 bg-white px-1 py-0.5"
                          >
                            <option value="1">راست</option>
                            <option value="-1">چپ</option>
                            <option value="both">دوطرف</option>
                          </select>
                          <button
                            onClick={() => mutateMod({ blocked: !mod.blocked })}
                            title="مسدود/باز"
                            className={`p-0.5 rounded border ${mod.blocked ? 'bg-red-600 text-white border-red-700' : 'bg-neutral-50 border-neutral-200 text-neutral-600'}`}
                          >
                            <Ban className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const ed = d.edges[edge.id];
                                if (ed?.modifiers) ed.modifiers = ed.modifiers.filter((x) => x.id !== mod.id);
                              })
                            }
                            className="p-0.5 rounded border border-neutral-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1 text-[9.5px]" dir="ltr">
                        <label className="space-y-0.5">
                          <span className="block text-center text-neutral-500">شروع (m)</span>
                          <input type="number" min={0} max={lenM} step={1} value={Math.round(mod.startM)} onChange={(e) => mutateMod({ startM: Math.max(0, Math.min(lenM, Number(e.target.value) || 0)) })} className="w-full text-center rounded border border-neutral-300 py-0.5 font-bold" />
                        </label>
                        <label className="space-y-0.5">
                          <span className="block text-center text-neutral-500">پایان (m)</span>
                          <input type="number" min={0} max={lenM} step={1} value={Math.round(mod.endM)} onChange={(e) => mutateMod({ endM: Math.max(0, Math.min(lenM, Number(e.target.value) || 0)) })} className="w-full text-center rounded border border-neutral-300 py-0.5 font-bold" />
                        </label>
                        <label className="space-y-0.5">
                          <span className="block text-center text-neutral-500">عرض (m)</span>
                          <input type="number" min={0.2} max={30} step={0.1} value={mod.extraWidth} onChange={(e) => mutateMod({ extraWidth: Math.max(0.2, Math.min(30, Number(e.target.value) || 0.5)) })} className="w-full text-center rounded border border-neutral-300 py-0.5 font-bold" />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[9.5px]" dir="ltr">
                        <label className="space-y-0.5">
                          <span className="block text-center text-neutral-500">شیب ورود (m)</span>
                          <input type="number" min={0} max={100} step={0.5} value={mod.taperInM} onChange={(e) => mutateMod({ taperInM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-neutral-300 py-0.5 font-bold" />
                        </label>
                        <label className="space-y-0.5">
                          <span className="block text-center text-neutral-500">شیب خروج (m)</span>
                          <input type="number" min={0} max={100} step={0.5} value={mod.taperOutM} onChange={(e) => mutateMod({ taperOutM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-neutral-300 py-0.5 font-bold" />
                        </label>
                      </div>
                      {mod.kind === 'sidewalk_convert' && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-neutral-600 font-semibold">عرض اولیه پیاده‌راه (m):</span>
                            <input type="number" min={0.5} max={30} step={0.25} value={mod.sidewalkOrigWidth ?? 4.5} onChange={(e) => mutateMod({ sidewalkOrigWidth: Math.max(0.5, Number(e.target.value) || 4.5) })} className="w-16 text-center rounded border border-neutral-300 py-0.5 font-bold" dir="ltr" />
                          </div>
                          {remSw !== null && (
                            <div className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${remSw < 1.5 ? 'bg-red-100 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>
                              عرض باقی‌مانده پیاده‌راه: {Math.max(0, remSw).toFixed(2)}m {remSw < 1.5 ? '— هشدار: کمتر از حداقل استاندارد ۱.۵m!' : '✓'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* BRT toggle */}
          <button
            onClick={() => onUpdateNetwork((d) => { const e = d.edges[edge.id]; if (e) e.busOnlyLane = !e.busOnlyLane; })}
            className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl border text-[11px] font-semibold transition ${
              edge.busOnlyLane
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
            }`}
          >
            <Bus className="w-3.5 h-3.5" />
            {edge.busOnlyLane ? 'خط ویژه BRT: فعال' : 'افزودن خط ویژه BRT'}
          </button>

          {/* Phase 2: Partial-width Excavation / Roadworks (`WorkZone`) & Curbside / Double Parking */}
          {(() => {
            const totalW = (edge.lanesForward + edge.lanesBackward) * edge.laneWidth;
            const eLen = Math.max(20, Math.round(lenM || 100));
            const wzList = edge.workZones ?? [];
            const cpList = edge.curbParking ?? [];
            return (
              <div className="pt-2 border-t border-neutral-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-extrabold text-amber-900">حفاری / انسداد جزئی و پارک حاشیه‌ای</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          if (!ed.workZones) ed.workZones = [];
                          const mid = Math.round(eLen * 0.5);
                          const bw = 1.0;
                          const taper = Math.max(6, Math.round(0.6 * (ed.speedLimit / 3.6) * bw));
                          ed.workZones.push({
                            id: `wz_${Date.now().toString(36)}`,
                            startM: Math.max(0, mid - 12),
                            endM: Math.min(eLen, mid + 12),
                            anchor: 'right_curb',
                            offsetFromAnchorM: 0,
                            blockedWidthM: bw,
                            taperInM: taper,
                            taperOutM: Math.max(4, Math.round(taper * 0.7)),
                            barrier: 'cones',
                            enabled: true,
                          });
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white text-[9px] font-bold"
                    >
                      + حفاری
                    </button>
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          if (!ed.curbParking) ed.curbParking = [];
                          ed.curbParking.push({
                            id: `cp_${Date.now().toString(36)}`,
                            side: 'right',
                            startM: Math.min(8, Math.round(eLen * 0.1)),
                            endM: Math.max(12, Math.round(eLen * 0.9)),
                            occupancy: 0.75,
                            doubleParkRisk: 0.35,
                            enabled: true,
                          });
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-slate-600 hover:bg-slate-700 text-white text-[9px] font-bold"
                    >
                      + پارک
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[8.5px]">
                  <span className="text-neutral-500 font-bold">سناریو پارک دوبل:</span>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        ed.curbParking = [];
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold"
                  >
                    حذف
                  </button>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        ed.curbParking = [{
                          id: `cp_baz_${Date.now().toString(36)}`,
                          side: 'both',
                          startM: Math.round(eLen * 0.1),
                          endM: Math.round(eLen * 0.9),
                          occupancy: 0.72,
                          doubleParkRisk: 0.45,
                          enabled: true,
                        }];
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold"
                  >
                    متوسط (بازار)
                  </button>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        ed.curbParking = [{
                          id: `cp_sev_${Date.now().toString(36)}`,
                          side: 'both',
                          startM: Math.round(eLen * 0.08),
                          endM: Math.round(eLen * 0.92),
                          occupancy: 0.92,
                          doubleParkRisk: 0.85,
                          enabled: true,
                        }];
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold"
                  >
                    شدید (زند/ملاصدرا)
                  </button>
                  {(metrics.doubleParkedActive ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold">
                      {metrics.doubleParkedActive} فعال
                    </span>
                  )}
                </div>
                {(() => {
                  const cf = detectCurbTransitConflicts(net, edge.id)[0];
                  if (!cf) return null;
                  return (
                    <div className={`rounded-lg border p-1.5 text-[8.8px] space-y-1 ${cf.severity === 'severe' ? 'bg-rose-50 border-rose-300 text-rose-950' : 'bg-amber-50 border-amber-300 text-amber-950'}`}>
                      <div className="font-extrabold">
                        ⚠ تداخل پارک دوبل با {cf.hasDedicatedBusLane ? 'خط ویژه اتوبوس/BRT' : 'خطوط همگانی سطحی'}
                        {cf.affectedLines.length > 0 ? ` (${cf.affectedLines.join('، ')})` : ''} — افت سرعت برآوردی: {cf.estimatedSpeedLossPct}٪
                      </div>
                      <button
                        onClick={() => onUpdateNetwork((d) => { applyNoStoppingEnforcement(d, edge.id); })}
                        className="px-2 py-0.5 rounded bg-yellow-500 hover:bg-yellow-600 text-slate-950 font-extrabold text-[8.5px]"
                      >
                        اعمال خط‌کشی ممنوعیت توقف (زرد دوبل)
                      </button>
                    </div>
                  );
                })()}

                {/* Phase O: Street Lighting Layer Status & Automated Edge BOQ */}
                <div className="rounded-lg border border-yellow-200 bg-yellow-50/60 p-1.5 space-y-1 text-[9px]">
                  <div className="flex items-center justify-between font-extrabold text-yellow-950 gap-1">
                    <span>💡 روشنایی معبر</span>
                    <div className="flex gap-0.5">
                      {([
                        ["good", "سالم LED"],
                        ["dim", "کم‌نور"],
                        ["out", "خاموش"],
                        ["missing", "فاقد"],
                      ] as const).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              const ed = d.edges[edge.id];
                              if (ed) ed.lightingStatus = st;
                            })
                          }
                          className={`px-1.5 py-0.5 rounded font-bold ${edge.lightingStatus === st ? "bg-yellow-500 text-slate-950" : "bg-white border border-yellow-300 text-yellow-900"}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[8.3px]">
                    <button
                      onClick={() => onUpdateNetwork((d) => { addStreetLightFixture(d, edge.id, "out", 0.5, "ثبت‌شده از بازرس معبر"); })}
                      className="px-1.5 py-0.5 rounded bg-red-600 text-white font-bold"
                    >
                      + ثبت پایه خاموش
                    </button>
                    <span className="text-slate-600 font-bold mr-1">آسفالت:</span>
                    {(["pothole", "alligator_crack", "rutting", "utility_patch_sink"] as AsphaltDistressType[]).map((dt) => (
                      <button
                        key={dt}
                        onClick={() => onUpdateNetwork((d) => { addAsphaltDistress(d, edge.id, dt, dt === "pothole" ? "severe" : "medium", -1, 0.35, 22); })}
                        className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-800 text-white font-bold"
                        title={ASPHALT_DISTRESS_META[dt].label}
                      >
                        + {dt === "pothole" ? "چاله" : dt === "alligator_crack" ? "ترک" : dt === "rutting" ? "شیار" : "نشست"}
                      </button>
                    ))}
                    {(edge.asphaltDistresses ?? []).some((x) => !x.repaired) && (
                      <button
                        onClick={() => onUpdateNetwork((d) => { repairEdgeAsphalt(d, edge.id); })}
                        className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold"
                      >
                        ترمیم آسفالت
                      </button>
                    )}
                  </div>
                  {(() => {
                    const pci = computeEdgePci(edge, eLen);
                    const lf = forecastPavementLifecycle(edge, eLen, { net });
                    const openInf = (edge.infraDefects ?? []).filter((x) => !x.resolved).length;
                    return (
                      <div className="space-y-1 text-[8.2px]">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded text-white font-extrabold" style={{ background: pci.color }}>
                            PCI: {pci.pci} ({pci.grade})
                          </span>
                          {lf.freightCorridorName && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 font-bold">
                              کریدور بار (ESAL ×{lf.esalOverloadMult})
                            </span>
                          )}
                          <span className="text-slate-700 font-semibold">{pci.recommendation}</span>
                        </div>
                        {lf.costNowToman > 0 && (
                          <div className="text-indigo-900 font-semibold">
                            پیش‌بینی استهلاک: ۶ماه {lf.pci6m} | ۱۲ماه {lf.pci12m} (بار سنگین ×{lf.heavyLoadFactor} · محور ESAL ×{lf.esalOverloadMult}) — تعمیر الان <b>{(lf.costNowToman / 1e6).toFixed(1)} م.ت</b> در برابر تأخیری <b>{(lf.costDelayed12mToman / 1e6).toFixed(1)} م.ت</b> (+{(lf.delayPenaltyToman / 1e6).toFixed(1)} م.ت جریمه تأخیر)
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            onClick={() => setRehabCmp(compareCorridorRehab(net, edge.id))}
                            className="px-1.5 py-0.5 rounded bg-indigo-700 text-white font-bold"
                          >
                            مقایسه A/B ترمیم و ROI
                          </button>
                          <input
                            value={logPhoto}
                            onChange={(ev) => setLogPhoto(ev.target.value)}
                            placeholder="لینک/نام عکس بازرسی..."
                            className="flex-1 min-w-[90px] rounded border border-slate-300 px-1 py-0.5 text-[7.8px] bg-white"
                          />
                          <button
                            onClick={() => {
                              onUpdateNetwork((d) => {
                                addMaintenanceLogEntry(d, {
                                  edgeId: edge.id,
                                  assetKind: "pavement",
                                  status: "inspected",
                                  title: `بازرسی ${edge.name || edge.id} (PCI: ${pci.pci})`,
                                  photoRef: logPhoto || undefined,
                                });
                              });
                              setLogPhoto("");
                            }}
                            className="px-1.5 py-0.5 rounded bg-slate-700 text-white font-bold"
                          >
                            ثبت لاگ
                          </button>
                        </div>
                        {rehabCmp && rehabCmp.edgeId === edge.id && (
                          <div className="rounded bg-indigo-50 border border-indigo-200 p-1 text-indigo-950 font-semibold">
                            سرعت: {rehabCmp.speedBeforeKmh} ← <b>{rehabCmp.speedAfterKmh} km/h</b> ({rehabCmp.speedGainPct >= 0 ? "+" : ""}{rehabCmp.speedGainPct}٪) | هزینه: {(rehabCmp.rehabCostToman / 1e6).toFixed(1)} م.ت | صرفه‌جویی سالانه: {(rehabCmp.annualTimeValueSavedToman / 1e6).toFixed(1)} م.ت {rehabCmp.paybackMonths > 0 ? `| بازگشت: ${rehabCmp.paybackMonths} ماه` : ""}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-slate-600 font-bold">نقص زیرساخت:</span>
                          <button onClick={() => onUpdateNetwork((d) => { addInfraDefect(d, edge.id, "clogged_grate", 0.55); })} className="px-1.5 py-0.5 rounded bg-sky-700 text-white font-bold">+ کانیو مسدود</button>
                          <button onClick={() => onUpdateNetwork((d) => { addInfraDefect(d, edge.id, "tree_sign_block", 0.65); })} className="px-1.5 py-0.5 rounded bg-green-700 text-white font-bold">+ مانع شاخه درخت</button>
                          <button onClick={() => onUpdateNetwork((d) => { addInfraDefect(d, edge.id, "billboard_block", 0.7); })} className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold">+ مانع بیلبورد</button>
                          {openInf > 0 && (
                            <button onClick={() => onUpdateNetwork((d) => { resolveEdgeInfraDefects(d, edge.id); })} className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold">رفع نواقص ({openInf})</button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  {(() => {
                    const edgeBoq = estimateEdgeBoq(edge, eLen, { crewCount: boqCrews });
                    const qQty = boqItem === "cat_eyes" ? Math.ceil(eLen / 6) : boqItem === "plastic_bollard" ? Math.ceil(eLen / 2.5) : boqItem === "street_light_led" || boqItem === "street_light_repair" ? Math.ceil(eLen / (edge.lightingPoleSpacingM ?? 30)) : Math.round(eLen);
                    const quickBoq = estimateQuickWorkItem(boqItem, qQty, { crewCount: boqCrews });
                    return (
                      <div className="rounded bg-white border border-amber-200 p-1.5 space-y-1 text-[8.6px]">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span>متره کل این معبر ({Math.round(eLen)}m):</span>
                          <span className="text-emerald-800">{(edgeBoq.grandTotalToman / 1e6).toFixed(1)} م.ت | {edgeBoq.estimatedCalendarDays} روز ({edgeBoq.totalPersonDays} نفر-روز)</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <select
                            value={boqItem}
                            onChange={(ev) => setBoqItem(ev.target.value as BoqItemKind)}
                            className="flex-1 rounded border border-slate-300 px-1 py-0.5 text-[8.4px] bg-white"
                          >
                            {(Object.keys(BOQ_UNIT_RATES) as BoqItemKind[]).map((k) => (
                              <option key={k} value={k}>{BOQ_UNIT_RATES[k].label}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={6}
                            value={boqCrews}
                            onChange={(ev) => setBoqCrews(Math.max(1, Math.min(6, Number(ev.target.value) || 1)))}
                            className="w-10 rounded border border-slate-300 px-1 py-0.5 text-center"
                            title="تعداد اکیپ اجرایی"
                          />
                          <span className="text-slate-500">اکیپ</span>
                        </div>
                        {quickBoq.items[0] && (
                          <div className="text-teal-900 font-semibold">
                            برآورد سریع: {quickBoq.items[0].quantity} {quickBoq.items[0].unit} ← <b>{(quickBoq.grandTotalToman / 1e6).toFixed(2)} م.ت</b> | مصالح {(quickBoq.materialTotalToman / 1e6).toFixed(2)} | نیروی کار {(quickBoq.laborTotalToman / 1e6).toFixed(2)} | <b>{quickBoq.estimatedCalendarDays} روز کاری</b>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {wzList.map((wz) => {
                  const remainW = Math.max(0, totalW - wz.blockedWidthM);
                  const utilConflicts = findUtilityConflicts(net, edge.id, wz.startM, wz.endM, 12);
                  const updWz = (patch: Partial<typeof wz>) =>
                    onUpdateNetwork((d) => {
                      const ed = d.edges[edge.id];
                      const t = ed?.workZones?.find((x) => x.id === wz.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={wz.id} className={`rounded-lg border p-2 space-y-1.5 text-[9.5px] ${wz.enabled ? 'border-amber-300 bg-amber-50/70' : 'border-neutral-200 bg-neutral-50 opacity-70'}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-950">
                          حفاری ({wz.blockedWidthM.toFixed(1)}m · باقی {remainW.toFixed(1)}m از {totalW.toFixed(1)}m)
                        </span>
                        <div className="flex items-center gap-1">
                          <button onClick={() => updWz({ enabled: !wz.enabled })} className="px-1.5 py-0.5 rounded border border-amber-300 bg-white text-[8.5px] font-bold">
                            {wz.enabled ? 'فعال' : 'خاموش'}
                          </button>
                          <button
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const ed = d.edges[edge.id];
                                if (ed?.workZones) ed.workZones = ed.workZones.filter((x) => x.id !== wz.id);
                              })
                            }
                            className="p-0.5 text-red-600 hover:bg-red-100 rounded"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(['right_curb', 'left_curb', 'center'] as const).map((anc) => (
                          <button
                            key={anc}
                            onClick={() => updWz({ anchor: anc })}
                            className={`py-0.5 rounded border font-bold ${wz.anchor === anc ? 'bg-amber-600 text-white border-amber-700' : 'bg-white text-neutral-700 border-neutral-200'}`}
                          >
                            {anc === 'right_curb' ? 'لبه راست' : anc === 'left_curb' ? 'لبه چپ' : 'محور وسط'}
                          </button>
                        ))}
                      </div>
                      {utilConflicts.length > 0 && (
                        <div className="rounded bg-red-100 border border-red-300 px-1.5 py-1 text-[9px] font-bold text-red-900">
                          ⚠ تداخل حفاری با تأسیسات زیرزمینی:{' '}
                          {utilConflicts.map((u) => `${u.name} (${u.minDistM}m)`).join('، ')}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-neutral-600">شروع / پایان (m)</span>
                          <div className="flex gap-1" dir="ltr">
                            <input type="number" step={1} value={wz.startM} onChange={(ev) => updWz({ startM: Number(ev.target.value) || 0 })} className="w-1/2 rounded border px-1 py-0.5 bg-white text-center" />
                            <input type="number" step={1} value={wz.endM} onChange={(ev) => updWz({ endM: Number(ev.target.value) || 0 })} className="w-1/2 rounded border px-1 py-0.5 bg-white text-center" />
                          </div>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-neutral-600">عرض مسدود / آفست (m)</span>
                          <div className="flex gap-1" dir="ltr">
                            <input type="number" step={0.25} min={0.2} max={totalW} value={wz.blockedWidthM} onChange={(ev) => updWz({ blockedWidthM: Math.max(0.2, Number(ev.target.value) || 0.2) })} className="w-1/2 rounded border px-1 py-0.5 bg-white text-center" />
                            <input type="number" step={0.25} min={0} max={totalW} value={wz.offsetFromAnchorM} onChange={(ev) => updWz({ offsetFromAnchorM: Math.max(0, Number(ev.target.value) || 0) })} className="w-1/2 rounded border px-1 py-0.5 bg-white text-center" />
                          </div>
                        </label>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex gap-1">
                          {(['cones', 'new_jersey', 'scaffolding'] as const).map((b) => (
                            <button
                              key={b}
                              onClick={() => updWz({ barrier: b })}
                              className={`px-1.5 py-0.5 rounded border text-[8.5px] font-bold ${wz.barrier === b ? 'bg-zinc-800 text-amber-300 border-zinc-900' : 'bg-white text-neutral-700 border-neutral-200'}`}
                            >
                              {b === 'cones' ? 'مخروط' : b === 'new_jersey' ? 'نیوجرسی' : 'داربست'}
                            </button>
                          ))}
                        </div>
                        <button
                          onClick={() => {
                            const tAuto = Math.max(6, Math.round(0.6 * (edge.speedLimit / 3.6) * wz.blockedWidthM));
                            updWz({ taperInM: tAuto, taperOutM: Math.max(4, Math.round(tAuto * 0.7)) });
                          }}
                          className="px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 text-[8.5px] font-bold border border-amber-300"
                        >
                          مخروط خودکار
                        </button>
                      </div>
                    </div>
                  );
                })}

                {cpList.map((cp) => {
                  const updCp = (patch: Partial<typeof cp>) =>
                    onUpdateNetwork((d) => {
                      const ed = d.edges[edge.id];
                      const t = ed?.curbParking?.find((x) => x.id === cp.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={cp.id} className={`rounded-lg border p-2 space-y-1.5 text-[9.5px] ${cp.enabled ? 'border-slate-300 bg-slate-50' : 'border-neutral-200 bg-neutral-50 opacity-70'}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">پارک حاشیه‌ای ({Math.round(cp.occupancy * 100)}% اشغال · دوبل {Math.round(cp.doubleParkRisk * 100)}%)</span>
                        <div className="flex items-center gap-1">
                          <button onClick={() => updCp({ enabled: !cp.enabled })} className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[8.5px] font-bold">
                            {cp.enabled ? 'فعال' : 'خاموش'}
                          </button>
                          <button
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const ed = d.edges[edge.id];
                                if (ed?.curbParking) ed.curbParking = ed.curbParking.filter((x) => x.id !== cp.id);
                              })
                            }
                            className="p-0.5 text-red-600 hover:bg-red-100 rounded"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(['right', 'left', 'both'] as const).map((sd) => (
                          <button
                            key={sd}
                            onClick={() => updCp({ side: sd })}
                            className={`py-0.5 rounded border font-bold ${cp.side === sd ? 'bg-slate-700 text-white border-slate-800' : 'bg-white text-neutral-700 border-neutral-200'}`}
                          >
                            {sd === 'right' ? 'سمت راست' : sd === 'left' ? 'سمت چپ' : 'هر دو سمت'}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-neutral-600">اشغال (%)</span>
                          <input type="range" min={0} max={1} step={0.05} value={cp.occupancy} onChange={(ev) => updCp({ occupancy: Number(ev.target.value) })} className="accent-slate-700" />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-neutral-600">پارک دوبل (%)</span>
                          <input type="range" min={0} max={1} step={0.05} value={cp.doubleParkRisk} onChange={(ev) => updCp({ doubleParkRisk: Number(ev.target.value) })} className="accent-amber-600" />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Phase 5: Pedestrian Zebra Crosswalks & Animated Crossing Flow */}
          {(() => {
            const cwList = edge.crosswalks ?? [];
            return (
              <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-extrabold text-teal-950">خط‌کشی عابر پیاده ({cwList.length})</span>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        if (!ed.crosswalks) ed.crosswalks = [];
                        ed.crosswalks.push({
                          id: `cw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                          stationM: Math.round(lenM * 0.5),
                          widthM: 3.0,
                          pedFlowPerHour: 240,
                          signalized: false,
                          enabled: true,
                        });
                      })
                    }
                    className="px-2 py-0.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-[9.5px] font-bold"
                  >
                    + عابر پیاده
                  </button>
                </div>
                {cwList.map((cw) => {
                  const updCw = (patch: Partial<typeof cw>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.crosswalks?.find((x) => x.id === cw.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={cw.id} className="rounded-lg bg-white border border-teal-200 p-2 space-y-1.5 text-[9.5px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-slate-800">متر {cw.stationM} · {cw.pedFlowPerHour} عابر/ساعت</span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => updCw({ signalized: !cw.signalized })}
                            className={`px-1.5 py-0.5 rounded border font-bold ${cw.signalized ? 'bg-sky-600 text-white border-sky-700' : 'bg-slate-50 text-slate-600 border-slate-300'}`}
                          >
                            {cw.signalized ? 'چراغ‌دار' : 'آزاد'}
                          </button>
                          <button
                            onClick={() => updCw({ enabled: !cw.enabled })}
                            className={`px-1.5 py-0.5 rounded border font-bold ${cw.enabled ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-slate-100 text-slate-500 border-slate-300'}`}
                          >
                            {cw.enabled ? 'فعال' : 'خاموش'}
                          </button>
                          <button
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const ed = d.edges[edge.id];
                                if (ed?.crosswalks) ed.crosswalks = ed.crosswalks.filter((x) => x.id !== cw.id);
                              })
                            }
                            className="p-0.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                        <label className="space-y-0.5">
                          <span className="block text-center text-slate-500">مکان (m)</span>
                          <input type="number" min={2} max={Math.max(4, Math.round(lenM - 2))} value={Math.round(cw.stationM)} onChange={(ev) => updCw({ stationM: Math.max(2, Math.min(lenM - 2, Number(ev.target.value) || 2)) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" />
                        </label>
                        <label className="space-y-0.5">
                          <span className="block text-center text-slate-500">جریان عابر/ساعت</span>
                          <input type="number" min={20} max={1200} step={20} value={cw.pedFlowPerHour} onChange={(ev) => updCw({ pedFlowPerHour: Math.max(20, Number(ev.target.value) || 20) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Phase E: Parametric Street Cross-Section (shopfront to shopfront) & Longitudinal Grade */}
          {(() => {
            const cs = computeCrossSectionSummary(edge);
            const gInfo = computeEdgeGradeInfo(edge, net.nodes);
            const updCs = (patch: Partial<NonNullable<typeof edge.crossSection>>) =>
              onUpdateNetwork((d) => {
                const ed = d.edges[edge.id];
                if (!ed) return;
                ed.crossSection = {
                  sidewalkLeftM: ed.crossSection?.sidewalkLeftM ?? 2.2,
                  bikeLaneLeftM: ed.crossSection?.bikeLaneLeftM ?? 0,
                  sidewalkRightM: ed.crossSection?.sidewalkRightM ?? 2.2,
                  bikeLaneRightM: ed.crossSection?.bikeLaneRightM ?? 0,
                  ...patch,
                };
              }, false);

            const segs: Array<{ label: string; w: number; color: string }> = [
              { label: 'پیاده‌رو', w: cs.sidewalkLeftM, color: '#cbd5e1' },
              { label: 'دوچرخه', w: cs.bikeLaneLeftM, color: '#10b981' },
              { label: 'سواره‌رو', w: cs.carriageBwdM, color: '#475569' },
              { label: 'رفوژ', w: cs.medianM, color: '#16a34a' },
              { label: 'سواره‌رو', w: cs.carriageFwdM, color: '#334155' },
              { label: 'دوچرخه', w: cs.bikeLaneRightM, color: '#10b981' },
              { label: 'پیاده‌رو', w: cs.sidewalkRightM, color: '#cbd5e1' },
            ].filter((s) => s.w > 0.05);
            const totalSafe = Math.max(1, cs.totalRowM);
            let curX = 0;

            return (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[10.5px] font-extrabold text-indigo-950">
                  <span>مقطع عرضی (حریم مغازه تا مغازه)</span>
                  <span className="font-mono text-indigo-700">{cs.totalRowM.toFixed(1)} m</span>
                </div>

                {/* Live proportional SVG cross-section schematic */}
                <div className="rounded-lg bg-white border border-indigo-200 p-1.5" dir="ltr">
                  <svg viewBox="0 0 240 42" className="w-full h-10">
                    {segs.map((s, idx) => {
                      const sw = (s.w / totalSafe) * 240;
                      const x = curX;
                      curX += sw;
                      return (
                        <g key={idx}>
                          <rect x={x} y={10} width={Math.max(1, sw - 0.8)} height={20} rx={1.5} fill={s.color} />
                          {sw > 22 && (
                            <text x={x + sw / 2} y={23} textAnchor="middle" fontSize="6.5" fontWeight="700" fill={s.color === '#cbd5e1' ? '#0f172a' : '#ffffff'}>
                              {s.w.toFixed(1)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    <line x1={0} y1={8} x2={0} y2={34} stroke="#1e293b" strokeWidth={2} />
                    <line x1={240} y1={8} x2={240} y2={34} stroke="#1e293b" strokeWidth={2} />
                    <text x={120} y={39} textAnchor="middle" fontSize="6.5" fill="#475569" fontWeight="700">
                      {`ROW Total: ${cs.totalRowM.toFixed(1)} m`}
                    </text>
                  </svg>
                </div>

                <div className="grid grid-cols-4 gap-1 text-[9px]" dir="ltr">
                  <label><span className="block text-center text-slate-500">پیاده‌رو چپ</span><input type="number" step={0.2} min={0} max={8} value={cs.sidewalkLeftM} onChange={(e) => updCs({ sidewalkLeftM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-indigo-200 bg-white py-0.5 font-bold" /></label>
                  <label><span className="block text-center text-slate-500">دوچرخه چپ</span><input type="number" step={0.2} min={0} max={4} value={cs.bikeLaneLeftM} onChange={(e) => updCs({ bikeLaneLeftM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-indigo-200 bg-white py-0.5 font-bold" /></label>
                  <label><span className="block text-center text-slate-500">دوچرخه راست</span><input type="number" step={0.2} min={0} max={4} value={cs.bikeLaneRightM} onChange={(e) => updCs({ bikeLaneRightM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-indigo-200 bg-white py-0.5 font-bold" /></label>
                  <label><span className="block text-center text-slate-500">پیاده‌رو راست</span><input type="number" step={0.2} min={0} max={8} value={cs.sidewalkRightM} onChange={(e) => updCs({ sidewalkRightM: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-indigo-200 bg-white py-0.5 font-bold" /></label>
                </div>

                {/* Longitudinal grade profile */}
                <div className="flex items-center justify-between gap-1.5 rounded-lg bg-white border border-indigo-200 px-2 py-1 text-[9.5px]">
                  <span className="font-bold text-slate-700">شیب طولی پل/زیرگذر:</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold ${
                        gInfo.status === 'critical'
                          ? 'bg-red-100 text-red-800'
                          : gInfo.status === 'steep'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                      dir="ltr"
                    >
                      {gInfo.gradePct.toFixed(1)}%
                    </span>
                    <input
                      type="number"
                      step={0.5}
                      min={-15}
                      max={15}
                      value={edge.gradeOverridePct ?? ''}
                      placeholder="خودکار"
                      onChange={(e) =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          ed.gradeOverridePct = e.target.value === '' ? undefined : Number(e.target.value);
                        }, false)
                      }
                      className="w-14 text-center rounded border border-slate-300 py-0.5 text-[9px] font-bold"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Phase C: Speed Bumps, Speed Cameras & Traffic Signs */}
          {(() => {
            const bumps = edge.speedBumps ?? [];
            const cams = edge.speedCameras ?? [];
            const signs = edge.trafficSigns ?? [];
            return (
              <div className="rounded-xl border border-amber-300 bg-amber-50/45 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="text-[10.5px] font-extrabold text-amber-950">سرعت‌گیر، دوربین و تابلو</span>
                  <div className="flex gap-1">
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          ed.speedBumps = [
                            ...(ed.speedBumps ?? []),
                            {
                              id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                              stationM: Math.round(lenM * 0.45),
                              style: 'asphalt',
                              targetSpeedKmh: 25,
                              enabled: true,
                            },
                          ];
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[9px] font-bold"
                    >
                      + سرعت‌گیر
                    </button>
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          ed.speedCameras = [
                            ...(ed.speedCameras ?? []),
                            {
                              id: `cam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                              stationM: Math.round(lenM * 0.6),
                              limitKmh: Math.max(30, edge.speedLimit - 10),
                              kind: 'spot',
                              dir: 'both',
                              violationsLogged: 0,
                              enabled: true,
                            },
                          ];
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[9px] font-bold"
                    >
                      + دوربین
                    </button>
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const ed = d.edges[edge.id];
                          if (!ed) return;
                          ed.trafficSigns = [
                            ...(ed.trafficSigns ?? []),
                            {
                              id: `sg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                              stationM: Math.round(lenM * 0.25),
                              kind: 'detour',
                              side: 1,
                              enabled: true,
                            },
                          ];
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-[9px] font-bold"
                    >
                      + تابلو
                    </button>
                  </div>
                </div>

                {bumps.map((sb) => {
                  const updSb = (patch: Partial<typeof sb>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.speedBumps?.find((x) => x.id === sb.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={sb.id} className="rounded-lg bg-white border border-amber-200 p-1.5 space-y-1 text-[9.5px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-amber-900">سرعت‌گیر · متر {sb.stationM}</span>
                        <div className="flex gap-1">
                          <select
                            value={sb.style}
                            onChange={(ev) => {
                              const st = ev.target.value as typeof sb.style;
                              updSb({ style: st, targetSpeedKmh: st === 'plastic' ? 15 : st === 'raised_table' ? 35 : 25 });
                            }}
                            className="border border-slate-300 rounded px-1 py-0.5 font-bold"
                          >
                            <option value="plastic">پلاستیکی (۱۵)</option>
                            <option value="asphalt">آسفالتی (۲۵)</option>
                            <option value="raised_table">برآمدگی عابر (۳۵)</option>
                          </select>
                          <button
                            onClick={() => onUpdateNetwork((d) => { const ed = d.edges[edge.id]; if (ed?.speedBumps) ed.speedBumps = ed.speedBumps.filter((x) => x.id !== sb.id); })}
                            className="p-0.5 rounded border border-red-200 text-red-600"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1" dir="ltr">
                        <label><span className="block text-center text-slate-500">مکان (m)</span><input type="number" min={2} max={Math.max(4, Math.round(lenM - 2))} value={Math.round(sb.stationM)} onChange={(ev) => updSb({ stationM: Math.max(2, Math.min(lenM - 2, Number(ev.target.value) || 2)) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" /></label>
                        <label><span className="block text-center text-slate-500">سرعت هدف (km/h)</span><input type="number" min={10} max={50} value={sb.targetSpeedKmh} onChange={(ev) => updSb({ targetSpeedKmh: Math.max(10, Math.min(50, Number(ev.target.value) || 20)) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" /></label>
                      </div>
                    </div>
                  );
                })}

                {cams.map((cam) => {
                  const updCam = (patch: Partial<typeof cam>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.speedCameras?.find((x) => x.id === cam.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={cam.id} className="rounded-lg bg-white border border-rose-200 p-1.5 space-y-1 text-[9.5px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-rose-900">دوربین · تخلف: {cam.violationsLogged ?? 0}</span>
                        <div className="flex gap-1">
                          <select value={cam.kind} onChange={(ev) => updCam({ kind: ev.target.value as typeof cam.kind })} className="border border-slate-300 rounded px-1 py-0.5 font-bold">
                            <option value="spot">نقطه‌ای</option>
                            <option value="average">میانگین</option>
                          </select>
                          <button
                            onClick={() => onUpdateNetwork((d) => { const ed = d.edges[edge.id]; if (ed?.speedCameras) ed.speedCameras = ed.speedCameras.filter((x) => x.id !== cam.id); })}
                            className="p-0.5 rounded border border-red-200 text-red-600"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1" dir="ltr">
                        <label><span className="block text-center text-slate-500">مکان (m)</span><input type="number" min={2} max={Math.max(4, Math.round(lenM - 2))} value={Math.round(cam.stationM)} onChange={(ev) => updCam({ stationM: Math.max(2, Math.min(lenM - 2, Number(ev.target.value) || 2)) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" /></label>
                        <label><span className="block text-center text-slate-500">حد مجاز (km/h)</span><input type="number" min={20} max={120} step={5} value={cam.limitKmh} onChange={(ev) => updCam({ limitKmh: Math.max(20, Math.min(120, Number(ev.target.value) || 40)) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold" /></label>
                      </div>
                    </div>
                  );
                })}

                {signs.map((sg) => {
                  const updSg = (patch: Partial<typeof sg>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.trafficSigns?.find((x) => x.id === sg.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={sg.id} className="rounded-lg bg-white border border-teal-200 p-1.5 flex items-center justify-between gap-1 text-[9.5px]">
                      <select value={sg.kind} onChange={(ev) => updSg({ kind: ev.target.value as typeof sg.kind })} className="border border-slate-300 rounded px-1 py-0.5 font-bold">
                        <option value="detour">تابلو انحراف</option>
                        <option value="no_uturn">دوربرگردان ممنوع</option>
                        <option value="oneway">یک‌طرفه</option>
                        <option value="stop">ایست</option>
                        <option value="school_zone">منطقه مدرسه</option>
                        <option value="speed_limit">محدودیت سرعت</option>
                        <option value="tow_away">حمل با جرثقیل</option>
                      </select>
                      <input type="number" min={2} max={Math.max(4, Math.round(lenM - 2))} value={Math.round(sg.stationM)} onChange={(ev) => updSg({ stationM: Math.max(2, Math.min(lenM - 2, Number(ev.target.value) || 2)) })} className="w-12 text-center rounded border border-slate-300 py-0.5 font-bold" dir="ltr" />
                      <button
                        onClick={() => onUpdateNetwork((d) => { const ed = d.edges[edge.id]; if (ed?.trafficSigns) ed.trafficSigns = ed.trafficSigns.filter((x) => x.id !== sg.id); })}
                        className="p-0.5 rounded border border-red-200 text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}

                {/* Phase BS: Standalone Map-Placed Traffic Furniture (Directional Signs, Cones, Flexible Cylinders, Solar Cat's Eyes, Mirrors) */}
                {(() => {
                  const furn = edge.furnitureAssets ?? [];
                  return (
                    <div className="mt-2 pt-2 border-t border-teal-200 space-y-1.5">
                      <div className="flex items-center justify-between text-[9.5px] font-extrabold text-teal-950">
                        <span>تجهیزات تکمیلی روی نقشه ({furn.length})</span>
                        <button
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              const ed = d.edges[edge.id];
                              if (!ed) return;
                              const k: TrafficFurnitureKind = 'directional_sign_overhead';
                              const meta = TRAFFIC_FURNITURE_META[k];
                              ed.furnitureAssets = [
                                ...(ed.furnitureAssets ?? []),
                                {
                                  id: `fa_${Date.now().toString(36)}`,
                                  stationM: Math.round(lenM * 0.5),
                                  kind: k,
                                  quantity: meta.defaultQty,
                                  side: meta.defaultSide,
                                  enabled: true,
                                },
                              ];
                            })
                          }
                          className="px-2 py-0.5 rounded bg-teal-700 hover:bg-teal-800 text-white font-bold text-[9px]"
                        >
                          + افزودن تجهیز
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(['directional_sign_post', 'flexible_cylinder', 'traffic_cone', 'cat_eyes_solar', 'convex_mirror', 'solar_flashing_beacon'] as TrafficFurnitureKind[]).map((fk) => (
                          <button
                            key={fk}
                            onClick={() =>
                              onUpdateNetwork((d) => {
                                const ed = d.edges[edge.id];
                                if (!ed) return;
                                const meta = TRAFFIC_FURNITURE_META[fk];
                                ed.furnitureAssets = [
                                  ...(ed.furnitureAssets ?? []),
                                  {
                                    id: `fa_${Date.now().toString(36)}_${fk.slice(0, 3)}`,
                                    stationM: Math.round(lenM * 0.5),
                                    kind: fk,
                                    quantity: meta.defaultQty,
                                    side: meta.defaultSide,
                                    enabled: true,
                                  },
                                ];
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 font-bold text-[8.4px]"
                          >
                            + {TRAFFIC_FURNITURE_META[fk].label.split(' ')[0]} {TRAFFIC_FURNITURE_META[fk].label.split(' ')[1] ?? ''}
                          </button>
                        ))}
                      </div>
                      {furn.map((fa) => {
                        const updFa = (patch: Partial<typeof fa>) =>
                          onUpdateNetwork((d) => {
                            const t = d.edges[edge.id]?.furnitureAssets?.find((x) => x.id === fa.id);
                            if (t) Object.assign(t, patch);
                          }, false);
                        const meta = TRAFFIC_FURNITURE_META[fa.kind];
                        return (
                          <div key={fa.id} className="rounded-lg bg-white border border-teal-200 p-1.5 space-y-1 text-[9px]">
                            <div className="flex items-center gap-1">
                              <select
                                value={fa.kind}
                                onChange={(ev) => {
                                  const nk = ev.target.value as TrafficFurnitureKind;
                                  const nm = TRAFFIC_FURNITURE_META[nk];
                                  updFa({ kind: nk, quantity: nm.defaultQty, side: nm.defaultSide });
                                }}
                                className="flex-1 border border-slate-300 rounded px-1 py-0.5 font-bold"
                              >
                                {(Object.keys(TRAFFIC_FURNITURE_META) as TrafficFurnitureKind[]).map((k) => (
                                  <option key={k} value={k}>{TRAFFIC_FURNITURE_META[k].label}</option>
                                ))}
                              </select>
                              <button
                                onClick={() =>
                                  onUpdateNetwork((d) => {
                                    const ed = d.edges[edge.id];
                                    if (ed?.furnitureAssets) ed.furnitureAssets = ed.furnitureAssets.filter((x) => x.id !== fa.id);
                                  })
                                }
                                className="p-0.5 rounded border border-red-200 text-red-600"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5 text-[8.6px]">
                              <label className="flex items-center gap-0.5">
                                <span>متراژ:</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={Math.max(2, Math.round(lenM - 1))}
                                  value={Math.round(fa.stationM)}
                                  onChange={(ev) => updFa({ stationM: Math.max(1, Math.min(lenM - 1, Number(ev.target.value) || 1)) })}
                                  className="w-11 text-center rounded border border-slate-300 py-0.5 font-bold"
                                  dir="ltr"
                                />
                              </label>
                              <label className="flex items-center gap-0.5">
                                <span>تعداد ({meta.unit}):</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={fa.quantity}
                                  onChange={(ev) => updFa({ quantity: Math.max(1, Number(ev.target.value) || 1) })}
                                  className="w-11 text-center rounded border border-slate-300 py-0.5 font-bold"
                                  dir="ltr"
                                />
                              </label>
                              <select
                                value={fa.side}
                                onChange={(ev) => updFa({ side: Number(ev.target.value) as -1 | 0 | 1 })}
                                className="rounded border border-slate-300 px-1 py-0.5 font-bold"
                              >
                                <option value={1}>راست</option>
                                <option value={0}>وسط</option>
                                <option value={-1}>چپ</option>
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            );
          })()}

          {/* Phase G: Riverbank floodway toggle + quick test accident */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/45 p-2 space-y-1.5 text-[9.5px]">
            <label className="flex items-center justify-between gap-2 cursor-pointer font-bold text-sky-950">
              <span>کنارگذر رودخانه (بسته‌شدن خودکار در باران)</span>
              <input
                type="checkbox"
                checked={isRiverbankBypassEdge(edge)}
                onChange={(ev) =>
                  onUpdateNetwork((d) => {
                    const ed = d.edges[edge.id];
                    if (ed) ed.isRiverbank = ev.target.checked;
                  })
                }
                className="accent-sky-700"
              />
            </label>
            <button
              onClick={() =>
                onUpdateNetwork((d) => {
                  createRoadIncident(d, { edgeId: edge.id, stationM: Math.round(lenM * 0.5), cause: 'manual' });
                })
              }
              className="w-full py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              + ثبت تصادف آزمایشی روی این معبر
            </button>
          </div>

          {/* Phase H: Plastic-separated BRT / Bus-only lane segments with broken bollard gaps (e.g. Setad <-> Namazi) */}
          {(() => {
            const segs = edge.busLaneSegments ?? [];
            return (
              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-2 space-y-1.5 text-[9.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-rose-950">خط ویژه و جداکننده پلاستیکی (ستاد–نمازی)</span>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        const maxL = Math.max(1, ed.lanesForward) - 1;
                        ed.busLaneSegments = [
                          ...(ed.busLaneSegments ?? []),
                          {
                            id: `bls_${Date.now().toString(36)}`,
                            startM: 10,
                            endM: Math.max(30, Math.round(lenM - 10)),
                            dir: 'fwd',
                            laneIndex: maxL,
                            hasPlasticSeparator: true,
                            brokenGapStationsM: [Math.round(lenM * 0.35), Math.round(lenM * 0.7)],
                            exclusive: true,
                          },
                        ];
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[9px] font-bold"
                  >
                    + قطعه خط ویژه
                  </button>
                </div>
                {segs.map((seg) => {
                  const updSeg = (patch: Partial<typeof seg>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.busLaneSegments?.find((x) => x.id === seg.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={seg.id} className="rounded-lg bg-white border border-rose-200 p-1.5 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <select value={seg.dir} onChange={(ev) => updSeg({ dir: ev.target.value as typeof seg.dir })} className="border border-slate-300 rounded px-1 py-0.5 font-bold">
                          <option value="fwd">فقط رفت</option>
                          <option value="bwd">فقط برگشت</option>
                          <option value="both">هر دو جهت</option>
                        </select>
                        <label className="flex items-center gap-1 font-bold">
                          <input type="checkbox" checked={seg.exclusive} onChange={(ev) => updSeg({ exclusive: ev.target.checked })} />
                          اختصاصی
                        </label>
                        <label className="flex items-center gap-1 font-bold">
                          <input type="checkbox" checked={seg.hasPlasticSeparator} onChange={(ev) => updSeg({ hasPlasticSeparator: ev.target.checked })} />
                          جداکننده
                        </label>
                        <button
                          onClick={() => onUpdateNetwork((d) => { const ed = d.edges[edge.id]; if (ed?.busLaneSegments) ed.busLaneSegments = ed.busLaneSegments.filter((x) => x.id !== seg.id); })}
                          className="p-0.5 text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1" dir="ltr">
                        <label><span className="block text-center text-slate-500">شروع (m)</span><input type="number" value={seg.startM} onChange={(ev) => updSeg({ startM: Number(ev.target.value) || 0 })} className="w-full text-center rounded border py-0.5 font-bold" /></label>
                        <label><span className="block text-center text-slate-500">پایان (m)</span><input type="number" value={seg.endM} onChange={(ev) => updSeg({ endM: Number(ev.target.value) || 20 })} className="w-full text-center rounded border py-0.5 font-bold" /></label>
                        <label><span className="block text-center text-slate-500">لاین (0=راست)</span><input type="number" min={0} max={5} value={seg.laneIndex} onChange={(ev) => updSeg({ laneIndex: Math.max(0, Number(ev.target.value) || 0) })} className="w-full text-center rounded border py-0.5 font-bold" /></label>
                      </div>
                      <div className="flex items-center gap-3 text-[9px] font-bold">
                        <label className="flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(seg.anprPointToPoint)} onChange={(ev) => updSeg({ anprPointToPoint: ev.target.checked })} />
                          ANPR بازه‌ای (ضد دورزدن)
                        </label>
                        <label className="flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(seg.allowRightTurnAccess)} onChange={(ev) => updSeg({ allowRightTurnAccess: ev.target.checked })} />
                          گردش راست ۳۰m آخر
                        </label>
                      </div>
                      <label className="block">
                        <span className="text-slate-600 block">فواصل شکستگی جداکننده (m، با کاما):</span>
                        <input
                          type="text"
                          defaultValue={seg.brokenGapStationsM.join(', ')}
                          onBlur={(ev) => {
                            const vals = ev.target.value
                              .split(',')
                              .map((x) => Number(x.trim()))
                              .filter((x) => Number.isFinite(x) && x >= 0);
                            updSeg({ brokenGapStationsM: vals });
                          }}
                          className="w-full rounded border px-1.5 py-0.5 font-mono text-[9px]"
                          dir="ltr"
                        />
                      </label>
                      <button
                        onClick={() => setBlCompare(compareBusLaneRemoval(net, edge.id, seg.id))}
                        className="w-full py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold"
                      >
                        مقایسه اثر برداشتن/حفظ خط ویژه (A/B)
                      </button>
                      {blCompare && blCompare.segId === seg.id && (
                        <div className="rounded bg-indigo-50 border border-indigo-200 p-1.5 text-[8.8px] space-y-0.5 text-indigo-950">
                          <div className="flex justify-between font-bold">
                            <span>سواری: {blCompare.withBusLane.carSpeedKmh} ← {blCompare.withoutBusLane.carSpeedKmh} km/h</span>
                            <span dir="ltr">{blCompare.carDeltaPct >= 0 ? "+" : ""}{blCompare.carDeltaPct}%</span>
                          </div>
                          <div className="flex justify-between font-bold">
                            <span>اتوبوس: {blCompare.withBusLane.busSpeedKmh} ← {blCompare.withoutBusLane.busSpeedKmh} km/h</span>
                            <span dir="ltr">{blCompare.busDeltaPct >= 0 ? "+" : ""}{blCompare.busDeltaPct}%</span>
                          </div>
                          <div className="text-indigo-800">{blCompare.verdict}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Phase I: Road safety markings, cat eyes, reflective curbs, colored bumps & ped guardrails */}
          {(() => {
            const sfs = edge.safetyFeatures ?? [];
            const kinds = Object.keys(SAFETY_FEATURE_META) as RoadSafetyFeatureKind[];
            return (
              <div className="rounded-xl border border-yellow-300 bg-yellow-50/45 p-2 space-y-1.5 text-[9.5px]">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="font-extrabold text-yellow-950">خط‌کشی، چشم‌گربه‌ای، شب‌نما و نرده عابر</span>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (!ed) return;
                        ed.safetyFeatures = [
                          ...(ed.safetyFeatures ?? []),
                          {
                            id: `sf_${Date.now().toString(36)}`,
                            kind: 'cat_eyes',
                            startM: 10,
                            endM: Math.max(25, Math.round(lenM - 10)),
                            side: 0,
                            enabled: true,
                          },
                        ];
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-yellow-600 hover:bg-yellow-700 text-white text-[9px] font-bold"
                  >
                    + تجهیز ایمنی
                  </button>
                </div>
                {sfs.map((sf) => {
                  const updSf = (patch: Partial<typeof sf>) =>
                    onUpdateNetwork((d) => {
                      const t = d.edges[edge.id]?.safetyFeatures?.find((x) => x.id === sf.id);
                      if (t) Object.assign(t, patch);
                    }, false);
                  return (
                    <div key={sf.id} className="rounded bg-white border border-yellow-200 p-1.5 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <select value={sf.kind} onChange={(ev) => updSf({ kind: ev.target.value as RoadSafetyFeatureKind })} className="border rounded px-1 py-0.5 font-bold max-w-[175px]">
                          {kinds.map((k) => (
                            <option key={k} value={k}>{SAFETY_FEATURE_META[k].label}</option>
                          ))}
                        </select>
                        <select value={sf.side} onChange={(ev) => updSf({ side: Number(ev.target.value) as -1 | 0 | 1 })} className="border rounded px-1 py-0.5 font-bold">
                          <option value={0}>وسط</option>
                          <option value={1}>راست</option>
                          <option value={-1}>چپ</option>
                        </select>
                        <button
                          onClick={() => onUpdateNetwork((d) => { const ed = d.edges[edge.id]; if (ed?.safetyFeatures) ed.safetyFeatures = ed.safetyFeatures.filter((x) => x.id !== sf.id); })}
                          className="p-0.5 text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1" dir="ltr">
                        <label><span className="block text-center text-slate-500">شروع (m)</span><input type="number" value={sf.startM} onChange={(ev) => updSf({ startM: Number(ev.target.value) || 0 })} className="w-full text-center rounded border py-0.5 font-bold" /></label>
                        <label><span className="block text-center text-slate-500">پایان (m)</span><input type="number" value={sf.endM} onChange={(ev) => updSf({ endM: Number(ev.target.value) || 20 })} className="w-full text-center rounded border py-0.5 font-bold" /></label>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Portal inflow injection */}
          <div className="pt-2 border-t border-neutral-100 space-y-1">
            <div className="flex justify-between text-[10.5px] font-semibold text-neutral-600">
              <span>تزریق ترافیک از ابتدا (veh/h)</span>
              <span className="tabular-nums font-bold text-blue-700">{edge.spawnRateForward}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1600}
              step={40}
              value={edge.spawnRateForward}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateNetwork((d) => {
                  if (d.edges[edge.id]) d.edges[edge.id].spawnRateForward = v;
                }, false);
              }}
              className="studio-range w-full"
            />
          </div>

          <div className="flex gap-1.5 pt-1">
            <button
              onClick={() => onStraightenEdge(edge.id)}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              صاف کردن قوس
            </button>
            <button
              onClick={onDeleteSelected}
              className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-semibold flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Building / Land Use Inspector ---
  if (selectedBuildingId && net.buildings[selectedBuildingId]) {
    const b = net.buildings[selectedBuildingId];
    const meta = LAND_USE_META[b.type];
    const genRate = Math.round(b.units * b.tripRatePerUnit);
    return (
      <div className="fixed top-[68px] right-3 z-30 w-[min(288px,calc(100vw-1.5rem))] max-h-[calc(100dvh-155px)] overflow-y-auto studio-scroll rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5 bg-[#fafaf7]">
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded shadow-sm border border-black/15" style={{ backgroundColor: meta.color }} />
            <input
              type="text"
              value={b.name ?? ''}
              placeholder={meta.label}
              onChange={(e) => {
                const v = e.target.value;
                onUpdateNetwork((d) => {
                  if (d.buildings[b.id]) d.buildings[b.id].name = v;
                }, false);
              }}
              className="text-xs font-bold text-[#1a1e21] bg-transparent border-b border-transparent focus:border-[#5bc13d] outline-none w-40"
            />
          </div>
          <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-3 text-xs">
          <select
            value={b.type}
            onChange={(e) => {
              const t = e.target.value as LandUseType;
              onUpdateNetwork((d) => {
                if (d.buildings[b.id]) {
                  const tm = LAND_USE_META[t];
                  d.buildings[b.id].type = t;
                  d.buildings[b.id].tripRatePerUnit = tm.tripRate;
                  if (tm.isQueueGenerator) {
                    d.buildings[b.id].serviceServers = tm.defaultServers;
                    d.buildings[b.id].queueCapacity = tm.defaultQueueCap;
                    d.buildings[b.id].avgServiceSec = tm.defaultServiceSec;
                    d.buildings[b.id].parkingCap = tm.defaultParkingCap;
                    d.buildings[b.id].spillbackEnabled = true;
                  }
                }
              });
            }}
            className="w-full rounded-xl border border-neutral-200 px-2.5 py-1.5 bg-white font-semibold"
          >
            {(Object.keys(LAND_USE_META) as LandUseType[]).map((t) => (
              <option key={t} value={t}>
                {LAND_USE_META[t].label}
              </option>
            ))}
          </select>

          <div>
            <div className="flex justify-between text-[10.5px] font-semibold text-neutral-600 mb-1">
              <span>ظرفیت / تعداد واحد</span>
              <span className="tabular-nums font-bold text-neutral-900">{b.units} واحد</span>
            </div>
            <input
              type="range"
              min={4}
              max={80}
              step={2}
              value={b.units}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateNetwork((d) => {
                  if (d.buildings[b.id]) d.buildings[b.id].units = v;
                }, false);
              }}
              className="studio-range w-full"
            />
          </div>

          <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 flex items-center justify-between">
            <span className="text-blue-800 font-semibold">تولید ترافیک پایه:</span>
            <span className="font-extrabold text-blue-900 tabular-nums">{genRate} سفر/ساعت</span>
          </div>

          {/* Phase 4: M/M/c/K TripGenerator & Spillback Controls */}
          {(() => {
            const isGen = b.spillbackEnabled ?? Boolean(meta.isQueueGenerator || (b.serviceServers ?? 0) > 0 || (b.parkingCap ?? 0) > 0);
            const cVal = b.serviceServers ?? meta.defaultServers ?? 2;
            const kVal = b.queueCapacity ?? meta.defaultQueueCap ?? 6;
            const svcSec = b.avgServiceSec ?? meta.defaultServiceSec ?? 60;
            const pCap = b.parkingCap ?? meta.defaultParkingCap ?? 0;
            const rho = Number(((genRate / 3600) * svcSec / Math.max(1, cVal)).toFixed(2));
            const updB = (patch: Partial<typeof b>) =>
              onUpdateNetwork((d) => {
                if (d.buildings[b.id]) Object.assign(d.buildings[b.id], patch);
              }, false);
            return (
              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-2.5 space-y-2 text-[10.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-rose-950">مدل صف M/M/c/K و پس‌زدگی</span>
                  <button
                    onClick={() => updB({ spillbackEnabled: !isGen })}
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${isGen ? 'bg-rose-600 text-white border-rose-700' : 'bg-white text-slate-600 border-slate-300'}`}
                  >
                    {isGen ? 'فعال' : 'غیرفعال'}
                  </button>
                </div>
                {isGen && (
                  <>
                    <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-white border border-rose-100 tabular-nums">
                      <span className="text-slate-600">ضریب اشغال (ρ = λ/cμ):</span>
                      <span className={`font-black ${rho >= 1 ? 'text-red-700' : rho >= 0.75 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {rho} {rho >= 1 ? '(اشباع!)' : rho >= 0.75 ? '(شلوغ)' : '(روان)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                      <label className="space-y-0.5">
                        <span className="block text-center text-[9.5px] text-slate-500">باجه / پمپ (c)</span>
                        <input type="number" min={1} max={16} value={cVal} onChange={(e) => updB({ serviceServers: Math.max(1, Number(e.target.value) || 1) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold bg-white" />
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-center text-[9.5px] text-slate-500">ظرفیت صف (K)</span>
                        <input type="number" min={0} max={40} value={kVal} onChange={(e) => updB({ queueCapacity: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold bg-white" />
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-center text-[9.5px] text-slate-500">زمان سرویس (s)</span>
                        <input type="number" min={8} max={600} step={5} value={svcSec} onChange={(e) => updB({ avgServiceSec: Math.max(8, Number(e.target.value) || 8) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold bg-white" />
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-center text-[9.5px] text-slate-500">ظرفیت پارکینگ</span>
                        <input type="number" min={0} max={400} step={5} value={pCap} onChange={(e) => updB({ parkingCap: Math.max(0, Number(e.target.value) || 0) })} className="w-full text-center rounded border border-slate-300 py-0.5 font-bold bg-white" />
                      </label>
                    </div>
                    <button
                      onClick={() => {
                        onUpdateNetwork((d) => {
                          const tb = d.buildings[b.id];
                          if (!tb) return;
                          if (tb.oppositeEdgeId) {
                            tb.oppositeEdgeId = undefined;
                            return;
                          }
                          let bestId: string | undefined;
                          let bestD = 55;
                          for (const ed of Object.values(d.edges)) {
                            if (ed.id === tb.attachedEdgeId) continue;
                            const n1 = d.nodes[ed.fromNodeId];
                            const n2 = d.nodes[ed.toNodeId];
                            if (!n1 || !n2) continue;
                            const mx = (n1.x + n2.x) * 0.5;
                            const my = (n1.y + n2.y) * 0.5;
                            const dist = Math.hypot(mx - tb.x, my - tb.y);
                            if (dist < bestD) {
                              bestD = dist;
                              bestId = ed.id;
                            }
                          }
                          if (bestId) tb.oppositeEdgeId = bestId;
                        });
                      }}
                      className={`w-full py-1.5 rounded-lg font-bold text-[10px] border ${
                        b.oppositeEdgeId
                          ? 'bg-violet-600 text-white border-violet-700'
                          : 'bg-white text-violet-800 border-violet-300 hover:bg-violet-50'
                      }`}
                    >
                      {b.oppositeEdgeId ? 'قطع اتصال به لاین مقابل بلوار' : 'اتصال به لاین مقابل بلوار (دوربرگردان/ورود)'}
                    </button>
                  </>
                )}
              </div>
            );
          })()}

          {/* Phase J: Exact Custom Polygon Footprint Editor for Traffic-Generating Land Use */}
          {(() => {
            const pts = b.polygonPoints ?? [];
            const area = pts.length >= 3 ? computePolygonAreaM2(pts) : 0;
            return (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2 space-y-1.5 text-[9.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-emerald-950">چندضلعی دقیق کاربری {area > 0 ? `(${area} m²)` : ""}</span>
                  <div className="flex gap-1">
                    <button
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const tb = d.buildings[b.id];
                          if (!tb) return;
                          const r = 18 * Math.max(0.6, tb.scale);
                          tb.polygonPoints = [
                            { x: Math.round(tb.x - r), y: Math.round(tb.y - r * 0.7) },
                            { x: Math.round(tb.x + r), y: Math.round(tb.y - r * 0.7) },
                            { x: Math.round(tb.x + r), y: Math.round(tb.y + r * 0.7) },
                            { x: Math.round(tb.x - r), y: Math.round(tb.y + r * 0.7) },
                          ];
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold text-[8.8px]"
                    >
                      {pts.length >= 3 ? "بازنشانی مستطیل" : "+ مستطیل"}
                    </button>
                    {onToggleDrawPolygon && (
                      <button
                        onClick={() => onToggleDrawPolygon(b.id)}
                        className={`px-1.5 py-0.5 rounded font-bold text-[8.5px] ${drawingPolygonBuildingId === b.id ? "bg-amber-600 text-white animate-pulse" : "bg-indigo-600 text-white"}`}
                        title="روی نقشه کلیک کنید تا رئوس چندضلعی به ترتیب ثبت شوند"
                      >
                        {drawingPolygonBuildingId === b.id ? "اتمام رسم ✓" : "کلیک روی نقشه"}
                      </button>
                    )}
                    {area > 0 && (
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const tb = d.buildings[b.id];
                            if (!tb) return;
                            tb.parkingCap = Math.max(2, Math.round(area / 28));
                            tb.queueCapacity = Math.max(3, Math.round(area / 140));
                            tb.serviceServers = Math.max(1, Math.min(8, Math.round(area / 350)));
                            tb.spillbackEnabled = true;
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-teal-600 text-white font-bold text-[8.5px]"
                        title="تعیین خودکار ظرفیت پارکینگ و صف بر اساس مساحت"
                      >
                        پیشنهاد ظرفیت
                      </button>
                    )}
                    {pts.length > 0 && (
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const tb = d.buildings[b.id];
                            if (tb?.polygonPoints?.length) tb.polygonPoints.pop();
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[8.5px]"
                        title="حذف آخرین رأس ثبت‌شده بدون پاک کردن کل محدوده"
                      >
                        واگرد رأس
                      </button>
                    )}
                    {pts.length > 0 && (
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const tb = d.buildings[b.id];
                            if (!tb?.polygonPoints?.length) return;
                            const last = tb.polygonPoints[tb.polygonPoints.length - 1];
                            tb.polygonPoints.push({ x: last.x + 12, y: last.y + 8 });
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-white border border-emerald-400 text-emerald-900 font-bold text-[8.8px]"
                      >
                        + راس
                      </button>
                    )}
                  </div>
                </div>
                {pts.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto studio-scroll" dir="ltr">
                    {pts.map((p, idx) => (
                      <div key={idx} className="grid grid-cols-7 gap-1 items-center text-[9px]">
                        <span className="font-bold text-emerald-900">P{idx + 1}</span>
                        <input
                          type="number"
                          value={Math.round(p.x)}
                          onChange={(ev) =>
                            onUpdateNetwork((d) => {
                              const tp = d.buildings[b.id]?.polygonPoints?.[idx];
                              if (tp) tp.x = Number(ev.target.value) || 0;
                            }, false)
                          }
                          className="col-span-2 text-center rounded border bg-white py-0.5 font-mono"
                        />
                        <input
                          type="number"
                          value={Math.round(p.y)}
                          onChange={(ev) =>
                            onUpdateNetwork((d) => {
                              const tp = d.buildings[b.id]?.polygonPoints?.[idx];
                              if (tp) tp.y = Number(ev.target.value) || 0;
                            }, false)
                          }
                          className="col-span-2 text-center rounded border bg-white py-0.5 font-mono"
                        />
                        <button
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              const tb = d.buildings[b.id];
                              if (tb?.polygonPoints) tb.polygonPoints.splice(idx, 1);
                            })
                          }
                          className="col-span-2 text-red-600 font-bold text-center"
                        >
                          حذف
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex justify-between items-center pt-1">
            <button
              onClick={() => onUpdateNetwork((d) => { if (d.buildings[b.id]) d.buildings[b.id].rotation += Math.PI / 6; })}
              className="px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-semibold"
            >
              چرخش ۳۰°
            </button>
            <button
              onClick={onDeleteSelected}
              className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-semibold flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Traffic Injector Pin Inspector ---
  if (selectedInjectorId && net.injectors[selectedInjectorId]) {
    const inj = net.injectors[selectedInjectorId];
    return (
      <div className="fixed top-[68px] right-3 z-30 w-[min(288px,calc(100vw-1.5rem))] max-h-[calc(100dvh-155px)] overflow-y-auto studio-scroll rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5 bg-[#fafaf7]">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-blue-600" />
            <input
              type="text"
              value={inj.label}
              onChange={(e) => {
                const v = e.target.value;
                onUpdateNetwork((d) => {
                  if (d.injectors[inj.id]) d.injectors[inj.id].label = v;
                }, false);
              }}
              className="text-xs font-bold text-[#1a1e21] bg-transparent outline-none w-44"
            />
          </div>
          <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-neutral-700">وضعیت تزریق</span>
            <button
              onClick={() => onUpdateNetwork((d) => { if (d.injectors[inj.id]) d.injectors[inj.id].enabled = !d.injectors[inj.id].enabled; })}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                inj.enabled ? 'bg-[#5bc13d] text-white' : 'bg-neutral-200 text-neutral-600'
              }`}
            >
              {inj.enabled ? 'فعال' : 'متوقف'}
            </button>
          </div>

          <div>
            <div className="flex justify-between text-[10.5px] font-semibold text-neutral-600 mb-1">
              <span>شدت جریان (خودرو در ساعت)</span>
              <span className="tabular-nums font-extrabold text-blue-700">{inj.ratePerHour} veh/h</span>
            </div>
            <input
              type="range"
              min={60}
              max={1800}
              step={20}
              value={inj.ratePerHour}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateNetwork((d) => {
                  if (d.injectors[inj.id]) d.injectors[inj.id].ratePerHour = v;
                }, false);
              }}
              className="studio-range w-full"
            />
          </div>

          <div className="space-y-1.5 pt-1 border-t border-neutral-100">
            <div className="text-[10.5px] font-semibold text-neutral-600">ترکیب ناوگان</div>
            {(
              [
                { k: 'car', label: 'سواری / SUV' },
                { k: 'taxi', label: 'تاکسی شیراز' },
                { k: 'motorcycle', label: 'موتورسیکلت' },
                { k: 'bus', label: 'اتوبوس / BRT' },
                { k: 'truck', label: 'کامیون / بار' },
              ] as const
            ).map((m) => (
              <div key={m.k} className="flex items-center gap-2">
                <span className="w-24 text-[11px] text-neutral-600">{m.label}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={inj.vehicleMix[m.k] ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateNetwork((d) => {
                      if (d.injectors[inj.id]) d.injectors[inj.id].vehicleMix[m.k] = v;
                    }, false);
                  }}
                  className="studio-range flex-1"
                />
                <span className="w-8 text-left tabular-nums text-[10.5px] font-bold">
                  {Math.round((inj.vehicleMix[m.k] ?? 0) * 100)}%
                </span>
              </div>
            ))}
          </div>

          <button
            onClick={onDeleteSelected}
            className="w-full py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-semibold flex items-center justify-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            حذف نقطه تزریق
          </button>
        </div>
      </div>
    );
  }

  return null;
};
