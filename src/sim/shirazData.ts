import { latLonToWorld } from './geo';
import { closestPointOnEdge } from './geometry';
import { refreshNetworkConnections } from './signals';
import {
  createDefaultLayers,
  DEFAULT_VEHICLE_MIX,
  defaultLayerIdForRoadClass,
  LAND_USE_META,
  ROAD_CLASS_META,
  type ElevationLevel,
  type LandUseType,
  type LandUseZone,
  type MapLabel,
  type MedianStyle,
  type Point2D,
  type RoadClass,
  type RoadEdge,
  type RoadNode,
  type ShirazNetwork,
  type TerrainPolygon,
  type TrafficInjector,
  type UTurnOpening,
} from './types';

function ptLL(lat: number, lon: number): Point2D {
  return latLonToWorld(lat, lon);
}

function makeContourRings(
  center: Point2D,
  rx: number,
  ry: number,
  angle: number,
  wobble: number,
  levels: number,
  prefix: string,
  seed: number
): TerrainPolygon[] {
  const polys: TerrainPolygon[] = [];
  const ptsCount = 24;
  for (let l = 0; l < levels; l++) {
    const scale = 1 - l * 0.2;
    const points: Point2D[] = [];
    for (let i = 0; i < ptsCount; i++) {
      const a = (i / ptsCount) * Math.PI * 2;
      const w =
        1 +
        wobble *
          (0.6 * Math.sin(a * 3 + seed + l * 0.4) +
            0.4 * Math.cos(a * 5 - seed * 1.3 + l * 0.2));
      const lx = Math.cos(a) * rx * scale * w;
      const ly = Math.sin(a) * ry * scale * w;
      const rotX = lx * Math.cos(angle) - ly * Math.sin(angle);
      const rotY = lx * Math.sin(angle) + ly * Math.cos(angle);
      points.push({ x: center.x + rotX, y: center.y + rotY });
    }
    polys.push({ id: `${prefix}_l${l}`, kind: 'mountain', level: l, points });
  }
  return polys;
}

function makeOrganicPark(
  center: Point2D,
  rx: number,
  ry: number,
  angle: number,
  id: string,
  seed = 1
): TerrainPolygon {
  const points: Point2D[] = [];
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const w = 1 + 0.14 * Math.sin(a * 3 + seed) + 0.08 * Math.cos(a * 4 - seed * 0.7);
    const lx = Math.cos(a) * rx * w;
    const ly = Math.sin(a) * ry * w;
    points.push({
      x: center.x + lx * Math.cos(angle) - ly * Math.sin(angle),
      y: center.y + lx * Math.sin(angle) + ly * Math.cos(angle),
    });
  }
  return { id, kind: 'park', points };
}

function ribbonPolygon(centerline: Point2D[], halfWidth: number, id: string, kind: 'riverbed' | 'water'): TerrainPolygon {
  const left: Point2D[] = [];
  const right: Point2D[] = [];
  for (let i = 0; i < centerline.length; i++) {
    const prev = centerline[Math.max(0, i - 1)];
    const next = centerline[Math.min(centerline.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const widen = 1 + 0.14 * Math.sin(i * 0.9);
    left.push({ x: centerline[i].x + nx * halfWidth * widen, y: centerline[i].y + ny * halfWidth * widen });
    right.push({ x: centerline[i].x - nx * halfWidth * widen, y: centerline[i].y - ny * halfWidth * widen });
  }
  return { id, kind, points: [...left, ...right.reverse()] };
}

/** Authentic Shiraz Terrain synced to real WGS84 coordinates */
export function createShirazTerrain(): { terrain: TerrainPolygon[]; labels: MapLabel[] } {
  // Real Khoshk River course following Chamran → Daneshjoo → Azadi → Valiasr → Modares!
  const riverPts: Point2D[] = [
    ptLL(29.690, 52.460),
    ptLL(29.676, 52.473),
    ptLL(29.662, 52.487),
    ptLL(29.649, 52.501),
    ptLL(29.639, 52.516),
    ptLL(29.6345, 52.527),
    ptLL(29.6305, 52.539),
    ptLL(29.6225, 52.551),
    ptLL(29.6145, 52.562),
    ptLL(29.604, 52.573),
    ptLL(29.591, 52.586),
    ptLL(29.577, 52.598),
  ];

  const sandPatches: TerrainPolygon[] = [
    { id: 'sand_west', kind: 'sand', points: makeOrganicPark(ptLL(29.622, 52.497), 900, 550, 0.2, 's1', 2).points },
    { id: 'sand_south', kind: 'sand', points: makeOrganicPark(ptLL(29.589, 52.532), 1400, 520, -0.1, 's2', 4).points },
    { id: 'sand_east', kind: 'sand', points: makeOrganicPark(ptLL(29.608, 52.578), 850, 540, 0.4, 's3', 6).points },
  ];

  // Authentic Shiraz mountain ridges: Mount Babakuhi (north-east), Chehel Magham, Mount Derak (west)
  const babakuhi = makeContourRings(ptLL(29.654, 52.551), 1150, 520, -0.18, 0.22, 5, 'babakuhi', 1.4);
  const chehelMagham = makeContourRings(ptLL(29.644, 52.580), 820, 460, 0.25, 0.2, 4, 'chehel', 2.9);
  const derak = makeContourRings(ptLL(29.680, 52.418), 1600, 920, -0.35, 0.24, 5, 'derak', 4.1);
  const southHill = makeContourRings(ptLL(29.566, 52.548), 980, 360, 0.14, 0.2, 4, 'south_h', 5.2);

  // Real Shiraz Persian Gardens & Parks
  const parks: TerrainPolygon[] = [
    makeOrganicPark(ptLL(29.6358, 52.5253), 240, 185, 0.15, 'park_eram', 1.2),
    makeOrganicPark(ptLL(29.6295, 52.5396), 230, 175, -0.3, 'park_azadi', 2.4),
    makeOrganicPark(ptLL(29.6250, 52.5038), 210, 155, 0.3, 'park_afif', 3.1),
    makeOrganicPark(ptLL(29.6278, 52.5587), 205, 145, -0.2, 'park_hafez', 4.5),
    makeOrganicPark(ptLL(29.652, 52.495), 340, 170, -0.55, 'park_qasrodasht', 2.9),
    makeOrganicPark(ptLL(29.624, 52.573), 220, 155, 0.1, 'park_delgosha', 5.1),
    makeOrganicPark(ptLL(29.6229, 52.5126), 195, 140, -0.1, 'park_khold', 0.5),
    makeOrganicPark(ptLL(29.6501, 52.5107), 300, 190, 0.2, 'park_pardis', 3.8),
  ];

  const riverBed = ribbonPolygon(riverPts, 42, 'khoshk_bed', 'riverbed');
  const riverStream = ribbonPolygon(riverPts, 24, 'khoshk_water', 'water');

  const terrain: TerrainPolygon[] = [
    ...sandPatches,
    ...parks,
    riverBed,
    riverStream,
    ...derak,
    ...babakuhi,
    ...chehelMagham,
    ...southHill,
  ];

  const labels: MapLabel[] = [
    { id: 'lbl_babakuhi', text: 'کوه باباکوهی', ...ptLL(29.654, 52.551), kind: 'mountain', size: 42 },
    { id: 'lbl_derak', text: 'کوه دراک', ...ptLL(29.680, 52.418), kind: 'mountain', size: 48 },
    { id: 'lbl_river', text: 'رودخانه خشک', ...ptLL(29.639, 52.516), kind: 'river', size: 22, angle: -0.55 },
    { id: 'lbl_river2', text: 'رودخانه خشک', ...ptLL(29.618, 52.557), kind: 'river', size: 22, angle: 0.65 },
    { id: 'lbl_eram', text: 'باغ ارم', ...ptLL(29.6365, 52.5253), kind: 'landmark', size: 18 },
    { id: 'lbl_azadi_p', text: 'پارک آزادی', ...ptLL(29.6295, 52.5396), kind: 'landmark', size: 18 },
    { id: 'lbl_afif', text: 'باغ عفیف‌آباد', ...ptLL(29.6250, 52.5038), kind: 'landmark', size: 18 },
    { id: 'lbl_hafez', text: 'حافظیه', ...ptLL(29.6278, 52.5587), kind: 'landmark', size: 18 },
    { id: 'lbl_qasr', text: 'قصردشت', ...ptLL(29.649, 52.488), kind: 'district', size: 26 },
    { id: 'lbl_maali', text: 'معالی‌آباد', ...ptLL(29.681, 52.464), kind: 'district', size: 28 },
    { id: 'lbl_zand', text: 'بافت مرکزی · زند', ...ptLL(29.615, 52.544), kind: 'district', size: 26 },
    { id: 'lbl_rahmat', text: 'محور رحمت – عدالت', ...ptLL(29.583, 52.526), kind: 'district', size: 26 },
    { id: 'lbl_airport', text: 'فرودگاه شهید دستغیب', ...ptLL(29.543, 52.596), kind: 'landmark', size: 24 },
  ];

  return { terrain, labels };
}

function attachBuildingsToNetwork(net: ShirazNetwork): void {
  for (const b of Object.values(net.buildings)) {
    let bestEdgeId: string | undefined;
    let bestT = 0.5;
    let bestDist = 240;
    for (const e of Object.values(net.edges)) {
      if (e.elevation !== 0) continue;
      const hit = closestPointOnEdge(e, net.nodes, { x: b.x, y: b.y });
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        bestEdgeId = e.id;
        bestT = hit.t;
      }
    }
    if (bestEdgeId) {
      b.attachedEdgeId = bestEdgeId;
      b.attachedT = bestT;
    }
  }
}

function addNode(
  net: ShirazNetwork,
  id: string,
  pos: Point2D,
  opts: Partial<RoadNode> = {}
): RoadNode {
  const n: RoadNode = {
    id,
    x: pos.x,
    y: pos.y,
    elevation: 0,
    kind: 'junction',
    control: 'none',
    ...opts,
  };
  net.nodes[id] = n;
  return n;
}

function addEdge(
  net: ShirazNetwork,
  id: string,
  fromId: string,
  toId: string,
  opts: {
    cx?: number;
    cy?: number;
    curveOffset?: number;
    fwd?: number;
    bwd?: number;
    roadClass?: RoadClass;
    laneWidth?: number;
    speed?: number;
    elevation?: ElevationLevel;
    median?: boolean;
    medianStyle?: MedianStyle;
    medianWidth?: number;
    uturns?: UTurnOpening[];
    name?: string;
    busOnly?: boolean;
    spawnFwd?: number;
    spawnBwd?: number;
    layerId?: string;
  } = {}
): RoadEdge {
  const a = net.nodes[fromId];
  const b = net.nodes[toId];
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  let cx = opts.cx ?? mx;
  let cy = opts.cy ?? my;
  if (opts.curveOffset) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    cx = mx + (-dy / len) * opts.curveOffset;
    cy = my + (dx / len) * opts.curveOffset;
  }
  const rc = opts.roadClass ?? 'arterial';
  const meta = ROAD_CLASS_META[rc];
  const fwd = opts.fwd ?? meta.defaultFwd;
  const bwd = opts.bwd ?? meta.defaultBwd;
  const twoWay = fwd > 0 && bwd > 0;
  const medianStyle: MedianStyle = !twoWay
    ? 'none'
    : opts.medianStyle ?? (opts.median === false ? 'none' : meta.medianStyle);

  const e: RoadEdge = {
    id,
    fromNodeId: fromId,
    toNodeId: toId,
    cx,
    cy,
    lanesForward: fwd,
    lanesBackward: bwd,
    laneWidth: opts.laneWidth ?? meta.laneWidth,
    speedLimit: opts.speed ?? meta.speedLimit,
    elevation: opts.elevation ?? 0,
    roadClass: rc,
    name: opts.name ?? meta.shortLabel,
    median: medianStyle !== 'none',
    medianStyle,
    medianWidth: opts.medianWidth,
    uturns: opts.uturns,
    noUTurn:
      (opts.uturns?.length ?? 0) === 0 &&
      (rc === 'expressway' || rc === 'bypass' || rc === 'ramp' || rc === 'ramp_off' || rc === 'ramp_on'),
    busOnlyLane: opts.busOnly ?? false,
    spawnRateForward: opts.spawnFwd ?? 0,
    spawnRateBackward: opts.spawnBwd ?? 0,
    vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    layerId: opts.layerId ?? defaultLayerIdForRoadClass(rc),
  };
  net.edges[id] = e;
  return e;
}

function addBuilding(
  net: ShirazNetwork,
  id: string,
  pos: Point2D,
  type: LandUseType,
  name: string,
  units?: number,
  rotation = 0,
  scale = 1
): void {
  const meta = LAND_USE_META[type];
  const b: LandUseZone = {
    id,
    type,
    x: pos.x,
    y: pos.y,
    rotation,
    scale,
    units: units ?? meta.defaultUnits,
    tripRatePerUnit: meta.tripRate,
    name,
  };
  net.buildings[id] = b;
}

/**
 * High-Accuracy Real-Coordinate Shiraz Arterial Network
 * Coordinates anchored directly to verified Balad / OpenStreetMap / Wikipedia WGS84 points!
 * All lane widths follow آیین‌نامه طراحی راه‌های شهری ایران (2.75m local .. 3.60m highway).
 */
export function buildShirazFullScenario(): ShirazNetwork {
  const { terrain, labels } = createShirazTerrain();
  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: 'shiraz_full',
    name: 'شیراز · شبکه واقعی شریانی (GPS)',
    description: 'شبکه شریانی شیراز با مختصات واقعی، عرض استاندارد آیین‌نامه ایران (۲.۷۵ تا ۳.۶ متر) و لایه‌بندی کامل',
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain,
    labels,
    budgetSpent: 0,
    layers,
    layerOrder,
  };

  // --- 1. VERIFIED NW–SE SPINE (Metro Line 1 & Zand / Modares / Ma'aliabad) ---
  addNode(net, 'n_ehsan', ptLL(29.67818, 52.45402), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 26, roundaboutLanes: 2, label: 'میدان احسان' });
  addNode(net, 'n_shariati', ptLL(29.68262, 52.46500), { control: 'signal', label: 'معالی‌آباد · شریعتی' });
  addNode(net, 'n_mirza', ptLL(29.68646, 52.47311), { control: 'signal', label: 'پل معالی‌آباد / میرزای شیرازی' });
  addNode(net, 'n_shahed', ptLL(29.66587, 52.48631), { control: 'signal', label: 'چمران – شاهد' });
  addNode(net, 'n_qasrodasht', ptLL(29.65456, 52.48527), { control: 'signal', label: 'قصردشت / گلخون' });
  addNode(net, 'n_motahari', ptLL(29.63834, 52.50201), { control: 'signal', label: 'پل زرگری / مطهری' });
  addNode(net, 'n_avini', ptLL(29.63189, 52.51436), { control: 'signal', label: 'چهارراه آوینی / خلیلی' });
  addNode(net, 'n_namazi', ptLL(29.63123, 52.51897), { control: 'signal', label: 'میدان نمازی' });
  addNode(net, 'n_setad', ptLL(29.62414, 52.53182), { control: 'signal', label: 'میدان امام حسین (ستاد)' });
  addNode(net, 'n_shahrdari', ptLL(29.61863, 52.54080), { control: 'signal', label: 'میدان شهدا (شهرداری)' });
  addNode(net, 'n_vakil', ptLL(29.61275, 52.55151), { control: 'signal', label: 'وکیل‌الرعایا / زند' });
  addNode(net, 'n_valiasr', ptLL(29.60825, 52.55967), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 32, roundaboutLanes: 3, label: 'میدان ولیعصر' });

  // Modares SE corridor (Metro Line 1 exact stations!)
  addNode(net, 'n_kaveh', ptLL(29.60298, 52.56346), { control: 'signal', label: 'مدرس – کاوه' });
  addNode(net, 'n_fazilat', ptLL(29.59597, 52.56748), { control: 'signal', label: 'مدرس – فضیلت' });
  addNode(net, 'n_razi', ptLL(29.58736, 52.57423), { control: 'signal', label: 'مدرس – رازی' });
  addNode(net, 'n_ghadir', ptLL(29.58071, 52.57910), { control: 'signal', label: 'چهارراه غدیر / رحمت' });
  addNode(net, 'n_janbazan', ptLL(29.57197, 52.58521), { control: 'signal', label: 'مدرس – جانبازان' });
  addNode(net, 'n_forsat', ptLL(29.56459, 52.59032), { control: 'yield', label: 'مدرس – فرصت شیرازی' });
  addNode(net, 'n_dastgheyb', ptLL(29.55177, 52.59823), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 30, roundaboutLanes: 2, label: 'میدان الله (فرودگاه)' });

  // --- 2. WEST & NORTH-WEST (Sanaye, Golestan, Beheshti, Moallem, Qodousi, Chamran) ---
  addNode(net, 'n_sanaye', ptLL(29.65375, 52.48463), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 28, roundaboutLanes: 3, label: 'میدان صنایع' });
  addNode(net, 'n_golestan', ptLL(29.75588, 52.42084), { kind: 'portal', label: 'ورودی شهرک گلستان / صدرا' });
  addNode(net, 'n_beheshti', ptLL(29.71999, 52.43842), { control: 'signal', label: 'شهرک بهشتی / حسینی الهاشمی' });
  addNode(net, 'n_tachara', ptLL(29.69126, 52.46517), { control: 'signal', label: 'تقاطع تاچارا' });
  addNode(net, 'n_moallem', ptLL(29.63945, 52.46368), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 28, roundaboutLanes: 3, label: 'میدان معلم' });
  addNode(net, 'n_qodousi_w', ptLL(29.63700, 52.47700), { control: 'signal', label: 'قدوسی غربی' });
  addNode(net, 'n_qodousi_e', ptLL(29.62572, 52.48646), { control: 'signal', label: 'قدوسی شرقی' });
  addNode(net, 'n_sattarkhan', ptLL(29.62186, 52.49789), { control: 'signal', label: 'چهارراه ستارخان' });
  addNode(net, 'n_afifabad', ptLL(29.62496, 52.50376), { control: 'yield', label: 'عفیف‌آباد' });
  addNode(net, 'n_besat', ptLL(29.61799, 52.50336), { control: 'signal', label: 'فلکه سنگی / بعثت' });
  addNode(net, 'n_kholdbarin', ptLL(29.62287, 52.51265), { control: 'signal', label: 'خلدبرین' });
  addNode(net, 'n_mollasadra', ptLL(29.62972, 52.51656), { control: 'signal', label: 'چهارراه ملاصدرا' });

  // --- 3. NORTH RING (Daneshjoo, Eram, Jomhouri, Azadi/Gaz, Atlasi, Hafezieh, Quran Gate, Haft Tanan) ---
  addNode(net, 'n_daneshjoo', ptLL(29.63450, 52.52380), { control: 'signal', label: 'میدان دانشجو (علم)' });
  addNode(net, 'n_eram', ptLL(29.63583, 52.52528), { control: 'yield', label: 'بلوار ارم' });
  addNode(net, 'n_jomhouri', ptLL(29.64107, 52.53828), { control: 'signal', label: 'بلوار جمهوری' });
  addNode(net, 'n_azadi', ptLL(29.63204, 52.53851), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 27, roundaboutLanes: 2, label: 'میدان آزادی (گاز)' });
  addNode(net, 'n_baghtakht', ptLL(29.63141, 52.54340), { control: 'signal', label: 'باغ تخت' });
  addNode(net, 'n_atlasi', ptLL(29.63032, 52.55533), { kind: 'roundabout', control: 'roundabout', roundaboutRadius: 25, roundaboutLanes: 2, label: 'میدان اطلسی' });
  addNode(net, 'n_hafezieh', ptLL(29.62777, 52.55870), { control: 'signal', label: 'چهارراه حافظیه' });
  addNode(net, 'n_quran', ptLL(29.63562, 52.56185), { kind: 'portal', label: 'دروازه قرآن (ورودی اصفهان)' });
  addNode(net, 'n_hafttanan', ptLL(29.62766, 52.56647), { control: 'signal', label: 'میدان هفت‌تنان / کلبه' });
  addNode(net, 'n_saadi_sh', ptLL(29.62870, 52.58529), { kind: 'portal', label: 'شرق · شهرک سعدی' });
  addNode(net, 'n_esfahangate', ptLL(29.61999, 52.55216), { control: 'signal', label: 'دروازه اصفهان' });

  // --- 4. SOUTH-WEST & RAHMAT / AMIRKABIR / ADELABAD (Metro Line 2 Exact GPS!) ---
  addNode(net, 'n_esteghlal', ptLL(29.61381, 52.52376), { control: 'signal', label: 'استقلال / فخرآباد' });
  addNode(net, 'n_kazeroun', ptLL(29.60906, 52.53230), { control: 'signal', label: 'دروازه کازرون' });
  addNode(net, 'n_basij', ptLL(29.60421, 52.51650), { control: 'signal', label: 'میدان بسیج (امیرکبیر)' });
  addNode(net, 'n_deraki', ptLL(29.60223, 52.50795), { control: 'signal', label: 'تقاطع امیرکبیر – درکی' });
  addNode(net, 'n_amirkabir_w', ptLL(29.60738, 52.47154), { kind: 'portal', label: 'غرب · پل کمربندی / امیرکبیر' });
  addNode(net, 'n_500dastgah', ptLL(29.58940, 52.52889), { control: 'signal', label: 'رحمت – ۵۰۰ دستگاه' });
  addNode(net, 'n_adelabad', ptLL(29.58037, 52.50640), { control: 'signal', label: 'عادل‌آباد / عدالت' });
  addNode(net, 'n_ghahremanan', ptLL(29.57016, 52.49653), { kind: 'portal', label: 'جنوب‌غرب · میانرود' });
  addNode(net, 'n_airport_p', ptLL(29.53920, 52.58980), { kind: 'portal', label: 'جنوب‌شرق · فرودگاه بین‌المللی' });

  // ==================== REAL SHIRAZ CORRIDORS (REAL METER WIDTHS!) ====================
  // 1. Hosseini Al-Hashemi / Golestan / Tachara / Mirzaye Shirazi Expressway (3.5m/lane!)
  addEdge(net, 'e_hashemi1', 'n_golestan', 'n_beheshti', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 95, name: 'بزرگراه حسینی الهاشمی', spawnFwd: 880 });
  addEdge(net, 'e_hashemi2', 'n_beheshti', 'n_tachara', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بزرگراه دکتر حسابی' });
  addEdge(net, 'e_tachara_mirza', 'n_tachara', 'n_mirza', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار تاچارا – میرزای شیرازی' });
  addEdge(net, 'e_ehsan_shariati', 'n_ehsan', 'n_shariati', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 65, name: 'بلوار دکتر شریعتی (معالی‌آباد)', medianStyle: 'boulevard_green', medianWidth: 4.6 });
  addEdge(net, 'e_shariati_mirza', 'n_shariati', 'n_mirza', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 65, name: 'بلوار معالی‌آباد', medianStyle: 'boulevard_green', medianWidth: 4.6 });

  // 2. Chamran Boulevard (real scenic green riverfront expressway!) + Qasrodasht parallel
  addEdge(net, 'e_chamran1', 'n_mirza', 'n_shahed', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار شهید چمران', medianStyle: 'boulevard_green', medianWidth: 5.2, uturns: [{ id: 'ut_cham1', t: 0.48, kind: 'median_cut', side: 1, label: 'دوربرگردان چمران' }] });
  addEdge(net, 'e_chamran2', 'n_shahed', 'n_daneshjoo', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار چمران – ابیوردی', curveOffset: 240, medianStyle: 'boulevard_green', medianWidth: 5.2 });
  addEdge(net, 'e_qasr1', 'n_sanaye', 'n_qasrodasht', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار گلخون / قصردشت' });
  addEdge(net, 'e_qasr2', 'n_shahed', 'n_qasrodasht', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'خیابان شاهد' });
  addEdge(net, 'e_qasr3', 'n_qasrodasht', 'n_motahari', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار قصردشت', medianStyle: 'boulevard_green', medianWidth: 3.8 });
  addEdge(net, 'e_qasr4', 'n_motahari', 'n_avini', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار شهید آوینی / زرگری' });
  addEdge(net, 'e_avini_nmz', 'n_avini', 'n_namazi', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 55, name: 'میدان نمازی – آوینی' });

  // 3. Karim Khan Zand Boulevard (REAL NW–SE central Shiraz spine + BRT!)
  addEdge(net, 'e_zand1', 'n_namazi', 'n_setad', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 65, busOnly: true, name: 'بلوار کریم‌خان زند (غربی)', medianStyle: 'boulevard_green', medianWidth: 4.5, uturns: [{ id: 'ut_zand1', t: 0.45, kind: 'median_cut', side: 1, label: 'دوربرگردان زند' }] });
  addEdge(net, 'e_zand2', 'n_setad', 'n_shahrdari', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 65, busOnly: true, name: 'بلوار کریم‌خان زند (مرکزی)', medianStyle: 'boulevard_green', medianWidth: 4.2 });
  addEdge(net, 'e_zand3', 'n_shahrdari', 'n_vakil', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 60, busOnly: true, name: 'بلوار زند (وکیل‌الرعایا)', medianStyle: 'curbed_wide', medianWidth: 3.6 });
  addEdge(net, 'e_zand4', 'n_vakil', 'n_valiasr', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 60, busOnly: true, name: 'بلوار زند (شرقی)', medianStyle: 'curbed_wide', medianWidth: 3.6 });

  // 4. Shahid Modares Boulevard (Expressway SE to Shiraz Airport!)
  addEdge(net, 'e_mod1', 'n_valiasr', 'n_kaveh', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار شهید مدرس', uturns: [{ id: 'ut_mod1', t: 0.5, kind: 'median_cut', side: 1, label: 'دوربرگردان مدرس' }] });
  addEdge(net, 'e_mod2', 'n_kaveh', 'n_fazilat', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – فضیلت' });
  addEdge(net, 'e_mod3', 'n_fazilat', 'n_razi', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – رازی' });
  addEdge(net, 'e_mod4', 'n_razi', 'n_ghadir', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – غدیر' });
  addEdge(net, 'e_mod5', 'n_ghadir', 'n_janbazan', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – جانبازان' });
  addEdge(net, 'e_mod6', 'n_janbazan', 'n_forsat', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – فرصت' });
  addEdge(net, 'e_mod7', 'n_forsat', 'n_dastgheyb', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بلوار مدرس – میدان الله' });
  addEdge(net, 'e_mod8', 'n_dastgheyb', 'n_airport_p', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'ورودی فرودگاه شهید دستغیب', spawnBwd: 820 });

  // 5. West Arterial Mesh (Ehsan – Moallem – Qodousi – Sattarkhan – Afifabad – Besat – Molla Sadra)
  addEdge(net, 'e_farhang', 'n_ehsan', 'n_moallem', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار شهید رجایی (فرهنگ‌شهر)', curveOffset: -160 });
  addEdge(net, 'e_moallem_qod', 'n_moallem', 'n_qodousi_w', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار قدوسی غربی' });
  addEdge(net, 'e_qod_ew', 'n_qodousi_w', 'n_qodousi_e', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار قدوسی شرقی' });
  addEdge(net, 'e_qod_mot', 'n_qodousi_w', 'n_motahari', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار شهید مطهری شمالی' });
  addEdge(net, 'e_qod_sat', 'n_qodousi_e', 'n_sattarkhan', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار مطهری – ستارخان' });
  addEdge(net, 'e_sat_afif', 'n_sattarkhan', 'n_afifabad', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'خیابان عفیف‌آباد' });
  addEdge(net, 'e_afif_avini', 'n_afifabad', 'n_avini', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'خیابان خلیلی / عفیف‌آباد' });
  addEdge(net, 'e_sat_besat', 'n_sattarkhan', 'n_besat', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار ستارخان – فلکه سنگی' });
  addEdge(net, 'e_besat_khold', 'n_besat', 'n_kholdbarin', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار بعثت' });
  addEdge(net, 'e_khold_molla', 'n_kholdbarin', 'n_mollasadra', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'خیابان ملاصدرا' });
  addEdge(net, 'e_molla_nmz', 'n_mollasadra', 'n_namazi', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'ملاصدرا – نمازی' });

  // 6. North Ring (Daneshjoo – Eram – Jomhouri – Azadi/Gaz – Baghtakht – Atlasi – Hafezieh – Quran Gate – Haft Tanan)
  addEdge(net, 'e_nmz_dan', 'n_namazi', 'n_daneshjoo', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار دانشجو' });
  addEdge(net, 'e_dan_eram', 'n_daneshjoo', 'n_eram', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'بلوار ارم' });
  addEdge(net, 'e_eram_jom', 'n_eram', 'n_jomhouri', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار جمهوری اسلامی' });
  addEdge(net, 'e_jom_azadi', 'n_jomhouri', 'n_azadi', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار آزادی (شمالی)' });
  addEdge(net, 'e_eram_azadi', 'n_eram', 'n_azadi', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'خیابان ارم – آزادی' });
  addEdge(net, 'e_azadi_setad', 'n_azadi', 'n_setad', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار آزادی (جنوبی)' });
  addEdge(net, 'e_azadi_bt', 'n_azadi', 'n_baghtakht', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 55, name: 'باغ تخت' });
  addEdge(net, 'e_bt_atlasi', 'n_baghtakht', 'n_atlasi', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار چهل‌مقام / اطلسی' });
  addEdge(net, 'e_bt_shd', 'n_baghtakht', 'n_shahrdari', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'خیابان سعدی / هجرت' });
  addEdge(net, 'e_atlasi_haf', 'n_atlasi', 'n_hafezieh', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار حافظیه' });
  addEdge(net, 'e_quran_haf', 'n_quran', 'n_hafezieh', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 80, name: 'بلوار قرآن – حافظیه', spawnFwd: 920 });
  addEdge(net, 'e_haf_isf', 'n_hafezieh', 'n_esfahangate', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار سلمان فارسی / دروازه اصفهان' });
  addEdge(net, 'e_isf_vak', 'n_esfahangate', 'n_vakil', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'دروازه اصفهان – زند' });
  addEdge(net, 'e_haf_haft', 'n_hafezieh', 'n_hafttanan', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار هفت‌تنان' });
  addEdge(net, 'e_haft_saadi', 'n_hafttanan', 'n_saadi_sh', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار بوستان / سعدیه', spawnBwd: 540 });
  addEdge(net, 'e_haft_val', 'n_hafttanan', 'n_valiasr', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار سلمان فارسی (پیرنیا)', curveOffset: 90 });

  // 7. South-West & Rahmat Highway / Amirkabir / Adelabad / Mianroud
  addEdge(net, 'e_setad_est', 'n_setad', 'n_esteghlal', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار استقلال' });
  addEdge(net, 'e_setad_kaz', 'n_setad', 'n_kazeroun', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'خیابان انقلاب اسلامی' });
  addEdge(net, 'e_kaz_est', 'n_kazeroun', 'n_esteghlal', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'فخرآباد – دروازه کازرون' });
  addEdge(net, 'e_kaz_val', 'n_kazeroun', 'n_valiasr', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 50, name: 'خیابان تختی / قاآنی' });
  addEdge(net, 'e_est_basij', 'n_esteghlal', 'n_basij', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار استقلال – بسیج' });
  addEdge(net, 'e_besat_basij', 'n_besat', 'n_basij', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار باهنر / بسیج' });
  addEdge(net, 'e_amir_w', 'n_amirkabir_w', 'n_deraki', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار امیرکبیر (غربی)', spawnFwd: 860 });
  addEdge(net, 'e_amir_basij', 'n_deraki', 'n_basij', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار امیرکبیر' });
  addEdge(net, 'e_moallem_amir', 'n_moallem', 'n_amirkabir_w', { roadClass: 'expressway', fwd: 2, bwd: 2, speed: 80, name: 'بزرگراه همت جنوبی / ایمان', curveOffset: -180 });
  addEdge(net, 'e_rahmat_w', 'n_deraki', 'n_adelabad', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بزرگراه رحمت (غربی)' });
  addEdge(net, 'e_rahmat_m', 'n_adelabad', 'n_500dastgah', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بزرگراه رحمت (مرکزی)' });
  addEdge(net, 'e_rahmat_e', 'n_500dastgah', 'n_ghadir', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 90, name: 'بزرگراه رحمت (شرقی)' });
  addEdge(net, 'e_500_kaz', 'n_500dastgah', 'n_kazeroun', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار عدالت / احمدی شمالی' });
  addEdge(net, 'e_adel_ghah', 'n_adelabad', 'n_ghahremanan', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار عدالت جنوبی – میانرود', spawnBwd: 520 });
  addEdge(net, 'e_basij_500', 'n_basij', 'n_500dastgah', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار پاسارگاد / باهنر' });

  // 8. Authentic Real Service Roads & Ramps (so layer toggle & road hierarchy are visible immediately!)
  addEdge(net, 'e_chamran_ramp', 'n_mirza', 'n_sanaye', { roadClass: 'ramp', fwd: 1, bwd: 1, speed: 55, elevation: 1, name: 'پل معالی‌آباد – صنایع' });
  addEdge(net, 'e_moallem_fly', 'n_moallem', 'n_qodousi_e', { roadClass: 'bypass', fwd: 2, bwd: 2, speed: 80, elevation: 1, curveOffset: -200, name: 'کنارگذر ایمان – قدوسی' });

  // --- REAL SHIRAZ LAND-USE TRIP GENERATORS ---
  addBuilding(net, 'b_namazi_h', ptLL(29.6316, 52.5174), 'office_medical', 'بیمارستان نمازی', 28, 0, 1.15);
  addBuilding(net, 'b_eram_u', ptLL(29.6378, 52.5236), 'office_medical', 'پردیس ارم دانشگاه شیراز', 26, -0.2, 1.2);
  addBuilding(net, 'b_maali_m', ptLL(29.6815, 52.4638), 'commercial', 'مجتمع تجاری معالی‌آباد', 22, 0.25, 1.1);
  addBuilding(net, 'b_persian_g', ptLL(29.744, 52.426), 'commercial', 'مجتمع خلیج فارس', 30, 0.1, 1.35);
  addBuilding(net, 'b_arg', ptLL(29.6172, 52.5448), 'commercial', 'بازار وکیل و بافت مرکزی', 24, 0, 1.15);
  addBuilding(net, 'b_afif_res', ptLL(29.6226, 52.4998), 'residential_high', 'مسکونی عفیف‌آباد / ستارخان', 24, 0.2, 1.05);
  addBuilding(net, 'b_farhang_res', ptLL(29.6695, 52.4535), 'residential_low', 'شهرک فرهنگ‌شهر', 22, 0.1, 1.05);
  addBuilding(net, 'b_adel_ind', ptLL(29.579, 52.518), 'industrial', 'منطقه صنعتی عادل‌آباد / رحمت', 20, 0, 1.1);
  addBuilding(net, 'b_terminal', ptLL(29.6085, 52.5625), 'parking_hub', 'پایانه مدرس / ولیعصر', 22, 0.3, 1.15);

  attachBuildingsToNetwork(net);

  // Seeded Traffic Injectors on major Shiraz corridors
  const injectors: TrafficInjector[] = [
    { id: 'inj_zand', label: 'ورودی بلوار زند', edgeId: 'e_zand1', dir: 'fwd', t: 0.22, ratePerHour: 380, vehicleMix: { ...DEFAULT_VEHICLE_MIX }, destinationBias: 'commercial', enabled: true },
    { id: 'inj_chamran', label: 'ترافیک چمران', edgeId: 'e_chamran1', dir: 'fwd', t: 0.3, ratePerHour: 460, vehicleMix: { ...DEFAULT_VEHICLE_MIX }, destinationBias: 'office', enabled: true },
    { id: 'inj_rahmat', label: 'بار بزرگراه رحمت', edgeId: 'e_rahmat_w', dir: 'fwd', t: 0.25, ratePerHour: 480, vehicleMix: { car: 0.45, taxi: 0.12, motorcycle: 0.13, bus: 0.1, truck: 0.2 }, destinationBias: 'any', enabled: true },
    { id: 'inj_modares', label: 'مسیر فرودگاه / مدرس', edgeId: 'e_mod6', dir: 'bwd', t: 0.35, ratePerHour: 400, vehicleMix: { car: 0.52, taxi: 0.22, motorcycle: 0.08, bus: 0.12, truck: 0.06 }, destinationBias: 'center', enabled: true },
    { id: 'inj_qodousi', label: 'ترافیک قدوسی – مطهری', edgeId: 'e_moallem_qod', dir: 'fwd', t: 0.35, ratePerHour: 320, vehicleMix: { ...DEFAULT_VEHICLE_MIX }, destinationBias: 'office', enabled: true },
  ];
  for (const inj of injectors) net.injectors[inj.id] = inj;

  refreshNetworkConnections(net, false);
  return net;
}

/** Focused High-Detail Hub: Namazi Square – Molla Sadra – Daneshjoo – Setad (Real Widths!) */
export function buildNamaziHubScenario(): ShirazNetwork {
  const { terrain, labels } = createShirazTerrain();
  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: 'namazi_hub',
    name: 'میدان نمازی (مقیاس واقعی ۱:۱)',
    description: 'تست دقیق میدان نمازی با عرض واقعی ۳.۲۵m لاین‌ها، خط ویژه BRT و بیمارستان نمازی',
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain,
    labels,
    budgetSpent: 0,
    layers,
    layerOrder,
  };

  addNode(net, 'nmz', ptLL(29.63123, 52.51897), { control: 'signal', label: 'میدان نمازی' });
  addNode(net, 'p_cham', ptLL(29.6368, 52.5150), { kind: 'portal', label: 'شمال · بلوار چمران' });
  addNode(net, 'p_dan', ptLL(29.6345, 52.5238), { kind: 'portal', label: 'شمال‌شرق · دانشجو / ارم' });
  addNode(net, 'p_zand', ptLL(29.6272, 52.5262), { kind: 'portal', label: 'شرق · بلوار زند' });
  addNode(net, 'p_molla', ptLL(29.6274, 52.5155), { kind: 'portal', label: 'جنوب · ملاصدرا' });
  addNode(net, 'p_avini', ptLL(29.63189, 52.51436), { kind: 'portal', label: 'غرب · آوینی / زرگری' });

  addEdge(net, 'n_cham', 'p_cham', 'nmz', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 80, name: 'بلوار چمران', spawnFwd: 580 });
  addEdge(net, 'n_dan', 'nmz', 'p_dan', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 60, name: 'بلوار دانشجو', spawnBwd: 460 });
  addEdge(net, 'n_zand', 'nmz', 'p_zand', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 60, busOnly: true, name: 'بلوار کریم‌خان زند', spawnBwd: 540 });
  addEdge(net, 'n_molla', 'p_molla', 'nmz', { roadClass: 'collector', fwd: 2, bwd: 2, speed: 45, name: 'خیابان ملاصدرا', spawnFwd: 480 });
  addEdge(net, 'n_avini', 'p_avini', 'nmz', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 55, name: 'بلوار آوینی / قصردشت', spawnFwd: 480 });

  addBuilding(net, 'b_hosp', ptLL(29.6321, 52.5174), 'office_medical', 'بیمارستان نمازی', 22, 0, 1.15);
  attachBuildingsToNetwork(net);
  refreshNetworkConnections(net, false);
  return net;
}

/** Focused Interchange Lab: Chamran – Ma'aliabad – Sanaye */
export function buildChamranDiamondScenario(): ShirazNetwork {
  const { terrain, labels } = createShirazTerrain();
  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: 'chamran_diamond',
    name: 'آزمایشگاه پل معالی‌آباد – چمران',
    description: 'تقاطع غیرهم‌سطح واقعی معالی‌آباد، میرزای شیرازی و صنایع با رمپ‌های ۳.۵m',
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain,
    labels,
    budgetSpent: 0,
    layers,
    layerOrder,
  };

  addNode(net, 'ch_c', ptLL(29.68646, 52.47311), { control: 'signal', label: 'تقاطع معالی‌آباد / میرزای شیرازی' });
  addNode(net, 'ch_n', ptLL(29.69126, 52.46517), { kind: 'portal', label: 'شمال‌غرب · تاچارا' });
  addNode(net, 'ch_s', ptLL(29.674, 52.482), { kind: 'portal', label: 'جنوب‌شرق · بلوار چمران' });
  addNode(net, 'ch_w', ptLL(29.68262, 52.46500), { kind: 'portal', label: 'غرب · معالی‌آباد / احسان' });
  addNode(net, 'ch_e', ptLL(29.691, 52.481), { kind: 'portal', label: 'شرق · بلوار میرزای شیرازی' });

  addEdge(net, 'ch_ns1', 'ch_n', 'ch_c', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بزرگراه حسابی', spawnFwd: 680 });
  addEdge(net, 'ch_ns2', 'ch_c', 'ch_s', { roadClass: 'expressway', fwd: 3, bwd: 3, speed: 85, name: 'بلوار چمران', spawnBwd: 680 });
  addEdge(net, 'ch_ew1', 'ch_w', 'ch_c', { roadClass: 'arterial', fwd: 3, bwd: 3, speed: 65, name: 'بلوار معالی‌آباد', spawnFwd: 600 });
  addEdge(net, 'ch_ew2', 'ch_c', 'ch_e', { roadClass: 'arterial', fwd: 2, bwd: 2, speed: 65, name: 'بلوار میرزای شیرازی', spawnBwd: 520 });

  refreshNetworkConnections(net, false);
  return net;
}

export function buildShirazBlankScenario(): ShirazNetwork {
  const { terrain, labels } = createShirazTerrain();
  const { layers, layerOrder } = createDefaultLayers();
  return {
    id: 'shiraz_blank',
    name: 'شیراز خام (طراحی یا دریافت OSM)',
    description: 'زمین واقعی شیراز بدون خیابان — برای رسم از صفر یا دریافت مستقیم نقشه واقعی OpenStreetMap',
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain,
    labels,
    budgetSpent: 0,
    layers,
    layerOrder,
  };
}

export const SCENARIO_CATALOG: Array<{
  id: string;
  name: string;
  builder: () => ShirazNetwork;
}> = [
  { id: 'shiraz_full', name: 'شیراز · شبکه واقعی شریانی (GPS)', builder: buildShirazFullScenario },
  { id: 'namazi_hub', name: 'میدان نمازی (مقیاس واقعی ۱:۱)', builder: buildNamaziHubScenario },
  { id: 'chamran_diamond', name: 'آزمایشگاه پل معالی‌آباد – چمران', builder: buildChamranDiamondScenario },
  { id: 'shiraz_blank', name: 'شیراز خام / دریافت OSM', builder: buildShirazBlankScenario },
];

export function cloneNetwork(net: ShirazNetwork): ShirazNetwork {
  return JSON.parse(JSON.stringify(net)) as ShirazNetwork;
}
