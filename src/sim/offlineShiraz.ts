import {
  createDefaultLayers,
  DEFAULT_VEHICLE_MIX,
  type ElevationLevel,
  type MapLabel,
  type MedianStyle,
  type RoadClass,
  type RoadEdge,
  type RoadNode,
  type ShirazNetwork,
  type TerrainPolygon,
} from './types';
import { getIncidentEdges, invalidateAdjacencyCache } from './geometry';
import { refreshNetworkConnections } from './signals';

export interface OfflineDatasetMeta {
  id: 'all' | 'central' | 'chamran' | 'south' | 'major';
  label: string;
  shortLabel: string;
  description: string;
  url: string;
  approxEdges: string;
  sizeLabel: string;
}

export const OFFLINE_SHIRAZ_DATASETS: OfflineDatasetMeta[] = [
  {
    id: 'all',
    label: 'شیراز کامل (ادغام مرکز + جنوب + چمران + شریان‌های اصلی)',
    shortLabel: 'کل شیراز (کامل)',
    description: '۸,۱۷۹ معبر پیوسته واقعی بدون قطع‌شدگی مرزی (۴۱ برش تکراری پاکسازی شده)',
    url: '/data/shiraz_real_all.json',
    approxEdges: '۸,۱۷۹',
    sizeLabel: '610 KB',
  },
  {
    id: 'central',
    label: 'هسته مرکزی واقعی شیراز (زند – نمازی – ملاصدرا – ولیعصر)',
    shortLabel: 'مرکز شیراز (آفلاین)',
    description: '۱,۵۳۷ معبر پیوسته واقعی OSM با ۵۰ پل، ۱۲ زیرگذر و قوس میدان‌ها',
    url: '/data/shiraz_real_central.json',
    approxEdges: '۱,۵۳۷',
    sizeLabel: '129 KB',
  },
  {
    id: 'chamran',
    label: 'شمال‌غرب واقعی شیراز (چمران – معالی‌آباد – صنایع – قدوسی)',
    shortLabel: 'چمران و معالی‌آباد',
    description: '۱,۱۲۲ معبر پیوسته واقعی OSM با ۶۲ پل و ۱۳ زیرگذر',
    url: '/data/shiraz_real_chamran.json',
    approxEdges: '۱,۱۲۲',
    sizeLabel: '96 KB',
  },
  {
    id: 'south',
    label: 'جنوب و شرق واقعی شیراز (رحمت – مدرس – امیرکبیر – خلیج‌فارس)',
    shortLabel: 'رحمت و مدرس',
    description: '۳,۹۲۱ معبر پیوسته واقعی OSM با ۶۴ پل و ۶ زیرگذر',
    url: '/data/shiraz_real_south.json',
    approxEdges: '۳,۹۲۱',
    sizeLabel: '338 KB',
  },
  {
    id: 'major',
    label: 'کل شبکه شریانی واقعی شیراز (تمام بزرگراه‌ها و بلوارها)',
    shortLabel: 'کل شیراز (شریانی)',
    description: '۵,۶۶۲ معبر پیوسته واقعی OSM · ۲۱۷ پل · ۴۱ زیرگذر',
    url: '/data/shiraz_real_major.json',
    approxEdges: '۵,۶۶۲',
    sizeLabel: '491 KB',
  },
];

interface CompactOsmDataset {
  v: number;
  id: string;
  name: string;
  description: string;
  source: string;
  rcList: RoadClass[];
  layList: string[];
  medList: MedianStyle[];
  nodes: Array<[number, number, number]>;
  edges: Array<[
    number, // fromIdx
    number, // toIdx
    number, // cx
    number, // cy
    number, // fwd
    number, // bwd
    number, // lw
    number, // spd
    number, // elev
    number, // rcIdx
    number, // layIdx
    number, // medIdx
    number, // medW
    number, // rb (0|1)
    number, // spawnFwd
    number, // spawnBwd
    string, // name
  ]>;
}

const memoryCache = new Map<string, CompactOsmDataset>();
const IDB_NAME = 'shiraz_traffic_offline_db_v1';
const IDB_STORE = 'networks';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, val: unknown): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveCustomNetworkToCache(net: ShirazNetwork): Promise<void> {
  await idbSet('custom_last_network', net);
}

export async function loadCustomNetworkFromCache(): Promise<ShirazNetwork | null> {
  return idbGet<ShirazNetwork>('custom_last_network');
}

export function hydrateCompactDataset(
  ds: CompactOsmDataset,
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] }
): { net: ShirazNetwork; stats: { nodes: number; edges: number; bridges: number; tunnels: number; rbArcs: number } } {
  const { layers, layerOrder } = createDefaultLayers();
  const net: ShirazNetwork = {
    id: ds.id,
    name: ds.name,
    description: ds.description,
    nodes: {},
    edges: {},
    buildings: {},
    injectors: {},
    terrain: preserveContext?.terrain ?? [],
    labels: preserveContext?.labels ?? [],
    layers,
    layerOrder,
    budgetSpent: 0,
  };

  for (let i = 0; i < ds.nodes.length; i++) {
    const [x, y, kindCode] = ds.nodes[i];
    const id = `n${i}`;
    net.nodes[id] = {
      id,
      x,
      y,
      kind: kindCode === 1 ? 'portal' : 'junction',
      control: 'none',
    } as RoadNode;
  }

  let bridges = 0;
  let tunnels = 0;
  let rbArcs = 0;
  const rbTouch = new Set<string>();

  for (let i = 0; i < ds.edges.length; i++) {
    const row = ds.edges[i];
    const [fi, ti, cx, cy, fwd, bwd, lw, spd, elev, rcIdx, layIdx, medIdx, medW, rb, sf, sb, name] = row;
    const fromId = `n${fi}`;
    const toId = `n${ti}`;
    const rc = ds.rcList[rcIdx] ?? 'arterial';
    const layerId = ds.layList[layIdx] ?? 'lay_arterial';
    const medStyle = ds.medList[medIdx] ?? 'none';
    const elevation = (elev < 0 ? -1 : elev > 1 ? 2 : elev === 1 ? 1 : 0) as ElevationLevel;
    if (elevation > 0) bridges++;
    if (elevation < 0) tunnels++;
    if (rb === 1) {
      rbArcs++;
      rbTouch.add(fromId);
      rbTouch.add(toId);
    }

    const eid = `e${i}`;
    net.edges[eid] = {
      id: eid,
      fromNodeId: fromId,
      toNodeId: toId,
      cx,
      cy,
      lanesForward: fwd,
      lanesBackward: bwd,
      laneWidth: lw,
      speedLimit: spd,
      elevation,
      roadClass: rc,
      layerId,
      name: name || (rb ? 'میدان' : undefined),
      median: medStyle !== 'none',
      medianStyle: medStyle,
      medianWidth: medW,
      noUTurn: rc === 'expressway' || rc === 'ramp' || rc === 'ramp_off' || rc === 'ramp_on' || rb === 1,
      busOnlyLane: false,
      spawnRateForward: sf,
      spawnRateBackward: sb,
      vehicleMix: { ...DEFAULT_VEHICLE_MIX },
    } as RoadEdge;
  }

  // Assign realistic junction controls cleanly using cached O(1) adjacency
  invalidateAdjacencyCache(net);
  for (const n of Object.values(net.nodes)) {
    const inc = getIncidentEdges(net, n.id, 0);
    if (rbTouch.has(n.id)) {
      n.control = 'yield';
    } else if (inc.length >= 4) {
      n.control = 'signal';
    } else if (inc.length === 3) {
      n.control = 'yield';
    } else {
      n.control = 'none';
    }
  }

  refreshNetworkConnections(net, false);

  return {
    net,
    stats: {
      nodes: ds.nodes.length,
      edges: ds.edges.length,
      bridges,
      tunnels,
      rbArcs,
    },
  };
}

/** Loads a bundled offline real-Shiraz OpenStreetMap dataset ONCE and caches it permanently in IndexedDB */
export async function loadOfflineShirazDataset(
  id: OfflineDatasetMeta['id'],
  preserveContext?: { terrain: TerrainPolygon[]; labels: MapLabel[] }
): Promise<{
  net: ShirazNetwork;
  stats: { nodes: number; edges: number; bridges: number; tunnels: number; rbArcs: number };
  fromCache: boolean;
}> {
  const meta = OFFLINE_SHIRAZ_DATASETS.find((d) => d.id === id) ?? OFFLINE_SHIRAZ_DATASETS[0];
  let ds = memoryCache.get(meta.id) ?? null;
  let fromCache = false;

  if (ds) {
    fromCache = true;
  } else {
    const cached = await idbGet<CompactOsmDataset>(`ds_${meta.id}_v4`);
    if (cached && cached.v === 4 && Array.isArray(cached.edges)) {
      ds = cached;
      memoryCache.set(meta.id, ds);
      fromCache = true;
    } else {
      const res = await fetch(`${meta.url}?v=4`);
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${meta.url}`);
      ds = (await res.json()) as CompactOsmDataset;
      memoryCache.set(meta.id, ds);
      void idbSet(`ds_${meta.id}_v4`, ds);
    }
  }

  const hydrated = hydrateCompactDataset(ds, preserveContext);
  return { ...hydrated, fromCache };
}
