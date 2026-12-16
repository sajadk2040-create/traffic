import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Fuel,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { getActiveTenantId } from '../sim/permitPayments';
import {
  SERVICE_FACILITY_META,
  createServiceFacility,
  evaluateFacilityQueue,
  findNearestLeastCrowdedFacility,
  recordInspectionPass,
  seedDemoShirazFacilities,
  toggleWinterCngPressureDrop,
} from '../sim/serviceFacilities';
import type { ServiceFacilityKind, ShirazNetwork } from '../sim/types';

export interface FacilitiesModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  selectedEdgeId: string | null;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint: (x: number, y: number) => void;
  onRequestPickLocation?: (kind: ServiceFacilityKind, name: string) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

type FilterGroup = 'all' | 'inspection' | 'fuel' | 'ev' | 'support';

export const FacilitiesModal: React.FC<FacilitiesModalProps> = ({
  open,
  onClose,
  net,
  selectedEdgeId,
  onUpdateNetwork,
  onFocusPoint,
  onRequestPickLocation,
  onToast,
}) => {
  const [filter, setFilter] = useState<FilterGroup>('all');
  const [newKind, setNewKind] = useState<ServiceFacilityKind>('fuel_cng');
  const [newName, setNewName] = useState('');
  const [winterCrisis, setWinterCrisis] = useState(false);

  const tenantId = getActiveTenantId(net);
  const all = useMemo(
    () => Object.values(net.serviceFacilities ?? {}).filter((f) => f.tenantId === tenantId),
    [net.serviceFacilities, tenantId],
  );

  const evaluated = useMemo(
    () =>
      all.map((f) => {
        const ev = evaluateFacilityQueue(f);
        return { f, ev };
      }),
    [all],
  );

  if (!open) return null;

  const filtered = evaluated.filter(({ f }) =>
    filter === 'all' ? true : SERVICE_FACILITY_META[f.kind].group === filter,
  );
  const spillbackCount = evaluated.filter(({ ev }) => ev.overflowToRoadVeh > 0).length;
  const conflictCount = evaluated.filter(({ ev }) => ev.intersectionConflictRisk).length;
  const cngLowCount = all.filter((f) => f.status === 'low_pressure_cng').length;
  const permits = Object.values(net.fleetPermits ?? {});

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3">
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Fuel className="w-5 h-5 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                مدیریت مراکز معاینه فنی، جایگاه‌های سوخت/CNG/EV و تأسیسات پشتیبان
              </div>
              <div className="text-[10px] text-slate-300 truncate">
                مستأجر فعال: <strong className="text-sky-300">{tenantId}</strong> · مدل‌سازی صف، سرریز به خیابان و بحران افت فشار گاز زمستان
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3 text-xs">
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="text-sm font-extrabold text-slate-900">{all.length}</div>
              <div className="text-[8.8px] text-slate-500">کل مراکز ثبت‌شده</div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-2">
              <div className="text-sm font-extrabold text-rose-800">{spillbackCount}</div>
              <div className="text-[8.8px] text-rose-700">سرریز صف به خیابان</div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2">
              <div className="text-sm font-extrabold text-amber-800">{conflictCount}</div>
              <div className="text-[8.8px] text-amber-700">تداخل صف با تقاطع</div>
            </div>
            <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-2">
              <div className="text-sm font-extrabold text-cyan-800">{cngLowCount}</div>
              <div className="text-[8.8px] text-cyan-700">جایگاه CNG کم‌فشار</div>
            </div>
          </div>

          {/* Controls: Filter + Demo Seeder + Winter CNG Crisis + Smart Navigator */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', 'همه'],
                  ['inspection', 'معاینه فنی'],
                  ['fuel', 'بنزین / گازوئیل / CNG'],
                  ['ev', 'شارژ EV'],
                  ['support', 'پارکینگ / باسکول / امداد'],
                ] as Array<[FilterGroup, string]>
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  onClick={() => setFilter(id)}
                  className={`px-2 py-1 rounded-lg text-[9.5px] font-bold border transition ${
                    filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => {
                  const next = !winterCrisis;
                  let res = { affectedCngCount: 0, shiftedVehHr: 0 };
                  onUpdateNetwork((d) => { res = toggleWinterCngPressureDrop(d, next); }, false);
                  setWinterCrisis(next);
                  onToast(
                    next
                      ? `بحران افت فشار زمستانی روی ${res.affectedCngCount} جایگاه CNG فعال شد (${res.shiftedVehHr} veh/h به بنزین منتقل شد)`
                      : 'فشار جایگاه‌های CNG به حالت عادی بازگشت',
                  );
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] font-bold border transition ${
                  winterCrisis
                    ? 'bg-cyan-700 text-white border-cyan-800'
                    : 'bg-white text-cyan-900 border-cyan-300 hover:bg-cyan-50'
                }`}
              >
                <Flame className="w-3 h-3" /> {winterCrisis ? 'پایان افت فشار CNG' : 'بحران افت فشار CNG'}
              </button>
              <button
                onClick={() => {
                  const best = findNearestLeastCrowdedFacility(net, 'fuel_cng', 0, 0);
                  if (!best) {
                    onToast('ابتدا مراکز نمونه را بارگذاری کنید', 'warn');
                    return;
                  }
                  onFocusPoint(best.facility.x, best.facility.y);
                  onToast(`پیشنهاد مسیریاب: «${best.facility.name}» (انتظار تقریبی ${best.eval.estimatedWaitMin} دقیقه)`);
                  onClose();
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[9.5px] font-bold hover:bg-emerald-800"
              >
                <Navigation className="w-3 h-3" /> خلوت‌ترین CNG
              </button>
              <button
                onClick={() => {
                  let n = 0;
                  onUpdateNetwork((d) => { n = seedDemoShirazFacilities(d); }, false);
                  onToast(`${n} مرکز و جایگاه نمونه شیراز اضافه شد`);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[9.5px] font-bold hover:bg-slate-800"
              >
                بارگذاری نمونه شیراز
              </button>
            </div>
          </div>

          {/* Quick Add Facility */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2 items-center text-[10px]">
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as ServiceFacilityKind)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              {Object.entries(SERVICE_FACILITY_META).map(([k, m]) => (
                <option key={k} value={k}>{m.label}</option>
              ))}
            </select>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="نام مرکز یا جایگاه..."
              className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            />
            <div className="flex gap-1.5">
              <button
                onClick={() => {
                  const target = selectedEdgeId ?? Object.keys(net.edges)[0];
                  if (!target) return;
                  onUpdateNetwork((d) => {
                    createServiceFacility(d, { kind: newKind, name: newName, edgeId: target });
                  }, false);
                  setNewName('');
                  onToast('مرکز خدماتی جدید روی معبر ثبت شد');
                }}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-sky-700 text-white font-bold hover:bg-sky-800"
              >
                ثبت روی معبر
              </button>
              {onRequestPickLocation && (
                <button
                  onClick={() => {
                    onRequestPickLocation(newKind, newName || SERVICE_FACILITY_META[newKind].label);
                    onClose();
                  }}
                  title="کلیک مستقیم روی نقشه برای جانمایی مرکز"
                  className="px-2 py-1.5 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800"
                >
                  <MapPin className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Quick Inspection Pass Link to Permits */}
          {permits.length > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[9.5px]">
              <span className="flex items-center gap-1.5 font-bold text-indigo-950">
                <Wrench className="w-3.5 h-3.5 text-indigo-700" />
                اتصال زنده به پرونده معاینه فنی ناوگان ({permits[0].plate}):
              </span>
              <button
                onClick={() => {
                  let exp = '';
                  onUpdateNetwork((d) => {
                    const r = recordInspectionPass(d, permits[0].id, 12);
                    if (r.newInspectionExpiryIso) exp = r.newInspectionExpiryIso;
                  }, false);
                  onToast(`گواهی معاینه فنی ${permits[0].plate} تا ${exp} تمدید شد`);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800"
              >
                <CheckCircle2 className="w-3 h-3" /> ثبت قبولی معاینه فنی (+۱۲ ماه)
              </button>
            </div>
          )}

          {/* List */}
          <div className="space-y-1.5">
            {filtered.length === 0 ? (
              <div className="text-center py-6 text-slate-400">
                هنوز مرکزی ثبت نشده است. روی «بارگذاری نمونه شیراز» کلیک کنید.
              </div>
            ) : (
              filtered.map(({ f, ev }) => {
                const meta = SERVICE_FACILITY_META[f.kind];
                return (
                  <div
                    key={f.id}
                    className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 ${
                      ev.derivedStatus === 'spillback'
                        ? 'bg-rose-50/70 border-rose-300'
                        : ev.derivedStatus === 'low_pressure_cng'
                        ? 'bg-cyan-50/70 border-cyan-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded border ${meta.badgeCls}`}>
                          {meta.label}
                        </span>
                        <span className="text-[10.5px] font-extrabold text-slate-900">{f.name}</span>
                        {ev.overflowToRoadVeh > 0 && (
                          <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                            سرریز صف: {ev.overflowToRoadVeh} خودرو
                          </span>
                        )}
                        {ev.intersectionConflictRisk && (
                          <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-white">
                            تداخل با تقاطع
                          </span>
                        )}
                      </div>
                      <div className="text-[9.5px] text-slate-600 tabular-nums">
                        معبر: <strong>{net.edges[f.edgeId]?.name || f.edgeId}</strong> ·
                        ظرفیت: <strong>{ev.capacityVehHr} veh/h</strong> ·
                        تقاضا: <strong>{f.currentDemandVehHr} veh/h</strong> ·
                        انتظار: <strong>{ev.estimatedWaitMin} دقیقه</strong>
                        {f.tankerWindowHours ? ` · ساعت تانکر: ${f.tankerWindowHours}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-1 bg-slate-100 rounded-lg px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums">
                        <button
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              const x = d.serviceFacilities?.[f.id];
                              if (x) x.activeBays = Math.max(0, x.activeBays - 1);
                            }, false)
                          }
                          className="p-0.5 hover:bg-slate-200 rounded"
                          title="کاهش خط/نازل فعال"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span>{f.activeBays}/{f.totalBays} سکو</span>
                        <button
                          onClick={() =>
                            onUpdateNetwork((d) => {
                              const x = d.serviceFacilities?.[f.id];
                              if (x) x.activeBays = Math.min(x.totalBays, x.activeBays + 1);
                            }, false)
                          }
                          className="p-0.5 hover:bg-slate-200 rounded"
                          title="افزایش خط/نازل فعال"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        onClick={() => { onFocusPoint(f.x, f.y); onClose(); }}
                        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[9.5px] font-bold"
                      >
                        <MapPin className="w-3 h-3" /> نقشه
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
