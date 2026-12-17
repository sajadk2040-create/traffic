import { DRAINAGE_LOAD_META, evaluateDrainageHydraulics } from '../sim/drainageDesigner';
import { EMERGENCY_KIND_META, formatEmergencyVmsMessage } from '../sim/emergencyOverrides';
import { EVENT_ARCHETYPE_META, evaluateEventAtDate } from '../sim/scheduledEvents';
import { listAllParkingFacilities, loadParkedCarSpot, type SavedParkedCar } from '../sim/smartParking';
import { buildNetworkPoiCatalog, POI_CATEGORY_META } from '../sim/navigatorPois';
import {
  DRIVER_BEHAVIOR_META,
  LAND_USE_META,
  ROAD_CLASS_COLORS,
  SPECIALIZED_LAYER_IDS,
  TRANSIT_MODE_META,
  type ChannelIsland,
  type CameraState,
  type ElevationLevel,
  type EngineeringDimension,
  type EngineeringSeparatorPoly,
  type LandUseType,
  type LosGrade,
  type Point2D,
  type RoadEdge,
  type RoadNode,
  type ShirazNetwork,
  type SimMetrics,
  type TerrainPolygon,
  type ToolMode,
  type Vehicle,
  type ViewOptions,
} from '../sim/types';
import {
  computeDualMedianGeometry,
  computeEdgeCurvatureMetrics,
  computeIslandPolygon,
  computeLoopInnerContour,
  computeLoopOverrideBox,
  computeLoopOverrideEffective,
  computeLoopOverridePolygon,
  computePolyStats,
  computeRoadAlignmentGeometry,
  computeWidthOverrideSidePolygons,
  formatStation,
  type RoadAlignmentSpec,
  getCornerFillet,
  getPolyEdgeCurveInfo,
  type DetectedIslandCandidate,
} from '../sim/precisionGeom';
import { sampleSpineAt, type BypassPlan, type ServiceRoadPlan } from '../sim/interchanges';
import { detectDeadEnds } from '../sim/scenarios';
import { trafficRatioColor } from '../sim/liveTraffic';
import { PERMIT_STATUS_META } from '../sim/permitsFleet';
import { analyzeTransitNetwork, detectTransferHubs, extractLineNumber, getDistinctRouteColor } from '../sim/transit';
import { getDijkstraReroutePoints } from '../sim/transitOptimizer';
import { computePolygonAreaM2 } from '../sim/safetyReports';
import { computeEdgePci } from '../sim/pavementLighting';
import { CROWD_CATEGORY_META, computeHistoricalPoliceSpots } from '../sim/crowdReports';
import { isNodeSignalized } from '../sim/signals';
import {
  getEdgeCurve,
  getEdgeDividerOffset,
  getEdgeLayer,
  getEdgeMedianGap,
  getEdgeMedianStyle,
  getMedianRunsForEdge,
  getEdgeTotalWidth,
  getEdgeTrimmedRange,
  getIncidentEdges,
  getLaneOffset,
  getNodePullback,
  getUTurnWorldPos,
  isEdgeActive,
  isEdgeVisible,
  quadPoint,
  quadTangent,
  rightNormal,
  sToT,
  sampleLanePoint,
  type SnapResult,
} from '../sim/geometry';
import { latLonToTile, latLonToWorld, tileToLatLon, worldToLatLon } from '../sim/geo';
import type { TrafficSimEngine } from '../sim/engine';

export interface PreviewRoad {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  lanesForward: number;
  lanesBackward: number;
  laneWidth: number;
  elevation: ElevationLevel;
  cost: number;
  lengthMeters: number;
  angleDeg?: number;
  hint?: string;
  isPerpendicular?: boolean;
  cursorScreen?: Point2D;
}

export interface PreviewBuilding {
  type: LandUseType;
  x: number;
  y: number;
  rotation: number;
  snapPoint?: Point2D;
}

export type DesignPreview =
  | { kind: 'service_road'; plan: ServiceRoadPlan }
  | { kind: 'bypass'; plan: BypassPlan };

export interface MedianPickPreview {
  edgeId: string;
  startM: number;
  endM?: number;
  kind?: 'median_cut' | 'width_override' | 'road_cut' | 'bus_bay' | 'parking_bay';
}

export interface CornerRef {
  nodeId: string;
  fromEdgeId: string;
  toEdgeId: string;
}

export interface PrecisionRenderState {
  activeTab: 'island' | 'dual_median' | 'corner_curve' | 'draw';
  selectedIslandId: string | null;
  hoveredIslandVertex?: number | null;
  selectedLoop?: { key: string; edgeIds: string[]; nodeIds: string[] } | null;
  loopMode?: 'fixed_roads' | 'along_axis' | 'free';
  hoveredLoopNodeId?: string | null;
  hoveredLoopEdgeId?: string | null;
  hoveredLoopHandle?: string | null;
  hoveredLoopOvVertex?: number | null;
  hoveredLoopOvEdge?: number | null;
  selectedDualMedianId: string | null;
  selectedCorner: CornerRef | null;
  hoveredIslandKey: string | null;
  detectedIslands: DetectedIslandCandidate[];
  geoDrawPoints: Point2D[];
  geoDrawCursor: Point2D | null;
  geoDrawKind: 'island' | 'dual_median' | null;
  roadAlignSpec?: RoadAlignmentSpec | null;
}

export interface RenderState {
  net: ShirazNetwork;
  engine: TrafficSimEngine;
  metrics: SimMetrics;
  camera: CameraState;
  view: ViewOptions;
  tool: ToolMode;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  selectedBuildingId: string | null;
  selectedInjectorId: string | null;
  selectedUTurn: { edgeId: string; uturnId: string } | null;
  hoveredNodeId: string | null;
  hoveredEdgeId: string | null;
  hoveredBuildingId: string | null;
  hoveredUTurn: { edgeId: string; uturnId: string } | null;
  snap: SnapResult | null;
  previewRoad: PreviewRoad | null;
  previewBuilding: PreviewBuilding | null;
  designPreview?: DesignPreview | null;
  gradeLoopPreview?: {
    color: string;
    label: string;
    arcs: Array<{ p0: Point2D; p1: Point2D; p2: Point2D }>;
    midPoint: Point2D;
    widthM: number;
  } | null;
  mapDrawDraft?: {
    mode: 'freight_zone' | 'blackspot' | 'active_path';
    points: Point2D[];
    cursorWorld?: Point2D;
  } | null;
  medianPickPreview?: MedianPickPreview | null;
  servicePickPreview?: { pt1: Point2D; pt2?: Point2D; label: string; color: string; isCut?: boolean } | null;
  drawingPolygonPreview?: { buildingId: string; cursorWorld?: Point2D } | null;
  precision?: PrecisionRenderState;
  timeSec: number;
  width: number;
  height: number;
}

const LOS_COLORS: Record<LosGrade, string> = {
  A: '#22c55e',
  B: '#84cc16',
  C: '#facc15',
  D: '#f97316',
  E: '#ef4444',
  F: '#991b1b',
};

const MOUNTAIN_LEVEL_COLORS = ['#4d5758', '#647072', '#828d8f', '#adb6b8', '#d8ddde'];

export class ShirazCanvasRenderer {
  private tileCache = new Map<string, HTMLImageElement | 'loading' | 'error'>();

  public worldToScreen(wx: number, wy: number, cam: CameraState, w: number, h: number): Point2D {
    return {
      x: (wx - cam.x) * cam.zoom + w / 2,
      y: (wy - cam.y) * cam.zoom + h / 2,
    };
  }

  public screenToWorld(sx: number, sy: number, cam: CameraState, w: number, h: number): Point2D {
    return {
      x: (sx - w / 2) / cam.zoom + cam.x,
      y: (sy - h / 2) / cam.zoom + cam.y,
    };
  }

  public render(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { width: w, height: h, camera: cam, view, net } = state;

    ctx.fillStyle = '#efeee8';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    if (view.showGrid) this.drawGrid(ctx, cam, w, h);
    this.drawTerrain(ctx, net.terrain, view);
    if (view.showOsmUnderlay) this.drawOsmTiles(ctx, cam, w, h, view.osmOpacity);
    if (view.showBuildings) this.drawBuildingDriveways(ctx, net, state.engine, state.camera.zoom);

    const elevFocus = view.elevationFocus ?? 'all';
    const dimForFocus = (elev: ElevationLevel) =>
      elevFocus !== 'all' && elevFocus !== elev ? 0.2 : 1;

    // Underpasses
    ctx.save();
    ctx.globalAlpha = dimForFocus(-1);
    this.drawRoadLayer(ctx, state, -1);
    this.drawWidthOverrides(ctx, state, -1);
    this.drawLoopOverrides(ctx, state, -1);
    ctx.restore();
    // Ground roads (markings strictly clipped OUTSIDE junctions & roundabouts!)
    ctx.save();
    ctx.globalAlpha = dimForFocus(0);
    this.drawRoadLayer(ctx, state, 0);
    // Localized road widening, sidewalk reallocations, bus bays & parking setbacks (1:1 metric!)
    this.drawRoadModifiers(ctx, state, 0);
    // Physical separator islands for precisely dimensioned service roads (ground level)
    this.drawEngineeringSeparators(ctx, state, 0);
    // Precision-edited dual-carriageway medians (e.g. انقلاب اسلامی), asymmetric 2-point width overrides, fixed-road loop overrides & channel islands
    this.drawWidthOverrides(ctx, state, 0);
    this.drawWorkZonesAndParking(ctx, state, 0);
    this.drawCrosswalks(ctx, state, 0);
    this.drawLoopOverrides(ctx, state, 0);
    this.drawDualMedians(ctx, state, 0);
    this.drawChannelIslands(ctx, state, 0);
    if (view.showHeatmap) this.drawHeatmapLayer(ctx, state, 0);

    // Closed/blocked road & entrance/exit barricades
    this.drawClosedEdgeBarriers(ctx, state, 0);

    // U-Turn openings & side loops on ground layer
    this.drawUTurns(ctx, state, 0);
    ctx.restore();

    // Ground vehicles & signal indicators
    ctx.save();
    ctx.globalAlpha = dimForFocus(-1);
    this.drawVehiclesByElevation(ctx, state.engine.vehicles, -1, state.timeSec, view.showBehaviorRings, cam.zoom);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = dimForFocus(0);
    this.drawVehiclesByElevation(ctx, state.engine.vehicles, 0, state.timeSec, view.showBehaviorRings, cam.zoom);
    ctx.restore();
    const sigLay = net.layers?.[SPECIALIZED_LAYER_IDS.signals];
    if (view.showSignalDots && (sigLay ? sigLay.visible : true)) this.drawSignalIndicators(ctx, state);
    this.drawSpecializedOverlays(ctx, state);

    // Land use buildings
    if (view.showBuildings) this.drawBuildings(ctx, state);

    // Elevated Level 1 & Level 2 overpasses with shadows & crisp black rails
    ctx.save();
    ctx.globalAlpha = dimForFocus(1);
    this.drawRoadLayer(ctx, state, 1);
    this.drawRoadModifiers(ctx, state, 1);
    this.drawWidthOverrides(ctx, state, 1);
    this.drawEngineeringSeparators(ctx, state, 1);
    this.drawWorkZonesAndParking(ctx, state, 1);
    this.drawCrosswalks(ctx, state, 1);
    this.drawClosedEdgeBarriers(ctx, state, 1);
    if (view.showHeatmap) this.drawHeatmapLayer(ctx, state, 1);
    this.drawUTurns(ctx, state, 1);
    this.drawVehiclesByElevation(ctx, state.engine.vehicles, 1, state.timeSec, view.showBehaviorRings, cam.zoom);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = dimForFocus(2);
    this.drawRoadLayer(ctx, state, 2);
    this.drawRoadModifiers(ctx, state, 2);
    this.drawWidthOverrides(ctx, state, 2);
    this.drawEngineeringSeparators(ctx, state, 2);
    this.drawWorkZonesAndParking(ctx, state, 2);
    this.drawCrosswalks(ctx, state, 2);
    this.drawClosedEdgeBarriers(ctx, state, 2);
    if (view.showHeatmap) this.drawHeatmapLayer(ctx, state, 2);
    this.drawVehiclesByElevation(ctx, state.engine.vehicles, 2, state.timeSec, view.showBehaviorRings, cam.zoom);
    ctx.restore();

    if (view.showLabels) this.drawLabels(ctx, net, cam);
    this.drawInjectors(ctx, state);
    this.drawSelectionOverlays(ctx, state);

    // CAD dimensioning overlays on built engineering groups
    this.drawBuiltEngineeringDimensions(ctx, state);

    // Live interactive CAD preview for Service Road / Bypass designer
    if (state.designPreview) this.drawDesignPreview(ctx, state.designPreview, cam.zoom);

    // Phase AQ: Ghost Preview for GradeLoop (underpass bypass / cloverleaf / ramp / tunnel portal loop)
    if (state.gradeLoopPreview) {
      const gp = state.gradeLoopPreview;
      const inv = 1 / Math.max(0.05, cam.zoom);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = gp.color;
      ctx.lineWidth = Math.max(3, gp.widthM);
      for (const a of gp.arcs) {
        ctx.beginPath();
        ctx.moveTo(a.p0.x, a.p0.y);
        ctx.quadraticCurveTo(a.p1.x, a.p1.y, a.p2.x, a.p2.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.95;
      ctx.setLineDash([6 * inv, 4 * inv]);
      ctx.lineWidth = Math.max(1.2, 2.0 * inv);
      ctx.strokeStyle = '#ffffff';
      for (const a of gp.arcs) {
        ctx.beginPath();
        ctx.moveTo(a.p0.x, a.p0.y);
        ctx.quadraticCurveTo(a.p1.x, a.p1.y, a.p2.x, a.p2.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // Live engineering dimension pill
      ctx.font = `700 ${Math.max(9.5, 11 * inv)}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(gp.label).width;
      const px = gp.midPoint.x;
      const py = gp.midPoint.y - 12 * inv;
      ctx.fillStyle = 'rgba(15,23,42,0.92)';
      ctx.beginPath();
      ctx.roundRect(px - tw * 0.5 - 8 * inv, py - 11 * inv, tw + 16 * inv, 20 * inv, 6 * inv);
      ctx.fill();
      ctx.strokeStyle = gp.color;
      ctx.lineWidth = 1.4 * inv;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gp.label, px, py - 1 * inv);
      ctx.restore();
    }

    // Phase AY: Live rubber-band preview for Click-to-Draw (freight_zone / blackspot / active_path)
    if (state.mapDrawDraft) {
      const dd = state.mapDrawDraft;
      const inv = 1 / Math.max(0.05, cam.zoom);
      const pts = dd.cursorWorld && dd.mode !== 'blackspot' ? [...dd.points, dd.cursorWorld] : dd.points;
      const stroke =
        dd.mode === 'freight_zone' ? '#dc2626' : dd.mode === 'blackspot' ? '#b91c1c' : '#059669';
      ctx.save();
      if (dd.mode === 'freight_zone' && pts.length >= 2) {
        ctx.fillStyle = 'rgba(220,38,38,0.16)';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1.8, 2.5 * inv);
        ctx.setLineDash([7 * inv, 4 * inv]);
        ctx.beginPath();
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        if (pts.length >= 3) ctx.closePath();
        if (pts.length >= 3) ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (dd.mode === 'active_path' && pts.length >= 2) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(2.6, 3.6 * inv);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([8 * inv, 4 * inv]);
        ctx.beginPath();
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Draw committed vertex pins
      dd.points.forEach((p, i) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.0 * inv;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5 * inv, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = stroke;
        ctx.font = `800 ${7.5 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), p.x, p.y);
      });
      ctx.restore();
    }

    // Live interactive two-point median cut / override preview
    if (state.medianPickPreview) this.drawMedianPickPreview(ctx, net, state.medianPickPreview, cam.zoom);
    // Live rubber-band preview while clicking LandUseZone polygonPoints
    if (state.drawingPolygonPreview) {
      this.drawDrawingPolygonPreview(ctx, net, state.drawingPolygonPreview, cam.zoom);
    } else if (state.selectedBuildingId && net.buildings?.[state.selectedBuildingId]?.polygonPoints?.length) {
      this.drawDrawingPolygonPreview(ctx, net, { buildingId: state.selectedBuildingId }, cam.zoom);
    }
    if (state.servicePickPreview) this.drawServicePickPreview(ctx, state.servicePickPreview, cam.zoom);

    // Precision Geometry CAD overlays (handles, detected islands, live R/Δθ readouts, drawing tool)
    this.drawPrecisionOverlays(ctx, state);

    if (state.previewRoad) this.drawPreviewRoad(ctx, state.previewRoad, cam);
    if (state.previewBuilding) this.drawPreviewBuilding(ctx, state.previewBuilding);
    if (state.snap && (state.tool === 'road' || state.tool === 'lane' || state.tool === 'interchange')) {
      this.drawSnapMarker(ctx, state.snap, cam);
    }

    ctx.restore();

    // Pixel-crisp Persian street/road names aligned upright along every named road (frustum-culled + anti-overlap!)
    if (view.showLabels) this.drawStreetNames(ctx, net, cam, w, h);

    // Phase E/H: Subtle atmospheric night/dusk & rain tint + animated rain streaks
    const weather = net.weather ?? 'clear';
    const tod = net.timeOfDay ?? 'day';
    if (tod === 'night' || tod === 'dusk') {
      ctx.save();
      ctx.fillStyle = tod === 'night' ? 'rgba(9, 14, 30, 0.34)' : 'rgba(120, 53, 15, 0.1)';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (weather === 'rain' || weather === 'flood_curb') {
      ctx.save();
      ctx.fillStyle = weather === 'flood_curb' ? 'rgba(15, 23, 42, 0.14)' : 'rgba(30, 58, 138, 0.07)';
      ctx.fillRect(0, 0, w, h);
      const count = weather === 'flood_curb' ? 95 : 50;
      ctx.strokeStyle = weather === 'flood_curb' ? 'rgba(186, 230, 253, 0.42)' : 'rgba(186, 230, 253, 0.28)';
      ctx.lineWidth = weather === 'flood_curb' ? 1.4 : 1.0;
      ctx.beginPath();
      const speed = weather === 'flood_curb' ? 540 : 380;
      for (let i = 0; i < count; i++) {
        const px = ((i * 197.3 + state.timeSec * 90) % (w + 40)) - 20;
        const py = ((i * 131.7 + state.timeSec * speed) % (h + 40)) - 20;
        ctx.moveTo(px, py);
        ctx.lineTo(px - 6, py + 17);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (state.previewRoad?.cursorScreen) {
      this.drawPreviewTooltip(ctx, state.previewRoad);
    }

    this.drawScaleBar(ctx, cam, w, h, view.colorMode);
  }

  private drawScaleBar(
    ctx: CanvasRenderingContext2D,
    cam: CameraState,
    w: number,
    h: number,
    colorMode: ViewOptions['colorMode']
  ): void {
    const candidates = [25, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    const targetPx = 110;
    let meters = 100;
    for (const c of candidates) {
      if (c * cam.zoom <= targetPx * 1.45) meters = c;
    }
    const barPx = Math.max(44, Math.min(160, meters * cam.zoom));
    const label = meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
    const x = w - 20 - barPx;
    const y = h - 22;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    this.roundRect(ctx, x - 12, y - 26, barPx + 24, 38, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(26, 30, 33, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = '#1a1e21';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + barPx, y);
    ctx.lineTo(x + barPx, y - 5);
    ctx.stroke();

    ctx.font = '700 10.5px Vazirmatn, sans-serif';
    ctx.fillStyle = '#1a1e21';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const modeTag = colorMode === 'by_layer' ? 'رنگ‌بندی لایه‌ای' : colorMode === 'realistic' ? 'واقعی ۱:۱' : 'تحلیلی';
    ctx.fillText(`${label} · ${modeTag}`, x + barPx / 2, y - 6);
    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, cam: CameraState, w: number, h: number): void {
    const step = cam.zoom < 0.25 ? 400 : cam.zoom < 0.6 ? 200 : 100;
    const minX = Math.floor((cam.x - w / (2 * cam.zoom)) / step) * step;
    const maxX = Math.ceil((cam.x + w / (2 * cam.zoom)) / step) * step;
    const minY = Math.floor((cam.y - h / (2 * cam.zoom)) / step) * step;
    const maxY = Math.ceil((cam.y + h / (2 * cam.zoom)) / step) * step;
    ctx.strokeStyle = 'rgba(26, 30, 33, 0.045)';
    ctx.lineWidth = Math.max(0.8, 1 / cam.zoom);
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += step) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x, maxY);
    }
    for (let y = minY; y <= maxY; y += step) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
    }
    ctx.stroke();
  }

  private drawOsmTiles(
    ctx: CanvasRenderingContext2D,
    cam: CameraState,
    w: number,
    h: number,
    opacity: number
  ): void {
    const worldSpan = w / cam.zoom;
    const targetZoom = Math.max(11, Math.min(18, Math.round(Math.log2((156543 * 0.87) / (worldSpan / w)))));
    const tlLL = worldToLatLon(cam.x - w / (2 * cam.zoom), cam.y - h / (2 * cam.zoom));
    const brLL = worldToLatLon(cam.x + w / (2 * cam.zoom), cam.y + h / (2 * cam.zoom));
    const t0 = latLonToTile(tlLL.lat, tlLL.lon, targetZoom);
    const t1 = latLonToTile(brLL.lat, brLL.lon, targetZoom);
    const minX = Math.floor(t0.x), maxX = Math.floor(t1.x);
    const minY = Math.floor(t0.y), maxY = Math.floor(t1.y);
    if ((maxX - minX + 1) * (maxY - minY + 1) > 48) return;

    ctx.save();
    ctx.globalAlpha = opacity;
    for (let tx = minX; tx <= maxX; tx++) {
      for (let ty = minY; ty <= maxY; ty++) {
        const key = `${targetZoom}/${tx}/${ty}`;
        let entry = this.tileCache.get(key);
        if (!entry) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = `https://a.basemaps.cartocdn.com/light_all/${targetZoom}/${tx}/${ty}.png`;
          this.tileCache.set(key, 'loading');
          img.onload = () => this.tileCache.set(key, img);
          img.onerror = () => this.tileCache.set(key, 'error');
          entry = 'loading';
        }
        if (entry instanceof HTMLImageElement) {
          const nw = tileToLatLon(tx, ty, targetZoom);
          const se = tileToLatLon(tx + 1, ty + 1, targetZoom);
          const pNW = latLonToWorld(nw.lat, nw.lon);
          const pSE = latLonToWorld(se.lat, se.lon);
          ctx.drawImage(entry, pNW.x, pNW.y, pSE.x - pNW.x, pSE.y - pNW.y);
        }
      }
    }
    ctx.restore();
  }

  private traceSmoothPoly(ctx: CanvasRenderingContext2D, pts: Point2D[]): void {
    if (pts.length < 3) return;
    ctx.beginPath();
    const firstMid = {
      x: (pts[pts.length - 1].x + pts[0].x) / 2,
      y: (pts[pts.length - 1].y + pts[0].y) / 2,
    };
    ctx.moveTo(firstMid.x, firstMid.y);
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + next.x) / 2, (pts[i].y + next.y) / 2);
    }
    ctx.closePath();
  }

  private drawTerrain(ctx: CanvasRenderingContext2D, terrain: TerrainPolygon[], view: ViewOptions): void {
    const ordered: Record<TerrainPolygon['kind'], number> = {
      sand: 0,
      park: 1,
      riverbed: 2,
      water: 3,
      mountain: 4,
    };
    const sorted = [...terrain].sort((a, b) => {
      const oa = ordered[a.kind], ob = ordered[b.kind];
      return oa !== ob ? oa - ob : (a.level ?? 0) - (b.level ?? 0);
    });
    for (const poly of sorted) {
      if (poly.kind === 'water' && !view.showRiverWater) continue;
      this.traceSmoothPoly(ctx, poly.points);
      if (poly.kind === 'sand') {
        ctx.fillStyle = '#ece2ce';
        ctx.fill();
      } else if (poly.kind === 'park') {
        ctx.fillStyle = '#bcf09e';
        ctx.fill();
      } else if (poly.kind === 'riverbed') {
        ctx.fillStyle = view.showRiverWater ? '#e1dac7' : '#d2cec0';
        ctx.fill();
      } else if (poly.kind === 'water') {
        ctx.fillStyle = '#7ad6f2';
        ctx.fill();
      } else if (poly.kind === 'mountain') {
        const lvl = Math.min(MOUNTAIN_LEVEL_COLORS.length - 1, poly.level ?? 0);
        if (lvl === 0) {
          ctx.save();
          ctx.shadowColor = 'rgba(30, 38, 40, 0.14)';
          ctx.shadowBlur = 14;
          ctx.shadowOffsetX = 12;
          ctx.shadowOffsetY = 14;
          ctx.fillStyle = MOUNTAIN_LEVEL_COLORS[lvl];
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = MOUNTAIN_LEVEL_COLORS[lvl];
          ctx.fill();
        }
      }
    }
  }

  private getEdgeFillColor(e: RoadEdge, state: RenderState, isUnderpass: boolean): string {
    const cm = state.view.colorMode ?? 'realistic';
    if (cm === 'by_layer') {
      const lay = getEdgeLayer(state.net, e);
      return lay?.color ?? '#64748b';
    }
    if (cm === 'by_class') return ROAD_CLASS_COLORS[e.roadClass] ?? '#64748b';
    if (cm === 'by_los') {
      const em = state.metrics.edgeMetrics[e.id];
      return em ? LOS_COLORS[em.los] : '#cbd5e1';
    }
    if (cm === 'by_elevation') {
      return e.elevation < 0 ? '#0284c7' : e.elevation === 0 ? '#64748b' : e.elevation === 1 ? '#f59e0b' : '#dc2626';
    }
    if (cm === 'by_speed') {
      const s = e.speedLimit;
      if (s >= 85) return '#dc2626';
      if (s >= 65) return '#f59e0b';
      if (s >= 50) return '#22c55e';
      return '#38bdf8';
    }
    return isUnderpass
      ? '#e7ecef'
      : e.roadClass === 'service'
      ? '#f5f6f8'
      : e.roadClass === 'ramp_off' || e.roadClass === 'ramp_on'
      ? '#fafbfc'
      : '#ffffff';
  }

  private drawRoadLayer(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const { net, camera: cam, width: vw, height: vh } = state;
    const z = cam.zoom;
    const pad = Math.max(160, 120 / Math.max(0.03, z));
    const minX = cam.x - vw / (2 * z) - pad;
    const maxX = cam.x + vw / (2 * z) + pad;
    const minY = cam.y - vh / (2 * z) - pad;
    const maxY = cam.y + vh / (2 * z) + pad;

    const allElevEdges: RoadEdge[] = [];
    for (const e of Object.values(net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(net, e)) continue;
      // Phase 5 LOD: hide imported OSM living_street/service alleys cleanly when zoomed out
      if (e.isAlley && z < 0.45) continue;
      const a = net.nodes[e.fromNodeId];
      const b = net.nodes[e.toNodeId];
      if (!a || !b) continue;
      const eMinX = Math.min(a.x, b.x, e.cx);
      const eMaxX = Math.max(a.x, b.x, e.cx);
      const eMinY = Math.min(a.y, b.y, e.cy);
      const eMaxY = Math.max(a.y, b.y, e.cy);
      if (eMaxX < minX || eMinX > maxX || eMaxY < minY || eMinY > maxY) continue;
      allElevEdges.push(e);
    }
    const edges = allElevEdges;
    if (edges.length === 0 && elev !== 0) return;

    const isElevated = elev > 0;
    const isUnderpass = elev < 0;
    const coloredMode = (state.view.colorMode ?? 'realistic') !== 'realistic';
    const visWidth = (e: RoadEdge): number => {
      const realW = getEdgeTotalWidth(e);
      if (z >= 0.32) return realW;
      const minPx =
        e.roadClass === 'expressway' || e.roadClass === 'bypass'
          ? 4.6
          : e.roadClass === 'arterial'
          ? 3.2
          : e.roadClass === 'collector' || e.roadClass === 'ramp' || e.roadClass === 'ramp_off' || e.roadClass === 'ramp_on'
          ? 2.1
          : 1.4;
      return Math.max(realW, minPx / Math.max(0.03, z));
    };

    // Ultra-fast batched rendering path for citywide real OSM networks (thousands of edges at far zoom!)
    if (edges.length > 350 && z < 0.28) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const curbExtra = 1.3 / Math.max(0.03, z);

      // Batch outer curb
      const curbGroups = new Map<string, { width: number; alpha: number; dashed: boolean; items: RoadEdge[] }>();
      for (const e of edges) {
        const active = isEdgeActive(net, e);
        const wBucket = Math.round(visWidth(e) * 0.5) * 2 + curbExtra;
        const alpha = (getEdgeLayer(net, e)?.opacity ?? 1) * (active ? 1 : 0.38);
        const dashed = !active || isUnderpass;
        const key = `${wBucket.toFixed(1)}|${alpha.toFixed(2)}|${dashed ? 1 : 0}`;
        let g = curbGroups.get(key);
        if (!g) { g = { width: wBucket, alpha, dashed, items: [] }; curbGroups.set(key, g); }
        g.items.push(e);
      }
      ctx.strokeStyle = isElevated ? '#1b1f22' : coloredMode ? 'rgba(15, 23, 42, 0.35)' : '#6f7880';
      for (const g of curbGroups.values()) {
        ctx.globalAlpha = g.alpha;
        ctx.lineWidth = g.width;
        ctx.setLineDash(g.dashed ? [6 / Math.max(0.05, z), 5 / Math.max(0.05, z)] : []);
        ctx.beginPath();
        for (const e of g.items) {
          const a = net.nodes[e.fromNodeId];
          const b = net.nodes[e.toNodeId];
          if (!a || !b) continue;
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(e.cx, e.cy, b.x, b.y);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Batch inner color-coded asphalt fills
      const fillGroups = new Map<string, { color: string; width: number; alpha: number; items: RoadEdge[] }>();
      for (const e of edges) {
        const active = isEdgeActive(net, e);
        const color = active ? this.getEdgeFillColor(e, state, isUnderpass) : '#e2e8f0';
        const wBucket = Math.round(visWidth(e) * 0.5) * 2;
        const alpha = (getEdgeLayer(net, e)?.opacity ?? 1) * (active ? (coloredMode ? 0.96 : 1) : 0.35);
        const key = `${color}|${wBucket.toFixed(1)}|${alpha.toFixed(2)}`;
        let g = fillGroups.get(key);
        if (!g) { g = { color, width: wBucket, alpha, items: [] }; fillGroups.set(key, g); }
        g.items.push(e);
      }
      for (const g of fillGroups.values()) {
        ctx.globalAlpha = g.alpha;
        ctx.strokeStyle = g.color;
        ctx.lineWidth = g.width;
        ctx.beginPath();
        for (const e of g.items) {
          const a = net.nodes[e.fromNodeId];
          const b = net.nodes[e.toNodeId];
          if (!a || !b) continue;
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(e.cx, e.cy, b.x, b.y);
        }
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // 1) Bridge soft drop shadow
    if (isElevated) {
      ctx.save();
      ctx.translate(elev === 1 ? 5 : 9, elev === 1 ? 6 : 12);
      ctx.strokeStyle = elev === 1 ? 'rgba(32, 38, 42, 0.22)' : 'rgba(32, 38, 42, 0.28)';
      ctx.lineCap = 'butt';
      for (const e of edges) {
        if (!isEdgeActive(net, e)) continue;
        const curve = getEdgeCurve(e, net.nodes);
        if (!curve) continue;
        ctx.lineWidth = visWidth(e) + (z < 0.32 ? 2.0 / z : 2.4);
        ctx.beginPath();
        ctx.moveTo(curve.p0.x, curve.p0.y);
        ctx.quadraticCurveTo(curve.p1.x, curve.p1.y, curve.p2.x, curve.p2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Sort edges minor/narrow -> major/wide so major boulevards draw cleanly ON TOP of joining ramps/collectors!
    const classRank = (rc: RoadEdge['roadClass']) =>
      rc === 'expressway' || rc === 'bypass'
        ? 5
        : rc === 'arterial'
        ? 4
        : rc === 'service'
        ? 3
        : rc === 'collector'
        ? 2
        : rc === 'local'
        ? 1
        : 0;
    const sortedEdges = [...edges].sort((a, b) => classRank(a.roadClass) - classRank(b.roadClass) || visWidth(a) - visWidth(b));
    const curbExtra = z < 0.32 ? 1.8 / Math.max(0.03, z) : isElevated ? 2.6 : 1.8;

    // Precompute exact per-end render trim (pb) so edges stop cleanly at smooth junction fillets
    // instead of throwing giant round caps past roundabouts, T-junctions & Y-splits!
    const nodeIncCache = new Map<string, RoadEdge[]>();
    const nodeAllDegCache = new Map<string, number>();
    const getSameElevInc = (nid: string): RoadEdge[] => {
      let arr = nodeIncCache.get(nid);
      if (!arr) {
        arr = getIncidentEdges(net, nid, elev).filter((ie) => isEdgeVisible(net, ie));
        nodeIncCache.set(nid, arr);
      }
      return arr;
    };
    const getAllElevDeg = (nid: string): number => {
      let d = nodeAllDegCache.get(nid);
      if (d === undefined) {
        d = getIncidentEdges(net, nid).filter((ie) => isEdgeVisible(net, ie)).length;
        nodeAllDegCache.set(nid, d);
      }
      return d;
    };
    const getRenderTrimForEnd = (nid: string, edge: RoadEdge, cLen: number): number => {
      if (isElevated || isUnderpass) return 0;
      const inc = getSameElevInc(nid);
      if (inc.length < 2) return 0;
      if (this.isRampJoinNode(inc)) {
        // With G¹-tangent multi-segment ramps, keep trim=0 so the ramp flows seamlessly under the through road
        // (major boulevard renders on top via classRank — zero 0.8m flat notch or detached wedge!).
        return 0;
      }
      const node = net.nodes[nid];
      if (!node || node.kind === 'roundabout' || node.control === 'roundabout') {
        const R = node?.roundaboutRadius ?? 26;
        const rw = (node?.roundaboutLanes ?? 2) * 3.5 + 1.8;
        return Math.min(cLen * 0.35, Math.max(0, R + rw * 0.6));
      }
      if (inc.length === 2) {
        // Degree-2 node:
        // - If user placed an explicit CornerFilletOverride, pull back BOTH arms so traceJunctionPolygon
        //   renders the exact requested arc/bezier/chamfer curve (instead of a fixed round disk)!
        const explicitFillets = node?.cornerFillets?.filter(
          (f) => f.mode !== 'auto' && (f.fromEdgeId === edge.id || f.toEdgeId === edge.id)
        );
        if (explicitFillets && explicitFillets.length > 0) {
          const maxR = Math.max(...explicitFillets.map((m) => m.radiusM + (m.flareM ?? 0) * 0.5));
          return Math.min(cLen * 0.45, Math.max(1.2, maxR * 0.78));
        }
        // - Same-width bend: return 0 & use exact lineJoin='round' disk of radius hw (ZERO pinch spike, ZERO bulge!)
        // - Width transition: pull back smoothly so a G1-tangent cubic S-taper joins wide & narrow arms!
        const other = inc[0].id === edge.id ? inc[1] : inc[0];
        const hw = visWidth(edge) * 0.5;
        const ohw = visWidth(other) * 0.5;
        const widthDiff = Math.abs(hw - ohw);
        if (widthDiff < 0.8) return 0;
        return Math.min(cLen * 0.3, Math.max(2.2, Math.min(hw, ohw) * 0.9 + widthDiff * 2.2));
      }
      // Degree >= 3 junction: compute crossing half-width from visWidth (handles zoomed-out inflation too!)
      const cCur = getEdgeCurve(edge, net.nodes);
      if (!cCur) return 0;
      const outA =
        edge.fromNodeId === nid
          ? quadTangent(cCur.p0, cCur.p1, cCur.p2, 0.05)
          : (() => {
              const t = quadTangent(cCur.p0, cCur.p1, cCur.p2, 0.95);
              return { x: -t.x, y: -t.y };
            })();
      let maxCrossHW = 0;
      for (const o of inc) {
        if (o.id === edge.id) continue;
        if (inc.length === 3) {
          const co = getEdgeCurve(o, net.nodes);
          if (co) {
            const outO =
              o.fromNodeId === nid
                ? quadTangent(co.p0, co.p1, co.p2, 0.05)
                : (() => {
                    const t = quadTangent(co.p0, co.p1, co.p2, 0.95);
                    return { x: -t.x, y: -t.y };
                  })();
            const dot = outA.x * outO.x + outA.y * outO.y;
            if (dot < -0.86) continue; // skip straight-through continuation of same road
          }
        }
        maxCrossHW = Math.max(maxCrossHW, visWidth(o) * 0.5);
      }
      const rawPb = maxCrossHW > 0 ? maxCrossHW + Math.max(1.2, Math.min(4.2, maxCrossHW * 0.35)) : 2.0;
      let pb = Math.min(cLen * 0.34, Math.max(1.5, rawPb));

      // Smooth Y-split anti-pinch math (fixes شهید فرح بخش n727 & قدمگاه شرقی n723/n447!):
      // When 1 wider trunk splits into 2 narrower arms separated by an acute angle (< 52°),
      // pull the 2 narrow arms back to where their outer edges naturally match the trunk width
      // so there is ZERO hourglass bottleneck step!
      if (inc.length === 3) {
        const sortedByW = [...inc].sort((a, b) => visWidth(b) - visWidth(a));
        const trunk = sortedByW[0];
        const b1 = sortedByW[1];
        const b2 = sortedByW[2];
        const wT = visWidth(trunk);
        const wB = (visWidth(b1) + visWidth(b2)) * 0.5;
        if (wT >= wB + 1.4) {
          const dirOf = (ed: RoadEdge): Point2D | null => {
            const cc = getEdgeCurve(ed, net.nodes);
            if (!cc) return null;
            return ed.fromNodeId === nid
              ? quadTangent(cc.p0, cc.p1, cc.p2, 0.05)
              : (() => {
                  const t = quadTangent(cc.p0, cc.p1, cc.p2, 0.95);
                  return { x: -t.x, y: -t.y };
                })();
          };
          const dT = dirOf(trunk);
          const d1 = dirOf(b1);
          const d2 = dirOf(b2);
          if (dT && d1 && d2) {
            const dot12 = Math.max(-1, Math.min(1, d1.x * d2.x + d1.y * d2.y));
            const splitAng = Math.acos(dot12);
            const opp1 = dT.x * d1.x + dT.y * d1.y;
            const opp2 = dT.x * d2.x + dT.y * d2.y;
            if (splitAng > 0.08 && splitAng < 0.95 && opp1 < -0.5 && opp2 < -0.5) {
              const sMatch = (wT - wB) / Math.max(0.22, 2 * Math.sin(splitAng * 0.5));
              if (edge.id === trunk.id) {
                pb = Math.min(cLen * 0.34, Math.max(pb, Math.min(6.5, wT * 0.45)));
              } else {
                // Match outer-curb width smoothly so curb flows straight from trunk into both arms!
                pb = Math.min(cLen * 0.48, Math.max(pb, Math.min(16, sMatch)));
              }
            }
          }
        }
      }

      // Honor user CornerFilletOverride radius/flare inside edgeTrimCache so straight asphalt & lane
      // markings retreat together with the smooth G1 arc/bezier/chamfer corner!
      if (node?.cornerFillets && node.cornerFillets.length > 0) {
        const matched = node.cornerFillets.filter((f) => f.fromEdgeId === edge.id || f.toEdgeId === edge.id);
        if (matched.length > 0) {
          const maxR = Math.max(...matched.map((m) => m.radiusM + (m.flareM ?? 0) * 0.5));
          pb = Math.min(cLen * 0.42, Math.max(pb, maxR * 0.72));
        }
      }
      return pb;
    };

    const splitQuad = (
      p0: Point2D,
      p1: Point2D,
      p2: Point2D,
      t0: number,
      t1: number
    ): { p0: Point2D; p1: Point2D; p2: Point2D } => {
      const lx = (a: Point2D, b: Point2D, t: number): Point2D => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      const q1 = lx(p0, p1, t1);
      const q12 = lx(p1, p2, t1);
      const q2 = lx(q1, q12, t1);
      const u = t1 > 1e-6 ? t0 / t1 : 0;
      const r0 = lx(p0, q1, u);
      const r12 = lx(q1, q2, u);
      const s0 = lx(r0, r12, u);
      return { p0: s0, p1: r12, p2: q2 };
    };

    const edgeTrimCache = new Map<
      string,
      {
        pb0: number;
        pb1: number;
        subCurb: { p0: Point2D; p1: Point2D; p2: Point2D };
        subFill: { p0: Point2D; p1: Point2D; p2: Point2D };
      }
    >();
    for (const e of sortedEdges) {
      const curve = getEdgeCurve(e, net.nodes);
      if (!curve) continue;
      let pb0 = getRenderTrimForEnd(e.fromNodeId, e, curve.length);
      let pb1 = getRenderTrimForEnd(e.toNodeId, e, curve.length);
      if (pb0 + pb1 > curve.length * 0.78) {
        const sc = (curve.length * 0.78) / Math.max(0.01, pb0 + pb1);
        pb0 *= sc;
        pb1 *= sc;
      }
      // Subtle inward overlaps seal ALL sub-pixel anti-aliasing cracks across road mouths (zero fragmented look!)
      const cPb0 = Math.max(0, pb0 - Math.min(0.6, pb0 * 0.2));
      const cPb1 = Math.max(0, pb1 - Math.min(0.6, pb1 * 0.2));
      const fPb0 = Math.max(0, pb0 - Math.min(1.15, pb0 * 0.35));
      const fPb1 = Math.max(0, pb1 - Math.min(1.15, pb1 * 0.35));
      const ct0 = cPb0 > 0.05 ? sToT(curve, cPb0) : 0;
      const ct1 = cPb1 > 0.05 ? sToT(curve, curve.length - cPb1) : 1;
      const ft0 = fPb0 > 0.05 ? sToT(curve, fPb0) : 0;
      const ft1 = fPb1 > 0.05 ? sToT(curve, curve.length - fPb1) : 1;
      const subCurb = ct0 > 0 || ct1 < 1 ? splitQuad(curve.p0, curve.p1, curve.p2, ct0, ct1) : { p0: curve.p0, p1: curve.p1, p2: curve.p2 };
      const subFill = ft0 > 0 || ft1 < 1 ? splitQuad(curve.p0, curve.p1, curve.p2, ft0, ft1) : { p0: curve.p0, p1: curve.p1, p2: curve.p2 };
      edgeTrimCache.set(e.id, { pb0, pb1, subCurb, subFill });
    }

    // 2) Outer curb / bridge black railing casing (butt-capped at junctions — ZERO bulbous circles!)
    for (const e of sortedEdges) {
      const tr = edgeTrimCache.get(e.id);
      if (!tr) continue;
      const lay = getEdgeLayer(net, e);
      const active = isEdgeActive(net, e);
      const totalW = visWidth(e);
      const isDeadEnd = getAllElevDeg(e.fromNodeId) <= 1 && getAllElevDeg(e.toNodeId) <= 1;
      ctx.save();
      ctx.globalAlpha = (lay?.opacity ?? 1) * (active ? 1 : 0.45);
      ctx.strokeStyle = !active
        ? '#94a3b8'
        : isElevated
        ? '#1b1f22'
        : isUnderpass
        ? '#525b61'
        : coloredMode
        ? '#52606d'
        : e.roadClass === 'service'
        ? '#8b959e'
        : e.roadClass === 'bypass'
        ? '#646f78'
        : '#6f7880';
      ctx.lineWidth = totalW + curbExtra;
      ctx.lineCap = isDeadEnd && !isElevated ? 'round' : 'butt';
      ctx.setLineDash(!active || isUnderpass ? [Math.max(8, 6 / Math.max(0.05, z)), Math.max(6, 5 / Math.max(0.05, z))] : []);
      ctx.beginPath();
      ctx.moveTo(tr.subCurb.p0.x, tr.subCurb.p0.y);
      ctx.quadraticCurveTo(tr.subCurb.p1.x, tr.subCurb.p1.y, tr.subCurb.p2.x, tr.subCurb.p2.y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';

    // Junction outer curb fillets, degree-2 round joins & roundabout outer curbs (ZERO giant circles, ZERO spikes!)
    const junctionNodes: Array<{ node: RoadNode; inc: RoadEdge[]; isRb: boolean; dominant: RoadEdge }> = [];
    const deg2Joints: Array<{ node: RoadNode; hw: number; dominant: RoadEdge }> = [];
    if (elev === 0) {
      for (const n of Object.values(net.nodes)) {
        if (n.x < minX || n.x > maxX || n.y < minY || n.y > maxY) continue;
        const inc = getSameElevInc(n.id);
        if (inc.length < 2) continue;
        const isRb = n.kind === 'roundabout' || n.control === 'roundabout';
        if (isRb) {
          const R = Math.max(n.roundaboutRadius ?? 26, z < 0.25 ? 6 / Math.max(0.03, z) : 0);
          const rw = (n.roundaboutLanes ?? 2) * 3.5 + 1.8;
          ctx.beginPath();
          ctx.arc(n.x, n.y, R + rw * 0.5, 0, Math.PI * 2);
          ctx.strokeStyle = coloredMode ? '#52606d' : '#6f7880';
          ctx.lineWidth = Math.max(rw + 2.2, z < 0.25 ? 3 / Math.max(0.03, z) : 0);
          ctx.stroke();
          junctionNodes.push({ node: n, inc, isRb: true, dominant: inc[0] });
        } else if (this.isRampJoinNode(inc)) {
          // Seal tiny bend seam between the 2 non-ramp through edges (e.g. شمس تبریزی × orange ramp at n251!)
          const nonRamps = inc.filter((ie) => !(ie.roadClass === 'ramp' || ie.roadClass === 'ramp_off' || ie.roadClass === 'ramp_on'));
          if (nonRamps.length === 2) {
            const dominant = [...nonRamps].sort((a, b) => classRank(b.roadClass) - classRank(a.roadClass) || visWidth(b) - visWidth(a))[0];
            const hw = Math.min(visWidth(nonRamps[0]), visWidth(nonRamps[1])) * 0.5;
            ctx.beginPath();
            ctx.arc(n.x, n.y, hw + curbExtra * 0.5, 0, Math.PI * 2);
            ctx.fillStyle = coloredMode ? '#52606d' : '#6f7880';
            ctx.fill();
            deg2Joints.push({ node: n, hw, dominant });
          }
        } else if (!this.isRampJoinNode(inc)) {
          const dominant = [...inc].sort((a, b) => classRank(b.roadClass) - classRank(a.roadClass) || visWidth(b) - visWidth(a))[0];
          if (inc.length === 2) {
            const tr0 = edgeTrimCache.get(inc[0].id);
            const pb0 = inc[0].fromNodeId === n.id ? (tr0?.pb0 ?? 0) : (tr0?.pb1 ?? 0);
            if (pb0 <= 0.05) {
              // Exact lineJoin='round' joint disk of radius minHW (mathematically zero bulge, zero pinch spike!)
              const hw = Math.min(visWidth(inc[0]), visWidth(inc[1])) * 0.5;
              ctx.beginPath();
              ctx.arc(n.x, n.y, hw + curbExtra * 0.5, 0, Math.PI * 2);
              ctx.fillStyle = coloredMode ? '#52606d' : '#6f7880';
              ctx.fill();
              deg2Joints.push({ node: n, hw, dominant });
              continue;
            }
          }
          this.traceJunctionPolygon(ctx, n, inc, net, visWidth, curbExtra * 0.5, edgeTrimCache);
          ctx.fillStyle = coloredMode ? '#52606d' : '#6f7880';
          ctx.fill();
          junctionNodes.push({ node: n, inc, isRb: false, dominant });
        }
      }
    }

    // 3) Road asphalt / color-coded surface fill (overlaps inward past pb — ZERO hairline seam cracks!)
    for (const e of sortedEdges) {
      const tr = edgeTrimCache.get(e.id);
      if (!tr) continue;
      const lay = getEdgeLayer(net, e);
      const active = isEdgeActive(net, e);
      const isDeadEnd = getAllElevDeg(e.fromNodeId) <= 1 && getAllElevDeg(e.toNodeId) <= 1;
      ctx.save();
      ctx.globalAlpha = (lay?.opacity ?? 1) * (active ? 1.0 : 0.36);
      ctx.strokeStyle = active ? this.getEdgeFillColor(e, state, isUnderpass) : '#e2e8f0';
      ctx.lineWidth = visWidth(e);
      ctx.lineCap = isDeadEnd && !isElevated ? 'round' : 'butt';
      ctx.beginPath();
      ctx.moveTo(tr.subFill.p0.x, tr.subFill.p0.y);
      ctx.quadraticCurveTo(tr.subFill.p1.x, tr.subFill.p1.y, tr.subFill.p2.x, tr.subFill.p2.y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineCap = 'butt';

    // 3b) Smooth degree-2 round fills + G1-cubic curved-fillet junction asphalt fills
    if (elev === 0) {
      for (const j of deg2Joints) {
        ctx.beginPath();
        ctx.arc(j.node.x, j.node.y, j.hw, 0, Math.PI * 2);
        ctx.fillStyle = coloredMode ? this.getEdgeFillColor(j.dominant, state, isUnderpass) : '#ffffff';
        ctx.fill();
      }
      for (const jn of junctionNodes) {
        if (jn.isRb) continue;
        this.traceJunctionPolygon(ctx, jn.node, jn.inc, net, visWidth, 0, edgeTrimCache);
        ctx.fillStyle = coloredMode ? this.getEdgeFillColor(jn.dominant, state, isUnderpass) : '#ffffff';
        ctx.fill();
      }
    }

    // 4) Edge markings STRICTLY CLIPPED outside junctions & roundabouts!
    const markingMinZoom = net.autoLodEnabled ? 0.42 : 0.2;
    if (z > markingMinZoom) {
      for (const e of sortedEdges) {
        if (!isEdgeActive(net, e)) continue;
        if (net.autoLodEnabled && z < 0.65 && (e.roadClass === 'local' || e.roadClass === 'service')) continue;
        this.drawEdgeMarkingsClipped(ctx, e, net, isElevated, z);
      }
    }

    // 5) Clean roundabout islands & stop bars
    if (elev === 0) {
      for (const jn of junctionNodes) {
        if (!jn.isRb) continue;
        const { node: n, inc } = jn;
        const R = Math.max(n.roundaboutRadius ?? 26, z < 0.25 ? 6 / Math.max(0.03, z) : 0);
        const rw = Math.max((n.roundaboutLanes ?? 2) * 3.5 + 1.8, z < 0.25 ? 3 / Math.max(0.03, z) : 0);
        const lanes = n.roundaboutLanes ?? 2;

        ctx.beginPath();
        ctx.arc(n.x, n.y, R + rw * 0.5, 0, Math.PI * 2);
        ctx.strokeStyle = coloredMode ? '#f8fafc' : '#ffffff';
        ctx.lineWidth = rw;
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle = '#c4ccd2';
        ctx.lineWidth = 0.8;
        ctx.setLineDash([5, 5]);
        for (let l = 1; l < lanes; l++) {
          const rr = R + (l / lanes) * rw;
          ctx.beginPath();
          ctx.arc(n.x, n.y, rr, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = '#9aa3aa';
        ctx.lineWidth = 1.0;
        ctx.setLineDash([3, 3]);
        for (const e of inc) {
          const c = getEdgeCurve(e, net.nodes);
          if (!c) continue;
          const out =
            e.fromNodeId === n.id
              ? quadTangent(c.p0, c.p1, c.p2, 0.05)
              : { x: -quadTangent(c.p0, c.p1, c.p2, 0.95).x, y: -quadTangent(c.p0, c.p1, c.p2, 0.95).y };
          const ang = Math.atan2(out.y, out.x);
          const spread = Math.min(0.42, getEdgeTotalWidth(e) / (2 * (R + rw)));
          ctx.beginPath();
          ctx.arc(n.x, n.y, R + rw, ang - spread, ang + spread);
          ctx.stroke();
        }
        ctx.restore();

        ctx.beginPath();
        ctx.arc(n.x, n.y, R, 0, Math.PI * 2);
        ctx.fillStyle = '#efeee8';
        ctx.fill();
        ctx.strokeStyle = '#8b959c';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(4, R - 3.5), 0, Math.PI * 2);
        ctx.fillStyle = '#bce89f';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(2.5, R * 0.2), 0, Math.PI * 2);
        ctx.fillStyle = '#84d9f2';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      if (state.camera.zoom > 0.35) {
        for (const e of edges) {
          if (!isEdgeActive(net, e)) continue;
          this.drawApproachStopBars(ctx, e, net, state.camera.zoom);
        }
      }
    }
  }

  /** Detects nodes where a single slip/off/on ramp peels off a continuous through road (no giant circle/slab!) */
  private isRampJoinNode(inc: RoadEdge[]): boolean {
    if (inc.length !== 3) return false;
    const ramps = inc.filter((e) => e.roadClass === 'ramp' || e.roadClass === 'ramp_off' || e.roadClass === 'ramp_on');
    return ramps.length === 1;
  }

  /**
   * Builds a true architectural curved-corner intersection polygon from the exact trimmed curb vertices
   * of each incident road arm, using ray-intersected tangent-continuous quadratic fillets (ZERO bulbs!).
   */
  private traceJunctionPolygon(
    ctx: CanvasRenderingContext2D,
    node: RoadNode,
    inc: RoadEdge[],
    net: ShirazNetwork,
    visWidth: (e: RoadEdge) => number,
    expand: number,
    trimCache?: Map<
      string,
      {
        pb0: number;
        pb1: number;
        subCurb: { p0: Point2D; p1: Point2D; p2: Point2D };
        subFill: { p0: Point2D; p1: Point2D; p2: Point2D };
      }
    >
  ): void {
    type Arm = {
      edgeId: string;
      angle: number;
      outDir: Point2D;
      leftPt: Point2D;
      rightPt: Point2D;
      hw: number;
    };
    const arms: Arm[] = [];
    for (const e of inc) {
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const isFrom = e.fromNodeId === node.id;
      const tr = trimCache?.get(e.id);
      let pb = tr
        ? isFrom
          ? tr.pb0
          : tr.pb1
        : Math.max(1.8, Math.min(getNodePullback(node, inc, e), c.length * 0.28));
      // Honor user corner-fillet override radius/flare along this arm if specified!
      if (node.cornerFillets && node.cornerFillets.length > 0) {
        const matched = node.cornerFillets.filter((f) => f.mode !== 'auto' && (f.fromEdgeId === e.id || f.toEdgeId === e.id));
        if (matched.length > 0) {
          const maxR = Math.max(...matched.map((m) => m.radiusM + (m.flareM ?? 0) * 0.5));
          pb = Math.min(c.length * 0.45, Math.max(pb, maxR * 0.78));
        }
      }
      const s = isFrom ? pb : c.length - pb;
      const t = sToT(c, Math.max(0, Math.min(c.length, s)));
      const p = quadPoint(c.p0, c.p1, c.p2, t);
      const fwdTan = quadTangent(c.p0, c.p1, c.p2, t);
      const outX = isFrom ? fwdTan.x : -fwdTan.x;
      const outY = isFrom ? fwdTan.y : -fwdTan.y;
      const rightX = -outY;
      const rightY = outX;
      const hw = visWidth(e) * 0.5 + expand;
      arms.push({
        edgeId: e.id,
        angle: Math.atan2(outY, outX),
        outDir: { x: outX, y: outY },
        leftPt: { x: p.x - rightX * hw, y: p.y - rightY * hw },
        rightPt: { x: p.x + rightX * hw, y: p.y + rightY * hw },
        hw,
      });
    }
    if (arms.length < 2) return;
    arms.sort((a, b) => a.angle - b.angle);

    // Intersect two tangent lines: A + t*(-outA) and B + u*(-outB)
    const rayIntersect = (A: Point2D, dA: Point2D, B: Point2D, dB: Point2D): Point2D | null => {
      const det = dA.x * dB.y - dA.y * dB.x;
      if (Math.abs(det) < 0.08) return null;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const t = (dx * dB.y - dy * dB.x) / det;
      const u = (dx * dA.y - dy * dA.x) / det;
      if (t < -0.5 || u < -0.5) return null;
      return { x: A.x + dA.x * t, y: A.y + dA.y * t };
    };

    ctx.beginPath();
    ctx.moveTo(arms[0].leftPt.x, arms[0].leftPt.y);
    for (let i = 0; i < arms.length; i++) {
      const cur = arms[i];
      const next = arms[(i + 1) % arms.length];
      let gap = next.angle - cur.angle;
      if (gap <= 0) gap += Math.PI * 2;

      // Across the trimmed mouth of arm[i]
      ctx.lineTo(cur.rightPt.x, cur.rightPt.y);

      const chordLen = Math.hypot(next.leftPt.x - cur.rightPt.x, next.leftPt.y - cur.rightPt.y);
      const mx = (cur.rightPt.x + next.leftPt.x) * 0.5;
      const my = (cur.rightPt.y + next.leftPt.y) * 0.5;
      const maxHW = Math.max(cur.hw, next.hw);
      const override = getCornerFillet(node, cur.edgeId, next.edgeId);

      if (override && override.mode !== 'auto') {
        if (override.mode === 'chamfer') {
          ctx.lineTo(next.leftPt.x, next.leftPt.y);
        } else {
          const hit = rayIntersect(
            cur.rightPt,
            { x: -cur.outDir.x, y: -cur.outDir.y },
            next.leftPt,
            { x: -next.outDir.x, y: -next.outDir.y }
          );
          const k =
            override.mode === 'arc'
              ? Math.max(0.35, Math.min(0.85, 0.55 + override.radiusM / 90))
              : Math.max(0.28, Math.min(0.75, override.radiusM / 28));
          if (hit && Math.hypot(hit.x - node.x, hit.y - node.y) < maxHW * 4.5 + override.radiusM) {
            ctx.bezierCurveTo(
              cur.rightPt.x + (hit.x - cur.rightPt.x) * k,
              cur.rightPt.y + (hit.y - cur.rightPt.y) * k,
              next.leftPt.x + (hit.x - next.leftPt.x) * k,
              next.leftPt.y + (hit.y - next.leftPt.y) * k,
              next.leftPt.x,
              next.leftPt.y
            );
          } else {
            const hLen = Math.max(2, Math.min(chordLen * 0.52, override.radiusM * 0.85 + (override.flareM ?? 0) * 0.35));
            ctx.bezierCurveTo(
              cur.rightPt.x - cur.outDir.x * hLen,
              cur.rightPt.y - cur.outDir.y * hLen,
              next.leftPt.x - next.outDir.x * hLen,
              next.leftPt.y - next.outDir.y * hLen,
              next.leftPt.x,
              next.leftPt.y
            );
          }
        }
        continue;
      }

      if (Math.abs(gap - Math.PI) < 0.08 && Math.abs(cur.hw - next.hw) < 0.4) {
        // Perfectly straight continuous edge (e.g. back of T-junction on straight boulevard)
        ctx.lineTo(next.leftPt.x, next.leftPt.y);
      } else if (gap < 0.55) {
        // Very acute Y-fork / gore split: avoid bowtie self-intersection
        const hit = rayIntersect(
          cur.rightPt,
          { x: -cur.outDir.x, y: -cur.outDir.y },
          next.leftPt,
          { x: -next.outDir.x, y: -next.outDir.y }
        );
        if (hit && Math.hypot(hit.x - mx, hit.y - my) < maxHW * 1.4) {
          ctx.bezierCurveTo(
            cur.rightPt.x + (hit.x - cur.rightPt.x) * 0.62,
            cur.rightPt.y + (hit.y - cur.rightPt.y) * 0.62,
            next.leftPt.x + (hit.x - next.leftPt.x) * 0.62,
            next.leftPt.y + (hit.y - next.leftPt.y) * 0.62,
            next.leftPt.x,
            next.leftPt.y
          );
        } else {
          ctx.lineTo(next.leftPt.x, next.leftPt.y);
        }
      } else {
        // G1-tangent-continuous cubic Bézier fillet / S-taper (zero hexagonal kinks, smooth like Civil 3D!)
        const hit = rayIntersect(
          cur.rightPt,
          { x: -cur.outDir.x, y: -cur.outDir.y },
          next.leftPt,
          { x: -next.outDir.x, y: -next.outDir.y }
        );
        if (
          hit &&
          Math.hypot(hit.x - mx, hit.y - my) < (gap >= 2.75 ? maxHW * 0.85 : maxHW * 2.2) &&
          Math.hypot(hit.x - node.x, hit.y - node.y) < maxHW * 3.0
        ) {
          ctx.bezierCurveTo(
            cur.rightPt.x + (hit.x - cur.rightPt.x) * 0.62,
            cur.rightPt.y + (hit.y - cur.rightPt.y) * 0.62,
            next.leftPt.x + (hit.x - next.leftPt.x) * 0.62,
            next.leftPt.y + (hit.y - next.leftPt.y) * 0.62,
            next.leftPt.x,
            next.leftPt.y
          );
        } else {
          // Smooth tangent S-curve (ideal for 1+1 <-> 2×1+0 highway tapers & gentle curved back-sides!)
          const hLen = Math.min(chordLen * 0.42, maxHW * 1.45);
          ctx.bezierCurveTo(
            cur.rightPt.x - cur.outDir.x * hLen,
            cur.rightPt.y - cur.outDir.y * hLen,
            next.leftPt.x - next.outDir.x * hLen,
            next.leftPt.y - next.outDir.y * hLen,
            next.leftPt.x,
            next.leftPt.y
          );
        }
      }
    }
    ctx.closePath();
  }

  /** Draws yellow dividers, boulevard medians (with U-turn gaps!), lane dashes & BRT hatches strictly trimmed to [sStart, sEnd] */
  private drawEdgeMarkingsClipped(
    ctx: CanvasRenderingContext2D,
    edge: RoadEdge,
    net: ShirazNetwork,
    isElevated: boolean,
    zoom: number
  ): void {
    const curve = getEdgeCurve(edge, net.nodes);
    const trimmed = getEdgeTrimmedRange(edge, net);
    if (!curve || !trimmed) return;

    const { sStart, sEnd, length } = trimmed;
    if (sEnd - sStart < 6) return;

    const tStart = sToT(curve, sStart);
    const tEnd = sToT(curve, sEnd);
    const segLen = sEnd - sStart;
    const steps = Math.max(8, Math.round(segLen / 18));
    const totalW = getEdgeTotalWidth(edge);
    const halfW = totalW / 2;

    const uturnGaps: Array<[number, number]> = (edge.uturns ?? []).map((u) => {
      if (u.blocked) return [-1, -1]; // Keep solid barrier visual across blocked median cut!
      const openLen = u.openingLength ?? (u.kind === 'loop' ? 20 : 16);
      const gapHalf = (openLen * 0.5) / Math.max(1, length);
      return [u.t - gapHalf, u.t + gapHalf];
    });
    const inGap = (t: number) => uturnGaps.some(([a, b]) => t >= a && t <= b);

    const strokeSubCurve = (
      offset: number,
      color: string,
      width: number,
      dash: number[] = [],
      respectUTurnGaps = false
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineCap = dash.length > 0 ? 'butt' : 'round';
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i <= steps; i++) {
        const t = tStart + (i / steps) * (tEnd - tStart);
        if (respectUTurnGaps && inGap(t)) {
          drawing = false;
          continue;
        }
        const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
        const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
        const n = rightNormal(tan.x, tan.y);
        const px = p.x + n.x * offset;
        const py = p.y + n.y * offset;
        if (!drawing) {
          ctx.moveTo(px, py);
          drawing = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    // Subtle red-tinted BRT / Bus-only lane shading on rightmost curb lane
    if (edge.busOnlyLane && edge.lanesForward >= 2) {
      strokeSubCurve(getLaneOffset(edge, 'fwd', 0), 'rgba(217, 72, 59, 0.16)', Math.max(1.5, edge.laneWidth - 0.5));
    }
    if (edge.busOnlyLane && edge.lanesBackward >= 2) {
      strokeSubCurve(getLaneOffset(edge, 'bwd', 0), 'rgba(217, 72, 59, 0.16)', Math.max(1.5, edge.laneWidth - 0.5));
    }

    // Center divider / Boulevard Median (with exact per-segment overrides, cuts, nose caps & U-turn arrows!)
    if (edge.lanesForward > 0 && edge.lanesBackward > 0) {
      const baseStyle = getEdgeMedianStyle(edge);
      const baseMedW = getEdgeMedianGap(edge);
      const div = getEdgeDividerOffset(edge);
      const runs = getMedianRunsForEdge(edge, sStart, sEnd, length);

      const strokeRun = (
        rA: number,
        rB: number,
        offset: number,
        color: string,
        width: number,
        dash: number[] = [],
        cap: CanvasLineCap = 'butt'
      ) => {
        const rLen = rB - rA;
        if (rLen < 0.2) return;
        const rSteps = Math.max(2, Math.round(rLen / 10));
        const t0 = sToT(curve, rA);
        const t1 = sToT(curve, rB);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.lineCap = cap;
        ctx.beginPath();
        for (let i = 0; i <= rSteps; i++) {
          const t = t0 + (i / rSteps) * (t1 - t0);
          const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
          const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
          const n = rightNormal(tan.x, tan.y);
          const px = p.x + n.x * offset;
          const py = p.y + n.y * offset;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      };

      const drawMedianNoseCap = (sPos: number, medW: number, rimColor: string, fillColor: string) => {
        const t = sToT(curve, sPos);
        const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
        const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
        const n = rightNormal(tan.x, tan.y);
        const cx = p.x + n.x * div;
        const cy = p.y + n.y * div;
        const rad = Math.max(0.65, medW * 0.5);
        ctx.save();
        ctx.fillStyle = rimColor;
        ctx.beginPath();
        ctx.arc(cx, cy, rad + 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fillColor;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0.45, rad - 0.3), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      const isPhysical = (st: string) => st === 'concrete' || st === 'curbed_wide' || st === 'boulevard_green';

      for (let ri = 0; ri < runs.length; ri++) {
        const run = runs[ri];
        const rLen = run.sB - run.sA;
        if (rLen < 0.25) continue;
        const st = run.style;
        const medW = run.width;

        if (st === 'none') {
          if (run.isUTurnGap) continue;
          // Clean cutout pavement patch when cutting through a physical median
          if (isPhysical(baseStyle) && baseMedW >= 1.2) {
            strokeRun(run.sA, run.sB, div, '#f8fafc', Math.max(1.2, baseMedW + 0.2), [], 'butt');
          }
          // Subtle yellow dashed centerline inside removed median section
          strokeRun(run.sA, run.sB, div, run.allowUTurn ? '#cbd5e1' : '#e8cd3f', run.allowUTurn ? 0.38 : 0.45, [4, 4], 'butt');
        } else if (st === 'double_yellow') {
          strokeRun(run.sA, run.sB, div - 0.25, '#f0d74a', 0.35, [], 'butt');
          strokeRun(run.sA, run.sB, div + 0.25, '#f0d74a', 0.35, [], 'butt');
        } else if (st === 'concrete') {
          strokeRun(run.sA, run.sB, div, '#b9c0c6', Math.max(1.2, medW - 0.2), [], 'butt');
          strokeRun(run.sA, run.sB, div, '#8c959c', Math.max(0.6, medW * 0.4), [], 'butt');
          strokeRun(run.sA, run.sB, div - medW * 0.52, '#f0d74a', 0.32, [], 'butt');
          strokeRun(run.sA, run.sB, div + medW * 0.52, '#f0d74a', 0.32, [], 'butt');
          const prevPhys = ri > 0 && isPhysical(runs[ri - 1].style);
          const nextPhys = ri < runs.length - 1 && isPhysical(runs[ri + 1].style);
          if (ri > 0 && !prevPhys) drawMedianNoseCap(run.sA, Math.max(1.2, medW - 0.2), '#b9c0c6', '#8c959c');
          if (ri < runs.length - 1 && !nextPhys) drawMedianNoseCap(run.sB, Math.max(1.2, medW - 0.2), '#b9c0c6', '#8c959c');
        } else if (st === 'curbed_wide') {
          strokeRun(run.sA, run.sB, div, '#9aa3aa', medW + 0.3, [], 'butt');
          strokeRun(run.sA, run.sB, div, '#e4e5df', Math.max(1.2, medW - 0.6), [], 'butt');
          strokeRun(run.sA, run.sB, div - medW * 0.54, '#f0d74a', 0.3, [], 'butt');
          strokeRun(run.sA, run.sB, div + medW * 0.54, '#f0d74a', 0.3, [], 'butt');
          const prevPhys = ri > 0 && isPhysical(runs[ri - 1].style);
          const nextPhys = ri < runs.length - 1 && isPhysical(runs[ri + 1].style);
          if (ri > 0 && !prevPhys) drawMedianNoseCap(run.sA, medW + 0.3, '#9aa3aa', '#e4e5df');
          if (ri < runs.length - 1 && !nextPhys) drawMedianNoseCap(run.sB, medW + 0.3, '#9aa3aa', '#e4e5df');
        } else if (st === 'boulevard_green') {
          strokeRun(run.sA, run.sB, div, '#87938f', medW + 0.3, [], 'butt');
          strokeRun(run.sA, run.sB, div, '#9ce07c', Math.max(1.4, medW - 0.6), [], 'butt');
          const prevPhys = ri > 0 && isPhysical(runs[ri - 1].style);
          const nextPhys = ri < runs.length - 1 && isPhysical(runs[ri + 1].style);
          if (ri > 0 && !prevPhys) drawMedianNoseCap(run.sA, medW + 0.3, '#87938f', '#9ce07c');
          if (ri < runs.length - 1 && !nextPhys) drawMedianNoseCap(run.sB, medW + 0.3, '#87938f', '#9ce07c');
          if (zoom > 0.32 && medW >= 2.8 && rLen >= 18) {
            const treeCount = Math.floor(rLen / 34);
            const t0 = sToT(curve, run.sA);
            const t1 = sToT(curve, run.sB);
            for (let k = 1; k < treeCount; k++) {
              const tt = t0 + (k / treeCount) * (t1 - t0);
              const p = quadPoint(curve.p0, curve.p1, curve.p2, tt);
              const tan = quadTangent(curve.p0, curve.p1, curve.p2, tt);
              const n = rightNormal(tan.x, tan.y);
              const tx = p.x + n.x * div;
              const ty = p.y + n.y * div;
              ctx.beginPath();
              ctx.arc(tx, ty, Math.min(2.4, medW * 0.36), 0, Math.PI * 2);
              ctx.fillStyle = '#4f9e31';
              ctx.fill();
              ctx.beginPath();
              ctx.arc(tx - 0.4, ty - 0.4, Math.min(1.3, medW * 0.19), 0, Math.PI * 2);
              ctx.fillStyle = '#7cd154';
              ctx.fill();
            }
          }
        }

        // Crisp U-turn bay markings & directional pavement arrow on cut median segments!
        if (run.allowUTurn && !run.isUTurnGap && rLen >= 6) {
          const midS = (run.sA + run.sB) * 0.5;
          const tMid = sToT(curve, midS);
          const p = quadPoint(curve.p0, curve.p1, curve.p2, tMid);
          const tan = quadTangent(curve.p0, curve.p1, curve.p2, tMid);
          const n = rightNormal(tan.x, tan.y);
          const heading = Math.atan2(tan.y, tan.x);
          const px = p.x + n.x * div;
          const py = p.y + n.y * div;
          const bayW = Math.max(2.2, Math.min(4.2, Math.max(baseMedW, 2.2) + 0.8));

          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(heading);
          // Subtle blue-slate dashed cutout border marking the active U-turn zone
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
          ctx.lineWidth = Math.max(0.28, 0.85 / Math.max(0.45, zoom));
          ctx.setLineDash([1.6, 1.4]);
          ctx.beginPath();
          ctx.moveTo(-rLen * 0.46, -bayW * 0.48);
          ctx.lineTo(rLen * 0.46, -bayW * 0.48);
          ctx.moveTo(-rLen * 0.46, bayW * 0.48);
          ctx.lineTo(rLen * 0.46, bayW * 0.48);
          ctx.stroke();
          ctx.setLineDash([]);

          // Crisp white/blue U-turn icon right on the pavement
          const rIcon = Math.min(1.85, Math.max(1.15, bayW * 0.34));
          const uDir = run.uturnDirection ?? 'both';
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = Math.max(0.32, 1.2 / Math.max(0.45, zoom));
          ctx.lineCap = 'round';
          ctx.beginPath();
          if (uDir === 'bwd_to_fwd') {
            ctx.arc(0, rIcon * 0.25, rIcon * 0.72, 0, Math.PI, false);
            ctx.moveTo(-rIcon * 0.72, rIcon * 0.25);
            ctx.lineTo(-rIcon * 0.72, -rIcon * 0.9);
            ctx.moveTo(rIcon * 0.72, rIcon * 0.25);
            ctx.lineTo(rIcon * 0.72, -rIcon * 0.9);
          } else {
            ctx.arc(0, -rIcon * 0.25, rIcon * 0.72, Math.PI, 0, false);
            ctx.moveTo(-rIcon * 0.72, -rIcon * 0.25);
            ctx.lineTo(-rIcon * 0.72, rIcon * 0.9);
            ctx.moveTo(rIcon * 0.72, -rIcon * 0.25);
            ctx.lineTo(rIcon * 0.72, rIcon * 0.9);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
      void strokeSubCurve;
      void inGap;
    }

    // Dashed lane dividers — strictly skipped on tiny segments (<14m) & centered symmetrically (ZERO 1px stub specks!)
    if (zoom > 0.25 && segLen >= 14) {
      const dashLen = 6;
      const gapLen = 6;
      const period = dashLen + gapLen;
      const count = Math.max(1, Math.floor((segLen - 4) / period));
      const actualDash = Math.min(dashLen, (segLen - 4 - (count - 1) * gapLen) / count);
      if (actualDash >= 2.2) {
        const startPad = (segLen - (count * actualDash + (count - 1) * gapLen)) * 0.5;
        const sA = sStart + startPad;
        const sB = sEnd - startPad;
        const tA = sToT(curve, sA);
        const tB = sToT(curve, sB);
        const drawCleanDashes = (off: number) => {
          ctx.save();
          ctx.strokeStyle = '#d1d5db';
          ctx.lineWidth = 0.42;
          ctx.lineCap = 'butt';
          ctx.setLineDash([actualDash, gapLen]);
          ctx.beginPath();
          const st = Math.max(6, Math.round((sB - sA) / 14));
          for (let i = 0; i <= st; i++) {
            const tt = tA + (i / st) * (tB - tA);
            const p = quadPoint(curve.p0, curve.p1, curve.p2, tt);
            const tan = quadTangent(curve.p0, curve.p1, curve.p2, tt);
            const n = rightNormal(tan.x, tan.y);
            const px = p.x + n.x * off;
            const py = p.y + n.y * off;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
        };
        for (let l = 1; l < edge.lanesForward; l++) {
          drawCleanDashes(halfW - l * edge.laneWidth);
        }
        for (let l = 1; l < edge.lanesBackward; l++) {
          drawCleanDashes(-halfW + l * edge.laneWidth);
        }
      }
    }

    // Delicate direction chevrons on one-way, service, off-ramp, on-ramp (screen-capped so zooming never bloats them!)
    if (edge.lanesBackward === 0 && zoom > 0.35 && segLen > 24) {
      const count = Math.max(1, Math.min(4, Math.floor(segLen / 95)));
      const arrowSize = Math.min(edge.laneWidth * 0.42, 4.8 / Math.max(0.45, zoom));
      for (let k = 1; k <= count; k++) {
        const s = sStart + (k / (count + 1)) * segLen;
        const pt = sampleLanePoint(edge, net.nodes, 'fwd', Math.floor(edge.lanesForward / 2), s);
        if (!pt) continue;
        this.drawArrowMark(
          ctx,
          pt.x,
          pt.y,
          pt.heading,
          edge.roadClass === 'ramp_off' ? '#d97706' : edge.roadClass === 'ramp_on' ? '#0284c7' : '#8d99a2',
          arrowSize
        );
      }
    }

    // Elevated bridge abutment/pier joint black dots (subtle screen-capped size!)
    if (isElevated && zoom > 0.35) {
      const dotsT = length > 260 ? [0.02, 0.33, 0.66, 0.98] : [0.02, 0.5, 0.98];
      const dotR = Math.min(1.0, 2.8 / Math.max(0.4, zoom));
      for (const dt of dotsT) {
        const p = quadPoint(curve.p0, curve.p1, curve.p2, dt);
        const tan = quadTangent(curve.p0, curve.p1, curve.p2, dt);
        const n = rightNormal(tan.x, tan.y);
        ctx.fillStyle = '#1b1f22';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(p.x + n.x * side * (halfW + 0.9), p.y + n.y * side * (halfW + 0.9), dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private drawApproachStopBars(ctx: CanvasRenderingContext2D, edge: RoadEdge, net: ShirazNetwork, zoom: number): void {
    const curve = getEdgeCurve(edge, net.nodes);
    if (!curve) return;
    const totalW = getEdgeTotalWidth(edge);
    const halfW = totalW / 2;

    const drawEnd = (nodeId: string, dir: 'fwd' | 'bwd') => {
      const node = net.nodes[nodeId];
      if (!node || node.control !== 'signal') return;
      const pb = getNodePullback(node, getIncidentEdges(net, nodeId, 0), edge);
      const sFromStart = dir === 'fwd' ? curve.length - pb : pb;
      if (sFromStart < 10 || sFromStart > curve.length - 10) return;

      const t = sToT(curve, sFromStart);
      const cp = quadPoint(curve.p0, curve.p1, curve.p2, t);
      const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
      const n = rightNormal(tan.x, tan.y);

      // Zebra crosswalk strictly OUTSIDE the stop bar (away from junction center so acute arms NEVER overlap!)
      if (zoom > 0.5) {
        const incAll = getIncidentEdges(net, nodeId, 0);
        // Check angle to neighboring arms; push crosswalk slightly back on very acute Y-forks (< 40°)
        const myOut =
          dir === 'fwd'
            ? { x: -quadTangent(curve.p0, curve.p1, curve.p2, 0.95).x, y: -quadTangent(curve.p0, curve.p1, curve.p2, 0.95).y }
            : quadTangent(curve.p0, curve.p1, curve.p2, 0.05);
        const myAng = Math.atan2(myOut.y, myOut.x);
        let acuteFork = false;
        for (const other of incAll) {
          if (other.id === edge.id) continue;
          const oc = getEdgeCurve(other, net.nodes);
          if (!oc) continue;
          const oo =
            other.fromNodeId === nodeId
              ? quadTangent(oc.p0, oc.p1, oc.p2, 0.05)
              : { x: -quadTangent(oc.p0, oc.p1, oc.p2, 0.95).x, y: -quadTangent(oc.p0, oc.p1, oc.p2, 0.95).y };
          let diff = Math.abs(Math.atan2(oo.y, oo.x) - myAng);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          if (diff < (42 * Math.PI) / 180) {
            acuteFork = true;
            break;
          }
        }
        const pushBack = acuteFork ? 4.5 : 0;
        const backSign = dir === 'fwd' ? -1 : 1; // strictly AWAY from junction center!
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = Math.min(0.62, 1.75 / Math.max(0.5, zoom));
        const stripes = Math.max(3, Math.floor(totalW / 1.6));
        for (let i = 0; i < stripes; i++) {
          const lat = -halfW + 0.85 + (i / Math.max(1, stripes - 1)) * (totalW - 1.7);
          ctx.beginPath();
          ctx.moveTo(
            cp.x + n.x * lat + tan.x * backSign * (0.9 + pushBack),
            cp.y + n.y * lat + tan.y * backSign * (0.9 + pushBack)
          );
          ctx.lineTo(
            cp.x + n.x * lat + tan.x * backSign * (3.6 + pushBack),
            cp.y + n.y * lat + tan.y * backSign * (3.6 + pushBack)
          );
          ctx.stroke();
        }
        ctx.restore();
      }

      // Solid stop bar across approaching carriageway (true ~0.4m real width!)
      const inLanes = dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
      if (inLanes > 0) {
        const edgeStart = dir === 'fwd' ? halfW - inLanes * edge.laneWidth : -halfW;
        const edgeEnd = dir === 'fwd' ? halfW : -halfW + inLanes * edge.laneWidth;
        ctx.save();
        ctx.strokeStyle = '#9aa3aa';
        ctx.lineWidth = Math.min(0.55, 1.8 / Math.max(0.4, zoom));
        ctx.beginPath();
        ctx.moveTo(cp.x + n.x * edgeStart, cp.y + n.y * edgeStart);
        ctx.lineTo(cp.x + n.x * edgeEnd, cp.y + n.y * edgeEnd);
        ctx.stroke();
        ctx.restore();
      }
    };

    drawEnd(edge.toNodeId, 'fwd');
    drawEnd(edge.fromNodeId, 'bwd');
  }

  /** Draw movable, directional, resizable, blockable U-Turn openings & side bay loops right on edges! */
  private drawUTurns(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const { net, selectedUTurn, hoveredUTurn, camera } = state;
    const z = camera.zoom;
    for (const e of Object.values(net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(net, e) || !e.uturns || e.uturns.length === 0) continue;
      const curve = getEdgeCurve(e, net.nodes);
      const halfW = getEdgeTotalWidth(e) * 0.5;
      for (const ut of e.uturns) {
        const pos = getUTurnWorldPos(e, net.nodes, ut.t);
        if (!pos) continue;
        const isSel = selectedUTurn?.edgeId === e.id && selectedUTurn?.uturnId === ut.id;
        const isHov = hoveredUTurn?.edgeId === e.id && hoveredUTurn?.uturnId === ut.id;
        const openLen = ut.openingLength ?? 16;
        const uLaneW = ut.laneWidth ?? 4.5;
        const loopR = ut.loopRadius ?? 14;
        const dir = ut.direction ?? 'both';

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(pos.heading);

        // Opening bay pavement (true meters!)
        if (!ut.blocked && (ut.kind === 'median_cut' || ut.kind === 'signalized_cut')) {
          const medW = Math.max(2.0, getEdgeMedianGap(e));
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = ut.kind === 'signalized_cut' ? '#d97706' : '#94a3b8';
          ctx.lineWidth = 0.5;
          ctx.fillRect(-openLen * 0.5, -medW * 0.55, openLen, medW * 1.1);
          ctx.strokeRect(-openLen * 0.5, -medW * 0.55, openLen, medW * 1.1);
          if (ut.kind === 'signalized_cut') {
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.arc(-openLen * 0.5 + 1.5, -medW * 0.45, Math.min(1.4, 3.6 / Math.max(0.45, z)), 0, Math.PI * 2);
            ctx.arc(openLen * 0.5 - 1.5, medW * 0.45, Math.min(1.4, 3.6 / Math.max(0.45, z)), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Loop / jug-handle side bay rendered in true meters using exact loopRadius & laneWidth!
        if (ut.kind === 'loop' || ut.kind === 'jug_handle') {
          const sy = ut.side * (halfW + loopR);
          const rad = Math.max(4, loopR);
          ctx.strokeStyle = ut.blocked ? '#dc2626' : '#64748b';
          ctx.lineWidth = uLaneW + 1.6;
          ctx.beginPath();
          if (ut.kind === 'jug_handle') {
            ctx.moveTo(-openLen * 0.6, ut.side * halfW);
            ctx.quadraticCurveTo(0, sy * 1.05, openLen * 0.6, ut.side * halfW);
          } else {
            ctx.arc(0, ut.side * (halfW + rad * 0.55), rad, ut.side > 0 ? -Math.PI * 0.15 : Math.PI * 0.85, ut.side > 0 ? Math.PI * 1.15 : Math.PI * 2.15);
          }
          ctx.stroke();
          ctx.strokeStyle = ut.blocked ? '#fee2e2' : '#ffffff';
          ctx.lineWidth = uLaneW;
          ctx.stroke();
        }

        // Crisp draggable U-turn pill badge centered in the median cutout!
        const badgeR = Math.min(isSel || isHov ? 8.2 : 6.4, (isSel || isHov ? 9.5 : 7.5) / Math.max(0.45, z));
        ctx.fillStyle = ut.blocked ? '#dc2626' : isSel ? '#2563eb' : isHov ? '#f59e0b' : '#ffffff';
        ctx.strokeStyle = ut.blocked ? '#7f1d1d' : isSel ? '#1d4ed8' : isHov ? '#b45309' : '#1a1e21';
        ctx.lineWidth = Math.min(2.2, 2.0 / Math.max(0.45, z));
        ctx.beginPath();
        ctx.arc(0, 0, badgeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Directional U-turn glyph OR red X if blocked
        const gs = badgeR * 0.45;
        ctx.strokeStyle = ut.blocked || isSel || isHov ? '#ffffff' : '#1a1e21';
        ctx.lineWidth = Math.max(0.6, badgeR * 0.22);
        if (ut.blocked) {
          ctx.beginPath();
          ctx.moveTo(-gs, -gs);
          ctx.lineTo(gs, gs);
          ctx.moveTo(gs, -gs);
          ctx.lineTo(-gs, gs);
          ctx.stroke();
        } else {
          ctx.beginPath();
          if (dir === 'bwd_to_fwd') {
            ctx.arc(0, gs * 0.15, gs * 0.85, 0, Math.PI, false);
            ctx.lineTo(-gs * 0.85, -gs);
            ctx.moveTo(gs * 0.85, gs * 0.15);
            ctx.lineTo(gs * 0.85, -gs);
          } else {
            ctx.arc(0, -gs * 0.15, gs * 0.85, Math.PI, 0, false);
            ctx.lineTo(gs * 0.85, gs);
            ctx.moveTo(-gs * 0.85, -gs * 0.15);
            ctx.lineTo(-gs * 0.85, gs);
          }
          ctx.stroke();
        }
        ctx.restore();

        // CAD meter label when selected (or zoomed in closely with dimensions active!)
        if (isSel || (isHov && z > 0.35)) {
          const inv = 1 / Math.max(0.35, Math.min(2.2, z));
          const txt = ut.blocked
            ? 'دوربرگردان مسدود'
            : ut.kind === 'loop' || ut.kind === 'jug_handle'
            ? `شعاع ${loopR}m · عرض ${uLaneW}m`
            : `بازشو ${openLen}m · عرض ${uLaneW}m`;
          const stText = curve ? ` · متر ${Math.round(ut.t * curve.length)}` : '';
          ctx.save();
          ctx.font = `700 ${10 * inv}px Vazirmatn, sans-serif`;
          const full = `${txt}${stText}`;
          const tw = ctx.measureText(full).width;
          const bx = pos.x;
          const by = pos.y - (halfW + 14 * inv);
          ctx.fillStyle = ut.blocked ? '#fef2f2' : 'rgba(255,255,255,0.96)';
          ctx.strokeStyle = ut.blocked ? '#dc2626' : '#2563eb';
          ctx.lineWidth = Math.max(0.5, 1.0 * inv);
          this.roundRect(ctx, bx - tw * 0.5 - 5 * inv, by - 8 * inv, tw + 10 * inv, 16 * inv, 4 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ut.blocked ? '#991b1b' : '#1d4ed8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(full, bx, by + 0.4 * inv);
          ctx.restore();
        }
      }
    }
  }

  /** Renders red/white barricade stripes and pill tag on ANY closed/blocked road or access ramp! */
  private drawClosedEdgeBarriers(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const z = state.camera.zoom;
    if (z < 0.2) return;
    const inv = 1 / Math.max(0.35, Math.min(2.2, z));
    for (const e of Object.values(state.net.edges)) {
      if (!e.closed || e.elevation !== elev || !isEdgeVisible(state.net, e)) continue;
      const c = getEdgeCurve(e, state.net.nodes);
      if (!c) continue;
      const rw = getEdgeTotalWidth(e);
      ctx.save();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.78)';
      ctx.lineWidth = rw;
      ctx.lineCap = 'butt';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(c.p0.x, c.p0.y);
      ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const mp = quadPoint(c.p0, c.p1, c.p2, 0.5);
      const txt = 'مسدود';
      ctx.font = `700 ${9.5 * inv}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(txt).width;
      ctx.fillStyle = '#dc2626';
      this.roundRect(ctx, mp.x - tw * 0.5 - 4.5 * inv, mp.y - 7 * inv, tw + 9 * inv, 14 * inv, 3.5 * inv);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.5, 0.9 * inv);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, mp.x, mp.y + 0.4 * inv);
      ctx.restore();
    }
  }

  /** Renders exact metric road widening, sidewalk reallocations, bus bays, parking setbacks & bulb-outs! */
  private drawRoadModifiers(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const z = state.camera.zoom;
    if (z < 0.16) return;
    const showDimsAll = (state.view.showDimensions ?? true) && z > 0.35;
    const inv = 1 / Math.max(0.35, Math.min(2.2, z));

    for (const e of Object.values(state.net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(state.net, e) || !e.modifiers || e.modifiers.length === 0) continue;
      const c = getEdgeCurve(e, state.net.nodes);
      if (!c) continue;
      const halfW = getEdgeTotalWidth(e) * 0.5;
      const isFocus = state.selectedEdgeId === e.id || state.hoveredEdgeId === e.id;

      for (const m of e.modifiers) {
        if (m.kind === 'bus_bay' && state.net.layers?.[SPECIALIZED_LAYER_IDS.busStops]?.visible === false) {
          continue;
        }
        const s0 = Math.max(0, Math.min(c.length, m.startM));
        const s3 = Math.max(s0 + 1, Math.min(c.length, m.endM));
        const span = s3 - s0;
        const tin = Math.max(0, Math.min(span * 0.45, m.taperInM));
        const tout = Math.max(0, Math.min(span * 0.45, m.taperOutM));
        const s1 = s0 + tin;
        const s2 = s3 - tout;
        const sides: Array<1 | -1> = m.side === 'both' ? [1, -1] : [m.side];
        const wAbs = Math.max(0.2, Math.abs(m.extraWidth));

        for (const side of sides) {
          const ptAt = (s: number, lat: number) => {
            const t = sToT(c, s);
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            const n = rightNormal(tan.x, tan.y);
            return { x: p.x + n.x * side * lat, y: p.y + n.y * side * lat };
          };

          const innerSign = m.kind === 'narrowing' ? -1 : 1;
          const smooth = (u: number) => {
            const k = Math.max(0, Math.min(1, u));
            return k * k * (3 - 2 * k);
          };
          const samples: Array<{ s: number; off: number; isTaper: boolean }> = [
            { s: s0, off: 0, isTaper: true },
            { s: s1, off: innerSign * wAbs, isTaper: false },
            { s: s2, off: innerSign * wAbs, isTaper: true },
            { s: s3, off: 0, isTaper: false },
          ];
          const innerPts: Point2D[] = [];
          const outerPts: Point2D[] = [];
          const stepsPerSeg = 10;
          for (let seg = 0; seg < samples.length - 1; seg++) {
            const a = samples[seg];
            const b = samples[seg + 1];
            for (let k = 0; k <= stepsPerSeg; k++) {
              if (seg > 0 && k === 0) continue;
              const u = k / stepsPerSeg;
              const s = a.s + (b.s - a.s) * u;
              const eU = a.isTaper ? smooth(u) : u;
              const d = a.off + (b.off - a.off) * eU;
              innerPts.push(ptAt(s, halfW));
              outerPts.push(ptAt(s, halfW + d));
            }
          }

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(innerPts[0].x, innerPts[0].y);
          for (let i = 1; i < innerPts.length; i++) ctx.lineTo(innerPts[i].x, innerPts[i].y);
          for (let i = outerPts.length - 1; i >= 0; i--) ctx.lineTo(outerPts[i].x, outerPts[i].y);
          ctx.closePath();

          if (m.blocked) {
            ctx.fillStyle = 'rgba(254, 202, 202, 0.85)';
            ctx.strokeStyle = '#dc2626';
          } else if (m.kind === 'bus_bay') {
            ctx.fillStyle = m.fillColor ?? 'rgba(254, 226, 226, 0.92)';
            ctx.strokeStyle = m.borderColor ?? '#dc2626';
          } else if (m.kind === 'sidewalk_convert') {
            ctx.fillStyle = 'rgba(254, 243, 199, 0.92)';
            ctx.strokeStyle = '#d97706';
          } else if (m.kind === 'parking_bay') {
            ctx.fillStyle = 'rgba(226, 232, 240, 0.95)';
            ctx.strokeStyle = '#475569';
          } else if (m.kind === 'narrowing') {
            ctx.fillStyle = '#d9f99d';
            ctx.strokeStyle = '#4d7c0f';
          } else {
            ctx.fillStyle = '#f8fafc';
            ctx.strokeStyle = '#0284c7';
          }
          ctx.fill();
          ctx.lineWidth = Math.max(0.5, 1.3 * inv);
          ctx.stroke();

          // Dashed original curb reference line for sidewalk reallocation & widening
          if (m.kind === 'sidewalk_convert' || m.kind === 'widening') {
            ctx.strokeStyle = m.kind === 'sidewalk_convert' ? '#b45309' : '#64748b';
            ctx.lineWidth = Math.max(0.4, 0.9 * inv);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(innerPts[0].x, innerPts[0].y);
            for (let i = 1; i < innerPts.length; i++) ctx.lineTo(innerPts[i].x, innerPts[i].y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Remaining original sidewalk strip rendered cleanly outside converted area!
            if (m.kind === 'sidewalk_convert' && (m.sidewalkOrigWidth ?? 0) > wAbs) {
              const remW = Math.max(0, (m.sidewalkOrigWidth ?? 0) - wAbs);
              ctx.fillStyle = 'rgba(214, 211, 209, 0.85)';
              ctx.strokeStyle = '#78716c';
              ctx.lineWidth = Math.max(0.35, 0.7 * inv);
              ctx.beginPath();
              const swOuter: Point2D[] = [];
              for (let i = 0; i <= 10; i++) {
                const s = s1 + (i / 10) * Math.max(1, s2 - s1);
                swOuter.push(ptAt(s, halfW + wAbs + remW));
              }
              const swInner: Point2D[] = [];
              for (let i = 0; i <= 10; i++) {
                const s = s1 + (i / 10) * Math.max(1, s2 - s1);
                swInner.push(ptAt(s, halfW + wAbs));
              }
              ctx.moveTo(swInner[0].x, swInner[0].y);
              for (let i = 1; i < swInner.length; i++) ctx.lineTo(swInner[i].x, swInner[i].y);
              for (let i = swOuter.length - 1; i >= 0; i--) ctx.lineTo(swOuter[i].x, swOuter[i].y);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
          }

          // Parking stall ticks + recessed parked cars inside bay
          if (m.kind === 'parking_bay' && !m.blocked && s2 - s1 >= 5) {
            const stalls = Math.max(1, Math.floor((s2 - s1) / 5.6));
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = Math.max(0.35, 0.7 * inv);
            for (let k = 1; k < stalls; k++) {
              const sx = s1 + (k / stalls) * (s2 - s1);
              const pa = ptAt(sx, halfW + 0.2);
              const pb = ptAt(sx, halfW + wAbs - 0.2);
              ctx.beginPath();
              ctx.moveTo(pa.x, pa.y);
              ctx.lineTo(pb.x, pb.y);
              ctx.stroke();
            }
            if (z > 0.35) {
              const palette = ['#475569', '#1d4ed8', '#b91c1c', '#e2e8f0', '#0f766e'];
              for (let k = 0; k < stalls; k++) {
                const seed = (m.id.charCodeAt(m.id.length - 1) * 13 + k * 7) % 10;
                if (seed > 6) continue;
                const sc = s1 + ((k + 0.5) / stalls) * (s2 - s1);
                const cp = ptAt(sc, halfW + wAbs * 0.5);
                const tan = quadTangent(c.p0, c.p1, c.p2, sToT(c, sc));
                ctx.save();
                ctx.translate(cp.x, cp.y);
                ctx.rotate(Math.atan2(tan.y, tan.x));
                ctx.fillStyle = palette[seed % palette.length];
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 0.22;
                this.roundRect(ctx, -2.1, -0.82, 4.2, 1.64, 0.4);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = 'rgba(15,23,42,0.55)';
                ctx.fillRect(-0.8, -0.62, 1.6, 1.24);
                ctx.restore();
              }
            }
          }

          // Bus bay yellow hatched pad + shelter + label
          if (m.kind === 'bus_bay' && !m.blocked) {
            const sm = (s1 + s2) * 0.5;
            // Dashed yellow edge marking separating recessed bay from active travel lane
            ctx.save();
            ctx.strokeStyle = m.dashColor ?? '#f59e0b';
            ctx.lineWidth = Math.max(0.45, 0.9 * inv);
            ctx.setLineDash([2.2, 1.8]);
            ctx.beginPath();
            for (let k = 0; k <= 10; k++) {
              const ss = s0 + (k / 10) * (s3 - s0);
              const bp = ptAt(ss, halfW + 0.15);
              if (k === 0) ctx.moveTo(bp.x, bp.y);
              else ctx.lineTo(bp.x, bp.y);
            }
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();

            const shP = ptAt(sm, halfW + wAbs + 1.6);
            const tan = quadTangent(c.p0, c.p1, c.p2, sToT(c, sm));
            ctx.save();
            ctx.translate(shP.x, shP.y);
            ctx.rotate(Math.atan2(tan.y, tan.x));
            ctx.fillStyle = '#dc2626';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.4;
            ctx.fillRect(-3.8, -0.9, 7.6, 1.8);
            ctx.strokeRect(-3.8, -0.9, 7.6, 1.8);
            ctx.restore();
            if (z > 0.5 && s2 - s1 >= 8) {
              const padP = ptAt(sm, halfW + wAbs * 0.5);
              ctx.save();
              ctx.translate(padP.x, padP.y);
              ctx.rotate(Math.atan2(tan.y, tan.x));
              ctx.fillStyle = '#991b1b';
              ctx.font = `800 ${Math.max(1.1, 1.6)}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('BUS', 0, 0);
              ctx.restore();
            }
          }

          // CAD dimensioning badge for this widening / setback / sidewalk conversion!
          if (isFocus || showDimsAll) {
            const sm = (s1 + s2) * 0.5;
            const lp = ptAt(sm, halfW + (m.kind === 'narrowing' ? 0 : wAbs) + 4 * inv);
            const kindLabel =
              m.blocked
                ? 'بسته'
                : m.kind === 'bus_bay'
                ? 'خلیج اتوبوس'
                : m.kind === 'sidewalk_convert'
                ? 'از پیاده‌راه'
                : m.kind === 'parking_bay'
                ? 'پارکینگ'
                : m.kind === 'narrowing'
                ? 'تنگ‌کردن'
                : 'افزایش عرض';
            const remTxt =
              m.kind === 'sidewalk_convert' && m.sidewalkOrigWidth !== undefined
                ? ` (باقی: ${Math.max(0, m.sidewalkOrigWidth - wAbs).toFixed(1)}m)`
                : '';
            const txt = `${kindLabel}: ${wAbs.toFixed(2).replace(/\.?0+$/, '')}m × ${Math.round(span)}m${remTxt}`;
            const dimColor =
              m.blocked ? '#dc2626' : m.kind === 'bus_bay' ? '#b91c1c' : m.kind === 'sidewalk_convert' ? '#b45309' : m.kind === 'narrowing' ? '#3f6212' : '#0369a1';
            ctx.font = `700 ${9.2 * inv}px Vazirmatn, sans-serif`;
            const tw = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(255,255,255,0.95)';
            ctx.strokeStyle = dimColor;
            ctx.lineWidth = Math.max(0.5, 0.95 * inv);
            this.roundRect(ctx, lp.x - tw * 0.5 - 4.5 * inv, lp.y - 7 * inv, tw + 9 * inv, 14 * inv, 3.5 * inv);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = dimColor;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, lp.x, lp.y + 0.4 * inv);
          }
          ctx.restore();
        }
      }
    }
  }

  private drawArrowMark(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    heading: number,
    color: string,
    size = 1.4
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size * 1.25, 0);
    ctx.lineTo(-size * 0.72, -size * 0.75);
    ctx.lineTo(-size * 0.28, 0);
    ctx.lineTo(-size * 0.72, size * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawHeatmapLayer(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (const e of Object.values(state.net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(state.net, e) || !isEdgeActive(state.net, e)) continue;
      const em = state.metrics.edgeMetrics[e.id];
      if (!em) continue;
      const curve = getEdgeCurve(e, state.net.nodes);
      const trimmed = getEdgeTrimmedRange(e, state.net);
      if (!curve || !trimmed) continue;
      ctx.strokeStyle = LOS_COLORS[em.los];
      ctx.globalAlpha = em.vehicleCount > 0 ? 0.52 : 0.14;
      ctx.lineWidth = getEdgeTotalWidth(e) + 6;
      const tStart = sToT(curve, trimmed.sStart);
      const tEnd = sToT(curve, trimmed.sEnd);
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const p = quadPoint(curve.p0, curve.p1, curve.p2, tStart + (i / 14) * (tEnd - tStart));
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSignalIndicators(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { net, engine, camera, width: vw, height: vh } = state;
    if (camera.zoom < 0.24) return;
    const pad = 120;
    const minX = camera.x - vw / (2 * camera.zoom) - pad;
    const maxX = camera.x + vw / (2 * camera.zoom) + pad;
    const minY = camera.y - vh / (2 * camera.zoom) - pad;
    const maxY = camera.y + vh / (2 * camera.zoom) + pad;
    for (const n of Object.values(net.nodes)) {
      if (n.x < minX || n.x > maxX || n.y < minY || n.y > maxY) continue;
      const incident = getIncidentEdges(net, n.id, 0);
      if (incident.length < 2) continue;

      if (isNodeSignalized(n) && n.signal) {
        const dotR = Math.min(1.25, 3.8 / Math.max(0.45, camera.zoom));
        const colOf = (st: 'green' | 'yellow' | 'red') =>
          st === 'green' ? '#4dc946' : st === 'yellow' ? '#f2c94c' : '#d9483b';
        const worstState = (list: typeof n.signal.connections) => {
          let light: 'green' | 'yellow' | 'red' = 'red';
          for (const c of list) {
            const st = engine.isConnectionGreen(n.id, c);
            if (st === 'green') return 'green';
            if (st === 'yellow') light = 'yellow';
          }
          return light;
        };

        for (const e of incident) {
          const inDir: 'fwd' | 'bwd' = e.toNodeId === n.id ? 'fwd' : 'bwd';
          const lanes = inDir === 'fwd' ? e.lanesForward : e.lanesBackward;
          const curve = getEdgeCurve(e, net.nodes);
          if (!curve) continue;
          const pb = getNodePullback(n, incident, e);
          const s = Math.max(8, curve.length - pb);
          for (let l = 0; l < lanes; l++) {
            const pt = sampleLanePoint(e, net.nodes, inDir, l, s);
            if (!pt) continue;
            const conns = n.signal.connections.filter(
              (c) => c.fromEdgeId === e.id && c.fromDir === inDir && c.fromLane === l
            );
            const leftConns = conns.filter((c) => c.turnType === 'left' || c.turnType === 'uturn');
            const thruConns = conns.filter((c) => c.turnType === 'straight' || c.turnType === 'right');

            if (leftConns.length > 0 && thruConns.length > 0) {
              const lState = worstState(leftConns);
              const tState = worstState(thruConns);
              // Draw separate directional arrow dots side-by-side when straight vs left are split!
              const rx = -Math.sin(pt.heading);
              const ry = Math.cos(pt.heading);
              const sep = dotR * 1.15;
              const drawArrowDot = (dx: number, dy: number, st: 'green' | 'yellow' | 'red', isLeft: boolean) => {
                ctx.save();
                ctx.translate(pt.x + dx, pt.y + dy);
                ctx.rotate(pt.heading);
                ctx.beginPath();
                ctx.arc(0, 0, dotR * 0.92, 0, Math.PI * 2);
                ctx.fillStyle = colOf(st);
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = Math.min(0.32, 0.95 / Math.max(0.45, camera.zoom));
                ctx.stroke();
                // Crisp mini directional chevron inside LED
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = dotR * 0.28;
                ctx.lineCap = 'round';
                ctx.beginPath();
                if (isLeft) {
                  ctx.moveTo(-dotR * 0.3, dotR * 0.25);
                  ctx.lineTo(dotR * 0.05, dotR * 0.25);
                  ctx.lineTo(dotR * 0.05, -dotR * 0.35);
                  ctx.moveTo(-dotR * 0.2, -dotR * 0.1);
                  ctx.lineTo(dotR * 0.05, -dotR * 0.38);
                  ctx.lineTo(dotR * 0.3, -dotR * 0.1);
                } else {
                  ctx.moveTo(-dotR * 0.35, 0);
                  ctx.lineTo(dotR * 0.35, 0);
                  ctx.moveTo(dotR * 0.08, -dotR * 0.28);
                  ctx.lineTo(dotR * 0.38, 0);
                  ctx.lineTo(dotR * 0.08, dotR * 0.28);
                }
                ctx.stroke();
                ctx.restore();
              };
              drawArrowDot(-rx * sep, -ry * sep, lState, true);
              drawArrowDot(rx * sep, ry * sep, tState, false);
            } else {
              const light = worstState(conns);
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
              ctx.fillStyle = colOf(light);
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = Math.min(0.35, 1.0 / Math.max(0.45, camera.zoom));
              ctx.stroke();
            }
          }
        }
      } else if ((n.control === 'yield' || n.control === 'roundabout') && camera.zoom > 0.45 && incident.length >= 3) {
        // Right-of-way aware yield triangles: only place on minor/ramp approaches, NOT on major through boulevards!
        const rankOf = (rc: RoadEdge['roadClass']) =>
          rc === 'expressway' || rc === 'bypass' ? 4 : rc === 'arterial' ? 3 : rc === 'collector' || rc === 'service' ? 2 : 1;
        const maxRank = Math.max(...incident.map((x) => rankOf(x.roadClass)));
        const majorCount = incident.filter((x) => rankOf(x.roadClass) === maxRank).length;
        const isThroughMajorT = n.control === 'yield' && majorCount >= 2 && majorCount < incident.length;

        for (const e of incident) {
          // Major boulevard keeps right-of-way at T-junctions & ramp merges!
          if (isThroughMajorT && rankOf(e.roadClass) === maxRank) continue;
          const inDir: 'fwd' | 'bwd' = e.toNodeId === n.id ? 'fwd' : 'bwd';
          const lanes = inDir === 'fwd' ? e.lanesForward : e.lanesBackward;
          if (lanes <= 0) continue;
          const curve = getEdgeCurve(e, net.nodes);
          if (!curve) continue;
          const pb = getNodePullback(n, incident, e);
          const s = curve.length - pb - 2.2;
          if (s < 4) continue;
          const pt = sampleLanePoint(e, net.nodes, inDir, 0, s);
          if (!pt) continue;
          const ys = Math.min(0.92, e.laneWidth * 0.34, 3.8 / Math.max(0.45, camera.zoom));
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.heading);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#4f5961';
          ctx.lineWidth = Math.min(0.28, 0.9 / Math.max(0.45, camera.zoom));
          ctx.beginPath();
          ctx.moveTo(ys * 1.15, 0);
          ctx.lineTo(-ys * 0.72, -ys * 0.85);
          ctx.lineTo(-ys * 0.72, ys * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private drawBuildingDriveways(
    ctx: CanvasRenderingContext2D,
    net: ShirazNetwork,
    engine?: TrafficSimEngine,
    zoom = 1
  ): void {
    const genStates = engine ? engine.getGeneratorStates() : {};
    const inv = 1 / Math.max(0.35, Math.min(2.2, zoom));
    ctx.save();
    for (const b of Object.values(net.buildings)) {
      if (!b.attachedEdgeId) continue;
      const e = net.edges[b.attachedEdgeId];
      if (!e) continue;
      const curve = getEdgeCurve(e, net.nodes);
      if (!curve) continue;
      const target = quadPoint(curve.p0, curve.p1, curve.p2, b.attachedT ?? 0.5);
      const st = genStates[b.id];
      const spilling = Boolean(st?.spillbackActive);

      ctx.strokeStyle = spilling ? '#dc2626' : '#9aa1a7';
      ctx.lineWidth = spilling ? 14 : 13;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      ctx.strokeStyle = spilling ? '#fee2e2' : '#ffffff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();

      // Optional cross-boulevard link to opposite carriageway
      if (b.oppositeEdgeId && net.edges[b.oppositeEdgeId]) {
        const opp = net.edges[b.oppositeEdgeId];
        const oppCurve = getEdgeCurve(opp, net.nodes);
        if (oppCurve) {
          const oppPt = quadPoint(oppCurve.p0, oppCurve.p1, oppCurve.p2, b.attachedT ?? 0.5);
          ctx.save();
          ctx.strokeStyle = spilling ? '#b91c1c' : '#7c3aed';
          ctx.lineWidth = Math.max(0.8, 1.8 * inv);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(target.x, target.y);
          ctx.lineTo(oppPt.x, oppPt.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // Live M/M/c/K spillback tail on main curb lane 0!
      if (st && spilling && st.spillbackCars > 0) {
        const sGen = (b.attachedT ?? 0.5) * curve.length;
        const tailLen = Math.min(curve.length * 0.65, 12 + st.spillbackCars * 6.5);
        const sStart = Math.max(0, sGen - tailLen);
        const halfW = getEdgeTotalWidth(e) * 0.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.lineWidth = Math.max(1.8, e.laneWidth * 0.85);
        ctx.lineCap = 'butt';
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) {
          const sCur = sStart + (i / 10) * (sGen - sStart);
          const tt = sToT(curve, sCur);
          const pp = quadPoint(curve.p0, curve.p1, curve.p2, tt);
          const tan = quadTangent(curve.p0, curve.p1, curve.p2, tt);
          const n = rightNormal(tan.x, tan.y);
          const off = Math.max(0, halfW - 0.5 * e.laneWidth);
          const px = pp.x + n.x * off;
          const py = pp.y + n.y * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Live queue telemetry pill when zoomed in
      if (st && zoom > 0.38) {
        const label = spilling
          ? `پس‌زدگی +${st.spillbackCars} · صف ${st.queueCount}/${st.queueCap}`
          : `${st.busyServers}/${st.servers} · صف ${st.queueCount}/${st.queueCap}`;
        ctx.save();
        ctx.font = `700 ${9.5 * inv}px Vazirmatn, sans-serif`;
        const tw = ctx.measureText(label).width;
        const bx = b.x;
        const by = b.y - 36 * Math.max(0.7, b.scale);
        ctx.fillStyle = spilling ? 'rgba(220,38,38,0.95)' : 'rgba(15,23,42,0.84)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.5, 0.9 * inv);
        this.roundRect(ctx, bx - tw * 0.5 - 5 * inv, by - 7.5 * inv, tw + 10 * inv, 15 * inv, 4 * inv);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx, by + 0.5 * inv);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private drawBuildings(ctx: CanvasRenderingContext2D, state: RenderState): void {
    for (const b of Object.values(state.net.buildings)) {
      const isSel = state.selectedBuildingId === b.id || state.hoveredBuildingId === b.id;
      if (b.polygonPoints && b.polygonPoints.length >= 3) {
        const meta = LAND_USE_META[b.type];
        ctx.save();
        ctx.fillStyle = `${meta?.color ?? '#64748b'}44`;
        ctx.strokeStyle = isSel ? '#0f172a' : meta?.color ?? '#475569';
        ctx.lineWidth = isSel ? 2.8 : 1.6;
        ctx.beginPath();
        b.polygonPoints.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      this.drawSingleBuilding(ctx, b.type, b.x, b.y, b.rotation, b.scale, 1.0, isSel);
    }
  }

  private drawSingleBuilding(
    ctx: CanvasRenderingContext2D,
    type: LandUseType,
    x: number,
    y: number,
    rotation: number,
    scale: number,
    alpha: number,
    highlight = false
  ): void {
    const meta = LAND_USE_META[type];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.scale(scale, scale);

    const drawRectRoof = (rx: number, ry: number, w: number, h: number, ridges = 3, accent?: string) => {
      ctx.fillStyle = 'rgba(30, 38, 42, 0.16)';
      this.roundRect(ctx, rx + 5, ry + 6, w, h, 3);
      ctx.fill();
      ctx.fillStyle = meta.color;
      this.roundRect(ctx, rx, ry, w, h, 3);
      ctx.fill();
      ctx.strokeStyle = meta.roofDark;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = meta.roofDark;
      ctx.globalAlpha = alpha * 0.25;
      for (let i = 1; i <= ridges; i++) {
        ctx.fillRect(rx + (i / (ridges + 1)) * w - 1.2, ry + 2.5, 2.4, h - 5);
      }
      ctx.globalAlpha = alpha;
      if (accent) {
        ctx.fillStyle = accent;
        ctx.fillRect(rx + 4, ry + 4, w * 0.35, 5);
      }
    };

    if (type === 'residential_low') {
      drawRectRoof(-28, -16, 18, 16, 1);
      drawRectRoof(-4, -18, 18, 16, 1);
      drawRectRoof(20, -14, 18, 16, 1);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#b4bcc2';
      ctx.lineWidth = 0.8;
      this.roundRect(ctx, -26, 5, 58, 10, 2);
      ctx.fill();
      ctx.stroke();
    } else if (type === 'residential_high') {
      drawRectRoof(-34, -22, 29, 28, 2);
      drawRectRoof(4, -22, 29, 28, 2);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#b4bcc2';
      ctx.lineWidth = 0.8;
      this.roundRect(ctx, -32, 10, 62, 12, 2);
      ctx.fill();
      ctx.stroke();
    } else if (type === 'commercial') {
      drawRectRoof(-36, -24, 72, 42, 5, '#639cf0');
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#aeb6bc';
      ctx.lineWidth = 0.9;
      ctx.fillRect(-30, 20, 60, 12);
      for (let i = -24; i <= 24; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i, 20);
        ctx.lineTo(i, 30);
        ctx.stroke();
      }
    } else if (type === 'office_medical') {
      drawRectRoof(-34, -25, 68, 44, 4, '#9d6ae0');
      ctx.beginPath();
      ctx.arc(16, -4, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (type === 'industrial') {
      drawRectRoof(-34, -22, 32, 40, 3, '#e07a3f');
      drawRectRoof(4, -18, 30, 34, 2, '#e07a3f');
    } else if (type === 'fuel_station') {
      // Forecourt concrete pad + red canopy + pump islands
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      this.roundRect(ctx, -38, -22, 76, 44, 4);
      ctx.fill();
      ctx.stroke();
      drawRectRoof(-30, -14, 60, 22, 2, '#f8fafc');
      ctx.fillStyle = '#1e293b';
      for (const px of [-20, -6, 8, 22]) {
        ctx.fillRect(px - 2.5, 11, 5, 7);
      }
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-28, -11, 56, 3.5);
    } else if (type === 'school') {
      // U-shaped courtyard building + amber roof + sports court
      drawRectRoof(-34, -22, 68, 16, 4, '#fde68a');
      drawRectRoof(-34, -6, 16, 26, 1);
      drawRectRoof(18, -6, 16, 26, 1);
      ctx.fillStyle = '#d1fae5';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 0.8;
      ctx.fillRect(-14, -2, 28, 20);
      ctx.strokeRect(-14, -2, 28, 20);
    } else if (type === 'bakery') {
      // Compact warm storefront + awning + curb queue pad
      drawRectRoof(-24, -16, 48, 26, 2, '#fde68a');
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 0.9;
      ctx.fillRect(-22, 12, 44, 9);
      ctx.strokeRect(-22, 12, 44, 9);
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-16, 14.5, 8, 4);
      ctx.fillRect(-2, 14.5, 8, 4);
    } else if (type === 'hospital') {
      // White/crimson cross hospital complex + ambulance apron
      drawRectRoof(-36, -24, 72, 44, 3, '#fecdd3');
      ctx.fillStyle = '#ffffff';
      this.roundRect(ctx, -14, -12, 28, 24, 3);
      ctx.fill();
      ctx.fillStyle = '#be123c';
      ctx.fillRect(-3.5, -9, 7, 18);
      ctx.fillRect(-9, -3.5, 18, 7);
    } else {
      drawRectRoof(-38, -22, 76, 40, 6, '#5089e8');
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-20, -5, 40, 6);
    }

    if (highlight) {
      ctx.strokeStyle = '#1b1f22';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      this.roundRect(ctx, -41, -30, 82, 64, 7);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawVehiclesByElevation(
    ctx: CanvasRenderingContext2D,
    vehicles: Vehicle[],
    elev: ElevationLevel,
    timeSec: number,
    showBehaviorRings: boolean,
    zoom: number
  ): void {
    const blinkOn = Math.floor(timeSec * 3.2) % 2 === 0;
    // Scale visually at far zooms while preserving exact 1:1 true meters when zoomed in!
    const visScale = zoom < 0.45 ? Math.min(4.2, 0.45 / Math.max(0.05, zoom)) : 1;
    for (const v of vehicles) {
      if (v.elevation !== elev) continue;
      ctx.save();
      ctx.translate(v.wx, v.wy);
      ctx.rotate(v.heading);
      if (visScale > 1.01) ctx.scale(visScale, visScale);

      // Optional Driver Personality halo ring (or red flash when running red light!)
      if (v.isViolating || showBehaviorRings) {
        const ringColor = v.isViolating ? '#ff0000' : DRIVER_BEHAVIOR_META[v.behavior].color;
        ctx.beginPath();
        ctx.ellipse(0, 0, v.length * 0.65 + (v.isViolating ? 2 : 0), v.width * 0.72 + (v.isViolating ? 2 : 0), 0, 0, Math.PI * 2);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = v.isViolating ? 2.0 : 1.1;
        ctx.globalAlpha = v.isViolating ? 0.95 : 0.7;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (v.type === 'motorcycle') {
        // Slim real-scale 2-wheel motorcycle silhouette + helmet!
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        this.roundRect(ctx, -1.1 + 0.3, -0.45 + 0.3, 2.2, 0.9, 0.4);
        ctx.fill();
        ctx.fillStyle = v.color;
        this.roundRect(ctx, -1.1, -0.45, 2.2, 0.9, 0.4);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(-0.15, 0, 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 0.25;
        ctx.stroke();
        ctx.restore();
        continue;
      }

      // Soft shadow
      ctx.fillStyle = 'rgba(20, 26, 30, 0.19)';
      this.roundRect(ctx, -v.length / 2 + 0.8, -v.width / 2 + 1.0, v.length, v.width, 1.3);
      ctx.fill();

      // Main vehicle body
      ctx.fillStyle = v.color;
      this.roundRect(ctx, -v.length / 2, -v.width / 2, v.length, v.width, v.type === 'hatchback' ? 1.5 : 1.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 25, 30, 0.34)';
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Distinct silhouette details per type!
      if (v.type === 'bus') {
        ctx.fillStyle = 'rgba(20, 32, 42, 0.7)';
        ctx.fillRect(v.length * 0.28, -v.width * 0.4, v.length * 0.16, v.width * 0.8);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(-v.length * 0.36, -v.width * 0.28, v.length * 0.54, v.width * 0.56);
        // Roof AC units
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(-v.length * 0.22, -1.0, 2.2, 2.0);
        ctx.fillRect(v.length * 0.04, -1.0, 2.0, 2.0);
      } else if (v.type === 'truck') {
        ctx.fillStyle = 'rgba(20, 32, 42, 0.72)';
        ctx.fillRect(v.length * 0.22, -v.width * 0.4, v.length * 0.17, v.width * 0.8);
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(-v.length * 0.47, -v.width * 0.43, v.length * 0.6, v.width * 0.86);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(-v.length * 0.47, -v.width * 0.43, v.length * 0.6, v.width * 0.86);
      } else if (v.type === 'ambulance') {
        // White ambulance box + red emergency cross + flashing red/blue beacon
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(-v.length * 0.44, -v.width * 0.45, v.length * 0.56, 0.45);
        ctx.fillRect(-v.length * 0.44, v.width * 0.45 - 0.45, v.length * 0.56, 0.45);
        ctx.fillStyle = 'rgba(20, 32, 42, 0.72)';
        ctx.fillRect(v.length * 0.18, -v.width * 0.38, v.length * 0.18, v.width * 0.76);
        // Red cross on roof
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(-v.length * 0.22, -0.35, 2.2, 0.7);
        ctx.fillRect(-v.length * 0.22 + 0.75, -1.05, 0.7, 2.1);
        // Alternating strobe lights
        const strobe = Math.floor(Date.now() / 180) % 2 === 0;
        ctx.fillStyle = strobe ? '#ef4444' : '#3b82f6';
        ctx.beginPath();
        ctx.arc(v.length * 0.12, -0.55, strobe ? 1.05 : 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = strobe ? '#3b82f6' : '#ef4444';
        ctx.beginPath();
        ctx.arc(v.length * 0.12, 0.55, strobe ? 0.65 : 1.05, 0, Math.PI * 2);
        ctx.fill();
      } else if (v.type === 'fire') {
        // Crimson fire engine + roof ladder + flashing beacon bar
        ctx.fillStyle = 'rgba(20, 32, 42, 0.75)';
        ctx.fillRect(v.length * 0.24, -v.width * 0.4, v.length * 0.17, v.width * 0.8);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-v.length * 0.42, -0.6, v.length * 0.56, 1.2);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 0.4;
        for (let lr = -0.35; lr <= 0.1; lr += 0.1) {
          ctx.beginPath();
          ctx.moveTo(v.length * lr, -0.6);
          ctx.lineTo(v.length * lr, 0.6);
          ctx.stroke();
        }
        const strobeF = Math.floor(Date.now() / 150) % 2 === 0;
        ctx.fillStyle = strobeF ? '#ef4444' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(v.length * 0.18, -0.65, 1.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = strobeF ? '#f59e0b' : '#ef4444';
        ctx.beginPath();
        ctx.arc(v.length * 0.18, 0.65, 1.0, 0, Math.PI * 2);
        ctx.fill();
      } else if (v.type === 'taxi') {
        ctx.fillStyle = 'rgba(20, 32, 42, 0.7)';
        ctx.fillRect(v.length * 0.06, -v.width * 0.36, v.length * 0.22, v.width * 0.72);
        ctx.fillRect(-v.length * 0.32, -v.width * 0.34, v.length * 0.14, v.width * 0.68);
        // Iconic taxi roof sign!
        ctx.fillStyle = '#111827';
        ctx.fillRect(-0.5, -1.1, 1.4, 2.2);
      } else if (v.type === 'suv') {
        ctx.fillStyle = 'rgba(20, 32, 42, 0.68)';
        ctx.fillRect(v.length * 0.08, -v.width * 0.38, v.length * 0.22, v.width * 0.76);
        // Roof rails
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(-v.length * 0.34, -v.width * 0.3, v.length * 0.36, 0.5);
        ctx.fillRect(-v.length * 0.34, v.width * 0.3 - 0.5, v.length * 0.36, 0.5);
      } else if (v.type === 'van') {
        ctx.fillStyle = 'rgba(20, 32, 42, 0.65)';
        ctx.fillRect(v.length * 0.2, -v.width * 0.38, v.length * 0.18, v.width * 0.76);
        ctx.fillStyle = 'rgba(148,163,184,0.45)';
        ctx.fillRect(-v.length * 0.4, -v.width * 0.34, v.length * 0.52, v.width * 0.68);
      } else {
        // Sedan / hatchback
        ctx.fillStyle = 'rgba(20, 32, 42, 0.66)';
        ctx.fillRect(v.length * 0.05, -v.width * 0.36, v.length * 0.24, v.width * 0.72);
        if (v.type === 'sedan') {
          ctx.fillRect(-v.length * 0.34, -v.width * 0.32, v.length * 0.14, v.width * 0.64);
        }
      }

      if (v.isBraking) {
        ctx.fillStyle = '#ff3b30';
        const bw = Math.min(0.42, v.length * 0.08);
        const bh = Math.min(0.68, v.width * 0.28);
        this.roundRect(ctx, -v.length * 0.5 + 0.08, -v.width * 0.36, bw, bh, Math.min(bw, bh) * 0.45);
        ctx.fill();
        this.roundRect(ctx, -v.length * 0.5 + 0.08, v.width * 0.36 - bh, bw, bh, Math.min(bw, bh) * 0.45);
        ctx.fill();
      }
      if (v.blockedBox) {
        // Phase 5: subtle crimson outline marking a vehicle trapping an intersection ("blocking the box")
        ctx.save();
        ctx.strokeStyle = blinkOn ? '#dc2626' : '#f97316';
        ctx.lineWidth = 0.42;
        ctx.setLineDash([0.8, 0.6]);
        this.roundRect(ctx, -v.length * 0.5 - 0.55, -v.width * 0.5 - 0.55, v.length + 1.1, v.width + 1.1, 0.7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      if (blinkOn && v.isDoubleParked) {
        // Double-parked vehicle: flash BOTH left & right amber hazard lights!
        const blLen = Math.min(0.76, Math.max(0.45, v.length * 0.13));
        const blThk = Math.min(0.38, Math.max(0.24, v.width * 0.17));
        const frontX = v.length * 0.5 - blLen - 0.12;
        const rearX = -v.length * 0.5 + 0.1;
        ctx.fillStyle = '#fbbf24';
        for (const sgn of [-1, 1]) {
          const by = sgn > 0 ? v.width * 0.5 - blThk - 0.04 : -v.width * 0.5 + 0.04;
          ctx.fillRect(frontX, by, blLen, blThk);
          ctx.fillRect(rearX, by, blLen, blThk);
        }
      } else if (blinkOn && v.blinker !== 'none') {
        const sideSign = v.blinker === 'right' ? 1 : -1;
        const blLen = Math.min(0.72, Math.max(0.42, v.length * 0.12));
        const blThk = Math.min(0.36, Math.max(0.22, v.width * 0.16));
        const blY = sideSign > 0 ? v.width * 0.5 - blThk - 0.06 : -v.width * 0.5 + 0.06;
        const frontX = v.length * 0.5 - blLen - 0.14;
        const rearX = -v.length * 0.5 + 0.12;
        const glowR = blLen * 1.15;
        const midY = blY + blThk * 0.5;

        // Soft warm amber halo glow (front & rear corners)
        ctx.fillStyle = 'rgba(251, 191, 36, 0.34)';
        ctx.beginPath();
        ctx.arc(frontX + blLen * 0.5, midY, glowR, 0, Math.PI * 2);
        ctx.arc(rearX + blLen * 0.5, midY, glowR * 0.85, 0, Math.PI * 2);
        ctx.fill();

        // Sleek rounded pill turn-signal lens tucked cleanly inside body corners (NO sharp squares!)
        ctx.fillStyle = '#fbbf24';
        this.roundRect(ctx, frontX, blY, blLen, blThk, blThk * 0.48);
        ctx.fill();
        this.roundRect(ctx, rearX, blY, blLen * 0.85, blThk, blThk * 0.48);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * Renders real Persian street & boulevard names right along roads in screen space:
   * - Frustum-culled for 60 FPS even on 5,600+ edge datasets
   * - Hierarchy-aware zoom visibility (expressways/arterials far out, collectors/locals closer in)
   * - Deduplicated per street name per viewport zone (never spams the same name on short OSM splits)
   * - Upright angle (never upside-down) with crisp white halo + screen-space AABB collision avoidance
   */
  private drawStreetNames(
    ctx: CanvasRenderingContext2D,
    net: ShirazNetwork,
    cam: CameraState,
    vw: number,
    vh: number
  ): void {
    const z = cam.zoom;
    if (z < 0.045) return;

    const pad = 80 / Math.max(0.05, z);
    const minX = cam.x - vw / (2 * z) - pad;
    const maxX = cam.x + vw / (2 * z) + pad;
    const minY = cam.y - vh / (2 * z) - pad;
    const maxY = cam.y + vh / (2 * z) + pad;

    type Cand = {
      name: string;
      sx: number;
      sy: number;
      angle: number;
      priority: number;
      fontSize: number;
      lenPx: number;
      color: string;
    };

    // Deduplicate same street name inside each screen tile, keeping the longest visible segment
    const bestByTile = new Map<string, Cand>();
    const cellW = 240;
    const cellH = 140;

    for (const e of Object.values(net.edges)) {
      const rawName = e.name?.trim();
      if (!rawName || !isEdgeVisible(net, e)) continue;
      // Avoid cluttering the whole map with generic unnamed "میدان" arc segments
      if (rawName === 'میدان' && z < 0.55) continue;

      const rc = e.roadClass;
      let minZoom = 0.5;
      let priority = 0;
      let fontSize = 9.5;
      let color = '#334155';

      if (rc === 'expressway' || rc === 'bypass') {
        minZoom = 0.045;
        priority = 3;
        fontSize = 11.5;
        color = '#0f172a';
      } else if (rc === 'arterial') {
        minZoom = 0.11;
        priority = 2;
        fontSize = 10.8;
        color = '#1e293b';
      } else if (rc === 'collector') {
        minZoom = 0.28;
        priority = 1;
        fontSize = 10.0;
        color = '#334155';
      } else if (rc === 'service') {
        minZoom = 0.52;
        priority = 0;
        fontSize = 9.2;
        color = '#0e7490';
      } else if (rc === 'ramp' || rc === 'ramp_off' || rc === 'ramp_on') {
        minZoom = 0.85;
        priority = 0;
        fontSize = 8.8;
        color = '#475569';
      }

      if (z < minZoom) continue;

      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      const mp = quadPoint(c.p0, c.p1, c.p2, 0.5);
      if (mp.x < minX || mp.x > maxX || mp.y < minY || mp.y > maxY) continue;

      const lenPx = c.length * z;
      const minLenPx = priority >= 2 ? 26 : 38;
      if (lenPx < minLenPx) continue;

      const sx = (mp.x - cam.x) * z + vw * 0.5;
      const sy = (mp.y - cam.y) * z + vh * 0.5;
      if (sx < -40 || sx > vw + 40 || sy < -20 || sy > vh + 20) continue;

      const tan = quadTangent(c.p0, c.p1, c.p2, 0.5);
      let angle = Math.atan2(tan.y, tan.x);
      // Keep Persian road labels strictly upright (never upside-down!)
      if (angle > Math.PI * 0.5) angle -= Math.PI;
      else if (angle < -Math.PI * 0.5) angle += Math.PI;

      const tileKey = `${rawName}|${Math.floor(sx / cellW)}_${Math.floor(sy / cellH)}`;
      const prev = bestByTile.get(tileKey);
      if (!prev || lenPx > prev.lenPx) {
        bestByTile.set(tileKey, { name: rawName, sx, sy, angle, priority, fontSize, lenPx, color });
      }
    }

    if (bestByTile.size === 0) return;

    const cands = Array.from(bestByTile.values()).sort(
      (a, b) => b.priority - a.priority || b.lenPx - a.lenPx
    );

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('direction' in ctx) (ctx as CanvasRenderingContext2D).direction = 'rtl';

    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const maxLabels = z < 0.25 ? 36 : 56;
    let drawn = 0;

    for (const cd of cands) {
      if (drawn >= maxLabels) break;
      ctx.font = `${cd.priority >= 2 ? 700 : 600} ${cd.fontSize}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(cd.name).width;
      const th = cd.fontSize + 4;
      // Approximate rotated bounding box in screen space for clean anti-overlap
      const cosA = Math.abs(Math.cos(cd.angle));
      const sinA = Math.abs(Math.sin(cd.angle));
      const bw = (tw + 10) * cosA + th * sinA;
      const bh = (tw + 10) * sinA + th * cosA;
      const box = {
        x1: cd.sx - bw * 0.5,
        y1: cd.sy - bh * 0.5,
        x2: cd.sx + bw * 0.5,
        y2: cd.sy + bh * 0.5,
      };
      const overlaps = placed.some(
        (p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)
      );
      if (overlaps) continue;
      placed.push(box);

      ctx.save();
      ctx.translate(cd.sx, cd.sy);
      ctx.rotate(cd.angle);
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = cd.priority >= 2 ? 3.8 : 3.2;
      ctx.strokeText(cd.name, 0, 0);
      ctx.fillStyle = cd.color;
      ctx.fillText(cd.name, 0, 0);
      ctx.restore();
      drawn++;
    }
    ctx.restore();
  }

  private drawLabels(ctx: CanvasRenderingContext2D, net: ShirazNetwork, cam: CameraState): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const labelScale = cam.zoom < 0.4 ? Math.min(4.8, 0.4 / Math.max(0.04, cam.zoom)) : 1;
    const clampedDpr = Math.min(window.devicePixelRatio || 1, 2);
    const halfW = (ctx.canvas.width / clampedDpr) * 0.65 / Math.max(0.02, cam.zoom);
    const halfH = (ctx.canvas.height / clampedDpr) * 0.65 / Math.max(0.02, cam.zoom);

    for (const lbl of net.labels) {
      if (lbl.kind === 'landmark' && cam.zoom < (net.autoLodEnabled ? 0.35 : 0.22)) continue;
      if (lbl.kind === 'district' && cam.zoom < 0.045) continue;
      if (Math.abs(lbl.x - cam.x) > halfW || Math.abs(lbl.y - cam.y) > halfH) continue;
      ctx.save();
      ctx.translate(lbl.x, lbl.y);
      if (lbl.angle) ctx.rotate(lbl.angle);
      const baseSz = lbl.size ?? 16;
      const sz = Math.min(baseSz * 3.5, Math.max(baseSz, baseSz * (cam.zoom < 0.35 ? Math.min(3.5, 0.35 / Math.max(0.04, cam.zoom)) : 1)));
      ctx.font = `${lbl.kind === 'district' ? '700' : '600'} ${sz}px Vazirmatn, sans-serif`;
      ctx.fillStyle =
        lbl.kind === 'mountain'
          ? 'rgba(255,255,255,0.85)'
          : lbl.kind === 'river'
          ? '#1b6d8a'
          : lbl.kind === 'landmark'
          ? '#2d5c1d'
          : 'rgba(42, 48, 52, 0.65)';
      ctx.lineWidth = Math.max(2.5, sz * 0.2);
      ctx.strokeStyle = lbl.kind === 'mountain' ? 'rgba(62,72,74,0.65)' : 'rgba(239,238,232,0.88)';
      ctx.strokeText(lbl.text, 0, 0);
      ctx.fillText(lbl.text, 0, 0);
      ctx.restore();
    }

    if (cam.zoom > 0.055) {
      for (const n of Object.values(net.nodes)) {
        if (!n.label) continue;
        if (cam.zoom < 0.12 && n.kind !== 'roundabout' && n.kind !== 'portal') continue;
        const offset = (n.kind === 'roundabout' ? (n.roundaboutRadius ?? 26) + 18 : 16) + 8 * labelScale;
        ctx.font = `${n.kind === 'portal' ? 700 : 700} ${11.5 * labelScale}px Vazirmatn, sans-serif`;
        const tw = ctx.measureText(n.label).width;
        const px = n.x;
        const py = n.y - offset;
        ctx.fillStyle = n.kind === 'portal' ? 'rgba(26, 30, 33, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        this.roundRect(ctx, px - tw / 2 - 5 * labelScale, py - 8.5 * labelScale, tw + 10 * labelScale, 17 * labelScale, 5 * labelScale);
        ctx.fill();
        ctx.fillStyle = n.kind === 'portal' ? '#ffffff' : '#1a1e21';
        ctx.fillText(n.label, px, py + 0.5);
      }
    }
    ctx.restore();
  }

  private drawInjectors(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { net, selectedInjectorId, timeSec } = state;
    const pulse = (Math.sin(timeSec * 4) + 1) * 0.5;
    for (const inj of Object.values(net.injectors)) {
      const e = net.edges[inj.edgeId];
      if (!e) continue;
      const curve = getEdgeCurve(e, net.nodes);
      if (!curve) continue;
      const p = quadPoint(curve.p0, curve.p1, curve.p2, inj.t);
      const isSel = selectedInjectorId === inj.id;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (inj.enabled) {
        ctx.beginPath();
        ctx.arc(0, 0, 12 + pulse * 8, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(37, 99, 235, ${0.4 - pulse * 0.3})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, isSel ? 12 : 9.5, 0, Math.PI * 2);
      ctx.fillStyle = inj.enabled ? '#2563eb' : '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 8px Vazirmatn, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(inj.ratePerHour / 10) * 10}`, 0, 0.5);
      ctx.restore();
    }
  }

  /** Tight, non-overlapping crisp selection highlights (NO giant halo covering roads!) */
  private drawSelectionOverlays(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { net, selectedEdgeId, hoveredEdgeId, selectedNodeId, hoveredNodeId, camera, tool } = state;
    const inv = 1 / Math.max(0.05, camera.zoom);

    for (const id of [hoveredEdgeId, selectedEdgeId]) {
      if (!id) continue;
      const e = net.edges[id];
      if (!e) continue;
      const curve = getEdgeCurve(e, net.nodes);
      if (!curve) continue;
      const isSel = id === selectedEdgeId;
      ctx.save();
      ctx.strokeStyle = isSel
        ? tool === 'geometry'
          ? 'rgba(37, 99, 235, 0.25)'
          : 'rgba(37, 99, 235, 0.45)'
        : 'rgba(84, 165, 184, 0.35)';
      ctx.lineWidth = getEdgeTotalWidth(e) + (isSel ? 4 : 2.5) * inv;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(curve.p0.x, curve.p0.y);
      ctx.quadraticCurveTo(curve.p1.x, curve.p1.y, curve.p2.x, curve.p2.y);
      ctx.stroke();

      if (isSel) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
        ctx.lineWidth = 1.2 * inv;
        ctx.setLineDash([5 * inv, 4 * inv]);
        ctx.beginPath();
        ctx.moveTo(curve.p0.x, curve.p0.y);
        ctx.lineTo(curve.p1.x, curve.p1.y);
        ctx.lineTo(curve.p2.x, curve.p2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(e.cx, e.cy, 4.8 * inv, 0, Math.PI * 2);
        ctx.fillStyle = '#2563eb';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5 * inv;
        ctx.stroke();
      }
      ctx.restore();
    }

    // In Precision Geometry CAD mode, hide the large node hover/selection ring completely —
    // drawPrecisionOverlays already renders crisp 4px junction pins & corner-fillet handles!
    if (tool === 'geometry') return;

    // Crisp constant-screen-pixel node ring matching junction / roundabout footprint
    for (const id of [hoveredNodeId, selectedNodeId]) {
      if (!id) continue;
      const n = net.nodes[id];
      if (!n) continue;
      const isSel = id === selectedNodeId;
      let rad = 12;
      if (n.kind === 'roundabout' || n.control === 'roundabout') {
        const R = n.roundaboutRadius ?? 26;
        const rw = (n.roundaboutLanes ?? 2) * 3.5 + 1.8;
        rad = R + rw + 2;
      } else {
        const inc = getIncidentEdges(net, n.id, 0);
        let maxW = 10;
        for (const ie of inc) maxW = Math.max(maxW, getEdgeTotalWidth(ie));
        rad = Math.min(20, maxW * 0.5 + 2.0);
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(n.x, n.y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = isSel ? '#5bc13d' : 'rgba(37, 99, 235, 0.72)';
      ctx.lineWidth = (isSel ? 2.2 : 1.5) * inv;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawEngineeringSeparators(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const groups = state.net.engineeringGroups;
    if (!groups || state.camera.zoom < 0.14) return;
    for (const g of Object.values(groups)) {
      if (g.elevation !== elev || !g.separatorPolygons.length) continue;
      for (const poly of g.separatorPolygons) {
        this.drawSeparatorPoly(ctx, poly, state.camera.zoom, 1.0);
      }
    }
  }

  private drawSeparatorPoly(
    ctx: CanvasRenderingContext2D,
    poly: EngineeringSeparatorPoly,
    zoom: number,
    alpha: number
  ): void {
    if (poly.points.length < 3 || poly.style === 'none') return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // Round the concrete separator nose cleanly into a subtle highway bullnose!
    ctx.beginPath();
    ctx.moveTo(poly.points[0].x, poly.points[0].y);
    for (let i = 1; i < poly.points.length; i++) {
      ctx.lineTo(poly.points[i].x, poly.points[i].y);
    }
    ctx.closePath();

    if (poly.style === 'boulevard_green') {
      ctx.fillStyle = '#9be07b';
      ctx.fill();
      ctx.strokeStyle = '#5c7c57';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(0.4, Math.min(0.9, 1.4 / Math.max(0.4, zoom)));
      ctx.stroke();

      // Subtle landscaped trees along the middle of the green separator if wide enough
      if (zoom > 0.35 && poly.width >= 2.6) {
        const half = Math.floor(poly.points.length / 2);
        const step = Math.max(2, Math.floor(half / 6));
        for (let i = 1; i < half - 1; i += step) {
          const a = poly.points[i];
          const b = poly.points[poly.points.length - 1 - i];
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          const r = Math.min(2.2, poly.width * 0.34);
          ctx.beginPath();
          ctx.arc(mx, my, r, 0, Math.PI * 2);
          ctx.fillStyle = '#4f9e31';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(mx - r * 0.2, my - r * 0.2, r * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = '#7ed357';
          ctx.fill();
        }
      }
    } else if (poly.style === 'concrete') {
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(0.4, Math.min(0.9, 1.4 / Math.max(0.4, zoom)));
      ctx.stroke();
      // Subtle barrier spine seam
      const half = Math.floor(poly.points.length / 2);
      ctx.beginPath();
      for (let i = 0; i < half; i++) {
        const a = poly.points[i];
        const b = poly.points[poly.points.length - 1 - i];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(0.3, Math.min(0.65, 1.2 / Math.max(0.5, zoom)));
      ctx.stroke();
    } else {
      // curbed_wide stone paver median
      ctx.fillStyle = '#e5e7eb';
      ctx.fill();
      ctx.strokeStyle = '#8b959e';
      ctx.lineWidth = Math.max(0.4, Math.min(0.9, 1.4 / Math.max(0.4, zoom)));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBuiltEngineeringDimensions(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const groups = state.net.engineeringGroups;
    if (!groups) return;
    const z = state.camera.zoom;
    const showAll = (state.view.showDimensions ?? true) && z > 0.25;
    const selEdge = state.selectedEdgeId ? state.net.edges[state.selectedEdgeId] : undefined;
    const hovEdge = state.hoveredEdgeId ? state.net.edges[state.hoveredEdgeId] : undefined;

    for (const g of Object.values(groups)) {
      const isFocused =
        selEdge?.engineeringGroupId === g.id ||
        hovEdge?.engineeringGroupId === g.id ||
        (state.selectedEdgeId !== null && g.mainEdgeIds.includes(state.selectedEdgeId));
      if (!showAll && !isFocused) continue;
      if (state.designPreview && state.designPreview.plan.seedEdgeId === g.seedEdgeId) continue;
      this.drawEngineeringDimensions(ctx, g.dimensions, z, isFocused ? 1.0 : 0.85);
    }
  }

  private drawDesignPreview(ctx: CanvasRenderingContext2D, preview: DesignPreview, zoom: number): void {
    if (preview.kind === 'service_road') {
      const { plan } = preview;
      if (!plan.spine) return;

      // 1) Highlight main corridor spine
      ctx.save();
      ctx.strokeStyle = 'rgba(15, 118, 110, 0.35)';
      ctx.lineWidth = plan.spine.maxMainWidth + 5;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      const s0 = plan.spine.samples[0];
      ctx.moveTo(s0.x, s0.y);
      for (let i = 1; i < plan.spine.samples.length; i++) {
        ctx.lineTo(plan.spine.samples[i].x, plan.spine.samples[i].y);
      }
      ctx.stroke();
      ctx.restore();

      if (!plan.valid) return;

      // 2) Draw physical separator island(s) + 2-PASS SEAMLESS continuous roadway (ZERO round-cap seams!)
      for (const sp of plan.sides) {
        if (sp.separatorPolygons?.length) {
          for (const poly of sp.separatorPolygons) {
            this.drawSeparatorPoly(ctx, poly, zoom, 0.92);
          }
        } else if (sp.separatorPolygon) {
          this.drawSeparatorPoly(ctx, sp.separatorPolygon, zoom, 0.92);
        }

        const smoothRamps = sp.accessPlans.filter((r) => r.spec.openingMode !== 'barrier_cut');
        const barrierCuts = sp.accessPlans.filter((r) => r.spec.openingMode === 'barrier_cut');
        const smoothstep = (x: number) => {
          const t = Math.max(0, Math.min(1, x));
          return t * t * (3 - 2 * t);
        };
        const buildRampRibbon = (r: (typeof smoothRamps)[number]) => {
          if (!plan.spine) return null;
          const mS = r.spec.mainStation;
          const svS = r.spec.serviceStation;
          const mainHalf = plan.spine.maxMainWidth * 0.5;
          const sepW = plan.spec.separatorWidth;
          const rw = Math.max(1.0, (r.lanesForward + r.lanesBackward) * r.laneWidth);
          const mode = r.spec.openingMode ?? 'smooth_curve';
          const isEndJoin = Math.abs(svS - sp.sSvcStart) < 2.0 || Math.abs(svS - sp.sSvcEnd) < 2.0;
          // Respect user's EXACT ramp width `rw` — freely narrower OR wider than `svcW` (never clamped to `svcW`!)
          const endTargetW = rw;
          const steps = 28;
          const innerPts: Point2D[] = [];
          const outerPts: Point2D[] = [];
          const centerPts: Point2D[] = [];
          const innerOpenPts: Point2D[] = [];
          const innerSolidCurbPts: Point2D[] = [];
          const outerCurbPts: Point2D[] = [];

          if (mode === 'straight_diagonal') {
            // Exact straight diagonal opening:
            //   - Main-road side (`mOut`, `mIn`): BOTH endpoints sit 100.00% FLUSH on `mainHalf` (opening width = `rw`!)
            //   - Service-road side:
            //       * End join: `svIn` sits flush on service inner curb (`mainHalf + sepW`), `svOut` uses exact `rw`
            //                   (when `rw === svcW` — the default! — it matches BOTH curbs flush!)
            //       * Mid-block: `svOut` & `svIn` sit flush on service inner curb (`mainHalf + sepW`) as a parallel band!
            const dir = svS >= mS ? 1 : -1;
            const totalLenS = plan.spine.totalLength;
            const clampS = (v: number) => Math.max(0, Math.min(totalLenS, v));
            const mOutS = clampS(mS);
            const rawMInS = clampS(mS + dir * rw);
            const mInS = isEndJoin
              ? dir > 0
                ? Math.min(clampS(svS - 0.5), rawMInS)
                : Math.max(clampS(svS + 0.5), rawMInS)
              : rawMInS;
            const svOutS = clampS(svS);
            const svInS = isEndJoin ? clampS(svS) : clampS(svS + dir * rw);
            const svOutLat = isEndJoin ? mainHalf + sepW + rw : mainHalf + sepW;
            const svInLat = mainHalf + sepW;

            // Open dashed white line right along main-road curb between `mOut` and `mIn`!
            for (let k = 0; k <= 8; k++) {
              const f = k / 8;
              const sPt = sampleSpineAt(plan.spine, mOutS + (mInS - mOutS) * f);
              innerOpenPts.push({ x: sPt.x + sPt.nx * sp.side * mainHalf, y: sPt.y + sPt.ny * sp.side * mainHalf });
            }
            for (let i = 0; i <= steps; i++) {
              const t = i / steps;
              const sInPt = sampleSpineAt(plan.spine, mInS + (svInS - mInS) * t);
              const sOutPt = sampleSpineAt(plan.spine, mOutS + (svOutS - mOutS) * t);
              const innerLat = mainHalf + (svInLat - mainHalf) * t;
              const outerLat = mainHalf + (svOutLat - mainHalf) * t;
              const pi = { x: sInPt.x + sInPt.nx * sp.side * innerLat, y: sInPt.y + sInPt.ny * sp.side * innerLat };
              const po = { x: sOutPt.x + sOutPt.nx * sp.side * outerLat, y: sOutPt.y + sOutPt.ny * sp.side * outerLat };
              innerPts.push(pi);
              outerPts.push(po);
              innerSolidCurbPts.push({
                x: sInPt.x + sInPt.nx * sp.side * (innerLat - (isEndJoin ? 0.45 * t : 0)),
                y: sInPt.y + sInPt.ny * sp.side * (innerLat - (isEndJoin ? 0.45 * t : 0)),
              });
              outerCurbPts.push({
                x: sOutPt.x + sOutPt.nx * sp.side * (outerLat + (isEndJoin ? 0.45 * t : 0)),
                y: sOutPt.y + sOutPt.ny * sp.side * (outerLat + (isEndJoin ? 0.45 * t : 0)),
              });
              centerPts.push({ x: (pi.x + po.x) * 0.5, y: (pi.y + po.y) * 0.5 });
            }
            const travelCenter = r.spec.kind === 'entry' ? [...centerPts].reverse() : centerPts;
            return { innerPts, outerPts, innerOpenPts, innerSolidCurbPts, outerCurbPts, centerPts, travelCenter, goreT: 0.0 };
          }

          if (mode === 'parallel_taper') {
            // Long parallel deceleration/acceleration lane (t = 0..0.46, full width `rw`) -> smooth dive into service road!
            const goreT = 0.46;
            for (let i = 0; i <= steps; i++) {
              const t = i / steps;
              const s = mS + (svS - mS) * t;
              const sPt = sampleSpineAt(plan.spine, s);
              let innerLat: number;
              let outerLat: number;
              if (t <= goreT) {
                const u = smoothstep(t / 0.14);
                innerLat = mainHalf;
                outerLat = mainHalf + rw * Math.max(0.15, u);
              } else {
                const u = smoothstep((t - goreT) / Math.max(0.01, 1 - goreT));
                innerLat = mainHalf + sepW * u;
                const wLerp = rw + (endTargetW - rw) * u;
                outerLat = innerLat + wLerp;
              }
              const pi = { x: sPt.x + sPt.nx * sp.side * innerLat, y: sPt.y + sPt.ny * sp.side * innerLat };
              const po = { x: sPt.x + sPt.nx * sp.side * outerLat, y: sPt.y + sPt.ny * sp.side * outerLat };
              innerPts.push(pi);
              outerPts.push(po);
              if (t < goreT) {
                innerOpenPts.push(pi);
              } else {
                if (innerSolidCurbPts.length === 0) {
                  innerOpenPts.push(pi);
                }
                innerSolidCurbPts.push({ x: sPt.x + sPt.nx * sp.side * (innerLat - 0.45), y: sPt.y + sPt.ny * sp.side * (innerLat - 0.45) });
              }
              outerCurbPts.push({ x: sPt.x + sPt.nx * sp.side * (outerLat + 0.45), y: sPt.y + sPt.ny * sp.side * (outerLat + 0.45) });
              centerPts.push({ x: (pi.x + po.x) * 0.5, y: (pi.y + po.y) * 0.5 });
            }
            const travelCenter = r.spec.kind === 'entry' ? [...centerPts].reverse() : centerPts;
            return { innerPts, outerPts, innerOpenPts, innerSolidCurbPts, outerCurbPts, centerPts, travelCenter, goreT };
          }

          // 'smooth_curve' — Real AASHTO / نشریه ۴۱۵ open-throat smooth S-curve using EXACT user `rw` (freely narrower OR wider than service road!)
          const totalFlare = sepW + rw;
          const openTargetW = rw;
          let goreT = 0.35;
          if (totalFlare > 0.5) {
            for (let g = 1; g <= 40; g++) {
              const cand = g / 40;
              if (totalFlare * smoothstep(cand) >= openTargetW) {
                goreT = Math.max(0.18, Math.min(0.62, cand));
                break;
              }
            }
          }
          const smoothOuterW = rw;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const s = mS + (svS - mS) * t;
            const sPt = sampleSpineAt(plan.spine, s);
            const inSolid = t >= goreT;
            const uIn = inSolid ? (t - goreT) / Math.max(0.01, 1 - goreT) : 0;
            const innerLat = mainHalf + sepW * (inSolid ? smoothstep(uIn) : 0);
            const outerLat = mainHalf + (sepW + smoothOuterW) * smoothstep(t);
            const pi = { x: sPt.x + sPt.nx * sp.side * innerLat, y: sPt.y + sPt.ny * sp.side * innerLat };
            const po = { x: sPt.x + sPt.nx * sp.side * outerLat, y: sPt.y + sPt.ny * sp.side * outerLat };
            innerPts.push(pi);
            outerPts.push(po);
            if (!inSolid) {
              innerOpenPts.push(pi);
            } else {
              if (innerSolidCurbPts.length === 0) {
                const sGore = mS + (svS - mS) * goreT;
                const gPt = sampleSpineAt(plan.spine, sGore);
                const gIn = { x: gPt.x + gPt.nx * sp.side * mainHalf, y: gPt.y + gPt.ny * sp.side * mainHalf };
                innerOpenPts.push(gIn);
                innerSolidCurbPts.push({
                  x: gPt.x + gPt.nx * sp.side * (mainHalf - 0.45),
                  y: gPt.y + gPt.ny * sp.side * (mainHalf - 0.45),
                });
              }
              innerSolidCurbPts.push({
                x: sPt.x + sPt.nx * sp.side * (innerLat - 0.45),
                y: sPt.y + sPt.ny * sp.side * (innerLat - 0.45),
              });
            }
            outerCurbPts.push({
              x: sPt.x + sPt.nx * sp.side * (outerLat + 0.45),
              y: sPt.y + sPt.ny * sp.side * (outerLat + 0.45),
            });
            centerPts.push({ x: (pi.x + po.x) * 0.5, y: (pi.y + po.y) * 0.5 });
          }
          // Order centerline in actual travel direction (exit: main->svc, entry: svc->main)
          const travelCenter = r.spec.kind === 'entry' ? [...centerPts].reverse() : centerPts;
          return { innerPts, outerPts, innerOpenPts, innerSolidCurbPts, outerCurbPts, centerPts, travelCenter, goreT };
        };
        const ribbons = smoothRamps.map((r) => ({ r, rib: buildRampRibbon(r) }));

        // PASS 1: Unified dark curb casing for service road (butt caps = NO cross seams!)
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        for (const seg of sp.serviceSegments) {
          const totalW = (seg.lanesForward + seg.lanesBackward) * seg.laneWidth;
          ctx.strokeStyle = '#0f766e';
          ctx.lineWidth = totalW + 1.8;
          ctx.beginPath();
          ctx.moveTo(seg.p0.x, seg.p0.y);
          ctx.quadraticCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
          ctx.stroke();
        }
        ctx.restore();

        // PASS 2: Unified continuous asphalt fill for service road + variable-width tangent ramp ribbons!
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        for (const seg of sp.serviceSegments) {
          const totalW = (seg.lanesForward + seg.lanesBackward) * seg.laneWidth;
          ctx.strokeStyle = '#ecfeff';
          ctx.lineWidth = totalW;
          ctx.beginPath();
          ctx.moveTo(seg.p0.x, seg.p0.y);
          ctx.quadraticCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
          ctx.stroke();
        }
        for (const { r, rib } of ribbons) {
          if (!rib) continue;
          const fillCol = r.blocked
            ? 'rgba(254, 226, 226, 0.92)'
            : r.spec.kind === 'exit'
            ? '#ffedd5'
            : r.spec.kind === 'entry'
            ? '#e0f2fe'
            : '#ede9fe';
          // High-contrast distinct colors for INNER vs OUTER ramp edges so connection geometry is crystal clear!
          const innerCol = r.blocked
            ? '#991b1b'
            : r.spec.kind === 'exit'
            ? '#b91c1c' // Exit inner edge (main/separator side): crimson red
            : r.spec.kind === 'entry'
            ? '#1d4ed8' // Entry inner edge (main/separator side): royal blue
            : '#5b21b6';
          const outerCol = r.blocked
            ? '#dc2626'
            : r.spec.kind === 'exit'
            ? '#ea580c' // Exit outer edge: bright amber-orange
            : r.spec.kind === 'entry'
            ? '#0284c7' // Entry outer edge: bright sky-blue
            : '#7c3aed';
          // Draw flush seamless asphalt polygon (NO overhang, NO spike, NO cross seam!)
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          ctx.moveTo(rib.innerPts[0].x, rib.innerPts[0].y);
          for (let k = 1; k < rib.innerPts.length; k++) ctx.lineTo(rib.innerPts[k].x, rib.innerPts[k].y);
          for (let k = rib.outerPts.length - 1; k >= 0; k--) ctx.lineTo(rib.outerPts[k].x, rib.outerPts[k].y);
          ctx.closePath();
          ctx.fill();
          // High-contrast OUTER ramp curb runs smoothly from main-road edge -> service-road outer edge!
          ctx.lineWidth = 1.05;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (r.blocked) ctx.setLineDash([5, 4]);
          ctx.strokeStyle = outerCol;
          ctx.beginPath();
          ctx.moveTo(rib.outerCurbPts[0].x, rib.outerCurbPts[0].y);
          for (let k = 1; k < rib.outerCurbPts.length; k++) ctx.lineTo(rib.outerCurbPts[k].x, rib.outerCurbPts[k].y);
          ctx.stroke();
          // INNER opening (0 -> goreT): dashed WHITE open deceleration/acceleration lane (cars enter freely!)
          if (!r.blocked && rib.innerOpenPts.length >= 2) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.85;
            ctx.setLineDash([2.8, 2.2]);
            ctx.beginPath();
            ctx.moveTo(rib.innerOpenPts[0].x, rib.innerOpenPts[0].y);
            for (let k = 1; k < rib.innerOpenPts.length; k++) ctx.lineTo(rib.innerOpenPts[k].x, rib.innerOpenPts[k].y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          // INNER solid curb (goreT -> 1.0): starts ONLY after opening reaches FULL rampWidth (gore nose!)
          if (rib.innerSolidCurbPts.length >= 2) {
            ctx.strokeStyle = innerCol;
            ctx.lineWidth = 1.05;
            if (r.blocked) ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(rib.innerSolidCurbPts[0].x, rib.innerSolidCurbPts[0].y);
            for (let k = 1; k < rib.innerSolidCurbPts.length; k++) {
              ctx.lineTo(rib.innerSolidCurbPts[k].x, rib.innerSolidCurbPts[k].y);
            }
            ctx.stroke();
          }
          ctx.setLineDash([]);
        }
        ctx.restore();

        // PASS 3: Smooth lane stripes, ramp edge taper guide & crisp gore chevron wedge!
        for (const seg of sp.serviceSegments) {
          const totalW = (seg.lanesForward + seg.lanesBackward) * seg.laneWidth;
          ctx.save();
          const totalLanes = seg.lanesForward + seg.lanesBackward;
          if (totalLanes > 1) {
            ctx.strokeStyle = '#0891b2';
            ctx.lineWidth = 0.45;
            ctx.setLineDash([5, 5]);
            for (let l = 1; l < totalLanes; l++) {
              const off = -totalW * 0.5 + l * seg.laneWidth;
              ctx.beginPath();
              for (let k = 0; k <= 14; k++) {
                const t = k / 14;
                const p = quadPoint(seg.p0, seg.p1, seg.p2, t);
                const tan = quadTangent(seg.p0, seg.p1, seg.p2, t);
                const n = rightNormal(tan.x, tan.y);
                const px = p.x + n.x * off;
                const py = p.y + n.y * off;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.stroke();
            }
            ctx.setLineDash([]);
          }
          const mp = quadPoint(seg.p0, seg.p1, seg.p2, 0.5);
          const mt = quadTangent(seg.p0, seg.p1, seg.p2, 0.5);
          this.drawArrowMark(ctx, mp.x, mp.y, Math.atan2(mt.y, mt.x), '#0e7490', Math.min(2.6, 5.5 / Math.max(0.45, zoom)));
          ctx.restore();
        }

        for (const r of barrierCuts) {
          const rw = (r.lanesForward + r.lanesBackward) * r.laneWidth;
          const borderCol = r.blocked ? '#dc2626' : '#7c3aed';
          const fillCol = r.blocked ? 'rgba(254, 226, 226, 0.9)' : '#f5f3ff';
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.strokeStyle = fillCol;
          ctx.lineWidth = rw;
          ctx.beginPath();
          ctx.moveTo(r.p0.x, r.p0.y);
          ctx.lineTo(r.p2.x, r.p2.y);
          ctx.stroke();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = Math.max(0.45, 1.3 / Math.max(0.35, zoom));
          ctx.setLineDash([2.2, 1.8]);
          ctx.beginPath();
          ctx.moveTo(r.p0.x, r.p0.y);
          ctx.lineTo(r.p2.x, r.p2.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        for (const { r, rib } of ribbons) {
          if (!rib) continue;
          const borderCol = r.blocked ? '#dc2626' : r.spec.kind === 'exit' ? '#c2410c' : r.spec.kind === 'entry' ? '#0369a1' : '#7c3aed';
          ctx.save();
          // Subtle dashed centerline guide along the ribbon (dead-center from main curb to service road!)
          ctx.strokeStyle = borderCol;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = Math.max(0.35, 0.85 / Math.max(0.4, zoom));
          ctx.setLineDash([3.2, 2.8]);
          ctx.beginPath();
          const cStart = Math.max(1, Math.floor(rib.centerPts.length * Math.max(0.18, rib.goreT * 0.55)));
          ctx.moveTo(rib.centerPts[cStart].x, rib.centerPts[cStart].y);
          for (let k = cStart + 1; k < rib.centerPts.length; k++) ctx.lineTo(rib.centerPts[k].x, rib.centerPts[k].y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          // Crisp directional arrow along `travelCenter`, well clear of the center drag handle!
          if (!r.blocked && rib.travelCenter.length >= 6) {
            const arrIdx = Math.floor(rib.travelCenter.length * 0.7);
            const mp = rib.travelCenter[arrIdx];
            const mNext = rib.travelCenter[Math.min(rib.travelCenter.length - 1, arrIdx + 1)];
            this.drawArrowMark(ctx, mp.x, mp.y, Math.atan2(mNext.y - mp.y, mNext.x - mp.x), borderCol, Math.min(2.2, 4.6 / Math.max(0.45, zoom)));
          }
          ctx.restore();
        }

        // PASS 4: Clean micro grab handles (sleek & unobtrusive so the road looks like a real CAD plan!)
        for (const r of sp.accessPlans) {
          const borderCol = r.blocked ? '#dc2626' : r.spec.kind === 'exit' ? '#c2410c' : r.spec.kind === 'entry' ? '#0369a1' : '#7c3aed';
          const ribMatch = ribbons.find((x) => x.r.spec.id === r.spec.id)?.rib;
          const midHandle =
            ribMatch && ribMatch.centerPts.length >= 3
              ? ribMatch.centerPts[Math.floor(ribMatch.centerPts.length * 0.5)]
              : r.curveSamples && r.curveSamples.length >= 3
              ? r.curveSamples[Math.floor(r.curveSamples.length * 0.5)]
              : { x: (r.p0.x + r.p2.x) * 0.5, y: (r.p0.y + r.p2.y) * 0.5 };
          const endPins =
            ribMatch && ribMatch.centerPts.length >= 2
              ? [ribMatch.centerPts[0], ribMatch.centerPts[ribMatch.centerPts.length - 1]]
              : [r.p0, r.p2];
          ctx.save();
          const dotR = Math.min(2.2, 3.3 / Math.max(0.45, zoom));
          for (const endPt of endPins) {
            ctx.beginPath();
            ctx.arc(endPt.x, endPt.y, dotR, 0, Math.PI * 2);
            ctx.fillStyle = borderCol;
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = dotR * 0.42;
            ctx.stroke();
          }
          const mhR = Math.min(3.2, 4.6 / Math.max(0.45, zoom));
          ctx.beginPath();
          ctx.arc(midHandle.x, midHandle.y, mhR, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.fill();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = mhR * 0.34;
          ctx.stroke();
          ctx.fillStyle = borderCol;
          ctx.beginPath();
          ctx.moveTo(midHandle.x, midHandle.y - mhR * 0.44);
          ctx.lineTo(midHandle.x + mhR * 0.44, midHandle.y);
          ctx.lineTo(midHandle.x, midHandle.y + mhR * 0.44);
          ctx.lineTo(midHandle.x - mhR * 0.44, midHandle.y);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // Highlight crossed intersections prominently with amber hazard diamonds!
      const invPin = 1 / Math.max(0.3, Math.min(2.2, zoom));
      for (const cj of plan.crossedJunctions ?? []) {
        ctx.save();
        ctx.translate(cj.x, cj.y);
        const s = 11 * invPin;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.26)';
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 2.0 * invPin;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.25);
        ctx.lineTo(s * 1.25, 0);
        ctx.lineTo(0, s * 1.25);
        ctx.lineTo(-s * 1.25, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.font = `800 ${11 * invPin}px Vazirmatn, sans-serif`;
        ctx.fillStyle = '#92400e';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', 0, 0.5 * invPin);
        ctx.restore();
      }

      // Prominent start / end anchor pins for Service Road — badge offset OPPOSITE the service road so it NEVER covers ramps!
      const spineRef = plan.spine;
      const oppSide = -(plan.sides[0]?.side ?? 1);
      for (const pin of [
        plan.startWorld ? { pt: plan.startWorld, s: plan.sOffStart ?? 0, col: '#16a34a', lbl: 'شروع کندرو' } : null,
        plan.endWorld ? { pt: plan.endWorld, s: plan.sOnEnd ?? spineRef.totalLength, col: '#4f46e5', lbl: 'پایان کندرو' } : null,
      ]) {
        if (!pin) continue;
        const spPin = sampleSpineAt(spineRef, pin.s);
        const bx = pin.pt.x + spPin.nx * oppSide * (spineRef.maxMainWidth * 0.5 + 16 * invPin);
        const by = pin.pt.y + spPin.ny * oppSide * (spineRef.maxMainWidth * 0.5 + 16 * invPin);
        ctx.save();
        ctx.strokeStyle = pin.col;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.4 * invPin;
        ctx.setLineDash([2.5 * invPin, 2.5 * invPin]);
        ctx.beginPath();
        ctx.moveTo(pin.pt.x, pin.pt.y);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(pin.pt.x, pin.pt.y, 4.8 * invPin, 0, Math.PI * 2);
        ctx.fillStyle = pin.col;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6 * invPin;
        ctx.stroke();
        ctx.font = `700 ${9.2 * invPin}px Vazirmatn, sans-serif`;
        const tw = ctx.measureText(pin.lbl).width;
        ctx.fillStyle = pin.col;
        this.roundRect(ctx, bx - tw * 0.5 - 4 * invPin, by - 7 * invPin, tw + 8 * invPin, 14 * invPin, 3.5 * invPin);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pin.lbl, bx, by);
        ctx.restore();
      }

      // 3) Crisp CAD dimension lines with exact meter measurements & zero pill overlap!
      this.drawEngineeringDimensions(ctx, plan.dimensions, zoom, 1.0);
      return;
    }

    // Bypass live CAD preview
    const { plan } = preview;
    if (!plan.spine || !plan.valid) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(67, 56, 202, 0.28)';
    ctx.lineWidth = plan.spine.maxMainWidth + 5;
    ctx.beginPath();
    ctx.moveTo(plan.spine.samples[0].x, plan.spine.samples[0].y);
    for (let i = 1; i < plan.spine.samples.length; i++) {
      ctx.lineTo(plan.spine.samples[i].x, plan.spine.samples[i].y);
    }
    ctx.stroke();

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#312e81';
    ctx.lineWidth = plan.bypassWidth + 2.4;
    ctx.beginPath();
    ctx.moveTo(plan.p0.x, plan.p0.y);
    ctx.quadraticCurveTo(plan.p1.x, plan.p1.y, plan.p2.x, plan.p2.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224, 231, 255, 0.92)';
    ctx.lineWidth = plan.bypassWidth;
    ctx.stroke();
    ctx.strokeStyle = '#4338ca';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([7, 7]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Prominent start / end connection pins
    const invPin = 1 / Math.max(0.3, Math.min(2.2, zoom));
    for (const pin of [
      { pt: plan.startWorld, col: '#16a34a', lbl: 'شروع' },
      { pt: plan.endWorld, col: '#4f46e5', lbl: 'پایان' },
    ]) {
      ctx.beginPath();
      ctx.arc(pin.pt.x, pin.pt.y, 7 * invPin, 0, Math.PI * 2);
      ctx.fillStyle = pin.col;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * invPin;
      ctx.stroke();
      ctx.font = `700 ${9.5 * invPin}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(pin.lbl).width;
      ctx.fillStyle = pin.col;
      this.roundRect(ctx, pin.pt.x - tw * 0.5 - 4 * invPin, pin.pt.y - 22 * invPin, tw + 8 * invPin, 14 * invPin, 3.5 * invPin);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.lbl, pin.pt.x, pin.pt.y - 15 * invPin);
    }
    ctx.restore();

    this.drawEngineeringDimensions(ctx, plan.dimensions, zoom, 1.0);
  }

  /** Renders live interactive two-point median cut / override highlight ribbon & meter pins */
  private drawServicePickPreview(
    ctx: CanvasRenderingContext2D,
    preview: { pt1: Point2D; pt2?: Point2D; label: string; color: string; isCut?: boolean },
    zoom: number
  ): void {
    const inv = 1 / Math.max(0.28, Math.min(2.6, zoom));
    ctx.save();
    if (preview.pt2) {
      ctx.strokeStyle = preview.color;
      ctx.lineWidth = (preview.isCut ? 7.5 : 5.0) * inv;
      ctx.globalAlpha = preview.isCut ? 0.38 : 0.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(preview.pt1.x, preview.pt1.y);
      ctx.lineTo(preview.pt2.x, preview.pt2.y);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.setLineDash([7 * inv, 4 * inv]);
      ctx.lineWidth = 2.0 * inv;
      ctx.beginPath();
      ctx.moveTo(preview.pt1.x, preview.pt1.y);
      ctx.lineTo(preview.pt2.x, preview.pt2.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const pt of [preview.pt1, preview.pt2].filter((p): p is Point2D => Boolean(p))) {
      ctx.fillStyle = preview.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * inv;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5.5 * inv, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const lx = preview.pt2 ? (preview.pt1.x + preview.pt2.x) * 0.5 : preview.pt1.x;
    const ly = (preview.pt2 ? (preview.pt1.y + preview.pt2.y) * 0.5 : preview.pt1.y) - 20 * inv;
    ctx.font = `800 ${10.5 * inv}px Vazirmatn, sans-serif`;
    const tw = ctx.measureText(preview.label).width;
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = preview.color;
    ctx.lineWidth = 1.6 * inv;
    this.roundRect(ctx, lx - tw * 0.5 - 7 * inv, ly - 9.5 * inv, tw + 14 * inv, 19 * inv, 5 * inv);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = preview.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(preview.label, lx, ly + 0.5 * inv);
    ctx.restore();
  }

  private drawDrawingPolygonPreview(
    ctx: CanvasRenderingContext2D,
    net: ShirazNetwork,
    prev: { buildingId: string; cursorWorld?: Point2D },
    zoom: number
  ): void {
    const b = net.buildings?.[prev.buildingId];
    if (!b) return;
    const pts = b.polygonPoints ?? [];
    const inv = 1 / Math.max(0.25, zoom);
    const livePts = prev.cursorWorld ? [...pts, prev.cursorWorld] : pts;
    if (livePts.length === 0) return;

    ctx.save();
    if (livePts.length >= 3) {
      ctx.fillStyle = "rgba(79, 70, 229, 0.14)";
      ctx.beginPath();
      livePts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }
    if (pts.length >= 2) {
      ctx.strokeStyle = "#4338ca";
      ctx.lineWidth = 2.2 * inv;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    if (prev.cursorWorld && pts.length >= 1) {
      ctx.strokeStyle = "#6366f1";
      ctx.lineWidth = 1.8 * inv;
      ctx.setLineDash([6 * inv, 4 * inv]);
      ctx.beginPath();
      ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.lineTo(prev.cursorWorld.x, prev.cursorWorld.y);
      if (pts.length >= 2) ctx.lineTo(pts[0].x, pts[0].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    pts.forEach((p, idx) => {
      ctx.fillStyle = idx === 0 ? "#10b981" : "#4338ca";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.2 * inv, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2 * inv;
      ctx.stroke();
      ctx.fillStyle = "#1e1b4b";
      ctx.font = `800 ${7.5 * inv}px Vazirmatn, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(String(idx + 1), p.x, p.y - 7 * inv);
    });
    if (prev.cursorWorld && livePts.length >= 3) {
      const area = computePolygonAreaM2(livePts);
      ctx.fillStyle = "#312e81";
      ctx.font = `800 ${8 * inv}px Vazirmatn, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(`≈ ${area} m²`, prev.cursorWorld.x + 8 * inv, prev.cursorWorld.y - 6 * inv);
    }
    ctx.restore();
  }

  private drawMedianPickPreview(
    ctx: CanvasRenderingContext2D,
    net: ShirazNetwork,
    pick: MedianPickPreview,
    zoom: number
  ): void {
    const edge = net.edges[pick.edgeId];
    const curve = edge ? getEdgeCurve(edge, net.nodes) : null;
    if (!edge || !curve) return;
    const div = getEdgeDividerOffset(edge);
    const medW = Math.max(2.4, getEdgeMedianGap(edge) + 1.2);
    const inv = 1 / Math.max(0.35, Math.min(2.2, zoom));

    const ptAtS = (sVal: number) => {
      const s = Math.max(0, Math.min(curve.length, sVal));
      const t = sToT(curve, s);
      const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
      const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
      const n = rightNormal(tan.x, tan.y);
      return { x: p.x + n.x * div, y: p.y + n.y * div, s };
    };

    if (pick.endM !== undefined && Math.abs(pick.endM - pick.startM) > 1) {
      const s0 = Math.max(0, Math.min(curve.length, Math.min(pick.startM, pick.endM)));
      const s1 = Math.max(0, Math.min(curve.length, Math.max(pick.startM, pick.endM)));
      const steps = Math.max(4, Math.round((s1 - s0) / 8));
      const ribColor =
        pick.kind === 'road_cut'
          ? 'rgba(220, 38, 38, 0.36)'
          : pick.kind === 'width_override'
          ? 'rgba(5, 150, 105, 0.38)'
          : 'rgba(37, 99, 235, 0.35)';
      ctx.save();
      ctx.strokeStyle = ribColor;
      ctx.lineWidth = pick.kind === 'median_cut' || !pick.kind ? medW + 2.2 : getEdgeTotalWidth(edge) + 2.4;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const pt = ptAtS(s0 + (i / steps) * (s1 - s0));
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = Math.max(0.7, 2.0 * inv);
      ctx.setLineDash([5 * inv, 4 * inv]);
      ctx.stroke();
      ctx.restore();

      const pMid = ptAtS((s0 + s1) * 0.5);
      const lbl = `طول بازه: ${Math.round(s1 - s0)}m`;
      ctx.save();
      ctx.font = `700 ${10 * inv}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(lbl).width;
      ctx.fillStyle = '#1d4ed8';
      this.roundRect(ctx, pMid.x - tw * 0.5 - 6 * inv, pMid.y - 26 * inv, tw + 12 * inv, 16 * inv, 4 * inv);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, pMid.x, pMid.y - 18 * inv);
      ctx.restore();
    }

    const pins: Array<{ s: number; col: string; lbl: string }> = [
      { s: pick.startM, col: '#16a34a', lbl: `نقطه ۱ (${Math.round(pick.startM)}m)` },
    ];
    if (pick.endM !== undefined) {
      pins.push({ s: pick.endM, col: '#2563eb', lbl: `نقطه ۲ (${Math.round(pick.endM)}m)` });
    }
    for (const pin of pins) {
      const p = ptAtS(pin.s);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6.5 * inv, 0, Math.PI * 2);
      ctx.fillStyle = pin.col;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * inv;
      ctx.stroke();
      ctx.font = `700 ${9.2 * inv}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(pin.lbl).width;
      ctx.fillStyle = pin.col;
      this.roundRect(ctx, p.x - tw * 0.5 - 5 * inv, p.y + 10 * inv, tw + 10 * inv, 15 * inv, 3.5 * inv);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.lbl, p.x, p.y + 17.5 * inv);
      ctx.restore();
    }
  }

  /** Renders crisp architectural/CAD dimension lines with perpendicular ticks, arrows & exact meter pills */
  private drawEngineeringDimensions(
    ctx: CanvasRenderingContext2D,
    dims: EngineeringDimension[],
    zoom: number,
    alpha: number
  ): void {
    if (!dims.length) return;
    const inv = 1 / Math.max(0.28, Math.min(2.6, zoom));
    const lineW = 1.25 * inv;
    const arrowLen = 6.2 * inv;
    const arrowW = 2.8 * inv;
    const tickLen = 5.0 * inv;
    const fontSize = Math.round(10.5 * inv * 10) / 10;

    ctx.save();
    ctx.globalAlpha = alpha;
    const placedRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const d of dims) {
      const dx = d.p2.x - d.p1.x;
      const dy = d.p2.y - d.p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.25) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;

      // Extension ticks at both ends
      ctx.strokeStyle = d.color;
      ctx.lineWidth = lineW * 0.85;
      ctx.beginPath();
      ctx.moveTo(d.p1.x - nx * tickLen, d.p1.y - ny * tickLen);
      ctx.lineTo(d.p1.x + nx * tickLen, d.p1.y + ny * tickLen);
      ctx.moveTo(d.p2.x - nx * tickLen, d.p2.y - ny * tickLen);
      ctx.lineTo(d.p2.x + nx * tickLen, d.p2.y + ny * tickLen);
      ctx.stroke();

      // Main dimension span line
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(d.p1.x, d.p1.y);
      ctx.lineTo(d.p2.x, d.p2.y);
      ctx.stroke();

      // Arrowheads (drawn outward when gap is very tight so ticks never swallow the arrows)
      const dir = len > arrowLen * 2.5 ? 1 : -1;
      ctx.fillStyle = d.color;
      const drawHead = (px: number, py: number, vx: number, vy: number) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + vx * arrowLen + -vy * arrowW, py + vy * arrowLen + vx * arrowW);
        ctx.lineTo(px + vx * arrowLen - -vy * arrowW, py + vy * arrowLen - vx * arrowW);
        ctx.closePath();
        ctx.fill();
      };
      drawHead(d.p1.x, d.p1.y, ux * dir, uy * dir);
      drawHead(d.p2.x, d.p2.y, -ux * dir, -uy * dir);

      // Pill badge with 2D bounding-box anti-overlap placement (LTR-isolated sublabel avoids RTL flipped parens!)
      const mx = (d.p1.x + d.p2.x) * 0.5;
      const my = (d.p1.y + d.p2.y) * 0.5;
      const text = d.sublabel ? `${d.label}  ·  \u2066${d.sublabel}\u2069` : d.label;
      ctx.font = `700 ${fontSize}px Vazirmatn, sans-serif`;
      const tw = ctx.measureText(text).width;
      const padX = 5.5 * inv;
      const boxW = tw + padX * 2;
      const boxH = 16.5 * inv;
      const gapPad = 3.5 * inv;

      const baseOff = d.kind === 'gap' || d.kind === 'width' || len < 14 ? 16 * inv : 0;
      const stepH = boxH + 5 * inv;
      const offsets =
        baseOff > 0
          ? [baseOff, -baseOff, baseOff + stepH, -(baseOff + stepH), baseOff + stepH * 2, -(baseOff + stepH * 2), baseOff + stepH * 3]
          : [0, stepH, -stepH, stepH * 2, -stepH * 2, stepH * 3, -stepH * 3];

      let lx = mx;
      let ly = my;
      let chosenOff = baseOff;
      for (const cand of offsets) {
        const cx = mx + nx * cand;
        const cy = my + ny * cand;
        const r = { x1: cx - boxW * 0.5, y1: cy - boxH * 0.5, x2: cx + boxW * 0.5, y2: cy + boxH * 0.5 };
        const collides = placedRects.some(
          (p) => !(r.x2 + gapPad < p.x1 || r.x1 - gapPad > p.x2 || r.y2 + gapPad < p.y1 || r.y1 - gapPad > p.y2)
        );
        if (!collides) {
          lx = cx;
          ly = cy;
          chosenOff = cand;
          placedRects.push(r);
          break;
        }
        if (cand === offsets[offsets.length - 1]) {
          lx = cx;
          ly = cy;
          chosenOff = cand;
          placedRects.push(r);
        }
      }

      if (Math.abs(chosenOff) > 4 * inv) {
        ctx.save();
        ctx.strokeStyle = d.color;
        ctx.lineWidth = lineW * 0.7;
        ctx.setLineDash([2.5 * inv, 2.5 * inv]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(lx, ly);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      this.roundRect(ctx, lx - boxW * 0.5, ly - boxH * 0.5, boxW, boxH, 4.5 * inv);
      ctx.fill();
      ctx.strokeStyle = d.color;
      ctx.lineWidth = Math.max(0.5, 1.0 * inv);
      ctx.stroke();

      ctx.fillStyle = d.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx, ly + 0.4 * inv);
    }
    ctx.restore();
  }

  /** Traces a closed polygon with per-vertex fillet ('arc') / bevel ('chamfer') AND per-edge curved bow (`edgeSagittas`) */
  private traceRoundedPolygon(
    ctx: CanvasRenderingContext2D,
    pts: Point2D[],
    defaultRadiusM: number,
    perVertexRadii?: number[],
    perVertexModes?: Array<'arc' | 'chamfer'>,
    edgeSagittas?: number[]
  ): void {
    const n = pts.length;
    if (n < 3) return;
    const radii = pts.map((_, i) => {
      const ov = perVertexRadii?.[i];
      return typeof ov === 'number' && Number.isFinite(ov) ? Math.max(0, ov) : Math.max(0, defaultRadiusM);
    });
    const sags = pts.map((_, i) => {
      const sv = edgeSagittas?.[i];
      return typeof sv === 'number' && Number.isFinite(sv) ? sv : 0;
    });
    if (radii.every((r) => r <= 0.08) && sags.every((s) => Math.abs(s) <= 0.05)) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      return;
    }

    // Precompute start/end corner trim points for every vertex `i`
    const corners: Array<{ pStart: Point2D; curr: Point2D; pEnd: Point2D; r: number; mode: 'arc' | 'chamfer' }> = [];
    for (let i = 0; i < n; i++) {
      const prev = pts[(i + n - 1) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const rawR = radii[i];
      const mode = perVertexModes?.[i] === 'chamfer' ? 'chamfer' : 'arc';
      if (rawR <= 0.08) {
        corners.push({ pStart: curr, curr, pEnd: curr, r: 0, mode });
        continue;
      }
      const v1x = prev.x - curr.x;
      const v1y = prev.y - curr.y;
      const l1 = Math.hypot(v1x, v1y) || 1;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const r = Math.min(rawR, l1 * 0.48, l2 * 0.48);
      corners.push({
        pStart: { x: curr.x + (v1x / l1) * r, y: curr.y + (v1y / l1) * r },
        curr,
        pEnd: { x: curr.x + (v2x / l2) * r, y: curr.y + (v2y / l2) * r },
        r,
        mode,
      });
    }

    ctx.beginPath();
    ctx.moveTo(corners[0].pStart.x, corners[0].pStart.y);
    for (let i = 0; i < n; i++) {
      const c = corners[i];
      const nextC = corners[(i + 1) % n];
      // 1) Corner fillet / chamfer at vertex `i`
      if (c.r > 0.08) {
        if (c.mode === 'chamfer') ctx.lineTo(c.pEnd.x, c.pEnd.y);
        else ctx.quadraticCurveTo(c.curr.x, c.curr.y, c.pEnd.x, c.pEnd.y);
      }
      // 2) Edge segment from vertex `i` to `(i+1)%n` (straight OR bowed quadratic Bézier curve!)
      const sag = sags[i];
      if (Math.abs(sag) > 0.05) {
        const info = getPolyEdgeCurveInfo(pts, i, sag);
        ctx.quadraticCurveTo(info.ctrl.x, info.ctrl.y, nextC.pStart.x, nextC.pStart.y);
      } else {
        ctx.lineTo(nextC.pStart.x, nextC.pStart.y);
      }
    }
    ctx.closePath();
  }

  /** Renders partial-width excavation WorkZones (yellow-black hazard + cones/barriers + tapers) & Curb Parking */
  private drawSpecializedOverlays(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { net, camera } = state;
    const z = camera.zoom;
    const inv = 1 / Math.max(0.35, Math.min(2.2, z));
    const isVis = (id: string, fallback = true) => {
      const l = net.layers?.[id];
      return l ? l.visible : fallback;
    };
    const alphaOf = (id: string) => net.layers?.[id]?.opacity ?? 1;

    // 1. Underground utility lines (stormwater, sewer, metro tunnel, water, gas)
    if (isVis(SPECIALIZED_LAYER_IDS.utilities, false) && net.utilityLines) {
      const colors: Record<string, string> = {
        stormwater: '#0891b2',
        sewer: '#78350f',
        metro_tunnel: '#7c3aed',
        water: '#2563eb',
        gas: '#d97706',
      };
      ctx.save();
      ctx.globalAlpha = alphaOf(SPECIALIZED_LAYER_IDS.utilities);
      for (const ul of Object.values(net.utilityLines)) {
        if (!ul.enabled || ul.points.length < 2) continue;
        ctx.strokeStyle = colors[ul.kind] ?? '#0891b2';
        ctx.lineWidth = Math.max(1.2, (ul.kind === 'metro_tunnel' ? 4.2 : 2.2) * inv);
        ctx.setLineDash(ul.kind === 'metro_tunnel' ? [8 * inv, 4 * inv] : [5 * inv, 3 * inv]);
        ctx.beginPath();
        ul.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 2. Continuous bus routes polyline ribbon
    if (isVis(SPECIALIZED_LAYER_IDS.busRoutes) && net.busRoutes && z > 0.2) {
      ctx.save();
      ctx.globalAlpha = alphaOf(SPECIALIZED_LAYER_IDS.busRoutes) * 0.85;
      ctx.lineWidth = Math.max(1.6, 3.2 * inv);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const br of Object.values(net.busRoutes)) {
        if (!br.enabled || br.edgeIds.length === 0) continue;
        ctx.strokeStyle = br.color || '#0284c7';
        for (const eid of br.edgeIds) {
          const e = net.edges[eid];
          if (!e) continue;
          const c = getEdgeCurve(e, net.nodes);
          if (!c) continue;
          ctx.beginPath();
          ctx.moveTo(c.p0.x, c.p0.y);
          ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 3. Dedicated bus-lane tint highlight when layer is visible
    const showBusLanes = isVis(SPECIALIZED_LAYER_IDS.busLanes);
    const showBumps = isVis(SPECIALIZED_LAYER_IDS.speedBumps) && z > 0.26;
    const showCams = isVis(SPECIALIZED_LAYER_IDS.cameras) && z > 0.22;
    const showSigns = isVis(SPECIALIZED_LAYER_IDS.signs) && z > 0.34;

    if (showBusLanes || showBumps || showCams || showSigns) {
      for (const e of Object.values(net.edges)) {
        if (!isEdgeVisible(net, e)) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c) continue;
        const totalW = getEdgeTotalWidth(e);
        const halfW = totalW * 0.5;

        if (showBusLanes && e.busOnlyLane && z > 0.22) {
          ctx.save();
          ctx.globalAlpha = 0.32 * alphaOf(SPECIALIZED_LAYER_IDS.busLanes);
          ctx.strokeStyle = net.layers?.[SPECIALIZED_LAYER_IDS.busLanes]?.color ?? '#be123c';
          ctx.lineWidth = Math.max(1.2, e.laneWidth * 0.92);
          ctx.beginPath();
          for (let i = 0; i <= 12; i++) {
            const t = i / 12;
            const pp = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            const n = rightNormal(tan.x, tan.y);
            const off = Math.max(0, halfW - 0.5 * e.laneWidth);
            const x = pp.x + n.x * off;
            const y = pp.y + n.y * off;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();
        }

        if (showBumps && e.speedBumps?.length) {
          for (const sb of e.speedBumps) {
            if (!sb.enabled) continue;
            const t = sToT(c, Math.max(1, Math.min(c.length - 1, sb.stationM)));
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(Math.atan2(tan.y, tan.x));
            const wBar = sb.widthM ?? (sb.style === 'raised_table' ? 3.2 : 1.1);
            ctx.fillStyle = sb.style === 'plastic' ? '#facc15' : '#334155';
            ctx.fillRect(-wBar * 0.5, -halfW, wBar, totalW);
            ctx.fillStyle = sb.style === 'plastic' ? '#0f172a' : '#fbbf24';
            const segs = Math.max(3, Math.round(totalW / 1.4));
            for (let k = 0; k < segs; k += 2) {
              ctx.fillRect(-wBar * 0.5, -halfW + k * (totalW / segs), wBar, totalW / segs);
            }
            ctx.restore();
          }
        }

        if (showCams && e.speedCameras?.length) {
          for (const cam of e.speedCameras) {
            if (!cam.enabled) continue;
            const t = sToT(c, Math.max(1, Math.min(c.length - 1, cam.stationM)));
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            const n = rightNormal(tan.x, tan.y);
            const px = p.x + n.x * (halfW + 3.2 * inv);
            const py = p.y + n.y * (halfW + 3.2 * inv);
            ctx.save();
            ctx.translate(px, py);
            // Subtle radar enforcement zone
            ctx.fillStyle = 'rgba(220,38,38,0.14)';
            ctx.beginPath();
            ctx.arc(0, 0, 12 * Math.min(1, 0.7 + inv * 0.3), 0, Math.PI * 2);
            ctx.fill();
            // Camera disc
            ctx.fillStyle = '#dc2626';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = Math.max(0.6, 1.3 * inv);
            ctx.beginPath();
            ctx.arc(0, 0, 5.2 * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${5.2 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(cam.limitKmh), 0, 0.3 * inv);
            if (z > 0.45 && (cam.violationsLogged ?? 0) > 0) {
              const vt = `${cam.violationsLogged}`;
              ctx.fillStyle = '#0f172a';
              this.roundRect(ctx, 3.8 * inv, -7.8 * inv, 9.5 * inv, 6.2 * inv, 2 * inv);
              ctx.fill();
              ctx.fillStyle = '#fca5a5';
              ctx.font = `800 ${4.4 * inv}px Vazirmatn, sans-serif`;
              ctx.fillText(vt, 8.5 * inv, -4.6 * inv);
            }
            ctx.restore();
          }
        }

        if (showSigns && e.trafficSigns?.length) {
          for (const sg of e.trafficSigns) {
            if (!sg.enabled) continue;
            const t = sToT(c, Math.max(1, Math.min(c.length - 1, sg.stationM)));
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            const n = rightNormal(tan.x, tan.y);
            const px = p.x + n.x * sg.side * (halfW + 2.6 * inv);
            const py = p.y + n.y * sg.side * (halfW + 2.6 * inv);
            ctx.save();
            ctx.translate(px, py);
            ctx.fillStyle =
              sg.kind === 'tow_away'
                ? '#991b1b'
                : sg.kind === 'detour'
                  ? '#f59e0b'
                  : sg.kind === 'no_uturn'
                    ? '#dc2626'
                    : '#0284c7';
            ctx.strokeStyle = sg.kind === 'tow_away' ? '#fde047' : '#ffffff';
            ctx.lineWidth = Math.max(0.5, 1.1 * inv);
            ctx.beginPath();
            ctx.arc(0, 0, 4.2 * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const sym =
              sg.kind === 'tow_away'
                ? 'ج'
                : sg.kind === 'detour'
                  ? '↪'
                  : sg.kind === 'no_uturn'
                    ? '⦸'
                    : sg.kind === 'oneway'
                      ? '↑'
                      : sg.kind === 'stop'
                        ? '!'
                        : 'S';
            ctx.fillText(sym, 0, 0.3 * inv);
            ctx.restore();
          }
        }

        if (showSigns && e.furnitureAssets?.length) {
          for (const fa of e.furnitureAssets) {
            if (!fa.enabled) continue;
            const t = sToT(c, Math.max(1, Math.min(c.length - 1, fa.stationM)));
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tan = quadTangent(c.p0, c.p1, c.p2, t);
            const n = rightNormal(tan.x, tan.y);
            const latOffset = fa.side === 0 ? 0 : fa.side * (halfW + 3.8 * inv);
            const px = p.x + n.x * latOffset;
            const py = p.y + n.y * latOffset;
            ctx.save();
            ctx.translate(px, py);
            const angle = Math.atan2(tan.y, tan.x);
            if (fa.kind === 'directional_sign_overhead' || fa.kind === 'directional_sign_post') {
              ctx.rotate(angle);
              ctx.fillStyle = fa.kind === 'directional_sign_overhead' ? '#047857' : '#0369a1';
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = Math.max(0.5, 0.9 * inv);
              const bw = (fa.kind === 'directional_sign_overhead' ? 11 : 7.5) * inv;
              const bh = 4.6 * inv;
              ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
              ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
              ctx.fillStyle = '#ffffff';
              ctx.font = `800 ${3.6 * inv}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(fa.kind === 'directional_sign_overhead' ? '▲→' : '→', 0, 0.2 * inv);
            } else if (fa.kind === 'rubber_speed_hump' || fa.kind === 'rumble_strip_thermo') {
              ctx.rotate(angle + Math.PI / 2);
              ctx.fillStyle = fa.kind === 'rubber_speed_hump' ? '#f59e0b' : '#eab308';
              ctx.fillRect(-halfW * 0.85, -1.6 * inv, halfW * 1.7, 3.2 * inv);
              ctx.fillStyle = '#0f172a';
              ctx.fillRect(-halfW * 0.4, -1.6 * inv, halfW * 0.3, 3.2 * inv);
              ctx.fillRect(halfW * 0.2, -1.6 * inv, halfW * 0.3, 3.2 * inv);
            } else if (fa.kind === 'traffic_cone' || fa.kind === 'flexible_cylinder') {
              ctx.fillStyle = fa.kind === 'traffic_cone' ? '#ea580c' : '#f97316';
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = Math.max(0.4, 0.8 * inv);
              ctx.beginPath();
              if (fa.kind === 'traffic_cone') {
                ctx.moveTo(0, -4 * inv);
                ctx.lineTo(3.4 * inv, 3.2 * inv);
                ctx.lineTo(-3.4 * inv, 3.2 * inv);
                ctx.closePath();
              } else {
                ctx.roundRect(-2 * inv, -4 * inv, 4 * inv, 8 * inv, 1.2 * inv);
              }
              ctx.fill();
              ctx.stroke();
            } else {
              const col =
                fa.kind === 'cat_eyes_solar'
                  ? '#06b6d4'
                  : fa.kind === 'solar_flashing_beacon'
                    ? '#f59e0b'
                    : '#0284c7';
              ctx.fillStyle = col;
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = Math.max(0.5, 1 * inv);
              ctx.beginPath();
              ctx.arc(0, 0, 3.6 * inv, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#ffffff';
              ctx.font = `800 ${4 * inv}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(fa.kind === 'convex_mirror' ? '◯' : fa.kind === 'cat_eyes_solar' ? '◆' : '✦', 0, 0.2 * inv);
            }
            ctx.restore();
          }
        }
      }
    }

    // Phase BV: Map-placed Urban Structures (Pedestrian Overpass, Billboard, Urban LED Wall & Live VMS Sign)
    if (net.urbanStructures?.length && z > 0.2) {
      const crisisClosed = Object.values(net.edges).filter((ed) => ed.closed && ed.closedByWeather).length;
      const freeParkingSum = Object.values(net.smartParkingLots ?? {}).reduce(
        (sum, l) => sum + Math.max(0, l.totalSpaces - (l.baseOccupied ?? Math.round(l.totalSpaces * 0.65))),
        0,
      );
      const nowEvalDate = new Date();
      const activeEmergencies = (net.emergencyOverrides ?? []).filter((ov) => ov.status !== 'reverted');
      const liveEmergencyVmsMsg = activeEmergencies[0] ? formatEmergencyVmsMessage(activeEmergencies[0]) : '';
      const activeSchedStates = (net.scheduledEvents ?? [])
        .filter((ev) => ev.approvalState === 'published')
        .map((ev) => ({ ev, st: evaluateEventAtDate(ev, nowEvalDate) }))
        .filter((x) => x.st.phase !== 'inactive');
      const liveEventVmsMsg = liveEmergencyVmsMsg || activeSchedStates[0]?.st.vmsMessage || '';

      // Phase CA: Draw active emergency closures (solid red/purple) & suggested temporary detours (amber dashed)
      for (const ov of activeEmergencies) {
        const metaOv = EMERGENCY_KIND_META[ov.kind];
        for (const eid of ov.closedEdgeIds) {
          const eOv = net.edges[eid];
          const cOv = eOv ? getEdgeCurve(eOv, net.nodes) : null;
          if (!eOv || !cOv) continue;
          ctx.save();
          ctx.strokeStyle = ov.status === 'staged_reopen' ? '#d97706' : metaOv.color;
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = Math.max(5, getEdgeTotalWidth(eOv) * 0.72);
          ctx.beginPath();
          ctx.moveTo(cOv.p0.x, cOv.p0.y);
          ctx.quadraticCurveTo(cOv.p1.x, cOv.p1.y, cOv.p2.x, cOv.p2.y);
          ctx.stroke();
          ctx.restore();
        }
        for (const eid of ov.detourEdgeIds) {
          const eDet = net.edges[eid];
          const cDet = eDet ? getEdgeCurve(eDet, net.nodes) : null;
          if (!eDet || !cDet) continue;
          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = Math.max(3, getEdgeTotalWidth(eDet) * 0.45);
          ctx.setLineDash([7 * inv, 4 * inv]);
          ctx.beginPath();
          ctx.moveTo(cDet.p0.x, cDet.p0.y);
          ctx.quadraticCurveTo(cDet.p1.x, cDet.p1.y, cDet.p2.x, cDet.p2.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Phase BY: Draw active/pre-clear scheduled traffic event overlays on map
      for (const { ev, st } of activeSchedStates) {
        const meta = EVENT_ARCHETYPE_META[ev.archetype];
        const targetEdges = st.activeEdgeIds.length > 0 ? st.activeEdgeIds : st.preClearEdgeIds;
        for (const eid of targetEdges) {
          const eEv = net.edges[eid];
          if (!eEv) continue;
          const cEv = getEdgeCurve(eEv, net.nodes);
          if (!cEv) continue;
          ctx.save();
          if (ev.archetype === 'pedestrian_surge') {
            const mid = quadPoint(cEv.p0, cEv.p1, cEv.p2, 0.5);
            ctx.fillStyle = 'rgba(109, 40, 217, 0.18)';
            ctx.strokeStyle = meta.color;
            ctx.setLineDash([4 * inv, 3 * inv]);
            ctx.lineWidth = Math.max(0.8, 1.5 * inv);
            ctx.beginPath();
            ctx.arc(mid.x, mid.y, 28 * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.strokeStyle = meta.color;
            ctx.globalAlpha = st.phase === 'pre_clear' ? 0.45 : 0.78;
            ctx.lineWidth = Math.max(4, getEdgeTotalWidth(eEv) * 0.65);
            ctx.setLineDash(st.phase === 'pre_clear' ? [6 * inv, 5 * inv] : [10 * inv, 4 * inv]);
            ctx.beginPath();
            ctx.moveTo(cEv.p0.x, cEv.p0.y);
            ctx.quadraticCurveTo(cEv.p1.x, cEv.p1.y, cEv.p2.x, cEv.p2.y);
            ctx.stroke();
          }
          ctx.restore();
        }
        const anchorEdge = net.edges[targetEdges[0] ?? ''];
        const anchorCurve = anchorEdge ? getEdgeCurve(anchorEdge, net.nodes) : null;
        if (anchorCurve) {
          const mp = quadPoint(anchorCurve.p0, anchorCurve.p1, anchorCurve.p2, 0.5);
          ctx.save();
          ctx.translate(mp.x, mp.y - 12 * inv);
          ctx.fillStyle = meta.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(0.6, 1.1 * inv);
          const lbl = `${meta.shortTag}${st.directionMode === 'egress_reverse' ? ' ⇄ خروج' : st.phase === 'pre_clear' ? ' (پاکسازی)' : ''}`;
          const tw = Math.max(26, lbl.length * 3.1) * inv;
          ctx.beginPath();
          ctx.roundRect(-tw / 2, -5 * inv, tw, 9.5 * inv, 3 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.3 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, 0, 0.2 * inv);
          ctx.restore();
        }
      }

      for (const st of net.urbanStructures) {
        const e = net.edges[st.edgeId];
        if (!e) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c) continue;
        const p = quadPoint(c.p0, c.p1, c.p2, 0.5);
        const tan = quadTangent(c.p0, c.p1, c.p2, 0.5);
        const n = rightNormal(tan.x, tan.y);
        const halfW = getEdgeTotalWidth(e) / 2;
        const angle = Math.atan2(tan.y, tan.x);
        ctx.save();
        if (st.kind === 'ped_overpass') {
          ctx.translate(p.x, p.y);
          ctx.rotate(angle + Math.PI / 2);
          ctx.fillStyle = 'rgba(14,165,233,0.92)';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(0.6, 1.2 * inv);
          ctx.fillRect(-(halfW + 4.5 * inv), -3.2 * inv, (halfW + 4.5 * inv) * 2, 6.4 * inv);
          ctx.strokeRect(-(halfW + 4.5 * inv), -3.2 * inv, (halfW + 4.5 * inv) * 2, 6.4 * inv);
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(st.escalatorOperational === false ? 'پل ⚠' : 'پل عابر', 0, 0.2 * inv);
        } else if (st.kind === 'vms_sign') {
          ctx.translate(p.x + n.x * (halfW + 8 * inv), p.y + n.y * (halfW + 8 * inv));
          const msg =
            crisisClosed > 0
              ? `⚠ بحران: ${crisisClosed} مسدود`
              : liveEventVmsMsg
              ? liveEventVmsMsg.slice(0, 32)
              : `VMS · P ${freeParkingSum}`;
          ctx.fillStyle = crisisClosed > 0 ? '#7f1d1d' : liveEventVmsMsg ? '#3b0764' : '#0f172a';
          ctx.strokeStyle = crisisClosed > 0 ? '#fde047' : liveEventVmsMsg ? '#f0abfc' : '#38bdf8';
          ctx.lineWidth = Math.max(0.7, 1.3 * inv);
          const bw = Math.max(38, msg.length * 2.5) * inv;
          const bh = 9.5 * inv;
          ctx.beginPath();
          ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 2.2 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = crisisClosed > 0 ? '#fef08a' : '#7dd3fc';
          ctx.font = `800 ${4.6 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(msg, 0, 0.3 * inv);
        } else {
          ctx.translate(p.x + n.x * (halfW + 7 * inv), p.y + n.y * (halfW + 7 * inv));
          ctx.fillStyle = st.kind === 'urban_led_wall' ? '#6d28d9' : '#d97706';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(0.6, 1.1 * inv);
          const bw = 13 * inv;
          const bh = 7 * inv;
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
          ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(st.kind === 'urban_led_wall' ? 'LED' : 'AD', 0, 0.2 * inv);
        }
        ctx.restore();
      }
    }

    // Phase CD: Surface-water metal grate drainage channels (EN 124)
    if (net.drainageChannels?.length && z > 0.2) {
      for (const ch of net.drainageChannels) {
        if (!ch.enabled) continue;
        const eCh = net.edges[ch.edgeId];
        if (!eCh) continue;
        const cCh = getEdgeCurve(eCh, net.nodes);
        if (!cCh) continue;
        const lenTotal = Math.max(1, cCh.length || 80);
        const t0 = Math.max(0, Math.min(1, Math.min(ch.startM, ch.endM) / lenTotal));
        const t1 = Math.max(0, Math.min(1, Math.max(ch.startM, ch.endM) / lenTotal));
        if (t1 - t0 < 0.01) continue;
        const halfW = getEdgeTotalWidth(eCh) / 2;
        const hyd = evaluateDrainageHydraulics(ch, 35, eCh.roadClass);
        const strokeColor =
          hyd.status === 'overcapacity' ? '#ef4444' : hyd.status === 'near_limit' ? '#f59e0b' : DRAINAGE_LOAD_META[ch.loadClass].color;
        const offsets =
          ch.side === 'both' ? [-(halfW + 1.8 * inv), halfW + 1.8 * inv] : ch.side === 'left' ? [-(halfW + 1.8 * inv)] : ch.side === 'right' ? [halfW + 1.8 * inv] : [0];
        ctx.save();
        for (const off of offsets) {
          ctx.beginPath();
          const steps = 10;
          for (let s = 0; s <= steps; s++) {
            const t = t0 + ((t1 - t0) * s) / steps;
            const pt = quadPoint(cCh.p0, cCh.p1, cCh.p2, t);
            const tan = quadTangent(cCh.p0, cCh.p1, cCh.p2, t);
            const nrm = rightNormal(tan.x, tan.y);
            const px = pt.x + nrm.x * off;
            const py = pt.y + nrm.y * off;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = Math.max(2.6, 4.2 * inv);
          ctx.stroke();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = Math.max(1.8, 2.8 * inv);
          ctx.setLineDash([4 * inv, 2.5 * inv]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        const midPt = quadPoint(cCh.p0, cCh.p1, cCh.p2, (t0 + t1) / 2);
        const midTan = quadTangent(cCh.p0, cCh.p1, cCh.p2, (t0 + t1) / 2);
        const midN = rightNormal(midTan.x, midTan.y);
        const tagOff = offsets[0] + (offsets[0] < 0 ? -5.5 * inv : 5.5 * inv);
        ctx.translate(midPt.x + midN.x * tagOff, midPt.y + midN.y * tagOff);
        ctx.fillStyle = strokeColor;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.5, 0.9 * inv);
        const badge = `DR ${ch.loadClass}${hyd.status === 'overcapacity' ? ' ⚠' : ''}`;
        const bw = Math.max(24, badge.length * 2.8) * inv;
        ctx.beginPath();
        ctx.roundRect(-bw / 2, -4.4 * inv, bw, 8.8 * inv, 2.2 * inv);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${4.0 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, 0, 0.2 * inv);
        ctx.restore();
      }
    }

    // 4. Taxi stands
    if (isVis(SPECIALIZED_LAYER_IDS.taxiStands) && net.taxiStands && z > 0.25) {
      for (const ts of Object.values(net.taxiStands)) {
        if (!ts.enabled) continue;
        const e = net.edges[ts.edgeId];
        if (!e) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c) continue;
        const halfW = getEdgeTotalWidth(e) * 0.5;
        const t = sToT(c, Math.max(1, Math.min(c.length - 1, ts.stationM)));
        const p = quadPoint(c.p0, c.p1, c.p2, t);
        const tan = quadTangent(c.p0, c.p1, c.p2, t);
        const n = rightNormal(tan.x, tan.y);
        const px = p.x + n.x * ts.side * (halfW + 3.1 * inv);
        const py = p.y + n.y * ts.side * (halfW + 3.1 * inv);
        ctx.save();
        ctx.translate(px, py);
        ctx.fillStyle = '#eab308';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(0.5, 1.1 * inv);
        this.roundRect(ctx, -4.6 * inv, -4.6 * inv, 9.2 * inv, 9.2 * inv, 2 * inv);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 ${5.8 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('T', 0, 0.4 * inv);
        ctx.restore();
      }
    }

    // 5. Phase E: Outer-curb stormwater pooling ribbons during 'flood_curb'
    if (net.weather === 'flood_curb' && z > 0.25) {
      ctx.save();
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.42)';
      ctx.lineCap = 'round';
      for (const e of Object.values(net.edges)) {
        if (e.closed || e.isAlley) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c || c.length < 15) continue;
        const halfW = (getEdgeTotalWidth(e) * 0.5) - 1.1;
        if (halfW <= 0) continue;
        ctx.lineWidth = Math.max(1.8, 2.2);
        for (const side of [1, -1] as const) {
          if (side === 1 && e.lanesForward === 0) continue;
          if (side === -1 && e.lanesBackward === 0) continue;
          ctx.beginPath();
          const steps = 8;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const p = quadPoint(c.p0, c.p1, c.p2, t);
            const tg = quadTangent(c.p0, c.p1, c.p2, t);
            const wx = p.x - tg.y * halfW * side;
            const wy = p.y + tg.x * halfW * side;
            if (i === 0) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 5b. Phase F/K/AE: Corridor-thickness overlap view OR fanned per-line colors + multi-line isolation!
    if (net.transitRoutes) {
      const ovHighlight = Boolean(net.highlightTransitOverlaps);
      const selectedIds = new Set<string>(
        net.focusedTransitRouteIds && net.focusedTransitRouteIds.length > 0
          ? net.focusedTransitRouteIds
          : net.focusedTransitRouteId
          ? [net.focusedTransitRouteId]
          : []
      );
      const hasMultiFocus = selectedIds.size > 0;
      const focusId = net.focusedTransitRouteIds?.length === 1 ? net.focusedTransitRouteIds[0] : net.focusedTransitRouteId;
      const focusPartners = new Set<string>(selectedIds);
      const preAn = (ovHighlight || hasMultiFocus) ? analyzeTransitNetwork(net) : null;
      if (focusId && selectedIds.size === 1 && preAn && net.transitRenderMode !== 'corridor_thickness') {
        for (const ov of preAn.overlaps) {
          if (ov.routeAId === focusId) focusPartners.add(ov.routeBId);
          if (ov.routeBId === focusId) focusPartners.add(ov.routeAId);
        }
      }
      const rArr = Object.values(net.transitRoutes);
      const offsetPoly = (pts: Point2D[], latOff: number): Point2D[] => {
        if (Math.abs(latOff) < 0.01 || pts.length < 2) return pts;
        const out: Point2D[] = [];
        for (let i = 0; i < pts.length; i++) {
          const pPrev = pts[Math.max(0, i - 1)];
          const pNext = pts[Math.min(pts.length - 1, i + 1)];
          const dx = pNext.x - pPrev.x;
          const dy = pNext.y - pPrev.y;
          const len = Math.hypot(dx, dy) || 1;
          out.push({ x: pts[i].x + (-dy / len) * latOff, y: pts[i].y + (dx / len) * latOff });
        }
        return out;
      };
      const sharedCounts = new Map<string, number>();
      const enabledFixed = rArr.filter((r) => r.enabled && r.points.length >= 2 && TRANSIT_MODE_META[r.mode].family === 'fixed_route');
      const overlapRank = new Map<string, number>();
      enabledFixed.forEach((r, idx) => overlapRank.set(r.id, idx - (enabledFixed.length - 1) * 0.5));
      for (const r of enabledFixed) {
        const lObj = net.layers?.[TRANSIT_MODE_META[r.mode].layerId];
        if (lObj && !lObj.visible) continue;
        if (!r.edgeIds) continue;
        for (const eid of r.edgeIds) sharedCounts.set(eid, (sharedCounts.get(eid) ?? 0) + 1);
      }

      // Phase AE: Bundled corridor-thickness layer (width & heat color grow with number of overlapping lines!)
      const isThicknessMode = net.transitRenderMode === 'corridor_thickness';
      if (isThicknessMode) {
        const edgeCountEntries = Array.from(sharedCounts.entries()).sort((a, b) => a[1] - b[1]);
        for (const [eid, cnt] of edgeCountEntries) {
          const e = net.edges[eid];
          if (!e) continue;
          const c = getEdgeCurve(e, net.nodes);
          if (!c) continue;
          const corrCol =
            cnt >= 6 ? '#dc2626' : cnt >= 4 ? '#d97706' : cnt >= 2 ? '#2563eb' : '#64748b';
          const bw = Math.max(2.6, (2.4 + Math.min(18, Math.pow(cnt, 0.85) * 2.7)) * Math.min(1.8, inv));
          ctx.save();
          ctx.globalAlpha = hasMultiFocus ? 0.2 : (ovHighlight ? 0.35 : 0.86);
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(255,255,255,0.88)';
          ctx.lineWidth = bw + Math.max(1.6, 2.2 * inv);
          ctx.beginPath();
          ctx.moveTo(c.p0.x, c.p0.y);
          ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
          ctx.stroke();
          ctx.strokeStyle = corrCol;
          ctx.lineWidth = bw;
          ctx.beginPath();
          ctx.moveTo(c.p0.x, c.p0.y);
          ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
          ctx.stroke();
          if (cnt >= 2 && z > 0.24 && !hasMultiFocus) {
            ctx.fillStyle = corrCol;
            this.roundRect(ctx, e.cx - 12 * inv, e.cy - 6.2 * inv, 24 * inv, 11.2 * inv, 4 * inv);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${4.9 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${cnt} خط`, e.cx, e.cy - 0.5 * inv);
          }
          ctx.restore();
        }
      }

      rArr.forEach((r, rIdx) => {
        if (!r.enabled || r.points.length < 2) return;
        const meta = TRANSIT_MODE_META[r.mode];
        if (meta.family === 'station_dock') return;
        const lObj = net.layers?.[meta.layerId];
        if (lObj && !lObj.visible) return;
        // In corridor_thickness mode, skip un-selected background strokes so corridors stay uncluttered!
        if (isThicknessMode && !hasMultiFocus) return;
        if (isThicknessMode && hasMultiFocus && !selectedIds.has(r.id)) return;
        const col = getDistinctRouteColor(r, rIdx);
        const isDimmed = hasMultiFocus ? !focusPartners.has(r.id) : ovHighlight;
        const hasOverlapEdge = Boolean(r.edgeIds?.some((eid) => (sharedCounts.get(eid) ?? 0) > 1));
        const rankSlot = overlapRank.get(r.id) ?? 0;
        const latOff = hasOverlapEdge ? rankSlot * (isThicknessMode ? 4.4 : 3.8) * Math.min(2.2, inv) : 0;
        const drawPts = offsetPoly(r.points, latOff);
        const lw = Math.max(meta.lineWidth * 0.85, meta.lineWidth * inv * (selectedIds.has(r.id) ? 1.15 : 0.92));

        ctx.save();
        ctx.globalAlpha = hasMultiFocus
          ? selectedIds.has(r.id)
            ? 1.0
            : focusPartners.has(r.id)
            ? 0.72
            : 0.1
          : isDimmed
          ? 0.28
          : (lObj?.opacity ?? 0.94);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // 1. Crisp Casing Halo (dark casing for yellow shared_taxi so it pops on light maps, white for others)
        ctx.strokeStyle = meta.casingColor;
        ctx.lineWidth = lw + Math.max(1.8, 2.4 * inv);
        ctx.beginPath();
        drawPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();

        // 2. Main Route Line Stroke
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        if (r.mode !== 'metro' && meta.dash.length > 0) ctx.setLineDash(meta.dash.map((d) => d * inv * 0.85));
        ctx.beginPath();
        drawPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.setLineDash([]);

        // 3. Double-Rail Inner Sleeper Dash for Metro
        if (r.mode === 'metro') {
          ctx.strokeStyle = '#fecaca';
          ctx.lineWidth = Math.max(1.2, lw * 0.36);
          ctx.setLineDash([7 * inv, 6 * inv]);
          ctx.beginPath();
          drawPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 4. Optional Inbound Return Branch (subtle thinner dashed parallel offset)
        if (r.directions?.inbound?.points && r.directions.inbound.points.length >= 2) {
          const retPts = offsetPoly(r.directions.inbound.points, -latOff - 3.6 * inv);
          ctx.save();
          ctx.globalAlpha *= 0.72;
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1.3, lw * 0.58);
          ctx.setLineDash([4 * inv, 4 * inv]);
          ctx.beginPath();
          retPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // 5. Directional Chevrons along corridor showing travel direction
        if (z > 0.32 && drawPts.length >= 4 && !ovHighlight) {
          const step = Math.max(3, Math.floor(drawPts.length / 4));
          ctx.fillStyle = r.mode === 'shared_taxi' ? '#422006' : '#ffffff';
          for (let ci = step; ci < drawPts.length - 1; ci += step) {
            const p0 = drawPts[ci - 1];
            const p1 = drawPts[ci];
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const cs = Math.max(2.6, 3.2 * inv);
            ctx.save();
            ctx.translate(p1.x, p1.y);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.moveTo(cs, 0);
            ctx.lineTo(-cs * 0.7, -cs * 0.65);
            ctx.lineTo(-cs * 0.7, cs * 0.65);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        // 6. Distinct line-number pill badge along corridor midpoint
        if (z > 0.22 && !ovHighlight) {
          const mid = drawPts[Math.floor(drawPts.length * 0.5)];
          const badge = extractLineNumber(r);
          ctx.fillStyle = col;
          this.roundRect(ctx, mid.x - 11 * inv, mid.y - 6.5 * inv, 22 * inv, 12.5 * inv, 4.5 * inv);
          ctx.fill();
          ctx.strokeStyle = meta.casingColor;
          ctx.lineWidth = Math.max(1, 1.4 * inv);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${6.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, mid.x, mid.y);
        }
        ctx.restore();
      });

      // Highlighted Overlap Corridors + Dashed Emerald Suggested Alternative Reroutes!
      if (ovHighlight && preAn) {
        const showOvs = focusId ? preAn.overlaps.filter((o) => o.routeAId === focusId || o.routeBId === focusId) : preAn.overlaps;
        for (const ov of showOvs.slice(0, 6)) {
          if (ov.overlapPoints.length >= 2) {
            ctx.save();
            ctx.strokeStyle = ov.highlightColor;
            ctx.lineWidth = Math.max(6, 7.5 * inv);
            ctx.lineCap = 'round';
            ctx.globalAlpha = 0.88;
            ctx.beginPath();
            ov.overlapPoints.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
            if (ov.sampleMid && z > 0.2) {
              const lbl = `${ov.lineA} ↔ ${ov.lineB} (${ov.overlapPct}%)`;
              ctx.fillStyle = ov.highlightColor;
              this.roundRect(ctx, ov.sampleMid.x - 24 * inv, ov.sampleMid.y - 16 * inv, 48 * inv, 11.5 * inv, 4 * inv);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.font = `800 ${5.6 * inv}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(lbl, ov.sampleMid.x, ov.sampleMid.y - 10 * inv);
            }
            ctx.restore();
          }
          const dijkstra = getDijkstraReroutePoints(net, ov);
          if (dijkstra.points.length >= 2) {
            ctx.save();
            ctx.strokeStyle = dijkstra.snapped ? '#059669' : '#10b981';
            ctx.lineWidth = Math.max(2.8, 3.6 * inv);
            ctx.setLineDash([8 * inv, 4.5 * inv]);
            ctx.beginPath();
            dijkstra.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
            ctx.setLineDash([]);
            const am = dijkstra.points[Math.floor(dijkstra.points.length * 0.5)];
            if (z > 0.2) {
              ctx.fillStyle = '#064e3b';
              ctx.font = `800 ${5.8 * inv}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.fillText(dijkstra.snapped ? `مسیر گراف ${ov.lineB} (Dijkstra)` : `جایگزین ${ov.lineB}`, am.x, am.y - 7 * inv);
            }
            ctx.restore();
          }
        }
      }

      // Tiny floating line-number badge above live fixed-line transit vehicles (e.g. Line 80!)
      if (z > 0.35) {
        ctx.save();
        for (const v of state.engine.vehicles) {
          if (!v.assignedRouteId) continue;
          const tr = net.transitRoutes[v.assignedRouteId];
          if (!tr) continue;
          const badge = extractLineNumber(tr);
          ctx.fillStyle = getDistinctRouteColor(tr);
          this.roundRect(ctx, v.wx - 8.5 * inv, v.wy - 12 * inv, 17 * inv, 9 * inv, 3 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${5.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, v.wx, v.wy - 7.3 * inv);
        }
        ctx.restore();
      }
    }
    const tsStopsLay = net.layers?.[SPECIALIZED_LAYER_IDS.transitStops];
    if (net.transitStops && (!tsStopsLay || tsStopsLay.visible)) {
      const selStopRoutes = new Set<string>(
        net.focusedTransitRouteIds && net.focusedTransitRouteIds.length > 0
          ? net.focusedTransitRouteIds
          : net.focusedTransitRouteId
          ? [net.focusedTransitRouteId]
          : []
      );
      const hasStopFocus = selStopRoutes.size > 0;
      // 1. Multi-modal Transfer Hub halos (2+ lines converging within 45m)
      const hubs = detectTransferHubs(net, 45);
      for (const h of hubs) {
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.5, 2.1 * inv);
        ctx.beginPath();
        ctx.arc(h.x, h.y, Math.max(8, 12.5 * inv), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 2. Stops, Terminals & Electric Bike/Moto Charging Docks
      for (const s of Object.values(net.transitStops)) {
        if (!s.enabled) continue;
        const meta = TRANSIT_MODE_META[s.mode];
        const mLay = net.layers?.[meta.layerId];
        if (mLay && !mLay.visible) continue;
        const primaryRouteId = s.routeIds?.[0];
        const linkedRoute = primaryRouteId ? net.transitRoutes?.[primaryRouteId] : undefined;
        const stCol = linkedRoute ? getDistinctRouteColor(linkedRoute) : meta.color;
        const isDimmed = Boolean(
          hasStopFocus &&
            s.kind !== 'dock_station' &&
            !(s.routeIds ?? []).some((rid) => selStopRoutes.has(rid))
        );

        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.globalAlpha = isDimmed ? 0.2 : 1;

        if (s.kind === 'dock_station') {
          // Subtle walk-shed ring on close zoom for shared e-bike / e-moto docks
          if (z > 0.35) {
            ctx.save();
            ctx.strokeStyle = meta.color;
            ctx.globalAlpha = 0.24;
            ctx.lineWidth = Math.max(1, 1.3 * inv);
            ctx.setLineDash([5 * inv, 4 * inv]);
            ctx.beginPath();
            ctx.arc(0, 0, Math.min(meta.walkShedM * 0.22, 55), 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
          // Emerald / Teal Hexagon dock marker
          const hr = Math.max(6.2, 9.2 * inv);
          ctx.fillStyle = meta.color;
          ctx.strokeStyle = meta.casingColor;
          ctx.lineWidth = Math.max(1.3, 1.9 * inv);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 3) * k - Math.PI / 6;
            const px = Math.cos(ang) * hr;
            const py = Math.sin(ang) * hr;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${Math.max(5.5, 6.2 * inv)}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚡', 0, 0.3 * inv);
          if (z > 0.3 && s.dockInfo) {
            const txt = `${meta.short} ${s.dockInfo.available}/${s.dockInfo.capacity}`;
            ctx.fillStyle = meta.casingColor;
            this.roundRect(ctx, -16 * inv, hr + 2 * inv, 32 * inv, 8.8 * inv, 3 * inv);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
            ctx.fillText(txt, 0, hr + 6.5 * inv);
          }
        } else if (s.kind === 'origin_terminal' || s.kind === 'dest_terminal') {
          // Distinct Terminal Pill Badge (origin vs destination!)
          const badge = linkedRoute ? extractLineNumber(linkedRoute) : meta.short;
          const isOrig = s.kind === 'origin_terminal';
          ctx.fillStyle = stCol;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.4, 2.0 * inv);
          this.roundRect(ctx, -10.5 * inv, -7.2 * inv, 21 * inv, 14.4 * inv, 4.5 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${5.6 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, 0, 0.3 * inv);
          if (z > 0.38) {
            ctx.fillStyle = isOrig ? '#065f46' : '#991b1b';
            ctx.font = `800 ${4.6 * inv}px Vazirmatn, sans-serif`;
            ctx.fillText(isOrig ? 'مبدأ' : 'مقصد', 0, 11.2 * inv);
          }
        } else if (s.mode === 'metro') {
          // Rounded square metro station icon
          const sz = Math.max(6, 9 * inv);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = stCol;
          ctx.lineWidth = Math.max(1.8, 2.6 * inv);
          this.roundRect(ctx, -sz * 0.72, -sz * 0.72, sz * 1.44, sz * 1.44, 3 * inv);
          ctx.fill();
          ctx.stroke();
          if (z > 0.28) {
            ctx.fillStyle = stCol;
            ctx.font = `800 ${5.2 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('M', 0, 0.3 * inv);
          }
        } else {
          // Crisp white-filled circle with route-colored ring!
          const rad = Math.max(4.0, (s.mode === 'brt' ? 6.4 : s.mode === 'bus' ? 5.2 : 4.4) * inv);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = stCol;
          ctx.lineWidth = Math.max(1.5, 2.2 * inv);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (z > 0.5 && s.mode === 'brt') {
            ctx.fillStyle = stCol;
            ctx.font = `800 ${4.5 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('B', 0, 0.3 * inv);
          }
        }
        // When isolating one or more lines (e.g. Line 80 alone, or Lines 26 & 33 together), show each stop's Persian name!
        if (hasStopFocus && (s.routeIds ?? []).some((rid) => selStopRoutes.has(rid)) && z > 0.26) {
          ctx.fillStyle = '#0f172a';
          ctx.font = `700 ${Math.max(5.5, 5.2 * inv)}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(s.name, 0, -(s.kind === 'origin_terminal' || s.kind === 'dest_terminal' ? 9.5 : 7.5) * inv);
        }
        ctx.restore();
      }
    }

    // 5b-AH/AL: Live Underpass/Road Flood Depth Overlays & City Transport Service Facility Markers
    if (net.hazardMatrix?.floodOverrides) {
      for (const ov of Object.values(net.hazardMatrix.floodOverrides)) {
        const fe = net.edges[ov.edgeId];
        if (!fe) continue;
        const fc = getEdgeCurve(fe, net.nodes);
        if (!fc) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(fc.p0.x, fc.p0.y);
        ctx.quadraticCurveTo(fc.p1.x, fc.p1.y, fc.p2.x, fc.p2.y);
        ctx.strokeStyle =
          ov.depthCm > 25 ? 'rgba(220,38,38,0.58)' : ov.depthCm > 10 ? 'rgba(14,165,233,0.52)' : 'rgba(56,189,248,0.34)';
        ctx.lineWidth = Math.max(8, 12 * inv);
        ctx.lineCap = 'round';
        ctx.stroke();
        const mp = quadPoint(fc.p0, fc.p1, fc.p2, 0.5);
        ctx.font = `700 ${Math.max(10, 11 * inv)}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ov.depthCm > 25 ? '#991b1b' : '#0369a1';
        ctx.fillText(`آب ${ov.depthCm}cm`, mp.x, mp.y - Math.max(10, 12 * inv));
        ctx.restore();
      }
    }
    if (net.serviceFacilities) {
      const tid = net.tenantId ?? `tenant_${net.activeCityPackId ?? 'shiraz'}`;
      for (const f of Object.values(net.serviceFacilities)) {
        if (f.tenantId !== tid) continue;
        const cap = Math.max(1, (f.activeBays * 60) / Math.max(0.5, f.status === 'low_pressure_cng' ? f.avgServiceMin * 1.65 : f.avgServiceMin));
        const util = f.currentDemandVehHr / cap;
        const isSpill = util > 1.0 && f.internalQueueCap <= (f.currentDemandVehHr - cap) * 0.45 + f.internalQueueCap;
        const col =
          f.kind.startsWith('inspection') ? '#0284c7'
          : f.kind === 'fuel_cng' ? '#0891b2'
          : f.kind === 'ev_charging' ? '#059669'
          : f.kind === 'fire_ems' ? '#dc2626'
          : f.kind === 'wim_scale' ? '#7c3aed'
          : '#d97706';
        ctx.save();
        if (isSpill || f.status === 'low_pressure_cng') {
          ctx.beginPath();
          ctx.arc(f.x, f.y, Math.max(12, 16 * inv), 0, Math.PI * 2);
          ctx.fillStyle = f.status === 'low_pressure_cng' ? 'rgba(6,182,212,0.28)' : 'rgba(220,38,38,0.25)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, Math.max(6.5, 8.5 * inv), 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, 2 * inv);
        ctx.fill();
        ctx.stroke();
        const tag =
          f.kind === 'fuel_cng' ? 'CNG'
          : f.kind === 'ev_charging' ? 'EV'
          : f.kind === 'wim_scale' ? 'WIM'
          : f.kind === 'park_and_ride' ? 'P&R'
          : f.kind === 'fire_ems' ? 'EMS'
          : f.kind.startsWith('inspection') ? 'MF'
          : 'F';
        ctx.font = `800 ${Math.max(5.5, 6.5 * inv)}px sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, f.x, f.y);
        ctx.restore();
      }
    }

    // 5b-AD. Phase AD: Freight Restriction Zones, Corridors, Terminals, Loading Bays, Inspection Posts & Permit/Detention Vehicle Rings
    if (net.showComplianceLayer !== false) {
      if (net.freightCorridors) {
        for (const fc of Object.values(net.freightCorridors)) {
          if (!fc.active) continue;
          const col = fc.color ?? '#92400e';
          ctx.save();
          // Draw snapped onto real edges when edgeIds exist; fallback to points polyline
          const drawnEdges = (fc.edgeIds ?? [])
            .map((eid) => net.edges[eid])
            .filter((e): e is NonNullable<typeof e> => Boolean(e));
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (drawnEdges.length > 0) {
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.lineWidth = Math.max(5.5, 8.5 * inv);
            for (const e of drawnEdges) {
              const c = getEdgeCurve(e, net.nodes);
              if (!c) continue;
              ctx.beginPath();
              ctx.moveTo(c.p0.x, c.p0.y);
              ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
              ctx.stroke();
            }
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(3, 5 * inv);
            ctx.setLineDash([9 * inv, 5 * inv]);
            for (const e of drawnEdges) {
              const c = getEdgeCurve(e, net.nodes);
              if (!c) continue;
              ctx.beginPath();
              ctx.moveTo(c.p0.x, c.p0.y);
              ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
              ctx.stroke();
            }
            ctx.setLineDash([]);
            if (z > 0.25) {
              const mid = drawnEdges[Math.floor(drawnEdges.length / 2)];
              ctx.fillStyle = col;
              this.roundRect(ctx, mid.cx - 34 * inv, mid.cy - 18 * inv, 68 * inv, 11.5 * inv, 4 * inv);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(`کریدور بار ≤${fc.maxWeightTons}t (محور ${fc.maxAxleTons}t)`, mid.cx, mid.cy - 12.1 * inv);
            }
          } else if (fc.points.length >= 2) {
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(3, 4.8 * inv);
            ctx.setLineDash([9 * inv, 5 * inv]);
            ctx.beginPath();
            fc.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.restore();
        }
      }
      if (net.urbanFrictionCases && z > 0.22) {
        const badgeStyles: Record<string, { label: string; color: string }> = {
          street_vendor_encroachment: { label: '🧺 بارفروش', color: '#ea580c' },
          shop_repair_sidewalk: { label: '🔧 اشغال پیاده‌راه', color: '#7e22ce' },
          clinic_parking_spillover: { label: '🏥 درمانی دوبل', color: '#be123c' },
          alley_gate_closure: { label: '🚧 گیت کوچه', color: '#334155' },
        };
        for (const uf of Object.values(net.urbanFrictionCases)) {
          if (!uf.active) continue;
          const ed = net.edges[uf.edgeId];
          if (!ed) continue;
          const bs = badgeStyles[uf.kind];
          if (!bs) continue;
          ctx.save();
          ctx.fillStyle = bs.color;
          this.roundRect(ctx, ed.cx - 28 * inv, ed.cy - 28 * inv, 56 * inv, 11.5 * inv, 4 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.7 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(bs.label, ed.cx, ed.cy - 22.1 * inv);
          ctx.restore();
        }
      }
      if (z > 0.22 && (net.smartParkingLots || net.serviceFacilities || net.buildings)) {
        const engineHour = Math.floor((9 + (state.engine?.simTime ?? 0) / 180) % 24);
        const simHour =
          net.timeOfDay === 'night' ? 23 : net.timeOfDay === 'dusk' ? 19 : engineHour;
        const parkings = listAllParkingFacilities(net, simHour);
        for (const f of parkings) {
          const bg = f.status === 'full' ? '#b91c1c' : f.status === 'limited' ? '#d97706' : '#0f766e';
          ctx.save();
          ctx.fillStyle = bg;
          this.roundRect(ctx, f.x - 22 * inv, f.y - 16 * inv, 44 * inv, 11.5 * inv, 4 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.6 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(f.availableSpaces > 0 ? `P ${f.availableSpaces}/${f.totalSpaces}` : 'P تکمیل', f.x, f.y - 10.1 * inv);
          ctx.restore();
        }
      }
      // Phase BH: Render "ماشینم کجاست؟" saved parked car marker directly on canvas (1s throttled read)
      if (z > 0.18) {
        const nowCache = Date.now();
        if (nowCache - (this as any)._savedCarCheckedAt > 1000 || !(this as any)._savedCarCheckedAt) {
          (this as any)._savedCarCheckedAt = nowCache;
          (this as any)._savedCarCache = loadParkedCarSpot();
        }
        const parked = (this as any)._savedCarCache as SavedParkedCar | null;
        if (parked) {
          ctx.save();
          const pulse = 1 + 0.18 * Math.sin(nowCache / 260);
          ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
          ctx.lineWidth = 2.2 * inv;
          ctx.beginPath();
          ctx.arc(parked.x, parked.y, 11 * inv * pulse, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#0284c7';
          this.roundRect(ctx, parked.x - 24 * inv, parked.y - 22 * inv, 48 * inv, 11.5 * inv, 4.5 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.7 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🚗 خودروی من', parked.x, parked.y - 16.1 * inv);
          ctx.restore();
        }
      }
      // Phase BJ: Compact POI / Attraction / Business markers on main canvas (2s cache)
      if (z > 0.25) {
        const nowPoi = Date.now();
        if (nowPoi - (this as any)._poiCheckedAt > 2000 || !(this as any)._poiCache) {
          (this as any)._poiCheckedAt = nowPoi;
          (this as any)._poiCache = buildNetworkPoiCatalog(net);
        }
        const pois = (this as any)._poiCache as ReturnType<typeof buildNetworkPoiCatalog>;
        for (const p of pois) {
          const pm = POI_CATEGORY_META[p.category];
          ctx.save();
          ctx.fillStyle = pm.accent;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7.2 * inv, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.1 * inv;
          ctx.stroke();
          ctx.font = `${6.4 * inv}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pm.emoji, p.x, p.y + 0.3 * inv);
          ctx.restore();
        }
      }
      if (net.freightZones) {
        for (const fz of Object.values(net.freightZones)) {
          if (!fz.active || fz.polygon.length < 3) continue;
          ctx.save();
          ctx.fillStyle = 'rgba(220, 38, 38, 0.08)';
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = Math.max(1.4, 2.2 * inv);
          ctx.setLineDash([7 * inv, 4 * inv]);
          ctx.beginPath();
          fz.polygon.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          if (z > 0.2) {
            const cx = fz.polygon.reduce((a, p) => a + p.x, 0) / fz.polygon.length;
            const cy = fz.polygon.reduce((a, p) => a + p.y, 0) / fz.polygon.length;
            ctx.fillStyle = '#991b1b';
            this.roundRect(ctx, cx - 34 * inv, cy - 7 * inv, 68 * inv, 12.5 * inv, 4 * inv);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${5.2 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`ممنوعیت >${fz.maxWeightTons}t (${fz.restrictedStartHour}–${fz.restrictedEndHour})`, cx, cy - 0.5 * inv);
          }
          ctx.restore();
        }
      }
      if (net.loadingBays) {
        for (const bay of Object.values(net.loadingBays)) {
          ctx.save();
          ctx.translate(bay.x, bay.y);
          ctx.fillStyle = '#d97706';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.2, 1.8 * inv);
          this.roundRect(ctx, -9 * inv, -5.2 * inv, 18 * inv, 10.4 * inv, 3 * inv);
          ctx.fill();
          ctx.stroke();
          if (z > 0.32) {
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`تخلیه ${bay.maxStayMin}m`, 0, 0.2 * inv);
          }
          ctx.restore();
        }
      }
      if (net.freightTerminals) {
        for (const ft of Object.values(net.freightTerminals)) {
          ctx.save();
          ctx.translate(ft.x, ft.y);
          const col =
            ft.kind === 'weigh_station'
              ? '#b45309'
              : ft.kind === 'staging'
              ? '#57534e'
              : '#7c2d12';
          ctx.fillStyle = col;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.5, 2.2 * inv);
          this.roundRect(ctx, -10.5 * inv, -7.2 * inv, 21 * inv, 14.4 * inv, 4 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${5.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            ft.kind === 'weigh_station' ? 'باسکول' : ft.kind === 'staging' ? 'توقف‌گاه' : 'پایانه',
            0,
            0.2 * inv
          );
          if (z > 0.34) {
            ctx.fillStyle = '#1f2937';
            ctx.font = `700 ${4.6 * inv}px Vazirmatn, sans-serif`;
            ctx.fillText(`${ft.name} (${ft.capacity})`, 0, 12.2 * inv);
          }
          ctx.restore();
        }
      }
      if (net.inspectionPosts) {
        for (const post of Object.values(net.inspectionPosts)) {
          if (!post.active) continue;
          ctx.save();
          ctx.translate(post.x, post.y);
          const col = post.postKind === 'freight_checkpoint' ? '#78350f' : post.postKind === 'mobile' ? '#0e7490' : '#4338ca';
          ctx.fillStyle = col;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.4, 2 * inv);
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(6.2, 8.8 * inv), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${5.6 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(post.postKind === 'freight_checkpoint' ? 'ب' : '✓', 0, 0.4 * inv);
          ctx.restore();
        }
      }
      // Highlight detained trucks & expiring/expired/suspended fleet vehicles
      for (const v of state.engine.vehicles) {
        if (!v.detainedByInspector && (!v.permitStatus || v.permitStatus === 'active')) continue;
        ctx.save();
        ctx.translate(v.wx, v.wy);
        const ringCol = v.detainedByInspector
          ? '#dc2626'
          : PERMIT_STATUS_META[v.permitStatus ?? 'unregistered'].color;
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = Math.max(2, 2.8 * inv);
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(8, 12.5 * inv), 0, Math.PI * 2);
        ctx.stroke();
        if (v.detainedByInspector || (v.permitStatus && v.permitStatus !== 'expiring_soon')) {
          const lbl = v.detainedByInspector
            ? 'توقف بازرس'
            : PERMIT_STATUS_META[v.permitStatus ?? 'unregistered'].badge;
          ctx.fillStyle = ringCol;
          this.roundRect(ctx, -18 * inv, -20 * inv, 36 * inv, 9.5 * inv, 3 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, 0, -15.1 * inv);
        }
        ctx.restore();
      }
    }

    // 5c. Phase F: Imported GIS reference overlays (GeoJSON / KML / CSV)
    const gisLay = net.layers?.[SPECIALIZED_LAYER_IDS.gisOverlays];
    if (net.gisOverlays && (!gisLay || gisLay.visible)) {
      ctx.save();
      ctx.globalAlpha = gisLay?.opacity ?? 0.85;
      for (const f of Object.values(net.gisOverlays)) {
        if (!f.visible || f.points.length === 0) continue;
        if (f.geometryType === 'point') {
          const p = f.points[0];
          ctx.fillStyle = f.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1, 1.6 * inv);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(3.5, 5.5 * inv), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (f.geometryType === 'line' && f.points.length >= 2) {
          ctx.strokeStyle = f.color;
          ctx.lineWidth = Math.max(1.8, 3 * inv);
          ctx.beginPath();
          f.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
        } else if (f.geometryType === 'polygon' && f.points.length >= 3) {
          ctx.fillStyle = `${f.color}2e`;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = Math.max(1.2, 2 * inv);
          ctx.beginPath();
          f.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 5d. Phase F: Zero-paid-API Live Traffic / Hourly Profile glowing corridors
    const liveLay = net.layers?.[SPECIALIZED_LAYER_IDS.liveTraffic];
    if (net.liveTraffic?.enabled && (!liveLay || liveLay.visible)) {
      ctx.save();
      ctx.globalAlpha = liveLay?.opacity ?? 0.88;
      ctx.lineCap = 'round';
      for (const obs of Object.values(net.liveTraffic.observations)) {
        const e = net.edges[obs.edgeId];
        if (!e || e.closed || e.isAlley) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c) continue;
        ctx.strokeStyle = trafficRatioColor(obs.ratio);
        ctx.lineWidth = Math.max(3.2, getEdgeTotalWidth(e) * 0.42);
        ctx.beginPath();
        ctx.moveTo(c.p0.x, c.p0.y);
        ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Phase G: Weather-closed riverbank floodways & active rain/manual accidents
    ctx.save();
    for (const e of Object.values(net.edges)) {
      if (!e.closedByWeather) continue;
      const c = getEdgeCurve(e, net.nodes);
      if (!c) continue;
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.72)';
      ctx.lineWidth = Math.max(3, getEdgeTotalWidth(e) * 0.55);
      ctx.setLineDash([10 * inv, 7 * inv]);
      ctx.beginPath();
      ctx.moveTo(c.p0.x, c.p0.y);
      ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (z > 0.25) {
        const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
        ctx.fillStyle = '#7f1d1d';
        ctx.font = `800 ${7.4 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.elevation === -1 ? 'مسدود · آب‌گرفتگی زیرگذر' : 'مسدود · سیلاب کنارگذر', mid.x, mid.y - 8 * inv);
      }
    }
    if (net.incidents && net.incidents.length > 0) {
      for (const inc of net.incidents) {
        const e = net.edges[inc.edgeId];
        if (!e) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c) continue;
        const p = quadPoint(c.p0, c.p1, c.p2, Math.max(0.05, Math.min(0.95, inc.stationM / Math.max(1, c.length))));
        const pulse = 1 + 0.2 * Math.sin(state.timeSec * 8);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = inc.severity === 'major' ? 'rgba(220, 38, 38, 0.28)' : 'rgba(245, 158, 11, 0.28)';
        ctx.beginPath();
        ctx.arc(0, 0, 12 * inv * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = inc.severity === 'major' ? '#dc2626' : '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.2, 1.8 * inv);
        ctx.beginPath();
        ctx.moveTo(0, -7 * inv);
        ctx.lineTo(7 * inv, 5.5 * inv);
        ctx.lineTo(-7 * inv, 5.5 * inv);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (z > 0.3) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${6.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', 0, 1.4 * inv);
          ctx.fillStyle = '#7f1d1d';
          ctx.font = `800 ${6.8 * inv}px Vazirmatn, sans-serif`;
          ctx.fillText(`تصادف (${Math.max(1, Math.ceil(inc.remainingSec))}s)`, 0, -13 * inv);
        }
        ctx.restore();
      }
    }
    ctx.restore();

    // 6b. Phase H: Plastic-separated BRT / Bus-only lane segments with broken bollard gaps (Setad <-> Namazi)
    const blLay = net.layers?.[SPECIALIZED_LAYER_IDS.busLanes];
    if (!blLay || blLay.visible) {
      ctx.save();
      for (const e of Object.values(net.edges)) {
        if (!e.busLaneSegments?.length) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c || c.length < 10) continue;
        for (const seg of e.busLaneSegments) {
          if (!seg.exclusive) continue;
          const dirs: Array<'fwd' | 'bwd'> = seg.dir === 'both' ? ['fwd', 'bwd'] : [seg.dir];
          for (const dir of dirs) {
            const maxL = dir === 'fwd' ? e.lanesForward : e.lanesBackward;
            if (maxL <= 0) continue;
            const lIdx = Math.max(0, Math.min(maxL - 1, seg.laneIndex));
            const s0 = Math.max(0, seg.startM);
            const s1 = Math.min(c.length, seg.endM);
            if (s1 - s0 < 4) continue;
            const steps = Math.max(6, Math.ceil((s1 - s0) / 8));
            const off = getLaneOffset(e, dir, lIdx);
            const sign = dir === 'fwd' ? 1 : -1;
            ctx.strokeStyle = 'rgba(190, 18, 60, 0.34)';
            ctx.lineWidth = e.laneWidth * 0.85;
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const sm = s0 + (i / steps) * (s1 - s0);
              const t = Math.max(0, Math.min(1, sm / c.length));
              const p = quadPoint(c.p0, c.p1, c.p2, t);
              const tg = quadTangent(c.p0, c.p1, c.p2, t);
              const wx = p.x - tg.y * off * sign;
              const wy = p.y + tg.x * off * sign;
              if (i === 0) ctx.moveTo(wx, wy);
              else ctx.lineTo(wx, wy);
            }
            ctx.stroke();
            // Orange/white plastic bollards along lane edge, with visible gaps at brokenGapStationsM!
            if (seg.hasPlasticSeparator && z > 0.35) {
              const bOff = off + (lIdx === 0 ? -e.laneWidth * 0.5 : e.laneWidth * 0.5);
              for (let sm = s0; sm <= s1; sm += 6) {
                const isBroken = seg.brokenGapStationsM.some((g) => Math.abs(sm - g) <= 7);
                const t = Math.max(0, Math.min(1, sm / c.length));
                const p = quadPoint(c.p0, c.p1, c.p2, t);
                const tg = quadTangent(c.p0, c.p1, c.p2, t);
                const wx = p.x - tg.y * bOff * sign;
                const wy = p.y + tg.x * bOff * sign;
                if (isBroken) {
                  ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
                  ctx.lineWidth = Math.max(1, 1.4 * inv);
                  ctx.beginPath();
                  ctx.arc(wx, wy, 2.2 * inv, 0, Math.PI * 2);
                  ctx.stroke();
                } else {
                  ctx.fillStyle = Math.floor(sm / 6) % 2 === 0 ? '#f97316' : '#ffffff';
                  ctx.beginPath();
                  ctx.arc(wx, wy, Math.max(1.2, 2.0 * inv), 0, Math.PI * 2);
                  ctx.fill();
                }
              }
            }
          }
        }
      }
      ctx.restore();
    }

    // 6c. Phase I: Active Mobility Paths (bike lanes, protected bikeways, ped walkways, overpasses)
    const actLay = net.layers?.[SPECIALIZED_LAYER_IDS.activeMobility];
    if (net.activePaths?.length && (!actLay || actLay.visible)) {
      ctx.save();
      ctx.globalAlpha = actLay?.opacity ?? 0.95;
      for (const ap of net.activePaths) {
        if (!ap.enabled || ap.points.length < 2) continue;
        const isBike = ap.mode === 'bike_lane' || ap.mode === 'bike_protected';
        ctx.strokeStyle =
          ap.mode === 'bike_protected' ? '#059669' : ap.mode === 'bike_lane' ? '#10b981' : ap.mode === 'ped_overpass' ? '#d97706' : '#64748b';
        ctx.lineWidth = Math.max(2.2, ap.widthM * 0.72);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (ap.mode === 'bike_lane' || ap.mode === 'ped_overpass') ctx.setLineDash([7 * inv, 5 * inv]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ap.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.setLineDash([]);
        if (z > 0.35) {
          const mid = ap.points[Math.floor(ap.points.length * 0.5)];
          ctx.fillStyle = isBike ? '#065f46' : '#334155';
          ctx.font = `700 ${6.2 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(ap.name, mid.x, mid.y - 6 * inv);
        }
      }
      ctx.restore();
    }

    // 6d. Phase I: Road safety markings, cat eyes, reflective curbs, ped guardrails & colored bumps
    const mkLay = net.layers?.[SPECIALIZED_LAYER_IDS.markingsSafety];
    if (!mkLay || mkLay.visible) {
      const isNightGlow = net.timeOfDay === 'night';
      ctx.save();
      for (const e of Object.values(net.edges)) {
        if (!e.safetyFeatures?.length) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c || c.length < 8) continue;
        const halfW = getEdgeTotalWidth(e) * 0.5;
        for (const sf of e.safetyFeatures) {
          if (!sf.enabled) continue;
          const s0 = Math.max(0, sf.startM);
          const s1 = Math.min(c.length, sf.endM);
          if (s1 < s0) continue;
          const lat = sf.side === 0 ? 0 : sf.side * (halfW + (sf.kind === 'ped_guardrail' ? 0.6 : -0.25));
          if (sf.kind === 'cat_eyes' && z > 0.3) {
            for (let sm = s0; sm <= s1; sm += 6) {
              const p = quadPoint(c.p0, c.p1, c.p2, Math.max(0, Math.min(1, sm / c.length)));
              const tg = quadTangent(c.p0, c.p1, c.p2, Math.max(0, Math.min(1, sm / c.length)));
              const wx = p.x - tg.y * lat;
              const wy = p.y + tg.x * lat;
              ctx.fillStyle = isNightGlow ? '#fef08a' : '#eab308';
              ctx.beginPath();
              ctx.arc(wx, wy, (isNightGlow ? 2.4 : 1.5) * inv, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (sf.kind === 'no_stopping_curb') {
            // Double solid yellow curb marking (distinct from dashed reflective curbs)
            const steps = Math.max(4, Math.ceil((s1 - s0) / 10));
            const offPair = [-0.55, 0.55];
            ctx.strokeStyle = isNightGlow ? '#fef08a' : '#eab308';
            ctx.lineWidth = Math.max(1.5, 1.9 * inv);
            ctx.setLineDash([]);
            for (const o of offPair) {
              ctx.beginPath();
              for (let i = 0; i <= steps; i++) {
                const t = Math.max(0, Math.min(1, (s0 + (i / steps) * (s1 - s0)) / c.length));
                const p = quadPoint(c.p0, c.p1, c.p2, t);
                const tg = quadTangent(c.p0, c.p1, c.p2, t);
                const wx = p.x - tg.y * (lat + o);
                const wy = p.y + tg.x * (lat + o);
                if (i === 0) ctx.moveTo(wx, wy);
                else ctx.lineTo(wx, wy);
              }
              ctx.stroke();
            }
          } else if (sf.kind === 'reflective_median_curb' || sf.kind === 'reflective_side_curb') {
            ctx.strokeStyle = sf.kind === 'reflective_median_curb' ? (isNightGlow ? '#7dd3fc' : '#0284c7') : (isNightGlow ? '#fef08a' : '#eab308');
            ctx.lineWidth = Math.max(1.8, (isNightGlow ? 3.2 : 2.1) * inv);
            ctx.setLineDash([5 * inv, 4 * inv]);
            ctx.beginPath();
            const steps = Math.max(4, Math.ceil((s1 - s0) / 10));
            for (let i = 0; i <= steps; i++) {
              const t = Math.max(0, Math.min(1, (s0 + (i / steps) * (s1 - s0)) / c.length));
              const p = quadPoint(c.p0, c.p1, c.p2, t);
              const tg = quadTangent(c.p0, c.p1, c.p2, t);
              const wx = p.x - tg.y * lat;
              const wy = p.y + tg.x * lat;
              if (i === 0) ctx.moveTo(wx, wy);
              else ctx.lineTo(wx, wy);
            }
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (sf.kind === 'ped_guardrail') {
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = Math.max(1.8, 2.4 * inv);
            ctx.beginPath();
            const steps = Math.max(4, Math.ceil((s1 - s0) / 10));
            for (let i = 0; i <= steps; i++) {
              const t = Math.max(0, Math.min(1, (s0 + (i / steps) * (s1 - s0)) / c.length));
              const p = quadPoint(c.p0, c.p1, c.p2, t);
              const tg = quadTangent(c.p0, c.p1, c.p2, t);
              const wx = p.x - tg.y * lat;
              const wy = p.y + tg.x * lat;
              if (i === 0) ctx.moveTo(wx, wy);
              else ctx.lineTo(wx, wy);
            }
            ctx.stroke();
            ctx.strokeStyle = '#f8fafc';
            ctx.setLineDash([2.5 * inv, 4 * inv]);
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (sf.kind === 'colored_bump_paint') {
            const p = quadPoint(c.p0, c.p1, c.p2, Math.max(0, Math.min(1, ((s0 + s1) * 0.5) / c.length)));
            ctx.fillStyle = '#f97316';
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(3, 4.5 * inv), 0, Math.PI * 2);
            ctx.fill();
          } else if ((sf.kind === 'school_ahead_text' || sf.kind === 'slow_text' || sf.kind === 'chevron_curve') && z > 0.42) {
            const p = quadPoint(c.p0, c.p1, c.p2, Math.max(0, Math.min(1, ((s0 + s1) * 0.5) / c.length)));
            ctx.fillStyle = sf.kind === 'chevron_curve' ? '#dc2626' : '#854d0e';
            ctx.font = `800 ${6.2 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(sf.kind === 'school_ahead_text' ? 'مدرسه' : sf.kind === 'slow_text' ? 'آهسته' : '‹‹‹', p.x, p.y);
          }
        }
      }
      ctx.restore();
    }

    // 6d-2. Phase O: Street Lighting Layer (LED halos, dim amber, red outage markers)
    const slLay = net.layers?.[SPECIALIZED_LAYER_IDS.streetLighting];
    if ((!slLay || slLay.visible) && z > 0.25) {
      const isDark = net.timeOfDay === "night" || net.timeOfDay === "dusk";
      ctx.save();
      for (const e of Object.values(net.edges)) {
        if (!e.lightingStatus) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c || c.length < 15) continue;
        const spacing = Math.max(15, e.lightingPoleSpacingM ?? 30);
        const poles = Math.max(1, Math.floor(c.length / spacing));
        for (let k = 0; k <= poles; k++) {
          const t = poles === 0 ? 0.5 : k / poles;
          const p = quadPoint(c.p0, c.p1, c.p2, t);
          if (e.lightingStatus === "good") {
            ctx.fillStyle = isDark ? "rgba(254, 240, 138, 0.34)" : "rgba(250, 204, 21, 0.2)";
            ctx.beginPath();
            ctx.arc(p.x, p.y, (isDark ? 14 : 7) * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2.3 * inv, 0, Math.PI * 2);
            ctx.fill();
          } else if (e.lightingStatus === "dim") {
            ctx.fillStyle = isDark ? "rgba(251, 146, 60, 0.26)" : "rgba(251, 146, 60, 0.16)";
            ctx.beginPath();
            ctx.arc(p.x, p.y, (isDark ? 9 : 5.5) * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fb923c";
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2.1 * inv, 0, Math.PI * 2);
            ctx.fill();
          } else if (e.lightingStatus === "out") {
            ctx.strokeStyle = "#ef4444";
            ctx.lineWidth = 1.6 * inv;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3.6 * inv, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            ctx.fillStyle = "#334155";
            ctx.fillRect(p.x - 2 * inv, p.y - 2 * inv, 4 * inv, 4 * inv);
          }
        }
      }
      ctx.restore();
    }

    // 6d-3. Phase P: Point-level Street Light Fixtures (maintenance outage codes!)
    if (net.streetLights && (!slLay || slLay.visible)) {
      ctx.save();
      for (const f of Object.values(net.streetLights)) {
        if (f.status === "out") {
          ctx.strokeStyle = "#dc2626";
          ctx.lineWidth = 2 * inv;
          ctx.beginPath();
          ctx.arc(f.x, f.y, 5.5 * inv, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(f.x - 3 * inv, f.y - 3 * inv);
          ctx.lineTo(f.x + 3 * inv, f.y + 3 * inv);
          ctx.moveTo(f.x + 3 * inv, f.y - 3 * inv);
          ctx.lineTo(f.x - 3 * inv, f.y + 3 * inv);
          ctx.stroke();
        } else if (f.status === "flicker") {
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.arc(f.x, f.y, 4 * inv, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "#16a34a";
          ctx.beginPath();
          ctx.arc(f.x, f.y, 3.2 * inv, 0, Math.PI * 2);
          ctx.fill();
        }
        if (z > 0.45 && f.status !== "ok") {
          ctx.fillStyle = "#7f1d1d";
          ctx.font = `800 ${5.6 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(f.code, f.x, f.y - 7.5 * inv);
        }
      }
      ctx.restore();
    }

    // 6d-4. Phase P: Asphalt Pavement Distress Layer (potholes, utility sinkage, cracks, rutting)
    const pvLay = net.layers?.[SPECIALIZED_LAYER_IDS.pavementCondition];
    if ((!pvLay || pvLay.visible) && z > 0.25) {
      const isWet = (net.weather ?? "clear") !== "clear";
      ctx.save();
      for (const e of Object.values(net.edges)) {
        const hasInf = Boolean(e.infraDefects?.some((x) => !x.resolved));
        if (!e.asphaltDistresses?.length && !hasInf) continue;
        const c = getEdgeCurve(e, net.nodes);
        if (!c || c.length < 5) continue;
        if (e.asphaltDistresses?.some((d) => !d.repaired)) {
          const pci = computeEdgePci(e, c.length);
          ctx.strokeStyle = pci.color;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = Math.max(2.2, 3.2 * inv);
          ctx.beginPath();
          ctx.moveTo(c.p0.x, c.p0.y);
          ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        for (const inf of e.infraDefects ?? []) {
          if (inf.resolved) continue;
          const ti = Math.max(0, Math.min(1, inf.stationM / c.length));
          const pi = quadPoint(c.p0, c.p1, c.p2, ti);
          if (inf.kind === "clogged_grate") {
            ctx.fillStyle = isWet ? "#0284c7" : "#0369a1";
            ctx.beginPath();
            ctx.arc(pi.x, pi.y, (isWet ? 6.5 : 4.2) * inv, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#e0f2fe";
            ctx.lineWidth = 1.1 * inv;
            ctx.stroke();
          } else {
            ctx.fillStyle = inf.kind === "tree_sign_block" ? "#15803d" : "#d97706";
            ctx.beginPath();
            ctx.arc(pi.x, pi.y, 4.4 * inv, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        for (const d of e.asphaltDistresses ?? []) {
          if (d.repaired) continue;
          const tMid = Math.max(0, Math.min(1, ((d.startM + d.endM) * 0.5) / c.length));
          const p = quadPoint(c.p0, c.p1, c.p2, tMid);
          if (d.type === "pothole") {
            ctx.fillStyle = isWet ? "#0369a1" : "#1e293b";
            ctx.strokeStyle = isWet ? "#7dd3fc" : "#ef4444";
            ctx.lineWidth = 1.4 * inv;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, 5.2 * inv, 3.5 * inv, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else if (d.type === "utility_patch_sink") {
            ctx.fillStyle = "rgba(127, 29, 29, 0.65)";
            ctx.fillRect(p.x - 6 * inv, p.y - 3.5 * inv, 12 * inv, 7 * inv);
          } else {
            ctx.strokeStyle = d.type === "rutting" ? "#b45309" : "#475569";
            ctx.lineWidth = 2.4 * inv;
            ctx.setLineDash([4 * inv, 3 * inv]);
            const t0 = Math.max(0, Math.min(1, d.startM / c.length));
            const t1 = Math.max(0, Math.min(1, d.endM / c.length));
            const p0 = quadPoint(c.p0, c.p1, c.p2, t0);
            const p1 = quadPoint(c.p0, c.p1, c.p2, t1);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
      ctx.restore();
    }

    // 6d-5. Phase R: Open-ended Custom Layer Features (junctions, bridges, manholes, river bypasses, imported GeoJSON/CSV/KML/WKT)
    if (net.customLayerFeatures?.length) {
      ctx.save();
      for (const cf of net.customLayerFeatures) {
        const lay = net.layers?.[cf.layerId];
        if (lay && !lay.visible) continue;
        const col = lay?.color ?? "#0ea5e9";
        ctx.globalAlpha = lay?.opacity ?? 0.9;
        if (cf.geomType === "point" && cf.points[0]) {
          const p = cf.points[0];
          ctx.fillStyle = col;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.4 * inv;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.8 * inv, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (z > 0.4 && cf.name) {
            ctx.fillStyle = "#0f172a";
            ctx.font = `700 ${5.8 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = "center";
            ctx.fillText(cf.name, p.x, p.y - 7 * inv);
          }
        } else if (cf.geomType === "line" && cf.points.length >= 2) {
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(2, 3 * inv);
          ctx.beginPath();
          cf.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
        } else if (cf.geomType === "polygon" && cf.points.length >= 3) {
          ctx.fillStyle = col;
          ctx.globalAlpha = (lay?.opacity ?? 0.9) * 0.25;
          ctx.beginPath();
          cf.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = lay?.opacity ?? 0.9;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8 * inv;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 6d-5.5. Phase AB: Faded Historical Police Presence Spots (3h–30d repeat-likelihood memory!)
    if (net.crowdReports?.length) {
      const histPolice = computeHistoricalPoliceSpots(net.crowdReports);
      if (histPolice.length > 0) {
        ctx.save();
        for (const hp of histPolice) {
          ctx.globalAlpha = hp.tier === 'recent' ? 0.48 : 0.28;
          ctx.fillStyle = hp.category === 'police_opposite' ? "#60a5fa" : "#4f46e5";
          ctx.strokeStyle = hp.tier === 'recent' ? "#f59e0b" : "#94a3b8";
          ctx.lineWidth = 1.6 * inv;
          ctx.setLineDash([3 * inv, 2.5 * inv]);
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 7.2 * inv, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          if (z > 0.45) {
            ctx.globalAlpha = hp.tier === 'recent' ? 0.72 : 0.48;
            ctx.fillStyle = "#1e1b4b";
            ctx.font = `700 ${4.4 * inv}px Vazirmatn, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.fillText(`سابقه پلیس ${hp.likelihoodPct}٪`, hp.x, hp.y + 8.5 * inv);
          }
        }
        ctx.restore();
      }
    }

    // 6d-6. Phase R: Normalized Crowdsourced Mobile Field Reports (consensus badges!)
    if (net.normalizedCrowdClusters?.length) {
      ctx.save();
      for (const cl of net.normalizedCrowdClusters) {
        if (cl.promoted) continue;
        const meta = CROWD_CATEGORY_META[cl.category];
        ctx.fillStyle = meta.color;
        ctx.strokeStyle = cl.consensus === "verified" ? "#facc15" : "#ffffff";
        ctx.lineWidth = (cl.consensus === "verified" ? 2.4 : 1.4) * inv;
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, 6.2 * inv, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (z > 0.35) {
          ctx.fillStyle = "#ffffff";
          ctx.font = `800 ${4.8 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`${cl.reportCount}`, cl.x, cl.y);
        }
      }
      ctx.restore();
    }

    // 6d-7. Phase S/T/Z: Active Turn-by-Turn Navigation Route Highlight + Alternative Routes Preview!
    if (net.activeNavRoute && net.activeNavRoute.points.length >= 2) {
      ctx.save();
      if (net.activeNavRoute.altRoutes && net.activeNavRoute.altRoutes.length > 0) {
        for (const alt of net.activeNavRoute.altRoutes) {
          if (alt.points.length < 2) continue;
          ctx.strokeStyle = alt.color || "#64748b";
          ctx.globalAlpha = 0.42;
          ctx.lineWidth = Math.max(3, 4.2 * inv);
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          ctx.setLineDash([6 * inv, 5 * inv]);
          ctx.beginPath();
          alt.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      if (net.activeNavRoute.traveledPoints && net.activeNavRoute.traveledPoints.length >= 2) {
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = Math.max(4, 5.2 * inv);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        net.activeNavRoute.traveledPoints.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
      ctx.strokeStyle = net.activeNavRoute.color;
      ctx.lineWidth = Math.max(4.5, 6 * inv);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      net.activeNavRoute.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1.5, 2 * inv);
      ctx.setLineDash([8 * inv, 6 * inv]);
      ctx.stroke();
      ctx.setLineDash([]);
      const st = net.activeNavRoute.points[0];
      const en = net.activeNavRoute.points[net.activeNavRoute.points.length - 1];
      ctx.fillStyle = "#16a34a";
      ctx.beginPath(); ctx.arc(st.x, st.y, 6.5 * inv, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#dc2626";
      ctx.beginPath(); ctx.arc(en.x, en.y, 6.5 * inv, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 6e. Phase I: Road Safety Blackspots (fatal / injury / PDO)
    const bsLay = net.layers?.[SPECIALIZED_LAYER_IDS.blackspots];
    if (net.blackspots?.length && (!bsLay || bsLay.visible)) {
      ctx.save();
      for (const b of net.blackspots) {
        if (b.resolved) continue;
        const col = b.severity === 'fatal' ? '#7f1d1d' : b.severity === 'injury' ? '#ea580c' : '#eab308';
        const rad = (b.severity === 'fatal' ? 11 : b.severity === 'injury' ? 9 : 7) * inv;
        const pulse = 1 + 0.14 * Math.sin(state.timeSec * 4.2);
        ctx.fillStyle = b.severity === 'fatal' ? 'rgba(127, 29, 29, 0.28)' : b.severity === 'injury' ? 'rgba(234, 88, 12, 0.24)' : 'rgba(234, 179, 8, 0.24)';
        ctx.beginPath();
        ctx.arc(b.x, b.y, rad * 1.45 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.2, 1.8 * inv);
        ctx.beginPath();
        ctx.arc(b.x, b.y, rad * 0.78, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (z > 0.35) {
          ctx.fillStyle = b.severity === 'pdo' ? '#0f172a' : '#ffffff';
          ctx.font = `800 ${5.4 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${b.fatalCount + b.injuryCount + b.pdoCount}`, b.x, b.y + 0.3 * inv);
        }
      }
      ctx.restore();
    }

    // 7. Phase D: Active Detour Scenario dead-end warnings (no_exit / no_entry)
    if (net.activeScenarioId) {
      const deadEnds = detectDeadEnds(net);
      for (const de of deadEnds) {
        ctx.save();
        ctx.translate(de.x, de.y);
        const pulse = 1 + 0.14 * Math.sin(state.timeSec * 5.2);
        ctx.strokeStyle = '#dc2626';
        ctx.fillStyle = 'rgba(220, 38, 38, 0.2)';
        ctx.lineWidth = Math.max(1.2, 2.2 * inv);
        ctx.beginPath();
        ctx.arc(0, 0, 14 * inv * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#991b1b';
        ctx.font = `800 ${7.8 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(de.kind === 'no_exit' ? 'بن‌بست خروجی!' : 'بدون ورودی!', 0, -20 * inv);
        ctx.restore();
      }
    }
  }

  private drawCrosswalks(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const z = state.camera.zoom;
    if (z < 0.22) return;
    for (const e of Object.values(state.net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(state.net, e) || !e.crosswalks || e.crosswalks.length === 0) continue;
      const curve = getEdgeCurve(e, state.net.nodes);
      if (!curve) continue;
      const totalW = getEdgeTotalWidth(e);
      const halfW = totalW * 0.5;
      for (const cw of e.crosswalks) {
        if (!cw.enabled) continue;
        const s = Math.max(2, Math.min(curve.length - 2, cw.stationM));
        const t = sToT(curve, s);
        const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
        const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
        const h = Math.atan2(tan.y, tan.x);
        const stripes = Math.max(4, Math.round(totalW / 1.15));
        const stripeStep = totalW / stripes;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(h);
        // Crisp white zebra stripes across entire carriageway width
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        for (let k = 0; k < stripes; k++) {
          const y0 = -halfW + (k + 0.16) * stripeStep;
          ctx.fillRect(-cw.widthM * 0.5, y0, cw.widthM, stripeStep * 0.62);
        }
        // Animated pedestrians matching the deterministic crossing wave in engine.ts!
        if (cw.pedFlowPerHour > 0 && z > 0.35) {
          const period = Math.max(10, 3600 / Math.max(20, cw.pedFlowPerHour));
          const phase = (state.timeSec + cw.stationM * 0.37) % period;
          const activeDur = Math.min(period * 0.6, 5.5);
          if (phase < activeDur) {
            const u = phase / activeDur;
            const nPeds = Math.max(1, Math.min(3, Math.round(cw.pedFlowPerHour / 260)));
            for (let pi = 0; pi < nPeds; pi++) {
              const dir = pi % 2 === 0 ? 1 : -1;
              const offU = Math.max(0, Math.min(1, u + pi * 0.12 - 0.06));
              const py = dir > 0 ? -halfW - 1 + offU * (totalW + 2) : halfW + 1 - offU * (totalW + 2);
              const px = (pi - (nPeds - 1) * 0.5) * 0.9;
              ctx.fillStyle = '#0f172a';
              ctx.beginPath();
              ctx.arc(px, py, 0.52, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = pi === 0 ? '#f59e0b' : '#38bdf8';
              ctx.beginPath();
              ctx.arc(px, py, 0.34, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }
    }
  }

  private drawWorkZonesAndParking(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const z = state.camera.zoom;
    const inv = 1 / Math.max(0.18, Math.min(2.2, z));
    for (const e of Object.values(state.net.edges)) {
      if (e.elevation !== elev || !isEdgeVisible(state.net, e)) continue;
      const hasWz = e.workZones && e.workZones.length > 0;
      const hasCp = e.curbParking && e.curbParking.length > 0;
      if (!hasWz && !hasCp) continue;

      const curve = getEdgeCurve(e, state.net.nodes);
      if (!curve) continue;
      const totalW = getEdgeTotalWidth(e);
      const halfW = totalW * 0.5;
      const sampleAtM = (sM: number) => {
        const t = Math.max(0, Math.min(1, sM / Math.max(0.5, curve.length)));
        const p = quadPoint(curve.p0, curve.p1, curve.p2, t);
        const tan = quadTangent(curve.p0, curve.p1, curve.p2, t);
        const n = rightNormal(tan.x, tan.y);
        return { p, tan, n };
      };

      // 1) Curbside parked cars
      if (hasCp) {
        const palette = ['#64748b', '#94a3b8', '#475569', '#e2e8f0', '#cbd5e1', '#1e293b', '#b91c1c', '#0369a1'];
        for (const cp of e.curbParking!) {
          if (!cp.enabled || cp.occupancy <= 0.05) continue;
          const s0 = Math.max(0, Math.min(curve.length, Math.min(cp.startM, cp.endM)));
          const s1 = Math.max(0, Math.min(curve.length, Math.max(cp.startM, cp.endM)));
          if (s1 - s0 < 4) continue;
          const sides: number[] = cp.side === 'both' ? [1, -1] : cp.side === 'right' ? [1] : [-1];
          const carSpacing = 6.2;
          for (const sgn of sides) {
            const lat = sgn * (halfW - 1.05);
            let idx = 0;
            for (let s = s0 + 2.5; s <= s1 - 2.5; s += carSpacing) {
              // Deterministic pseudo-random presence matching cp.occupancy
              const hash = Math.abs(Math.sin((idx + 1) * 12.9898 + s0 * 78.233 + sgn * 37.7)) % 1;
              idx++;
              if (hash > cp.occupancy) continue;
              const { p, tan, n } = sampleAtM(s);
              ctx.save();
              ctx.translate(p.x + n.x * lat, p.y + n.y * lat);
              ctx.rotate(Math.atan2(tan.y, tan.x));
              ctx.fillStyle = palette[idx % palette.length];
              ctx.strokeStyle = '#1e293b';
              ctx.lineWidth = 0.25;
              this.roundRect(ctx, -2.1, -0.88, 4.2, 1.76, 0.45);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
              ctx.fillRect(-0.85, -0.68, 1.7, 1.36);
              ctx.restore();
            }
          }
        }
      }

      // 2) Partial-width excavation / roadwork zones
      if (hasWz) {
        for (const wz of e.workZones!) {
          if (!wz.enabled || wz.blockedWidthM <= 0.1) continue;
          const s0 = Math.max(0, Math.min(curve.length, Math.min(wz.startM, wz.endM)));
          const s1 = Math.max(0, Math.min(curve.length, Math.max(wz.startM, wz.endM)));
          if (s1 - s0 < 1) continue;

          // Compute exact lateral [latA, latB] in edge rightNormal coordinates (+halfW = right curb, -halfW = left curb)
          const bw = Math.min(totalW, wz.blockedWidthM);
          let latA: number;
          let latB: number;
          if (wz.anchor === 'right_curb') {
            latB = halfW - Math.max(0, wz.offsetFromAnchorM);
            latA = Math.max(-halfW, latB - bw);
          } else if (wz.anchor === 'left_curb') {
            latA = -halfW + Math.max(0, wz.offsetFromAnchorM);
            latB = Math.min(halfW, latA + bw);
          } else {
            const cOff = wz.offsetFromAnchorM || 0;
            latA = Math.max(-halfW, cOff - bw * 0.5);
            latB = Math.min(halfW, cOff + bw * 0.5);
          }

          const steps = Math.max(4, Math.min(20, Math.ceil((s1 - s0) / 8)));
          const ptsA: Point2D[] = [];
          const ptsB: Point2D[] = [];
          for (let i = 0; i <= steps; i++) {
            const s = s0 + ((s1 - s0) * i) / steps;
            const { p, n } = sampleAtM(s);
            ptsA.push({ x: p.x + n.x * latA, y: p.y + n.y * latA });
            ptsB.push({ x: p.x + n.x * latB, y: p.y + n.y * latB });
          }

          ctx.save();
          // Clip diagonal yellow-black hazard striping inside the exact excavation polygon!
          ctx.beginPath();
          ctx.moveTo(ptsA[0].x, ptsA[0].y);
          for (let i = 1; i < ptsA.length; i++) ctx.lineTo(ptsA[i].x, ptsA[i].y);
          for (let i = ptsB.length - 1; i >= 0; i--) ctx.lineTo(ptsB[i].x, ptsB[i].y);
          ctx.closePath();
          ctx.fillStyle = wz.barrier === 'new_jersey' ? '#fbbf24' : wz.barrier === 'scaffolding' ? '#fb923c' : '#fde047';
          ctx.fill();
          ctx.save();
          ctx.clip();
          const sStart = sampleAtM(s0);
          const sEnd = sampleAtM(s1);
          const spanLen = Math.max(1, s1 - s0);
          ctx.strokeStyle = 'rgba(24, 24, 27, 0.72)';
          ctx.lineWidth = Math.max(0.55, 1.15);
          for (let ds = -totalW; ds <= spanLen + totalW; ds += 2.6) {
            const sA = sampleAtM(s0 + ds);
            const sB = sampleAtM(s0 + ds + 1.8);
            ctx.beginPath();
            ctx.moveTo(sA.p.x + sA.n.x * (latA - 0.5), sA.p.y + sA.n.y * (latA - 0.5));
            ctx.lineTo(sB.p.x + sB.n.x * (latB + 0.5), sB.p.y + sB.n.y * (latB + 0.5));
            ctx.stroke();
          }
          ctx.restore();
          ctx.strokeStyle = wz.barrier === 'new_jersey' ? '#57534e' : '#b45309';
          ctx.lineWidth = wz.barrier === 'new_jersey' ? 1.1 : 0.75;
          ctx.stroke();

          // Entry/Exit taper safety cones leading vehicles smoothly around the excavation!
          const coneLat = wz.anchor === 'left_curb' ? latB : latA;
          const baseCurbLat = wz.anchor === 'left_curb' ? -halfW : wz.anchor === 'right_curb' ? halfW : 0;
          const drawCone = (pt: Point2D) => {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, Math.max(0.45, Math.min(0.95, 2.5 * inv)), 0, Math.PI * 2);
            ctx.fillStyle = '#f97316';
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = Math.max(0.18, 0.7 * inv);
            ctx.stroke();
          };
          if (wz.taperInM > 1) {
            const tCount = Math.max(3, Math.min(6, Math.round(wz.taperInM / 4)));
            for (let k = 0; k < tCount; k++) {
              const f = k / tCount;
              const sc = Math.max(0, s0 - wz.taperInM * (1 - f));
              const { p, n } = sampleAtM(sc);
              const l = baseCurbLat + (coneLat - baseCurbLat) * f;
              drawCone({ x: p.x + n.x * l, y: p.y + n.y * l });
            }
          }
          if (wz.taperOutM > 1) {
            const tCount = Math.max(3, Math.min(6, Math.round(wz.taperOutM / 4)));
            for (let k = 1; k <= tCount; k++) {
              const f = k / tCount;
              const sc = Math.min(curve.length, s1 + wz.taperOutM * f);
              const { p, n } = sampleAtM(sc);
              const l = coneLat + (baseCurbLat - coneLat) * f;
              drawCone({ x: p.x + n.x * l, y: p.y + n.y * l });
            }
          }
          // Workzone readout badge when zoomed in
          if (z > 0.45) {
            const mx = (sStart.p.x + sEnd.p.x) * 0.5 + (sStart.n.x + sEnd.n.x) * 0.5 * ((latA + latB) * 0.5);
            const my = (sStart.p.y + sEnd.p.y) * 0.5 + (sStart.n.y + sEnd.n.y) * 0.5 * ((latA + latB) * 0.5);
            const remW = Math.max(0, totalW - bw);
            const txt = `حفاری ${bw.toFixed(1)}m · باقی ${remW.toFixed(1)}m`;
            ctx.font = `700 ${9 * inv}px Vazirmatn, sans-serif`;
            const tw = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(24,24,27,0.88)';
            this.roundRect(ctx, mx - tw * 0.5 - 4 * inv, my - 16 * inv, tw + 8 * inv, 13 * inv, 3 * inv);
            ctx.fill();
            ctx.fillStyle = '#fde047';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, mx, my - 9.5 * inv);
          }
          ctx.restore();
        }
      }
    }
  }

  /** Renders precision-edited / custom-drawn channelization & gore islands (لچکی‌ها) */
  private drawWidthOverrides(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const z = state.camera.zoom;
    const inv = 1 / Math.max(0.05, z);
    const showCad = state.tool === 'geometry';
    for (const e of Object.values(state.net.edges)) {
      if (e.elevation !== elev || !e.widthOverrides?.length || !isEdgeVisible(state.net, e)) continue;
      const roadFill = this.getEdgeFillColor(e, state, elev < 0);
      const curbCol = '#6f7880';
      for (const ov of e.widthOverrides) {
        const strips = computeWidthOverrideSidePolygons(e, state.net.nodes, ov);
        for (const st of strips) {
          if (st.polygon.length < 3) continue;
          const accent = st.kind === 'widen' ? '#047857' : '#b45309';
          const accentSoft = st.kind === 'widen' ? 'rgba(16, 185, 129, 0.28)' : 'rgba(245, 158, 11, 0.28)';

          const tracePoly = (pts: Point2D[]) => {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.closePath();
          };
          const traceLine = (pts: Point2D[]) => {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          };

          ctx.save();
          // 1) Draw exact outer/inner curb band (0.9m thick) strictly OUTSIDE the asphalt so ΔW is never swallowed!
          if (st.outerCurbPolygon.length >= 3) {
            tracePoly(st.outerCurbPolygon);
            ctx.fillStyle = curbCol;
            ctx.fill();
          }

          // 2) Draw exact new asphalt bay (widen) or cream cutout wiping away removed asphalt + old curb (narrow)
          tracePoly(st.polygon);
          ctx.fillStyle = st.kind === 'widen' ? roadFill : '#efeee8';
          ctx.fill();

          // 3) Subtle CAD hatching + tint over the exact changed bay so even +0.5m / +1.0m stands out clearly
          if (showCad) {
            ctx.save();
            tracePoly(st.polygon);
            ctx.fillStyle = accentSoft;
            ctx.fill();
            ctx.clip();
            const span = Math.max(st.spanM, 20) + 12;
            const ang = Math.atan2(st.midTangent.y, st.midTangent.x) + Math.PI / 4;
            ctx.translate(st.midNewPt.x, st.midNewPt.y);
            ctx.rotate(ang);
            ctx.strokeStyle = st.kind === 'widen' ? 'rgba(6, 95, 70, 0.45)' : 'rgba(180, 83, 9, 0.45)';
            ctx.lineWidth = Math.max(0.18, 0.85 * inv);
            const hStep = Math.max(1.4, 7 * inv);
            for (let x = -span; x <= span; x += hStep) {
              ctx.beginPath();
              ctx.moveTo(x, -span);
              ctx.lineTo(x, span);
              ctx.stroke();
            }
            ctx.restore();
          }

          // 4) Crisp dashed reference seam along original curb (`hw`) so contractor sees demolition/tie-in line
          if (st.baseCurbLine.length >= 2) {
            traceLine(st.baseCurbLine);
            ctx.strokeStyle = showCad ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.42)';
            ctx.lineWidth = Math.max(0.16, 1.0 * inv);
            ctx.setLineDash([Math.max(1.2, 4.5 * inv), Math.max(0.8, 3.0 * inv)]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // 5) Thin sharp outer curb highlight edge along `newCurbLine`
          if (st.newCurbLine.length >= 2) {
            traceLine(st.newCurbLine);
            ctx.strokeStyle = showCad ? accent : 'rgba(15, 23, 42, 0.25)';
            ctx.lineWidth = Math.max(0.18, (showCad ? 1.5 : 0.7) * inv);
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          // 6) Full AutoCAD-style contractor dimensioning (offset CLEAR of road & centerline L=… pill!)
          const noteText = (ov.note ?? '').trim();
          const showDim = showCad || noteText.length > 0;
          if (showDim && st.dimSamples.length >= 2) {
            const dimClear = (showCad ? 34 : 20) * inv + (st.kind === 'widen' ? Math.max(0, st.deltaM) : 0) + 1.4;
            const hw = st.baseWidthM * 0.5;
            const offDim = hw + dimClear;
            const dimLine = st.dimSamples.map((d) => ({
              x: d.p.x + d.n.x * offDim,
              y: d.p.y + d.n.y * offDim,
            }));
            const s0Dim = dimLine[0];
            const s1Dim = dimLine[dimLine.length - 1];
            const midDim = dimLine[Math.floor(dimLine.length * 0.5)];

            const drawPill = (text: string, x: number, y: number, bg: string, fg: string, borderCol?: string, fontPx = 9.0) => {
              ctx.font = `700 ${fontPx * inv}px Vazirmatn, sans-serif`;
              const tw = ctx.measureText(text).width;
              const ph = (fontPx + 6) * inv;
              const pw = tw + 10 * inv;
              ctx.fillStyle = bg;
              this.roundRect(ctx, x - pw * 0.5, y - ph * 0.5, pw, ph, 4 * inv);
              ctx.fill();
              if (borderCol) {
                ctx.strokeStyle = borderCol;
                ctx.lineWidth = Math.max(0.15, 1.0 * inv);
                ctx.stroke();
              }
              ctx.fillStyle = fg;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(text, x, y);
            };

            const drawTick = (pt: Point2D, tan: Point2D, n: Point2D) => {
              const tk = 4.2 * inv;
              ctx.beginPath();
              ctx.moveTo(pt.x - (tan.x + n.x) * tk * 0.65, pt.y - (tan.y + n.y) * tk * 0.65);
              ctx.lineTo(pt.x + (tan.x + n.x) * tk * 0.65, pt.y + (tan.y + n.y) * tk * 0.65);
              ctx.stroke();
            };

            if (showCad) {
              // Witness lines at S1 and S2
              ctx.strokeStyle = accent;
              ctx.lineWidth = Math.max(0.15, 1.05 * inv);
              ctx.beginPath();
              ctx.moveTo(st.startBasePt.x, st.startBasePt.y);
              ctx.lineTo(s0Dim.x + st.dimSamples[0].n.x * 4 * inv, s0Dim.y + st.dimSamples[0].n.y * 4 * inv);
              ctx.moveTo(st.endBasePt.x, st.endBasePt.y);
              const lastN = st.dimSamples[st.dimSamples.length - 1].n;
              ctx.lineTo(s1Dim.x + lastN.x * 4 * inv, s1Dim.y + lastN.y * 4 * inv);
              ctx.stroke();

              // Taper witness lines
              if (st.taperInM > 0.2) {
                const idxIn = st.dimSamples.findIndex((d) => Math.abs(d.s - (st.sStart + st.taperInM)) < 0.15);
                if (idxIn > 0) {
                  const ptD = dimLine[idxIn];
                  ctx.strokeStyle = 'rgba(4, 120, 87, 0.55)';
                  ctx.setLineDash([2.5 * inv, 2.5 * inv]);
                  ctx.beginPath();
                  ctx.moveTo(st.tInNewPt.x, st.tInNewPt.y);
                  ctx.lineTo(ptD.x, ptD.y);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }
              }
              if (st.taperOutM > 0.2) {
                const idxOut = st.dimSamples.findIndex((d) => Math.abs(d.s - (st.sEnd - st.taperOutM)) < 0.15);
                if (idxOut > 0 && idxOut < dimLine.length - 1) {
                  const ptD = dimLine[idxOut];
                  ctx.strokeStyle = 'rgba(4, 120, 87, 0.55)';
                  ctx.setLineDash([2.5 * inv, 2.5 * inv]);
                  ctx.beginPath();
                  ctx.moveTo(st.tOutNewPt.x, st.tOutNewPt.y);
                  ctx.lineTo(ptD.x, ptD.y);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }
              }

              // Parallel length dimension line + CAD slash ticks
              traceLine(dimLine);
              ctx.strokeStyle = accent;
              ctx.lineWidth = Math.max(0.2, 1.35 * inv);
              ctx.stroke();
              drawTick(s0Dim, st.midTangent, st.dimSamples[0].n);
              drawTick(s1Dim, st.midTangent, lastN);

              // Width transverse arrow across the bay right at midpoint
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = Math.max(0.22, 2.4 * inv);
              ctx.beginPath();
              ctx.moveTo(st.midBasePt.x, st.midBasePt.y);
              ctx.lineTo(st.midNewPt.x, st.midNewPt.y);
              ctx.stroke();
              ctx.strokeStyle = accent;
              ctx.lineWidth = Math.max(0.16, 1.2 * inv);
              ctx.beginPath();
              ctx.moveTo(st.midBasePt.x, st.midBasePt.y);
              ctx.lineTo(st.midNewPt.x, st.midNewPt.y);
              ctx.stroke();

              // S1 and S2 station callout badges
              drawPill(`S1 ${formatStation(st.sStart)}`, s0Dim.x, s0Dim.y - st.dimSamples[0].n.y * 0 + st.dimSamples[0].n.y * 12 * inv, '#ffffff', '#0f172a', accent, 8.0);
              drawPill(`S2 ${formatStation(st.sEnd)}`, s1Dim.x + lastN.x * 12 * inv, s1Dim.y + lastN.y * 12 * inv, '#ffffff', '#0f172a', accent, 8.0);

              // Main dimension pill (L, ΔW side, total width before->after, tapers)
              const sideLbl = st.side === 'left' ? 'چپ' : 'راست';
              const taperTxt =
                st.taperInM > 0 || st.taperOutM > 0
                  ? ` · گذار ${st.taperInM.toFixed(1)}/${st.taperOutM.toFixed(1)}m`
                  : '';
              const dimLabel = `L=${st.spanM.toFixed(1)}m · ${sideLbl} ${st.deltaM > 0 ? '+' : ''}${st.deltaM.toFixed(2)}m (${st.baseWidthM.toFixed(1)}→${st.newWidthM.toFixed(1)}m)${taperTxt}`;
              drawPill(dimLabel, midDim.x, midDim.y, accent, '#ffffff', undefined, 8.6);
            }

            // Contractor Note pill (e.g., «خط توقف اتوبوس») — ALWAYS visible whenever `ov.note` is non-empty!
            if (noteText.length > 0) {
              const noteOff = showCad ? 18 * inv : 4 * inv;
              drawPill(
                `📌 ${noteText}`,
                midDim.x + st.midNormal.x * noteOff,
                midDim.y + st.midNormal.y * noteOff,
                '#ffffff',
                st.kind === 'widen' ? '#065f46' : '#92400e',
                accent,
                9.2
              );
            }
          }
          ctx.restore();
        }
      }
    }
  }

  private drawLoopOverrides(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const overrides = state.net.loopOverrides;
    if (!overrides) return;
    for (const ov of Object.values(overrides)) {
      if ((ov.elevation ?? 0) !== elev || ov.baseContour.length < 3) continue;
      const eff = computeLoopOverrideEffective(ov);
      const txPts = eff.points;
      if (txPts.length < 3) continue;
      const sampleEdge = ov.edgeIds.map((eid) => state.net.edges[eid]).find(Boolean);
      const roadFill = sampleEdge ? this.getEdgeFillColor(sampleEdge, state, false) : '#059669';

      ctx.save();
      // Step 0: Optional outer apron cutback — widens the outer curb perimeter around loop edges
      if (ov.outerCutM && ov.outerCutM > 0) {
        const extra = Math.min(14, ov.outerCutM);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const eid of ov.edgeIds) {
          const ed = state.net.edges[eid];
          const na = ed ? state.net.nodes[ed.fromNodeId] : undefined;
          const nb = ed ? state.net.nodes[ed.toNodeId] : undefined;
          if (!ed || !na || !nb) continue;
          const roadW = Math.max(4, (ed.lanesForward + ed.lanesBackward) * ed.laneWidth + (ed.median ? ed.medianWidth ?? 2 : 0));
          // Outer curb outline first, then matching asphalt fill
          ctx.beginPath();
          ctx.moveTo(na.x, na.y);
          ctx.quadraticCurveTo(ed.cx, ed.cy, nb.x, nb.y);
          ctx.strokeStyle = '#6f7880';
          ctx.lineWidth = roadW + extra * 2 + 1.4;
          ctx.stroke();
          ctx.strokeStyle = roadFill;
          ctx.lineWidth = roadW + extra * 2;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Step 1: Seamlessly fill the ORIGINAL cream hole + its inner 0.9m curb with matching asphalt
      //         so shrinking the island widens the roundabout apron with ZERO impact on outer curbs!
      ctx.beginPath();
      ctx.moveTo(ov.baseContour[0].x, ov.baseContour[0].y);
      for (let i = 1; i < ov.baseContour.length; i++) ctx.lineTo(ov.baseContour[i].x, ov.baseContour[i].y);
      ctx.closePath();
      ctx.fillStyle = roadFill;
      ctx.fill();
      ctx.strokeStyle = roadFill;
      ctx.lineWidth = 2.0;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Step 2: Paint the resized inner island with exact per-vertex R/chamfer & curved edgeSagittas!
      if (ov.customPoints?.length) {
        this.traceRoundedPolygon(ctx, txPts, ov.curbRadius ?? 0, eff.vertexRadii, eff.vertexModes, eff.edgeSagittas);
      } else {
        ctx.beginPath();
        ctx.moveTo(txPts[0].x, txPts[0].y);
        for (let i = 1; i < txPts.length; i++) ctx.lineTo(txPts[i].x, txPts[i].y);
        ctx.closePath();
      }

      const style = ov.style ?? 'cream';
      const fillCol =
        style === 'green'
          ? '#a7d9a0'
          : style === 'raised_curb'
          ? '#e2e8f0'
          : style === 'paved'
          ? '#334155'
          : style === 'hatched_gore'
          ? '#f8fafc'
          : '#efeee8';
      const borderCol = style === 'green' ? '#4f8f54' : style === 'raised_curb' ? '#64748b' : '#6f7880';

      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = fillCol;
      ctx.fill();

      if (style === 'hatched_gore') {
        ctx.save();
        ctx.clip();
        const st = computePolyStats(txPts);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.7;
        for (let d = -st.perimeter; d < st.perimeter; d += 2.2) {
          ctx.beginPath();
          ctx.moveTo(st.centroid.x + d - 60, st.centroid.y - 60);
          ctx.lineTo(st.centroid.x + d + 60, st.centroid.y + 60);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private drawChannelIslands(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const islands = state.net.islands;
    if (!islands) return;
    const zoom = state.camera.zoom;
    const inv = 1 / Math.max(0.05, zoom);

    for (const isl of Object.values(islands)) {
      if (isl.elevation !== elev || isl.style === 'empty') continue;
      const { points, stats } = computeIslandPolygon(isl);
      if (points.length < 3) continue;

      ctx.save();
      this.traceRoundedPolygon(ctx, points, isl.curbRadius ?? 2, isl.vertexRadii, isl.vertexModes, isl.edgeSagittas);

      if (isl.style === 'removed' || isl.style === 'paved') {
        ctx.fillStyle = isl.style === 'removed' ? '#f8fafc' : '#e5e7eb';
        ctx.fill();
        ctx.strokeStyle = isl.style === 'removed' ? 'rgba(148,163,184,0.45)' : '#94a3b8';
        ctx.lineWidth = Math.max(0.35, 1.0 * inv);
        ctx.setLineDash([4 * inv, 4 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (isl.style === 'raised_curb') {
        ctx.fillStyle = '#e5e5df';
        ctx.fill();
        ctx.strokeStyle = '#6f7880';
        ctx.lineWidth = Math.max(0.8, 1.8 * inv);
        ctx.stroke();
      } else if (isl.style === 'green') {
        ctx.fillStyle = '#96dc78';
        ctx.fill();
        ctx.strokeStyle = '#6a7a72';
        ctx.lineWidth = Math.max(0.9, 1.9 * inv);
        ctx.stroke();
        // Proportional tree inside green channelization island!
        if (stats.area > 18) {
          const rTree = Math.min(3.8, Math.max(1.2, Math.sqrt(stats.area) * 0.2));
          ctx.beginPath();
          ctx.arc(stats.centroid.x, stats.centroid.y, rTree, 0, Math.PI * 2);
          ctx.fillStyle = '#4f9e31';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(stats.centroid.x - rTree * 0.2, stats.centroid.y - rTree * 0.2, rTree * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = '#7cd154';
          ctx.fill();
        }
      } else if (isl.style === 'hatched_gore') {
        ctx.fillStyle = '#fef3c7';
        ctx.fill();
        ctx.save();
        ctx.clip();
        const cx = stats.centroid.x;
        const cy = stats.centroid.y;
        const span = Math.max(stats.width, stats.height) * 1.4 + 12;
        ctx.translate(cx, cy);
        ctx.rotate(((isl.hatchAngleDeg || 45) * Math.PI) / 180);
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = Math.max(0.7, Math.min(2.0, 2.2 * inv));
        for (let x = -span; x <= span; x += Math.max(2.6, Math.min(5.0, 3.8))) {
          ctx.beginPath();
          ctx.moveTo(x, -span);
          ctx.lineTo(x, span);
          ctx.stroke();
        }
        ctx.restore();
        this.traceRoundedPolygon(ctx, points, isl.curbRadius ?? 2, isl.vertexRadii, isl.vertexModes, isl.edgeSagittas);
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = Math.max(0.65, 1.4 * inv);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Renders precision-edited separator strips & U-turn cuts between parallel split carriageways (e.g. انقلاب اسلامی) */
  private drawDualMedians(ctx: CanvasRenderingContext2D, state: RenderState, elev: ElevationLevel): void {
    const duals = state.net.dualMedians;
    if (!duals) return;
    const zoom = state.camera.zoom;
    const inv = 1 / Math.max(0.3, Math.min(2.4, zoom));

    for (const strip of Object.values(duals)) {
      if (strip.elevation !== elev) continue;
      const geo = computeDualMedianGeometry(state.net, strip);
      if (geo.runs.length === 0) continue;

      for (const run of geo.runs) {
        if (run.poly.length < 3) continue;
        ctx.save();
        this.traceRoundedPolygon(ctx, run.poly, (strip.curveTension ?? 0.35) * 4.5);

        if (run.style === 'none') {
          ctx.fillStyle = '#f8fafc';
          ctx.fill();
          if (run.allowUTurn) {
            ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
            ctx.lineWidth = Math.max(0.45, 1.1 * inv);
            ctx.setLineDash([2.5 * inv, 2.0 * inv]);
            ctx.stroke();
            ctx.setLineDash([]);
            // Blue U-turn icon in center of cut
            const midPt = run.centerLine[Math.floor(run.centerLine.length / 2)];
            if (midPt) {
              const r = Math.min(2.4, Math.max(1.2, geo.avgGapM * 0.28));
              ctx.strokeStyle = '#2563eb';
              ctx.lineWidth = Math.max(0.5, 1.4 * inv);
              ctx.beginPath();
              if (run.uturnDirection === 'bwd_to_fwd') {
                ctx.arc(midPt.x, midPt.y + r * 0.2, r * 0.7, 0, Math.PI, false);
              } else {
                ctx.arc(midPt.x, midPt.y - r * 0.2, r * 0.7, Math.PI, 0, false);
              }
              ctx.stroke();
            }
          }
        } else if (run.style === 'double_yellow') {
          ctx.fillStyle = '#f8fafc';
          ctx.fill();
          if (run.centerLine.length >= 2) {
            ctx.strokeStyle = '#f0d74a';
            ctx.lineWidth = Math.max(0.7, 1.6 * inv);
            ctx.beginPath();
            ctx.moveTo(run.centerLine[0].x, run.centerLine[0].y);
            for (let i = 1; i < run.centerLine.length; i++) ctx.lineTo(run.centerLine[i].x, run.centerLine[i].y);
            ctx.stroke();
          }
        } else if (run.style === 'concrete') {
          ctx.fillStyle = '#b9c0c6';
          ctx.fill();
          ctx.strokeStyle = '#6f7880';
          ctx.lineWidth = Math.max(0.6, 1.4 * inv);
          ctx.stroke();
          if (run.centerLine.length >= 2) {
            ctx.strokeStyle = '#808a92';
            ctx.lineWidth = Math.max(0.8, Math.min(2.4, geo.avgGapM * 0.35));
            ctx.beginPath();
            ctx.moveTo(run.centerLine[0].x, run.centerLine[0].y);
            for (let i = 1; i < run.centerLine.length; i++) ctx.lineTo(run.centerLine[i].x, run.centerLine[i].y);
            ctx.stroke();
          }
        } else if (run.style === 'curbed_wide') {
          ctx.fillStyle = '#e4e5df';
          ctx.fill();
          ctx.strokeStyle = '#87929a';
          ctx.lineWidth = Math.max(0.7, 1.5 * inv);
          ctx.stroke();
        } else if (run.style === 'boulevard_green') {
          ctx.fillStyle = '#9ce07c';
          ctx.fill();
          ctx.strokeStyle = '#6f8278';
          ctx.lineWidth = Math.max(0.75, 1.6 * inv);
          ctx.stroke();
          // Trees spaced cleanly down the middle of the dual-carriageway boulevard!
          if (zoom > 0.25 && geo.avgGapM >= 2.2 && run.centerLine.length >= 2) {
            for (let i = 2; i < run.centerLine.length - 1; i += 4) {
              const p = run.centerLine[i];
              const rt = Math.min(2.8, geo.avgGapM * 0.32);
              ctx.beginPath();
              ctx.arc(p.x, p.y, rt, 0, Math.PI * 2);
              ctx.fillStyle = '#4f9e31';
              ctx.fill();
              ctx.beginPath();
              ctx.arc(p.x - rt * 0.18, p.y - rt * 0.18, rt * 0.55, 0, Math.PI * 2);
              ctx.fillStyle = '#7cd154';
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }
    }
  }

  /** Renders CAD handles, selectable detected islands, corner-fillet pins, live R/Δθ & custom polygon draw preview */
  private drawPrecisionOverlays(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const pr = state.precision;
    if (!pr) return;
    const z = state.camera.zoom;
    // TRUE constant screen-pixel scale at ALL zoom levels (never clamp upper zoom — fixes giant blobs at z=4..6!)
    const inv = 1 / Math.max(0.05, z);

    // 1) Exact curb-hugging selectable outlines on real road loops (oval roundabouts & gore triangles!)
    //    NO corner rounding shrink — matches the ACTUAL white hole pixel-for-pixel!
    if (state.tool === 'geometry' && pr.activeTab === 'island' && pr.detectedIslands.length > 0) {
      for (const cand of pr.detectedIslands) {
        if (pr.selectedLoop?.key === cand.key) continue;
        const candOv = state.net.loopOverrides?.[cand.key];
        const drawPts = candOv ? computeLoopOverridePolygon(candOv) : cand.points;
        if (drawPts.length < 3) continue;
        const isHov = pr.hoveredIslandKey === cand.key;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(drawPts[0].x, drawPts[0].y);
        for (let i = 1; i < drawPts.length; i++) {
          ctx.lineTo(drawPts[i].x, drawPts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = isHov ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.05)';
        ctx.fill();
        ctx.strokeStyle = isHov ? '#059669' : 'rgba(5, 150, 105, 0.55)';
        ctx.lineWidth = (isHov ? 1.8 : 1.0) * inv;
        ctx.setLineDash([4 * inv, 3 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (isHov) {
          ctx.font = `700 ${10 * inv}px Vazirmatn, sans-serif`;
          const lbl = `ویرایش حلقه ${Math.round(cand.area * 10) / 10}m²`;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = '#059669';
          this.roundRect(ctx, cand.centroid.x - tw * 0.5 - 5 * inv, cand.centroid.y - 8 * inv, tw + 10 * inv, 16 * inv, 4 * inv);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, cand.centroid.x, cand.centroid.y);
        }
        ctx.restore();
      }
    }

    // 1b) Active REAL road loop CAD editor (uses non-destructive loopOverride contour when present!)
    if (state.tool === 'geometry' && pr.selectedLoop && pr.selectedLoop.edgeIds.length >= 3) {
      const lp = pr.selectedLoop;
      const ov = state.net.loopOverrides?.[lp.key];
      const eff = ov ? computeLoopOverrideEffective(ov) : null;
      const contour = eff
        ? eff.points
        : computeLoopInnerContour(state.net, lp.edgeIds, lp.nodeIds, 0.9);
      const cStats = eff ? eff.stats : contour.length >= 3 ? computePolyStats(contour) : null;
      ctx.save();
      if (contour.length >= 3) {
        if (eff && ov?.customPoints?.length) {
          this.traceRoundedPolygon(ctx, eff.points, ov.curbRadius ?? 0, eff.vertexRadii, eff.vertexModes, eff.edgeSagittas);
        } else {
          ctx.beginPath();
          ctx.moveTo(contour[0].x, contour[0].y);
          for (let i = 1; i < contour.length; i++) ctx.lineTo(contour[i].x, contour[i].y);
          ctx.closePath();
        }
        ctx.fillStyle = 'rgba(37, 99, 235, 0.11)';
        ctx.fill();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.9 * inv;
        ctx.setLineDash([5 * inv, 3 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Highlight real boundary edge midpoints ONLY when roads aren't locked ('along_axis' / 'free')
      const showRoadHandles = (pr.loopMode ?? 'fixed_roads') !== 'fixed_roads';
      if (showRoadHandles) {
        ctx.font = `700 ${8.5 * inv}px Vazirmatn, sans-serif`;
        for (let i = 0; i < lp.edgeIds.length; i++) {
          const e = state.net.edges[lp.edgeIds[i]];
          if (!e) continue;
          const c = getEdgeCurve(e, state.net.nodes);
          if (!c) continue;
          const mid = quadPoint(c.p0, c.p1, c.p2, 0.5);
          const isHovE = pr.hoveredLoopEdgeId === e.id;

          // Curve handle ◇ on real edge midpoint
          const ds = (isHovE ? 5.6 : 4.2) * inv;
          ctx.save();
          ctx.translate(mid.x, mid.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = isHovE ? '#0f766e' : '#ffffff';
          ctx.strokeStyle = '#0d9488';
          ctx.lineWidth = 1.5 * inv;
          ctx.fillRect(-ds, -ds, ds * 2, ds * 2);
          ctx.strokeRect(-ds, -ds, ds * 2, ds * 2);
          ctx.restore();

          // Compact edge length pill (E1: 16.6m)
          const lbl = `E${i + 1} ${c.length.toFixed(1)}m`;
          const tw = ctx.measureText(lbl).width;
          const lx = mid.x;
          const ly = mid.y - 12 * inv;
          ctx.fillStyle = isHovE ? '#0f766e' : 'rgba(255,255,255,0.92)';
          ctx.strokeStyle = isHovE ? '#0f766e' : 'rgba(13,148,136,0.55)';
          ctx.lineWidth = 0.8 * inv;
          this.roundRect(ctx, lx - tw * 0.5 - 3.5 * inv, ly - 6 * inv, tw + 7 * inv, 12 * inv, 3 * inv);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isHovE ? '#ffffff' : '#0f766e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, lx, ly);
        }
      }

      // In 'fixed_roads' mode: crisp CAD bounding box with 8 resize handles + rotation knob + W/H labels!
      // Edits ONLY the inner island override — ZERO mutation to surrounding streets or gore triangles!
      if (!showRoadHandles) {
        const boxOv = ov ?? {
          key: lp.key,
          edgeIds: lp.edgeIds,
          nodeIds: lp.nodeIds,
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
          // Thin oriented bounding box frame
          ctx.beginPath();
          ctx.moveTo(box.corners[0].pt.x, box.corners[0].pt.y);
          for (let i = 1; i < 4; i++) ctx.lineTo(box.corners[i].pt.x, box.corners[i].pt.y);
          ctx.closePath();
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.72)';
          ctx.lineWidth = 1.15 * inv;
          ctx.stroke();

          // Rotation knob stem & handle above top edge
          ctx.beginPath();
          ctx.moveTo(box.topMid.x, box.topMid.y);
          ctx.lineTo(box.rotPt.x, box.rotPt.y);
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.2 * inv;
          ctx.stroke();

          const isRotHov = pr.hoveredLoopHandle === 'rot';
          ctx.beginPath();
          ctx.arc(box.rotPt.x, box.rotPt.y, (isRotHov ? 7.2 : 5.8) * inv, 0, Math.PI * 2);
          ctx.fillStyle = isRotHov ? '#1d4ed8' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.5 * inv;
          ctx.stroke();
          ctx.fillStyle = isRotHov ? '#ffffff' : '#1d4ed8';
          ctx.font = `700 ${8.5 * inv}px Vazirmatn, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('↻', box.rotPt.x, box.rotPt.y + 0.4 * inv);

          // 4 edge midpoint resize handles (N, E, S, W)
          for (const m of box.mids) {
            const isH = pr.hoveredLoopHandle === m.id;
            const sz = (isH ? 5.6 : 4.3) * inv;
            ctx.save();
            ctx.translate(m.pt.x, m.pt.y);
            ctx.rotate(((boxOv.rotDeg || 0) * Math.PI) / 180);
            ctx.fillStyle = isH ? '#0d9488' : '#ffffff';
            ctx.strokeStyle = isH ? '#115e59' : '#0d9488';
            ctx.lineWidth = 1.5 * inv;
            const hw = m.axis === 'y' ? sz * 1.45 : sz * 0.85;
            const hh = m.axis === 'x' ? sz * 1.45 : sz * 0.85;
            ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
            ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
            ctx.restore();
          }

          // 4 corner resize handles (NW, NE, SE, SW)
          for (const cn of box.corners) {
            const isH = pr.hoveredLoopHandle === cn.id;
            const sz = (isH ? 5.8 : 4.6) * inv;
            ctx.save();
            ctx.translate(cn.pt.x, cn.pt.y);
            ctx.rotate(((boxOv.rotDeg || 0) * Math.PI) / 180);
            ctx.fillStyle = isH ? '#f59e0b' : '#ffffff';
            ctx.strokeStyle = isH ? '#b45309' : '#2563eb';
            ctx.lineWidth = 1.7 * inv;
            ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
            ctx.strokeRect(-sz, -sz, sz * 2, sz * 2);
            ctx.restore();
          }

          // Live W × H dimension pills
          ctx.font = `700 ${8.5 * inv}px Vazirmatn, sans-serif`;
          const wLbl = `W ${(box.halfW * 2).toFixed(1)}m`;
          const hLbl = `H ${(box.halfH * 2).toFixed(1)}m`;
          const drawDim = (txt: string, pt: Point2D) => {
            const tw = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.strokeStyle = 'rgba(37,99,235,0.5)';
            ctx.lineWidth = 0.8 * inv;
            this.roundRect(ctx, pt.x - tw * 0.5 - 3.5 * inv, pt.y - 6 * inv, tw + 7 * inv, 12 * inv, 3 * inv);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#1e3a8a';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, pt.x, pt.y);
          };
          drawDim(wLbl, {
            x: box.mids[2].pt.x + box.vx * 14 * inv,
            y: box.mids[2].pt.y + box.vy * 14 * inv,
          });
          drawDim(hLbl, {
            x: box.mids[1].pt.x + box.ux * 22 * inv,
            y: box.mids[1].pt.y + box.uy * 22 * inv,
          });
        }

        // ALSO render draggable per-vertex P# dots & teal ◇ curve-apex handles when custom CAD vertices exist!
        if (eff && ov?.customPoints?.length) {
          const pts = eff.points;
          for (let i = 0; i < pts.length; i++) {
            const sag = eff.edgeSagittas[i] ?? 0;
            const info = getPolyEdgeCurveInfo(pts, i, sag);
            const isHE = pr.hoveredLoopOvEdge === i;
            const ds = (isHE ? 5.2 : 3.8) * inv;
            ctx.save();
            ctx.translate(info.apex.x, info.apex.y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = isHE ? '#0f766e' : Math.abs(sag) > 0.04 ? '#14b8a6' : '#ffffff';
            ctx.strokeStyle = '#0f766e';
            ctx.lineWidth = 1.3 * inv;
            ctx.fillRect(-ds, -ds, ds * 2, ds * 2);
            ctx.strokeRect(-ds, -ds, ds * 2, ds * 2);
            ctx.restore();

            if (info.len >= 0.4) {
              const row = eff.edgeRows[i];
              const lbl = row?.radiusM ? `${row.arcLenM.toFixed(1)}m R${row.radiusM.toFixed(1)}` : `${info.len.toFixed(1)}m`;
              ctx.font = `700 ${7.8 * inv}px Vazirmatn, sans-serif`;
              const tw = ctx.measureText(lbl).width;
              const offD = (i % 2 === 0 ? 11 : 19) * inv;
              const lx = info.apex.x + info.outNormal.x * offD;
              const ly = info.apex.y + info.outNormal.y * offD;
              ctx.fillStyle = isHE ? '#0f766e' : 'rgba(255,255,255,0.90)';
              ctx.strokeStyle = isHE ? '#0f766e' : 'rgba(13,148,136,0.45)';
              ctx.lineWidth = 0.7 * inv;
              this.roundRect(ctx, lx - tw * 0.5 - 3 * inv, ly - 5.2 * inv, tw + 6 * inv, 10.4 * inv, 2.5 * inv);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = isHE ? '#ffffff' : '#0f766e';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(lbl, lx, ly);
            }
          }
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const isHV = pr.hoveredLoopOvVertex === i;
            ctx.beginPath();
            ctx.arc(p.x, p.y, (isHV ? 5.6 : 3.8) * inv, 0, Math.PI * 2);
            ctx.fillStyle = isHV ? '#f59e0b' : '#ffffff';
            ctx.fill();
            ctx.strokeStyle = isHV ? '#b45309' : '#1d4ed8';
            ctx.lineWidth = 1.4 * inv;
            ctx.stroke();
            if (isHV) {
              ctx.font = `700 ${8.2 * inv}px Vazirmatn, sans-serif`;
              const pl = `P${i + 1}`;
              const tw = ctx.measureText(pl).width;
              ctx.fillStyle = '#b45309';
              this.roundRect(ctx, p.x - tw * 0.5 - 3 * inv, p.y - 16 * inv, tw + 6 * inv, 11 * inv, 2.5 * inv);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(pl, p.x, p.y - 10.5 * inv);
            }
          }
        }
      }

      // Center drag handle ✥ (moves ONLY the inner island when 'fixed_roads' — 0px impact on streets!)
      if (cStats) {
        const cx = cStats.centroid.x;
        const cy = cStats.centroid.y;
        const mr = 9.5 * inv;
        ctx.beginPath();
        ctx.arc(cx, cy, mr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(37, 99, 235, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5 * inv;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${11 * inv}px Vazirmatn, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✥', cx, cy + 0.5 * inv);
      }

      // Draggable circular vertex handles on every real boundary node (N1..Nk) ONLY when roads aren't locked
      if (showRoadHandles) {
        for (let i = 0; i < lp.nodeIds.length; i++) {
          const n = state.net.nodes[lp.nodeIds[i]];
          if (!n) continue;
          const isHovN = pr.hoveredLoopNodeId === n.id;
          ctx.beginPath();
          ctx.arc(n.x, n.y, (isHovN ? 6.5 : 4.8) * inv, 0, Math.PI * 2);
          ctx.fillStyle = isHovN ? '#f59e0b' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = isHovN ? '#b45309' : '#2563eb';
          ctx.lineWidth = 1.7 * inv;
          ctx.stroke();
          if (isHovN) {
            ctx.font = `700 ${8.5 * inv}px Vazirmatn, sans-serif`;
            const nl = `N${i + 1}`;
            const tw = ctx.measureText(nl).width;
            ctx.fillStyle = '#b45309';
            this.roundRect(ctx, n.x - tw * 0.5 - 3.5 * inv, n.y - 19 * inv, tw + 7 * inv, 12 * inv, 3 * inv);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(nl, n.x, n.y - 13 * inv);
          }
        }
      }
      ctx.restore();
    }

    // 2) Selected ChannelIsland: crisp thin CAD contour + tiny vertex dots + non-overlapping edge lengths
    if (pr.selectedIslandId && state.net.islands?.[pr.selectedIslandId]) {
      const isl = state.net.islands[pr.selectedIslandId];
      const { points } = computeIslandPolygon(isl);
      if (points.length >= 3) {
        ctx.save();
        this.traceRoundedPolygon(ctx, points, isl.curbRadius ?? 2, isl.vertexRadii, isl.vertexModes, isl.edgeSagittas);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.6 * inv;
        ctx.setLineDash([4.5 * inv, 3 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Show ALL edge lengths (including short edges!) staggered cleanly outward so nothing overlaps
        ctx.font = `700 ${8.5 * inv}px Vazirmatn, sans-serif`;
        for (let i = 0; i < points.length; i++) {
          const a = points[i];
          const b = points[(i + 1) % points.length];
          const l = Math.hypot(b.x - a.x, b.y - a.y);
          if (l < 0.25) continue;
          const sag = isl.edgeSagittas?.[i] ?? 0;
          const info = getPolyEdgeCurveInfo(points, i, sag);
          const isShort = l * z < 44;
          const outDist = (isShort ? (i % 2 === 0 ? 15 : 25) : 13) * inv;
          const lx = info.apex.x + info.outNormal.x * outDist;
          const ly = info.apex.y + info.outNormal.y * outDist;
          const lbl = `${l.toFixed(1)}m`;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(255,255,255,0.94)';
          this.roundRect(ctx, lx - tw * 0.5 - 2.2 * inv, ly - 5 * inv, tw + 4.4 * inv, 10 * inv, 2.5 * inv);
          ctx.fill();
          ctx.strokeStyle = 'rgba(37,99,235,0.35)';
          ctx.lineWidth = 0.7 * inv;
          ctx.stroke();
          ctx.fillStyle = '#1d4ed8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, lx, ly);

          // Tiny teal diamond curve handle on each edge apex (drag to bow edge outward/inward!)
          const dr = 3.4 * inv;
          ctx.beginPath();
          ctx.moveTo(info.apex.x, info.apex.y - dr);
          ctx.lineTo(info.apex.x + dr, info.apex.y);
          ctx.lineTo(info.apex.x, info.apex.y + dr);
          ctx.lineTo(info.apex.x - dr, info.apex.y);
          ctx.closePath();
          ctx.fillStyle = Math.abs(sag) > 0.05 ? '#0d9488' : '#ccfbf1';
          ctx.fill();
          ctx.strokeStyle = '#0f766e';
          ctx.lineWidth = 1.2 * inv;
          ctx.stroke();
        }

        // Crisp 4.2px constant-screen-radius draggable vertex handles (amber + P# badge when editing row!)
        for (let i = 0; i < isl.points.length; i++) {
          const p = isl.points[i];
          const isHovV = pr.hoveredIslandVertex === i;
          ctx.beginPath();
          ctx.arc(p.x, p.y, (isHovV ? 5.8 : 4.2) * inv, 0, Math.PI * 2);
          ctx.fillStyle = isHovV ? '#f59e0b' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = isHovV ? '#92400e' : '#2563eb';
          ctx.lineWidth = (isHovV ? 2.0 : 1.6) * inv;
          ctx.stroke();
          if (isHovV) {
            const tag = `P${i + 1}`;
            ctx.font = `700 ${9.2 * inv}px Vazirmatn, sans-serif`;
            const tw = ctx.measureText(tag).width;
            ctx.fillStyle = '#92400e';
            this.roundRect(ctx, p.x - tw * 0.5 - 3.5 * inv, p.y - 19 * inv, tw + 7 * inv, 12.5 * inv, 3 * inv);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, p.x, p.y - 12.7 * inv);
          }
        }
        ctx.restore();
      }
    }

    // 3) Selected DualMedianStrip: crisp thin outline + custom vertex dots (details live in right panel)
    if (pr.selectedDualMedianId && state.net.dualMedians?.[pr.selectedDualMedianId]) {
      const strip = state.net.dualMedians[pr.selectedDualMedianId];
      const geo = computeDualMedianGeometry(state.net, strip);
      if (geo.fullPoly.length >= 3) {
        ctx.save();
        this.traceRoundedPolygon(ctx, geo.fullPoly, (strip.curveTension ?? 0.35) * 4.5);
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.6 * inv;
        ctx.setLineDash([4.5 * inv, 3 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (strip.shapeMode === 'custom_poly' && strip.customPoints) {
          for (const p of strip.customPoints) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4.2 * inv, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 1.6 * inv;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 4) Corner-fillet handles on selected/hovered junction in geometry mode (ONLY on corner_curve tab — spotless elsewhere!)
    if (state.tool === 'geometry' && (pr.activeTab === 'corner_curve' || pr.selectedCorner)) {
      const targetNodeId = pr.selectedCorner?.nodeId ?? state.selectedNodeId ?? state.hoveredNodeId;
      if (targetNodeId && state.net.nodes[targetNodeId]) {
        const node = state.net.nodes[targetNodeId];
        // Crisp center marker on active junction node
        ctx.save();
        ctx.beginPath();
        ctx.arc(node.x, node.y, 4.0 * inv, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 1.4 * inv;
        ctx.stroke();
        ctx.restore();

        const inc = getIncidentEdges(state.net, node.id, 0).filter((e) => isEdgeVisible(state.net, e));
        if (inc.length >= 2) {
          const arms = inc
            .map((e) => {
              const c = getEdgeCurve(e, state.net.nodes);
              if (!c) return null;
              const isFrom = e.fromNodeId === node.id;
              const tan = isFrom ? quadTangent(c.p0, c.p1, c.p2, 0.05) : { x: -quadTangent(c.p0, c.p1, c.p2, 0.95).x, y: -quadTangent(c.p0, c.p1, c.p2, 0.95).y };
              return { e, ang: Math.atan2(tan.y, tan.x), hw: getEdgeTotalWidth(e) * 0.5 };
            })
            .filter((x): x is { e: RoadEdge; ang: number; hw: number } => Boolean(x))
            .sort((a, b) => a.ang - b.ang);

          for (let i = 0; i < arms.length; i++) {
            const a = arms[i];
            const b = arms[(i + 1) % arms.length];
            let gap = b.ang - a.ang;
            if (gap <= 0) gap += Math.PI * 2;
            const midAng = a.ang + gap * 0.5;
            const distR = Math.max(a.hw, b.hw) + 18 * inv;
            const hx = node.x + Math.cos(midAng) * distR;
            const hy = node.y + Math.sin(midAng) * distR;
            // Strict ordered edge match so a deg=2 bend lights up ONLY the single pin the user clicked!
            const isSelCorner =
              pr.selectedCorner?.nodeId === node.id &&
              pr.selectedCorner.fromEdgeId === a.e.id &&
              pr.selectedCorner.toEdgeId === b.e.id;
            const ov = getCornerFillet(node, a.e.id, b.e.id);
            ctx.save();
            ctx.beginPath();
            ctx.arc(hx, hy, (isSelCorner ? 4.8 : 3.6) * inv, 0, Math.PI * 2);
            ctx.fillStyle = isSelCorner ? '#2563eb' : ov ? 'rgba(245, 158, 11, 0.85)' : 'rgba(255, 255, 255, 0.9)';
            ctx.fill();
            ctx.strokeStyle = isSelCorner ? '#ffffff' : '#d97706';
            ctx.lineWidth = 1.4 * inv;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Live edge curvature CAD readout (compact pill offset above edge)
      if (state.selectedEdgeId && state.net.edges[state.selectedEdgeId]) {
        const ed = state.net.edges[state.selectedEdgeId];
        const m = computeEdgeCurvatureMetrics(ed, state.net.nodes);
        const c = getEdgeCurve(ed, state.net.nodes);
        if (m && c) {
          const pMid = quadPoint(c.p0, c.p1, c.p2, 0.5);
          const lbl =
            m.approxRadiusM < 9000
              ? `L=${m.lengthM.toFixed(1)}m · R=${m.approxRadiusM.toFixed(1)}m · Δθ=${m.deflectionDeg.toFixed(1)}°`
              : `L=${m.lengthM.toFixed(1)}m · مستقیم`;
          ctx.save();
          ctx.font = `700 ${9.5 * inv}px Vazirmatn, sans-serif`;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          this.roundRect(ctx, pMid.x - tw * 0.5 - 5 * inv, pMid.y - 22 * inv, tw + 10 * inv, 15 * inv, 3.5 * inv);
          ctx.fill();
          ctx.fillStyle = '#38bdf8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, pMid.x, pMid.y - 14.5 * inv);
          ctx.restore();
        }
      }
    }

    // 4b) Exact CAD Multi-Point Road Alignment Preview (PI / L / θ° / Circular Arc R / G¹ tangents!)
    if (pr.roadAlignSpec && pr.roadAlignSpec.points.length >= 1) {
      const spec = pr.roadAlignSpec;
      const geom = computeRoadAlignmentGeometry(state.net, spec);
      ctx.save();
      const totalW = Math.max(2, geom.totalWidthM);

      // Draw exact full-width asphalt + outer curb preview along all computed straight/arc/hermite segments
      if (geom.segments.length > 0) {
        const traceAll = () => {
          ctx.beginPath();
          ctx.moveTo(geom.segments[0].p0.x, geom.segments[0].p0.y);
          for (const s of geom.segments) {
            ctx.quadraticCurveTo(s.p1.x, s.p1.y, s.p2.x, s.p2.y);
          }
        };
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.lineWidth = totalW + 1.8;
        traceAll();
        ctx.stroke();

        ctx.strokeStyle = 'rgba(16, 185, 129, 0.42)';
        ctx.lineWidth = totalW;
        traceAll();
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.25, 1.4 * inv);
        ctx.setLineDash([Math.max(2, 6 * inv), Math.max(1.5, 4 * inv)]);
        traceAll();
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw emerald G¹ departure/arrival tangent guide rays at P1 & Pn
      if (geom.startTangent && spec.points[0]) {
        const p = spec.points[0];
        const ray = 28 * inv + 12;
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = Math.max(0.25, 2.0 * inv);
        ctx.setLineDash([4 * inv, 3 * inv]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + geom.startTangent.x * ray, p.y + geom.startTangent.y * ray);
        ctx.stroke();
        ctx.setLineDash([]);
        this.drawArrowMark(ctx, p.x + geom.startTangent.x * ray, p.y + geom.startTangent.y * ray, Math.atan2(geom.startTangent.y, geom.startTangent.x), '#059669', Math.min(3.5, 8 * inv));
      }
      if (geom.endTangent && spec.points.length >= 2) {
        const p = spec.points[spec.points.length - 1];
        const ray = 28 * inv + 12;
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = Math.max(0.25, 2.0 * inv);
        ctx.setLineDash([4 * inv, 3 * inv]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - geom.endTangent.x * ray, p.y - geom.endTangent.y * ray);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Dimension pills on every leg (L, θ°, and R / Arc / T for curves!)
      for (const leg of geom.legs) {
        const lbl = leg.arcRadiusM > 0
          ? `L=${leg.lengthM.toFixed(1)}m · θ=${leg.deflectDeg.toFixed(1)}° · R=${leg.arcRadiusM.toFixed(1)}m (Arc ${leg.arcLenM.toFixed(1)}m)`
          : `L=${leg.lengthM.toFixed(1)}m · θ=${leg.deflectDeg.toFixed(1)}°`;
        ctx.font = `700 ${8.8 * inv}px Vazirmatn, sans-serif`;
        const tw = ctx.measureText(lbl).width;
        ctx.fillStyle = '#065f46';
        this.roundRect(ctx, leg.midPt.x - tw * 0.5 - 5 * inv, leg.midPt.y - 16 * inv, tw + 10 * inv, 14 * inv, 4 * inv);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, leg.midPt.x, leg.midPt.y - 9 * inv);
      }

      // Numbered surveyor PI pins (P1..Pn)
      for (let i = 0; i < spec.points.length; i++) {
        const pt = spec.points[i];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.5 * inv, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? '#059669' : i === spec.points.length - 1 ? '#0284c7' : '#d97706';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6 * inv;
        ctx.stroke();
        ctx.font = `800 ${8.4 * inv}px Vazirmatn, sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`P${i + 1}`, pt.x, pt.y - 7 * inv);
      }
      ctx.restore();
    }

    // 5) Live CAD polygon drawing rubber-band preview (exact length L & angle θ!)
    if (pr.geoDrawKind && pr.geoDrawPoints.length > 0) {
      const pts = pr.geoDrawPoints;
      const cur = pr.geoDrawCursor;
      const strokeCol = pr.geoDrawKind === 'island' ? '#059669' : '#0284c7';
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (cur) ctx.lineTo(cur.x, cur.y);
      if (pts.length >= 2) ctx.closePath();
      ctx.fillStyle = pr.geoDrawKind === 'island' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(2, 132, 199, 0.16)';
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.6 * inv;
      ctx.setLineDash([4.5 * inv, 3 * inv]);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < pts.length; i++) {
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, (i === 0 ? 5.5 : 3.8) * inv, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? '#16a34a' : '#ffffff';
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.5 * inv;
        ctx.stroke();
      }
      if (cur) {
        const last = pts[pts.length - 1];
        const segL = Math.hypot(cur.x - last.x, cur.y - last.y);
        const segAng = ((Math.atan2(-(cur.y - last.y), cur.x - last.x) * 180) / Math.PI + 360) % 360;
        const lbl = `L=${segL.toFixed(1)}m · θ=${segAng.toFixed(1)}°`;
        ctx.font = `700 ${9.5 * inv}px Vazirmatn, sans-serif`;
        const tw = ctx.measureText(lbl).width;
        const mx = (last.x + cur.x) * 0.5;
        const my = (last.y + cur.y) * 0.5 - 14 * inv;
        ctx.fillStyle = '#0f172a';
        this.roundRect(ctx, mx - tw * 0.5 - 5 * inv, my - 7.5 * inv, tw + 10 * inv, 15 * inv, 3.5 * inv);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, mx, my);
      }
      ctx.restore();
    }
  }

  private drawPreviewRoad(ctx: CanvasRenderingContext2D, pr: PreviewRoad, _cam: CameraState): void {
    const totalW = (pr.lanesForward + pr.lanesBackward) * pr.laneWidth;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1b1f22';
    ctx.lineWidth = totalW + 3.4;
    ctx.beginPath();
    ctx.moveTo(pr.p0.x, pr.p0.y);
    ctx.quadraticCurveTo(pr.p1.x, pr.p1.y, pr.p2.x, pr.p2.y);
    ctx.stroke();
    ctx.strokeStyle = pr.elevation > 0 ? 'rgba(72, 162, 186, 0.85)' : 'rgba(98, 178, 192, 0.78)';
    ctx.lineWidth = totalW;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 8]);
    ctx.stroke();
    ctx.restore();
  }

  private drawPreviewBuilding(ctx: CanvasRenderingContext2D, pb: PreviewBuilding): void {
    if (pb.snapPoint) {
      ctx.save();
      ctx.strokeStyle = 'rgba(98, 178, 192, 0.8)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pb.x, pb.y);
      ctx.lineTo(pb.snapPoint.x, pb.snapPoint.y);
      ctx.stroke();
      ctx.restore();
    }
    this.drawSingleBuilding(ctx, pb.type, pb.x, pb.y, pb.rotation, 1.0, 0.78, true);
  }

  private drawSnapMarker(ctx: CanvasRenderingContext2D, snap: SnapResult, _cam: CameraState): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(snap.x, snap.y, 9, 0, Math.PI * 2);
    ctx.fillStyle =
      snap.kind === 'node'
        ? 'rgba(91, 193, 61, 0.35)'
        : snap.kind === 'edge'
        ? 'rgba(59, 130, 246, 0.35)'
        : 'rgba(26, 30, 33, 0.14)';
    ctx.fill();
    ctx.strokeStyle =
      snap.kind === 'node' ? '#5bc13d' : snap.kind === 'edge' ? '#2563eb' : '#1a1e21';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawPreviewTooltip(ctx: CanvasRenderingContext2D, pr: PreviewRoad): void {
    const scr = pr.cursorScreen;
    if (!scr) return;
    const parts: string[] = [];
    if (pr.elevation !== 0) parts.push(pr.elevation > 0 ? `ارتفاع ${pr.elevation}` : 'زیرگذر');
    parts.push(`$${pr.cost.toLocaleString('en-US')}`);
    parts.push(`${(pr.lengthMeters / 1000).toFixed(2)} km`);
    if (pr.angleDeg !== undefined) parts.push(`${pr.angleDeg.toFixed(0)}°`);
    if (pr.hint) parts.push(pr.hint);

    const text = parts.join('   |   ');
    ctx.save();
    ctx.font = '600 12px Vazirmatn, sans-serif';
    const tw = ctx.measureText(text).width;
    const bx = Math.min(ctx.canvas.clientWidth - tw - 30, scr.x + 22);
    const by = Math.max(66, scr.y + 18);
    ctx.shadowColor = 'rgba(24, 30, 34, 0.16)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#ffffff';
    this.roundRect(ctx, bx, by, tw + 22, 28, 8);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(26, 30, 33, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#1a1e21';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 11, by + 14.5);
    ctx.restore();
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
