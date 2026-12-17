import React, { useMemo, useState } from 'react';
import { Calendar, Download, Printer } from 'lucide-react';
import {
  buildCivilReportPrintHtml,
  buildClosuresFromWbs,
  buildSCurveSvg,
  buildUrbanRoadRehabProject,
  computeCpmSchedule,
  computeEarnedValueAndSCurve,
  exportWbsCsv,
  WBS_PHASE_META,
  type CivilProjectPlan,
} from '../sim/civilProject';
import { formatJalaliDisplay } from '../sim/scheduledEvents';
import type { ShirazNetwork } from '../sim/types';
import { downloadTextFile } from '../utils/format';

export interface CivilProjectTabProps {
  net: ShirazNetwork;
  onNotify: (msg: string, tone?: 'ok' | 'warn') => void;
  onPushClosures?: (events: ReturnType<typeof buildClosuresFromWbs>) => void;
}

export const CivilProjectTab: React.FC<CivilProjectTabProps> = ({ net, onNotify, onPushClosures }) => {
  const edgeIds = useMemo(() => Object.keys(net.edges), [net.edges]);
  const [project, setProject] = useState<CivilProjectPlan>(() => buildUrbanRoadRehabProject(edgeIds));
  const [dataDay, setDataDay] = useState<number>(10);

  const schedule = useMemo(() => computeCpmSchedule(project), [project]);
  const evm = useMemo(() => computeEarnedValueAndSCurve(project, schedule, dataDay), [project, schedule, dataDay]);
  const sCurveUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildSCurveSvg(evm, schedule.totalDurationDays))}`,
    [evm, schedule.totalDurationDays],
  );

  const updateTask = (taskId: string, patch: Partial<CivilProjectPlan['tasks'][number]>) => {
    setProject((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
    }));
  };

  const healthLabel =
    evm.health === 'on_track'
      ? { txt: 'مطابق برنامه', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
      : evm.health === 'schedule_delay'
      ? { txt: 'عقب‌افتادگی زمانی', cls: 'bg-amber-100 text-amber-900 border-amber-300' }
      : evm.health === 'cost_overrun'
      ? { txt: 'انحراف هزینه‌ای', cls: 'bg-orange-100 text-orange-900 border-orange-300' }
      : { txt: 'بحرانی (زمان + هزینه)', cls: 'bg-rose-100 text-rose-900 border-rose-300' };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 p-4 space-y-4 text-xs">
      {/* Top Controls & PMI KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 p-3">
        <div>
          <div className="font-extrabold text-slate-900 text-sm">{project.title}</div>
          <div className="text-[10.5px] text-slate-500">
            مدت کل (CPM): <b>{schedule.totalDurationDays} روز</b> ({formatJalaliDisplay(project.startJalali)} تا {formatJalaliDisplay(schedule.endJalali)}) · اوج نیرو: <b>{schedule.peakResources.workers} نفر</b> (روز {schedule.peakResources.day}) · کمپرسی: <b>{schedule.peakResources.dumpTrucks}</b> · بیل مکانیکی: <b>{schedule.peakResources.excavators}</b> · غلتک: <b>{schedule.peakResources.rollers}</b>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-2 py-1 rounded-lg border font-bold text-[10.5px] ${healthLabel.cls}`}>{healthLabel.txt}</span>
          {onPushClosures && (
            <button
              onClick={() => {
                const evs = buildClosuresFromWbs(schedule, project.title);
                onPushClosures(evs);
                onNotify(`${evs.length} انسداد کارگاهی WBS به تقویم نقشه اضافه شد`);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px]"
            >
              <Calendar className="w-3.5 h-3.5" /> ثبت در تقویم انسداد نقشه
            </button>
          )}
          <button
            onClick={() => {
              downloadTextFile(`wbs-${project.id}.csv`, exportWbsCsv(project, schedule), 'text/csv;charset=utf-8');
              onNotify('فایل CSV برنامه WBS و گانت دانلود شد');
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-[11px]"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            onClick={() => {
              const html = buildCivilReportPrintHtml(project, schedule, evm);
              const win = window.open('', '_blank', 'noopener,noreferrer');
              if (win) {
                win.document.open();
                win.document.write(html);
                win.document.close();
              } else {
                downloadTextFile(`civil-${project.id}.html`, html, 'text/html;charset=utf-8');
              }
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px]"
          >
            <Printer className="w-3.5 h-3.5" /> گزارش چاپ/PDF
          </button>
        </div>
      </div>

      {/* KPI Row + S-Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-white border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-500">SPI (شاخص زمان)</div>
              <div className={`text-base font-extrabold tabular-nums ${evm.spi >= 0.95 ? 'text-emerald-700' : 'text-amber-700'}`}>{evm.spi}</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-500">CPI (شاخص هزینه)</div>
              <div className={`text-base font-extrabold tabular-nums ${evm.cpi >= 0.95 ? 'text-emerald-700' : 'text-rose-700'}`}>{evm.cpi}</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-500">پیشرفت واقعی / برنامه</div>
              <div className="text-sm font-extrabold text-slate-900 tabular-nums">{evm.actualPct}% / {evm.plannedPct}%</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-500">برآورد پایان (EAC)</div>
              <div className="text-sm font-extrabold text-indigo-800 tabular-nums">{Math.round(evm.eacToman / 1e6).toLocaleString('fa-IR')} م.ت</div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-center gap-3">
            <span className="font-bold text-slate-700 whitespace-nowrap">روز ارزیابی پروژه: روز {dataDay} از {schedule.totalDurationDays}</span>
            <input
              type="range"
              min={0}
              max={schedule.totalDurationDays}
              value={Math.min(dataDay, schedule.totalDurationDays)}
              onChange={(e) => setDataDay(Number(e.target.value))}
              className="flex-1 studio-range"
            />
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center">
          <img src={sCurveUri} alt="منحنی S پیشرفت پروژه" className="w-full h-auto rounded-lg" />
        </div>
      </div>

      {/* Jalali Gantt + CPM Critical Path Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-[10.5px] border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
              <th className="p-2 text-right">کد / فعالیت WBS</th>
              <th className="p-2">مدت (روز)</th>
              <th className="p-2">بازه شمسی</th>
              <th className="p-2">پیشرفت (%)</th>
              <th className="p-2">شناوری / CPM</th>
              <th className="p-2 min-w-[200px]">نمودار گانت جلالی</th>
            </tr>
          </thead>
          <tbody>
            {schedule.tasks.map((t) => {
              const leftPct = (t.esDay / Math.max(1, schedule.totalDurationDays)) * 100;
              const widthPct = Math.max(3, ((t.efDay - t.esDay) / Math.max(1, schedule.totalDurationDays)) * 100);
              const meta = WBS_PHASE_META[t.phase];
              return (
                <tr key={t.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="p-2">
                    <div className="font-extrabold text-slate-900">{t.code} — {t.title}</div>
                    <div className="text-[9.5px] text-slate-500">
                      {meta.label} · {t.resources.crews} اکیپ ({t.resources.shiftsPerDay} شیفت) · بودجه: {Math.round(t.plannedCostToman / 1e6)} م.ت
                    </div>
                  </td>
                  <td className="p-2 text-center">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={t.durationDays}
                      onChange={(e) => updateTask(t.id, { durationDays: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-12 text-center rounded border border-slate-300 py-0.5 font-bold"
                    />
                  </td>
                  <td className="p-2 text-center whitespace-nowrap tabular-nums">
                    {formatJalaliDisplay(t.startJalali)} ← {formatJalaliDisplay(t.endJalali)}
                  </td>
                  <td className="p-2 text-center">
                    <div className="flex items-center gap-1 justify-center">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={t.actualProgressPct}
                        onChange={(e) => updateTask(t.id, { actualProgressPct: Number(e.target.value) })}
                        className="w-16 studio-range"
                      />
                      <span className="w-8 font-bold tabular-nums">{t.actualProgressPct}%</span>
                    </div>
                  </td>
                  <td className="p-2 text-center">
                    {t.isCritical ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-extrabold text-[9.5px]">بحرانی</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[9.5px]">{t.totalFloatDays} روز</span>
                    )}
                  </td>
                  <td className="p-2">
                    <div className="relative h-5 rounded bg-slate-100 overflow-hidden">
                      <div
                        style={{
                          right: `${leftPct}%`,
                          width: `${widthPct}%`,
                          backgroundColor: t.isCritical ? '#dc2626' : meta.color,
                        }}
                        className="absolute top-0.5 bottom-0.5 rounded-sm opacity-90"
                      >
                        <div
                          style={{ width: `${t.actualProgressPct}%` }}
                          className="h-full bg-white/35 rounded-sm"
                        />
                      </div>
                      <div
                        style={{ right: `${(dataDay / Math.max(1, schedule.totalDurationDays)) * 100}%` }}
                        className="absolute top-0 bottom-0 w-0.5 bg-amber-500"
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
