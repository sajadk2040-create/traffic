import type { Point2D } from './types';

/**
 * Local metric projection anchored near central Shiraz (between Setad, Namazi & Khoshk River).
 * World axes: +x = East (meters), +y = South (meters, matching HTML5 Canvas screen direction).
 */
export const SHIRAZ_ANCHOR = {
  lat: 29.6275,
  lon: 52.526,
};

const METERS_PER_DEG_LAT = 110850;
const METERS_PER_DEG_LON = 111320 * Math.cos((SHIRAZ_ANCHOR.lat * Math.PI) / 180);

export function latLonToWorld(lat: number, lon: number): Point2D {
  return {
    x: (lon - SHIRAZ_ANCHOR.lon) * METERS_PER_DEG_LON,
    y: -(lat - SHIRAZ_ANCHOR.lat) * METERS_PER_DEG_LAT,
  };
}

export function worldToLatLon(x: number, y: number): { lat: number; lon: number } {
  return {
    lat: SHIRAZ_ANCHOR.lat - y / METERS_PER_DEG_LAT,
    lon: SHIRAZ_ANCHOR.lon + x / METERS_PER_DEG_LON,
  };
}

/** Web Mercator slippy tile indices for optional OSM/Positron underlay */
export function latLonToTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function tileToLatLon(tx: number, ty: number, zoom: number): { lat: number; lon: number } {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}
