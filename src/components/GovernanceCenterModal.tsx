import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Lock,
  MapPin,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatJalaliDisplay,
  gregorianToJalali,
} from '../sim/scheduledEvents';
import { InterAgencyWorkflowTab } from './InterAgencyWorkflowTab';
import { PropertyViolationsTab } from './PropertyViolationsTab';
import {
  CLASSIFICATION_META,
  addJalaliMonths,
  computeJalaliSubscriptionQuote,
  evaluateTeamAccess,
  redactPlateAndPhone,
  seedDefaultTeams,
  type AnonymizationMode,
  type BillingCycle,
  type DataClassification,
  type OrgTeam,
  type ResourceShareGrant,
  type SharePermission,
  type SubscriptionScope,
} from '../sim/teamAccess';
import {
  commitMapSnapshot,
  diffSnapshotAgainstNetwork,
  exportMapDiffReportCsv,
  restoreMapSnapshot,
  revertEntityFromSnapshot,
  type MapSnapshot,
} from '../sim/mapDiff';
import {
  SAAS_FEATURES,
  SUBSCRIPTION_PLANS,
  allocateUserSeat,
  attemptUserLogin,
  createDemoLicensingState,
  estimateTenantAnnualRevenue,
  getOrgSeatUsage,
  resolveEffectiveFeatures,
  type LicensingStoreState,
  type SaaSFeatureId,
} from '../sim/licensingEngine';
import {
  appendAnprAudit,
  computeWatchTrajectory,
  createStolenVehicleWatchCase,
  getAnonymizedAnprSummary,
  purgeExpiredAnprHits,
  reviewAnprHit,
  seedDemoAnprWatch,
  updateWatchCaseStatus,
} from '../sim/anprWatch';
import {
  CRASH_CAUSE_LABELS,
  CRASH_COLLISION_LABELS,
  CRASH_LIGHTING_LABELS,
  CRASH_SOURCE_META,
  computeWeightedCrashSummary,
  exportCrashesCsv,
  filterCrashesBySource,
  mergeCrowdClustersAsNonCroquisCrashes,
  registerCrashRecord,
  type CrashSourceFilter,
} from '../sim/crashRegistry';
import {
  CITY_PACKS,
  ORG_CAPABILITY_LABELS,
  ORG_ROLES,
  ORG_ROLE_ORDER,
  UI_VIEW_LEVEL_META,
  canViewAnprWatch,
  getActiveOrgRole,
  getActiveViewLevel,
  hasCapability,
  summarizeCityPackDiff,
  switchCityPack,
  switchOrgRole,
  toggleCityPackStatus,
  type OrgCapability,
} from '../sim/orgRbac';
import { buildCityPackGtfsZipBytes, loadCityPackStarterTemplate } from '../sim/cityPackCatalogs';
import { triggerBinaryDownload } from '../sim/zipWriter';
import { buildCommissionDossierHtml } from '../sim/commissionReport';
import { downloadTextFile } from '../sim/safety';
import type {
  CrashCause,
  CrashCollisionType,
  CrashLightingKind,
  CrashSeverity,
  CrashSourceKind,
  ShirazNetwork,
  UiViewLevel,
} from '../sim/types';

export interface GovernanceCenterModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  selectedEdgeId: string | null;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint: (x: number, y: number) => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

type TabId = 'org_city' | 'crashes' | 'anpr' | 'matrix' | 'map_diff' | 'licensing' | 'teams_acl' | 'interagency' | 'properties';

const ALL_CAPS: OrgCapability[] = [
  'view_all',
  'approve_changes',
  'edit_roads',
  'edit_rail',
  'edit_passenger',
  'edit_freight',
  'edit_safety',
  'edit_studies',
  'register_police_crash',
  'view_anpr_watch',
  'manage_citypack',
  'submit_crowd_report',
];

export const GovernanceCenterModal: React.FC<GovernanceCenterModalProps> = ({
  open,
  onClose,
  net,
  selectedEdgeId,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
}) => {
  const [tab, setTab] = useState<TabId>('org_city');

  // Crash registry state
  const [crashFilter, setCrashFilter] = useState<CrashSourceFilter>('all');
  const [crashSource, setCrashSource] = useState<CrashSourceKind>('police_official');
  const [crashSeverity, setCrashSeverity] = useState<CrashSeverity>('pdo');
  const [crashCollision, setCrashCollision] = useState<CrashCollisionType>('rear_end');
  const [crashLighting, setCrashLighting] = useState<CrashLightingKind>('day');
  const [crashCauses, setCrashCauses] = useState<CrashCause[]>(['driver_inattention']);
  const [crashDamage, setCrashDamage] = useState<string>('15');
  const [crashCaseCode, setCrashCaseCode] = useState('');
  const [crashNote, setCrashNote] = useState('');
  const [referToSafety, setReferToSafety] = useState(true);

  // ANPR Watch state
  const [plateInput, setPlateInput] = useState('');

  // Phase BZ: Dynamic Teams, ACL Sharing & Jalali Subscription Calculator
  const [teams, setTeams] = useState<OrgTeam[]>(() => {
    try {
      const raw = localStorage.getItem('shiraz_org_teams_v1');
      if (raw) return JSON.parse(raw) as OrgTeam[];
    } catch { /* ignore */ }
    return seedDefaultTeams(net.tenantId ?? 'tenant_shiraz');
  });
  const [shareGrants, setShareGrants] = useState<ResourceShareGrant[]>(() => {
    try {
      const raw = localStorage.getItem('shiraz_resource_shares_v1');
      if (raw) return JSON.parse(raw) as ResourceShareGrant[];
    } catch { /* ignore */ }
    return [];
  });
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamUnit, setNewTeamUnit] = useState<OrgTeam['unitKind']>('committee');
  const [newTeamMaxCls, setNewTeamMaxCls] = useState<DataClassification>('internal_shared');
  const [newTeamAnon, setNewTeamAnon] = useState<AnonymizationMode>('masked_pii');
  const [newTeamDistrict, setNewTeamDistrict] = useState('');
  const [shareResTitle, setShareResTitle] = useState('طرح اصلاح هندسی معبر مرکزی');
  const [shareOwnerId, setShareOwnerId] = useState('team_engineering');
  const [shareTargetId, setShareTargetId] = useState('team_police');
  const [sharePerm, setSharePerm] = useState<SharePermission>('comment');
  const [shareMonths, setShareMonths] = useState(1);
  const [subCycle, setSubCycle] = useState<BillingCycle>('annual_jalali');
  const [subScope, setSubScope] = useState<SubscriptionScope>('team_group');
  const [subSeats, setSubSeats] = useState(10);
  const [subEventDays, setSubEventDays] = useState(5);
  const [caseRefInput, setCaseRefInput] = useState('');

  // Phase AR: Git-like Map Diff state
  const [snapshots, setSnapshots] = useState<MapSnapshot[]>([]);
  const [snapLabel, setSnapLabel] = useState('');
  const [activeSnapId, setActiveSnapId] = useState<string | null>(null);

  // Phase AR: Licensing, Seat Quota, Feature Flags & Anti-Sharing Session Simulator
  const [licStore, setLicStore] = useState<LicensingStoreState>(() => createDemoLicensingState(net.tenantId ?? 'tenant_shiraz'));
  const [licTick, setLicTick] = useState(0);
  const [newLicName, setNewLicName] = useState('');
  const [newLicUsername, setNewLicUsername] = useState('');
  const [newLicOrg, setNewLicOrg] = useState('org_deputy');
  const [simDeviceLabel, setSimDeviceLabel] = useState('لپ‌تاپ دفتر کار');
  const [simIpHint, setSimIpHint] = useState('185.40.12.5');
  const [vehLabelInput, setVehLabelInput] = useState('');
  const [vehColorInput, setVehColorInput] = useState('سفید');
  const [unmaskedCaseIds, setUnmaskedCaseIds] = useState<Record<string, boolean>>({});
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const activeRole = getActiveOrgRole(net);
  const roleMeta = ORG_ROLES[activeRole];
  const viewLevel = getActiveViewLevel(net);
  const allowAnpr = canViewAnprWatch(activeRole);
  const activePackId = net.activeCityPackId ?? 'shiraz';
  const packStatus = net.cityPackStatus ?? 'baseline';

  const diff = useMemo(() => summarizeCityPackDiff(net), [net]);
  const allCrashes = net.blackspots ?? [];
  const filteredCrashes = useMemo(
    () => filterCrashesBySource(allCrashes, crashFilter),
    [allCrashes, crashFilter],
  );
  const crashSummary = useMemo(() => computeWeightedCrashSummary(filteredCrashes), [filteredCrashes]);
  const anprSummary = useMemo(() => getAnonymizedAnprSummary(net), [net]);

  if (!open) return null;

  const toggleCause = (c: CrashCause) => {
    setCrashCauses((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const handleRegisterCrash = () => {
    let merged = false;
    onUpdateNetwork((d) => {
      const res = registerCrashRecord(d, {
        edgeId: selectedEdgeId ?? undefined,
        severity: crashSeverity,
        causes: crashCauses.length ? crashCauses : ['driver_inattention'],
        source: crashSource,
        hasCroquis: crashSource === 'police_official',
        caseCode: crashCaseCode.trim() || undefined,
        estimatedDamageMillionToman: Number(crashDamage) || 0,
        collisionType: crashCollision,
        lightingAtCrash: crashLighting,
        weatherAtCrash: d.weather ?? 'clear',
        note: crashNote.trim() || undefined,
        reportedByRole: activeRole,
        referToSafety,
      });
      if (res?.mergedIntoExistingId) merged = true;
    }, true);
    setCrashCaseCode('');
    setCrashNote('');
    onToast(
      merged
        ? 'گزارش با تصادف نزدیک ادغام شد (جلوگیری از دوباره‌شماری)'
        : 'رکورد تصادف در سامانه پایش ثبت شد',
    );
  };

  const handleMergeCrowd = () => {
    let res = { imported: 0, deduplicated: 0 };
    onUpdateNetwork((d) => {
      res = mergeCrowdClustersAsNonCroquisCrashes(d);
    }, true);
    onToast(
      `ادغام تصادفات مسیریاب انجام شد: ${res.imported} مورد جدید · ${res.deduplicated} مورد ادغام‌شده بدون دوباره‌شماری`,
    );
  };

  const handleAddWatchCase = () => {
    if (!plateInput.trim()) {
      onToast('لطفاً شماره پلاک را وارد کنید', 'warn');
      return;
    }
    let createdId: string | null = null;
    onUpdateNetwork((d) => {
      const c = createStolenVehicleWatchCase(
        d,
        {
          rawPlate: plateInput,
          caseRefCode: caseRefInput,
          vehicleLabel: vehLabelInput,
          color: vehColorInput,
        },
        activeRole,
      );
      if (c) createdId = c.id;
    }, false);
    if (createdId) {
      setSelectedCaseId(createdId);
      setPlateInput('');
      setCaseRefInput('');
      setVehLabelInput('');
      onToast('پرونده هشدار پلاک (ماسک‌شده و همراه با Audit Log) ثبت شد');
    }
  };

  const watchCases = net.anprWatch?.cases ?? [];
  const watchHits = net.anprWatch?.hits ?? [];
  const auditLog = net.anprWatch?.auditLog ?? [];
  const activeTrajectory = selectedCaseId ? computeWatchTrajectory(net, selectedCaseId) : [];

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3"
    >
      <div className="w-full sm:max-w-4xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                مرکز راهبری معاونت، CityPack، تصادفات و کنترل
              </div>
              <div className="text-[10px] text-slate-300 truncate">
                نقش فعال: <span className="font-bold text-white">{roleMeta.label}</span> · سطح رابط:{' '}
                <span className="font-bold text-sky-300">{UI_VIEW_LEVEL_META[viewLevel].label}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                const html = buildCommissionDossierHtml(net);
                downloadTextFile(`commission_report_${net.activeCityPackId ?? 'shiraz'}.html`, html, 'text/html;charset=utf-8');
                onToast('پرونده قابل چاپ کمیسیون ترافیک دانلود شد (Print → Save as PDF)');
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold transition"
              title="دانلود پرونده رسمی کمیسیون (A/B + TIS + تصادفات + بحران + درآمد مجوز) آماده چاپ یا PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">گزارش کمیسیون (PDF)</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              title="بستن"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-3 pt-2 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5">
          {[
            { id: 'org_city' as TabId, label: 'سازمان و CityPack', icon: Building2 },
            { id: 'crashes' as TabId, label: `تصادفات (${allCrashes.length})`, icon: AlertTriangle },
            {
              id: 'anpr' as TabId,
              label: allowAnpr ? 'مرکز کنترل و پلاک' : 'مرکز کنترل (ایزوله)',
              icon: allowAnpr ? Camera : Lock,
            },
            { id: 'matrix' as TabId, label: 'ماتریس دسترسی', icon: ShieldCheck },
            { id: 'map_diff' as TabId, label: `تاریخچه نقشه (${snapshots.length})`, icon: GitBranch },
            { id: 'licensing' as TabId, label: 'لایسنس و نشست‌ها', icon: KeyRound },
            { id: 'teams_acl' as TabId, label: `تیم‌ها، محرمانگی و اشتراک شمسی (${teams.length})`, icon: UserCheck },
            { id: 'interagency' as TabId, label: 'مجوز، بودجه، مناقصه و ضدتبانی', icon: ShieldCheck },
            { id: 'properties' as TabId, label: 'املاک، سدمعبر، ماده ۱۰۰ و درآمد', icon: Building2 },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-t-xl text-[11px] font-bold border-b-2 transition ${
                  active
                    ? 'bg-white text-slate-900 border-sky-600'
                    : 'text-slate-500 border-transparent hover:text-slate-800 hover:bg-white/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* TAB 1: Org Roles, UI Complexity & Editable CityPack */}
          {tab === 'org_city' && (
            <div className="space-y-4">
              {/* UI Complexity Tier */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-slate-800">
                  سطح نمایش رابط کاربری (جامع و در عین حال ساده)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(['executive', 'operational', 'engineering'] as UiViewLevel[]).map((lvl) => {
                    const active = viewLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        onClick={() => onUpdateNetwork((d) => { d.uiViewLevel = lvl; }, false)}
                        className={`text-right rounded-xl border p-2.5 transition ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-sky-400'
                        }`}
                      >
                        <div className="text-[11px] font-extrabold">{UI_VIEW_LEVEL_META[lvl].label}</div>
                        <div className={`text-[9.5px] mt-0.5 ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                          {UI_VIEW_LEVEL_META[lvl].hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 8+1 Municipal Roles Switcher */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-extrabold text-slate-800">
                    انتخاب نقش سازمانی فعال (ساختار معاونت حمل‌ونقل + راهور + مرکز کنترل)
                  </div>
                  <span className="text-[9.5px] font-bold text-slate-500">۹ نقش تفکیک‌شده</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ORG_ROLE_ORDER.map((rid) => {
                    const r = ORG_ROLES[rid];
                    const active = activeRole === rid;
                    return (
                      <button
                        key={rid}
                        onClick={() => {
                          onUpdateNetwork((d) => { switchOrgRole(d, rid, true); }, false);
                          onToast(`نقش فعال به «${r.label}» تغییر کرد`);
                        }}
                        className={`text-right rounded-xl border p-2.5 transition space-y-1 ${
                          active
                            ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-400'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-extrabold text-slate-900">{r.label}</span>
                          <span
                            className="text-[8.5px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
                            style={{ backgroundColor: r.badgeColor }}
                          >
                            {r.orgGroup}
                          </span>
                        </div>
                        <div className="text-[9.5px] text-slate-600 leading-relaxed">{r.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Editable CityPack Switcher + Baseline/Draft Meta */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-extrabold text-indigo-950">
                      پکیج پایه شهری قابل ویرایش (CityPack)
                    </div>
                    <div className="text-[9.5px] text-indigo-800/80">
                      نسخه جاری: <strong>{packStatus === 'baseline' ? 'مصوب (Baseline)' : 'پیش‌نویس کاری (Draft)'}</strong> ·
                      ویرایش شماره <strong>{net.cityPackRevision ?? 1}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        const next = packStatus === 'baseline' ? 'draft' : 'baseline';
                        onUpdateNetwork((d) => { toggleCityPackStatus(d, next); }, false);
                        onToast(next === 'baseline' ? 'وضعیت پکیج روی نسخه مصوب تثبیت شد' : 'پکیج وارد حالت پیش‌نویس قابل ویرایش شد');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-700 text-white text-[10px] font-bold hover:bg-indigo-800"
                    >
                      {packStatus === 'baseline' ? 'شروع ویرایش (Draft)' : 'ثبت به‌عنوان مصوب'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {CITY_PACKS.map((p) => {
                    const active = activePackId === p.id;
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          onUpdateNetwork((d) => { switchCityPack(d, p.id); }, false);
                          onToast(`CityPack «${p.cityName}» انتخاب شد (قابل ویرایش با OSM/GTFS/GeoJSON)`);
                        }}
                        className={`text-right rounded-xl border p-2.5 transition ${
                          active
                            ? 'bg-white border-indigo-600 ring-1 ring-indigo-400'
                            : 'bg-white/80 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-extrabold text-slate-900">
                            {p.cityName} <span className="text-slate-400 font-normal">({p.province})</span>
                          </span>
                          <span
                            className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded-full ${
                              p.status === 'active_full'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {p.version}
                          </span>
                        </div>
                        <div className="text-[9.5px] text-slate-600 mt-1">{p.summary}</div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="text-[9px] font-bold text-indigo-700">{p.transitLinesHint}</span>
                          {(p.id === 'isfahan' || p.id === 'mashhad') && (
                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                role="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  const bytes = buildCityPackGtfsZipBytes(p.id as 'isfahan' | 'mashhad');
                                  triggerBinaryDownload(`${p.id}_gtfs.zip`, bytes, 'application/zip');
                                  onToast(`بسته GTFS ${p.cityName} (${p.id}_gtfs.zip) دانلود شد`);
                                }}
                                className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[8.5px] font-bold hover:bg-emerald-800"
                              >
                                GTFS .zip
                              </span>
                              <span
                                role="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  let stats = { nodesAdded: 0, edgesAdded: 0, routesAdded: 0, stopsAdded: 0 };
                                  onUpdateNetwork((d) => { stats = loadCityPackStarterTemplate(d, p.id as 'isfahan' | 'mashhad'); }, true);
                                  onToast(`الگوی شروع ${p.cityName} بارگذاری شد (${stats.edgesAdded} محور · ${stats.routesAdded} خط · ${stats.stopsAdded} ایستگاه)`);
                                }}
                                className="px-1.5 py-0.5 rounded bg-indigo-700 text-white text-[8.5px] font-bold hover:bg-indigo-800"
                              >
                                درج الگوی شروع
                              </span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Snapshot Counts */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center tabular-nums">
                  {[
                    ['معبر', diff.edges],
                    ['خط همگانی', diff.transitRoutes],
                    ['ایستگاه', diff.transitStops],
                    ['خلیج توقف', diff.busBays],
                    ['مجوز بار', diff.freightPermits],
                    ['تصادف', diff.crashesTotal],
                  ].map(([lbl, val]) => (
                    <div key={String(lbl)} className="rounded-lg bg-white border border-indigo-100 py-1.5 px-1">
                      <div className="text-xs font-extrabold text-slate-900">{val}</div>
                      <div className="text-[8.5px] text-slate-500">{lbl}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Unified Crash Monitoring (Official Police + Non-Croquis Crowd/Expert) */}
          {tab === 'crashes' && (
            <div className="space-y-3">
              {/* Summary Strip + Source Filter */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        ['all', 'همه منابع'],
                        ['official', 'فقط رسمی راهور'],
                        ['official_and_expert', 'رسمی + کارشناسی'],
                        ['non_croquis', 'بدون کروکی / مسیریاب'],
                      ] as Array<[CrashSourceFilter, string]>
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        onClick={() => setCrashFilter(id)}
                        className={`px-2 py-1 rounded-lg text-[9.5px] font-bold border transition ${
                          crashFilter === id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleMergeCrowd}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[9.5px] font-bold hover:bg-amber-700"
                    >
                      ادغام گزارش‌های مسیریاب
                    </button>
                    <button
                      onClick={() => {
                        const csv = exportCrashesCsv(filteredCrashes);
                        downloadTextFile('shiraz_crashes_registry.csv', csv, 'text/csv;charset=utf-8');
                        onToast('فایل CSV تصادفات ذخیره شد');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 text-[9.5px] font-bold hover:bg-slate-100"
                    >
                      <Download className="w-3 h-3" /> CSV
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 text-center tabular-nums">
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-blue-800">{crashSummary.officialCount}</div>
                    <div className="text-[8.5px] text-slate-500">رسمی با کروکی</div>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-amber-700">{crashSummary.nonCroquisCount}</div>
                    <div className="text-[8.5px] text-slate-500">بدون کروکی / مسیریاب</div>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-rose-700">
                      {crashSummary.fatalSum} / {crashSummary.injurySum} / {crashSummary.pdoSum}
                    </div>
                    <div className="text-[8.5px] text-slate-500">فوتی / جرحی / مادی</div>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-indigo-800">{crashSummary.weightedEpdo}</div>
                    <div className="text-[8.5px] text-slate-500">EPDO وزنی</div>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-slate-900">{crashSummary.totalDamageMillionToman}</div>
                    <div className="text-[8.5px] text-slate-500">خسارت (میلیون ت)</div>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-1.5">
                    <div className="text-xs font-extrabold text-emerald-700">{crashSummary.referredCount}</div>
                    <div className="text-[8.5px] text-slate-500">ارجاع‌شده به ایمنی</div>
                  </div>
                </div>

                {crashSummary.recurringLowDamageEdges.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-1.5 text-[9.5px] text-amber-900">
                    <strong>هشدار نقاط پرتکرار کم‌خسارت (بدون کروکی):</strong>{' '}
                    {crashSummary.recurringLowDamageEdges
                      .map((x) => `${net.edges[x.edgeId]?.name || x.edgeId} (${x.count})`)
                      .join(' · ')}
                  </div>
                )}
              </div>

              {/* Fast Crash Registration Form */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-extrabold text-blue-950">
                    ثبت سریع تصادف (پلیس راهور / کارشناس / گزارش بدون کروکی)
                  </div>
                  <span className="text-[9.5px] text-blue-800">
                    معبر هدف: <strong>{selectedEdgeId ? net.edges[selectedEdgeId]?.name || selectedEdgeId : 'انتخاب خودکار / اولین معبر'}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                  <label className="space-y-0.5">
                    <span className="font-bold text-slate-700">منبع ثبت</span>
                    <select
                      value={crashSource}
                      onChange={(e) => setCrashSource(e.target.value as CrashSourceKind)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    >
                      <option value="police_official">رسمی راهور (کروکی)</option>
                      <option value="expert_field">کارشناس میدانی</option>
                      <option value="crowd_nav">بدون کروکی / مسیریاب</option>
                      <option value="insurance_anon">تجمیع بیمه (بی‌نام)</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="font-bold text-slate-700">شدت تصادف</span>
                    <select
                      value={crashSeverity}
                      onChange={(e) => setCrashSeverity(e.target.value as CrashSeverity)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    >
                      <option value="pdo">مادی / خسارتی</option>
                      <option value="injury">جرحی</option>
                      <option value="fatal">فوتی</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="font-bold text-slate-700">نوع برخورد</span>
                    <select
                      value={crashCollision}
                      onChange={(e) => setCrashCollision(e.target.value as CrashCollisionType)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    >
                      {Object.entries(CRASH_COLLISION_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>{lbl}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="font-bold text-slate-700">نور و دید</span>
                    <select
                      value={crashLighting}
                      onChange={(e) => setCrashLighting(e.target.value as CrashLightingKind)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    >
                      {Object.entries(CRASH_LIGHTING_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>{lbl}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap gap-1">
                  {(Object.keys(CRASH_CAUSE_LABELS) as CrashCause[]).map((c) => {
                    const active = crashCauses.includes(c);
                    return (
                      <button
                        key={c}
                        onClick={() => toggleCause(c)}
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold border transition ${
                          active
                            ? 'bg-rose-600 text-white border-rose-700'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {CRASH_CAUSE_LABELS[c]}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <label className="space-y-0.5 text-[10px]">
                    <span className="font-bold text-slate-700">خسارت (میلیون تومان)</span>
                    <input
                      type="number"
                      min={0}
                      value={crashDamage}
                      onChange={(e) => setCrashDamage(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    />
                  </label>
                  <label className="space-y-0.5 text-[10px]">
                    <span className="font-bold text-slate-700">کد کروکی / پرونده</span>
                    <input
                      value={crashCaseCode}
                      onChange={(e) => setCrashCaseCode(e.target.value)}
                      placeholder="اختیاری (مثلاً KR-1405-88)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    />
                  </label>
                  <label className="space-y-0.5 text-[10px]">
                    <span className="font-bold text-slate-700">یادداشت صحنه</span>
                    <input
                      value={crashNote}
                      onChange={(e) => setCrashNote(e.target.value)}
                      placeholder="توضیح کوتاه..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[9.5px] font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={referToSafety}
                        onChange={(e) => setReferToSafety(e.target.checked)}
                        className="accent-blue-600"
                      />
                      ارجاع به ایمنی
                    </label>
                    <button
                      onClick={handleRegisterCrash}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-[10px] font-bold hover:bg-blue-800"
                    >
                      ثبت تصادف
                    </button>
                  </div>
                </div>
              </div>

              {/* Records List */}
              <div className="space-y-1.5">
                {filteredCrashes.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-[11px]">
                    هیچ رکوردی با فیلتر فعلی ثبت نشده است.
                  </div>
                ) : (
                  filteredCrashes.slice(0, 30).map((r) => {
                    const sm = CRASH_SOURCE_META[r.source ?? 'police_official'];
                    return (
                      <div
                        key={r.id}
                        className="rounded-xl border border-slate-200 bg-white p-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded border ${sm.badgeCls}`}>
                              {sm.label}
                            </span>
                            <span className="text-[10.5px] font-extrabold text-slate-900">
                              {net.edges[r.edgeId]?.name || r.edgeId}
                            </span>
                            <span
                              className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded ${
                                r.severity === 'fatal'
                                  ? 'bg-red-600 text-white'
                                  : r.severity === 'injury'
                                  ? 'bg-orange-100 text-orange-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {r.severity === 'fatal' ? 'فوتی' : r.severity === 'injury' ? 'جرحی' : 'مادی'}
                            </span>
                            {r.safetyTicketStatus === 'referred' && (
                              <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                ارجاع به ایمنی
                              </span>
                            )}
                            {(r.linkedReportIds?.length ?? 0) > 0 && (
                              <span className="text-[8.5px] text-amber-700 font-bold">
                                ({r.linkedReportIds!.length} گزارش متصل)
                              </span>
                            )}
                          </div>
                          <div className="text-[9.5px] text-slate-600">
                            {r.causes.map((c) => CRASH_CAUSE_LABELS[c] ?? c).join(' · ')}
                            {r.estimatedDamageMillionToman ? ` · خسارت: ${r.estimatedDamageMillionToman} م‌ت` : ''}
                            {r.caseCode ? ` · کد: ${r.caseCode}` : ''}
                            {r.note ? ` · ${r.note}` : ''}
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            onFocusPoint(r.x, r.y);
                            onClose();
                          }}
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[9.5px] font-bold"
                        >
                          <MapPin className="w-3 h-3" /> نمایش روی نقشه
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Isolated Control-Center ANPR / Stolen Vehicle Watch */}
          {tab === 'anpr' && (
            <div className="space-y-3">
              {/* Anonymized Aggregate Banner (always visible safely) */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center tabular-nums">
                {[
                  ['پرونده باز', anprSummary.totalOpenCases, 'text-indigo-800'],
                  ['هشدار ۲۴ ساعت', anprSummary.hitsLast24h, 'text-rose-700'],
                  ['در انتظار بررسی انسانی', anprSummary.pendingReviewCount, 'text-amber-700'],
                  ['دوربین فعال', anprSummary.activeCameras, 'text-emerald-700'],
                  ['دوربین قطع', anprSummary.offlineCameras, 'text-slate-600'],
                ].map(([lbl, val, cls]) => (
                  <div key={String(lbl)} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <div className={`text-sm font-extrabold ${cls}`}>{val}</div>
                    <div className="text-[8.8px] text-slate-500">{lbl}</div>
                  </div>
                ))}
              </div>

              {!allowAnpr ? (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center space-y-2">
                  <Lock className="w-8 h-8 text-amber-700 mx-auto" />
                  <div className="text-sm font-extrabold text-amber-950">
                    دسترسی محدود و ایزوله (حفاظت از حریم خصوصی)
                  </div>
                  <div className="text-[11px] text-amber-900 max-w-md mx-auto leading-relaxed">
                    مشاهده جزئیات پلاک‌های تحت کنترل و پرونده‌های سرقتی صرفاً برای نقش‌های{' '}
                    <strong>مرکز کنترل ترافیک</strong> و <strong>پلیس راهور</strong> فعال است. سایر سازمان‌ها و معاونت
                    تنها آمار کلان بی‌نام فوق را مشاهده می‌کنند.
                  </div>
                  <button
                    onClick={() => {
                      onUpdateNetwork((d) => { switchOrgRole(d, 'control_center', false); }, false);
                      onToast('نقش فعال برای بررسی به «مرکز کنترل ترافیک» تغییر کرد');
                    }}
                    className="mt-2 px-4 py-1.5 rounded-xl bg-indigo-700 text-white text-[10.5px] font-bold hover:bg-indigo-800"
                  >
                    سوئیچ دمو به نقش مرکز کنترل ترافیک
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-indigo-950">
                    <span className="flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-indigo-700" />
                      پلاک‌ها به‌صورت پیش‌فرض <strong>ماسک‌شده</strong> هستند. هیچ اطلاعات مالکی ذخیره نمی‌شود و هر مشاهده/تأیید در <strong>Audit Log</strong> ثبت می‌گردد.
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          let seeded = { cases: 0, hits: 0 };
                          onUpdateNetwork((d) => { seeded = seedDemoAnprWatch(d, activeRole); }, false);
                          onToast(`${seeded.cases} پرونده آزمایشی بی‌نام و ${seeded.hits} عبور دوربین بارگذاری شد`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800"
                      >
                        بارگذاری نمونه آزمایشی
                      </button>
                      <button
                        onClick={() => {
                          let purged = 0;
                          onUpdateNetwork((d) => { purged = purgeExpiredAnprHits(d, activeRole, 72); }, false);
                          onToast(purged > 0 ? `${purged} رویداد قدیمی پاکسازی شد` : 'رویداد منقضی‌شده‌ای وجود ندارد');
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-bold hover:bg-indigo-100"
                      >
                        <Trash2 className="w-3 h-3" /> پاکسازی TTL
                      </button>
                    </div>
                  </div>

                  {/* Create Minimal Watch Case */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end text-[10px]">
                    <label className="space-y-0.5">
                      <span className="font-bold text-slate-700">شماره پلاک</span>
                      <input
                        value={plateInput}
                        onChange={(e) => setPlateInput(e.target.value)}
                        placeholder="63 ب 482 19"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="font-bold text-slate-700">کد ارجاع پرونده</span>
                      <input
                        value={caseRefInput}
                        onChange={(e) => setCaseRefInput(e.target.value)}
                        placeholder="REF-1405-01"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="font-bold text-slate-700">تیپ خودرو</span>
                      <input
                        value={vehLabelInput}
                        onChange={(e) => setVehLabelInput(e.target.value)}
                        placeholder="سواری / وانت"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="font-bold text-slate-700">رنگ</span>
                      <input
                        value={vehColorInput}
                        onChange={(e) => setVehColorInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <button
                      onClick={handleAddWatchCase}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                    >
                      ثبت پرونده هشدار
                    </button>
                  </div>

                  {/* Watch Cases */}
                  <div className="space-y-1.5">
                    {watchCases.map((c) => {
                      const unmasked = Boolean(unmaskedCaseIds[c.id]);
                      const hits = watchHits.filter((h) => h.caseId === c.id);
                      const isSel = selectedCaseId === c.id;
                      return (
                        <div
                          key={c.id}
                          className={`rounded-xl border p-2.5 space-y-2 ${
                            isSel ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                onClick={() => setSelectedCaseId(isSel ? null : c.id)}
                                className="text-[11px] font-extrabold text-indigo-900 hover:underline"
                              >
                                {c.caseRefCode}
                              </button>
                              <span dir="ltr" className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-100 border border-slate-300">
                                {unmasked ? `${c.plateMasked} (بازبینی ثبت شد)` : c.plateMasked}
                              </span>
                              <span className="text-[10px] text-slate-700">
                                {c.vehicleLabel} · {c.color} · {hits.length} عبور دوربین
                              </span>
                              <span
                                className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded ${
                                  c.status === 'dispatched_police'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : c.status === 'closed'
                                    ? 'bg-slate-200 text-slate-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {c.status === 'dispatched_police'
                                  ? 'ارجاع به رابط پلیس'
                                  : c.status === 'closed'
                                  ? 'مختومه'
                                  : 'باز'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => {
                                  const next = !unmasked;
                                  setUnmaskedCaseIds((prev) => ({ ...prev, [c.id]: next }));
                                  if (next) {
                                    onUpdateNetwork((d) => {
                                      appendAnprAudit(
                                        d,
                                        activeRole,
                                        'unmask_plate',
                                        `درخواست بازبینی کامل پلاک پرونده ${c.caseRefCode}`,
                                        c.id,
                                      );
                                    }, false);
                                  }
                                }}
                                className="p-1 rounded border border-slate-200 hover:bg-slate-100"
                                title="ثبت مشاهده در لاگ ممیزی"
                              >
                                {unmasked ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                onClick={() => {
                                  onUpdateNetwork((d) => {
                                    updateWatchCaseStatus(
                                      d,
                                      c.id,
                                      'dispatched_police',
                                      activeRole,
                                      `ارسال مسیر احتمالی پرونده ${c.caseRefCode} به رابط پلیس`,
                                    );
                                  }, false);
                                  onToast('هشدار پرونده برای رابط پلیس ثبت شد');
                                }}
                                className="px-2 py-1 rounded bg-emerald-700 text-white text-[9px] font-bold hover:bg-emerald-800"
                              >
                                ارجاع به پلیس
                              </button>
                            </div>
                          </div>

                          {/* Camera Hits for Case */}
                          {hits.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-slate-100">
                              {hits.map((h) => (
                                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] bg-slate-50 rounded-lg px-2 py-1">
                                  <div>
                                    <strong>{h.roadName}</strong> · اطمینان OCR:{' '}
                                    <span className={h.ocrConfidence < 0.75 ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold'}>
                                      {Math.round(h.ocrConfidence * 100)}%
                                    </span>{' '}
                                    · {new Date(h.timestampMs).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {h.reviewStatus === 'pending_human' ? (
                                      <>
                                        <button
                                          onClick={() => onUpdateNetwork((d) => { reviewAnprHit(d, h.id, 'confirmed_match', activeRole); }, false)}
                                          className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold"
                                        >
                                          تأیید انسانی
                                        </button>
                                        <button
                                          onClick={() => onUpdateNetwork((d) => { reviewAnprHit(d, h.id, 'ocr_false_positive', activeRole); }, false)}
                                          className="px-1.5 py-0.5 rounded bg-slate-300 text-slate-800 font-bold"
                                        >
                                          خطای OCR
                                        </button>
                                      </>
                                    ) : (
                                      <span className="font-bold text-slate-600 flex items-center gap-0.5">
                                        <UserCheck className="w-3 h-3" />
                                        {h.reviewStatus === 'confirmed_match' ? 'تأییدشده' : 'خطای پلاک'}
                                      </span>
                                    )}
                                    <button
                                      onClick={() => {
                                        onFocusPoint(h.x, h.y);
                                        onClose();
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700"
                                    >
                                      نقشه
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {selectedCaseId && activeTrajectory.length > 0 && (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[9.5px] text-emerald-900">
                        <strong>مسیر احتمالی عبور:</strong>{' '}
                        {activeTrajectory.map((p) => p.roadName).join(' ← ')}
                      </div>
                    )}
                  </div>

                  {/* Immutable Audit Log */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                    <div className="text-[10px] font-extrabold text-slate-800">
                      لاگ ممیزی تغییرناپذیر (Audit Log) — آخرین {Math.min(10, auditLog.length)} رویداد
                    </div>
                    {auditLog.length === 0 ? (
                      <div className="text-[9.5px] text-slate-400">هنوز رویدادی ثبت نشده است.</div>
                    ) : (
                      auditLog.slice(0, 10).map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 text-[9px] bg-white rounded px-2 py-1 border border-slate-100">
                          <span className="truncate">
                            <strong>{ORG_ROLES[a.actorRole].shortLabel}:</strong> {a.note}
                          </span>
                          <span className="text-slate-400 shrink-0 tabular-nums">
                            {new Date(a.atMs).toLocaleTimeString('fa-IR')}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Role × Capability Matrix */}
          {tab === 'matrix' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-[9.5px] border-collapse">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="p-2 text-right sticky right-0 bg-slate-900">قابلیت / مجوز</th>
                    {ORG_ROLE_ORDER.map((rid) => (
                      <th key={rid} className="p-2 text-center whitespace-nowrap">
                        {ORG_ROLES[rid].shortLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ALL_CAPS.map((cap, idx) => (
                    <tr key={cap} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                      <td className="p-2 font-bold text-slate-800 whitespace-nowrap sticky right-0 bg-inherit border-l border-slate-200">
                        {ORG_CAPABILITY_LABELS[cap]}
                      </td>
                      {ORG_ROLE_ORDER.map((rid) => {
                        const ok = hasCapability(rid, cap);
                        return (
                          <td key={rid} className="p-2 text-center">
                            {ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline" />
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Phase AR: Git-like Map Diff */}
          {tab === 'map_diff' && (() => {
            const activeSnap = snapshots.find((s) => s.id === activeSnapId) ?? snapshots[0];
            const diff = activeSnap ? diffSnapshotAgainstNetwork(activeSnap, net) : null;
            return (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center gap-2">
                  <input
                    value={snapLabel}
                    onChange={(e) => setSnapLabel(e.target.value)}
                    placeholder="عنوان نقطه ذخیره (مثلاً پیش از اصلاح زیرگذر)..."
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px]"
                  />
                  <button
                    onClick={() => {
                      const s = commitMapSnapshot(net, snapLabel || `نسخه #${snapshots.length + 1}`);
                      setSnapshots((prev) => [s, ...prev]);
                      setActiveSnapId(s.id);
                      setSnapLabel('');
                      onToast(`نقطه ذخیره «${s.label}» ثبت شد`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px] hover:bg-slate-800 flex items-center gap-1"
                  >
                    <GitBranch className="w-3.5 h-3.5" /> ثبت Snapshot
                  </button>
                </div>

                {snapshots.length === 0 ? (
                  <div className="text-center py-8 text-slate-500">
                    هنوز Snapshotی ثبت نشده است. یک نقطه ذخیره ثبت کنید، سپس تغییرات نقشه را به‌صورت Git-like مقایسه و بازگردانی (Revert) نمایید.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <div className="font-extrabold text-[11px] text-slate-700">نسخه‌های ثبت‌شده:</div>
                      {snapshots.map((s) => (
                        <div
                          key={s.id}
                          onClick={() => setActiveSnapId(s.id)}
                          className={`p-2 rounded-lg border cursor-pointer text-[10px] ${
                            activeSnap?.id === s.id ? 'bg-sky-50 border-sky-500' : 'bg-white border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="font-bold text-slate-900">{s.label}</div>
                          <div className="text-slate-500">{s.createdAtIso.slice(0, 19).replace('T', ' ')} · {s.authorRole}</div>
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onUpdateNetwork((d) => { restoreMapSnapshot(d, s); }, true);
                              onToast(`کل نقشه به «${s.label}» بازگردانی شد`);
                            }}
                            className="mt-1 px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> بازگردانی کامل
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="md:col-span-2 space-y-2">
                      {diff && (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg p-2.5 text-[10.5px]">
                            <div className="font-bold">
                              مقایسه «{activeSnap?.label}» ← وضعیت فعلی:{' '}
                              <span className="text-emerald-700">+{diff.counts.added} افزوده</span> ·{' '}
                              <span className="text-rose-700">-{diff.counts.removed} حذف</span> ·{' '}
                              <span className="text-amber-700">~{diff.counts.modified} ویرایش</span>
                            </div>
                            <button
                              onClick={() => {
                                downloadTextFile(`map-diff-${activeSnap?.id}.csv`, exportMapDiffReportCsv(diff), 'text/csv;charset=utf-8');
                                onToast('گزارش CSV تغییرات نقشه دانلود شد');
                              }}
                              className="px-2 py-1 rounded bg-slate-900 text-white text-[10px] font-bold flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" /> CSV
                            </button>
                          </div>
                          <div className="max-h-72 overflow-y-auto space-y-1">
                            {diff.entries.length === 0 ? (
                              <div className="text-center py-6 text-slate-500 text-[11px]">هیچ تغییری نسبت به این نسخه ثبت نشده است.</div>
                            ) : (
                              diff.entries.slice(0, 80).map((e) => (
                                <div key={`${e.kind}_${e.entityId}`} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px]">
                                  <div className="min-w-0">
                                    <span className={`px-1.5 py-0.5 rounded font-bold ml-1 ${
                                      e.change === 'added' ? 'bg-emerald-100 text-emerald-800' : e.change === 'removed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                                    }`}>
                                      {e.change === 'added' ? '+' : e.change === 'removed' ? '-' : '~'} {e.kind}
                                    </span>
                                    <strong className="text-slate-900">{e.name}</strong>
                                    {e.changedFields[0] !== '*' && (
                                      <span className="text-slate-500 mr-1">({e.changedFields.slice(0, 4).join(', ')})</span>
                                    )}
                                  </div>
                                  <button
                                    onClick={() => {
                                      onUpdateNetwork((d) => { revertEntityFromSnapshot(d, activeSnap!, e.kind, e.entityId); }, true);
                                      onToast(`«${e.name}» به نسخه قبل بازگردانده شد`);
                                    }}
                                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-bold text-slate-800 shrink-0"
                                  >
                                    Revert
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Phase AR: Multi-Tenant Licensing, Seat Quotas, Feature Flags & Anti-Sharing Session Guard */}
          {tab === 'licensing' && (() => {
            const tenantId = net.tenantId ?? 'tenant_shiraz';
            const rev = estimateTenantAnnualRevenue(licStore, tenantId);
            const plan = licStore.tenantPlans[tenantId];
            void licTick;
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[10.5px]">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-slate-500">طرح فعال شهر</div>
                    <div className="font-extrabold text-slate-900 mt-0.5">{plan ? SUBSCRIPTION_PLANS[plan.planId].label : 'نامشخص'}</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-slate-500">مجموع صندلی‌های تخصیص‌یافته</div>
                    <div className="font-extrabold text-sky-800 mt-0.5 tabular-nums">{rev.totalSeatsAllocated} کاربر</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-emerald-50 p-2.5">
                    <div className="text-emerald-700">درآمد سالانه برآوردی (B2G)</div>
                    <div className="font-extrabold text-emerald-900 mt-0.5 tabular-nums">{rev.totalAnnualMillionToman.toLocaleString('fa-IR')} م.ت</div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5">
                    <div className="text-amber-800">رویدادهای امنیتی نشست</div>
                    <div className="font-extrabold text-amber-950 mt-0.5 tabular-nums">
                      {licStore.auditLog.filter((a) => a.kind !== 'login_ok').length} هشدار
                    </div>
                  </div>
                </div>

                {/* Org Seat Quotas & Feature Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {Object.values(licStore.orgPolicies).map((org) => {
                    const usage = getOrgSeatUsage(licStore, org.orgId);
                    return (
                      <div key={org.orgId} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900">{org.orgLabel}</span>
                          <span className={`px-2 py-0.5 rounded-full font-bold tabular-nums ${usage.remaining === 0 ? 'bg-rose-100 text-rose-800' : 'bg-sky-100 text-sky-800'}`}>
                            {usage.used} / {usage.limit} کاربر
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-slate-600">
                          <span>سیاست ضد اشتراک حساب:</span>
                          <select
                            value={org.sessionPolicy}
                            onChange={(e) => {
                              org.sessionPolicy = e.target.value as 'reject_new' | 'kick_oldest';
                              setLicTick((n) => n + 1);
                            }}
                            className="rounded border border-slate-300 px-1.5 py-0.5 bg-white text-[10px]"
                          >
                            <option value="reject_new">مسدودسازی دستگاه دوم (reject_new)</option>
                            <option value="kick_oldest">قطع نشست قبلی (kick_oldest)</option>
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(Object.keys(SAAS_FEATURES) as SaaSFeatureId[]).map((fid) => {
                            const on = org.enabledFeatures.includes(fid);
                            return (
                              <button
                                key={fid}
                                onClick={() => {
                                  org.enabledFeatures = on
                                    ? org.enabledFeatures.filter((x) => x !== fid)
                                    : [...org.enabledFeatures, fid];
                                  setLicTick((n) => n + 1);
                                }}
                                className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                                  on ? 'bg-emerald-50 border-emerald-400 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                                }`}
                              >
                                {SAAS_FEATURES[fid].label.split(' ')[0]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Licensed User within Seat Quota */}
                <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-2.5 flex flex-wrap items-center gap-2 text-[10px]">
                  <input value={newLicName} onChange={(e) => setNewLicName(e.target.value)} placeholder="نام کاربر..." className="rounded border border-slate-300 bg-white px-2 py-1" />
                  <input value={newLicUsername} onChange={(e) => setNewLicUsername(e.target.value)} placeholder="نام کاربری..." className="rounded border border-slate-300 bg-white px-2 py-1" />
                  <select value={newLicOrg} onChange={(e) => setNewLicOrg(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1">
                    {Object.values(licStore.orgPolicies).map((o) => (
                      <option key={o.orgId} value={o.orgId}>{o.orgLabel}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      const res = allocateUserSeat(licStore, {
                        fullName: newLicName || 'کارشناس جدید',
                        username: newLicUsername || `user_${Date.now().toString(36).slice(-3)}`,
                        orgId: newLicOrg,
                        roleId: 'studies_dir',
                      });
                      setLicTick((n) => n + 1);
                      onToast(res.message, res.ok ? 'ok' : 'warn');
                      if (res.ok) { setNewLicName(''); setNewLicUsername(''); }
                    }}
                    className="px-3 py-1 rounded bg-sky-700 text-white font-bold hover:bg-sky-800"
                  >
                    افزودن کاربر (با کنترل سهمیه)
                  </button>
                </div>

                {/* Users + Anti-Sharing Concurrent Session Test */}
                <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-slate-800">آزمایش لاگین هم‌زمان (ضد تقلب اشتراک حساب):</span>
                    <input value={simDeviceLabel} onChange={(e) => setSimDeviceLabel(e.target.value)} className="rounded border border-slate-300 px-2 py-0.5" placeholder="نام دستگاه..." />
                    <input value={simIpHint} onChange={(e) => setSimIpHint(e.target.value)} className="rounded border border-slate-300 px-2 py-0.5 font-mono" placeholder="IP..." />
                  </div>
                  <div className="space-y-1.5">
                    {Object.values(licStore.users).map((u) => {
                      const eff = resolveEffectiveFeatures(licStore, u.userId);
                      const effCount = Object.values(eff).filter(Boolean).length;
                      const activeSessions = licStore.sessions.filter((s) => s.userId === u.userId && !s.revoked).length;
                      return (
                        <div key={u.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5">
                          <div>
                            <strong>{u.fullName}</strong> <span className="text-slate-500">({u.username})</span> ·{' '}
                            <span className="text-sky-700 font-bold">{effCount} ماژول فعال</span> ·{' '}
                            <span className="text-emerald-700 font-bold">{activeSessions} نشست باز</span> ·{' '}
                            <span className={u.sharingRiskScore >= 20 ? 'text-rose-700 font-bold' : 'text-slate-500'}>
                              ریسک اشتراک: {u.sharingRiskScore}%
                            </span>
                          </div>
                          <button
                            onClick={() => {
                              const r = attemptUserLogin(licStore, {
                                userId: u.userId,
                                deviceFingerprint: `fp_${simDeviceLabel.trim()}`,
                                deviceLabel: simDeviceLabel.trim() || 'دستگاه نامشخص',
                                ipHint: simIpHint.trim() || '127.0.0.1',
                              });
                              setLicTick((n) => n + 1);
                              onToast(r.message, r.ok ? 'ok' : 'warn');
                            }}
                            className="px-2 py-1 rounded bg-slate-900 text-white font-bold hover:bg-slate-800"
                          >
                            شبیه‌سازی ورود از این دستگاه
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {licStore.auditLog.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 max-h-36 overflow-y-auto text-[10px] space-y-1">
                    <div className="font-extrabold text-slate-700">گزارش ممیزی نشست‌ها و سهمیه‌ها:</div>
                    {licStore.auditLog.slice(0, 12).map((a) => (
                      <div key={a.id} className={a.kind === 'login_ok' ? 'text-emerald-800' : 'text-rose-800 font-bold'}>
                        [{a.atIso.slice(11, 19)}] {a.detail}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {tab === 'teams_acl' && (() => {
            const persistTeams = (next: OrgTeam[]) => {
              setTeams(next);
              try { localStorage.setItem('shiraz_org_teams_v1', JSON.stringify(next)); } catch { /* ignore */ }
            };
            const persistShares = (next: ResourceShareGrant[]) => {
              setShareGrants(next);
              try { localStorage.setItem('shiraz_resource_shares_v1', JSON.stringify(next)); } catch { /* ignore */ }
            };
            const quote = computeJalaliSubscriptionQuote({
              cycle: subCycle,
              scope: subScope,
              seats: subSeats,
              eventDays: subEventDays,
            });
            const samplePolTeam = teams.find((t) => t.id === shareTargetId) ?? teams[0];
            const simDecision = samplePolTeam
              ? evaluateTeamAccess(
                  samplePolTeam,
                  {
                    ownerTeamId: shareOwnerId,
                    classification: 'restricted_org',
                    visibility: 'private_team',
                  },
                  shareGrants,
                )
              : null;

            return (
              <div className="space-y-4 text-xs">
                {/* 1. Dynamic Team Builder */}
                <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2.5">
                  <div className="font-extrabold text-sky-950">تعریف تیم، گروه کاری، منطقه یا کمیته جدید (با سقف محرمانگی و محدوده جغرافیایی)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-1.5 text-[10px]">
                    <input
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="نام تیم (مثلاً کمیته شب‌بازار منطقه ۳)"
                      className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                    />
                    <select value={newTeamUnit} onChange={(e) => setNewTeamUnit(e.target.value as OrgTeam['unitKind'])} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      <option value="committee">کمیته مشترک</option>
                      <option value="engineering">مهندسی</option>
                      <option value="police">پلیس راهور</option>
                      <option value="deputy">معاونت</option>
                      <option value="district">منطقه شهرداری</option>
                      <option value="consultant">مشاور بیرونی</option>
                    </select>
                    <select value={newTeamMaxCls} onChange={(e) => setNewTeamMaxCls(e.target.value as DataClassification)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      <option value="public">سقف: عمومی</option>
                      <option value="internal_shared">سقف: داخلی مشترک</option>
                      <option value="restricted_org">سقف: محدود به واحد</option>
                      <option value="secret_pii">سقف: محرمانه (PII)</option>
                    </select>
                    <select value={newTeamAnon} onChange={(e) => setNewTeamAnon(e.target.value as AnonymizationMode)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      <option value="aggregated_only">فقط آمار تجمیعی</option>
                      <option value="masked_pii">ماسک پلاک/موبایل</option>
                      <option value="raw_pii">خام (فقط مجاز)</option>
                    </select>
                    <div className="flex gap-1">
                      <input
                        value={newTeamDistrict}
                        onChange={(e) => setNewTeamDistrict(e.target.value)}
                        placeholder="مناطق (مثلاً 1,3)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1.5"
                      />
                      <button
                        onClick={() => {
                          if (!newTeamName.trim()) return onToast('نام تیم را وارد کنید', 'warn');
                          const distArr = newTeamDistrict
                            .split(/[,،\s]+/)
                            .map((x) => parseInt(x, 10))
                            .filter((n) => !Number.isNaN(n) && n > 0);
                          const created: OrgTeam = {
                            id: `team_${Date.now().toString(36)}`,
                            tenantId: net.tenantId ?? 'tenant_shiraz',
                            name: newTeamName.trim(),
                            unitKind: newTeamUnit,
                            districtScope: distArr,
                            maxClassification: newTeamMaxCls,
                            anonymizationMode: newTeamAnon,
                            minKAnonymity: 5,
                            moduleScope: [],
                            memberCount: 1,
                            createdAtIso: new Date().toISOString(),
                          };
                          persistTeams([created, ...teams]);
                          fetch('/api/teams', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(created),
                          }).catch(() => {});
                          setNewTeamName('');
                          setNewTeamDistrict('');
                          onToast(`تیم «${created.name}» ایجاد شد`, 'ok');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-700 text-white font-bold shrink-0"
                      >
                        افزودن
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {teams.map((tm) => (
                      <div key={tm.id} className="rounded-lg bg-white border border-slate-200 p-2 flex items-center justify-between gap-2 text-[10px]">
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 truncate">{tm.name}</div>
                          <div className="text-slate-600">
                            سقف: <span className={`px-1 rounded border text-[9px] font-bold ${CLASSIFICATION_META[tm.maxClassification].badgeCls}`}>{CLASSIFICATION_META[tm.maxClassification].label}</span>
                            {' · '}ناشناس‌سازی: <b>{tm.anonymizationMode === 'raw_pii' ? 'خام' : tm.anonymizationMode === 'masked_pii' ? 'ماسک PII' : `تجمیعی k≥${tm.minKAnonymity}`}</b>
                            {tm.districtScope.length > 0 ? ` · مناطق ${tm.districtScope.join('،')}` : ' · کل شهر'}
                          </div>
                        </div>
                        <button
                          onClick={() => persistTeams(teams.filter((x) => x.id !== tm.id))}
                          className="p-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 shrink-0"
                          title="حذف تیم"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Resource Sharing ACL & Live Police↔Engineering Access Preview */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
                  <div className="font-extrabold text-indigo-950">اشتراک‌گذاری زمان‌دار منابع بین تیم‌ها (پلیس ↔ مهندسی ↔ معاونت ↔ مشاور)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5 text-[10px]">
                    <input value={shareResTitle} onChange={(e) => setShareResTitle(e.target.value)} placeholder="عنوان منبع" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold" />
                    <select value={shareOwnerId} onChange={(e) => setShareOwnerId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      {teams.map((t) => <option key={t.id} value={t.id}>مالک: {t.name}</option>)}
                    </select>
                    <select value={shareTargetId} onChange={(e) => setShareTargetId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      {teams.map((t) => <option key={t.id} value={t.id}>مقصد: {t.name}</option>)}
                    </select>
                    <select value={sharePerm} onChange={(e) => setSharePerm(e.target.value as SharePermission)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                      <option value="view">فقط مشاهده</option>
                      <option value="comment">ثبت نظر کارشناسی</option>
                      <option value="propose">پیشنهاد اصلاح</option>
                      <option value="edit">ویرایش مشترک</option>
                    </select>
                    <div className="flex gap-1">
                      <input type="number" min={1} max={12} value={shareMonths} onChange={(e) => setShareMonths(Math.max(1, Number(e.target.value) || 1))} className="w-12 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-center" title="مدت اشتراک (ماه شمسی)" />
                      <button
                        onClick={() => {
                          const exp = addJalaliMonths(gregorianToJalali(new Date()), shareMonths);
                          const grant: ResourceShareGrant = {
                            id: `sh_${Date.now().toString(36)}`,
                            resourceId: `res_${Date.now().toString(36)}`,
                            resourceType: 'scenario',
                            resourceTitle: shareResTitle.trim() || 'منبع مشترک',
                            ownerTeamId: shareOwnerId,
                            targetTeamId: shareTargetId,
                            classification: 'restricted_org',
                            permission: sharePerm,
                            redactPii: true,
                            expiresAtJalali: exp,
                            createdAtIso: new Date().toISOString(),
                          };
                          persistShares([grant, ...shareGrants]);
                          fetch('/api/resources/share', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(grant),
                          }).catch(() => {});
                          onToast(`اشتراک تا ${formatJalaliDisplay(exp)} ثبت شد`, 'ok');
                        }}
                        className="flex-1 rounded-lg bg-indigo-700 text-white font-bold px-2 py-1"
                      >
                        اشتراک ({shareMonths} ماه)
                      </button>
                    </div>
                  </div>
                  {simDecision && (
                    <div className={`rounded-lg border p-2 text-[10px] font-bold ${simDecision.allowed ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
                      شبیه‌سازی دسترسی تیم مقصد به پیش‌نویس «محدود به واحد» تیم مالک: {simDecision.allowed ? `✓ مجاز (${simDecision.permission})` : '⛔ مسدود'} — {simDecision.reason}
                      {simDecision.redactPii && ' · ماسک PII فعال'}
                      <span className="block font-normal opacity-80 mt-0.5">
                        نمونه خروجی ماسک‌شده: {redactPlateAndPhone('تماس شهروند 09171234567 — پلاک 62ب314-63', samplePolTeam?.anonymizationMode ?? 'masked_pii')}
                      </span>
                    </div>
                  )}
                  {shareGrants.map((g) => (
                    <div key={g.id} className="rounded-lg bg-white border border-indigo-200 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <div>
                        <b>{g.resourceTitle}</b> · {g.permission} · {g.expiresAtJalali ? `تا ${formatJalaliDisplay(g.expiresAtJalali)}` : 'دائمی'} {g.redactPii ? '· بدون PII' : ''}
                      </div>
                      <button
                        onClick={() => {
                          persistShares(shareGrants.filter((x) => x.id !== g.id));
                          fetch(`/api/resources/share/${encodeURIComponent(g.id)}`, { method: 'DELETE' }).catch(() => {});
                        }}
                        className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold"
                      >
                        لغو
                      </button>
                    </div>
                  ))}
                </div>

                {/* 3. Jalali Subscription & Seat Billing Calculator */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2.5">
                  <div className="font-extrabold text-emerald-950">محاسبه‌گر اشتراک شمسی سامانه (ماهانه / فصلی / سالانه / روزشمار مناسبتی × نفری / تیمی / سازمانی)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <select value={subCycle} onChange={(e) => setSubCycle(e.target.value as BillingCycle)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                      <option value="monthly_jalali">ماهانه شمسی (۵ روز مهلت)</option>
                      <option value="quarterly_jalali">فصلی ۳ماهه (-۸٪)</option>
                      <option value="annual_jalali">سالانه شمسی (-۱۸٪)</option>
                      <option value="daily_event">روزشمار مناسبتی (پروژه‌ای)</option>
                    </select>
                    <select value={subScope} onChange={(e) => setSubScope(e.target.value as SubscriptionScope)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                      <option value="individual">نفری (انفرادی)</option>
                      <option value="team_group">تیمی / گروهی</option>
                      <option value="organization">سازمانی / شهرداری</option>
                      <option value="academic_cohort">دانشگاهی / پژوهشی</option>
                    </select>
                    <label className="flex items-center gap-1.5 bg-white rounded-lg border border-slate-300 px-2 py-1 font-bold">
                      صندلی:
                      <input type="number" min={1} max={500} value={subSeats} onChange={(e) => setSubSeats(Math.max(1, Number(e.target.value) || 1))} className="w-14 text-center outline-none" />
                    </label>
                    {subCycle === 'daily_event' && (
                      <label className="flex items-center gap-1.5 bg-white rounded-lg border border-slate-300 px-2 py-1 font-bold">
                        روز رویداد:
                        <input type="number" min={1} max={30} value={subEventDays} onChange={(e) => setSubEventDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} className="w-12 text-center outline-none" />
                      </label>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <div className="rounded-lg bg-white border border-emerald-200 p-2">
                      <div className="text-slate-500">بازه شمسی اشتراک</div>
                      <div className="font-extrabold text-slate-900">{formatJalaliDisplay(quote.startJalali)} ← {formatJalaliDisplay(quote.endJalali)}</div>
                      <div className="text-[9px] text-slate-500">{quote.durationDays} روز · مهلت تمدید: {quote.graceDays} روز</div>
                    </div>
                    <div className="rounded-lg bg-white border border-emerald-200 p-2">
                      <div className="text-slate-500">تخفیف حجمی و دوره‌ای</div>
                      <div className="font-extrabold text-emerald-800">{quote.volumeDiscountPct}% تیمی + {quote.annualDiscountPct}% دوره‌ای</div>
                      <div className="text-[9px] text-slate-500">روزانه هر صندلی: {quote.prorationPerSeatDayToman.toLocaleString('fa-IR')} تومان</div>
                    </div>
                    <div className="rounded-lg bg-white border border-emerald-200 p-2">
                      <div className="text-slate-500">جمع قبل از مالیات</div>
                      <div className="font-extrabold text-slate-900">{quote.subtotalToman.toLocaleString('fa-IR')} تومان</div>
                      <div className="text-[9px] text-slate-500">ارزش افزوده: {quote.vatToman.toLocaleString('fa-IR')} تومان</div>
                    </div>
                    <div className="rounded-lg bg-emerald-700 text-white p-2">
                      <div className="opacity-85 text-[9px]">مبلغ قابل پرداخت نهایی</div>
                      <div className="font-extrabold text-xs">{quote.totalToman.toLocaleString('fa-IR')} تومان</div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {tab === 'interagency' && (
            <InterAgencyWorkflowTab net={net} onToast={onToast} />
          )}

          {tab === 'properties' && (
            <PropertyViolationsTab net={net} onToast={onToast} />
          )}
        </div>
      </div>
    </div>
  );
};
