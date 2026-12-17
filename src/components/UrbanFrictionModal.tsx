import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  auditUrbanFrictionCity,
  computeCrowdFrictionConsensus,
  seedDemoUrbanFriction,
  URBAN_FRICTION_META,
  type AlleyGateLegality,
  type UrbanFrictionCase,
  type UrbanFrictionKind,
} from '../sim/urbanFriction';
import { CROWD_CATEGORY_META } from '../sim/crowdReports';
import {
  EMERGENCY_KIND_META,
  applyEmergencyOverride,
  buildWorkZonePermitPrintHtml,
  estimateWorkZoneEquipment,
  extendEmergencyOverride,
  formatEmergencyVmsMessage,
  revertEmergencyOverride,
  stageReopenEmergencyOverride,
  type EmergencyOverrideKind,
  type WorkZoneTaskKind,
} from '../sim/emergencyOverrides';
import { publishLiveNavEvent } from '../sim/liveNavSync';
import {
  EVENT_ARCHETYPE_META,
  buildEventPreset,
  checkScheduledEventConflicts,
  evaluateEventAtDate,
  formatJalaliDisplay,
  formatMinutesHHMM,
  type EventApprovalState,
  type ScheduledEventArchetype,
  type ScheduledTrafficEvent,
} from '../sim/scheduledEvents';
import { JalaliSchedulePicker } from './JalaliSchedulePicker';
import { MaterialsDrainageTab } from './MaterialsDrainageTab';
import { FireResponseTab } from './FireResponseTab';
import { EmsResponseTab } from './EmsResponseTab';
import { CrisisMediaTab } from './CrisisMediaTab';
import {
  listAllParkingFacilities,
  seedDemoParkingLots,
  type ParkingKind,
  type SmartParkingLot,
} from '../sim/smartParking';
import {
  buildFrictionAndParkingPrintHtml,
  exportSmartParkingCsv,
  exportUrbanFrictionCsv,
} from '../sim/frictionParkingReport';
import {
  buildHotspotDigestPrintHtml,
  buildWeeklyHotspotDigest,
} from '../sim/hotspotDigest';
import {
  applyCrisisMode,
  detectActiveCrisisSnapshot,
  type CrisisScenarioMode,
} from '../sim/crisisMode';
import { evaluateWhatIfScenario } from '../sim/whatIfSandbox';
import {
  auditUrbanStructure,
  buildCraneWorkZone,
  buildTowReceiptPrintHtml,
  createTowAwayCase,
  estimateCraneOperation,
  lookupImpoundedCarByPlate,
  TOW_REASON_LABEL,
  type TowAwayRecord,
  type TowViolationReason,
  type UrbanStructureAsset,
} from '../sim/urbanStructures';
import { downloadTextFile } from '../sim/safety';
import type { ShirazNetwork } from '../sim/types';

export interface UrbanFrictionModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusEdge?: (edgeId: string) => void;
  onSpawnEmergency?: (kind: 'ambulance' | 'fire', edgeId?: string) => void;
  emergencyDelaySec?: number;
  onRequestPickParkingPoint?: () => void;
  pickedParkingPoint?: { x: number; y: number } | null;
  onClearPickedParkingPoint?: () => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

const FRICTION_KINDS = Object.keys(URBAN_FRICTION_META) as UrbanFrictionKind[];

export const UrbanFrictionModal: React.FC<UrbanFrictionModalProps> = ({
  open,
  onClose,
  net,
  onUpdateNetwork,
  onFocusEdge,
  onSpawnEmergency,
  emergencyDelaySec = 0,
  onRequestPickParkingPoint,
  pickedParkingPoint = null,
  onClearPickedParkingPoint,
  onToast,
}) => {
  const [tab, setTab] = useState<'cases' | 'crowd' | 'audit' | 'parking' | 'tow_crane' | 'events' | 'materials_drainage' | 'fire_dispatch' | 'ems_dispatch' | 'crisis_media'>('cases');
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [emgKind, setEmgKind] = useState<EmergencyOverrideKind>('urgent_excavation');
  const [emgTitle, setEmgTitle] = useState('');
  const [emgEdgeId, setEmgEdgeId] = useState('');
  const [emgHours, setEmgHours] = useState(6);
  const [wzTask, setWzTask] = useState<WorkZoneTaskKind>('excavation_trench');
  const [wzLenM, setWzLenM] = useState(50);
  const [wzWidthM, setWzWidthM] = useState(3.5);
  const [wzSpeedKmh, setWzSpeedKmh] = useState(60);
  const [wzDays, setWzDays] = useState(3);
  const [wzNight, setWzNight] = useState(true);
  const [hour, setHour] = useState(18);
  const edgeIds = useMemo(() => Object.keys(net.edges), [net.edges]);

  const [kind, setKind] = useState<UrbanFrictionKind>('street_vendor_encroachment');
  const [edgeId, setEdgeId] = useState(edgeIds[0] ?? '');
  const [title, setTitle] = useState('');
  const [supply, setSupply] = useState(6);
  const [demand, setDemand] = useState(55);
  const [gateLegality, setGateLegality] = useState<AlleyGateLegality>('unauthorized_illegal');
  const [sidewalkClear, setSidewalkClear] = useState(0.6);

  // Phase BG: Municipal Smart Parking Lot creation form
  const [pkName, setPkName] = useState('');
  const [pkKind, setPkKind] = useState<ParkingKind>('multistory');
  const [pkEdgeId, setPkEdgeId] = useState(edgeIds[0] ?? '');
  const [pkTotal, setPkTotal] = useState(100);
  const [pkRate, setPkRate] = useState(20000);
  const [pkQuotaPct, setPkQuotaPct] = useState(35);
  const [pkDyn, setPkDyn] = useState(true);
  const [pkEv, setPkEv] = useState(4);
  const [pkClinicLink, setPkClinicLink] = useState('');

  // Phase BT: Tow-Away Enforcement / Impound Lot Lookup + Crane Lift Planner + Urban Structures Audit
  const [towRecords, setTowRecords] = useState<TowAwayRecord[]>(() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('shiraz_tow_records_v1') : null;
      return raw ? (JSON.parse(raw) as TowAwayRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [towPlate, setTowPlate] = useState('۶۲ب۳۱۴-۶۳');
  const [towEdgeId, setTowEdgeId] = useState(edgeIds[0] ?? '');
  const [towReason, setTowReason] = useState<TowViolationReason>('no_stopping_tow_zone');
  const [towPhotoOk, setTowPhotoOk] = useState(true);
  const [towOwnerBack, setTowOwnerBack] = useState(false);
  const [towSearchPlate, setTowSearchPlate] = useState('');
  const [craneWeightT, setCraneWeightT] = useState(18);
  const [craneRadiusM, setCraneRadiusM] = useState(12);
  const [craneTransportH, setCraneTransportH] = useState(4.7);
  const [craneShifts, setCraneShifts] = useState(1);
  const saveTow = (next: TowAwayRecord[]) => {
    setTowRecords(next);
    try {
      localStorage.setItem('shiraz_tow_records_v1', JSON.stringify(next.slice(0, 60)));
    } catch {
      /* ignore */
    }
  };

  // Phase BP: Reversible Urban Crisis / Flood / Earthquake Mode + Non-Destructive What-If Sandbox
  const [crisisMode, setCrisisMode] = useState<CrisisScenarioMode>('normal');
  const [wiRemoveGates, setWiRemoveGates] = useState(true);
  const [wiClearClinic, setWiClearClinic] = useState(true);
  const [wiExpandCapPct, setWiExpandCapPct] = useState(30);

  const crisisSnap = useMemo(() => detectActiveCrisisSnapshot(net), [net.edges, net.smartParkingLots]);
  const whatIfRes = useMemo(
    () =>
      evaluateWhatIfScenario(
        net,
        {
          removeIllegalGates: wiRemoveGates,
          clearClinicDoubleParking: wiClearClinic,
          expandParkingCapacityPct: wiExpandCapPct,
        },
        hour,
      ),
    [net, wiRemoveGates, wiClearClinic, wiExpandCapPct, hour],
  );

  const cases = useMemo(() => Object.values(net.urbanFrictionCases ?? {}), [net.urbanFrictionCases]);
  const audit = useMemo(() => auditUrbanFrictionCity(net, hour), [net.urbanFrictionCases, net.edges, hour]);
  const consensus = useMemo(
    () => computeCrowdFrictionConsensus(net.crowdReports ?? []),
    [net.crowdReports],
  );
  const parkingFacilities = useMemo(
    () => listAllParkingFacilities(net, hour),
    [net.smartParkingLots, net.buildings, net.serviceFacilities, net.parkingReservations, hour],
  );

  if (!open) return null;

  const handleAddCase = () => {
    const targetEdge = edgeId || edgeIds[0];
    if (!targetEdge || !net.edges[targetEdge]) {
      onToast('ابتدا یک معبر معتبر انتخاب کنید', 'warn');
      return;
    }
    const meta = URBAN_FRICTION_META[kind];
    const rec: UrbanFrictionCase = {
      id: `uf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      kind,
      edgeId: targetEdge,
      title: title.trim() || meta.shortBadge + ' — ' + (net.edges[targetEdge].name || targetEdge),
      active: true,
      severity: 'high',
      peakStartHour: meta.defaultStartHour,
      peakEndHour: meta.defaultEndHour,
      encroachedWidthM: meta.defaultEncroachedM,
      sidewalkClearM: kind === 'shop_repair_sidewalk' || kind === 'street_vendor_encroachment' ? sidewalkClear : meta.defaultSidewalkClearM,
      ...(kind === 'clinic_parking_spillover' ? { parkingSupply: supply, parkingDemand: demand } : {}),
      ...(kind === 'alley_gate_closure' ? { gateLegality, hasEmergencyPass: gateLegality === 'authorized_pass' } : {}),
      createdAtIso: new Date().toISOString(),
    };
    onUpdateNetwork((d) => {
      if (!d.urbanFrictionCases) d.urbanFrictionCases = {};
      d.urbanFrictionCases[rec.id] = rec;
    }, true);
    // Best-effort sync to backend /api/friction-cases (gracefully falls back offline)
    fetch('/api/friction-cases', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tenant-id': net.tenantId ?? 'shiraz',
        'x-org-role': net.activeOrgRole ?? 'traffic_eng',
      },
      body: JSON.stringify(rec),
    }).catch(() => undefined);
    setTitle('');
    onToast(`معارضه «${rec.title}» ثبت و در فیزیک شبیه‌ساز اعمال شد`);
  };

  const handleDispatchConsensus = async (cl: (typeof consensus)[number]) => {
    try {
      const resp = await fetch('/api/friction-consensus/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': net.tenantId ?? 'shiraz',
          'x-org-role': net.activeOrgRole ?? 'traffic_eng',
        },
        body: JSON.stringify({
          category: cl.category,
          x: cl.x,
          y: cl.y,
          reportCount: cl.reportCount,
          uniqueReporters: cl.uniqueReporters,
          confidencePct: cl.confidencePct,
        }),
      });
      if (resp.ok) {
        const j = await resp.json();
        onToast(
          j.deduplicated
            ? `تیکت قبلی (${j.ticket?.targetAgency}) موجود بود — از ارسال تکراری جلوگیری شد`
            : `تیکت ${j.ticket?.id} با موفقیت به سامانه ${j.ticket?.targetAgency} ارسال شد`,
        );
        return;
      }
      if (resp.status === 422) {
        onToast('حد نصاب ضداسپم (حداقل ۳ کاربر یکتا یا ۶۵٪ اطمینان) هنوز تکمیل نشده است', 'warn');
        return;
      }
    } catch {
      // Offline / dev fallback
    }
    onToast(`ثبت آفلاین (آماده ارسال هنگام اتصال سرور): ${cl.actionLabel}`);
  };

  const handleAddParkingLot = () => {
    const targetEdge = pkEdgeId || edgeIds[0];
    const ed = targetEdge ? net.edges[targetEdge] : undefined;
    const mx = ed
      ? ed.cx ?? ((net.nodes[ed.fromNodeId]?.x ?? 0) + (net.nodes[ed.toNodeId]?.x ?? 0)) / 2
      : 0;
    const my = ed
      ? ed.cy ?? ((net.nodes[ed.fromNodeId]?.y ?? 0) + (net.nodes[ed.toNodeId]?.y ?? 0)) / 2
      : 0;
    const rec: SmartParkingLot = {
      id: `pk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: pkName.trim() || `پارکینگ هوشمند — ${ed?.name || targetEdge || 'شهری'}`,
      kind: pkKind,
      x: pickedParkingPoint ? Math.round(pickedParkingPoint.x) : Math.round(mx + 26),
      y: pickedParkingPoint ? Math.round(pickedParkingPoint.y) : Math.round(my - 24),
      edgeId: targetEdge,
      totalSpaces: Math.max(5, pkTotal),
      baseHourlyRateToman: Math.max(0, pkRate),
      dynamicPricingEnabled: pkDyn,
      reservationEnabled: pkQuotaPct > 0,
      maxReservationSharePct: Math.max(0, Math.min(85, pkQuotaPct)),
      evChargers: Math.max(0, pkEv),
      disabledSpots: Math.max(1, Math.round(pkTotal * 0.04)),
      linkedClinicTitle: pkClinicLink.trim() || undefined,
      createdAtIso: new Date().toISOString(),
    };
    onUpdateNetwork((d) => {
      if (!d.smartParkingLots) d.smartParkingLots = {};
      d.smartParkingLots[rec.id] = rec;
    }, true);
    fetch('/api/parking/lots', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tenant-id': net.tenantId ?? 'shiraz',
        'x-org-role': net.activeOrgRole ?? 'traffic_eng',
      },
      body: JSON.stringify(rec),
    }).catch(() => undefined);
    setPkName('');
    setPkClinicLink('');
    onToast(`پارکینگ «${rec.name}» روی نقشه و مسیریاب ثبت شد`);
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3">
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-gradient-to-l from-orange-950 via-slate-900 to-rose-950 text-white flex items-center justify-between gap-2 safe-top">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">مدیریت سد معبر، اشغال پیاده‌راه، پارک دوبل درمانی و گیت کوچه‌ها</div>
              <div className="text-[10px] text-slate-300 truncate">
                اثر مستقیم در سرعت و ایمنی شبیه‌ساز · اجماع گزارش‌های شهروندی ۱۳۷/۱۱۰ · هشدار انسداد آمبولانس
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                let n = 0;
                onUpdateNetwork((d) => { n = seedDemoUrbanFriction(d); }, true);
                onToast(n > 0 ? `${n} نمونه واقعی معارضه شهری روی شبکه درج شد` : 'نمونه‌های قبلی فعال هستند');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-[10px] flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" /> نمونه شیراز
            </button>
            <button
              onClick={() => {
                let p = 0;
                onUpdateNetwork((d) => { p = seedDemoParkingLots(d); }, true);
                onToast(p > 0 ? `${p} پارکینگ هوشمند با ظرفیت زنده روی نقشه درج شد` : 'پارکینگ‌های نمونه قبلاً اضافه شده‌اند');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-teal-400 text-slate-950 font-extrabold text-[10px]"
            >
              🅿️ پارکینگ
            </button>
            <button onClick={onClose} className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs + Hour Preview */}
        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar text-xs">
          <div className="flex gap-1 shrink-0">
            {[
              { id: 'cases' as const, label: `معارضات شبکه (${cases.length})` },
              { id: 'crowd' as const, label: `گزارش‌های مسیریاب (${consensus.length})` },
              { id: 'audit' as const, label: `ممیزی و راهکار (${audit.recommendations.length})` },
              { id: 'parking' as const, label: `🅿️ پارکینگ هوشمند (${parkingFacilities.length})` },
              { id: 'tow_crane' as const, label: `🏗️ جرثقیل و توقیفگاه (${towRecords.length})` },
              { id: 'events' as const, label: `📅 مناسبت‌ها و بازارها (${(net.scheduledEvents ?? []).length})` },
              { id: 'materials_drainage' as const, label: `🧱 متریال و زهکشی (${(net.drainageChannels ?? []).length})` },
              { id: 'fire_dispatch' as const, label: '🚒 اطفاء حریق و X-Ray' },
              { id: 'ems_dispatch' as const, label: '🚑 اورژانس ۱۱۵ (EMS)' },
              { id: 'crisis_media' as const, label: '📹 اتاق بحران تصویری' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-2.5 font-bold border-b-2 min-h-[42px] whitespace-nowrap ${
                  tab === t.id ? 'border-orange-600 text-slate-900 bg-white rounded-t-lg' : 'border-transparent text-slate-500'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <label className="shrink-0 flex items-center gap-1.5 text-[10px] font-bold text-slate-700 px-2 pb-1">
            ساعت ارزیابی: <strong className="tabular-nums">{hour}:00</strong>
            <input type="range" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} className="w-20 studio-range" />
          </label>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-3 sm:p-4 space-y-3 text-xs">
          {tab === 'cases' && (
            <>
              <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3 space-y-2 text-[10.5px]">
                <div className="font-extrabold text-orange-950">ثبت معارضه جدید روی معبر (اثرگذاری زنده در سرعت و ریسک عابر)</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={kind} onChange={(e) => setKind(e.target.value as UrbanFrictionKind)} className="rounded-lg border border-orange-300 bg-white px-2 py-2">
                    {FRICTION_KINDS.map((k) => (
                      <option key={k} value={k}>{URBAN_FRICTION_META[k].emoji} {URBAN_FRICTION_META[k].shortBadge}</option>
                    ))}
                  </select>
                  <select value={edgeId} onChange={(e) => setEdgeId(e.target.value)} className="rounded-lg border border-orange-300 bg-white px-2 py-2">
                    {edgeIds.slice(0, 60).map((eid) => (
                      <option key={eid} value={eid}>{net.edges[eid]?.name || eid}</option>
                    ))}
                  </select>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="عنوان دلخواه (مثلاً کلینیک پارس / کوچه ۱۴)..."
                    className="rounded-lg border border-orange-300 bg-white px-2.5 py-2"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {(kind === 'street_vendor_encroachment' || kind === 'shop_repair_sidewalk') && (
                    <label className="flex items-center gap-1.5 font-bold">
                      عرض باقی‌مانده پیاده‌رو (متر):
                      <input type="number" step={0.1} min={0} max={3} value={sidewalkClear} onChange={(e) => setSidewalkClear(Number(e.target.value))} className="w-16 rounded border px-1.5 py-1 text-center tabular-nums" />
                      {sidewalkClear < 1.2 && <span className="text-rose-700">⚠ ورود اجباری عابر به خیابان!</span>}
                    </label>
                  )}
                  {kind === 'clinic_parking_spillover' && (
                    <>
                      <label className="flex items-center gap-1 font-bold">
                        پارکینگ موجود:
                        <input type="number" min={0} value={supply} onChange={(e) => setSupply(Math.max(0, Number(e.target.value)))} className="w-14 rounded border px-1.5 py-1 text-center tabular-nums" />
                      </label>
                      <label className="flex items-center gap-1 font-bold">
                        تقاضای پیک:
                        <input type="number" min={0} value={demand} onChange={(e) => setDemand(Math.max(0, Number(e.target.value)))} className="w-14 rounded border px-1.5 py-1 text-center tabular-nums" />
                      </label>
                      <span className="font-extrabold text-rose-800">کسری پارکینگ: {Math.max(0, demand - supply)} خودرو</span>
                    </>
                  )}
                  {kind === 'alley_gate_closure' && (
                    <select value={gateLegality} onChange={(e) => setGateLegality(e.target.value as AlleyGateLegality)} className="rounded border px-2 py-1 bg-white">
                      <option value="unauthorized_illegal">گیت غیرمجاز (بدون دسترسی اضطراری)</option>
                      <option value="emergency_risk">دارای ریسک تأخیر آتش‌نشانی/اورژانس</option>
                      <option value="authorized_pass">مجاز با کارت تردد اضطراری</option>
                    </select>
                  )}
                  <button onClick={handleAddCase} className="mr-auto px-3 py-2 rounded-lg bg-slate-900 text-white font-bold flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> ثبت معارضه
                  </button>
                </div>
              </div>

              {cases.length === 0 ? (
                <div className="text-center py-8 text-slate-500 border border-dashed border-slate-300 rounded-xl">
                  هنوز معارضه‌ای ثبت نشده است. می‌توانید دکمه «نمونه شیراز» را بزنید یا مورد جدید اضافه کنید.
                </div>
              ) : (
                <div className="space-y-2">
                  {cases.map((c) => {
                    const m = URBAN_FRICTION_META[c.kind];
                    return (
                      <div key={c.id} className="rounded-xl border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-white text-[9.5px]" style={{ backgroundColor: m.color }}>
                              {m.emoji} {m.shortBadge}
                            </span>
                            <span className="truncate">{c.title}</span>
                          </div>
                          <div className="text-[10px] text-slate-600">
                            معبر: <b>{net.edges[c.edgeId]?.name || c.edgeId}</b> · بازه: {c.peakStartHour}:00–{c.peakEndHour}:00 · عرض اشغال: {c.encroachedWidthM}m · پیاده‌رو باقی‌مانده: {c.sidewalkClearM}m
                            {c.kind === 'clinic_parking_spillover' && ` · کسری پارکینگ: ${Math.max(0, (c.parkingDemand ?? 0) - (c.parkingSupply ?? 0))}`}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onSpawnEmergency && (c.kind === 'clinic_parking_spillover' || c.kind === 'alley_gate_closure') && (
                            <>
                              <button
                                onClick={() => onSpawnEmergency('ambulance', c.edgeId)}
                                className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-[10px] font-bold border border-rose-200"
                                title="اعزام آمبولانس روی این معبر برای تست انسداد"
                              >
                                🚑
                              </button>
                              <button
                                onClick={() => onSpawnEmergency('fire', c.edgeId)}
                                className="px-2 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-[10px] font-bold border border-red-200"
                                title="اعزام آتش‌نشانی برای تست تأخیر گیت یا پارک دوبل"
                              >
                                🚒
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => { onFocusEdge?.(c.edgeId); onClose(); }}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
                            title="نمایش روی نقشه"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onUpdateNetwork((d) => {
                              if (d.urbanFrictionCases?.[c.id]) d.urbanFrictionCases[c.id].active = !c.active;
                            })}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold ${c.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}
                          >
                            {c.active ? 'فعال' : 'غیرفعال'}
                          </button>
                          <button
                            onClick={() => onUpdateNetwork((d) => { delete d.urbanFrictionCases?.[c.id]; }, true)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'crowd' && (
            <div className="space-y-2">
              <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5 text-[10.5px] text-sky-950">
                گزارش‌های ارسالی کاربران مسیریاب درباره «بارفروش»، «تعمیرگاه/پیاده‌راه»، «پارک دوبل مرکز درمانی» و «گیت کوچه» با <b>وزن‌دهی اعتبار گزارش‌گر + کنترل گزارش یکتا (ضداسپم)</b> خوشه‌بندی می‌شوند و تنها در صورت رسیدن به حد نصاب اعتماد به سامانه ۱۳۷/۱۱۰ ارجاع داده می‌شوند.
              </div>
              {consensus.length === 0 ? (
                <div className="text-center py-8 text-slate-500 border border-dashed border-slate-300 rounded-xl">
                  هنوز گزارش شهروندی در دسته‌های سد معبر/تعمیرگاه/درمانی/گیت کوچه ثبت نشده است (از داخل مسیریاب یا منوی لمسی نقشه ثبت کنید).
                </div>
              ) : (
                consensus.map((cl, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                    <div>
                      <div className="font-extrabold text-slate-900">
                        {CROWD_CATEGORY_META[cl.category].emoji} {CROWD_CATEGORY_META[cl.category].label}
                      </div>
                      <div className="text-slate-600 text-[10px]">
                        {cl.reportCount} گزارش از {cl.uniqueReporters} کاربر یکتا · رأی: +{cl.upvotesTotal}/-{cl.downvotesTotal} · ضریب اطمینان: <b>{cl.confidencePct}%</b>
                      </div>
                    </div>
                    <button
                      onClick={() => { void handleDispatchConsensus(cl); }}
                      className={`px-2.5 py-1.5 rounded-lg font-bold text-[10px] ${
                        cl.resolvedByCrowd
                          ? 'bg-emerald-100 text-emerald-800'
                          : cl.dispatchAction === 'dispatch_ems_warning'
                          ? 'bg-rose-700 text-white'
                          : cl.dispatchAction === 'dispatch_137' || cl.dispatchAction === 'dispatch_police_110'
                          ? 'bg-orange-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {cl.actionLabel}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                  <div className="text-[10px] text-amber-900">خطر ورود عابر به خیابان</div>
                  <div className="text-lg font-extrabold text-amber-950">{audit.pedestrianHazardCount}</div>
                </div>
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5">
                  <div className="text-[10px] text-rose-900 flex items-center justify-center gap-1"><Ambulance className="w-3 h-3" /> ریسک انسداد آمبولانس</div>
                  <div className="text-lg font-extrabold text-rose-950">{audit.ambulanceBlockedCount}</div>
                </div>
                <div className="rounded-xl bg-purple-50 border border-purple-200 p-2.5">
                  <div className="text-[10px] text-purple-900">کسری پارکینگ مراکز درمانی</div>
                  <div className="text-lg font-extrabold text-purple-950">{audit.totalClinicParkingDeficit}</div>
                </div>
                <div className="rounded-xl bg-slate-100 border border-slate-300 p-2.5">
                  <div className="text-[10px] text-slate-700">تأخیر میانگین آتش‌نشانی</div>
                  <div className="text-lg font-extrabold text-slate-900">{audit.avgFireDelayMin} د</div>
                </div>
              </div>

              {/* Phase BD: Live simulated emergency delay + before/after illegal gate removal comparison */}
              <div className="rounded-xl bg-gradient-to-l from-rose-50 via-white to-emerald-50 border border-rose-200 p-3 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <div>
                  <div className="font-extrabold text-rose-950">تأخیر تجمعی ثبت‌شده خودروهای امدادی در شبیه‌ساز</div>
                  <div className="text-[10px] text-slate-600">
                    زمان توقف/کندی واقعی آمبولانس و آتش‌نشانی پشت پارک دوبل کلینیک‌ها و گیت‌های غیرمجاز
                  </div>
                </div>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-rose-700 text-white font-extrabold">
                    {emergencyDelaySec.toFixed(1)} ثانیه
                  </span>
                  {audit.illegalGateCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-bold">
                      صرفه‌جویی با رفع {audit.illegalGateCount} گیت غیرمجاز: ~{(audit.illegalGateCount * 4.8).toFixed(1)} د
                    </span>
                  )}
                </div>
              </div>

              {/* Phase BP: Reversible Urban Crisis / Flood / Earthquake Mode */}
              <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2 text-[10.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-amber-950">مدیریت بحران شهری (برگشت‌پذیر بدون تغییر دائمی نقشه)</div>
                    <div className="text-[9.5px] text-amber-900">
                      مسدودسازی موقت زیرگذرها/حاشیه رودخانه و رایگان‌سازی پارکینگ‌های امن طبقاتی در شرایط اضطراری
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'normal', label: 'وضعیت عادی' },
                        { id: 'flash_flood', label: 'سیلاب ناگهانی' },
                        { id: 'earthquake', label: 'زلزله' },
                      ] as Array<{ id: CrisisScenarioMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          setCrisisMode(m.id);
                          let headline = '';
                          onUpdateNetwork((draft) => {
                            headline = applyCrisisMode(draft, m.id).alertHeadline;
                          }, false);
                          onToast(headline || 'وضعیت بحران به‌روزرسانی شد');
                        }}
                        className={`px-2.5 py-1.5 rounded-lg font-bold border transition ${
                          crisisMode === m.id
                            ? m.id === 'normal'
                              ? 'bg-emerald-700 text-white border-emerald-800'
                              : 'bg-rose-700 text-white border-rose-800'
                            : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                {(crisisSnap.activeClosedByCrisis > 0 || crisisSnap.freeShelterLots > 0) && (
                  <div className="rounded-lg bg-rose-900 text-white px-2.5 py-1.5 text-[10px] font-bold flex flex-wrap gap-3">
                    <span>معابر مسدود بحران: {crisisSnap.activeClosedByCrisis}</span>
                    <span>پارکینگ‌های امن رایگان: {crisisSnap.freeShelterLots}</span>
                  </div>
                )}
              </div>

              {/* Phase BP: Non-Destructive What-If Policy Sandbox */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2 text-[10.5px]">
                <div className="font-extrabold text-indigo-950">آزمایشگاه «چه می‌شود اگر؟» (ارزیابی قبل/بعد بدون دستکاری نقشه)</div>
                <div className="flex flex-wrap items-center gap-3 text-[10px]">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={wiRemoveGates} onChange={(e) => setWiRemoveGates(e.target.checked)} />
                    حذف گیت‌های غیرمجاز
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={wiClearClinic} onChange={(e) => setWiClearClinic(e.target.checked)} />
                    رفع پارک دوبل درمانی
                  </label>
                  <label className="flex items-center gap-1">
                    افزایش ظرفیت پارکینگ:
                    <select
                      value={wiExpandCapPct}
                      onChange={(e) => setWiExpandCapPct(Number(e.target.value))}
                      className="rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-[10px]"
                    >
                      <option value={0}>۰٪</option>
                      <option value={15}>+۱۵٪</option>
                      <option value={30}>+۳۰٪</option>
                      <option value={50}>+۵۰٪</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                  <div className="rounded-lg bg-white border border-indigo-200 p-2">
                    <div className="text-[9px] text-slate-600">بهبود سرعت مؤثر</div>
                    <div className="font-extrabold text-emerald-700">
                      {whatIfRes.speedGainPct >= 0 ? '+' : ''}
                      {whatIfRes.speedGainPct}٪ ({whatIfRes.avgSpeedFactorBefore}→{whatIfRes.avgSpeedFactorAfter})
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-indigo-200 p-2">
                    <div className="text-[9px] text-slate-600">صرفه‌جویی آتش‌نشانی</div>
                    <div className="font-extrabold text-indigo-800">{whatIfRes.fireDelaySavedMin} د</div>
                  </div>
                  <div className="rounded-lg bg-white border border-indigo-200 p-2">
                    <div className="text-[9px] text-slate-600">معابر انسداد آمبولانس</div>
                    <div className="font-extrabold text-rose-700">
                      {whatIfRes.ambulanceBlockedBefore} → {whatIfRes.ambulanceBlockedAfter}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-indigo-200 p-2">
                    <div className="text-[9px] text-slate-600">اشغال میانگین پارکینگ</div>
                    <div className="font-extrabold text-teal-800">
                      {whatIfRes.avgOccupancyBeforePct}٪ → {whatIfRes.avgOccupancyAfterPct}٪
                    </div>
                  </div>
                </div>
              </div>

              {/* Phase BL: Executive Exports (Excel UTF-8 BOM CSV + Printable Council PDF/HTML) */}
              <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                <button
                  onClick={() => {
                    downloadTextFile(`urban-friction-h${hour}.csv`, exportUrbanFrictionCsv(net, hour), 'text/csv;charset=utf-8');
                    onToast('خروجی اکسل (CSV) معارضات شهری دانلود شد');
                  }}
                  className="px-3 py-2 rounded-lg bg-orange-600 text-white font-bold hover:bg-orange-700"
                >
                  دانلود CSV معارضات
                </button>
                <button
                  onClick={() => {
                    downloadTextFile(`smart-parking-h${hour}.csv`, exportSmartParkingCsv(net, hour), 'text/csv;charset=utf-8');
                    onToast('خروجی اکسل (CSV) پارکینگ‌های هوشمند دانلود شد');
                  }}
                  className="px-3 py-2 rounded-lg bg-teal-700 text-white font-bold hover:bg-teal-800"
                >
                  دانلود CSV پارکینگ
                </button>
                <button
                  onClick={() => {
                    const html = buildFrictionAndParkingPrintHtml(net, hour, emergencyDelaySec);
                    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    window.open(url, '_blank', 'noopener');
                    setTimeout(() => URL.revokeObjectURL(url), 60_000);
                    onToast('گزارش چاپی شورای ترافیک (آماده چاپ / PDF) باز شد');
                  }}
                  className="px-3 py-2 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                >
                  گزارش چاپی / PDF
                </button>
                <button
                  onClick={() => {
                    const digest = buildWeeklyHotspotDigest(net, hour, emergencyDelaySec);
                    const html = buildHotspotDigestPrintHtml(digest);
                    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    window.open(url, '_blank', 'noopener');
                    setTimeout(() => URL.revokeObjectURL(url), 60_000);
                    onToast(`گزارش هفتگی نقاط داغ (${digest.topCorridors.length} کریدور) باز شد`);
                  }}
                  className="px-3 py-2 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800"
                >
                  نقاط داغ هفتگی (PDF)
                </button>
                <button
                  onClick={() => {
                    const digest = buildWeeklyHotspotDigest(net, hour, emergencyDelaySec);
                    downloadTextFile(`hotspot-digest-h${hour}.json`, JSON.stringify(digest, null, 2), 'application/json');
                    onToast('فایل JSON نقاط داغ هفتگی دانلود شد');
                  }}
                  className="px-3 py-2 rounded-lg bg-indigo-100 text-indigo-900 font-bold border border-indigo-300 hover:bg-indigo-200"
                >
                  JSON نقاط داغ
                </button>
              </div>

              {audit.recommendations.length === 0 ? (
                <div className="text-center py-6 text-emerald-700 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> هیچ معارضه فعالی برای ممیزی یافت نشد.
                </div>
              ) : (
                <div className="space-y-2">
                  {audit.recommendations.map((rec) => (
                    <div key={rec.caseId} className="rounded-xl border border-slate-200 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900 flex items-center gap-1">
                          <AlertTriangle className={`w-3.5 h-3.5 ${rec.priority === 'critical' ? 'text-rose-600' : 'text-amber-600'}`} />
                          {rec.title} ({rec.edgeName})
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold ${rec.priority === 'critical' ? 'bg-rose-100 text-rose-900' : 'bg-amber-100 text-amber-900'}`}>
                          متولی: {rec.agency}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-700">راهکار اجرایی: {rec.action}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'parking' && (() => {
            const totalCap = parkingFacilities.reduce((s, f) => s + f.totalSpaces, 0);
            const totalFree = parkingFacilities.reduce((s, f) => s + f.availableSpaces, 0);
            const totalRes = parkingFacilities.reduce((s, f) => s + f.reservedSpaces, 0);
            const avgOcc = totalCap > 0 ? Math.round(((totalCap - totalFree) / totalCap) * 100) : 0;
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-teal-50 border border-teal-200 p-2">
                    <div className="text-[9.5px] text-teal-900">ظرفیت کل پارکینگ‌ها</div>
                    <div className="text-base font-extrabold text-teal-950">{totalCap}</div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                    <div className="text-[9.5px] text-emerald-900">جای خالی آزاد (ساعت {hour})</div>
                    <div className="text-base font-extrabold text-emerald-950">{totalFree}</div>
                  </div>
                  <div className="rounded-xl bg-sky-50 border border-sky-200 p-2">
                    <div className="text-[9.5px] text-sky-900">رزروهای فعال</div>
                    <div className="text-base font-extrabold text-sky-950">{totalRes}</div>
                  </div>
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-2">
                    <div className="text-[9.5px] text-amber-900">میانگین اشغال</div>
                    <div className="text-base font-extrabold text-amber-950">{avgOcc}%</div>
                  </div>
                </div>

                {/* Municipal creation form */}
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 space-y-2 text-[10.5px]">
                  <div className="font-extrabold text-teal-950">ثبت پارکینگ هوشمند جدید (نمایش زنده روی نقشه و مسیریاب)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input value={pkName} onChange={(e) => setPkName(e.target.value)} placeholder="نام پارکینگ (مثلاً طبقاتی کریم‌خان)..." className="rounded-lg border border-teal-300 bg-white px-2.5 py-2" />
                    <select value={pkKind} onChange={(e) => setPkKind(e.target.value as ParkingKind)} className="rounded-lg border border-teal-300 bg-white px-2 py-2">
                      <option value="multistory">طبقاتی</option>
                      <option value="underground">زیرزمینی / اقماری</option>
                      <option value="surface_lot">سطحی محصور</option>
                      <option value="park_and_ride">Park &amp; Ride مترو</option>
                      <option value="on_street_metered">حاشیه‌ای هوشمند</option>
                    </select>
                    <select value={pkEdgeId} onChange={(e) => setPkEdgeId(e.target.value)} className="rounded-lg border border-teal-300 bg-white px-2 py-2">
                      {edgeIds.slice(0, 60).map((eid) => (
                        <option key={eid} value={eid}>{net.edges[eid]?.name || eid}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 font-bold">
                      ظرفیت:
                      <input type="number" min={5} value={pkTotal} onChange={(e) => setPkTotal(Math.max(5, Number(e.target.value)))} className="w-16 rounded border px-1.5 py-1 text-center tabular-nums" />
                    </label>
                    <label className="flex items-center gap-1 font-bold">
                      تعرفه پایه (تومان/س):
                      <input type="number" step={1000} min={0} value={pkRate} onChange={(e) => setPkRate(Math.max(0, Number(e.target.value)))} className="w-20 rounded border px-1.5 py-1 text-center tabular-nums" />
                    </label>
                    <label className="flex items-center gap-1 font-bold">
                      سهمیه رزرو آنلاین: <b>{pkQuotaPct}%</b>
                      <input type="range" min={0} max={80} value={pkQuotaPct} onChange={(e) => setPkQuotaPct(Number(e.target.value))} className="w-20 studio-range" />
                    </label>
                    <label className="flex items-center gap-1 font-bold">
                      EV:
                      <input type="number" min={0} value={pkEv} onChange={(e) => setPkEv(Math.max(0, Number(e.target.value)))} className="w-12 rounded border px-1.5 py-1 text-center tabular-nums" />
                    </label>
                    <label className="flex items-center gap-1 font-bold">
                      <input type="checkbox" checked={pkDyn} onChange={(e) => setPkDyn(e.target.checked)} /> نرخ پویا
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={pkClinicLink} onChange={(e) => setPkClinicLink(e.target.value)} placeholder="اختیاری: اتصال به نام کلینیک/بیمارستان فاقد پارکینگ..." className="flex-1 min-w-[180px] rounded-lg border border-teal-300 bg-white px-2.5 py-1.5" />
                    {onRequestPickParkingPoint && (
                      <button
                        type="button"
                        onClick={onRequestPickParkingPoint}
                        className={`px-2.5 py-2 rounded-lg text-[10px] font-bold border ${pickedParkingPoint ? 'bg-emerald-100 border-emerald-400 text-emerald-900' : 'bg-white border-teal-300 text-teal-900'}`}
                      >
                        {pickedParkingPoint ? `📍 (${Math.round(pickedParkingPoint.x)}, ${Math.round(pickedParkingPoint.y)})` : '📍 انتخاب نقطه از نقشه'}
                      </button>
                    )}
                    {pickedParkingPoint && onClearPickedParkingPoint && (
                      <button type="button" onClick={onClearPickedParkingPoint} className="text-[10px] font-bold text-rose-700">حذف مختصات</button>
                    )}
                    <button onClick={handleAddParkingLot} className="px-3 py-2 rounded-lg bg-teal-700 text-white font-bold flex items-center gap-1">
                      <Plus className="w-3.5 h-3.5" /> ثبت پارکینگ
                    </button>
                  </div>
                </div>

                {parkingFacilities.length === 0 ? (
                  <div className="text-center py-6 text-slate-500 border border-dashed border-slate-300 rounded-xl">
                    هنوز پارکینگی ثبت نشده است. دکمه «🅿️ پارکینگ» در هدر را بزنید یا مورد جدید بسازید.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {parkingFacilities.map((f) => (
                      <div key={f.id} className="rounded-xl border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded text-white text-[9px] ${f.status === 'full' ? 'bg-rose-600' : f.status === 'limited' ? 'bg-amber-600' : 'bg-teal-600'}`}>
                              P {f.availableSpaces}/{f.totalSpaces}
                            </span>
                            <span className="truncate">{f.name}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-600">
                            تعرفه فعلی: <b>{f.effectiveHourlyRateToman.toLocaleString('fa-IR')} تومان</b>
                            {f.surgeActive && ' (نرخ پیک)'} · سهمیه آنلاین: {f.onlineReservableLeft}/{f.onlineReservationCap} · EV: {f.evChargers}
                            {f.linkedClinicTitle ? ` · متصل به: ${f.linkedClinicTitle}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {f.edgeId && (
                            <button onClick={() => { onFocusEdge?.(f.edgeId!); onClose(); }} className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200" title="نمایش روی نقشه">
                              <MapPin className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {f.source === 'smart_lot' && (
                            <button onClick={() => onUpdateNetwork((d) => { delete d.smartParkingLots?.[f.id]; }, true)} className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {tab === 'tow_crane' && (() => {
            const cranePlan = estimateCraneOperation(net, {
              loadWeightTon: craneWeightT,
              liftRadiusM: craneRadiusM,
              liftHeightM: 12,
              transportHeightM: craneTransportH,
              nightShifts: craneShifts,
              escortVehicles: craneWeightT >= 25 ? 2 : 1,
              edgeId: towEdgeId || edgeIds[0] || '',
            });
            const filteredTow = towSearchPlate.trim()
              ? lookupImpoundedCarByPlate(towRecords, towSearchPlate)
              : towRecords;
            return (
              <div className="space-y-3 text-[11px]">
                {/* Tow-Away Zone & Impound Lot Enforcement */}
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 space-y-2">
                  <div className="font-extrabold text-rose-950">سامانه تابلو «حمل با جرثقیل» و انتقال خودرو به پارکینگ توقیفی</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      value={towPlate}
                      onChange={(e) => setTowPlate(e.target.value)}
                      placeholder="شماره پلاک (مثلاً ۶۲ب۳۱۴-۶۳)"
                      className="rounded-lg border border-rose-300 bg-white px-2.5 py-2 font-bold"
                    />
                    <select
                      value={towEdgeId}
                      onChange={(e) => setTowEdgeId(e.target.value)}
                      className="rounded-lg border border-rose-300 bg-white px-2 py-2"
                    >
                      {edgeIds.map((id) => (
                        <option key={id} value={id}>{net.edges[id]?.name || id}</option>
                      ))}
                    </select>
                    <select
                      value={towReason}
                      onChange={(e) => setTowReason(e.target.value as TowViolationReason)}
                      className="rounded-lg border border-rose-300 bg-white px-2 py-2"
                    >
                      {(Object.keys(TOW_REASON_LABEL) as TowViolationReason[]).map((rk) => (
                        <option key={rk} value={rk}>{TOW_REASON_LABEL[rk]}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[10px]">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={towPhotoOk} onChange={(e) => setTowPhotoOk(e.target.checked)} />
                      عکس مستند پیش از حمل ثبت شده (الزامی)
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={towOwnerBack} onChange={(e) => setTowOwnerBack(e.target.checked)} />
                      مالک پیش از حرکت جرثقیل رسید (تخفیف ۵۰٪ هزینه حمل)
                    </label>
                    <button
                      onClick={() => {
                        const res = createTowAwayCase(net, {
                          plate: towPlate,
                          edgeId: towEdgeId || edgeIds[0] || '',
                          reason: towReason,
                          photoEvidenceAttached: towPhotoOk,
                          ownerArrivedBeforeDeparture: towOwnerBack,
                        });
                        if (!res.ok) return onToast(res.error);
                        saveTow([res.record, ...towRecords]);
                        fetch('/api/tow-away', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify(res.record),
                        }).catch(() => {});
                        onToast(`قبض ${res.record.releaseCode} ثبت شد — مقصد: ${res.record.impoundLotName}`);
                      }}
                      className="mr-auto px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold"
                    >
                      ثبت انتقال / قلاب‌زدن
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-rose-200">
                    <input
                      value={towSearchPlate}
                      onChange={(e) => setTowSearchPlate(e.target.value)}
                      placeholder="استعلام شهروندی «خودرویم کجاست؟» با پلاک..."
                      className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <span className="text-[10px] text-slate-600">{filteredTow.length} پرونده</span>
                  </div>
                  {filteredTow.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto studio-scroll">
                      {filteredTow.map((r) => (
                        <div key={r.id} className="rounded-lg bg-white border border-rose-200 p-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                          <div>
                            <div className="font-extrabold text-slate-900">
                              پلاک {r.plate} · {r.releaseCode} · {r.status === 'released_on_scene' ? 'آزادشده در محل' : r.status === 'released_paid' ? 'ترخیص‌شده' : 'منتقل به توقیفگاه'}
                            </div>
                            <div className="text-slate-600">
                              {r.impoundLotName} · مبلغ کل: <b>{r.totalDueToman.toLocaleString('fa-IR')} تومان</b> (جریمه {r.baseFineToman.toLocaleString('fa-IR')} + حمل {r.towFeeToman.toLocaleString('fa-IR')} + پارکینگ {r.storageFeeToman.toLocaleString('fa-IR')})
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            {r.status === 'impounded' && (
                              <button
                                onClick={() => {
                                  saveTow(towRecords.map((x) => (x.id === r.id ? { ...x, status: 'released_paid' } : x)));
                                  fetch(`/api/tow-away/${encodeURIComponent(r.id)}/release`, { method: 'POST' }).catch(() => {});
                                  onToast(`خودرو ${r.plate} از توقیفگاه ترخیص شد`);
                                }}
                                className="px-2 py-1 rounded bg-emerald-700 text-white font-bold"
                              >
                                پرداخت و ترخیص
                              </button>
                            )}
                            <button
                              onClick={() => {
                                const html = buildTowReceiptPrintHtml(r);
                                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                                const url = URL.createObjectURL(blob);
                                window.open(url, '_blank', 'noopener');
                                setTimeout(() => URL.revokeObjectURL(url), 60_000);
                              }}
                              className="px-2 py-1 rounded bg-slate-900 text-white font-bold"
                            >
                              چاپ قبض
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Heavy-Lift Crane Logistics Planner */}
                <div className="rounded-xl border border-amber-300 bg-amber-50/50 p-3 space-y-2">
                  <div className="font-extrabold text-amber-950">برنامه‌ریز حمل و نصب با جرثقیل سنگین (پل عابر / بیلبورد / تلویزیون شهری)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <label>وزن بار (تن)<input type="number" min={1} max={120} value={craneWeightT} onChange={(e) => setCraneWeightT(Math.max(1, Number(e.target.value) || 1))} className="w-full mt-0.5 rounded border border-amber-300 bg-white px-2 py-1" /></label>
                    <label>شعاع کار (متر)<input type="number" min={4} max={50} value={craneRadiusM} onChange={(e) => setCraneRadiusM(Math.max(4, Number(e.target.value) || 4))} className="w-full mt-0.5 rounded border border-amber-300 bg-white px-2 py-1" /></label>
                    <label>ارتفاع بار روی تریلی (m)<input type="number" step={0.1} min={2} max={7} value={craneTransportH} onChange={(e) => setCraneTransportH(Math.max(2, Number(e.target.value) || 4))} className="w-full mt-0.5 rounded border border-amber-300 bg-white px-2 py-1" /></label>
                    <label>تعداد شیفت شب<input type="number" min={1} max={10} value={craneShifts} onChange={(e) => setCraneShifts(Math.max(1, Number(e.target.value) || 1))} className="w-full mt-0.5 rounded border border-amber-300 bg-white px-2 py-1" /></label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg p-2 text-[10px]">
                    <div>
                      پیشنهاد: <b>جرثقیل {cranePlan.recommendedCraneTons} تن</b> · مسدودی جک‌ها: <b>{cranePlan.outriggerBlockedWidthM}m</b> · تریلی: <b>{cranePlan.trailerCount}</b> · تداخل ارتفاع مسیر: <b>{cranePlan.clearanceConflicts.length}</b> · برآورد کل: <b>{(cranePlan.estimatedCostToman / 1e6).toFixed(1)} م.ت</b>
                    </div>
                    <button
                      onClick={() => {
                        const target = towEdgeId || edgeIds[0];
                        if (!target) return;
                        const wz = buildCraneWorkZone(target, 20, 35, cranePlan);
                        onUpdateNetwork((d) => {
                          const ed = d.edges[target];
                          if (ed) ed.workZones = [...(ed.workZones ?? []), wz];
                        }, true);
                        onToast(`کارگاه شبانه جرثقیل ${cranePlan.recommendedCraneTons} تن روی معبر ثبت شد`);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      + ایجاد کارگاه جرثقیل روی نقشه
                    </button>
                  </div>
                </div>

                {/* Phase BV: Live Map-Placed Urban Structures (Pedestrian Overpass, Billboard, Urban LED Wall & Live VMS) */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-indigo-950">
                      سازه‌های شهری روی نقشه ({(net.urbanStructures ?? []).length}) — متصل به متره v3 و نمایشگر VMS زنده
                    </div>
                    <div className="flex flex-wrap gap-1 text-[9.5px]">
                      {(
                        [
                          { kind: 'ped_overpass', label: '+ پل عابر', areaM2: 70, clearanceM: 5.8, weightTon: 38, rev: 90e6, maint: 22e6, cost: 4200e6 },
                          { kind: 'billboard', label: '+ بیلبورد', areaM2: 24, clearanceM: 6.2, weightTon: 4, rev: 55e6, maint: 6e6, cost: 720e6 },
                          { kind: 'urban_led_wall', label: '+ تلویزیون LED', areaM2: 20, clearanceM: 6.5, weightTon: 3.5, rev: 180e6, maint: 32e6, cost: 2400e6 },
                          { kind: 'vms_sign', label: '+ تابلوی VMS زنده', areaM2: 12, clearanceM: 6.2, weightTon: 2.5, rev: 0, maint: 8e6, cost: 550e6 },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.kind}
                          onClick={() => {
                            const target = towEdgeId || edgeIds[0];
                            if (!target) return;
                            const st: UrbanStructureAsset = {
                              id: `st_${Date.now().toString(36)}_${preset.kind.slice(0, 3)}`,
                              kind: preset.kind,
                              title: `${preset.label.replace('+ ', '')} — ${net.edges[target]?.name || target}`,
                              edgeId: target,
                              areaM2: preset.areaM2,
                              clearanceM: preset.clearanceM,
                              weightTon: preset.weightTon,
                              hasEscalator: preset.kind === 'ped_overpass',
                              escalatorOperational: preset.kind === 'ped_overpass',
                              nightBrightnessPct: preset.kind === 'urban_led_wall' ? 30 : undefined,
                              distanceToSignalM: preset.kind === 'billboard' || preset.kind === 'urban_led_wall' ? 50 : undefined,
                              monthlyAdRevenueToman: preset.rev,
                              monthlyPowerMaintToman: preset.maint,
                              installCostToman: preset.cost,
                            };
                            onUpdateNetwork((d) => {
                              d.urbanStructures = [...(d.urbanStructures ?? []), st];
                            }, true);
                            fetch('/api/urban-structures', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(st),
                            }).catch(() => {});
                            onToast(`${st.title} روی نقشه و فهرست‌بهای v3 اضافه شد`);
                          }}
                          className="px-2 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {(net.urbanStructures ?? []).length === 0 ? (
                    <div className="text-[10px] text-slate-600 bg-white rounded-lg border border-dashed border-indigo-200 p-2">
                      هنوز سازه‌ای روی نقشه ثبت نشده است. با دکمه‌های بالا پل عابر، بیلبورد، تلویزیون LED یا تابلوی پیام‌متغیر VMS زنده را روی معبر انتخاب‌شده اضافه کنید.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(net.urbanStructures ?? []).map((st) => {
                        const a = auditUrbanStructure(st);
                        return (
                          <div key={st.id} className="rounded-lg bg-white border border-indigo-200 p-2 space-y-1 text-[10px]">
                            <div className="flex items-center justify-between gap-1">
                              <div className="font-extrabold text-slate-900 truncate">{a.title}</div>
                              <div className="flex items-center gap-1 shrink-0">
                                {st.kind === 'ped_overpass' && st.hasEscalator && (
                                  <button
                                    onClick={() => {
                                      const nextState = st.escalatorOperational === false;
                                      onUpdateNetwork((d) => {
                                        const item = d.urbanStructures?.find((x) => x.id === st.id);
                                        if (item) item.escalatorOperational = nextState;
                                      }, false);
                                      fetch(`/api/urban-structures/${encodeURIComponent(st.id)}`, {
                                        method: 'PATCH',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ escalatorOperational: nextState }),
                                      }).catch(() => {});
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                      st.escalatorOperational === false ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {st.escalatorOperational === false ? 'پله‌برقی خراب' : 'پله‌برقی سالم'}
                                  </button>
                                )}
                                <button
                                  onClick={() => { onFocusEdge?.(st.edgeId); onClose(); }}
                                  className="p-1 rounded bg-slate-100 hover:bg-slate-200"
                                  title="نمایش روی نقشه"
                                >
                                  <MapPin className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => {
                                    onUpdateNetwork((d) => {
                                      d.urbanStructures = (d.urbanStructures ?? []).filter((x) => x.id !== st.id);
                                    }, true);
                                    fetch(`/api/urban-structures/${encodeURIComponent(st.id)}`, { method: 'DELETE' }).catch(() => {});
                                  }}
                                  className="p-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            <div className="text-emerald-800">
                              سود خالص سالانه: <b>{(a.annualNetRoiToman / 1e6).toFixed(0)} م.ت</b>
                              {a.paybackYears ? ` · بازگشت سرمایه: ${a.paybackYears} سال` : ''}
                            </div>
                            {a.warnings.map((w, i) => (
                              <div key={i} className="text-rose-700">⚠️ {w}</div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {tab === 'events' && (() => {
            const events = net.scheduledEvents ?? [];
            const workEdgeSet = new Set(
              Object.values(net.edges).filter((e) => (e.workZones?.length ?? 0) > 0).map((e) => e.id),
            );
            const transitEdgeSet = new Set<string>(
              Object.values(net.transitRoutes ?? {}).flatMap((r) => r.edgeIds ?? []),
            );
            const nowDt = new Date();
            const APPROVAL_META: Record<EventApprovalState, { label: string; cls: string; next?: EventApprovalState }> = {
              draft: { label: 'پیش‌نویس', cls: 'bg-slate-100 text-slate-700 border-slate-300', next: 'engineering_ok' },
              engineering_ok: { label: 'تأیید مهندسی', cls: 'bg-sky-100 text-sky-900 border-sky-300', next: 'police_ok' },
              police_ok: { label: 'تأیید پلیس راهور', cls: 'bg-amber-100 text-amber-900 border-amber-300', next: 'published' },
              published: { label: 'منتشرشده روی VMS و مسیریاب', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
            };
            const presets: Array<{ kind: ScheduledEventArchetype; label: string }> = [
              { kind: 'static_road_closure', label: '+ بازار هفتگی / عید فطر' },
              { kind: 'pedestrian_surge', label: '+ شب‌بازار پیاده‌راه' },
              { kind: 'directional_plan', label: '+ نماز جمعه مصلا' },
              { kind: 'moving_procession', label: '+ دسته محرم (موجی)' },
              { kind: 'seasonal_override', label: '+ طرح عید نوروز' },
              { kind: 'promo_cultural_zone', label: '+ فرهنگی / تبلیغاتی' },
              { kind: 'reversible_tidal', label: '+ لاین معکوس (Tidal)' },
            ];

            return (
              <div className="space-y-3 text-xs">
                {/* Phase CA: Unplanned Emergency Override, Temporary Detour & Atomic Rollback */}
                {(() => {
                  const overrides = net.emergencyOverrides ?? [];
                  const wzEst = estimateWorkZoneEquipment({
                    taskKind: wzTask,
                    lengthM: wzLenM,
                    widthM: wzWidthM,
                    approachSpeedKmh: wzSpeedKmh,
                    durationDays: wzDays,
                    isNightWork: wzNight,
                  });
                  return (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2.5">
                      <div className="font-extrabold text-rose-950">
                        ⚡ انسداد پیش‌بینی‌نشده / حادثه فوری، مسیر موقت و بازگشت اتمیک به حالت قبل ({overrides.filter((x) => x.status !== 'reverted').length} فعال)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5 text-[10px]">
                        <select value={emgKind} onChange={(e) => setEmgKind(e.target.value as EmergencyOverrideKind)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                          {(Object.keys(EMERGENCY_KIND_META) as EmergencyOverrideKind[]).map((k) => (
                            <option key={k} value={k}>{EMERGENCY_KIND_META[k].label}</option>
                          ))}
                        </select>
                        <select value={emgEdgeId || edgeIds[0] || ''} onChange={(e) => setEmgEdgeId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                          {edgeIds.slice(0, 60).map((eid) => (
                            <option key={eid} value={eid}>{net.edges[eid]?.name || eid}</option>
                          ))}
                        </select>
                        <input value={emgTitle} onChange={(e) => setEmgTitle(e.target.value)} placeholder="شرح کوتاه (در حالت امنیتی مخفی)" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5" />
                        <label className="flex items-center gap-1 bg-white rounded-lg border border-slate-300 px-2 py-1 font-bold">
                          مدت (ساعت):
                          <input type="number" min={1} max={168} value={emgHours} onChange={(e) => setEmgHours(Math.max(1, Number(e.target.value) || 2))} className="w-12 text-center outline-none" />
                        </label>
                        <button
                          onClick={() => {
                            const target = emgEdgeId || edgeIds[0];
                            if (!target) return;
                            let createdId = '';
                            let payload: Record<string, unknown> = {};
                            onUpdateNetwork((d) => {
                              const rec = applyEmergencyOverride(d, {
                                kind: emgKind,
                                title: emgTitle || EMERGENCY_KIND_META[emgKind].label,
                                closedEdgeIds: [target],
                                durationHours: emgHours,
                                workLengthM: wzLenM,
                              });
                              createdId = rec.id;
                              payload = { ...rec };
                            }, true);
                            fetch('/api/emergency-overrides', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(payload),
                            }).catch(() => {});
                            publishLiveNavEvent({
                              kind: 'emergency_applied',
                              edgeIds: [target],
                              priority: EMERGENCY_KIND_META[emgKind].defaultPriority,
                              confidential: emgKind === 'security_assembly',
                              message: `انسداد فوری: ${emgTitle || EMERGENCY_KIND_META[emgKind].label}`,
                            });
                            setEmgTitle('');
                            onToast(`انسداد فوری ثبت شد (${createdId}) — مسیر جایگزین و اسنپ‌شات بازگشت فعال است`, 'ok');
                          }}
                          className="rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold px-2 py-1.5"
                        >
                          اعمال انسداد فوری
                        </button>
                      </div>

                      {overrides.slice(0, 4).map((ov) => (
                        <div key={ov.id} className="rounded-lg bg-white border border-rose-200 p-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                          <div className="min-w-0">
                            <div className="font-extrabold text-slate-900">
                              <span className="px-1.5 py-0.5 rounded text-white text-[9px] ml-1" style={{ backgroundColor: EMERGENCY_KIND_META[ov.kind].color }}>{ov.priority}</span>
                              {ov.title}
                              {ov.confidential && <span className="mr-1 px-1 rounded bg-purple-100 text-purple-900 text-[9px]">علت محرمانه در VMS</span>}
                            </div>
                            <div className="text-slate-600 mt-0.5">
                              وضعیت: <b>{ov.status === 'active' ? 'مسدود' : ov.status === 'staged_reopen' ? 'بازگشایی مرحله‌ای' : 'بازگردانده‌شده به حالت قبل'}</b>
                              {' · '}معابر جایگزین: <b>{ov.detourEdgeIds.length}</b>
                              {ov.suspendedEventIds.length > 0 ? ` · رویداد معلق‌شده: ${ov.suspendedEventIds.length}` : ''}
                            </div>
                          </div>
                          {ov.status !== 'reverted' && (
                            <div className="flex flex-wrap gap-1 shrink-0 text-[9.5px]">
                              <button
                                onClick={() => {
                                  onUpdateNetwork((d) => { extendEmergencyOverride(d, ov.id, 2); }, false);
                                  fetch(`/api/emergency-overrides/${encodeURIComponent(ov.id)}/extend`, {
                                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ addHours: 2 }),
                                  }).catch(() => {});
                                  onToast('بازه انسداد ۲ ساعت تمدید شد');
                                }}
                                className="px-2 py-1 rounded bg-slate-100 border border-slate-300 font-bold"
                              >
                                +۲ ساعت
                              </button>
                              <button
                                onClick={() => {
                                  onUpdateNetwork((d) => { stageReopenEmergencyOverride(d, ov.id); }, true);
                                  onToast('بازگشایی مرحله‌ای با سقف سرعت ۳۰ km/h انجام شد');
                                }}
                                className="px-2 py-1 rounded bg-amber-100 text-amber-950 border border-amber-300 font-bold"
                              >
                                بازگشایی مرحله‌ای
                              </button>
                              <button
                                onClick={() => {
                                  onUpdateNetwork((d) => { revertEmergencyOverride(d, ov.id); }, true);
                                  fetch(`/api/emergency-overrides/${encodeURIComponent(ov.id)}/revert`, { method: 'POST' }).catch(() => {});
                                  publishLiveNavEvent({
                                    kind: 'emergency_reverted',
                                    edgeIds: ov.closedEdgeIds,
                                    priority: 'P1',
                                    message: 'محدودیت موقت پایان یافت و مسیر بازگشایی شد.',
                                  });
                                  onToast('معابر دقیقاً به وضعیت قبل از انسداد بازگردانده شدند', 'ok');
                                }}
                                className="px-2 py-1 rounded bg-emerald-700 text-white font-bold"
                              >
                                بازگشت اتمیک
                              </button>
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Meterage-Based Work-Zone / Excavation / Painting / New Jersey Estimator */}
                      <div className="rounded-lg bg-white border border-amber-300 p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-extrabold text-amber-950 text-[10.5px]">
                            برآورد خودکار تجهیزات ترافیکی بر اساس متراژ (حفاری، روکش آسفالت، خط‌کشی و نیوجرسی)
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[9.5px]">
                            <button
                              onClick={() => {
                                const target = emgEdgeId || edgeIds[0];
                                if (!target) return;
                                const edgeObj = net.edges[target];
                                const html = buildWorkZonePermitPrintHtml(wzEst, {
                                  streetName: edgeObj?.name || target,
                                });
                                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                                const url = URL.createObjectURL(blob);
                                window.open(url, '_blank', 'noopener');
                                setTimeout(() => URL.revokeObjectURL(url), 60_000);
                                onToast('برگه مجوز ایمنی کارگاه برای چاپ باز شد', 'ok');
                              }}
                              className="px-2 py-1 rounded bg-slate-900 text-white font-bold"
                            >
                              🖨 چاپ مجوز ایمنی حفاری
                            </button>
                            <button
                              onClick={() => {
                                const target = emgEdgeId || edgeIds[0];
                                if (!target) return;
                                onUpdateNetwork((d) => {
                                  const eObj = d.edges[target];
                                  if (!eObj) return;
                                  eObj.workZones = [
                                    ...(eObj.workZones ?? []),
                                    {
                                      id: `wz_${Date.now().toString(36)}`,
                                      startM: 10,
                                      endM: 10 + wzLenM,
                                      anchor: 'right_curb',
                                      offsetFromAnchorM: 0,
                                      blockedWidthM: wzWidthM,
                                      taperInM: wzEst.taperLengthM,
                                      taperOutM: Math.round(wzEst.taperLengthM * 0.5),
                                      barrier: wzTask === 'road_painting' ? 'cones' : 'new_jersey',
                                      enabled: true,
                                      label: wzTask === 'road_painting' ? 'خط‌کشی موقت' : wzTask === 'asphalt_paving' ? 'روکش آسفالت' : 'حفاری تأسیسات',
                                    },
                                  ];
                                }, true);
                                publishLiveNavEvent({
                                  kind: 'work_zone_added',
                                  edgeIds: [target],
                                  priority: 'P1',
                                  message: `کارگاه عمرانی (${wzLenM}m) روی ${net.edges[target]?.name || target} ثبت شد`,
                                });
                                onToast('کارگاه روی نقشه و فهرست‌بهای BOQ v3 ثبت شد', 'ok');
                              }}
                              className="px-2 py-1 rounded bg-amber-600 text-white font-bold"
                            >
                              + ایجاد کارگاه روی نقشه
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 text-[9.5px]">
                          <select value={wzTask} onChange={(e) => setWzTask(e.target.value as WorkZoneTaskKind)} className="rounded border border-slate-300 bg-white px-1.5 py-1 font-bold">
                            <option value="excavation_trench">حفاری و ترانشه</option>
                            <option value="asphalt_paving">روکش آسفالت</option>
                            <option value="road_painting">خط‌کشی و رنگ‌آمیزی</option>
                            <option value="utility_manhole">عملیات دریچه/کابل</option>
                          </select>
                          <label className="flex items-center justify-between gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-1">طول(m)<input type="number" min={5} value={wzLenM} onChange={(e) => setWzLenM(Math.max(5, Number(e.target.value) || 5))} className="w-11 text-center bg-transparent font-bold" /></label>
                          <label className="flex items-center justify-between gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-1">عرض(m)<input type="number" step={0.5} min={1.5} value={wzWidthM} onChange={(e) => setWzWidthM(Math.max(1.5, Number(e.target.value) || 1.5))} className="w-10 text-center bg-transparent font-bold" /></label>
                          <label className="flex items-center justify-between gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-1">سرعت<input type="number" min={20} max={120} value={wzSpeedKmh} onChange={(e) => setWzSpeedKmh(Number(e.target.value) || 60)} className="w-10 text-center bg-transparent font-bold" /></label>
                          <label className="flex items-center justify-between gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-1">روز<input type="number" min={1} max={90} value={wzDays} onChange={(e) => setWzDays(Math.max(1, Number(e.target.value) || 1))} className="w-10 text-center bg-transparent font-bold" /></label>
                          <label className="flex items-center gap-1 justify-center bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-bold"><input type="checkbox" checked={wzNight} onChange={(e) => setWzNight(e.target.checked)} />شبانه</label>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[9.5px]">
                          <div className="rounded bg-amber-50 border border-amber-200 p-1.5">طول تیپر انتقال: <b>{wzEst.taperLengthM}m</b><br />بافر ایمنی: <b>{wzEst.bufferLengthM}m</b></div>
                          <div className="rounded bg-amber-50 border border-amber-200 p-1.5">نیوجرسی ۲متر: <b>{wzEst.newJerseyBarriers}</b> عدد<br />مخروط: <b>{wzEst.trafficCones}</b> عدد</div>
                          <div className="rounded bg-amber-50 border border-amber-200 p-1.5">چراغ چشمک‌زن: <b>{wzEst.flashingBeacons}</b><br />تابلو پیش‌آگاهی: <b>{wzEst.advanceWarningSigns + wzEst.detourDirectionSigns}</b></div>
                          <div className="rounded bg-amber-50 border border-amber-200 p-1.5">رنگ موقت: <b>{wzEst.estimatedPaintLiters} L</b><br />ترمیم آسفالت: <b>{wzEst.restorationAsphaltTons} تن</b></div>
                          <div className="rounded bg-slate-900 text-white p-1.5">پرچم‌دار/شیفت: <b>{wzEst.flaggersPerShift}</b><br />برآورد: <b>{(wzEst.estimatedCostToman / 1e6).toFixed(1)} م.ت</b></div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                  <div className="font-extrabold text-emerald-950">
                    تقویم یکپارچه رویدادهای زمان‌بندی‌شده و مناسبتی (بدون تخریب نقشه اصلی)
                  </div>
                  <div className="text-[10px] text-emerald-900">
                    قالب‌های آماده برای شیراز — پس از افزودن، روزهای هفته، تاریخ شمسی، استثناها، ساعت پاکسازی و جمع‌آوری را با تقویم شمسی تنظیم کنید.
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {presets.map((p) => (
                      <button
                        key={p.kind}
                        onClick={() => {
                          const targetIds = edgeIds.slice(0, p.kind === 'moving_procession' ? 4 : 2);
                          if (targetIds.length === 0) return;
                          const created = buildEventPreset(p.kind, targetIds);
                          onUpdateNetwork((d) => {
                            d.scheduledEvents = [created, ...(d.scheduledEvents ?? [])];
                          }, true);
                          setEditingEventId(created.id);
                          onToast(`رویداد «${created.title}» ایجاد شد`);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[10px]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {events.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-slate-500 text-[11px]">
                    هنوز رویداد زمان‌بندی‌شده یا مناسبتی تعریف نشده است. از دکمه‌های بالا یک قالب آماده انتخاب کنید.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {events.map((ev: ScheduledTrafficEvent) => {
                      const meta = EVENT_ARCHETYPE_META[ev.archetype];
                      const evalNow = evaluateEventAtDate(ev, nowDt);
                      const conf = checkScheduledEventConflicts(ev, events, workEdgeSet, transitEdgeSet);
                      const ap = APPROVAL_META[ev.approvalState];
                      const isEditing = editingEventId === ev.id;
                      return (
                        <div key={ev.id} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded text-white text-[9px] font-bold" style={{ backgroundColor: meta.color }}>
                                  {meta.shortTag}
                                </span>
                                <span className="font-extrabold text-slate-900">{ev.title}</span>
                                <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${ap.cls}`}>
                                  {ap.label}
                                </span>
                                {evalNow.phase !== 'inactive' && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
                                    ● {evalNow.phase === 'pre_clear' ? 'در حال پاکسازی' : evalNow.phase === 'teardown' ? 'در حال جمع‌آوری' : 'هم‌اکنون فعال'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[9.5px] text-slate-600 mt-0.5">
                                شروع: <b>{formatJalaliDisplay(ev.schedule.startJalali)}</b>
                                {ev.schedule.endJalali ? ` تا ${formatJalaliDisplay(ev.schedule.endJalali)}` : ''}
                                {' · '}ساعت: <b>{formatMinutesHHMM(ev.schedule.startMin)} تا {formatMinutesHHMM(ev.schedule.endMin)}</b>
                                {' · '}معابر: <b>{ev.edgeIds.length}</b> · کریدور امدادی: <b>{ev.emergencyCorridorM}m</b>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0 text-[9.5px]">
                              {ap.next && (
                                <button
                                  onClick={() =>
                                    onUpdateNetwork((d) => {
                                      const item = d.scheduledEvents?.find((x) => x.id === ev.id);
                                      if (item) item.approvalState = ap.next!;
                                    }, true)
                                  }
                                  className="px-2 py-1 rounded-lg bg-slate-900 text-white font-bold"
                                >
                                  ارتقا ← {APPROVAL_META[ap.next].label}
                                </button>
                              )}
                              <button
                                onClick={() => setEditingEventId(isEditing ? null : ev.id)}
                                className="px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 font-bold"
                              >
                                {isEditing ? 'بستن تقویم' : 'ویرایش تقویم'}
                              </button>
                              <button
                                onClick={() => { if (ev.edgeIds[0]) { onFocusEdge?.(ev.edgeIds[0]); onClose(); } }}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
                                title="نمایش روی نقشه"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  onUpdateNetwork((d) => {
                                    d.scheduledEvents = (d.scheduledEvents ?? []).filter((x) => x.id !== ev.id);
                                  }, true)
                                }
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Equipment & Conflict Checker */}
                          <div className="flex flex-wrap items-center gap-2 text-[9.5px]">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold">
                              تجهیزات پیشنهادی: {conf.requiredCones} مخروط · {conf.requiredBarriers} مانع · {conf.requiredWarningSigns} تابلو انحراف
                            </span>
                            {conf.severity === 'ok' ? (
                              <span className="text-emerald-700 font-bold">✓ بدون تداخل زمانی، کارگاهی و امدادی</span>
                            ) : (
                              conf.issues.map((iss, i) => (
                                <span key={i} className={conf.severity === 'critical' ? 'text-rose-700 font-bold' : 'text-amber-800 font-bold'}>
                                  ⚠️ {iss}
                                </span>
                              ))
                            )}
                          </div>

                          {isEditing && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                                <input
                                  value={ev.title}
                                  onChange={(e) =>
                                    onUpdateNetwork((d) => {
                                      const item = d.scheduledEvents?.find((x) => x.id === ev.id);
                                      if (item) item.title = e.target.value;
                                    }, false)
                                  }
                                  placeholder="عنوان رویداد"
                                  className="rounded-lg border border-slate-300 px-2 py-1 font-bold"
                                />
                                <label className="flex items-center gap-1.5 text-[9.5px] font-bold">
                                  کریدور امدادی (متر):
                                  <input
                                    type="number"
                                    step={0.1}
                                    min={2}
                                    max={8}
                                    value={ev.emergencyCorridorM}
                                    onChange={(e) =>
                                      onUpdateNetwork((d) => {
                                        const item = d.scheduledEvents?.find((x) => x.id === ev.id);
                                        if (item) item.emergencyCorridorM = Number(e.target.value) || 3.5;
                                      }, false)
                                    }
                                    className="w-16 rounded border border-slate-300 px-1.5 py-1"
                                  />
                                </label>
                                <select
                                  value={ev.classification}
                                  onChange={(e) =>
                                    onUpdateNetwork((d) => {
                                      const item = d.scheduledEvents?.find((x) => x.id === ev.id);
                                      if (item) item.classification = e.target.value as ScheduledTrafficEvent['classification'];
                                    }, false)
                                  }
                                  className="rounded-lg border border-slate-300 px-2 py-1 font-bold bg-white"
                                >
                                  <option value="public">سطح دسترسی: عمومی</option>
                                  <option value="internal_shared">سطح دسترسی: داخلی مشترک</option>
                                  <option value="restricted_org">سطح دسترسی: محدود به واحد</option>
                                </select>
                              </div>
                              <JalaliSchedulePicker
                                value={ev.schedule}
                                onChange={(nextRule) =>
                                  onUpdateNetwork((d) => {
                                    const item = d.scheduledEvents?.find((x) => x.id === ev.id);
                                    if (item) item.schedule = nextRule;
                                  }, true)
                                }
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {tab === 'materials_drainage' && (
            <MaterialsDrainageTab
              net={net}
              edgeIds={edgeIds}
              onUpdateNetwork={onUpdateNetwork}
              onFocusEdge={onFocusEdge}
              onToast={onToast}
            />
          )}

          {tab === 'fire_dispatch' && (
            <FireResponseTab
              net={net}
              edgeIds={edgeIds}
              onSpawnEmergency={onSpawnEmergency}
              onToast={onToast}
            />
          )}

          {tab === 'ems_dispatch' && (
            <EmsResponseTab
              net={net}
              edgeIds={edgeIds}
              onSpawnEmergency={onSpawnEmergency}
              onToast={onToast}
            />
          )}

          {tab === 'crisis_media' && (
            <CrisisMediaTab
              net={net}
              edgeIds={edgeIds}
              onToast={onToast}
            />
          )}
        </div>
      </div>
    </div>
  );
};
