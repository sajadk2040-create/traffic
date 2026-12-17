import React, { useMemo, useState } from 'react';
import type { ShirazNetwork } from '../sim/types';
import { publishLiveNavEvent } from '../sim/liveNavSync';
import {
  allocateMciPatients,
  arbitrateEvpQueue,
  buildDemoEmsScenario,
  canViewEmsClinicalPhi,
  computeStretcherRoute,
  createEvpController,
  isEvpEligibleForTriage,
  projectTrafficSafeEmsSummary,
  selectBestAmbulanceUnit,
  selectBestHospital,
  stepEmsEvpSignal,
  type EmsClinicalKind,
  type EmsIncidentRecord,
  type EmsTriageLevel,
} from '../sim/emsDispatch';

interface EmsResponseTabProps {
  net: ShirazNetwork;
  edgeIds: string[];
  onSpawnEmergency?: (kind: 'ambulance' | 'fire', edgeId?: string) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const CLINICAL_LABELS: Record<EmsClinicalKind, string> = {
  cardiac_arrest: 'ایست قلبی / STEMI (نیازمند کت‌لب)',
  stroke: 'سکته مغزی حاد (Stroke Center)',
  major_trauma: 'ترومای شدید / تصادف (Trauma L1)',
  burn: 'سوختگی شدید (Burn ICU)',
  pediatric_emergency: 'اورژانس اطفال (PICU)',
  general_urgent: 'فوریت عمومی',
  non_urgent_transfer: 'انتقال غیراضطراری (P2 بدون موج سبز)',
};

export const EmsResponseTab: React.FC<EmsResponseTabProps> = ({ edgeIds, onSpawnEmergency, onToast }) => {
  const demo = useMemo(() => buildDemoEmsScenario(edgeIds), [edgeIds]);
  const [triage, setTriage] = useState<EmsTriageLevel>('P0');
  const [clinicalKind, setClinicalKind] = useState<EmsClinicalKind>('cardiac_arrest');
  const [viewRole, setViewRole] = useState<'traffic_control' | 'hospital_er'>('traffic_control');
  const [mciActive, setMciActive] = useState(false);
  const [mciRed, setMciRed] = useState(5);
  const [mciYellow, setMciYellow] = useState(7);
  const [incStatus, setIncStatus] = useState<EmsIncidentRecord['status']>('transporting');
  const [evp, setEvp] = useState(() => createEvpController('n_ems_1', 2));

  const pickedUnit = useMemo(
    () => selectBestAmbulanceUnit(demo.units, { triageLevel: triage, clinicalKind, x: 110, y: 120 }),
    [demo.units, triage, clinicalKind],
  );
  const pickedHosp = useMemo(
    () => selectBestHospital(demo.hospitals, { clinicalKind, x: 110, y: 120 }),
    [demo.hospitals, clinicalKind],
  );
  const stretcher = useMemo(
    () => computeStretcherRoute(demo.indoorPlan, 'ent', 'pat'),
    [demo.indoorPlan],
  );
  const mciPlan = useMemo(
    () => allocateMciPatients(demo.hospitals, mciRed, mciYellow),
    [demo.hospitals, mciRed, mciYellow],
  );

  const incident: EmsIncidentRecord = useMemo(
    () => ({
      id: 'ems_demo_115',
      trackingCode: '115-SHZ-408',
      triageLevel: triage,
      clinicalKind,
      status: incStatus,
      edgeId: edgeIds[0] ?? 'e1',
      x: 110,
      y: 120,
      assignedUnitId: pickedUnit.primary?.unit.id,
      backupUnitId: pickedUnit.backup?.unit.id,
      destinationHospitalId: pickedHosp.primary?.hospital.id,
      etaSceneSec: pickedUnit.primary?.etaSec,
      etaHospitalSec: pickedHosp.primary?.transportEtaSec,
      mciActive,
      indoorAccessActive: incStatus !== 'closed',
      createdAtIso: new Date().toISOString(),
      clinical: {
        patientName: 'نمونه محرمانه (فقط نمایش ER)',
        nationalId: '229-XXXXXX-1',
        phone: '0917-***-4410',
        chiefComplaint: CLINICAL_LABELS[clinicalKind],
        vitals: {
          hrBpm: 124,
          spo2Pct: 91,
          bpSystolic: 88,
          bpDiastolic: 56,
          gcs: 13,
          ecgSummary: clinicalKind === 'cardiac_arrest' ? 'ST Elevation V1-V4' : 'Sinus Tachycardia',
          recordedAtIso: new Date().toISOString(),
        },
      },
    }),
    [triage, clinicalKind, incStatus, edgeIds, pickedUnit, pickedHosp, mciActive],
  );

  const safeSummary = useMemo(() => projectTrafficSafeEmsSummary(incident), [incident]);
  const showPhi = canViewEmsClinicalPhi(incStatus, viewRole);
  const evpQueue = useMemo(
    () =>
      arbitrateEvpQueue([
        { incidentId: 'ems_p2', vehicleCode: '۱۱۵-۲۰۵', triageLevel: 'P2', distanceToNodeM: 40, targetPhaseIndex: 1 },
        { incidentId: 'ems_p1', vehicleCode: '۱۱۵-۲۰۱', triageLevel: 'P1', distanceToNodeM: 90, targetPhaseIndex: 2 },
        { incidentId: incident.id, vehicleCode: pickedUnit.primary?.unit.code ?? '۱۱۵-۲۰۲', triageLevel: triage, distanceToNodeM: 170, targetPhaseIndex: 0 },
      ]),
    [incident.id, pickedUnit.primary?.unit.code, triage],
  );

  const handleDispatch = () => {
    setIncStatus('en_route_scene');
    onSpawnEmergency?.('ambulance', safeSummary.edgeId);
    if (safeSummary.evpAllowed && safeSummary.yieldMessage) {
      // Strictly non-PII SSE broadcast
      publishLiveNavEvent({
        kind: 'emergency_applied',
        edgeIds: [safeSummary.edgeId],
        priority: triage === 'P0' ? 'P0' : 'P1',
        confidential: false,
        message: safeSummary.yieldMessage,
      });
      onToast(`اعزام ${pickedUnit.primary?.unit.code ?? '۱۱۵'} با موج سبز (${triage}) — بدون ارسال هیچ اطلاعات بیمار به SSE.`);
    } else {
      onToast(`اعزام ${pickedUnit.primary?.unit.code ?? '۱۱۵'} در حالت P2 (بدون پیش‌دستی چراغ راهنمایی).`);
    }
  };

  const handleEvpStep = (passed = false) => {
    setEvp((prev) =>
      stepEmsEvpSignal(prev, {
        dtSec: prev.state === 'yellow_clear' ? 3 : 2,
        triageLevel: triage,
        distanceToNodeM: passed ? 20 : 150,
        vehiclePassedNode: passed,
        targetPhaseIndex: 0,
      }),
    );
  };

  return (
    <div className="space-y-3 text-xs" dir="rtl">
      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-rose-950">🚑 فاز CJ — سامانه امداد و آمبولانس (اورژانس ۱۱۵)</div>
          <div className="flex items-center gap-1 rounded-lg bg-white border border-rose-200 p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setViewRole('traffic_control')}
              className={`px-2 py-1 rounded font-bold ${viewRole === 'traffic_control' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
            >
              نمای ترافیک (بدون PII)
            </button>
            <button
              type="button"
              onClick={() => setViewRole('hospital_er')}
              className={`px-2 py-1 rounded font-bold ${viewRole === 'hospital_er' ? 'bg-rose-700 text-white' : 'text-slate-600'}`}
            >
              نمای محرمانه بالینی (ER)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
          <label className="space-y-1">
            <span className="font-bold text-slate-700">سطح تریاژ بالینی</span>
            <select
              value={triage}
              onChange={(e) => {
                const next = e.target.value as EmsTriageLevel;
                setTriage(next);
                if (next === 'P2') setClinicalKind('non_urgent_transfer');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="P0">P0 — حیاتی (موج سبز + ALS/ICU)</option>
              <option value="P1">P1 — فوری (موج سبز هوشمند)</option>
              <option value="P2">P2 — غیراضطراری (بدون EVP)</option>
            </select>
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="font-bold text-slate-700">نوع فوریت / قابلیت بیمارستان</span>
            <select
              value={clinicalKind}
              onChange={(e) => setClinicalKind(e.target.value as EmsClinicalKind)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              {Object.entries(CLINICAL_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDispatch}
            className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-1.5"
          >
            اعزام هوشمند آمبولانس + پیش‌اعلام ER
          </button>
          <button
            type="button"
            onClick={() => setIncStatus('closed')}
            className="rounded-lg border border-slate-300 bg-white text-slate-800 font-bold px-3 py-1.5"
          >
            پایان مأموریت و قفل PHI/دسترسی ساختمان
          </button>
          <button
            type="button"
            onClick={() => setMciActive((v) => !v)}
            className={`rounded-lg font-bold px-3 py-1.5 border ${mciActive ? 'bg-amber-500 text-white border-amber-600' : 'bg-white text-amber-800 border-amber-300'}`}
          >
            {mciActive ? '⚠️ حالت MCI فعال است' : 'فعال‌سازی حادثه پرمصدوم (MCI)'}
          </button>
        </div>
      </div>

      {/* Two-Stage Dispatch & Capability-Based Hospital Board */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <div className="font-extrabold text-slate-900">۱) واحد اعزامی (مبدا → محل حادثه)</div>
          {pickedUnit.primary ? (
            <div className="text-[11px] space-y-1">
              <div>
                اصلی: <b>{pickedUnit.primary.unit.code}</b> ({pickedUnit.primary.unit.tier}) — {pickedUnit.primary.unit.stationName}
              </div>
              <div>
                ETA ترافیکی: <b className="text-emerald-700 tabular-nums">{pickedUnit.primary.etaSec} ثانیه</b>
              </div>
              {pickedUnit.backup && (
                <div className="text-slate-500">
                  پشتیبان: {pickedUnit.backup.unit.code} ({pickedUnit.backup.unit.tier}) — {pickedUnit.backup.etaSec}s
                </div>
              )}
            </div>
          ) : (
            <div className="text-rose-700">واحد آزاد یافت نشد.</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <div className="font-extrabold text-slate-900">۲) بیمارستان مقصد (قابلیت + صف ER + بدون Divert)</div>
          {pickedHosp.primary ? (
            <div className="text-[11px] space-y-1">
              <div>
                اصلی: <b>{pickedHosp.primary.hospital.name}</b>
              </div>
              <div>
                زمان کل تا درمان: <b className="text-sky-700 tabular-nums">{pickedHosp.primary.totalCareSec}s</b> (مسیر {pickedHosp.primary.transportEtaSec}s + صف ER {pickedHosp.primary.hospital.erQueueWaitSec}s)
              </div>
              <div className="text-slate-500">
                تخت خالی: {pickedHosp.primary.hospital.availableBeds} | پشتیبان: {pickedHosp.backup?.hospital.name ?? '—'}
              </div>
            </div>
          ) : (
            <div className="text-rose-700">تمام بیمارستان‌ها در حالت Divert هستند.</div>
          )}
        </div>
      </div>

      {/* Strict PII/PHI Isolation Proof Card */}
      <div className={`rounded-xl border p-3 space-y-1.5 ${showPhi ? 'border-rose-300 bg-rose-50/40' : 'border-emerald-300 bg-emerald-50/40'}`}>
        <div className="font-extrabold text-slate-900">
          {showPhi ? '🩺 پیش‌اعلام محرمانه اتاق احیا (فقط نقش بالینی / مأموریت باز)' : '🛡️ خروجی ایزوله‌شده سامانه کنترل ترافیک (فاقد PII/PHI)'}
        </div>
        {showPhi && incident.clinical ? (
          <div className="text-[11px] space-y-1 text-rose-950">
            <div>
              بیمار: <b>{incident.clinical.patientName}</b> | کد ملی: {incident.clinical.nationalId}
            </div>
            <div>
              علائم حیاتی زنده: HR <b>{incident.clinical.vitals.hrBpm}</b> | SpO2 <b>{incident.clinical.vitals.spo2Pct}%</b> | BP <b>{incident.clinical.vitals.bpSystolic}/{incident.clinical.vitals.bpDiastolic}</b> | GCS <b>{incident.clinical.vitals.gcs}</b> | ECG: {incident.clinical.vitals.ecgSummary}
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-emerald-950 space-y-1">
            <div>
              کد: <b>{safeSummary.trackingCode}</b> | اولویت: <b>{safeSummary.triageLevel}</b> | مجوز موج سبز: <b>{safeSummary.evpAllowed ? 'مجاز' : 'ممنوع (P2/بسته)'}</b>
            </div>
            <div className="text-slate-600">
              {incStatus === 'closed'
                ? 'مأموریت بسته شده است؛ دسترسی بالینی و کد درب ساختمان ابطال شد.'
                : 'نام بیمار، کد ملی، شماره تماس و علائم حیاتی به سرور ترافیک، SSE و VMS ارسال نمی‌شود.'}
            </div>
          </div>
        )}
      </div>

      {/* Shared EVP Green-Wave & Queue Arbitration + Indoor AED/Stretcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div className="font-extrabold text-slate-900">🚦 صف مشترک موج سبز تقاطع (EVP)</div>
          <div className="text-[11px]">
            وضعیت فعلی: <b className="font-mono">{evp.state}</b> | فاز ذخیره‌شده: <b>{evp.savedPhaseIndex}</b> | مجاز: <b>{isEvpEligibleForTriage(triage) ? 'بله' : 'خیر (P2)'}</b>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleEvpStep(false)}
              className="rounded bg-slate-900 text-white px-2.5 py-1 text-[10px] font-bold"
            >
              گام ایمن EVP
            </button>
            <button
              type="button"
              onClick={() => handleEvpStep(true)}
              className="rounded bg-emerald-700 text-white px-2.5 py-1 text-[10px] font-bold"
            >
              عبور آمبولانس و بازگشت
            </button>
          </div>
          <div className="text-[10px] text-slate-600">
            ترتیب صف تقاطع (P2 حذف خودکار): {evpQueue.map((q) => `${q.vehicleCode}(${q.triageLevel})`).join(' ← ')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <div className="font-extrabold text-slate-900">🏥 مسیر داخلی برانکارد و AED</div>
          <div className="text-[11px]">
            {demo.indoorPlan.buildingName} — کد درب:{' '}
            <b>{incStatus === 'closed' ? 'منقضی/قفل‌شده' : demo.indoorPlan.doorCode}</b>
          </div>
          <div className="text-[10.5px] text-emerald-800">
            مسیر مجاز (عرض ≥۱.۲متر، حذف آسانسور خراب و پله باریک): <b>{stretcher.pathNodeIds.join(' → ')}</b> ({stretcher.totalDistanceM}m)
          </div>
          <div className="text-[10px] text-slate-500">
            AED: {stretcher.aedNearbyIds.join(', ')} | اکسیژن: {stretcher.oxygenNearbyIds.join(', ')} | {demo.indoorPlan.ambulanceBayNote}
          </div>
        </div>
      </div>

      {mciActive && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
          <div className="font-extrabold text-amber-950">⚠️ مدیریت حادثه پرمصدوم (MCI) و توزیع هوشمند بین بیمارستان‌ها</div>
          <div className="flex flex-wrap gap-3 text-[11px]">
            <label className="flex items-center gap-1">
              مصدوم قرمز:
              <input type="number" min={0} max={30} value={mciRed} onChange={(e) => setMciRed(Number(e.target.value))} className="w-14 rounded border px-1.5 py-0.5 bg-white" />
            </label>
            <label className="flex items-center gap-1">
              مصدوم زرد:
              <input type="number" min={0} max={40} value={mciYellow} onChange={(e) => setMciYellow(Number(e.target.value))} className="w-14 rounded border px-1.5 py-0.5 bg-white" />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10.5px]">
            {mciPlan.map((p) => (
              <div key={p.hospitalId} className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5">
                <b>{p.name}</b>: قرمز {p.assignedRed} | زرد {p.assignedYellow} (تخت باقی‌مانده: {p.remainingBeds})
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
