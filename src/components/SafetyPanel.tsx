import React, { useMemo, useRef, useState } from 'react';
import { AlertOctagon, Bike, Download, ShieldCheck, Wrench } from 'lucide-react';
import {
  CRASH_CAUSE_META,
  type CrashCause,
  type CrashSeverity,
  type ShirazNetwork,
} from '../sim/types';
import {
  addBlackspotRecord,
  analyzeBlackspots,
  buildDemoActivePaths,
  downloadTextFile,
  exportBlackspotsCsv,
  exportBlackspotsJson,
  repairAllBrokenBollards,
} from '../sim/safety';
import {
  auditActiveMobility,
  buildPrintableSafetyReportHtml,
  importBlackspotsCsv,
} from '../sim/safetyReports';
import {
  BOQ_CATEGORY_META,
  BOQ_UNIT_RATES,
  buildPrintableBoqHtml,
  estimateNetworkBoq,
  exportBoqCatalogCsv,
  exportBoqCsv,
  getEffectiveBoqRates,
  importBoqCatalogCsv,
  resetCustomBoqRates,
  saveCustomBoqRate,
  type BoqCategory,
  type BoqItemKind,
} from '../sim/boqEstimator';
import {
  auditCityPavementAndInfra,
  exportCityPciCsv,
  type CityPciAuditRow,
  allocateMunicipalBudget,
  applyBudgetPackage,
  buildPrintableBudgetHtml,
  buildPrintableGanttHtml,
  buildProjectGanttSchedule,
  exportGanttCsv,
  exportStreetLightWorkOrderCsv,
  type BudgetAllocationResult,
} from '../sim/pavementLighting';

interface SafetyPanelProps {
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onStartBlackspotPick?: () => void;
}

const ALL_CAUSES = Object.keys(CRASH_CAUSE_META) as CrashCause[];

export const SafetyPanel: React.FC<SafetyPanelProps> = ({
  net,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onStartBlackspotPick,
}) => {
  const edgeIds = useMemo(() => Object.keys(net.edges), [net.edges]);
  const [edgeId, setEdgeId] = useState(edgeIds[0] ?? '');
  const [severity, setSeverity] = useState<CrashSeverity>('injury');
  const [selectedCauses, setSelectedCauses] = useState<CrashCause[]>(['poor_lighting']);
  const [fatalCount, setFatalCount] = useState(0);
  const [injuryCount, setInjuryCount] = useState(1);
  const [pdoCount, setPdoCount] = useState(0);
  const [note, setNote] = useState('');
  const [auditMsgs, setAuditMsgs] = useState<Array<{ pathId: string; name: string; issues: string[] }>>([]);
  const [boqCrews, setBoqCrews] = useState(2);
  const [boqMult, setBoqMult] = useState(1.0);
  const [boqCategory, setBoqCategory] = useState<'all' | BoqCategory>('all');
  const [boqVatPct, setBoqVatPct] = useState(10);
  const [boqBaseline, setBoqBaseline] = useState(false);
  const [rateTick, setRateTick] = useState(0);
  const [editRateKind, setEditRateKind] = useState<BoqItemKind>("flexible_cylinder");
  const [budgetM, setBudgetM] = useState(1500);
  const [budgetAlloc, setBudgetAlloc] = useState<BudgetAllocationResult | null>(null);
  const [shiftMode, setShiftMode] = useState<"day" | "night">("night");
  const [pciAudit, setPciAudit] = useState<CityPciAuditRow[]>([]);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const boqCsvInputRef = useRef<HTMLInputElement>(null);

  const cityBoq = useMemo(
    () =>
      estimateNetworkBoq(net, {
        crewCount: boqCrews,
        priceMultiplier: boqMult,
        vatPct: boqVatPct,
        includeBaselineMarkings: boqBaseline,
        categoryFilter: boqCategory,
      }),
    [net.edges, boqCrews, boqMult, boqVatPct, boqBaseline, boqCategory, rateTick]
  );

  const analysis = useMemo(() => analyzeBlackspots(net), [net.blackspots, net.edges]);

  const toggleCause = (c: CrashCause) => {
    setSelectedCauses((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  };

  const handleAdd = () => {
    const targetEdge = edgeId && net.edges[edgeId] ? edgeId : edgeIds[0];
    if (!targetEdge) return;
    onUpdateNetwork((d) => {
      addBlackspotRecord(d, {
        edgeId: targetEdge,
        severity,
        causes: selectedCauses.length > 0 ? selectedCauses : ['driver_inattention'],
        fatalCount: severity === 'fatal' ? Math.max(1, fatalCount) : fatalCount,
        injuryCount,
        pdoCount,
        note: note.trim() || undefined,
      });
    });
    setNote('');
    onToast?.('نقطه حادثه‌خیز با علت و پیشنهاد اصلاحی ثبت شد');
  };

  const handleRepairBollards = () => {
    let msg = '';
    onUpdateNetwork((d) => {
      const res = repairAllBrokenBollards(d);
      msg =
        res.gapsRepaired > 0
          ? `${res.gapsRepaired} شکاف جداکننده روی ${res.edgesAffected} معبر ترمیم شد (برآورد کاهش تخلف: ~${res.estimatedViolationDropPct}٪)`
          : 'جداکننده شکسته‌ای برای ترمیم یافت نشد.';
    });
    onToast?.(msg);
  };

  return (
    <details className="rounded-xl border border-red-200 bg-red-50/35 p-2.5 mt-2">
      <summary className="cursor-pointer flex items-center gap-1.5 text-[11px] font-extrabold text-red-950 select-none">
        <AlertOctagon className="w-3.5 h-3.5 text-red-700" />
        ایمنی راه، نقاط حادثه‌خیز و حمل‌ونقل پاک
      </summary>

      <div className="mt-2 space-y-2 text-[10px]">
        {/* KPI bar */}
        <div className="grid grid-cols-4 gap-1 text-center font-bold">
          <div className="rounded bg-red-900 text-white py-1">فوتی: {analysis.fatalTotal}</div>
          <div className="rounded bg-orange-600 text-white py-1">جرحی: {analysis.injuryTotal}</div>
          <div className="rounded bg-amber-400 text-slate-900 py-1">مادی: {analysis.pdoTotal}</div>
          <div className="rounded bg-slate-800 text-white py-1" title="12×فوتی + 3×جرحی + 1×مادی">EPDO: {analysis.epdoScore}</div>
        </div>

        {/* Record Blackspot Form */}
        <div className="rounded-lg bg-white border border-red-200 p-2 space-y-1.5">
          <div className="font-bold text-slate-800">ثبت نقطه حادثه‌خیز جدید</div>
          <div className="grid grid-cols-2 gap-1">
            <select
              value={edgeId && net.edges[edgeId] ? edgeId : edgeIds[0] ?? ''}
              onChange={(e) => setEdgeId(e.target.value)}
              className="rounded border px-1 py-0.5 font-bold truncate"
            >
              {edgeIds.slice(0, 60).map((id) => (
                <option key={id} value={id}>
                  {net.edges[id]?.name ?? id}
                </option>
              ))}
            </select>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as CrashSeverity)}
              className="rounded border px-1 py-0.5 font-bold"
            >
              <option value="fatal">فوتی</option>
              <option value="injury">جرحی</option>
              <option value="pdo">خسارتی / مادی</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-1" dir="ltr">
            <label><span className="block text-center text-slate-500">فوتی</span><input type="number" min={0} value={fatalCount} onChange={(e) => setFatalCount(Number(e.target.value) || 0)} className="w-full text-center rounded border py-0.5 font-bold" /></label>
            <label><span className="block text-center text-slate-500">جرحی</span><input type="number" min={0} value={injuryCount} onChange={(e) => setInjuryCount(Number(e.target.value) || 0)} className="w-full text-center rounded border py-0.5 font-bold" /></label>
            <label><span className="block text-center text-slate-500">مادی</span><input type="number" min={0} value={pdoCount} onChange={(e) => setPdoCount(Number(e.target.value) || 0)} className="w-full text-center rounded border py-0.5 font-bold" /></label>
          </div>

          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto studio-scroll">
            {ALL_CAUSES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggleCause(c)}
                className={`px-1.5 py-0.5 rounded-full border text-[8.5px] font-bold ${
                  selectedCauses.includes(c)
                    ? 'bg-red-700 text-white border-red-800'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {CRASH_CAUSE_META[c].label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="توضیحات تکمیلی (اختیاری)"
            className="w-full rounded border px-1.5 py-0.5 text-[9.5px]"
          />

          <div className="flex gap-1.5">
            <button
              onClick={handleAdd}
              className="flex-1 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold"
            >
              + ثبت نقطه حادثه‌خیز
            </button>
            {onStartBlackspotPick && (
              <button
                onClick={onStartBlackspotPick}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold whitespace-nowrap"
              >
                کلیک روی نقشه
              </button>
            )}
          </div>
        </div>

        {/* High-risk edges & proposals */}
        {analysis.highRiskEdges.length > 0 && (
          <div className="rounded-lg bg-white border border-amber-200 p-2 space-y-1 max-h-36 overflow-y-auto studio-scroll">
            <div className="font-bold text-amber-950 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-700" />
              کانون‌های پرخطر و پیشنهاد اصلاحی:
            </div>
            {analysis.highRiskEdges.map((hr) => {
              const e = net.edges[hr.edgeId];
              const na = e ? net.nodes[e.fromNodeId] : undefined;
              return (
                <div key={hr.edgeId} className="rounded bg-amber-50 border border-amber-200 p-1 text-[9px]">
                  <div className="flex justify-between font-bold text-red-900">
                    <button onClick={() => na && onFocusPoint?.(na.x, na.y)} className="hover:underline truncate">
                      {hr.name}
                    </button>
                    <span>EPDO {hr.epdo}</span>
                  </div>
                  <ul className="list-disc pr-3 text-amber-950 mt-0.5 space-y-0.5">
                    {hr.suggestions.slice(0, 2).map((sg, i) => (
                      <li key={i}>{sg}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}

        {/* Export CSV / JSON */}
        <div className="grid grid-cols-2 gap-1">
          <button
            onClick={() => downloadTextFile('shiraz_blackspots.csv', exportBlackspotsCsv(net), 'text/csv;charset=utf-8')}
            className="py-1 rounded-lg bg-white border border-red-300 text-red-900 font-bold flex items-center justify-center gap-1"
          >
            <Download className="w-3 h-3" />
            خروجی CSV
          </button>
          <button
            onClick={() => downloadTextFile('shiraz_blackspots.json', exportBlackspotsJson(net), 'application/json;charset=utf-8')}
            className="py-1 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold flex items-center justify-center gap-1"
          >
            <Download className="w-3 h-3" />
            خروجی JSON
          </button>
        </div>

        {/* Phase J: Printable BCR Report, Police CSV Import & Active Mobility Audit */}
        <input
          ref={csvInputRef}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            let added = 0;
            onUpdateNetwork((d) => { added = importBlackspotsCsv(d, text); });
            onToast?.(`${added} رکورد تصادف از CSV پلیس راهور وارد شد`);
            e.target.value = "";
          }}
        />
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={() => {
              const html = buildPrintableSafetyReportHtml(net);
              const w = window.open("", "_blank");
              if (w) { w.document.write(html); w.document.close(); setTimeout(() => w.print(), 250); }
            }}
            className="py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-[8.8px]"
          >
            گزارش چاپی + BCR
          </button>
          <button
            onClick={() => csvInputRef.current?.click()}
            className="py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-[8.8px]"
          >
            آپلود CSV راهور
          </button>
          <button
            onClick={() => {
              const res = auditActiveMobility(net);
              setAuditMsgs(res);
              onToast?.(res.length > 0 ? `${res.length} مسیر دوچرخه/پیاده نیازمند اصلاح است` : "مشکل ایمنی در مسیرهای پاک ثبت نشد");
            }}
            className="py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[8.8px]"
          >
            ممیزی دوچرخه/پیاده
          </button>
        </div>
        {auditMsgs.length > 0 && (
          <div className="rounded bg-amber-50 border border-amber-300 p-1.5 space-y-0.5 text-[8.8px] text-amber-950">
            {auditMsgs.map((am) => (
              <div key={am.pathId}><strong>{am.name}:</strong> {am.issues.join(" | ")}</div>
            ))}
          </div>
        )}

        {/* Bollard Repair ROI & Active Mobility Demo */}
        <div className="grid grid-cols-2 gap-1">
          <button
            onClick={handleRepairBollards}
            className="py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center justify-center gap-1 text-[9px]"
          >
            <Wrench className="w-3 h-3" />
            ترمیم جداکننده‌ها
          </button>
          <button
            onClick={() => {
              onUpdateNetwork((d) => {
                const cnt = buildDemoActivePaths(d);
                onToast?.(`${cnt} مسیر دوچرخه و پیاده‌روی نمونه اضافه شد`);
              });
            }}
            className="py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center justify-center gap-1 text-[9px]"
          >
            <Bike className="w-3 h-3" />
            نمونه دوچرخه/پیاده‌راه
          </button>
        </div>

        {/* Phase O: City-Wide Automated BOQ (Bill of Quantities), Labor & Duration Estimator */}
        <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2 space-y-1.5 text-[9px]">
          <div className="flex items-center justify-between font-extrabold text-teal-950">
            <span>متره و برآورد کل شهر (هزینه، نیرو و زمان)</span>
            <span className="text-emerald-800">{(cityBoq.grandTotalToman / 1e6).toFixed(1)} م.ت</span>
          </div>
          <div className="flex items-center gap-2 text-[8.6px]">
            <label className="flex items-center gap-1">
              <span>اکیپ:</span>
              <input
                type="number"
                min={1}
                max={6}
                value={boqCrews}
                onChange={(e) => setBoqCrews(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                className="w-10 rounded border border-teal-300 px-1 py-0.5 text-center bg-white"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>ضریب قیمت:</span>
              <input
                type="number"
                step={0.1}
                min={0.5}
                max={2.5}
                value={boqMult}
                onChange={(e) => setBoqMult(Math.max(0.5, Math.min(2.5, Number(e.target.value) || 1)))}
                className="w-12 rounded border border-teal-300 px-1 py-0.5 text-center bg-white"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>ارزش افزوده٪:</span>
              <input
                type="number"
                min={0}
                max={25}
                value={boqVatPct}
                onChange={(e) => setBoqVatPct(Math.max(0, Math.min(25, Number(e.target.value) || 0)))}
                className="w-10 rounded border border-teal-300 px-1 py-0.5 text-center bg-white"
              />
            </label>
            <span className="mr-auto font-bold text-slate-700">{cityBoq.estimatedCalendarDays} روز ({cityBoq.totalPersonDays} نفر-روز)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[8.3px]">
            <select
              value={boqCategory}
              onChange={(e) => setBoqCategory(e.target.value as 'all' | BoqCategory)}
              className="flex-1 min-w-[120px] rounded border border-teal-300 px-1 py-0.5 bg-white"
            >
              <option value="all">همه دسته‌ها ({Object.keys(BOQ_UNIT_RATES).length} ردیف)</option>
              {(Object.keys(BOQ_CATEGORY_META) as BoqCategory[]).map((cat) => (
                <option key={cat} value={cat}>{BOQ_CATEGORY_META[cat].label}</option>
              ))}
            </select>
            <label className="flex items-center gap-1 cursor-pointer text-teal-950 font-bold">
              <input type="checkbox" checked={boqBaseline} onChange={(e) => setBoqBaseline(e.target.checked)} />
              خط‌کشی و جدول پایه
            </label>
          </div>
          {cityBoq.items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between text-[8px] text-slate-700 bg-white/80 rounded px-1.5 py-0.5 border border-teal-100">
              <span>پرت مصالح: <b>{(cityBoq.wasteTotalToman / 1e6).toFixed(2)} م.ت</b></span>
              <span>نگهداری سالانه (LCC): <b>{(cityBoq.annualMaintenanceTotalToman / 1e6).toFixed(2)} م.ت/سال</b></span>
            </div>
          )}
          {cityBoq.items.length === 0 ? (
            <div className="text-[8.4px] text-slate-500">با افزودن تابلو، خط‌کشی، عابر پیاده، کارگاه یا جداکننده، متره خودکار محاسبه می‌شود.</div>
          ) : (
            <div className="space-y-0.5 max-h-28 overflow-y-auto studio-scroll text-[8.4px]">
              {cityBoq.items.map((it) => (
                <div key={it.kind} className="flex items-center justify-between border-b border-teal-100 pb-0.5 gap-1">
                  <span className="truncate" title={`${it.code} · ${it.spec}`}>{it.code} · {it.label} ({it.quantity} {it.unit})</span>
                  <span className="shrink-0 font-bold">{(it.subtotalToman / 1e6).toFixed(2)} م.ت</span>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            <button
              onClick={() => {
                const html = buildPrintableBoqHtml(cityBoq);
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                window.open(url, '_blank', 'noopener');
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
              }}
              className="py-1 rounded bg-teal-700 hover:bg-teal-800 text-white font-bold text-[8.6px]"
            >
              چاپ گزارش متره (HTML)
            </button>
            <button
              onClick={() => downloadTextFile('shiraz_boq_report.csv', exportBoqCsv(cityBoq), 'text/csv;charset=utf-8;')}
              className="py-1 rounded bg-white border border-teal-400 text-teal-900 font-bold text-[8.6px]"
            >
              خروجی CSV متره
            </button>
          </div>

          {/* Phase P / BR: Editable Municipal Unit Price Override + CSV Catalog Import/Export */}
          {(() => {
            const effRate = getEffectiveBoqRates()[editRateKind];
            return (
              <div className="rounded bg-white border border-teal-200 p-1.5 space-y-1 text-[8.3px]">
                <div className="flex items-center justify-between gap-1 font-bold text-slate-800">
                  <span>فهرست‌بها v2 ({effRate.code})</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        downloadTextFile('shiraz_boq_catalog_v2.csv', exportBoqCatalogCsv(), 'text/csv;charset=utf-8;');
                        onToast?.('فایل CSV کل فهرست‌بها دانلود شد');
                      }}
                      className="text-teal-700 underline"
                    >
                      خروجی
                    </button>
                    <button
                      onClick={() => boqCsvInputRef.current?.click()}
                      className="text-indigo-700 underline"
                    >
                      بارگذاری
                    </button>
                    <button
                      onClick={() => { resetCustomBoqRates(); setRateTick((t) => t + 1); onToast?.("فهرست‌بها به مقادیر پیش‌فرض بازگشت"); }}
                      className="text-rose-700 underline"
                    >
                      بازنشانی
                    </button>
                    <input
                      ref={boqCsvInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        f.text().then((txt) => {
                          const res = importBoqCatalogCsv(txt);
                          setRateTick((t) => t + 1);
                          onToast?.(`فهرست‌بها به‌روز شد (${res.updatedCount} ردیف، ${res.skippedCount} ردشده)`);
                        });
                        e.target.value = '';
                      }}
                    />
                  </div>
                </div>
                <select
                  value={editRateKind}
                  onChange={(e) => setEditRateKind(e.target.value as BoqItemKind)}
                  className="w-full rounded border border-slate-300 px-1 py-0.5 bg-white"
                >
                  {(Object.keys(BOQ_UNIT_RATES) as BoqItemKind[]).map((k) => (
                    <option key={k} value={k}>{BOQ_UNIT_RATES[k].code} · {BOQ_UNIT_RATES[k].label}</option>
                  ))}
                </select>
                <div className="text-[7.7px] text-slate-500">{effRate.spec}</div>
                <div className="grid grid-cols-3 gap-1">
                  <label className="text-[7.8px]">مصالح (ت)<input type="number" value={effRate.materialCostToman} onChange={(e) => { saveCustomBoqRate(editRateKind, { materialCostToman: Math.max(0, Number(e.target.value) || 0) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                  <label className="text-[7.8px]">دستمزد (ت)<input type="number" value={effRate.laborCostToman} onChange={(e) => { saveCustomBoqRate(editRateKind, { laborCostToman: Math.max(0, Number(e.target.value) || 0) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                  <label className="text-[7.8px]">ماشین‌آلات (ت)<input type="number" value={effRate.equipmentCostToman} onChange={(e) => { saveCustomBoqRate(editRateKind, { equipmentCostToman: Math.max(0, Number(e.target.value) || 0) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                  <label className="text-[7.8px]">پرت ٪<input type="number" value={effRate.wasteFactorPct} onChange={(e) => { saveCustomBoqRate(editRateKind, { wasteFactorPct: Math.max(0, Math.min(30, Number(e.target.value) || 0)) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                  <label className="text-[7.8px]">عمر (ماه)<input type="number" value={effRate.usefulLifeMonths} onChange={(e) => { saveCustomBoqRate(editRateKind, { usefulLifeMonths: Math.max(1, Number(e.target.value) || 1) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                  <label className="text-[7.8px]">راندمان/روز<input type="number" value={effRate.dailyOutputPerCrew} onChange={(e) => { saveCustomBoqRate(editRateKind, { dailyOutputPerCrew: Math.max(1, Number(e.target.value) || 1) }); setRateTick((t) => t + 1); }} className="w-full border rounded px-1" /></label>
                </div>
              </div>
            );
          })()}

          {/* Phase P: Budget Allocator / BCR Knapsack */}
          <div className="rounded bg-indigo-50 border border-indigo-200 p-1.5 space-y-1 text-[8.4px]">
            <div className="font-extrabold text-indigo-950">تخصیص بهینه بودجه با BCR</div>
            <div className="flex items-center gap-1">
              <span>سقف بودجه (م.ت):</span>
              <input type="number" min={50} step={100} value={budgetM} onChange={(e) => setBudgetM(Math.max(50, Number(e.target.value) || 50))} className="w-16 rounded border border-indigo-300 px-1 py-0.5 bg-white text-center" />
              <button
                onClick={() => {
                  const res = allocateMunicipalBudget(net, budgetM * 1e6, boqCrews);
                  setBudgetAlloc(res);
                  onToast?.(`${res.selected.length} پروژه با امتیاز BCR بهینه انتخاب شد`);
                }}
                className="px-2 py-0.5 rounded bg-indigo-700 text-white font-bold mr-auto"
              >
                بهینه‌سازی بودجه
              </button>
            </div>
            {budgetAlloc && (
              <div className="space-y-1">
                <div className="font-bold text-indigo-900">
                  انتخاب‌شده: {budgetAlloc.selected.length} مورد | خرج: {(budgetAlloc.spentToman / 1e6).toFixed(1)} م.ت | باقیمانده: {(budgetAlloc.remainingToman / 1e6).toFixed(1)} م.ت
                </div>
                {budgetAlloc.selected.slice(0, 5).map((s) => (
                  <div key={s.id} className="flex justify-between text-[8px] border-b border-indigo-100">
                    <span className="truncate">{s.label}</span>
                    <span>{(s.costToman / 1e6).toFixed(1)} م.ت · BCR:{s.bcrPer100M}</span>
                  </div>
                ))}
                {budgetAlloc.selected.length > 0 && (
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      onClick={() => {
                        onUpdateNetwork((d) => { applyBudgetPackage(d, budgetAlloc); });
                        setBudgetAlloc(null);
                        onToast?.("بسته بهینه بودجه روی شبکه اعمال شد");
                      }}
                      className="py-0.5 rounded bg-emerald-700 text-white font-bold"
                    >
                      اعمال بسته بهینه
                    </button>
                    <button
                      onClick={() => {
                        const html = buildPrintableBudgetHtml(budgetAlloc);
                        const w = window.open("", "_blank");
                        if (w) { w.document.write(html); w.document.close(); }
                      }}
                      className="py-0.5 rounded bg-white border border-indigo-400 text-indigo-900 font-bold"
                    >
                      چاپ گزارش بودجه
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Phase P: Phased Day/Night Gantt Schedule */}
          {cityBoq.items.length > 0 && (() => {
            const gantt = buildProjectGanttSchedule(cityBoq, shiftMode);
            const maxD = Math.max(1, gantt.totalCalendarDays);
            return (
              <div className="rounded bg-white border border-slate-200 p-1.5 space-y-1 text-[8.2px]">
                <div className="flex items-center justify-between font-bold">
                  <span>گانت اجرایی ({gantt.totalWeeks} هفته · {gantt.totalCalendarDays} روز)</span>
                  <div className="flex gap-0.5">
                    <button onClick={() => setShiftMode("night")} className={`px-1.5 py-0.5 rounded ${shiftMode === "night" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>شب</button>
                    <button onClick={() => setShiftMode("day")} className={`px-1.5 py-0.5 rounded ${shiftMode === "day" ? "bg-amber-500 text-slate-950" : "bg-slate-100"}`}>روز</button>
                  </div>
                </div>
                <div className="space-y-0.5">
                  {gantt.tasks.slice(0, 6).map((t) => (
                    <div key={t.id} className="space-y-0.5">
                      <div className="flex justify-between text-[7.8px]"><span className="truncate">{t.label} (اکیپ {t.crewSlot})</span><span>{t.startDay}–{t.endDay}d</span></div>
                      <div className="w-full h-2 rounded bg-slate-100 relative overflow-hidden">
                        <div className={`h-full rounded ${shiftMode === "night" ? "bg-indigo-600" : "bg-amber-500"}`} style={{ position: "absolute", left: `${(t.startDay / maxD) * 100}%`, width: `${Math.max(4, (t.durationDays / maxD) * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="text-[7.8px] text-slate-500">{gantt.trafficDisruptionNote}</div>
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <button
                    onClick={() => {
                      const html = buildPrintableGanttHtml(gantt);
                      const w = window.open("", "_blank");
                      if (w) { w.document.write(html); w.document.close(); }
                    }}
                    className="py-0.5 rounded bg-indigo-700 text-white font-bold text-[8px]"
                  >
                    چاپ گانت (HTML)
                  </button>
                  <button
                    onClick={() => downloadTextFile("shiraz_project_gantt.csv", exportGanttCsv(gantt), "text/csv;charset=utf-8;")}
                    className="py-0.5 rounded bg-white border border-slate-300 text-slate-800 font-bold text-[8px]"
                  >
                    CSV گانت
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Phase R: City-Wide PCI & Infra Audit Scanner */}
          <div className="rounded bg-slate-50 border border-slate-200 p-1.5 space-y-1 text-[8.2px]">
            <div className="flex items-center justify-between gap-1">
              <span className="font-extrabold text-slate-900">اسکن سراسری PCI و نواقص کل شهر</span>
              <div className="flex gap-1">
                <button
                  onClick={() => {
                    const rows = auditCityPavementAndInfra(net);
                    setPciAudit(rows);
                    onToast?.(rows.length > 0 ? `${rows.length} معبر نیازمند رسیدگی شناسایی شد` : "معبر آسیب‌دیده یا خاموشی ثبت نشده است");
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-bold"
                >
                  اسکن
                </button>
                {pciAudit.length > 0 && (
                  <button
                    onClick={() => downloadTextFile("shiraz_city_pci_audit.csv", exportCityPciCsv(pciAudit), "text/csv;charset=utf-8;")}
                    className="px-1.5 py-0.5 rounded bg-white border border-slate-400 font-bold"
                  >
                    CSV
                  </button>
                )}
              </div>
            </div>
            {pciAudit.length > 0 && (
              <div className="space-y-0.5 max-h-24 overflow-y-auto studio-scroll">
                {pciAudit.slice(0, 6).map((row) => (
                  <div key={row.edgeId} className="flex items-center justify-between gap-1 border-b border-slate-200 pb-0.5">
                    <span className="truncate"><b>{row.edgeName}</b> · PCI:{row.pci} ({row.grade})</span>
                    <button onClick={() => onFocusPoint?.(row.x, row.y)} className="px-1 rounded bg-white border border-slate-300 font-bold">پرش</button>
                  </div>
                ))}
              </div>
            )}
            {(net.maintenanceLog?.length ?? 0) > 0 && (
              <div className="pt-1 border-t border-slate-200 text-[7.8px] text-slate-600">
                آخرین لاگ بازرسی: <b>{net.maintenanceLog![0].title}</b> {net.maintenanceLog![0].photoRef ? `(${net.maintenanceLog![0].photoRef})` : ""}
              </div>
            )}
          </div>

          {/* Phase P: Point-level failed street light contractor CSV */}
          {Object.keys(net.streetLights ?? {}).length > 0 && (
            <button
              onClick={() => downloadTextFile("shiraz_failed_lights_workorder.csv", exportStreetLightWorkOrderCsv(net, true), "text/csv;charset=utf-8;")}
              className="w-full py-1 rounded bg-amber-100 border border-amber-400 text-amber-950 font-bold text-[8.4px]"
            >
              خروجی CSV پیمانکار پایه‌های خاموش ({Object.values(net.streetLights ?? {}).filter((f) => f.status !== "ok").length})
            </button>
          )}
        </div>
      </div>
    </details>
  );
};
