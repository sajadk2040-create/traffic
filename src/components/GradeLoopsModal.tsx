import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  FileText,
  Layers,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  GRADE_LOOP_PRESETS,
  STRUCTURE_KIND_META,
  buildGradeLoopBoq,
  buildGradeLoopPrintableHtml,
  computeGradeLoopPreviewGeometry,
  convertEdgeStructureKind,
  createGradeLoop,
  removeGradeLoopCleanly,
  suggestGradeLoopImprovements,
  toggleGradeLoopSoft,
  updateGradeLoopParams,
  type GradeLoopPreviewGeometry,
} from '../sim/gradeLoops';
import type {
  ElevationLevel,
  GradeLoopPresetKind,
  ShirazNetwork,
  StructureKind,
} from '../sim/types';
import { downloadTextFile } from '../utils/format';

export interface GradeLoopsModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  selectedEdgeId: string | null;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint: (x: number, y: number) => void;
  onPreviewChange?: (preview: GradeLoopPreviewGeometry | null) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const GradeLoopsModal: React.FC<GradeLoopsModalProps> = ({
  open,
  onClose,
  net,
  selectedEdgeId,
  onUpdateNetwork,
  onFocusPoint,
  onPreviewChange,
  onToast,
}) => {
  const [tab, setTab] = useState<'build' | 'list'>('build');
  const [dockedPreview, setDockedPreview] = useState(false);
  const [preset, setPreset] = useState<GradeLoopPresetKind>('underpass_bypass');
  const [side, setSide] = useState<1 | -1>(1);
  const [name, setName] = useState('');
  const [radiusM, setRadiusM] = useState(GRADE_LOOP_PRESETS.underpass_bypass.defaultRadiusM);
  const [widthM, setWidthM] = useState(GRADE_LOOP_PRESETS.underpass_bypass.defaultWidthM);
  const [gradePct, setGradePct] = useState(GRADE_LOOP_PRESETS.underpass_bypass.defaultGradePct);
  const [clearanceM, setClearanceM] = useState(GRADE_LOOP_PRESETS.underpass_bypass.defaultClearanceM);
  const [portalLengthM, setPortalLengthM] = useState(GRADE_LOOP_PRESETS.underpass_bypass.defaultPortalLengthM);
  const [fromElev, setFromElev] = useState<ElevationLevel>(GRADE_LOOP_PRESETS.underpass_bypass.defaultFromElev);
  const [toElev, setToElev] = useState<ElevationLevel>(GRADE_LOOP_PRESETS.underpass_bypass.defaultToElev);
  const [expandedLoopId, setExpandedLoopId] = useState<string | null>(null);

  const activeEdgeId = selectedEdgeId ?? Object.keys(net.edges)[0] ?? null;
  const activeEdge = activeEdgeId ? net.edges[activeEdgeId] : undefined;

  const suggestions = useMemo(
    () => (activeEdgeId ? suggestGradeLoopImprovements(net, activeEdgeId) : []),
    [net, activeEdgeId],
  );
  const loops = useMemo(() => Object.values(net.gradeLoops ?? {}), [net.gradeLoops]);

  const previewLengthM = useMemo(
    () => Math.round((preset === 'underpass_bypass' ? 110 : Math.max(48, radiusM * 3.1)) * 10) / 10,
    [preset, radiusM],
  );
  const previewBoq = useMemo(
    () => buildGradeLoopBoq(preset, previewLengthM, widthM, gradePct, portalLengthM, fromElev, toElev),
    [preset, previewLengthM, widthM, gradePct, portalLengthM, fromElev, toElev],
  );

  useEffect(() => {
    if (!onPreviewChange) return;
    if (!open || tab !== 'build' || !activeEdgeId) {
      onPreviewChange(null);
      return;
    }
    onPreviewChange(
      computeGradeLoopPreviewGeometry(net, activeEdgeId, preset, {
        side, radiusM, widthM, gradePct, clearanceM, portalLengthM, fromElev, toElev,
      }),
    );
    return () => { onPreviewChange(null); };
  }, [open, tab, net, activeEdgeId, preset, side, radiusM, widthM, gradePct, clearanceM, portalLengthM, fromElev, toElev, onPreviewChange]);

  if (!open) return null;

  const selectPreset = (p: GradeLoopPresetKind) => {
    const m = GRADE_LOOP_PRESETS[p];
    setPreset(p);
    setRadiusM(m.defaultRadiusM);
    setWidthM(m.defaultWidthM);
    setGradePct(m.defaultGradePct);
    setClearanceM(m.defaultClearanceM);
    setPortalLengthM(m.defaultPortalLengthM);
    setFromElev(m.defaultFromElev);
    setToElev(m.defaultToElev);
  };

  return (
    <div dir="rtl" className={`fixed inset-0 z-50 flex pointer-events-none ${dockedPreview ? 'items-start justify-end p-2 sm:p-3 bg-transparent' : 'items-end sm:items-center justify-center p-0 sm:p-3 bg-slate-950/45 backdrop-blur-[1px]'}`}>
      <div className={`pointer-events-auto bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden transition-all safe-bottom ${dockedPreview ? 'w-full max-w-md max-h-[78dvh] rounded-2xl' : 'w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-2xl sm:rounded-2xl'}`}>
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-5 h-5 text-violet-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                مدیریت لوپ، رمپ و سازه‌های زیرگذر / روگذر / تونل / پل + پلان اجرایی
              </div>
              <div className="text-[10px] text-slate-300 truncate">
                افزودن/حذف غیرمخرب لوپ‌ها، تبدیل نوع سازه، کنترل ارتفاع آزاد، متره و برآورد (BoQ) و خروجی پلان اجرایی
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setDockedPreview((v) => !v)}
              className="px-2 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 text-[10px] font-bold"
              title="جمع‌کردن پنل در گوشه برای دیدن پیش‌نمایش شبحی روی نقشه"
            >
              {dockedPreview ? 'نمای کامل' : 'دیدن پیش‌نمایش'}
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-3 flex items-center gap-2 border-b border-slate-200 bg-slate-50 text-xs">
          <button
            onClick={() => setTab('build')}
            className={`px-3 py-2 font-bold border-b-2 transition ${
              tab === 'build' ? 'border-violet-600 text-violet-900' : 'border-transparent text-slate-500'
            }`}
          >
            ساخت لوپ / تبدیل سازه
          </button>
          <button
            onClick={() => setTab('list')}
            className={`px-3 py-2 font-bold border-b-2 transition ${
              tab === 'list' ? 'border-violet-600 text-violet-900' : 'border-transparent text-slate-500'
            }`}
          >
            موارد ایجاد شده و پلان اجرایی ({loops.length})
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3 text-xs">
          {tab === 'build' && (
            <>
              {/* Target Edge + Structure Conversion */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-800">
                    معبر مبنا:{' '}
                    <span className="text-violet-800">
                      {activeEdge ? `${activeEdge.name || activeEdge.id} (تراز ${activeEdge.elevation})` : 'معبری انتخاب نشده'}
                    </span>
                  </div>
                  {activeEdge && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[10px] font-bold">
                      {STRUCTURE_KIND_META[activeEdge.structureKind ?? 'at_grade'].label}
                      {activeEdge.clearanceM ? ` · ارتفاع آزاد ${activeEdge.clearanceM}m` : ''}
                    </span>
                  )}
                </div>

                {activeEdgeId && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-slate-500 ml-1">تبدیل سریع سازه:</span>
                    {(Object.keys(STRUCTURE_KIND_META) as StructureKind[]).map((sk) => (
                      <button
                        key={sk}
                        onClick={() => {
                          let msg = '';
                          onUpdateNetwork((d) => {
                            msg = convertEdgeStructureKind(d, activeEdgeId, sk).message;
                          }, true);
                          onToast(msg);
                        }}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                          activeEdge?.structureKind === sk
                            ? 'bg-violet-700 text-white border-violet-800'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-violet-50'
                        }`}
                      >
                        {STRUCTURE_KIND_META[sk].label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Engineering Recommendations */}
              {suggestions.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-1">
                  <div className="text-[11px] font-extrabold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> پیشنهادات فنی و ایمنی برای معبر انتخاب‌شده:
                  </div>
                  <ul className="list-disc pr-4 text-[10.5px] text-amber-950 space-y-0.5">
                    {suggestions.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Presets Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(Object.keys(GRADE_LOOP_PRESETS) as GradeLoopPresetKind[]).map((pk) => {
                  const m = GRADE_LOOP_PRESETS[pk];
                  const active = preset === pk;
                  return (
                    <button
                      key={pk}
                      onClick={() => selectPreset(pk)}
                      className={`text-right p-2.5 rounded-xl border transition ${
                        active
                          ? 'bg-violet-50 border-violet-600 ring-1 ring-violet-400'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-extrabold text-[11px] text-slate-900">{m.shortLabel}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          تراز {m.defaultFromElev}→{m.defaultToElev}
                        </span>
                      </div>
                      <p className="text-[9.5px] text-slate-600 mt-1 leading-relaxed">{m.description}</p>
                    </button>
                  );
                })}
              </div>

              {/* Exact Dimensional Controls */}
              <div className="rounded-xl border border-slate-200 p-3 bg-white space-y-2.5">
                <div className="font-extrabold text-slate-800 text-[11px]">جزئیات هندسی و اندازه‌های دقیق اجرا</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                  <label className="col-span-2 space-y-1">
                    <span className="text-slate-600 font-bold">نام لوپ / رمپ (اختیاری)</span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={GRADE_LOOP_PRESETS[preset].label}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">سمت اجرا</span>
                    <select
                      value={side}
                      onChange={(e) => setSide(Number(e.target.value) as 1 | -1)}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                    >
                      <option value={1}>راست محور (+1)</option>
                      <option value={-1}>چپ محور (-1)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">تراز شروع → پایان</span>
                    <div className="flex gap-1">
                      <select
                        value={fromElev}
                        onChange={(e) => setFromElev(Number(e.target.value) as ElevationLevel)}
                        className="w-1/2 rounded-lg border border-slate-300 px-1 py-1.5 bg-white"
                      >
                        <option value={-1}>-1</option>
                        <option value={0}>0</option>
                        <option value={1}>+1</option>
                        <option value={2}>+2</option>
                      </select>
                      <select
                        value={toElev}
                        onChange={(e) => setToElev(Number(e.target.value) as ElevationLevel)}
                        className="w-1/2 rounded-lg border border-slate-300 px-1 py-1.5 bg-white"
                      >
                        <option value={-1}>-1</option>
                        <option value={0}>0</option>
                        <option value={1}>+1</option>
                        <option value={2}>+2</option>
                      </select>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">شعاع قوس R (متر): {radiusM}</span>
                    <input type="range" min={8} max={90} step={0.5} value={radiusM} onChange={(e) => setRadiusM(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">عرض مفید (متر): {widthM}</span>
                    <input type="range" min={3.5} max={12} step={0.25} value={widthM} onChange={(e) => setWidthM(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">شیب طولی (%): {gradePct}</span>
                    <input type="range" min={0} max={12} step={0.5} value={gradePct} onChange={(e) => setGradePct(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-bold">ارتفاع آزاد (متر): {clearanceM}</span>
                    <input type="range" min={3.2} max={7.5} step={0.1} value={clearanceM} onChange={(e) => setClearanceM(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="col-span-2 space-y-1">
                    <span className="text-slate-600 font-bold">طول دهانه / دیوار حائل (متر): {portalLengthM}</span>
                    <input type="range" min={10} max={120} step={1} value={portalLengthM} onChange={(e) => setPortalLengthM(Number(e.target.value))} className="w-full" />
                  </label>
                  <div className="col-span-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[9.5px] text-slate-500">برآورد اولیه (BoQ) پیش از ثبت</div>
                      <div className="text-xs font-extrabold text-emerald-800 tabular-nums">
                        {previewBoq.total.toLocaleString('fa-IR')} میلیون تومان ({previewBoq.items.length} ردیف)
                      </div>
                    </div>
                    <button
                      disabled={!activeEdgeId}
                      onClick={() => {
                        if (!activeEdgeId) return;
                        let outMsg = '';
                        let createdId: string | undefined;
                        onUpdateNetwork((d) => {
                          const r = createGradeLoop(d, activeEdgeId, preset, {
                            name,
                            side,
                            radiusM,
                            widthM,
                            gradePct,
                            clearanceM,
                            portalLengthM,
                            fromElev,
                            toElev,
                          });
                          outMsg = r.message;
                          createdId = r.record?.id;
                        }, true);
                        setName('');
                        if (createdId) {
                          setExpandedLoopId(createdId);
                          setTab('list');
                        }
                        onToast(outMsg);
                      }}
                      className="flex items-center gap-1 px-3 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white font-bold disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" /> ایجاد و نمایش پلان
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'list' && (
            <div className="space-y-2.5">
              {loops.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs">
                  هنوز هیچ لوپ یا رمپ غیرهم‌سطحی ثبت نشده است. از تب «ساخت لوپ / تبدیل سازه» یک مورد اضافه کنید.
                </div>
              ) : (
                loops.map((rec) => {
                  const isOpen = expandedLoopId === rec.id;
                  const meta = GRADE_LOOP_PRESETS[rec.preset];
                  return (
                    <div key={rec.id} className={`rounded-xl border p-3 space-y-2 ${rec.enabled ? 'border-slate-200 bg-white' : 'border-dashed border-slate-300 bg-slate-50 opacity-85'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: meta.color }} />
                            <span>{rec.name}</span>
                            {!rec.enabled && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px]">غیرفعال (A/B)</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                            طول {rec.lengthM}m · عرض {rec.widthM}m · شعاع R={rec.radiusM}m · شیب {rec.gradePct}% · ارتفاع آزاد {rec.clearanceM}m · تراز {rec.fromElev}→{rec.toElev} · برآورد{' '}
                            <strong className="text-emerald-800">{rec.boqTotalMillionToman.toLocaleString('fa-IR')} م.ت</strong>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            onClick={() => {
                              const firstNode = net.nodes[rec.nodeIds[1] ?? rec.nodeIds[0]];
                              if (firstNode) {
                                onFocusPoint(firstNode.x, firstNode.y);
                                onClose();
                              }
                            }}
                            title="تمرکز دوربین روی لوپ"
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              let nowOn = true;
                              onUpdateNetwork((d) => { nowOn = toggleGradeLoopSoft(d, rec.id); }, true);
                              onToast(nowOn ? 'لوپ دوباره فعال شد' : 'لوپ موقتاً غیرفعال شد (برای مقایسه A/B)');
                            }}
                            title="خاموش/روشن نرم برای مقایسه A/B"
                            className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-bold flex items-center gap-1"
                          >
                            {rec.enabled ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            {rec.enabled ? 'مخفی A/B' : 'فعال'}
                          </button>
                          <button
                            onClick={() => setExpandedLoopId(isOpen ? null : rec.id)}
                            className="px-2 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 text-violet-900 text-[10px] font-bold flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3" /> {isOpen ? 'بستن پلان' : 'پلان و متره'}
                          </button>
                          <button
                            onClick={() => {
                              downloadTextFile(
                                `exec-plan-${rec.id}.html`,
                                buildGradeLoopPrintableHtml(rec),
                                'text/html;charset=utf-8',
                              );
                              onToast('فایل HTML قابل چاپ پلان اجرایی دانلود شد');
                            }}
                            title="دانلود پلان اجرایی HTML"
                            className="p-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              let blocked: string[] | undefined;
                              let msg = '';
                              onUpdateNetwork((d) => {
                                const res = removeGradeLoopCleanly(d, rec.id);
                                blocked = res.blockedByTransit;
                                msg = res.message;
                              }, true);
                              if (blocked?.length) {
                                onToast(`${msg} — برای حذف اجباری از جزئیات استفاده کنید`, 'warn');
                                setExpandedLoopId(rec.id);
                              } else {
                                onToast(msg);
                              }
                            }}
                            title="حذف تمیز لوپ"
                            className="p-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="pt-2 border-t border-slate-200 space-y-3 text-[10.5px]">
                          {/* Live dimension edits */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-2 rounded-lg">
                            <label className="space-y-0.5">
                              <span className="text-slate-600 font-bold">شعاع R: {rec.radiusM}m</span>
                              <input
                                type="range" min={8} max={90} step={0.5} value={rec.radiusM}
                                onChange={(e) => onUpdateNetwork((d) => { updateGradeLoopParams(d, rec.id, { radiusM: Number(e.target.value) }); }, false)}
                                className="w-full"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <span className="text-slate-600 font-bold">عرض مفید: {rec.widthM}m</span>
                              <input
                                type="range" min={3.5} max={12} step={0.25} value={rec.widthM}
                                onChange={(e) => onUpdateNetwork((d) => { updateGradeLoopParams(d, rec.id, { widthM: Number(e.target.value) }); }, false)}
                                className="w-full"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <span className="text-slate-600 font-bold">شیب طولی: {rec.gradePct}%</span>
                              <input
                                type="range" min={0} max={12} step={0.5} value={rec.gradePct}
                                onChange={(e) => onUpdateNetwork((d) => { updateGradeLoopParams(d, rec.id, { gradePct: Number(e.target.value) }); }, false)}
                                className="w-full"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <span className="text-slate-600 font-bold">ارتفاع آزاد: {rec.clearanceM}m</span>
                              <input
                                type="range" min={3.2} max={7.5} step={0.1} value={rec.clearanceM}
                                onChange={(e) => onUpdateNetwork((d) => { updateGradeLoopParams(d, rec.id, { clearanceM: Number(e.target.value) }); }, false)}
                                className="w-full"
                              />
                            </label>
                          </div>

                          {/* BoQ table */}
                          <div className="overflow-x-auto">
                            <div className="font-extrabold text-slate-800 mb-1">جدول متره و برآورد هزینه (BoQ)</div>
                            <table className="w-full border-collapse text-[10px]">
                              <thead>
                                <tr className="bg-slate-100 text-slate-700">
                                  <th className="border border-slate-200 px-2 py-1 text-right">کد</th>
                                  <th className="border border-slate-200 px-2 py-1 text-right">شرح آیتم</th>
                                  <th className="border border-slate-200 px-2 py-1">مقدار</th>
                                  <th className="border border-slate-200 px-2 py-1">واحد</th>
                                  <th className="border border-slate-200 px-2 py-1">جمع (م.تومان)</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rec.boqItems.map((it) => (
                                  <tr key={it.code}>
                                    <td className="border border-slate-200 px-2 py-1 font-mono">{it.code}</td>
                                    <td className="border border-slate-200 px-2 py-1">{it.label}</td>
                                    <td className="border border-slate-200 px-2 py-1 text-center tabular-nums">{it.qty.toLocaleString('fa-IR')}</td>
                                    <td className="border border-slate-200 px-2 py-1 text-center">{it.unit}</td>
                                    <td className="border border-slate-200 px-2 py-1 text-center font-bold tabular-nums">{it.totalMillionToman.toLocaleString('fa-IR')}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          {/* Execution Plan Steps */}
                          <div>
                            <div className="font-extrabold text-slate-800 mb-1">مراحل پلان اجرایی و کنترل کیفیت (QA):</div>
                            <ol className="list-decimal pr-4 space-y-0.5 text-slate-700">
                              {rec.execPlanSteps.map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ol>
                          </div>

                          {/* Engineering Recommendations & Force Remove */}
                          {rec.recommendations.length > 0 && (
                            <div className="rounded-lg bg-amber-50 border border-amber-200 p-2">
                              <div className="font-extrabold text-amber-900 mb-0.5">پیشنهادات فنی:</div>
                              <ul className="list-disc pr-4 text-amber-950 space-y-0.5">
                                {rec.recommendations.map((r, i) => (
                                  <li key={i}>{r}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {rec.transitRouteWarnings.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 border border-rose-200 p-2 text-rose-900">
                              <span>هشدار عبور خطوط عمومی: {rec.transitRouteWarnings.join('، ')}</span>
                              <button
                                onClick={() => {
                                  let msg = '';
                                  onUpdateNetwork((d) => {
                                    msg = removeGradeLoopCleanly(d, rec.id, { force: true }).message;
                                  }, true);
                                  onToast(msg);
                                }}
                                className="px-2 py-1 rounded bg-rose-700 text-white font-bold text-[10px]"
                              >
                                حذف اجباری با قبول هشدار
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
