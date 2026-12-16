import { switchCityPack } from './orgRbac';
import { buildStoreZipBytes } from './zipWriter';
import type { ShirazNetwork, TransitMode } from './types';

export interface CityPackNodeTemplate {
  id: string;
  name: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  control: 'signal' | 'roundabout' | 'yield';
}

export interface CityPackEdgeTemplate {
  id: string;
  name: string;
  from: string;
  to: string;
  roadClass: 'expressway' | 'arterial' | 'collector';
  lanesForward: number;
  lanesBackward: number;
  speedLimit: number;
}

export interface CityPackTransitLineTemplate {
  id: string;
  mode: Extract<TransitMode, 'metro' | 'brt' | 'bus' | 'van' | 'shared_taxi'>;
  lineNumber: string;
  name: string;
  color: string;
  edgeIds: string[];
  stopNodeIds: string[];
}

export interface CityPackStarterTemplate {
  packId: 'isfahan' | 'mashhad';
  cityName: string;
  agencyName: string;
  timezone: string;
  anchor: { lat: number; lon: number };
  nodes: CityPackNodeTemplate[];
  edges: CityPackEdgeTemplate[];
  transitLines: CityPackTransitLineTemplate[];
}

/** True 1:1 local metric projection anchored to each city's own geographic center (+x East, +y South) */
export function projectCityLatLon(
  anchor: { lat: number; lon: number },
  lat: number,
  lon: number,
): { x: number; y: number } {
  const mPerLat = 110850;
  const mPerLon = 111320 * Math.cos((anchor.lat * Math.PI) / 180);
  return {
    x: Math.round((lon - anchor.lon) * mPerLon),
    y: Math.round(-(lat - anchor.lat) * mPerLat),
  };
}

const ISFAHAN_ANCHOR = { lat: 32.6546, lon: 51.6680 };
const MASHHAD_ANCHOR = { lat: 36.2870, lon: 59.6157 };

function buildNode(
  anchor: { lat: number; lon: number },
  id: string,
  name: string,
  lat: number,
  lon: number,
  control: 'signal' | 'roundabout' | 'yield',
): CityPackNodeTemplate {
  const { x, y } = projectCityLatLon(anchor, lat, lon);
  return { id, name, lat, lon, x, y, control };
}

/**
 * Editable WGS84-anchored CityPack starter catalogs for Isfahan & Mashhad
 * with true metric corridor geometry & GTFS-ready multi-mode stops.
 * Organizations can extend or replace them anytime via OSM/GeoJSON/SHP/GTFS import.
 */
export const CITY_PACK_STARTER_TEMPLATES: Record<'isfahan' | 'mashhad', CityPackStarterTemplate> = {
  isfahan: {
    packId: 'isfahan',
    cityName: 'اصفهان',
    agencyName: 'سازمان حمل‌ونقل و ترافیک شهرداری اصفهان',
    timezone: 'Asia/Tehran',
    anchor: ISFAHAN_ANCHOR,
    nodes: [
      buildNode(ISFAHAN_ANCHOR, 'isf_n_soffe', 'پایانه صفه', 32.6001, 51.6641, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_azadi', 'میدان آزادی (دروازه شیراز)', 32.6258, 51.6684, 'roundabout'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_siosepol', 'پل سی‌وسه‌پل (میدان انقلاب)', 32.6442, 51.6675, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_engel', 'چهارراه تختی / چهارباغ عباسی', 32.6531, 51.6686, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_imamh', 'میدان امام حسین (دروازه دولت)', 32.6579, 51.6680, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_shohada', 'میدان شهدا', 32.6716, 51.6677, 'roundabout'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_kaveh', 'پایانه کاوه', 32.7042, 51.6745, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_naqsh', 'میدان نقش جهان (سپه)', 32.6575, 51.6776, 'signal'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_bozorg', 'میدان بزرگمهر', 32.6396, 51.6939, 'roundabout'),
      buildNode(ISFAHAN_ANCHOR, 'isf_n_selse', 'چهارراه سروش / احمدآباد', 32.6552, 51.6915, 'signal'),
    ],
    edges: [
      { id: 'isf_e_hezarjarib', name: 'خیابان هزارجریب', from: 'isf_n_soffe', to: 'isf_n_azadi', roadClass: 'arterial', lanesForward: 3, lanesBackward: 3, speedLimit: 65 },
      { id: 'isf_e_chaharbagh_s', name: 'چهارباغ بالا', from: 'isf_n_azadi', to: 'isf_n_siosepol', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
      { id: 'isf_e_chaharbagh_m', name: 'پل سی‌وسه‌پل – چهارباغ عباسی', from: 'isf_n_siosepol', to: 'isf_n_engel', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
      { id: 'isf_e_chaharbagh_n', name: 'چهارباغ عباسی (شمالی)', from: 'isf_n_engel', to: 'isf_n_imamh', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
      { id: 'isf_e_chaharbagh_p', name: 'چهارباغ پایین', from: 'isf_n_imamh', to: 'isf_n_shohada', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 55 },
      { id: 'isf_e_kaveh', name: 'بلوار کاوه', from: 'isf_n_shohada', to: 'isf_n_kaveh', roadClass: 'expressway', lanesForward: 3, lanesBackward: 3, speedLimit: 80 },
      { id: 'isf_e_sepah', name: 'خیابان سپه / آمادگاه', from: 'isf_n_imamh', to: 'isf_n_naqsh', roadClass: 'collector', lanesForward: 2, lanesBackward: 2, speedLimit: 45 },
      { id: 'isf_e_kamal', name: 'بلوار کمال‌الدین / مشتاق', from: 'isf_n_siosepol', to: 'isf_n_bozorg', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
      { id: 'isf_e_bozorgmehr', name: 'خیابان بزرگمهر', from: 'isf_n_bozorg', to: 'isf_n_selse', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
      { id: 'isf_e_ahmadabad', name: 'خیابان احمدآباد / هاتف', from: 'isf_n_selse', to: 'isf_n_naqsh', roadClass: 'collector', lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
    ],
    transitLines: [
      {
        id: 'isf_m1', mode: 'metro', lineNumber: 'M1', name: 'مترو خط ۱ اصفهان (کاوه ↔ صفه)', color: '#dc2626',
        edgeIds: ['isf_e_kaveh', 'isf_e_chaharbagh_p', 'isf_e_chaharbagh_n', 'isf_e_chaharbagh_m', 'isf_e_chaharbagh_s', 'isf_e_hezarjarib'],
        stopNodeIds: ['isf_n_kaveh', 'isf_n_shohada', 'isf_n_imamh', 'isf_n_siosepol', 'isf_n_azadi', 'isf_n_soffe'],
      },
      {
        id: 'isf_brt1', mode: 'brt', lineNumber: 'BRT1', name: 'تندرو ۱ (سی‌وسه‌پل ↔ بزرگمهر ↔ سروش)', color: '#ea580c',
        edgeIds: ['isf_e_kamal', 'isf_e_bozorgmehr', 'isf_e_ahmadabad'],
        stopNodeIds: ['isf_n_siosepol', 'isf_n_bozorg', 'isf_n_selse', 'isf_n_naqsh'],
      },
      {
        id: 'isf_van1', mode: 'van', lineNumber: 'V12', name: 'ون فیدر نقش جهان ↔ دروازه دولت', color: '#7c3aed',
        edgeIds: ['isf_e_sepah', 'isf_e_ahmadabad'],
        stopNodeIds: ['isf_n_imamh', 'isf_n_naqsh', 'isf_n_selse'],
      },
    ],
  },
  mashhad: {
    packId: 'mashhad',
    cityName: 'مشهد',
    agencyName: 'سازمان حمل‌ونقل و ترافیک شهرداری مشهد',
    timezone: 'Asia/Tehran',
    anchor: MASHHAD_ANCHOR,
    nodes: [
      buildNode(MASHHAD_ANCHOR, 'msh_n_vakil', 'پایانه وکیل‌آباد', 36.3292, 59.4765, 'signal'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_moallem', 'بلوار دانشجو / وکیل‌آباد', 36.3186, 59.5240, 'signal'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_park', 'میدان پارک (آزادی)', 36.3113, 59.5426, 'roundabout'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_shariati', 'میدان شریعتی (تقی‌آباد)', 36.2869, 59.5791, 'signal'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_15khordad', 'میدان ۱۵ خرداد', 36.2782, 59.5968, 'roundabout'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_basij', 'میدان بسیج', 36.2725, 59.6094, 'roundabout'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_haram', 'میدان بیت‌المقدس (حرم مطهر)', 36.2830, 59.6152, 'signal'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_shohada', 'میدان شهدا', 36.2981, 59.6054, 'signal'),
      buildNode(MASHHAD_ANCHOR, 'msh_n_rahahan', 'میدان راه‌آهن', 36.3106, 59.6033, 'signal'),
    ],
    edges: [
      { id: 'msh_e_vakilabad_w', name: 'بلوار وکیل‌آباد (غربی)', from: 'msh_n_vakil', to: 'msh_n_moallem', roadClass: 'expressway', lanesForward: 3, lanesBackward: 3, speedLimit: 80 },
      { id: 'msh_e_vakilabad_e', name: 'بلوار وکیل‌آباد (شرقی)', from: 'msh_n_moallem', to: 'msh_n_park', roadClass: 'expressway', lanesForward: 3, lanesBackward: 3, speedLimit: 80 },
      { id: 'msh_e_ahmadabad', name: 'بلوار احمدآباد', from: 'msh_n_park', to: 'msh_n_shariati', roadClass: 'arterial', lanesForward: 3, lanesBackward: 3, speedLimit: 60 },
      { id: 'msh_e_bahar', name: 'خیابان بهار / امام خمینی', from: 'msh_n_shariati', to: 'msh_n_15khordad', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
      { id: 'msh_e_15kh_basij', name: 'بلوار ملک‌آباد – بسیج', from: 'msh_n_15khordad', to: 'msh_n_basij', roadClass: 'arterial', lanesForward: 3, lanesBackward: 3, speedLimit: 60 },
      { id: 'msh_e_imamreza', name: 'خیابان امام رضا (ع)', from: 'msh_n_basij', to: 'msh_n_haram', roadClass: 'arterial', lanesForward: 3, lanesBackward: 3, speedLimit: 50 },
      { id: 'msh_e_shirazi', name: 'خیابان آیت‌الله شیرازی – شهدا', from: 'msh_n_haram', to: 'msh_n_shohada', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
      { id: 'msh_e_kamyab', name: 'بلوار هاشمی‌نژاد / راه‌آهن', from: 'msh_n_shohada', to: 'msh_n_rahahan', roadClass: 'arterial', lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
      { id: 'msh_e_saadi', name: 'خیابان دانشگاه / سعدی', from: 'msh_n_shariati', to: 'msh_n_shohada', roadClass: 'collector', lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
    ],
    transitLines: [
      {
        id: 'msh_m1', mode: 'metro', lineNumber: 'M1', name: 'قطار شهری خط ۱ مشهد (وکیل‌آباد ↔ بسیج)', color: '#dc2626',
        edgeIds: ['msh_e_vakilabad_w', 'msh_e_vakilabad_e', 'msh_e_ahmadabad', 'msh_e_bahar', 'msh_e_15kh_basij'],
        stopNodeIds: ['msh_n_vakil', 'msh_n_moallem', 'msh_n_park', 'msh_n_shariati', 'msh_n_15khordad', 'msh_n_basij'],
      },
      {
        id: 'msh_brt1', mode: 'brt', lineNumber: 'BRT1', name: 'خط تندرو حرم (راه‌آهن ↔ شهدا ↔ حرم ↔ بسیج)', color: '#ea580c',
        edgeIds: ['msh_e_kamyab', 'msh_e_shirazi', 'msh_e_imamreza'],
        stopNodeIds: ['msh_n_rahahan', 'msh_n_shohada', 'msh_n_haram', 'msh_n_basij'],
      },
      {
        id: 'msh_taxi1', mode: 'shared_taxi', lineNumber: 'T4', name: 'تاکسی خطی شریعتی ↔ شهدا', color: '#0891b2',
        edgeIds: ['msh_e_saadi'],
        stopNodeIds: ['msh_n_shariati', 'msh_n_shohada'],
      },
    ],
  },
};

function gtfsRouteType(mode: CityPackTransitLineTemplate['mode']): number {
  if (mode === 'metro') return 1; // Subway
  if (mode === 'brt' || mode === 'bus') return 3; // Bus
  return 715; // Demand-responsive / feeder minibus-van-taxi
}

/** Exports a CityPack starter catalog as standard GTFS CSV files (`agency.txt`, `stops.txt`, `routes.txt`) */
export function exportCityPackAsGtfsBundle(packId: 'isfahan' | 'mashhad'): {
  agencyTxt: string;
  stopsTxt: string;
  routesTxt: string;
} {
  const tpl = CITY_PACK_STARTER_TEMPLATES[packId];
  const agencyTxt = [
    'agency_id,agency_name,agency_url,agency_timezone',
    `${packId},"${tpl.agencyName}",https://example.invalid/${packId},${tpl.timezone}`,
  ].join('\n');

  const stopRows = ['stop_id,stop_name,stop_lat,stop_lon'];
  for (const n of tpl.nodes) {
    stopRows.push(`${n.id},"${n.name}",${n.lat.toFixed(6)},${n.lon.toFixed(6)}`);
  }

  const routeRows = ['route_id,agency_id,route_short_name,route_long_name,route_type,route_color'];
  for (const rt of tpl.transitLines) {
    routeRows.push(
      `${rt.id},${packId},"${rt.lineNumber}","${rt.name}",${gtfsRouteType(rt.mode)},${rt.color.replace('#', '')}`,
    );
  }

  return {
    agencyTxt,
    stopsTxt: stopRows.join('\n'),
    routesTxt: routeRows.join('\n'),
  };
}

/** Builds a valid GTFS `.zip` archive (`agency.txt`, `stops.txt`, `routes.txt`) ready for download */
export function buildCityPackGtfsZipBytes(packId: 'isfahan' | 'mashhad'): Uint8Array {
  const gtfs = exportCityPackAsGtfsBundle(packId);
  return buildStoreZipBytes([
    { name: 'agency.txt', content: gtfs.agencyTxt },
    { name: 'stops.txt', content: gtfs.stopsTxt },
    { name: 'routes.txt', content: gtfs.routesTxt },
  ]);
}

/**
 * Loads an editable WGS84-anchored CityPack starter template (`isfahan` or `mashhad`) into `net`
 * as isolated tenant nodes/edges/transit routes/stops without overwriting Shiraz IDs.
 */
export function loadCityPackStarterTemplate(
  net: ShirazNetwork,
  packId: 'isfahan' | 'mashhad',
): { nodesAdded: number; edgesAdded: number; routesAdded: number; stopsAdded: number } {
  const tpl = CITY_PACK_STARTER_TEMPLATES[packId];
  switchCityPack(net, packId);

  let nodesAdded = 0;
  for (const n of tpl.nodes) {
    if (net.nodes[n.id]) continue;
    net.nodes[n.id] = {
      id: n.id,
      x: n.x,
      y: n.y,
      elevation: 0,
      kind: 'junction',
      control: n.control,
      label: n.name,
    };
    nodesAdded++;
  }

  let edgesAdded = 0;
  for (const e of tpl.edges) {
    if (net.edges[e.id]) continue;
    const na = net.nodes[e.from];
    const nb = net.nodes[e.to];
    net.edges[e.id] = {
      id: e.id,
      name: e.name,
      fromNodeId: e.from,
      toNodeId: e.to,
      cx: Math.round((na.x + nb.x) * 0.5),
      cy: Math.round((na.y + nb.y) * 0.5),
      roadClass: e.roadClass,
      elevation: 0,
      lanesForward: e.lanesForward,
      lanesBackward: e.lanesBackward,
      laneWidth: 3.5,
      median: e.roadClass === 'expressway' || e.lanesForward >= 2,
      medianWidth: e.roadClass === 'expressway' ? 3.5 : 1.5,
      medianStyle: e.roadClass === 'expressway' ? 'boulevard_green' : 'curbed_wide',
      noUTurn: false,
      busOnlyLane: e.roadClass === 'arterial',
      speedLimit: e.speedLimit,
      spawnRateForward: 260,
      spawnRateBackward: 240,
      vehicleMix: { car: 0.72, motorcycle: 0.14, bus: 0.05, truck: 0.04, taxi: 0.05 },
      layerId: 'lay_arterial',
    };
    edgesAdded++;
  }

  net.transitRoutes = net.transitRoutes ?? {};
  net.transitStops = net.transitStops ?? {};
  let routesAdded = 0;
  let stopsAdded = 0;

  for (const rt of tpl.transitLines) {
    if (!net.transitRoutes[rt.id]) {
      const pts = rt.stopNodeIds
        .map((nid) => net.nodes[nid])
        .filter(Boolean)
        .map((n) => ({ x: n.x, y: n.y }));
      net.transitRoutes[rt.id] = {
        id: rt.id,
        mode: rt.mode,
        lineNumber: rt.lineNumber,
        name: rt.name,
        color: rt.color,
        points: pts,
        edgeIds: rt.edgeIds,
        headwayMin: rt.mode === 'metro' ? 5 : rt.mode === 'brt' ? 4 : 8,
        capacity: rt.mode === 'metro' ? 900 : rt.mode === 'brt' ? 120 : rt.mode === 'van' ? 14 : 4,
        enabled: true,
        notes: `الگوی واقعی‌مختصات قابل ویرایش ${tpl.cityName}`,
      };
      routesAdded++;
    }
    for (const sid of rt.stopNodeIds) {
      const nd = net.nodes[sid];
      const stopKey = `${rt.id}_st_${sid}`;
      if (!nd || net.transitStops[stopKey]) continue;
      net.transitStops[stopKey] = {
        id: stopKey,
        name: nd.label || sid,
        mode: rt.mode,
        x: nd.x,
        y: nd.y,
        enabled: true,
      };
      stopsAdded++;
    }
  }
  return { nodesAdded, edgesAdded, routesAdded, stopsAdded };
}
