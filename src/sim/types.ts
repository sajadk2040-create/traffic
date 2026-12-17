import type { DrainageChannelSpec } from './drainageDesigner';
import type { EmergencyOverrideRecord } from './emergencyOverrides';
import type { ScheduledTrafficEvent } from './scheduledEvents';
import type { UrbanStructureAsset } from './urbanStructures';

export type ElevationLevel = -1 | 0 | 1 | 2;

export type RoadClass =
  | 'local'
  | 'collector'
  | 'arterial'
  | 'expressway'
  | 'service'
  | 'bypass'
  | 'ramp_off'
  | 'ramp_on'
  | 'ramp';

export type MedianStyle =
  | 'none'
  | 'double_yellow'
  | 'concrete'
  | 'boulevard_green'
  | 'curbed_wide';

export type NodeKind = 'junction' | 'roundabout' | 'end' | 'portal';

export type ControlType = 'none' | 'yield' | 'stop' | 'signal' | 'roundabout';

export type LandUseType =
  | 'residential_low'
  | 'residential_high'
  | 'commercial'
  | 'office_medical'
  | 'industrial'
  | 'parking_hub'
  | 'fuel_station'
  | 'school'
  | 'bakery'
  | 'hospital';

export type VehicleType =
  | 'sedan'
  | 'hatchback'
  | 'suv'
  | 'taxi'
  | 'motorcycle'
  | 'van'
  | 'bus'
  | 'truck'
  | 'ambulance'
  | 'fire';

export type DriverBehavior =
  | 'cautious'
  | 'normal'
  | 'impatient'
  | 'reckless'
  | 'rule_breaker';

export type ToolMode =
  | 'select'
  | 'road'
  | 'lane'
  | 'interchange'
  | 'geometry'
  | 'building'
  | 'injector'
  | 'bulldoze';

export type PrecisionToolTab = 'island' | 'dual_median' | 'corner_curve' | 'draw';

export type InterchangeTool =
  | 'roundabout'
  | 'diamond'
  | 'stack'
  | 'slip'
  | 'uturn'
  | 'service_road'
  | 'bypass';

export type DemandPreset = 'morning' | 'midday' | 'evening' | 'peak_crisis' | 'custom';

export type LosGrade = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export type ColorMode =
  | 'realistic'
  | 'by_layer'
  | 'by_class'
  | 'by_los'
  | 'by_elevation'
  | 'by_speed';

export interface NetworkLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  /** When false, ALL edges on this layer are excluded from routing, spawning, signals & KPIs */
  activeInSim: boolean;
  opacity: number;
  isDefault?: boolean;
  description?: string;
  /** Logical grouping in LayersPanel */
  group?: 'roads' | 'transit' | 'control' | 'utilities';
  /** Phase AH: prevents accidental edits/deletion/drawing while locked */
  locked?: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export type UTurnKind = 'median_cut' | 'loop' | 'signalized_cut' | 'jug_handle';
export type UTurnDirection = 'both' | 'fwd_to_bwd' | 'bwd_to_fwd';

export interface MedianSegment {
  id: string;
  /** Exact start station along edge in meters from fromNode */
  startM: number;
  /** Exact end station along edge in meters from fromNode */
  endM: number;
  /** Override median style inside [startM, endM] ('none' cuts/removes the median) */
  style: MedianStyle;
  /** Optional custom width in meters when style has physical width */
  width?: number;
  /** When true (and style is 'none' or 'double_yellow'), vehicles can make U-turns across this cut */
  allowUTurn?: boolean;
  /** Allowed turning direction across the median cut (defaults to 'both') */
  uturnDirection?: UTurnDirection;
  label?: string;
}

export interface UTurnOpening {
  id: string;
  /** Parametric position along parent edge [0.03 .. 0.97] */
  t: number;
  kind: UTurnKind;
  /** Which side for a loop / jug_handle (+1 right, -1 left) */
  side: 1 | -1;
  /** Allowed turning direction (defaults to 'both') */
  direction?: UTurnDirection;
  /** Exact opening gap length in the central median (meters, default 16m) */
  openingLength?: number;
  /** Exact carriageway width of the U-turn bay/lane (meters, default 4.5m) */
  laneWidth?: number;
  /** Exact outer turning loop radius (meters, default 14m, for loop/jug_handle) */
  loopRadius?: number;
  /** When true, U-turn is physically barricaded and excluded from sim */
  blocked?: boolean;
  label?: string;
}

export type RoadModifierKind =
  | 'widening'
  | 'sidewalk_convert'
  | 'bus_bay'
  | 'parking_bay'
  | 'narrowing';

export interface RoadSegmentModifier {
  id: string;
  kind: RoadModifierKind;
  side: 1 | -1 | 'both';
  /** Exact start station along edge in meters from fromNode */
  startM: number;
  /** Exact end station along edge in meters from fromNode */
  endM: number;
  /** Exact lateral width change in meters (positive = added width / setback) */
  extraWidth: number;
  /** Exact entry taper transition length in meters */
  taperInM: number;
  /** Exact exit taper transition length in meters */
  taperOutM: number;
  /** Original sidewalk width (m) when kind === 'sidewalk_convert' */
  sidewalkOrigWidth?: number;
  /** When true, this bay/zone is barricaded or closed */
  blocked?: boolean;
  label?: string;
  /** Phase AF: Shared bus-bay deduplication, reference counting & per-bay visual/size overrides */
  linkedStopIds?: string[];
  autoCreatedForTransit?: boolean;
  sizeSource?: 'default' | 'custom';
  lockSize?: boolean;
  fillColor?: string;
  borderColor?: string;
  dashColor?: string;
}

export interface LaneConnection {
  id: string;
  fromEdgeId: string;
  fromDir: 'fwd' | 'bwd';
  fromLane: number;
  toEdgeId: string;
  toDir: 'fwd' | 'bwd';
  toLane: number;
  turnType: 'right' | 'straight' | 'left' | 'uturn';
}

export interface SignalPhase {
  id: string;
  duration: number; // seconds
  yellowDuration: number; // seconds
  /** All-red clearance interval after yellow before next phase turns green (s) */
  allRedDuration?: number;
  /** Exclusive pedestrian crossing phase (all vehicle approaches held red) */
  pedestrianOnly?: boolean;
  /** Optional readable label (e.g., مستقیم شرق-غرب, چپ‌گرد شمال-جنوب, عبور عابر) */
  label?: string;
  greenConnectionIds: string[];
}

export interface SignalConfig {
  connections: LaneConnection[];
  phases: SignalPhase[];
  cycleOffset: number;
  adaptive: boolean;
}

export type CornerFilletMode = 'auto' | 'arc' | 'chamfer' | 'bezier';

export interface CornerFilletOverride {
  fromEdgeId: string;
  toEdgeId: string;
  /** Exact curb turning radius in meters (1 .. 60) */
  radiusM: number;
  /** Optional extra mouth flare / taper length in meters (0 .. 30) */
  flareM?: number;
  mode: CornerFilletMode;
}

export type ChannelIslandStyle =
  | 'empty'
  | 'paved'
  | 'green'
  | 'raised_curb'
  | 'hatched_gore'
  | 'removed';

export interface ChannelIsland {
  id: string;
  name?: string;
  source: 'detected' | 'custom_drawn';
  /** Boundary road edges when auto-detected from a closed road loop */
  boundaryEdgeIds?: string[];
  /** Exact world-space polygon vertices (editable / draggable / rotatable) */
  points: Point2D[];
  style: ChannelIslandStyle;
  /** Exact default corner rounding radius in meters (0 .. 25) */
  curbRadius: number;
  /** Optional per-vertex corner rounding radius overrides (index matches `points[i]`; undefined inherits `curbRadius`) */
  vertexRadii?: number[];
  /** Optional per-vertex corner shape override ('arc' rounded curve or 'chamfer' beveled straight cut) */
  vertexModes?: Array<'arc' | 'chamfer'>;
  /** Optional per-edge perpendicular bow/curve sagitta in meters (+ curves outward, - inward, 0 straight) */
  edgeSagittas?: number[];
  /** Exact inset/outset offset in meters (-10 .. 15; positive shrinks island inward) */
  setbackM: number;
  /** Exact rotation in degrees around centroid */
  rotationDeg: number;
  /** Directional scale factors */
  scaleX: number;
  scaleY: number;
  /** Stripe/chevron angle in degrees for hatched_gore style */
  hatchAngleDeg: number;
  elevation: ElevationLevel;
  /** Prevent vehicles from spawning/turning into the island zone */
  closedForVehicles?: boolean;
}

export interface DualMedianCut {
  id: string;
  startM: number;
  endM: number;
  style: MedianStyle;
  /** Skew/cut angle in degrees (-60 .. +60) */
  angleDeg?: number;
  allowUTurn: boolean;
  uturnDirection: UTurnDirection;
}

export interface DualMedianStrip {
  id: string;
  name?: string;
  sideAEdgeIds: string[];
  sideBEdgeIds: string[];
  style: MedianStyle;
  /** Optional exact target gap width (m) when shifting both carriageways symmetrically */
  gapWidthM?: number;
  /** 'auto_between' follows sampled curve gap; 'custom_poly' uses user-drawn vertices */
  shapeMode: 'auto_between' | 'custom_poly';
  customPoints?: Point2D[];
  /** Trim start/end along the parallel span (meters) */
  startOffsetM?: number;
  endOffsetM?: number;
  /** End-cap skew angle in degrees (-60 .. +60) */
  angleDeg?: number;
  /** Curvature/rounding factor for end-caps (0 .. 1) */
  curveTension?: number;
  /** Optional cuts / U-turn openings between two stations along the dual-median strip */
  cuts?: DualMedianCut[];
  elevation: ElevationLevel;
}

export interface RoadNode {
  id: string;
  x: number;
  y: number;
  elevation: ElevationLevel;
  kind: NodeKind;
  control: ControlType;
  roundaboutRadius?: number;
  roundaboutLanes?: number;
  /** When true on a roundabout node, signal metering regulates entry approaches! */
  roundaboutMetered?: boolean;
  signal?: SignalConfig;
  label?: string;
  /** Exact per-corner fillet radius & shape overrides between adjacent road arms */
  cornerFillets?: CornerFilletOverride[];
}

export interface VehicleMix {
  car: number;
  taxi: number;
  motorcycle: number;
  bus: number;
  truck: number;
}

export interface DriverMix {
  cautious: number;
  normal: number;
  impatient: number;
  reckless: number;
  rule_breaker: number;
}

export interface RoadWidthOverride {
  id: string;
  /** Exact start station along edge in meters from fromNode */
  startM: number;
  /** Exact end station along edge in meters from fromNode */
  endM: number;
  /** Delta width added to LEFT curb (+ widens left, - narrows left; 0 = left curb locked) */
  leftDeltaM: number;
  /** Delta width added to RIGHT curb (+ widens right, - narrows right; 0 = right curb locked) */
  rightDeltaM: number;
  /** Smooth transition taper length at startM (m) */
  taperInM: number;
  /** Smooth transition taper length at endM (m) */
  taperOutM: number;
  /** Contractor execution note (e.g. خط کندرو، ایستگاه اتوبوس، پارکینگ) */
  note?: string;
}

export type WorkZoneAnchor = 'right_curb' | 'left_curb' | 'center';
export type WorkZoneBarrierStyle = 'cones' | 'new_jersey' | 'scaffolding';

export interface RoadWorkZone {
  id: string;
  /** Exact start station along edge in meters from fromNode */
  startM: number;
  /** Exact end station along edge in meters from fromNode */
  endM: number;
  /** Reference curb/axis from which offsetFromAnchorM is measured */
  anchor: WorkZoneAnchor;
  /** Lateral offset from anchor into carriageway in meters (0 = flush against curb/axis) */
  offsetFromAnchorM: number;
  /** Exact blocked width in meters (e.g. 1.0m out of a 6.0m road!) */
  blockedWidthM: number;
  /** Entry cone/barrier taper length in meters */
  taperInM: number;
  /** Exit cone/barrier taper length in meters */
  taperOutM: number;
  barrier: WorkZoneBarrierStyle;
  enabled: boolean;
  label?: string;
}

export interface RoadCurbParking {
  id: string;
  side: 'right' | 'left' | 'both';
  /** Exact start station along edge in meters from fromNode */
  startM: number;
  /** Exact end station along edge in meters from fromNode */
  endM: number;
  /** Fraction of curb occupied by parked cars (0..1) */
  occupancy: number;
  /** Chance per second/pass for reckless drivers to double-park in the adjacent lane (0..1) */
  doubleParkRisk: number;
  enabled: boolean;
  label?: string;
}

export interface RoadEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  cx: number;
  cy: number;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  speedLimit: number;
  elevation: ElevationLevel;
  roadClass: RoadClass;
  name?: string;
  median: boolean;
  medianStyle?: MedianStyle;
  medianWidth?: number; // meters (2.4 .. 12)
  /** Localized median overrides / removals / U-turn cuts between two exact stations (meters) */
  medianSegments?: MedianSegment[];
  /** Exact two-point asymmetric width overrides (left/right delta in meters + tapers) */
  widthOverrides?: RoadWidthOverride[];
  uturns?: UTurnOpening[];
  noUTurn: boolean;
  busOnlyLane: boolean;
  spawnRateForward: number;
  spawnRateBackward: number;
  vehicleMix: VehicleMix;
  layerId?: string;
  /** Source metadata (e.g. OSM way id / real carriageway width in meters) */
  osmId?: string;
  /** Reference to a parametric ServiceRoad / Bypass engineering group for live editing & dimensioning */
  engineeringGroupId?: string;
  /** When true, this road / entrance / exit is physically barricaded and excluded from routing */
  closed?: boolean;
  /** Localized widening, sidewalk reallocation, bus bays, parking setbacks & bulb-outs */
  modifiers?: RoadSegmentModifier[];
  /** Temporary partial-width excavations / roadworks blocking a precise lateral slice of the carriageway */
  workZones?: RoadWorkZone[];
  /** Curbside parked vehicles occupying outer lanes (+ reckless double-parking risk in adjacent lane) */
  curbParking?: RoadCurbParking[];
  /** Pedestrian zebra crosswalks with optional signal protection & animated crossing flow */
  crosswalks?: RoadCrosswalk[];
  /** Imported OSM living_street / service alley — zoom-culled cleanly at far zoom */
  isAlley?: boolean;
  /** Phase B/C: speed bumps, speed cameras, traffic/detour signs */
  speedBumps?: RoadSpeedBump[];
  speedCameras?: RoadSpeedCamera[];
  trafficSigns?: RoadTrafficSign[];
  /** Phase BS: map-placed directional signs, solar cat's eyes, flexible cylinders, cones, convex mirrors & beacons */
  furnitureAssets?: RoadTrafficFurniture[];
  /** Phase E: parametric cross-section from shopfront to shopfront */
  crossSection?: StreetCrossSection;
  /** Phase E: explicit longitudinal grade override (otherwise auto-derived from node elevations) */
  gradeOverridePct?: number;
  /** Phase AP: explicit engineering structure kind (tunnel, underpass, bridge, overpass, portal ramp, underpass bypass) */
  structureKind?: StructureKind;
  /** Phase AP: vertical clearance height (m) — blocks over-height trucks/buses and reroutes them to surface bypass */
  clearanceM?: number;
  /** Phase AP: approach portal / retaining wall length (m) for tunnels & underpasses */
  portalLengthM?: number;
  /** Phase AP: total deck / apron width (m) including parapets for bridges & overpasses */
  deckWidthM?: number;
  /** Phase G: marks riverside bypass / floodway edges closed automatically during rain emergencies */
  isRiverbank?: boolean;
  /** True only while closed by the weather system so clearing rain restores original state */
  closedByWeather?: boolean;
  /** Phase H: segment-level plastic-separated BRT / bus-only lane with broken bollard gaps (e.g. Setad-Namazi) */
  busLaneSegments?: BusLaneSegment[];
  /** Phase I: road markings, cat eyes, reflective curbs, colored bump paint & ped guardrails */
  safetyFeatures?: RoadSafetyFeature[];
  /** Phase O: street lighting condition affecting night visibility, safety audit & BOQ estimation */
  lightingStatus?: 'good' | 'dim' | 'out' | 'missing';
  /** Pole spacing in meters (default 30m on arterials, 40m on collectors/local) */
  lightingPoleSpacingM?: number;
  /** Phase P: asphalt pavement distress records affecting vehicle speed, lateral dodging & BOQ */
  asphaltDistresses?: AsphaltDistressRecord[];
  /** Phase Q: clogged drainage grates & sightline obstructions (tree branches / billboards blocking signs) */
  infraDefects?: InfraDefectRecord[];
}

export type InfraDefectKind = "clogged_grate" | "tree_sign_block" | "billboard_block";

export const INFRA_DEFECT_META: Record<InfraDefectKind, { label: string; color: string }> = {
  clogged_grate: { label: "گرفتگی دریچه/کانیو آب‌رو", color: "#0284c7" },
  tree_sign_block: { label: "مانع دید شاخ‌وبرگ درخت مقابل تابلو/چراغ", color: "#15803d" },
  billboard_block: { label: "مانع دید بیلبورد/سازه تبلیغاتی", color: "#d97706" },
};

export interface InfraDefectRecord {
  id: string;
  kind: InfraDefectKind;
  stationM: number;
  resolved?: boolean;
  note?: string;
}

export type AsphaltDistressType =
  | "pothole"
  | "alligator_crack"
  | "rutting"
  | "utility_patch_sink"
  | "ravelling";

export const ASPHALT_DISTRESS_META: Record<
  AsphaltDistressType,
  { label: string; color: string; speedFactor: number; repairKind: "patch" | "resurface"; unitAreaM2: number }
> = {
  pothole: { label: "چاله عمیق آسفالت", color: "#1e293b", speedFactor: 0.45, repairKind: "patch", unitAreaM2: 4 },
  alligator_crack: { label: "ترک تمساحی", color: "#475569", speedFactor: 0.72, repairKind: "resurface", unitAreaM2: 28 },
  rutting: { label: "شیارافتادگی و موج آسفالت", color: "#78350f", speedFactor: 0.65, repairKind: "resurface", unitAreaM2: 36 },
  utility_patch_sink: { label: "نشست ترانشه حفاری", color: "#7f1d1d", speedFactor: 0.5, repairKind: "patch", unitAreaM2: 12 },
  ravelling: { label: "سنگ‌زدگی / پوسته‌شدن روکش", color: "#64748b", speedFactor: 0.85, repairKind: "resurface", unitAreaM2: 45 },
};

export interface AsphaltDistressRecord {
  id: string;
  type: AsphaltDistressType;
  startM: number;
  endM: number;
  laneIndex: number;
  severity: "low" | "medium" | "severe";
  areaM2: number;
  note?: string;
  repaired?: boolean;
}

export interface StreetLightFixture {
  id: string;
  code: string;
  edgeId?: string;
  x: number;
  y: number;
  status: "ok" | "flicker" | "out";
  wattage?: number;
  note?: string;
}

export interface CustomLayerFeature {
  id: string;
  layerId: string;
  geomType: 'point' | 'line' | 'polygon';
  name: string;
  points: Point2D[];
  note?: string;
  category?: string;
  sourceFormat?: 'manual' | 'geojson' | 'csv' | 'kml' | 'wkt';
  createdAt?: string;
}

export interface MaintenanceLogEntry {
  id: string;
  edgeId?: string;
  assetKind: 'pavement' | 'lighting' | 'drain' | 'sightline' | 'marking' | 'bollard' | 'other';
  status: 'reported' | 'inspected' | 'repaired';
  title: string;
  note?: string;
  photoRef?: string;
  createdAt: string;
}

export type CrowdReportCategory =
  | 'speed_cam'
  | 'traffic_cam'
  | 'police'
  | 'police_opposite'
  | 'calm_traffic'
  | 'heavy_traffic'
  | 'crash'
  | 'pothole'
  | 'speed_bump'
  | 'manhole'
  | 'street_vendor'
  | 'repair_sidewalk'
  | 'clinic_double_park'
  | 'alley_gate'
  | 'other';

export interface CrowdReportRecord {
  id: string;
  category: CrowdReportCategory;
  x: number;
  y: number;
  lat?: number;
  lon?: number;
  note?: string;
  reporterId: string;
  createdAtMs: number;
  upvotes?: number;
  downvotes?: number;
}

export interface NormalizedCrowdCluster {
  id: string;
  category: CrowdReportCategory;
  x: number;
  y: number;
  reportCount: number;
  uniqueReporters: number;
  confidencePct: number;
  consensus: 'unverified' | 'corroborated' | 'verified';
  lastSeenMs: number;
  notes: string[];
  promoted?: boolean;
}

export type TimeOfDayMode = 'day' | 'dusk' | 'night';

export interface BusLaneSegment {
  id: string;
  startM: number;
  endM: number;
  dir: 'fwd' | 'bwd' | 'both';
  /** 0 = outer curb lane, maxLanes - 1 = median lane (e.g. Setad-Namazi lane 3!) */
  laneIndex: number;
  hasPlasticSeparator: boolean;
  /** Station meters along the segment where bollards are broken so violators sneak in & dodge cameras */
  brokenGapStationsM: number[];
  /** true = bus-only exclusive; false = open to general traffic (e.g. 15 Khordad -> Setad) */
  exclusive: boolean;
  label?: string;
  /** Phase I: point-to-point ANPR catches violators even if they dodge out mid-segment! */
  anprPointToPoint?: boolean;
  /** Phase I: allows legal right-turn access inside final 30m when laneIndex === 0 */
  allowRightTurnAccess?: boolean;
}

export type CrashSeverity = 'fatal' | 'injury' | 'pdo';

export type CrashCause =
  | 'poor_lighting'
  | 'pedestrian_violation'
  | 'driver_inattention'
  | 'driver_fatigue'
  | 'excess_speed'
  | 'sharp_curve'
  | 'missing_speed_bump'
  | 'wet_road'
  | 'broken_bollard'
  | 'uncontrolled_access';

export const CRASH_CAUSE_META: Record<CrashCause, { label: string; recommendation: string }> = {
  poor_lighting: {
    label: 'نور ناکافی شبانه',
    recommendation: 'نصب پایه‌چراغ LED استاندارد، چشم‌گربه‌ای و شب‌نما کردن کانیو و جداکننده وسط',
  },
  pedestrian_violation: {
    label: 'تخلف / عبور غیرمجاز عابر پیاده',
    recommendation: 'نصب نرده عابر کنار معبر، اصلاح خط عابر و ایجاد پل یا چراغ عابر',
  },
  driver_inattention: {
    label: 'عدم دقت راننده',
    recommendation: 'خط‌کشی هشداری «آهسته»، نوار لرزاننده عرضی و پاک‌سازی دید تقاطع',
  },
  driver_fatigue: {
    label: 'خستگی و خواب‌آلودگی راننده',
    recommendation: 'نوار لرزاننده شانه‌ای، چشم‌گربه‌ای خط‌محور و تابلوی هشدار فاصله',
  },
  excess_speed: {
    label: 'سرعت غیرمجاز',
    recommendation: 'نصب دوربین سرعت میانگین، سرعت‌گیر استاندارد رنگی و کاهش عرض بصری لاین',
  },
  sharp_curve: {
    label: 'قوس / پیچ تند جاده',
    recommendation: 'نصب جهت‌نمای قوس (شورون)، خط‌کشی شب‌نما و تابلوی محدودیت سرعت قبل از پیچ',
  },
  missing_speed_bump: {
    label: 'نبود سرعت‌گیر / کاهنده سرعت',
    recommendation: 'احداث سرعت‌گیر آسفالتی رنگی یا برآمدگی عابر پیش از مدرسه و تقاطع',
  },
  wet_road: {
    label: 'لغزندگی / بارندگی',
    recommendation: 'اصلاح زهکشی و کانیو، آسفالت ضدلغزش و نصب تابلوی هشدار لغزندگی',
  },
  broken_bollard: {
    label: 'شکستگی جداکننده خط ویژه',
    recommendation: 'ترمیم جداکننده‌های پلاستیکی شکسته و فعال‌سازی دوربین ANPR بازه‌ای',
  },
  uncontrolled_access: {
    label: 'مراجعه غیرمجاز به کاربری ترافیک‌زا',
    recommendation: 'نصب نرده حائل کنار معبر و انتقال ورودی کاربری به معبر فرعی یا عقب‌نشینی',
  },
};

export type CrashSourceKind = 'police_official' | 'expert_field' | 'crowd_nav' | 'insurance_anon';
export type CrashCollisionType =
  | 'rear_end'
  | 'side_impact'
  | 'head_on'
  | 'pedestrian'
  | 'single_vehicle'
  | 'fixed_object';
export type CrashLightingKind = 'day' | 'dusk' | 'night_lit' | 'night_dark';

export interface BlackspotRecord {
  id: string;
  edgeId: string;
  stationM: number;
  x: number;
  y: number;
  severity: CrashSeverity;
  causes: CrashCause[];
  fatalCount: number;
  injuryCount: number;
  pdoCount: number;
  date?: string;
  note?: string;
  resolved?: boolean;
  /** Phase AG: Multi-source crash registry (official police vs. non-croquis crowd/expert/insurance) */
  source?: CrashSourceKind;
  sourceWeight?: number;
  hasCroquis?: boolean;
  caseCode?: string;
  estimatedDamageMillionToman?: number;
  weatherAtCrash?: WeatherCondition;
  lightingAtCrash?: CrashLightingKind;
  collisionType?: CrashCollisionType;
  direction?: 'fwd' | 'bwd' | 'unknown';
  occurredAtIso?: string;
  verified?: boolean;
  linkedReportIds?: string[];
  reportedByRole?: OrgRoleId;
  safetyTicketStatus?: 'none' | 'referred' | 'reviewed' | 'fixed';
}

export type RoadSafetyFeatureKind =
  | 'school_ahead_text'
  | 'slow_text'
  | 'cat_eyes'
  | 'reflective_median_curb'
  | 'reflective_side_curb'
  | 'ped_guardrail'
  | 'colored_bump_paint'
  | 'chevron_curve'
  | 'no_stopping_curb';

export const SAFETY_FEATURE_META: Record<RoadSafetyFeatureKind, { label: string; color: string }> = {
  school_ahead_text: { label: 'خط‌کشی «به مدرسه نزدیک می‌شوید»', color: '#eab308' },
  slow_text: { label: 'خط‌کشی هشداری «آهسته»', color: '#f59e0b' },
  cat_eyes: { label: 'چشم‌گربه‌ای شب‌نما', color: '#fde047' },
  reflective_median_curb: { label: 'شب‌نمای کانیو/جدول رفوژ وسط', color: '#38bdf8' },
  reflective_side_curb: { label: 'شب‌نمای جدول کنار معبر', color: '#facc15' },
  ped_guardrail: { label: 'نرده حائل عابر / جلوگیری از دسترسی غیرمجاز', color: '#475569' },
  colored_bump_paint: { label: 'خط‌کشی رنگی سرعت‌گیر آسفالتی', color: '#f97316' },
  chevron_curve: { label: 'علائم جهت‌نمای قوس / پیچ', color: '#ef4444' },
  no_stopping_curb: { label: 'خط‌کشی ممنوعیت توقف حاشیه (زرد دوبل)', color: '#eab308' },
};

export interface RoadSafetyFeature {
  id: string;
  kind: RoadSafetyFeatureKind;
  startM: number;
  endM: number;
  side: -1 | 0 | 1;
  enabled: boolean;
  note?: string;
}

export type ActivePathMode = 'bike_lane' | 'bike_protected' | 'ped_walkway' | 'ped_overpass';

export interface ActiveMobilityPath {
  id: string;
  name: string;
  mode: ActivePathMode;
  points: Point2D[];
  widthM: number;
  lightingOk: boolean;
  enabled: boolean;
}

export interface RoadIncident {
  id: string;
  edgeId: string;
  stationM: number;
  blockedLanes: number;
  severity: 'minor' | 'major';
  remainingSec: number;
  cause: 'rain' | 'speed' | 'manual';
  createdAt: number;
}

export interface WeatherBackupState {
  closedEdges: string[];
  closedUnderpassEdges?: string[];
  originalSpawnRates: Record<string, { fwd: number; bwd: number }>;
  originalVehicleMixes?: Record<string, VehicleMix>;
  originalSignalSplits?: Record<string, number[]>;
}

export type WeatherCondition = 'clear' | 'rain' | 'flood_curb';

export interface StreetCrossSection {
  sidewalkLeftM: number;
  bikeLaneLeftM: number;
  sidewalkRightM: number;
  bikeLaneRightM: number;
}

export type SpeedBumpStyle = 'plastic' | 'asphalt' | 'raised_table';

export interface RoadSpeedBump {
  id: string;
  stationM: number;
  style: SpeedBumpStyle;
  /** Target safe crossing speed in km/h (e.g., 15 plastic, 25 asphalt, 35 raised table) */
  targetSpeedKmh: number;
  widthM?: number;
  enabled: boolean;
}

export type SpeedCameraKind = 'spot' | 'average';

export interface RoadSpeedCamera {
  id: string;
  stationM: number;
  /** Enforcement limit in km/h */
  limitKmh: number;
  kind: SpeedCameraKind;
  /** Affects 'fwd', 'bwd', or 'both' */
  dir: 'fwd' | 'bwd' | 'both';
  /** Live violation counter incremented by Phase C physics */
  violationsLogged?: number;
  enabled: boolean;
}

export type TrafficSignKind = 'no_uturn' | 'oneway' | 'detour' | 'speed_limit' | 'stop' | 'school_zone' | 'tow_away';

export interface RoadTrafficSign {
  id: string;
  stationM: number;
  kind: TrafficSignKind;
  label?: string;
  side: 1 | -1;
  enabled: boolean;
}

/** Phase BS: Map-placed standalone directional signs, cones, flexible cylinders, solar cat's eyes & mirrors */
export type TrafficFurnitureKind =
  | 'directional_sign_overhead'
  | 'directional_sign_post'
  | 'convex_mirror'
  | 'cat_eyes_solar'
  | 'flexible_cylinder'
  | 'traffic_cone'
  | 'rubber_speed_hump'
  | 'rumble_strip_thermo'
  | 'solar_flashing_beacon';

export const TRAFFIC_FURNITURE_META: Record<
  TrafficFurnitureKind,
  { label: string; unit: 'عدد' | 'متر' | 'مترمربع'; defaultQty: number; defaultSide: -1 | 0 | 1 }
> = {
  directional_sign_overhead: { label: 'تابلو راهنمای مسیر دروازه‌ای/پرچمی', unit: 'مترمربع', defaultQty: 8, defaultSide: 0 },
  directional_sign_post: { label: 'تابلو راهنمای مسیر پایه‌دار', unit: 'مترمربع', defaultQty: 2, defaultSide: 1 },
  convex_mirror: { label: 'آینه محدب تقاطع/کوچه کم‌دید', unit: 'عدد', defaultQty: 1, defaultSide: 1 },
  cat_eyes_solar: { label: 'چشم‌گربه‌ای خورشیدی LED', unit: 'عدد', defaultQty: 12, defaultSide: 0 },
  flexible_cylinder: { label: 'استوانه ترافیکی فلکسی/فنری', unit: 'عدد', defaultQty: 10, defaultSide: 0 },
  traffic_cone: { label: 'کله‌قندی ترافیکی PVC شب‌نما', unit: 'عدد', defaultQty: 8, defaultSide: 1 },
  rubber_speed_hump: { label: 'سرعت‌گیر لاستیکی مدولار', unit: 'متر', defaultQty: 6, defaultSide: 0 },
  rumble_strip_thermo: { label: 'نوار لرزاننده عرضی/شانه‌ای', unit: 'متر', defaultQty: 10, defaultSide: 0 },
  solar_flashing_beacon: { label: 'چراغ چشمک‌زن خورشیدی هشدار', unit: 'عدد', defaultQty: 1, defaultSide: 1 },
};

export interface RoadTrafficFurniture {
  id: string;
  stationM: number;
  kind: TrafficFurnitureKind;
  quantity: number;
  side: -1 | 0 | 1;
  label?: string;
  enabled: boolean;
}

export interface BusRouteSpec {
  id: string;
  name: string;
  code?: string;
  color: string;
  edgeIds: string[];
  headwayMin: number;
  enabled: boolean;
}

export interface TaxiStandSpec {
  id: string;
  name: string;
  edgeId: string;
  stationM: number;
  capacity: number;
  side: 1 | -1;
  enabled: boolean;
}

export type UtilityKind = 'stormwater' | 'sewer' | 'metro_tunnel' | 'water' | 'gas';

export interface UtilityLineSpec {
  id: string;
  name: string;
  kind: UtilityKind;
  points: Point2D[];
  depthM?: number;
  diameterM?: number;
  enabled: boolean;
}

export interface RoadCrosswalk {
  id: string;
  /** Station along edge in meters from fromNode */
  stationM: number;
  /** Zebra stripe width along travel direction (m) */
  widthM: number;
  /** Approximate pedestrian arrivals per hour */
  pedFlowPerHour: number;
  /** When true, pedestrians wait for red/clearance phase rather than crossing mid-green */
  signalized?: boolean;
  enabled: boolean;
}

export type ServiceAccessKind = 'exit' | 'entry' | 'both' | 'blocked';

export type ServiceAccessOpeningMode =
  | 'smooth_curve'
  | 'straight_diagonal'
  | 'parallel_taper'
  | 'barrier_cut';

export interface ServiceAccessSpec {
  id: string;
  kind: ServiceAccessKind;
  side: 1 | -1;
  /** Opening geometry mode: smooth S-curve, straight diagonal ramp, parallel highway taper, or straight barrier cut */
  openingMode?: ServiceAccessOpeningMode;
  /** Exact station along corridor spine in meters where this access touches the MAIN road */
  mainStation: number;
  /** Exact station along corridor spine in meters where this access touches the SERVICE road */
  serviceStation: number;
  /** Exact total width of the opening/ramp carriageway in meters (for barrier_cut, this is the exact opening length along the barrier!) */
  width: number;
  /** Optional explicit longitudinal ramp length in meters (for smooth_curve) */
  lengthM?: number;
  /** Optional explicit diverge/merge angle in degrees (3°..85°) — when set, shapes ramp sweep smoothly! */
  angleDeg?: number;
  lanes: number;
  speedLimit: number;
  enabled: boolean;
  label?: string;
}

export type ServiceRoadSeparatorStyle = 'boulevard_green' | 'concrete' | 'curbed_wide' | 'none';

export type ServiceRoadPresetId =
  | 'iran_415_expressway'
  | 'iran_415_arterial'
  | 'compact_urban'
  | 'custom';

export interface ServiceRoadSpec {
  preset?: ServiceRoadPresetId;
  /** +1 right side of forward direction, -1 left side, 'both' both sides (right-hand flow aware) */
  side: 1 | -1 | 'both';
  /** EXACT clear edge-to-edge gap (meters) from main carriageway outer curb to service road inner curb */
  separatorWidth: number;
  separatorStyle: ServiceRoadSeparatorStyle;
  serviceLanesFwd: number;
  serviceLanesBwd: number;
  serviceLaneWidth: number;
  serviceSpeedLimit: number;
  includeOffRamp: boolean;
  offRampLanes: number;
  /** EXACT total clear width of the exit ramp carriageway in meters */
  offRampWidth: number;
  /** EXACT longitudinal taper/divergence distance along the corridor in meters */
  offRampLength: number;
  offRampSpeed: number;
  includeOnRamp: boolean;
  onRampLanes: number;
  /** EXACT total clear width of the entry ramp carriageway in meters */
  onRampWidth: number;
  /** EXACT longitudinal taper/merge distance along the corridor in meters */
  onRampLength: number;
  onRampSpeed: number;
  /** Exact setback distance (meters) from corridor start node before service span / off-ramp */
  startOffset: number;
  /** Exact setback distance (meters) from corridor end node after service span / on-ramp */
  endOffset: number;
  /** Optional explicit diverge/merge angle in degrees for legacy quick off/on ramps */
  offRampAngleDeg?: number;
  onRampAngleDeg?: number;
  /** Optional explicit exact start/end anchors picked right on the map */
  startNodeId?: string;
  endNodeId?: string;
  startTargetEdgeId?: string;
  startTargetT?: number;
  endTargetEdgeId?: string;
  endTargetT?: number;
  /** Target corridor length (meters) when auto-chaining consecutive OSM segments */
  targetLength: number;
  /** Optional explicit editable list of exits/entries/two-way/blocked openings along the service road */
  accesses?: ServiceAccessSpec[];
}

export interface BypassSpec {
  side: 1 | -1;
  /** EXACT clear edge-to-edge distance (meters) from main carriageway outer curb to bypass inner curb */
  offsetClearDist: number;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  medianWidth: number;
  elevation: ElevationLevel;
  speedLimit: number;
  targetLength: number;
  /** Exact start setback along corridor (m) when no explicit start node/edge override is selected */
  startOffset?: number;
  /** Exact end setback along corridor (m) when no explicit end node/edge override is selected */
  endOffset?: number;
  /** Optional explicit exact connection point overrides picked on the map */
  startNodeId?: string;
  endNodeId?: string;
  startTargetEdgeId?: string;
  startTargetT?: number;
  endTargetEdgeId?: string;
  endTargetT?: number;
}

export interface EngineeringDimension {
  id: string;
  p1: Point2D;
  p2: Point2D;
  label: string;
  sublabel?: string;
  color: string;
  kind: 'gap' | 'width' | 'length' | 'ramp_off' | 'ramp_on' | 'row';
}

export interface EngineeringSeparatorPoly {
  points: Point2D[];
  style: ServiceRoadSeparatorStyle;
  width: number;
  elevation: ElevationLevel;
}

export interface EngineeringGroup {
  id: string;
  kind: 'service_road' | 'bypass';
  name: string;
  seedEdgeId: string;
  mainEdgeIds: string[];
  /** Edge IDs created by this group (service, ramp_off, ramp_on, or bypass) */
  edgeIds: string[];
  /** Newly created nodes owned by this group (deleted if orphaned when removing/updating) */
  ownedNodeIds: string[];
  serviceSpec?: ServiceRoadSpec;
  bypassSpec?: BypassSpec;
  /** Maps ServiceAccessSpec.id -> created edge ID(s) for individual editing/blocking */
  accessEdgeMap?: Record<string, string[]>;
  separatorPolygons: EngineeringSeparatorPoly[];
  dimensions: EngineeringDimension[];
  summary: string;
  elevation: ElevationLevel;
  createdAt: number;
}

export interface LandUseZone {
  id: string;
  type: LandUseType;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  units: number;
  tripRatePerUnit: number;
  name?: string;
  attachedEdgeId?: string;
  attachedT?: number;
  /** Phase 4 M/M/c/K queue & parking capacity controls */
  parkingCap?: number;
  /** Number of parallel servers c (pumps, bays, bakery counters, drop-off slots) */
  serviceServers?: number;
  /** Internal off-street queue capacity K before spilling back onto main lane 0 */
  queueCapacity?: number;
  /** Mean service duration 1/mu in seconds per vehicle */
  avgServiceSec?: number;
  /** When true, overflow past K or parkingCap spills back onto the attached main lane */
  spillbackEnabled?: boolean;
  /** Optional opposite-direction boulevard edge ID linked across a median cut */
  oppositeEdgeId?: string;
  /** Phase J: exact custom polygon footprint vertices for traffic-generating land use */
  polygonPoints?: Point2D[];
}

export interface GeneratorRuntimeState {
  buildingId: string;
  busyServers: number;
  servers: number;
  queueCount: number;
  queueCap: number;
  parkedCount: number;
  parkingCap: number;
  spillbackActive: boolean;
  spillbackCars: number;
  utilization: number;
}

export interface TrafficInjector {
  id: string;
  label: string;
  edgeId: string;
  dir: 'fwd' | 'bwd';
  t: number;
  ratePerHour: number;
  vehicleMix: VehicleMix;
  destinationBias: 'any' | 'center' | 'commercial' | 'office';
  enabled: boolean;
}

export interface TerrainPolygon {
  id: string;
  kind: 'water' | 'riverbed' | 'park' | 'sand' | 'mountain';
  level?: number;
  points: Point2D[];
  label?: string;
  labelPos?: Point2D;
}

export interface MapLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  kind: 'district' | 'landmark' | 'river' | 'mountain';
  size?: number;
  angle?: number;
}

export interface ShirazNetwork {
  id: string;
  name: string;
  description: string;
  nodes: Record<string, RoadNode>;
  edges: Record<string, RoadEdge>;
  buildings: Record<string, LandUseZone>;
  injectors: Record<string, TrafficInjector>;
  terrain: TerrainPolygon[];
  labels: MapLabel[];
  budgetSpent: number;
  layers?: Record<string, NetworkLayer>;
  layerOrder?: string[];
  engineeringGroups?: Record<string, EngineeringGroup>;
  /** Precision-edited or custom-drawn channelization / gore islands (لچکی‌ها) */
  islands?: Record<string, ChannelIsland>;
  /** Precision-edited separators & U-turn cuts between parallel split carriageways */
  dualMedians?: Record<string, DualMedianStrip>;
  /** Non-destructive inner island/curb overrides for real loops in 'fixed_roads' mode (ZERO impact on surrounding streets!) */
  loopOverrides?: Record<string, LoopIslandOverride>;
  /** Phase B specialized layers: bus routes, taxi stands, underground utilities */
  busRoutes?: Record<string, BusRouteSpec>;
  taxiStands?: Record<string, TaxiStandSpec>;
  utilityLines?: Record<string, UtilityLineSpec>;
  /** Phase D reversible detour / metro-construction scenarios */
  scenarios?: Record<string, DetourScenario>;
  activeScenarioId?: string;
  /** Phase O/P: point-level street light fixtures for maintenance contractor work orders */
  streetLights?: Record<string, StreetLightFixture>;
  /** Phase R: open-ended user-defined GIS layer features (intersections, bridges, manholes, river bypasses, etc.) */
  customLayerFeatures?: CustomLayerFeature[];
  /** Phase R: field maintenance & photo inspection log */
  maintenanceLog?: MaintenanceLogEntry[];
  /** Phase R: raw crowdsourced mobile field reports */
  crowdReports?: CrowdReportRecord[];
  /** Phase R: spatially clustered & normalized consensus reports */
  normalizedCrowdClusters?: NormalizedCrowdCluster[];
  /** Phase S: currently previewed multi-criteria navigation route on the map */
  activeNavRoute?: {
    points: Point2D[];
    traveledPoints?: Point2D[];
    altRoutes?: Array<{ points: Point2D[]; color: string }>;
    color: string;
    label: string;
  } | null;
  /** Phase E: weather condition affecting traction, outer curb flooding & braking */
  weather?: WeatherCondition;
  /** Phase F: Multi-modal public transit routes & stations (metro/BRT/bus/midibus/van/shared_taxi) */
  transitRoutes?: Record<string, TransitRouteSpec>;
  transitStops?: Record<string, TransitStopSpec>;
  /** Phase K: highlights overlapping transit corridors & suggested alternative reroutes on canvas */
  highlightTransitOverlaps?: boolean;
  /** Phase L: isolates one transit route + all its overlapping partners across all 6 modes */
  focusedTransitRouteId?: string;
  /** Phase AE: multi-line isolation selector (e.g. ['shz_bus_26', 'shz_bus_33'] or ['shz_bus_80']) */
  focusedTransitRouteIds?: string[];
  /** Phase AE: scalable corridor rendering ('per_line' fanned colors vs 'corridor_thickness' proportional line density) */
  transitRenderMode?: 'per_line' | 'corridor_thickness';
  /** Phase F: Imported GIS reference layers (GeoJSON / KML / CSV) */
  gisOverlays?: Record<string, GisOverlayFeature>;
  /** Phase F: Zero-paid-API live traffic overlay state */
  liveTraffic?: LiveTrafficState;
  /** Phase G/H: Time of day + rain emergency riverbank/underpass closure + live traffic accidents */
  timeOfDay?: TimeOfDayMode;
  rainAutoCloseRiverbank?: boolean;
  rainAutoCloseUnderpasses?: boolean;
  weatherBackup?: WeatherBackupState;
  /** Phase I: Road safety blackspots & active mobility (bike/pedestrian) paths */
  blackspots?: BlackspotRecord[];
  activePaths?: ActiveMobilityPath[];
  incidents?: RoadIncident[];
  /** Phase BV: map-placed pedestrian overpasses, billboards, urban LED walls & live VMS signs */
  urbanStructures?: UrbanStructureAsset[];
  /** Phase BY: scheduled recurring & ceremonial traffic events (markets, Friday prayer, Muharram, Eid, Nowruz) */
  scheduledEvents?: ScheduledTrafficEvent[];
  /** Phase CA: unplanned emergency closures, temporary detours & atomic rollback snapshots */
  emergencyOverrides?: EmergencyOverrideRecord[];
  /** Phase CD: map-placed surface-water metal grate drainage channels (EN 124) */
  drainageChannels?: DrainageChannelSpec[];
  /** Phase AD: Transit line inspectors, freight restriction zones, loading bays, digital permits & random pull-overs */
  inspectionPosts?: Record<string, InspectionPost>;
  inspectionReports?: InspectionReport[];
  freightZones?: Record<string, FreightZone>;
  freightCorridors?: Record<string, FreightCorridor>;
  freightTerminals?: Record<string, FreightTerminal>;
  loadingBays?: Record<string, LoadingBay>;
  fleetPermits?: Record<string, FleetPermitRecord>;
  freightStops?: Record<string, FreightStopLog>;
  showComplianceLayer?: boolean;
  /** Phase AF: Optional, deduplicated bus-bay creation defaults & realistic driver quirk profile (defaults to `shiraz_normal`) */
  autoCreateBusBays?: boolean;
  transitBayDefaults?: Partial<Record<TransitMode, TransitBayDefaults>>;
  driverQuirkPreset?: DriverQuirkPreset;
  driverQuirks?: Partial<DriverQuirkProfile>;
  /** Phase AG: Municipal Org RBAC (8+1 roles), UI complexity tier, editable CityPack state & isolated ANPR Watch */
  activeOrgRole?: OrgRoleId;
  uiViewLevel?: UiViewLevel;
  activeCityPackId?: string;
  cityPackStatus?: 'baseline' | 'draft';
  cityPackRevision?: number;
  cityPackLastEditedBy?: OrgRoleId;
  cityPackLastEditedAtIso?: string;
  anprWatch?: AnprWatchState;
  /** Phase AH: Stacked Hazard Matrix, A/B Diff Road Change Cards & BPR Peak Calibration */
  hazardMatrix?: HazardMatrixState;
  changeCards?: RoadChangeCard[];
  peakCalibration?: PeakCalibrationSummary;
  /** Phase AI: Multi-city Tenant ID, TIS Land-Use Generators & Freight Permit Payment Ledger */
  tenantId?: string;
  tisStudies?: TisLandUseStudy[];
  permitPayments?: PermitPaymentRecord[];
  /** Phase AJ: Zoom-based Auto-LOD preference for dense urban maps */
  autoLodEnabled?: boolean;
  /** Phase AL: City Transport Services (technical inspection, fuel/CNG/EV, Park & Ride, WIM, depots, EMS) */
  serviceFacilities?: Record<string, ServiceFacility>;
  /** Phase AP: Parametric loops & ramps on underpasses, overpasses, tunnels, bridges & service bypasses */
  gradeLoops?: Record<string, GradeLoopRecord>;
  /** Phase BB: Sidewalk encroachments (vendors/repair shops), clinic parking spillover & alley gates */
  urbanFrictionCases?: Record<string, import('./urbanFriction').UrbanFrictionCase>;
  /** Phase BE: Unified smart parking lots & short-hold reservations visible in simulator & navigator */
  smartParkingLots?: Record<string, import('./smartParking').SmartParkingLot>;
  parkingReservations?: import('./smartParking').ParkingReservation[];
}

export type StructureKind =
  | 'at_grade'
  | 'underpass'
  | 'tunnel'
  | 'bridge'
  | 'overpass'
  | 'portal_ramp'
  | 'underpass_bypass';

export type GradeLoopPresetKind =
  | 'underpass_bypass'
  | 'portal_uturn'
  | 'cloverleaf_loop'
  | 'deck_to_grade_ramp'
  | 'diamond_ramp'
  | 'under_deck_uturn'
  | 'emergency_portal_uturn';

export interface GradeLoopBoqItem {
  code: string;
  label: string;
  unit: string;
  qty: number;
  unitCostMillionToman: number;
  totalMillionToman: number;
}

export interface GradeLoopRecord {
  id: string;
  name: string;
  preset: GradeLoopPresetKind;
  anchorEdgeId: string;
  targetStructure: StructureKind;
  fromElev: ElevationLevel;
  toElev: ElevationLevel;
  side: 1 | -1;
  radiusM: number;
  widthM: number;
  lengthM: number;
  gradePct: number;
  clearanceM: number;
  portalLengthM: number;
  enabled: boolean;
  edgeIds: string[];
  nodeIds: string[];
  ownedNodeIds: string[];
  transitRouteWarnings: string[];
  boqItems: GradeLoopBoqItem[];
  boqTotalMillionToman: number;
  execPlanSteps: string[];
  recommendations: string[];
  createdAtIso: string;
}

export type ServiceFacilityKind =
  | 'inspection_light'
  | 'inspection_heavy'
  | 'inspection_cng'
  | 'fuel_gasoline'
  | 'fuel_diesel'
  | 'fuel_cng'
  | 'ev_charging'
  | 'park_and_ride'
  | 'wim_scale'
  | 'transit_depot'
  | 'impound_tow'
  | 'fire_ems';

export type ServiceFacilityStatus = 'normal' | 'busy' | 'spillback' | 'low_pressure_cng' | 'closed';

export interface ServiceFacility {
  id: string;
  tenantId: string;
  kind: ServiceFacilityKind;
  name: string;
  edgeId: string;
  stationM: number;
  x: number;
  y: number;
  totalBays: number;
  activeBays: number;
  avgServiceMin: number;
  internalQueueCap: number;
  currentDemandVehHr: number;
  status: ServiceFacilityStatus;
  cngHydroTestSupported?: boolean;
  tankerWindowHours?: string;
  passRatePct?: number;
  notes?: string;
}

export type StackedHazardFlag =
  | 'rain_heavy'
  | 'fog_dust'
  | 'black_ice'
  | 'power_outage_signals'
  | 'special_event_surge';

export type WaterDepthBand = 'none' | 'shallow_0_10' | 'curb_10_25' | 'blocked_over_25';

export interface EdgeFloodOverride {
  edgeId: string;
  depthCm: number;
  band: WaterDepthBand;
  prevClosed: boolean;
  prevSpeedLimit: number;
}

export interface HazardMatrixState {
  activeFlags: StackedHazardFlag[];
  floodOverrides: Record<string, EdgeFloodOverride>;
  prevSignalModes?: Record<string, string>;
  updatedAtIso: string;
}

export type ChangeCardKind =
  | 'widen'
  | 'oneway'
  | 'bus_lane'
  | 'speed_limit'
  | 'speed_bump'
  | 'close_underpass'
  | 'median_cut';

export type ChangeCardStatus = 'draft' | 'pending_review' | 'approved' | 'rejected';

export interface RoadChangeCard {
  id: string;
  title: string;
  kind: ChangeCardKind;
  edgeIds: string[];
  proposerRole: OrgRoleId;
  reviewerRole?: OrgRoleId;
  status: ChangeCardStatus;
  previewActive: boolean;
  beforeSnapshot?: Record<
    string,
    {
      speedLimit: number;
      lanesForward: number;
      lanesBackward: number;
      closed?: boolean;
      busLaneFwd?: boolean;
    }
  >;
  targetSpeedLimit?: number;
  deltaLanes?: number;
  estimatedCostMillionToman: number;
  kpiDelta: {
    delayPct: number;
    speedDeltaKmh: number;
    safetyScoreDelta: number;
  };
  notes: string;
  createdAtIso: string;
}

export type PeakWindowId = 'morning_peak' | 'midday' | 'evening_peak' | 'night';
export type EdgeDataSourceBadge = 'live_api' | 'probe_gps' | 'profile_est';

export interface PeakEdgeCalibrationRow {
  edgeId: string;
  roadName: string;
  source: EdgeDataSourceBadge;
  speedRatio: number;
  estimatedFlowVehHr: number;
  capacityVehHr: number;
  saturationRatio: number;
}

export interface PeakCalibrationSummary {
  windowId: PeakWindowId;
  calibratedAtIso: string;
  totalEdges: number;
  liveCount: number;
  probeCount: number;
  profileCount: number;
  totalFlowVehHr: number;
  avgSpeedMultiplier: number;
  rows: PeakEdgeCalibrationRow[];
}

export type TisLandUseKind =
  | 'commercial_mall'
  | 'hospital_clinic'
  | 'office_tower'
  | 'residential_complex'
  | 'school_university'
  | 'hypermarket_wholesale';

export interface TisEdgeImpactRow {
  edgeId: string;
  roadName: string;
  roadClass: string;
  addedVehHr: number;
  vcBefore: number;
  vcAfter: number;
  losBefore: LosGrade;
  losAfter: LosGrade;
  isAlleySpilloverRisk: boolean;
}

export interface TisLandUseStudy {
  id: string;
  title: string;
  kind: TisLandUseKind;
  edgeId: string;
  /** Size metric: GFA in m² (or unit count for residential / students for school) */
  scaleValue: number;
  inboundVehHr: number;
  outboundVehHr: number;
  totalPeakVehHr: number;
  parkingSpacesRequired: number;
  dropoffBaysRequired: number;
  previewActive: boolean;
  prevSpawnSnapshot?: Record<string, { fwd: number; bwd: number }>;
  edgeImpacts: TisEdgeImpactRow[];
  mitigations: string[];
  createdAtIso: string;
}

export type PermitPaymentStatus = 'pending' | 'paid' | 'reconciled' | 'failed' | 'refunded';
export type PermitPaymentKind = 'new' | 'renewal' | 'fine_settlement' | 'refund';

export interface PermitPaymentRecord {
  id: string;
  tenantId: string;
  permitId: string;
  plate: string;
  kind: PermitPaymentKind;
  amountToman: number;
  monthsAdded: number;
  status: PermitPaymentStatus;
  trackingCode: string;
  gatewayRef?: string;
  createdAtIso: string;
  paidAtIso?: string;
  reconciledAtIso?: string;
  note?: string;
}

export type OrgRoleId =
  | 'deputy'
  | 'rail_org'
  | 'passenger_org'
  | 'freight_org'
  | 'safety_dir'
  | 'studies_dir'
  | 'police'
  | 'control_center'
  | 'field_inspector';

export type UiViewLevel = 'executive' | 'operational' | 'engineering';

export interface AnprWatchCase {
  id: string;
  caseRefCode: string;
  plateMasked: string;
  /** Stored only for simulated/local comparison; never exposed to unauthorized roles */
  plateInternalHash: string;
  vehicleLabel: string;
  color: string;
  status: 'open' | 'dispatched_police' | 'closed' | 'false_alarm';
  createdAtMs: number;
  ttlHours: number;
  note?: string;
}

export interface AnprHitEvent {
  id: string;
  caseId: string;
  cameraId: string;
  edgeId: string;
  stationM: number;
  x: number;
  y: number;
  roadName: string;
  dir: 'fwd' | 'bwd' | 'both';
  ocrConfidence: number;
  timestampMs: number;
  reviewStatus: 'pending_human' | 'confirmed_match' | 'ocr_false_positive';
  reviewedByRole?: OrgRoleId;
  reviewNote?: string;
}

export interface AnprAuditEntry {
  id: string;
  atMs: number;
  actorRole: OrgRoleId;
  action: 'create_case' | 'unmask_plate' | 'ingest_hit' | 'review_hit' | 'dispatch_police' | 'close_case' | 'purge_ttl';
  caseId?: string;
  note: string;
}

export interface AnprWatchState {
  cases: AnprWatchCase[];
  hits: AnprHitEvent[];
  auditLog: AnprAuditEntry[];
}

export interface TransitBayDefaults {
  enabled: boolean;
  extraWidth: number;
  singleLengthM: number;
  sharedLengthM: number;
  taperInM: number;
  taperOutM: number;
  mergeDistM: number;
  fillColor: string;
  borderColor: string;
  dashColor: string;
}

export type DriverQuirkPreset = 'disciplined' | 'shiraz_normal' | 'chaotic';

export interface DriverQuirkProfile {
  preset: DriverQuirkPreset;
  label: string;
  /** Allow U-turns from lane 3+ / all lanes when inner lanes are queued */
  allLaneUTurn: boolean;
  secondLaneUTurnChance: number;
  thirdPlusLaneUTurnChance: number;
  /** Probability that a lane-2+ vehicle refuses to yield to inner lane-1 vehicle during U-turn */
  noYieldToInnerProb: number;
  /** Probability of switching target lane mid-U-turn when ahead lane is blocked */
  midUTurnLaneSwitchProb: number;
  /** Short forward look-ahead distance (m) for opportunistic overtaking */
  shortHorizonLookAheadM: number;
  /** Minimum perceived advantage (m) in adjacent lane to trigger a lane jump */
  minOvertakeGainM: number;
  /** Multiplier on lane-change cooldown (lower = more frequent weaving) */
  overtakeCooldownMult: number;
  /** Extra probability of chasing amber light instead of braking */
  yellowChaseProb: number;
}

export const DRIVER_QUIRK_PRESETS: Record<DriverQuirkPreset, DriverQuirkProfile> = {
  disciplined: {
    preset: 'disciplined',
    label: 'منظم (آیین‌نامه)',
    allLaneUTurn: false,
    secondLaneUTurnChance: 0.0,
    thirdPlusLaneUTurnChance: 0.0,
    noYieldToInnerProb: 0.05,
    midUTurnLaneSwitchProb: 0.0,
    shortHorizonLookAheadM: 55,
    minOvertakeGainM: 18,
    overtakeCooldownMult: 1.4,
    yellowChaseProb: 0.0,
  },
  shiraz_normal: {
    preset: 'shiraz_normal',
    label: 'واقعی (شیراز عادی)',
    allLaneUTurn: true,
    secondLaneUTurnChance: 0.22,
    thirdPlusLaneUTurnChance: 0.08,
    noYieldToInnerProb: 0.45,
    midUTurnLaneSwitchProb: 0.35,
    shortHorizonLookAheadM: 28,
    minOvertakeGainM: 6,
    overtakeCooldownMult: 0.78,
    yellowChaseProb: 0.28,
  },
  chaotic: {
    preset: 'chaotic',
    label: 'بی‌نظم (تنش بالا)',
    allLaneUTurn: true,
    secondLaneUTurnChance: 0.42,
    thirdPlusLaneUTurnChance: 0.22,
    noYieldToInnerProb: 0.75,
    midUTurnLaneSwitchProb: 0.65,
    shortHorizonLookAheadM: 20,
    minOvertakeGainM: 3.5,
    overtakeCooldownMult: 0.5,
    yellowChaseProb: 0.55,
  },
};

export type PermitStatus = 'active' | 'expiring_soon' | 'grace' | 'expired' | 'suspended' | 'unregistered';
export type FleetCategory = 'bus' | 'brt' | 'midibus' | 'van' | 'taxi' | 'truck_light' | 'truck_medium' | 'truck_heavy';
export type InspectionIssueKind =
  | 'on_time'
  | 'delayed'
  | 'off_route'
  | 'skip_stop'
  | 'illegal_stop'
  | 'unauthorized_entry'
  | 'expired_permit'
  | 'no_permit'
  | 'safety_defect';

export interface FleetPermitRecord {
  id: string;
  plate: string;
  fleetCategory: FleetCategory;
  /** Optional linked transit route ID (for bus/taxi/van/midibus) */
  routeId?: string;
  /** Line number badge (e.g. "80", "71", "T4") */
  lineNumber?: string;
  /** Gross vehicle weight in metric tons (for freight trucks) */
  weightTons?: number;
  /** Peak single-axle load in metric tons (feeds AASHTO 4th-power ESAL pavement wear) */
  axleLoadTons?: number;
  /** Masked/public holder label (e.g. "ناوگان ۴۲") */
  holderLabel: string;
  /** Three independent expiry timestamps (ms epoch) */
  permitExpiryMs: number;
  inspectionExpiryMs: number; // معاینه فنی
  insuranceExpiryMs: number; // بیمه شخص ثالث / بار
  /** Optional administrative suspension */
  suspended?: boolean;
  suspendReason?: string;
  /** True when driver already filed renewal request -> eligible for grace period */
  renewalPending?: boolean;
  /** Grace days allowed past expiry if renewalPending (default 7) */
  graceDays?: number;
  /** Allowed freight operating hours (e.g. 22–6 for heavy trucks) */
  allowedHours?: { start: number; end: number };
  lastCheckedMs?: number;
  isDemo?: boolean;
}

export interface InspectionPost {
  id: string;
  name: string;
  postKind: 'terminal' | 'mobile' | 'freight_checkpoint';
  x: number;
  y: number;
  routeIds?: string[];
  active: boolean;
  isDemo?: boolean;
}

export interface InspectionReport {
  id: string;
  postId?: string;
  inspectorName: string;
  plate: string;
  routeId?: string;
  lineNumber?: string;
  issue: InspectionIssueKind;
  note: string;
  x?: number;
  y?: number;
  createdAtMs: number;
  synced?: boolean;
  isDemo?: boolean;
}

export interface FreightZone {
  id: string;
  name: string;
  /** Polygon vertices in world meters */
  polygon: Point2D[];
  /** Restricted gross weight threshold (tons): vehicles > maxWeightTons blocked during restrictedHours */
  maxWeightTons: number;
  /** Start/end hour [0..23], wraps midnight if start > end */
  restrictedStartHour: number;
  restrictedEndHour: number;
  active: boolean;
  isDemo?: boolean;
}

export interface FreightCorridor {
  id: string;
  name: string;
  edgeIds: string[];
  points: Point2D[];
  maxWeightTons: number;
  maxAxleTons: number;
  allowedStartHour: number;
  allowedEndHour: number;
  active: boolean;
  color?: string;
  isDemo?: boolean;
}

export interface FreightTerminal {
  id: string;
  name: string;
  x: number;
  y: number;
  capacity: number;
  stagingBays: number;
  kind: 'terminal' | 'staging' | 'weigh_station';
  openStartHour: number;
  openEndHour: number;
  isDemo?: boolean;
}

export interface LoadingBay {
  id: string;
  name: string;
  x: number;
  y: number;
  capacity: number;
  maxStayMin: number;
  activeStartHour: number;
  activeEndHour: number;
  isDemo?: boolean;
}

export interface FreightStopLog {
  id: string;
  vehicleId: string;
  plate: string;
  weightTons: number;
  permitId?: string;
  status: PermitStatus;
  detained: boolean;
  reason: string;
  source: 'online_api' | 'local_registry';
  x: number;
  y: number;
  checkedAtMs: number;
  releasedAtMs?: number;
  inspectorName: string;
}

export type TransitMode = 'metro' | 'brt' | 'bus' | 'midibus' | 'van' | 'shared_taxi' | 'ebike' | 'emoto';
export type TransitModeFamily = 'fixed_route' | 'station_dock';
export type TransitStopKind = 'stop' | 'origin_terminal' | 'dest_terminal' | 'transfer_hub' | 'dock_station';

export interface TransitDirectionBranch {
  originTerminalId?: string;
  destTerminalId?: string;
  waypoints: Point2D[];
  edgeIds: string[];
  stopIds: string[];
  points: Point2D[];
}

export interface TransitRouteSpec {
  id: string;
  name: string;
  mode: TransitMode;
  color?: string;
  /** Metric polyline vertices (world x,y) — road-snapped curved points when built via Dijkstra */
  points: Point2D[];
  /** Ordered linked road edge IDs for exact corridor overlap matching & fixed-line vehicle dispatch */
  edgeIds?: string[];
  /** Explicit outbound / inbound branches for realistic two-way / one-way street routing */
  directions?: {
    outbound: TransitDirectionBranch;
    inbound?: TransitDirectionBranch;
  };
  headwayMin: number;
  dwellSec?: number;
  fleetCount?: number;
  capacity: number;
  enabled: boolean;
  isDemo?: boolean;
  /** Phase K: short line badge (e.g. "80", "M1", "BRT", "T4") */
  lineNumber?: string;
  /** Phase K: original points backed up before applying a suggested reroute */
  originalPoints?: Point2D[];
  /** Optional source / editorial note (editable by planner) */
  notes?: string;
}

export interface TransitDockInfo {
  capacity: number;
  available: number;
  chargingBays?: number;
  operator?: string;
}

export interface TransitStopSpec {
  id: string;
  name: string;
  mode: TransitMode;
  kind?: TransitStopKind;
  side?: 'right' | 'left';
  hasShelter?: boolean;
  hasBay?: boolean;
  /** Phase AF: Optional bus-bay linkage & per-stop override (prevents duplicate bays across lines) */
  useBusBay?: boolean;
  bayEdgeId?: string;
  bayModifierId?: string;
  bayStationM?: number;
  customBayOverride?: {
    extraWidth?: number;
    lengthM?: number;
    taperInM?: number;
    taperOutM?: number;
    fillColor?: string;
    borderColor?: string;
    dashColor?: string;
    lockSize?: boolean;
  };
  dockInfo?: TransitDockInfo;
  x: number;
  y: number;
  routeIds?: string[];
  boardingsPerHr?: number;
  enabled: boolean;
  isDemo?: boolean;
}

export interface GisOverlayFeature {
  id: string;
  layerName: string;
  name: string;
  geometryType: 'point' | 'line' | 'polygon';
  points: Point2D[];
  color: string;
  visible: boolean;
  props?: Record<string, string | number>;
}

export interface LiveTrafficObservation {
  edgeId: string;
  speedKmh: number;
  freeFlowKmh: number;
  /** speedKmh / freeFlowKmh clamped [0.08..1.25] */
  ratio: number;
  flowVehHr?: number;
  timestamp: number;
  source: 'csv' | 'url' | 'profile' | 'probe';
}

export interface LiveTrafficState {
  enabled: boolean;
  source: 'csv' | 'url' | 'profile' | 'probe';
  endpointUrl?: string;
  hourOfDay: number;
  isHoliday?: boolean;
  lastUpdated?: number;
  observations: Record<string, LiveTrafficObservation>;
}

export const TRANSIT_MODE_META: Record<
  TransitMode,
  {
    label: string;
    short: string;
    family: TransitModeFamily;
    color: string;
    casingColor: string;
    dash: number[];
    lineWidth: number;
    capacity: number;
    walkShedM: number;
    layerId: string;
  }
> = {
  metro: {
    label: 'مترو / قطار شهری',
    short: 'M',
    family: 'fixed_route',
    color: '#dc2626',
    casingColor: '#ffffff',
    dash: [10, 6],
    lineWidth: 4.4,
    capacity: 900,
    walkShedM: 600,
    layerId: 'lay_tr_metro',
  },
  brt: {
    label: 'بی‌آرتی (BRT)',
    short: 'BRT',
    family: 'fixed_route',
    color: '#ea580c',
    casingColor: '#ffffff',
    dash: [],
    lineWidth: 3.8,
    capacity: 150,
    walkShedM: 450,
    layerId: 'lay_tr_brt',
  },
  bus: {
    label: 'اتوبوس شهری',
    short: 'B',
    family: 'fixed_route',
    color: '#2563eb',
    casingColor: '#ffffff',
    dash: [],
    lineWidth: 2.8,
    capacity: 70,
    walkShedM: 400,
    layerId: 'lay_tr_bus',
  },
  midibus: {
    label: 'میدل‌باس',
    short: 'MB',
    family: 'fixed_route',
    color: '#0891b2',
    casingColor: '#ffffff',
    dash: [10, 4],
    lineWidth: 2.4,
    capacity: 35,
    walkShedM: 350,
    layerId: 'lay_tr_midibus',
  },
  van: {
    label: 'ون خطی',
    short: 'V',
    family: 'fixed_route',
    color: '#7c3aed',
    casingColor: '#ffffff',
    dash: [6, 4],
    lineWidth: 2.1,
    capacity: 14,
    walkShedM: 300,
    layerId: 'lay_tr_van',
  },
  shared_taxi: {
    label: 'تاکسی خطی',
    short: 'T',
    family: 'fixed_route',
    color: '#ca8a04',
    casingColor: '#422006',
    dash: [3, 4],
    lineWidth: 1.9,
    capacity: 4,
    walkShedM: 250,
    layerId: 'lay_tr_taxi',
  },
  ebike: {
    label: 'دوچرخه برقی اشتراکی',
    short: 'EB',
    family: 'station_dock',
    color: '#10b981',
    casingColor: '#064e3b',
    dash: [],
    lineWidth: 0,
    capacity: 1,
    walkShedM: 300,
    layerId: 'lay_tr_ebike',
  },
  emoto: {
    label: 'موتور برقی اشتراکی',
    short: 'EM',
    family: 'station_dock',
    color: '#0f766e',
    casingColor: '#042f2e',
    dash: [],
    lineWidth: 0,
    capacity: 2,
    walkShedM: 350,
    layerId: 'lay_tr_emoto',
  },
};

export type ScenarioEdgeOpKind = 'close' | 'oneway_fwd' | 'oneway_bwd';

export interface ScenarioEdgeOp {
  edgeId: string;
  op: ScenarioEdgeOpKind;
  addDetourSign?: boolean;
}

export interface ScenarioOriginalEdgeState {
  closed?: boolean;
  lanesForward: number;
  lanesBackward: number;
  median: boolean;
  medianStyle?: MedianStyle;
}

export interface DetourScenario {
  id: string;
  name: string;
  ops: ScenarioEdgeOp[];
  applied: boolean;
  /** Exact snapshot saved before applying so revert restores 100% original geometry/lanes */
  originals?: Record<string, ScenarioOriginalEdgeState>;
  createdAt: number;
  snapshot?: SnapshotStats;
}

export interface DeadEndIssue {
  nodeId: string;
  x: number;
  y: number;
  kind: 'no_exit' | 'no_entry';
  incidentCount: number;
}

export type LoopIslandSurfaceStyle = 'cream' | 'green' | 'raised_curb' | 'paved' | 'hatched_gore';

export interface LoopIslandOverride {
  key: string;
  edgeIds: string[];
  nodeIds: string[];
  /** Exact original inner-curb contour of the road loop — filled seamlessly with asphalt when shrunk */
  baseContour: Point2D[];
  /** Optional simplified/edited CAD control vertices (P1..Pn) for exact vertex, corner & curve editing */
  customPoints?: Point2D[];
  /** Default corner fillet radius (m) applied when per-vertex radius is undefined */
  curbRadius?: number;
  /** Per-vertex exact fillet/chamfer radius (m) */
  vertexRadii?: number[];
  /** Per-vertex corner geometry mode ('arc' = گرد, 'chamfer' = پخ) */
  vertexModes?: Array<'arc' | 'chamfer'>;
  /** Per-edge signed curve sagitta (m, + = outward bow, - = inward bow, 0 = straight) */
  edgeSagittas?: number[];
  scaleX: number;
  scaleY: number;
  offsetM: number;
  rotDeg: number;
  dx?: number;
  dy?: number;
  /** Optional outer apron cutback width (meters) carved around the outer curb of the loop */
  outerCutM?: number;
  style?: LoopIslandSurfaceStyle;
  /** Contractor execution note (material, curb height, planting, etc.) */
  notes?: string;
  elevation: ElevationLevel;
}

export interface VehicleConnector {
  nodeId: string;
  fromEdgeId: string;
  fromDir: 'fwd' | 'bwd';
  fromLane: number;
  toEdgeId: string;
  toDir: 'fwd' | 'bwd';
  toLane: number;
  turnType: 'right' | 'straight' | 'left' | 'uturn';
  shape: 'bezier' | 'arc';
  // Quadratic bezier (used when shape === 'bezier')
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  // Exact circular orbit (used on roundabouts so cars NEVER cut over the island!)
  arc?: {
    cx: number;
    cy: number;
    r: number;
    startAngle: number;
    sweepAngle: number; // positive magnitude traversed counter-clockwise (decreasing angle in canvas)
  };
  length: number;
  elevation: ElevationLevel;
}

export interface Vehicle {
  id: string;
  type: VehicleType;
  behavior: DriverBehavior;
  color: string;
  length: number;
  width: number;
  maxSpeed: number;
  maxAccel: number;
  comfortDecel: number;
  timeHeadway: number;
  speedFactor: number;
  laneAggression: number; // 0..1
  redLightRisk: number; // 0..1 chance to ignore fresh red
  lateralOffset: number; // smooth moto filtering / weave offset
  mode: 'edge' | 'connector';
  edgeId: string;
  dir: 'fwd' | 'bwd';
  lane: number;
  s: number;
  speed: number;
  accel: number;
  connector?: VehicleConnector;
  route: Array<{ edgeId: string; dir: 'fwd' | 'bwd' }>;
  destBuildingId?: string;
  destNodeId?: string;
  spawnTime: number;
  waitTime: number;
  totalDist: number;
  isBraking: boolean;
  isViolating: boolean;
  blinker: 'none' | 'left' | 'right';
  wx: number;
  wy: number;
  heading: number;
  elevation: ElevationLevel;
  laneChangeTimer: number;
  lastUTurnId?: string;
  /** Per-driver reaction / startup hesitation delay (seconds) when light turns green or leader moves */
  reactionTimeSec?: number;
  /** Remaining hesitation countdown before accelerating from rest */
  startupDelayLeft?: number;
  /** Armed while held at red/stopped leader; cleared once countdown fires */
  startupDelayArmed?: boolean;
  /** Was stopped last frame (used to trigger fresh startup reaction wave) */
  wasStopped?: boolean;
  /** Currently attempting a U-turn (may wait inside cut for oncoming gap!) */
  waitingForUTurnGap?: boolean;
  /** Currently queued in the 2nd lane behind another U-turning vehicle */
  uturnQueueLane?: number;
  /** Phase AF: 3-phase U-turn maneuver state for realistic lane-cut conflict & mid-turn switching */
  uturnPhase?: 'none' | 'approaching' | 'in_cut' | 'merging_opposite';
  uturnPhaseTimer?: number;
  uturnOriginLane?: number;
  uturnTargetLane?: number;
  uturnCutNewDir?: 'fwd' | 'bwd';
  uturnCutId?: string;
  uturnCutS?: number;
  /** Currently overtaking across a painted/double-yellow non-physical median */
  medianCrossTimer?: number;
  /** Currently double-parked with hazard flashers active in an inner lane */
  isDoubleParked?: boolean;
  doubleParkTimer?: number;
  /** Already triggered a double-park on this edge so it doesn't repeat immediately */
  didDoubleParkEdgeId?: string;
  /** Currently braking hard / reacting unpredictably to speed-bump or obstacle */
  kangarooBraking?: boolean;
  /** Phase H: vehicle temporarily dodging plastic bollard or parked obstacle */
  inBusLane?: boolean;
  inIllegalBusLane?: boolean;
  enteredBusLaneSegId?: string;
  /** Anti-gridlock / box-blocking, bus-bay, bump, camera, crosswalk runtime markers */
  blockedBox?: boolean;
  didBusBayEdgeId?: string;
  busBayTimer?: number;
  lastBumpId?: string;
  lastCameraId?: string;
  didYieldCrosswalkId?: string;
  /** Phase J: fixed-line transit route binding & station boarding dwell timer */
  assignedRouteId?: string;
  stopDwellTimer?: number;
  lastTransitStopId?: string;
  /** Phase AD: Digital permit binding & field freight-inspector pull-over detention */
  permitId?: string;
  permitStatus?: PermitStatus;
  weightTons?: number;
  axleLoadTons?: number;
  detainedByInspector?: boolean;
  detainReason?: string;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface ViewOptions {
  showHeatmap: boolean;
  showOsmUnderlay: boolean;
  osmOpacity: number;
  showLabels: boolean;
  showRiverWater: boolean;
  showBuildings: boolean;
  showSignalDots: boolean;
  showGrid: boolean;
  showBehaviorRings: boolean;
  showDimensions: boolean;
  colorMode: ColorMode;
  /** Phase AP: X-Ray elevation focus filter ('all' or single level -1/0/1/2) */
  elevationFocus?: ElevationLevel | 'all';
}

export interface RoadBuildOptions {
  roadClass: RoadClass;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  elevation: ElevationLevel;
  speedLimit: number;
  median: boolean;
  medianStyle: MedianStyle;
  medianWidth: number;
  layerId?: string;
  name?: string;
  isProposed?: boolean;
  oneWay?: boolean;
}

export interface EdgeMetrics {
  edgeId: string;
  vehicleCount: number;
  avgSpeedKmh: number;
  densityVehKmLane: number;
  flowVehH: number;
  delaySec: number;
  queueCount: number;
  los: LosGrade;
  congestionRatio: number;
}

export interface NodeMetrics {
  nodeId: string;
  queueCount: number;
  maxQueue: number;
  avgDelaySec: number;
  los: LosGrade;
  currentPhaseIndex: number;
  phaseTimeLeft: number;
  phaseIsYellow: boolean;
  phaseGreenCounts: Record<string, number>;
}

export interface SimMetrics {
  simTime: number;
  activeVehicles: number;
  completedTrips: number;
  throughputPerHour: number;
  avgSpeedKmh: number;
  avgDelaySec: number;
  maxQueue: number;
  congestionIndex: number;
  overallLos: LosGrade;
  fuelLitersPerHour: number;
  co2KgPerHour: number;
  totalBudget: number;
  violationsCount: number;
  yellowRunsCount: number;
  medianCrossCount: number;
  secondLaneUTurnsCount: number;
  uturnYieldBlocksCount: number;
  /** Phase AF: Realistic Shiraz driver quirk counters */
  uturnNoYieldCount?: number;
  midUTurnSwitchCount?: number;
  allLaneUTurnCount?: number;
  shortHorizonOvertakesCount?: number;
  avgStartupDelaySec: number;
  doubleParkedActive: number;
  workZoneSlowdownsCount: number;
  spillbackQueuesActive: number;
  generatorQueuedTotal: number;
  blockingBoxCount: number;
  pedestrianYieldsCount: number;
  speedCameraViolationsCount: number;
  kangarooBrakesCount: number;
  speedBumpSlowdownsCount: number;
  activeIncidentsCount: number;
  weatherIncidentsCount: number;
  closedRiverbankCount: number;
  closedUnderpassesCount: number;
  busLaneViolationsCount: number;
  busLaneDodgesCount: number;
  overtakesCount: number;
  transitDispatchedCount: number;
  behaviorCounts: Record<DriverBehavior, number>;
  vehicleTypeCounts: Record<VehicleType, number>;
  losDistribution: Record<LosGrade, number>;
  edgeMetrics: Record<string, EdgeMetrics>;
  nodeMetrics: Record<string, NodeMetrics>;
  layerStats: Record<string, { edgeCount: number; vehicleCount: number; avgSpeedKmh: number }>;
  topBottlenecks: Array<{
    kind: 'node' | 'edge';
    id: string;
    name: string;
    x: number;
    y: number;
    delaySec: number;
    queue: number;
    los: LosGrade;
  }>;
}

export interface SnapshotStats {
  label: string;
  timestamp: number;
  avgSpeedKmh: number;
  avgDelaySec: number;
  maxQueue: number;
  throughputPerHour: number;
  congestionIndex: number;
  overallLos: LosGrade;
  fuelLitersPerHour: number;
  co2KgPerHour: number;
  totalBudget: number;
}

export const COLOR_MODE_META: Record<ColorMode, { label: string; desc: string }> = {
  realistic: { label: 'واقعی', desc: 'آسفالت و خط‌کشی استاندارد' },
  by_layer: { label: 'بر اساس لایه', desc: 'رنگ اختصاصی هر لایه' },
  by_class: { label: 'نوع معبر', desc: 'بزرگراه، شریانی، محلی، رمپ' },
  by_los: { label: 'ترافیک (LOS)', desc: 'سبز روان تا قرمز قفل‌شده' },
  by_elevation: { label: 'ارتفاع و پل', desc: 'زیرگذر، هم‌سطح، پل ۱ و ۲' },
  by_speed: { label: 'سرعت مجاز', desc: 'از ۳۰ تا ۱۱۰ km/h' },
};

export const ROAD_CLASS_COLORS: Record<RoadClass, string> = {
  expressway: '#dc2626',
  bypass: '#991b1b',
  arterial: '#2563eb',
  collector: '#059669',
  service: '#d97706',
  ramp_off: '#ea580c',
  ramp_on: '#0284c7',
  ramp: '#f59e0b',
  local: '#64748b',
};

export const SPECIALIZED_LAYER_IDS = {
  busStops: 'lay_bus_stops',
  busRoutes: 'lay_bus_routes',
  taxiStands: 'lay_taxi_stands',
  busLanes: 'lay_bus_lanes',
  trMetro: 'lay_tr_metro',
  trBrt: 'lay_tr_brt',
  trBus: 'lay_tr_bus',
  trMidibus: 'lay_tr_midibus',
  trVan: 'lay_tr_van',
  trTaxi: 'lay_tr_taxi',
  trEbike: 'lay_tr_ebike',
  trEmoto: 'lay_tr_emoto',
  transitStops: 'lay_transit_stops',
  speedBumps: 'lay_speed_bumps',
  cameras: 'lay_cameras',
  signs: 'lay_signs',
  signals: 'lay_signals',
  utilities: 'lay_utilities',
  gisOverlays: 'lay_gis_overlays',
  liveTraffic: 'lay_live_traffic',
  blackspots: 'lay_blackspots',
  markingsSafety: 'lay_markings_safety',
  activeMobility: 'lay_active_mobility',
  streetLighting: 'lay_street_lighting',
  pavementCondition: 'lay_pavement_condition',
} as const;

export function createSpecializedLayerList(): NetworkLayer[] {
  return [
    {
      id: SPECIALIZED_LAYER_IDS.trMetro,
      name: 'مسیر مترو / قطار شهری',
      color: '#dc2626',
      visible: true,
      activeInSim: true,
      opacity: 0.95,
      isDefault: true,
      group: 'transit',
      description: 'خطوط قطار شهری (همپوشانی و پوشش پیاده‌روی ۶۰۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.trBrt,
      name: 'مسیر بی‌آرتی (BRT)',
      color: '#ea580c',
      visible: true,
      activeInSim: true,
      opacity: 0.92,
      isDefault: true,
      group: 'transit',
      description: 'کریدورهای اتوبوس تندرو (حریم ۴۵۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.trBus,
      name: 'مسیر اتوبوس شهری',
      color: '#2563eb',
      visible: true,
      activeInSim: true,
      opacity: 0.88,
      isDefault: true,
      group: 'transit',
      description: 'خطوط اتوبوس عادی (حریم ۴۰۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.trMidibus,
      name: 'مسیر میدل‌باس',
      color: '#0891b2',
      visible: true,
      activeInSim: true,
      opacity: 0.88,
      isDefault: true,
      group: 'transit',
      description: 'خطوط تغذیه‌کننده میدل‌باس (حریم ۳۵۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.trVan,
      name: 'مسیر ون خطی',
      color: '#7c3aed',
      visible: true,
      activeInSim: true,
      opacity: 0.88,
      isDefault: true,
      group: 'transit',
      description: 'خطوط ون شهری (حریم ۳۰۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.trTaxi,
      name: 'مسیر تاکسی خطی',
      color: '#ca8a04',
      visible: true,
      activeInSim: true,
      opacity: 0.88,
      isDefault: true,
      group: 'transit',
      description: 'مسیر تاکسی‌های خطی (حریم ۲۵۰m)',
    },
    {
      id: SPECIALIZED_LAYER_IDS.transitStops,
      name: 'ایستگاه‌های حمل‌ونقل عمومی',
      color: '#0f172a',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'transit',
      description: 'ایستگاه‌های مترو، BRT، اتوبوس، میدل‌باس، ون و تاکسی',
    },
    {
      id: SPECIALIZED_LAYER_IDS.busStops,
      name: 'ایستگاه‌های اتوبوس / BRT',
      color: '#e11d48',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'transit',
      description: 'خلیج‌های توقف و ایستگاه‌های اتوبوس',
    },
    {
      id: SPECIALIZED_LAYER_IDS.busRoutes,
      name: 'مسیر خطوط اتوبوس',
      color: '#0284c7',
      visible: true,
      activeInSim: true,
      opacity: 0.9,
      isDefault: true,
      group: 'transit',
      description: 'خطوط پیوسته و سرفاصله حرکت اتوبوس',
    },
    {
      id: SPECIALIZED_LAYER_IDS.taxiStands,
      name: 'ایستگاه‌ها و خطوط تاکسی',
      color: '#eab308',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'transit',
      description: 'ایستگاه‌های سوار/پیاده تاکسی خطی',
    },
    {
      id: SPECIALIZED_LAYER_IDS.busLanes,
      name: 'خطوط ویژه اتوبوس',
      color: '#be123c',
      visible: true,
      activeInSim: true,
      opacity: 0.95,
      isDefault: true,
      group: 'transit',
      description: 'معابر دارای لاین اختصاصی BRT/اتوبوس',
    },
    {
      id: SPECIALIZED_LAYER_IDS.speedBumps,
      name: 'سرعت‌گیرها و کاهنده‌ها',
      color: '#f59e0b',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'پلاستیکی، آسفالتی و برآمدگی عابر',
    },
    {
      id: SPECIALIZED_LAYER_IDS.cameras,
      name: 'دوربین‌های کنترل سرعت',
      color: '#dc2626',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'ثبت سرعت نقطه‌ای و میانگین مسیر',
    },
    {
      id: SPECIALIZED_LAYER_IDS.signs,
      name: 'تابلوهای راهنمایی و انحراف',
      color: '#0d9488',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'تابلو ممنوع، یک‌طرفه، انحراف و سرعت مجاز',
    },
    {
      id: SPECIALIZED_LAYER_IDS.signals,
      name: 'چراغ‌های راهنمایی',
      color: '#16a34a',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'نمایش و کنترل چراغ‌های تقاطع و میدان',
    },
    {
      id: SPECIALIZED_LAYER_IDS.utilities,
      name: 'تأسیسات (آب، فاضلاب، مترو)',
      color: '#0891b2',
      visible: false,
      activeInSim: true,
      opacity: 0.85,
      isDefault: true,
      group: 'utilities',
      description: 'دفع آب‌های سطحی، فاضلاب و مسیر قطار شهری',
    },
    {
      id: SPECIALIZED_LAYER_IDS.gisOverlays,
      name: 'لایه‌های GIS وارداتی',
      color: '#0f766e',
      visible: true,
      activeInSim: true,
      opacity: 0.85,
      isDefault: true,
      group: 'utilities',
      description: 'فایل‌های GeoJSON / KML / CSV واردشده توسط کاربر',
    },
    {
      id: SPECIALIZED_LAYER_IDS.liveTraffic,
      name: 'ترافیک زنده / الگوی ساعتی',
      color: '#16a34a',
      visible: true,
      activeInSim: true,
      opacity: 0.9,
      isDefault: true,
      group: 'control',
      description: 'رنگ‌آمیزی زنده یا آماری معابر بدون API پولی',
    },
    {
      id: SPECIALIZED_LAYER_IDS.blackspots,
      name: 'نقاط حادثه‌خیز و آمار تصادفات',
      color: '#991b1b',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'ثبت و پایش فوتی، جرحی و خسارتی با علت و راهکار اصلاحی',
    },
    {
      id: SPECIALIZED_LAYER_IDS.markingsSafety,
      name: 'خط‌کشی، چشم‌گربه‌ای و نرده عابر',
      color: '#eab308',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'شب‌نمای کانیو، نوشته مدرسه/آهسته، سرعت‌گیر رنگی و نرده حائل',
    },
    {
      id: SPECIALIZED_LAYER_IDS.activeMobility,
      name: 'مسیر دوچرخه و پیاده‌روی',
      color: '#10b981',
      visible: true,
      activeInSim: true,
      opacity: 0.95,
      isDefault: true,
      group: 'transit',
      description: 'مسیرهای دوچرخه‌سواری ایمن، پیاده‌رو و پل عابر پیاده',
    },
    {
      id: SPECIALIZED_LAYER_IDS.streetLighting,
      name: 'روشنایی معابر و تیرچراغ',
      color: '#fde047',
      visible: true,
      activeInSim: true,
      opacity: 1,
      isDefault: true,
      group: 'control',
      description: 'وضعیت روشنایی LED، تیرهای خاموش/کم‌نور و برآورد بازسازی شبکه',
    },
    {
      id: SPECIALIZED_LAYER_IDS.pavementCondition,
      name: 'وضعیت و خرابی روکش آسفالت',
      color: '#475569',
      visible: true,
      activeInSim: true,
      opacity: 0.95,
      isDefault: true,
      group: 'control',
      description: 'چاله، ترک تمساحی، شیارافتادگی و نشست حفاری مؤثر بر سرعت و ایمنی',
    },
  ];
}

export function createDefaultLayers(): { layers: Record<string, NetworkLayer>; layerOrder: string[] } {
  const list: NetworkLayer[] = [
    { id: 'lay_highway', name: 'بزرگراه‌ها و کنارگذر', color: '#dc2626', visible: true, activeInSim: true, opacity: 1, isDefault: true, group: 'roads', description: 'شریانی درجه ۱ (عرض لاین ۳.۵ تا ۳.۶ متر)' },
    { id: 'lay_arterial', name: 'بلوارها و شریانی اصلی', color: '#2563eb', visible: true, activeInSim: true, opacity: 1, isDefault: true, group: 'roads', description: 'شریانی اصلی شیراز (عرض لاین ۳.۲۵ متر)' },
    { id: 'lay_collector', name: 'معابر جمع‌کننده', color: '#059669', visible: true, activeInSim: true, opacity: 1, isDefault: true, group: 'roads', description: 'خیابان‌های رابط محلات (عرض لاین ۳.۰ متر)' },
    { id: 'lay_ramps', name: 'کندروها و رمپ‌ها', color: '#d97706', visible: true, activeInSim: true, opacity: 1, isDefault: true, group: 'roads', description: 'کندرو ۳.۰m و رمپ خروجی/ورودی ۳.۵m' },
    { id: 'lay_local', name: 'معابر محلی', color: '#64748b', visible: true, activeInSim: true, opacity: 0.92, isDefault: true, group: 'roads', description: 'کوچه و خیابان محلی (عرض لاین ۲.۷۵ متر)' },
    { id: 'lay_proposed', name: 'طرح‌های اصلاحی / پیشنهادی', color: '#9333ea', visible: true, activeInSim: true, opacity: 1, isDefault: true, group: 'roads', description: 'معابر و پل‌های جدید برای تست قبل/بعد' },
    ...createSpecializedLayerList(),
  ];
  const layers: Record<string, NetworkLayer> = {};
  const layerOrder: string[] = [];
  for (const l of list) {
    layers[l.id] = l;
    layerOrder.push(l.id);
  }
  return { layers, layerOrder };
}

export function ensureSpecializedLayers(net: ShirazNetwork): number {
  if (!net.layers) {
    const def = createDefaultLayers();
    net.layers = def.layers;
    net.layerOrder = def.layerOrder;
    return createSpecializedLayerList().length;
  }
  if (!net.layerOrder) {
    net.layerOrder = Object.keys(net.layers);
  }
  let added = 0;
  for (const l of createSpecializedLayerList()) {
    if (!net.layers[l.id]) {
      net.layers[l.id] = l;
      net.layerOrder.push(l.id);
      added++;
    } else if (!net.layers[l.id].group) {
      net.layers[l.id].group = l.group;
    }
  }
  return added;
}

export function defaultLayerIdForRoadClass(rc: RoadClass): string {
  switch (rc) {
    case 'expressway':
    case 'bypass':
      return 'lay_highway';
    case 'arterial':
      return 'lay_arterial';
    case 'collector':
      return 'lay_collector';
    case 'service':
    case 'ramp':
    case 'ramp_off':
    case 'ramp_on':
      return 'lay_ramps';
    default:
      return 'lay_local';
  }
}

export const DEFAULT_VEHICLE_MIX: VehicleMix = {
  car: 0.56,
  taxi: 0.14,
  motorcycle: 0.14,
  bus: 0.08,
  truck: 0.08,
};

export const DEFAULT_DRIVER_MIX: DriverMix = {
  cautious: 0.2,
  normal: 0.45,
  impatient: 0.18,
  reckless: 0.1,
  rule_breaker: 0.07,
};

export const DRIVER_BEHAVIOR_META: Record<
  DriverBehavior,
  {
    label: string;
    color: string;
    speedFactor: [number, number];
    headway: number;
    accelMult: number;
    laneAggression: number;
    redLightRisk: number;
    ignoresYellow: boolean;
    usesBusLane: boolean;
    desc: string;
  }
> = {
  cautious: { label: 'محتاط', color: '#0ea5e9', speedFactor: [0.76, 0.88], headway: 1.65, accelMult: 0.8, laneAggression: 0.15, redLightRisk: 0, ignoresYellow: false, usesBusLane: false, desc: 'سرعت مطمئنه، فاصله ایمن بالا، توقف زودهنگام پشت زرد' },
  normal: { label: 'عادی', color: '#22c55e', speedFactor: [0.94, 1.06], headway: 1.05, accelMult: 1, laneAggression: 0.4, redLightRisk: 0, ignoresYellow: false, usesBusLane: false, desc: 'رانندگی متعادل و تابع قوانین' },
  impatient: { label: 'عجول', color: '#f59e0b', speedFactor: [1.12, 1.24], headway: 0.65, accelMult: 1.28, laneAggression: 0.78, redLightRisk: 0.03, ignoresYellow: true, usesBusLane: false, desc: 'شتاب بالا، فاصله نزدیک، سبقت و عبور از چراغ زرد' },
  reckless: { label: 'بی‌احتیاط', color: '#f97316', speedFactor: [1.24, 1.42], headway: 0.48, accelMult: 1.48, laneAggression: 0.96, redLightRisk: 0.12, ignoresYellow: true, usesBusLane: true, desc: 'سرعت بالا، تغییر لاین پیاپی، ورود تهاجمی به میدان' },
  rule_breaker: { label: 'قانون‌گریز', color: '#dc2626', speedFactor: [1.18, 1.38], headway: 0.52, accelMult: 1.4, laneAggression: 0.92, redLightRisk: 0.34, ignoresYellow: true, usesBusLane: true, desc: 'تخلف از چراغ قرمز، استفاده از خط ویژه و بی‌توجهی به حق تقدم' },
};

export const MEDIAN_STYLE_META: Record<MedianStyle, { label: string; defaultWidth: number }> = {
  none: { label: 'بدون رفوژ', defaultWidth: 0 },
  double_yellow: { label: 'خط زرد دوبل', defaultWidth: 0.7 },
  concrete: { label: 'نیوجرسی بتنی', defaultWidth: 2 },
  curbed_wide: { label: 'رفوژ سنگفرش', defaultWidth: 3.4 },
  boulevard_green: { label: 'بلوار فضای سبز', defaultWidth: 4.5 },
};

export const LAND_USE_META: Record<
  LandUseType,
  {
    label: string;
    shortLabel: string;
    color: string;
    roofDark: string;
    defaultUnits: number;
    tripRate: number;
    morningBias: 'in' | 'out' | 'mixed';
    costPerUnit: number;
    isQueueGenerator?: boolean;
    defaultServers?: number;
    defaultQueueCap?: number;
    defaultServiceSec?: number;
    defaultParkingCap?: number;
  }
> = {
  residential_low: { label: 'مسکونی کم‌تراکم (ویلایی)', shortLabel: 'مسکونی', color: '#69cc47', roofDark: '#4da82e', defaultUnits: 12, tripRate: 2.2, morningBias: 'out', costPerUnit: 40 },
  residential_high: { label: 'مسکونی پرتراکم (آپارتمانی)', shortLabel: 'آپارتمان', color: '#3c8c26', roofDark: '#266117', defaultUnits: 28, tripRate: 2.6, morningBias: 'out', costPerUnit: 65 },
  commercial: { label: 'تجاری / مرکز خرید / مال', shortLabel: 'تجاری', color: '#2e6fd1', roofDark: '#1c4f9e', defaultUnits: 20, tripRate: 4.4, morningBias: 'mixed', costPerUnit: 110, isQueueGenerator: true, defaultServers: 2, defaultQueueCap: 8, defaultServiceSec: 40, defaultParkingCap: 60 },
  office_medical: { label: 'اداری / بیمارستان / دانشگاه', shortLabel: 'اداری/درمانی', color: '#6c2db8', roofDark: '#4b1a87', defaultUnits: 22, tripRate: 4, morningBias: 'in', costPerUnit: 100, defaultParkingCap: 45 },
  industrial: { label: 'صنعتی / انبار / بارانداز', shortLabel: 'صنعتی', color: '#6e7680', roofDark: '#495057', defaultUnits: 16, tripRate: 3.1, morningBias: 'in', costPerUnit: 85 },
  parking_hub: { label: 'پارکینگ طبقاتی / پایانه', shortLabel: 'پایانه', color: '#1f53a6', roofDark: '#143975', defaultUnits: 18, tripRate: 5, morningBias: 'in', costPerUnit: 140, isQueueGenerator: true, defaultServers: 2, defaultQueueCap: 10, defaultServiceSec: 35, defaultParkingCap: 120 },
  fuel_station: { label: 'پمپ بنزین / CNG (صف M/M/c/K)', shortLabel: 'پمپ بنزین', color: '#dc2626', roofDark: '#991b1b', defaultUnits: 24, tripRate: 7.5, morningBias: 'mixed', costPerUnit: 150, isQueueGenerator: true, defaultServers: 4, defaultQueueCap: 8, defaultServiceSec: 150, defaultParkingCap: 0 },
  school: { label: 'مدرسه / آموزشگاه (پیک صبح و ظهر)', shortLabel: 'مدرسه', color: '#f59e0b', roofDark: '#b45309', defaultUnits: 26, tripRate: 6.2, morningBias: 'in', costPerUnit: 95, isQueueGenerator: true, defaultServers: 2, defaultQueueCap: 5, defaultServiceSec: 45, defaultParkingCap: 12 },
  bakery: { label: 'نانوایی / کاربری پرتردد محلی', shortLabel: 'نانوایی', color: '#b45309', roofDark: '#78350f', defaultUnits: 18, tripRate: 8.2, morningBias: 'mixed', costPerUnit: 60, isQueueGenerator: true, defaultServers: 1, defaultQueueCap: 3, defaultServiceSec: 65, defaultParkingCap: 0 },
  hospital: { label: 'بیمارستان / درمانگاه شبانه‌روزی', shortLabel: 'بیمارستان', color: '#be123c', roofDark: '#881337', defaultUnits: 28, tripRate: 5.6, morningBias: 'in', costPerUnit: 170, isQueueGenerator: true, defaultServers: 3, defaultQueueCap: 10, defaultServiceSec: 85, defaultParkingCap: 80 },
};

export const ROAD_CLASS_META: Record<
  RoadClass,
  {
    label: string;
    shortLabel: string;
    defaultFwd: number;
    defaultBwd: number;
    speedLimit: number;
    laneWidth: number;
    median: boolean;
    medianStyle: MedianStyle;
    costPerMeter: number;
  }
> = {
  local: { label: 'معبر محلی (۲.۷۵m)', shortLabel: 'محلی', defaultFwd: 1, defaultBwd: 1, speedLimit: 35, laneWidth: 2.75, median: false, medianStyle: 'none', costPerMeter: 0.9 },
  collector: { label: 'خیابان جمع‌کننده (۳.۰m)', shortLabel: 'جمع‌کننده', defaultFwd: 2, defaultBwd: 2, speedLimit: 50, laneWidth: 3, median: false, medianStyle: 'none', costPerMeter: 1.3 },
  arterial: { label: 'بلوار شریانی (۳.۲۵m)', shortLabel: 'بلوار', defaultFwd: 2, defaultBwd: 2, speedLimit: 65, laneWidth: 3.25, median: true, medianStyle: 'boulevard_green', costPerMeter: 2.1 },
  expressway: { label: 'بزرگراه شهری (۳.۵m)', shortLabel: 'بزرگراه', defaultFwd: 3, defaultBwd: 3, speedLimit: 90, laneWidth: 3.5, median: true, medianStyle: 'concrete', costPerMeter: 3.2 },
  service: { label: 'کندرو موازی (۳.۰m)', shortLabel: 'کندرو', defaultFwd: 2, defaultBwd: 0, speedLimit: 40, laneWidth: 3, median: false, medianStyle: 'none', costPerMeter: 1.1 },
  bypass: { label: 'کنارگذر / کمربندی (۳.۶m)', shortLabel: 'کنارگذر', defaultFwd: 3, defaultBwd: 3, speedLimit: 95, laneWidth: 3.6, median: true, medianStyle: 'concrete', costPerMeter: 2.8 },
  ramp_off: { label: 'خروجی اصلی به فرعی (۳.۵m)', shortLabel: 'خروجی رمپ', defaultFwd: 1, defaultBwd: 0, speedLimit: 45, laneWidth: 3.5, median: false, medianStyle: 'none', costPerMeter: 1.8 },
  ramp_on: { label: 'ورودی فرعی به اصلی (۳.۵m)', shortLabel: 'ورودی رمپ', defaultFwd: 1, defaultBwd: 0, speedLimit: 50, laneWidth: 3.5, median: false, medianStyle: 'none', costPerMeter: 1.8 },
  ramp: { label: 'رمپ پل / تبادل (۳.۵m)', shortLabel: 'رمپ', defaultFwd: 1, defaultBwd: 0, speedLimit: 50, laneWidth: 3.5, median: false, medianStyle: 'none', costPerMeter: 2.5 },
};

export const DEMAND_PRESET_META: Record<
  DemandPreset,
  { label: string; multiplier: number; description: string }
> = {
  morning: { label: 'اوج صبحگاهی', multiplier: 1.15, description: 'سفرهای مسکونی به سمت مرکز شهر، دانشگاه و ادارات' },
  midday: { label: 'جریان میانروز', multiplier: 0.85, description: 'تقاضای متعادل بین تمامی کاربری‌ها' },
  evening: { label: 'اوج عصرگاهی', multiplier: 1.35, description: 'بازگشت به خانه و موج سفر به مراکز خرید و تفریحی' },
  peak_crisis: { label: 'بحران ترافیک', multiplier: 1.75, description: 'سناریوی حداکثر بار برای آزمون گلوگاه‌ها و طرح‌های اصلاحی' },
  custom: { label: 'سفارشی', multiplier: 1, description: 'تنظیم دستی ضریب تقاضا توسط طراح' },
};

export const SERVICE_ROAD_PRESETS: Record<
  Exclude<ServiceRoadPresetId, 'custom'>,
  { label: string; desc: string; spec: ServiceRoadSpec }
> = {
  iran_415_expressway: {
    label: 'بزرگراه شهری (نشریه ۴۱۵)',
    desc: 'رفوژ ۴.۵m سبز · کندرو ۲×۳.۰m · رمپ ۴.۵m',
    spec: {
      preset: 'iran_415_expressway', side: 1, separatorWidth: 4.5, separatorStyle: 'boulevard_green',
      serviceLanesFwd: 2, serviceLanesBwd: 0, serviceLaneWidth: 3, serviceSpeedLimit: 45,
      includeOffRamp: true, offRampLanes: 1, offRampWidth: 4.5, offRampLength: 45, offRampSpeed: 50,
      includeOnRamp: true, onRampLanes: 1, onRampWidth: 4.5, onRampLength: 50, onRampSpeed: 55,
      startOffset: 10, endOffset: 10, targetLength: 260,
    },
  },
  iran_415_arterial: {
    label: 'بلوار شریانی (استاندارد)',
    desc: 'رفوژ ۳.۵m سنگفرش · کندرو ۲×۳.۰m · رمپ ۴.۰m',
    spec: {
      preset: 'iran_415_arterial', side: 1, separatorWidth: 3.5, separatorStyle: 'curbed_wide',
      serviceLanesFwd: 2, serviceLanesBwd: 0, serviceLaneWidth: 3, serviceSpeedLimit: 40,
      includeOffRamp: true, offRampLanes: 1, offRampWidth: 4, offRampLength: 35, offRampSpeed: 45,
      includeOnRamp: true, onRampLanes: 1, onRampWidth: 4, onRampLength: 35, onRampSpeed: 45,
      startOffset: 6, endOffset: 6, targetLength: 220,
    },
  },
  compact_urban: {
    label: 'بافت متراکم (حداقل عرض)',
    desc: 'نیوجرسی ۲.۰m · کندرو ۱×۳.۵m · رمپ ۳.۵m',
    spec: {
      preset: 'compact_urban', side: 1, separatorWidth: 2, separatorStyle: 'concrete',
      serviceLanesFwd: 1, serviceLanesBwd: 0, serviceLaneWidth: 3.5, serviceSpeedLimit: 30,
      includeOffRamp: true, offRampLanes: 1, offRampWidth: 3.5, offRampLength: 24, offRampSpeed: 35,
      includeOnRamp: true, onRampLanes: 1, onRampWidth: 3.5, onRampLength: 24, onRampSpeed: 35,
      startOffset: 0, endOffset: 0, targetLength: 160,
    },
  },
};

export const DEFAULT_BYPASS_SPEC: BypassSpec = {
  side: -1,
  offsetClearDist: 55,
  lanesForward: 2,
  lanesBackward: 2,
  laneWidth: 3.6,
  medianWidth: 2.4,
  elevation: 1,
  speedLimit: 95,
  targetLength: 320,
  startOffset: 0,
  endOffset: 0,
};

export const ROAD_MODIFIER_META: Record<
  RoadModifierKind,
  {
    label: string;
    shortLabel: string;
    defaultWidth: number;
    defaultLen: number;
    defaultTaper: number;
    color: string;
  }
> = {
  widening: { label: 'افزایش عرض معبر', shortLabel: 'تعریض', defaultWidth: 3, defaultLen: 50, defaultTaper: 12, color: '#0284c7' },
  sidewalk_convert: { label: 'تخصیص پیاده‌راه به خیابان', shortLabel: 'از پیاده‌راه', defaultWidth: 1.5, defaultLen: 45, defaultTaper: 10, color: '#d97706' },
  bus_bay: { label: 'عقب‌نشینی ایستگاه اتوبوس', shortLabel: 'خلیج اتوبوس', defaultWidth: 3, defaultLen: 26, defaultTaper: 10, color: '#dc2626' },
  parking_bay: { label: 'عقب‌نشینی پارک حاشیه‌ای', shortLabel: 'پارکینگ', defaultWidth: 2.4, defaultLen: 36, defaultTaper: 6, color: '#475569' },
  narrowing: { label: 'تعریض پیاده‌راه (تنگ‌کردن)', shortLabel: 'تنگ‌کردن', defaultWidth: 1.5, defaultLen: 20, defaultTaper: 6, color: '#65a30d' },
};

export const UTURN_KIND_META: Record<UTurnKind, string> = {
  median_cut: 'بریدگی رفوژ',
  loop: 'حلقه جانبی',
  signalized_cut: 'بریدگی چراغ‌دار',
  jug_handle: 'رمپ دوربرگردان جانبی',
};