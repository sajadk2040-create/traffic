import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { PROCESS_CATALOG_Z_INDEX } from './utils/inboxLayers';
import { enqueueOfflineItem, flushOfflineQueue } from './sim/offlineQueue';
import {
  commitMapDrawSession,
  computePolygonAreaSqM,
  computePolylineLengthM,
  MAP_DRAW_MODE_META,
  type MapDrawMode,
  type MapDrawSession,
} from './sim/mapDrawTools';
import {
  createDefaultLayers,
  DEFAULT_BYPASS_SPEC,
  DEFAULT_DRIVER_MIX,
  DEFAULT_VEHICLE_MIX,
  defaultLayerIdForRoadClass,
  ensureSpecializedLayers,
  DEMAND_PRESET_META,
  LAND_USE_META,
  ROAD_CLASS_META,
  SERVICE_ROAD_PRESETS,
  type BypassSpec,
  type CameraState,
  type ColorMode,
  type DemandPreset,
  type DriverMix,
  type ElevationLevel,
  type InterchangeTool,
  type LandUseType,
  type NetworkLayer,
  type Point2D,
  type PrecisionToolTab,
  type RoadBuildOptions,
  type RoadEdge,
  type ServiceFacilityKind,
  type ServiceRoadSpec,
  type ShirazNetwork,
  type SimMetrics,
  type SnapshotStats,
  type ToolMode,
  type ViewOptions,
} from './sim/types';
import {
  closestPointOnEdge,
  computeSmoothControlPoint,
  dist,
  estimateRoadCost,
  findSnapTarget,
  getEdgeCurve,
  getEdgeTotalWidth,
  getIncidentEdges,
  getUTurnWorldPos,
  isEdgeVisible,
  quadLength,
  quadPoint,
  quadTangent,
  rightNormal,
  sampleLanePoint,
  segmentIntersection,
  splitEdgeAt,
  tToS,
  type SnapResult,
} from './sim/geometry';
import { worldToLatLon } from './sim/geo';
import {
  fetchShirazFromOverpass,
  importRoadsFromGeoJSON,
  importRoadsFromOsmXml,
  type OsmBBox,
  type OsmRoadDetail,
} from './sim/osmImport';
import {
  loadOfflineShirazDataset,
  saveCustomNetworkToCache,
  type OfflineDatasetMeta,
} from './sim/offlineShiraz';
import { ensureNodeSignalConfig, refreshNetworkConnections } from './sim/signals';
import {
  addSlipLane,
  addUTurnLoop,
  buildBypassFromSpec,
  buildDiamondInterchange,
  buildLinkBetweenEdges,
  buildServiceRoadFromSpec,
  buildStackInterchange,
  computeBypassPlan,
  computeServiceRoadPlan,
  convertNodeToRoundabout,
  projectWorldPointOntoSpine,
  removeEngineeringGroup,
  sampleSpineAt,
} from './sim/interchanges';
import {
  buildShirazFullScenario,
  cloneNetwork,
  SCENARIO_CATALOG,
} from './sim/shirazData';
import { TrafficSimEngine } from './sim/engine';
import {
  ShirazCanvasRenderer,
  type DesignPreview,
  type CornerRef,
  type MedianPickPreview,
  type PreviewBuilding,
  type PreviewRoad,
} from './render/renderer';
import {
  alignEdgeStartTangent,
  applyRoadLoopTransform,
  commitRoadAlignment,
  computeDualMedianGeometry,
  computeIslandPolygon,
  computeLoopInnerContour,
  computeLoopOverrideBox,
  computeLoopOverrideEffective,
  computeLoopOverridePolygon,
  computePolyStats,
  cutRoadEdgeBetweenStations,
  detectChannelIslands,
  type RoadAlignmentSpec,
  ensureLoopOverrideControlShape,
  findParallelDualPair,
  getPolyEdgeCurveInfo,
  moveRoadNodeSmooth,
  pointInPoly,
  setEdgeSagitta,
  snapshotRoadLoop,
  type DetectedIslandCandidate,
  type LoopSurroundingMode,
  type RoadLoopSnapshot,
} from './sim/precisionGeom';
import { PrecisionGeomPanel } from './components/PrecisionGeomPanel';
const ExecPlanModal = lazy(() => import('./components/ExecPlanModal').then((m) => ({ default: m.ExecPlanModal })));
import { TopHud } from './components/TopHud';
import { SwUpdateBanner } from './components/SwUpdateBanner';
import { Toolbar } from './components/Toolbar';
import { SignalEditor } from './components/SignalEditor';
import { InspectorPanel } from './components/InspectorPanel';
import { ServiceRoadDesigner, type ServicePickState } from './components/ServiceRoadDesigner';
import { AnalyticsDrawer } from './components/AnalyticsDrawer';
import { LayersPanel } from './components/LayersPanel';
const ComplianceInspectorModal = lazy(() => import('./components/ComplianceInspectorModal').then((m) => ({ default: m.ComplianceInspectorModal })));
const GovernanceCenterModal = lazy(() => import('./components/GovernanceCenterModal').then((m) => ({ default: m.GovernanceCenterModal })));
const OperationsLabModal = lazy(() => import('./components/OperationsLabModal').then((m) => ({ default: m.OperationsLabModal })));
import { ContextualEdgeBar } from './components/ContextualEdgeBar';
import { CommandPalette, TisAndFinanceModal } from './components/TisAndPaletteModal';
const FacilitiesModal = lazy(() => import('./components/FacilitiesModal').then((m) => ({ default: m.FacilitiesModal })));
const GradeLoopsModal = lazy(() => import('./components/GradeLoopsModal').then((m) => ({ default: m.GradeLoopsModal })));
const SecurityAdminModal = lazy(() => import('./components/SecurityAdminModal').then((m) => ({ default: m.SecurityAdminModal })));
import { PortalEntryModal } from './components/PortalEntryModal';
const PricingAndAcademicModal = lazy(() => import('./components/PricingAndAcademicModal').then((m) => ({ default: m.PricingAndAcademicModal })));
const ProcessCatalogDemo = lazy(() => import('./components/ProcessCatalogDemo').then((m) => ({ default: m.ProcessCatalogDemo })));
const FireResponseTab = lazy(() => import('./components/FireResponseTab').then((m) => ({ default: m.FireResponseTab })));
const UrbanFrictionModal = lazy(() => import('./components/UrbanFrictionModal').then((m) => ({ default: m.UrbanFrictionModal })));
import type { GradeLoopPreviewGeometry } from './sim/gradeLoops';
import { moveTransitStopToStation } from './sim/transit';
import { SERVICE_FACILITY_META, createServiceFacility } from './sim/serviceFacilities';
import { ORG_ROLES, getActiveOrgRole } from './sim/orgRbac';
import { DriverNavigatorModal, type NavMapPickRole } from './components/DriverNavigatorModal';
import { HelpModal } from './components/HelpModal';
import { downloadTextFile, exportNetworkAsGeoJSON } from './utils/format';

const STORAGE_KEY = 'shiraz_traffic_studio_v3';

let uidSeq = 1;
function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(uidSeq++).toString(36)}`;
}

function getScenarioInitialCamera(id: string): CameraState {
  if (id === 'namazi_hub') return { x: -780, y: -390, zoom: 0.72 };
  if (id === 'chamran_diamond') return { x: -3060, y: -2160, zoom: 0.62 };
  if (id === 'shiraz_blank') return { x: -250, y: -400, zoom: 0.32 };
  return { x: -260, y: 80, zoom: 0.25 };
}

function computeNetworkBoundsCenter(net: ShirazNetwork, scenarioId: string): CameraState {
  const nodes = Object.values(net.nodes);
  if (nodes.length < 2) return getScenarioInitialCamera(scenarioId);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(400, maxX - minX + 420);
  const spanY = Math.max(300, maxY - minY + 340);
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const zoom = Math.max(0.03, Math.min(0.85, Math.min(vw / spanX, vh / spanY) * 0.88));
  return { x: cx, y: cy, zoom };
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef(new ShirazCanvasRenderer());

  // Initialize scenario once (and guard against stale HMR refs missing v3 methods!)
  const [scenarioId, setScenarioId] = useState<string>('shiraz_full');
  const initialNetRef = useRef<ShirazNetwork | null>(null);
  if (!initialNetRef.current || !initialNetRef.current.layers) {
    initialNetRef.current = buildShirazFullScenario();
  }

  const engineRef = useRef<TrafficSimEngine | null>(null);
  if (
    !engineRef.current ||
    typeof (engineRef.current as { syncLayerState?: unknown }).syncLayerState !== 'function' ||
    !engineRef.current.net?.layers
  ) {
    const eng = new TrafficSimEngine(initialNetRef.current);
    eng.warmUp(34, 0.1);
    engineRef.current = eng;
  }

  const [netVersion, setNetVersion] = useState(0);
  const [metrics, setMetrics] = useState<SimMetrics>(() => engineRef.current!.getMetrics());
  const [isPlaying, setIsPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);
  const [demandPreset, setDemandPreset] = useState<DemandPreset>('morning');
  const [demandMultiplier, setDemandMultiplier] = useState(1.15);
  const [driverMix, setDriverMix] = useState<DriverMix>(() => ({ ...DEFAULT_DRIVER_MIX }));

  const [tool, setTool] = useState<ToolMode>('select');
  const [interchangeTool, setInterchangeTool] = useState<InterchangeTool>('roundabout');
  const [buildingType, setBuildingType] = useState<LandUseType>('commercial');
  const [roadOpts, setRoadOpts] = useState<RoadBuildOptions>({
    roadClass: 'arterial',
    lanesForward: 2,
    lanesBackward: 2,
    laneWidth: 3.5,
    elevation: 0,
    speedLimit: 68,
    median: true,
    medianStyle: 'double_yellow',
    medianWidth: 0,
  });

  const [view, setView] = useState<ViewOptions>({
    showHeatmap: false,
    showOsmUnderlay: false,
    osmOpacity: 0.42,
    showLabels: true,
    showRiverWater: true,
    showBuildings: true,
    showSignalDots: true,
    showGrid: false,
    showBehaviorRings: false,
    showDimensions: true,
    colorMode: 'by_layer',
  });

  const [designSession, setDesignSession] = useState<null | {
    kind: 'service_road' | 'bypass';
    seedEdgeId: string;
    editGroupId?: string;
    serviceSpec: ServiceRoadSpec;
    bypassSpec: BypassSpec;
  }>(null);
  const designPreviewRef = useRef<DesignPreview | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [selectedInjectorId, setSelectedInjectorId] = useState<string | null>(null);
  const [selectedUTurn, setSelectedUTurn] = useState<{ edgeId: string; uturnId: string } | null>(null);
  const [pickingBypassPoint, setPickingBypassPoint] = useState<'start' | 'end' | null>(null);
  const [pickingServicePoint, setPickingServicePoint] = useState<ServicePickState>(null);
  const pickingServicePointRef = useRef<ServicePickState>(null);
  const activeServicePlanRef = useRef<ReturnType<typeof computeServiceRoadPlan> | null>(null);
  const servicePickPreviewRef = useRef<{ pt1: Point2D; pt2?: Point2D; label: string; color: string; isCut?: boolean } | null>(null);
  const [linkingFromEdgeId, setLinkingFromEdgeId] = useState<string | null>(null);
  const [medianPick, setMedianPick] = useState<{ edgeId: string; startM?: number; kind?: 'median_cut' | 'width_override' | 'road_cut' | 'bus_bay' | 'parking_bay' } | null>(null);
  const medianPickRef = useRef<{ edgeId: string; startM?: number; kind?: 'median_cut' | 'width_override' | 'road_cut' | 'bus_bay' | 'parking_bay' } | null>(null);
  const medianPickPreviewRef = useRef<MedianPickPreview | null>(null);
  const [tangentLock, setTangentLock] = useState(true);
  const tangentLockRef = useRef(true);
  tangentLockRef.current = tangentLock;
  const [matchPrevWidth, setMatchPrevWidth] = useState(true);
  const matchPrevWidthRef = useRef(true);
  matchPrevWidthRef.current = matchPrevWidth;
  const [execPlanOpen, setExecPlanOpen] = useState(false);
  const [drawingPolygonBuildingId, setDrawingPolygonBuildingId] = useState<string | null>(null);
  const drawingPolygonRef = useRef<string | null>(null);
  drawingPolygonRef.current = drawingPolygonBuildingId;
  // Phase U: Direct click-on-map origin / waypoint / destination picking for Driver Navigator mode
  const [navPickRole, setNavPickRole] = useState<NavMapPickRole | null>(null);
  const [pickedNavPoint, setPickedNavPoint] = useState<{
    seq: number;
    role: NavMapPickRole;
    label: string;
    x: number;
    y: number;
    nodeId?: string;
  } | null>(null);
  const navPickSeqRef = useRef(0);
  // Phase AC-2: Direct click-on-map transit waypoint / stop / e-bike / e-moto dock picking
  const [transitPickKind, setTransitPickKind] = useState<'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto' | null>(null);
  const [pickedTransitPoint, setPickedTransitPoint] = useState<{
    seq: number;
    kind: 'waypoint' | 'stop' | 'dock_ebike' | 'dock_emoto';
    x: number;
    y: number;
    nodeId?: string;
  } | null>(null);
  const transitPickSeqRef = useRef(0);

  // Precision Geometry / CAD Editor state
  const [precisionTab, setPrecisionTab] = useState<PrecisionToolTab>('island');
  const [selectedIslandId, setSelectedIslandId] = useState<string | null>(null);
  const [selectedLoop, setSelectedLoop] = useState<{ key: string; edgeIds: string[]; nodeIds: string[] } | null>(null);
  const [loopMode, setLoopMode] = useState<LoopSurroundingMode>('fixed_roads');
  const [selectedDualMedianId, setSelectedDualMedianId] = useState<string | null>(null);
  const [selectedCorner, setSelectedCorner] = useState<CornerRef | null>(null);
  const [detectedIslands, setDetectedIslands] = useState<DetectedIslandCandidate[]>([]);
  const [geoDrawKind, setGeoDrawKind] = useState<'island' | 'dual_median' | null>(null);
  const [geoDrawPoints, setGeoDrawPoints] = useState<Point2D[]>([]);
  const [roadAlignSpec, setRoadAlignSpec] = useState<RoadAlignmentSpec | null>(null);

  const precisionRef = useRef<{
    activeTab: PrecisionToolTab;
    selectedIslandId: string | null;
    hoveredIslandVertex: number | null;
    selectedLoop: { key: string; edgeIds: string[]; nodeIds: string[] } | null;
    loopMode: LoopSurroundingMode;
    hoveredLoopNodeId: string | null;
    hoveredLoopEdgeId: string | null;
    hoveredLoopHandle: string | null;
    hoveredLoopOvVertex: number | null;
    hoveredLoopOvEdge: number | null;
    selectedDualMedianId: string | null;
    selectedCorner: CornerRef | null;
    hoveredIslandKey: string | null;
    detectedIslands: DetectedIslandCandidate[];
    geoDrawPoints: Point2D[];
    geoDrawCursor: Point2D | null;
    geoDrawKind: 'island' | 'dual_median' | null;
    roadAlignSpec: RoadAlignmentSpec | null;
  }>({
    activeTab: 'island',
    selectedIslandId: null,
    hoveredIslandVertex: null,
    selectedLoop: null,
    loopMode: 'fixed_roads',
    hoveredLoopNodeId: null,
    hoveredLoopEdgeId: null,
    hoveredLoopHandle: null,
    hoveredLoopOvVertex: null,
    hoveredLoopOvEdge: null,
    selectedDualMedianId: null,
    selectedCorner: null,
    hoveredIslandKey: null,
    detectedIslands: [],
    geoDrawPoints: [],
    geoDrawCursor: null,
    geoDrawKind: null,
    roadAlignSpec: null,
  });
  precisionRef.current.activeTab = precisionTab;
  precisionRef.current.selectedIslandId = selectedIslandId;
  precisionRef.current.selectedLoop = selectedLoop;
  precisionRef.current.loopMode = loopMode;
  precisionRef.current.selectedDualMedianId = selectedDualMedianId;
  precisionRef.current.selectedCorner = selectedCorner;
  precisionRef.current.detectedIslands = detectedIslands;
  precisionRef.current.geoDrawPoints = geoDrawPoints;
  precisionRef.current.geoDrawKind = geoDrawKind;
  precisionRef.current.roadAlignSpec = roadAlignSpec;
  useEffect(() => {
    medianPickRef.current = medianPick;
    if (!medianPick || medianPick.startM === undefined) {
      medianPickPreviewRef.current = null;
    } else {
      medianPickPreviewRef.current = { edgeId: medianPick.edgeId, startM: medianPick.startM, kind: medianPick.kind };
    }
  }, [medianPick]);
  useEffect(() => {
    pickingServicePointRef.current = pickingServicePoint;
    if (!pickingServicePoint || pickingServicePoint.firstS === undefined) {
      servicePickPreviewRef.current = null;
    }
  }, [pickingServicePoint]);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [showLayers, setShowLayers] = useState(true);
  const [showDriverNav, setShowDriverNav] = useState(false);
  const [showCompliance, setShowCompliance] = useState(false);
  const [showGovernance, setShowGovernance] = useState(false);
  const [showOpsLab, setShowOpsLab] = useState(false);
  const [showTisFinance, setShowTisFinance] = useState(false);
  const [tisFinanceTab, setTisFinanceTab] = useState<'tis' | 'finance'>('tis');
  const [showFacilities, setShowFacilities] = useState(false);
  const [showGradeLoops, setShowGradeLoops] = useState(false);
  const [showSecurityAdmin, setShowSecurityAdmin] = useState(false);
  const [showPortalEntry, setShowPortalEntry] = useState(false);
  const [showPricingAcademic, setShowPricingAcademic] = useState(false);
  const [showUrbanFriction, setShowUrbanFriction] = useState(false);
  const [showFireResponse, setShowFireResponse] = useState(false);
  const [showProcessCatalog, setShowProcessCatalog] = useState(false);
  const [fireMapPick, setFireMapPick] = useState<'incident' | 'property' | null>(null);
  const [fireMapPoints, setFireMapPoints] = useState<{ incident?: {lat: number; lon: number}; property?: {lat: number; lon: number} }>({});
  const firePickPointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const [parkingPickMode, setParkingPickMode] = useState(false);
  const [pickedParkingPoint, setPickedParkingPoint] = useState<{ x: number; y: number } | null>(null);
  // Phase AU: Multi-touch pinch-to-zoom & two-finger pan arbiter for iOS/Android phones & tablets
  const touchPtsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{ dist: number; cx: number; cy: number; zoom: number; camX: number; camY: number } | null>(null);
  // Phase AX: Touch long-press context menu (520ms hold without >10px drift)
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ sx: number; sy: number } | null>(null);
  const [longPressMenu, setLongPressMenu] = useState<{
    sx: number;
    sy: number;
    wx: number;
    wy: number;
    edgeId?: string;
    edgeLabel?: string;
    nodeId?: string;
  } | null>(null);
  const gradeLoopPreviewRef = useRef<GradeLoopPreviewGeometry | null>(null);
  // Phase AY: Unified Click-to-Draw session for freightZones / blackspots / activePaths
  const [mapDrawSession, setMapDrawSession] = useState<MapDrawSession | null>(null);
  const mapDrawSessionRef = useRef<MapDrawSession | null>(null);
  mapDrawSessionRef.current = mapDrawSession;
  const startMapDraw = useCallback((mode: MapDrawMode) => {
    setMapDrawSession({
      mode,
      name: '',
      points: [],
      maxWeightTons: 6,
      restrictedStartHour: 7,
      restrictedEndHour: 21,
      severity: 'injury',
      activeMode: 'bike_protected',
      widthM: 2.8,
    });
  }, []);
  const [facilityPickSpec, setFacilityPickSpec] = useState<{ kind: ServiceFacilityKind; name: string } | null>(null);
  const [showPalette, setShowPalette] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowPalette(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [activeDrawLayerId, setActiveDrawLayerId] = useState<string>('');
  const activeDrawLayerIdRef = useRef<string>('');
  useEffect(() => {
    activeDrawLayerIdRef.current = activeDrawLayerId;
  }, [activeDrawLayerId]);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmStatus, setOsmStatus] = useState<string | null>(null);
  const [osmError, setOsmError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [baseline, setBaseline] = useState<SnapshotStats | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);

  // History stacks
  const undoStackRef = useRef<ShirazNetwork[]>([]);
  const redoStackRef = useRef<ShirazNetwork[]>([]);
  const [historyTick, setHistoryTick] = useState(0);

  // Interactive mutable refs for 60fps canvas without React re-renders
  const cameraRef = useRef<CameraState>(computeNetworkBoundsCenter(initialNetRef.current, 'shiraz_full'));
  const targetCameraRef = useRef<CameraState | null>(null);
  const shiftHeldRef = useRef(false);
  const hoverRef = useRef<{
    nodeId: string | null;
    edgeId: string | null;
    buildingId: string | null;
    injectorId: string | null;
    uturn: { edgeId: string; uturnId: string } | null;
    snap: SnapResult | null;
    cursorScreen: Point2D;
    cursorWorld: Point2D;
  }>({
    nodeId: null,
    edgeId: null,
    buildingId: null,
    injectorId: null,
    uturn: null,
    snap: null,
    cursorScreen: { x: 0, y: 0 },
    cursorWorld: { x: 0, y: 0 },
  });

  const roadStartRef = useRef<{ nodeId: string; isTemp: boolean } | null>(null);
  const dragStateRef = useRef<
    | null
    | { kind: 'pan'; startScreen: Point2D; startCam: Point2D }
    | {
        kind: 'svc_access_drag';
        accessId: string;
        part: 'move' | 'main' | 'svc';
        side: 1 | -1;
        startS: number;
        origMainS: number;
        origSvcS: number;
        isCut: boolean;
        width: number;
      }
    | { kind: 'node'; nodeId: string; pushedHistory: boolean }
    | { kind: 'curve'; edgeId: string; pushedHistory: boolean }
    | { kind: 'uturn'; edgeId: string; uturnId: string; pushedHistory: boolean }
    | { kind: 'transit_stop'; stopId: string; pushedHistory: boolean }
    | { kind: 'island_vertex'; islandId: string; index: number; pushedHistory: boolean }
    | { kind: 'island_edge_curve'; islandId: string; edgeIdx: number; pushedHistory: boolean }
    | { kind: 'island_move'; islandId: string; lastWorld: Point2D; pushedHistory: boolean }
    | { kind: 'loop_node'; nodeId: string; pushedHistory: boolean }
    | { kind: 'loop_edge_curve'; edgeId: string; pushedHistory: boolean }
    | { kind: 'loop_ov_move'; key: string; edgeIds: string[]; nodeIds: string[]; lastWorld: Point2D; pushedHistory: boolean }
    | {
        kind: 'loop_ov_resize';
        key: string;
        edgeIds: string[];
        nodeIds: string[];
        handle: 'nw' | 'ne' | 'se' | 'sw' | 'n' | 'e' | 's' | 'w';
        center: Point2D;
        ux: number;
        uy: number;
        vx: number;
        vy: number;
        baseHalfW: number;
        baseHalfH: number;
        pushedHistory: boolean;
      }
    | { kind: 'loop_ov_rot'; key: string; edgeIds: string[]; nodeIds: string[]; center: Point2D; pushedHistory: boolean }
    | { kind: 'loop_ov_vertex'; key: string; index: number; pushedHistory: boolean }
    | { kind: 'loop_ov_curve'; key: string; edgeIdx: number; pushedHistory: boolean }
    | { kind: 'loop_move'; edgeIds: string[]; nodeIds: string[]; snap: RoadLoopSnapshot; startWorld: Point2D; pushedHistory: boolean }
    | { kind: 'dual_vertex'; stripId: string; index: number; pushedHistory: boolean }
    | { kind: 'poly_vertex'; buildingId: string; index: number; pushedHistory: boolean }
  >(null);

  const isPlayingRef = useRef(isPlaying);
  const simSpeedRef = useRef(simSpeed);
  const viewRef = useRef(view);
  const toolRef = useRef(tool);
  const roadOptsRef = useRef(roadOpts);
  const buildingTypeRef = useRef(buildingType);
  const selectedRef = useRef({
    nodeId: selectedNodeId,
    edgeId: selectedEdgeId,
    buildingId: selectedBuildingId,
    injectorId: selectedInjectorId,
    uturn: selectedUTurn,
  });

  // Auto-detect selectable channelization/gore islands (لچکی‌ها) when entering Precision Geometry mode
  useEffect(() => {
    if (tool !== 'geometry') {
      setDetectedIslands([]);
      setGeoDrawKind(null);
      setGeoDrawPoints([]);
      precisionRef.current.geoDrawCursor = null;
      return;
    }
    const eng = engineRef.current;
    if (!eng) return;
    setDetectedIslands(detectChannelIslands(eng.net));
  }, [tool, netVersion]);

  // Helper to apply Shift 15° angle snapping during polygon CAD drawing
  const snapDrawPoint = (lastPt: Point2D | undefined, raw: Point2D, shift: boolean): Point2D => {
    if (!lastPt || !shift) return raw;
    const dx = raw.x - lastPt.x;
    const dy = raw.y - lastPt.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return raw;
    const ang = Math.atan2(dy, dx);
    const step = (15 * Math.PI) / 180;
    const snapped = Math.round(ang / step) * step;
    return { x: lastPt.x + Math.cos(snapped) * len, y: lastPt.y + Math.sin(snapped) * len };
  };

  isPlayingRef.current = isPlaying;
  simSpeedRef.current = simSpeed;
  viewRef.current = view;
  toolRef.current = tool;
  roadOptsRef.current = roadOpts;
  buildingTypeRef.current = buildingType;
  selectedRef.current = {
    nodeId: selectedNodeId,
    edgeId: selectedEdgeId,
    buildingId: selectedBuildingId,
    injectorId: selectedInjectorId,
    uturn: selectedUTurn,
  };

  const showToast = useCallback((text: string, tone: 'ok' | 'warn' = 'ok') => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const pushHistory = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    undoStackRef.current.push(cloneNetwork(eng.net));
    if (undoStackRef.current.length > 36) undoStackRef.current.shift();
    redoStackRef.current = [];
    setHistoryTick((x) => x + 1);
  }, []);

  const lastBurstPushRef = useRef(0);
  const updateNetwork = useCallback(
    (mutator: (net: ShirazNetwork) => void, recordHistory = true) => {
      const eng = engineRef.current;
      if (!eng) return;
      const now = performance.now();
      if (recordHistory) {
        pushHistory();
        lastBurstPushRef.current = now;
      } else if (now - lastBurstPushRef.current > 650) {
        // Automatically capture ONE clean undo snapshot at the start of any slider/numeric edit burst!
        pushHistory();
        lastBurstPushRef.current = now;
      }
      mutator(eng.net);
      eng.syncSignals();
      // Gently prune vehicles whose edges vanished
      eng.replaceNetwork(eng.net, true);
      setNetVersion((v) => v + 1);
      try {
        if (Object.keys(eng.net.edges).length <= 600) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ scenarioId, net: eng.net }));
        } else {
          void saveCustomNetworkToCache(eng.net);
        }
      } catch {
        // Ignore quota errors
      }
    },
    [pushHistory, scenarioId]
  );

  const finishGeoDraw = useCallback(() => {
    const kind = precisionRef.current.geoDrawKind;
    const pts = precisionRef.current.geoDrawPoints;
    if (!kind || pts.length < 3) {
      showToast('برای بستن شکل حداقل ۳ نقطه لازم است', 'warn');
      return;
    }
    const newId = kind === 'island' ? uid('isl') : uid('dm');
    updateNetwork((d) => {
      if (kind === 'island') {
        if (!d.islands) d.islands = {};
        d.islands[newId] = {
          id: newId,
          name: 'لچکی ترسیم‌شده',
          source: 'custom_drawn',
          points: pts.map((p) => ({ ...p })),
          style: 'green',
          curbRadius: 1.8,
          setbackM: 0,
          rotationDeg: 0,
          scaleX: 1,
          scaleY: 1,
          hatchAngleDeg: 45,
          elevation: 0,
          closedForVehicles: true,
        };
      } else {
        if (!d.dualMedians) d.dualMedians = {};
        d.dualMedians[newId] = {
          id: newId,
          name: 'جداکننده ترسیم‌شده',
          sideAEdgeIds: [],
          sideBEdgeIds: [],
          style: 'boulevard_green',
          shapeMode: 'custom_poly',
          customPoints: pts.map((p) => ({ ...p })),
          curveTension: 0.35,
          elevation: 0,
          cuts: [],
        };
      }
    });
    setGeoDrawKind(null);
    setGeoDrawPoints([]);
    precisionRef.current.geoDrawCursor = null;
    if (kind === 'island') {
      setSelectedIslandId(newId);
      setPrecisionTab('island');
      showToast('لچکی جدید با مختصات دقیق ذخیره شد');
    } else {
      setSelectedDualMedianId(newId);
      setPrecisionTab('dual_median');
      showToast('جداکننده دلخواه ذخیره شد');
    }
  }, [showToast, updateNetwork]);

  const handleUndo = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push(cloneNetwork(eng.net));
    eng.replaceNetwork(prev, true);
    lastBurstPushRef.current = 0;
    setNetVersion((v) => v + 1);
    setHistoryTick((x) => x + 1);
    showToast('تغییر قبلی بازگردانی شد');
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(cloneNetwork(eng.net));
    eng.replaceNetwork(next, true);
    lastBurstPushRef.current = 0;
    setNetVersion((v) => v + 1);
    setHistoryTick((x) => x + 1);
    showToast('تغییر دوباره اعمال شد');
  }, [showToast]);

  const clearSelection = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setSelectedBuildingId(null);
    setSelectedInjectorId(null);
    setSelectedUTurn(null);
    setMedianPick(null);
    setSelectedIslandId(null);
    setSelectedDualMedianId(null);
    setSelectedCorner(null);
    setGeoDrawKind(null);
    setGeoDrawPoints([]);
  }, []);

  const loadScenario = useCallback(
    (id: string, customNet?: ShirazNetwork) => {
      const entry = SCENARIO_CATALOG.find((s) => s.id === id);
      const nextNet = customNet ?? (entry ? entry.builder() : buildShirazFullScenario());
      const eng = engineRef.current!;
      eng.replaceNetwork(nextNet, false);
      eng.warmUp(customNet ? 8 : 30, 0.1);
      undoStackRef.current = [];
      redoStackRef.current = [];
      roadStartRef.current = null;
      clearSelection();
      setDesignSession(null);
      setBaseline(null);
      setScenarioId(id);
      cameraRef.current = computeNetworkBoundsCenter(nextNet, id);
      targetCameraRef.current = null;
      setMetrics(eng.getMetrics());
      setNetVersion((v) => v + 1);
      setHistoryTick((x) => x + 1);
      showToast(`سناریو «${nextNet.name}» بارگذاری شد`);
    },
    [clearSelection, showToast]
  );

  const handleLoadOfflineDataset = useCallback(
    async (id: OfflineDatasetMeta['id']) => {
      setOsmLoading(true);
      setOsmError(null);
      setOsmStatus('در حال بارگذاری شبکه واقعی شیراز از حافظه آفلاین…');
      try {
        const ctxKeep = {
          terrain: engineRef.current!.net.terrain,
          labels: engineRef.current!.net.labels,
        };
        const res = await loadOfflineShirazDataset(id, ctxKeep);
        loadScenario(res.net.id, res.net);
        setOsmStatus(
          `${res.fromCache ? 'بارگذاری فوری از کش مرورگر (IndexedDB)' : 'بارگذاری و ذخیره دائم در کش مرورگر'}: ${res.stats.edges.toLocaleString('en-US')} معبر واقعی، ${res.stats.bridges} پل، ${res.stats.tunnels} زیرگذر، ${res.stats.rbArcs} قوس میدان`
        );
        showToast(`شبکه واقعی شیراز بارگذاری شد (${res.stats.edges} معبر · آفلاین)`);
      } catch (err) {
        setOsmError(err instanceof Error ? err.message : 'خطا در خواندن فایل آفلاین شبکه');
        setOsmStatus(null);
      } finally {
        setOsmLoading(false);
      }
    },
    [loadScenario, showToast]
  );

  // Auto-load real offline Central Shiraz OSM network ONCE on initial startup!
  const didAutoLoadRef = useRef(false);
  useEffect(() => {
    if (didAutoLoadRef.current) return;
    didAutoLoadRef.current = true;
    void handleLoadOfflineDataset('all');
  }, [handleLoadOfflineDataset]);

  // Hit-testing helpers — tight visual footprints so zooming out never overlaps clicks!
  const pickEntities = useCallback((wx: number, wy: number) => {
    const eng = engineRef.current!;
    const net = eng.net;
    const zoom = cameraRef.current.zoom;
    const pt = { x: wx, y: wy };

    // 0) Movable U-Turn openings (highest priority so user can always grab & slide them!)
    const uturnRad = Math.min(26, Math.max(13, 14 / Math.max(0.45, zoom)));
    for (const e of Object.values(net.edges)) {
      if (!e.uturns || e.uturns.length === 0) continue;
      for (const ut of e.uturns) {
        const up = getUTurnWorldPos(e, net.nodes, ut.t);
        if (up && Math.hypot(up.x - wx, up.y - wy) < uturnRad) {
          return { kind: 'uturn' as const, edgeId: e.id, uturnId: ut.id };
        }
      }
    }

    // 0b) Draggable transit stops (syncs linked bus_bay setback automatically)
    const stopsLayer = net.layers?.['lay_transit_stops'];
    if (!stopsLayer || stopsLayer.visible) {
      const stopRad = Math.min(22, Math.max(11, 12 / Math.max(0.45, zoom)));
      for (const st of Object.values(net.transitStops ?? {})) {
        if (Math.hypot(st.x - wx, st.y - wy) < stopRad) {
          return { kind: 'transit_stop' as const, stopId: st.id };
        }
      }
    }

    // 1) Injector pins
    const injRad = Math.min(24, Math.max(13, 13 / Math.max(0.45, zoom)));
    for (const inj of Object.values(net.injectors)) {
      const e = net.edges[inj.edgeId];
      if (!e) continue;
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const p = quadPoint(c.p0, c.p1, c.p2, inj.t);
      if (Math.hypot(p.x - wx, p.y - wy) < injRad) {
        return { kind: 'injector' as const, id: inj.id };
      }
    }

    // 2) Nodes (tight radius matching actual real-meter circle/roundabout outer edge!)
    let bestNode: { id: string; dist: number } | null = null;
    for (const n of Object.values(net.nodes)) {
      const r =
        n.kind === 'roundabout' || n.control === 'roundabout'
          ? (n.roundaboutRadius ?? 26) + 10
          : Math.min(22, Math.max(10, 10 / Math.max(0.45, zoom)));
      const d = Math.hypot(n.x - wx, n.y - wy);
      if (d < r && (!bestNode || d < bestNode.dist)) {
        bestNode = { id: n.id, dist: d };
      }
    }
    if (bestNode) return { kind: 'node' as const, id: bestNode.id };

    // 3) Buildings
    for (const b of Object.values(net.buildings)) {
      if (Math.hypot(b.x - wx, b.y - wy) < 34 * b.scale) {
        return { kind: 'building' as const, id: b.id };
      }
    }

    // 4) Edges (only visible layers, prioritize higher elevation!)
    const edges = Object.values(net.edges)
      .filter((ed) => isEdgeVisible(net, ed))
      .sort((a, b) => b.elevation - a.elevation);
    let bestEdge: { id: string; t: number; dist: number } | null = null;
    for (const e of edges) {
      const hit = closestPointOnEdge(e, net.nodes, pt);
      if (!hit) continue;
      const thresh = Math.min(24, Math.max(getEdgeTotalWidth(e) * 0.58, 8 / Math.max(0.4, zoom)));
      if (hit.dist < thresh && (!bestEdge || hit.dist < bestEdge.dist)) {
        bestEdge = { id: e.id, t: hit.t, dist: hit.dist };
      }
    }
    if (bestEdge) return { kind: 'edge' as const, id: bestEdge.id, t: bestEdge.t };
    return null;
  }, []);

  const openDesignSession = useCallback(
    (kind: 'service_road' | 'bypass', edgeId: string, editGroupId?: string) => {
      const eng = engineRef.current!;
      const group = editGroupId ? eng.net.engineeringGroups?.[editGroupId] : undefined;
      const targetEdgeId =
        group && eng.net.edges[group.seedEdgeId]
          ? group.seedEdgeId
          : group?.mainEdgeIds.find((id) => Boolean(eng.net.edges[id])) ?? edgeId;
      const edge = eng.net.edges[targetEdgeId];
      if (!edge) return;

      // Smoothly frame the corridor at readable engineering zoom so CAD dimension lines are crystal clear!
      const curve = getEdgeCurve(edge, eng.net.nodes);
      if (curve && cameraRef.current.zoom < 0.72) {
        const mid = quadPoint(curve.p0, curve.p1, curve.p2, 0.5);
        targetCameraRef.current = { x: mid.x, y: mid.y, zoom: 1.05 };
      }

      const defaultSvc = SERVICE_ROAD_PRESETS.iran_415_arterial.spec;
      setDesignSession({
        kind: group ? group.kind : kind,
        seedEdgeId: targetEdgeId,
        editGroupId: group?.id,
        serviceSpec: group?.serviceSpec ? { ...group.serviceSpec } : { ...defaultSvc },
        bypassSpec: group?.bypassSpec ? { ...group.bypassSpec } : { ...DEFAULT_BYPASS_SPEC },
      });
      setShowLayers(false);
    },
    []
  );

  const handleDeleteEngineeringGroup = useCallback(
    (groupId: string) => {
      const eng = engineRef.current!;
      pushHistory();
      const res = removeEngineeringGroup(eng.net, groupId);
      if (!res.ok) {
        undoStackRef.current.pop();
        showToast(res.message, 'warn');
        return;
      }
      eng.syncSignals();
      eng.replaceNetwork(eng.net, true);
      setDesignSession(null);
      clearSelection();
      setNetVersion((v) => v + 1);
      showToast(res.message);
    },
    [clearSelection, pushHistory, showToast]
  );

  const handleApplyDesignSession = useCallback(() => {
    if (!designSession) return;
    const eng = engineRef.current!;
    pushHistory();
    const res =
      designSession.kind === 'service_road'
        ? buildServiceRoadFromSpec(
            eng.net,
            designSession.seedEdgeId,
            designSession.serviceSpec,
            designSession.editGroupId
          )
        : buildBypassFromSpec(
            eng.net,
            designSession.seedEdgeId,
            designSession.bypassSpec,
            designSession.editGroupId
          );
    if (!res.ok) {
      undoStackRef.current.pop();
      showToast(res.message, 'warn');
      return;
    }
    eng.syncSignals();
    eng.replaceNetwork(eng.net, true);
    setView((v) => ({ ...v, showDimensions: true }));
    setDesignSession(null);
    setNetVersion((v) => v + 1);
    showToast(`${res.message} (هزینه: $${res.cost.toLocaleString('en-US')})`);
  }, [designSession, pushHistory, showToast]);

  const applyEdgeAction = useCallback(
    (action: 'uturn' | 'service_road' | 'bypass' | 'link_edges', edgeId: string, clickT?: number) => {
      if (action === 'link_edges') {
        setLinkingFromEdgeId(edgeId);
        showToast('روی معبر مجاور (مثلاً کندرو یا بلوار کناری) کلیک کنید تا ورودی/خروجی ساخته شود');
        return;
      }
      if (action === 'service_road' || action === 'bypass') {
        const edge = engineRef.current?.net.edges[edgeId];
        if (edge?.engineeringGroupId && engineRef.current?.net.engineeringGroups?.[edge.engineeringGroupId]) {
          openDesignSession(action, edgeId, edge.engineeringGroupId);
        } else {
          openDesignSession(action, edgeId);
        }
        return;
      }
      const eng = engineRef.current!;
      pushHistory();
      const res = addUTurnLoop(eng.net, edgeId, clickT);
      if (!res.ok) {
        undoStackRef.current.pop();
        showToast(res.message, 'warn');
        return;
      }
      eng.syncSignals();
      eng.replaceNetwork(eng.net, true);
      setNetVersion((v) => v + 1);
      showToast(`${res.message} (هزینه: $${res.cost.toLocaleString('en-US')})`);
    },
    [openDesignSession, pushHistory, showToast]
  );

  const applyUpgrade = useCallback(
    (kind: 'roundabout' | 'diamond' | 'stack' | 'slip', nodeId: string) => {
      const eng = engineRef.current!;
      pushHistory();
      const res =
        kind === 'roundabout'
          ? convertNodeToRoundabout(eng.net, nodeId)
          : kind === 'diamond'
          ? buildDiamondInterchange(eng.net, nodeId)
          : kind === 'stack'
          ? buildStackInterchange(eng.net, nodeId)
          : addSlipLane(eng.net, nodeId);

      if (!res.ok) {
        undoStackRef.current.pop();
        showToast(res.message, 'warn');
        return;
      }
      eng.syncSignals();
      eng.replaceNetwork(eng.net, true);
      setNetVersion((v) => v + 1);
      showToast(`${res.message} (هزینه: $${res.cost.toLocaleString('en-US')})`);
    },
    [pushHistory, showToast]
  );

  // Reattach buildings near newly built/modified roads
  const reattachNearbyBuildings = (net: ShirazNetwork) => {
    for (const b of Object.values(net.buildings)) {
      if (b.attachedEdgeId && net.edges[b.attachedEdgeId]) continue;
      let bestId: string | undefined;
      let bestT = 0.5;
      let bestD = 220;
      for (const e of Object.values(net.edges)) {
        if (e.elevation !== 0) continue;
        const hit = closestPointOnEdge(e, net.nodes, { x: b.x, y: b.y });
        if (hit && hit.dist < bestD) {
          bestD = hit.dist;
          bestId = e.id;
          bestT = hit.t;
        }
      }
      b.attachedEdgeId = bestId;
      b.attachedT = bestT;
    }
  };

  // Delete selected item cleanly
  const deleteSelected = useCallback(() => {
    const pr = precisionRef.current;
    // 1) Precision Geometry CAD deletions (active draw point, hovered island vertex, island, dual median, corner fillet)
    if (pr.geoDrawKind) {
      if (pr.geoDrawPoints.length > 1) {
        setGeoDrawPoints((pts) => pts.slice(0, -1));
        showToast('آخرین نقطه حذف شد');
      } else {
        setGeoDrawKind(null);
        setGeoDrawPoints([]);
        pr.geoDrawCursor = null;
        showToast('ترسیم لغو شد');
      }
      return;
    }
    if (pr.selectedIslandId && engineRef.current?.net.islands?.[pr.selectedIslandId]) {
      const islId = pr.selectedIslandId;
      const vIdx = pr.hoveredIslandVertex;
      const isl = engineRef.current.net.islands[islId];
      if (vIdx !== null && isl.points.length > 3 && vIdx >= 0 && vIdx < isl.points.length) {
        updateNetwork((d) => {
          const t = d.islands?.[islId];
          if (!t || t.points.length <= 3) return;
          t.points.splice(vIdx, 1);
          if (t.vertexRadii && t.vertexRadii.length > vIdx) t.vertexRadii.splice(vIdx, 1);
          if (t.vertexModes && t.vertexModes.length > vIdx) t.vertexModes.splice(vIdx, 1);
          if (t.edgeSagittas && t.edgeSagittas.length > vIdx) t.edgeSagittas.splice(vIdx, 1);
        });
        pr.hoveredIslandVertex = null;
        showToast(`نقطه P${vIdx + 1} حذف شد`);
        return;
      }
      updateNetwork((d) => {
        if (d.islands) delete d.islands[islId];
      });
      setSelectedIslandId(null);
      pr.hoveredIslandVertex = null;
      showToast('لچکی / شکل انتخاب‌شده حذف شد');
      return;
    }
    if (pr.selectedLoop && toolRef.current === 'geometry' && !pr.selectedIslandId) {
      const lp = pr.selectedLoop;
      const ov = engineRef.current?.net.loopOverrides?.[lp.key];
      const hv = pr.hoveredLoopOvVertex;
      if (ov && hv !== null && ov.customPoints && ov.customPoints.length > 3 && hv >= 0 && hv < ov.customPoints.length) {
        updateNetwork((d) => {
          const target = d.loopOverrides?.[lp.key];
          if (!target?.customPoints || target.customPoints.length <= 3) return;
          target.customPoints.splice(hv, 1);
          if (target.vertexRadii && target.vertexRadii.length > hv) target.vertexRadii.splice(hv, 1);
          if (target.vertexModes && target.vertexModes.length > hv) target.vertexModes.splice(hv, 1);
          if (target.edgeSagittas && target.edgeSagittas.length > hv) target.edgeSagittas.splice(hv, 1);
        });
        pr.hoveredLoopOvVertex = null;
        showToast(`نقطه P${hv + 1} حذف شد`);
        return;
      }
      if (ov) {
        updateNetwork((d) => {
          if (d.loopOverrides) delete d.loopOverrides[lp.key];
        });
        showToast('تغییر شکل داخلی حلقه بازنشانی شد');
        return;
      }
      setSelectedLoop(null);
      pr.hoveredLoopNodeId = null;
      pr.hoveredLoopEdgeId = null;
      showToast('انتخاب حلقه لغو شد (خیابان‌های واقعی حذف نشدند)');
      return;
    }
    if (pr.selectedDualMedianId && engineRef.current?.net.dualMedians?.[pr.selectedDualMedianId]) {
      const dmId = pr.selectedDualMedianId;
      updateNetwork((d) => {
        if (d.dualMedians) delete d.dualMedians[dmId];
      });
      setSelectedDualMedianId(null);
      showToast('جداکننده دو باند حذف شد');
      return;
    }
    if (pr.selectedCorner && engineRef.current?.net.nodes[pr.selectedCorner.nodeId]) {
      const cr = pr.selectedCorner;
      updateNetwork((d) => {
        const nd = d.nodes[cr.nodeId];
        if (!nd?.cornerFillets) return;
        nd.cornerFillets = nd.cornerFillets.filter(
          (f) =>
            !(
              (f.fromEdgeId === cr.fromEdgeId && f.toEdgeId === cr.toEdgeId) ||
              (f.fromEdgeId === cr.toEdgeId && f.toEdgeId === cr.fromEdgeId)
            )
        );
      });
      setSelectedCorner(null);
      showToast('تنظیم قوس گوشه حذف شد (بازگشت به خودکار)');
      return;
    }

    const sel = selectedRef.current;
    if (sel.uturn) {
      updateNetwork((d) => {
        const ed = d.edges[sel.uturn!.edgeId];
        if (ed?.uturns) {
          ed.uturns = ed.uturns.filter((u) => u.id !== sel.uturn!.uturnId);
        }
      });
      setSelectedUTurn(null);
      showToast('دوربرگردان حذف شد');
    } else if (sel.edgeId) {
      updateNetwork((d) => {
        delete d.edges[sel.edgeId!];
        for (const inj of Object.values(d.injectors)) {
          if (inj.edgeId === sel.edgeId) delete d.injectors[inj.id];
        }
        reattachNearbyBuildings(d);
        refreshNetworkConnections(d, true);
      });
      setSelectedEdgeId(null);
      showToast('معبر حذف شد');
    } else if (sel.buildingId) {
      updateNetwork((d) => {
        delete d.buildings[sel.buildingId!];
      });
      setSelectedBuildingId(null);
      showToast('کاربری حذف شد');
    } else if (sel.injectorId) {
      updateNetwork((d) => {
        delete d.injectors[sel.injectorId!];
      });
      setSelectedInjectorId(null);
      showToast('نقطه تزریق ترافیک حذف شد');
    } else if (sel.nodeId) {
      updateNetwork((d) => {
        for (const e of getIncidentEdges(d, sel.nodeId!)) {
          delete d.edges[e.id];
        }
        delete d.nodes[sel.nodeId!];
        reattachNearbyBuildings(d);
        refreshNetworkConnections(d, true);
      });
      setSelectedNodeId(null);
      showToast('تقاطع و معابر متصل حذف شد');
    }
  }, [showToast, updateNetwork]);

  // Helper: place a road segment from startNodeId -> snapTarget, auto-splitting ground crossings!
  const commitRoadSegment = useCallback(
    (startNodeId: string, snap: SnapResult, shiftHeld: boolean) => {
      const eng = engineRef.current!;
      const opts = roadOptsRef.current;
      pushHistory();
      const net = eng.net;
      const startNode = net.nodes[startNodeId];
      if (!startNode) return;

      // Determine or create end node
      let endNodeId = snap.nodeId;
      if (!endNodeId) {
        if (snap.kind === 'edge' && snap.edgeId && snap.edgeT !== undefined) {
          const splitId = uid('n_sp');
          splitEdgeAt(net, snap.edgeId, snap.edgeT, splitId, uid('e_sa'), uid('e_sb'));
          endNodeId = splitId;
        } else {
          const nId = uid('n');
          net.nodes[nId] = {
            id: nId,
            x: snap.x,
            y: snap.y,
            elevation: opts.elevation,
            kind: 'junction',
            control: 'none',
          };
          endNodeId = nId;
        }
      }

      if (endNodeId === startNodeId) return;
      const endNode = net.nodes[endNodeId];
      const segLen = dist(startNode, endNode);
      if (segLen < 4) return;

      // Match exact cross-section (width, lane count, laneWidth, median, speed, class, name) of the road we are extending!
      let refEdge: RoadEdge | undefined;
      if (matchPrevWidthRef.current) {
        const startInc = getIncidentEdges(net, startNodeId, opts.elevation).filter((e) => isEdgeVisible(net, e));
        const endInc = getIncidentEdges(net, endNodeId, opts.elevation).filter((e) => isEdgeVisible(net, e));
        const pickDominant = (list: RoadEdge[]) =>
          list.length > 0
            ? [...list].sort((a, b) => getEdgeTotalWidth(b) - getEdgeTotalWidth(a))[0]
            : undefined;
        refEdge =
          pickDominant(startInc) ??
          pickDominant(getIncidentEdges(net, startNodeId).filter((e) => isEdgeVisible(net, e))) ??
          pickDominant(endInc) ??
          pickDominant(getIncidentEdges(net, endNodeId).filter((e) => isEdgeVisible(net, e)));
      }

      const cp = computeSmoothControlPoint(startNode, endNode, net, shiftHeld);
      const curveLen = quadLength(startNode, cp, endNode);
      const newEdgeId = uid('e');
      const effClass = refEdge ? refEdge.roadClass : opts.roadClass;
      const meta = ROAD_CLASS_META[effClass];
      const effFwd = refEdge ? refEdge.lanesForward : opts.lanesForward;
      const effBwd = refEdge ? refEdge.lanesBackward : opts.lanesBackward;
      const effLaneW = refEdge ? refEdge.laneWidth : (opts.laneWidth ?? meta.laneWidth);
      const effMedianStyle = refEdge ? (refEdge.medianStyle ?? (refEdge.median ? 'concrete' : 'none')) : opts.medianStyle;
      const effMedian = refEdge ? refEdge.median : opts.medianStyle !== 'none';
      const effMedianW = refEdge ? (refEdge.medianWidth ?? 0) : opts.medianWidth;
      const effSpeed = refEdge ? refEdge.speedLimit : opts.speedLimit;
      const effElev = refEdge ? refEdge.elevation : opts.elevation;

      if (refEdge) {
        setRoadOpts({
          roadClass: effClass,
          lanesForward: effFwd,
          lanesBackward: effBwd,
          laneWidth: effLaneW,
          elevation: effElev,
          speedLimit: effSpeed,
          median: effMedian,
          medianStyle: effMedianStyle,
          medianWidth: effMedianW,
        });
      }

      const newEdge: RoadEdge = {
        id: newEdgeId,
        fromNodeId: startNodeId,
        toNodeId: endNodeId,
        cx: cp.x,
        cy: cp.y,
        lanesForward: effFwd,
        lanesBackward: effBwd,
        laneWidth: effLaneW,
        speedLimit: effSpeed,
        elevation: effElev,
        roadClass: effClass,
        name: refEdge?.name || meta.label,
        median: effMedian,
        medianStyle: effMedianStyle,
        medianWidth: effMedianW,
        layerId: refEdge?.layerId || activeDrawLayerIdRef.current || defaultLayerIdForRoadClass(effClass),
        noUTurn:
          refEdge?.noUTurn ??
          (effClass === 'expressway' ||
            effClass === 'bypass' ||
            effClass === 'ramp' ||
            effClass === 'ramp_off' ||
            effClass === 'ramp_on'),
        busOnlyLane: false,
        spawnRateForward: 0,
        spawnRateBackward: 0,
        vehicleMix: { ...DEFAULT_VEHICLE_MIX },
      };
      net.edges[newEdgeId] = newEdge;
      // Tangent-locked G¹ alignment when continuing/reconnecting a cut or missing road segment!
      if (tangentLockRef.current) {
        alignEdgeStartTangent(net, newEdgeId, startNodeId);
      }

      // Auto-split ground intersections when drawing a ground-level road across another ground road!
      if (effElev === 0) {
        const crossings: Array<{ otherEdgeId: string; otherT: number; x: number; y: number }> = [];
        for (const oe of Object.values(net.edges)) {
          if (oe.id === newEdgeId || oe.elevation !== 0) continue;
          if (
            oe.fromNodeId === startNodeId ||
            oe.toNodeId === startNodeId ||
            oe.fromNodeId === endNodeId ||
            oe.toNodeId === endNodeId
          ) {
            continue;
          }
          const oa = net.nodes[oe.fromNodeId];
          const ob = net.nodes[oe.toNodeId];
          if (!oa || !ob) continue;
          const hit = segmentIntersection(startNode, endNode, oa, ob);
          if (hit) {
            crossings.push({ otherEdgeId: oe.id, otherT: hit.v, x: hit.x, y: hit.y });
          }
        }
        if (crossings.length > 0) {
          // Split at the first crossing neatly so both roads form a real signal/yield junction!
          const first = crossings[0];
          const xNodeId = uid('n_x');
          const inserted = splitEdgeAt(net, first.otherEdgeId, first.otherT, xNodeId, uid('e_xa'), uid('e_xb'));
          if (inserted) {
            const newHit = closestPointOnEdge(net.edges[newEdgeId], net.nodes, inserted);
            if (newHit && newHit.t > 0.08 && newHit.t < 0.92) {
              // Reuse xNodeId by replacing the split node
              delete net.edges[newEdgeId];
              const segA: RoadEdge = { ...newEdge, id: uid('e_na'), toNodeId: xNodeId, cx: (startNode.x + inserted.x) / 2, cy: (startNode.y + inserted.y) / 2 };
              const segB: RoadEdge = { ...newEdge, id: uid('e_nb'), fromNodeId: xNodeId, cx: (inserted.x + endNode.x) / 2, cy: (inserted.y + endNode.y) / 2 };
              net.edges[segA.id] = segA;
              net.edges[segB.id] = segB;
              inserted.control = 'signal';
              ensureNodeSignalConfig(net, xNodeId, true);
            }
          }
        }
      }

      // Upgrade 3+/4+ junctions nicely
      for (const nid of [startNodeId, endNodeId]) {
        const node = net.nodes[nid];
        const inc = getIncidentEdges(net, nid, 0);
        if (inc.length >= 3 && node.control === 'none' && node.kind !== 'roundabout') {
          node.control = inc.length >= 4 ? 'signal' : 'yield';
        }
        ensureNodeSignalConfig(net, nid, true);
      }

      const cost = estimateRoadCost(curveLen, opts.lanesForward + opts.lanesBackward, opts.elevation);
      net.budgetSpent += cost;
      reattachNearbyBuildings(net);
      eng.syncSignals();
      eng.replaceNetwork(net, true);
      setNetVersion((v) => v + 1);

      // Continue road chaining seamlessly from endNode!
      roadStartRef.current = { nodeId: endNodeId, isTemp: false };
      showToast(`معبر جدید ساخته شد (${(curveLen / 1000).toFixed(2)} km · $${cost})`);
    },
    [pushHistory, showToast]
  );

  // Canvas Pointer Event Handlers
  const getCanvasPoint = (e: React.PointerEvent | React.WheelEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = rendererRef.current.screenToWorld(sx, sy, cameraRef.current, rect.width, rect.height);
    return { sx, sy, wx: world.x, wy: world.y, w: rect.width, h: rect.height };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { sx, sy, wx, wy } = getCanvasPoint(e);
    if (fireMapPick) {
      if (e.button === 0 && !firePickPointer.current) firePickPointer.current = { id: e.pointerId, x: sx, y: sy };
      else firePickPointer.current = null;
      return;
    }
    if (longPressMenu) setLongPressMenu(null);
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (e.pointerType === 'touch') {
      touchPtsRef.current.set(e.pointerId, { x: sx, y: sy });
      if (touchPtsRef.current.size === 2) {
        const pts = [...touchPtsRef.current.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        pinchStateRef.current = {
          dist,
          cx: (pts[0].x + pts[1].x) * 0.5,
          cy: (pts[0].y + pts[1].y) * 0.5,
          zoom: cameraRef.current.zoom,
          camX: cameraRef.current.x,
          camY: cameraRef.current.y,
        };
        dragStateRef.current = null;
        return;
      }
      if (touchPtsRef.current.size === 1) {
        longPressOriginRef.current = { sx, sy };
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          dragStateRef.current = null;
          const n = engineRef.current?.net;
          if (!n) return;
          const zoom = Math.max(0.25, cameraRef.current.zoom);
          let hitEdgeId: string | undefined;
          let hitEdgeLabel: string | undefined;
          let bestEdgeD = Infinity;
          for (const ed of Object.values(n.edges)) {
            const h = closestPointOnEdge(ed, n.nodes, { x: wx, y: wy });
            if (!h) continue;
            const thresh = Math.min(30, Math.max(getEdgeTotalWidth(ed) * 0.65, 16 / zoom));
            if (h.dist < thresh && h.dist < bestEdgeD) {
              bestEdgeD = h.dist;
              hitEdgeId = ed.id;
              hitEdgeLabel = ed.name || ed.id;
            }
          }
          let hitNodeId: string | undefined;
          let bestNodeD = 22 / zoom;
          for (const nd of Object.values(n.nodes)) {
            const d = Math.hypot(nd.x - wx, nd.y - wy);
            if (d < bestNodeD) {
              bestNodeD = d;
              hitNodeId = nd.id;
            }
          }
          try {
            navigator.vibrate?.(18);
          } catch {
            // ignore unsupported vibration
          }
          setLongPressMenu({ sx, sy, wx, wy, edgeId: hitEdgeId, edgeLabel: hitEdgeLabel, nodeId: hitNodeId });
        }, 520);
      }
    }
    const eng = engineRef.current!;
    const net = eng.net;

    // Cancel road chain on right click while drawing
    if (e.button === 2 && tool === 'road' && roadStartRef.current) {
      roadStartRef.current = null;
      return;
    }

    // Middle-mouse or right-drag = smooth map pan (except right-click lane remove)
    if (e.button === 1 || (e.button === 2 && tool !== 'lane')) {
      dragStateRef.current = {
        kind: 'pan',
        startScreen: { x: sx, y: sy },
        startCam: { x: cameraRef.current.x, y: cameraRef.current.y },
      };
      return;
    }

    // --- Interactive Map Pick Mode 0 (Phase AY): Click-to-Draw freightZones / blackspots / activePaths ---
    if (mapDrawSession) {
      if (e.button === 2) {
        if (mapDrawSession.points.length >= MAP_DRAW_MODE_META[mapDrawSession.mode].minPoints) {
          let msg = '';
          updateNetwork((d) => {
            msg = commitMapDrawSession(d, mapDrawSession).message;
          }, true);
          showToast(msg);
        } else {
          showToast('رسم روی نقشه لغو شد');
        }
        setMapDrawSession(null);
        return;
      }
      if (e.button === 0) {
        const pt = { x: Math.round(wx), y: Math.round(wy) };
        if (mapDrawSession.mode === 'blackspot') {
          let resMsg = '';
          let resOk = false;
          updateNetwork((d) => {
            const res = commitMapDrawSession(d, { ...mapDrawSession, points: [pt] });
            resOk = res.ok;
            resMsg = res.message;
          }, true);
          showToast(resMsg, resOk ? 'ok' : 'warn');
          setMapDrawSession(null);
          return;
        }
        setMapDrawSession((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : prev));
        return;
      }
    }

    // --- Interactive Map Pick Mode 0: Click-to-draw LandUseZone polygonPoints ---
    if (drawingPolygonBuildingId) {
      if (e.button === 2) {
        setDrawingPolygonBuildingId(null);
        showToast("رسم چندضلعی کاربری پایان یافت");
        return;
      }
      if (e.button === 0) {
        let count = 0;
        updateNetwork((d) => {
          const tb = d.buildings[drawingPolygonBuildingId];
          if (!tb) return;
          if (!tb.polygonPoints) tb.polygonPoints = [];
          tb.polygonPoints.push({ x: Math.round(wx), y: Math.round(wy) });
          count = tb.polygonPoints.length;
        });
        showToast(`راس ${count} چندضلعی ثبت شد — راست‌کلیک برای اتمام`);
        return;
      }
    }

    // --- Interactive Map Pick Mode 0a: Click-to-place ServiceFacility (inspection/fuel/CNG/EV/etc.) ---
    if (facilityPickSpec) {
      if (e.button === 2) {
        setFacilityPickSpec(null);
        showToast('جانمایی مرکز خدماتی لغو شد');
        return;
      }
      if (e.button === 0) {
        let bestEdgeId: string | null = null;
        let bestStationM = 0;
        let bestDist = Infinity;
        for (const ed of Object.values(net.edges)) {
          const hit = closestPointOnEdge(ed, net.nodes, { x: wx, y: wy });
          if (hit && hit.dist < bestDist) {
            bestDist = hit.dist;
            bestEdgeId = ed.id;
            bestStationM = hit.s;
          }
        }
        if (!bestEdgeId) {
          showToast('معبری در نزدیکی نقطه کلیک پیدا نشد');
          return;
        }
        const spec = facilityPickSpec;
        updateNetwork((d) => {
          createServiceFacility(d, {
            kind: spec.kind,
            name: spec.name,
            edgeId: bestEdgeId!,
            stationM: Math.round(bestStationM),
          });
        });
        setFacilityPickSpec(null);
        showToast(`«${spec.name || SERVICE_FACILITY_META[spec.kind].label}» روی نقشه جانمایی شد`);
        return;
      }
    }

    // --- Interactive Map Pick Mode 0b (Phase U): Click-on-map Origin / Waypoint / Destination for Driver Navigator ---
    if (navPickRole) {
      if (e.button === 2) {
        setNavPickRole(null);
        showToast('انتخاب نقطه از روی نقشه لغو شد');
        return;
      }
      if (e.button === 0) {
        const hit = pickEntities(wx, wy);
        let label = '';
        let px = Math.round(wx);
        let py = Math.round(wy);
        let nodeId: string | undefined;

        if (hit?.kind === 'node' && net.nodes[hit.id]) {
          const n = net.nodes[hit.id];
          label = n.label || `تقاطع ${n.id}`;
          px = Math.round(n.x);
          py = Math.round(n.y);
          nodeId = n.id;
        } else if (hit?.kind === 'edge' && net.edges[hit.id]) {
          const edge = net.edges[hit.id];
          const nA = net.nodes[edge.fromNodeId];
          const nB = net.nodes[edge.toNodeId];
          const dA = nA ? Math.hypot(nA.x - wx, nA.y - wy) : Infinity;
          const dB = nB ? Math.hypot(nB.x - wx, nB.y - wy) : Infinity;
          const nearest = dA <= dB ? nA : nB;
          label = edge.name || 'نقطه روی معبر';
          nodeId = nearest?.id;
        } else if (hit?.kind === 'building' && net.buildings[hit.id]) {
          const b = net.buildings[hit.id];
          label = b.name || 'مکان منتخب';
          px = Math.round(b.x);
          py = Math.round(b.y);
        } else {
          // Fallback to nearest node within 180m or raw lat/lon label
          let bestN = null;
          let bestD = 180;
          for (const n of Object.values(net.nodes)) {
            const d = Math.hypot(n.x - wx, n.y - wy);
            if (d < bestD) { bestD = d; bestN = n; }
          }
          if (bestN) {
            label = bestN.label || `تقاطع ${bestN.id}`;
            px = Math.round(bestN.x);
            py = Math.round(bestN.y);
            nodeId = bestN.id;
          } else {
            const ll = worldToLatLon(wx, wy);
            label = `نقطه (${ll.lat.toFixed(4)}, ${ll.lon.toFixed(4)})`;
          }
        }

        const roleLabel =
          navPickRole === 'origin'
            ? 'مبدأ'
            : navPickRole === 'waypoint'
            ? 'نقطه میانی'
            : navPickRole === 'approx'
            ? 'موقعیت تقریبی'
            : 'مقصد';
        navPickSeqRef.current += 1;
        setPickedNavPoint({ seq: navPickSeqRef.current, role: navPickRole, label, x: px, y: py, nodeId });
        setNavPickRole(null);
        showToast(`${roleLabel} روی نقشه انتخاب شد: ${label}`);
        return;
      }
    }

    // --- Phase BH: Click-on-map Smart Parking Lot coordinate picking ---
    if (parkingPickMode) {
      if (e.button === 2) {
        setParkingPickMode(false);
        setShowUrbanFriction(true);
        showToast('انتخاب محل پارکینگ لغو شد');
        return;
      }
      if (e.button === 0) {
        setPickedParkingPoint({ x: Math.round(wx), y: Math.round(wy) });
        setParkingPickMode(false);
        setShowUrbanFriction(true);
        showToast(`📍 مختصات پارکینگ روی نقشه ثبت شد (${Math.round(wx)}, ${Math.round(wy)})`);
        return;
      }
    }

    // --- Phase AC-2: Click-on-map Transit Waypoint / Stop / Electric Dock Picking ---
    if (transitPickKind) {
      if (e.button === 2) {
        setTransitPickKind(null);
        showToast('انتخاب نقطه خط حمل‌ونقل لغو شد');
        return;
      }
      if (e.button === 0) {
        let bestN: { id: string; x: number; y: number } | null = null;
        let bestD = 120;
        for (const n of Object.values(net.nodes)) {
          const d = Math.hypot(n.x - wx, n.y - wy);
          if (d < bestD) { bestD = d; bestN = n; }
        }
        const px = bestN && transitPickKind === 'waypoint' ? Math.round(bestN.x) : Math.round(wx);
        const py = bestN && transitPickKind === 'waypoint' ? Math.round(bestN.y) : Math.round(wy);
        transitPickSeqRef.current += 1;
        setPickedTransitPoint({
          seq: transitPickSeqRef.current,
          kind: transitPickKind,
          x: px,
          y: py,
          nodeId: bestN?.id,
        });
        if (transitPickKind !== 'waypoint') {
          setTransitPickKind(null);
        }
        showToast(
          transitPickKind === 'waypoint'
            ? `نقطه عبور/ایستگاه ثبت شد — نقطه بعدی را کلیک کنید یا «ساخت مسیر» را بزنید`
            : transitPickKind === 'stop'
            ? 'ایستگاه جدید روی خط انتخاب‌شده ثبت شد'
            : 'ایستگاه شارژ اشتراکی ثبت شد'
        );
        return;
      }
    }

    // --- Interactive Map Pick Mode 1: Exact Bypass Start / End Connection Anchor ---
    if (pickingBypassPoint && designSession && e.button === 0) {
      // Phase N: Allow dragging any polygonPoints vertex of the currently selected building!
      if (selectedBuildingId && net.buildings[selectedBuildingId]?.polygonPoints?.length) {
        const bPts = net.buildings[selectedBuildingId].polygonPoints!;
        const vRad = Math.max(10, 12 / Math.max(0.25, cameraRef.current.zoom));
        for (let i = 0; i < bPts.length; i++) {
          if (Math.hypot(bPts[i].x - wx, bPts[i].y - wy) <= vRad) {
            dragStateRef.current = { kind: 'poly_vertex', buildingId: selectedBuildingId, index: i, pushedHistory: false };
            return;
          }
        }
      }

      const hit = pickEntities(wx, wy);
      if (hit?.kind === 'node') {
        const nid = hit.id;
        setDesignSession((prev) => {
          if (!prev) return null;
          const b = { ...prev.bypassSpec };
          if (pickingBypassPoint === 'start') {
            b.startNodeId = nid;
            b.startTargetEdgeId = undefined;
            b.startTargetT = undefined;
          } else {
            b.endNodeId = nid;
            b.endTargetEdgeId = undefined;
            b.endTargetT = undefined;
          }
          return { ...prev, bypassSpec: b };
        });
        showToast(pickingBypassPoint === 'start' ? 'نقطه شروع کنارگذر روی تقاطع ثبت شد' : 'نقطه پایان کنارگذر روی تقاطع ثبت شد');
        setPickingBypassPoint(null);
        return;
      }
      if (hit?.kind === 'edge') {
        const eid = hit.id;
        const tHit = hit.t;
        const eName = net.edges[eid]?.name || 'معبر انتخابی';
        setDesignSession((prev) => {
          if (!prev) return null;
          const b = { ...prev.bypassSpec };
          if (pickingBypassPoint === 'start') {
            b.startNodeId = undefined;
            b.startTargetEdgeId = eid;
            b.startTargetT = tHit;
          } else {
            b.endNodeId = undefined;
            b.endTargetEdgeId = eid;
            b.endTargetT = tHit;
          }
          return { ...prev, bypassSpec: b };
        });
        showToast(
          pickingBypassPoint === 'start'
            ? `نقطه شروع دقیقاً روی «${eName}» تنظیم شد`
            : `نقطه پایان دقیقاً روی «${eName}» تنظیم شد`
        );
        setPickingBypassPoint(null);
        return;
      }
      showToast('روی یک گره تقاطع یا یک معبر کلیک کنید', 'warn');
      return;
    }

    // --- Interactive Map Pick Mode 1b: Exact Service Road Start / End / Access Anchor Points ---
    if (pickingServicePoint && designSession && e.button === 0) {
      const hit = pickEntities(wx, wy);
      if (pickingServicePoint.target === 'start' || pickingServicePoint.target === 'end') {
        const isStart = pickingServicePoint.target === 'start';
        if (hit?.kind === 'node') {
          const nid = hit.id;
          setDesignSession((prev) => {
            if (!prev) return null;
            const s = { ...prev.serviceSpec };
            if (isStart) {
              s.startNodeId = nid;
              s.startTargetEdgeId = undefined;
              s.startTargetT = undefined;
            } else {
              s.endNodeId = nid;
              s.endTargetEdgeId = undefined;
              s.endTargetT = undefined;
            }
            return { ...prev, serviceSpec: s };
          });
          showToast(isStart ? 'نقطه شروع کندرو روی تقاطع ثبت شد' : 'نقطه پایان کندرو روی تقاطع ثبت شد');
          setPickingServicePoint(null);
          return;
        }
        if (hit?.kind === 'edge') {
          const eid = hit.id;
          const tHit = hit.t;
          setDesignSession((prev) => {
            if (!prev) return null;
            const s = { ...prev.serviceSpec };
            if (isStart) {
              s.startNodeId = undefined;
              s.startTargetEdgeId = eid;
              s.startTargetT = tHit;
            } else {
              s.endNodeId = undefined;
              s.endTargetEdgeId = eid;
              s.endTargetT = tHit;
            }
            return { ...prev, serviceSpec: s };
          });
          showToast(isStart ? 'نقطه شروع دقیق کندرو ثبت شد' : 'نقطه پایان دقیق کندرو ثبت شد');
          setPickingServicePoint(null);
          return;
        }
        showToast('روی یک گره یا نقطه دلخواه روی معبر کلیک کنید', 'warn');
        return;
      }

      // 2-point map placement for new entry / exit / two-way access OR straight separator cut!
      const spine = activeServicePlan?.spine;
      if (
        spine &&
        (pickingServicePoint.target === 'new_access_2pt' || pickingServicePoint.target === 'new_sep_cut_2pt')
      ) {
        const prj = projectWorldPointOntoSpine(spine, { x: wx, y: wy });
        const latDot = (wx - prj.sample.x) * prj.sample.nx + (wy - prj.sample.y) * prj.sample.ny;
        const detectedSide: 1 | -1 =
          designSession.serviceSpec.side === 'both'
            ? latDot >= 0
              ? 1
              : -1
            : designSession.serviceSpec.side === -1
            ? -1
            : 1;

        if (pickingServicePoint.firstS === undefined) {
          setPickingServicePoint({
            ...pickingServicePoint,
            firstS: prj.s,
            side: detectedSide,
          });
          showToast(
            pickingServicePoint.target === 'new_sep_cut_2pt'
              ? `نقطه ۱ برش جداکننده ثبت شد (متر ${Math.round(prj.s)}) — روی نقطه ۲ کلیک کنید`
              : `نقطه ۱ دسترسی ثبت شد (متر ${Math.round(prj.s)}) — روی نقطه ۲ کلیک کنید`
          );
          return;
        }

        const s1 = pickingServicePoint.firstS;
        const s2 = prj.s;
        const sMin = Math.min(s1, s2);
        const sMax = Math.max(s1, s2);
        const span = Math.max(2.0, sMax - sMin);
        const pickedSide: 1 | -1 = pickingServicePoint.side ?? detectedSide;
        const isSepCut = pickingServicePoint.target === 'new_sep_cut_2pt';
        const accKind = isSepCut ? 'both' : pickingServicePoint.accKind ?? 'exit';
        const flowsForward = pickedSide === 1 || !spine.hasBackwardLanes;
        const newId = uid(isSepCut ? 'cut' : 'acc');

        setDesignSession((prev) => {
          if (!prev) return null;
          // Seed existing auto/built accesses if not yet explicit so we append without losing existing ramps!
          let baseList = Array.isArray(prev.serviceSpec.accesses) ? [...prev.serviceSpec.accesses] : null;
          if (!baseList) {
            baseList = [];
            const curPlan = computeServiceRoadPlan(engineRef.current!.net, prev.seedEdgeId, prev.serviceSpec);
            if (curPlan.valid) {
              for (const sp of curPlan.sides) {
                for (const ap of sp.accessPlans) {
                  baseList.push({ ...ap.spec, id: uid('acc') });
                }
              }
            }
          }
          if (isSepCut) {
            const midS = Number(((sMin + sMax) * 0.5).toFixed(1));
            baseList.push({
              id: newId,
              kind: 'both',
              side: pickedSide,
              openingMode: 'barrier_cut',
              mainStation: midS,
              serviceStation: midS,
              width: Number(span.toFixed(1)),
              lengthM: Number(span.toFixed(1)),
              lanes: 1,
              speedLimit: Math.min(35, prev.serviceSpec.serviceSpeedLimit),
              enabled: true,
              label: `برش جداکننده ${baseList.length + 1}`,
            });
          } else {
            const mS = accKind === 'entry' ? (flowsForward ? sMax : sMin) : flowsForward ? sMin : sMax;
            const svS = accKind === 'entry' ? (flowsForward ? sMin : sMax) : flowsForward ? sMax : sMin;
            const lbl = accKind === 'exit' ? 'خروجی' : accKind === 'entry' ? 'ورودی' : 'دوطرفه';
            const chosenMode = pickingServicePoint.openingMode ?? 'smooth_curve';
            const isModeCut = chosenMode === 'barrier_cut';
            const midS = Number(((sMin + sMax) * 0.5).toFixed(1));
            const chosenWidth = Math.max(
              1,
              pickingServicePoint.width ?? (accKind === 'both' ? 7.0 : 4.5)
            );
            baseList.push({
              id: newId,
              kind: accKind,
              side: pickedSide,
              openingMode: chosenMode,
              mainStation: isModeCut ? midS : Number(mS.toFixed(1)),
              serviceStation: isModeCut ? midS : Number(svS.toFixed(1)),
              width: isModeCut ? Number(Math.max(4, span).toFixed(1)) : chosenWidth,
              lengthM: isModeCut ? Number(Math.max(4, span).toFixed(1)) : Number(Math.max(4, span).toFixed(1)),
              lanes: 1,
              speedLimit: accKind === 'entry' ? 45 : 40,
              enabled: true,
              label: `${lbl} ${baseList.length + 1}`,
            });
          }
          return { ...prev, serviceSpec: { ...prev.serviceSpec, accesses: baseList } };
        });

        setPickingServicePoint(null);
        servicePickPreviewRef.current = null;
        showToast(
          isSepCut
            ? `برش مستقیم جداکننده به عرض ${span.toFixed(1)}m اضافه شد — برای اعمال نهایی «ساخت/ذخیره» را بزنید`
            : `دسترسی جدید (L=${span.toFixed(1)}m) اضافه شد — برای اعمال نهایی «ساخت/ذخیره» را بزنید`
        );
        return;
      }

      // Click anywhere along the corridor to move an access opening's exact main or service anchor!
      if (spine && pickingServicePoint.accessId) {
        const prj = projectWorldPointOntoSpine(spine, { x: wx, y: wy });
        const accId = pickingServicePoint.accessId;
        const isMain = pickingServicePoint.target === 'access_main';
        const sClamped = isMain
          ? Math.max(0, Math.min(spine.totalLength, prj.s))
          : Math.max(
              activeServicePlan?.sOffStart ?? 0,
              Math.min(activeServicePlan?.sOnEnd ?? spine.totalLength, prj.s)
            );
        setDesignSession((prev) => {
          if (!prev || !prev.serviceSpec.accesses) return prev;
          const nextAcc = prev.serviceSpec.accesses.map((a) =>
            a.id === accId
              ? {
                  ...a,
                  mainStation: isMain ? Number(sClamped.toFixed(1)) : a.mainStation,
                  serviceStation: isMain ? a.serviceStation : Number(sClamped.toFixed(1)),
                  lengthM: undefined,
                  angleDeg: undefined,
                }
              : a
          );
          return { ...prev, serviceSpec: { ...prev.serviceSpec, accesses: nextAcc } };
        });
        showToast(
          isMain
            ? `نقطه اتصال روی معبر اصلی به متر ${Math.round(sClamped)} منتقل شد`
            : `نقطه اتصال روی کندرو به متر ${Math.round(sClamped)} منتقل شد`
        );
        setPickingServicePoint(null);
        return;
      }
      setPickingServicePoint(null);
      return;
    }

    // --- Direct Canvas Drag of Service Road Entries / Exits / Two-Way / Separator Cuts ---
    if (
      designSession?.kind === 'service_road' &&
      activeServicePlan?.valid &&
      activeServicePlan.spine &&
      !pickingServicePoint &&
      e.button === 0
    ) {
      const hitTol = Math.max(8, 12 / Math.max(0.35, cameraRef.current.zoom));
      let hitAccess: {
        id: string;
        part: 'move' | 'main' | 'svc';
        side: 1 | -1;
        origMainS: number;
        origSvcS: number;
        isCut: boolean;
        width: number;
      } | null = null;
      for (const sp of activeServicePlan.sides) {
        for (const ap of sp.accessPlans) {
          const isCut = ap.spec.openingMode === 'barrier_cut';
          const isExitLike = ap.spec.kind === 'exit' || ap.spec.kind === 'both' || ap.spec.kind === 'blocked';
          const mainPt = isExitLike ? ap.p0 : ap.p2;
          const svcPt = isExitLike ? ap.p2 : ap.p0;
          const midPt =
            ap.curveSamples && ap.curveSamples.length >= 3
              ? ap.curveSamples[Math.floor(ap.curveSamples.length * 0.5)]
              : { x: (ap.p0.x + ap.p2.x) * 0.5, y: (ap.p0.y + ap.p2.y) * 0.5 };
          if (Math.hypot(wx - midPt.x, wy - midPt.y) <= hitTol) {
            hitAccess = { id: ap.spec.id, part: 'move', side: sp.side, origMainS: ap.spec.mainStation, origSvcS: ap.spec.serviceStation, isCut, width: ap.spec.width };
            break;
          }
          if (Math.hypot(wx - mainPt.x, wy - mainPt.y) <= hitTol * 0.95) {
            hitAccess = { id: ap.spec.id, part: isCut ? 'move' : 'main', side: sp.side, origMainS: ap.spec.mainStation, origSvcS: ap.spec.serviceStation, isCut, width: ap.spec.width };
            break;
          }
          if (Math.hypot(wx - svcPt.x, wy - svcPt.y) <= hitTol * 0.95) {
            hitAccess = { id: ap.spec.id, part: isCut ? 'move' : 'svc', side: sp.side, origMainS: ap.spec.mainStation, origSvcS: ap.spec.serviceStation, isCut, width: ap.spec.width };
            break;
          }
          if (
            ap.curveSamples &&
            ap.curveSamples.some((pt) => Math.hypot(wx - pt.x, wy - pt.y) <= Math.max(ap.spec.width * 0.65, hitTol * 0.7))
          ) {
            hitAccess = { id: ap.spec.id, part: 'move', side: sp.side, origMainS: ap.spec.mainStation, origSvcS: ap.spec.serviceStation, isCut, width: ap.spec.width };
            break;
          }
        }
        if (hitAccess) break;
      }

      if (hitAccess) {
        const prj = projectWorldPointOntoSpine(activeServicePlan.spine, { x: wx, y: wy });
        // Seed explicit accesses preserving EXACT `ap.spec.id` so auto-generated ramps drag seamlessly!
        if (!Array.isArray(designSession.serviceSpec.accesses)) {
          const seeded: ServiceRoadSpec['accesses'] = [];
          for (const sp of activeServicePlan.sides) {
            for (const ap of sp.accessPlans) {
              seeded.push({ ...ap.spec });
            }
          }
          setDesignSession((prev) =>
            prev ? { ...prev, serviceSpec: { ...prev.serviceSpec, accesses: seeded } } : null
          );
        }
        dragStateRef.current = {
          kind: 'svc_access_drag',
          accessId: hitAccess.id,
          part: hitAccess.part,
          side: hitAccess.side,
          startS: prj.s,
          origMainS: hitAccess.origMainS,
          origSvcS: hitAccess.origSvcS,
          isCut: hitAccess.isCut,
          width: hitAccess.width,
        };
        return;
      }
    }

    // --- Interactive Map Pick Mode 3: Pick Two Exact Points on Road for Median Cut / Override ---
    if (medianPick && e.button === 0) {
      const targetEdge = net.edges[medianPick.edgeId];
      const curve = targetEdge ? getEdgeCurve(targetEdge, net.nodes) : null;
      const proj = targetEdge ? closestPointOnEdge(targetEdge, net.nodes, { x: wx, y: wy }) : null;
      if (targetEdge && curve && proj && proj.dist < Math.max(45, getEdgeTotalWidth(targetEdge) * 2.5)) {
        const sVal = Math.max(0, Math.min(curve.length, tToS(curve, proj.t)));
        const pKind = medianPick.kind ?? 'median_cut';
        if (medianPick.startM === undefined) {
          setMedianPick({ edgeId: medianPick.edgeId, startM: sVal, kind: pKind });
          showToast(`نقطه ۱ ثبت شد (متر ${sVal.toFixed(1)}) — اکنون روی نقطه ۲ روی همین معبر کلیک کنید`);
          return;
        }
        const startM = Number(Math.min(medianPick.startM, sVal).toFixed(1));
        const endM = Number(Math.max(medianPick.startM, sVal).toFixed(1));
        if (endM - startM < 2.0) {
          showToast('فاصله دو نقطه باید حداقل ۲ متر باشد', 'warn');
          return;
        }
        if (pKind === 'width_override') {
          const wId = uid('wo');
          updateNetwork((d) => {
            const ed = d.edges[medianPick.edgeId];
            if (!ed) return;
            ed.widthOverrides = [
              ...(ed.widthOverrides ?? []),
              {
                id: wId,
                startM,
                endM,
                leftDeltaM: 0,
                rightDeltaM: 3.0,
                taperInM: Math.min(6, (endM - startM) * 0.25),
                taperOutM: Math.min(6, (endM - startM) * 0.25),
              },
            ];
          });
          setSelectedEdgeId(medianPick.edgeId);
          setTool('geometry');
          setPrecisionTab('corner_curve');
          setMedianPick(null);
          showToast(`تغییر عرض ۲ نقطه‌ای (${(endM - startM).toFixed(1)} متر) ثبت شد — عرض چپ و راست و گذار را دقیق تنظیم کنید`);
          return;
        }
        if (pKind === 'bus_bay' || pKind === 'parking_bay') {
          const modId = `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
          const span = endM - startM;
          const taper = Math.max(3, Math.min(8, span * 0.24));
          // Pick curb side automatically based on which side of the road the second click fell on
          const ptMid = sampleLanePoint(targetEdge, net.nodes, 'fwd', 0, (startM + endM) * 0.5);
          const sideVal: 1 | -1 = ptMid
            ? ((wx - ptMid.x) * -Math.sin(ptMid.heading) + (wy - ptMid.y) * Math.cos(ptMid.heading) >= 0 ? 1 : -1)
            : 1;
          updateNetwork((d) => {
            const ed = d.edges[medianPick.edgeId];
            if (!ed) return;
            ed.modifiers = [
              ...(ed.modifiers ?? []),
              {
                id: modId,
                kind: pKind,
                side: sideVal,
                startM: Math.round(startM),
                endM: Math.round(endM),
                extraWidth: pKind === 'bus_bay' ? 3.2 : 2.6,
                taperInM: Number(taper.toFixed(1)),
                taperOutM: Number(taper.toFixed(1)),
                blocked: false,
              },
            ];
          });
          setSelectedEdgeId(medianPick.edgeId);
          setMedianPick(null);
          showToast(`${pKind === 'bus_bay' ? 'خلیج توقف اتوبوس' : 'خلیج عقب‌نشینی پارک'} (${span.toFixed(1)} متر) ثبت شد`);
          return;
        }
        if (pKind === 'road_cut') {
          updateNetwork((d) => {
            cutRoadEdgeBetweenStations(d, medianPick.edgeId, startM, endM, uid);
            refreshNetworkConnections(d, true);
          });
          setSelectedEdgeId(null);
          setMedianPick(null);
          showToast(`بازه ${(endM - startM).toFixed(1)} متری معبر برش و حذف شد — با ابزار خیابان (R) و قفل مماس می‌توانید دوباره وصل کنید`);
          return;
        }
        const segId = `mseg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        updateNetwork((d) => {
          const ed = d.edges[medianPick.edgeId];
          if (!ed) return;
          ed.medianSegments = [
            ...(ed.medianSegments ?? []),
            {
              id: segId,
              startM: Math.round(startM),
              endM: Math.round(endM),
              style: 'none',
              allowUTurn: true,
              uturnDirection: 'both',
            },
          ];
        });
        setMedianPick(null);
        showToast(`برش رفوژ (${Math.round(endM - startM)} متر) ثبت شد و دوربرگردان فعال است — از پنل سمت راست قابل تغییر است`);
        return;
      }
      setMedianPick(null);
      showToast('انتخاب دو نقطه لغو شد', 'warn');
      return;
    }

    // --- Precision Geometry / CAD Editor interactive click & drag controller ---
    if (tool === 'geometry' && e.button === 0) {
      const z = cameraRef.current.zoom;
      const inv = 1 / Math.max(0.05, z);
      const pickTol = 11 * inv;

      // 0b) Active exact CAD Multi-Point Road Alignment (PI / L / θ° / R) click placement!
      if (roadAlignSpec && precisionTab === 'draw') {
        const hit = pickEntities(wx, wy);
        let px = wx;
        let py = wy;
        let snapNodeId: string | undefined;
        let snapEdgeId: string | undefined;
        if (hit?.kind === 'node' && net.nodes[hit.id]) {
          px = net.nodes[hit.id].x;
          py = net.nodes[hit.id].y;
          snapNodeId = hit.id;
          const inc = getIncidentEdges(net, hit.id).filter((x) => isEdgeVisible(net, x));
          snapEdgeId = inc[0]?.id;
        } else if (hit?.kind === 'edge' && net.edges[hit.id]) {
          const pr = closestPointOnEdge(net.edges[hit.id], net.nodes, { x: wx, y: wy });
          if (pr) {
            px = pr.x;
            py = pr.y;
            snapEdgeId = hit.id;
          }
        }
        if (roadAlignSpec.points.length === 0) {
          const host = snapEdgeId ? net.edges[snapEdgeId] : undefined;
          setRoadAlignSpec({
            ...roadAlignSpec,
            points: [{ x: Number(px.toFixed(2)), y: Number(py.toFixed(2)), radiusM: 0 }],
            startNodeId: snapNodeId,
            startEdgeId: snapEdgeId,
            lanesForward: host ? host.lanesForward : roadAlignSpec.lanesForward,
            lanesBackward: host ? host.lanesBackward : roadAlignSpec.lanesBackward,
            laneWidth: host ? host.laneWidth : roadAlignSpec.laneWidth,
            medianWidth: host ? (host.medianWidth ?? 0) : roadAlignSpec.medianWidth,
            medianStyle: host ? (host.medianStyle ?? (host.median ? 'concrete' : 'none')) : roadAlignSpec.medianStyle,
            roadClass: host ? host.roadClass : roadAlignSpec.roadClass,
            speedLimit: host ? host.speedLimit : roadAlignSpec.speedLimit,
            elevation: host ? host.elevation : roadAlignSpec.elevation,
            name: host?.name || roadAlignSpec.name,
          });
          showToast(
            host
              ? `P1 به «${host.name || host.id}» قفل شد — عرض و مماس شروع کپی شد؛ اکنون P2 را بزنید یا از جدول با L/θ وارد کنید`
              : 'P1 ثبت شد — نقطه بعدی را روی نقشه بزنید یا با L و θ° در جدول وارد کنید'
          );
          return;
        }
        const prevPts = roadAlignSpec.points;
        const snapped = snapNodeId
          ? { x: Number(px.toFixed(2)), y: Number(py.toFixed(2)) }
          : snapDrawPoint(prevPts[prevPts.length - 1], { x: px, y: py }, e.shiftKey);
        setRoadAlignSpec({
          ...roadAlignSpec,
          points: [
            ...prevPts,
            { x: Number(snapped.x.toFixed(2)), y: Number(snapped.y.toFixed(2)), radiusM: prevPts.length >= 1 ? 25 : 0 },
          ],
          endNodeId: snapNodeId,
          endEdgeId: snapNodeId ? snapEdgeId : roadAlignSpec.endEdgeId,
        });
        showToast(
          snapNodeId
            ? `نقطه P${prevPts.length + 1} به معبر مقصد قفل شد — زاویه، شعاع R و تراز جدول را از پنل تنظیم کرده و «ثبت دقیق مسیر» را بزنید`
            : `نقطه P${prevPts.length + 1} ثبت شد — می‌توانید طول L، زاویه θ° و شعاع قوس R را دقیق ویرایش کنید`
        );
        return;
      }

      // 1) Active free polygon drawing (click vertices, Shift snaps 15°, click green start vertex to close!)
      if (geoDrawKind) {
        const pts = precisionRef.current.geoDrawPoints;
        if (pts.length >= 3 && Math.hypot(wx - pts[0].x, wy - pts[0].y) < pickTol * 1.4) {
          finishGeoDraw();
          return;
        }
        const snapped = snapDrawPoint(pts[pts.length - 1], { x: wx, y: wy }, e.shiftKey);
        setGeoDrawPoints([...pts, snapped]);
        return;
      }

      // 2) Selected ChannelIsland: vertex drag dots -> edge curve ◇ handles -> drag whole island body!
      if (selectedIslandId && net.islands?.[selectedIslandId] && precisionTab === 'island') {
        const isl = net.islands[selectedIslandId];
        for (let i = 0; i < isl.points.length; i++) {
          if (Math.hypot(wx - isl.points[i].x, wy - isl.points[i].y) < pickTol) {
            dragStateRef.current = { kind: 'island_vertex', islandId: selectedIslandId, index: i, pushedHistory: false };
            return;
          }
        }
        const { points: txPts } = computeIslandPolygon(isl);
        for (let i = 0; i < txPts.length; i++) {
          const info = getPolyEdgeCurveInfo(txPts, i, isl.edgeSagittas?.[i] ?? 0);
          if (Math.hypot(wx - info.apex.x, wy - info.apex.y) < pickTol * 1.1) {
            dragStateRef.current = { kind: 'island_edge_curve', islandId: selectedIslandId, edgeIdx: i, pushedHistory: false };
            return;
          }
        }
        if (pointInPoly({ x: wx, y: wy }, txPts)) {
          dragStateRef.current = { kind: 'island_move', islandId: selectedIslandId, lastWorld: { x: wx, y: wy }, pushedHistory: false };
          return;
        }
      }

      // 2b) Active REAL road loop (oval roundabout / gore triangle)
      if (selectedLoop && precisionTab === 'island') {
        const curOv = net.loopOverrides?.[selectedLoop.key];
        const contour = curOv
          ? computeLoopOverridePolygon(curOv)
          : computeLoopInnerContour(net, selectedLoop.edgeIds, selectedLoop.nodeIds, 0.9);
        const cStats = contour.length >= 3 ? computePolyStats(contour) : null;

        if (loopMode === 'fixed_roads') {
          // Check direct P# vertex dots & ◇ curve-apex handles FIRST (when customPoints exist)
          if (curOv?.customPoints?.length) {
            const eff = computeLoopOverrideEffective(curOv);
            for (let i = 0; i < eff.points.length; i++) {
              if (Math.hypot(wx - eff.points[i].x, wy - eff.points[i].y) < pickTol) {
                dragStateRef.current = { kind: 'loop_ov_vertex', key: selectedLoop.key, index: i, pushedHistory: false };
                return;
              }
            }
            for (let i = 0; i < eff.points.length; i++) {
              const info = getPolyEdgeCurveInfo(eff.points, i, eff.edgeSagittas[i] ?? 0);
              if (Math.hypot(wx - info.apex.x, wy - info.apex.y) < pickTol * 1.1) {
                dragStateRef.current = { kind: 'loop_ov_curve', key: selectedLoop.key, edgeIdx: i, pushedHistory: false };
                return;
              }
            }
          }
          const boxOv = curOv ?? {
            key: selectedLoop.key,
            edgeIds: selectedLoop.edgeIds,
            nodeIds: selectedLoop.nodeIds,
            baseContour: contour,
            scaleX: 1,
            scaleY: 1,
            offsetM: 0,
            rotDeg: 0,
            dx: 0,
            dy: 0,
            style: 'cream' as const,
            elevation: 0 as const,
          };
          const box = computeLoopOverrideBox(boxOv, inv);
          if (box) {
            if (Math.hypot(wx - box.rotPt.x, wy - box.rotPt.y) < pickTol * 1.15) {
              dragStateRef.current = {
                kind: 'loop_ov_rot',
                key: selectedLoop.key,
                edgeIds: selectedLoop.edgeIds,
                nodeIds: selectedLoop.nodeIds,
                center: box.center,
                pushedHistory: false,
              };
              return;
            }
            for (const cn of box.corners) {
              if (Math.hypot(wx - cn.pt.x, wy - cn.pt.y) < pickTol * 1.15) {
                dragStateRef.current = {
                  kind: 'loop_ov_resize',
                  key: selectedLoop.key,
                  edgeIds: selectedLoop.edgeIds,
                  nodeIds: selectedLoop.nodeIds,
                  handle: cn.id,
                  center: box.center,
                  ux: box.ux,
                  uy: box.uy,
                  vx: box.vx,
                  vy: box.vy,
                  baseHalfW: box.baseHalfW,
                  baseHalfH: box.baseHalfH,
                  pushedHistory: false,
                };
                return;
              }
            }
            for (const m of box.mids) {
              if (Math.hypot(wx - m.pt.x, wy - m.pt.y) < pickTol * 1.15) {
                dragStateRef.current = {
                  kind: 'loop_ov_resize',
                  key: selectedLoop.key,
                  edgeIds: selectedLoop.edgeIds,
                  nodeIds: selectedLoop.nodeIds,
                  handle: m.id,
                  center: box.center,
                  ux: box.ux,
                  uy: box.uy,
                  vx: box.vx,
                  vy: box.vy,
                  baseHalfW: box.baseHalfW,
                  baseHalfH: box.baseHalfH,
                  pushedHistory: false,
                };
                return;
              }
            }
          }
        } else {
          for (let i = 0; i < selectedLoop.nodeIds.length; i++) {
            const nid = selectedLoop.nodeIds[i];
            const nd = net.nodes[nid];
            if (nd && Math.hypot(wx - nd.x, wy - nd.y) < pickTol * 1.15) {
              dragStateRef.current = { kind: 'loop_node', nodeId: nid, pushedHistory: false };
              return;
            }
          }
          for (let i = 0; i < selectedLoop.edgeIds.length; i++) {
            const eid = selectedLoop.edgeIds[i];
            const ed = net.edges[eid];
            const c = ed ? getEdgeCurve(ed, net.nodes) : null;
            if (!c) continue;
            const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
            if (Math.hypot(wx - mid.x, wy - mid.y) < pickTol * 1.15) {
              dragStateRef.current = { kind: 'loop_edge_curve', edgeId: eid, pushedHistory: false };
              return;
            }
          }
        }
        if (
          (cStats && Math.hypot(wx - cStats.centroid.x, wy - cStats.centroid.y) < pickTol * 1.35) ||
          (contour.length >= 3 && pointInPoly({ x: wx, y: wy }, contour))
        ) {
          if (loopMode === 'fixed_roads') {
            // Moves ONLY the inner island override — 0.000px impact on surrounding streets!
            dragStateRef.current = {
              kind: 'loop_ov_move',
              key: selectedLoop.key,
              edgeIds: selectedLoop.edgeIds,
              nodeIds: selectedLoop.nodeIds,
              lastWorld: { x: wx, y: wy },
              pushedHistory: false,
            };
            return;
          }
          dragStateRef.current = {
            kind: 'loop_move',
            edgeIds: selectedLoop.edgeIds,
            nodeIds: selectedLoop.nodeIds,
            snap: snapshotRoadLoop(net, selectedLoop.nodeIds, selectedLoop.edgeIds),
            startWorld: { x: wx, y: wy },
            pushedHistory: false,
          };
          return;
        }
      }

      // 3) Vertex drag handles on selected custom_poly DualMedianStrip
      if (selectedDualMedianId && net.dualMedians?.[selectedDualMedianId]?.shapeMode === 'custom_poly' && precisionTab === 'dual_median') {
        const strip = net.dualMedians[selectedDualMedianId];
        const pts = strip.customPoints ?? [];
        for (let i = 0; i < pts.length; i++) {
          if (Math.hypot(wx - pts[i].x, wy - pts[i].y) < pickTol) {
            dragStateRef.current = { kind: 'dual_vertex', stripId: selectedDualMedianId, index: i, pushedHistory: false };
            return;
          }
        }
      }

      // 4) Orange corner-fillet handle on currently selected or hovered node
      const focusNodeId = selectedCorner?.nodeId ?? selectedNodeId ?? hoverRef.current.nodeId;
      if (focusNodeId && net.nodes[focusNodeId]) {
        const nd = net.nodes[focusNodeId];
        const inc = getIncidentEdges(net, nd.id, 0).filter((ed) => isEdgeVisible(net, ed));
        if (inc.length >= 2) {
          const arms = inc
            .map((ed) => {
              const c = getEdgeCurve(ed, net.nodes);
              if (!c) return null;
              const isFrom = ed.fromNodeId === nd.id;
              const tan = isFrom ? quadTangent(c.p0, c.p1, c.p2, 0.05) : { x: -quadTangent(c.p0, c.p1, c.p2, 0.95).x, y: -quadTangent(c.p0, c.p1, c.p2, 0.95).y };
              return { ed, ang: Math.atan2(tan.y, tan.x), hw: getEdgeTotalWidth(ed) * 0.5 };
            })
            .filter((x): x is { ed: RoadEdge; ang: number; hw: number } => Boolean(x))
            .sort((a, b) => a.ang - b.ang);
          for (let i = 0; i < arms.length; i++) {
            const a = arms[i];
            const b = arms[(i + 1) % arms.length];
            let gap = b.ang - a.ang;
            if (gap <= 0) gap += Math.PI * 2;
            const midAng = a.ang + gap * 0.5;
            const distR = Math.max(a.hw, b.hw) + 18 * inv;
            const hx = nd.x + Math.cos(midAng) * distR;
            const hy = nd.y + Math.sin(midAng) * distR;
            if (Math.hypot(wx - hx, wy - hy) < pickTol * 1.2) {
              setSelectedCorner({ nodeId: nd.id, fromEdgeId: a.ed.id, toEdgeId: b.ed.id });
              setSelectedNodeId(nd.id);
              setSelectedIslandId(null);
              setPrecisionTab('corner_curve');
              showToast('گوشه تقاطع انتخاب شد — شعاع قوس R را از پنل راست تنظیم کنید');
              return;
            }
          }
        }
      }

      // 5) Tab-aware selection: on 'island' tab, select REAL road loops (NO fake sticker created!) or user-created ChannelIslands.
      if (precisionTab === 'island') {
        if (net.islands) {
          for (const isl of Object.values(net.islands)) {
            const { points } = computeIslandPolygon(isl);
            if (pointInPoly({ x: wx, y: wy }, points)) {
              setSelectedIslandId(isl.id);
              setSelectedLoop(null);
              setSelectedDualMedianId(null);
              return;
            }
          }
        }
        for (const cand of precisionRef.current.detectedIslands) {
          const candOv = net.loopOverrides?.[cand.key];
          const hitPts = candOv ? computeLoopOverridePolygon(candOv) : cand.points;
          if (hitPts.length >= 3 && pointInPoly({ x: wx, y: wy }, hitPts)) {
            setSelectedLoop({
              key: cand.key,
              edgeIds: [...cand.boundaryEdgeIds],
              nodeIds: [...cand.boundaryNodeIds],
            });
            setSelectedIslandId(null);
            setSelectedDualMedianId(null);
            showToast('حلقه انتخاب شد — در حالت «قفل کامل معابر» خیابان‌های اطراف ۱۰۰٪ ثابت می‌مانند');
            return;
          }
        }
      }

      if (precisionTab === 'dual_median' && net.dualMedians) {
        for (const strip of Object.values(net.dualMedians)) {
          const geo = computeDualMedianGeometry(net, strip);
          if (geo.fullPoly.length >= 3 && pointInPoly({ x: wx, y: wy }, geo.fullPoly)) {
            setSelectedDualMedianId(strip.id);
            setSelectedIslandId(null);
            return;
          }
        }
      }

      // 6) Road curve handle / node / edge click (node & curve dragging work directly in CAD mode!)
      if (selectedEdgeId && net.edges[selectedEdgeId] && precisionTab === 'corner_curve') {
        const se = net.edges[selectedEdgeId];
        if (Math.hypot(se.cx - wx, se.cy - wy) < pickTol * 1.4) {
          dragStateRef.current = { kind: 'curve', edgeId: selectedEdgeId, pushedHistory: false };
          return;
        }
      }
      const hit = pickEntities(wx, wy);
      if (hit?.kind === 'node') {
        setSelectedNodeId(hit.id);
        setSelectedIslandId(null);
        setSelectedCorner(null);
        setPrecisionTab('corner_curve');
        dragStateRef.current = { kind: 'node', nodeId: hit.id, pushedHistory: false };
        return;
      }
      if (hit?.kind === 'edge') {
        if (precisionTab === 'dual_median') {
          const pair = findParallelDualPair(net, hit.id);
          if (pair) {
            const existing = Object.values(net.dualMedians ?? {}).find(
              (s) =>
                (s.sideAEdgeIds.includes(hit.id) || s.sideBEdgeIds.includes(hit.id)) && s.shapeMode === 'auto_between'
            );
            if (existing) {
              setSelectedDualMedianId(existing.id);
              showToast('جداکننده قبلی این معبر انتخاب شد');
              return;
            }
            const id = uid('dm');
            updateNetwork((d) => {
              if (!d.dualMedians) d.dualMedians = {};
              d.dualMedians[id] = {
                id,
                name: net.edges[hit.id]?.name ? `جداکننده ${net.edges[hit.id].name}` : 'جداکننده دو باند',
                sideAEdgeIds: pair.sideAEdgeIds,
                sideBEdgeIds: pair.sideBEdgeIds,
                style: 'boulevard_green',
                shapeMode: 'auto_between',
                startOffsetM: 0,
                endOffsetM: 0,
                angleDeg: 0,
                curveTension: 0.35,
                elevation: 0,
                cuts: [],
              };
            });
            setSelectedDualMedianId(id);
            setSelectedIslandId(null);
            showToast(`دو باند موازی جفت شدند (فاصله میانگین ${pair.avgGapM.toFixed(1)} متر)`);
            return;
          }
          showToast('برای این معبر باند موازی هم‌راستا پیدا نشد — می‌توانید از «رسم دستی جداکننده» استفاده کنید', 'warn');
        }
        setSelectedEdgeId(hit.id);
        setSelectedIslandId(null);
        setPrecisionTab('corner_curve');
        return;
      }

      // Clicking empty space clears active geometry selection cleanly
      setSelectedIslandId(null);
      setSelectedDualMedianId(null);
      setSelectedCorner(null);
    }

    // --- Interactive Map Pick Mode 2: Build Access Link Between Two Existing Roads ---
    if (linkingFromEdgeId && e.button === 0) {
      const hit = pickEntities(wx, wy);
      if (hit?.kind === 'edge' && hit.id !== linkingFromEdgeId) {
        const targetEdgeId = hit.id;
        const targetT = hit.t;
        pushHistory();
        const res = buildLinkBetweenEdges(net, linkingFromEdgeId, 0.5, targetEdgeId, targetT, {
          kind: 'exit',
          width: 4.5,
          lanes: 1,
          speedLimit: 40,
        });
        setLinkingFromEdgeId(null);
        if (!res.ok) {
          undoStackRef.current.pop();
          showToast(res.message, 'warn');
          return;
        }
        eng.syncSignals();
        eng.replaceNetwork(eng.net, true);
        if (res.edgeId) setSelectedEdgeId(res.edgeId);
        setNetVersion((v) => v + 1);
        showToast(res.message);
        return;
      }
      setLinkingFromEdgeId(null);
      showToast('حالت اتصال معبر لغو شد', 'warn');
      return;
    }

    // --- TOOL: LANE EDITING (+1 left-click / -1 right-click or Alt+click) ---
    if (tool === 'lane') {
      const hit = pickEntities(wx, wy);
      if (hit?.kind === 'edge') {
        const edge = net.edges[hit.id];
        const curve = edge ? getEdgeCurve(edge, net.nodes) : null;
        if (edge && curve) {
          const remove = e.button === 2 || e.altKey;
          const cp = quadPoint(curve.p0, curve.p1, curve.p2, hit.t);
          const tan = quadTangent(curve.p0, curve.p1, curve.p2, hit.t);
          const n = rightNormal(tan.x, tan.y);
          const sideDot = (wx - cp.x) * n.x + (wy - cp.y) * n.y;
          updateNetwork((d) => {
            const ed = d.edges[hit.id];
            if (!ed) return;
            if (sideDot >= 0 || ed.lanesBackward === 0) {
              ed.lanesForward = remove
                ? Math.max(1, ed.lanesForward - 1)
                : Math.min(5, ed.lanesForward + 1);
            } else {
              ed.lanesBackward = remove
                ? Math.max(0, ed.lanesBackward - 1)
                : Math.min(5, ed.lanesBackward + 1);
            }
            if (!remove) d.budgetSpent += 150;
            refreshNetworkConnections(d, true);
          });
          showToast(remove ? 'یک لاین کاهش یافت' : 'یک لاین اضافه شد (+$150)');
        }
      }
      return;
    }

    // --- TOOL: ROAD DRAWING (R) ---
    if (tool === 'road' && e.button === 0) {
      const startRef = roadStartRef.current;
      const snap = findSnapTarget(net, { x: wx, y: wy }, cameraRef.current.zoom, {
        startNode: startRef ? net.nodes[startRef.nodeId] : null,
        elevation: roadOpts.elevation,
        ignoreNodeId: startRef?.nodeId,
        shiftHeld: e.shiftKey,
      });

      if (!startRef) {
        // First click: pick existing node, split existing edge, or start new node
        if (snap.kind === 'node' && snap.nodeId) {
          roadStartRef.current = { nodeId: snap.nodeId, isTemp: false };
        } else if (snap.kind === 'edge' && snap.edgeId && snap.edgeT !== undefined) {
          const splitId = uid('n_sp');
          updateNetwork((d) => {
            splitEdgeAt(d, snap.edgeId!, snap.edgeT!, splitId, uid('e_sa'), uid('e_sb'));
          });
          roadStartRef.current = { nodeId: splitId, isTemp: false };
        } else {
          const nId = uid('n');
          updateNetwork((d) => {
            d.nodes[nId] = {
              id: nId,
              x: snap.x,
              y: snap.y,
              elevation: roadOpts.elevation,
              kind: 'junction',
              control: 'none',
            };
          });
          roadStartRef.current = { nodeId: nId, isTemp: true };
        }
      } else {
        commitRoadSegment(startRef.nodeId, snap, e.shiftKey);
      }
      return;
    }

    // --- TOOL: INTERCHANGE / GEOMETRIC UPGRADE (J) ---
    if (tool === 'interchange' && e.button === 0) {
      const hit = pickEntities(wx, wy);
      if (interchangeTool === 'uturn' || interchangeTool === 'service_road' || interchangeTool === 'bypass') {
        if (hit?.kind === 'edge') {
          applyEdgeAction(interchangeTool, hit.id, hit.t);
        } else {
          const hint =
            interchangeTool === 'uturn'
              ? 'برای دوربرگردان روی یک معبر کلیک کنید'
              : interchangeTool === 'service_road'
              ? 'برای ساخت کندرو موازی روی یک معبر کلیک کنید'
              : 'برای ساخت کنارگذر سریع روی یک معبر کلیک کنید';
          showToast(hint, 'warn');
        }
      } else if (hit?.kind === 'node') {
        if (interchangeTool === 'roundabout' || interchangeTool === 'diamond' || interchangeTool === 'stack' || interchangeTool === 'slip') {
          applyUpgrade(interchangeTool, hit.id);
        }
      } else {
        showToast('برای اصلاح هندسی روی یک تقاطع کلیک کنید', 'warn');
      }
      return;
    }

    // --- TOOL: BUILDING / LAND USE (B) ---
    if (tool === 'building' && e.button === 0) {
      const meta = LAND_USE_META[buildingType];
      // Find nearest ground road for driveway apron
      let attachedEdgeId: string | undefined;
      let attachedT: number | undefined;
      let rotation = 0;
      let bestD = 220;
      for (const ed of Object.values(net.edges)) {
        if (ed.elevation !== 0) continue;
        const c = getEdgeCurve(ed, net.nodes);
        const h = closestPointOnEdge(ed, net.nodes, { x: wx, y: wy });
        if (c && h && h.dist < bestD) {
          bestD = h.dist;
          attachedEdgeId = ed.id;
          attachedT = h.t;
          const tan = quadTangent(c.p0, c.p1, c.p2, h.t);
          rotation = Math.atan2(tan.y, tan.x);
        }
      }
      const bId = uid('b');
      updateNetwork((d) => {
        d.buildings[bId] = {
          id: bId,
          type: buildingType,
          x: wx,
          y: wy,
          rotation,
          scale: buildingType === 'commercial' || buildingType === 'parking_hub' ? 1.15 : 1.0,
          units: meta.defaultUnits,
          tripRatePerUnit: meta.tripRate,
          name: `${meta.shortLabel} جدید`,
          attachedEdgeId,
          attachedT,
          ...(meta.isQueueGenerator
            ? {
                serviceServers: meta.defaultServers,
                queueCapacity: meta.defaultQueueCap,
                avgServiceSec: meta.defaultServiceSec,
                parkingCap: meta.defaultParkingCap,
                spillbackEnabled: true,
              }
            : {}),
        };
        d.budgetSpent += meta.costPerUnit * meta.defaultUnits;
      });
      clearSelection();
      setSelectedBuildingId(bId);
      showToast(`${meta.label} ساخته شد و به شبکه متصل شد`);
      return;
    }

    // --- TOOL: TRAFFIC INJECTOR PIN (T) ---
    if (tool === 'injector' && e.button === 0) {
      const hit = pickEntities(wx, wy);
      if (hit?.kind === 'edge') {
        const injId = uid('inj');
        const edge = net.edges[hit.id];
        updateNetwork((d) => {
          d.injectors[injId] = {
            id: injId,
            label: `تزریق روی ${edge.name ?? 'معبر'}`,
            edgeId: hit.id,
            dir: edge.lanesForward > 0 ? 'fwd' : 'bwd',
            t: Math.max(0.08, Math.min(0.92, hit.t ?? 0.5)),
            ratePerHour: 480,
            vehicleMix: { ...DEFAULT_VEHICLE_MIX },
            destinationBias: 'any',
            enabled: true,
          };
        });
        clearSelection();
        setSelectedInjectorId(injId);
        showToast('نقطه تزریق ترافیک اضافه شد — شدت جریان را از پنل سمت راست تنظیم کنید');
      } else {
        showToast('لطفاً روی یک معبر کلیک کنید تا نقطه تزریق ترافیک قرار گیرد', 'warn');
      }
      return;
    }

    // --- TOOL: BULLDOZE (X) ---
    if (tool === 'bulldoze' && e.button === 0) {
      const hit = pickEntities(wx, wy);
      if (!hit) return;
      updateNetwork((d) => {
        if (hit.kind === 'edge') {
          delete d.edges[hit.id];
          for (const inj of Object.values(d.injectors)) {
            if (inj.edgeId === hit.id) delete d.injectors[inj.id];
          }
        } else if (hit.kind === 'node') {
          for (const ed of getIncidentEdges(d, hit.id)) delete d.edges[ed.id];
          delete d.nodes[hit.id];
        } else if (hit.kind === 'building') {
          delete d.buildings[hit.id];
        } else if (hit.kind === 'injector') {
          delete d.injectors[hit.id];
        } else if (hit.kind === 'uturn') {
          const ed = d.edges[hit.edgeId];
          if (ed?.uturns) ed.uturns = ed.uturns.filter((u) => u.id !== hit.uturnId);
        }
        reattachNearbyBuildings(d);
        refreshNetworkConnections(d, true);
      });
      clearSelection();
      showToast('عنصر انتخاب‌شده حذف شد');
      return;
    }

    // --- TOOL: SELECT / EDIT (V) ---
    if (tool === 'select' && e.button === 0) {
      // Check if clicking the selected edge's blue Bezier curve handle dot!
      if (selectedEdgeId && net.edges[selectedEdgeId]) {
        const se = net.edges[selectedEdgeId];
        const handleRad = Math.max(18, 16 / Math.max(0.3, cameraRef.current.zoom));
        if (Math.hypot(se.cx - wx, se.cy - wy) < handleRad) {
          dragStateRef.current = { kind: 'curve', edgeId: selectedEdgeId, pushedHistory: false };
          return;
        }
      }

      const hit = pickEntities(wx, wy);
      if (!hit) {
        clearSelection();
        dragStateRef.current = {
          kind: 'pan',
          startScreen: { x: sx, y: sy },
          startCam: { x: cameraRef.current.x, y: cameraRef.current.y },
        };
        return;
      }

      clearSelection();
      if (hit.kind === 'uturn') {
        setSelectedUTurn({ edgeId: hit.edgeId, uturnId: hit.uturnId });
        dragStateRef.current = { kind: 'uturn', edgeId: hit.edgeId, uturnId: hit.uturnId, pushedHistory: false };
      } else if (hit.kind === 'transit_stop') {
        dragStateRef.current = { kind: 'transit_stop', stopId: hit.stopId, pushedHistory: false };
        showToast('ایستگاه را روی معبر بکشید تا با خلیج اتوبوس همگام جابه‌جا شود');
      } else if (hit.kind === 'node') {
        setSelectedNodeId(hit.id);
        dragStateRef.current = { kind: 'node', nodeId: hit.id, pushedHistory: false };
      } else if (hit.kind === 'edge') {
        setSelectedEdgeId(hit.id);
      } else if (hit.kind === 'building') {
        setSelectedBuildingId(hit.id);
      } else if (hit.kind === 'injector') {
        setSelectedInjectorId(hit.id);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (fireMapPick) return;
    const { sx, sy, wx, wy } = getCanvasPoint(e);
    if (longPressTimerRef.current !== null && longPressOriginRef.current) {
      if (Math.hypot(sx - longPressOriginRef.current.sx, sy - longPressOriginRef.current.sy) > 10) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
    if (e.pointerType === 'touch' && touchPtsRef.current.has(e.pointerId)) {
      touchPtsRef.current.set(e.pointerId, { x: sx, y: sy });
      if (touchPtsRef.current.size === 2 && pinchStateRef.current) {
        const pts = [...touchPtsRef.current.values()];
        const ps = pinchStateRef.current;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const cx = (pts[0].x + pts[1].x) * 0.5;
        const cy = (pts[0].y + pts[1].y) * 0.5;
        const nextZoom = Math.max(0.08, Math.min(8, ps.zoom * (dist / ps.dist)));
        cameraRef.current.zoom = nextZoom;
        cameraRef.current.x = ps.camX - (cx - ps.cx) / nextZoom;
        cameraRef.current.y = ps.camY - (cy - ps.cy) / nextZoom;
        return;
      }
    }
    shiftHeldRef.current = e.shiftKey;
    hoverRef.current.cursorScreen = { x: sx, y: sy };
    hoverRef.current.cursorWorld = { x: wx, y: wy };

    const eng = engineRef.current!;
    const net = eng.net;

    // Handle active drag
    const drag = dragStateRef.current;
    if (drag) {
      if (drag.kind === 'svc_access_drag') {
        const sPlan = activeServicePlanRef.current;
        if (!sPlan?.spine) return;
        const sp = sPlan.sides.find((s) => s.side === drag.side) ?? sPlan.sides[0];
        const mLo = 0;
        const mHi = sPlan.spine.totalLength;
        const svLo = sPlan.sOffStart ?? sPlan.spec.startOffset;
        const svHi = sPlan.sOnEnd ?? sPlan.spine.totalLength - sPlan.spec.endOffset;
        const cutLo = sp ? sp.sSvcStart : svLo;
        const cutHi = sp ? sp.sSvcEnd : svHi;
        const prj = projectWorldPointOntoSpine(sPlan.spine, { x: wx, y: wy });
        const deltaS = prj.s - drag.startS;

        let nextMain = drag.origMainS;
        let nextSvc = drag.origSvcS;
        if (drag.isCut) {
          const half = Math.min(drag.width * 0.5, Math.max(0.5, (cutHi - cutLo) * 0.48));
          nextMain = Math.max(cutLo + half, Math.min(cutHi - half, drag.origMainS + deltaS));
          nextSvc = nextMain;
        } else if (drag.part === 'move') {
          const min0 = Math.min(drag.origMainS, drag.origSvcS);
          const max0 = Math.max(drag.origMainS, drag.origSvcS);
          let d = deltaS;
          if (min0 + d < mLo) d = mLo - min0;
          if (max0 + d > mHi) d = mHi - max0;
          nextMain = drag.origMainS + d;
          nextSvc = drag.origSvcS + d;
        } else if (drag.part === 'main') {
          nextMain = Math.max(mLo, Math.min(mHi, prj.s));
        } else {
          nextSvc = Math.max(svLo, Math.min(svHi, prj.s));
        }

        const rMain = Number(nextMain.toFixed(1));
        const rSvc = Number(nextSvc.toFixed(1));
        const rLen = Number((drag.isCut ? drag.width : Math.abs(rSvc - rMain)).toFixed(1));
        setDesignSession((prev) => {
          if (!prev || !prev.serviceSpec.accesses) return prev;
          return {
            ...prev,
            serviceSpec: {
              ...prev.serviceSpec,
              accesses: prev.serviceSpec.accesses.map((a) =>
                a.id === drag.accessId
                  ? {
                      ...a,
                      mainStation: rMain,
                      serviceStation: rSvc,
                      lengthM: drag.isCut ? rLen : undefined,
                      angleDeg: undefined,
                    }
                  : a
              ),
            },
          };
        });

        const lat = sPlan.spine.maxMainWidth * 0.5 + sPlan.spec.separatorWidth + sPlan.serviceWidth * 0.5;
        const pMid = sampleSpineAt(sPlan.spine, (rMain + rSvc) * 0.5);
        servicePickPreviewRef.current = {
          pt1: { x: pMid.x + pMid.nx * drag.side * lat, y: pMid.y + pMid.ny * drag.side * lat },
          label: drag.isCut
            ? `برش در متر ${Math.round(rMain)} (عرض ${drag.width.toFixed(1)}m)`
            : `متر ${Math.round(rMain)} ↔ ${Math.round(rSvc)} · L=${rLen.toFixed(1)}m`,
          color: drag.isCut ? '#047857' : '#6d28d9',
          isCut: drag.isCut,
        };
        return;
      }

      if (drag.kind === 'pan') {
        targetCameraRef.current = null;
        cameraRef.current.x = drag.startCam.x - (sx - drag.startScreen.x) / cameraRef.current.zoom;
        cameraRef.current.y = drag.startCam.y - (sy - drag.startScreen.y) / cameraRef.current.zoom;
      } else if (drag.kind === 'transit_stop') {
        let bestEdgeId: string | null = null;
        let bestStationM = 0;
        let bestDist = Infinity;
        for (const ed of Object.values(net.edges)) {
          const hit = closestPointOnEdge(ed, net.nodes, { x: wx, y: wy });
          if (hit && hit.dist < bestDist) {
            bestDist = hit.dist;
            bestEdgeId = ed.id;
            bestStationM = hit.s;
          }
        }
        if (bestEdgeId && bestDist < 85) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          moveTransitStopToStation(net, drag.stopId, bestEdgeId, bestStationM);
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'uturn') {
        const ed = net.edges[drag.edgeId];
        const ut = ed?.uturns?.find((u) => u.id === drag.uturnId);
        if (ed && ut) {
          const hit = closestPointOnEdge(ed, net.nodes, { x: wx, y: wy });
          if (hit) {
            if (!drag.pushedHistory) {
              pushHistory();
              drag.pushedHistory = true;
            }
            ut.t = Math.max(0.03, Math.min(0.97, hit.t));
            // Also detect side flip when dragging a loop U-turn across the road!
            if (ut.kind === 'loop') {
              const curve = getEdgeCurve(ed, net.nodes);
              if (curve) {
                const cp = quadPoint(curve.p0, curve.p1, curve.p2, ut.t);
                const tan = quadTangent(curve.p0, curve.p1, curve.p2, ut.t);
                const n = rightNormal(tan.x, tan.y);
                const sideDot = (wx - cp.x) * n.x + (wy - cp.y) * n.y;
                if (Math.abs(sideDot) > 10) {
                  ut.side = sideDot >= 0 ? 1 : -1;
                }
              }
            }
          }
        }
      } else if (drag.kind === 'node') {
        const node = net.nodes[drag.nodeId];
        if (node) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          const dx = wx - node.x;
          const dy = wy - node.y;
          node.x = wx;
          node.y = wy;
          // Gently pull connected curve control points halfway so curves stay natural!
          for (const ed of getIncidentEdges(net, node.id)) {
            ed.cx += dx * 0.5;
            ed.cy += dy * 0.5;
          }
          reattachNearbyBuildings(net);
        }
      } else if (drag.kind === 'poly_vertex') {
        const b = net.buildings?.[drag.buildingId];
        if (b?.polygonPoints && b.polygonPoints[drag.index]) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          b.polygonPoints[drag.index] = { x: Math.round(wx), y: Math.round(wy) };
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'island_vertex') {
        const isl = net.islands?.[drag.islandId];
        if (isl && isl.points[drag.index]) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          isl.points[drag.index] = { x: wx, y: wy };
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'island_edge_curve') {
        const isl = net.islands?.[drag.islandId];
        if (isl && isl.points.length >= 3) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          if (!isl.edgeSagittas || isl.edgeSagittas.length !== isl.points.length) {
            isl.edgeSagittas = isl.points.map((_, k) => isl.edgeSagittas?.[k] ?? 0);
          }
          const { points: txPts } = computeIslandPolygon(isl);
          const info = getPolyEdgeCurveInfo(txPts, drag.edgeIdx, 0);
          const rawSag = (wx - info.mid.x) * info.outNormal.x + (wy - info.mid.y) * info.outNormal.y;
          isl.edgeSagittas[drag.edgeIdx] = Math.max(-info.len * 0.75, Math.min(info.len * 0.75, Number(rawSag.toFixed(2))));
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'island_move') {
        const isl = net.islands?.[drag.islandId];
        if (isl) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          const dx = wx - drag.lastWorld.x;
          const dy = wy - drag.lastWorld.y;
          drag.lastWorld = { x: wx, y: wy };
          isl.points = isl.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'loop_node') {
        if (net.nodes[drag.nodeId]) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          moveRoadNodeSmooth(net, drag.nodeId, wx, wy);
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'loop_edge_curve') {
        const ed = net.edges[drag.edgeId];
        if (ed) {
          const a = net.nodes[ed.fromNodeId];
          const b = net.nodes[ed.toNodeId];
          if (a && b) {
            if (!drag.pushedHistory) {
              pushHistory();
              drag.pushedHistory = true;
            }
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const chord = Math.hypot(dx, dy) || 1;
            const nx = -dy / chord;
            const ny = dx / chord;
            const midX = (a.x + b.x) * 0.5;
            const midY = (a.y + b.y) * 0.5;
            const sag = (wx - midX) * nx + (wy - midY) * ny;
            setEdgeSagitta(ed, net.nodes, Math.max(-chord * 0.8, Math.min(chord * 0.8, Number(sag.toFixed(2)))));
            setNetVersion((v) => v + 1);
          }
        }
      } else if (drag.kind === 'loop_ov_move') {
        if (!drag.pushedHistory) {
          pushHistory();
          drag.pushedHistory = true;
        }
        const dx = wx - drag.lastWorld.x;
        const dy = wy - drag.lastWorld.y;
        drag.lastWorld = { x: wx, y: wy };
        if (!net.loopOverrides) net.loopOverrides = {};
        if (!net.loopOverrides[drag.key]) {
          const base = computeLoopInnerContour(net, drag.edgeIds, drag.nodeIds, 0.9);
          net.loopOverrides[drag.key] = {
            key: drag.key,
            edgeIds: [...drag.edgeIds],
            nodeIds: [...drag.nodeIds],
            baseContour: base,
            scaleX: 1,
            scaleY: 1,
            offsetM: 0,
            rotDeg: 0,
            dx: 0,
            dy: 0,
            style: 'cream',
            elevation: 0,
          };
        }
        const ov = net.loopOverrides[drag.key];
        ov.dx = (ov.dx ?? 0) + dx;
        ov.dy = (ov.dy ?? 0) + dy;
        setNetVersion((v) => v + 1);
      } else if (drag.kind === 'loop_ov_resize') {
        if (!drag.pushedHistory) {
          pushHistory();
          drag.pushedHistory = true;
        }
        if (!net.loopOverrides) net.loopOverrides = {};
        if (!net.loopOverrides[drag.key]) {
          net.loopOverrides[drag.key] = {
            key: drag.key,
            edgeIds: [...drag.edgeIds],
            nodeIds: [...drag.nodeIds],
            baseContour: computeLoopInnerContour(net, drag.edgeIds, drag.nodeIds, 0.9),
            scaleX: 1,
            scaleY: 1,
            offsetM: 0,
            rotDeg: 0,
            dx: 0,
            dy: 0,
            style: 'cream',
            elevation: 0,
          };
        }
        const ov = net.loopOverrides[drag.key];
        const rx = wx - drag.center.x;
        const ry = wy - drag.center.y;
        const lx = rx * drag.ux + ry * drag.uy;
        const ly = rx * drag.vx + ry * drag.vy;
        const clampS = (v: number) => Math.max(0.25, Math.min(3.0, Number(v.toFixed(3))));
        if (drag.handle === 'e' || drag.handle === 'w') {
          ov.scaleX = clampS(Math.abs(lx) / drag.baseHalfW);
        } else if (drag.handle === 'n' || drag.handle === 's') {
          ov.scaleY = clampS(Math.abs(ly) / drag.baseHalfH);
        } else {
          let nsx = clampS(Math.abs(lx) / drag.baseHalfW);
          let nsy = clampS(Math.abs(ly) / drag.baseHalfH);
          if (e.shiftKey) {
            const u = Math.max(nsx, nsy);
            nsx = u;
            nsy = u;
          }
          ov.scaleX = nsx;
          ov.scaleY = nsy;
        }
        setNetVersion((v) => v + 1);
      } else if (drag.kind === 'loop_ov_rot') {
        if (!drag.pushedHistory) {
          pushHistory();
          drag.pushedHistory = true;
        }
        if (!net.loopOverrides) net.loopOverrides = {};
        if (!net.loopOverrides[drag.key]) {
          net.loopOverrides[drag.key] = {
            key: drag.key,
            edgeIds: [...drag.edgeIds],
            nodeIds: [...drag.nodeIds],
            baseContour: computeLoopInnerContour(net, drag.edgeIds, drag.nodeIds, 0.9),
            scaleX: 1,
            scaleY: 1,
            offsetM: 0,
            rotDeg: 0,
            dx: 0,
            dy: 0,
            style: 'cream',
            elevation: 0,
          };
        }
        let deg = (Math.atan2(wy - drag.center.y, wx - drag.center.x) * 180) / Math.PI + 90;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        net.loopOverrides[drag.key].rotDeg = Math.round(deg);
        setNetVersion((v) => v + 1);
      } else if (drag.kind === 'loop_ov_vertex') {
        const ov = net.loopOverrides?.[drag.key];
        if (ov) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          const shape = ensureLoopOverrideControlShape(ov);
          const statsBase = computePolyStats(ov.baseContour);
          const sx = ov.scaleX || 1;
          const sy = ov.scaleY || 1;
          const rad = ((ov.rotDeg || 0) * Math.PI) / 180;
          const cos = Math.cos(-rad);
          const sin = Math.sin(-rad);
          const rx = wx - (statsBase.centroid.x + (ov.dx || 0));
          const ry = wy - (statsBase.centroid.y + (ov.dy || 0));
          const lx = (rx * cos - ry * sin) / sx;
          const ly = (rx * sin + ry * cos) / sy;
          if (shape.points[drag.index]) {
            shape.points[drag.index] = {
              x: statsBase.centroid.x + lx,
              y: statsBase.centroid.y + ly,
            };
          }
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'loop_ov_curve') {
        const ov = net.loopOverrides?.[drag.key];
        if (ov) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          const shape = ensureLoopOverrideControlShape(ov);
          const eff = computeLoopOverrideEffective(ov);
          const avgScale = ((Math.abs(ov.scaleX || 1) + Math.abs(ov.scaleY || 1)) * 0.5) || 1;
          const info = getPolyEdgeCurveInfo(eff.points, drag.edgeIdx, 0);
          const rawSag = (wx - info.mid.x) * info.outNormal.x + (wy - info.mid.y) * info.outNormal.y;
          const clamped = Math.max(-info.len * 0.72, Math.min(info.len * 0.72, rawSag));
          shape.edgeSagittas[drag.edgeIdx] = Number((clamped / avgScale).toFixed(2));
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'loop_move') {
        if (!drag.pushedHistory) {
          pushHistory();
          drag.pushedHistory = true;
        }
        applyRoadLoopTransform(net, drag.snap, drag.nodeIds, drag.edgeIds, {
          dx: wx - drag.startWorld.x,
          dy: wy - drag.startWorld.y,
        });
        setNetVersion((v) => v + 1);
      } else if (drag.kind === 'dual_vertex') {
        const strip = net.dualMedians?.[drag.stripId];
        if (strip?.customPoints?.[drag.index]) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          strip.customPoints[drag.index] = { x: wx, y: wy };
          setNetVersion((v) => v + 1);
        }
      } else if (drag.kind === 'curve') {
        const ed = net.edges[drag.edgeId];
        if (ed) {
          if (!drag.pushedHistory) {
            pushHistory();
            drag.pushedHistory = true;
          }
          ed.cx = wx;
          ed.cy = wy;
        }
      }
      return;
    }

    // Hover tracking
    if (tool === 'geometry') {
      if (precisionRef.current.geoDrawKind) {
        const pts = precisionRef.current.geoDrawPoints;
        precisionRef.current.geoDrawCursor = snapDrawPoint(pts[pts.length - 1], { x: wx, y: wy }, e.shiftKey);
      } else {
        precisionRef.current.geoDrawCursor = null;
      }
      let hovKey: string | null = null;
      if (precisionTab === 'island') {
        for (const cand of precisionRef.current.detectedIslands) {
          if (pointInPoly({ x: wx, y: wy }, cand.points)) {
            hovKey = cand.key;
            break;
          }
        }
        // Highlight hovered vertex dot on selected island so Del can delete that exact corner directly!
        const selIslId = precisionRef.current.selectedIslandId;
        const selIsl = selIslId ? net.islands?.[selIslId] : undefined;
        let hovV: number | null = null;
        if (selIsl) {
          const tol = 10 / Math.max(0.05, cameraRef.current.zoom);
          for (let i = 0; i < selIsl.points.length; i++) {
            if (Math.hypot(wx - selIsl.points[i].x, wy - selIsl.points[i].y) < tol) {
              hovV = i;
              break;
            }
          }
        }
        precisionRef.current.hoveredIslandVertex = hovV;
        // Hover feedback on active REAL road loop handles (N# nodes & E# ◇ curve midpoints)
        const lp = precisionRef.current.selectedLoop;
        let hovN: string | null = null;
        let hovE: string | null = null;
        let hovH: string | null = null;
        let hovOV: number | null = null;
        let hovOE: number | null = null;
        if (lp) {
          const inv = 1 / Math.max(0.05, cameraRef.current.zoom);
          const tol = 11 * inv;
          if (precisionRef.current.loopMode === 'fixed_roads') {
            const curOv = net.loopOverrides?.[lp.key];
            if (curOv?.customPoints?.length) {
              const eff = computeLoopOverrideEffective(curOv);
              for (let i = 0; i < eff.points.length; i++) {
                if (Math.hypot(wx - eff.points[i].x, wy - eff.points[i].y) < tol) { hovOV = i; break; }
              }
              if (hovOV === null) {
                for (let i = 0; i < eff.points.length; i++) {
                  const info = getPolyEdgeCurveInfo(eff.points, i, eff.edgeSagittas[i] ?? 0);
                  if (Math.hypot(wx - info.apex.x, wy - info.apex.y) < tol) { hovOE = i; break; }
                }
              }
            }
            const base = curOv?.baseContour ?? computeLoopInnerContour(net, lp.edgeIds, lp.nodeIds, 0.9);
            const box = base.length >= 3
              ? computeLoopOverrideBox(
                  curOv ?? {
                    key: lp.key,
                    edgeIds: lp.edgeIds,
                    nodeIds: lp.nodeIds,
                    baseContour: base,
                    scaleX: 1,
                    scaleY: 1,
                    offsetM: 0,
                    rotDeg: 0,
                    elevation: 0,
                  },
                  inv
                )
              : null;
            if (box && hovOV === null && hovOE === null) {
              if (Math.hypot(wx - box.rotPt.x, wy - box.rotPt.y) < tol) hovH = 'rot';
              if (!hovH) {
                for (const cn of box.corners) {
                  if (Math.hypot(wx - cn.pt.x, wy - cn.pt.y) < tol) { hovH = cn.id; break; }
                }
              }
              if (!hovH) {
                for (const m of box.mids) {
                  if (Math.hypot(wx - m.pt.x, wy - m.pt.y) < tol) { hovH = m.id; break; }
                }
              }
            }
          } else {
            for (const nid of lp.nodeIds) {
              const nd = net.nodes[nid];
              if (nd && Math.hypot(wx - nd.x, wy - nd.y) < tol) {
                hovN = nid;
                break;
              }
            }
            if (!hovN) {
              for (const eid of lp.edgeIds) {
                const ed = net.edges[eid];
                const c = ed ? getEdgeCurve(ed, net.nodes) : null;
                if (!c) continue;
                const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
                if (Math.hypot(wx - mid.x, wy - mid.y) < tol) {
                  hovE = eid;
                  break;
                }
              }
            }
          }
        }
        precisionRef.current.hoveredLoopNodeId = hovN;
        precisionRef.current.hoveredLoopEdgeId = hovE;
        precisionRef.current.hoveredLoopHandle = hovH;
        precisionRef.current.hoveredLoopOvVertex = hovOV;
        precisionRef.current.hoveredLoopOvEdge = hovOE;
      }
      precisionRef.current.hoveredIslandKey = hovKey;
    }
    const mPick = medianPickRef.current;
    if (mPick) {
      const ed = net.edges[mPick.edgeId];
      const curve = ed ? getEdgeCurve(ed, net.nodes) : null;
      const proj = ed ? closestPointOnEdge(ed, net.nodes, { x: wx, y: wy }) : null;
      if (ed && curve && proj) {
        const sHover = Math.max(0, Math.min(curve.length, tToS(curve, proj.t)));
        medianPickPreviewRef.current =
          mPick.startM === undefined
            ? { edgeId: mPick.edgeId, startM: sHover, kind: mPick.kind }
            : { edgeId: mPick.edgeId, startM: mPick.startM, endM: sHover, kind: mPick.kind };
      }
    }
    const sPick = pickingServicePointRef.current;
    const sPlan = activeServicePlanRef.current;
    if (
      sPick &&
      sPlan?.spine &&
      (sPick.target === 'new_access_2pt' || sPick.target === 'new_sep_cut_2pt')
    ) {
      const prj = projectWorldPointOntoSpine(sPlan.spine, { x: wx, y: wy });
      const isCut = sPick.target === 'new_sep_cut_2pt';
      const col = isCut
        ? '#047857'
        : sPick.accKind === 'entry'
        ? '#0284c7'
        : sPick.accKind === 'both'
        ? '#6d28d9'
        : '#c2410c';
      const latSign = sPick.side ?? (sPlan.spec.side === -1 ? -1 : 1);
      const latDist = sPlan.spine.maxMainWidth * 0.5 + (isCut ? sPlan.spec.separatorWidth * 0.5 : sPlan.spec.separatorWidth + sPlan.serviceWidth * 0.5);
      const offPt = (sVal: number) => {
        const sp = sampleSpineAt(sPlan.spine!, sVal);
        return { x: sp.x + sp.nx * latSign * latDist, y: sp.y + sp.ny * latSign * latDist };
      };
      if (sPick.firstS === undefined) {
        servicePickPreviewRef.current = {
          pt1: offPt(prj.s),
          label: isCut ? `نقطه ۱ برش (${Math.round(prj.s)}m)` : `نقطه ۱ (${Math.round(prj.s)}m)`,
          color: col,
          isCut,
        };
      } else {
        const span = Math.abs(prj.s - sPick.firstS);
        servicePickPreviewRef.current = {
          pt1: offPt(sPick.firstS),
          pt2: offPt(prj.s),
          label: isCut ? `عرض برش: ${span.toFixed(1)} m` : `طول دسترسی: ${span.toFixed(1)} m`,
          color: col,
          isCut,
        };
      }
    }
    const hit = pickEntities(wx, wy);
    hoverRef.current.nodeId = hit?.kind === 'node' ? hit.id : null;
    hoverRef.current.edgeId = hit?.kind === 'edge' ? hit.id : null;
    hoverRef.current.buildingId = hit?.kind === 'building' ? hit.id : null;
    hoverRef.current.injectorId = hit?.kind === 'injector' ? hit.id : null;
    hoverRef.current.uturn =
      hit?.kind === 'uturn' ? { edgeId: hit.edgeId, uturnId: hit.uturnId } : null;

    if (tool === 'road') {
      const startRef = roadStartRef.current;
      hoverRef.current.snap = findSnapTarget(net, { x: wx, y: wy }, cameraRef.current.zoom, {
        startNode: startRef ? net.nodes[startRef.nodeId] : null,
        elevation: roadOpts.elevation,
        ignoreNodeId: startRef?.nodeId,
        shiftHeld: e.shiftKey,
      });
    } else {
      hoverRef.current.snap = null;
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (fireMapPick) {
      const start = firePickPointer.current;
      firePickPointer.current = null;
      if (e && e.type === 'pointerup' && start && start.id === e.pointerId) {
        const p = getCanvasPoint(e);
        if (Math.hypot(p.sx - start.x, p.sy - start.y) <= 10) {
          setFireMapPoints(prev => ({ ...prev, [fireMapPick]: worldToLatLon(p.wx, p.wy) }));
          setFireMapPick(null);
          setShowFireResponse(true);
        }
      }
      return;
    }
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    if (e && e.pointerType === 'touch') {
      touchPtsRef.current.delete(e.pointerId);
      if (touchPtsRef.current.size < 2) pinchStateRef.current = null;
    } else if (!e) {
      touchPtsRef.current.clear();
      pinchStateRef.current = null;
    }
    const drag = dragStateRef.current;
    if (
      drag &&
      (drag.kind === 'node' ||
        drag.kind === 'curve' ||
        drag.kind === 'uturn' ||
        drag.kind === 'transit_stop' ||
        drag.kind === 'island_vertex' ||
        drag.kind === 'island_edge_curve' ||
        drag.kind === 'island_move' ||
        drag.kind === 'dual_vertex' ||
        drag.kind === 'poly_vertex') &&
      drag.pushedHistory
    ) {
      engineRef.current?.syncSignals();
      setNetVersion((v) => v + 1);
    }
    if (drag?.kind === 'svc_access_drag') {
      servicePickPreviewRef.current = null;
    }
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    targetCameraRef.current = null;
    const { sx, sy, wx, wy, w, h } = getCanvasPoint(e);
    const factor = e.deltaY < 0 ? 1.13 : 0.88;
    const nextZoom = Math.max(0.025, Math.min(6.0, cameraRef.current.zoom * factor));
    cameraRef.current.zoom = nextZoom;
    cameraRef.current.x = wx - (sx - w / 2) / nextZoom;
    cameraRef.current.y = wy - (sy - h / 2) / nextZoom;
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Modal controls and rich-text editors own their keyboard input, not the canvas.
      if (e.defaultPrevented || target?.isContentEditable || target?.closest?.('dialog, [role="dialog"], [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) return;
      const tag = target?.tagName;
      const inputType = tag === 'INPUT' ? ((target as HTMLInputElement).type || 'text').toLowerCase() : '';
      const isTextField = tag === 'TEXTAREA' || (tag === 'INPUT' && (inputType === 'text' || inputType === 'search'));

      // Allow Ctrl+Z / Ctrl+Y (including Persian keyboard layout via e.code!) even when focused on sliders or number inputs
      if ((e.ctrlKey || e.metaKey) && !isTextField) {
        if (e.code === 'KeyZ' || e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
        if (e.code === 'KeyY' || e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        // Allow Delete / Enter to work on range sliders without blocking number/text box typing
        const isRange = tag === 'INPUT' && inputType === 'range';
        if (!isRange) return;
      }
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (k === 'v') {
        roadStartRef.current = null;
        setTool('select');
      } else if (k === 'r') {
        setTool('road');
      } else if (k === 'l') {
        roadStartRef.current = null;
        setTool('lane');
      } else if (k === 'j') {
        roadStartRef.current = null;
        setTool('interchange');
      } else if (k === 'g') {
        roadStartRef.current = null;
        setTool('geometry');
      } else if (k === 'b') {
        roadStartRef.current = null;
        setTool('building');
      } else if (k === 't' && toolRef.current === 'road') {
        setTangentLock((v) => {
          showToast(!v ? 'قفل مماس G¹ فعال شد' : 'قفل مماس خاموش شد');
          return !v;
        });
      } else if (k === 't') {
        roadStartRef.current = null;
        setTool('injector');
      } else if (k === 'x') {
        roadStartRef.current = null;
        setTool('bulldoze');
      } else if (k === 'q') {
        setRoadOpts((o) => ({ ...o, elevation: Math.max(-1, o.elevation - 1) as ElevationLevel }));
      } else if (k === 'e') {
        setRoadOpts((o) => ({ ...o, elevation: Math.min(2, o.elevation + 1) as ElevationLevel }));
      } else if (k === 'escape') {
        roadStartRef.current = null;
        setDesignSession(null);
        clearSelection();
        setShowHelp(false);
      } else if (k === 'enter' || e.code === 'NumpadEnter') {
        if (precisionRef.current.geoDrawKind) {
          e.preventDefault();
          finishGeoDraw();
        } else if (roadStartRef.current) {
          e.preventDefault();
          roadStartRef.current = null;
          showToast('رسم مسیر ثبت شد');
        } else if (
          precisionRef.current.selectedIslandId ||
          precisionRef.current.selectedDualMedianId ||
          precisionRef.current.selectedCorner
        ) {
          e.preventDefault();
          setSelectedIslandId(null);
          setSelectedDualMedianId(null);
          setSelectedCorner(null);
          precisionRef.current.hoveredIslandVertex = null;
          showToast('تغییرات شکل ثبت شد');
        }
      } else if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        deleteSelected();
      }
      shiftHeldRef.current = e.shiftKey;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      shiftHeldRef.current = e.shiftKey;
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [clearSelection, deleteSelected, finishGeoDraw, handleRedo, handleUndo, showToast]);

  // Mobile virtual-keyboard inset tracking & automatic offline outbox flush on reconnect
  useEffect(() => {
    const updateVvInset = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--vv-bottom-inset', `${Math.round(kbHeight)}px`);
    };
    const onOnline = () => {
      const apiBase = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? '';
      if (!apiBase) return;
      flushOfflineQueue(async (item) => {
        const r = await fetch(`${apiBase}/api/crashes`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Tenant-Id': engineRef.current?.net.tenantId ?? 'tenant_shiraz',
            'X-Org-Role': engineRef.current?.net.activeOrgRole ?? 'field_inspector',
          },
          body: JSON.stringify({
            source: item.kind,
            edgeId: item.payload.edgeId ?? '',
            causes: ['offline_sync'],
          }),
        });
        return r.ok;
      })
        .then((res) => {
          if (res.sent > 0) showToast(`${res.sent} گزارش آفلاین پس از اتصال مجدد ارسال شد`);
        })
        .catch(() => {});
    };
    updateVvInset();
    window.visualViewport?.addEventListener('resize', updateVvInset);
    window.visualViewport?.addEventListener('scroll', updateVvInset);
    window.addEventListener('online', onOnline);
    return () => {
      window.visualViewport?.removeEventListener('resize', updateVvInset);
      window.visualViewport?.removeEventListener('scroll', updateVvInset);
      window.removeEventListener('online', onOnline);
      document.documentElement.style.setProperty('--vv-bottom-inset', '0px');
    };
  }, [showToast]);

  // High-DPI 60 FPS Simulation + Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let metricsTick = 0;
    let timeSec = 0;

    const tick = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      timeSec += rawDt;

      const eng = engineRef.current!;
      const canvas = canvasRef.current;

      // Smooth camera fly-to animation
      if (targetCameraRef.current) {
        const tc = targetCameraRef.current;
        const c = cameraRef.current;
        const ease = 1 - Math.exp(-rawDt * 8);
        c.x += (tc.x - c.x) * ease;
        c.y += (tc.y - c.y) * ease;
        c.zoom += (tc.zoom - c.zoom) * ease;
        if (Math.hypot(tc.x - c.x, tc.y - c.y) < 1 && Math.abs(tc.zoom - c.zoom) < 0.004) {
          targetCameraRef.current = null;
        }
      }

      // Advance traffic simulation
      if (isPlayingRef.current) {
        const spd = simSpeedRef.current;
        const subDt = (rawDt * spd) / Math.max(1, spd);
        for (let i = 0; i < spd; i++) {
          eng.step(Math.min(0.05, subDt));
        }
      }

      // Throttled KPI sync to React HUD (~5 Hz)
      metricsTick += rawDt;
      if (metricsTick >= 0.22) {
        metricsTick = 0;
        setMetrics(eng.getMetrics());
      }

      // Render frame
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Build road preview if actively drawing
          let previewRoad: PreviewRoad | null = null;
          if (toolRef.current === 'road' && roadStartRef.current && hoverRef.current.snap) {
            const startNode = eng.net.nodes[roadStartRef.current.nodeId];
            const snap = hoverRef.current.snap;
            if (startNode && dist(startNode, snap) > 12) {
              const opts = roadOptsRef.current;
              const cp = computeSmoothControlPoint(startNode, snap, eng.net, shiftHeldRef.current);
              const len = quadLength(startNode, cp, snap);
              const lw = ROAD_CLASS_META[opts.roadClass].laneWidth;
              previewRoad = {
                p0: { x: startNode.x, y: startNode.y },
                p1: cp,
                p2: { x: snap.x, y: snap.y },
                lanesForward: opts.lanesForward,
                lanesBackward: opts.lanesBackward,
                laneWidth: lw,
                elevation: opts.elevation,
                cost: estimateRoadCost(len, opts.lanesForward + opts.lanesBackward, opts.elevation),
                lengthMeters: len,
                angleDeg: snap.angleDeg,
                hint: snap.hint,
                isPerpendicular: snap.isPerpendicular,
                cursorScreen: hoverRef.current.cursorScreen,
              };
            }
          }

          // Build land-use preview
          let previewBuilding: PreviewBuilding | null = null;
          if (toolRef.current === 'building') {
            const cw = hoverRef.current.cursorWorld;
            let bestSnap: Point2D | undefined;
            let rot = 0;
            let bestD = 220;
            for (const ed of Object.values(eng.net.edges)) {
              if (ed.elevation !== 0) continue;
              const curve = getEdgeCurve(ed, eng.net.nodes);
              const hit = closestPointOnEdge(ed, eng.net.nodes, cw);
              if (curve && hit && hit.dist < bestD) {
                bestD = hit.dist;
                bestSnap = { x: hit.x, y: hit.y };
                const tan = quadTangent(curve.p0, curve.p1, curve.p2, hit.t);
                rot = Math.atan2(tan.y, tan.x);
              }
            }
            previewBuilding = {
              type: buildingTypeRef.current,
              x: cw.x,
              y: cw.y,
              rotation: rot,
              snapPoint: bestSnap,
            };
          }

          rendererRef.current.render(ctx, {
            net: eng.net,
            engine: eng,
            metrics: eng.getMetrics(),
            camera: cameraRef.current,
            view: viewRef.current,
            tool: toolRef.current,
            selectedNodeId: selectedRef.current.nodeId,
            selectedEdgeId: selectedRef.current.edgeId,
            selectedBuildingId: selectedRef.current.buildingId,
            selectedInjectorId: selectedRef.current.injectorId,
            selectedUTurn: selectedRef.current.uturn,
            hoveredNodeId: hoverRef.current.nodeId,
            hoveredEdgeId: hoverRef.current.edgeId,
            hoveredBuildingId: hoverRef.current.buildingId,
            hoveredUTurn: hoverRef.current.uturn,
            snap: hoverRef.current.snap,
            previewRoad,
            previewBuilding,
            designPreview: designPreviewRef.current,
            gradeLoopPreview: gradeLoopPreviewRef.current,
            mapDrawDraft: mapDrawSessionRef.current
              ? {
                  mode: mapDrawSessionRef.current.mode,
                  points: mapDrawSessionRef.current.points,
                  cursorWorld: hoverRef.current.cursorWorld ?? undefined,
                }
              : null,
            medianPickPreview: medianPickPreviewRef.current,
            drawingPolygonPreview: drawingPolygonRef.current
              ? { buildingId: drawingPolygonRef.current, cursorWorld: hoverRef.current.cursorWorld ?? undefined }
              : null,
            servicePickPreview: servicePickPreviewRef.current,
            precision: precisionRef.current,
            timeSec,
            width: w,
            height: h,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const currentNet = engineRef.current!.net;

  // Compute live parametric CAD plan once per parameter/network change (shared by SVG panel + 60fps canvas!)
  const activeServicePlan =
    designSession?.kind === 'service_road'
      ? computeServiceRoadPlan(currentNet, designSession.seedEdgeId, designSession.serviceSpec)
      : null;
  activeServicePlanRef.current = activeServicePlan;
  const activeBypassPlan =
    designSession?.kind === 'bypass'
      ? computeBypassPlan(currentNet, designSession.seedEdgeId, designSession.bypassSpec)
      : null;

  designPreviewRef.current = designSession
    ? designSession.kind === 'service_road' && activeServicePlan
      ? { kind: 'service_road', plan: activeServicePlan }
      : designSession.kind === 'bypass' && activeBypassPlan
      ? { kind: 'bypass', plan: activeBypassPlan }
      : null
    : null;
  // Touch netVersion so linter knows render stays synced with network edits
  void netVersion;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#efeee8]">
      {/* Fullscreen Interactive High-DPI Trafficity-Style Map Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`w-full h-full block touch-none canvas-touch-lock ${
          fireMapPick || mapDrawSession || navPickRole || transitPickKind || tool === 'road' || tool === 'injector' || tool === 'building'
            ? 'cursor-crosshair'
            : tool === 'bulldoze'
            ? 'cursor-not-allowed'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Phase AY: Floating Mobile-Friendly Click-to-Draw Strip */}
      {mapDrawSession && (() => {
        const meta = MAP_DRAW_MODE_META[mapDrawSession.mode];
        const canSave = mapDrawSession.points.length >= meta.minPoints;
        const metricTxt =
          mapDrawSession.mode === 'freight_zone' && mapDrawSession.points.length >= 3
            ? `${(computePolygonAreaSqM(mapDrawSession.points) / 10000).toFixed(1)} هکتار`
            : mapDrawSession.mode === 'active_path' && mapDrawSession.points.length >= 2
            ? `${computePolylineLengthM(mapDrawSession.points)} متر`
            : `${mapDrawSession.points.length} نقطه`;
        return (
          <div
            dir="rtl"
            className="fixed top-16 left-1/2 -translate-x-1/2 z-[1320] w-[min(640px,calc(100vw-1rem))] rounded-2xl bg-slate-900/95 text-white px-3 py-2.5 shadow-2xl border border-white/20 backdrop-blur-md space-y-2 text-[10.5px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                <span className="font-extrabold truncate">{meta.label}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-white/15 tabular-nums text-[9.5px]">{metricTxt}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {mapDrawSession.points.length > 0 && (
                  <button
                    onClick={() =>
                      setMapDrawSession((p) => (p ? { ...p, points: p.points.slice(0, -1) } : p))
                    }
                    className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold"
                  >
                    واگرد
                  </button>
                )}
                {mapDrawSession.mode !== 'blackspot' && (
                  <button
                    disabled={!canSave}
                    onClick={() => {
                      let msg = '';
                      let ok = false;
                      updateNetwork((d) => {
                        const r = commitMapDrawSession(d, mapDrawSession);
                        ok = r.ok;
                        msg = r.message;
                      }, true);
                      showToast(msg, ok ? 'ok' : 'warn');
                      if (ok) setMapDrawSession(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 font-extrabold"
                  >
                    ذخیره و اتمام ✓
                  </button>
                )}
                <button
                  onClick={() => setMapDrawSession(null)}
                  className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 font-bold"
                >
                  لغو
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                value={mapDrawSession.name}
                onChange={(e) => setMapDrawSession((p) => (p ? { ...p, name: e.target.value } : p))}
                placeholder={
                  mapDrawSession.mode === 'freight_zone'
                    ? 'نام زون (مثلاً هسته مرکزی)...'
                    : mapDrawSession.mode === 'blackspot'
                    ? 'توضیح کوتاه نقطه حادثه‌خیز...'
                    : 'نام مسیر دوچرخه/پیاده...'
                }
                className="flex-1 min-w-[140px] rounded-lg bg-white/10 border border-white/20 px-2 py-1 text-white placeholder:text-slate-400 outline-none"
              />
              {mapDrawSession.mode === 'freight_zone' && (
                <select
                  value={mapDrawSession.maxWeightTons ?? 6}
                  onChange={(e) =>
                    setMapDrawSession((p) => (p ? { ...p, maxWeightTons: Number(e.target.value) } : p))
                  }
                  className="rounded-lg bg-slate-800 border border-white/20 px-2 py-1 text-white"
                >
                  <option value={3.5}>بیش از ۳.۵ تن</option>
                  <option value={6}>بیش از ۶ تن</option>
                  <option value={10}>بیش از ۱۰ تن</option>
                  <option value={20}>بیش از ۲۰ تن</option>
                </select>
              )}
              {mapDrawSession.mode === 'blackspot' && (
                <select
                  value={mapDrawSession.severity ?? 'injury'}
                  onChange={(e) =>
                    setMapDrawSession((p) =>
                      p ? { ...p, severity: e.target.value as 'fatal' | 'injury' | 'pdo' } : p,
                    )
                  }
                  className="rounded-lg bg-slate-800 border border-white/20 px-2 py-1 text-white"
                >
                  <option value="pdo">خسارتی</option>
                  <option value="injury">جرحی</option>
                  <option value="fatal">فوتی</option>
                </select>
              )}
              {mapDrawSession.mode === 'active_path' && (
                <select
                  value={mapDrawSession.activeMode ?? 'bike_protected'}
                  onChange={(e) =>
                    setMapDrawSession((p) =>
                      p
                        ? {
                            ...p,
                            activeMode: e.target.value as
                              | 'bike_protected'
                              | 'bike_lane'
                              | 'ped_walkway'
                              | 'ped_overpass',
                          }
                        : p,
                    )
                  }
                  className="rounded-lg bg-slate-800 border border-white/20 px-2 py-1 text-white"
                >
                  <option value="bike_protected">دوچرخه محافظت‌شده</option>
                  <option value="bike_lane">خط دوچرخه</option>
                  <option value="ped_walkway">پیاده‌راه</option>
                  <option value="ped_overpass">پل عابر</option>
                </select>
              )}
            </div>
            <div className="text-[9.5px] text-slate-300">{meta.hint}</div>
          </div>
        );
      })()}

      {view.showOsmUnderlay && <div dir="ltr" className="fixed bottom-0 left-0 z-[1200] bg-white/95 px-2 text-[10px] text-slate-800">© <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · © <a className="underline" href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a></div>}
      {fireMapPick && (
        <div dir="rtl" role="status" className="fixed bottom-4 inset-x-3 z-[1900] mx-auto max-w-lg rounded-xl bg-slate-950 text-white p-3 shadow-xl flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>روی نقشه محل تقریبی {fireMapPick === 'incident' ? 'حادثه' : 'ملک مورد بررسی'} را لمس کنید. این انتخاب، پلاک یا ساختمان را شناسایی نمی‌کند.</span>
          <button className="min-h-[44px] px-4 rounded-lg bg-rose-700" onClick={() => { firePickPointer.current = null; setFireMapPick(null); setShowFireResponse(true); }}>انصراف و بازگشت</button>
        </div>
      )}

      {/* Phase U: Floating banner during click-on-map navigator stop picking */}
      {navPickRole && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1300] flex items-center gap-2 rounded-full bg-slate-900/95 text-white px-4 py-2 shadow-2xl border border-sky-400 text-[11px] font-bold">
          <span>
            📍 روی نقشه کلیک کنید تا{' '}
            <b className="text-amber-300">
              {navPickRole === 'origin'
                ? 'مبدأ'
                : navPickRole === 'waypoint'
                ? 'نقطه میانی'
                : navPickRole === 'approx'
                ? 'موقعیت تقریبی'
                : 'مقصد'}
            </b>{' '}
            انتخاب شود (راست‌کلیک = انصراف)
          </span>
          <button
            onClick={() => setNavPickRole(null)}
            className="px-2 py-0.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[10px]"
          >
            انصراف
          </button>
        </div>
      )}

      {facilityPickSpec && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1300] flex items-center gap-2 rounded-full bg-sky-950/95 text-white px-4 py-2 shadow-2xl border border-cyan-400 text-[11px] font-bold">
          <span>
            📍 روی نقشه کلیک کنید تا «{facilityPickSpec.name || SERVICE_FACILITY_META[facilityPickSpec.kind].label}» جانمایی شود (راست‌کلیک = انصراف)
          </span>
          <button
            onClick={() => setFacilityPickSpec(null)}
            className="px-2 py-0.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[10px]"
          >
            انصراف
          </button>
        </div>
      )}

      {transitPickKind && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1300] flex items-center gap-2 rounded-full bg-emerald-950/95 text-white px-4 py-2 shadow-2xl border border-emerald-400 text-[11px] font-bold">
          <span>
            🚌{' '}
            {transitPickKind === 'waypoint'
              ? 'روی گره‌ها/خیابان‌ها کلیک کنید (مبدأ ← میانی ← مقصد)'
              : transitPickKind === 'stop'
              ? 'روی خط انتخاب‌شده کلیک کنید تا ایستگاه اضافه شود'
              : transitPickKind === 'dock_ebike'
              ? 'روی نقشه کلیک کنید تا ایستگاه شارژ دوچرخه برقی اضافه شود'
              : 'روی نقشه کلیک کنید تا ایستگاه شارژ موتور برقی اضافه شود'}
          </span>
          <button
            onClick={() => setTransitPickKind(null)}
            className="px-2 py-0.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-extrabold"
          >
            پایان
          </button>
        </div>
      )}

      {/* Top Airy Minimal HUD */}
      <TopHud
        scenarioId={scenarioId}
        onSelectScenario={(id) => loadScenario(id)}
        onResetScenario={() => loadScenario(scenarioId)}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        simSpeed={simSpeed}
        onSetSpeed={(s) => setSimSpeed(s)}
        demandPreset={demandPreset}
        demandMultiplier={demandMultiplier}
        driverMix={driverMix}
        onSetDriverMix={(mix) => {
          setDriverMix(mix);
          engineRef.current!.driverMix = mix;
        }}
        onSetDemandPreset={(preset) => {
          setDemandPreset(preset);
          const m = DEMAND_PRESET_META[preset].multiplier;
          setDemandMultiplier(m);
          engineRef.current!.demandPreset = preset;
          engineRef.current!.demandMultiplier = m;
          showToast(`الگوی ترافیک: ${DEMAND_PRESET_META[preset].label}`);
        }}
        onSetDemandMultiplier={(val) => {
          setDemandPreset('custom');
          setDemandMultiplier(val);
          engineRef.current!.demandPreset = 'custom';
          engineRef.current!.demandMultiplier = val;
        }}
        metrics={metrics}
        view={view}
        onToggleView={(key, val) => {
          setView((prev) => ({
            ...prev,
            [key]: val !== undefined ? val : !prev[key],
          }));
        }}
        canUndo={historyTick >= 0 && undoStackRef.current.length > 0}
        canRedo={historyTick >= 0 && redoStackRef.current.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        showAnalytics={showAnalytics}
        onToggleAnalytics={() => {
          setShowAnalytics((x) => {
            if (!x) setShowLayers(false);
            return !x;
          });
        }}
        showLayers={showLayers}
        onToggleLayers={() => {
          setShowLayers((x) => {
            if (!x) setShowAnalytics(false);
            return !x;
          });
        }}
        showDriverNav={showDriverNav}
        onOpenDriverNav={() => setShowDriverNav(true)}
        showCompliance={showCompliance}
        onOpenCompliance={() => setShowCompliance(true)}
        showGovernance={showGovernance}
        onOpenGovernance={() => setShowGovernance(true)}
        activeRoleLabel={ORG_ROLES[getActiveOrgRole(currentNet)].shortLabel}
        activeRoleId={getActiveOrgRole(currentNet)}
        uiViewLevel={currentNet.uiViewLevel ?? ORG_ROLES[getActiveOrgRole(currentNet)].defaultViewLevel}
        showOpsLab={showOpsLab}
        onOpenOpsLab={() => setShowOpsLab(true)}
        onOpenTisFinance={() => { setTisFinanceTab('tis'); setShowTisFinance(true); }}
        onOpenFacilities={() => setShowFacilities(true)}
        onOpenGradeLoops={() => setShowGradeLoops(true)}
        onOpenSecurityAdmin={() => setShowSecurityAdmin(true)}
        onOpenPricingAcademic={() => setShowPricingAcademic(true)}
        onOpenUrbanFriction={() => setShowUrbanFriction(true)}
        onOpenFireResponse={() => setShowFireResponse(true)}
        onOpenProcessCatalog={() => setShowProcessCatalog(true)}
        crisisAlertCount={Object.values(engineRef.current?.net.edges ?? {}).filter((e) => e.closed && e.closedByWeather).length}
        onOpenPortalEntry={() => setShowPortalEntry(true)}
        onOpenPalette={() => setShowPalette(true)}
        onExportJson={() => {
          downloadTextFile(
            `${scenarioId}-shiraz-traffic.json`,
            JSON.stringify(engineRef.current!.net, null, 2)
          );
          showToast('فایل پروژه JSON ذخیره شد');
        }}
        onExportGeoJson={() => {
          downloadTextFile(
            `${scenarioId}-shiraz.geojson`,
            exportNetworkAsGeoJSON(engineRef.current!.net),
            'application/geo+json'
          );
          showToast('فایل GIS (GeoJSON) آماده و دانلود شد');
        }}
        onExportPng={() => {
          const c = canvasRef.current;
          if (!c) return;
          const a = document.createElement('a');
          a.download = `${scenarioId}-shiraz-map.png`;
          a.href = c.toDataURL('image/png');
          a.click();
          showToast('تصویر نقشه ذخیره شد');
        }}
        onImportJson={(text) => {
          try {
            const parsed = JSON.parse(text) as ShirazNetwork;
            if (!parsed.nodes || !parsed.edges) throw new Error('bad format');
            loadScenario(parsed.id || 'custom', parsed);
          } catch {
            showToast('فایل JSON معتبر نیست', 'warn');
          }
        }}
        onShowHelp={() => setShowHelp(true)}
      />

      {/* Precision Geometry / CAD Editor Panel */}
      {tool === 'geometry' && !designSession && (
        <PrecisionGeomPanel
          net={currentNet}
          activeTab={precisionTab}
          onChangeTab={setPrecisionTab}
          selectedIslandId={selectedIslandId}
          selectedLoop={selectedLoop}
          loopMode={loopMode}
          onChangeLoopMode={setLoopMode}
          selectedDualMedianId={selectedDualMedianId}
          selectedCorner={selectedCorner}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          detectedIslands={detectedIslands}
          geoDrawKind={geoDrawKind}
          geoDrawPoints={geoDrawPoints}
          mapCenter={{ x: cameraRef.current.x, y: cameraRef.current.y }}
          onSelectIsland={(id) => {
            setSelectedIslandId(id);
            if (id) setSelectedLoop(null);
          }}
          onSelectLoop={(lp) => {
            setSelectedLoop(lp);
            if (lp) {
              setSelectedIslandId(null);
              setSelectedDualMedianId(null);
            }
          }}
          onPromoteLoopToIsland={(lp) => {
            const ov = currentNet.loopOverrides?.[lp.key];
            const contour = ov
              ? computeLoopOverridePolygon(ov)
              : computeLoopInnerContour(currentNet, lp.edgeIds, lp.nodeIds, 0.9);
            if (contour.length < 3) return;
            const st = computePolyStats(contour);
            const id = uid('isl');
            updateNetwork((d) => {
              if (!d.islands) d.islands = {};
              d.islands[id] = {
                id,
                name: `جزیره / لچکی (${Math.round(st.area)}m²)`,
                source: 'detected',
                boundaryEdgeIds: [...lp.edgeIds],
                points: contour.map((p) => ({ ...p })),
                style: 'green',
                curbRadius: 0.4,
                setbackM: 0,
                rotationDeg: 0,
                scaleX: 1,
                scaleY: 1,
                hatchAngleDeg: 45,
                elevation: 0,
                closedForVehicles: true,
              };
            });
            setSelectedLoop(null);
            setSelectedIslandId(id);
            setSelectedDualMedianId(null);
            showToast('پوشش جزیره/لچکی داخل حلقه ساخته شد');
          }}
          onSelectDualMedian={setSelectedDualMedianId}
          onEditDetectedIsland={(cand) => {
            setSelectedLoop({
              key: cand.key,
              edgeIds: [...cand.boundaryEdgeIds],
              nodeIds: [...cand.boundaryNodeIds],
            });
            setSelectedIslandId(null);
            setSelectedDualMedianId(null);
            setPrecisionTab('island');
            showToast('حلقهٔ واقعی برای ویرایش مستقیم باز شد');
          }}
          onHoverIslandVertex={(idx) => {
            precisionRef.current.hoveredIslandVertex = idx;
          }}
          onStartDraw={(kind) => {
            setGeoDrawKind(kind);
            setGeoDrawPoints([]);
            precisionRef.current.geoDrawCursor = null;
            setPrecisionTab('draw');
            showToast('روی نقشه کلیک کنید تا رئوس شکل ثبت شوند (Shift = قفل ۱۵°)');
          }}
          onAddPolarPoint={(len, angDeg) => {
            const pts = precisionRef.current.geoDrawPoints;
            if (pts.length === 0) return;
            const last = pts[pts.length - 1];
            const rad = (angDeg * Math.PI) / 180;
            // Convention: 0° = East (+x), 90° = North (-y in screen coordinates)
            const nextPt = { x: last.x + Math.cos(rad) * len, y: last.y - Math.sin(rad) * len };
            setGeoDrawPoints([...pts, nextPt]);
          }}
          onUndoDrawPoint={() => setGeoDrawPoints((p) => p.slice(0, -1))}
          onFinishDraw={finishGeoDraw}
          onCancelDraw={() => {
            setGeoDrawKind(null);
            setGeoDrawPoints([]);
            precisionRef.current.geoDrawCursor = null;
          }}
          onUpdateNetwork={updateNetwork}
          onStartTwoPointPick={(edgeId, kind) => {
            setMedianPick({ edgeId, kind });
            const lbl =
              kind === 'width_override'
                ? 'تغییر عرض ۲ نقطه‌ای'
                : kind === 'road_cut'
                ? 'برش و حذف تکه معبر'
                : kind === 'bus_bay'
                ? 'خلیج توقف اتوبوس ۲ نقطه‌ای'
                : kind === 'parking_bay'
                ? 'خلیج عقب‌نشینی پارک ۲ نقطه‌ای'
                : 'برش / تغییر رفوژ';
            showToast(`حالت ${lbl}: روی نقطه ۱ و سپس نقطه ۲ روی همین معبر کلیک کنید`);
          }}
          roadAlignSpec={roadAlignSpec}
          onStartRoadAlign={() => {
            const host = selectedEdgeId ? currentNet.edges[selectedEdgeId] : undefined;
            setGeoDrawKind(null);
            setGeoDrawPoints([]);
            setPrecisionTab('draw');
            setRoadAlignSpec({
              points: [],
              startEdgeId: host?.id,
              lanesForward: host ? host.lanesForward : roadOpts.lanesForward,
              lanesBackward: host ? host.lanesBackward : roadOpts.lanesBackward,
              laneWidth: host ? host.laneWidth : (roadOpts.laneWidth ?? 3.5),
              medianWidth: host ? (host.medianWidth ?? 0) : roadOpts.medianWidth,
              medianStyle: host ? (host.medianStyle ?? (host.median ? 'concrete' : 'none')) : roadOpts.medianStyle,
              roadClass: host ? host.roadClass : roadOpts.roadClass,
              speedLimit: host ? host.speedLimit : roadOpts.speedLimit,
              elevation: host ? host.elevation : roadOpts.elevation,
              name: host?.name || 'مسیر طراحی‌شده',
              lockStartTangent: true,
              lockEndTangent: true,
              curbAlign: 'center',
            });
            showToast('طراحی دقیق مسیر فعال شد — روی نقطه مبدأ (P1) روی نقشه کلیک کنید تا مماس و عرض معبر کپی شود');
          }}
          onChangeRoadAlign={setRoadAlignSpec}
          onCommitRoadAlign={() => {
            if (!roadAlignSpec || roadAlignSpec.points.length < 2) {
              showToast('حداقل ۲ نقطه برای ثبت مسیر لازم است', 'warn');
              return;
            }
            const layerId = activeDrawLayerIdRef.current || defaultLayerIdForRoadClass(roadAlignSpec.roadClass);
            let res = { createdEdgeIds: [] as string[], totalLengthM: 0 };
            updateNetwork((d) => {
              res = commitRoadAlignment(d, roadAlignSpec, uid, layerId);
              refreshNetworkConnections(d, true);
            });
            setRoadAlignSpec(null);
            showToast(`مسیر دقیق ثبت شد (${res.totalLengthM.toFixed(1)} متر · ${res.createdEdgeIds.length} قطعه)`);
          }}
          onCancelRoadAlign={() => setRoadAlignSpec(null)}
          onOpenExecPlan={() => setExecPlanOpen(true)}
          onNotify={showToast}
          onClose={() => setTool('select')}
        />
      )}

      {/* Contextual Inspector (Edge / Building / Injector / U-Turn) */}
      {!designSession && tool !== 'geometry' && (
        <InspectorPanel
          net={currentNet}
          metrics={metrics}
          selectedEdgeId={selectedEdgeId}
          selectedBuildingId={selectedBuildingId}
          selectedInjectorId={selectedInjectorId}
          selectedUTurn={selectedUTurn}
          onUpdateNetwork={updateNetwork}
          onDeleteSelected={deleteSelected}
          onStraightenEdge={(edgeId) => {
            updateNetwork((d) => {
              const e = d.edges[edgeId];
              if (!e) return;
              const a = d.nodes[e.fromNodeId];
              const b = d.nodes[e.toNodeId];
              if (!a || !b) return;
              e.cx = (a.x + b.x) * 0.5;
              e.cy = (a.y + b.y) * 0.5;
            });
            showToast('مسیر معبر صاف (مستقیم) شد');
          }}
          onEdgeAction={(action, edgeId) => {
            if (action === 'link_edges') {
              setLinkingFromEdgeId(edgeId);
              showToast('روی معبر مقصد کلیک کنید تا اتصال برقرار شود');
              return;
            }
            applyEdgeAction(action, edgeId, 0.5);
          }}
          onEditEngineeringGroup={(groupId) => {
            const grp = currentNet.engineeringGroups?.[groupId];
            if (!grp) return;
            openDesignSession(grp.kind, grp.mainEdgeIds[0] ?? selectedEdgeId ?? '', groupId);
          }}
          onQuickServiceAction={(groupId, action) => {
            const grp = currentNet.engineeringGroups?.[groupId];
            if (!grp || grp.kind !== 'service_road') return;
            openDesignSession('service_road', grp.mainEdgeIds[0] ?? selectedEdgeId ?? '', groupId);
            const targetSide: 1 | -1 = grp.serviceSpec?.side === -1 ? -1 : 1;
            if (action === 'sep_cut') {
              setPickingServicePoint({ target: 'new_sep_cut_2pt', accKind: 'both', side: targetSide });
              showToast('برش ۲ نقطه‌ای جداکننده فعال شد — روی نقطه ۱ و سپس نقطه ۲ در امتداد کندرو کلیک کنید');
            } else {
              const lbl = action === 'exit' ? 'خروجی' : action === 'entry' ? 'ورودی' : 'دوطرفه';
              setPickingServicePoint({ target: 'new_access_2pt', accKind: action, side: targetSide });
              showToast(`افزودن ${lbl} ۲ نقطه‌ای فعال شد — روی نقطه ۱ و سپس نقطه ۲ در امتداد کندرو کلیک کنید`);
            }
          }}
          onDeleteEngineeringGroup={handleDeleteEngineeringGroup}
          onStartMedianPick={(edgeId) => {
            setMedianPick({ edgeId, kind: 'median_cut' });
            showToast('روی نقطه ۱ و سپس نقطه ۲ روی همین معبر کلیک کنید تا بازه رفوژ ثبت شود');
          }}
          onStartTwoPointPick={(edgeId, kind) => {
            setMedianPick({ edgeId, kind });
            const lbl =
              kind === 'width_override'
                ? 'تغییر عرض ۲ نقطه‌ای'
                : kind === 'road_cut'
                ? 'برش و حذف تکه معبر'
                : kind === 'bus_bay'
                ? 'خلیج توقف اتوبوس ۲ نقطه‌ای'
                : kind === 'parking_bay'
                ? 'خلیج عقب‌نشینی پارک ۲ نقطه‌ای'
                : 'برش / تغییر رفوژ';
            showToast(`حالت ${lbl}: روی نقطه ۱ و سپس نقطه ۲ روی همین معبر کلیک کنید`);
          }}
          drawingPolygonBuildingId={drawingPolygonBuildingId}
          onToggleDrawPolygon={(bid) => {
            setDrawingPolygonBuildingId((cur) => {
              if (cur === bid) {
                showToast("رسم چندضلعی کاربری پایان یافت");
                return null;
              }
              updateNetwork((d) => {
                const tb = d.buildings[bid];
                if (tb) tb.polygonPoints = [];
              });
              showToast("روی نقشه کلیک کنید تا رئوس چندضلعی ثبت شوند (راست‌کلیک: اتمام)");
              return bid;
            });
          }}
          onOpenCurveEditor={(edgeId) => {
            setSelectedEdgeId(edgeId);
            setTool('geometry');
            setPrecisionTab('corner_curve');
            showToast('تب «انحنا/گوشه» باز شد — تغییر عرض ۲ نقطه‌ای، برش رفوژ و قفل مماس آماده است');
          }}
          onOpenExecPlan={() => setExecPlanOpen(true)}
          onClose={() => {
            setSelectedEdgeId(null);
            setSelectedBuildingId(null);
            setSelectedInjectorId(null);
            setSelectedUTurn(null);
          }}
        />
      )}

      {/* Signal Phase & Connection Editor (suppressed in precision CAD geometry mode) */}
      {selectedNodeId && !designSession && tool !== 'geometry' && (
        <SignalEditor
          net={currentNet}
          nodeId={selectedNodeId}
          nodeMetrics={metrics.nodeMetrics[selectedNodeId]}
          onUpdateNetwork={updateNetwork}
          onJumpToPhase={(nodeId, phaseIdx) => {
            engineRef.current?.forceJumpToPhase(nodeId, phaseIdx);
          }}
          onApplyUpgrade={(kind, nodeId) => {
            applyUpgrade(kind, nodeId);
          }}
          onClose={() => setSelectedNodeId(null)}
        />
      )}

      {/* Parametric Service Road / Bypass Designer */}
      {designSession && (
        <ServiceRoadDesigner
          kind={designSession.kind}
          isEditing={Boolean(designSession.editGroupId)}
          serviceSpec={designSession.serviceSpec}
          bypassSpec={designSession.bypassSpec}
          servicePlan={activeServicePlan}
          bypassPlan={activeBypassPlan}
          pickingBypassPoint={pickingBypassPoint}
          onStartPickBypassPoint={setPickingBypassPoint}
          pickingServicePoint={pickingServicePoint}
          onStartPickServicePoint={setPickingServicePoint}
          onChangeServiceSpec={(next) =>
            setDesignSession((s) => (s ? { ...s, serviceSpec: next } : null))
          }
          onChangeBypassSpec={(next) =>
            setDesignSession((s) => (s ? { ...s, bypassSpec: next } : null))
          }
          onApply={handleApplyDesignSession}
          onDeleteGroup={
            designSession.editGroupId
              ? () => handleDeleteEngineeringGroup(designSession.editGroupId!)
              : undefined
          }
          onClose={() => {
            setDesignSession(null);
            setPickingBypassPoint(null);
            setPickingServicePoint(null);
          }}
        />
      )}

      {/* Analytics Drawer */}
      {showAnalytics && (
        <AnalyticsDrawer
          net={currentNet}
          selectedEdgeId={selectedEdgeId}
          onUpdateNetwork={updateNetwork}
          metrics={metrics}
          baseline={baseline}
          onCaptureBaseline={() => {
            setBaseline({
              label: `پایه (${new Date().toLocaleTimeString('fa-IR')})`,
              timestamp: Date.now(),
              avgSpeedKmh: metrics.avgSpeedKmh,
              avgDelaySec: metrics.avgDelaySec,
              maxQueue: metrics.maxQueue,
              throughputPerHour: metrics.throughputPerHour,
              congestionIndex: metrics.congestionIndex,
              overallLos: metrics.overallLos,
              fuelLitersPerHour: metrics.fuelLitersPerHour,
              co2KgPerHour: metrics.co2KgPerHour,
              totalBudget: metrics.totalBudget,
            });
            showToast('آمار پایه ثبت شد — اکنون تغییرات را مقایسه کنید');
          }}
          onClearBaseline={() => setBaseline(null)}
          onFocusPoint={(x, y, nodeId) => {
            targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.15) };
            if (nodeId) setSelectedNodeId(nodeId);
          }}
          onClose={() => setShowAnalytics(false)}
        />
      )}

      {/* Layers & Real OSM / GIS Data Panel */}
      {showLayers && (
        <LayersPanel
          net={currentNet}
          metrics={metrics}
          colorMode={view.colorMode}
          onChangeColorMode={(m) => setView((v) => ({ ...v, colorMode: m }))}
          activeDrawLayerId={activeDrawLayerId}
          onSetDrawLayerId={setActiveDrawLayerId}
          onEnsureSpecializedLayers={() => {
            updateNetwork((d) => {
              ensureSpecializedLayers(d);
            });
            showToast('۱۸ لایه تخصصی (مترو، BRT، اتوبوس، میدل‌باس، ون، تاکسی، سرعت‌گیر، دوربین، تابلو، چراغ، تأسیسات، GIS و ترافیک زنده) اضافه شدند');
          }}
          onUpdateNetwork={updateNetwork}
          onFocusPoint={(x, y) => {
            targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 0.95) };
          }}
          onToast={showToast}
          onRequestNavMapPick={(role) => {
            setNavPickRole(role);
            showToast(
              role === 'origin'
                ? 'روی نقشه کلیک کنید تا مبدأ انتخاب شود'
                : role === 'waypoint'
                ? 'روی نقشه کلیک کنید تا نقطه میانی انتخاب شود'
                : 'روی نقشه کلیک کنید تا مقصد انتخاب شود'
            );
          }}
          navPickRole={navPickRole}
          pickedNavPoint={pickedNavPoint}
          onRequestTransitPick={(kind) => {
            setTransitPickKind(kind);
            if (kind) {
              showToast(
                kind === 'waypoint'
                  ? 'روی خیابان‌ها کلیک کنید: اول مبدأ، بعد نقاط میانی، آخر مقصد'
                  : kind === 'stop'
                  ? 'روی مسیر خط کلیک کنید تا ایستگاه اضافه شود'
                  : 'روی نقشه کلیک کنید تا ایستگاه شارژ اضافه شود'
              );
            }
          }}
          transitPickKind={transitPickKind}
          pickedTransitPoint={pickedTransitPoint}
          onOpenDriverNav={() => setShowDriverNav(true)}
          onStartBlackspotPick={() => { setShowLayers(false); startMapDraw('blackspot'); }}
          onApplyCalibratedDemand={(mult) => {
            setDemandPreset('custom');
            setDemandMultiplier(mult);
            engineRef.current!.demandPreset = 'custom';
            engineRef.current!.demandMultiplier = mult;
            showToast(`ضریب تقاضای شبیه‌ساز با داده GPS Probe به ×${mult.toFixed(2)} کالیبره شد`);
          }}
          onUpdateLayer={(id, patch) => {
            updateNetwork((d) => {
              const l = d.layers?.[id];
              if (l) Object.assign(l, patch);
            }, false);
          }}
          onAddLayer={(name, color) => {
            const id = uid('layer');
            updateNetwork((d) => {
              if (!d.layers) d.layers = {};
              d.layers[id] = {
                id,
                name,
                color,
                visible: true,
                activeInSim: true,
                opacity: 1,
              };
            });
            setActiveDrawLayerId(id);
            showToast(`لایه «${name}» افزوده شد`);
          }}
          onDeleteLayer={(id) => {
            updateNetwork((d) => {
              if (d.layers) delete d.layers[id];
            });
            if (activeDrawLayerId === id) setActiveDrawLayerId('');
          }}
          onLoadOfflineDataset={handleLoadOfflineDataset}
          onFetchOsm={async (bbox: OsmBBox, detail: OsmRoadDetail) => {
            setOsmLoading(true);
            setOsmError(null);
            setOsmStatus('در حال دریافت نقشه واقعی از OpenStreetMap…');
            try {
              const res = await fetchShirazFromOverpass(bbox, detail);
              await saveCustomNetworkToCache(res.net);
              loadScenario('shiraz_osm_custom', res.net);
              setOsmStatus(`دریافت شد: ${res.stats.edges} معبر`);
              showToast(`نقشه OSM بارگذاری شد (${res.stats.edges} معبر)`);
            } catch (err) {
              setOsmError(err instanceof Error ? err.message : 'خطا در دریافت OSM');
              setOsmStatus(null);
            } finally {
              setOsmLoading(false);
            }
          }}
          onImportGisFile={(filename, text) => {
            try {
              const ctx = { terrain: currentNet.terrain, labels: currentNet.labels };
              const res = filename.toLowerCase().endsWith('.osm') || text.trimStart().startsWith('<')
                ? importRoadsFromOsmXml(text, ctx)
                : importRoadsFromGeoJSON(text, ctx);
              loadScenario('shiraz_gis_custom', res.net);
              showToast(`فایل ${filename} وارد شد (${res.stats.edges} معبر)`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'خطا در خواندن فایل GIS', 'warn');
            }
          }}
          getViewportBBox={() => {
            const rect = canvasRef.current?.getBoundingClientRect();
            const cw = rect?.width ?? 1200;
            const ch = rect?.height ?? 720;
            const cam = cameraRef.current;
            const z = Math.max(0.05, cam.zoom);
            const nw = worldToLatLon(cam.x - cw / (2 * z), cam.y - ch / (2 * z));
            const se = worldToLatLon(cam.x + cw / (2 * z), cam.y + ch / (2 * z));
            return {
              id: 'viewport',
              label: 'محدوده فعلی نقشه',
              description: 'محدودهٔ دیده‌شده روی صفحه',
              south: Math.min(nw.lat, se.lat),
              north: Math.max(nw.lat, se.lat),
              west: Math.min(nw.lon, se.lon),
              east: Math.max(nw.lon, se.lon),
            };
          }}
          osmLoading={osmLoading}
          osmStatus={osmStatus}
          osmError={osmError}
          onClose={() => setShowLayers(false)}
        />
      )}

      {/* Tangent-lock & match-previous-width floating bar during road drawing */}
      {tool === 'road' && (
        <div
          dir="rtl"
          className="fixed bottom-32 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 backdrop-blur border border-black/10 shadow-lg text-xs"
        >
          <button
            onClick={() => setMatchPrevWidth((v) => !v)}
            className={`px-2.5 py-1 rounded-full font-bold transition ${
              matchPrevWidth
                ? 'bg-sky-600 text-white'
                : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
            }`}
          >
            {matchPrevWidth ? '✓ هم‌عرض معبر قبلی فعال' : 'هم‌عرض معبر قبلی خاموش'}
          </button>
          <button
            onClick={() => setTangentLock((v) => !v)}
            className={`px-2.5 py-1 rounded-full font-bold transition ${
              tangentLock
                ? 'bg-emerald-600 text-white'
                : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
            }`}
          >
            {tangentLock ? '✓ قفل مماس G¹ فعال (T)' : 'قفل مماس خاموش (T)'}
          </button>
          <span className="text-[10px] text-neutral-500 hidden md:inline">
            عرض، لاین‌ها و رفوژ از معبر متصل کپی می‌شود · در نوار پایین قابل تغییر دقیق است
          </span>
        </div>
      )}

      {/* Phase BU: Lazy-loaded heavy modals wrapped in single Suspense boundary for fast mobile load */}
      <Suspense fallback={null}>
      {/* Printable Contractor Execution Plan Sheet (A3 / A4 PDF, SVG, DXF, CSV) */}
      {execPlanOpen && (() => {
        const rect = canvasRef.current?.getBoundingClientRect();
        const cw = rect?.width ?? 1200;
        const ch = rect?.height ?? 720;
        const cam = cameraRef.current;
        const z = Math.max(0.05, cam.zoom);
        const bb = {
          minX: cam.x - cw / (2 * z),
          maxX: cam.x + cw / (2 * z),
          minY: cam.y - ch / (2 * z),
          maxY: cam.y + ch / (2 * z),
        };
        return (
          <ExecPlanModal
            net={currentNet}
            bbox={bb}
            onClose={() => setExecPlanOpen(false)}
            onNotify={showToast}
            onPushClosures={(events) => {
              updateNetwork((d) => {
                const existing = new Set((d.scheduledEvents ?? []).map((x) => x.id));
                const fresh = events.filter((ev) => !existing.has(ev.id));
                d.scheduledEvents = [...(d.scheduledEvents ?? []), ...fresh];
              }, true);
            }}
          />
        );
      })()}

      {/* Shared 1-Click Driver Navigator Modal (also accessible from Layers panel) */}
      <DriverNavigatorModal
        open={showDriverNav}
        onClose={() => setShowDriverNav(false)}
        net={currentNet}
        onUpdateNetwork={updateNetwork}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 0.95) };
        }}
        onToast={showToast}
        onRequestMapPick={(role) => {
          setNavPickRole(role);
          showToast(
            role === 'origin'
              ? 'روی نقشه کلیک کنید تا مبدأ انتخاب شود'
              : role === 'waypoint'
              ? 'روی نقشه کلیک کنید تا نقطه میانی انتخاب شود'
              : role === 'approx'
              ? 'روی نقشه کلیک کنید تا موقعیت تقریبی فعلی شما ثبت شود'
              : 'روی نقشه کلیک کنید تا مقصد انتخاب شود'
          );
        }}
        mapPickActive={Boolean(navPickRole)}
        pickedPoint={pickedNavPoint}
        onApplyCalibratedDemand={(mult) => {
          setDemandPreset('custom');
          setDemandMultiplier(mult);
          engineRef.current!.demandPreset = 'custom';
          engineRef.current!.demandMultiplier = mult;
          showToast(`ضریب تقاضای شبیه‌ساز با داده GPS Probe به ×${mult.toFixed(2)} کالیبره شد`);
        }}
      />

      {/* Phase AD: Fleet Permits, Transit Line Inspectors & Freight Pull-Over / Online Inquiry */}
      <ComplianceInspectorModal
        open={showCompliance}
        onClose={() => setShowCompliance(false)}
        onStartFreightZoneDraw={() => startMapDraw('freight_zone')}
        net={currentNet}
        getVehicles={() => engineRef.current?.vehicles ?? []}
        onUpdateNetwork={updateNetwork}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.05) };
        }}
        onToast={showToast}
      />

      {/* Phase AG: Municipal Governance (8+1 Roles RBAC, Editable CityPack, Multi-Source Crashes & Isolated ANPR Watch) */}
      <GovernanceCenterModal
        open={showGovernance}
        onClose={() => setShowGovernance(false)}
        net={currentNet}
        selectedEdgeId={selectedEdgeId}
        onUpdateNetwork={updateNetwork}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.05) };
        }}
        onToast={showToast}
      />

      {/* Phase AH: Stacked Hazard Matrix, Underpass Water Depth, A/B Diff Change Cards & BPR Peak Calibration */}
      <OperationsLabModal
        open={showOpsLab}
        onClose={() => setShowOpsLab(false)}
        net={currentNet}
        selectedEdgeId={selectedEdgeId}
        onUpdateNetwork={updateNetwork}
        onApplyPeakMultiplier={(mult) => {
          setDemandPreset('custom');
          setDemandMultiplier(mult);
          engineRef.current!.demandPreset = 'custom';
          engineRef.current!.demandMultiplier = mult;
        }}
        onFocusEdge={(eid) => {
          const e = currentNet.edges[eid];
          if (!e) return;
          const a = currentNet.nodes[e.fromNodeId];
          const b = currentNet.nodes[e.toNodeId];
          if (a && b) {
            targetCameraRef.current = {
              x: (a.x + b.x) / 2,
              y: (a.y + b.y) / 2,
              zoom: Math.max(cameraRef.current.zoom, 1.0),
            };
          }
          setSelectedEdgeId(eid);
        }}
        onToast={showToast}
      />

      {/* Phase AI: Floating Contextual Action Bar when a road edge is selected */}
      {selectedEdgeId && (
        <ContextualEdgeBar
          net={currentNet}
          edgeId={selectedEdgeId}
          onUpdateNetwork={updateNetwork}
          onOpenTisOnEdge={(eid) => {
            setSelectedEdgeId(eid);
            setTisFinanceTab('tis');
            setShowTisFinance(true);
          }}
          onOpenOpsLab={() => setShowOpsLab(true)}
          onOpenGradeLoops={() => setShowGradeLoops(true)}
          onClearSelection={() => setSelectedEdgeId(null)}
          onToast={showToast}
        />
      )}

      {/* Phase AI: TIS Before/After Traffic-Generating Land Uses & Freight Permit Payment/Reconciliation */}
      <TisAndFinanceModal
        open={showTisFinance}
        initialTab={tisFinanceTab}
        onClose={() => setShowTisFinance(false)}
        net={currentNet}
        selectedEdgeId={selectedEdgeId}
        onUpdateNetwork={updateNetwork}
        onToast={showToast}
      />

      {/* Phase AL: Technical Inspection Centers, Fuel/CNG/EV Stations, Park & Ride, WIM Scales & EMS */}
      <FacilitiesModal
        open={showFacilities}
        onClose={() => setShowFacilities(false)}
        net={currentNet}
        selectedEdgeId={selectedEdgeId}
        onUpdateNetwork={updateNetwork}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.05) };
        }}
        onRequestPickLocation={(kind, name) => {
          setFacilityPickSpec({ kind, name });
          showToast('روی نقطه دلخواه در نقشه کلیک کنید تا مرکز جانمایی شود');
        }}
        onToast={showToast}
      />

      {/* Phase AP: X-Ray Elevation Focus Pill Bar (underpass -1 / at-grade 0 / overpass +1 / +2) */}
      <div
        dir="rtl"
        className="fixed bottom-3 right-2 sm:bottom-4 sm:right-4 z-20 flex items-center gap-0.5 max-w-[calc(100vw-1rem)] overflow-x-auto rounded-xl bg-white/95 backdrop-blur border border-slate-200 shadow-lg p-1 text-[10px] font-bold"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        title="فیلتر تراز (X-Ray): سایر ترازها کم‌رنگ می‌شوند تا کلیک و ویرایش زیرگذر/روگذر ساده باشد"
      >
        <span className="px-1.5 text-slate-500">تراز:</span>
        {(
          [
            { id: 'all', label: 'همه' },
            { id: -1, label: 'زیرگذر -۱' },
            { id: 0, label: 'سطح ۰' },
            { id: 1, label: 'روگذر +۱' },
            { id: 2, label: 'طبقه +۲' },
          ] as Array<{ id: ElevationLevel | 'all'; label: string }>
        ).map((lv) => {
          const active = (view.elevationFocus ?? 'all') === lv.id;
          return (
            <button
              key={String(lv.id)}
              onClick={() => setView((prev) => ({ ...prev, elevationFocus: lv.id }))}
              className={`px-2 py-1 rounded-lg transition ${
                active
                  ? 'bg-violet-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {lv.label}
            </button>
          );
        })}
      </div>

      {/* Phase AP: Underpass / Overpass / Tunnel / Bridge Loops + Printable Execution Plan */}
      <GradeLoopsModal
        open={showGradeLoops}
        onClose={() => {
          gradeLoopPreviewRef.current = null;
          setShowGradeLoops(false);
        }}
        net={currentNet}
        selectedEdgeId={selectedEdgeId}
        onUpdateNetwork={updateNetwork}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.05) };
        }}
        onPreviewChange={(p) => {
          gradeLoopPreviewRef.current = p;
        }}
        onToast={showToast}
      />

      {/* Phase AT: Actionable Security Audit Logs, Admin User Edit & Self-Service Password Recovery */}
      <SecurityAdminModal
        open={showSecurityAdmin}
        onClose={() => setShowSecurityAdmin(false)}
        net={currentNet}
        onToast={showToast}
      />

      {/* Phase AU: Multi-Portal Switcher (No-Login Citizen Navigator vs Isolated Org Portals) */}
      <PortalEntryModal
        open={showPortalEntry}
        onClose={() => setShowPortalEntry(false)}
        net={currentNet}
        onUpdateNetwork={updateNetwork}
        onOpenNavigatorGuest={() => setShowDriverNav(true)}
        onOpenFacilitiesGuest={() => setShowFacilities(true)}
        onOpenGovernance={() => setShowGovernance(true)}
        onOpenCompliance={() => setShowCompliance(true)}
        onOpenGradeLoops={() => setShowGradeLoops(true)}
        onOpenSecurityAdmin={() => setShowSecurityAdmin(true)}
        onOpenPricingAcademic={() => setShowPricingAcademic(true)}
        onToast={showToast}
      />

      {/* Phase AV: Dynamic Pricing, Rate Limit Admin, Academic Portal & Offline Queue/SHP */}
      <PricingAndAcademicModal
        open={showPricingAcademic}
        onClose={() => setShowPricingAcademic(false)}
        net={currentNet}
        onUpdateNetwork={updateNetwork}
        onToast={showToast}
      />

      {/* Phase BB: Urban Friction (Street Vendors, Repair Shops, Clinic Double-Parking & Alley Gates) */}
      <UrbanFrictionModal
        open={showUrbanFriction}
        onClose={() => setShowUrbanFriction(false)}
        net={currentNet}
        emergencyDelaySec={engineRef.current?.emergencyDelaySec ?? 0}
        onRequestPickParkingPoint={() => {
          setShowUrbanFriction(false);
          setParkingPickMode(true);
          showToast('روی نقشه کلیک کنید تا محل دقیق پارکینگ ثبت شود (راست‌کلیک: لغو)');
        }}
        pickedParkingPoint={pickedParkingPoint}
        onClearPickedParkingPoint={() => setPickedParkingPoint(null)}
        onUpdateNetwork={updateNetwork}
        onFocusEdge={(eid) => {
          const e = currentNet.edges[eid];
          if (!e) return;
          const a = currentNet.nodes[e.fromNodeId];
          const b = currentNet.nodes[e.toNodeId];
          if (a && b) {
            targetCameraRef.current = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zoom: Math.max(cameraRef.current.zoom, 1.05) };
          }
        }}
        onSpawnEmergency={(kind, eid) => {
          const ok = engineRef.current?.spawnEmergencyVehicle(kind, eid);
          if (ok) {
            if (eid) {
              const e = currentNet.edges[eid];
              const a = e && currentNet.nodes[e.fromNodeId];
              const b = e && currentNet.nodes[e.toNodeId];
              if (a && b) {
                targetCameraRef.current = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zoom: Math.max(cameraRef.current.zoom, 1.05) };
              }
            }
            showToast(kind === 'ambulance' ? '🚑 آمبولانس برای تست انسداد روی معبر اعزام شد' : '🚒 خودروی آتش‌نشانی برای تست تأخیر گیت اعزام شد');
            setShowUrbanFriction(false);
          } else {
            showToast('معبر برای اعزام خودروی امدادی پر یا نامعتبر است', 'warn');
          }
        }}
        onToast={showToast}
      />
      </Suspense>

      {showProcessCatalog && (
        <div dir="rtl" style={{ zIndex: PROCESS_CATALOG_Z_INDEX }} className="fixed inset-0 bg-slate-950/70 flex items-stretch sm:items-center justify-center sm:p-3" role="dialog" aria-modal="true" aria-labelledby="process-catalog-title" onKeyDown={e => { if (e.key === 'Escape') setShowProcessCatalog(false); }}>
          <div className="w-full sm:max-w-5xl h-[100dvh] sm:h-[90dvh] bg-white sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <header className="shrink-0 bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-3 safe-top"><div><h2 id="process-catalog-title" className="font-extrabold">نقشه فرایندها و پرونده‌های نمونه</h2><p className="text-xs text-slate-200">آزمایشی · بدون داده واقعی</p></div><button autoFocus onClick={() => setShowProcessCatalog(false)} className="min-h-[44px] min-w-[44px] rounded-lg border px-3 font-bold">بستن</button></header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4"><Suspense fallback={<p>در حال بارگذاری…</p>}><ProcessCatalogDemo /></Suspense></div>
          </div>
        </div>
      )}

      {showFireResponse && (
        <div dir="rtl" className="fixed inset-0 z-[2000] bg-slate-950/70 flex items-stretch sm:items-center justify-center sm:p-3" role="dialog" aria-modal="true" aria-labelledby="fire-dialog-title" onKeyDown={(e) => { if (e.key === 'Escape') setShowFireResponse(false); }}>
          <div className="w-full sm:max-w-5xl h-[100dvh] sm:h-[90dvh] bg-white sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <header className="shrink-0 bg-rose-950 text-white px-4 py-3 flex items-center justify-between gap-3 safe-top">
              <div><h2 id="fire-dialog-title" className="font-extrabold">🚒 آتش‌نشانی و ایمنی</h2><p className="text-xs text-rose-100">محیط آزمایشی · اطلاعات ساختگی</p></div>
              <button autoFocus onClick={() => setShowFireResponse(false)} className="min-h-[44px] min-w-[44px] rounded-lg border border-rose-300 px-3 font-bold">بستن</button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
              <section className="mb-4 rounded-xl border-2 border-sky-700 bg-sky-50 p-3 space-y-3 text-sm" aria-label="انتخاب نقاط روی نقشه">
                <h3 className="font-extrabold">انتخاب موقعیت روی نقشه اصلی · آزمایشی</h3>
                <p>ابتدا نقشه را در محل مناسب تنظیم کنید؛ سپس دکمه انتخاب را بزنید و یک نقطه را لمس کنید. پس‌زمینه از CARTO و OpenStreetMap از طریق اینترنت بارگذاری می‌شود؛ محدوده مشاهده‌شده به ارائه‌دهنده نقشه ارسال می‌شود و ممکن است تصاویر در دسترس نباشند. مختصات تقریبی‌اند و مرز یا هویت ملک را تعیین نمی‌کنند.</p>
                {(['incident', 'property'] as const).map(kind => <div key={kind} className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-2">
                  <button className="min-h-[44px] rounded-lg bg-sky-800 px-3 text-white font-bold" onClick={() => { setView(prev => ({ ...prev, showOsmUnderlay: true, osmOpacity: 0.85 })); setShowFireResponse(false); setFireMapPick(kind); }}>{kind === 'incident' ? 'انتخاب نقطه حادثه روی نقشه' : 'انتخاب نقطه ملک روی نقشه'}</button>
                  <span>{fireMapPoints[kind] ? `عرض ${fireMapPoints[kind]!.lat.toFixed(6)}، طول ${fireMapPoints[kind]!.lon.toFixed(6)}` : 'انتخاب نشده'}</span>
                  {fireMapPoints[kind] && <button className="min-h-[44px] rounded-lg border px-3" onClick={() => setFireMapPoints(prev => ({ ...prev, [kind]: undefined }))}>پاک کردن</button>}
                </div>)}
                <p className="font-bold text-amber-950">هیچ پلاک ثبتی، ساختمان مجاور یا پلان واقعی شناسایی یا بررسی نمی‌شود. ماکت پایین مستقل و ساختگی است و به نقاط انتخاب‌شده ارتباط ندارد؛ برای عملیات استفاده نشود. اطلاعات فقط تا زمان باز بودن صفحه در حافظه است.</p>
              </section>
              <Suspense fallback={<p>در حال بارگذاری…</p>}>

                <FireResponseTab net={currentNet} edgeIds={Object.keys(currentNet.edges)} onToast={showToast} onSpawnEmergency={(kind, eid) => {
                  const ok = engineRef.current?.spawnEmergencyVehicle(kind, eid);
                  showToast(ok ? 'خودروی امدادی در شبیه‌ساز اعزام شد' : 'معبر برای اعزام آزمایشی پر یا نامعتبر است', ok ? 'ok' : 'warn');
                }} />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Phase AI: Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={showPalette}
        onClose={() => setShowPalette(false)}
        net={currentNet}
        onFocusPoint={(x, y) => {
          targetCameraRef.current = { x, y, zoom: Math.max(cameraRef.current.zoom, 1.05) };
        }}
        onFocusEdge={(eid) => {
          const e = currentNet.edges[eid];
          if (!e) return;
          const a = currentNet.nodes[e.fromNodeId];
          const b = currentNet.nodes[e.toNodeId];
          if (a && b) {
            targetCameraRef.current = {
              x: (a.x + b.x) / 2,
              y: (a.y + b.y) / 2,
              zoom: Math.max(cameraRef.current.zoom, 1.0),
            };
          }
          setSelectedEdgeId(eid);
        }}
        actions={[
          { id: 'act_gov', label: 'مرکز راهبری معاونت و نقش‌ها (CityPack)', group: 'دستور سریع', onRun: () => setShowGovernance(true) },
          { id: 'act_ops', label: 'آزمایشگاه بحران، آب‌گرفتگی و کارت A/B', group: 'دستور سریع', onRun: () => setShowOpsLab(true) },
          { id: 'act_comp', label: 'پایش پروانه دیجیتال و بازرسان بار', group: 'دستور سریع', onRun: () => setShowCompliance(true) },
          { id: 'act_tis', label: 'مطالعه ترافیک‌زایی (TIS قبل/بعد)', group: 'دستور سریع', onRun: () => { setTisFinanceTab('tis'); setShowTisFinance(true); } },
          { id: 'act_pay', label: 'پرداخت، تمدید و تسویه مجوزهای بار', group: 'دستور سریع', onRun: () => { setTisFinanceTab('finance'); setShowTisFinance(true); } },
          { id: 'act_fac', label: 'مراکز معاینه فنی، جایگاه سوخت، CNG، EV و WIM', group: 'دستور سریع', onRun: () => setShowFacilities(true) },
          { id: 'act_loops', label: 'لوپ، رمپ و سازه‌های زیرگذر/روگذر/تونل/پل + پلان اجرایی', group: 'دستور سریع', onRun: () => setShowGradeLoops(true) },
          { id: 'act_sec', label: 'امنیت، لاگ‌های قابل اقدام، کاربران و بازیابی رمز', group: 'دستور سریع', onRun: () => setShowSecurityAdmin(true) },
          { id: 'act_portal', label: 'انتخاب درگاه (مسیریاب عمومی بدون ورود / ورود سازمانی)', group: 'دستور سریع', onRun: () => setShowPortalEntry(true) },
          { id: 'act_pricing', label: 'نرخ‌گذاری مدیر، پورتال دانشگاهی، Rate Limit و SHP/آفلاین', group: 'دستور سریع', onRun: () => setShowPricingAcademic(true) },
          { id: 'act_process_catalog', label: 'نقشه فرایندها و پرونده‌های نمونه', group: 'دستور سریع', onRun: () => setShowProcessCatalog(true) },
          { id: 'act_fire', label: 'آتش‌نشانی و ایمنی · اطفاء حریق و X-Ray', group: 'دستور سریع', onRun: () => setShowFireResponse(true) },
          { id: 'act_friction', label: 'مدیریت سد معبر، اشغال پیاده‌راه، پارک دوبل درمانی و گیت کوچه‌ها', group: 'دستور سریع', onRun: () => setShowUrbanFriction(true) },
          { id: 'act_draw_fz', label: 'رسم محدوده ممنوعیت بار (Freight Zone) روی نقشه', group: 'دستور سریع', onRun: () => startMapDraw('freight_zone') },
          { id: 'act_draw_bs', label: 'ثبت نقطه حادثه‌خیز (Blackspot) با کلیک روی نقشه', group: 'دستور سریع', onRun: () => startMapDraw('blackspot') },
          { id: 'act_draw_ap', label: 'رسم مسیر دوچرخه / پیاده (Active Path) روی نقشه', group: 'دستور سریع', onRun: () => startMapDraw('active_path') },
          { id: 'act_layers', label: 'باز/بستن پنل لایه‌ها', group: 'دستور سریع', onRun: () => setShowLayers((v) => !v) },
        ]}
      />

      {/* Help Modal */}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}

      {/* Phase AX: Touch Long-Press Context Menu */}
      {longPressMenu && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[1400] bg-transparent"
          onClick={() => setLongPressMenu(null)}
        >
          <div
            className="fixed w-56 rounded-2xl bg-white/98 backdrop-blur-md border border-slate-300 shadow-2xl p-1.5 space-y-1 text-xs"
            style={{
              left: Math.max(8, Math.min(window.innerWidth - 232, longPressMenu.sx - 112)),
              top: Math.max(64, Math.min(window.innerHeight - 250, longPressMenu.sy - 12)),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-500 border-b border-slate-100 truncate">
              {longPressMenu.edgeLabel
                ? `معبر: ${longPressMenu.edgeLabel}`
                : longPressMenu.nodeId
                ? `گره: ${longPressMenu.nodeId}`
                : `مختصات (${Math.round(longPressMenu.wx)}, ${Math.round(longPressMenu.wy)})`}
            </div>
            {longPressMenu.edgeId && (
              <>
                <button
                  onClick={() => {
                    setSelectedEdgeId(longPressMenu.edgeId!);
                    setLongPressMenu(null);
                  }}
                  className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-slate-100 font-bold text-slate-800 min-h-[38px]"
                >
                  انتخاب و ویرایش معبر
                </button>
                <button
                  onClick={() => {
                    setSelectedEdgeId(longPressMenu.edgeId!);
                    setShowGradeLoops(true);
                    setLongPressMenu(null);
                  }}
                  className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-violet-50 font-bold text-violet-900 min-h-[38px]"
                >
                  افزودن لوپ / رمپ سازه
                </button>
              </>
            )}
            <button
              onClick={async () => {
                const payload = {
                  x: Math.round(longPressMenu.wx),
                  y: Math.round(longPressMenu.wy),
                  edgeId: longPressMenu.edgeId ?? '',
                  note: longPressMenu.edgeLabel ? `گزارش لمسی روی ${longPressMenu.edgeLabel}` : 'گزارش لمسی روی نقشه',
                };
                updateNetwork((d) => {
                  d.crowdReports = [
                    {
                      id: `cr_lp_${Date.now().toString(36)}`,
                      category: 'crash',
                      x: payload.x,
                      y: payload.y,
                      note: payload.note,
                      reporterId: 'mobile_touch',
                      createdAtMs: Date.now(),
                    },
                    ...(d.crowdReports ?? []),
                  ];
                }, false);
                if (!navigator.onLine) {
                  await enqueueOfflineItem('citizen_report', payload).catch(() => {});
                  showToast('آفلاین: گزارش در صف IndexedDB ذخیره شد');
                } else {
                  showToast('گزارش تصادف در این نقطه ثبت شد');
                }
                setLongPressMenu(null);
              }}
              className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-rose-50 font-bold text-rose-800 min-h-[38px]"
            >
              ثبت سریع گزارش تصادف / حادثه
            </button>
            <button
              onClick={() => {
                setShowDriverNav(true);
                setLongPressMenu(null);
              }}
              className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-emerald-50 font-bold text-emerald-900 min-h-[38px]"
            >
              باز کردن مسیریاب
            </button>
            <button
              onClick={async () => {
                await enqueueOfflineItem('inspection_log', {
                  x: Math.round(longPressMenu.wx),
                  y: Math.round(longPressMenu.wy),
                  edgeId: longPressMenu.edgeId ?? '',
                  note: 'نقطه بازرسی لمسی موبایل',
                }).catch(() => {});
                showToast('در صف آفلاین موبایل ذخیره شد');
                setLongPressMenu(null);
              }}
              className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-sky-50 font-bold text-sky-900 min-h-[38px]"
            >
              ذخیره نقطه در صف آفلاین
            </button>
            <button
              onClick={() => setLongPressMenu(null)}
              className="w-full text-center px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 text-[10.5px]"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {/* Graceful PWA Update Banner */}
      <SwUpdateBanner />

      {/* Live Toast */}
      {toast && (
        <div
          dir="rtl"
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full shadow-lg text-xs font-bold backdrop-blur border ${
            toast.tone === 'warn'
              ? 'bg-amber-50/95 text-amber-900 border-amber-300'
              : 'bg-[#1a1e21]/92 text-white border-white/10'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
