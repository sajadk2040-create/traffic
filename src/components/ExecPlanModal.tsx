import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import type { ShirazNetwork } from '../sim/types';
import {
  buildExecPlanSvg,
  buildFullPlanCsv,
  buildFullPlanDxf,
  collectExecFeatures,
  openExecPlanPrintWindow,
  type ExecBBox,
  type ExecPlanMeta,
  type ExecScalePreset,
  type ExecSheetSize,
} from '../utils/execPlanPrint';
import { downloadTextFile } from '../utils/format';
import { CivilProjectTab } from './CivilProjectTab';
import type { ScheduledTrafficEvent } from '../sim/scheduledEvents';

interface ExecPlanModalProps {
  net: ShirazNetwork;
  bbox: ExecBBox;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn') => void;
  onPushClosures?: (events: ScheduledTrafficEvent[]) => void;
}

export const ExecPlanModal: React.FC<ExecPlanModalProps> = ({ net, bbox, onClose, onNotify, onPushClosures }) => {
  const [modalTab, setModalTab] = useState<'print' | 'civil'>('print');
  const [meta, setMeta] = useState<ExecPlanMeta>({
    projectTitle: 'پلان اجرایی اصلاح هندسی معابر شیراز',
    planCode: 'SHZ-EXEC-01',
    designer: 'دفتر طراحی ترافیک',
    consultant: 'مهندسین مشاور',
    contractor: 'پیمانکار اجرا',
    dateStr: '2026/12/15',
    sheetSize: 'A3',
    scalePreset: 'auto',
    colorPrint: true,
    showGrid: true,
    showStreetNames: true,
    showStakeoutPoints: true,
    showScheduleTable: true,
    showCalibrationValidation: true,
    validationHoliday: false,
    notes: 'تمامی ابعاد بر حسب متر بوده و قبل از اجرا با نقشه‌برداری کنترل شود.',
  });

  const svg = useMemo(() => buildExecPlanSvg(net, bbox, meta), [net, bbox, meta]);
  const summary = useMemo(() => collectExecFeatures(net, bbox), [net, bbox]);

  const safeSlug = meta.planCode.replace(/[^a-zA-Z0-9_-]/g, '_') || 'exec_plan';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[1180px] h-[94dvh] sm:h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-black/10 overflow-hidden flex flex-col safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#1a1e21] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-sm font-extrabold">پلان اجرایی چاپی و دقیق (آمادهٔ تحویل به پیمانکار)</div>
              <div className="text-[10.5px] text-white/65 tabular-nums">
                محدوده فعلی نقشه: {summary.widthItems.length} تغییر عرض ۲ نقطه‌ای · {summary.medianItems.length} تغییر/برش رفوژ · {summary.shapes.length} میدان/لچکی دقیق
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                openExecPlanPrintWindow(svg, meta.sheetSize, meta.projectTitle);
                onNotify('پنجرهٔ چاپ / ذخیره PDF باز شد');
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
            >
              <Printer className="w-3.5 h-3.5" />
              چاپ / PDF
            </button>
            <button
              onClick={() => {
                downloadTextFile(`${safeSlug}.svg`, svg, 'image/svg+xml;charset=utf-8');
                onNotify('فایل برداری SVG دانلود شد');
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </button>
            <button
              onClick={() => {
                downloadTextFile(`${safeSlug}.dxf`, buildFullPlanDxf(net, bbox), 'application/dxf');
                onNotify('فایل AutoCAD (.DXF) دانلود شد');
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              DXF
            </button>
            <button
              onClick={() => {
                downloadTextFile(`${safeSlug}_schedule.csv`, buildFullPlanCsv(net, bbox, undefined, Boolean(meta.validationHoliday)), 'text/csv;charset=utf-8');
                onNotify('جدول دقیق ابعاد، مختصات و اعتبارسنجی کالیبراسیون CSV دانلود شد');
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-bold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              CSV
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 text-white/80">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs: CAD Print Sheet vs Civil Execution WBS/CPM/S-Curve */}
        <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200 flex gap-2 text-xs shrink-0">
          <button
            onClick={() => setModalTab('print')}
            className={`px-3 py-1.5 rounded-lg font-bold transition ${
              modalTab === 'print' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
            }`}
          >
            📐 پلان اجرایی چاپی (SVG / DXF / PDF)
          </button>
          <button
            onClick={() => setModalTab('civil')}
            className={`px-3 py-1.5 rounded-lg font-bold transition ${
              modalTab === 'civil' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 border border-slate-300'
            }`}
          >
            📅 برنامه عمرانی WBS · گانت جلالی · CPM · منحنی S
          </button>
        </div>

        {modalTab === 'civil' ? (
          <CivilProjectTab net={net} onNotify={onNotify} onPushClosures={onPushClosures} />
        ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="w-72 shrink-0 border-l border-black/10 bg-neutral-50 p-3 space-y-3 overflow-y-auto text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10.5px] font-bold text-neutral-600">اندازه برگه</span>
                <select
                  value={meta.sheetSize}
                  onChange={(e) => setMeta((m) => ({ ...m, sheetSize: e.target.value as ExecSheetSize }))}
                  className="w-full px-2 py-1 rounded-lg bg-white border border-neutral-300 font-bold"
                >
                  <option value="A3">A3 افقی (420×297)</option>
                  <option value="A4">A4 افقی (297×210)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] font-bold text-neutral-600">مقیاس مهندسی</span>
                <select
                  value={String(meta.scalePreset)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setMeta((m) => ({ ...m, scalePreset: v === 'auto' ? 'auto' : (Number(v) as ExecScalePreset) }));
                  }}
                  className="w-full px-2 py-1 rounded-lg bg-white border border-neutral-300 font-bold"
                  dir="ltr"
                >
                  <option value="auto">Auto (استاندارد)</option>
                  <option value="250">1:250</option>
                  <option value="500">1:500</option>
                  <option value="1000">1:1000</option>
                  <option value="2000">1:2000</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-neutral-200">
              <div className="text-[10.5px] font-bold text-neutral-700">لایه‌های چاپی:</div>
              {(
                [
                  ['colorPrint', 'چاپ رنگی (خاموش = سیاه‌وسفید خطی)'],
                  ['showGrid', 'شبکه و مختصات متری (X, Y)'],
                  ['showStreetNames', 'نام فارسی معابر'],
                  ['showStakeoutPoints', 'نقاط اجرایی P1..Pn و ابعاد L/R'],
                  ['showScheduleTable', 'جدول خلاصه عملیات روی شیت'],
                  ['showCalibrationValidation', 'نمودار اعتبارسنجی کالیبراسیون (GPS Probe)'],
                  ['validationHoliday', 'پروفیل روز تعطیل در مقایسه اعتبارسنجی'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-[11px] font-semibold text-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(meta[key])}
                    onChange={(e) => setMeta((m) => ({ ...m, [key]: e.target.checked }))}
                    className="accent-emerald-600"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-neutral-200">
              <div className="text-[10.5px] font-bold text-neutral-700">اطلاعات کارتوش (Title Block):</div>
              {(
                [
                  ['projectTitle', 'عنوان نقشه'],
                  ['planCode', 'کد نقشه'],
                  ['designer', 'طراح'],
                  ['consultant', 'مهندسین مشاور'],
                  ['contractor', 'پیمانکار اجرا'],
                  ['dateStr', 'تاریخ'],
                  ['notes', 'توضیحات اجرایی'],
                ] as const
              ).map(([k, lbl]) => (
                <label key={k} className="block space-y-0.5">
                  <span className="text-[10px] font-bold text-neutral-500">{lbl}</span>
                  <input
                    value={meta[k]}
                    onChange={(e) => setMeta((m) => ({ ...m, [k]: e.target.value }))}
                    className="w-full px-2 py-1 rounded-lg bg-white border border-neutral-300 text-[11px] font-semibold outline-none focus:border-emerald-600"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Live Vector SVG Sheet Preview */}
          <div className="flex-1 bg-neutral-200 p-4 overflow-auto flex items-center justify-center">
            <div
              className="bg-white shadow-xl border border-black/15 max-w-full max-h-full [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[76vh] [&>svg]:block"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        </div>
        )}
      </div>
    </div>
  );
};
