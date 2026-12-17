import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  Bell,
  Bookmark,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Download,
  Flag,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Navigation,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  Siren,
  SlidersHorizontal,
  Smartphone,
  Square,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  computeHistoricalPoliceSpots,
  CROWD_CATEGORY_META,
  loadSyncEndpointUrl,
  recordReporterFeedback,
  submitCrowdReport,
  syncReportsToEndpoint,
} from '../sim/crowdReports';
import {
  buildDriverProfileBackup,
  createTripTrackPoint,
  exportTripTrackGeoJson,
  exportTripTrackGpx,
  flushOfflineSyncQueue,
  loadPendingSyncQueueCount,
  markOfflineReportPending,
  matchPointToRoadWithHeading,
  restoreDriverProfileBackup,
  type TripTrackPoint,
} from '../sim/driverResilience';
import {
  isVoiceCommandSupported,
  parsePersianVoiceReportCommand,
  startPersianVoiceReportListener,
  triggerHaptic,
  WakeLockController,
} from '../sim/driverSafety';
import { latLonToWorld } from '../sim/geo';
import {
  applyProbeCalibrationToNetwork,
  clearProbeLog,
  computeCalibrationReport,
  computeProbeSpeedKmh,
  exportProbeLogCsv,
  loadProbeLog,
  recordProbeSampleIntoNetwork,
  snapPointToEdge,
  type GpsProbeSample,
} from '../sim/liveTraffic';
import { NavigatorNeshanOverlays } from './NavigatorNeshanOverlays';
import { PropertyXrayBuilder } from './PropertyXrayBuilder';
import {
  getHazardRepeatIntervalMs,
  isShortChimeHazard,
  loadAudioMode,
  loadVoicePack,
  loadVoiceRate,
  mapFollowupTurnToThenCue,
  mapHazardToAudioCue,
  mapStepToAudioCue,
  NAV_AUDIO_CUES,
  playHazardAlertChime,
  playHazardAlertRepeatPreview,
  playNavCue,
  playNavCueSequence,
  playReportChime,
  saveAudioMode,
  saveVoicePack,
  saveVoiceRate,
  stopActiveNavAudio,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  VOICE_RATE_PRESETS,
  WARM_PACK_READY_CUES,
  type HazardChimeKind,
  type NavAudioCue,
  type NavAudioMode,
  type VoicePackId,
} from '../sim/navAudio';
import {
  advanceDeadReckoningFraction,
  buildHazardSpeechPersian,
  buildStepSpeechPersian,
  computeMinDistanceToPolylineM,
  computeRouteProgress,
  deleteFavoritePlace,
  findDemoNavigationRoute,
  formatClockEtaPersian,
  formatDistancePersian,
  formatEtaPersian,
  listAvailablePersianVoices,
  loadFavoritePlaces,
  planMultiStopNavigation,
  projectPointToRouteFraction,
  saveFavoritePlace,
  searchPlaces,
  speakPersianDetailed,
  type FavoritePlace,
  type NavigationRouteOption,
  type NavStep,
  type PersianVoiceInfo,
} from '../sim/navigator';
import { downloadTextFile } from '../sim/safety';
import {
  findClinicParkingAlert,
  findNearbyFrictionPrompt,
} from '../sim/urbanFriction';
import {
  cancelParkingReservation,
  checkInParkingReservation,
  clearParkedCarSpot,
  findBestParkingOptions,
  findNearestAvailableParking,
  loadParkedCarSpot,
  pruneExpiredReservations,
  reserveParkingSpot,
  saveParkedCarSpot,
  seedDemoParkingLots,
  type SavedParkedCar,
} from '../sim/smartParking';
import { detectActiveCrisisSnapshot } from '../sim/crisisMode';
import {
  doesLiveEventBlockRoute,
  evaluateFastReroute,
} from '../sim/fastReroute';
import {
  subscribeLiveNavEvents,
  type LiveNavChangeEvent,
} from '../sim/liveNavSync';
import {
  buildTowReceiptPrintHtml,
  lookupImpoundedCarByPlate,
  type TowAwayRecord,
} from '../sim/urbanStructures';
import {
  cancelReservationToWallet,
  computeReservationDeposit,
  loadWalletState,
  payAndReserveWithWallet,
  rescheduleReservationHold,
  topUpWallet,
  transferReservationPlate,
  type ParkingWalletState,
} from '../sim/parkingWallet';
import {
  buildNetworkPoiCatalog,
  compressImageFileToDataUrl,
  deleteCustomPoi,
  loadPoiCrowdChecks,
  loadQuickShortcuts,
  POI_CATEGORY_META,
  QUICK_SLOT_META,
  saveCustomPoi,
  savePoiCrowdCheck,
  saveQuickShortcut,
  type PoiCategory,
  type PoiCrowdStat,
  type QuickShortcutPlace,
  type QuickSlotKey,
} from '../sim/navigatorPois';
import {
  buildEtaShareText,
  compareRoutesEco,
  deleteFamilyPlate,
  loadFamilyPlates,
  saveFamilyPlate,
  type SavedFamilyPlate,
} from '../sim/tripCompanion';
import type { CrowdReportCategory, ShirazNetwork } from '../sim/types';
import { ProbeValidationChart } from './ProbeValidationChart';

export type NavMapPickRole = 'origin' | 'waypoint' | 'destination' | 'approx';

export interface NavPickedPoint {
  seq: number;
  role: NavMapPickRole;
  label: string;
  x: number;
  y: number;
  nodeId?: string;
}

interface DriverNavigatorModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onRequestMapPick?: (role: NavMapPickRole) => void;
  mapPickActive?: boolean;
  pickedPoint?: NavPickedPoint | null;
  onApplyCalibratedDemand?: (mult: number) => void;
}

type CockpitTab = 'route' | 'parking' | 'report' | 'settings';

const QUICK_REPORT_CATS: CrowdReportCategory[] = [
  'speed_cam',
  'speed_bump',
  'police',
  'police_opposite',
  'heavy_traffic',
  'calm_traffic',
  'crash',
  'street_vendor',
  'repair_sidewalk',
  'clinic_double_park',
  'alley_gate',
  'pothole',
  'manhole',
  'other',
];

const ALL_AUDIO_CUES = Object.keys(NAV_AUDIO_CUES) as NavAudioCue[];

function TurnArrowIcon({ turn, className }: { turn: NavStep['turn']; className?: string }) {
  if (turn === 'uturn') return <RotateCcw className={className} />;
  if (turn === 'right' || turn === 'exit_right') return <CornerUpRight className={className} />;
  if (turn === 'left' || turn === 'exit_left') return <CornerUpLeft className={className} />;
  if (turn === 'arrive') return <Flag className={className} />;
  if (turn === 'start') return <Navigation className={className} />;
  return <ArrowUp className={className} />;
}

export const DriverNavigatorModal: React.FC<DriverNavigatorModalProps> = ({
  open,
  onClose,
  net,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onRequestMapPick,
  mapPickActive = false,
  pickedPoint = null,
  onApplyCalibratedDemand,
}) => {
  const [tab, setTab] = useState<CockpitTab>('route');
  const [xrayOpen, setXrayOpen] = useState(false);
  const [floatingMode, setFloatingMode] = useState(false);
  const [nightTheme, setNightTheme] = useState(() => net.timeOfDay === 'night');
  const [favorites, setFavorites] = useState<FavoritePlace[]>(() => loadFavoritePlaces());
  const [searchQ, setSearchQ] = useState('');
  const [stops, setStops] = useState<Array<{ label: string; x: number; y: number; nodeId?: string }>>([]);
  const [routes, setRoutes] = useState<NavigationRouteOption[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [audioMode, setAudioMode] = useState<NavAudioMode>(() => loadAudioMode());
  const speechOn = audioMode === 'full';
  const chimesOn = audioMode !== 'muted';
  const handleSetAudioMode = (mode: NavAudioMode) => {
    setAudioMode(saveAudioMode(mode));
    if (mode !== 'full') stopActiveNavAudio();
    onToast?.(
      mode === 'full'
        ? '🔊 حالت صدا: سخنگو و هشدارها فعال'
        : mode === 'alerts_only'
        ? '🔔 حالت صدا: فقط زنگ هشدار (سخنگو خاموش)'
        : '🔇 حالت صدا: تمام صداها خاموش'
    );
  };
  const cycleAudioMode = () => {
    handleSetAudioMode(
      audioMode === 'full' ? 'alerts_only' : audioMode === 'alerts_only' ? 'muted' : 'full'
    );
  };
  const [useEmbeddedPack, setUseEmbeddedPack] = useState(true);
  const [voicePack, setVoicePack] = useState<VoicePackId>(() => loadVoicePack());
  const handleSetVoicePack = (pack: VoicePackId) => {
    setVoicePack(saveVoicePack(pack));
    onToast?.(pack === 'warm' ? 'گوینده جوان و گرم (voice-04) انتخاب شد' : 'گوینده خبری (voice-03) انتخاب شد');
  };
  const [voiceRate, setVoiceRate] = useState<number>(() => loadVoiceRate());
  const handleSetVoiceRate = (next: number) => {
    const saved = saveVoiceRate(next);
    setVoiceRate(saved);
  };
  const cycleVoiceRate = () => {
    const rates = VOICE_RATE_PRESETS.map((p) => p.rate);
    const curIdx = rates.findIndex((r) => Math.abs(r - voiceRate) < 0.04);
    const nextRate = rates[(curIdx + 1) % rates.length];
    handleSetVoiceRate(nextRate);
    onToast?.(`سرعت خواندن: ${nextRate.toFixed(2)}×`);
  };
  const [announceHazards, setAnnounceHazards] = useState(true);
  const [autoFollowMap, setAutoFollowMap] = useState(true);
  const [wakeLockOn, setWakeLockOn] = useState(true);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [voiceList, setVoiceList] = useState<PersianVoiceInfo[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');
  const [listening, setListening] = useState(false);
  const [lastHeard, setLastHeard] = useState('');
  const [simRunning, setSimRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [favLabel, setFavLabel] = useState('');
  const [caption, setCaption] = useState('');
  const [probeLogging, setProbeLogging] = useState(true);
  const [dismissedFrictionIds, setDismissedFrictionIds] = useState<string[]>([]);
  const [reservePlate, setReservePlate] = useState('۴۵ج۷۸۲-۶۳');
  const [savedCar, setSavedCar] = useState<SavedParkedCar | null>(() => loadParkedCarSpot());
  const [carNote, setCarNote] = useState('');
  const [wallet, setWallet] = useState<ParkingWalletState>(() => loadWalletState());
  const [walletSyncStatus, setWalletSyncStatus] = useState<'local' | 'synced' | 'offline'>('local');
  const [towLookupPlate, setTowLookupPlate] = useState('');
  const [towLookupResults, setTowLookupResults] = useState<TowAwayRecord[]>([]);
  const [towLookupDone, setTowLookupDone] = useState(false);
  const [liveAlert, setLiveAlert] = useState<LiveNavChangeEvent | null>(null);

  // Phase CB/CC: Real-time live sync subscription + instant auto-reroute if active route gets blocked
  useEffect(() => {
    if (!open) return;
    return subscribeLiveNavEvents((evt) => {
      setLiveAlert(evt);
      const active = routes[selectedIdx] ?? routes[0];
      if (active && doesLiveEventBlockRoute(active.edgeIds, evt.kind, evt.edgeIds) && stops.length >= 2) {
        onToast?.(`⚡ انسداد زنده در مسیر فعال — بازمحاسبه فوری مسیر جایگزین`);
        window.setTimeout(() => handlePlan(stops), 0);
      } else {
        onToast?.(`⚡ به‌روزرسانی زنده: ${evt.message}`);
      }
    });
  }, [open, onToast, routes, selectedIdx, stops]);

  // Phase BO: Reconcile credit wallet from backend API when available (graceful offline fallback)
  useEffect(() => {
    if (!open || tab !== 'parking') return;
    let cancelled = false;
    fetch('/api/wallet')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.wallet || typeof data.wallet.balanceToman !== 'number') return;
        setWalletSyncStatus('synced');
        setWallet((prev) => {
          const next = { ...prev, balanceToman: data.wallet.balanceToman };
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setWalletSyncStatus('offline');
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab]);
  const [quickShortcuts, setQuickShortcuts] = useState<Record<Partial<QuickSlotKey>, QuickShortcutPlace | undefined>>(
    () => loadQuickShortcuts(),
  );
  const [poiFilter, setPoiFilter] = useState<'all' | PoiCategory>('all');
  const [expandedPoiId, setExpandedPoiId] = useState<string | null>(null);
  const [poiRev, setPoiRev] = useState(0);
  const [showAddPoi, setShowAddPoi] = useState(false);
  const [newPoiName, setNewPoiName] = useState('');
  const [newPoiCat, setNewPoiCat] = useState<PoiCategory>('shopping');
  const [newPoiPhone, setNewPoiPhone] = useState('');
  const [newPoiHours, setNewPoiHours] = useState('۰۹:۰۰ تا ۲۲:۰۰');
  const [newPoiAddress, setNewPoiAddress] = useState('');
  const [newPoiParking, setNewPoiParking] = useState('');
  const [newPoiImage, setNewPoiImage] = useState<string | undefined>(undefined);
  const [transferPlateInput, setTransferPlateInput] = useState('');
  const [familyPlates, setFamilyPlates] = useState<SavedFamilyPlate[]>(() => loadFamilyPlates());
  const [newPlateLabel, setNewPlateLabel] = useState('');
  const [poiChecks, setPoiChecks] = useState<Record<string, PoiCrowdStat>>(() => loadPoiCrowdChecks());
  const ecoMap = useMemo(() => compareRoutesEco(routes), [routes]);
  const poiCatalog = useMemo(() => buildNetworkPoiCatalog(net), [net.edges, net.nodes, poiRev]);
  const [probeSamples, setProbeSamples] = useState<GpsProbeSample[]>(() => loadProbeLog());
  const [gpsWatchOn, setGpsWatchOn] = useState(false);
  const [lastSpeedKmh, setLastSpeedKmh] = useState<number | null>(null);
  const [currentSpeedLimit, setCurrentSpeedLimit] = useState<number | null>(null);
  const [lastRoadName, setLastRoadName] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [gpsState, setGpsState] = useState<'sim' | 'strong' | 'weak' | 'lost' | 'approx'>('sim');
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => loadPendingSyncQueueCount());
  const [tripTrack, setTripTrack] = useState<TripTrackPoint[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);

  const lastSpokenStepRef = useRef(-1);
  const announcedHazardsRef = useRef<Set<string>>(new Set());
  const lastPickedSeqRef = useRef(0);
  const lastGpsTickRef = useRef<{ x: number; y: number; ms: number } | null>(null);
  const lastGpsFixMsRef = useRef<number>(0);
  const lastOverspeedAlertMsRef = useRef<number>(0);
  const lastRerouteMsRef = useRef(0);
  const offRouteTicksRef = useRef(0);
  const preferredEdgeIdRef = useRef<string | null>(null);
  const preferredElevRef = useRef<number | null>(null);
  const profileFileRef = useRef<HTMLInputElement>(null);
  const probeSamplesRef = useRef<GpsProbeSample[]>(probeSamples);
  probeSamplesRef.current = probeSamples;
  const wakeLockRef = useRef<WakeLockController>(new WakeLockController());
  const stopMicRef = useRef<(() => void) | null>(null);
  const stopPreviewRef = useRef<(() => void) | null>(null);

  const isOverspeed =
    lastSpeedKmh !== null && currentSpeedLimit !== null && lastSpeedKmh > currentSpeedLimit + 5;

  // Live online / offline awareness + automatic queue sync on reconnect!
  useEffect(() => {
    const onOn = () => {
      setIsOnline(true);
      const pending = loadPendingSyncQueueCount();
      if (pending > 0 && loadSyncEndpointUrl()) {
        flushOfflineSyncQueue(net).then((res) => {
          setPendingSyncCount(res.pendingLeft);
          onToast?.(res.synced ? `اتصال برقرار شد — ${res.message}` : res.message);
        });
      } else {
        onToast?.('اتصال اینترنت برقرار شد — آماده همگام‌سازی گزارش‌ها');
      }
    };
    const onOff = () => {
      setIsOnline(false);
      onToast?.('حالت آفلاین فعال است — مسیریاب و هشدارها بدون اینترنت کار می‌کنند');
    };
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);
    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
    };
  }, []);

  const matches = useMemo(() => searchPlaces(net, searchQ, favorites, 10), [net, searchQ, favorites]);
  const activeRoute = routes[selectedIdx] ?? null;
  const progState = useMemo(
    () => (activeRoute ? computeRouteProgress(activeRoute, progress) : null),
    [activeRoute, progress]
  );
  const nearbyHistoricalPolice = useMemo(() => {
    if (!progState?.currentPoint || !net.crowdReports?.length) return null;
    const spots = computeHistoricalPoliceSpots(net.crowdReports);
    let best: { distM: number; likelihoodPct: number; category: 'police' | 'police_opposite' } | null = null;
    for (const sp of spots) {
      const d = Math.hypot(sp.x - progState.currentPoint.x, sp.y - progState.currentPoint.y);
      if (d <= 150 && (!best || d < best.distM)) {
        best = { distM: Math.round(d), likelihoodPct: sp.likelihoodPct, category: sp.category };
      }
    }
    return best;
  }, [progState?.currentPoint?.x, progState?.currentPoint?.y, net.crowdReports]);
  const calibReport = useMemo(
    () => computeCalibrationReport(net, probeSamples),
    [net, probeSamples]
  );

  // Dead-reckoning fallback when live GPS temporarily drops out during navigation
  useEffect(() => {
    if (!open || !gpsWatchOn || !activeRoute) return;
    const id = window.setInterval(() => {
      const gapMs = Date.now() - lastGpsFixMsRef.current;
      if (gapMs > 12_000) {
        setGpsState((s) => (s === 'approx' ? 'approx' : 'lost'));
      } else if (gapMs > 5_000) {
        setGpsState((s) => (s === 'approx' ? 'approx' : 'weak'));
      }
      if (gapMs > 4_000 && lastSpeedKmh && lastSpeedKmh > 5) {
        setProgress((prev) =>
          advanceDeadReckoningFraction(
            prev,
            activeRoute,
            Math.min(lastSpeedKmh, currentSpeedLimit ?? 70),
            1.5
          )
        );
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [open, gpsWatchOn, activeRoute, lastSpeedKmh, currentSpeedLimit]);

  // Load browser TTS voices as optional fallback for street names
  useEffect(() => {
    const refresh = () => {
      const info = listAvailablePersianVoices();
      setVoiceList(info.voices);
      if (!selectedVoiceUri && info.voices[0]) setSelectedVoiceUri(info.voices[0].uri);
    };
    refresh();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
      return () => window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
    }
  }, [open]);

  // Manage Screen Wake Lock while navigating
  useEffect(() => {
    const shouldHold = open && wakeLockOn && (simRunning || gpsWatchOn);
    if (shouldHold) {
      wakeLockRef.current.acquire();
    } else {
      wakeLockRef.current.release();
    }
    const onVis = () => {
      if (document.visibilityState === 'visible' && shouldHold) wakeLockRef.current.acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      wakeLockRef.current.release();
    };
  }, [open, wakeLockOn, simRunning, gpsWatchOn]);

  // Clean up mic & audio on close
  useEffect(() => {
    if (!open) {
      stopActiveNavAudio();
      stopMicRef.current?.();
      stopMicRef.current = null;
      stopPreviewRef.current?.();
      stopPreviewRef.current = null;
      setListening(false);
    }
  }, [open]);

  const speakCue = (
    text: string,
    cue: NavAudioCue | null,
    priority: 'urgent' | 'normal' = 'normal',
    followupCue?: NavAudioCue | null
  ) => {
    if (text) setCaption(text);
    if (!speechOn) return;
    if (cue && useEmbeddedPack) {
      const seq = followupCue ? [cue, followupCue] : [cue];
      playNavCueSequence(seq, {
        enabled: true,
        audioMode,
        useEmbeddedPack: true,
        voicePack,
        rate: voiceRate,
        voiceUri: selectedVoiceUri || undefined,
        fallbackText: text,
        priority,
      });
      return;
    }
    speakPersianDetailed(text, {
      enabled: true,
      rate: voiceRate,
      voiceUri: selectedVoiceUri || undefined,
      priority,
    });
  };

  // Plan multi-stop route helper
  const handlePlan = (nextStops = stops) => {
    if (nextStops.length < 2) {
      onToast?.('حداقل مبدأ و مقصد را از جستجو، نقشه یا مقاصد دلخواه انتخاب کنید');
      return;
    }
    const opts = planMultiStopNavigation(
      net,
      nextStops.map((s) => s.nodeId ?? { x: s.x, y: s.y }),
      true
    );
    setRoutes(opts);
    setSelectedIdx(0);
    setProgress(0);
    setSimRunning(false);
    lastSpokenStepRef.current = -1;
    announcedHazardsRef.current.clear();
    if (opts[0]) {
      onUpdateNetwork((d) => {
        d.activeNavRoute = {
          points: opts[0].points,
          traveledPoints: [],
          altRoutes: opts.slice(1).map((r) => ({ points: r.points, color: r.color })),
          color: opts[0].color,
          label: opts[0].label,
        };
      }, false);
      onFocusPoint?.(opts[0].points[0].x, opts[0].points[0].y);
      const destName = nextStops[nextStops.length - 1]?.label || 'مقصد';
      speakCue(
        `مسیریاب آماده است. ${destName}، ${formatEtaPersian(opts[0].etaMin)}.`,
        'start',
        'urgent'
      );
      triggerHaptic('turn', hapticsOn);
    } else {
      onToast?.('مسیر جهت‌دار معتبری بین نقاط انتخاب‌شده یافت نشد');
    }
  };

  // Switch seamlessly to an alternative route mid-drive without losing driver position!
  const handleSwitchRoute = (idx: number) => {
    const rt = routes[idx];
    if (!rt) return;
    const anchorPt = progState?.currentPoint;
    const preservedFrac =
      anchorPt && progress > 0.02 && progress < 0.98
        ? projectPointToRouteFraction(anchorPt, rt)
        : 0;
    setSelectedIdx(idx);
    setProgress(preservedFrac);
    lastSpokenStepRef.current = -1;
    announcedHazardsRef.current.clear();
    const altRoutes = routes.filter((_, k) => k !== idx).map((r) => ({ points: r.points, color: r.color }));
    const nextProg = computeRouteProgress(rt, preservedFrac);
    onUpdateNetwork((d) => {
      d.activeNavRoute = {
        points: nextProg.remainingPoints.length >= 2 ? nextProg.remainingPoints : rt.points,
        traveledPoints: nextProg.traveledPoints,
        altRoutes,
        color: rt.color,
        label: rt.label,
      };
    }, false);
    speakCue(`${rt.label}، ${formatEtaPersian(nextProg.remainingEtaMin)}.`, 'start', 'urgent');
    onToast?.(`تغییر مسیر به «${rt.label}» انجام شد`);
  };

  // Consume direct click-on-map pick results (origin, waypoint, destination, or manual approx location!)
  useEffect(() => {
    if (!pickedPoint || pickedPoint.seq === lastPickedSeqRef.current) return;
    lastPickedSeqRef.current = pickedPoint.seq;
    if (pickedPoint.role === 'approx') {
      const snap = snapPointToEdge(net, pickedPoint.x, pickedPoint.y, 180);
      if (snap) {
        setLastRoadName(snap.roadName);
        setCurrentSpeedLimit(snap.speedLimit);
      }
      setGpsState('approx');
      onFocusPoint?.(pickedPoint.x, pickedPoint.y);
      if (activeRoute && stops.length >= 2) {
        const destStop = stops[stops.length - 1];
        const reStops = [
          { label: `موقعیت تقریبی (${pickedPoint.label})`, x: pickedPoint.x, y: pickedPoint.y, nodeId: pickedPoint.nodeId },
          destStop,
        ];
        setStops(reStops);
        window.setTimeout(() => handlePlan(reStops), 0);
      } else if (activeRoute) {
        setProgress(projectPointToRouteFraction({ x: pickedPoint.x, y: pickedPoint.y }, activeRoute));
      } else {
        setStops([{ label: `موقعیت تقریبی (${pickedPoint.label})`, x: pickedPoint.x, y: pickedPoint.y, nodeId: pickedPoint.nodeId }]);
      }
      setCaption(`📍 موقعیت تقریبی روی «${snap?.roadName || pickedPoint.label}» تنظیم شد`);
      onToast?.('موقعیت تقریبی ثبت شد — تا پایداری GPS مسیر بر این اساس هدایت می‌شود');
      return;
    }
    const item = {
      label: pickedPoint.label,
      x: pickedPoint.x,
      y: pickedPoint.y,
      nodeId: pickedPoint.nodeId,
    };
    setStops((prev) => {
      let next: typeof prev;
      if (pickedPoint.role === 'origin') {
        next = prev.length === 0 ? [item] : [item, ...prev.slice(1)];
      } else if (pickedPoint.role === 'waypoint') {
        next = prev.length >= 2 ? [...prev.slice(0, -1), item, prev[prev.length - 1]] : [...prev, item];
      } else {
        next = prev.length >= 2 ? [...prev.slice(0, -1), item] : [...prev, item];
      }
      if (next.length >= 2) {
        window.setTimeout(() => handlePlan(next), 0);
      }
      return next;
    });
    onFocusPoint?.(pickedPoint.x, pickedPoint.y);
  }, [pickedPoint]);

  // Simulated driving progress loop
  useEffect(() => {
    if (!open || !simRunning || !activeRoute) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = Math.min(1, prev + 0.04);
        if (next >= 1) setSimRunning(false);
        return next;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [open, simRunning, activeRoute]);

  // Automatic simulated GPS Probe speed logging + map auto-follow
  useEffect(() => {
    if (!open || !simRunning || !activeRoute || !progState) return;
    const pt = progState.currentPoint;
    if (autoFollowMap) onFocusPoint?.(pt.x, pt.y);
    const snap = snapPointToEdge(net, pt.x, pt.y, 120);
    if (!snap) return;
    const baseRatio = Math.max(
      0.38,
      Math.min(1.0, activeRoute.etaMin > 0 ? (activeRoute.distanceM / 1000) / (activeRoute.etaMin / 60) / snap.speedLimit : 0.75)
    );
    const wave = 0.88 + ((Math.round(progress * 100) % 7) * 0.035);
    const spdKmh = Math.max(10, Math.min(snap.speedLimit * 1.15, Number((snap.speedLimit * baseRatio * wave).toFixed(1))));
    setLastSpeedKmh(spdKmh);
    setCurrentSpeedLimit(snap.speedLimit);
    setLastRoadName(snap.roadName);
    setGpsState('sim');
    setTripTrack((prev) =>
      prev.length > 600
        ? prev
        : [...prev, createTripTrackPoint(pt.x, pt.y, spdKmh, snap.speedLimit, 'sim', snap.roadName)]
    );
    if (spdKmh > snap.speedLimit + 5 && Date.now() - lastOverspeedAlertMsRef.current > 6000) {
      lastOverspeedAlertMsRef.current = Date.now();
      playHazardAlertChime('camera', chimesOn);
      triggerHaptic('hazard', hapticsOn);
    }
    if (!probeLogging) return;
    onUpdateNetwork((d) => {
      const res = recordProbeSampleIntoNetwork(d, pt, spdKmh, 'sim', Date.now(), probeSamplesRef.current);
      if (res.sample) {
        probeSamplesRef.current = res.samples;
        setProbeSamples(res.samples);
      }
    }, false);
  }, [progress, simRunning, probeLogging, autoFollowMap, open]);

  // Real phone GPS watchPosition live probe logger
  useEffect(() => {
    if (!open || !gpsWatchOn || !probeLogging) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onToast?.('مرورگر/دستگاه از GPS زنده پشتیبانی نمی‌کند');
      setGpsWatchOn(false);
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const w = latLonToWorld(pos.coords.latitude, pos.coords.longitude);
        const nowMs = pos.timestamp || Date.now();
        const accM = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;
        lastGpsFixMsRef.current = nowMs;
        setGpsAccuracyM(accM);
        setGpsState(accM !== null && accM > 65 ? 'weak' : 'strong');
        let spdKmh: number | null =
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
            ? Number((pos.coords.speed * 3.6).toFixed(1))
            : null;
        if (spdKmh === null && lastGpsTickRef.current) {
          spdKmh = computeProbeSpeedKmh(
            lastGpsTickRef.current.x,
            lastGpsTickRef.current.y,
            lastGpsTickRef.current.ms,
            w.x,
            w.y,
            nowMs
          );
        }
        lastGpsTickRef.current = { x: w.x, y: w.y, ms: nowMs };
        const matched = matchPointToRoadWithHeading(net, w.x, w.y, pos.coords.heading, {
          maxDistM: 140,
          preferredEdgeId: preferredEdgeIdRef.current,
          preferredElevation: preferredElevRef.current,
        });
        if (matched) {
          preferredEdgeIdRef.current = matched.edgeId;
          preferredElevRef.current = matched.elevation;
          setLastRoadName(matched.roadName);
          setCurrentSpeedLimit(matched.speedLimit);
        }
        const matchX = matched ? matched.matchedX : w.x;
        const matchY = matched ? matched.matchedY : w.y;
        if (spdKmh !== null && spdKmh >= 1) {
          setLastSpeedKmh(spdKmh);
          setTripTrack((prev) =>
            prev.length > 1000
              ? prev
              : [
                  ...prev,
                  createTripTrackPoint(
                    matchX,
                    matchY,
                    spdKmh!,
                    matched?.speedLimit ?? null,
                    accM !== null && accM > 65 ? 'weak' : 'strong',
                    matched?.roadName ?? '',
                    nowMs
                  ),
                ]
          );
          if (matched && spdKmh > matched.speedLimit + 5 && nowMs - lastOverspeedAlertMsRef.current > 6000) {
            lastOverspeedAlertMsRef.current = nowMs;
            playHazardAlertChime('camera', chimesOn);
            triggerHaptic('hazard', hapticsOn);
          }
        }
        if (spdKmh === null || spdKmh < 1) return;
        if (autoFollowMap) onFocusPoint?.(w.x, w.y);
        // Phase CC: Fast heading-aware wrong-turn auto-reroute (38m city / 48m expressway, >105° heading, 2.5s cooldown)
        if (activeRoute && progState && stops.length >= 2) {
          const driftM = computeMinDistanceToPolylineM(
            w,
            progState.remainingPoints.length >= 2 ? progState.remainingPoints : activeRoute.points
          );
          const remPts = progState.remainingPoints;
          let routeHeadingDeg: number | null = null;
          if (remPts.length >= 2) {
            const dx = remPts[1].x - remPts[0].x;
            const dy = remPts[1].y - remPts[0].y;
            if (Math.hypot(dx, dy) > 1) {
              routeHeadingDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
            }
          }
          const decision = evaluateFastReroute({
            driftM,
            gpsAccuracyM: accM,
            speedKmh: spdKmh,
            driverHeadingDeg: pos.coords.heading ?? null,
            routeHeadingDeg,
            prevOffRouteTicks: offRouteTicksRef.current,
            msSinceLastReroute: nowMs - lastRerouteMsRef.current,
          });
          offRouteTicksRef.current = decision.nextOffRouteTicks;
          if (decision.shouldReroute) {
            lastRerouteMsRef.current = nowMs;
            const destStop = stops[stops.length - 1];
            const liveStops = [
              { label: 'موقعیت فعلی GPS', x: Math.round(w.x), y: Math.round(w.y) },
              destStop,
            ];
            playHazardAlertChime('camera', chimesOn);
            const reasonTxt =
              decision.reason === 'wrong_heading'
                ? 'چرخش اشتباه تشخیص داده شد — بازمحاسبه فوری مسیر!'
                : `خارج از مسیر (${Math.round(driftM)}m) — بازمحاسبه فوری مسیر!`;
            setCaption(reasonTxt);
            onToast?.(reasonTxt);
            window.setTimeout(() => handlePlan(liveStops), 0);
          }
        }
        onUpdateNetwork((d) => {
          const res = recordProbeSampleIntoNetwork(d, w, spdKmh!, 'gps', nowMs, probeSamplesRef.current);
          if (res.sample) {
            probeSamplesRef.current = res.samples;
            setProbeSamples(res.samples);
          }
        }, false);
      },
      () => {
        setGpsState('lost');
        onToast?.('سیگنال GPS قطع شد — می‌توانید موقعیت تقریبی را روی نقشه انتخاب کنید یا شبیه‌سازی را اجرا نمایید');
        setGpsWatchOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [open, gpsWatchOn, probeLogging, autoFollowMap]);

  // Intelligent voice & haptic dispatcher (embedded MP3 pack + deduped hazard alerts!)
  useEffect(() => {
    if (!open || !progState || !activeRoute) return;

    if (announceHazards && progState.upcomingHazard) {
      const h = progState.upcomingHazard;
      const hKey = h.clusterId ?? `${h.kind}_${h.x}_${h.y}`;
      if (isShortChimeHazard(h.kind)) {
        // Alert tone ONLY — repeated continuously by the proximity loop below until passed!
        setCaption(`🔔 هشدار تکراری تا عبور: ${h.label}`);
        if (!announcedHazardsRef.current.has(hKey)) {
          announcedHazardsRef.current.add(hKey);
          triggerHaptic('hazard', hapticsOn);
        }
      } else if (!announcedHazardsRef.current.has(hKey)) {
        announcedHazardsRef.current.add(hKey);
        const phrase = buildHazardSpeechPersian(h, progState.upcomingHazardDistM);
        const chimeKind: HazardChimeKind =
          h.kind === 'speed_cam' || h.kind === 'traffic_cam'
            ? 'camera'
            : h.kind === 'police' || h.kind === 'police_opposite'
            ? 'police'
            : 'urgent';
        playHazardAlertChime(chimeKind, chimesOn);
        window.setTimeout(() => {
          speakCue(phrase, mapHazardToAudioCue(h.kind), 'urgent');
        }, 320);
        triggerHaptic('hazard', hapticsOn);
      }
    } else if (progState.stepIndex !== lastSpokenStepRef.current) {
      lastSpokenStepRef.current = progState.stepIndex;
      const basePhrase = buildStepSpeechPersian(
        progState.nextInstruction,
        progState.nextTurnKind,
        progState.nextTurnDistM
      );
      const followupCue = mapFollowupTurnToThenCue(progState.followupTurn);
      const followupWord =
        followupCue === 'then_right'
          ? 'سپس به راست برانید'
          : followupCue === 'then_left'
          ? 'سپس به چپ برانید'
          : followupCue === 'then_uturn'
          ? 'سپس دور بزنید'
          : followupCue === 'then_straight'
          ? 'سپس مستقیم ادامه دهید'
          : '';
      const phrase = followupWord ? `${basePhrase.replace(/\.$/, '')}، ${followupWord}.` : basePhrase;
      speakCue(
        phrase,
        mapStepToAudioCue(progState.nextTurnKind, progState.nextInstruction),
        progState.nextTurnKind === 'arrive' ? 'urgent' : 'normal',
        followupCue
      );
      triggerHaptic(progState.nextTurnKind === 'arrive' ? 'arrive' : 'turn', hapticsOn);
    }

    onUpdateNetwork((d) => {
      d.activeNavRoute = {
        points: progState.remainingPoints.length >= 2 ? progState.remainingPoints : activeRoute.points,
        traveledPoints: progState.traveledPoints,
        altRoutes: routes.filter((_, k) => k !== selectedIdx).map((r) => ({ points: r.points, color: r.color })),
        color: activeRoute.color,
        label: activeRoute.label,
      };
    }, false);
  }, [progState?.stepIndex, progState?.upcomingHazard?.clusterId, progState?.upcomingHazard?.kind, progress, open, selectedIdx, routes.length]);

  // Continuous repeating strong alert pulse for speed bumps, potholes & manholes until passed
  const activeBumpHazardKind =
    open && chimesOn && announceHazards && (simRunning || gpsWatchOn) && progState?.upcomingHazard && isShortChimeHazard(progState.upcomingHazard.kind)
      ? progState.upcomingHazard.kind
      : null;
  const activeBumpDistBucket =
    progState?.upcomingHazardDistM !== undefined
      ? getHazardRepeatIntervalMs(progState.upcomingHazardDistM)
      : 1050;

  useEffect(() => {
    if (!activeBumpHazardKind) return;
    const chime: HazardChimeKind =
      activeBumpHazardKind === 'pothole' || activeBumpHazardKind === 'manhole' ? 'pothole' : 'bump';
    playHazardAlertChime(chime, true);
    const id = window.setInterval(() => {
      playHazardAlertChime(chime, true);
      triggerHaptic('hazard', hapticsOn);
    }, activeBumpDistBucket);
    return () => window.clearInterval(id);
  }, [activeBumpHazardKind, activeBumpDistBucket, hapticsOn]);

  if (!open) return null;

  const handleQuickReport = (cat: CrowdReportCategory, srcNote = 'ثبت سریع از حالت راننده') => {
    const pt = progState?.currentPoint ?? stops[stops.length - 1] ?? Object.values(net.nodes)[0] ?? { x: 0, y: 0 };
    let createdId = '';
    onUpdateNetwork((d) => {
      const rec = submitCrowdReport(d, cat, pt.x, pt.y, srcNote);
      createdId = rec.id;
    });
    if (createdId && (!isOnline || loadSyncEndpointUrl())) {
      setPendingSyncCount(markOfflineReportPending(createdId));
    }
    const txt = `${CROWD_CATEGORY_META[cat].label} ثبت شد${!isOnline ? ' (در صف همگام‌سازی آفلاین)' : '.'}`;
    setCaption(txt);
    playReportChime(chimesOn);
    triggerHaptic('report', hapticsOn);
    onToast?.(`${CROWD_CATEGORY_META[cat].emoji} ${CROWD_CATEGORY_META[cat].label} ثبت شد`);
  };

  const handleToggleVoiceReport = () => {
    if (listening) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setListening(false);
      return;
    }
    setListening(true);
    setLastHeard('');
    const stop = startPersianVoiceReportListener({
      onTranscript: (text) => {
        setLastHeard(text);
        const match = parsePersianVoiceReportCommand(text);
        if (match) {
          handleQuickReport(match.category, `گزارش صوتی: ${text}`);
        } else {
          onToast?.(`متن شنیده‌شده «${text}» تطابق نداشت؛ بگویید دوربین سرعت، پلیس، سرعت‌گیر، چاله یا تصادف`);
        }
      },
      onError: (msg) => {
        onToast?.(msg);
        setListening(false);
      },
      onEnd: () => setListening(false),
    });
    if (!stop) setListening(false);
    else stopMicRef.current = stop;
  };

  const handleQuickSync = async () => {
    const url = loadSyncEndpointUrl();
    if (!url) {
      onToast?.('ابتدا آدرس سرور همگام‌سازی را در پنل لایه‌های باز ذخیره کنید');
      return;
    }
    setSyncBusy(true);
    const res = await syncReportsToEndpoint(url, net);
    setSyncBusy(false);
    onToast?.(res.message);
  };

  const togglePlay = () => {
    setSimRunning((r) => {
      const next = !r;
      if (next && progress === 0) {
        speakCue('مسیریاب آماده است.', 'start', 'urgent');
        triggerHaptic('turn', hapticsOn);
      }
      return next;
    });
  };

  // 1-Click Live Demo Run: picks a real multi-turn Shiraz route, drops 4 test hazards on it,
  // switches to Map-First Floating HUD, and starts simulated driving immediately!
  const handleRunDemoRoute = () => {
    const demo = findDemoNavigationRoute(net);
    if (!demo) {
      onToast?.('شبکه فعلی گره‌های متصل کافی برای مسیر نمونه ندارد');
      return;
    }
    const pts = demo.route.points;
    const atFrac = (f: number) => pts[Math.max(0, Math.min(pts.length - 1, Math.floor(f * (pts.length - 1))))];
    const pBump = atFrac(0.24);
    const pCam = atFrac(0.46);
    const pPot = atFrac(0.66);
    const pPol = atFrac(0.84);
    const demoDraft: ShirazNetwork = { ...net, crowdReports: [...(net.crowdReports ?? [])] };
    submitCrowdReport(demoDraft, 'speed_bump', pBump.x, pBump.y, 'تست نمونه');
    submitCrowdReport(demoDraft, 'speed_cam', pCam.x, pCam.y, 'تست نمونه');
    submitCrowdReport(demoDraft, 'pothole', pPot.x, pPot.y, 'تست نمونه');
    submitCrowdReport(demoDraft, 'police', pPol.x, pPol.y, 'تست نمونه');
    onUpdateNetwork((d) => {
      submitCrowdReport(d, 'speed_bump', pBump.x, pBump.y, 'تست نمونه');
      submitCrowdReport(d, 'speed_cam', pCam.x, pCam.y, 'تست نمونه');
      submitCrowdReport(d, 'pothole', pPot.x, pPot.y, 'تست نمونه');
      submitCrowdReport(d, 'police', pPol.x, pPol.y, 'تست نمونه');
    });
    const demoStops = [demo.origin, demo.dest];
    setStops(demoStops);
    const opts = planMultiStopNavigation(
      demoDraft,
      demoStops.map((s) => s.nodeId ?? { x: s.x, y: s.y }),
      true
    );
    if (opts[0]) {
      setRoutes(opts);
      setSelectedIdx(0);
      setProgress(0);
      lastSpokenStepRef.current = -1;
      announcedHazardsRef.current.clear();
      setFloatingMode(true);
      setSimRunning(true);
      onFocusPoint?.(opts[0].points[0].x, opts[0].points[0].y);
      speakCue('مسیریاب آماده است.', 'start', 'urgent');
      onToast?.('مسیر نمونه شیراز با ۴ هشدار آزمایشی (سرعت‌گیر، دوربین، چاله، پلیس) شروع شد');
    }
  };

  // --- Phase X/Z: MAP-FIRST FLOATING NAVIGATION HUD (map stays 100% visible & interactive!) ---
  if (floatingMode && !mapPickActive) {
    const gpsBadge =
      gpsState === 'strong'
        ? { txt: `GPS قوی${gpsAccuracyM ? ` ±${gpsAccuracyM}m` : ''}`, cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50' }
        : gpsState === 'weak'
        ? { txt: `GPS ضعیف${gpsAccuracyM ? ` ±${gpsAccuracyM}m` : ''}`, cls: 'bg-amber-500/25 text-amber-200 border-amber-400/60' }
        : gpsState === 'lost'
        ? { txt: 'GPS قطع', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/60' }
        : gpsState === 'approx'
        ? { txt: 'موقعیت تخمینی', cls: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/60' }
        : { txt: 'حالت شبیه‌ساز', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' };
    return (
      <div className="fixed inset-0 z-[1200] pointer-events-none flex flex-col justify-between p-2.5 sm:p-3">
        {/* Floating Top Maneuver — High-Contrast Black Header + White Upcoming Hazard Strip */}
        <div className="pointer-events-auto w-full max-w-md mx-auto space-y-1.5">
          <div className="rounded-2xl bg-black/95 text-white p-2.5 shadow-2xl border border-slate-700/80 space-y-1.5">
          {/* Compact Connectivity & Current Road Bar */}
          <div className="flex items-center justify-between gap-1.5 text-[7.8px] font-bold">
            <div className="flex items-center gap-1 flex-wrap">
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border ${isOnline ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' : 'bg-rose-500/25 text-rose-200 border-rose-400/60'}`}>
                {isOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                {isOnline ? 'آنلاین' : 'آفلاین'}
              </span>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border ${gpsBadge.cls}`}>
                <MapPin className="w-2.5 h-2.5" /> {gpsBadge.txt}
              </span>
            </div>
            {lastRoadName && (
              <span className="text-slate-300 truncate max-w-[44%]">{lastRoadName}</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0 shadow">
              <TurnArrowIcon turn={progState?.nextTurnKind ?? 'start'} className="w-7 h-7 stroke-[2.6]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-black text-white tabular-nums leading-none">
                  {progState
                    ? progState.nextTurnKind === 'arrive'
                      ? 'رسیدید!'
                      : formatDistancePersian(progState.nextTurnDistM)
                    : 'حالت نقشه باز'}
                </span>
                <span className="text-[9.5px] font-bold text-sky-300 tabular-nums">
                  {progState
                    ? `ساعت ${formatClockEtaPersian(progState.remainingEtaMin)} · ${formatEtaPersian(progState.remainingEtaMin)}`
                    : 'بدون مسیر فعال'}
                </span>
              </div>
              <div className="text-[11px] font-extrabold text-sky-200 truncate mt-0.5">
                {progState?.nextInstruction ?? 'نقشه زنده آماده است — برای انتخاب مقصد پنجره را باز کنید'}
              </div>
              {progState?.followupTurn && mapFollowupTurnToThenCue(progState.followupTurn) && (
                <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-[8px] font-bold text-emerald-200">
                  <span>
                    سپس{' '}
                    {progState.followupTurn === 'right' || progState.followupTurn === 'exit_right'
                      ? 'به راست'
                      : progState.followupTurn === 'left' || progState.followupTurn === 'exit_left'
                      ? 'به چپ'
                      : progState.followupTurn === 'uturn'
                      ? 'دور بزنید'
                      : 'مستقیم'}
                    {progState.followupDistM ? ` (${formatDistancePersian(progState.followupDistM)})` : ''}
                  </span>
                </div>
              )}
            </div>
            <button
              onClick={() => setFloatingMode(false)}
              className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 shrink-0"
              title="باز کردن کاکپیت کامل"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-rose-600/80 shrink-0"
              title="بستن"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 1-Tap Alternative Route Switcher mid-drive */}
          {routes.length > 1 && (
            <div className="flex gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {routes.map((rt, idx) => (
                <button
                  key={`${rt.profile}_${idx}`}
                  onClick={() => handleSwitchRoute(idx)}
                  className={`px-2 py-1 rounded-lg border text-[8.2px] font-bold whitespace-nowrap transition flex items-center gap-1 ${
                    selectedIdx === idx
                      ? 'bg-white text-slate-950 border-white shadow'
                      : 'bg-white/10 text-slate-200 border-white/15 hover:bg-white/20'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: rt.color }} />
                  <span>{rt.label}</span>
                  <span className="tabular-nums opacity-80">{Math.max(1, Math.round(rt.etaMin))}د</span>
                  {rt.profile === 'multimodal' && rt.fareToman !== undefined && (
                    <span className="tabular-nums opacity-80">· {Math.round(rt.fareToman / 1000)}ه.ت</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Weak/Lost GPS Recovery Strip */}
          {(gpsState === 'weak' || gpsState === 'lost' || !isOnline) && onRequestMapPick && (
            <div className="rounded-lg bg-indigo-500/20 border border-indigo-400/50 px-2 py-1 flex items-center justify-between gap-2 text-[8.2px]">
              <span className="text-indigo-100 font-bold flex items-center gap-1 truncate">
                <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                {gpsState === 'lost'
                  ? 'GPS قطع است — موقعیت تقریبی را انتخاب کنید'
                  : gpsState === 'weak'
                  ? 'دقت GPS پایین است — تخمین مسیر فعال'
                  : 'آفلاین — تمام محاسبات و صداها محلی اجرا می‌شوند'}
              </span>
              <button
                onClick={() => onRequestMapPick('approx')}
                className="px-2 py-0.5 rounded-md bg-indigo-500 hover:bg-indigo-400 text-white font-extrabold shrink-0"
              >
                موقعیت تقریبی
              </button>
            </div>
          )}

          {nearbyHistoricalPolice && !progState?.upcomingHazard && (
            <div className="rounded-lg bg-indigo-500/15 border border-indigo-400/40 px-2 py-0.5 text-[8px] font-bold text-indigo-200 flex justify-between opacity-85">
              <span>
                سابقه حضور پلیس{nearbyHistoricalPolice.category === 'police_opposite' ? ' (لاین مجاور)' : ''} — احتمال تکرار {nearbyHistoricalPolice.likelihoodPct}٪
              </span>
              <span className="tabular-nums shrink-0">{formatDistancePersian(nearbyHistoricalPolice.distM)}</span>
            </div>
          )}
          {caption && (
            <div className="text-[8.5px] text-sky-200 truncate flex items-center gap-1">
              <Volume2 className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>{caption}</span>
            </div>
          )}
          </div>

          {/* Crisp White Upcoming Hazard Strip (high-contrast daylight style) */}
          {progState?.upcomingHazard && (
            <div className="rounded-2xl bg-white text-slate-950 px-3 py-2 shadow-xl border border-slate-200 flex items-center justify-between gap-2 text-[11px] font-black">
              <span className="tabular-nums text-slate-900 shrink-0">
                {progState.upcomingHazardDistM !== undefined ? formatDistancePersian(progState.upcomingHazardDistM) : ''}
              </span>
              <span className="truncate flex-1 text-center">{progState.upcomingHazard.label}</span>
              <span className="w-6 h-6 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-xs shrink-0">!</span>
            </div>
          )}

          {/* Phase CG: Neshan-style Highway Amenities Strip, Safety-Gated Geo-Ads, 5-Mode Selector, 3x3 Report Grid, Offline Packs & Share */}
          {activeRoute && (
            <NavigatorNeshanOverlays
              routePoints={activeRoute.points}
              routeLengthM={activeRoute.distanceM}
              progressedM={progState?.traveledM ?? 0}
              speedKmh={lastSpeedKmh ?? 0}
              nextManeuverDistM={progState?.nextTurnDistM ?? 999}
              hasActiveHazard={Boolean(progState?.upcomingHazard)}
              onAddWaypoint={(pt, name) => {
                setStops((prev) =>
                  prev.length >= 2
                    ? [...prev.slice(0, prev.length - 1), { label: name, x: pt.x, y: pt.y }, prev[prev.length - 1]]
                    : [...prev, { label: name, x: pt.x, y: pt.y }],
                );
              }}
              onQuickReport={(_rid, label) => {
                onToast?.(`گزارش «${label}» ثبت شد`);
              }}
              onToast={onToast}
            />
          )}

          {/* Side Floating Compass ('شمال') + Quick Report ('+') */}
          <div className="flex items-center justify-between px-0.5 pt-1 pointer-events-none">
            <button
              onClick={() => {
                setAutoFollowMap(true);
                const pt = progState?.currentPoint ?? stops[0];
                if (pt) onFocusPoint?.(pt.x, pt.y);
                onToast?.('نمای نقشه روی شمال و موقعیت فعال قفل شد');
              }}
              className="pointer-events-auto w-11 h-11 rounded-full bg-slate-900/90 text-white border border-slate-600 shadow-lg text-[9.5px] font-extrabold"
              title="هم‌ترازی به سمت شمال"
            >
              شمال
            </button>
            <button
              onClick={() => { setFloatingMode(false); setTab('report'); }}
              className="pointer-events-auto w-11 h-11 rounded-2xl bg-white text-slate-900 border border-slate-300 shadow-lg font-black text-lg"
              title="ثبت سریع گزارش مردمی"
            >
              +
            </button>
          </div>
        </div>

        {/* Bottom Twin Action Pills ('مسیرهای دیگر' / 'برگرد به مسیر') + Telemetry Summary Bar */}
        <div className="pointer-events-auto w-full max-w-md mx-auto space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <button
              onClick={() => { setFloatingMode(false); setTab('route'); }}
              className="flex-1 py-2 rounded-full bg-white text-slate-900 font-extrabold text-[10.5px] shadow-lg border border-slate-200"
            >
              ⇄ مسیرهای دیگر
            </button>
            <button
              onClick={() => {
                setAutoFollowMap(true);
                const pt = progState?.currentPoint ?? stops[0];
                if (pt) onFocusPoint?.(pt.x, pt.y);
              }}
              className="flex-1 py-2 rounded-full bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-[10.5px] shadow-lg"
            >
              ▲ برگرد به مسیر
            </button>
          </div>
        <div className="rounded-2xl bg-slate-900/94 text-white px-2.5 py-2 shadow-2xl border border-slate-700/80 backdrop-blur-md flex items-center justify-between gap-2 text-[10px]">
          <div className="flex items-center gap-1.5">
            {/* Speedometer */}
            <div className={`rounded-xl px-2 py-1 text-center border ${isOverspeed ? 'bg-rose-600/85 border-rose-300 animate-pulse' : 'bg-white/10 border-white/10'}`}>
              <div className="text-[6.5px] text-slate-200">سرعت</div>
              <div className="font-extrabold tabular-nums leading-tight text-[11px]">{lastSpeedKmh ?? '—'} <span className="text-[6px] font-normal">km/h</span></div>
            </div>
            {/* Authentic Red-Rimmed Road Speed Limit Sign */}
            <div
              className="w-9 h-9 rounded-full bg-white border-[3px] border-rose-600 text-slate-950 flex flex-col items-center justify-center shrink-0 shadow"
              title="حداکثر سرعت مجاز معبر فعلی"
            >
              <span className="text-[10.5px] font-black tabular-nums leading-none">{currentSpeedLimit ?? '—'}</span>
              <span className="text-[5.5px] font-bold leading-none text-slate-500">مجاز</span>
            </div>
            {/* Remaining Distance + Progress */}
            {progState && (
              <div className="rounded-xl bg-white/10 px-2 py-1 text-center border border-white/10 hidden sm:block">
                <div className="text-[6.5px] text-slate-300">باقی‌مانده</div>
                <div className="font-extrabold tabular-nums leading-tight text-[9.5px]">
                  {progState.remainingM >= 1000 ? `${(progState.remainingM / 1000).toFixed(1)}k` : `${progState.remainingM}m`} · {progState.progressPct}٪
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1">
            {activeRoute && (
              <button
                onClick={togglePlay}
                className={`px-2.5 py-2 rounded-xl font-extrabold flex items-center gap-1 text-[9.5px] ${
                  simRunning ? 'bg-amber-500 text-slate-950' : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {simRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {simRunning ? 'توقف' : 'شروع'}
              </button>
            )}
            <button
              onClick={handleToggleVoiceReport}
              className={`p-2 rounded-xl border ${
                listening ? 'bg-rose-600 border-rose-400 animate-pulse' : 'bg-indigo-600 border-indigo-500'
              }`}
              title="گزارش صوتی هندزفری"
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              onClick={cycleVoiceRate}
              className="px-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[8.5px] font-extrabold tabular-nums text-sky-300"
              title="تغییر سریع سرعت خواندن"
            >
              {voiceRate.toFixed(2).replace(/0$/, '')}×
            </button>
            <button
              onClick={cycleAudioMode}
              className={`p-2 rounded-xl border ${
                audioMode === 'full'
                  ? 'bg-sky-600 border-sky-500'
                  : audioMode === 'alerts_only'
                  ? 'bg-amber-500 border-amber-400 text-slate-950'
                  : 'bg-slate-800 border-slate-700'
              }`}
              title={
                audioMode === 'full'
                  ? 'حالت صدا: سخنگو و هشدارها (تغییر به فقط هشدار)'
                  : audioMode === 'alerts_only'
                  ? 'حالت صدا: فقط هشدارها (تغییر به خاموش)'
                  : 'حالت صدا: خاموش (تغییر به کامل)'
              }
            >
              {audioMode === 'full' ? (
                <Volume2 className="w-4 h-4" />
              ) : audioMode === 'alerts_only' ? (
                <Bell className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
        </div>
      </div>
    );
  }

  const shellCls = nightTheme
    ? 'bg-slate-950/95 border-slate-800 text-slate-100'
    : 'bg-white/95 border-slate-200 text-slate-900';
  const cardCls = nightTheme
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-slate-50 border-slate-200 text-slate-900';
  const inputCls = nightTheme
    ? 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-400'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400';

  return (
    <div
      className={
        mapPickActive
          ? 'hidden'
          : 'fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-md'
      }
    >
      {xrayOpen && <PropertyXrayBuilder onClose={() => setXrayOpen(false)} />}
      <div className={`w-full max-w-md max-h-[93vh] flex flex-col rounded-3xl shadow-2xl border overflow-hidden ${shellCls}`}>
        {/* Top Cockpit Header */}
        {liveAlert && (
          <div className="px-3 py-1.5 bg-amber-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-between gap-2 shrink-0">
            <span className="truncate">⚡ {liveAlert.message}</span>
            <button onClick={() => setLiveAlert(null)} className="px-1.5 py-0.5 rounded bg-slate-950/15 text-[9px] shrink-0">
              بستن
            </button>
          </div>
        )}
        <div className={`flex items-center justify-between px-3 py-2.5 border-b shrink-0 ${nightTheme ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-slate-50'}`}>
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-2xl bg-gradient-to-br from-sky-500 to-emerald-500 flex items-center justify-center text-white shadow shrink-0">
              <Navigation className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-xs leading-tight truncate">کاکپیت مسیریاب شیراز</div>
              <div className={`text-[8.5px] font-semibold truncate ${nightTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                {audioMode === 'full'
                  ? useEmbeddedPack
                    ? `پک صوتی فارسی استودیویی فعال (${voicePack === 'warm' ? 'voice-04' : 'voice-03'})`
                    : 'سخنگوی TTS مرورگر فعال'
                  : audioMode === 'alerts_only'
                  ? 'فقط زنگ هشدارها فعال (سخنگو خاموش)'
                  : 'تمام صداها خاموش (زیرنویس زنده فعال)'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => setXrayOpen(true)} className="p-1.5 rounded-xl border bg-sky-50 text-sky-800 text-xs" title="ترسیم شماتیک ملک (آزمایشی)">نقشه ملک</button>
            <button
              onClick={() => setFloatingMode(true)}
              className={`p-1.5 rounded-xl border transition ${nightTheme ? 'bg-slate-800 border-slate-700 text-sky-300' : 'bg-sky-50 border-sky-200 text-sky-700'}`}
              title="حالت شناور روی نقشه تمام‌صفحه (Map-First)"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setNightTheme((n) => !n)}
              className={`p-1.5 rounded-xl border transition ${nightTheme ? 'bg-slate-800 border-slate-700 text-amber-300' : 'bg-white border-slate-200 text-slate-700'}`}
              title="حالت روز / شب"
            >
              {nightTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={handleQuickSync}
              disabled={syncBusy}
              className={`p-1.5 rounded-xl border transition disabled:opacity-50 ${nightTheme ? 'bg-teal-950 border-teal-800 text-teal-300' : 'bg-teal-50 border-teal-300 text-teal-800'}`}
              title="همگام‌سازی فوری گزارش‌ها"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={cycleAudioMode}
              className={`p-1.5 rounded-xl border transition ${
                audioMode === 'full'
                  ? 'bg-sky-600 text-white border-sky-700 shadow-sm'
                  : audioMode === 'alerts_only'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                  : nightTheme
                  ? 'bg-slate-800 border-slate-700 text-slate-400'
                  : 'bg-white border-slate-200 text-slate-500'
              }`}
              title="چرخش حالت صدا: کامل / فقط هشدار / خاموش"
            >
              {audioMode === 'full' ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : audioMode === 'alerts_only' ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              onClick={onClose}
              className={`p-1.5 rounded-xl border transition ${nightTheme ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-white border-slate-200 hover:bg-slate-100'}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hero Maneuver & Live Hazard Banner */}
        {activeRoute && progState && (
          <div className="px-3 pt-2.5 shrink-0 space-y-2">
            <div className="rounded-2xl bg-gradient-to-l from-slate-900 via-sky-950 to-slate-900 text-white p-3 shadow-lg border border-sky-500/30 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/95 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
                  <TurnArrowIcon turn={progState.nextTurnKind} className="w-7 h-7 stroke-[2.6]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-lg font-extrabold tabular-nums text-emerald-300 leading-none">
                      {progState.nextTurnKind === 'arrive' ? 'رسیدید!' : formatDistancePersian(progState.nextTurnDistM)}
                    </span>
                    <span className="text-[10px] font-bold text-sky-300 shrink-0 tabular-nums">
                      {formatEtaPersian(progState.remainingEtaMin)}
                    </span>
                  </div>
                  <div className="text-[11.5px] font-bold text-white leading-snug truncate mt-0.5">
                    {progState.nextInstruction}
                  </div>
                </div>
              </div>

              {progState.upcomingHazard && (
                <div className="rounded-xl bg-amber-500/20 border border-amber-400/60 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[9.5px] font-extrabold text-amber-200 animate-pulse">
                  <span className="truncate">{progState.upcomingHazard.label}</span>
                  {progState.upcomingHazardDistM !== undefined && (
                    <span className="shrink-0 tabular-nums">{formatDistancePersian(progState.upcomingHazardDistM)}</span>
                  )}
                </div>
              )}

              {caption && (
                <div className="rounded-lg bg-black/35 px-2 py-1 text-[9px] text-sky-200 font-semibold leading-tight flex items-center gap-1.5">
                  <Volume2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="line-clamp-2">{caption}</span>
                </div>
              )}

              <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-l from-emerald-400 to-sky-400 transition-all duration-300"
                  style={{ width: `${progState.progressPct}%` }}
                />
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center text-[8.5px]">
                <div className={`rounded-xl py-1 border ${isOverspeed ? 'bg-rose-600/80 border-rose-300 animate-pulse' : 'bg-white/10 border-transparent'}`}>
                  <div className="text-slate-200 text-[7.5px]">سرعت / مجاز</div>
                  <div className="font-extrabold tabular-nums text-[10px]">
                    {lastSpeedKmh ?? '—'} <span className="text-rose-200 text-[8.5px]">/ {currentSpeedLimit ?? '—'}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 py-1">
                  <div className="text-slate-300 text-[7.5px]">ساعت رسیدن</div>
                  <div className="font-extrabold tabular-nums text-[10.5px] text-emerald-300">{formatClockEtaPersian(progState.remainingEtaMin)}</div>
                </div>
                <div className="rounded-xl bg-white/10 py-1">
                  <div className="text-slate-300 text-[7.5px]">باقی‌مانده</div>
                  <div className="font-extrabold tabular-nums text-[10px]">{progState.remainingM >= 1000 ? `${(progState.remainingM / 1000).toFixed(1)}k` : `${progState.remainingM}m`} · {progState.progressPct}٪</div>
                </div>
                <div className="rounded-xl bg-white/10 py-1">
                  <div className="text-slate-300 text-[7.5px]">شبکه / GPS</div>
                  <div className="font-extrabold text-[8.5px] truncate px-0.5">
                    {isOnline ? 'آنلاین' : 'آفلاین'} · {gpsState === 'strong' ? 'قوی' : gpsState === 'weak' ? 'ضعیف' : gpsState === 'lost' ? 'قطع' : gpsState === 'approx' ? 'تخمینی' : 'شبیه'}
                  </div>
                </div>
              </div>

              <div className="flex gap-1.5">
                <button
                  onClick={togglePlay}
                  className={`flex-1 py-2 rounded-xl font-extrabold text-[10.5px] flex items-center justify-center gap-1.5 shadow transition ${
                    simRunning ? 'bg-amber-500 hover:bg-amber-600 text-slate-950' : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'
                  }`}
                >
                  {simRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {simRunning ? 'توقف هدایت' : 'شروع هدایت و شبیه‌سازی'}
                </button>
                <button
                  onClick={() => setFloatingMode(true)}
                  className="px-2.5 rounded-xl bg-sky-600/90 hover:bg-sky-500 font-bold text-[9.5px]"
                >
                  نقشه باز
                </button>
                <button
                  onClick={() => {
                    setProgress(0);
                    setSimRunning(false);
                    lastSpokenStepRef.current = -1;
                    announcedHazardsRef.current.clear();
                  }}
                  className="px-2.5 rounded-xl bg-white/15 hover:bg-white/25 font-bold text-[9.5px]"
                >
                  از نو
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Phase BK: Eco-Score Fuel/CO2 & 1-Tap Live ETA Share Strip */}
        {activeRoute && (() => {
          const eco = ecoMap.get(String(selectedIdx));
          const destLbl = stops[stops.length - 1]?.label ?? 'مقصد';
          if (!eco) return null;
          return (
            <div className="px-3 pt-1.5 shrink-0">
              <div className={`rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[8.8px] ${cardCls}`}>
                <div className="flex items-center gap-2 min-w-0 tabular-nums">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold shrink-0">
                    🌱 Eco {eco.ecoScore}
                  </span>
                  <span className="truncate">
                    مصرف: <b>{eco.estFuelLiters} L</b> ({eco.estFuelCostToman.toLocaleString('fa-IR')} ت) · CO₂: {eco.estCo2Kg} kg
                  </span>
                </div>
                <button
                  onClick={() => {
                    const txt = buildEtaShareText(destLbl, progState?.remainingEtaMin ?? activeRoute.etaMin, progState?.remainingM ?? activeRoute.distanceM);
                    navigator.clipboard?.writeText(txt).catch(() => undefined);
                    onToast?.('متن زمان رسیدن (ETA) کپی شد — آماده ارسال برای خانواده');
                  }}
                  className="shrink-0 px-2 py-1 rounded-lg bg-sky-600 text-white font-bold text-[8.5px]"
                >
                  ارسال ETA
                </button>
              </div>
            </div>
          );
        })()}

        {/* Phase BC: In-navigation "Still There? / Resolved" pill & Clinic Nearest Parking Alert */}
        {(() => {
          const nearbyF = progState?.currentPoint
            ? findNearbyFrictionPrompt(
                net.crowdReports,
                progState.currentPoint,
                new Set(dismissedFrictionIds),
                95,
              )
            : null;
          const destPt = stops.length >= 2 ? stops[stops.length - 1] : null;
          const clinicAlert = destPt ? findClinicParkingAlert(net, destPt, 180) : null;
          if (!nearbyF && !clinicAlert) return null;
          return (
            <div className="px-3 pt-2 space-y-1.5 shrink-0">
              {nearbyF && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 text-amber-950 px-2.5 py-2 flex items-center justify-between gap-2 text-[9.5px]">
                  <span className="font-extrabold truncate">
                    {nearbyF.emoji} {nearbyF.label} ({nearbyF.distM}m) — هنوز هست؟
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        recordReporterFeedback(nearbyF.report.reporterId, true);
                        onUpdateNetwork((d) => {
                          const target = d.crowdReports?.find((r) => r.id === nearbyF.report.id);
                          if (target) target.upvotes = (target.upvotes ?? 0) + 1;
                        });
                        setDismissedFrictionIds((p) => [...p, nearbyF.report.id]);
                        onToast?.('تأیید شما ثبت شد و اعتبار گزارش‌گر افزایش یافت');
                      }}
                      className="px-2 py-1 rounded-lg bg-amber-600 text-white font-bold"
                    >
                      بله
                    </button>
                    <button
                      onClick={() => {
                        recordReporterFeedback(nearbyF.report.reporterId, false);
                        onUpdateNetwork((d) => {
                          const target = d.crowdReports?.find((r) => r.id === nearbyF.report.id);
                          if (target) target.downvotes = (target.downvotes ?? 0) + 1;
                        });
                        setDismissedFrictionIds((p) => [...p, nearbyF.report.id]);
                        onToast?.('گزارش «رفع شد» ثبت گردید');
                      }}
                      className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                    >
                      رفع شد
                    </button>
                  </div>
                </div>
              )}
              {clinicAlert && (
                <div className="rounded-xl bg-rose-50 border border-rose-300 text-rose-950 px-2.5 py-2 text-[9.5px] space-y-0.5">
                  <div className="font-extrabold">
                    🏥 پارکینگ مقصد محدود است ({clinicAlert.clinicTitle} · کسری {clinicAlert.deficit} خودرو)
                  </div>
                  {clinicAlert.suggestion ? (
                    <div className="text-[9px] text-rose-900">
                      پیشنهاد جایگزین: <b>{clinicAlert.suggestion.name}</b> — {clinicAlert.suggestion.distM} متر ({clinicAlert.suggestion.walkMin} دقیقه پیاده‌روی)
                    </div>
                  ) : (
                    <div className="text-[9px] text-rose-900">توصیه: از محل پیاده/سوارشدن کوتاه استفاده کنید و از پارک دوبل در لاین آمبولانس خودداری نمایید.</div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Scrollable Active Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3 space-y-2.5 text-[10px]">
          {tab === 'route' && (
            <>
              {/* Phase BQ: Live Crisis Mode Driver Alert + 1-tap Safe Free Shelter Parking */}
              {(() => {
                const cSnap = detectActiveCrisisSnapshot(net);
                if (cSnap.activeClosedByCrisis === 0 && cSnap.freeShelterLots === 0) return null;
                return (
                  <div className="rounded-xl bg-rose-700 text-white px-2.5 py-2 flex items-center justify-between gap-2 shadow-sm">
                    <div className="text-[9px] leading-snug">
                      <div className="font-extrabold">⚠️ هشدار وضعیت بحران شهری فعال است</div>
                      <div className="opacity-90">
                        {cSnap.activeClosedByCrisis} معبر پرریسک مسدود شده · {cSnap.freeShelterLots} پارکینگ امن رایگان
                      </div>
                    </div>
                    <button
                      onClick={() => setTab('parking')}
                      className="px-2 py-1 rounded-lg bg-white text-rose-800 font-extrabold text-[8.5px] shrink-0"
                    >
                      پارکینگ امن رایگان
                    </button>
                  </div>
                );
              })()}

              {/* Phase BI: 1-tap Frequent Place Shortcuts (Home / Work / School / Clinic) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[8.8px] font-bold opacity-75 px-0.5">
                  <span>دسترسی سریع به مقاصد پرتردد (کلیک: مسیر / خالی: ذخیره مقصد فعلی)</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['home', 'work', 'school', 'clinic'] as QuickSlotKey[]).map((sk) => {
                    const meta = QUICK_SLOT_META[sk];
                    const saved = quickShortcuts[sk];
                    return (
                      <button
                        key={sk}
                        onClick={() => {
                          if (saved) {
                            onFocusPoint?.(saved.x, saved.y);
                            setStops((prev) => [
                              ...(prev.length >= 1 ? [prev[0]] : []),
                              { label: `${meta.emoji} ${saved.label}`, x: saved.x, y: saved.y, nodeId: saved.nodeId },
                            ]);
                            onToast?.(`مقصد سریع تنظیم شد: ${saved.label}`);
                          } else {
                            const ref =
                              stops[stops.length - 1] ??
                              progState?.currentPoint ??
                              Object.values(net.nodes)[0];
                            if (!ref) return;
                            const next = saveQuickShortcut({
                              slot: sk,
                              label: (ref as any).label || meta.title,
                              x: ref.x,
                              y: ref.y,
                              nodeId: (ref as any).nodeId,
                            });
                            setQuickShortcuts(next);
                            onToast?.(`${meta.emoji} «${meta.title}» ذخیره شد؛ از این پس با یک لمس مسیریابی می‌شود`);
                          }
                        }}
                        className={`py-1.5 px-1 rounded-xl border text-center transition text-[8.5px] font-extrabold leading-tight ${
                          saved
                            ? 'bg-sky-50 border-sky-300 text-sky-950'
                            : nightTheme
                            ? 'bg-slate-900 border-slate-700 text-slate-300'
                            : 'bg-slate-50 border-dashed border-slate-300 text-slate-600'
                        }`}
                      >
                        <div className="text-base leading-none">{meta.emoji}</div>
                        <div className="truncate mt-0.5">{meta.title}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Phase BJ: Predictive Commute Card (Morning -> Work / Evening -> Home) */}
              {(() => {
                const nowHr = new Date().getHours();
                const targetSlot: QuickSlotKey = nowHr >= 5 && nowHr <= 12 ? 'work' : 'home';
                const target = quickShortcuts[targetSlot];
                if (!target) return null;
                const sm = QUICK_SLOT_META[targetSlot];
                return (
                  <button
                    onClick={() => {
                      onFocusPoint?.(target.x, target.y);
                      const next = [...stops.slice(0, 1), { label: `${sm.emoji} ${target.label}`, x: target.x, y: target.y, nodeId: target.nodeId }];
                      setStops(next);
                      if (next.length >= 2) handlePlan(next);
                      onToast?.(`پیشنهاد زمان‌بندی‌شده: مسیر تا ${sm.title}`);
                    }}
                    className="w-full rounded-xl bg-gradient-to-l from-sky-600 to-indigo-600 text-white px-3 py-2 flex items-center justify-between gap-2 text-[9.5px] font-bold shadow-sm"
                  >
                    <span>
                      {nowHr >= 5 && nowHr <= 12 ? '🌅 پیشنهاد صبحگاهی:' : '🌆 پیشنهاد عصرگاهی:'} حرکت به سمت{' '}
                      <b>{sm.emoji} {target.label}</b>
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white/20 text-[8.5px]">شروع سریع</span>
                  </button>
                );
              })()}

              <div className="flex gap-1.5">
                <button
                  onClick={handleRunDemoRoute}
                  className="flex-1 py-2 px-2.5 rounded-xl bg-gradient-to-l from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white font-extrabold text-[9.2px] shadow-md flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  تست زنده مسیر نمونه شیراز (۴ هشدار صوتی)
                </button>
                <button
                  onClick={() => {
                    let removed = 0;
                    onUpdateNetwork((d) => {
                      const before = d.crowdReports?.length ?? 0;
                      d.crowdReports = (d.crowdReports ?? []).filter((r) => r.note !== 'تست نمونه');
                      removed = before - d.crowdReports.length;
                    });
                    onToast?.(removed > 0 ? `${removed} هشدار آزمایشی پاک شد` : 'هشدار آزمایشی فعالی وجود ندارد');
                  }}
                  className={`px-2.5 rounded-xl border text-[8.5px] font-bold flex items-center gap-1 shrink-0 ${
                    nightTheme ? 'bg-slate-900 border-slate-700 text-rose-300 hover:bg-slate-800' : 'bg-white border-rose-200 text-rose-600 hover:bg-rose-50'
                  }`}
                  title="پاک‌سازی گزارش‌های آزمایشی تست نمونه"
                >
                  <Trash2 className="w-3 h-3" /> پاک تست
                </button>
              </div>

              {onRequestMapPick && (
                <div className="grid grid-cols-4 gap-1">
                  <button
                    onClick={() => onRequestMapPick('origin')}
                    className="py-1.5 px-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 font-extrabold text-[8.5px] flex items-center justify-center gap-0.5 text-emerald-600"
                  >
                    <Crosshair className="w-3 h-3" /> مبدأ
                  </button>
                  <button
                    onClick={() => onRequestMapPick('waypoint')}
                    className="py-1.5 px-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 font-extrabold text-[8.5px] flex items-center justify-center gap-0.5 text-amber-600"
                  >
                    <Crosshair className="w-3 h-3" /> میانی
                  </button>
                  <button
                    onClick={() => onRequestMapPick('destination')}
                    className="py-1.5 px-1 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 font-extrabold text-[8.5px] flex items-center justify-center gap-0.5 text-rose-600"
                  >
                    <Crosshair className="w-3 h-3" /> مقصد
                  </button>
                  <button
                    onClick={() => onRequestMapPick('approx')}
                    className="py-1.5 px-1 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 font-extrabold text-[8.5px] flex items-center justify-center gap-0.5 text-indigo-600"
                    title="در زمان اختلال GPS موقعیت تقریبی خود را دستی روی نقشه مشخص کنید"
                  >
                    <MapPin className="w-3 h-3" /> تقریبی
                  </button>
                </div>
              )}

              <div className="space-y-1">
                <div className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 ${inputCls}`}>
                  <Search className="w-4 h-4 text-sky-500 shrink-0" />
                  <input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="جستجوی مبدأ، مقصد میانی یا مقصد نهایی..."
                    className="flex-1 bg-transparent outline-none text-[10px]"
                  />
                </div>
                <div className="max-h-28 overflow-y-auto studio-scroll space-y-0.5">
                  {matches.map((m) => (
                    <button
                      key={`${m.kind}_${m.id}`}
                      onClick={() => {
                        const next = [...stops, { label: m.label, x: m.x, y: m.y, nodeId: m.nodeId }];
                        setStops(next);
                        setSearchQ('');
                        if (next.length >= 2) handlePlan(next);
                      }}
                      className={`w-full text-right flex items-center justify-between px-2.5 py-1.5 rounded-xl transition ${nightTheme ? 'hover:bg-slate-800' : 'hover:bg-sky-50'}`}
                    >
                      <span className="truncate font-semibold">{m.kind === 'favorite' ? '⭐ ' : ''}{m.label}</span>
                      <span className="text-[8.5px] text-sky-600 font-bold flex items-center gap-0.5 shrink-0">
                        <Plus className="w-3 h-3" /> افزودن
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {stops.length > 0 && (
                <div className={`rounded-2xl border p-2 space-y-1 ${cardCls}`}>
                  <div className="flex items-center justify-between font-extrabold text-[9.2px]">
                    <span>زنجیره مقاصد ({stops.length} نقطه)</span>
                    <button onClick={() => { setStops([]); setRoutes([]); }} className="text-rose-500 text-[8.5px] underline">
                      پاک‌کردن همه
                    </button>
                  </div>
                  {stops.map((st, idx) => (
                    <div key={idx} className={`flex items-center justify-between rounded-xl px-2 py-1 text-[9px] border ${nightTheme ? 'bg-slate-950 border-slate-800' : 'bg-white border-sky-200'}`}>
                      <span className="font-bold truncate">
                        {idx === 0 ? '🟢 مبدأ:' : idx === stops.length - 1 ? '🔴 مقصد:' : `🟡 میانی ${idx}:`} {st.label}
                      </span>
                      <button onClick={() => setStops((cur) => cur.filter((_, k) => k !== idx))} className="text-rose-500 shrink-0">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {stops.length >= 2 && (
                    <button
                      onClick={() => handlePlan()}
                      className="w-full py-2 mt-1 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-[10px] shadow"
                    >
                      محاسبه مجدد مسیرها ({stops.length} نقطه)
                    </button>
                  )}
                </div>
              )}

              {routes.length > 0 && (() => {
                const minEta = Math.min(...routes.map((r) => r.etaMin));
                return (
                  <div className="space-y-1.5">
                    {routes.map((rt, idx) => {
                      const deltaMin = Math.round(rt.etaMin - minEta);
                      return (
                        <button
                          key={`${rt.profile}_${idx}`}
                          onClick={() => handleSwitchRoute(idx)}
                          className={`w-full text-right rounded-2xl border p-2.5 transition ${
                            selectedIdx === idx
                              ? nightTheme
                                ? 'bg-sky-950/60 border-sky-500 shadow'
                                : 'bg-sky-50 border-sky-600 shadow-sm'
                              : cardCls
                          }`}
                        >
                          <div className="flex justify-between items-center gap-1 font-extrabold text-[9.5px]" style={{ color: rt.color }}>
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{rt.label}</span>
                              {rt.profile === 'multimodal' ? (
                                <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[7.5px] font-bold bg-rose-500/20 text-rose-600">
                                  چندوجهی
                                </span>
                              ) : (
                                <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-[7.5px] font-bold ${
                                  deltaMin <= 0 ? 'bg-emerald-500/20 text-emerald-600' : 'bg-amber-500/20 text-amber-600'
                                }`}>
                                  {deltaMin <= 0 ? 'سریع‌ترین' : `+${deltaMin} دقیقه`}
                                </span>
                              )}
                            </span>
                            <span className="tabular-nums shrink-0">
                              {formatEtaPersian(rt.etaMin)} · ساعت {formatClockEtaPersian(rt.etaMin)}
                            </span>
                          </div>
                          {rt.profile === 'multimodal' ? (
                            <div className="mt-1 space-y-1">
                              <div className={`text-[8.2px] flex justify-between ${nightTheme ? 'text-slate-300' : 'text-slate-700'}`}>
                                <span>کرایه کل تخمینی: <b className="tabular-nums">{(rt.fareToman ?? 0).toLocaleString('fa-IR')} تومان</b></span>
                                <span>مسافت: <b className="tabular-nums">{(rt.distanceM / 1000).toFixed(2)} km</b></span>
                              </div>
                              {rt.multimodalLegs && rt.multimodalLegs.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {rt.multimodalLegs.map((lg, li) => (
                                    <span
                                      key={li}
                                      className={`px-1.5 py-0.5 rounded-md text-[7.6px] font-bold ${
                                        nightTheme ? 'bg-slate-800 text-slate-200' : 'bg-white border border-slate-200 text-slate-700'
                                      }`}
                                    >
                                      {lg.label} ({Math.max(1, Math.round(lg.durationMin))}د)
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className={`text-[8.2px] mt-0.5 flex justify-between ${nightTheme ? 'text-slate-400' : 'text-slate-600'}`}>
                              <span>مسافت: <b>{(rt.distanceM / 1000).toFixed(2)} km</b> · آسفالت PCI: <b>{rt.avgPci}</b></span>
                              <span>هشدارها: <b>{rt.hazardsOnRoute.length}</b> · تاریک: <b>{rt.unlitEdges}</b></span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              <div className={`rounded-2xl border p-2.5 space-y-1.5 ${nightTheme ? 'bg-amber-950/25 border-amber-800/50' : 'bg-amber-50 border-amber-200'}`}>
                <div className="font-extrabold flex items-center gap-1 text-[9.5px] text-amber-600">
                  <Bookmark className="w-3.5 h-3.5" /> مقاصد دلخواه (دسترسی تک‌ضربه‌ای)
                </div>
                <div className="flex gap-1">
                  <input
                    value={favLabel}
                    onChange={(e) => setFavLabel(e.target.value)}
                    placeholder="مثلاً: خانه، محل کار، دانشگاه..."
                    className={`flex-1 rounded-xl border px-2 py-1 text-[9px] outline-none ${inputCls}`}
                  />
                  <button
                    onClick={() => {
                      const ref = stops[stops.length - 1] ?? Object.values(net.nodes)[0];
                      if (!ref || !favLabel.trim()) return;
                      setFavorites(saveFavoritePlace(favLabel, ref.x, ref.y, (ref as { nodeId?: string }).nodeId));
                      setFavLabel('');
                      onToast?.('مقصد دلخواه ذخیره شد');
                    }}
                    className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[9px]"
                  >
                    ذخیره
                  </button>
                </div>
                {favorites.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {favorites.map((fv) => (
                      <div key={fv.id} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[8.5px] ${nightTheme ? 'bg-slate-900 border-amber-700 text-amber-200' : 'bg-white border-amber-300 text-amber-900'}`}>
                        <button onClick={() => {
                          const next = [...stops, { label: fv.label, x: fv.x, y: fv.y, nodeId: fv.nodeId }];
                          setStops(next);
                          if (next.length >= 2) handlePlan(next);
                        }} className="font-bold">
                          ⭐ {fv.label}
                        </button>
                        <button onClick={() => setFavorites(deleteFavoritePlace(fv.id))} className="text-rose-500">×</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Phase BI: Rich POI Directory (Attractions, Businesses, Clinics, Cafes, Fuel/EV) */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-[9.8px]">✨ جاذبه‌ها و کسب‌وکارهای منتخب اطراف</span>
                  <button
                    onClick={() => setShowAddPoi((v) => !v)}
                    className="px-2 py-0.5 rounded-lg bg-indigo-600 text-white text-[8.5px] font-bold"
                  >
                    {showAddPoi ? 'بستن فرم' : '+ ثبت کسب‌وکار / جاذبه'}
                  </button>
                </div>

                {showAddPoi && (
                  <div className={`rounded-2xl border p-2.5 space-y-1.5 text-[9px] ${cardCls}`}>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input value={newPoiName} onChange={(e) => setNewPoiName(e.target.value)} placeholder="نام کسب‌وکار یا جاذبه..." className={`rounded-lg border px-2 py-1 ${inputCls}`} />
                      <select value={newPoiCat} onChange={(e) => setNewPoiCat(e.target.value as PoiCategory)} className={`rounded-lg border px-2 py-1 ${inputCls}`}>
                        {(Object.keys(POI_CATEGORY_META) as PoiCategory[]).map((ck) => (
                          <option key={ck} value={ck}>{POI_CATEGORY_META[ck].emoji} {POI_CATEGORY_META[ck].label}</option>
                        ))}
                      </select>
                      <input value={newPoiPhone} onChange={(e) => setNewPoiPhone(e.target.value)} placeholder="تلفن تماس (اختیاری)" className={`rounded-lg border px-2 py-1 ${inputCls}`} />
                      <input value={newPoiHours} onChange={(e) => setNewPoiHours(e.target.value)} placeholder="ساعت کاری" className={`rounded-lg border px-2 py-1 ${inputCls}`} />
                    </div>
                    <input value={newPoiAddress} onChange={(e) => setNewPoiAddress(e.target.value)} placeholder="نشانی..." className={`w-full rounded-lg border px-2 py-1 ${inputCls}`} />
                    <input value={newPoiParking} onChange={(e) => setNewPoiParking(e.target.value)} placeholder="نکته پارکینگ / دسترسی..." className={`w-full rounded-lg border px-2 py-1 ${inputCls}`} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[8.5px] font-bold text-indigo-700 cursor-pointer">
                        📷 آپلود تصویر (فشرده‌سازی خودکار WebP):
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            compressImageFileToDataUrl(f, 420)
                              .then((url) => { setNewPoiImage(url); onToast?.('تصویر فشرده‌سازی و آماده ذخیره شد'); })
                              .catch((err) => onToast?.(String(err?.message ?? err)));
                          }}
                        />
                      </label>
                      {newPoiImage && <span className="text-emerald-700 text-[8px] font-bold">✔ تصویر آماده</span>}
                      <button
                        onClick={() => {
                          if (!newPoiName.trim()) { onToast?.('نام مکان را وارد کنید'); return; }
                          const ref = stops[stops.length - 1] ?? progState?.currentPoint ?? Object.values(net.nodes)[0] ?? { x: 0, y: 0 };
                          saveCustomPoi({
                            name: newPoiName.trim(),
                            category: newPoiCat,
                            shortDesc: newPoiAddress.trim() || 'مکان ثبت‌شده توسط کاربر / صاحب کسب‌وکار',
                            address: newPoiAddress.trim() || 'شیراز',
                            phone: newPoiPhone.trim() || '—',
                            openingHours: newPoiHours.trim() || '۰۹:۰۰ تا ۲۲:۰۰',
                            rating: 4.5,
                            reviewCount: 1,
                            priceLevel: '$$',
                            verified: false,
                            tags: ['ثبت کاربر', POI_CATEGORY_META[newPoiCat].label],
                            linkedParkingNote: newPoiParking.trim() || 'بررسی ظرفیت پارکینگ در تب پارکینگ و رزرو',
                            peakHint: 'اطلاعات ساعات پیک پس از ثبت تردد تکمیل می‌شود',
                            imageUrl: newPoiImage,
                            x: Math.round(ref.x),
                            y: Math.round(ref.y),
                          });
                          setPoiRev((v) => v + 1);
                          setNewPoiName(''); setNewPoiPhone(''); setNewPoiAddress(''); setNewPoiParking(''); setNewPoiImage(undefined);
                          setShowAddPoi(false);
                          onToast?.('کسب‌وکار / جاذبه جدید ثبت و روی نقشه نمایش داده شد');
                        }}
                        className="px-3 py-1 rounded-lg bg-indigo-700 text-white font-bold text-[8.8px]"
                      >
                        ذخیره مکان
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex gap-1 overflow-x-auto no-scrollbar pb-0.5 text-[8.5px]">
                  <button
                    onClick={() => setPoiFilter('all')}
                    className={`shrink-0 px-2 py-1 rounded-full font-bold border ${poiFilter === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700'}`}
                  >
                    همه ({poiCatalog.length})
                  </button>
                  {(Object.keys(POI_CATEGORY_META) as PoiCategory[]).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setPoiFilter(cat)}
                      className={`shrink-0 px-2 py-1 rounded-full font-bold border ${poiFilter === cat ? 'text-white border-transparent' : 'bg-white border-slate-200 text-slate-700'}`}
                      style={poiFilter === cat ? { backgroundColor: POI_CATEGORY_META[cat].accent } : undefined}
                    >
                      {POI_CATEGORY_META[cat].emoji} {POI_CATEGORY_META[cat].label}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  {poiCatalog
                    .filter((p) => poiFilter === 'all' || p.category === poiFilter)
                    .map((poi) => {
                      const cm = POI_CATEGORY_META[poi.category];
                      const openDetails = expandedPoiId === poi.id;
                      return (
                        <div key={poi.id} className={`rounded-2xl border overflow-hidden ${cardCls}`}>
                          <div className="flex gap-2 p-2">
                            <img
                              src={poi.imageUrl || poi.svgThumbDataUri}
                              alt={poi.name}
                              className="w-20 h-14 rounded-xl object-cover shrink-0 border border-black/10"
                            />
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-start justify-between gap-1">
                                <div className="font-extrabold text-[9.5px] leading-tight truncate">
                                  {poi.name} {poi.verified && <span className="text-sky-600" title="تأییدشده">✔</span>}
                                </div>
                                <span className="shrink-0 text-[8.5px] font-bold text-amber-600">
                                  ★ {poi.rating.toFixed(1)}
                                </span>
                              </div>
                              <div className="text-[8.3px] opacity-80 truncate">
                                <span className="font-bold" style={{ color: cm.accent }}>{cm.label}</span> · {poi.openingHours} · {poi.priceLevel}
                              </div>
                              <div className="flex items-center gap-1 pt-0.5">
                                <button
                                  onClick={() => {
                                    onFocusPoint?.(poi.x, poi.y);
                                    const next = [...stops.slice(0, 1), { label: poi.name, x: poi.x, y: poi.y }];
                                    setStops(next);
                                    if (next.length >= 2) handlePlan(next);
                                    onToast?.(`مسیر به «${poi.name}» تنظیم شد`);
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-sky-600 text-white font-bold text-[8.5px]"
                                >
                                  مسیریابی
                                </button>
                                <button
                                  onClick={() => setExpandedPoiId(openDetails ? null : poi.id)}
                                  className="px-2 py-0.5 rounded-lg bg-slate-200/80 text-slate-800 font-bold text-[8.5px]"
                                >
                                  {openDetails ? 'بستن مشخصات' : 'مشخصات کامل'}
                                </button>
                              </div>
                            </div>
                          </div>
                          {openDetails && (
                            <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-200/70 text-[8.6px] space-y-1">
                              <p className="leading-relaxed opacity-90">{poi.shortDesc}</p>
                              <div><b>نشانی:</b> {poi.address} · <b>تلفن:</b> <span dir="ltr">{poi.phone}</span> ({poi.reviewCount.toLocaleString('fa-IR')} نظر)</div>
                              <div className="text-teal-700 font-semibold">🅿️ {poi.linkedParkingNote}</div>
                              <div className="text-amber-700">⏰ {poi.peakHint}</div>
                              {/* Phase BK: Crowd Moderation Micro-Prompt */}
                              {(() => {
                                const st = poiChecks[poi.id];
                                return (
                                  <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-dashed border-slate-300/70">
                                    <span className="text-[8px] font-bold opacity-80">تأیید میدانی:</span>
                                    <button
                                      onClick={() => { setPoiChecks(savePoiCrowdCheck(poi.id, 'open')); onToast?.('ثبت شد: باز بود'); }}
                                      className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[8px] font-bold"
                                    >
                                      باز بود ({st?.openVotes ?? 0})
                                    </button>
                                    <button
                                      onClick={() => { setPoiChecks(savePoiCrowdCheck(poi.id, 'closed')); onToast?.('ثبت شد: بسته بود'); }}
                                      className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[8px] font-bold"
                                    >
                                      بسته ({st?.closedVotes ?? 0})
                                    </button>
                                    <button
                                      onClick={() => { setPoiChecks(savePoiCrowdCheck(poi.id, 'parking_ok')); onToast?.('ثبت شد: جای پارک داشت'); }}
                                      className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 text-[8px] font-bold"
                                    >
                                      پارک داشت ({st?.parkingOkVotes ?? 0})
                                    </button>
                                    <button
                                      onClick={() => { setPoiChecks(savePoiCrowdCheck(poi.id, 'parking_full')); onToast?.('ثبت شد: پارکینگ پر بود'); }}
                                      className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[8px] font-bold"
                                    >
                                      پر بود ({st?.parkingFullVotes ?? 0})
                                    </button>
                                  </div>
                                );
                              })()}
                              <div className="flex flex-wrap gap-1 pt-0.5 items-center justify-between">
                                <div className="flex flex-wrap gap-1">
                                  {poi.tags.map((tg) => (
                                    <span key={tg} className="px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-800 text-[8px] font-bold">
                                      #{tg}
                                    </span>
                                  ))}
                                </div>
                                {poi.id.startsWith('poi_usr_') && (
                                  <button
                                    onClick={() => {
                                      deleteCustomPoi(poi.id);
                                      setPoiRev((v) => v + 1);
                                      onToast?.(`مکان «${poi.name}» حذف شد`);
                                    }}
                                    className="text-rose-600 font-bold text-[8px]"
                                  >
                                    حذف
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            </>
          )}

          {tab === 'parking' && (() => {
            const anchor =
              (stops.length >= 2 ? stops[stops.length - 1] : null) ??
              progState?.currentPoint ??
              Object.values(net.nodes)[0] ??
              { x: 0, y: 0 };
            const hits = findNearestAvailableParking(net, anchor.x, anchor.y, 10000);
            const best = findBestParkingOptions(net, anchor.x, anchor.y, 18, 600);
            const activeRes = (net.parkingReservations ?? []).filter(
              (r) => (r.status === 'held' && r.holdExpiresAtMs > Date.now()) || r.status === 'checked_in',
            );
            const expiredPendingCount = (net.parkingReservations ?? []).filter(
              (r) => r.status === 'held' && r.holdExpiresAtMs <= Date.now(),
            ).length;
            return (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-extrabold text-teal-700">🅿️ پارکینگ‌های هوشمند و ظرفیت زنده</div>
                  <div className="flex items-center gap-1">
                    {expiredPendingCount > 0 && (
                      <button
                        onClick={() => {
                          let cnt = 0;
                          onUpdateNetwork((d) => { cnt = pruneExpiredReservations(d); });
                          onToast?.(`${cnt} رزرو منقضی‌شده پاک‌سازی و ظرفیت آزاد شد`);
                        }}
                        className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 text-[8.5px] font-bold"
                      >
                        آزادسازی منقضی‌ها ({expiredPendingCount})
                      </button>
                    )}
                    <button
                      onClick={() => {
                        let n = 0;
                        onUpdateNetwork((d) => { n = seedDemoParkingLots(d); }, true);
                        onToast?.(n > 0 ? `${n} پارکینگ هوشمند با ظرفیت زنده اضافه شد` : 'پارکینگ‌های نمونه فعال هستند');
                      }}
                      className="px-2 py-1 rounded-lg bg-teal-600 text-white text-[9px] font-bold"
                    >
                      + نمونه شیراز
                    </button>
                  </div>
                </div>

                {/* Phase BI: Mobility Credit Wallet Strip (Anti-No-Show Deposit + Zero Bank Refunds!) */}
                <div className="rounded-xl bg-gradient-to-l from-indigo-950 via-slate-900 to-teal-950 text-white p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-[8.5px] text-teal-200">
                        <span>کیف پول اعتباری پارکینگ و تردد (ضد عودت بانکی)</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[7.5px] font-bold ${
                            walletSyncStatus === 'synced'
                              ? 'bg-emerald-500/25 text-emerald-200'
                              : walletSyncStatus === 'offline'
                                ? 'bg-amber-500/25 text-amber-200'
                                : 'bg-slate-700 text-slate-200'
                          }`}
                        >
                          {walletSyncStatus === 'synced' ? 'همگام با سرور' : walletSyncStatus === 'offline' ? 'ذخیره آفلاین' : 'محلی'}
                        </span>
                      </div>
                      <div className="text-sm font-extrabold tabular-nums">
                        {wallet.balanceToman.toLocaleString('fa-IR')} تومان
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        const idemKey = `topup_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                        setWallet((prev) => topUpWallet(prev, 100000));
                        fetch('/api/wallet/topup', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ amountToman: 100000, idempotencyKey: idemKey }),
                        })
                          .then((r) => (r.ok ? r.json() : null))
                          .then((data) => {
                            if (data?.wallet && typeof data.wallet.balanceToman === 'number') {
                              setWalletSyncStatus('synced');
                              setWallet((prev) => ({ ...prev, balanceToman: data.wallet.balanceToman }));
                            }
                          })
                          .catch(() => setWalletSyncStatus('offline'));
                        onToast?.('۱۰۰٬۰۰۰ تومان اعتبار به کیف پول پارکینگ اضافه شد');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-teal-400 text-slate-950 font-extrabold text-[8.8px]"
                    >
                      + شارژ ۱۰۰ هزار
                    </button>
                  </div>
                  <div className="text-[8px] text-slate-300 leading-tight">
                    بیعانه رزرو ۳۵٪ از کیف پول کسر می‌شود · تمدید ورود تا ۴۵ دقیقه رایگان · لغو زیر ۵ دقیقه: ۱۰۰٪ اعتبار کیف پول · لغو دیرهنگام: ۸۰٪ اعتبار / ۲۰٪ سهم پارکینگ
                  </div>
                </div>

                {best.cheapestWalkable && best.savingsToman > 0 && (
                  <div className="rounded-xl bg-teal-50 border border-teal-300 text-teal-950 px-2.5 py-1.5 text-[9px] flex items-center justify-between gap-2">
                    <span>
                      💡 ارزان‌ترین نزدیک (≤۸ دقیقه): <b>{best.cheapestWalkable.facility.name}</b> — صرفه‌جویی{' '}
                      <b>{best.savingsToman.toLocaleString('fa-IR')} تومان/ساعت</b> ({best.cheapestWalkable.walkMin} د)
                    </span>
                    <button
                      onClick={() => {
                        const f = best.cheapestWalkable!.facility;
                        onFocusPoint?.(f.x, f.y);
                        setStops((prev) => [...prev.slice(0, Math.max(0, prev.length === 1 ? 1 : prev.length - 1)), { label: f.name, x: f.x, y: f.y }]);
                        setTab('route');
                      }}
                      className="shrink-0 px-2 py-0.5 rounded bg-teal-700 text-white font-bold"
                    >
                      انتخاب
                    </button>
                  </div>
                )}

                <label className="flex items-center gap-2 text-[9.5px] font-bold">
                  <span>پلاک خودرو برای رزرو:</span>
                  <input
                    value={reservePlate}
                    onChange={(e) => setReservePlate(e.target.value)}
                    className={`flex-1 rounded-lg border px-2 py-1 text-[9.5px] ${inputCls}`}
                    placeholder="مثلاً ۴۵ج۷۸۲-۶۳"
                  />
                </label>

                {/* Phase BK: Multi-Plate Family Garage Chips */}
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-1 items-center text-[8.5px]">
                    <span className="font-bold opacity-75">پلاک‌های خانواده:</span>
                    {familyPlates.map((fp) => (
                      <span
                        key={fp.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-bold ${
                          reservePlate === fp.plate ? 'bg-teal-600 text-white border-teal-700' : 'bg-white border-slate-300 text-slate-800'
                        }`}
                      >
                        <button onClick={() => setReservePlate(fp.plate)}>{fp.label} ({fp.plate})</button>
                        {familyPlates.length > 1 && (
                          <button
                            onClick={() => setFamilyPlates(deleteFamilyPlate(fp.id))}
                            className="opacity-70 hover:opacity-100"
                            title="حذف پلاک"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 text-[8.5px]">
                    <input
                      value={newPlateLabel}
                      onChange={(e) => setNewPlateLabel(e.target.value)}
                      placeholder="برچسب پلاک فعلی (مثلاً ماشین همسر)..."
                      className={`flex-1 rounded-lg border px-2 py-0.5 ${inputCls}`}
                    />
                    <button
                      onClick={() => {
                        setFamilyPlates(saveFamilyPlate(newPlateLabel || 'خودرو جدید', reservePlate));
                        setNewPlateLabel('');
                        onToast?.(`پلاک ${reservePlate} در فهرست خانواده ذخیره شد`);
                      }}
                      className="px-2 py-0.5 rounded-lg bg-slate-800 text-white font-bold"
                    >
                      + ذخیره پلاک
                    </button>
                  </div>
                </div>

                {/* Phase BF: "ماشینم کجاست؟" (Saved Parked Car Location) */}
                <div className={`rounded-xl border p-2.5 space-y-1.5 ${savedCar ? 'bg-sky-50 border-sky-300 text-sky-950' : cardCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-[9.5px]">📍 ماشینم کجاست؟ (ذخیره محل پارک)</span>
                    {savedCar && (
                      <button
                        onClick={() => {
                          clearParkedCarSpot();
                          setSavedCar(null);
                          onToast?.('موقعیت خودرو پاک شد');
                        }}
                        className="text-[8.5px] font-bold text-rose-700"
                      >
                        پاک کردن
                      </button>
                    )}
                  </div>
                  {savedCar ? (
                    <div className="flex items-center justify-between gap-2 text-[9px]">
                      <div className="min-w-0">
                        <div className="font-bold truncate">{savedCar.note || 'محل پارک ذخیره‌شده'}</div>
                        <div className="opacity-80">
                          فاصله تا خودرو: <b>{Math.round(Math.hypot(savedCar.x - anchor.x, savedCar.y - anchor.y))} متر</b>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          onFocusPoint?.(savedCar.x, savedCar.y);
                          setStops((prev) => [...prev.slice(0, 1), { label: savedCar.note || 'خودروی من', x: savedCar.x, y: savedCar.y }]);
                          setTab('route');
                          onToast?.('مسیر برگشت تا خودروی شما تنظیم شد');
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold text-[8.8px]"
                      >
                        مسیریابی تا خودرو
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        value={carNote}
                        onChange={(e) => setCarNote(e.target.value)}
                        placeholder="مثلاً طبقه ۲ - ستون B4"
                        className={`flex-1 rounded-lg border px-2 py-1 text-[9px] ${inputCls}`}
                      />
                      <button
                        onClick={() => {
                          const spot = saveParkedCarSpot({
                            x: anchor.x,
                            y: anchor.y,
                            note: carNote.trim() || 'محل پارک فعلی',
                            savedAtMs: Date.now(),
                          });
                          setSavedCar(spot);
                          setCarNote('');
                          onToast?.('📍 موقعیت پارک خودرو برای برگشت ذخیره شد');
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold text-[8.8px]"
                      >
                        ثبت محل پارک
                      </button>
                    </div>
                  )}
                </div>

                {/* Phase BU: Citizen "خودرویم توقیف شده؟" Inquiry (API + Local Fallback) */}
                <div className={`rounded-xl border p-2.5 space-y-1.5 ${cardCls}`}>
                  <div className="font-extrabold text-[9.5px]">🏗️ خودرویم با جرثقیل منتقل شده؟ (استعلام پلاک)</div>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={towLookupPlate}
                      onChange={(e) => setTowLookupPlate(e.target.value)}
                      placeholder="پلاک خودرو (مثلاً ۶۲ب۳۱۴-۶۳)"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[9px]"
                    />
                    <button
                      onClick={() => {
                        const q = towLookupPlate.trim();
                        if (!q) return;
                        fetch(`/api/tow-away?plate=${encodeURIComponent(q)}`)
                          .then((r) => (r.ok ? r.json() : null))
                          .then((data) => {
                            if (data?.items && Array.isArray(data.items) && data.items.length > 0) {
                              setTowLookupResults(data.items as TowAwayRecord[]);
                              setTowLookupDone(true);
                              return;
                            }
                            throw new Error('fallback');
                          })
                          .catch(() => {
                            try {
                              const raw = localStorage.getItem('shiraz_tow_records_v1');
                              const localArr = raw ? (JSON.parse(raw) as TowAwayRecord[]) : [];
                              setTowLookupResults(lookupImpoundedCarByPlate(localArr, q));
                            } catch {
                              setTowLookupResults([]);
                            }
                            setTowLookupDone(true);
                          });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 text-white font-bold text-[8.8px] shrink-0"
                    >
                      استعلام
                    </button>
                  </div>
                  {towLookupDone && towLookupResults.length === 0 && (
                    <div className="text-[8.6px] text-emerald-700 font-bold">هیچ پرونده انتقال با جرثقیل برای این پلاک ثبت نشده است.</div>
                  )}
                  {towLookupResults.map((r) => (
                    <div key={r.id} className="rounded-lg bg-rose-50 border border-rose-200 p-2 text-[8.8px] flex items-center justify-between gap-2 text-rose-950">
                      <div className="min-w-0">
                        <div className="font-extrabold truncate">{r.impoundLotName} · {r.releaseCode}</div>
                        <div className="opacity-85">جمع: <b>{Number(r.totalDueToman ?? 0).toLocaleString('fa-IR')} تومان</b> · {r.status === 'released_paid' ? 'ترخیص‌شده' : 'در پارکینگ توقیفی'}</div>
                      </div>
                      <button
                        onClick={() => {
                          const html = buildTowReceiptPrintHtml(r);
                          const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          window.open(url, '_blank', 'noopener');
                          setTimeout(() => URL.revokeObjectURL(url), 60_000);
                        }}
                        className="px-2 py-1 rounded bg-slate-900 text-white font-bold shrink-0"
                      >
                        قبض
                      </button>
                    </div>
                  ))}
                </div>

                {activeRes.length > 0 && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-2.5 text-emerald-950 space-y-1.5">
                    <div className="font-extrabold text-[9.5px]">رزروها و توقف‌های فعال شما</div>
                    {activeRes.map((r) => {
                      const minsLeft = Math.max(1, Math.round((r.holdExpiresAtMs - Date.now()) / 60_000));
                      return (
                        <div key={r.code} className="flex flex-wrap items-center justify-between gap-2 text-[9px]">
                          <div>
                            <b>{r.lotName}</b> · کد <code>{r.code}</code> · پلاک {r.plate}{' '}
                            {r.status === 'checked_in' ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold">وارد شده</span>
                            ) : (
                              <span>· {minsLeft} دقیقه مهلت ورود</span>
                            )}
                          </div>
                          {r.status === 'held' && (
                            <div className="space-y-1 w-full">
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  onClick={() => {
                                    let msg = '';
                                    onUpdateNetwork((d) => {
                                      msg = rescheduleReservationHold(d, r.code, 15).message;
                                    });
                                    fetch(`/api/parking/reservations/${encodeURIComponent(r.code)}/reschedule`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', 'x-tenant-id': net.tenantId ?? 'shiraz', 'x-org-role': net.activeOrgRole ?? 'citizen' },
                                      body: JSON.stringify({ extraMin: 15 }),
                                    }).catch(() => undefined);
                                    onToast?.(msg);
                                  }}
                                  className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold"
                                >
                                  +۱۵ دقیقه رایگان
                                </button>
                                <button
                                  onClick={() => {
                                    onUpdateNetwork((d) => { checkInParkingReservation(d, r.code); });
                                    fetch(`/api/parking/reservations/${encodeURIComponent(r.code)}/checkin`, {
                                      method: 'POST',
                                      headers: { 'x-tenant-id': net.tenantId ?? 'shiraz', 'x-org-role': net.activeOrgRole ?? 'citizen' },
                                    }).catch(() => undefined);
                                    onToast?.(`ورود خودرو با کد ${r.code} ثبت شد (Check-in)`);
                                  }}
                                  className="px-2 py-0.5 rounded bg-emerald-700 text-white font-bold"
                                >
                                  ورود ثبت شد
                                </button>
                                <button
                                  onClick={() => {
                                    let outMsg = '';
                                    let nextW = wallet;
                                    onUpdateNetwork((d) => {
                                      const res = cancelReservationToWallet(d, wallet, r.code);
                                      outMsg = res.message;
                                      nextW = res.wallet;
                                    });
                                    setWallet(nextW);
                                    fetch(`/api/parking/reservations/${encodeURIComponent(r.code)}/cancel-to-wallet`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', 'x-tenant-id': net.tenantId ?? 'shiraz', 'x-org-role': net.activeOrgRole ?? 'citizen' },
                                      body: JSON.stringify({ owner: net.activeOrgRole ?? 'citizen' }),
                                    }).catch(() => undefined);
                                    onToast?.(outMsg || `رزرو ${r.code} لغو شد`);
                                  }}
                                  className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold"
                                >
                                  لغو ← کیف پول
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                <input
                                  value={transferPlateInput}
                                  onChange={(e) => setTransferPlateInput(e.target.value)}
                                  placeholder="پلاک جایگزین برای انتقال بدون لغو..."
                                  className="flex-1 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[8.5px]"
                                />
                                <button
                                  onClick={() => {
                                    let msg = '';
                                    let ok = false;
                                    onUpdateNetwork((d) => {
                                      const res = transferReservationPlate(d, r.code, transferPlateInput);
                                      ok = res.ok;
                                      msg = res.message;
                                    });
                                    if (ok) {
                                      fetch(`/api/parking/reservations/${encodeURIComponent(r.code)}/transfer`, {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json', 'x-tenant-id': net.tenantId ?? 'shiraz', 'x-org-role': net.activeOrgRole ?? 'citizen' },
                                        body: JSON.stringify({ newPlate: transferPlateInput.trim() }),
                                      }).catch(() => undefined);
                                      setTransferPlateInput('');
                                    }
                                    onToast?.(msg);
                                  }}
                                  className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold text-[8.5px]"
                                >
                                  انتقال پلاک
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {hits.length === 0 ? (
                  <div className={`rounded-xl border border-dashed p-5 text-center text-[9.5px] opacity-80 ${cardCls}`}>
                    هنوز پارکینگی روی این شبکه ثبت نشده است. دکمه «+ نمونه شیراز» را بزنید تا ظرفیت زنده روی نقشه و مسیریاب نمایش داده شود.
                  </div>
                ) : (
                  hits.map(({ facility: f, distM, walkMin }) => (
                    <div key={f.id} className={`rounded-xl border p-2.5 space-y-1.5 ${cardCls}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-extrabold text-[10px] truncate">{f.name}</div>
                          <div className="text-[8.8px] opacity-80">
                            فاصله: {distM}m ({walkMin} دقیقه پیاده‌روی) · نرخ: <b>{f.effectiveHourlyRateToman.toLocaleString('fa-IR')} تومان/ساعت</b>
                            {f.surgeActive && <span className="text-amber-600 font-bold"> (نرخ پیک)</span>}
                          </div>
                          <div className="text-[8.5px] opacity-75">
                            {f.evChargers > 0 ? `⚡ ${f.evChargers} شارژر EV · ` : ''}
                            ♿ {f.disabledSpots} جای ویژه معلولین · سهمیه رزرو آنلاین: <b>{f.onlineReservableLeft}/{f.onlineReservationCap}</b>
                            {f.linkedClinicTitle ? ' · متصل به کلینیک (ضد پارک دوبل)' : ''}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[8.8px] font-extrabold text-white ${
                            f.status === 'full' ? 'bg-rose-600' : f.status === 'limited' ? 'bg-amber-600' : 'bg-teal-600'
                          }`}
                        >
                          {f.availableSpaces}/{f.totalSpaces} آزاد
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            onFocusPoint?.(f.x, f.y);
                            setStops((prev) => [...prev.slice(0, Math.max(0, prev.length === 1 ? 1 : prev.length - 1)), { label: f.name, x: f.x, y: f.y }]);
                            setTab('route');
                            onToast?.(`«${f.name}» به‌عنوان مقصد انتخاب شد`);
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-sky-600 text-white font-bold text-[9px]"
                        >
                          مقصد شود
                        </button>
                        <button
                          disabled={f.availableSpaces <= 0 || f.onlineReservableLeft <= 0 || !f.reservationEnabled}
                          onClick={() => {
                            let msg = '';
                            let nextW = wallet;
                            onUpdateNetwork((d) => {
                              const res = payAndReserveWithWallet(d, wallet, f.id, reservePlate, 120);
                              if (res.ok) {
                                nextW = res.wallet;
                                msg = `رزرو ${res.reservation.code} قطعی شد · بیعانه ${res.depositToman.toLocaleString('fa-IR')} تومان از کیف پول کسر گردید (۱۵ دقیقه مهلت ورود)`;
                                fetch('/api/parking/reservations', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', 'x-tenant-id': net.tenantId ?? 'shiraz', 'x-org-role': net.activeOrgRole ?? 'citizen' },
                                  body: JSON.stringify({ lotId: f.id, plate: reservePlate, durationMin: 120, idempotencyKey: res.reservation.code }),
                                }).catch(() => undefined);
                              } else {
                                msg = res.error;
                              }
                            });
                            setWallet(nextW);
                            if (msg) onToast?.(msg);
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-teal-600 disabled:bg-slate-300 text-white font-bold text-[9px]"
                        >
                          {f.onlineReservableLeft > 0
                            ? `بیعانه ${computeReservationDeposit(f.effectiveHourlyRateToman * 2).toLocaleString('fa-IR')} ت و رزرو`
                            : 'تکمیل سهمیه آنلاین'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            );
          })()}

          {tab === 'report' && (
            <div className="space-y-2">
              {/* Hands-free Voice Report Button */}
              <button
                onClick={handleToggleVoiceReport}
                className={`w-full py-3 rounded-2xl font-extrabold text-[10.5px] flex items-center justify-center gap-2 shadow transition ${
                  listening
                    ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                    : 'bg-gradient-to-l from-indigo-700 to-sky-700 hover:from-indigo-600 hover:to-sky-600 text-white'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {listening
                  ? 'در حال شنیدن... بگویید «دوربین سرعت»، «پلیس»، «چاله» یا «تصادف»'
                  : 'ثبت گزارش صوتی هندزفری (فارسی)'}
              </button>
              {!isVoiceCommandSupported() && (
                <div className="text-[8px] text-amber-600 text-center">
                  تشخیص گفتار مرورگر روی این دستگاه فعال نیست؛ از دکمه‌های لمسی بزرگ زیر استفاده کنید.
                </div>
              )}
              {lastHeard && (
                <div className={`rounded-xl border px-2.5 py-1 text-[8.8px] ${cardCls}`}>
                  آخرین عبارت شنیده‌شده: <b>«{lastHeard}»</b>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {QUICK_REPORT_CATS.map((cat) => {
                  const meta = CROWD_CATEGORY_META[cat];
                  return (
                    <button
                      key={cat}
                      onClick={() => handleQuickReport(cat)}
                      className={`py-3.5 px-1.5 rounded-2xl border flex flex-col items-center justify-center gap-1 text-center font-extrabold text-[9px] leading-tight transition active:scale-95 shadow-sm ${
                        nightTheme
                          ? 'bg-slate-900 border-slate-700 hover:border-sky-500 text-white'
                          : 'bg-white border-slate-200 hover:border-sky-500 hover:bg-sky-50 text-slate-900'
                      }`}
                    >
                      <span className="text-2xl leading-none">{meta.emoji}</span>
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="space-y-2.5">
              {/* Studio Embedded Voice Pack Soundboard */}
              <div className={`rounded-2xl border p-2.5 space-y-2 ${cardCls}`}>
                <div className="font-extrabold flex items-center justify-between text-[9.5px]">
                  <span className="flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-sky-500" /> پک صوتی فارسی استودیویی (آفلاین)
                  </span>
                  <label className="flex items-center gap-1 text-[8.4px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useEmbeddedPack}
                      onChange={(e) => setUseEmbeddedPack(e.target.checked)}
                      className="accent-sky-600"
                    />
                    فعال
                  </label>
                </div>

                {/* Phase AB: 3-Mode Audio Selector (Full / Alerts Only / Muted) */}
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'full', label: '🔊 صدا و هشدار', activeCls: 'bg-sky-600 text-white border-sky-700' },
                    { id: 'alerts_only', label: '🔔 فقط هشدارها', activeCls: 'bg-amber-500 text-slate-950 border-amber-600' },
                    { id: 'muted', label: '🔇 خاموش', activeCls: 'bg-rose-600 text-white border-rose-700' },
                  ] as Array<{ id: NavAudioMode; label: string; activeCls: string }>).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => handleSetAudioMode(m.id)}
                      className={`py-1.5 px-1.5 rounded-xl border text-[8px] font-extrabold transition ${
                        audioMode === m.id
                          ? `${m.activeCls} shadow-sm`
                          : nightTheme
                          ? 'bg-slate-950 border-slate-700 text-slate-300'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => handleSetVoicePack('news')}
                    className={`py-1.5 px-2 rounded-xl border text-[8.4px] font-extrabold transition ${
                      voicePack === 'news'
                        ? 'bg-sky-600 text-white border-sky-700 shadow-sm'
                        : nightTheme ? 'bg-slate-950 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    🎙️ گوینده خبری (voice-03 · ۱۵/۱۵)
                  </button>
                  <button
                    onClick={() => handleSetVoicePack('warm')}
                    className={`py-1.5 px-2 rounded-xl border text-[8.4px] font-extrabold transition ${
                      voicePack === 'warm'
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                        : nightTheme ? 'bg-slate-950 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    ✨ گوینده جوان و گرم (voice-04 · ۱۵/۱۵)
                  </button>
                </div>

                {/* Compound Nested Turn Previews */}
                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => {
                      playNavCueSequence(['turn_right', 'then_left'], {
                        enabled: true,
                        audioMode: 'full',
                        useEmbeddedPack: true,
                        voicePack,
                        rate: voiceRate,
                        priority: 'urgent',
                      });
                      setCaption('پیش‌نمایش پیچ ترکیبی: به راست برانید، سپس به چپ برانید');
                    }}
                    className={`py-1.5 px-2 rounded-xl border text-[8px] font-extrabold transition flex items-center justify-between ${
                      nightTheme ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    <span>تست ترکیبی: راست ← سپس چپ</span>
                    <Play className="w-3 h-3 shrink-0" />
                  </button>
                  <button
                    onClick={() => {
                      playNavCueSequence(['turn_left', 'then_uturn'], {
                        enabled: true,
                        audioMode: 'full',
                        useEmbeddedPack: true,
                        voicePack,
                        rate: voiceRate,
                        priority: 'urgent',
                      });
                      setCaption('پیش‌نمایش پیچ ترکیبی: به چپ برانید، سپس دور بزنید');
                    }}
                    className={`py-1.5 px-2 rounded-xl border text-[8px] font-extrabold transition flex items-center justify-between ${
                      nightTheme ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    <span>تست ترکیبی: چپ ← دوربرگردان</span>
                    <Play className="w-3 h-3 shrink-0" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1">
                  {ALL_AUDIO_CUES.map((cue) => {
                    const isWarmReady = voicePack === 'warm' && WARM_PACK_READY_CUES.has(cue);
                    return (
                      <button
                        key={cue}
                        onClick={() => {
                          playNavCue(cue, {
                            enabled: true,
                            useEmbeddedPack: true,
                            voicePack,
                            rate: voiceRate,
                            priority: 'urgent',
                          });
                          setCaption(`پخش نمونه صوتی (${isWarmReady ? 'voice-04' : 'voice-03'}): ${NAV_AUDIO_CUES[cue].label}`);
                        }}
                        className={`py-1.5 px-2 rounded-xl border text-right text-[8.4px] font-bold flex items-center justify-between transition ${
                          nightTheme ? 'bg-slate-950 border-slate-700 hover:border-sky-500' : 'bg-white border-slate-200 hover:bg-sky-50'
                        }`}
                      >
                        <span className="truncate">
                          {voicePack === 'warm' && !isWarmReady ? '• ' : ''}
                          {NAV_AUDIO_CUES[cue].label}
                        </span>
                        <Play className="w-3 h-3 text-sky-500 shrink-0" />
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 pt-1.5 border-t border-slate-500/20">
                  <div className="flex items-center justify-between text-[8.8px] font-bold">
                    <span>سرعت خواندن:</span>
                    <span className="tabular-nums text-sky-600">{voiceRate.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={VOICE_RATE_MIN}
                    max={VOICE_RATE_MAX}
                    step={0.05}
                    value={voiceRate}
                    onChange={(e) => handleSetVoiceRate(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {VOICE_RATE_PRESETS.map((p) => {
                      const active = Math.abs(voiceRate - p.rate) < 0.03;
                      return (
                        <button
                          key={p.rate}
                          onClick={() => handleSetVoiceRate(p.rate)}
                          className={`py-1 rounded-lg border text-[8.2px] font-bold transition ${
                            active
                              ? 'bg-sky-600 text-white border-sky-700'
                              : nightTheme
                              ? 'bg-slate-950 border-slate-700 text-slate-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-sky-50'
                          }`}
                        >
                          {p.label} {p.rate}×
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1.5 border-t border-slate-500/20">
                  <div className="flex items-center justify-between text-[8.4px] font-bold">
                    <span>هشدار صوتی زنگ‌دار استودیویی (v7 — سرعت‌گیر/چاله: تکرار تا عبور):</span>
                    <button
                      onClick={() => {
                        stopPreviewRef.current?.();
                        stopPreviewRef.current = playHazardAlertRepeatPreview('bump', 3, 850);
                        setCaption('🔔 پیش‌نمایش هشدار تکراری سرعت‌گیر/چاله (۳ پالس)');
                      }}
                      className="px-2 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-[7.8px] font-extrabold shrink-0"
                    >
                      تست تکرار (۳ بار)
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {([
                      { kind: 'bump', label: 'سرعت‌گیر', cls: 'border-amber-400/70 text-amber-600' },
                      { kind: 'pothole', label: 'چاله', cls: 'border-orange-400/70 text-orange-600' },
                      { kind: 'camera', label: 'دوربین', cls: 'border-sky-400/70 text-sky-600' },
                      { kind: 'police', label: 'پلیس', cls: 'border-indigo-400/70 text-indigo-600' },
                      { kind: 'urgent', label: 'تصادف', cls: 'border-rose-400/70 text-rose-600' },
                    ] as Array<{ kind: HazardChimeKind; label: string; cls: string }>).map((b) => (
                      <button
                        key={b.kind}
                        onClick={() => {
                          stopPreviewRef.current?.();
                          playHazardAlertChime(b.kind, true);
                          setCaption(`🔔 هشدار صوتی: ${b.label}`);
                        }}
                        className={`py-1 px-0.5 rounded-lg border text-[7.8px] font-bold transition ${b.cls} ${
                          nightTheme ? 'bg-slate-950 hover:bg-slate-800' : 'bg-white hover:bg-amber-50'
                        }`}
                      >
                        🔔 {b.label}
                      </button>
                    ))}
                  </div>
                </div>

                {voiceList.length > 0 && (
                  <select
                    value={selectedVoiceUri}
                    onChange={(e) => setSelectedVoiceUri(e.target.value)}
                    className={`w-full rounded-xl border px-2 py-1 text-[8.5px] ${inputCls}`}
                  >
                    {voiceList.map((v) => (
                      <option key={v.uri} value={v.uri}>
                        TTS پشتیبان: {v.isPersian ? '🇮🇷 ' : ''}{v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                )}

                <div className="grid grid-cols-2 gap-1.5 text-[8.4px] font-bold">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={announceHazards} onChange={(e) => setAnnounceHazards(e.target.checked)} className="accent-sky-600" />
                    هشدار صوتی خطرات
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={autoFollowMap} onChange={(e) => setAutoFollowMap(e.target.checked)} className="accent-sky-600" />
                    دنبال‌کردن خودرو
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={wakeLockOn} onChange={(e) => setWakeLockOn(e.target.checked)} className="accent-sky-600" />
                    <Smartphone className="w-3 h-3" /> بیدار ماندن صفحه
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={hapticsOn} onChange={(e) => setHapticsOn(e.target.checked)} className="accent-sky-600" />
                    لرزش ملایم (گوشی)
                  </label>
                </div>
              </div>

              {/* GPS Probe Logging & Hourly Validation */}
              <div className={`rounded-2xl border p-2.5 space-y-2 ${cardCls}`}>
                <div className="flex items-center justify-between gap-1">
                  <label className="flex items-center gap-1.5 font-extrabold text-[9.5px] cursor-pointer">
                    <input type="checkbox" checked={probeLogging} onChange={(e) => setProbeLogging(e.target.checked)} className="accent-emerald-600" />
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    ثبت سرعت GPS Probe
                  </label>
                  <button
                    onClick={() => setGpsWatchOn((g) => !g)}
                    className={`px-2 py-0.5 rounded-lg text-[8.2px] font-bold border ${
                      gpsWatchOn ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-white text-emerald-900 border-emerald-400'
                    }`}
                  >
                    {gpsWatchOn ? 'GPS زنده: فعال' : 'شروع GPS زنده'}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[8.4px] font-semibold">
                  <span>سرعت: <b>{lastSpeedKmh ?? '—'} km/h</b>{lastRoadName ? ` · ${lastRoadName}` : ''}</span>
                  <span>نمونه: <b>{calibReport.totalSamples}</b> (GPS: {calibReport.gpsSamples} / شبیه: {calibReport.simSamples})</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => {
                      onUpdateNetwork((d) => {
                        const rep = applyProbeCalibrationToNetwork(d, probeSamples);
                        onToast?.(`${rep.coveredEdges} معبر با میانگین سرعت واقعی در نقشه اعمال شد`);
                      }, false);
                      if (onApplyCalibratedDemand && calibReport.totalSamples > 0) {
                        onApplyCalibratedDemand(calibReport.suggestedDemandMultiplier);
                      }
                    }}
                    disabled={calibReport.totalSamples === 0}
                    className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[8.2px] disabled:opacity-40"
                  >
                    اعمال کالیبراسیون (×{calibReport.suggestedDemandMultiplier})
                  </button>
                  <button
                    onClick={() => downloadTextFile('shiraz_gps_probes.csv', exportProbeLogCsv(probeSamples), 'text/csv;charset=utf-8;')}
                    disabled={calibReport.totalSamples === 0}
                    className="px-2 py-1 rounded-lg bg-slate-800 text-white font-bold text-[8.2px] flex items-center gap-0.5 disabled:opacity-40"
                  >
                    <Download className="w-2.5 h-2.5" /> CSV
                  </button>
                  {calibReport.totalSamples > 0 && (
                    <button
                      onClick={() => {
                        setProbeSamples(clearProbeLog());
                        setLastSpeedKmh(null);
                        setLastRoadName('');
                        onToast?.('گزارش سرعت‌های GPS Probe پاک شد');
                      }}
                      className="px-2 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold text-[8.2px]"
                    >
                      پاک‌سازی
                    </button>
                  )}
                </div>
                <div className="text-slate-900">
                  <ProbeValidationChart net={net} samples={probeSamples} compact />
                </div>
              </div>

              {/* Phase AA: Offline Sync Queue + GPX/GeoJSON Trip Recorder + Portable Profile Backup */}
              <div className={`rounded-2xl border p-2.5 space-y-2 ${cardCls}`}>
                <div className="font-extrabold text-[9.5px] flex items-center justify-between">
                  <span>صف همگام‌سازی آفلاین و خروجی سفر</span>
                  <span className={`px-1.5 py-0.5 rounded-full text-[7.6px] font-bold ${isOnline ? 'bg-emerald-500/20 text-emerald-600' : 'bg-rose-500/20 text-rose-600'}`}>
                    {isOnline ? 'آنلاین' : 'آفلاین'} · صف: {pendingSyncCount}
                  </span>
                </div>

                <div className="flex gap-1">
                  <button
                    onClick={async () => {
                      setSyncBusy(true);
                      const res = await flushOfflineSyncQueue(net);
                      setSyncBusy(false);
                      setPendingSyncCount(res.pendingLeft);
                      onToast?.(res.message);
                    }}
                    disabled={syncBusy}
                    className="flex-1 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-[8.4px] disabled:opacity-50"
                  >
                    {syncBusy ? 'در حال ارسال...' : 'ارسال صف همگام‌سازی'}
                  </button>
                  <button
                    onClick={() => {
                      const json = buildDriverProfileBackup({ voicePack, voiceRate, audioMode, hapticsOn, wakeLockOn });
                      downloadTextFile('shiraz-driver-profile.json', json, 'application/json');
                      onToast?.('پشتیبان تنظیمات، مقاصد و صدا ذخیره شد');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[8.4px]"
                  >
                    پشتیبان JSON
                  </button>
                  <button
                    onClick={() => profileFileRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-[8.4px]"
                  >
                    بازیابی
                  </button>
                  <input
                    ref={profileFileRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const res = restoreDriverProfileBackup(String(reader.result ?? ''));
                        if (!res.ok) {
                          onToast?.(res.error || 'خطا در بازیابی پشتیبان');
                          return;
                        }
                        setFavorites(loadFavoritePlaces());
                        if (res.voicePack) setVoicePack(saveVoicePack(res.voicePack));
                        if (res.audioMode) setAudioMode(saveAudioMode(res.audioMode));
                        if (typeof res.voiceRate === 'number') handleSetVoiceRate(res.voiceRate);
                        if (typeof res.hapticsOn === 'boolean') setHapticsOn(res.hapticsOn);
                        if (typeof res.wakeLockOn === 'boolean') setWakeLockOn(res.wakeLockOn);
                        onToast?.(`پشتیبان بازیابی شد (${res.favoritesCount} مقصد جدید اضافه شد)`);
                      };
                      reader.readAsText(file);
                      e.target.value = '';
                    }}
                  />
                </div>

                <div className="pt-1.5 border-t border-slate-500/20 space-y-1">
                  <div className="flex items-center justify-between text-[8.4px] font-bold">
                    <span>ردپای ثبت‌شده سفر (Track): <b>{tripTrack.length}</b> نقطه</span>
                    {tripTrack.length > 0 && (
                      <button
                        onClick={() => setTripTrack([])}
                        className="text-rose-500 underline text-[7.8px]"
                      >
                        پاک‌سازی
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      onClick={() => {
                        if (tripTrack.length === 0) {
                          onToast?.('هنوز نقطه‌ای در مسیر ثبت نشده است — ابتدا هدایت یا GPS را شروع کنید');
                          return;
                        }
                        downloadTextFile(
                          'shiraz-trip.gpx',
                          exportTripTrackGpx(tripTrack, activeRoute?.label || 'مسیر شیراز'),
                          'application/gpx+xml'
                        );
                        onToast?.('فایل GPX مسیر ذخیره شد');
                      }}
                      className={`py-1.5 rounded-xl border font-bold text-[8.4px] flex items-center justify-center gap-1 ${
                        nightTheme ? 'bg-slate-950 border-slate-700 text-sky-300' : 'bg-white border-sky-300 text-sky-800'
                      }`}
                    >
                      <Download className="w-3 h-3" /> خروجی GPX
                    </button>
                    <button
                      onClick={() => {
                        if (tripTrack.length === 0) {
                          onToast?.('هنوز نقطه‌ای در مسیر ثبت نشده است — ابتدا هدایت یا GPS را شروع کنید');
                          return;
                        }
                        downloadTextFile(
                          'shiraz-trip.geojson',
                          exportTripTrackGeoJson(tripTrack, activeRoute?.label || 'مسیر شیراز'),
                          'application/geo+json'
                        );
                        onToast?.('فایل GeoJSON مسیر برای QGIS ذخیره شد');
                      }}
                      className={`py-1.5 rounded-xl border font-bold text-[8.4px] flex items-center justify-center gap-1 ${
                        nightTheme ? 'bg-slate-950 border-slate-700 text-emerald-300' : 'bg-white border-emerald-300 text-emerald-800'
                      }`}
                    >
                      <Download className="w-3 h-3" /> خروجی GeoJSON
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sleek Thumb-Friendly Bottom Tab Bar */}
        <div className={`grid grid-cols-4 border-t shrink-0 text-[9px] font-extrabold ${nightTheme ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
          {(
            [
              ['route', 'مسیر', Route],
              ['parking', 'پارکینگ و رزرو', MapPin],
              ['report', 'گزارش سریع', Siren],
              ['settings', 'تنظیمات', SlidersHorizontal],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`py-2.5 flex flex-col items-center gap-0.5 transition ${
                  active
                    ? nightTheme
                      ? 'text-sky-400 bg-sky-950/50 border-t-2 border-sky-400'
                      : 'text-sky-700 bg-white border-t-2 border-sky-600'
                    : nightTheme
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
