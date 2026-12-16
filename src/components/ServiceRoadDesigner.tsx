import React from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crosshair,
  GitMerge,
  Plus,
  RotateCcw,
  Ruler,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import {
  SERVICE_ROAD_PRESETS,
  type BypassSpec,
  type ElevationLevel,
  type ServiceAccessKind,
  type ServiceAccessOpeningMode,
  type ServiceAccessSpec,
  type ServiceRoadPresetId,
  type ServiceRoadSeparatorStyle,
  type ServiceRoadSpec,
} from '../sim/types';
import type { BypassPlan, ServiceRoadPlan } from '../sim/interchanges';

export type ServicePickState = {
  target: 'start' | 'end' | 'access_main' | 'access_svc' | 'new_access_2pt' | 'new_sep_cut_2pt';
  accessId?: string;
  accKind?: ServiceAccessKind;
  side?: 1 | -1;
  firstS?: number;
  openingMode?: ServiceAccessOpeningMode;
  width?: number;
} | null;

interface ServiceRoadDesignerProps {
  kind: 'service_road' | 'bypass';
  isEditing: boolean;
  serviceSpec: ServiceRoadSpec;
  bypassSpec: BypassSpec;
  servicePlan: ServiceRoadPlan | null;
  bypassPlan: BypassPlan | null;
  pickingBypassPoint: 'start' | 'end' | null;
  onStartPickBypassPoint: (which: 'start' | 'end' | null) => void;
  pickingServicePoint: ServicePickState;
  onStartPickServicePoint: (next: ServicePickState) => void;
  onChangeServiceSpec: (next: ServiceRoadSpec) => void;
  onChangeBypassSpec: (next: BypassSpec) => void;
  onApply: () => void;
  onDeleteGroup?: () => void;
  onClose: () => void;
}

function fmt(v: number, digits = 2): string {
  return Number.isFinite(v) ? v.toFixed(digits).replace(/\.?0+$/, '') : '0';
}

let accSeq = 1;
function newAccessId(): string {
  return `acc_${Date.now().toString(36)}_${(accSeq++).toString(36)}`;
}

interface DimInputProps {
  label: string;
  unit?: string;
  value: number;
  /** Convenient slider range */
  min: number;
  max: number;
  /** Unrestricted designer numeric input range */
  absMin?: number;
  absMax?: number;
  step: number;
  accent?: string;
  onChange: (val: number) => void;
}

const DimInput: React.FC<DimInputProps> = ({
  label,
  unit = 'm',
  value,
  min,
  max,
  absMin = 0,
  absMax = 10000,
  step,
  accent = 'text-neutral-900',
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10.5px] font-semibold text-neutral-600 leading-tight">{label}</span>
      <div className="flex items-center gap-1" dir="ltr">
        <input
          type="number"
          min={absMin}
          max={absMax}
          step={step}
          value={value}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (!Number.isNaN(parsed) && Number.isFinite(parsed)) {
              onChange(Math.max(absMin, Math.min(absMax, parsed)));
            }
          }}
          className={`w-[70px] text-center rounded-md border border-neutral-300 bg-white px-1 py-0.5 text-[11px] font-extrabold tabular-nums focus:border-[#0f766e] outline-none ${accent}`}
        />
        <span className="text-[10px] text-neutral-400 font-bold w-6">{unit}</span>
      </div>
    </div>
    <input
      type="range"
      min={Math.min(min, value)}
      max={Math.max(max, value)}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-range w-full"
    />
  </div>
);

const SEP_STYLES: Array<{ id: ServiceRoadSeparatorStyle; label: string }> = [
  { id: 'boulevard_green', label: 'فضای سبز' },
  { id: 'concrete', label: 'نیوجرسی' },
  { id: 'curbed_wide', label: 'سنگفرش' },
  { id: 'none', label: 'فقط فاصله' },
];

const ACCESS_KIND_LABELS: Record<ServiceAccessKind, string> = {
  exit: 'خروجی',
  entry: 'ورودی',
  both: 'دوطرفه',
  blocked: 'مسدود',
};

export const ServiceRoadDesigner: React.FC<ServiceRoadDesignerProps> = ({
  kind,
  isEditing,
  serviceSpec,
  bypassSpec,
  servicePlan,
  bypassPlan,
  pickingBypassPoint,
  onStartPickBypassPoint,
  pickingServicePoint,
  onStartPickServicePoint,
  onChangeServiceSpec,
  onChangeBypassSpec,
  onApply,
  onDeleteGroup,
  onClose,
}) => {
  const [defaultInsertMode, setDefaultInsertMode] = React.useState<ServiceAccessOpeningMode>('smooth_curve');
  const currentSvcWidth = Number(
    (
      servicePlan?.serviceWidth ??
      Math.max(1, (serviceSpec.serviceLanesFwd + serviceSpec.serviceLanesBwd) * serviceSpec.serviceLaneWidth)
    ).toFixed(2)
  );
  // null = auto-follow current service-road width as the default (still freely editable narrower or wider!)
  const [customInsertWidth, setCustomInsertWidth] = React.useState<number | null>(null);
  const defaultInsertWidth = customInsertWidth ?? currentSvcWidth;

  const updateSvc = (patch: Partial<ServiceRoadSpec>) => {
    onChangeServiceSpec({ ...serviceSpec, ...patch, preset: 'custom' });
  };

  const applyPreset = (pid: Exclude<ServiceRoadPresetId, 'custom'>) => {
    const base = SERVICE_ROAD_PRESETS[pid].spec;
    onChangeServiceSpec({
      ...base,
      side: serviceSpec.side,
      targetLength: Math.max(serviceSpec.targetLength, base.targetLength),
      accesses: undefined,
      preset: pid,
    });
  };

  // Convert legacy off/on toggles to editable explicit accesses[] list on demand
  const ensureExplicitAccesses = (): ServiceAccessSpec[] => {
    if (Array.isArray(serviceSpec.accesses)) return [...serviceSpec.accesses];
    const seeded: ServiceAccessSpec[] = [];
    if (servicePlan?.valid) {
      for (const sp of servicePlan.sides) {
        for (const ap of sp.accessPlans) {
          seeded.push({ ...ap.spec, id: newAccessId() });
        }
      }
    }
    return seeded;
  };

  const handleAddAccess = (accKind: ServiceAccessKind) => {
    const list = ensureExplicitAccesses();
    const sSide = servicePlan?.sides?.[0];
    const totalLen = servicePlan?.spine?.totalLength ?? serviceSpec.targetLength;
    const sStart = sSide ? sSide.sSvcStart : serviceSpec.startOffset;
    const sEnd = sSide ? sSide.sSvcEnd : Math.max(sStart + 10, totalLen - serviceSpec.endOffset);
    const span = Math.max(4, sEnd - sStart);
    const mid = (sStart + sEnd) * 0.5;
    const side: 1 | -1 = serviceSpec.side === -1 ? -1 : 1;
    const dir = sSide?.flowsForward === false ? -1 : 1;
    const isBarrier = defaultInsertMode === 'barrier_cut';
    const defaultLen = Math.min(span * 0.4, 28);
    const mS = isBarrier
      ? Math.max(sStart + 5, Math.min(sEnd - 5, mid))
      : accKind === 'entry'
      ? Math.max(sStart, Math.min(sEnd, mid + dir * defaultLen * 0.5))
      : Math.max(sStart, Math.min(sEnd, mid - dir * defaultLen * 0.5));
    const svS = isBarrier
      ? mS
      : accKind === 'entry'
      ? Math.max(sStart, Math.min(sEnd, mS - dir * defaultLen))
      : Math.max(sStart, Math.min(sEnd, mS + dir * defaultLen));
    const chosenW = Math.max(1, Number(defaultInsertWidth) || currentSvcWidth);
    list.push({
      id: newAccessId(),
      kind: accKind,
      side,
      openingMode: defaultInsertMode,
      mainStation: Math.round(mS),
      serviceStation: Math.round(svS),
      width: chosenW,
      lengthM: isBarrier ? Math.max(4, chosenW) : Math.round(Math.abs(svS - mS)),
      lanes: 1,
      speedLimit: accKind === 'entry' ? 45 : 40,
      enabled: accKind !== 'blocked',
      label: `${ACCESS_KIND_LABELS[accKind]} ${list.length + 1}`,
    });
    updateSvc({ accesses: list });
  };

  const handleAddBarrierCut = () => {
    const list = ensureExplicitAccesses();
    const sSide = servicePlan?.sides?.[0];
    const totalLen = servicePlan?.spine?.totalLength ?? serviceSpec.targetLength;
    const sStart = sSide ? sSide.sSvcStart : serviceSpec.startOffset;
    const sEnd = sSide ? sSide.sSvcEnd : Math.max(sStart + 10, totalLen - serviceSpec.endOffset);
    const mid = Math.round((sStart + sEnd) * 0.5);
    const side: 1 | -1 = serviceSpec.side === -1 ? -1 : 1;
    const cutW = Math.max(4, Number(defaultInsertWidth) || 12.0);
    list.push({
      id: newAccessId(),
      kind: 'both',
      side,
      openingMode: 'barrier_cut',
      mainStation: mid,
      serviceStation: mid,
      width: cutW,
      lengthM: cutW,
      lanes: 1,
      speedLimit: Math.min(35, serviceSpec.serviceSpeedLimit),
      enabled: true,
      label: `برش جداکننده ${list.length + 1}`,
    });
    updateSvc({ accesses: list });
  };

  const handleStart2PtPick = (target: 'new_access_2pt' | 'new_sep_cut_2pt', accKind: ServiceAccessKind) => {
    // Seed existing accesses BEFORE entering pick mode so built/auto ramps are preserved cleanly!
    const seeded = ensureExplicitAccesses();
    if (!Array.isArray(serviceSpec.accesses)) {
      updateSvc({ accesses: seeded });
    }
    onStartPickServicePoint({
      target,
      accKind,
      side: serviceSpec.side === -1 ? -1 : 1,
      openingMode: target === 'new_sep_cut_2pt' ? 'barrier_cut' : defaultInsertMode,
      width: Math.max(1, Number(defaultInsertWidth) || currentSvcWidth),
    });
  };

  const updateAccess = (id: string, patch: Partial<ServiceAccessSpec>) => {
    const list = ensureExplicitAccesses().map((a) => (a.id === id ? { ...a, ...patch } : a));
    updateSvc({ accesses: list });
  };

  const removeAccess = (id: string) => {
    const list = ensureExplicitAccesses().filter((a) => a.id !== id);
    updateSvc({ accesses: list });
  };

  const shiftAccess = (id: string, deltaM: number) => {
    const list = ensureExplicitAccesses();
    const target = list.find((a) => a.id === id);
    if (!target) return;
    const sp = servicePlan?.sides.find((s) => s.side === target.side) ?? servicePlan?.sides[0];
    const resolved = sp?.accessPlans.find((ap) => ap.spec.id === id);
    const sLo = sp?.sSvcStart ?? serviceSpec.startOffset;
    const sHi = sp?.sSvcEnd ?? Math.max(sLo + 10, (servicePlan?.spine?.totalLength ?? serviceSpec.targetLength) - serviceSpec.endOffset);
    const totalLen = servicePlan?.spine?.totalLength ?? Math.max(sHi, serviceSpec.targetLength);
    const m0 = resolved?.spec.mainStation ?? target.mainStation;
    const sv0 = resolved?.spec.serviceStation ?? target.serviceStation;
    const isCut = (target.openingMode ?? (serviceSpec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve')) === 'barrier_cut';
    if (isCut) {
      const half = Math.min(target.width * 0.5, (sHi - sLo) * 0.48);
      const next = Number(Math.max(sLo + half, Math.min(sHi - half, m0 + deltaM)).toFixed(1));
      updateAccess(id, { mainStation: next, serviceStation: next });
      return;
    }
    const minSta = Math.min(m0, sv0);
    const maxSta = Math.max(m0, sv0);
    let d = deltaM;
    if (minSta + d < 0) d = -minSta;
    if (maxSta + d > totalLen) d = totalLen - maxSta;
    updateAccess(id, {
      mainStation: Number((m0 + d).toFixed(1)),
      serviceStation: Number((sv0 + d).toFixed(1)),
      lengthM: undefined,
      angleDeg: undefined,
    });
  };

  const snapAccessToCorridorEnd = (acc: ServiceAccessSpec, end: 'start' | 'end') => {
    const sp = servicePlan?.sides.find((s) => s.side === acc.side) ?? servicePlan?.sides[0];
    const totalLen = servicePlan?.spine?.totalLength ?? Math.max(serviceSpec.targetLength, 100);
    const flowsFwd = acc.side === 1 || !servicePlan?.spine?.hasBackwardLanes;
    const resolved = sp?.accessPlans.find((ap) => ap.spec.id === acc.id);
    const curLen = Math.max(12, Math.abs((resolved?.spec.serviceStation ?? acc.serviceStation) - (resolved?.spec.mainStation ?? acc.mainStation)));
    const sStart = servicePlan?.sOffStart ?? serviceSpec.startOffset;
    const sEnd = servicePlan?.sOnEnd ?? totalLen - serviceSpec.endOffset;
    if (end === 'start') {
      // Exit ramp leaves main road upstream and enters the EXACT start of the service road (zero dead stub!)
      const mAnchor = flowsFwd ? sStart : sEnd;
      const svAnchor = flowsFwd
        ? Math.min(sEnd - 6, mAnchor + curLen)
        : Math.max(sStart + 6, mAnchor - curLen);
      updateAccess(acc.id, {
        mainStation: Number(Math.max(0, Math.min(totalLen, mAnchor)).toFixed(1)),
        serviceStation: Number(svAnchor.toFixed(1)),
        lengthM: undefined,
        angleDeg: undefined,
      });
    } else {
      // Entry ramp leaves the EXACT end of the service road and merges back onto the main road (zero dead stub!)
      const mAnchor = flowsFwd ? sEnd : sStart;
      const svAnchor = flowsFwd
        ? Math.max(sStart + 6, mAnchor - curLen)
        : Math.min(sEnd - 6, mAnchor + curLen);
      updateAccess(acc.id, {
        mainStation: Number(Math.max(0, Math.min(totalLen, mAnchor)).toFixed(1)),
        serviceStation: Number(svAnchor.toFixed(1)),
        lengthM: undefined,
        angleDeg: undefined,
      });
    }
  };

  // --- Cross-Section SVG Renderer (TRUE proportional scale!) ---
  const renderCrossSection = () => {
    const svgW = 304;
    const svgH = 88;
    const padX = 14;
    const availW = svgW - padX * 2;
    const roadY = 38;
    const roadH = 22;

    if (kind === 'service_road') {
      const mainW = Math.max(2, servicePlan?.mainMaxWidth || 14);
      const sepW = Math.max(0, serviceSpec.separatorWidth);
      const svcW = (serviceSpec.serviceLanesFwd + serviceSpec.serviceLanesBwd) * serviceSpec.serviceLaneWidth;
      const hasLeft = serviceSpec.side === -1 || serviceSpec.side === 'both';
      const hasRight = serviceSpec.side === 1 || serviceSpec.side === 'both';
      const totalM = mainW + (hasLeft ? sepW + svcW : 0) + (hasRight ? sepW + svcW : 0);
      const sc = availW / Math.max(4, totalM);

      let cx = padX;
      const blocks: Array<{ x: number; w: number; label: string; sub: string; fill: string; stroke: string; text: string }> = [];

      const pushSide = () => {
        if (sepW > 0.01) {
          blocks.push({
            x: cx,
            w: sepW * sc,
            label: 'Δ',
            sub: `${fmt(sepW)}m`,
            fill:
              serviceSpec.separatorStyle === 'boulevard_green'
                ? '#bbf7d0'
                : serviceSpec.separatorStyle === 'concrete'
                ? '#cbd5e1'
                : serviceSpec.separatorStyle === 'curbed_wide'
                ? '#e5e7eb'
                : '#fef3c7',
            stroke: '#0f766e',
            text: '#0f766e',
          });
          cx += sepW * sc;
        }
      };

      if (hasLeft) {
        blocks.push({
          x: cx,
          w: svcW * sc,
          label: 'کندرو',
          sub: `${fmt(svcW)}m`,
          fill: '#e0f2fe',
          stroke: '#0369a1',
          text: '#0369a1',
        });
        cx += svcW * sc;
        pushSide();
      }

      blocks.push({
        x: cx,
        w: mainW * sc,
        label: 'معبر اصلی',
        sub: `${fmt(mainW)}m`,
        fill: '#334155',
        stroke: '#0f172a',
        text: '#0f172a',
      });
      cx += mainW * sc;

      if (hasRight) {
        pushSide();
        blocks.push({
          x: cx,
          w: svcW * sc,
          label: 'کندرو',
          sub: `${fmt(svcW)}m`,
          fill: '#e0f2fe',
          stroke: '#0369a1',
          text: '#0369a1',
        });
      }

      return (
        <div className="rounded-xl bg-[#f8fafc] border border-neutral-200 p-2">
          <div className="flex items-center justify-between text-[10px] font-bold text-neutral-600 mb-1">
            <span>مقطع عرضی به مقیاس واقعی</span>
            <span dir="ltr" className="text-[#0f766e] tabular-nums">
              ROW: {fmt(totalM)} m
            </span>
          </div>
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-[88px] block">
            {blocks.map((b, i) => (
              <g key={i}>
                <rect
                  x={b.x}
                  y={roadY}
                  width={Math.max(1.5, b.w)}
                  height={b.label === 'Δ' ? roadH - 4 : roadH}
                  rx={2}
                  fill={b.fill}
                  stroke={b.stroke}
                  strokeWidth={1.1}
                />
                <line x1={b.x + 1} y1={24} x2={b.x + Math.max(2, b.w) - 1} y2={24} stroke={b.text} strokeWidth={1} />
                <text x={b.x + Math.max(2, b.w) / 2} y={16} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={b.text}>
                  {b.sub}
                </text>
                <text x={b.x + Math.max(2, b.w) / 2} y={roadY + roadH + 13} textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#475569">
                  {b.w > 22 ? b.label : ''}
                </text>
              </g>
            ))}
            <line x1={padX} y1={svgH - 6} x2={svgW - padX} y2={svgH - 6} stroke="#0f172a" strokeWidth={1} />
          </svg>
        </div>
      );
    }

    const mainW = Math.max(2, bypassPlan?.spine?.maxMainWidth || 14);
    const gapW = Math.max(0, bypassSpec.offsetClearDist);
    const bypW =
      bypassPlan?.bypassWidth ||
      (bypassSpec.lanesForward + bypassSpec.lanesBackward) * bypassSpec.laneWidth + bypassSpec.medianWidth;
    const totalM = mainW + gapW + bypW;
    const sc = availW / Math.max(4, totalM);
    const bx1 = padX;
    const bw1 = mainW * sc;
    const gx = bx1 + bw1;
    const gw = gapW * sc;
    const bx2 = gx + gw;
    const bw2 = bypW * sc;

    return (
      <div className="rounded-xl bg-[#f8fafc] border border-neutral-200 p-2">
        <div className="flex items-center justify-between text-[10px] font-bold text-neutral-600 mb-1">
          <span>مقطع عرضی کنارگذر (مقیاس واقعی)</span>
          <span dir="ltr" className="text-indigo-700 tabular-nums">
            کل: {fmt(totalM)} m
          </span>
        </div>
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-[88px] block">
          <rect x={bx1} y={roadY} width={Math.max(4, bw1)} height={roadH} rx={2} fill="#334155" stroke="#0f172a" strokeWidth={1.2} />
          {gapW > 0.05 && (
            <rect x={gx} y={roadY + 7} width={Math.max(2, gw)} height={8} rx={1} fill="#eef2ff" stroke="#6366f1" strokeWidth={0.8} strokeDasharray="3 2" />
          )}
          <rect
            x={bx2}
            y={bypassSpec.elevation > 0 ? roadY - 10 : roadY}
            width={Math.max(4, bw2)}
            height={roadH}
            rx={2}
            fill="#e0e7ff"
            stroke="#312e81"
            strokeWidth={1.3}
          />
          <text x={bx1 + bw1 / 2} y={roadY + roadH + 14} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#334155">
            اصلی {fmt(mainW)}m
          </text>
          {gapW > 0.05 && (
            <text x={gx + gw / 2} y={24} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#4338ca">
              آزاد {fmt(gapW)}m
            </text>
          )}
          <text x={bx2 + bw2 / 2} y={bypassSpec.elevation > 0 ? roadY - 15 : 24} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#312e81">
            {fmt(bypW)}m
          </text>
        </svg>
      </div>
    );
  };

  const isService = kind === 'service_road';
  const valid = isService ? Boolean(servicePlan?.valid) : Boolean(bypassPlan?.valid);
  const error = isService ? servicePlan?.error : bypassPlan?.error;
  const warnings = (isService ? servicePlan?.warnings : bypassPlan?.warnings) ?? [];
  const estCost = isService ? servicePlan?.estimatedCost ?? 0 : bypassPlan?.estimatedCost ?? 0;
  const explicitAccesses = Array.isArray(serviceSpec.accesses);

  return (
    <div className="fixed top-[68px] right-3 z-40 w-[356px] max-h-[calc(100vh-146px)] overflow-y-auto studio-scroll rounded-2xl bg-white/97 backdrop-blur-md border border-black/15 shadow-hud">
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-black/5 bg-[#f4f7f6] sticky top-0 z-10">
        <div className="flex items-center gap-2">
          {isService ? <Split className="w-4 h-4 text-[#0f766e]" /> : <GitMerge className="w-4 h-4 text-indigo-700" />}
          <div>
            <div className="text-xs font-extrabold text-[#1a1e21]">
              {isEditing
                ? isService
                  ? 'ویرایش دقیق کندرو و دسترسی‌ها'
                  : 'ویرایش دقیق کنارگذر'
                : isService
                ? 'طراحی مهندسی کندرو موازی'
                : 'طراحی مهندسی کنارگذر سریع'}
            </div>
            <div className="text-[10px] text-neutral-500 flex items-center gap-1">
              <Ruler className="w-3 h-3" />
              تمام اعداد آزاد و بدون محدودیت مصنوعی (۱:۱ بر حسب متر)
            </div>
          </div>
        </div>
        <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-3 text-xs">
        {renderCrossSection()}

        {isService ? (
          <>
            {/* Presets */}
            <div className="space-y-1">
              <div className="text-[10.5px] font-bold text-neutral-700">تیپ‌های استاندارد (نشریه ۴۱۵)</div>
              <div className="grid grid-cols-3 gap-1">
                {(Object.keys(SERVICE_ROAD_PRESETS) as Array<Exclude<ServiceRoadPresetId, 'custom'>>).map((pid) => (
                  <button
                    key={pid}
                    onClick={() => applyPreset(pid)}
                    title={SERVICE_ROAD_PRESETS[pid].desc}
                    className={`px-1.5 py-1.5 rounded-lg text-[9.5px] font-bold border transition leading-tight ${
                      serviceSpec.preset === pid
                        ? 'bg-[#0f766e] text-white border-[#0f766e]'
                        : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    {pid === 'iran_415_expressway' ? 'بزرگراه ۴۱۵' : pid === 'iran_415_arterial' ? 'بلوار شریانی' : 'بافت متراکم'}
                  </button>
                ))}
              </div>
            </div>

            {/* Side Selector */}
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 1, label: 'سمت راست' },
                  { id: -1, label: 'سمت چپ' },
                  { id: 'both', label: 'هر دو طرف' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.id)}
                  onClick={() => updateSvc({ side: opt.id })}
                  className={`py-1.5 rounded-lg text-[10.5px] font-bold border transition ${
                    serviceSpec.side === opt.id
                      ? 'bg-[#1a1e21] text-white border-[#1a1e21]'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Exact Start / End Map Picker for Service Road! */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 space-y-2">
              <div className="text-[10.5px] font-extrabold text-emerald-900">
                نقاط دقیق شروع و پایان کندرو (از روی نقشه)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() =>
                    onStartPickServicePoint(pickingServicePoint?.target === 'start' ? null : { target: 'start' })
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    pickingServicePoint?.target === 'start'
                      ? 'bg-emerald-600 text-white border-emerald-700 animate-pulse'
                      : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {pickingServicePoint?.target === 'start' ? 'روی نقشه کلیک کنید…' : 'انتخاب شروع از نقشه'}
                </button>
                <button
                  onClick={() =>
                    onStartPickServicePoint(pickingServicePoint?.target === 'end' ? null : { target: 'end' })
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    pickingServicePoint?.target === 'end'
                      ? 'bg-indigo-600 text-white border-indigo-700 animate-pulse'
                      : 'bg-white text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {pickingServicePoint?.target === 'end' ? 'روی نقشه کلیک کنید…' : 'انتخاب پایان از نقشه'}
                </button>
              </div>
              {servicePlan?.startLabel && (
                <div className="text-[9.5px] text-neutral-700 space-y-1 bg-white/85 rounded-lg p-1.5 border border-emerald-100">
                  <div className="flex items-center justify-between gap-1">
                    <span><strong className="text-emerald-700">شروع:</strong> {servicePlan.startLabel}</span>
                    {(serviceSpec.startNodeId || serviceSpec.startTargetEdgeId) && (
                      <button
                        onClick={() => updateSvc({ startNodeId: undefined, startTargetEdgeId: undefined, startTargetT: undefined })}
                        className="text-neutral-500 hover:text-red-600"
                        title="بازگشت به آفست"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span><strong className="text-indigo-700">پایان:</strong> {servicePlan.endLabel}</span>
                    {(serviceSpec.endNodeId || serviceSpec.endTargetEdgeId) && (
                      <button
                        onClick={() => updateSvc({ endNodeId: undefined, endTargetEdgeId: undefined, endTargetT: undefined })}
                        className="text-neutral-500 hover:text-red-600"
                        title="بازگشت به آفست"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 1-click smart trim if crossing a boulevard intersection! */}
              {servicePlan && servicePlan.crossedJunctions.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-300 p-2 space-y-1.5">
                  <div className="text-[9.5px] font-bold text-amber-900">
                    ⚠️ عبور از {servicePlan.crossedJunctions.length} تقاطع ({servicePlan.crossedJunctions[0].name})
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      onClick={() =>
                        updateSvc({
                          endNodeId: servicePlan.crossedJunctions[0].nodeId,
                          endTargetEdgeId: undefined,
                          endTargetT: undefined,
                          endOffset: 0,
                        })
                      }
                      className="py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[9.5px] font-bold"
                    >
                      پایان روی تقاطع (قبل)
                    </button>
                    <button
                      onClick={() =>
                        updateSvc({
                          startNodeId: servicePlan.crossedJunctions[servicePlan.crossedJunctions.length - 1].nodeId,
                          startTargetEdgeId: undefined,
                          startTargetT: undefined,
                          startOffset: 0,
                        })
                      }
                      className="py-1 rounded bg-white hover:bg-amber-100 text-amber-900 border border-amber-400 text-[9.5px] font-bold"
                    >
                      شروع از تقاطع (بعد)
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 1. Separator Distance (0..500m unrestricted) */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/45 p-2.5 space-y-2">
              <div className="text-[10.5px] font-extrabold text-teal-900">۱. فاصله کندرو تا معبر اصلی (لبه به لبه)</div>
              <DimInput
                label="عرض رفوژ / فاصله آزاد (آزاد از ۰ متر)"
                value={serviceSpec.separatorWidth}
                min={0}
                max={30}
                absMin={0}
                absMax={500}
                step={0.25}
                accent="text-teal-800"
                onChange={(v) => updateSvc({ separatorWidth: v })}
              />
              <div className="grid grid-cols-4 gap-1">
                {SEP_STYLES.map((st) => (
                  <button
                    key={st.id}
                    onClick={() => updateSvc({ separatorStyle: st.id })}
                    className={`py-1 rounded-md text-[9.5px] font-bold border transition ${
                      serviceSpec.separatorStyle === st.id
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Service Road Dimensions */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold text-sky-900">۲. ابعاد خود معبر کندرو</span>
                <span dir="ltr" className="text-[10.5px] font-extrabold text-sky-800 tabular-nums">
                  {fmt((serviceSpec.serviceLanesFwd + serviceSpec.serviceLanesBwd) * serviceSpec.serviceLaneWidth)} m
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-lg bg-white border border-sky-200/80 px-2 py-1">
                  <span className="text-[10px] font-semibold text-neutral-600">لاین هم‌جهت</span>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <button onClick={() => updateSvc({ serviceLanesFwd: Math.max(1, serviceSpec.serviceLanesFwd - 1) })} className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold">-</button>
                    <span className="font-extrabold tabular-nums">{serviceSpec.serviceLanesFwd}</span>
                    <button onClick={() => updateSvc({ serviceLanesFwd: Math.min(10, serviceSpec.serviceLanesFwd + 1) })} className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold">+</button>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white border border-sky-200/80 px-2 py-1">
                  <span className="text-[10px] font-semibold text-neutral-600">لاین مخالف</span>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <button onClick={() => updateSvc({ serviceLanesBwd: Math.max(0, serviceSpec.serviceLanesBwd - 1) })} className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold">-</button>
                    <span className="font-extrabold tabular-nums">{serviceSpec.serviceLanesBwd === 0 ? '۰' : serviceSpec.serviceLanesBwd}</span>
                    <button onClick={() => updateSvc({ serviceLanesBwd: Math.min(10, serviceSpec.serviceLanesBwd + 1) })} className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 font-bold">+</button>
                  </div>
                </div>
              </div>
              <DimInput
                label="عرض هر لاین کندرو"
                value={serviceSpec.serviceLaneWidth}
                min={2.0}
                max={5.5}
                absMin={1.0}
                absMax={15.0}
                step={0.05}
                accent="text-sky-800"
                onChange={(v) => updateSvc({ serviceLaneWidth: v })}
              />
              <DimInput
                label="سرعت مجاز کندرو"
                unit="km/h"
                value={serviceSpec.serviceSpeedLimit}
                min={10}
                max={90}
                absMin={5}
                absMax={160}
                step={5}
                accent="text-sky-800"
                onChange={(v) => updateSvc({ serviceSpeedLimit: v })}
              />
              <div className="grid grid-cols-2 gap-2 pt-1">
                <DimInput label="فاصله از ابتدا" value={serviceSpec.startOffset} min={0} max={120} absMin={0} absMax={3000} step={1} onChange={(v) => updateSvc({ startOffset: v })} />
                <DimInput label="فاصله از انتها" value={serviceSpec.endOffset} min={0} max={120} absMin={0} absMax={3000} step={1} onChange={(v) => updateSvc({ endOffset: v })} />
              </div>
            </div>

            {/* 3. Full Dynamic Access Openings Manager (Add / Move / Resize / Switch Type / Block / Delete) */}
            <div className="rounded-xl border border-violet-200 bg-violet-50/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold text-violet-900">
                  ۳. ورودی، خروجی، دوطرفه و برش جداکننده کندرو
                </span>
              </div>
              <div className="rounded-lg bg-white/80 border border-violet-200 px-2 py-1 text-[9.5px] text-violet-900 leading-relaxed">
                هر ورودی/خروجی/برش را می‌توانید مستقیم روی نقشه بگیرید و بکشید: <b>نقطه لوزی وسط = انتقال کل</b> · <b>نقاط دو سر = جابه‌جایی و تغییر طول</b>.
              </div>
              <div className="rounded-lg bg-white/90 border border-violet-200 p-2 space-y-1.5">
                <div className="text-[9.5px] font-bold text-violet-900">حالت و عرض دهانه پیش‌فرض برای درج جدید:</div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'smooth_curve', lbl: 'منحنی S' },
                      { id: 'straight_diagonal', lbl: 'مستقیم مورب' },
                      { id: 'parallel_taper', lbl: 'قیفی موازی' },
                      { id: 'barrier_cut', lbl: 'برش جداکننده' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setDefaultInsertMode(m.id)}
                      className={`py-1 rounded text-[9px] font-bold border transition ${
                        defaultInsertMode === m.id
                          ? 'bg-violet-700 text-white border-violet-800'
                          : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-violet-50'
                      }`}
                    >
                      {m.lbl}
                    </button>
                  ))}
                </div>
                <div className="flex items-end gap-1.5">
                  <div className="flex-1">
                    <DimInput
                      label={`عرض دهانه پیش‌فرض (هم‌عرض کندرو: ${currentSvcWidth}m)`}
                      value={defaultInsertWidth}
                      min={1}
                      max={40}
                      absMin={1}
                      absMax={250}
                      step={0.25}
                      accent="text-violet-800"
                      onChange={(v) => setCustomInsertWidth(v)}
                    />
                  </div>
                  {customInsertWidth !== null && (
                    <button
                      onClick={() => setCustomInsertWidth(null)}
                      title="بازگشت به عرض کندرو"
                      className="mb-1 px-2 py-1 rounded text-[9px] font-bold bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-700"
                    >
                      هم‌عرض
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1">
                <button onClick={() => handleAddAccess('exit')} className="flex items-center justify-center gap-0.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[9px] font-bold">
                  <Plus className="w-2.5 h-2.5" /> خروجی
                </button>
                <button onClick={() => handleAddAccess('entry')} className="flex items-center justify-center gap-0.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[9px] font-bold">
                  <Plus className="w-2.5 h-2.5" /> ورودی
                </button>
                <button onClick={() => handleAddAccess('both')} className="flex items-center justify-center gap-0.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[9px] font-bold">
                  <Plus className="w-2.5 h-2.5" /> دوطرفه
                </button>
                <button onClick={handleAddBarrierCut} className="flex items-center justify-center gap-0.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[9px] font-bold">
                  <Plus className="w-2.5 h-2.5" /> برش
                </button>
              </div>

              {/* 2-point interactive map placement right along the service road! */}
              <div className="grid grid-cols-2 gap-1 pt-0.5">
                <button
                  onClick={() => handleStart2PtPick('new_access_2pt', 'exit')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[9.5px] font-bold border transition ${
                    pickingServicePoint?.target === 'new_access_2pt' && pickingServicePoint.accKind === 'exit'
                      ? 'bg-orange-600 text-white border-orange-700'
                      : 'bg-white text-orange-800 border-orange-300 hover:bg-orange-50'
                  }`}
                >
                  <Crosshair className="w-3 h-3" /> خروجی ۲ نقطه‌ای
                </button>
                <button
                  onClick={() => handleStart2PtPick('new_access_2pt', 'entry')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[9.5px] font-bold border transition ${
                    pickingServicePoint?.target === 'new_access_2pt' && pickingServicePoint.accKind === 'entry'
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'bg-white text-sky-800 border-sky-300 hover:bg-sky-50'
                  }`}
                >
                  <Crosshair className="w-3 h-3" /> ورودی ۲ نقطه‌ای
                </button>
                <button
                  onClick={() => handleStart2PtPick('new_access_2pt', 'both')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[9.5px] font-bold border transition ${
                    pickingServicePoint?.target === 'new_access_2pt' && pickingServicePoint.accKind === 'both'
                      ? 'bg-violet-700 text-white border-violet-800'
                      : 'bg-white text-violet-900 border-violet-300 hover:bg-violet-50'
                  }`}
                >
                  <Crosshair className="w-3 h-3" /> دوطرفه ۲ نقطه‌ای
                </button>
                <button
                  onClick={() => handleStart2PtPick('new_sep_cut_2pt', 'both')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[9.5px] font-bold border transition ${
                    pickingServicePoint?.target === 'new_sep_cut_2pt'
                      ? 'bg-emerald-700 text-white border-emerald-800'
                      : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-50'
                  }`}
                >
                  <Crosshair className="w-3 h-3" /> برش ۲ نقطه‌ای جداکننده
                </button>
              </div>

              {(pickingServicePoint?.target === 'new_access_2pt' || pickingServicePoint?.target === 'new_sep_cut_2pt') && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-300 px-2 py-1.5 text-[10px] font-bold text-amber-950">
                  <span>
                    {pickingServicePoint.firstS === undefined
                      ? pickingServicePoint.target === 'new_sep_cut_2pt'
                        ? 'روی نقطه ۱ برش جداکننده روی کندرو/معبر کلیک کنید'
                        : 'روی نقطه ۱ شروع دسترسی روی نقشه کلیک کنید'
                      : `نقطه ۱ ثبت شد (${Math.round(pickingServicePoint.firstS)}m) — روی نقطه ۲ کلیک کنید`}
                  </span>
                  <button
                    onClick={() => onStartPickServicePoint(null)}
                    className="px-1.5 py-0.5 rounded bg-white border border-amber-300 text-[9px] text-amber-900"
                  >
                    لغو
                  </button>
                </div>
              )}

              {!explicitAccesses ? (
                <div className="space-y-2 pt-1">
                  {/* Quick toggle controls with explicit angle (°) & length control! */}
                  <div className="rounded-lg bg-white border border-orange-200 p-2 space-y-1.5">
                    <label className="flex items-center justify-between cursor-pointer text-[10px] font-bold text-orange-900">
                      <span>خروجی ابتدای کندرو</span>
                      <input type="checkbox" checked={serviceSpec.includeOffRamp} onChange={(e) => updateSvc({ includeOffRamp: e.target.checked })} className="accent-orange-600" />
                    </label>
                    {serviceSpec.includeOffRamp && (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <DimInput label="عرض" value={serviceSpec.offRampWidth} min={2} max={30} absMin={1} absMax={80} step={0.25} accent="text-orange-800" onChange={(v) => updateSvc({ offRampWidth: v })} />
                          <DimInput
                            label="طول"
                            value={Math.round(servicePlan?.spec.offRampLength ?? serviceSpec.offRampLength)}
                            min={4}
                            max={150}
                            absMin={0}
                            absMax={2000}
                            step={1}
                            accent="text-orange-800"
                            onChange={(v) => updateSvc({ offRampLength: v, offRampAngleDeg: undefined })}
                          />
                        </div>
                        <DimInput
                          label="زاویه خروج"
                          unit="°"
                          value={Math.round(servicePlan?.sides[0]?.offRampAngleDeg ?? serviceSpec.offRampAngleDeg ?? 14)}
                          min={5}
                          max={75}
                          absMin={3}
                          absMax={85}
                          step={1}
                          accent="text-orange-800"
                          onChange={(v) => updateSvc({ offRampAngleDeg: v })}
                        />
                        <div className="grid grid-cols-4 gap-1">
                          {[10, 15, 25, 45].map((ang) => (
                            <button
                              key={ang}
                              onClick={() => updateSvc({ offRampAngleDeg: ang })}
                              className="py-0.5 rounded bg-orange-50 hover:bg-orange-100 border border-orange-200 text-[9.5px] font-bold text-orange-900"
                              dir="ltr"
                            >
                              {ang}°
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="rounded-lg bg-white border border-blue-200 p-2 space-y-1.5">
                    <label className="flex items-center justify-between cursor-pointer text-[10px] font-bold text-blue-900">
                      <span>ورودی انتهای کندرو</span>
                      <input type="checkbox" checked={serviceSpec.includeOnRamp} onChange={(e) => updateSvc({ includeOnRamp: e.target.checked })} className="accent-blue-600" />
                    </label>
                    {serviceSpec.includeOnRamp && (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <DimInput label="عرض" value={serviceSpec.onRampWidth} min={2} max={30} absMin={1} absMax={80} step={0.25} accent="text-blue-800" onChange={(v) => updateSvc({ onRampWidth: v })} />
                          <DimInput
                            label="طول"
                            value={Math.round(servicePlan?.spec.onRampLength ?? serviceSpec.onRampLength)}
                            min={4}
                            max={150}
                            absMin={0}
                            absMax={2000}
                            step={1}
                            accent="text-blue-800"
                            onChange={(v) => updateSvc({ onRampLength: v, onRampAngleDeg: undefined })}
                          />
                        </div>
                        <DimInput
                          label="زاویه ورود"
                          unit="°"
                          value={Math.round(servicePlan?.sides[0]?.onRampAngleDeg ?? serviceSpec.onRampAngleDeg ?? 14)}
                          min={5}
                          max={75}
                          absMin={3}
                          absMax={85}
                          step={1}
                          accent="text-blue-800"
                          onChange={(v) => updateSvc({ onRampAngleDeg: v })}
                        />
                        <div className="grid grid-cols-4 gap-1">
                          {[10, 15, 25, 45].map((ang) => (
                            <button
                              key={ang}
                              onClick={() => updateSvc({ onRampAngleDeg: ang })}
                              className="py-0.5 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[9.5px] font-bold text-sky-900"
                              dir="ltr"
                            >
                              {ang}°
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <button
                    onClick={() => updateSvc({ accesses: ensureExplicitAccesses() })}
                    className="w-full py-1 rounded-lg bg-white border border-violet-300 text-violet-800 hover:bg-violet-100 text-[10px] font-bold"
                  >
                    باز کردن لیست آزاد جابه‌جایی / تغییر نوع / مسدودسازی
                  </button>
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto studio-scroll pr-0.5">
                  {(serviceSpec.accesses ?? []).length === 0 && (
                    <div className="text-[10px] text-neutral-500 text-center py-2">
                      هیچ ورودی یا خروجی فعالی نیست — از دکمه‌های بالا اضافه کنید.
                    </div>
                  )}
                  {(serviceSpec.accesses ?? []).map((acc) => {
                    const sidePlan = servicePlan?.sides.find((s) => s.side === acc.side) ?? servicePlan?.sides[0];
                    const resolved = sidePlan?.accessPlans.find((ap) => ap.spec.id === acc.id);
                    const sLo = Math.round(sidePlan?.sSvcStart ?? serviceSpec.startOffset);
                    const sHi = Math.round(
                      sidePlan?.sSvcEnd ?? Math.max(sLo + 10, (servicePlan?.spine?.totalLength ?? serviceSpec.targetLength) - serviceSpec.endOffset)
                    );
                    const effMode: ServiceAccessOpeningMode =
                      acc.openingMode ?? (serviceSpec.separatorWidth <= 1.2 ? 'barrier_cut' : 'smooth_curve');
                    const isCut = effMode === 'barrier_cut';
                    const dispMain = Math.round(resolved?.spec.mainStation ?? Math.max(sLo, Math.min(sHi, acc.mainStation)));
                    const dispSvc = Math.round(resolved?.spec.serviceStation ?? Math.max(sLo, Math.min(sHi, acc.serviceStation)));
                    const rampLen = Math.round(isCut ? acc.width : Math.abs(dispSvc - dispMain));
                    const isBlocked = !acc.enabled || acc.kind === 'blocked';
                    return (
                      <div
                        key={acc.id}
                        className={`rounded-lg p-2 border space-y-1.5 ${
                          isBlocked ? 'bg-red-50 border-red-200' : 'bg-white border-violet-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <select
                            value={acc.kind}
                            onChange={(e) => {
                              const k = e.target.value as ServiceAccessKind;
                              updateAccess(acc.id, { kind: k, enabled: k !== 'blocked' });
                            }}
                            className="text-[10px] font-bold rounded border border-neutral-200 bg-white px-1.5 py-0.5"
                          >
                            <option value="exit">خروجی (اصلی←کندرو)</option>
                            <option value="entry">ورودی (کندرو←اصلی)</option>
                            <option value="both">دوطرفه (ورودی و خروجی)</option>
                            <option value="blocked">مسدود (بسته)</option>
                          </select>
                          <div className="flex items-center gap-1">
                            {serviceSpec.side === 'both' && (
                              <button
                                onClick={() => updateAccess(acc.id, { side: acc.side === 1 ? -1 : 1 })}
                                className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-neutral-100 border border-neutral-200"
                              >
                                {acc.side === 1 ? 'راست' : 'چپ'}
                              </button>
                            )}
                            <button
                              onClick={() => updateAccess(acc.id, { enabled: !acc.enabled, kind: !acc.enabled ? (acc.kind === 'blocked' ? 'exit' : acc.kind) : 'blocked' })}
                              title="مسدود / باز کردن"
                              className={`p-1 rounded border ${isBlocked ? 'bg-red-600 text-white border-red-700' : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-red-50'}`}
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => removeAccess(acc.id)}
                              title="حذف این دسترسی"
                              className="p-1 rounded border border-neutral-200 bg-neutral-50 text-red-600 hover:bg-red-100"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* 4-mode geometry switch: smooth S-curve, straight diagonal ramp, parallel taper, or barrier cut */}
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              { id: 'smooth_curve', lbl: 'منحنی S' },
                              { id: 'straight_diagonal', lbl: 'مستقیم مورب' },
                              { id: 'parallel_taper', lbl: 'قیفی موازی' },
                              { id: 'barrier_cut', lbl: 'برش جداکننده' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              onClick={() => {
                                if (m.id === 'barrier_cut') {
                                  updateAccess(acc.id, {
                                    openingMode: 'barrier_cut',
                                    serviceStation: dispMain,
                                    width: Math.max(4, isCut ? acc.width : Math.max(8, acc.width)),
                                    angleDeg: undefined,
                                  });
                                } else {
                                  updateAccess(acc.id, {
                                    openingMode: m.id,
                                    lengthM: isCut ? Math.max(12, acc.lengthM ?? 28) : undefined,
                                    angleDeg: undefined,
                                  });
                                }
                              }}
                              className={`py-1 rounded text-[9px] font-bold border transition ${
                                effMode === m.id
                                  ? m.id === 'barrier_cut'
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-violet-700 text-white border-violet-800'
                                  : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-violet-50'
                              }`}
                            >
                              {m.lbl}
                            </button>
                          ))}
                        </div>

                        {/* Click-to-place exact attachment points right on the map! */}
                        <div className="grid grid-cols-5 gap-1 text-[8.5px] font-bold" dir="ltr">
                          <button
                            onClick={() => shiftAccess(acc.id, -10)}
                            title="جابه‌جایی کل دسترسی ۱۰ متر عقب"
                            className="py-1 rounded bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-200"
                          >
                            -10m
                          </button>
                          <button
                            onClick={() => shiftAccess(acc.id, -2)}
                            title="جابه‌جایی کل دسترسی ۲ متر عقب"
                            className="py-1 rounded bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-200"
                          >
                            -2m
                          </button>
                          <span className="flex items-center justify-center text-[8.5px] text-neutral-500" dir="rtl">
                            انتقال
                          </span>
                          <button
                            onClick={() => shiftAccess(acc.id, 2)}
                            title="جابه‌جایی کل دسترسی ۲ متر جلو"
                            className="py-1 rounded bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-200"
                          >
                            +2m
                          </button>
                          <button
                            onClick={() => shiftAccess(acc.id, 10)}
                            title="جابه‌جایی کل دسترسی ۱۰ متر جلو"
                            className="py-1 rounded bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-200"
                          >
                            +10m
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                          <button
                            onClick={() =>
                              onStartPickServicePoint(
                                pickingServicePoint?.target === 'access_main' && pickingServicePoint.accessId === acc.id
                                  ? null
                                  : { target: 'access_main', accessId: acc.id }
                              )
                            }
                            className={`flex items-center justify-center gap-0.5 py-1 rounded text-[9px] font-bold border ${
                              pickingServicePoint?.target === 'access_main' && pickingServicePoint.accessId === acc.id
                                ? 'bg-orange-600 text-white border-orange-700 animate-pulse'
                                : 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100'
                            }`}
                          >
                            <Crosshair className="w-2.5 h-2.5" />
                            نقطه روی اصلی
                          </button>
                          {!isCut && (
                            <button
                              onClick={() =>
                                onStartPickServicePoint(
                                  pickingServicePoint?.target === 'access_svc' && pickingServicePoint.accessId === acc.id
                                    ? null
                                    : { target: 'access_svc', accessId: acc.id }
                                )
                              }
                              className={`flex items-center justify-center gap-0.5 py-1 rounded text-[9px] font-bold border ${
                                pickingServicePoint?.target === 'access_svc' && pickingServicePoint.accessId === acc.id
                                  ? 'bg-sky-600 text-white border-sky-700 animate-pulse'
                                  : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                              }`}
                            >
                              <Crosshair className="w-2.5 h-2.5" />
                              نقطه روی کندرو
                            </button>
                          )}
                        </div>

                        {isCut ? (
                          <div className="space-y-1.5">
                            <div className="grid grid-cols-2 gap-1.5">
                              <DimInput
                                label="موقعیت برش"
                                value={dispMain}
                                min={sLo}
                                max={Math.max(sLo + 1, sHi)}
                                absMin={sLo}
                                absMax={sHi}
                                step={1}
                                onChange={(v) => updateAccess(acc.id, { mainStation: v, serviceStation: v })}
                              />
                              <DimInput
                                label="طول برش (دهانه)"
                                value={acc.width}
                                min={2}
                                max={80}
                                absMin={1}
                                absMax={250}
                                step={0.5}
                                accent="text-emerald-800"
                                onChange={(v) => updateAccess(acc.id, { width: v, lengthM: v })}
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            {(acc.kind === 'exit' || acc.kind === 'entry') && (
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  onClick={() => snapAccessToCorridorEnd(acc, 'start')}
                                  title="اتصال مستقیم به ابتدای کندرو (حذف زایده ابتدایی)"
                                  className="py-1 rounded text-[9px] font-bold border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-900"
                                >
                                  اتصال به ابتدای کندرو
                                </button>
                                <button
                                  onClick={() => snapAccessToCorridorEnd(acc, 'end')}
                                  title="اتصال مستقیم به انتهای کندرو و خروج به اصلی (حذف زایده انتهایی)"
                                  className="py-1 rounded text-[9px] font-bold border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900"
                                >
                                  اتصال به انتهای کندرو
                                </button>
                              </div>
                            )}
                            <div className="grid grid-cols-2 gap-1.5">
                              <DimInput
                                label="موقعیت اصلی"
                                value={dispMain}
                                min={0}
                                max={Math.max(10, Math.round(servicePlan?.spine?.totalLength ?? sHi))}
                                absMin={0}
                                absMax={Math.max(10, Math.round(servicePlan?.spine?.totalLength ?? sHi))}
                                step={1}
                                onChange={(v) => updateAccess(acc.id, { mainStation: v, lengthM: undefined, angleDeg: undefined })}
                              />
                              <DimInput
                                label="موقعیت کندرو"
                                value={dispSvc}
                                min={Math.round(servicePlan?.sOffStart ?? sLo)}
                                max={Math.max(Math.round(servicePlan?.sOffStart ?? sLo) + 1, Math.round(servicePlan?.sOnEnd ?? sHi))}
                                absMin={Math.round(servicePlan?.sOffStart ?? 0)}
                                absMax={Math.round(servicePlan?.sOnEnd ?? servicePlan?.spine?.totalLength ?? sHi)}
                                step={1}
                                onChange={(v) => updateAccess(acc.id, { serviceStation: v, lengthM: undefined, angleDeg: undefined })}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <DimInput
                                label="طول رمپ"
                                value={Math.max(4, rampLen)}
                                min={4}
                                max={Math.max(12, sHi - sLo)}
                                absMin={4}
                                absMax={1000}
                                step={1}
                                accent="text-violet-800"
                                onChange={(v) => updateAccess(acc.id, { lengthM: v, angleDeg: undefined })}
                              />
                              <DimInput
                                label="زاویه ورود/خروج"
                                unit="°"
                                value={Math.round(resolved?.angleDeg ?? acc.angleDeg ?? 12)}
                                min={4}
                                max={65}
                                absMin={3}
                                absMax={85}
                                step={1}
                                onChange={(v) => updateAccess(acc.id, { angleDeg: v, lengthM: undefined })}
                              />
                            </div>
                            <DimInput
                              label={`عرض دهانه / رمپ (پیش‌فرض کندرو: ${currentSvcWidth}m)`}
                              value={acc.width}
                              min={1}
                              max={30}
                              absMin={1}
                              absMax={80}
                              step={0.25}
                              onChange={(v) => updateAccess(acc.id, { width: v })}
                            />
                          </>
                        )}

                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="flex items-center justify-between rounded bg-neutral-50 border border-neutral-200 px-1.5 py-0.5 text-[10px]">
                            <span className="font-semibold text-neutral-600">لاین</span>
                            <div className="flex items-center gap-1" dir="ltr">
                              <button onClick={() => updateAccess(acc.id, { lanes: Math.max(1, acc.lanes - 1) })} className="w-4 h-4 rounded bg-white border font-bold leading-none">-</button>
                              <span className="font-extrabold tabular-nums">{acc.lanes}</span>
                              <button onClick={() => updateAccess(acc.id, { lanes: Math.min(4, acc.lanes + 1) })} className="w-4 h-4 rounded bg-white border font-bold leading-none">+</button>
                            </div>
                          </div>
                          <DimInput
                            label="سرعت"
                            unit="km/h"
                            value={acc.speedLimit}
                            min={10}
                            max={90}
                            absMin={5}
                            absMax={140}
                            step={5}
                            onChange={(v) => updateAccess(acc.id, { speedLimit: v })}
                          />
                        </div>
                        <div className="text-[9px] text-neutral-500 flex justify-between tabular-nums">
                          <span>محدوده مجاز کندرو: {sLo}m → {sHi}m</span>
                          <span>{isCut ? `برش مستقیم ${acc.width}m` : `طول ${rampLen}m`}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. Target Corridor Length (unrestricted) */}
            <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-2.5 space-y-1.5">
              <DimInput
                label="طول کریدور هدف (اتصال معابر مجاور)"
                value={serviceSpec.targetLength}
                min={30}
                max={1200}
                absMin={10}
                absMax={10000}
                step={10}
                onChange={(v) => updateSvc({ targetLength: v })}
              />
              {servicePlan?.spine && (
                <div className="text-[10px] text-neutral-600 flex justify-between tabular-nums">
                  <span>متصل‌شده: {servicePlan.spine.segmentCount} قطعه</span>
                  <span>طول واقعی کریدور: {Math.round(servicePlan.spine.totalLength)} m</span>
                </div>
              )}
            </div>
          </>
        ) : (
          /* BYPASS DESIGNER — unrestricted bounds + exact map endpoint picker! */
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: -1, label: 'سمت چپ کریدور' },
                  { id: 1, label: 'سمت راست کریدور' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => onChangeBypassSpec({ ...bypassSpec, side: opt.id })}
                  className={`py-1.5 rounded-lg text-[10.5px] font-bold border ${
                    bypassSpec.side === opt.id ? 'bg-indigo-700 text-white border-indigo-700' : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Exact start / end connection points picker */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-2.5 space-y-2">
              <div className="text-[10.5px] font-extrabold text-emerald-900">
                نقاط دقیق اتصال شروع و پایان کنارگذر
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => onStartPickBypassPoint(pickingBypassPoint === 'start' ? null : 'start')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    pickingBypassPoint === 'start'
                      ? 'bg-emerald-600 text-white border-emerald-700 animate-pulse'
                      : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {pickingBypassPoint === 'start' ? 'روی نقشه کلیک کنید…' : 'انتخاب شروع از نقشه'}
                </button>
                <button
                  onClick={() => onStartPickBypassPoint(pickingBypassPoint === 'end' ? null : 'end')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    pickingBypassPoint === 'end'
                      ? 'bg-indigo-600 text-white border-indigo-700 animate-pulse'
                      : 'bg-white text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {pickingBypassPoint === 'end' ? 'روی نقشه کلیک کنید…' : 'انتخاب پایان از نقشه'}
                </button>
              </div>
              {bypassPlan && (
                <div className="text-[9.5px] text-neutral-700 space-y-1 bg-white/80 rounded-lg p-1.5 border border-emerald-100">
                  <div className="flex items-center justify-between gap-1">
                    <span><strong className="text-emerald-700">شروع:</strong> {bypassPlan.startLabel}</span>
                    {(bypassSpec.startNodeId || bypassSpec.startTargetEdgeId) && (
                      <button
                        onClick={() => onChangeBypassSpec({ ...bypassSpec, startNodeId: undefined, startTargetEdgeId: undefined, startTargetT: undefined })}
                        className="text-neutral-500 hover:text-red-600"
                        title="بازگشت به کریدور"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span><strong className="text-indigo-700">پایان:</strong> {bypassPlan.endLabel}</span>
                    {(bypassSpec.endNodeId || bypassSpec.endTargetEdgeId) && (
                      <button
                        onClick={() => onChangeBypassSpec({ ...bypassSpec, endNodeId: undefined, endTargetEdgeId: undefined, endTargetT: undefined })}
                        className="text-neutral-500 hover:text-red-600"
                        title="بازگشت به کریدور"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}
              {!bypassSpec.startNodeId && !bypassSpec.startTargetEdgeId && (
                <DimInput label="فاصله نقطه شروع از ابتدای کریدور" value={bypassSpec.startOffset ?? 0} min={0} max={200} absMin={0} absMax={3000} step={1} onChange={(v) => onChangeBypassSpec({ ...bypassSpec, startOffset: v })} />
              )}
              {!bypassSpec.endNodeId && !bypassSpec.endTargetEdgeId && (
                <DimInput label="فاصله نقطه پایان از انتهای کریدور" value={bypassSpec.endOffset ?? 0} min={0} max={200} absMin={0} absMax={3000} step={1} onChange={(v) => onChangeBypassSpec({ ...bypassSpec, endOffset: v })} />
              )}
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/45 p-2.5 space-y-2">
              <DimInput
                label="فاصله آزاد از لبه معبر اصلی (آزاد از ۰ متر)"
                value={bypassSpec.offsetClearDist}
                min={0}
                max={250}
                absMin={0}
                absMax={2000}
                step={0.5}
                accent="text-indigo-800"
                onChange={(v) => onChangeBypassSpec({ ...bypassSpec, offsetClearDist: v })}
              />
              <DimInput
                label="عرض هر لاین کنارگذر"
                value={bypassSpec.laneWidth}
                min={2.0}
                max={6.0}
                absMin={1.0}
                absMax={15.0}
                step={0.05}
                accent="text-indigo-800"
                onChange={(v) => onChangeBypassSpec({ ...bypassSpec, laneWidth: v })}
              />
              <DimInput
                label="عرض رفوژ میانی"
                value={bypassSpec.medianWidth}
                min={0}
                max={12}
                absMin={0}
                absMax={50}
                step={0.25}
                accent="text-indigo-800"
                onChange={(v) => onChangeBypassSpec({ ...bypassSpec, medianWidth: v })}
              />
              <DimInput
                label="سرعت مجاز"
                unit="km/h"
                value={bypassSpec.speedLimit}
                min={20}
                max={140}
                absMin={5}
                absMax={200}
                step={5}
                accent="text-indigo-800"
                onChange={(v) => onChangeBypassSpec({ ...bypassSpec, speedLimit: v })}
              />
              <DimInput
                label="طول کریدور هدف"
                value={bypassSpec.targetLength}
                min={30}
                max={1400}
                absMin={10}
                absMax={10000}
                step={10}
                accent="text-indigo-800"
                onChange={(v) => onChangeBypassSpec({ ...bypassSpec, targetLength: v })}
              />
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                {([0, 1, 2] as ElevationLevel[]).map((ev) => (
                  <button
                    key={ev}
                    onClick={() => onChangeBypassSpec({ ...bypassSpec, elevation: ev })}
                    className={`py-1 rounded-lg text-[10px] font-bold border ${
                      bypassSpec.elevation === ev ? 'bg-[#54a5b8] text-white border-[#54a5b8]' : 'bg-white text-neutral-700 border-neutral-200'
                    }`}
                  >
                    {ev === 0 ? 'هم‌سطح' : `پل سطح ${ev}`}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-lg bg-white border border-indigo-200 px-2 py-1">
                  <span className="text-[10px] font-semibold">لاین رفت</span>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <button onClick={() => onChangeBypassSpec({ ...bypassSpec, lanesForward: Math.max(1, bypassSpec.lanesForward - 1) })} className="w-5 h-5 rounded bg-neutral-100 font-bold">-</button>
                    <span className="font-extrabold">{bypassSpec.lanesForward}</span>
                    <button onClick={() => onChangeBypassSpec({ ...bypassSpec, lanesForward: Math.min(10, bypassSpec.lanesForward + 1) })} className="w-5 h-5 rounded bg-neutral-100 font-bold">+</button>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white border border-indigo-200 px-2 py-1">
                  <span className="text-[10px] font-semibold">لاین برگشت</span>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <button onClick={() => onChangeBypassSpec({ ...bypassSpec, lanesBackward: Math.max(0, bypassSpec.lanesBackward - 1) })} className="w-5 h-5 rounded bg-neutral-100 font-bold">-</button>
                    <span className="font-extrabold">{bypassSpec.lanesBackward}</span>
                    <button onClick={() => onChangeBypassSpec({ ...bypassSpec, lanesBackward: Math.min(10, bypassSpec.lanesBackward + 1) })} className="w-5 h-5 rounded bg-neutral-100 font-bold">+</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Validation Error / Non-blocking Warnings */}
        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-2.5 py-2 text-[10.5px] text-red-800 flex items-start gap-1.5 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
        )}
        {warnings.length > 0 && valid && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-2 text-[10px] text-amber-900 space-y-1">
            {warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-1.5 leading-relaxed">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Cost + Action Buttons */}
        <div className="pt-1 border-t border-neutral-100 space-y-2">
          <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-600">
            <span>برآورد هزینه اجرایی:</span>
            <span className="font-extrabold text-neutral-900 tabular-nums" dir="ltr">
              ${estCost.toLocaleString('en-US')}
            </span>
          </div>
          <div className="flex gap-1.5">
            <button
              disabled={!valid}
              onClick={onApply}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-extrabold transition ${
                valid ? 'bg-[#0f766e] hover:bg-[#115e59] text-white shadow-sm' : 'bg-neutral-200 text-neutral-400 cursor-not-allowed'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isEditing ? 'به‌روزرسانی ابعاد دقیق' : 'ساخت دقیق روی نقشه'}
            </button>
            <button onClick={onClose} className="px-3 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold">
              انصراف
            </button>
          </div>
          {isEditing && onDeleteGroup && (
            <button
              onClick={onDeleteGroup}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-bold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف کامل این مجموعه مهندسی
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
