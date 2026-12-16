import React, { useMemo, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import {
  computeHourlyProbeVsSimComparison,
  exportHourlyValidationCsv,
  type GpsProbeSample,
} from '../sim/liveTraffic';
import { downloadTextFile } from '../sim/safety';
import type { ShirazNetwork } from '../sim/types';

interface ProbeValidationChartProps {
  net: ShirazNetwork;
  samples: GpsProbeSample[];
  compact?: boolean;
}

export const ProbeValidationChart: React.FC<ProbeValidationChartProps> = ({
  net,
  samples,
  compact = false,
}) => {
  const [isHoliday, setIsHoliday] = useState(false);

  const report = useMemo(
    () => computeHourlyProbeVsSimComparison(net, samples, isHoliday),
    [net, samples, isHoliday]
  );

  const width = 320;
  const height = compact ? 116 : 138;
  const padL = 26;
  const padR = 8;
  const padT = 10;
  const padB = 20;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxSpeed = useMemo(() => {
    let m = 60;
    for (const b of report.buckets) {
      if (b.avgBaselineKmh > m) m = b.avgBaselineKmh;
      if (b.avgObservedKmh !== null && b.avgObservedKmh > m) m = b.avgObservedKmh;
    }
    return Math.ceil(m / 10) * 10;
  }, [report.buckets]);

  const xAt = (hr: number) => padL + (hr / 23) * innerW;
  const yAt = (spd: number) => padT + innerH - Math.max(0, Math.min(1, spd / Math.max(10, maxSpeed))) * innerH;

  const baselinePath = report.buckets
    .map((b, i) => `${i === 0 ? 'M' : 'L'}${xAt(b.hour).toFixed(1)},${yAt(b.avgBaselineKmh).toFixed(1)}`)
    .join(' ');

  // Build disconnected segments only across consecutive hours that have observed samples
  const obsPathSegments: string[] = [];
  let curSeg: string[] = [];
  for (const b of report.buckets) {
    if (b.avgObservedKmh !== null) {
      curSeg.push(`${curSeg.length === 0 ? 'M' : 'L'}${xAt(b.hour).toFixed(1)},${yAt(b.avgObservedKmh).toFixed(1)}`);
    } else if (curSeg.length > 0) {
      if (curSeg.length >= 2) obsPathSegments.push(curSeg.join(' '));
      curSeg = [];
    }
  }
  if (curSeg.length >= 2) obsPathSegments.push(curSeg.join(' '));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxSpeed * f));
  const xTicks = [0, 6, 12, 18, 23];

  const badgeClass =
    report.fitTier === 'excellent'
      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
      : report.fitTier === 'good'
      ? 'bg-amber-100 text-amber-900 border-amber-300'
      : report.fitTier === 'needs_calibration'
      ? 'bg-rose-100 text-rose-900 border-rose-300'
      : 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <div className="rounded-lg bg-white border border-slate-200 p-2 space-y-1.5 text-[8px]">
      <div className="flex items-center justify-between gap-1">
        <div className="font-extrabold text-slate-900 flex items-center gap-1">
          <BarChart3 className="w-3 h-3 text-sky-700" />
          مقایسه ساعتی سرعت GPS Probe با شبیه‌ساز
        </div>
        <label className="flex items-center gap-1 text-[7.6px] text-slate-600 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={isHoliday}
            onChange={(e) => setIsHoliday(e.target.checked)}
            className="accent-sky-700"
          />
          روز تعطیل
        </label>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto rounded border border-slate-100 bg-slate-50/70"
        role="img"
        aria-label="نمودار مقایسه ساعتی سرعت واقعی GPS Probe با الگوی شبیه‌ساز"
      >
        {/* Y-axis horizontal grid lines */}
        {yTicks.map((tv) => (
          <g key={tv}>
            <line
              x1={padL}
              y1={yAt(tv)}
              x2={width - padR}
              y2={yAt(tv)}
              stroke="#e2e8f0"
              strokeWidth="0.7"
            />
            <text
              x={padL - 4}
              y={yAt(tv) + 2.5}
              textAnchor="end"
              fontSize="7"
              fill="#64748b"
            >
              {tv}
            </text>
          </g>
        ))}

        {/* X-axis ticks */}
        {xTicks.map((hr) => (
          <text
            key={hr}
            x={xAt(hr)}
            y={height - 6}
            textAnchor="middle"
            fontSize="7"
            fill="#64748b"
          >
            {String(hr).padStart(2, '0')}:00
          </text>
        ))}

        {/* Error whiskers (observed vs baseline) */}
        {report.buckets.map((b) =>
          b.avgObservedKmh !== null ? (
            <line
              key={`w_${b.hour}`}
              x1={xAt(b.hour)}
              y1={yAt(b.avgBaselineKmh)}
              x2={xAt(b.hour)}
              y2={yAt(b.avgObservedKmh)}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="2 1.5"
            />
          ) : null
        )}

        {/* Simulator baseline hourly curve */}
        <path
          d={baselinePath}
          fill="none"
          stroke="#2563eb"
          strokeWidth="1.6"
          strokeDasharray="4 2.5"
        />

        {/* Observed GPS Probe curve & points */}
        {obsPathSegments.map((d, idx) => (
          <path key={idx} d={d} fill="none" stroke="#059669" strokeWidth="1.9" />
        ))}
        {report.buckets.map((b) =>
          b.avgObservedKmh !== null ? (
            <circle
              key={`p_${b.hour}`}
              cx={xAt(b.hour)}
              cy={yAt(b.avgObservedKmh)}
              r="3"
              fill={b.gpsCount > 0 ? '#059669' : '#d97706'}
              stroke="#ffffff"
              strokeWidth="1"
            >
              <title>{`${b.label}:00 — Probe: ${b.avgObservedKmh} km/h (${b.sampleCount} نمونه) | شبیه‌ساز: ${b.avgBaselineKmh} km/h`}</title>
            </circle>
          ) : null
        )}
      </svg>

      {/* Legend */}
      <div className="flex items-center justify-between text-[7.5px] text-slate-600">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-0.5 bg-blue-600 inline-block" /> پایه شبیه‌ساز
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" /> GPS واقعی
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-600 inline-block" /> نمونه شبیه
          </span>
        </div>
        <button
          onClick={() =>
            downloadTextFile(
              'shiraz_probe_validation_hourly.csv',
              exportHourlyValidationCsv(report),
              'text/csv;charset=utf-8;'
            )
          }
          className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-bold flex items-center gap-0.5"
        >
          <Download className="w-2.5 h-2.5" /> CSV
        </button>
      </div>

      {/* Engineering Fit KPIs */}
      <div className="grid grid-cols-4 gap-1 text-center text-[7.6px]">
        <div className="rounded bg-slate-50 border border-slate-200 py-0.5">
          <div className="text-slate-500">MAE</div>
          <div className="font-extrabold text-slate-900">{report.totalMatched > 0 ? `${report.maeKmh}` : '—'}</div>
        </div>
        <div className="rounded bg-slate-50 border border-slate-200 py-0.5">
          <div className="text-slate-500">RMSE</div>
          <div className="font-extrabold text-slate-900">{report.totalMatched > 0 ? `${report.rmseKmh}` : '—'}</div>
        </div>
        <div className="rounded bg-slate-50 border border-slate-200 py-0.5">
          <div className="text-slate-500">Bias</div>
          <div className="font-extrabold text-slate-900">
            {report.totalMatched > 0 ? (report.biasKmh > 0 ? `+${report.biasKmh}` : `${report.biasKmh}`) : '—'}
          </div>
        </div>
        <div className="rounded bg-slate-50 border border-slate-200 py-0.5">
          <div className="text-slate-500">MAPE</div>
          <div className="font-extrabold text-slate-900">{report.totalMatched > 0 ? `${report.mapePct}%` : '—'}</div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-1">
        <span className={`px-1.5 py-0.5 rounded border font-bold text-[7.5px] ${badgeClass}`}>
          {report.fitLabelFa}
        </span>
        <span className="text-[7.4px] text-slate-500">
          {report.coveredHours} ساعت پوشش · {report.totalMatched} نمونه
        </span>
      </div>
    </div>
  );
};
