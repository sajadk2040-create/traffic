import React, { useMemo, useState } from 'react';
import { UtilityCoordinationDemo } from './UtilityCoordinationDemo';
import { Download, Layers, Plus, Printer, Trash2, Waves } from 'lucide-react';
import {
  compareMaterialVariants,
  computeMaterialVariantEstimate,
  MATERIAL_CATEGORY_META,
  type MaterialCategory,
} from '../sim/materialCatalog';
import {
  buildDrainageCrossSectionSvg,
  buildDrainagePrintHtml,
  CHANNEL_BODY_META,
  DRAINAGE_LOAD_META,
  estimateDrainageChannelBoq,
  evaluateDrainageHydraulics,
  exportDrainageBoqCsv,
  GRATE_MATERIAL_META,
  type DrainageChannelBody,
  type DrainageChannelSpec,
  type DrainageGrateMaterial,
  type DrainageLoadClass,
  type DrainageSide,
} from '../sim/drainageDesigner';
import { downloadTextFile } from '../sim/safety';
import type { ShirazNetwork } from '../sim/types';

export interface MaterialsDrainageTabProps {
  net: ShirazNetwork;
  edgeIds: string[];
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusEdge?: (edgeId: string) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const MAT_CATEGORIES = Object.keys(MATERIAL_CATEGORY_META) as MaterialCategory[];
const LOAD_CLASSES = Object.keys(DRAINAGE_LOAD_META) as DrainageLoadClass[];
const GRATE_MATS = Object.keys(GRATE_MATERIAL_META) as DrainageGrateMaterial[];
const BODY_MATS = Object.keys(CHANNEL_BODY_META) as DrainageChannelBody[];

export const MaterialsDrainageTab: React.FC<MaterialsDrainageTabProps> = ({
  net,
  edgeIds,
  onUpdateNetwork,
  onFocusEdge,
  onToast,
}) => {
  // Material Catalog & Value Engineering comparator
  const [matCategory, setMatCategory] = useState<MaterialCategory>('barrier_guardrail');
  const [matLenM, setMatLenM] = useState(120);
  const [matBothSides, setMatBothSides] = useState(false);
  const [matPriceMult, setMatPriceMult] = useState(1.0);
  const [selectedVariantId, setSelectedVariantId] = useState('br_w_beam_galv');

  const comparison = useMemo(
    () => compareMaterialVariants(matCategory, matLenM, { bothSides: matBothSides, priceMultiplier: matPriceMult }),
    [matCategory, matLenM, matBothSides, matPriceMult],
  );
  const activeEst = useMemo(() => {
    const found = comparison.find((x) => x.variant.id === selectedVariantId);
    if (found) return found;
    return comparison[0] ?? computeMaterialVariantEstimate('br_w_beam_galv', matLenM, { bothSides: matBothSides, priceMultiplier: matPriceMult });
  }, [comparison, selectedVariantId, matLenM, matBothSides, matPriceMult]);

  // Surface-Water Drainage Channel Designer (EN 124)
  const [drEdgeId, setDrEdgeId] = useState(edgeIds[0] ?? '');
  const [drLabel, setDrLabel] = useState('');
  const [drStartM, setDrStartM] = useState(0);
  const [drEndM, setDrEndM] = useState(80);
  const [drSide, setDrSide] = useState<DrainageSide>('right');
  const [drWidthMm, setDrWidthMm] = useState(300);
  const [drDepthMm, setDrDepthMm] = useState(350);
  const [drSlopePct, setDrSlopePct] = useState(0.8);
  const [drLoadClass, setDrLoadClass] = useState<DrainageLoadClass>('D400');
  const [drGrateMat, setDrGrateMat] = useState<DrainageGrateMaterial>('ductile_iron');
  const [drBodyMat, setDrBodyMat] = useState<DrainageChannelBody>('polymer_concrete');
  const [drSlotMm, setDrSlotMm] = useState(12);
  const [drAntiTheft, setDrAntiTheft] = useState(true);
  const [drCatchmentW, setDrCatchmentW] = useState(8);
  const [rainMmH, setRainMmH] = useState(35);

  const targetEdgeId = drEdgeId || edgeIds[0] || '';
  const targetEdge = net.edges[targetEdgeId];
  const draftChannel: DrainageChannelSpec = useMemo(
    () => ({
      id: 'preview',
      edgeId: targetEdgeId,
      label: drLabel.trim() || `کانال ${targetEdge?.name || targetEdgeId || 'جدید'}`,
      startM: drStartM,
      endM: Math.max(drStartM + 5, drEndM),
      side: drSide,
      innerWidthMm: drWidthMm,
      innerDepthMm: drDepthMm,
      slopePct: drSlopePct,
      loadClass: drLoadClass,
      grateMaterial: drGrateMat,
      bodyMaterial: drBodyMat,
      catchBasinIntervalM: 25,
      slotWidthMm: drSlotMm,
      lockedBoltAntiTheft: drAntiTheft,
      catchmentWidthM: drCatchmentW,
      enabled: true,
    }),
    [
      targetEdgeId,
      drLabel,
      targetEdge?.name,
      drStartM,
      drEndM,
      drSide,
      drWidthMm,
      drDepthMm,
      drSlopePct,
      drLoadClass,
      drGrateMat,
      drBodyMat,
      drSlotMm,
      drAntiTheft,
      drCatchmentW,
    ],
  );

  const draftHyd = useMemo(
    () => evaluateDrainageHydraulics(draftChannel, rainMmH, targetEdge?.roadClass),
    [draftChannel, rainMmH, targetEdge?.roadClass],
  );
  const draftBoq = useMemo(
    () => estimateDrainageChannelBoq(draftChannel, matPriceMult),
    [draftChannel, matPriceMult],
  );
  const svgDataUri = useMemo(() => {
    const svg = buildDrainageCrossSectionSvg(draftChannel, draftHyd);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [draftChannel, draftHyd]);

  const savedChannels = net.drainageChannels ?? [];

  const handleAddChannel = () => {
    if (!targetEdgeId || !net.edges[targetEdgeId]) {
      onToast('ابتدا یک معبر معتبر انتخاب کنید', 'warn');
      return;
    }
    const ch: DrainageChannelSpec = {
      ...draftChannel,
      id: `dr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    };
    onUpdateNetwork((d) => {
      d.drainageChannels = [...(d.drainageChannels ?? []), ch];
    }, true);
    setDrLabel('');
    onToast(`کانال زهکشی «${ch.label}» روی نقشه و فهرست‌بهای v4 ثبت شد`);
  };

  const handlePrintChannel = (ch: DrainageChannelSpec) => {
    const edge = net.edges[ch.edgeId];
    const h = evaluateDrainageHydraulics(ch, rainMmH, edge?.roadClass);
    const b = estimateDrainageChannelBoq(ch, matPriceMult);
    const html = buildDrainagePrintHtml(ch, h, b);
    const win = window.open('', '_blank', 'noopener,noreferrer');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      downloadTextFile(`drainage-${ch.id}.html`, html, 'text/html;charset=utf-8');
      onToast('فایل HTML گزارش طراحی زهکشی دانلود شد');
    }
  };

  return (
    <div className="space-y-4">
      <UtilityCoordinationDemo />
      {/* 1. Parametric Material Catalog & Value-Engineering Comparator */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
            <Layers className="w-4 h-4 text-teal-600" />
            <span>کاتالوگ پارامتریک مصالح، محاسبه فواصل استاندارد و مقایسه LCC ۱۰ ساله</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-bold">
            مهندسی ارزش (Value Engineering)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <label className="space-y-1">
            <span className="font-bold text-slate-600">دسته متریال</span>
            <select
              value={matCategory}
              onChange={(e) => {
                const c = e.target.value as MaterialCategory;
                setMatCategory(c);
                const first = compareMaterialVariants(c, matLenM)[0];
                if (first) setSelectedVariantId(first.variant.id);
              }}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold"
            >
              {MAT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {MATERIAL_CATEGORY_META[c].label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">طول مقطع (متر)</span>
            <input
              type="number"
              min={5}
              max={5000}
              value={matLenM}
              onChange={(e) => setMatLenM(Math.max(5, Number(e.target.value) || 5))}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">ضریب فهرست‌بها</span>
            <input
              type="number"
              step={0.05}
              min={0.5}
              max={3}
              value={matPriceMult}
              onChange={(e) => setMatPriceMult(Math.max(0.5, Number(e.target.value) || 1))}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold"
            />
          </label>
          <label className="flex items-center gap-2 pt-5 font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={matBothSides}
              disabled={!MATERIAL_CATEGORY_META[matCategory].supportsBothSides}
              onChange={(e) => setMatBothSides(e.target.checked)}
              className="w-4 h-4 accent-teal-600"
            />
            <span>اجرا در دو طرف معبر</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[10.5px] border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                <th className="p-1.5 text-right">گزینه / استاندارد</th>
                <th className="p-1.5">مقدار (+یدکی)</th>
                <th className="p-1.5">وزن کل</th>
                <th className="p-1.5">هزینه اولیه</th>
                <th className="p-1.5">عمر مفید</th>
                <th className="p-1.5">LCC ۱۰ ساله</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((est, idx) => {
                const isSel = activeEst?.variant.id === est.variant.id;
                return (
                  <tr
                    key={est.variant.id}
                    onClick={() => setSelectedVariantId(est.variant.id)}
                    className={`border-b border-slate-100 cursor-pointer ${isSel ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="p-1.5">
                      <div className="font-extrabold text-slate-900">
                        {idx === 0 && <span className="ml-1 px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px]">به‌صرفه‌ترین</span>}
                        {est.variant.name}
                      </div>
                      <div className="text-[9.5px] text-slate-500">{est.variant.standardRef} · {est.variant.dimensions}</div>
                    </td>
                    <td className="p-1.5 text-center font-bold tabular-nums">
                      {est.qty.netCount.toLocaleString('fa-IR')} (+{est.qty.spareCount.toLocaleString('fa-IR')}) {est.variant.unit}
                    </td>
                    <td className="p-1.5 text-center tabular-nums">{(est.qty.totalWeightKg / 1000).toFixed(2)} تن</td>
                    <td className="p-1.5 text-center font-bold tabular-nums">{Math.round(est.capexTotalToman / 1e6).toLocaleString('fa-IR')} م.ت</td>
                    <td className="p-1.5 text-center tabular-nums">{est.variant.usefulLifeYears} سال</td>
                    <td className="p-1.5 text-center font-extrabold text-teal-800 tabular-nums">
                      {Math.round(est.lcc10YearToman / 1e6).toLocaleString('fa-IR')} م.ت
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {activeEst && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[10.5px] space-y-1">
            <div className="font-extrabold text-slate-800">
              ملزومات و اتصالات موردنیاز برای {activeEst.variant.name}:
            </div>
            <div className="flex flex-wrap gap-2">
              {activeEst.fastenersBreakdown.map((f) => (
                <span key={f.label} className="px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-bold">
                  {f.label}: {f.qty.toLocaleString('fa-IR')} {f.unit} ({Math.round(f.totalToman / 1e6).toLocaleString('fa-IR')} م.ت)
                </span>
              ))}
              {activeEst.qty.concreteFootingM3 > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                  بتن فونداسیون: {activeEst.qty.concreteFootingM3} m³
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2. Surface-Water Metal Grate Drainage Channel Designer (EN 124) */}
      <div className="rounded-xl border border-cyan-200 bg-cyan-50/30 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-extrabold text-cyan-950">
            <Waves className="w-4 h-4 text-cyan-700" />
            <span>طراحی کانال و گریتینگ فلزی جمع‌آوری آب‌های سطحی (EN 124)</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="font-bold text-slate-700">شدت بارش طراحی:</span>
            {[15, 35, 55, 85].map((r) => (
              <button
                key={r}
                onClick={() => setRainMmH(r)}
                className={`px-2 py-0.5 rounded-md font-bold border ${
                  rainMmH === r ? 'bg-cyan-700 text-white border-cyan-700' : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                {r} mm/h
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Form */}
          <div className="lg:col-span-7 space-y-2 text-[10.5px]">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <label className="space-y-0.5 col-span-2 sm:col-span-1">
                <span className="font-bold text-slate-700">معبر</span>
                <select
                  value={targetEdgeId}
                  onChange={(e) => setDrEdgeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold"
                >
                  {edgeIds.map((eid) => (
                    <option key={eid} value={eid}>
                      {net.edges[eid]?.name || eid}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5 col-span-2">
                <span className="font-bold text-slate-700">عنوان پروژه / کانال</span>
                <input
                  value={drLabel}
                  onChange={(e) => setDrLabel(e.target.value)}
                  placeholder="مثلاً کانال عرضی ورودی زیرگذر..."
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                />
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">شروع / پایان (متر)</span>
                <div className="flex gap-1">
                  <input type="number" min={0} value={drStartM} onChange={(e) => setDrStartM(Number(e.target.value) || 0)} className="w-1/2 rounded border border-slate-300 px-1.5 py-1 bg-white" />
                  <input type="number" min={5} value={drEndM} onChange={(e) => setDrEndM(Number(e.target.value) || 10)} className="w-1/2 rounded border border-slate-300 px-1.5 py-1 bg-white" />
                </div>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">سمت اجرا</span>
                <select value={drSide} onChange={(e) => setDrSide(e.target.value as DrainageSide)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold">
                  <option value="right">سمت راست (جدول)</option>
                  <option value="left">سمت چپ (جدول)</option>
                  <option value="both">هر دو طرف</option>
                  <option value="center">عرضی / خط وسط</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">کلاس باربری EN 124</span>
                <select value={drLoadClass} onChange={(e) => setDrLoadClass(e.target.value as DrainageLoadClass)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold">
                  {LOAD_CLASSES.map((lc) => (
                    <option key={lc} value={lc}>
                      {DRAINAGE_LOAD_META[lc].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">جنس گریتینگ</span>
                <select value={drGrateMat} onChange={(e) => setDrGrateMat(e.target.value as DrainageGrateMaterial)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold">
                  {GRATE_MATS.map((gm) => (
                    <option key={gm} value={gm}>
                      {GRATE_MATERIAL_META[gm].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">جنس بدنه کانال</span>
                <select value={drBodyMat} onChange={(e) => setDrBodyMat(e.target.value as DrainageChannelBody)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white font-bold">
                  {BODY_MATS.map((bm) => (
                    <option key={bm} value={bm}>
                      {CHANNEL_BODY_META[bm].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">عرض × عمق (mm)</span>
                <div className="flex gap-1">
                  <select value={drWidthMm} onChange={(e) => setDrWidthMm(Number(e.target.value))} className="w-1/2 rounded border border-slate-300 px-1 py-1 bg-white">
                    {[150, 200, 300, 400, 500].map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                  <select value={drDepthMm} onChange={(e) => setDrDepthMm(Number(e.target.value))} className="w-1/2 rounded border border-slate-300 px-1 py-1 bg-white">
                    {[200, 250, 350, 450, 600].map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </div>
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">شیب طولی (%)</span>
                <input type="number" step={0.1} min={0.2} max={5} value={drSlopePct} onChange={(e) => setDrSlopePct(Math.max(0.2, Number(e.target.value) || 0.5))} className="w-full rounded-lg border border-slate-300 px-2 py-1 bg-white" />
              </label>
              <label className="space-y-0.5">
                <span className="font-bold text-slate-700">عرض آبگیر / شکاف</span>
                <div className="flex gap-1">
                  <input type="number" min={2} max={40} value={drCatchmentW} onChange={(e) => setDrCatchmentW(Math.max(2, Number(e.target.value) || 6))} title="عرض حوضه آبریز (متر)" className="w-1/2 rounded border border-slate-300 px-1.5 py-1 bg-white" />
                  <input type="number" min={6} max={30} value={drSlotMm} onChange={(e) => setDrSlotMm(Math.max(6, Number(e.target.value) || 12))} title="عرض شکاف گریتینگ (mm)" className="w-1/2 rounded border border-slate-300 px-1.5 py-1 bg-white" />
                </div>
              </label>
              <label className="flex items-center gap-1.5 pt-4 font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={drAntiTheft} onChange={(e) => setDrAntiTheft(e.target.checked)} className="w-4 h-4 accent-cyan-700" />
                <span>پیچ قفلی ضدسرقت</span>
              </label>
            </div>

            {draftHyd.warnings.length > 0 && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 space-y-1 text-[10px] text-amber-900">
                {draftHyd.warnings.map((w, i) => (
                  <div key={i}>⚠ {w}</div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-white border border-slate-200 p-2">
                <div className="text-[9.5px] text-slate-500">ظرفیت / دبی طرح</div>
                <div className={`font-extrabold ${draftHyd.status === 'overcapacity' ? 'text-rose-700' : draftHyd.status === 'near_limit' ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {draftHyd.capacityLs} / {draftHyd.designRunoffLs} L/s
                </div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 p-2">
                <div className="text-[9.5px] text-slate-500">سرعت جریان (خودشوینده ≥۰.۶)</div>
                <div className="font-extrabold text-slate-900">{draftHyd.velocityMs} m/s</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 p-2">
                <div className="text-[9.5px] text-slate-500">برآورد کل سرمایه‌گذاری</div>
                <div className="font-extrabold text-cyan-800">{Math.round(draftBoq.capexTotalToman / 1e6).toLocaleString('fa-IR')} م.ت</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleAddChannel}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> افزودن کانال روی نقشه و متره v4
              </button>
              <button
                onClick={() => downloadTextFile(`drainage-boq-${draftChannel.edgeId}.csv`, exportDrainageBoqCsv(draftChannel, draftBoq), 'text/csv;charset=utf-8')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold"
              >
                <Download className="w-3.5 h-3.5" /> CSV متره
              </button>
              <button
                onClick={() => handlePrintChannel(draftChannel)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold"
              >
                <Printer className="w-3.5 h-3.5" /> برگ فنی چاپ/PDF
              </button>
            </div>
          </div>

          {/* Parametric SVG Cross-Section (safe data URI img — zero raw HTML sink) */}
          <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-2 flex flex-col items-center justify-center">
            <img src={svgDataUri} alt={`مقطع عرضی ${draftChannel.label}`} className="w-full h-auto rounded-lg" />
            <div className="text-[10px] text-slate-500 mt-1 text-center">
              نگهداری و لایروبی سالانه: <strong className="text-slate-800">{Math.round(draftBoq.annualDesiltMaintToman / 1e6).toLocaleString('fa-IR')} م.ت</strong> · {draftBoq.totalLengthM} متر کل
            </div>
          </div>
        </div>

        {/* Saved Channels List */}
        {savedChannels.length > 0 && (
          <div className="space-y-1.5">
            <div className="font-extrabold text-slate-800 text-[11px]">کانال‌های ثبت‌شده روی نقشه ({savedChannels.length})</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {savedChannels.map((ch) => {
                const h = evaluateDrainageHydraulics(ch, rainMmH, net.edges[ch.edgeId]?.roadClass);
                const b = estimateDrainageChannelBoq(ch, matPriceMult);
                return (
                  <div key={ch.id} className="rounded-lg bg-white border border-cyan-200 p-2 flex items-center justify-between gap-2 text-[10px]">
                    <div className="min-w-0">
                      <button onClick={() => onFocusEdge?.(ch.edgeId)} className="font-extrabold text-slate-900 hover:text-cyan-700 truncate block">
                        {ch.label}
                      </button>
                      <div className="text-slate-500">
                        EN 124 {ch.loadClass} · {ch.innerWidthMm}×{ch.innerDepthMm}mm · {b.totalLengthM}m ·{' '}
                        <span className={h.status === 'overcapacity' ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                          {h.utilizationPct}٪ ظرفیت
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => handlePrintChannel(ch)} title="چاپ برگ فنی" className="p-1.5 rounded bg-slate-100 hover:bg-slate-200">
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          onUpdateNetwork((d) => {
                            d.drainageChannels = (d.drainageChannels ?? []).filter((x) => x.id !== ch.id);
                          }, true);
                          onToast(`کانال «${ch.label}» حذف شد`);
                        }}
                        title="حذف"
                        className="p-1.5 rounded bg-rose-50 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
