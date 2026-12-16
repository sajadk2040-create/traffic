import type { LosGrade, ShirazNetwork } from '../sim/types';
import { getEdgeCurve, quadPoint } from '../sim/geometry';
import { worldToLatLon } from '../sim/geo';

export const LOS_STYLE: Record<
  LosGrade,
  { bg: string; text: string; border: string; hex: string; desc: string }
> = {
  A: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', hex: '#22c55e', desc: 'جریان کاملاً آزاد' },
  B: { bg: 'bg-lime-50', text: 'text-lime-700', border: 'border-lime-200', hex: '#84cc16', desc: 'جریان روان' },
  C: { bg: 'bg-yellow-50', text: 'text-yellow-800', border: 'border-yellow-200', hex: '#eab308', desc: 'جریان پایدار' },
  D: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', hex: '#f97316', desc: 'نزدیک به اشباع' },
  E: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200', hex: '#ef4444', desc: 'ترافیک سنگین' },
  F: { bg: 'bg-rose-100', text: 'text-rose-900', border: 'border-rose-300', hex: '#991b1b', desc: 'قفل‌شدگی / گره' },
};

export function formatMoney(val: number): string {
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportNetworkAsGeoJSON(net: ShirazNetwork): string {
  const features: Array<Record<string, unknown>> = [];

  for (const e of Object.values(net.edges)) {
    const curve = getEdgeCurve(e, net.nodes);
    if (!curve) continue;
    const coords: number[][] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const p = quadPoint(curve.p0, curve.p1, curve.p2, i / steps);
      const ll = worldToLatLon(p.x, p.y);
      coords.push([Number(ll.lon.toFixed(6)), Number(ll.lat.toFixed(6))]);
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: {
        id: e.id,
        name: e.name ?? '',
        roadClass: e.roadClass,
        lanesForward: e.lanesForward,
        lanesBackward: e.lanesBackward,
        speedLimit: e.speedLimit,
        elevation: e.elevation,
        busOnlyLane: e.busOnlyLane,
      },
    });
  }

  for (const n of Object.values(net.nodes)) {
    const ll = worldToLatLon(n.x, n.y);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [Number(ll.lon.toFixed(6)), Number(ll.lat.toFixed(6))] },
      properties: {
        id: n.id,
        label: n.label ?? '',
        kind: n.kind,
        control: n.control,
      },
    });
  }

  return JSON.stringify({ type: 'FeatureCollection', name: net.name, features }, null, 2);
}
