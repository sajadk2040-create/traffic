import React, { useMemo, useState } from 'react';
import { Flame, Navigation, Radio, ShieldAlert, Siren } from 'lucide-react';
import {
  buildDemoFireScenario,
  buildXRayFloorSvg,
  canViewXRayPlan,
  computeBlindEgressRoute,
  createEvpController,
  evaluateFireConfirmation,
  findNearestHealthyHydrants,
  selectBestFireStation,
  stepEvpSignal,
  type EvpControllerState,
  type FireIncidentKind,
  type FireIncidentStatus,
} from '../sim/fireDispatch';
import { publishLiveNavEvent } from '../sim/liveNavSync';
import type { ShirazNetwork } from '../sim/types';
import { FireOperationalAreaDemo } from './FireOperationalAreaDemo';

export interface FireResponseTabProps {
  net: ShirazNetwork;
  edgeIds: string[];
  onSpawnEmergency?: (kind: 'ambulance' | 'fire', edgeId?: string) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const FireResponseTab: React.FC<FireResponseTabProps> = ({
  net,
  edgeIds,
  onSpawnEmergency,
  onToast,
}) => {
  const demo = useMemo(() => buildDemoFireScenario(edgeIds), [edgeIds]);
  const [fireKind, setFireKind] = useState<FireIncidentKind>('highrise_fire');
  const [reports, setReports] = useState<string[]>(['citizen_1']);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [dispatcherOk, setDispatcherOk] = useState(false);
  const [status, setStatus] = useState<FireIncidentStatus>('preliminary');
  const [evp, setEvp] = useState<EvpControllerState>(() => createEvpController('n_zand_main', 0));
  const [distToNodeM, setDistToNodeM] = useState(210);
  const [blindMode, setBlindMode] = useState(false);
  const [targetKind, setTargetKind] = useState<'exit' | 'gas_shutoff' | 'riser'>('exit');

  const computedConf = evaluateFireConfirmation({
    reporterIds: reports,
    hasPhotoEvidence: hasPhoto,
    dispatcherConfirmed: dispatcherOk,
  });
  const activeStatus: FireIncidentStatus = status === 'closed' ? 'closed' : computedConf === 'confirmed_p0' ? 'en_route' : 'preliminary';

  const best = useMemo(
    () => selectBestFireStation(demo.stations, { kind: fireKind, x: 280, y: 185 }),
    [demo.stations, fireKind],
  );
  const hydrants = useMemo(
    () => findNearestHealthyHydrants(demo.hydrants, 280, 185, 2),
    [demo.hydrants],
  );

  const canXray = canViewXRayPlan(activeStatus, 'fire_dept');
  const egress = useMemo(
    () => computeBlindEgressRoute(demo.xrayPlan, 'in', [targetKind]),
    [demo.xrayPlan, targetKind],
  );
  const xrayUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildXRayFloorSvg(demo.xrayPlan, egress.pathNodeIds))}`,
    [demo.xrayPlan, egress.pathNodeIds],
  );

  const handleConfirmAndDispatch = () => {
    setDispatcherOk(true);
    setStatus('en_route');
    const st = best.primary?.station;
    if (st) {
      onSpawnEmergency?.('fire', st.edgeId);
      publishLiveNavEvent({
        kind: 'emergency_applied',
        edgeIds: [st.edgeId],
        priority: 'P0',
        confidential: false,
        message: 'خودروی آتش‌نشانی در مسیر اعزام است — لطفاً راه را به سمت راست باز کنید.',
      });
    }
    onToast(`حادثه تأیید (P0) و ${st?.name ?? 'ایستگاه'} اعزام شد + موج سبز فعال`);
  };

  const advanceEvp = (dtSec: number, passed = false, cancelNow = false) => {
    setEvp((prev) =>
      stepEvpSignal(prev, {
        dtSec,
        requestActive: activeStatus === 'en_route',
        distanceToNodeM: distToNodeM,
        vehiclePassedNode: passed,
        targetFirePhaseIndex: 2,
        cancelNow,
      }),
    );
  };

  void net;

  return (
    <div className="space-y-3 text-[11px]">
      <FireOperationalAreaDemo />
      {/* Alert Intake + Anti-Prank Confirmation */}
      <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-rose-950 flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-rose-600" />
            <span>سامانه هوشمند اطفاء حریق، موج سبز تقاطع‌ها (EVP) و نقشه X-Ray ملک</span>
          </div>
          <span className={`px-2 py-0.5 rounded-full font-extrabold text-[10px] border ${activeStatus === 'en_route' ? 'bg-rose-600 text-white border-rose-700' : activeStatus === 'closed' ? 'bg-slate-200 text-slate-700 border-slate-300' : 'bg-amber-100 text-amber-900 border-amber-300'}`}>
            وضعیت: {activeStatus}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <select value={fireKind} onChange={(e) => setFireKind(e.target.value as FireIncidentKind)} className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold">
            <option value="structure_fire">حریق ساختمانی (نیازمند پمپ)</option>
            <option value="highrise_fire">حریق طبقاتی (نیازمند نردبان)</option>
            <option value="chemical_fuel">حریق سوخت/شیمیایی (نیازمند فوم)</option>
            <option value="vehicle_fire">حریق خودرو</option>
          </select>
          <button onClick={() => setReports((r) => [...r, `citizen_${r.length + 1}`])} className="px-2 py-1 rounded-lg bg-white border border-slate-300 font-bold">
            + گزارش مستقل شهروندی ({reports.length})
          </button>
          <label className="flex items-center gap-1 font-bold cursor-pointer">
            <input type="checkbox" checked={hasPhoto} onChange={(e) => setHasPhoto(e.target.checked)} className="w-3.5 h-3.5" />
            ضمیمه عکس دود/شعله
          </label>
          <button onClick={handleConfirmAndDispatch} className="flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold">
            <Siren className="w-3.5 h-3.5" /> تأیید ۱۲۵ و اعزام فوری
          </button>
          {status !== 'closed' && (
            <button onClick={() => { setStatus('closed'); advanceEvp(2, false, true); }} className="px-2 py-1 rounded-lg bg-slate-800 text-white font-bold">
              بستن حادثه و ابطال دسترسی X-Ray
            </button>
          )}
        </div>
      </div>

      {/* Station Dispatch Board + Healthy Hydrants */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-[10.5px]">
          <div className="font-extrabold text-slate-900">تابلوی زنده ایستگاه آتش‌نشانی</div>
          {best.primary ? (
            <div className="rounded-lg bg-sky-50 border border-sky-200 p-2">
              <div className="font-extrabold text-sky-950">اعزام اصلی: {best.primary.station.name}</div>
              <div className="text-sky-800">ETA ترافیکی واقعی: <b>{Math.round(best.primary.etaSec / 60 * 10) / 10} دقیقه</b> ({best.primary.etaSec}s) · تجهیزات: {best.primary.station.capabilities.join(' / ')}</div>
            </div>
          ) : (
            <div className="text-rose-700 font-bold">ایستگاه آماده‌به‌کار یافت نشد!</div>
          )}
          {best.backup && (
            <div className="text-[10px] text-slate-600">پشتیبان: <b>{best.backup.station.name}</b> ({best.backup.etaSec}s)</div>
          )}
          <div className="pt-1 space-y-1">
            <div className="font-bold text-slate-700 text-[10px]">نزدیک‌ترین شیرهای هیدرانت سالم (فیلتر خودکار خراب):</div>
            {hydrants.map((h) => (
              <div key={h.id} className="rounded bg-slate-50 border border-slate-200 px-2 py-1 text-[9.5px] flex justify-between">
                <span><b>{h.code}</b> — {h.flowLpm} L/min ({h.pressureBar} bar) {h.warning ? <span className="text-rose-700 font-bold">⚠ مسدودی خودرو</span> : ''}</span>
                <span className="tabular-nums font-bold">{h.distanceM}m</span>
              </div>
            ))}
          </div>
        </div>

        {/* Dynamic Green-Wave Signal Preemption (EVP) Simulator */}
        <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2 text-[10.5px]">
          <div className="font-extrabold text-emerald-950 flex items-center gap-1">
            <Radio className="w-4 h-4 text-emerald-700" />
            <span>موج سبز تقاطع (EVP) و بازگشت خودکار ضدقفل</span>
          </div>
          <div className="flex items-center justify-between bg-slate-900 text-white rounded-lg p-2 font-bold">
            <span>حالت فعلی چراغ: <b className="text-amber-300">{evp.state}</b></span>
            <span className="tabular-nums">فاز ذخیره‌شده: {evp.savedPhaseIndex} · فعال: {evp.currentPhaseIndex}</span>
          </div>
          <div className="text-[9.5px] text-slate-600">
            مدت موج سبز: {evp.totalPreemptSec}s / نگهبان ضدقفل: {evp.watchdogMaxSec}s {evp.lastRollbackReason ? `· علت بازگشت: ${evp.lastRollbackReason}` : ''}
          </div>
          <label className="flex items-center gap-2 text-[10px]">
            فاصله خودرو تا تقاطع: <b className="tabular-nums">{distToNodeM}m</b>
            <input type="range" min={0} max={350} value={distToNodeM} onChange={(e) => setDistToNodeM(Number(e.target.value))} className="flex-1 studio-range" />
          </label>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            <button onClick={() => advanceEvp(3)} className="px-2 py-1 rounded bg-amber-600 text-white font-bold">پیش‌روی ۳s (زرد←قرمز←سبز)</button>
            <button onClick={() => advanceEvp(2, true)} className="px-2 py-1 rounded bg-emerald-700 text-white font-bold">عبور از تقاطع ← بازگشت</button>
            <button onClick={() => advanceEvp(95)} className="px-2 py-1 rounded bg-rose-700 text-white font-bold">تست Watchdog (قطع GPS)</button>
          </div>
        </div>
      </div>

      {/* Time-Boxed X-Ray Floorplan & Blind Smoke Navigation */}
      <div className="rounded-xl border border-slate-700 bg-slate-950 text-white p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-sky-300 flex items-center gap-1.5">
            <Navigation className="w-4 h-4" />
            <span>نقشه X-Ray ملک و مسیریابی کور در دود ({demo.xrayPlan.renovationCode})</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px]">
            <select value={targetKind} onChange={(e) => setTargetKind(e.target.value as 'exit' | 'gas_shutoff' | 'riser')} className="rounded bg-slate-800 border border-slate-600 px-2 py-1 font-bold">
              <option value="exit">هدف: خروج اضطراری</option>
              <option value="gas_shutoff">هدف: شیر قطع گاز</option>
              <option value="riser">هدف: رایزر آب</option>
            </select>
            <button onClick={() => setBlindMode((v) => !v)} className={`px-2 py-1 rounded font-bold ${blindMode ? 'bg-yellow-400 text-slate-950' : 'bg-slate-700 text-white'}`}>
              {blindMode ? 'خروج از حالت دید-صفر' : 'حالت دید-صفر (کنتراست بالا)'}
            </button>
          </div>
        </div>

        {!canXray ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-[10.5px] text-amber-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>دسترسی امنیتی قفل است: نقشه X-Ray داخل ملک فقط در حین حادثه تأییدشده (P0 / در حال اعزام) برای آتش‌نشان و نیروهای امدادی باز می‌شود و پس از بسته‌شدن حادثه منقضی می‌گردد.</span>
          </div>
        ) : blindMode ? (
          <div className="rounded-xl bg-black border-2 border-yellow-400 p-4 text-center space-y-2">
            <div className="text-yellow-300 text-xs font-black">حالت مسیریابی کور در دود (لرزش + صوت)</div>
            <div className="text-3xl font-black text-white">{egress.steps[0]?.hapticPattern === '3x_right' ? '↱' : egress.steps[0]?.hapticPattern === '2x_left' ? '↰' : '↑'}</div>
            <div className="text-base font-extrabold text-yellow-300">{egress.steps[0]?.voiceCue ?? 'مقصد نزدیک است'}</div>
            <div className="text-[11px] text-slate-300">کل فاصله امن تا مقصد (با دور زدن HAZMAT): <b>{egress.totalDistanceM}m</b></div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-7">
              <img src={xrayUri} alt="نقشه X-Ray ملک" className="w-full h-auto rounded-lg border border-slate-700" />
            </div>
            <div className="md:col-span-5 space-y-1 text-[10px]">
              <div className="font-bold text-yellow-300">گام‌های امن داخل ملک ({egress.totalDistanceM}m — دوری از HAZMAT):</div>
              {egress.steps.map((s, i) => (
                <div key={i} className="rounded bg-slate-900 border border-slate-700 px-2 py-1 flex justify-between">
                  <span>{i + 1}. {s.voiceCue}</span>
                  <span className="text-sky-300">{s.hapticPattern}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
