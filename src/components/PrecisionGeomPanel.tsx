import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Lock,
  Maximize2,
  Pentagon,
  Plus,
  Printer,
  RotateCw,
  Ruler,
  Scissors,
  Spline,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  MEDIAN_STYLE_META,
  type ChannelIsland,
  type ChannelIslandStyle,
  type CornerFilletMode,
  type DualMedianStrip,
  type LoopIslandSurfaceStyle,
  type MedianStyle,
  type Point2D,
  type PrecisionToolTab,
  type ShirazNetwork,
} from '../sim/types';
import {
  applyDualMedianGapWidth,
  applyRoadLoopTransform,
  buildContractorDxf,
  buildContractorScheduleCsv,
  buildPresetIslandPolygon,
  computeDualMedianGeometry,
  computeEdgeCurvatureMetrics,
  computeIslandPolygon,
  computeLoopInnerContour,
  computeLoopOverrideEffective,
  computeLoopOverridePolygon,
  computePolyStats,
  computeRoadAlignmentGeometry,
  ensureLoopOverrideControlShape,
  formatStation,
  extractLoopControlShape,
  getCornerFillet,
  getIslandVertexRadii,
  lockTangentAtNode,
  setEdgeSagitta,
  setIslandDimensions,
  setIslandEdgeAngle,
  setIslandEdgeLength,
  setRoadEdgeTotalWidth,
  setRoadLoopEdgeLength,
  snapshotRoadLoop,
  type DetectedIslandCandidate,
  type LoopSurroundingMode,
  type RoadAlignmentSpec,
  type RoadLoopSnapshot,
} from '../sim/precisionGeom';
import { getEdgeCurve, getEdgeTotalWidth, getIncidentEdges } from '../sim/geometry';
import { downloadTextFile } from '../utils/format';
import type { CornerRef } from '../render/renderer';

interface PrecisionGeomPanelProps {
  net: ShirazNetwork;
  activeTab: PrecisionToolTab;
  onChangeTab: (tab: PrecisionToolTab) => void;
  selectedIslandId: string | null;
  selectedLoop?: { key: string; edgeIds: string[]; nodeIds: string[] } | null;
  loopMode?: LoopSurroundingMode;
  onChangeLoopMode?: (mode: LoopSurroundingMode) => void;
  selectedDualMedianId: string | null;
  selectedCorner: CornerRef | null;
  selectedNodeId?: string | null;
  selectedEdgeId: string | null;
  detectedIslands?: DetectedIslandCandidate[];
  geoDrawKind: 'island' | 'dual_median' | null;
  geoDrawPoints: Point2D[];
  mapCenter: Point2D;
  onSelectIsland: (id: string | null) => void;
  onSelectLoop?: (lp: { key: string; edgeIds: string[]; nodeIds: string[] } | null) => void;
  onPromoteLoopToIsland?: (lp: { key: string; edgeIds: string[]; nodeIds: string[] }) => void;
  onSelectDualMedian: (id: string | null) => void;
  onEditDetectedIsland?: (cand: DetectedIslandCandidate) => void;
  onHoverIslandVertex?: (idx: number | null) => void;
  onStartDraw: (kind: 'island' | 'dual_median') => void;
  onAddPolarPoint: (lengthM: number, angleDeg: number) => void;
  onUndoDrawPoint: () => void;
  onFinishDraw: () => void;
  onCancelDraw: () => void;
  onUpdateNetwork: (mutator: (net: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onStartTwoPointPick?: (edgeId: string, kind: 'median_cut' | 'width_override' | 'road_cut' | 'bus_bay' | 'parking_bay') => void;
  roadAlignSpec?: RoadAlignmentSpec | null;
  onStartRoadAlign?: () => void;
  onChangeRoadAlign?: (next: RoadAlignmentSpec | null) => void;
  onCommitRoadAlign?: () => void;
  onCancelRoadAlign?: () => void;
  onOpenExecPlan?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn') => void;
  onClose: () => void;
}

const ISLAND_STYLES: Array<{ id: ChannelIslandStyle; label: string }> = [
  { id: 'empty', label: 'خالی' },
  { id: 'removed', label: 'حذف / هم‌سطح' },
  { id: 'paved', label: 'آسفالت تیره' },
  { id: 'raised_curb', label: 'جدول سنگی' },
  { id: 'green', label: 'فضای سبز + درخت' },
  { id: 'hatched_gore', label: 'هاشور گوِر' },
];

export const PrecisionGeomPanel: React.FC<PrecisionGeomPanelProps> = ({
  net,
  activeTab,
  onChangeTab,
  selectedIslandId,
  selectedLoop,
  loopMode: loopModeProp,
  onChangeLoopMode,
  selectedDualMedianId,
  selectedCorner,
  selectedNodeId,
  selectedEdgeId,
  detectedIslands,
  geoDrawKind,
  geoDrawPoints,
  mapCenter,
  onSelectIsland,
  onSelectLoop,
  onPromoteLoopToIsland,
  onSelectDualMedian,
  onEditDetectedIsland,
  onHoverIslandVertex,
  onStartDraw,
  onAddPolarPoint,
  onUndoDrawPoint,
  onFinishDraw,
  onCancelDraw,
  onUpdateNetwork,
  onStartTwoPointPick,
  roadAlignSpec,
  onStartRoadAlign,
  onChangeRoadAlign,
  onCommitRoadAlign,
  onCancelRoadAlign,
  onOpenExecPlan,
  onNotify,
  onClose,
}) => {
  const [polarLen, setPolarLen] = useState(14);
  const [polarAng, setPolarAng] = useState(0);
  const [targetGapInput, setTargetGapInput] = useState<string>('');
  const [loopScaleX, setLoopScaleX] = useState(100);
  const [loopScaleY, setLoopScaleY] = useState(100);
  const [loopOffsetM, setLoopOffsetM] = useState(0);
  const [loopRotDeg, setLoopRotDeg] = useState(0);
  const [localLoopMode, setLocalLoopMode] = useState<LoopSurroundingMode>('fixed_roads');
  const loopMode = loopModeProp ?? localLoopMode;
  const setLoopMode = (m: LoopSurroundingMode) => {
    setLocalLoopMode(m);
    onChangeLoopMode?.(m);
  };
  const loopSnapRef = useRef<{ key: string; snap: RoadLoopSnapshot } | null>(null);

  useEffect(() => {
    const existingOv = selectedLoop ? net.loopOverrides?.[selectedLoop.key] : undefined;
    if (existingOv) {
      setLoopScaleX(Math.round((existingOv.scaleX || 1) * 100));
      setLoopScaleY(Math.round((existingOv.scaleY || 1) * 100));
      setLoopOffsetM(existingOv.offsetM || 0);
      setLoopRotDeg(existingOv.rotDeg || 0);
    } else {
      setLoopScaleX(100);
      setLoopScaleY(100);
      setLoopOffsetM(0);
      setLoopRotDeg(0);
    }
    loopSnapRef.current = null;
  }, [selectedLoop?.key]);

  const applyLoopXf = (next: {
    sx?: number;
    sy?: number;
    off?: number;
    outerCutM?: number;
    rot?: number;
    mode?: LoopSurroundingMode;
    style?: LoopIslandSurfaceStyle;
  }) => {
    if (!selectedLoop) return;
    const prevMode = loopMode;
    const mode = next.mode ?? loopMode;
    const sx = next.sx ?? loopScaleX;
    const sy = next.sy ?? loopScaleY;
    const off = next.off ?? loopOffsetM;
    const rot = next.rot ?? loopRotDeg;
    setLoopScaleX(sx);
    setLoopScaleY(sy);
    setLoopOffsetM(off);
    setLoopRotDeg(rot);
    setLoopMode(mode);

    if (mode === 'fixed_roads') {
      // Strictly non-destructive inner island/curb override — 0.000m / 0.000° / 0.000px change to surrounding streets or gore triangles!
      if (prevMode !== 'fixed_roads' && next.mode === 'fixed_roads') {
        // Switching back to locked mode without resetting sliders keeps current streets untouched
        loopSnapRef.current = null;
        return;
      }
      const lp = selectedLoop;
      onUpdateNetwork((d) => {
        if (!d.loopOverrides) d.loopOverrides = {};
        const prev = d.loopOverrides[lp.key];
        const baseContour = prev?.baseContour?.length
          ? prev.baseContour
          : computeLoopInnerContour(d, lp.edgeIds, lp.nodeIds, 0.9);
        if (baseContour.length < 3) return;
        const elevCounts = new Map<number, number>();
        for (const eid of lp.edgeIds) {
          const ev = d.edges[eid]?.elevation ?? 0;
          elevCounts.set(ev, (elevCounts.get(ev) ?? 0) + 1);
        }
        let dominantElev: -1 | 0 | 1 | 2 = prev?.elevation ?? 0;
        let bestC = -1;
        for (const [ev, c] of elevCounts) {
          if (c > bestC) {
            bestC = c;
            dominantElev = ev as -1 | 0 | 1 | 2;
          }
        }
        d.loopOverrides[lp.key] = {
          key: lp.key,
          edgeIds: [...lp.edgeIds],
          nodeIds: [...lp.nodeIds],
          baseContour,
          scaleX: sx / 100,
          scaleY: sy / 100,
          offsetM: off,
          outerCutM: next.outerCutM !== undefined ? next.outerCutM : (prev?.outerCutM ?? 0),
          rotDeg: rot,
          dx: prev?.dx ?? 0,
          dy: prev?.dy ?? 0,
          style: next.style ?? prev?.style ?? 'cream',
          elevation: dominantElev,
        };
      }, false);
      return;
    }

    // Real road-geometry transform ('along_axis' or 'free'): clear any non-destructive inner override first
    if (!loopSnapRef.current || loopSnapRef.current.key !== selectedLoop.key) {
      loopSnapRef.current = {
        key: selectedLoop.key,
        snap: snapshotRoadLoop(net, selectedLoop.nodeIds, selectedLoop.edgeIds),
      };
    }
    const baseSnap = loopSnapRef.current.snap;
    const lp = selectedLoop;
    onUpdateNetwork((d) => {
      if (d.loopOverrides?.[lp.key]) delete d.loopOverrides[lp.key];
      applyRoadLoopTransform(d, baseSnap, lp.nodeIds, lp.edgeIds, {
        scaleX: sx / 100,
        scaleY: sy / 100,
        offsetM: off,
        rotDeg: rot,
        mode,
      });
    }, false);
  };

  const island: ChannelIsland | undefined = selectedIslandId ? net.islands?.[selectedIslandId] : undefined;
  const dual: DualMedianStrip | undefined = selectedDualMedianId ? net.dualMedians?.[selectedDualMedianId] : undefined;
  const edge = selectedEdgeId ? net.edges[selectedEdgeId] : undefined;
  const edgeCurv = edge ? computeEdgeCurvatureMetrics(edge, net.nodes) : null;

  const cornerNode = selectedCorner ? net.nodes[selectedCorner.nodeId] : undefined;
  const cornerOverride =
    cornerNode && selectedCorner ? getCornerFillet(cornerNode, selectedCorner.fromEdgeId, selectedCorner.toEdgeId) : undefined;

  const addPresetIsland = (shape: 'triangle' | 'rect' | 'diamond') => {
    const id = `isl_${Date.now().toString(36)}`;
    const pts = buildPresetIslandPolygon(mapCenter, shape, shape === 'rect' ? 18 : 16, shape === 'rect' ? 9 : 14, 0);
    onUpdateNetwork((d) => {
      if (!d.islands) d.islands = {};
      d.islands[id] = {
        id,
        name: shape === 'triangle' ? 'لچکی مثلثی' : shape === 'diamond' ? 'لچکی لوزی' : 'جزیره مستطیلی',
        source: 'custom_drawn',
        points: pts,
        style: shape === 'triangle' ? 'hatched_gore' : 'green',
        curbRadius: 2.0,
        setbackM: 0,
        rotationDeg: 0,
        scaleX: 1,
        scaleY: 1,
        hatchAngleDeg: 45,
        elevation: 0,
        closedForVehicles: true,
      };
    });
    onSelectIsland(id);
    onNotify('لچکی آماده ایجاد شد — نقاط آن را روی نقشه جابه‌جا یا با اعداد دقیق تنظیم کنید');
  };

  return (
    <div className="fixed top-[68px] right-3 z-40 w-[338px] max-h-[calc(100vh-146px)] overflow-y-auto studio-scroll rounded-2xl bg-white/97 backdrop-blur-md border border-black/15 shadow-hud">
      {/* Sticky Header + Tabs (never scroll out of sight!) */}
      <div className="sticky top-0 z-20 bg-[#fafaf7] border-b border-black/10">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-emerald-600" />
            <span className="text-xs font-extrabold text-[#1a1e21]">ابزار دقیق هندسه، لچکی و انحنا</span>
          </div>
          <div className="flex items-center gap-1">
            {onOpenExecPlan && (
              <button
                onClick={onOpenExecPlan}
                title="پلان اجرایی چاپی دقیق (A3 / A4 PDF, SVG, DXF, CSV)"
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
              >
                <Printer className="w-3 h-3" />
                پلان چاپی
              </button>
            )}
            <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Always-visible 4 Tabs */}
        <div className="grid grid-cols-4 gap-1 p-2 bg-neutral-50">
          {(
            [
              { id: 'island', label: 'لچکی', icon: <Pentagon className="w-3.5 h-3.5" /> },
              { id: 'dual_median', label: 'دو باند', icon: <Maximize2 className="w-3.5 h-3.5" /> },
              { id: 'corner_curve', label: 'انحنا/گوشه', icon: <Spline className="w-3.5 h-3.5" /> },
              { id: 'draw', label: 'ترسیم', icon: <Ruler className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => onChangeTab(t.id)}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-bold transition ${
                activeTab === t.id
                  ? 'bg-[#1a1e21] text-white shadow-sm'
                  : 'bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-100'
              }`}
            >
              {t.icon}
              <span className="whitespace-nowrap">{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-3.5 space-y-3 text-xs">
        {/* ==================== TAB 1: CHANNEL ISLAND (لچکی) ==================== */}
        {activeTab === 'island' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-[10.5px] text-emerald-950 leading-relaxed">
              روی هر <b>میدان یا لچکی خط‌چین سبز</b> کلیک کنید تا <b>خودِ شکل واقعی خیابان</b> اصلاح شود (جابه‌جایی گره‌ها، خم‌کردن اضلاع، مقیاس و عرض). اگر خواستید، بعداً می‌توانید پوشش جدید اضافه یا رسم کنید.
            </div>

            <div className="grid grid-cols-4 gap-1">
              <button
                onClick={() => onStartDraw('island')}
                className="col-span-2 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
              >
                <Ruler className="w-3 h-3" />
                رسم دقیق چندضلعی
              </button>
              <button onClick={() => addPresetIsland('triangle')} className="py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[10px] font-bold">
                + مثلث
              </button>
              <button onClick={() => addPresetIsland('rect')} className="py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[10px] font-bold">
                + مستطیل
              </button>
            </div>

            {selectedLoop && !island && (() => {
              const activeOv = net.loopOverrides?.[selectedLoop.key];
              const contour = activeOv
                ? computeLoopOverridePolygon(activeOv)
                : computeLoopInnerContour(net, selectedLoop.edgeIds, selectedLoop.nodeIds, 0.9);
              const lStats = contour.length >= 3 ? computePolyStats(contour) : null;
              const avgRoadW =
                selectedLoop.edgeIds.reduce((sum, eid) => sum + (net.edges[eid] ? getEdgeTotalWidth(net.edges[eid]) : 3), 0) /
                Math.max(1, selectedLoop.edgeIds.length);

              return (
                <div className="rounded-xl border border-blue-300 bg-blue-50/50 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-blue-950">اصلاح شکل واقعی حلقه</span>
                    <div className="flex items-center gap-1">
                      {activeOv ? (
                        <button
                          onClick={() => {
                            const k = selectedLoop.key;
                            onUpdateNetwork((d) => {
                              if (d.loopOverrides) delete d.loopOverrides[k];
                            });
                            setLoopScaleX(100);
                            setLoopScaleY(100);
                            setLoopOffsetM(0);
                            setLoopRotDeg(0);
                            onNotify('شکل داخلی حلقه به حالت اولیه بازگشت', 'ok');
                          }}
                          className="px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 bg-white border border-amber-200 hover:bg-amber-50 rounded"
                        >
                          بازنشانی
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setLoopScaleX(100);
                            setLoopScaleY(100);
                            setLoopOffsetM(0);
                            setLoopRotDeg(0);
                            loopSnapRef.current = null;
                            onNotify('مقدار تغییر شکل تثبیت شد', 'ok');
                          }}
                          className="px-1.5 py-0.5 text-[9.5px] font-bold text-blue-700 bg-white border border-blue-200 hover:bg-blue-100 rounded"
                          title="تثبیت تغییر شکل فعلی به عنوان مبنای جدید"
                        >
                          تثبیت
                        </button>
                      )}
                      <button
                        onClick={() => onSelectLoop?.(null)}
                        className="px-1.5 py-0.5 text-[9.5px] font-bold text-neutral-600 hover:bg-neutral-200 rounded"
                      >
                        بستن
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1 text-center tabular-nums">
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">مساحت حفره</div>
                      <div className="font-extrabold text-blue-900">{lStats ? lStats.area.toFixed(1) : '—'} m²</div>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">محیط</div>
                      <div className="font-extrabold text-blue-900">{lStats ? lStats.perimeter.toFixed(1) : '—'} m</div>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">ضلع / گره</div>
                      <div className="font-extrabold text-blue-900">{selectedLoop.edgeIds.length}</div>
                    </div>
                  </div>

                  {/* Surrounding-street lock mode — prevents twisting/shifting nearby roads! */}
                  <div className="space-y-1">
                    <div className="text-[9.5px] font-bold text-blue-950">وضعیت معابر اطراف هنگام تغییر اندازه:</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'fixed_roads', label: 'قفل کامل معابر' },
                          { id: 'along_axis', label: 'هم‌راستا با محور' },
                          { id: 'free', label: 'آزاد' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          onClick={() => applyLoopXf({ mode: m.id })}
                          className={`py-1 rounded-md text-[9.5px] font-bold border transition ${
                            loopMode === m.id
                              ? 'bg-blue-700 text-white border-blue-800'
                              : 'bg-white text-neutral-700 border-neutral-200 hover:bg-blue-50'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-[9px] text-neutral-600 leading-relaxed">
                      {loopMode === 'fixed_roads'
                        ? 'خیابان‌ها و لچکی‌های اطراف حتی ۱ پیکسل هم تغییر نمی‌کنند؛ فقط شکل و اندازهٔ جزیرهٔ داخلی و جدول آن ویرایش می‌شود.'
                        : loopMode === 'along_axis'
                        ? 'گره‌ها فقط روی امتداد خودِ خیابان‌های متصل می‌لغزند (۰° کج‌شدگی و بدون خم‌شدن معابر اطراف).'
                        : 'تمام گره‌های حلقه آزادانه تغییر اندازه می‌یابند.'}
                    </div>
                  </div>

                  <div className="text-[9.5px] text-blue-900 bg-white/80 border border-blue-100 rounded-lg px-2 py-1 leading-relaxed">
                    {loopMode === 'fixed_roads'
                      ? 'روی نقشه: ۸ دستگیرهٔ دور کادر (گوشه‌ها و میان‌اضلاع) تغییر اندازه، دایرهٔ ↻ بالا چرخش (Shift = قفل نسبت/۱۵°) و ✥ جابه‌جایی داخلی را بدون تغییر معابر اطراف انجام می‌دهند.'
                      : 'روی نقشه: لوزی‌های سبزآبی قوس اضلاع، دایره‌های آبی گره‌ها و دایره مرکزی ✥ کل حلقه را تغییر می‌دهند.'}
                  </div>

                  <div className="space-y-2 pt-1 border-t border-blue-200/70">
                    <NumSlider
                      label="بزرگ / کوچک کردن شعاع کل (± متر)"
                      value={loopMode === 'fixed_roads' && activeOv ? activeOv.offsetM : loopOffsetM}
                      min={-12}
                      max={20}
                      step={0.25}
                      onChange={(v) => applyLoopXf({ off: v })}
                    />
                    {loopMode === 'fixed_roads' && (
                      <NumSlider
                        label="برش بیرونی جدول خارجی (متر)"
                        value={activeOv?.outerCutM ?? 0}
                        min={0}
                        max={14}
                        step={0.25}
                        onChange={(v) => applyLoopXf({ outerCutM: v })}
                      />
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <NumSlider
                        label="مقیاس X (%)"
                        value={loopMode === 'fixed_roads' && activeOv ? Math.round(activeOv.scaleX * 100) : loopScaleX}
                        min={25}
                        max={260}
                        step={1}
                        onChange={(v) => applyLoopXf({ sx: v })}
                      />
                      <NumSlider
                        label="مقیاس Y (%)"
                        value={loopMode === 'fixed_roads' && activeOv ? Math.round(activeOv.scaleY * 100) : loopScaleY}
                        min={25}
                        max={260}
                        step={1}
                        onChange={(v) => applyLoopXf({ sy: v })}
                      />
                    </div>
                    <NumSlider
                      label="چرخش کل شکل (درجه)"
                      value={loopMode === 'fixed_roads' && activeOv ? activeOv.rotDeg : loopRotDeg}
                      min={-180}
                      max={180}
                      step={1}
                      onChange={(v) => applyLoopXf({ rot: v })}
                    />
                    {loopMode === 'fixed_roads' && (
                      <div className="space-y-1 pt-0.5">
                        <div className="text-[9.5px] font-bold text-blue-950">پوشش داخل میدان / لچکی:</div>
                        <div className="grid grid-cols-5 gap-1">
                          {(
                            [
                              { id: 'cream', label: 'هم‌رنگ' },
                              { id: 'green', label: 'سبز' },
                              { id: 'raised_curb', label: 'جدول' },
                              { id: 'paved', label: 'آسفالت' },
                              { id: 'hatched_gore', label: 'هاشور' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              onClick={() => applyLoopXf({ style: st.id })}
                              className={`py-1 rounded-md text-[9px] font-bold border ${
                                (activeOv?.style ?? 'cream') === st.id
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-white text-neutral-700 border-neutral-200 hover:bg-emerald-50'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {loopMode !== 'fixed_roads' && (
                      <NumSlider
                        label="عرض آسفالت خیابان‌های دور حلقه (متر)"
                        value={Number(avgRoadW.toFixed(1))}
                        min={2.2}
                        max={14}
                        step={0.2}
                        onChange={(v) => {
                          loopSnapRef.current = null;
                          onUpdateNetwork((d) => {
                            setRoadEdgeTotalWidth(d, selectedLoop.edgeIds, v);
                          }, false);
                        }}
                      />
                    )}
                  </div>

                  {/* Full exact CAD vertex, corner & curve editor + contractor CSV/DXF export */}
                  {loopMode === 'fixed_roads' ? (() => {
                    const effOv = activeOv
                      ? computeLoopOverrideEffective(activeOv)
                      : (() => {
                          const base = computeLoopInnerContour(net, selectedLoop.edgeIds, selectedLoop.nodeIds, 0.9);
                          const ext = extractLoopControlShape(base);
                          return computeLoopOverrideEffective({
                            key: selectedLoop.key,
                            edgeIds: selectedLoop.edgeIds,
                            nodeIds: selectedLoop.nodeIds,
                            baseContour: base,
                            customPoints: ext.points,
                            edgeSagittas: ext.edgeSagittas,
                            vertexRadii: ext.points.map(() => 0),
                            vertexModes: ext.points.map(() => 'arc'),
                            scaleX: 1,
                            scaleY: 1,
                            offsetM: 0,
                            rotDeg: 0,
                            elevation: 0,
                          });
                        })();
                    const lp = selectedLoop;
                    const mutateLoopOv = (
                      fn: (ov: NonNullable<ShirazNetwork['loopOverrides']>[string], shape: ReturnType<typeof ensureLoopOverrideControlShape>) => void,
                      recordHistory = false
                    ) => {
                      onUpdateNetwork((d) => {
                        if (!d.loopOverrides) d.loopOverrides = {};
                        if (!d.loopOverrides[lp.key]) {
                          const base = computeLoopInnerContour(d, lp.edgeIds, lp.nodeIds, 0.9);
                          if (base.length < 3) return;
                          d.loopOverrides[lp.key] = {
                            key: lp.key,
                            edgeIds: [...lp.edgeIds],
                            nodeIds: [...lp.nodeIds],
                            baseContour: base,
                            scaleX: 1,
                            scaleY: 1,
                            offsetM: 0,
                            rotDeg: 0,
                            dx: 0,
                            dy: 0,
                            style: 'cream',
                            elevation: 0,
                          };
                        }
                        const ov = d.loopOverrides[lp.key];
                        const shape = ensureLoopOverrideControlShape(ov);
                        fn(ov, shape);
                      }, recordHistory);
                    };

                    const pts = effOv.points;
                    const nPts = pts.length;
                    const avgScale = ((Math.abs(activeOv?.scaleX ?? 1) + Math.abs(activeOv?.scaleY ?? 1)) * 0.5) || 1;
                    const shapePayload = {
                      points: effOv.points,
                      vertexRadii: effOv.vertexRadii,
                      vertexModes: effOv.vertexModes,
                      edgeSagittas: effOv.edgeSagittas,
                      areaM2: effOv.stats.area,
                      perimeterM: effOv.stats.perimeter,
                      notes: activeOv?.notes,
                      edgeIds: lp.edgeIds,
                    };

                    return (
                      <div className="space-y-2 pt-1 border-t border-blue-200/70">
                        <div className="grid grid-cols-3 gap-1 text-center tabular-nums text-[9px]">
                          <div className="bg-white rounded border border-blue-100 py-0.5">
                            <span className="text-neutral-500 block">عرض × طول</span>
                            <b className="text-blue-950" dir="ltr">{effOv.widthM}×{effOv.heightM}m</b>
                          </div>
                          <div className="bg-white rounded border border-blue-100 py-0.5">
                            <span className="text-neutral-500 block">محیط واقعی (کمان)</span>
                            <b className="text-teal-800">{effOv.totalArcLengthM} m</b>
                          </div>
                          <div className="bg-white rounded border border-blue-100 py-0.5">
                            <span className="text-neutral-500 block">تعداد نقاط</span>
                            <b className="text-blue-950">{nPts}</b>
                          </div>
                        </div>

                        <NumSlider
                          label="شعاع گردی پیش‌فرض همه گوشه‌ها (R متر)"
                          value={activeOv?.curbRadius ?? 0}
                          min={0}
                          max={20}
                          step={0.25}
                          onChange={(v) =>
                            mutateLoopOv((ov) => {
                              ov.curbRadius = Math.max(0, Math.min(20, v));
                            })
                          }
                        />
                        <div className="grid grid-cols-3 gap-1">
                          <button
                            onClick={() =>
                              mutateLoopOv((ov, sh) => {
                                const r = ov.curbRadius ?? 0;
                                sh.vertexRadii.fill(r);
                                sh.vertexModes.fill('arc');
                              }, true)
                            }
                            className="py-1 rounded-md bg-white border border-blue-200 text-[9px] font-bold text-blue-800 hover:bg-blue-50"
                          >
                            اعمال R همه
                          </button>
                          <button
                            onClick={() =>
                              mutateLoopOv((ov, sh) => {
                                ov.curbRadius = 0;
                                sh.vertexRadii.fill(0);
                                sh.vertexModes.fill('arc');
                              }, true)
                            }
                            className="py-1 rounded-md bg-white border border-neutral-200 text-[9px] font-bold text-neutral-700 hover:bg-neutral-100"
                          >
                            تیز کردن همه
                          </button>
                          <button
                            onClick={() =>
                              mutateLoopOv((_ov, sh) => {
                                sh.edgeSagittas.fill(0);
                              }, true)
                            }
                            className="py-1 rounded-md bg-white border border-teal-200 text-[9px] font-bold text-teal-800 hover:bg-teal-50"
                          >
                            صاف کردن اضلاع
                          </button>
                        </div>

                        <div className="text-[9.5px] font-bold text-blue-950 flex items-center justify-between">
                          <span>جدول دقیق اجرایی نقاط و قوس‌ها (P1..P{nPts})</span>
                          <span className="text-[8.5px] font-normal text-neutral-500">متر / درجه</span>
                        </div>
                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                          {effOv.edgeRows.map((row, i) => {
                            const nxtIdx = (i + 1) % nPts;
                            const curMode = row.cornerRadiusM <= 0.01 ? 'sharp' : row.cornerMode;
                            const rawR = activeOv?.vertexRadii?.[i] ?? activeOv?.curbRadius ?? 0;
                            const rawSag = activeOv?.edgeSagittas?.[i] ?? row.sagittaM;
                            return (
                              <div key={i} className="rounded-lg bg-white border border-blue-100 p-1.5 space-y-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[9.5px] font-extrabold text-blue-900 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
                                    P{i + 1}
                                  </span>
                                  <div className="flex items-center gap-0.5">
                                    {(
                                      [
                                        { id: 'sharp', label: 'تیز' },
                                        { id: 'arc', label: 'گرد' },
                                        { id: 'chamfer', label: 'پخ' },
                                      ] as const
                                    ).map((m) => (
                                      <button
                                        key={m.id}
                                        onClick={() =>
                                          mutateLoopOv((ov, sh) => {
                                            if (m.id === 'sharp') {
                                              sh.vertexRadii[i] = 0;
                                            } else {
                                              sh.vertexModes[i] = m.id;
                                              if ((sh.vertexRadii[i] ?? 0) <= 0.01) {
                                                sh.vertexRadii[i] = Math.max(1.0, ov.curbRadius ?? 1.5);
                                              }
                                            }
                                          }, true)
                                        }
                                        className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border ${
                                          curMode === m.id
                                            ? 'bg-blue-600 text-white border-blue-700'
                                            : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100'
                                        }`}
                                      >
                                        {m.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      title={`افزودن نقطه میانی بین P${i + 1} و P${nxtIdx + 1}`}
                                      onClick={() =>
                                        mutateLoopOv((_ov, sh) => {
                                          const a = sh.points[i];
                                          const b = sh.points[(i + 1) % sh.points.length];
                                          sh.points.splice(i + 1, 0, { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
                                          sh.vertexRadii.splice(i + 1, 0, 0);
                                          sh.vertexModes.splice(i + 1, 0, 'arc');
                                          sh.edgeSagittas.splice(i + 1, 0, 0);
                                        }, true)
                                      }
                                      className="p-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                    >
                                      <Plus className="w-2.5 h-2.5" />
                                    </button>
                                    {nPts > 3 && (
                                      <button
                                        title={`حذف نقطه P${i + 1}`}
                                        onClick={() =>
                                          mutateLoopOv((_ov, sh) => {
                                            if (sh.points.length <= 3) return;
                                            sh.points.splice(i, 1);
                                            sh.vertexRadii.splice(i, 1);
                                            sh.vertexModes.splice(i, 1);
                                            sh.edgeSagittas.splice(i, 1);
                                          }, true)
                                        }
                                        className="p-0.5 rounded bg-red-50 text-red-600 border border-red-200 hover:bg-red-100"
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="grid grid-cols-4 gap-1 text-[8.5px] tabular-nums">
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title="شعاع گوشه (متر)">
                                    <span className="text-neutral-500">R</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={25}
                                      step={0.2}
                                      value={Number(rawR.toFixed(2))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v) || v < 0) return;
                                        mutateLoopOv((_ov, sh) => {
                                          sh.vertexRadii[i] = Math.min(25, v / avgScale);
                                        });
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title={`طول وتر E${i + 1} (متر)`}>
                                    <span className="text-neutral-500">L</span>
                                    <input
                                      type="number"
                                      min={0.3}
                                      max={400}
                                      step={0.2}
                                      value={row.chordLenM}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v) || v < 0.3) return;
                                        mutateLoopOv((_ov, sh) => {
                                          const a = sh.points[i];
                                          const b = sh.points[(i + 1) % sh.points.length];
                                          const dx = b.x - a.x;
                                          const dy = b.y - a.y;
                                          const cur = Math.hypot(dx, dy) || 1;
                                          const targetLocal = v / avgScale;
                                          sh.points[(i + 1) % sh.points.length] = {
                                            x: a.x + (dx / cur) * targetLocal,
                                            y: a.y + (dy / cur) * targetLocal,
                                          };
                                        });
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title={`آزیموت ضلع E${i + 1} (درجه)`}>
                                    <span className="text-neutral-500">θ°</span>
                                    <input
                                      type="number"
                                      min={-360}
                                      max={360}
                                      step={1}
                                      value={row.angleDeg}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v)) return;
                                        mutateLoopOv((ov, sh) => {
                                          const a = sh.points[i];
                                          const b = sh.points[(i + 1) % sh.points.length];
                                          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                                          const rad = ((v - (ov.rotDeg || 0)) * Math.PI) / 180;
                                          sh.points[(i + 1) % sh.points.length] = {
                                            x: a.x + Math.cos(rad) * len,
                                            y: a.y - Math.sin(rad) * len,
                                          };
                                        });
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-teal-50 border border-teal-200 rounded px-1 py-0.5" title="خیز/انحنای قوس (+بیرون / -داخل متر)">
                                    <span className="text-teal-700 font-bold">قوس</span>
                                    <input
                                      type="number"
                                      min={-25}
                                      max={25}
                                      step={0.15}
                                      value={Number((rawSag * avgScale).toFixed(2))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v)) return;
                                        mutateLoopOv((_ov, sh) => {
                                          sh.edgeSagittas[i] = Math.max(-25, Math.min(25, v / avgScale));
                                        });
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none text-teal-950"
                                      dir="ltr"
                                    />
                                  </label>
                                </div>
                                {row.radiusM !== null && (
                                  <div className="text-[8.5px] text-teal-800 bg-teal-50/60 rounded px-1.5 py-0.5 flex items-center justify-between tabular-nums">
                                    <span>طول کمان واقعی: <b>{row.arcLenM.toFixed(2)} m</b></span>
                                    <span>شعاع قوس R: <b>{row.radiusM.toFixed(2)} m</b></span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <input
                          value={activeOv?.notes ?? ''}
                          onChange={(e) => {
                            const txt = e.target.value;
                            mutateLoopOv((ov) => { ov.notes = txt; });
                          }}
                          placeholder="یادداشت اجرایی مجری (مثلاً نوع و ارتفاع جدول، مصالح)..."
                          className="w-full px-2 py-1 rounded-lg bg-white border border-blue-200 text-[9.5px] outline-none focus:border-blue-500"
                        />

                        {/* Contractor-ready engineering exports */}
                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                          <button
                            onClick={() => {
                              const csv = buildContractorScheduleCsv(`میدان / لچکی ${lp.key}`, shapePayload);
                              downloadTextFile(`exec_schedule_${lp.key.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24)}.csv`, csv, 'text/csv;charset=utf-8');
                              onNotify('جدول دقیق ابعاد و مختصات (CSV / Excel) دانلود شد', 'ok');
                            }}
                            className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[9.5px] font-bold"
                          >
                            <Download className="w-3 h-3" />
                            خروجی جدول CSV
                          </button>
                          <button
                            onClick={() => {
                              const dxf = buildContractorDxf(net, {
                                points: effOv.points,
                                edgeSagittas: effOv.edgeSagittas,
                                edgeIds: lp.edgeIds,
                              });
                              downloadTextFile(`exec_plan_${lp.key.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24)}.dxf`, dxf, 'application/dxf');
                              onNotify('نقشه دقیق اجرایی AutoCAD (.DXF) دانلود شد', 'ok');
                            }}
                            className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#1a1e21] hover:bg-black text-white text-[9.5px] font-bold"
                          >
                            <Download className="w-3 h-3" />
                            خروجی DXF (CAD)
                          </button>
                        </div>
                      </div>
                    );
                  })() : (
                  <div className="space-y-1 pt-1 border-t border-blue-200/70">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-blue-950">اضلاع واقعی حلقه ({selectedLoop.edgeIds.length}):</span>
                      <button
                        onClick={() => {
                          loopSnapRef.current = null;
                          onUpdateNetwork((d) => {
                            for (const eid of selectedLoop.edgeIds) {
                              const ed = d.edges[eid];
                              if (ed) setEdgeSagitta(ed, d.nodes, 0);
                            }
                          });
                          onNotify('همهٔ اضلاع حلقه صاف شدند');
                        }}
                        className="px-1.5 py-0.5 text-[9px] font-bold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded"
                      >
                        صاف کردن همه
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                      {selectedLoop.edgeIds.map((eid, idx) => {
                        const ed = net.edges[eid];
                        if (!ed) return null;
                        const c = getEdgeCurve(ed, net.nodes);
                        const cm = computeEdgeCurvatureMetrics(ed, net.nodes);
                        const w = getEdgeTotalWidth(ed);
                        const nA = selectedLoop.nodeIds[idx];
                        const nB = selectedLoop.nodeIds[(idx + 1) % selectedLoop.nodeIds.length];
                        return (
                          <div key={eid} className="grid grid-cols-12 gap-1 items-center bg-white rounded-md border border-blue-100 px-1.5 py-1 text-[9.5px] tabular-nums">
                            <span className="col-span-2 font-extrabold text-blue-900">E{idx + 1}</span>
                            <label className="col-span-3 flex items-center gap-0.5" title="طول مستقیم ضلع (متر)">
                              <span className="text-[8.5px] text-neutral-400">L</span>
                              <input
                                type="number"
                                step="0.5"
                                value={Number((c?.length ?? 0).toFixed(1))}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (!Number.isFinite(val) || val < 1.5) return;
                                  loopSnapRef.current = null;
                                  onUpdateNetwork((d) => setRoadLoopEdgeLength(d, eid, nA, nB, val), false);
                                }}
                                className="w-full px-1 py-0.5 rounded border border-neutral-200 text-center font-bold bg-neutral-50"
                              />
                            </label>
                            <label className="col-span-4 flex items-center gap-0.5" title="انحنا / قوس ضلع (متر)">
                              <span className="text-[8.5px] text-teal-600">قوس</span>
                              <input
                                type="number"
                                step="0.25"
                                value={Number((cm?.sagittaM ?? 0).toFixed(2))}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (!Number.isFinite(val)) return;
                                  loopSnapRef.current = null;
                                  onUpdateNetwork((d) => {
                                    const target = d.edges[eid];
                                    if (target) setEdgeSagitta(target, d.nodes, val);
                                  }, false);
                                }}
                                className="w-full px-1 py-0.5 rounded border border-teal-200 text-center font-bold bg-teal-50/40"
                              />
                            </label>
                            <label className="col-span-3 flex items-center gap-0.5" title="عرض معبر (متر)">
                              <span className="text-[8.5px] text-neutral-400">W</span>
                              <input
                                type="number"
                                step="0.2"
                                min={2.2}
                                max={24}
                                value={Number(w.toFixed(1))}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (!Number.isFinite(val) || val < 2) return;
                                  loopSnapRef.current = null;
                                  onUpdateNetwork((d) => setRoadEdgeTotalWidth(d, [eid], val), false);
                                }}
                                className="w-full px-1 py-0.5 rounded border border-neutral-200 text-center font-bold bg-neutral-50"
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-1.5 border-t border-blue-200/70 space-y-1">
                      <span className="text-[9.5px] font-bold text-blue-950 block">شعاع گوشه / Fillet گره‌های حلقه (m):</span>
                      <div className="grid grid-cols-2 gap-1">
                        {selectedLoop.nodeIds.map((nid, idx) => {
                          const node = net.nodes[nid];
                          if (!node) return null;
                          const ePrev = selectedLoop.edgeIds[(idx - 1 + selectedLoop.edgeIds.length) % selectedLoop.edgeIds.length];
                          const eNext = selectedLoop.edgeIds[idx];
                          const cf = node.cornerFillets?.find(
                            (f) => (f.fromEdgeId === ePrev && f.toEdgeId === eNext) || (f.fromEdgeId === eNext && f.toEdgeId === ePrev)
                          );
                          return (
                            <label key={nid} className="flex items-center justify-between gap-1 bg-white rounded border border-blue-100 px-1.5 py-0.5 text-[9px]" dir="ltr">
                              <span className="font-bold text-blue-900">N{idx + 1}</span>
                              <input
                                type="number"
                                min={1}
                                max={60}
                                step={0.5}
                                value={cf?.radiusM ?? 8}
                                onChange={(e) => {
                                  const r = Math.max(1, Math.min(60, Number(e.target.value) || 8));
                                  onUpdateNetwork((d) => {
                                    const nd = d.nodes[nid];
                                    if (!nd) return;
                                    if (!nd.cornerFillets) nd.cornerFillets = [];
                                    const existing = nd.cornerFillets.find(
                                      (f) => (f.fromEdgeId === ePrev && f.toEdgeId === eNext) || (f.fromEdgeId === eNext && f.toEdgeId === ePrev)
                                    );
                                    if (existing) existing.radiusM = r;
                                    else nd.cornerFillets.push({ fromEdgeId: ePrev, toEdgeId: eNext, radiusM: r, mode: 'arc' });
                                  }, false);
                                }}
                                className="w-12 text-center rounded border border-slate-300 py-0.5 font-bold"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  )}

                  {/* Optional: only create a decorative inner island/gore if the user explicitly wants one */}
                  {onPromoteLoopToIsland && (
                    <button
                      onClick={() => onPromoteLoopToIsland(selectedLoop)}
                      className="w-full py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-dashed border-emerald-400 text-emerald-800 text-[10px] font-bold"
                    >
                      + افزودن پوشش / فضای سبز داخل این حلقه (اختیاری)
                    </button>
                  )}
                </div>
              );
            })()}

            {island ? (() => {
              const { stats } = computeIslandPolygon(island);
              return (
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <input
                      value={island.name ?? 'لچکی'}
                      onChange={(e) => {
                        const v = e.target.value;
                        onUpdateNetwork((d) => {
                          if (d.islands?.[island.id]) d.islands[island.id].name = v;
                        }, false);
                      }}
                      className="text-xs font-extrabold text-blue-950 bg-transparent border-b border-transparent focus:border-blue-500 outline-none w-36"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onSelectIsland(null)}
                        className="px-1.5 py-0.5 text-[9.5px] font-bold text-neutral-600 hover:bg-neutral-200 rounded"
                        title="لغو انتخاب"
                      >
                        بستن
                      </button>
                      <button
                        onClick={() => {
                          onUpdateNetwork((d) => {
                            if (d.islands) delete d.islands[island.id];
                          });
                          onSelectIsland(null);
                        }}
                        className="p-1 text-red-500 hover:bg-red-50 rounded"
                        title="حذف لچکی"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1 text-center tabular-nums">
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">مساحت</div>
                      <div className="font-extrabold text-blue-900">{Math.round(stats.area)} m²</div>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">محیط</div>
                      <div className="font-extrabold text-blue-900">{stats.perimeter.toFixed(1)} m</div>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 py-1">
                      <div className="text-[9px] text-neutral-500">رئوس</div>
                      <div className="font-extrabold text-blue-900">{island.points.length}</div>
                    </div>
                  </div>

                  {/* Exact bounding Width / Height controls (in meters) */}
                  {(() => {
                    const baseSt = computePolyStats(island.points);
                    const effW = baseSt.width * (island.scaleX || 1);
                    const effH = baseSt.height * (island.scaleY || 1);
                    return (
                      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                        <label className="flex items-center justify-between bg-white border border-blue-200 rounded-lg px-2 py-1 font-semibold">
                          <span className="text-neutral-600">عرض (X)</span>
                          <input
                            type="number"
                            min={0.5}
                            max={500}
                            step={0.5}
                            value={Number(effW.toFixed(1))}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v) || v < 0.5) return;
                              onUpdateNetwork((d) => {
                                const target = d.islands?.[island.id];
                                if (target) setIslandDimensions(target, v, undefined);
                              }, false);
                            }}
                            className="w-14 text-center font-extrabold tabular-nums bg-transparent outline-none text-blue-950"
                            dir="ltr"
                          />
                        </label>
                        <label className="flex items-center justify-between bg-white border border-blue-200 rounded-lg px-2 py-1 font-semibold">
                          <span className="text-neutral-600">طول (Y)</span>
                          <input
                            type="number"
                            min={0.5}
                            max={500}
                            step={0.5}
                            value={Number(effH.toFixed(1))}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v) || v < 0.5) return;
                              onUpdateNetwork((d) => {
                                const target = d.islands?.[island.id];
                                if (target) setIslandDimensions(target, undefined, v);
                              }, false);
                            }}
                            className="w-14 text-center font-extrabold tabular-nums bg-transparent outline-none text-blue-950"
                            dir="ltr"
                          />
                        </label>
                      </div>
                    );
                  })()}

                  {/* Style */}
                  <div className="grid grid-cols-3 gap-1">
                    {ISLAND_STYLES.map((st) => (
                      <button
                        key={st.id}
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            if (d.islands?.[island.id]) d.islands[island.id].style = st.id;
                          })
                        }
                        className={`py-1 px-1 rounded-lg text-[9.5px] font-bold border transition ${
                          island.style === st.id
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {/* Exact geometry sliders + numeric fields */}
                  <div className="space-y-2 pt-1 border-t border-blue-100">
                    <NumSlider
                      label="شعاع گردی پیش‌فرض همه گوشه‌ها (R متر)"
                      value={island.curbRadius}
                      min={0}
                      max={25}
                      step={0.25}
                      onChange={(v) =>
                        onUpdateNetwork((d) => {
                          if (d.islands?.[island.id]) d.islands[island.id].curbRadius = Math.max(0, Math.min(25, v));
                        }, false)
                      }
                    />
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const t = d.islands?.[island.id];
                            if (!t) return;
                            t.vertexRadii = undefined;
                            t.vertexModes = undefined;
                          })
                        }
                        className="py-1 rounded-md bg-white border border-blue-200 text-[9px] font-bold text-blue-800 hover:bg-blue-50"
                      >
                        اعمال R همه
                      </button>
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const t = d.islands?.[island.id];
                            if (!t) return;
                            t.curbRadius = 0;
                            t.vertexRadii = t.points.map(() => 0);
                            t.vertexModes = t.points.map(() => 'arc');
                          })
                        }
                        className="py-1 rounded-md bg-white border border-neutral-200 text-[9px] font-bold text-neutral-700 hover:bg-neutral-100"
                      >
                        تیز کردن همه
                      </button>
                      <button
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const t = d.islands?.[island.id];
                            if (!t) return;
                            t.edgeSagittas = t.points.map(() => 0);
                          })
                        }
                        className="py-1 rounded-md bg-white border border-teal-200 text-[9px] font-bold text-teal-800 hover:bg-teal-50"
                      >
                        صاف کردن ضلع
                      </button>
                    </div>
                    <NumSlider
                      label="عقب‌نشینی / تغییر سایز (متر)"
                      value={island.setbackM}
                      min={-12}
                      max={15}
                      step={0.25}
                      onChange={(v) =>
                        onUpdateNetwork((d) => {
                          if (d.islands?.[island.id]) d.islands[island.id].setbackM = Math.max(-12, Math.min(15, v));
                        }, false)
                      }
                    />
                    <NumSlider
                      label="زاویه چرخش (درجه)"
                      value={island.rotationDeg}
                      min={-180}
                      max={180}
                      step={1}
                      onChange={(v) =>
                        onUpdateNetwork((d) => {
                          if (d.islands?.[island.id]) d.islands[island.id].rotationDeg = Math.max(-180, Math.min(180, v));
                        }, false)
                      }
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <NumSlider
                        label="مقیاس X"
                        value={island.scaleX}
                        min={0.2}
                        max={3}
                        step={0.05}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.islands?.[island.id]) d.islands[island.id].scaleX = Math.max(0.2, Math.min(3, v));
                          }, false)
                        }
                      />
                      <NumSlider
                        label="مقیاس Y"
                        value={island.scaleY}
                        min={0.2}
                        max={3}
                        step={0.05}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.islands?.[island.id]) d.islands[island.id].scaleY = Math.max(0.2, Math.min(3, v));
                          }, false)
                        }
                      />
                    </div>
                    {island.style === 'hatched_gore' && (
                      <NumSlider
                        label="زاویه خطوط هاشور (درجه)"
                        value={island.hatchAngleDeg}
                        min={-90}
                        max={90}
                        step={5}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.islands?.[island.id]) d.islands[island.id].hatchAngleDeg = v;
                          }, false)
                        }
                      />
                    )}
                  </div>

                  {/* Per-vertex corner rounding (R_i, sharp/arc/chamfer) & per-edge length/angle table */}
                  {(() => {
                    const radii = getIslandVertexRadii(island);
                    const nPts = island.points.length;
                    return (
                      <div className="space-y-1.5 pt-2 border-t border-blue-200">
                        <div className="flex items-center justify-between text-[10px] font-extrabold text-blue-950">
                          <span>تنظیم دقیق هر گوشه و ضلع (P1..P{nPts})</span>
                          <span className="text-[9px] font-normal text-neutral-500">هاور = نمایش روی نقشه</span>
                        </div>
                        <div className="space-y-1.5 max-h-56 overflow-y-auto studio-scroll pl-0.5">
                          {island.points.map((pt, i) => {
                            const nxtIdx = (i + 1) % nPts;
                            const nxt = island.points[nxtIdx];
                            const segLen = Math.hypot(nxt.x - pt.x, nxt.y - pt.y);
                            const segAng = ((Math.atan2(-(nxt.y - pt.y), nxt.x - pt.x) * 180) / Math.PI + 360) % 360;
                            const rVal = radii[i] ?? 0;
                            const mode = island.vertexModes?.[i] ?? 'arc';
                            const sagVal = island.edgeSagittas?.[i] ?? 0;
                            const ensureArrays = (t: ChannelIsland) => {
                              if (!t.vertexRadii || t.vertexRadii.length !== t.points.length) {
                                t.vertexRadii = getIslandVertexRadii(t);
                              }
                              if (!t.vertexModes || t.vertexModes.length !== t.points.length) {
                                t.vertexModes = t.points.map((_, k) => t.vertexModes?.[k] ?? 'arc');
                              }
                              if (!t.edgeSagittas || t.edgeSagittas.length !== t.points.length) {
                                t.edgeSagittas = t.points.map((_, k) => t.edgeSagittas?.[k] ?? 0);
                              }
                            };
                            return (
                              <div
                                key={i}
                                onMouseEnter={() => onHoverIslandVertex?.(i)}
                                onMouseLeave={() => onHoverIslandVertex?.(null)}
                                className="rounded-lg bg-white border border-blue-100 hover:border-amber-400 p-1.5 space-y-1 transition"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                    P{i + 1}
                                  </span>
                                  <div className="flex items-center gap-0.5">
                                    {(
                                      [
                                        { id: 'sharp', label: 'تیز' },
                                        { id: 'arc', label: 'گرد' },
                                        { id: 'chamfer', label: 'پخ' },
                                      ] as const
                                    ).map((opt) => {
                                      const active =
                                        opt.id === 'sharp' ? rVal <= 0.05 : rVal > 0.05 && mode === opt.id;
                                      return (
                                        <button
                                          key={opt.id}
                                          onClick={() =>
                                            onUpdateNetwork((d) => {
                                              const t = d.islands?.[island.id];
                                              if (!t) return;
                                              ensureArrays(t);
                                              if (opt.id === 'sharp') {
                                                t.vertexRadii![i] = 0;
                                              } else {
                                                t.vertexModes![i] = opt.id;
                                                if ((t.vertexRadii![i] ?? 0) <= 0.05) {
                                                  t.vertexRadii![i] = Math.max(2.0, t.curbRadius || 2.5);
                                                }
                                              }
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                            active
                                              ? 'bg-blue-700 text-white border-blue-700'
                                              : 'bg-neutral-50 text-neutral-600 border-neutral-200'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      title="افزودن راس جدید وسط این ضلع"
                                      onClick={() =>
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (!t) return;
                                          ensureArrays(t);
                                          const a = t.points[i];
                                          const b = t.points[(i + 1) % t.points.length];
                                          t.points.splice(i + 1, 0, { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
                                          t.vertexRadii!.splice(i + 1, 0, t.curbRadius ?? 1.5);
                                          t.vertexModes!.splice(i + 1, 0, 'arc');
                                          t.edgeSagittas!.splice(i + 1, 0, 0);
                                        })
                                      }
                                      className="p-0.5 text-emerald-700 hover:bg-emerald-50 rounded"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                    <button
                                      title="حذف این راس"
                                      disabled={nPts <= 3}
                                      onClick={() =>
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (!t || t.points.length <= 3) return;
                                          ensureArrays(t);
                                          t.points.splice(i, 1);
                                          t.vertexRadii!.splice(i, 1);
                                          t.vertexModes!.splice(i, 1);
                                          t.edgeSagittas!.splice(i, 1);
                                        })
                                      }
                                      className="p-0.5 text-red-500 hover:bg-red-50 rounded disabled:opacity-30"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-4 gap-1 text-[9px] tabular-nums">
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title="شعاع فیلت/پخ گوشه (متر)">
                                    <span className="text-neutral-500">R</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={25}
                                      step={0.25}
                                      value={Number(rVal.toFixed(2))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v)) return;
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (!t) return;
                                          ensureArrays(t);
                                          t.vertexRadii![i] = Math.max(0, Math.min(25, v));
                                        }, false);
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title={`طول ضلع P${i + 1}→P${nxtIdx + 1} (متر)`}>
                                    <span className="text-neutral-500">L</span>
                                    <input
                                      type="number"
                                      min={0.5}
                                      max={500}
                                      step={0.2}
                                      value={Number(segLen.toFixed(1))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v) || v < 0.2) return;
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (t) setIslandEdgeLength(t, i, v);
                                        }, false);
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5" title={`زاویه ضلع P${i + 1}→P${nxtIdx + 1} (درجه)`}>
                                    <span className="text-neutral-500">θ°</span>
                                    <input
                                      type="number"
                                      min={-360}
                                      max={360}
                                      step={1}
                                      value={Number(segAng.toFixed(1))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v)) return;
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (t) setIslandEdgeAngle(t, i, v);
                                        }, false);
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none"
                                      dir="ltr"
                                    />
                                  </label>
                                  <label className="flex items-center justify-between bg-teal-50 border border-teal-200 rounded px-1 py-0.5" title={`قوس/خمش ضلع P${i + 1}→P${nxtIdx + 1} (+بیرون / -داخل متر)`}>
                                    <span className="text-teal-700 font-bold">قوس</span>
                                    <input
                                      type="number"
                                      min={-25}
                                      max={25}
                                      step={0.25}
                                      value={Number(sagVal.toFixed(2))}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (!Number.isFinite(v)) return;
                                        onUpdateNetwork((d) => {
                                          const t = d.islands?.[island.id];
                                          if (!t) return;
                                          ensureArrays(t);
                                          t.edgeSagittas![i] = Math.max(-25, Math.min(25, v));
                                        }, false);
                                      }}
                                      className="w-8 text-center font-extrabold bg-transparent outline-none text-teal-950"
                                      dir="ltr"
                                    />
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => {
                        const { points: effPts, stats: effSt } = computeIslandPolygon(island);
                        const csv = buildContractorScheduleCsv(island.name ?? island.id, {
                          points: effPts,
                          vertexRadii: getIslandVertexRadii(island),
                          vertexModes: effPts.map((_, i) => island.vertexModes?.[i] ?? 'arc'),
                          edgeSagittas: effPts.map((_, i) => island.edgeSagittas?.[i] ?? 0),
                          areaM2: effSt.area,
                          perimeterM: effSt.perimeter,
                          edgeIds: island.boundaryEdgeIds,
                        });
                        downloadTextFile(`island_${island.id}.csv`, csv, 'text/csv;charset=utf-8');
                        onNotify('جدول ابعاد و مختصات (CSV) دانلود شد', 'ok');
                      }}
                      className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[9.5px] font-bold"
                    >
                      <Download className="w-3 h-3" />
                      خروجی جدول CSV
                    </button>
                    <button
                      onClick={() => {
                        const { points: effPts } = computeIslandPolygon(island);
                        const dxf = buildContractorDxf(net, {
                          points: effPts,
                          edgeSagittas: effPts.map((_, i) => island.edgeSagittas?.[i] ?? 0),
                          edgeIds: island.boundaryEdgeIds,
                        });
                        downloadTextFile(`island_${island.id}.dxf`, dxf, 'application/dxf');
                        onNotify('نقشه دقیق AutoCAD (.DXF) دانلود شد', 'ok');
                      }}
                      className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#1a1e21] hover:bg-black text-white text-[9.5px] font-bold"
                    >
                      <Download className="w-3 h-3" />
                      خروجی DXF (CAD)
                    </button>
                  </div>
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const target = d.islands?.[island.id];
                        if (target) target.closedForVehicles = !target.closedForVehicles;
                      })
                    }
                    className={`w-full py-1 rounded-lg text-[10px] font-bold border ${
                      island.closedForVehicles
                        ? 'bg-amber-100 text-amber-950 border-amber-300'
                        : 'bg-white text-neutral-600 border-neutral-200'
                    }`}
                  >
                    {island.closedForVehicles ? 'مسدود برای خودرو (مانع دوربرگردان)' : 'عبور خودرو مجاز'}
                  </button>
                  <div className="text-[9.2px] text-neutral-500 text-center leading-relaxed">
                    درگ بدنه = جابه‌جایی · دایره سفید = راس · لوزی فیروزه‌ای = انحنای ضلع · <b>Enter</b> = ثبت · <b>Del</b> = حذف شکل/نقطه · <b>Ctrl+Z/Y</b> = برگشت/بازگردانی
                  </div>
                </div>
              );
            })() : (
              Object.values(net.islands ?? {}).length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-neutral-500">لچکی‌های ثبت‌شده:</div>
                  {Object.values(net.islands ?? {}).map((isl) => (
                    <button
                      key={isl.id}
                      onClick={() => onSelectIsland(isl.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-neutral-50 hover:bg-blue-50 border border-neutral-200 text-[10.5px] font-bold"
                    >
                      <span>{isl.name ?? isl.id}</span>
                      <span className="text-blue-600">ویرایش</span>
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {/* ==================== TAB 2: DUAL-CARRIAGEWAY MEDIAN (جداکننده دو باند) ==================== */}
        {activeTab === 'dual_median' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5 text-[10.5px] text-sky-950 leading-relaxed">
              روی یکی از دو باند موازی جداگانه (مثلاً <b>انقلاب اسلامی</b>) کلیک کنید تا باند مقابل خودکار جفت شود و بتوانید فضای سبز، عرض، زاویه برش و دوربرگردان بین دو باند را تنظیم کنید.
            </div>
            <button
              onClick={() => onStartDraw('dual_median')}
              className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10.5px] font-bold"
            >
              <Ruler className="w-3.5 h-3.5" />
              رسم دستی جداکننده دلخواه
            </button>

            {dual ? (() => {
              const geo = computeDualMedianGeometry(net, dual);
              return (
                <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sky-950 text-xs">{dual.name ?? 'جداکننده دو باند'}</span>
                    <button
                      onClick={() => {
                        onUpdateNetwork((d) => {
                          if (d.dualMedians) delete d.dualMedians[dual.id];
                        });
                        onSelectDualMedian(null);
                      }}
                      className="p-1 text-red-500 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1 text-center tabular-nums">
                    <div className="bg-white rounded-lg border border-sky-100 py-1">
                      <div className="text-[9px] text-neutral-500">فاصله میانگین</div>
                      <div className="font-extrabold text-sky-900">{geo.avgGapM.toFixed(1)} m</div>
                    </div>
                    <div className="bg-white rounded-lg border border-sky-100 py-1">
                      <div className="text-[9px] text-neutral-500">طول مسیر</div>
                      <div className="font-extrabold text-sky-900">{Math.round(geo.totalLengthM)} m</div>
                    </div>
                  </div>

                  <select
                    value={dual.style}
                    onChange={(e) => {
                      const st = e.target.value as MedianStyle;
                      onUpdateNetwork((d) => {
                        if (d.dualMedians?.[dual.id]) d.dualMedians[dual.id].style = st;
                      });
                    }}
                    className="w-full rounded-lg border border-sky-200 px-2 py-1 bg-white font-semibold text-[11px]"
                  >
                    {(Object.keys(MEDIAN_STYLE_META) as MedianStyle[]).map((ms) => (
                      <option key={ms} value={ms}>
                        {MEDIAN_STYLE_META[ms].label}
                      </option>
                    ))}
                  </select>

                  {/* Mode switch */}
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'auto_between', label: 'تطبیق خودکار' },
                        { id: 'custom_poly', label: 'ویرایش آزاد نقاط' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() =>
                          onUpdateNetwork((d) => {
                            const s = d.dualMedians?.[dual.id];
                            if (!s) return;
                            if (m.id === 'custom_poly' && (!s.customPoints || s.customPoints.length < 3)) {
                              s.customPoints = geo.fullPoly.slice(0, Math.min(geo.fullPoly.length, 16));
                            }
                            s.shapeMode = m.id;
                          })
                        }
                        className={`py-1 rounded-lg text-[10px] font-bold border ${
                          dual.shapeMode === m.id
                            ? 'bg-sky-700 text-white border-sky-700'
                            : 'bg-white text-neutral-600 border-neutral-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Symmetric carriageway spacing shift */}
                  {dual.shapeMode === 'auto_between' && (
                    <div className="space-y-2 pt-1 border-t border-sky-100">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0.5}
                          max={40}
                          step={0.5}
                          placeholder={geo.avgGapM.toFixed(1)}
                          value={targetGapInput}
                          onChange={(e) => setTargetGapInput(e.target.value)}
                          className="w-20 text-center rounded border border-sky-300 bg-white px-1.5 py-1 text-[11px] font-extrabold tabular-nums"
                          dir="ltr"
                        />
                        <button
                          onClick={() => {
                            const val = Number(targetGapInput || geo.avgGapM);
                            if (!Number.isFinite(val)) return;
                            onUpdateNetwork((d) => {
                              const s = d.dualMedians?.[dual.id];
                              if (s) applyDualMedianGapWidth(d, s, Math.max(0.5, Math.min(40, val)));
                            });
                            onNotify(`فاصله دو باند به ${val} متر تغییر یافت`);
                          }}
                          className="flex-1 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[10px] font-bold"
                        >
                          جابه‌جایی متقارن (m)
                        </button>
                      </div>

                      <NumSlider
                        label="برش ابتدا (متر)"
                        value={dual.startOffsetM ?? 0}
                        min={0}
                        max={Math.max(20, Math.round(geo.totalLengthM * 0.6))}
                        step={1}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.dualMedians?.[dual.id]) d.dualMedians[dual.id].startOffsetM = v;
                          }, false)
                        }
                      />
                      <NumSlider
                        label="برش انتها (متر)"
                        value={dual.endOffsetM ?? 0}
                        min={0}
                        max={Math.max(20, Math.round(geo.totalLengthM * 0.6))}
                        step={1}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.dualMedians?.[dual.id]) d.dualMedians[dual.id].endOffsetM = v;
                          }, false)
                        }
                      />
                      <NumSlider
                        label="زاویه برش دو سر (درجه)"
                        value={dual.angleDeg ?? 0}
                        min={-60}
                        max={60}
                        step={2}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.dualMedians?.[dual.id]) d.dualMedians[dual.id].angleDeg = v;
                          }, false)
                        }
                      />
                      <NumSlider
                        label="گردی گوشه‌های جداکننده"
                        value={dual.curveTension ?? 0.35}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) =>
                          onUpdateNetwork((d) => {
                            if (d.dualMedians?.[dual.id]) d.dualMedians[dual.id].curveTension = v;
                          }, false)
                        }
                      />

                      {/* Cuts / U-turn openings across dual carriageways */}
                      <div className="pt-2 border-t border-sky-200 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-sky-950">برش و دوربرگردان بین دو باند</span>
                          <button
                            onClick={() => {
                              const mid = Math.round(geo.totalLengthM * 0.5);
                              const cid = `dcut_${Date.now().toString(36)}`;
                              onUpdateNetwork((d) => {
                                const s = d.dualMedians?.[dual.id];
                                if (!s) return;
                                s.cuts = [
                                  ...(s.cuts ?? []),
                                  {
                                    id: cid,
                                    startM: Math.max(0, mid - 10),
                                    endM: Math.min(Math.round(geo.totalLengthM), mid + 10),
                                    style: 'none',
                                    allowUTurn: true,
                                    uturnDirection: 'both',
                                  },
                                ];
                              });
                            }}
                            className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-blue-600 text-white text-[9.5px] font-bold"
                          >
                            <Scissors className="w-3 h-3" /> + برش
                          </button>
                        </div>

                        {(dual.cuts ?? []).map((cut, i) => (
                          <div key={cut.id} className="rounded-lg bg-white border border-sky-200 p-2 space-y-1">
                            <div className="flex justify-between items-center text-[9.5px] font-bold">
                              <span>برش {i + 1}</span>
                              <button
                                onClick={() =>
                                  onUpdateNetwork((d) => {
                                    const s = d.dualMedians?.[dual.id];
                                    if (s?.cuts) s.cuts = s.cuts.filter((x) => x.id !== cut.id);
                                  })
                                }
                                className="text-neutral-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-1 text-[9.5px]">
                              <label className="flex items-center justify-between bg-neutral-50 border rounded px-1 py-0.5">
                                <span>شروع</span>
                                <input
                                  type="number"
                                  value={Math.round(cut.startM)}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                      if (t) t.startM = v;
                                    }, false);
                                  }}
                                  className="w-11 text-center font-bold bg-transparent outline-none tabular-nums"
                                  dir="ltr"
                                />
                              </label>
                              <label className="flex items-center justify-between bg-neutral-50 border rounded px-1 py-0.5">
                                <span>پایان</span>
                                <input
                                  type="number"
                                  value={Math.round(cut.endM)}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                      if (t) t.endM = v;
                                    }, false);
                                  }}
                                  className="w-11 text-center font-bold bg-transparent outline-none tabular-nums"
                                  dir="ltr"
                                />
                              </label>
                            </div>
                            <div className="grid grid-cols-3 gap-1 text-[9px]">
                              <select
                                value={cut.style}
                                onChange={(e) =>
                                  onUpdateNetwork((d) => {
                                    const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                    if (t) t.style = e.target.value as MedianStyle;
                                  })
                                }
                                className="bg-neutral-50 border rounded px-1 py-0.5 font-bold"
                                title="سبک جداره بریدگی"
                              >
                                <option value="none">بدون جداره</option>
                                <option value="double_yellow">دوبل زرد</option>
                                <option value="concrete">نیوجرسی بتنی</option>
                                <option value="boulevard_green">فضای سبز</option>
                                <option value="curbed_wide">جدول‌کشی عریض</option>
                              </select>
                              <select
                                value={cut.uturnDirection}
                                onChange={(e) =>
                                  onUpdateNetwork((d) => {
                                    const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                    if (t) t.uturnDirection = e.target.value as 'both' | 'fwd_to_bwd' | 'bwd_to_fwd';
                                  })
                                }
                                className="bg-neutral-50 border rounded px-1 py-0.5 font-bold"
                                title="جهت مجاز دوربرگردان"
                              >
                                <option value="both">دوطرفه</option>
                                <option value="fwd_to_bwd">رفت → برگشت</option>
                                <option value="bwd_to_fwd">برگشت → رفت</option>
                              </select>
                              <label className="flex items-center justify-between bg-neutral-50 border rounded px-1 py-0.5" title="زاویه مورب بریدگی">
                                <span>°</span>
                                <input
                                  type="number"
                                  min={-60}
                                  max={60}
                                  value={cut.angleDeg ?? 0}
                                  onChange={(e) => {
                                    const v = Math.max(-60, Math.min(60, Number(e.target.value) || 0));
                                    onUpdateNetwork((d) => {
                                      const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                      if (t) t.angleDeg = v;
                                    }, false);
                                  }}
                                  className="w-8 text-center font-bold bg-transparent outline-none tabular-nums"
                                  dir="ltr"
                                />
                              </label>
                            </div>
                            <button
                              onClick={() =>
                                onUpdateNetwork((d) => {
                                  const t = d.dualMedians?.[dual.id]?.cuts?.find((x) => x.id === cut.id);
                                  if (t) t.allowUTurn = !t.allowUTurn;
                                })
                              }
                              className={`w-full flex items-center justify-center gap-1 py-1 rounded text-[9.5px] font-bold border ${
                                cut.allowUTurn ? 'bg-blue-600 text-white border-blue-700' : 'bg-neutral-50 text-neutral-600 border-neutral-200'
                              }`}
                            >
                              <RotateCw className="w-3 h-3" />
                              {cut.allowUTurn ? 'دوربرگردان بین دو باند فعال است' : 'فعال‌سازی دوربرگردان'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })() : (
              Object.values(net.dualMedians ?? {}).length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-neutral-500">جداکننده‌های ثبت‌شده:</div>
                  {Object.values(net.dualMedians ?? {}).map((s) => (
                    <button
                      key={s.id}
                      onClick={() => onSelectDualMedian(s.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-neutral-50 hover:bg-sky-50 border border-neutral-200 text-[10.5px] font-bold"
                    >
                      <span>{s.name ?? s.id}</span>
                      <span className="text-sky-600">ویرایش</span>
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {/* ==================== TAB 3: CORNER FILLETS & EDGE CURVATURE ==================== */}
        {activeTab === 'corner_curve' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-[10.5px] text-amber-950 leading-relaxed">
              روی <b>دایرهٔ نارنجی هر گوشه</b> کلیک کنید تا شعاع قوس <b>R</b> تنظیم شود؛ همچنین <b>گره‌های تقاطع/میدان</b> و <b>نقطهٔ آبی وسط هر معبر</b> را می‌توانید مستقیم روی نقشه بکشید.
            </div>

            {selectedNodeId && net.nodes[selectedNodeId] && (() => {
              const incIds = new Set(getIncidentEdges(net, selectedNodeId, 0).map((e) => e.id));
              const touchedLoops = (detectedIslands ?? [])
                .filter((c) => c.boundaryEdgeIds.some((eid) => incIds.has(eid)))
                .sort((a, b) => b.area - a.area);
              if (touchedLoops.length === 0) return null;
              return (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 space-y-1.5">
                  <div className="text-[10.5px] font-extrabold text-emerald-950">جزیره / حلقهٔ متصل به این گره ({selectedNodeId})</div>
                  {touchedLoops.slice(0, 3).map((lp) => (
                    <button
                      key={lp.key}
                      onClick={() => onEditDetectedIsland?.(lp)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                    >
                      <span>ویرایش جزیرهٔ / لچکی ({Math.round(lp.area)} m²)</span>
                      <span>باز کردن ↵</span>
                    </button>
                  ))}
                </div>
              );
            })()}

            {selectedCorner && cornerNode && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/40 p-2.5 space-y-2">
                <div className="text-[11px] font-extrabold text-amber-950">تنظیم گوشه انتخاب‌شده ({cornerNode.id})</div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'auto', label: 'خودکار' },
                      { id: 'arc', label: 'قوس گرد' },
                      { id: 'bezier', label: 'Bézier' },
                      { id: 'chamfer', label: 'پخ‌دار' },
                    ] as Array<{ id: CornerFilletMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() =>
                        onUpdateNetwork((d) => {
                          const nd = d.nodes[selectedCorner.nodeId];
                          if (!nd) return;
                          const list = [...(nd.cornerFillets ?? [])];
                          const idx = list.findIndex(
                            (f) =>
                              (f.fromEdgeId === selectedCorner.fromEdgeId && f.toEdgeId === selectedCorner.toEdgeId) ||
                              (f.fromEdgeId === selectedCorner.toEdgeId && f.toEdgeId === selectedCorner.fromEdgeId)
                          );
                          if (idx >= 0) {
                            list[idx] = { ...list[idx], mode: m.id };
                          } else {
                            list.push({
                              fromEdgeId: selectedCorner.fromEdgeId,
                              toEdgeId: selectedCorner.toEdgeId,
                              radiusM: 10,
                              flareM: 0,
                              mode: m.id,
                            });
                          }
                          nd.cornerFillets = list;
                        })
                      }
                      className={`py-1 rounded-lg text-[9.5px] font-bold border ${
                        (cornerOverride?.mode ?? 'auto') === m.id
                          ? 'bg-amber-600 text-white border-amber-700'
                          : 'bg-white text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <NumSlider
                  label="شعاع قوس جدول (R متر)"
                  value={cornerOverride?.radiusM ?? 10}
                  min={1}
                  max={50}
                  step={0.5}
                  onChange={(v) =>
                    onUpdateNetwork((d) => {
                    const nd = d.nodes[selectedCorner.nodeId];
                    if (!nd) return;
                    const list = [...(nd.cornerFillets ?? [])];
                    const idx = list.findIndex(
                      (f) =>
                        (f.fromEdgeId === selectedCorner.fromEdgeId && f.toEdgeId === selectedCorner.toEdgeId) ||
                        (f.fromEdgeId === selectedCorner.toEdgeId && f.toEdgeId === selectedCorner.fromEdgeId)
                    );
                    if (idx >= 0) {
                      list[idx] = { ...list[idx], radiusM: v, mode: list[idx].mode === 'auto' ? 'arc' : list[idx].mode };
                    } else {
                      list.push({
                        fromEdgeId: selectedCorner.fromEdgeId,
                        toEdgeId: selectedCorner.toEdgeId,
                        radiusM: v,
                        flareM: 0,
                        mode: 'arc',
                      });
                    }
                    nd.cornerFillets = list;
                  }, false)
                  }
                />
                <NumSlider
                  label="بازشوندگی دهانه / Flare (متر)"
                  value={cornerOverride?.flareM ?? 0}
                  min={0}
                  max={25}
                  step={0.5}
                  onChange={(v) =>
                    onUpdateNetwork((d) => {
                      const nd = d.nodes[selectedCorner.nodeId];
                      if (!nd) return;
                      const list = [...(nd.cornerFillets ?? [])];
                      const idx = list.findIndex(
                        (f) =>
                          (f.fromEdgeId === selectedCorner.fromEdgeId && f.toEdgeId === selectedCorner.toEdgeId) ||
                          (f.fromEdgeId === selectedCorner.toEdgeId && f.toEdgeId === selectedCorner.fromEdgeId)
                      );
                      if (idx >= 0) list[idx] = { ...list[idx], flareM: v, mode: list[idx].mode === 'auto' ? 'arc' : list[idx].mode };
                      else {
                        list.push({
                          fromEdgeId: selectedCorner.fromEdgeId,
                          toEdgeId: selectedCorner.toEdgeId,
                          radiusM: 10,
                          flareM: v,
                          mode: 'arc',
                        });
                      }
                      nd.cornerFillets = list;
                    }, false)
                  }
                />
              </div>
            )}

            {edge && edgeCurv && (
              <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 space-y-2">
                <div className="text-[11px] font-extrabold text-neutral-900">انحنای معبر: {edge.name || edge.id}</div>
                <div className="grid grid-cols-3 gap-1 text-center tabular-nums">
                  <div className="bg-white rounded border py-1">
                    <div className="text-[9px] text-neutral-500">طول L</div>
                    <div className="font-extrabold">{edgeCurv.lengthM.toFixed(1)}m</div>
                  </div>
                  <div className="bg-white rounded border py-1">
                    <div className="text-[9px] text-neutral-500">شعاع R</div>
                    <div className="font-extrabold">{edgeCurv.approxRadiusM < 9000 ? `${edgeCurv.approxRadiusM.toFixed(1)}m` : '∞'}</div>
                  </div>
                  <div className="bg-white rounded border py-1">
                    <div className="text-[9px] text-neutral-500">زاویه Δθ</div>
                    <div className="font-extrabold">{edgeCurv.deflectionDeg.toFixed(1)}°</div>
                  </div>
                </div>
                <NumSlider
                  label="میزان خمش / قوس (متر، +راست / -چپ)"
                  value={Number(edgeCurv.sagittaM.toFixed(2))}
                  min={-Math.max(25, Math.round(edgeCurv.chordLenM * 0.5))}
                  max={Math.max(25, Math.round(edgeCurv.chordLenM * 0.5))}
                  step={0.25}
                  onChange={(v) =>
                    onUpdateNetwork((d) => {
                      const ed = d.edges[edge.id];
                      if (ed) setEdgeSagitta(ed, d.nodes, v);
                    }, false)
                  }
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() =>
                      onUpdateNetwork((d) => {
                        const ed = d.edges[edge.id];
                        if (ed) setEdgeSagitta(ed, d.nodes, 0);
                      })
                    }
                    className="py-1 rounded-lg bg-white border border-neutral-200 text-[10px] font-bold"
                  >
                    صاف کردن کامل
                  </button>
                  <button
                    onClick={() => {
                      const fromInc = getIncidentEdges(net, edge.fromNodeId, edge.elevation).filter((x) => x.id !== edge.id);
                      const ref = fromInc[0];
                      if (!ref) return onNotify('معبر همسایه‌ای در سر ابتدا یافت نشد', 'warn');
                      onUpdateNetwork((d) => {
                        lockTangentAtNode(d, edge.fromNodeId, ref.id, edge.id);
                      });
                      onNotify('مماس ابتدا (G1) با معبر مجاور قفل شد');
                    }}
                    className="flex items-center justify-center gap-1 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold"
                  >
                    <Lock className="w-3 h-3" /> قفل مماس ابتدا
                  </button>
                  <button
                    onClick={() => {
                      const toInc = getIncidentEdges(net, edge.toNodeId, edge.elevation).filter((x) => x.id !== edge.id);
                      const ref = toInc[0];
                      if (!ref) return onNotify('معبر همسایه‌ای در انتها یافت نشد', 'warn');
                      onUpdateNetwork((d) => {
                        lockTangentAtNode(d, edge.toNodeId, ref.id, edge.id);
                      });
                      onNotify('مماس انتها (G1) با معبر مجاور قفل شد');
                    }}
                    className="col-span-2 flex items-center justify-center gap-1 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold"
                  >
                    <Lock className="w-3 h-3" /> قفل مماس انتها (G1 Continuity)
                  </button>
                  {onStartRoadAlign && (
                    <button
                      onClick={onStartRoadAlign}
                      className="col-span-2 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold"
                    >
                      <Ruler className="w-3 h-3" /> طراحی ادامه/اتصال دقیق مسیر با L / θ° / R
                    </button>
                  )}
                </div>

                {/* Exact Two-Point Corridor Operations (S1 -> S2) */}
                {onStartTwoPointPick && (
                  <div className="pt-2 border-t border-neutral-200 space-y-2">
                    <div className="text-[10.5px] font-extrabold text-emerald-900">
                      عملیات دقیق ۲ نقطه‌ای روی معبر (انتخاب S1 → S2)
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      <button
                        onClick={() => onStartTwoPointPick(edge.id, 'width_override')}
                        className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                      >
                        <Maximize2 className="w-3 h-3" />
                        تغییر عرض ۲ نقطه‌ای (چپ / راست / دوطرفه)
                      </button>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          onClick={() => onStartTwoPointPick(edge.id, 'median_cut')}
                          className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold"
                        >
                          <Scissors className="w-3 h-3" />
                          برش / تغییر رفوژ
                        </button>
                        <button
                          onClick={() => onStartTwoPointPick(edge.id, 'road_cut')}
                          className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold"
                        >
                          <Trash2 className="w-3 h-3" />
                          برش و حذف تکه معبر
                        </button>
                      </div>
                    </div>

                    {(edge.widthOverrides?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[9.5px] font-bold text-neutral-600">
                          بازه‌های تغییر عرض ثبت‌شده ({edge.widthOverrides!.length}):
                        </div>
                        {edge.widthOverrides!.map((ov, idx) => {
                          const baseW = getEdgeTotalWidth(edge);
                          const newW = baseW + (ov.leftDeltaM || 0) + (ov.rightDeltaM || 0);
                          const lenOv = Math.abs(ov.endM - ov.startM);
                          return (
                          <div key={ov.id} className="rounded-lg bg-white border border-emerald-200 p-2 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="font-extrabold text-emerald-800 tabular-nums">
                                #{idx + 1} · {formatStation(ov.startM)} → {formatStation(ov.endM)}
                              </span>
                              <button
                                onClick={() =>
                                  onUpdateNetwork((d) => {
                                    const ed = d.edges[edge.id];
                                    if (!ed?.widthOverrides) return;
                                    ed.widthOverrides = ed.widthOverrides.filter((w) => w.id !== ov.id);
                                  })
                                }
                                className="p-0.5 text-rose-500 hover:text-rose-700"
                                title="حذف تغییر عرض"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="flex items-center justify-between text-[9.5px] font-bold text-neutral-600 bg-emerald-50/70 rounded px-1.5 py-0.5 tabular-nums">
                              <span>طول L: {lenOv.toFixed(1)}m</span>
                              <span>عرض کل: {baseW.toFixed(1)} → {newW.toFixed(1)}m</span>
                            </div>
                            <div className="grid grid-cols-2 gap-1 text-[9.5px] tabular-nums">
                              <label className="space-y-0.5">
                                <span className="text-neutral-500 font-bold">چپ ΔW_L (m)</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  value={ov.leftDeltaM}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                      if (tgt) tgt.leftDeltaM = v;
                                    }, false);
                                  }}
                                  className="w-full px-1.5 py-0.5 rounded border border-neutral-300 font-bold text-center"
                                  dir="ltr"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-neutral-500 font-bold">راست ΔW_R (m)</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  value={ov.rightDeltaM}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                      if (tgt) tgt.rightDeltaM = v;
                                    }, false);
                                  }}
                                  className="w-full px-1.5 py-0.5 rounded border border-neutral-300 font-bold text-center"
                                  dir="ltr"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-neutral-500 font-bold">گذار ورود (m)</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  min={0}
                                  value={ov.taperInM}
                                  onChange={(e) => {
                                    const v = Math.max(0, Number(e.target.value));
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                      if (tgt) tgt.taperInM = v;
                                    }, false);
                                  }}
                                  className="w-full px-1.5 py-0.5 rounded border border-neutral-300 font-bold text-center"
                                  dir="ltr"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-neutral-500 font-bold">گذار خروج (m)</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  min={0}
                                  value={ov.taperOutM}
                                  onChange={(e) => {
                                    const v = Math.max(0, Number(e.target.value));
                                    if (!Number.isFinite(v)) return;
                                    onUpdateNetwork((d) => {
                                      const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                      if (tgt) tgt.taperOutM = v;
                                    }, false);
                                  }}
                                  className="w-full px-1.5 py-0.5 rounded border border-neutral-300 font-bold text-center"
                                  dir="ltr"
                                />
                              </label>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {[
                                { label: '+۳م راست', l: 0, r: 3 },
                                { label: '+۳م چپ', l: 3, r: 0 },
                                { label: '±۲م دوطرفه', l: 2, r: 2 },
                                { label: '-۲م راست', l: 0, r: -2 },
                              ].map((p) => (
                                <button
                                  key={p.label}
                                  onClick={() =>
                                    onUpdateNetwork((d) => {
                                      const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                      if (tgt) {
                                        tgt.leftDeltaM = p.l;
                                        tgt.rightDeltaM = p.r;
                                      }
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[9px] font-bold text-emerald-900"
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                            <input
                              value={ov.note ?? ''}
                              placeholder="یادداشت پیمانکار (مثلاً خط توقف اتوبوس)"
                              onChange={(e) => {
                                const val = e.target.value;
                                onUpdateNetwork((d) => {
                                  const tgt = d.edges[edge.id]?.widthOverrides?.find((w) => w.id === ov.id);
                                  if (tgt) tgt.note = val;
                                }, false);
                              }}
                              className="w-full px-1.5 py-0.5 rounded border border-neutral-200 text-[9.5px] outline-none focus:border-emerald-500"
                            />
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {!edge && (
              <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 p-3 text-center space-y-1.5">
                <div className="text-[11px] font-extrabold text-emerald-950">
                  برای ویرایش ۲ نقطه‌ای معبر، روی یک خیابان کلیک کنید
                </div>
                <div className="text-[10px] text-emerald-800 leading-relaxed">
                  پس از انتخاب هر معبر، ابزارهای <b>تغییر عرض ۲ نقطه‌ای (چپ/راست/دوطرفه)</b>، <b>برش/تغییر رفوژ</b>، <b>برش و حذف تکه معبر</b> و <b>قفل مماس G¹</b> در همین قسمت باز می‌شوند.
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: PRECISION POLAR DRAW TOOL ==================== */}
        {activeTab === 'draw' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[10.5px] text-slate-800 leading-relaxed">
              با کلیک روی نقشه یا وارد کردن دقیق <b>مختصات (X,Y)</b>، <b>طول (L)</b>، <b>زاویه انحراف (θ°)</b> و <b>شعاع قوس (R)</b>، مسیر معبر، لچکی یا جداکننده بسازید.
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                onClick={() => onStartDraw('island')}
                className={`py-1.5 rounded-lg text-[9.5px] font-bold border ${
                  geoDrawKind === 'island' ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-white text-emerald-800 border-emerald-300'
                }`}
              >
                لچکی جدید
              </button>
              <button
                onClick={() => onStartDraw('dual_median')}
                className={`py-1.5 rounded-lg text-[9.5px] font-bold border ${
                  geoDrawKind === 'dual_median' ? 'bg-sky-600 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-300'
                }`}
              >
                جداکننده
              </button>
              {onStartRoadAlign && (
                <button
                  onClick={onStartRoadAlign}
                  className={`py-1.5 rounded-lg text-[9.5px] font-bold border ${
                    roadAlignSpec ? 'bg-[#1a1e21] text-white border-[#1a1e21]' : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  }`}
                >
                  مسیر دقیق L/θ/R
                </button>
              )}
            </div>

            {roadAlignSpec && onChangeRoadAlign && onCommitRoadAlign && onCancelRoadAlign && (() => {
              const geom = computeRoadAlignmentGeometry(net, roadAlignSpec);
              const pts = roadAlignSpec.points;
              const addPolarAlignmentPoint = () => {
                if (pts.length === 0) return;
                const last = pts[pts.length - 1];
                // Reference direction: tangent of previous leg, or host startTangent if P1 only!
                let baseAngRad = 0;
                if (pts.length >= 2) {
                  const prev = pts[pts.length - 2];
                  baseAngRad = Math.atan2(last.y - prev.y, last.x - prev.x);
                } else if (geom.startTangent) {
                  baseAngRad = Math.atan2(geom.startTangent.y, geom.startTangent.x);
                }
                const angRad = baseAngRad - (polarAng * Math.PI) / 180; // +θ = CCW / left, 0° = exact tangent!
                const nx = Number((last.x + Math.cos(angRad) * polarLen).toFixed(2));
                const ny = Number((last.y + Math.sin(angRad) * polarLen).toFixed(2));
                onChangeRoadAlign({
                  ...roadAlignSpec,
                  points: [...pts, { x: nx, y: ny, radiusM: pts.length >= 1 && Math.abs(polarAng) > 1 ? 25 : 0 }],
                  endNodeId: undefined,
                });
              };
              const updatePointField = (idx: number, patch: Partial<{ x: number; y: number; radiusM: number }>) => {
                const nextPts = pts.map((p, i) => (i === idx ? { ...p, ...patch } : p));
                onChangeRoadAlign({ ...roadAlignSpec, points: nextPts });
              };
              const updateLegLenAngle = (idx: number, newLen?: number, newDeflectDeg?: number) => {
                if (idx <= 0 || idx >= pts.length) return;
                const prev = pts[idx - 1];
                const cur = pts[idx];
                const curLen = Math.hypot(cur.x - prev.x, cur.y - prev.y) || 1;
                let refAng = 0;
                if (idx >= 2) {
                  const pp = pts[idx - 2];
                  refAng = Math.atan2(prev.y - pp.y, prev.x - pp.x);
                } else if (geom.startTangent) {
                  refAng = Math.atan2(geom.startTangent.y, geom.startTangent.x);
                }
                const curAng = Math.atan2(cur.y - prev.y, cur.x - prev.x);
                const curDefDeg = ((refAng - curAng) * 180) / Math.PI;
                const L = Math.max(1, newLen ?? curLen);
                const deg = newDeflectDeg ?? curDefDeg;
                const targetAng = refAng - (deg * Math.PI) / 180;
                updatePointField(idx, {
                  x: Number((prev.x + Math.cos(targetAng) * L).toFixed(2)),
                  y: Number((prev.y + Math.sin(targetAng) * L).toFixed(2)),
                });
              };

              return (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50/45 p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold text-emerald-950">
                      مسیر دقیق مهندسی ({pts.length} نقطه)
                    </span>
                    <span dir="ltr" className="text-[10px] font-extrabold text-emerald-800 tabular-nums">
                      L={geom.totalLengthM.toFixed(1)}m · W={geom.totalWidthM.toFixed(1)}m
                    </span>
                  </div>

                  {/* Host Tangent Locks & Curb Flush Alignment */}
                  <div className="grid grid-cols-2 gap-1.5 text-[9.5px] font-bold">
                    <label className="flex items-center gap-1 bg-white rounded border border-emerald-200 px-1.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roadAlignSpec.lockStartTangent}
                        onChange={(e) => onChangeRoadAlign({ ...roadAlignSpec, lockStartTangent: e.target.checked })}
                        className="accent-emerald-600"
                      />
                      <span>قفل مماس شروع G¹</span>
                    </label>
                    <label className="flex items-center gap-1 bg-white rounded border border-emerald-200 px-1.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roadAlignSpec.lockEndTangent}
                        onChange={(e) => onChangeRoadAlign({ ...roadAlignSpec, lockEndTangent: e.target.checked })}
                        className="accent-sky-600"
                      />
                      <span>قفل مماس پایان G¹</span>
                    </label>
                  </div>

                  {/* Flush outer curb alignment when width differs from host road */}
                  <div className="space-y-1">
                    <div className="text-[9.5px] font-bold text-neutral-600">تراز جدول هنگام تغییر عرض:</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'center', label: 'هم‌مرکز' },
                          { id: 'left', label: 'جدول چپ مماس' },
                          { id: 'right', label: 'جدول راست مماس' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => onChangeRoadAlign({ ...roadAlignSpec, curbAlign: opt.id })}
                          className={`py-1 rounded text-[9px] font-bold border ${
                            roadAlignSpec.curbAlign === opt.id
                              ? 'bg-emerald-700 text-white border-emerald-800'
                              : 'bg-white text-neutral-700 border-neutral-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cross-section exact inputs */}
                  <div className="grid grid-cols-4 gap-1 text-[9.5px] tabular-nums">
                    <label className="space-y-0.5">
                      <span className="text-neutral-500 font-bold">رفت</span>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={roadAlignSpec.lanesForward}
                        onChange={(e) => onChangeRoadAlign({ ...roadAlignSpec, lanesForward: Math.max(1, Math.min(6, Number(e.target.value) || 1)) })}
                        className="w-full px-1 py-0.5 rounded border bg-white text-center font-bold"
                        dir="ltr"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-neutral-500 font-bold">برگشت</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={roadAlignSpec.lanesBackward}
                        onChange={(e) => onChangeRoadAlign({ ...roadAlignSpec, lanesBackward: Math.max(0, Math.min(6, Number(e.target.value) || 0)) })}
                        className="w-full px-1 py-0.5 rounded border bg-white text-center font-bold"
                        dir="ltr"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-neutral-500 font-bold">لاین (m)</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        step={0.1}
                        value={roadAlignSpec.laneWidth}
                        onChange={(e) => onChangeRoadAlign({ ...roadAlignSpec, laneWidth: Math.max(1, Math.min(15, Number(e.target.value) || 3.5)) })}
                        className="w-full px-1 py-0.5 rounded border bg-white text-center font-bold"
                        dir="ltr"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-neutral-500 font-bold">رفوژ (m)</span>
                      <input
                        type="number"
                        min={0}
                        max={25}
                        step={0.5}
                        value={roadAlignSpec.medianWidth}
                        onChange={(e) => {
                          const mw = Math.max(0, Math.min(25, Number(e.target.value) || 0));
                          onChangeRoadAlign({
                            ...roadAlignSpec,
                            medianWidth: mw,
                            medianStyle: mw <= 0.05 ? 'none' : roadAlignSpec.medianStyle === 'none' || roadAlignSpec.medianStyle === 'double_yellow' ? 'concrete' : roadAlignSpec.medianStyle,
                          });
                        }}
                        className="w-full px-1 py-0.5 rounded border bg-white text-center font-bold"
                        dir="ltr"
                      />
                    </label>
                  </div>

                  {/* Add point by exact Length L & relative deflection θ° (0° = exact tangent!) */}
                  {pts.length >= 1 && (
                    <div className="rounded-lg bg-white border border-emerald-200 p-2 space-y-1.5">
                      <div className="text-[9.5px] font-bold text-emerald-900">
                        افزودن نقطه بعدی نسبت به مماس قبلی (θ=0° = کاملاً مماس)
                      </div>
                      <div className="grid grid-cols-3 gap-1 text-[9.5px] tabular-nums">
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={polarLen}
                          onChange={(e) => setPolarLen(Math.max(1, Number(e.target.value) || 1))}
                          placeholder="L (m)"
                          className="px-1.5 py-0.5 rounded border text-center font-bold"
                          dir="ltr"
                        />
                        <input
                          type="number"
                          step={0.5}
                          value={polarAng}
                          onChange={(e) => setPolarAng(Number(e.target.value) || 0)}
                          placeholder="θ°"
                          className="px-1.5 py-0.5 rounded border text-center font-bold"
                          dir="ltr"
                        />
                        <button
                          onClick={addPolarAlignmentPoint}
                          className="py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                        >
                          + افزودن P{pts.length + 1}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Surveyor PI Points Table: X, Y, L, θ°, Circular Curve R */}
                  {pts.length > 0 && (
                    <div className="space-y-1 max-h-52 overflow-y-auto studio-scroll">
                      {pts.map((p, i) => {
                        const leg = i > 0 ? geom.legs[i - 1] : undefined;
                        return (
                          <div key={i} className="rounded-lg bg-white border border-neutral-200 p-1.5 space-y-1 text-[9.5px] tabular-nums">
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-emerald-900">
                                P{i + 1} {i === 0 && roadAlignSpec.startNodeId ? '· قفل مبدأ ✓' : i === pts.length - 1 && roadAlignSpec.endNodeId ? '· قفل مقصد ✓' : ''}
                              </span>
                              <button
                                onClick={() => onChangeRoadAlign({ ...roadAlignSpec, points: pts.filter((_, j) => j !== i) })}
                                className="text-rose-500 hover:text-rose-700"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-1">
                              <label className="flex items-center gap-0.5">
                                <span className="text-neutral-400">X</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  value={p.x}
                                  onChange={(e) => updatePointField(i, { x: Number(e.target.value) || 0 })}
                                  className="w-full px-1 py-0.5 rounded border text-center font-bold"
                                  dir="ltr"
                                />
                              </label>
                              <label className="flex items-center gap-0.5">
                                <span className="text-neutral-400">Y</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  value={p.y}
                                  onChange={(e) => updatePointField(i, { y: Number(e.target.value) || 0 })}
                                  className="w-full px-1 py-0.5 rounded border text-center font-bold"
                                  dir="ltr"
                                />
                              </label>
                            </div>
                            {leg && (
                              <div className="grid grid-cols-3 gap-1">
                                <label className="flex items-center gap-0.5" title="طول ضلع (متر)">
                                  <span className="text-neutral-400">L</span>
                                  <input
                                    type="number"
                                    step={0.5}
                                    value={Number(leg.lengthM.toFixed(1))}
                                    onChange={(e) => updateLegLenAngle(i, Number(e.target.value) || 1, undefined)}
                                    className="w-full px-1 py-0.5 rounded border text-center font-bold"
                                    dir="ltr"
                                  />
                                </label>
                                <label className="flex items-center gap-0.5" title="زاویه انحراف (°) — صفر = مماس">
                                  <span className="text-neutral-400">θ°</span>
                                  <input
                                    type="number"
                                    step={0.5}
                                    value={Number(leg.deflectDeg.toFixed(1))}
                                    onChange={(e) => updateLegLenAngle(i, undefined, Number(e.target.value) || 0)}
                                    className="w-full px-1 py-0.5 rounded border text-center font-bold"
                                    dir="ltr"
                                  />
                                </label>
                                {i < pts.length - 1 && (
                                  <label className="flex items-center gap-0.5" title="شعاع قوس دایره‌ای افقی R (متر)">
                                    <span className="text-amber-600 font-bold">R</span>
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={p.radiusM}
                                      onChange={(e) => updatePointField(i, { radiusM: Math.max(0, Number(e.target.value) || 0) })}
                                      className="w-full px-1 py-0.5 rounded border border-amber-300 text-center font-bold"
                                      dir="ltr"
                                    />
                                  </label>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Tangent error diagnostics & warnings */}
                  {pts.length >= 2 && (
                    <div className="text-[9.5px] font-bold flex flex-wrap gap-2 tabular-nums">
                      {geom.startTangent && (
                        <span className={geom.startErrDeg <= 1 ? 'text-emerald-700' : 'text-amber-700'}>
                          خطای مماس شروع: {geom.startErrDeg.toFixed(1)}° {geom.startErrDeg <= 1 ? '✓' : '⚠'}
                        </span>
                      )}
                      {geom.endTangent && (
                        <span className={geom.endErrDeg <= 1 ? 'text-emerald-700' : 'text-amber-700'}>
                          پایان: {geom.endErrDeg.toFixed(1)}° {geom.endErrDeg <= 1 ? '✓' : '⚠'}
                        </span>
                      )}
                    </div>
                  )}
                  {geom.warnings.map((w, idx) => (
                    <div key={idx} className="text-[9.5px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                      {w}
                    </div>
                  ))}

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      onClick={onCommitRoadAlign}
                      disabled={pts.length < 2}
                      className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10.5px] font-extrabold"
                    >
                      ثبت دقیق مسیر در نقشه
                    </button>
                    <button
                      onClick={onCancelRoadAlign}
                      className="py-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-700 hover:bg-neutral-100 text-[10.5px] font-bold"
                    >
                      لغو
                    </button>
                  </div>
                </div>
              );
            })()}

            {geoDrawKind && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 space-y-2">
                <div className="flex justify-between text-[10.5px] font-bold text-blue-950">
                  <span>تعداد نقاط ثبت‌شده: {geoDrawPoints.length}</span>
                  <button onClick={onUndoDrawPoint} disabled={geoDrawPoints.length === 0} className="flex items-center gap-0.5 text-blue-700 disabled:opacity-40">
                    <Undo2 className="w-3 h-3" /> برگشت
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[10px] font-semibold">
                  <label className="bg-white rounded border border-blue-200 px-1.5 py-1 flex items-center justify-between">
                    <span>طول (m)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={500}
                      step={0.5}
                      value={polarLen}
                      onChange={(e) => setPolarLen(Number(e.target.value) || 0)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && geoDrawPoints.length > 0) {
                          e.preventDefault();
                          if (e.ctrlKey && geoDrawPoints.length >= 3) onFinishDraw();
                          else onAddPolarPoint(polarLen, polarAng);
                        }
                      }}
                      className="w-14 text-center font-extrabold bg-transparent outline-none tabular-nums"
                      dir="ltr"
                    />
                  </label>
                  <label className="bg-white rounded border border-blue-200 px-1.5 py-1 flex items-center justify-between">
                    <span>زاویه (°)</span>
                    <input
                      type="number"
                      min={-360}
                      max={360}
                      step={1}
                      value={polarAng}
                      onChange={(e) => setPolarAng(Number(e.target.value) || 0)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && geoDrawPoints.length > 0) {
                          e.preventDefault();
                          if (e.ctrlKey && geoDrawPoints.length >= 3) onFinishDraw();
                          else onAddPolarPoint(polarLen, polarAng);
                        }
                      }}
                      className="w-14 text-center font-extrabold bg-transparent outline-none tabular-nums"
                      dir="ltr"
                    />
                  </label>
                </div>
                <button
                  disabled={geoDrawPoints.length === 0}
                  onClick={() => onAddPolarPoint(polarLen, polarAng)}
                  className="w-full py-1.5 rounded-lg bg-[#1a1e21] text-white text-[10.5px] font-bold disabled:opacity-40"
                >
                  + ثبت نقطه با طول {polarLen}m و زاویه {polarAng}°
                </button>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    disabled={geoDrawPoints.length < 3}
                    onClick={onFinishDraw}
                    className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold disabled:opacity-40"
                  >
                    بستن و ذخیره شکل (Enter)
                  </button>
                  <button
                    onClick={onCancelDraw}
                    className="py-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-700 text-[10.5px] font-bold"
                  >
                    لغو ترسیم
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface NumSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

const NumSlider: React.FC<NumSliderProps> = ({ label, value, min, max, step, onChange }) => (
  <div className="space-y-0.5">
    <div className="flex justify-between items-center text-[10px] font-semibold text-neutral-600">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="w-16 text-center rounded border border-neutral-300 bg-white px-1 py-0.5 text-[10.5px] font-extrabold tabular-nums text-neutral-900"
        dir="ltr"
      />
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={Math.max(min, Math.min(max, value))}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-range w-full"
    />
  </div>
);
