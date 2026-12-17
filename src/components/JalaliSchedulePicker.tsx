import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, Plus, X } from 'lucide-react';
import {
  IRAN_WEEKDAYS,
  JALALI_MONTH_NAMES,
  formatJalaliDisplay,
  formatJalaliKey,
  getJalaliWeekday,
  gregorianToJalali,
  jalaliMonthLength,
  jalaliToGregorian,
  listUpcomingOccurrences,
  type EventScheduleRule,
  type IranWeekday,
  type JalaliDate,
  type RecurrenceMode,
} from '../sim/scheduledEvents';

interface Props {
  value: EventScheduleRule;
  onChange: (next: EventScheduleRule) => void;
}

const MODE_OPTIONS: Array<{ id: RecurrenceMode; label: string }> = [
  { id: 'weekly', label: 'هفتگی' },
  { id: 'once', label: 'یک‌بار' },
  { id: 'multi_day_range', label: 'بازه چندروزه' },
  { id: 'jalali_annual', label: 'سالانه شمسی' },
  { id: 'lunar_custom', label: 'مناسبتی / قمری' },
];

function minToHHMM(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function hhmmToMin(str: string): number {
  const [h, m] = str.split(':').map((x) => parseInt(x, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.min(1439, h * 60 + m));
}

export const JalaliSchedulePicker: React.FC<Props> = ({ value, onChange }) => {
  const [viewYear, setViewYear] = useState(value.startJalali.jy);
  const [viewMonth, setViewMonth] = useState(value.startJalali.jm);
  const [pickTarget, setPickTarget] = useState<'start' | 'end' | 'exception' | 'explicit'>('start');

  const today = useMemo(() => gregorianToJalali(new Date()), []);
  const monthDays = jalaliMonthLength(viewYear, viewMonth);
  const firstWeekday = getJalaliWeekday({ jy: viewYear, jm: viewMonth, jd: 1 });

  const upcoming = useMemo(
    () => listUpcomingOccurrences(value, jalaliToGregorian(today), 60, 6),
    [value, today],
  );

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setViewYear(y);
    setViewMonth(m);
  };

  const toggleWeekday = (wd: IranWeekday) => {
    const cur = value.daysOfWeek ?? [];
    const next = cur.includes(wd) ? cur.filter((x) => x !== wd) : [...cur, wd].sort();
    onChange({ ...value, daysOfWeek: next });
  };

  const handleDayClick = (jd: number) => {
    const clicked: JalaliDate = { jy: viewYear, jm: viewMonth, jd };
    const key = formatJalaliKey(clicked);
    if (pickTarget === 'start') {
      onChange({ ...value, startJalali: clicked });
    } else if (pickTarget === 'end') {
      onChange({ ...value, endJalali: clicked });
    } else if (pickTarget === 'exception') {
      const cur = value.exceptionDates ?? [];
      const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key].sort();
      onChange({ ...value, exceptionDates: next });
    } else {
      const cur = value.explicitJalaliDates ?? [];
      const exists = cur.some((d) => formatJalaliKey(d) === key);
      const next = exists ? cur.filter((d) => formatJalaliKey(d) !== key) : [...cur, clicked];
      onChange({ ...value, explicitJalaliDates: next });
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 text-[10.5px]">
      {/* Mode selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-emerald-700" />
          تقویم شمسی و الگوی تکرار
        </div>
        <div className="flex flex-wrap gap-1">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onChange({ ...value, mode: opt.id });
                if (opt.id === 'lunar_custom') setPickTarget('explicit');
                else if (pickTarget === 'explicit') setPickTarget('start');
              }}
              className={`px-2 py-1 rounded-lg font-bold border text-[9.5px] ${
                value.mode === opt.id
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Weekly day-of-week selector + interval */}
      {value.mode === 'weekly' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 p-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-bold text-slate-700 ml-1">روزهای برگزاری:</span>
            {IRAN_WEEKDAYS.map((wd) => {
              const active = (value.daysOfWeek ?? []).includes(wd.id);
              return (
                <button
                  key={wd.id}
                  type="button"
                  onClick={() => toggleWeekday(wd.id)}
                  className={`px-2 py-1 rounded-lg font-bold border text-[9.5px] ${
                    active ? 'bg-indigo-700 text-white border-indigo-700' : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {wd.label}
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-1 text-[9.5px] font-bold text-slate-700">
            هر
            <input
              type="number"
              min={1}
              max={8}
              value={value.interval ?? 1}
              onChange={(e) => onChange({ ...value, interval: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })}
              className="w-11 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-center"
            />
            هفته
          </label>
        </div>
      )}

      {/* Calendar pick target bar + month grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-lg border border-slate-200 p-2 space-y-2">
          <div className="flex items-center justify-between gap-1">
            <button type="button" onClick={() => shiftMonth(-1)} className="p-1 rounded hover:bg-slate-100" title="ماه قبل">
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <div className="font-extrabold text-slate-900">
              {JALALI_MONTH_NAMES[viewMonth - 1]} {viewYear}
            </div>
            <button type="button" onClick={() => shiftMonth(1)} className="p-1 rounded hover:bg-slate-100" title="ماه بعد">
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1 text-[9px]">
            {(
              [
                { id: 'start', label: 'شروع' },
                { id: 'end', label: 'پایان' },
                { id: 'exception', label: 'روز استثنا/لغو' },
                ...(value.mode === 'lunar_custom' ? [{ id: 'explicit', label: 'تاریخ مناسبت' }] : []),
              ] as Array<{ id: 'start' | 'end' | 'exception' | 'explicit'; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPickTarget(t.id)}
                className={`px-1.5 py-0.5 rounded font-bold border ${
                  pickTarget === t.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[9px] font-bold text-slate-500">
            {IRAN_WEEKDAYS.map((w) => <div key={w.id}>{w.short}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {Array.from({ length: firstWeekday }).map((_, i) => <div key={`sp_${i}`} />)}
            {Array.from({ length: monthDays }).map((_, i) => {
              const jd = i + 1;
              const j: JalaliDate = { jy: viewYear, jm: viewMonth, jd };
              const k = formatJalaliKey(j);
              const isStart = formatJalaliKey(value.startJalali) === k;
              const isEnd = value.endJalali && formatJalaliKey(value.endJalali) === k;
              const isExc = value.exceptionDates?.includes(k);
              const isExp = value.explicitJalaliDates?.some((d) => formatJalaliKey(d) === k);
              const isToday = formatJalaliKey(today) === k;
              return (
                <button
                  key={jd}
                  type="button"
                  onClick={() => handleDayClick(jd)}
                  className={`h-6 rounded text-[9.5px] font-bold transition border ${
                    isExc
                      ? 'bg-rose-100 text-rose-800 border-rose-400 line-through'
                      : isStart || isEnd
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : isExp
                      ? 'bg-amber-200 text-amber-950 border-amber-500'
                      : isToday
                      ? 'bg-sky-50 text-sky-900 border-sky-400'
                      : 'bg-white text-slate-700 border-slate-100 hover:bg-slate-100'
                  }`}
                >
                  {jd}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clock Window, Setup/Teardown & Upcoming Preview */}
        <div className="space-y-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-2">
            <div className="font-bold text-slate-800 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-indigo-700" />
              ساعت برگزاری و فازهای پاکسازی/بازگشایی
            </div>
            <div className="grid grid-cols-2 gap-2 text-[9.5px]">
              <label className="space-y-0.5">
                <div className="text-slate-600 font-bold">شروع</div>
                <input
                  type="time"
                  value={minToHHMM(value.startMin)}
                  onChange={(e) => onChange({ ...value, startMin: hhmmToMin(e.target.value) })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <div className="text-slate-600 font-bold">پایان {value.endMin <= value.startMin ? '(بامداد بعد)' : ''}</div>
                <input
                  type="time"
                  value={minToHHMM(value.endMin)}
                  onChange={(e) => onChange({ ...value, endMin: hhmmToMin(e.target.value) })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <div className="text-slate-600 font-bold">پاکسازی قبل (دقیقه)</div>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={value.preClearMin}
                  onChange={(e) => onChange({ ...value, preClearMin: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <div className="text-slate-600 font-bold">جمع‌آوری/نظافت بعد (دقیقه)</div>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={value.teardownMin}
                  onChange={(e) => onChange({ ...value, teardownMin: Math.max(0, Math.min(180, Number(e.target.value) || 0)) })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
            </div>
            <div className="text-[9.5px] text-slate-600">
              شروع: <b>{formatJalaliDisplay(value.startJalali)}</b>
              {value.endJalali ? <> · پایان: <b>{formatJalaliDisplay(value.endJalali)}</b></> : null}
            </div>
          </div>

          {/* Upcoming dates preview */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2 space-y-1">
            <div className="font-bold text-emerald-950 text-[9.5px] flex items-center gap-1">
              <Plus className="w-3 h-3" />
              پیش‌نمایش نوبت‌های پیش‌رو ({upcoming.length})
            </div>
            {upcoming.length === 0 ? (
              <div className="text-[9.5px] text-slate-500">در ۶۰ روز آینده نوبتی منطبق با الگو یافت نشد.</div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {upcoming.map((u) => (
                  <span key={formatJalaliKey(u)} className="px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-emerald-900 font-bold text-[9px]">
                    {formatJalaliDisplay(u)}
                  </span>
                ))}
              </div>
            )}
          </div>

          {(value.exceptionDates?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1 items-center text-[9px]">
              <span className="font-bold text-rose-700">لغوشده:</span>
              {value.exceptionDates?.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => onChange({ ...value, exceptionDates: (value.exceptionDates ?? []).filter((x) => x !== ex) })}
                  className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300 flex items-center gap-0.5"
                >
                  {ex} <X className="w-2.5 h-2.5" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
