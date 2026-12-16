import {
  type ElevationLevel,
  type Point2D,
  type RoadEdge,
  type ShirazNetwork,
} from '../sim/types';
import {
  getEdgeCurve,
  getEdgeTotalWidth,
  isEdgeVisible,
  quadPoint,
  quadTangent,
  rightNormal,
} from '../sim/geometry';
import { worldToLatLon } from '../sim/geo';
import {
  computeHourlyProbeVsSimComparison,
  loadProbeLog,
  type GpsProbeSample,
} from '../sim/liveTraffic';
import {
  computeArcMetrics,
  computeIslandPolygon,
  computeLoopOverrideEffective,
  computeWidthOverrideSidePolygons,
  formatStation,
  getIslandVertexRadii,
  getPolyEdgeCurveInfo,
} from '../sim/precisionGeom';

export type ExecSheetSize = 'A3' | 'A4';
export type ExecScalePreset = 'auto' | 250 | 500 | 1000 | 2000;

export interface ExecPlanMeta {
  projectTitle: string;
  planCode: string;
  designer: string;
  consultant: string;
  contractor: string;
  dateStr: string;
  sheetSize: ExecSheetSize;
  scalePreset: ExecScalePreset;
  colorPrint: boolean;
  showGrid: boolean;
  showStreetNames: boolean;
  showStakeoutPoints: boolean;
  showScheduleTable: boolean;
  showCalibrationValidation?: boolean;
  validationHoliday?: boolean;
  notes: string;
}

export interface ExecBBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function escXml(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function edgeInBBox(e: RoadEdge, net: ShirazNetwork, bb: ExecBBox): boolean {
  const a = net.nodes[e.fromNodeId];
  const b = net.nodes[e.toNodeId];
  if (!a || !b) return false;
  const pad = 25;
  return !(
    Math.max(a.x, b.x) < bb.minX - pad ||
    Math.min(a.x, b.x) > bb.maxX + pad ||
    Math.max(a.y, b.y) < bb.minY - pad ||
    Math.min(a.y, b.y) > bb.maxY + pad
  );
}

function polyPathD(pts: Point2D[], sx: (x: number) => number, sy: (y: number) => number, closed = true): string {
  if (pts.length === 0) return '';
  let d = `M ${sx(pts[0].x).toFixed(2)} ${sy(pts[0].y).toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${sx(pts[i].x).toFixed(2)} ${sy(pts[i].y).toFixed(2)}`;
  }
  return closed ? `${d} Z` : d;
}

function buildCurvedShapeSvgPoints(
  points: Point2D[],
  edgeSagittas: number[]
): Point2D[] {
  const out: Point2D[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const sag = edgeSagittas[i] ?? 0;
    if (Math.abs(sag) < 0.04) {
      out.push(a);
    } else {
      const info = getPolyEdgeCurveInfo(points, i, sag);
      const sub = 10;
      for (let s = 0; s < sub; s++) {
        out.push(quadPoint(a, info.ctrl, b, s / sub));
      }
    }
  }
  return out;
}

/** Collects every modified feature intersecting `bb` for both the SVG schedule and DXF/CSV exports */
export function collectExecFeatures(net: ShirazNetwork, bb: ExecBBox) {
  const widthItems: Array<{
    edgeId: string;
    edgeName: string;
    startM: number;
    endM: number;
    leftDeltaM: number;
    rightDeltaM: number;
    taperInM: number;
    taperOutM: number;
    note?: string;
    baseWidthM: number;
  }> = [];
  const medianItems: Array<{
    edgeId: string;
    edgeName: string;
    startM: number;
    endM: number;
    style: string;
    width?: number;
    allowUTurn?: boolean;
  }> = [];
  const shapes: Array<{
    kind: 'loop' | 'island';
    name: string;
    points: Point2D[];
    vertexRadii: number[];
    vertexModes: Array<'arc' | 'chamfer'>;
    edgeSagittas: number[];
    areaM2: number;
    perimeterM: number;
    totalArcM: number;
    edgeIds?: string[];
    notes?: string;
    style?: string;
  }> = [];

  for (const e of Object.values(net.edges)) {
    if (!isEdgeVisible(net, e) || !edgeInBBox(e, net, bb)) continue;
    for (const ov of e.widthOverrides ?? []) {
      widthItems.push({
        edgeId: e.id,
        edgeName: e.name || e.id,
        startM: ov.startM,
        endM: ov.endM,
        leftDeltaM: ov.leftDeltaM,
        rightDeltaM: ov.rightDeltaM,
        taperInM: ov.taperInM,
        taperOutM: ov.taperOutM,
        note: ov.note,
        baseWidthM: getEdgeTotalWidth(e),
      });
    }
    for (const ms of e.medianSegments ?? []) {
      medianItems.push({
        edgeId: e.id,
        edgeName: e.name || e.id,
        startM: ms.startM,
        endM: ms.endM,
        style: ms.style,
        width: ms.width,
        allowUTurn: ms.allowUTurn,
      });
    }
  }

  for (const ov of Object.values(net.loopOverrides ?? {})) {
    const eff = computeLoopOverrideEffective(ov);
    if (
      eff.stats.centroid.x < bb.minX - 60 ||
      eff.stats.centroid.x > bb.maxX + 60 ||
      eff.stats.centroid.y < bb.minY - 60 ||
      eff.stats.centroid.y > bb.maxY + 60
    ) continue;
    shapes.push({
      kind: 'loop',
      name: `حلقه / میدان (${ov.key.slice(0, 14)})`,
      points: eff.points,
      vertexRadii: eff.vertexRadii,
      vertexModes: eff.vertexModes,
      edgeSagittas: eff.edgeSagittas,
      areaM2: eff.stats.area,
      perimeterM: eff.stats.perimeter,
      totalArcM: eff.totalArcLengthM,
      edgeIds: ov.edgeIds,
      notes: ov.notes,
      style: ov.style,
    });
  }

  for (const isl of Object.values(net.islands ?? {})) {
    const { points, stats } = computeIslandPolygon(isl);
    if (
      points.length < 3 ||
      stats.centroid.x < bb.minX - 60 ||
      stats.centroid.x > bb.maxX + 60 ||
      stats.centroid.y < bb.minY - 60 ||
      stats.centroid.y > bb.maxY + 60
    ) continue;
    const sags = points.map((_, i) => isl.edgeSagittas?.[i] ?? 0);
    let totalArcM = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      totalArcM += computeArcMetrics(Math.hypot(b.x - a.x, b.y - a.y), sags[i]).arcLengthM;
    }
    shapes.push({
      kind: 'island',
      name: isl.name ?? isl.id,
      points,
      vertexRadii: getIslandVertexRadii(isl),
      vertexModes: points.map((_, i) => isl.vertexModes?.[i] ?? 'arc'),
      edgeSagittas: sags,
      areaM2: stats.area,
      perimeterM: stats.perimeter,
      totalArcM: Number(totalArcM.toFixed(2)),
      edgeIds: isl.boundaryEdgeIds,
      style: isl.style,
    });
  }

  return { widthItems, medianItems, shapes };
}

/**
 * Generates an authentic, print-ready A3/A4 Landscape Vector SVG Engineering Plan Sheet
 * (exact metric scale, coordinate grid, North arrow, graphic scale bar, title block & schedule table).
 */
export function buildExecPlanSvg(
  net: ShirazNetwork,
  bb: ExecBBox,
  meta: ExecPlanMeta,
  probeSamples?: GpsProbeSample[]
): string {
  // Paper dimensions in millimeters (exact CAD landscape!)
  const pageW = meta.sheetSize === 'A3' ? 420 : 297;
  const pageH = meta.sheetSize === 'A3' ? 297 : 210;
  const margin = 8;
  const footerH = meta.showScheduleTable ? (meta.sheetSize === 'A3' ? 48 : 38) : (meta.sheetSize === 'A3' ? 28 : 24);
  const vpX = margin + 6;
  const vpY = margin + 6;
  const vpW = pageW - margin * 2 - 12;
  const vpH = pageH - margin * 2 - footerH - 8;

  const worldW = Math.max(20, bb.maxX - bb.minX);
  const worldH = Math.max(20, bb.maxY - bb.minY);
  const cxW = (bb.minX + bb.maxX) * 0.5;
  const cyW = (bb.minY + bb.maxY) * 0.5;

  // Exact metric scale: mm on paper per world meter = 1000 / scaleDenom
  let scaleDenom: number;
  if (meta.scalePreset === 'auto') {
    const raw = Math.max((worldW * 1000) / vpW, (worldH * 1000) / vpH);
    const std = [100, 200, 250, 500, 750, 1000, 1500, 2000, 2500, 5000];
    scaleDenom = std.find((s) => s >= raw) ?? Math.ceil(raw / 500) * 500;
  } else {
    scaleDenom = meta.scalePreset;
  }
  const mmPerM = 1000 / scaleDenom;
  const visW = vpW / mmPerM;
  const visH = vpH / mmPerM;
  const minX = cxW - visW * 0.5;
  const maxX = cxW + visW * 0.5;
  const minY = cyW - visH * 0.5;
  const maxY = cyW + visH * 0.5;
  const drawBB: ExecBBox = { minX, maxX, minY, maxY };

  const sx = (x: number) => vpX + (x - minX) * mmPerM;
  const sy = (y: number) => vpY + (y - minY) * mmPerM;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pageW}mm" height="${pageH}mm" viewBox="0 0 ${pageW} ${pageH}" style="background:#ffffff;font-family:Vazirmatn,Tahoma,sans-serif;">`
  );
  parts.push(`<defs>
    <clipPath id="vpClip"><rect x="${vpX}" y="${vpY}" width="${vpW}" height="${vpH}"/></clipPath>
    <pattern id="widenHatch" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="2.2" stroke="#059669" stroke-width="0.4"/>
    </pattern>
    <pattern id="narrowHatch" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <line x1="0" y1="0" x2="0" y2="2.2" stroke="#d97706" stroke-width="0.4"/>
    </pattern>
    <pattern id="goreHatch" width="1.8" height="1.8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="1.8" stroke="#64748b" stroke-width="0.35"/>
    </pattern>
  </defs>`);

  // Sheet background & double engineering frame
  parts.push(`<rect x="0" y="0" width="${pageW}" height="${pageH}" fill="#ffffff"/>`);
  parts.push(`<rect x="${margin}" y="${margin}" width="${pageW - margin * 2}" height="${pageH - margin * 2}" fill="none" stroke="#111827" stroke-width="0.7"/>`);
  parts.push(`<rect x="${margin + 1.2}" y="${margin + 1.2}" width="${pageW - margin * 2 - 2.4}" height="${pageH - margin * 2 - 2.4}" fill="none" stroke="#111827" stroke-width="0.25"/>`);

  // Viewport background
  parts.push(`<rect x="${vpX}" y="${vpY}" width="${vpW}" height="${vpH}" fill="#fafaf7" stroke="#334155" stroke-width="0.35"/>`);

  // Coordinate grid & metric tick labels
  if (meta.showGrid) {
    const gridStep = scaleDenom <= 300 ? 10 : scaleDenom <= 750 ? 20 : scaleDenom <= 1500 ? 50 : 100;
    const gx0 = Math.ceil(minX / gridStep) * gridStep;
    const gy0 = Math.ceil(minY / gridStep) * gridStep;
    for (let x = gx0; x <= maxX; x += gridStep) {
      const px = sx(x);
      parts.push(`<line x1="${px.toFixed(2)}" y1="${vpY}" x2="${px.toFixed(2)}" y2="${vpY + vpH}" stroke="#e2e8f0" stroke-width="0.18"/>`);
      parts.push(`<text x="${px.toFixed(2)}" y="${(vpY - 1.2).toFixed(2)}" font-size="2.0" fill="#475569" text-anchor="middle">${x.toFixed(0)}m</text>`);
    }
    for (let y = gy0; y <= maxY; y += gridStep) {
      const py = sy(y);
      parts.push(`<line x1="${vpX}" y1="${py.toFixed(2)}" x2="${vpX + vpW}" y2="${py.toFixed(2)}" stroke="#e2e8f0" stroke-width="0.18"/>`);
      parts.push(`<text x="${(vpX - 1.1).toFixed(2)}" y="${(py + 0.7).toFixed(2)}" font-size="2.0" fill="#475569" text-anchor="end">${(-y).toFixed(0)}</text>`);
    }
  }

  // Clipped map viewport content
  parts.push(`<g clip-path="url(#vpClip)">`);
  const visibleEdges = Object.values(net.edges).filter((e) => isEdgeVisible(net, e) && edgeInBBox(e, net, drawBB));
  const layers: ElevationLevel[] = [-1, 0, 1, 2];

  // Roads (outer curb, asphalt, centerline)
  for (const elev of layers) {
    const es = visibleEdges.filter((e) => e.elevation === elev);
    for (const e of es) {
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const wMM = getEdgeTotalWidth(e) * mmPerM;
      const curbMM = wMM + Math.max(0.28, 1.8 * mmPerM);
      const d = `M ${sx(c.p0.x).toFixed(2)} ${sy(c.p0.y).toFixed(2)} Q ${sx(c.p1.x).toFixed(2)} ${sy(c.p1.y).toFixed(2)} ${sx(c.p2.x).toFixed(2)} ${sy(c.p2.y).toFixed(2)}`;
      const fillCol = meta.colorPrint
        ? e.roadClass === 'expressway' || e.roadClass === 'bypass'
          ? '#93c5fd'
          : '#a7f3d0'
        : '#e5e7eb';
      const curbCol = meta.colorPrint ? '#334155' : '#1f2937';
      parts.push(`<path d="${d}" fill="none" stroke="${curbCol}" stroke-width="${curbMM.toFixed(2)}" stroke-linecap="round"/>`);
      parts.push(`<path d="${d}" fill="none" stroke="${fillCol}" stroke-width="${wMM.toFixed(2)}" stroke-linecap="round"/>`);
    }
    // Centerlines & lane dividers
    for (const e of es) {
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const d = `M ${sx(c.p0.x).toFixed(2)} ${sy(c.p0.y).toFixed(2)} Q ${sx(c.p1.x).toFixed(2)} ${sy(c.p1.y).toFixed(2)} ${sx(c.p2.x).toFixed(2)} ${sy(c.p2.y).toFixed(2)}`;
      parts.push(`<path d="${d}" fill="none" stroke="${meta.colorPrint ? '#b45309' : '#64748b'}" stroke-width="0.22" stroke-dasharray="1.6,1.2"/>`);
    }
  }

  // Exact asymmetric 2-point road width overrides with tapers, outer curb & full CAD dimensioning!
  const features = collectExecFeatures(net, drawBB);
  for (const e of visibleEdges) {
    for (const ov of e.widthOverrides ?? []) {
      const strips = computeWidthOverrideSidePolygons(e, net.nodes, ov);
      for (const st of strips) {
        const pd = polyPathD(st.polygon, sx, sy, true);
        const curbBandD = polyPathD(st.outerCurbPolygon, sx, sy, true);
        const baseD = polyPathD(st.baseCurbLine, sx, sy, false);
        const curbD = polyPathD(st.newCurbLine, sx, sy, false);
        const stroke = st.kind === 'widen' ? '#047857' : '#b45309';
        // Outer curb band + bay fill + hatch + old-curb dashed seam
        parts.push(`<path d="${curbBandD}" fill="${meta.colorPrint ? '#64748b' : '#334155'}" stroke="none"/>`);
        parts.push(`<path d="${pd}" fill="${st.kind === 'widen' ? (meta.colorPrint ? '#bbf7d0' : '#f1f5f9') : '#fef3c7'}" stroke="none"/>`);
        parts.push(`<path d="${pd}" fill="${st.kind === 'widen' ? 'url(#widenHatch)' : 'url(#narrowHatch)'}" stroke="none"/>`);
        parts.push(`<path d="${baseD}" fill="none" stroke="#475569" stroke-width="0.22" stroke-dasharray="1.0,0.8"/>`);
        parts.push(`<path d="${curbD}" fill="none" stroke="${stroke}" stroke-width="0.45"/>`);

        // Contractor witness lines + parallel length dimension bar + S1/S2 + ΔW + note!
        if (st.dimSamples.length >= 2) {
          const dimOff = st.baseWidthM * 0.5 + Math.max(0, st.deltaM) + Math.max(4.5, 6 / Math.max(0.05, mmPerM));
          const dimPts = st.dimSamples.map((d) => ({ x: d.p.x + d.n.x * dimOff, y: d.p.y + d.n.y * dimOff }));
          const d0 = dimPts[0];
          const d1 = dimPts[dimPts.length - 1];
          const dm = dimPts[Math.floor(dimPts.length * 0.5)];
          const lastN = st.dimSamples[st.dimSamples.length - 1].n;
          parts.push(`<line x1="${sx(st.startBasePt.x).toFixed(2)}" y1="${sy(st.startBasePt.y).toFixed(2)}" x2="${sx(d0.x + st.dimSamples[0].n.x * 1.5).toFixed(2)}" y2="${sy(d0.y + st.dimSamples[0].n.y * 1.5).toFixed(2)}" stroke="${stroke}" stroke-width="0.22"/>`);
          parts.push(`<line x1="${sx(st.endBasePt.x).toFixed(2)}" y1="${sy(st.endBasePt.y).toFixed(2)}" x2="${sx(d1.x + lastN.x * 1.5).toFixed(2)}" y2="${sy(d1.y + lastN.y * 1.5).toFixed(2)}" stroke="${stroke}" stroke-width="0.22"/>`);
          parts.push(`<path d="${polyPathD(dimPts, sx, sy, false)}" fill="none" stroke="${stroke}" stroke-width="0.32"/>`);
          const sideLbl = st.side === 'left' ? 'چپ' : 'راست';
          const lbl = `L=${st.spanM.toFixed(1)}m | ${sideLbl} ${st.deltaM > 0 ? '+' : ''}${st.deltaM.toFixed(2)}m (${st.baseWidthM.toFixed(1)}→${st.newWidthM.toFixed(1)}m) | گذار ${st.taperInM.toFixed(1)}/${st.taperOutM.toFixed(1)}m`;
          parts.push(`<text x="${sx(dm.x).toFixed(2)}" y="${(sy(dm.y) - 0.9).toFixed(2)}" font-size="1.8" font-weight="700" fill="${stroke}" text-anchor="middle" stroke="#fff" stroke-width="0.45" paint-order="stroke">${escXml(lbl)}</text>`);
          parts.push(`<text x="${sx(d0.x).toFixed(2)}" y="${(sy(d0.y) + 2.2).toFixed(2)}" font-size="1.55" font-weight="700" fill="#1e293b" text-anchor="middle" stroke="#fff" stroke-width="0.35" paint-order="stroke">S1 ${formatStation(st.sStart)}</text>`);
          parts.push(`<text x="${sx(d1.x).toFixed(2)}" y="${(sy(d1.y) + 2.2).toFixed(2)}" font-size="1.55" font-weight="700" fill="#1e293b" text-anchor="middle" stroke="#fff" stroke-width="0.35" paint-order="stroke">S2 ${formatStation(st.sEnd)}</text>`);
          if (ov.note?.trim()) {
            const nx = sx(dm.x + st.midNormal.x * (3.0 / Math.max(0.05, mmPerM)));
            const ny = sy(dm.y + st.midNormal.y * (3.0 / Math.max(0.05, mmPerM)));
            parts.push(`<text x="${nx.toFixed(2)}" y="${ny.toFixed(2)}" font-size="1.9" font-weight="800" fill="#065f46" text-anchor="middle" stroke="#fff" stroke-width="0.5" paint-order="stroke">${escXml(ov.note.trim())}</text>`);
          }
        }
      }
    }
    // Exact 2-point median segments
    for (const ms of e.medianSegments ?? []) {
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const t0 = Math.max(0, Math.min(1, ms.startM / Math.max(1, c.length)));
      const t1 = Math.max(0, Math.min(1, ms.endM / Math.max(1, c.length)));
      const pts: Point2D[] = [];
      for (let k = 0; k <= 8; k++) pts.push(quadPoint(c.p0, c.p1, c.p2, t0 + (t1 - t0) * (k / 8)));
      const d = polyPathD(pts, sx, sy, false);
      const col = ms.style === 'none' ? '#dc2626' : '#0f766e';
      parts.push(`<path d="${d}" fill="none" stroke="${col}" stroke-width="${Math.max(0.55, (ms.width ?? 1.2) * mmPerM).toFixed(2)}" ${ms.style === 'none' ? 'stroke-dasharray="1.2,0.8"' : ''}/>`);
      const mp = pts[4];
      const tag = ms.style === 'none' ? (ms.allowUTurn ? 'برش + دوربرگردان' : 'برش رفوژ') : `رفوژ ${ms.width ?? 1.2}m`;
      parts.push(`<text x="${sx(mp.x).toFixed(2)}" y="${(sy(mp.y) + 2.4).toFixed(2)}" font-size="1.8" font-weight="700" fill="${col}" text-anchor="middle" stroke="#fff" stroke-width="0.4" paint-order="stroke">${escXml(tag)}</text>`);
    }
  }

  // Loop overrides (non-destructive islands) & custom ChannelIslands
  for (const ov of Object.values(net.loopOverrides ?? {})) {
    const sample = ov.edgeIds.map((id) => net.edges[id]).find(Boolean);
    const roadFill = meta.colorPrint ? '#a7f3d0' : '#e5e7eb';
    if (sample && ov.baseContour.length >= 3) {
      parts.push(`<path d="${polyPathD(ov.baseContour, sx, sy, true)}" fill="${roadFill}" stroke="${roadFill}" stroke-width="${Math.max(0.4, 2.0 * mmPerM).toFixed(2)}"/>`);
    }
    const eff = computeLoopOverrideEffective(ov);
    const curved = buildCurvedShapeSvgPoints(eff.points, eff.edgeSagittas);
    const fill = ov.style === 'green' ? (meta.colorPrint ? '#bbf7d0' : '#f1f5f9') : ov.style === 'hatched_gore' ? 'url(#goreHatch)' : ov.style === 'paved' ? '#cbd5e1' : '#fafaf7';
    parts.push(`<path d="${polyPathD(curved, sx, sy, true)}" fill="${fill}" stroke="#1e293b" stroke-width="${Math.max(0.45, 1.8 * mmPerM).toFixed(2)}"/>`);
  }
  for (const isl of Object.values(net.islands ?? {})) {
    const { points } = computeIslandPolygon(isl);
    if (points.length < 3) continue;
    const curved = buildCurvedShapeSvgPoints(points, points.map((_, i) => isl.edgeSagittas?.[i] ?? 0));
    parts.push(`<path d="${polyPathD(curved, sx, sy, true)}" fill="${meta.colorPrint ? '#bbf7d0' : 'url(#goreHatch)'}" stroke="#0f766e" stroke-width="0.45"/>`);
  }

  // Stakeout points P1..Pn & L / Arc / R dimensions on all edited shapes
  if (meta.showStakeoutPoints) {
    for (const sh of features.shapes) {
      const n = sh.points.length;
      for (let i = 0; i < n; i++) {
        const a = sh.points[i];
        const b = sh.points[(i + 1) % n];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const sag = sh.edgeSagittas[i] ?? 0;
        const arc = computeArcMetrics(L, sag);
        const info = getPolyEdgeCurveInfo(sh.points, i, sag);
        const px = sx(a.x);
        const py = sy(a.y);
        parts.push(`<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="0.85" fill="#dc2626" stroke="#fff" stroke-width="0.25"/>`);
        parts.push(`<text x="${(px + 1.2).toFixed(2)}" y="${(py - 1.1).toFixed(2)}" font-size="1.9" font-weight="700" fill="#991b1b" stroke="#fff" stroke-width="0.35" paint-order="stroke">P${i + 1}</text>`);
        if (L >= 0.8) {
          const lx = sx(info.apex.x + info.outNormal.x * 1.4);
          const ly = sy(info.apex.y + info.outNormal.y * 1.4);
          const lbl = arc.radiusM ? `${arc.arcLengthM.toFixed(1)}m R${arc.radiusM.toFixed(1)}` : `${L.toFixed(1)}m`;
          parts.push(`<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-size="1.65" font-weight="700" fill="#0f766e" text-anchor="middle" stroke="#fff" stroke-width="0.35" paint-order="stroke">${escXml(lbl)}</text>`);
        }
      }
    }
  }

  // Persian street names (deduplicated near midpoints) + in-bbox map labels
  if (meta.showStreetNames) {
    const labeled = new Set<string>();
    for (const e of visibleEdges) {
      const displayName = e.name?.trim() || (e.roadClass === 'expressway' || e.roadClass === 'arterial' ? `معبر ${e.id}` : '');
      if (!displayName || labeled.has(displayName)) continue;
      const c = getEdgeCurve(e, net.nodes);
      if (!c || c.length < 18) continue;
      const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
      const tan = quadTangent(c.p0, c.p1, c.p2, 0.5);
      const rn = rightNormal(tan.x, tan.y);
      labeled.add(displayName);
      parts.push(`<text x="${sx(mid.x + rn.x * 2.5).toFixed(2)}" y="${sy(mid.y + rn.y * 2.5).toFixed(2)}" font-size="2.3" font-weight="700" fill="#0f172a" text-anchor="middle" stroke="#ffffff" stroke-width="0.55" paint-order="stroke">${escXml(displayName)}</text>`);
    }
    for (const lb of net.labels ?? []) {
      if (lb.x < bb.minX || lb.x > bb.maxX || lb.y < bb.minY || lb.y > bb.maxY) continue;
      if (labeled.has(lb.text)) continue;
      labeled.add(lb.text);
      parts.push(`<text x="${sx(lb.x).toFixed(2)}" y="${sy(lb.y).toFixed(2)}" font-size="2.6" font-weight="800" fill="#334155" text-anchor="middle" stroke="#ffffff" stroke-width="0.6" paint-order="stroke">${escXml(lb.text)}</text>`);
    }
  }

  parts.push(`</g>`);

  // North arrow (top-right inside viewport)
  const naX = vpX + vpW - 10;
  const naY = vpY + 12;
  parts.push(`<g transform="translate(${naX},${naY})">
    <circle cx="0" cy="0" r="6" fill="rgba(255,255,255,0.9)" stroke="#1e293b" stroke-width="0.35"/>
    <polygon points="0,-4.8 1.6,1.8 0,0.4 -1.6,1.8" fill="#1e293b"/>
    <text x="0" y="4.5" font-size="2.2" font-weight="800" fill="#1e293b" text-anchor="middle">N</text>
  </g>`);

  // Graphic metric scale bar (bottom-left inside viewport)
  const sbM = scaleDenom <= 300 ? 10 : scaleDenom <= 750 ? 20 : scaleDenom <= 1500 ? 50 : 100;
  const sbMM = sbM * mmPerM;
  const sbX = vpX + 6;
  const sbY = vpY + vpH - 7;
  parts.push(`<g transform="translate(${sbX},${sbY})">
    <rect x="-2" y="-4.5" width="${(sbMM + 6).toFixed(2)}" height="7" rx="0.8" fill="rgba(255,255,255,0.92)" stroke="#334155" stroke-width="0.22"/>
    <rect x="0" y="-1.5" width="${(sbMM * 0.5).toFixed(2)}" height="1.8" fill="#1e293b"/>
    <rect x="${(sbMM * 0.5).toFixed(2)}" y="-1.5" width="${(sbMM * 0.5).toFixed(2)}" height="1.8" fill="#ffffff" stroke="#1e293b" stroke-width="0.2"/>
    <text x="0" y="-2.2" font-size="1.8" font-weight="700" fill="#1e293b">0</text>
    <text x="${(sbMM * 0.5).toFixed(2)}" y="-2.2" font-size="1.8" font-weight="700" fill="#1e293b" text-anchor="middle">${sbM * 0.5}</text>
    <text x="${sbMM.toFixed(2)}" y="-2.2" font-size="1.8" font-weight="700" fill="#1e293b" text-anchor="end">${sbM} m</text>
    <text x="${(sbMM * 0.5).toFixed(2)}" y="2.0" font-size="1.7" font-weight="700" fill="#475569" text-anchor="middle">مقیاس 1:${scaleDenom}</text>
  </g>`);

  // Footer band: Schedule Table (left) + RTL Persian Title Block / کارتوش (right)
  const footY = vpY + vpH + 2;
  const footH = pageH - margin - 2 - footY;
  const tbW = meta.sheetSize === 'A3' ? 128 : 96;
  const tbX = pageW - margin - 2 - tbW;
  const schX = margin + 2;
  const schW = tbX - schX - 2;

  // Title Block (کارتوش مهندسی)
  parts.push(`<rect x="${tbX}" y="${footY}" width="${tbW}" height="${footH}" fill="#f8fafc" stroke="#111827" stroke-width="0.4"/>`);
  parts.push(`<line x1="${tbX}" y1="${footY + 8}" x2="${tbX + tbW}" y2="${footY + 8}" stroke="#111827" stroke-width="0.3"/>`);
  parts.push(`<text x="${tbX + tbW - 3}" y="${footY + 5.5}" font-size="3.1" font-weight="800" fill="#0f172a" text-anchor="end">${escXml(meta.projectTitle)}</text>`);
  const rowY = (k: number) => footY + 8 + k * ((footH - 8) / 4);
  const rows: Array<[string, string]> = [
    [`کد نقشه: ${meta.planCode}`, `مقیاس: 1:${scaleDenom} (${meta.sheetSize})`],
    [`طراح: ${meta.designer}`, `تاریخ: ${meta.dateStr}`],
    [`مشاور: ${meta.consultant}`, `پیمانکار: ${meta.contractor}`],
    [`واحد: متر | مختصات: WGS84`, meta.notes ? meta.notes.slice(0, 38) : 'مطابق ابعاد عددی اجرا شود'],
  ];
  rows.forEach(([r1, r2], idx) => {
    const yy = rowY(idx + 1);
    if (idx < 3) parts.push(`<line x1="${tbX}" y1="${yy.toFixed(2)}" x2="${tbX + tbW}" y2="${yy.toFixed(2)}" stroke="#94a3b8" stroke-width="0.2"/>`);
    parts.push(`<text x="${tbX + tbW - 2.5}" y="${(yy - 1.6).toFixed(2)}" font-size="2.0" fill="#1e293b" text-anchor="end">${escXml(r1)}</text>`);
    parts.push(`<text x="${(tbX + 2.5).toFixed(2)}" y="${(yy - 1.6).toFixed(2)}" font-size="2.0" fill="#334155" text-anchor="start">${escXml(r2)}</text>`);
  });

  // Compact Contractor Operation Schedule Table + Optional Phase W Calibration Validation Card
  const showCalib = Boolean(meta.showCalibrationValidation);
  const valW = showCalib ? (meta.sheetSize === 'A3' ? 92 : 66) : 0;
  const effSchX = showCalib ? schX + valW + 2 : schX;
  const effSchW = showCalib ? schW - valW - 2 : schW;

  if (showCalib && valW > 40) {
    const samples = probeSamples ?? loadProbeLog();
    const valRep = computeHourlyProbeVsSimComparison(net, samples, Boolean(meta.validationHoliday));
    parts.push(`<rect x="${schX}" y="${footY}" width="${valW}" height="${footH}" fill="#ffffff" stroke="#111827" stroke-width="0.35"/>`);
    parts.push(`<rect x="${schX}" y="${footY}" width="${valW}" height="5.5" fill="#ecfdf5" stroke="#111827" stroke-width="0.25"/>`);
    parts.push(`<text x="${schX + valW - 2}" y="${footY + 3.9}" font-size="2.0" font-weight="800" fill="#065f46" text-anchor="end">اعتبارسنجی GPS Probe و شبیه‌ساز${meta.validationHoliday ? ' (تعطیل)' : ''}</text>`);

    // Vector mini-chart (0..23h)
    const cx = schX + 7;
    const cy = footY + 7.5;
    const cw = valW - 10;
    const ch = Math.max(10, footH - 17.5);
    let maxSpd = 60;
    for (const b of valRep.buckets) {
      if (b.avgBaselineKmh > maxSpd) maxSpd = b.avgBaselineKmh;
      if (b.avgObservedKmh !== null && b.avgObservedKmh > maxSpd) maxSpd = b.avgObservedKmh;
    }
    maxSpd = Math.ceil(maxSpd / 20) * 20;
    const vx = (hr: number) => cx + (hr / 23) * cw;
    const vy = (spd: number) => cy + ch - Math.max(0, Math.min(1, spd / Math.max(10, maxSpd))) * ch;

    parts.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.2"/>`);
    parts.push(`<line x1="${cx}" y1="${vy(maxSpd * 0.5).toFixed(2)}" x2="${cx + cw}" y2="${vy(maxSpd * 0.5).toFixed(2)}" stroke="#e2e8f0" stroke-width="0.2"/>`);
    parts.push(`<text x="${cx - 1.2}" y="${(cy + 1.5).toFixed(2)}" font-size="1.5" fill="#64748b" text-anchor="end">${maxSpd}</text>`);
    parts.push(`<text x="${cx - 1.2}" y="${(cy + ch).toFixed(2)}" font-size="1.5" fill="#64748b" text-anchor="end">0</text>`);
    const baseD = valRep.buckets.map((b, i) => `${i === 0 ? 'M' : 'L'}${vx(b.hour).toFixed(2)},${vy(b.avgBaselineKmh).toFixed(2)}`).join(' ');
    parts.push(`<path d="${baseD}" fill="none" stroke="#2563eb" stroke-width="0.45" stroke-dasharray="1.2,0.8"/>`);
    for (const b of valRep.buckets) {
      if (b.avgObservedKmh === null) continue;
      parts.push(`<line x1="${vx(b.hour).toFixed(2)}" y1="${vy(b.avgBaselineKmh).toFixed(2)}" x2="${vx(b.hour).toFixed(2)}" y2="${vy(b.avgObservedKmh).toFixed(2)}" stroke="#94a3b8" stroke-width="0.25"/>`);
      parts.push(`<circle cx="${vx(b.hour).toFixed(2)}" cy="${vy(b.avgObservedKmh).toFixed(2)}" r="0.85" fill="${b.gpsCount > 0 ? '#059669' : '#d97706'}" stroke="#ffffff" stroke-width="0.2"/>`);
    }
    for (const hr of [0, 6, 12, 18, 23]) {
      parts.push(`<text x="${vx(hr).toFixed(2)}" y="${(cy + ch + 2.3).toFixed(2)}" font-size="1.45" fill="#64748b" text-anchor="middle">${String(hr).padStart(2, '0')}</text>`);
    }

    // KPI line below chart
    const kpiY1 = footY + footH - 5.0;
    const kpiY2 = footY + footH - 1.7;
    const kpiText = valRep.totalMatched > 0
      ? `MAE: ${valRep.maeKmh} | RMSE: ${valRep.rmseKmh} | Bias: ${valRep.biasKmh > 0 ? '+' : ''}${valRep.biasKmh} | MAPE: ${valRep.mapePct}%`
      : 'نمونه GPS Probe ثبت نشده — خط آبی الگوی پایه ساعتی شیراز است';
    parts.push(`<text x="${schX + valW - 2}" y="${kpiY1.toFixed(2)}" font-size="1.65" font-weight="700" fill="#0f172a" text-anchor="end">${escXml(kpiText)}</text>`);
    parts.push(`<text x="${schX + valW - 2}" y="${kpiY2.toFixed(2)}" font-size="1.55" fill="${valRep.fitTier === 'excellent' ? '#047857' : valRep.fitTier === 'needs_calibration' ? '#b91c1c' : '#475569'}" text-anchor="end">${escXml(`${valRep.fitLabelFa} · ${valRep.totalMatched} نمونه (${valRep.coveredHours} ساعت)`)}</text>`);
  }

  if (meta.showScheduleTable && effSchW > 40) {
    parts.push(`<rect x="${effSchX}" y="${footY}" width="${effSchW}" height="${footH}" fill="#ffffff" stroke="#111827" stroke-width="0.35"/>`);
    parts.push(`<rect x="${effSchX}" y="${footY}" width="${effSchW}" height="5.5" fill="#e2e8f0" stroke="#111827" stroke-width="0.25"/>`);
    parts.push(`<text x="${effSchX + effSchW - 2.5}" y="${footY + 3.9}" font-size="2.15" font-weight="800" fill="#0f172a" text-anchor="end">جدول خلاصه عملیات اجرایی (عرض، رفوژ، میادین و لچکی‌ها)</text>`);
    const summaryLines: string[] = [];
    for (const w of features.widthItems) {
      summaryLines.push(`عرض ${w.edgeName}: ${formatStation(w.startM)}→${formatStation(w.endM)} | چپ ${w.leftDeltaM >= 0 ? '+' : ''}${w.leftDeltaM}m ، راست ${w.rightDeltaM >= 0 ? '+' : ''}${w.rightDeltaM}m (گذار ${w.taperInM}/${w.taperOutM}m)${w.note ? ` — ${w.note}` : ''}`);
    }
    for (const m of features.medianItems) {
      summaryLines.push(`رفوژ ${m.edgeName}: ${formatStation(m.startM)}→${formatStation(m.endM)} | ${m.style === 'none' ? 'برش' : m.style}${m.width ? ` (${m.width}m)` : ''}${m.allowUTurn ? ' + دوربرگردان' : ''}`);
    }
    for (const sh of features.shapes) {
      summaryLines.push(`${sh.name}: مساحت ${sh.areaM2.toFixed(1)}m² | محیط کمان ${sh.totalArcM.toFixed(1)}m | ${sh.points.length} نقطه (P1..P${sh.points.length})`);
    }
    if (summaryLines.length === 0) {
      summaryLines.push('تغییر اختصاصی (عرض ۲ نقطه‌ای / رفوژ / جزیره) در محدوده فعلی ثبت نشده است — جهت دریافت مختصات دقیق نقاط از فایل CSV/DXF استفاده کنید.');
    }
    const maxLines = Math.floor((footH - 8) / 3.2);
    summaryLines.slice(0, Math.max(1, maxLines)).forEach((ln, idx) => {
      parts.push(`<text x="${effSchX + effSchW - 2.5}" y="${(footY + 9.0 + idx * 3.1).toFixed(2)}" font-size="1.85" fill="#1e293b" text-anchor="end">${escXml(ln)}</text>`);
    });
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}

/** Exports the ENTIRE plan inside `bb` as an AutoCAD R12/AC1009 `.DXF` (meters, CAD Y-up!) */
export function buildFullPlanDxf(net: ShirazNetwork, bb: ExecBBox): string {
  const cadY = (y: number) => -y;
  const f = (v: number) => v.toFixed(3);
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '5',
    '0', 'LAYER', '2', 'ROADS_CENTERLINE', '70', '0', '62', '8', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'WIDTH_OVERRIDES', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ISLAND_CURB', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'STAKEOUT_POINTS', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'DIMENSIONS', '70', '0', '62', '4', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  const visibleEdges = Object.values(net.edges).filter((e) => isEdgeVisible(net, e) && edgeInBBox(e, net, bb));
  for (const e of visibleEdges) {
    const c = getEdgeCurve(e, net.nodes);
    if (!c) continue;
    out.push('0', 'POLYLINE', '8', 'ROADS_CENTERLINE', '66', '1', '70', '0');
    for (let s = 0; s <= 12; s++) {
      const p = quadPoint(c.p0, c.p1, c.p2, s / 12);
      out.push('0', 'VERTEX', '8', 'ROADS_CENTERLINE', '10', f(p.x), '20', f(cadY(p.y)), '30', '0');
    }
    out.push('0', 'SEQEND');

    for (const ov of e.widthOverrides ?? []) {
      for (const st of computeWidthOverrideSidePolygons(e, net.nodes, ov)) {
        out.push('0', 'POLYLINE', '8', 'WIDTH_OVERRIDES', '66', '1', '70', '1');
        for (const p of st.polygon) {
          out.push('0', 'VERTEX', '8', 'WIDTH_OVERRIDES', '10', f(p.x), '20', f(cadY(p.y)), '30', '0');
        }
        out.push('0', 'SEQEND');
      }
    }
  }

  const feats = collectExecFeatures(net, bb);
  for (const sh of feats.shapes) {
    const curved = buildCurvedShapeSvgPoints(sh.points, sh.edgeSagittas);
    out.push('0', 'POLYLINE', '8', 'ISLAND_CURB', '66', '1', '70', '1');
    for (const p of curved) {
      out.push('0', 'VERTEX', '8', 'ISLAND_CURB', '10', f(p.x), '20', f(cadY(p.y)), '30', '0');
    }
    out.push('0', 'SEQEND');
    for (let i = 0; i < sh.points.length; i++) {
      const a = sh.points[i];
      const b = sh.points[(i + 1) % sh.points.length];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const arc = computeArcMetrics(L, sh.edgeSagittas[i] ?? 0);
      const info = getPolyEdgeCurveInfo(sh.points, i, sh.edgeSagittas[i] ?? 0);
      out.push('0', 'POINT', '8', 'STAKEOUT_POINTS', '10', f(a.x), '20', f(cadY(a.y)), '30', '0');
      out.push('0', 'TEXT', '8', 'STAKEOUT_POINTS', '10', f(a.x + 0.3), '20', f(cadY(a.y) + 0.3), '30', '0', '40', '0.5', '1', `P${i + 1}`);
      const lbl = arc.radiusM ? `L=${arc.arcLengthM.toFixed(2)} R=${arc.radiusM.toFixed(2)}` : `L=${L.toFixed(2)}`;
      out.push('0', 'TEXT', '8', 'DIMENSIONS', '10', f(info.apex.x), '20', f(cadY(info.apex.y)), '30', '0', '40', '0.42', '1', lbl);
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n');
}

/** Exports complete Excel UTF-8 BOM CSV contractor execution schedule for ALL edits in `bb` */
export function buildFullPlanCsv(
  net: ShirazNetwork,
  bb: ExecBBox,
  probeSamples?: GpsProbeSample[],
  validationHoliday = false
): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const feats = collectExecFeatures(net, bb);
  const lines: string[] = [];

  lines.push(esc('بخش ۱ — تغییرات عرض دو نقطه‌ای (یک‌طرفه / دوطرفه)'));
  lines.push(['معبر', 'کد معبر', 'شروع', 'پایان', 'عرض پایه (m)', 'چپ ΔW_L (m)', 'راست ΔW_R (m)', 'گذار ورود (m)', 'گذار خروج (m)', 'یادداشت'].map(esc).join(','));
  for (const w of feats.widthItems) {
    lines.push([w.edgeName, w.edgeId, formatStation(w.startM), formatStation(w.endM), w.baseWidthM.toFixed(2), w.leftDeltaM.toFixed(2), w.rightDeltaM.toFixed(2), w.taperInM.toFixed(1), w.taperOutM.toFixed(1), w.note ?? ''].map(esc).join(','));
  }

  lines.push('');
  lines.push(esc('بخش ۲ — برش‌ها و تغییرات رفوژ میانی'));
  lines.push(['معبر', 'کد معبر', 'شروع', 'پایان', 'نوع', 'عرض (m)', 'دوربرگردان'].map(esc).join(','));
  for (const m of feats.medianItems) {
    lines.push([m.edgeName, m.edgeId, formatStation(m.startM), formatStation(m.endM), m.style, m.width ?? '', m.allowUTurn ? 'بله' : 'خیر'].map(esc).join(','));
  }

  lines.push('');
  lines.push(esc('بخش ۳ — نقاط اجرایی و ابعاد میادین / لچکی‌ها'));
  lines.push(['نام', 'نقطه', 'X (m)', 'Y (m)', 'Lat', 'Lon', 'نوع گوشه', 'R گوشه (m)', 'طول وتر L (m)', 'طول کمان (m)', 'خیز Sagitta (m)', 'شعاع قوس R (m)'].map(esc).join(','));
  for (const sh of feats.shapes) {
    for (let i = 0; i < sh.points.length; i++) {
      const a = sh.points[i];
      const b = sh.points[(i + 1) % sh.points.length];
      const ll = worldToLatLon(a.x, a.y);
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const sag = sh.edgeSagittas[i] ?? 0;
      const arc = computeArcMetrics(L, sag);
      const r = sh.vertexRadii[i] ?? 0;
      const modeLabel = r <= 0.01 ? 'تیز' : (sh.vertexModes[i] ?? 'arc') === 'chamfer' ? 'پخ' : 'گرد';
      lines.push([sh.name, `P${i + 1}`, a.x.toFixed(3), a.y.toFixed(3), ll.lat.toFixed(7), ll.lon.toFixed(7), modeLabel, r.toFixed(2), L.toFixed(2), arc.arcLengthM.toFixed(2), sag.toFixed(2), arc.radiusM !== null ? arc.radiusM.toFixed(2) : 'مستقیم'].map(esc).join(','));
    }
  }

  const samples = probeSamples ?? loadProbeLog();
  const valRep = computeHourlyProbeVsSimComparison(net, samples, validationHoliday);
  lines.push('');
  lines.push(esc('بخش ۴ — اعتبارسنجی کالیبراسیون ساعتی GPS Probe در برابر شبیه‌ساز'));
  lines.push(['ساعت', 'تعداد نمونه', 'GPS واقعی', 'شبیه‌سازی', 'میانگین سرعت Probe (km/h)', 'پایه شبیه‌ساز (km/h)', 'اختلاف Bias (km/h)'].map(esc).join(','));
  for (const b of valRep.buckets) {
    lines.push([`${b.label}:00`, b.sampleCount, b.gpsCount, b.simCount, b.avgObservedKmh ?? '', b.avgBaselineKmh, b.biasKmh ?? ''].map(esc).join(','));
  }
  lines.push(['خلاصه کل', `MAE=${valRep.maeKmh}`, `RMSE=${valRep.rmseKmh}`, `Bias=${valRep.biasKmh}`, `MAPE=${valRep.mapePct}%`, valRep.fitLabelFa, `${valRep.coveredHours}h`].map(esc).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

/** Opens a dedicated clean print window sized to exact A3/A4 landscape for sharp vector PDF/print output */
export function openExecPlanPrintWindow(svgMarkup: string, sheetSize: ExecSheetSize, title: string): void {
  const win = window.open('', '_blank', 'width=1200,height=840');
  if (!win) return;
  win.document.write(`<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <title>${escXml(title)}</title>
  <style>
    @page { size: ${sheetSize} landscape; margin: 0; }
    html, body { margin: 0; padding: 0; background: #e5e7eb; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    svg { box-shadow: 0 8px 30px rgba(0,0,0,0.2); background: #fff; }
    @media print {
      html, body { background: #fff; min-height: 0; display: block; }
      svg { box-shadow: none; width: ${sheetSize === 'A3' ? '420mm' : '297mm'}; height: ${sheetSize === 'A3' ? '297mm' : '210mm'}; }
    }
  </style>
</head>
<body>${svgMarkup}<script>setTimeout(()=>window.print(),350);</script></body>
</html>`);
  win.document.close();
}
