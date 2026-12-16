import {
  computePermitStatus,
  isTruckRestrictedAtHour,
  pointInPolygon,
} from './permitsFleet';
import { computeEdgeFrictionImpact } from './urbanFriction';
import {
  DEFAULT_DRIVER_MIX,
  DRIVER_BEHAVIOR_META,
  DRIVER_QUIRK_PRESETS,
  LAND_USE_META,
  SPECIALIZED_LAYER_IDS,
  type DemandPreset,
  type DriverBehavior,
  type DriverMix,
  type DriverQuirkProfile,
  type EdgeMetrics,
  type GeneratorRuntimeState,
  type LaneConnection,
  type LosGrade,
  type NodeMetrics,
  type Point2D,
  type RoadEdge,
  type ShirazNetwork,
  type SimMetrics,
  type SnapshotStats,
  type Vehicle,
  type VehicleMix,
  type VehicleType,
} from './types';
import {
  getEdgeCurve,
  getIncidentEdges,
  getNodePullback,
  invalidateAdjacencyCache,
  isEdgeActive,
  quadLength,
  quadPoint,
  quadTangent,
  sampleLanePoint,
} from './geometry';
import { ensureNodeSignalConfig, isNodeSignalized } from './signals';
import { computeEdgeGradeInfo } from './scenarios';
import { createRoadIncident } from './weather';
import { getEdgeSafetyModifiers } from './safety';
import { getEdgeInfraDefectEffect, getEdgePavementSpeedEffect } from './pavementLighting';
import { resolveRouteEdgeChain } from './transit';
import { computeDualMedianGeometry, computeIslandPolygon, getCornerFillet, pointInPoly } from './precisionGeom';

const SEDAN_PALETTE = [
  '#2f73e8',
  '#e04747',
  '#19a38c',
  '#8c47d9',
  '#41ad49',
  '#445463',
  '#f2f4f5',
  '#cbd5e1',
  '#e05a9a',
];
const SUV_PALETTE = ['#1e293b', '#f8fafc', '#334155', '#0f766e', '#7c2d12', '#1d4ed8'];
const MOTO_PALETTE = ['#ef4444', '#111827', '#2563eb', '#f59e0b', '#10b981'];
const BUS_COLORS = ['#dc2626', '#2563eb', '#0d9488'];
const TRUCK_COLORS = ['#64748b', '#9a3412', '#475569'];

interface SignalRuntime {
  phaseIndex: number;
  elapsed: number;
  inYellow: boolean;
  inAllRed: boolean;
  greenConnSet: Set<string>;
}

interface DirectedEdgeKey {
  edgeId: string;
  dir: 'fwd' | 'bwd';
}

export function delayToLos(delaySec: number, congestionRatio = 0): LosGrade {
  const eff = Math.max(delaySec, congestionRatio * 95);
  if (eff < 10) return 'A';
  if (eff < 20) return 'B';
  if (eff < 35) return 'C';
  if (eff < 55) return 'D';
  if (eff < 80) return 'E';
  return 'F';
}

function randRange(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

export class TrafficSimEngine {
  public net: ShirazNetwork;
  public vehicles: Vehicle[] = [];
  public simTime = 0;
  public demandPreset: DemandPreset = 'morning';
  public demandMultiplier = 1.15;
  public driverMix: DriverMix = { ...DEFAULT_DRIVER_MIX };
  public maxVehicles = 450;

  private signalStates: Map<string, SignalRuntime> = new Map();
  private spawnAccumulators: Map<string, number> = new Map();
  private vehSeq = 1;
  private completedTrips = 0;
  private violationsCount = 0;
  private yellowRunsCount = 0;
  private medianCrossCount = 0;
  private secondLaneUTurnsCount = 0;
  private uturnYieldBlocksCount = 0;
  private uturnNoYieldCount = 0;
  private midUTurnSwitchCount = 0;
  private allLaneUTurnCount = 0;
  private shortHorizonOvertakesCount = 0;
  private workZoneSlowdownsCount = 0;
  private blockingBoxCount = 0;
  private pedestrianYieldsCount = 0;
  public emergencyDelaySec = 0;
  private speedCameraViolationsCount = 0;
  private kangarooBrakesCount = 0;
  private speedBumpSlowdownsCount = 0;
  private weatherIncidentsCount = 0;
  private busLaneViolationsCount = 0;
  private busLaneDodgesCount = 0;
  private overtakesCount = 0;
  private transitDispatchedCount = 0;
  private transitDispatchTimers = new Map<string, number>();
  private transitInboundToggle = new Map<string, boolean>();
  private transitTurnedAround = new Set<string>();
  private generatorStates: Map<
    string,
    {
      busyTimers: number[];
      queueCount: number;
      parkedCount: number;
      arrivalAcc: number;
      spillbackActive: boolean;
      spillbackCars: number;
      servers: number;
      queueCap: number;
      parkingCap: number;
      utilization: number;
    }
  > = new Map();
  private startupDelaySum = 0;
  private startupDelaySamples = 0;
  private completedDelays: number[] = [];
  private completionTimestamps: number[] = [];
  private edgeFlowWindow: Map<string, number[]> = new Map();
  private nodeMaxQueues: Map<string, number> = new Map();
  private spawnEdgesCache: RoadEdge[] = [];
  private portalNodeIdsCache: string[] = [];
  private allNodeIdsCache: string[] = [];
  private metricsCache: SimMetrics;
  private metricsTimer = 0;

  constructor(net: ShirazNetwork) {
    this.net = net;
    this.syncSignals();
    this.metricsCache = this.computeMetrics();
  }

  public replaceNetwork(net: ShirazNetwork, preserveVehicles = false): void {
    this.net = net;
    if (!preserveVehicles) {
      this.vehicles = [];
      this.completedTrips = 0;
      this.violationsCount = 0;
      this.yellowRunsCount = 0;
      this.medianCrossCount = 0;
      this.secondLaneUTurnsCount = 0;
      this.uturnYieldBlocksCount = 0;
      this.uturnNoYieldCount = 0;
      this.midUTurnSwitchCount = 0;
      this.allLaneUTurnCount = 0;
      this.shortHorizonOvertakesCount = 0;
      this.workZoneSlowdownsCount = 0;
      this.blockingBoxCount = 0;
      this.pedestrianYieldsCount = 0;
      this.speedCameraViolationsCount = 0;
      this.kangarooBrakesCount = 0;
      this.speedBumpSlowdownsCount = 0;
      this.weatherIncidentsCount = 0;
      this.busLaneViolationsCount = 0;
      this.busLaneDodgesCount = 0;
      this.overtakesCount = 0;
      this.transitDispatchedCount = 0;
      this.transitDispatchTimers.clear();
      this.transitInboundToggle.clear();
      this.transitTurnedAround.clear();
      this.generatorStates.clear();
      this.startupDelaySum = 0;
      this.startupDelaySamples = 0;
      this.completedDelays = [];
      this.completionTimestamps = [];
      this.edgeFlowWindow.clear();
      this.nodeMaxQueues.clear();
    } else {
      this.vehicles = this.vehicles.filter((v) => {
        const e = this.net.edges[v.edgeId];
        if (!e) return false;
        const maxLanes = v.dir === 'fwd' ? e.lanesForward : e.lanesBackward;
        if (maxLanes <= 0) return false;
        if (v.lane >= maxLanes) v.lane = maxLanes - 1;
        return true;
      });
    }
    this.syncSignals();
    this.metricsCache = this.computeMetrics();
  }

  public syncSignals(): void {
    invalidateAdjacencyCache(this.net);
    const alive = new Set<string>();
    const portals: string[] = [];
    const allN: string[] = [];
    for (const node of Object.values(this.net.nodes)) {
      alive.add(node.id);
      allN.push(node.id);
      if (node.kind === 'portal') portals.push(node.id);
      if (isNodeSignalized(node)) {
        const cfg = ensureNodeSignalConfig(this.net, node.id, false);
        const existing = this.signalStates.get(node.id);
        if (existing && existing.phaseIndex < cfg.phases.length) {
          const ph = cfg.phases[existing.phaseIndex];
          this.signalStates.set(node.id, {
            phaseIndex: existing.phaseIndex,
            elapsed: existing.elapsed,
            inYellow: existing.inYellow,
            inAllRed: existing.inAllRed ?? false,
            greenConnSet: new Set(ph?.pedestrianOnly ? [] : ph?.greenConnectionIds ?? []),
          });
        } else {
          // Walk cycleOffset accurately across full cycle [green + yellow + allRed]!
          const totalCyc = Math.max(
            1,
            cfg.phases.reduce(
              (s, p) =>
                s + Math.max(3, p.duration) + Math.max(1.5, p.yellowDuration ?? 2.5) + Math.max(0, p.allRedDuration ?? 0),
              0
            )
          );
          let rem = ((cfg.cycleOffset ?? 0) % totalCyc + totalCyc) % totalCyc;
          let idx = 0;
          let inYellow = false;
          let inAllRed = false;
          for (let step = 0; step < cfg.phases.length; step++) {
            const p = cfg.phases[step];
            const gDur = Math.max(3, p.duration);
            const yDur = Math.max(1.5, p.yellowDuration ?? 2.5);
            const arDur = Math.max(0, p.allRedDuration ?? 0);
            if (rem < gDur) {
              idx = step;
              inYellow = false;
              inAllRed = false;
              break;
            }
            rem -= gDur;
            if (rem < yDur) {
              idx = step;
              inYellow = true;
              inAllRed = false;
              break;
            }
            rem -= yDur;
            if (rem < arDur) {
              idx = step;
              inYellow = false;
              inAllRed = true;
              break;
            }
            rem -= arDur;
          }
          const phase = cfg.phases[idx];
          this.signalStates.set(node.id, {
            phaseIndex: idx,
            elapsed: rem,
            inYellow,
            inAllRed,
            greenConnSet: new Set(phase?.pedestrianOnly ? [] : phase?.greenConnectionIds ?? []),
          });
        }
      } else {
        this.signalStates.delete(node.id);
      }
    }
    for (const k of this.signalStates.keys()) {
      if (!alive.has(k)) this.signalStates.delete(k);
    }
    this.portalNodeIdsCache = portals;
    this.allNodeIdsCache = allN;
    this.spawnEdgesCache = Object.values(this.net.edges).filter(
      (e) => e.spawnRateForward > 0 || e.spawnRateBackward > 0
    );
  }

  public warmUp(seconds = 32, stepSize = 0.1): void {
    const steps = Math.floor(seconds / stepSize);
    for (let i = 0; i < steps; i++) {
      this.step(stepSize);
    }
    this.metricsCache = this.computeMetrics();
  }

  public getSignalState(nodeId: string): SignalRuntime | undefined {
    return this.signalStates.get(nodeId);
  }

  public isConnectionGreen(
    nodeId: string,
    conn: LaneConnection | undefined
  ): 'green' | 'yellow' | 'red' {
    const node = this.net.nodes[nodeId];
    if (!isNodeSignalized(node)) return 'green';
    if (this.net.layers?.[SPECIALIZED_LAYER_IDS.signals]?.activeInSim === false) return 'green';
    const rt = this.signalStates.get(nodeId);
    if (!rt) return 'green';
    if (rt.inAllRed) return 'red';
    if (!conn) return 'red';
    if (rt.greenConnSet.has(conn.id)) {
      return rt.inYellow ? 'yellow' : 'green';
    }
    return 'red';
  }

  public forceJumpToPhase(nodeId: string, phaseIndex: number): void {
    const node = this.net.nodes[nodeId];
    if (!node || !node.signal) return;
    if (phaseIndex < 0 || phaseIndex >= node.signal.phases.length) return;
    const phase = node.signal.phases[phaseIndex];
    this.signalStates.set(nodeId, {
      phaseIndex,
      elapsed: 0,
      inYellow: false,
      inAllRed: false,
      greenConnSet: new Set(phase.pedestrianOnly ? [] : phase.greenConnectionIds),
    });
  }

  public getMetrics(): SimMetrics {
    return this.metricsCache;
  }

  public captureSnapshot(label: string): SnapshotStats {
    const m = this.metricsCache;
    return {
      label,
      timestamp: Date.now(),
      avgSpeedKmh: m.avgSpeedKmh,
      avgDelaySec: m.avgDelaySec,
      maxQueue: m.maxQueue,
      throughputPerHour: m.throughputPerHour,
      congestionIndex: m.congestionIndex,
      overallLos: m.overallLos,
      fuelLitersPerHour: m.fuelLitersPerHour,
      co2KgPerHour: m.co2KgPerHour,
      totalBudget: this.net.budgetSpent,
    };
  }

  public step(rawDt: number): void {
    const dt = Math.min(0.08, Math.max(0.005, rawDt));
    this.simTime += dt;

    this.updateSignals(dt);
    this.updateSpawners(dt);
    this.updateFixedLineTransit(dt);
    this.updateVehicles(dt);

    // Phase G/H: Tick active traffic incidents (clearance slows down when approach road is congested!)
    if (this.net.incidents && this.net.incidents.length > 0) {
      for (let i = this.net.incidents.length - 1; i >= 0; i--) {
        const inc = this.net.incidents[i];
        const edgeVehs = this.vehicles.filter((x) => !x.connector && x.edgeId === inc.edgeId);
        const avgSpd = edgeVehs.length > 0 ? edgeVehs.reduce((sum, x) => sum + x.speed, 0) / edgeVehs.length : 12;
        const towRate = edgeVehs.length >= 4 && avgSpd < 4.5 ? 0.42 : avgSpd < 8 ? 0.72 : 1.0;
        inc.remainingSec -= dt * towRate;
        if (inc.remainingSec <= 0) this.net.incidents.splice(i, 1);
      }
    }
    const wMode = this.net.weather ?? 'clear';
    if ((wMode === 'rain' || wMode === 'flood_curb') && this.vehicles.length >= 6) {
      const curActive = this.net.incidents?.length ?? 0;
      if (curActive < 4) {
        const ratePerSec = wMode === 'flood_curb' ? 0.032 : 0.014;
        if (Math.random() < ratePerSec * dt) {
          // Bias crashes toward wet moving vehicles, reduced by guardrails / cat eyes / markings
          const riskVehs = this.vehicles.filter((x) => !x.connector && x.edgeId && x.speed > 4.5);
          if (riskVehs.length > 0) {
            const pick = riskVehs[Math.floor(Math.random() * riskVehs.length)];
            if (pick.edgeId) {
              const pEdge = this.net.edges[pick.edgeId];
              const pMod = pEdge ? getEdgeSafetyModifiers(pEdge, pick.s, this.net.timeOfDay === 'night') : null;
              if (!pMod || Math.random() <= pMod.crashRiskMult) {
                const inc = createRoadIncident(this.net, {
                  edgeId: pick.edgeId,
                  stationM: pick.s,
                  cause: 'rain',
                  severity: wMode === 'flood_curb' && Math.random() < 0.4 ? 'major' : 'minor',
                });
                if (inc) this.weatherIncidentsCount++;
              }
            }
          }
        }
      }
    }

    this.metricsTimer += dt;
    if (this.metricsTimer >= 0.25) {
      this.metricsTimer = 0;
      this.metricsCache = this.computeMetrics();
    }
  }

  private updateSignals(dt: number): void {
    for (const [nodeId, rt] of this.signalStates.entries()) {
      const node = this.net.nodes[nodeId];
      if (!isNodeSignalized(node) || !node.signal) continue;
      const phases = node.signal.phases;
      if (phases.length === 0) continue;
      const idx = rt.phaseIndex % phases.length;
      const phase = phases[idx];
      const greenDur = Math.max(3, phase.duration);
      const yellowDur = Math.max(1.5, phase.yellowDuration ?? 2.5);
      const allRedDur = Math.max(0, phase.allRedDuration ?? 0);

      rt.elapsed += dt;

      let targetGreen = greenDur;
      if (node.signal.adaptive && !rt.inYellow && !rt.inAllRed && !phase.pedestrianOnly) {
        const currentWaiting = this.countWaitingForPhase(nodeId, rt.greenConnSet);
        const otherWaiting = this.countWaitingOtherPhases(nodeId, rt.greenConnSet);
        if (currentWaiting === 0 && otherWaiting > 0 && rt.elapsed >= Math.min(5, greenDur * 0.45)) {
          targetGreen = rt.elapsed;
        } else if (currentWaiting > 3 && otherWaiting < currentWaiting) {
          targetGreen = greenDur * 1.45;
        }
      }

      if (!rt.inYellow && !rt.inAllRed && rt.elapsed >= targetGreen) {
        if (phase.pedestrianOnly) {
          if (allRedDur > 0) {
            rt.inAllRed = true;
            rt.elapsed = 0;
          } else {
            rt.elapsed = 0;
            rt.phaseIndex = (idx + 1) % phases.length;
            const np = phases[rt.phaseIndex];
            rt.greenConnSet = new Set(np.pedestrianOnly ? [] : np.greenConnectionIds);
          }
        } else {
          rt.inYellow = true;
          rt.elapsed = 0;
        }
      } else if (rt.inYellow && rt.elapsed >= yellowDur) {
        rt.inYellow = false;
        rt.elapsed = 0;
        if (allRedDur > 0) {
          rt.inAllRed = true;
        } else {
          rt.phaseIndex = (idx + 1) % phases.length;
          const np = phases[rt.phaseIndex];
          rt.greenConnSet = new Set(np.pedestrianOnly ? [] : np.greenConnectionIds);
        }
      } else if (rt.inAllRed && rt.elapsed >= allRedDur) {
        rt.inAllRed = false;
        rt.elapsed = 0;
        rt.phaseIndex = (idx + 1) % phases.length;
        const np = phases[rt.phaseIndex];
        rt.greenConnSet = new Set(np.pedestrianOnly ? [] : np.greenConnectionIds);
      }
    }
  }

  private countWaitingForPhase(nodeId: string, greenIds: Set<string>): number {
    const node = this.net.nodes[nodeId];
    if (!node?.signal) return 0;
    let count = 0;
    for (const v of this.vehicles) {
      if (v.mode !== 'edge' || v.speed > 2.2) continue;
      const e = this.net.edges[v.edgeId];
      if (!e) continue;
      const endNode = v.dir === 'fwd' ? e.toNodeId : e.fromNodeId;
      if (endNode !== nodeId) continue;
      const conn = node.signal.connections.find(
        (c) => c.fromEdgeId === v.edgeId && c.fromDir === v.dir && c.fromLane === v.lane
      );
      if (conn && greenIds.has(conn.id)) count++;
    }
    return count;
  }

  private countWaitingOtherPhases(nodeId: string, greenIds: Set<string>): number {
    const node = this.net.nodes[nodeId];
    if (!node?.signal) return 0;
    let count = 0;
    for (const v of this.vehicles) {
      if (v.mode !== 'edge' || v.speed > 2.2) continue;
      const e = this.net.edges[v.edgeId];
      if (!e) continue;
      const endNode = v.dir === 'fwd' ? e.toNodeId : e.fromNodeId;
      if (endNode !== nodeId) continue;
      const conn = node.signal.connections.find(
        (c) => c.fromEdgeId === v.edgeId && c.fromDir === v.dir && c.fromLane === v.lane
      );
      if (conn && !greenIds.has(conn.id)) count++;
    }
    return count;
  }

  private pickVehicleType(mix: VehicleMix): VehicleType {
    const total = Math.max(0.01, mix.car + (mix.taxi ?? 0) + (mix.motorcycle ?? 0) + mix.bus + mix.truck);
    const r = Math.random() * total;
    let acc = mix.car;
    if (r < acc) {
      const sub = Math.random();
      if (sub < 0.48) return 'sedan';
      if (sub < 0.76) return 'hatchback';
      if (sub < 0.92) return 'suv';
      return 'van';
    }
    acc += mix.taxi ?? 0;
    if (r < acc) return 'taxi';
    acc += mix.motorcycle ?? 0;
    if (r < acc) return 'motorcycle';
    acc += mix.bus;
    if (r < acc) return 'bus';
    return 'truck';
  }

  private pickDriverBehavior(vType: VehicleType): DriverBehavior {
    const dm = this.driverMix;
    // Motorcycles & taxis skew slightly more impatient/reckless; buses/trucks skew cautious/normal!
    const wCautious = dm.cautious * (vType === 'bus' || vType === 'truck' ? 1.8 : vType === 'motorcycle' ? 0.5 : 1);
    const wNormal = dm.normal * (vType === 'bus' || vType === 'truck' ? 1.3 : 1);
    const wImpatient = dm.impatient * (vType === 'taxi' || vType === 'motorcycle' ? 1.6 : 1);
    const wReckless = dm.reckless * (vType === 'motorcycle' ? 2.0 : vType === 'truck' || vType === 'bus' ? 0.35 : 1);
    const wBreaker = dm.rule_breaker * (vType === 'motorcycle' ? 1.8 : vType === 'bus' || vType === 'truck' ? 0.25 : 1);
    const total = Math.max(0.01, wCautious + wNormal + wImpatient + wReckless + wBreaker);
    let r = Math.random() * total;
    if (r < wCautious) return 'cautious';
    r -= wCautious;
    if (r < wNormal) return 'normal';
    r -= wNormal;
    if (r < wImpatient) return 'impatient';
    r -= wImpatient;
    if (r < wReckless) return 'reckless';
    return 'rule_breaker';
  }

  /** Phase J / AC-4: Dispatches fixed-line transit vehicles locked strictly to their assigned route corridor (e.g. Line 80). */
  private updateFixedLineTransit(dt: number): void {
    const routes = this.net.transitRoutes;
    if (!routes || this.vehicles.length >= 260) return;
    for (const tr of Object.values(routes)) {
      if (!tr.enabled || tr.mode === 'metro' || tr.mode === 'ebike' || tr.mode === 'emoto') continue;
      const mLay = this.net.layers?.[tr.mode === 'brt' ? 'lay_tr_brt' : tr.mode === 'bus' ? 'lay_tr_bus' : tr.mode === 'midibus' ? 'lay_tr_midibus' : tr.mode === 'van' ? 'lay_tr_van' : 'lay_tr_taxi'];
      if (mLay && !mLay.activeInSim) continue;
      const intervalSec = Math.max(14, tr.headwayMin * 2.5);
      const next = (this.transitDispatchTimers.get(tr.id) ?? 2.5) - dt;
      if (next > 0) {
        this.transitDispatchTimers.set(tr.id, next);
        continue;
      }
      this.transitDispatchTimers.set(tr.id, intervalSec);
      const useInbound = Boolean(tr.directions?.inbound?.edgeIds?.length) && Boolean(this.transitInboundToggle.get(tr.id));
      const branch: 'outbound' | 'inbound' = useInbound ? 'inbound' : 'outbound';
      if (tr.directions?.inbound?.edgeIds?.length) {
        this.transitInboundToggle.set(tr.id, !useInbound);
      }
      const chain = resolveRouteEdgeChain(this.net, tr, branch);
      if (chain.length === 0) continue;
      const first = chain[0];
      const edge = this.net.edges[first.edgeId];
      if (!edge || edge.closed) continue;
      const maxL = first.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
      if (maxL <= 0) continue;
      const vType: VehicleType = tr.mode === 'shared_taxi' ? 'taxi' : tr.mode === 'van' ? 'van' : 'bus';
      const beforeLen = this.vehicles.length;
      const mix: VehicleMix = {
        car: vType === 'van' ? 1 : 0,
        taxi: vType === 'taxi' ? 1 : 0,
        motorcycle: 0,
        bus: vType === 'bus' ? 1 : 0,
        truck: 0,
      };
      this.trySpawnOnEdge(edge, first.dir, 0.04, mix, 'any');
      if (this.vehicles.length > beforeLen) {
        const spawned = this.vehicles[this.vehicles.length - 1];
        if (tr.mode === 'van') {
          spawned.type = 'van';
          spawned.length = 5.1;
          spawned.width = 2.05;
        } else if (tr.mode === 'midibus') {
          spawned.type = 'bus';
          spawned.length = 7.6;
          spawned.width = 2.35;
        }
        spawned.assignedRouteId = tr.id;
        spawned.route = chain.slice(1);
        spawned.color = tr.color ?? (tr.mode === 'brt' ? '#ea580c' : tr.mode === 'bus' ? '#2563eb' : tr.mode === 'midibus' ? '#0891b2' : tr.mode === 'van' ? '#7c3aed' : '#ca8a04');
        this.transitDispatchedCount++;
      }
    }
  }

  private updateSpawners(dt: number): void {
    if (this.vehicles.length >= this.maxVehicles) return;
    const mult = this.demandMultiplier;

    for (const edge of this.spawnEdgesCache) {
      if (!isEdgeActive(this.net, edge)) continue;
      if (edge.spawnRateForward > 0 && edge.lanesForward > 0) {
        const key = `edge:${edge.id}:fwd`;
        const ratePerSec = (edge.spawnRateForward * mult) / 3600;
        const acc = (this.spawnAccumulators.get(key) ?? Math.random() * 0.6) + ratePerSec * dt;
        if (acc >= 1) {
          this.trySpawnOnEdge(edge, 'fwd', 0.04, edge.vehicleMix, 'any');
          this.spawnAccumulators.set(key, acc - 1);
        } else {
          this.spawnAccumulators.set(key, acc);
        }
      }
      if (edge.spawnRateBackward > 0 && edge.lanesBackward > 0) {
        const key = `edge:${edge.id}:bwd`;
        const ratePerSec = (edge.spawnRateBackward * mult) / 3600;
        const acc = (this.spawnAccumulators.get(key) ?? Math.random() * 0.6) + ratePerSec * dt;
        if (acc >= 1) {
          this.trySpawnOnEdge(edge, 'bwd', 0.04, edge.vehicleMix, 'any');
          this.spawnAccumulators.set(key, acc - 1);
        } else {
          this.spawnAccumulators.set(key, acc);
        }
      }
    }

    for (const inj of Object.values(this.net.injectors)) {
      if (!inj.enabled || inj.ratePerHour <= 0) continue;
      const edge = this.net.edges[inj.edgeId];
      if (!edge || !isEdgeActive(this.net, edge)) continue;
      const lanes = inj.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
      if (lanes <= 0) continue;
      const key = `inj:${inj.id}`;
      const ratePerSec = (inj.ratePerHour * mult) / 3600;
      const acc = (this.spawnAccumulators.get(key) ?? Math.random() * 0.8) + ratePerSec * dt;
      if (acc >= 1) {
        this.trySpawnOnEdge(
          edge,
          inj.dir,
          Math.min(0.85, Math.max(0.05, inj.t)),
          inj.vehicleMix,
          inj.destinationBias
        );
        this.spawnAccumulators.set(key, acc - 1);
      } else {
        this.spawnAccumulators.set(key, acc);
      }
    }

    const buildings = Object.values(this.net.buildings);
    for (const b of buildings) {
      if (!b.attachedEdgeId) continue;
      const edge = this.net.edges[b.attachedEdgeId];
      if (!edge || !isEdgeActive(this.net, edge)) continue;
      const meta = LAND_USE_META[b.type];
      let tidal = 1.0;
      if (this.demandPreset === 'morning') {
        tidal = meta.morningBias === 'out' ? 1.35 : meta.morningBias === 'in' ? 0.65 : 1.0;
      } else if (this.demandPreset === 'evening') {
        tidal = meta.morningBias === 'in' ? 1.35 : meta.morningBias === 'out' ? 0.75 : 1.2;
      } else if (this.demandPreset === 'peak_crisis') {
        tidal = b.type === 'commercial' || b.type === 'parking_hub' ? 1.45 : 1.1;
      }
      const vehPerHour = b.units * b.tripRatePerUnit * tidal * mult;
      const ratePerSec = vehPerHour / 3600;
      const isQueueGen =
        b.spillbackEnabled ??
        Boolean(meta.isQueueGenerator || (b.serviceServers ?? 0) > 0 || (b.parkingCap ?? 0) > 0);
      const dir: 'fwd' | 'bwd' =
        edge.lanesForward > 0 && edge.lanesBackward > 0
          ? Math.random() < 0.5
            ? 'fwd'
            : 'bwd'
          : edge.lanesForward > 0
          ? 'fwd'
          : 'bwd';
      const mix: VehicleMix =
        b.type === 'industrial'
          ? { car: 0.35, taxi: 0.08, motorcycle: 0.12, bus: 0.05, truck: 0.4 }
          : b.type === 'parking_hub'
          ? { car: 0.42, taxi: 0.18, motorcycle: 0.08, bus: 0.28, truck: 0.04 }
          : b.type === 'school'
          ? { car: 0.62, taxi: 0.16, motorcycle: 0.08, bus: 0.14, truck: 0 }
          : b.type === 'bakery'
          ? { car: 0.52, taxi: 0.18, motorcycle: 0.28, bus: 0, truck: 0.02 }
          : b.type === 'fuel_station'
          ? { car: 0.6, taxi: 0.22, motorcycle: 0.12, bus: 0.03, truck: 0.03 }
          : { car: 0.56, taxi: 0.14, motorcycle: 0.16, bus: 0.08, truck: 0.06 };
      const bias =
        this.demandPreset === 'morning' && meta.morningBias === 'out'
          ? 'office'
          : this.demandPreset === 'peak_crisis'
          ? 'commercial'
          : 'any';
      const tSpawn = Math.max(0.12, Math.min(0.78, b.attachedT ?? 0.5));

      if (isQueueGen) {
        const servers = Math.max(1, Math.round(b.serviceServers ?? meta.defaultServers ?? 2));
        const queueCap = Math.max(0, Math.round(b.queueCapacity ?? meta.defaultQueueCap ?? 6));
        const avgSvc = Math.max(8, b.avgServiceSec ?? meta.defaultServiceSec ?? 60);
        const parkingCap = Math.max(0, Math.round(b.parkingCap ?? meta.defaultParkingCap ?? 0));
        let st = this.generatorStates.get(b.id);
        if (!st) {
          st = {
            busyTimers: [],
            queueCount: 0,
            parkedCount: 0,
            arrivalAcc: Math.random() * 0.6,
            spillbackActive: false,
            spillbackCars: 0,
            servers,
            queueCap,
            parkingCap,
            utilization: 0,
          };
          this.generatorStates.set(b.id, st);
        }
        st.servers = servers;
        st.queueCap = queueCap;
        st.parkingCap = parkingCap;

        // Tick busy service channels (M/M/c/K service completions release vehicles back onto road!)
        const stillBusy: number[] = [];
        for (const rem of st.busyTimers) {
          const next = rem - dt;
          if (next <= 0) {
            if (parkingCap > 0 && st.parkedCount > 0) st.parkedCount--;
            this.trySpawnOnEdge(edge, dir, tSpawn, mix, bias, b.id);
          } else {
            stillBusy.push(next);
          }
        }
        st.busyTimers = stillBusy;

        // Extra peak surge factor for school/bakery/fuel_station
        const peakSurge =
          b.type === 'school' && (this.demandPreset === 'morning' || this.demandPreset === 'evening')
            ? 1.55
            : b.type === 'bakery' && (this.demandPreset === 'morning' || this.demandPreset === 'evening')
            ? 1.4
            : 1.0;
        // Scale arrivals appropriately for realistic M/M/c/K saturation (rho = lambda / (c * mu))
        st.arrivalAcc += ratePerSec * peakSurge * dt;
        const expService = () => Math.max(4, -Math.log(Math.max(1e-4, Math.random())) * avgSvc);
        while (st.arrivalAcc >= 1) {
          st.arrivalAcc -= 1;
          const hasFreeServer = st.busyTimers.length < servers;
          const hasParking = parkingCap === 0 || st.parkedCount < parkingCap;
          if (hasFreeServer && hasParking) {
            st.busyTimers.push(expService());
            if (parkingCap > 0) st.parkedCount++;
          } else if (st.queueCount < queueCap + 18) {
            st.queueCount++;
          }
        }
        // Admit queued customers as servers / parking become free
        while (
          st.queueCount > 0 &&
          st.busyTimers.length < servers &&
          (parkingCap === 0 || st.parkedCount < parkingCap)
        ) {
          st.queueCount--;
          st.busyTimers.push(expService());
          if (parkingCap > 0) st.parkedCount++;
        }

        const parkFullSpill = parkingCap > 0 && st.parkedCount >= parkingCap && st.queueCount > 0;
        st.spillbackCars = parkFullSpill ? st.queueCount : Math.max(0, st.queueCount - queueCap);
        st.spillbackActive = st.spillbackCars > 0;
        st.utilization = Number(((ratePerSec * peakSurge * avgSvc) / Math.max(1, servers)).toFixed(2));
        continue;
      }

      const key = `bldg:${b.id}`;
      const acc = (this.spawnAccumulators.get(key) ?? Math.random() * 0.9) + ratePerSec * dt;
      if (acc >= 1) {
        this.trySpawnOnEdge(edge, dir, tSpawn, mix, bias, b.id);
        this.spawnAccumulators.set(key, acc - 1);
      } else {
        this.spawnAccumulators.set(key, acc);
      }
    }
  }

  private getVehicleDimensions(vType: VehicleType): { length: number; width: number; baseSpeedMult: number; baseAccel: number; baseDecel: number; color: string } {
    // True real-world Iranian urban vehicle dimensions in meters (1 world unit = 1 meter!)
    switch (vType) {
      case 'motorcycle':
        return {
          length: 2.15,
          width: 0.85,
          baseSpeedMult: 1.15,
          baseAccel: 6.2,
          baseDecel: 6.8,
          color: MOTO_PALETTE[Math.floor(Math.random() * MOTO_PALETTE.length)],
        };
      case 'hatchback':
        return {
          length: 3.95,
          width: 1.72,
          baseSpeedMult: 1.04,
          baseAccel: 4.9,
          baseDecel: 5.8,
          color: SEDAN_PALETTE[Math.floor(Math.random() * SEDAN_PALETTE.length)],
        };
      case 'taxi':
        return {
          length: 4.5,
          width: 1.78,
          baseSpeedMult: 1.08,
          baseAccel: 4.8,
          baseDecel: 5.6,
          color: '#facc15', // Iconic Shiraz yellow taxi!
        };
      case 'suv':
        return {
          length: 4.8,
          width: 1.95,
          baseSpeedMult: 1.0,
          baseAccel: 4.4,
          baseDecel: 5.2,
          color: SUV_PALETTE[Math.floor(Math.random() * SUV_PALETTE.length)],
        };
      case 'van':
        return {
          length: 5.25,
          width: 2.02,
          baseSpeedMult: 0.9,
          baseAccel: 3.4,
          baseDecel: 4.4,
          color: '#e2e8f0',
        };
      case 'bus':
        return {
          length: 12.0,
          width: 2.55,
          baseSpeedMult: 0.84,
          baseAccel: 2.6,
          baseDecel: 3.6,
          color: BUS_COLORS[Math.floor(Math.random() * BUS_COLORS.length)],
        };
      case 'truck':
        return {
          length: 9.5,
          width: 2.5,
          baseSpeedMult: 0.78,
          baseAccel: 2.2,
          baseDecel: 3.2,
          color: TRUCK_COLORS[Math.floor(Math.random() * TRUCK_COLORS.length)],
        };
      case 'ambulance':
        return {
          length: 6.2,
          width: 2.25,
          baseSpeedMult: 1.28,
          baseAccel: 5.2,
          baseDecel: 6.2,
          color: '#f8fafc',
        };
      case 'fire':
        return {
          length: 10.2,
          width: 2.55,
          baseSpeedMult: 1.12,
          baseAccel: 3.4,
          baseDecel: 4.5,
          color: '#dc2626',
        };
      default:
        return {
          length: 4.55,
          width: 1.8,
          baseSpeedMult: 1.02,
          baseAccel: 4.6,
          baseDecel: 5.5,
          color: SEDAN_PALETTE[Math.floor(Math.random() * SEDAN_PALETTE.length)],
        };
    }
  }

  private trySpawnOnEdge(
    edge: RoadEdge,
    dir: 'fwd' | 'bwd',
    tFrac: number,
    mix: VehicleMix,
    destBias: 'any' | 'center' | 'commercial' | 'office',
    sourceBuildingId?: string
  ): boolean {
    if (this.vehicles.length >= this.maxVehicles) return false;
    const curve = getEdgeCurve(edge, this.net.nodes);
    if (!curve) return false;
    const lanes = dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
    if (lanes <= 0) return false;

    const sStart = Math.max(8, Math.min(curve.length - 36, tFrac * curve.length));
    const vType = this.pickVehicleType(mix);
    const behavior = this.pickDriverBehavior(vType);
    const bMeta = DRIVER_BEHAVIOR_META[behavior];
    const dims = this.getVehicleDimensions(vType);

    const laneOrder = Array.from({ length: lanes }, (_, i) => i).sort(() => Math.random() - 0.5);
    let chosenLane = -1;
    for (const l of laneOrder) {
      // Avoid putting non-bus/non-violators in bus-only lane if other lanes exist
      if (edge.busOnlyLane && lanes >= 2 && l === 0 && vType !== 'bus' && !bMeta.usesBusLane) {
        continue;
      }
      let clear = true;
      for (const v of this.vehicles) {
        if (v.mode !== 'edge' || v.edgeId !== edge.id || v.dir !== dir || v.lane !== l) continue;
        if (Math.abs(v.s - sStart) < (dims.length + v.length) * 0.55 + 2.5) {
          clear = false;
          break;
        }
      }
      if (clear) {
        chosenLane = l;
        break;
      }
    }
    if (chosenLane < 0) return false;

    const { route, targetNodeId } = this.pickRoute(edge, dir, destBias, sourceBuildingId, vType);
    const pt = sampleLanePoint(edge, this.net.nodes, dir, chosenLane, sStart);
    if (!pt) return false;

    // World-space anti-overlap check (catches connectors & adjacent short edges too!)
    for (const o of this.vehicles) {
      if (o.elevation !== edge.elevation) continue;
      if (Math.hypot(o.wx - pt.x, o.wy - pt.y) < (dims.length + o.length) * 0.55 + 2.5) {
        return false;
      }
    }

    // Phase J: Broad realistic individual speed spread so cars genuinely pass & weave instead of platooning!
    const roll = Math.random();
    const heteroMult = roll < 0.16 ? randRange(0.70, 0.84) : roll < 0.42 ? randRange(0.86, 0.96) : roll < 0.74 ? randRange(0.98, 1.12) : roll < 0.92 ? randRange(1.14, 1.26) : randRange(1.26, 1.38);
    const speedFactor = randRange(bMeta.speedFactor[0], bMeta.speedFactor[1]) * heteroMult;
    const speedLimitMs = (edge.speedLimit / 3.6) * dims.baseSpeedMult;
    const maxSpeed = Math.max(9, speedLimitMs * speedFactor);

    const veh: Vehicle = {
      id: `v_${this.vehSeq++}`,
      type: vType,
      behavior,
      color: dims.color,
      length: dims.length,
      width: dims.width,
      maxSpeed,
      maxAccel: dims.baseAccel * bMeta.accelMult,
      comfortDecel: dims.baseDecel * (behavior === 'cautious' ? 0.85 : behavior === 'reckless' ? 1.35 : 1.0),
      timeHeadway: bMeta.headway * randRange(0.9, 1.1),
      speedFactor,
      laneAggression: bMeta.laneAggression,
      redLightRisk: bMeta.redLightRisk,
      lateralOffset: vType === 'motorcycle' ? randRange(-0.85, 0.85) : 0,
      mode: 'edge',
      edgeId: edge.id,
      dir,
      lane: chosenLane,
      s: sStart,
      speed: maxSpeed * 0.72,
      accel: 0,
      route,
      destNodeId: targetNodeId,
      spawnTime: this.simTime,
      waitTime: 0,
      totalDist: 0,
      isBraking: false,
      isViolating: false,
      blinker: 'none',
      wx: pt.x,
      wy: pt.y,
      heading: pt.heading,
      elevation: edge.elevation,
      laneChangeTimer: randRange(0.6, 2.0),
      reactionTimeSec:
        behavior === 'reckless'
          ? randRange(0.3, 0.65)
          : behavior === 'impatient'
          ? randRange(0.35, 0.75)
          : behavior === 'rule_breaker'
          ? randRange(0.4, 0.85)
          : behavior === 'cautious'
          ? randRange(1.65, 3.1)
          : randRange(0.85, 1.4),
      startupDelayLeft: 0,
      wasStopped: false,
      waitingForUTurnGap: false,
      medianCrossTimer: 0,
    };

    // Phase AD: Auto-bind freight permits on spawned trucks (~85% registered, ~15% unregistered for field pulls)
    if (vType === 'truck' && this.net.fleetPermits) {
      const truckPermits = Object.values(this.net.fleetPermits).filter((p) =>
        p.fleetCategory.startsWith('truck_')
      );
      if (truckPermits.length > 0 && Math.random() < 0.85) {
        const chosen = truckPermits[Math.floor(Math.random() * truckPermits.length)];
        veh.permitId = chosen.id;
        veh.permitStatus = computePermitStatus(chosen).status;
        veh.weightTons = chosen.weightTons ?? 12;
        veh.axleLoadTons = chosen.axleLoadTons ?? veh.weightTons * 0.65;
      } else if (truckPermits.length > 0) {
        veh.permitStatus = 'unregistered';
        veh.weightTons = 14;
        veh.axleLoadTons = 9.4;
      }
    }

    this.vehicles.push(veh);
    return true;
  }

  /**
   * Phase BC: Spawns a real emergency vehicle ('ambulance' or 'fire') on a target edge
   * so planners can visually measure blockage delays at clinic double-parking & illegal alley gates.
   */
  public spawnEmergencyVehicle(kind: 'ambulance' | 'fire', preferredEdgeId?: string): boolean {
    const edgeIds = Object.keys(this.net.edges);
    if (edgeIds.length === 0) return false;
    const edgeId = preferredEdgeId && this.net.edges[preferredEdgeId] ? preferredEdgeId : edgeIds[0];
    const edge = this.net.edges[edgeId];
    const curve = getEdgeCurve(edge, this.net.nodes);
    if (!curve) return false;
    const dir: 'fwd' | 'bwd' = edge.lanesForward > 0 ? 'fwd' : 'bwd';
    const laneCount = dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
    if (laneCount <= 0) return false;
    const lane = Math.max(0, laneCount - 1);
    const dims = this.getVehicleDimensions(kind);
    const sStart = Math.min(8, curve.length * 0.1);
    const pt = sampleLanePoint(edge, this.net.nodes, dir, lane, sStart);
    if (!pt) return false;
    const { route, targetNodeId } = this.pickRoute(edge, dir, 'any', undefined, kind);
    const maxSpeed = Math.max(16, ((edge.speedLimit || 50) / 3.6) * dims.baseSpeedMult);
    this.vehicles.push({
      id: `emg_${kind}_${this.vehSeq++}`,
      type: kind,
      behavior: 'impatient',
      color: dims.color,
      length: dims.length,
      width: dims.width,
      maxSpeed,
      maxAccel: dims.baseAccel * 1.2,
      comfortDecel: dims.baseDecel * 1.15,
      timeHeadway: 0.9,
      speedFactor: 1.25,
      laneAggression: 0.95,
      redLightRisk: 0.92,
      lateralOffset: 0,
      mode: 'edge',
      edgeId: edge.id,
      dir,
      lane,
      s: sStart,
      speed: maxSpeed * 0.78,
      accel: 0,
      route,
      destNodeId: targetNodeId,
      spawnTime: this.simTime,
      waitTime: 0,
      totalDist: 0,
      isBraking: false,
      isViolating: false,
      blinker: 'none',
      wx: pt.x,
      wy: pt.y,
      heading: pt.heading,
      elevation: 0,
      laneChangeTimer: 0,
      wasStopped: false,
      waitingForUTurnGap: false,
      medianCrossTimer: 0,
    });
    return true;
  }

  private pickRoute(
    startEdge: RoadEdge,
    startDir: 'fwd' | 'bwd',
    destBias: 'any' | 'center' | 'commercial' | 'office',
    sourceBuildingId?: string,
    vehicleType?: VehicleType
  ): { route: DirectedEdgeKey[]; targetNodeId?: string } {
    const startNodeId = startDir === 'fwd' ? startEdge.toNodeId : startEdge.fromNodeId;
    const targetCandidates: string[] = [];

    for (const nid of this.portalNodeIdsCache) {
      if (nid !== startNodeId) targetCandidates.push(nid);
    }
    for (const b of Object.values(this.net.buildings)) {
      if (b.id === sourceBuildingId || !b.attachedEdgeId) continue;
      if (destBias === 'commercial' && b.type !== 'commercial' && b.type !== 'parking_hub') continue;
      if (destBias === 'office' && b.type !== 'office_medical' && b.type !== 'commercial') continue;
      const e = this.net.edges[b.attachedEdgeId];
      if (!e || !isEdgeActive(this.net, e)) continue;
      targetCandidates.push(e.toNodeId);
    }
    if (targetCandidates.length === 0) {
      for (let i = 0; i < Math.min(40, this.allNodeIdsCache.length); i++) {
        const nid = this.allNodeIdsCache[Math.floor(Math.random() * this.allNodeIdsCache.length)];
        if (nid && nid !== startNodeId) targetCandidates.push(nid);
      }
    }

    if (targetCandidates.length === 0) return { route: [] };
    const targetNodeId = targetCandidates[Math.floor(Math.random() * targetCandidates.length)];
    return {
      route: this.findShortestRoute(startEdge.id, startDir, targetNodeId, vehicleType),
      targetNodeId,
    };
  }

  private findShortestRoute(
    startEdgeId: string,
    startDir: 'fwd' | 'bwd',
    targetNodeId: string,
    vehicleType?: VehicleType
  ): DirectedEdgeKey[] {
    const startEdge = this.net.edges[startEdgeId];
    if (!startEdge) return [];
    const firstNode = startDir === 'fwd' ? startEdge.toNodeId : startEdge.fromNodeId;
    if (firstNode === targetNodeId) return [];

    interface QItem {
      nodeId: string;
      edgeId: string;
      dir: 'fwd' | 'bwd';
      cost: number;
    }

    const bestCost = new Map<string, number>();
    const prev = new Map<string, { prevKey: string | null; item: DirectedEdgeKey }>();
    const queue: QItem[] = [];

    const startKey = `${startEdgeId}:${startDir}`;
    bestCost.set(startKey, 0);
    queue.push({ nodeId: firstNode, edgeId: startEdgeId, dir: startDir, cost: 0 });

    let foundKey: string | null = null;
    let iterations = 0;

    while (queue.length > 0 && iterations++ < 280) {
      let minIdx = 0;
      for (let i = 1; i < queue.length; i++) {
        if (queue[i].cost < queue[minIdx].cost) minIdx = i;
      }
      const cur = queue.splice(minIdx, 1)[0];
      const curKey = `${cur.edgeId}:${cur.dir}`;
      if (cur.cost > (bestCost.get(curKey) ?? Infinity)) continue;

      if (cur.nodeId === targetNodeId) {
        foundKey = curKey;
        break;
      }

      const incident = getIncidentEdges(this.net, cur.nodeId);
      for (const nextE of incident) {
        if (!isEdgeActive(this.net, nextE)) continue;
        if (nextE.id === cur.edgeId && incident.length > 1) continue;
        const nextDir: 'fwd' | 'bwd' = nextE.fromNodeId === cur.nodeId ? 'fwd' : 'bwd';
        const lanes = nextDir === 'fwd' ? nextE.lanesForward : nextE.lanesBackward;
        if (lanes <= 0) continue;

        const curve = getEdgeCurve(nextE, this.net.nodes);
        const len = curve?.length ?? 100;
        const speedMs = Math.max(4, (nextE.speedLimit / 3.6) * (0.65 + (nextE.elevation > 0 ? 0.35 : 0)));
        const congestion = this.metricsCache?.edgeMetrics[nextE.id]?.congestionRatio ?? 0;
        const clearancePenalty =
          nextE.clearanceM !== undefined &&
          ((vehicleType === 'truck' && nextE.clearanceM < 4.5) || (vehicleType === 'bus' && nextE.clearanceM < 3.9))
            ? 4000
            : 0;
        const stepCost = (len / speedMs) * (1 + congestion * 2.2) + (nextE.elevation > 0 ? -1.4 : 0) + clearancePenalty;

        const nextKey = `${nextE.id}:${nextDir}`;
        const nCost = cur.cost + Math.max(1, stepCost);
        if (nCost < (bestCost.get(nextKey) ?? Infinity)) {
          bestCost.set(nextKey, nCost);
          prev.set(nextKey, { prevKey: curKey, item: { edgeId: nextE.id, dir: nextDir } });
          const nextNode = nextDir === 'fwd' ? nextE.toNodeId : nextE.fromNodeId;
          queue.push({ nodeId: nextNode, edgeId: nextE.id, dir: nextDir, cost: nCost });
        }
      }
    }

    if (!foundKey) return [];
    const path: DirectedEdgeKey[] = [];
    let k: string | null = foundKey;
    while (k && k !== startKey) {
      const rec = prev.get(k);
      if (!rec) break;
      path.push(rec.item);
      k = rec.prevKey;
    }
    return path.reverse();
  }

  private findLeaderOnEdge(v: Vehicle, edgeLen: number): { gap: number; speed: number } {
    let minGap = 9999;
    let leaderSpeed = v.maxSpeed;
    for (const o of this.vehicles) {
      if (o.id === v.id || o.elevation !== v.elevation) continue;
      if (o.mode === 'edge') {
        if (o.edgeId !== v.edgeId || o.dir !== v.dir || o.lane !== v.lane) continue;
        if (o.s <= v.s) continue;
        // Motorcycles may filter only when true lateral clearance exists past slow/stopped cars
        if (
          v.type === 'motorcycle' &&
          Math.abs(v.lateralOffset - o.lateralOffset) > (v.width + o.width) * 0.5 + 0.3 &&
          o.speed < 2.5
        ) {
          continue;
        }
        const gap = o.s - v.s - (o.length + v.length) * 0.5;
        if (gap < minGap) {
          minGap = gap;
          leaderSpeed = o.speed;
        }
      } else if (o.connector && o.connector.fromEdgeId === v.edgeId && o.connector.fromDir === v.dir && o.connector.fromLane === v.lane) {
        // Also respect vehicles crawling right past the stop line on the connector!
        const gap = edgeLen + o.s - v.s - (o.length + v.length) * 0.5;
        if (gap > -4 && gap < minGap) {
          minGap = gap;
          leaderSpeed = o.speed;
        }
      }
    }
    return { gap: minGap, speed: leaderSpeed };
  }

  /** Returns true ONLY when a physical barrier separates opposing directions (concrete/curb/boulevard_green).
   *  Painted / double-yellow lines do NOT physically stop reckless/impatient drivers from crossing! */
  private isPhysicalMedianAt(edge: RoadEdge, sFromStart: number): boolean {
    let style = edge.median ? (edge.medianStyle ?? 'boulevard_green') : 'none';
    if (edge.medianSegments && edge.medianSegments.length > 0) {
      for (const seg of edge.medianSegments) {
        const s0 = Math.min(seg.startM, seg.endM);
        const s1 = Math.max(seg.startM, seg.endM);
        if (sFromStart >= s0 && sFromStart <= s1) {
          style = seg.style;
          break;
        }
      }
    }
    return style !== 'none' && style !== 'double_yellow';
  }

  /** Evaluates oncoming gap acceptance for a U-turn, distinguishing reckless oncoming drivers who refuse to yield! */
  private checkUTurnGap(
    v: Vehicle,
    edge: RoadEdge,
    newDir: 'fwd' | 'bwd',
    oppLane: number,
    newS: number
  ): 'clear' | 'blocked_reckless_oncoming' | 'blocked' {
    const targetPt = sampleLanePoint(edge, this.net.nodes, newDir, oppLane, newS);
    if (!targetPt) return 'blocked';
    if (this.net.islands) {
      for (const isl of Object.values(this.net.islands)) {
        if (!isl.closedForVehicles || isl.style === 'empty' || isl.style === 'removed' || isl.elevation !== edge.elevation) continue;
        const { points } = computeIslandPolygon(isl);
        if (points.length >= 3 && pointInPoly({ x: targetPt.x, y: targetPt.y }, points)) return 'blocked';
      }
    }
    for (const o of this.vehicles) {
      if (o.id === v.id || o.elevation !== edge.elevation) continue;
      if (o.mode === 'edge' && o.edgeId === edge.id && o.dir === newDir) {
        const isRecklessOncoming = o.behavior === 'reckless' || o.behavior === 'rule_breaker';
        // Reckless oncoming drivers don't slow down/yield, forcing a much larger gap before the U-turner dares enter!
        const baseGap = o.lane === oppLane ? (isRecklessOncoming ? 18.0 : 7.5) : 3.0;
        const oncomingApproaching = newS > o.s && newS - o.s < baseGap + o.speed * (isRecklessOncoming ? 1.8 : 0.6);
        const longitudinal = (v.length + o.length) * 0.55 + baseGap;
        if (Math.abs(o.s - newS) < longitudinal || (o.lane === oppLane && oncomingApproaching)) {
          return isRecklessOncoming ? 'blocked_reckless_oncoming' : 'blocked';
        }
      }
      if (Math.hypot(o.wx - targetPt.x, o.wy - targetPt.y) < (v.length + o.length) * 0.55 + 3.5) {
        return o.behavior === 'reckless' || o.behavior === 'rule_breaker' ? 'blocked_reckless_oncoming' : 'blocked';
      }
    }
    return 'clear';
  }

  private isTargetClearForUTurn(
    v: Vehicle,
    edge: RoadEdge,
    newDir: 'fwd' | 'bwd',
    oppLane: number,
    newS: number
  ): boolean {
    const targetPt = sampleLanePoint(edge, this.net.nodes, newDir, oppLane, newS);
    if (!targetPt) return false;
    if (this.net.islands) {
      for (const isl of Object.values(this.net.islands)) {
        if (!isl.closedForVehicles || isl.style === 'empty' || isl.style === 'removed' || isl.elevation !== edge.elevation) continue;
        const { points } = computeIslandPolygon(isl);
        if (points.length >= 3 && pointInPoly({ x: targetPt.x, y: targetPt.y }, points)) return false;
      }
    }
    for (const o of this.vehicles) {
      if (o.id === v.id || o.elevation !== edge.elevation) continue;
      if (o.mode === 'edge' && o.edgeId === edge.id && o.dir === newDir) {
        const longitudinal = (v.length + o.length) * 0.55 + (o.lane === oppLane ? 7.5 : 3.0);
        if (Math.abs(o.s - newS) < longitudinal) return false;
      }
      if (Math.hypot(o.wx - targetPt.x, o.wy - targetPt.y) < (v.length + o.length) * 0.55 + 3.5) {
        return false;
      }
    }
    return true;
  }

  private isEdgeEntryBlocked(
    toEdgeId: string,
    toDir: 'fwd' | 'bwd',
    toLane: number,
    enterS: number,
    vehLen: number,
    selfVehId: string,
    elev: number
  ): { blocked: boolean; leaderSpeed: number; gap: number } {
    let minGap = 9999;
    let leaderSpeed = 999;
    for (const o of this.vehicles) {
      if (o.id === selfVehId || o.elevation !== elev || o.mode !== 'edge') continue;
      if (o.edgeId !== toEdgeId || o.dir !== toDir || o.lane !== toLane) continue;
      const gap = o.s - enterS - (o.length + vehLen) * 0.5;
      if (o.s >= enterS - vehLen * 0.5 && gap < minGap) {
        minGap = gap;
        leaderSpeed = o.speed;
      }
    }
    return { blocked: minGap < 2.2, leaderSpeed, gap: minGap };
  }

  /** Phase AF: Returns active realistic driver quirk profile (defaults to `shiraz_normal`). */
  public getActiveQuirks(): DriverQuirkProfile {
    const preset = this.net.driverQuirkPreset ?? 'shiraz_normal';
    const base = DRIVER_QUIRK_PRESETS[preset] ?? DRIVER_QUIRK_PRESETS.shiraz_normal;
    return this.net.driverQuirks ? { ...base, ...this.net.driverQuirks } : base;
  }

  /** Measures forward clear distance (up to `lookAheadM`) on a candidate lane of the same edge/dir. */
  private measureLaneClearanceAhead(v: Vehicle, targetLane: number, lookAheadM: number): number {
    let minGap = lookAheadM;
    for (const o of this.vehicles) {
      if (o.id === v.id || o.mode !== 'edge' || o.edgeId !== v.edgeId || o.dir !== v.dir || o.lane !== targetLane) continue;
      const g = o.s - v.s - o.length * 0.5 - v.length * 0.5;
      if (g > -1.5 && g < minGap) minGap = Math.max(0, g);
    }
    return minGap;
  }

  private canChangeLane(v: Vehicle, targetLane: number): boolean {
    const edge = this.net.edges[v.edgeId];
    if (!edge) return false;
    const maxLanes = v.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
    if (targetLane < 0 || targetLane >= maxLanes) return false;
    const bMeta = DRIVER_BEHAVIOR_META[v.behavior];
    if (edge.busOnlyLane && maxLanes >= 2 && targetLane === 0 && v.type !== 'bus' && !bMeta.usesBusLane) {
      return false;
    }
    const minBuffer = v.behavior === 'reckless' || v.behavior === 'rule_breaker' ? 3.5 : 6.8;
    for (const o of this.vehicles) {
      if (o.id === v.id || o.elevation !== v.elevation || o.mode !== 'edge') continue;
      if (o.edgeId !== v.edgeId || o.dir !== v.dir || o.lane !== targetLane) continue;
      if (Math.abs(o.s - v.s) < (v.length + o.length) * 0.5 + minBuffer) {
        return false;
      }
    }
    return true;
  }

  private getAllowedConnections(
    nodeId: string,
    edgeId: string,
    dir: 'fwd' | 'bwd'
  ): LaneConnection[] {
    const node = this.net.nodes[nodeId];
    if (!node) return [];
    const cfg = ensureNodeSignalConfig(this.net, nodeId, false);
    return cfg.connections.filter(
      (c) =>
        c.fromEdgeId === edgeId &&
        c.fromDir === dir &&
        isEdgeActive(this.net, this.net.edges[c.toEdgeId])
    );
  }

  /** Call whenever a layer's `activeInSim` flag changes so vehicles immediately reroute or exit disabled layers */
  public syncLayerState(): void {
    this.vehicles = this.vehicles.filter((v) => {
      if (v.mode === 'edge') {
        const e = this.net.edges[v.edgeId];
        if (!e || !isEdgeActive(this.net, e)) return false;
      } else if (v.connector) {
        if (!isEdgeActive(this.net, this.net.edges[v.connector.toEdgeId])) return false;
      }
      // Invalidate routes passing through any deactivated layer so vehicles re-pick live!
      if (v.route.some((st) => !isEdgeActive(this.net, this.net.edges[st.edgeId]))) {
        v.route = [];
      }
      return true;
    });
    this.metricsCache = this.computeMetrics();
  }

  private isNodeConflictBusy(nodeId: string, selfVehId: string, radius = 22): boolean {
    const node = this.net.nodes[nodeId];
    if (!node) return false;
    for (const o of this.vehicles) {
      if (o.id === selfVehId) continue;
      if (o.mode !== 'connector' || o.connector?.nodeId !== nodeId) continue;
      const d = Math.hypot(o.wx - node.x, o.wy - node.y);
      if (d < radius) return true;
    }
    return false;
  }

  private updateVehicles(dt: number): void {
    const survivors: Vehicle[] = [];
    const cutoff = this.simTime - 60;

    while (this.completionTimestamps.length > 0 && this.completionTimestamps[0] < cutoff) {
      this.completionTimestamps.shift();
    }

    for (const v of this.vehicles) {
      const bMeta = DRIVER_BEHAVIOR_META[v.behavior];

      if (v.mode === 'connector' && v.connector) {
        const c = v.connector;
        const turnSpeed =
          c.shape === 'arc'
            ? Math.min(v.maxSpeed, 11.5 * v.speedFactor)
            : c.turnType === 'right'
            ? Math.min(v.maxSpeed, 12.2 * v.speedFactor)
            : c.turnType === 'left'
            ? Math.min(v.maxSpeed, 11.0 * v.speedFactor)
            : c.turnType === 'uturn'
            ? Math.min(v.maxSpeed, 9.0 * v.speedFactor)
            : v.maxSpeed * 0.96;

        let desiredSpeed = turnSpeed;
        let mustHoldAtExit = false;
        const cHeadX = Math.cos(v.heading);
        const cHeadY = Math.sin(v.heading);

        // 1) Respect vehicles ahead on the same connector OR crossing paths inside the same node
        for (const o of this.vehicles) {
          if (o.id === v.id || o.elevation !== v.elevation) continue;
          if (o.mode !== 'connector' || !o.connector) continue;
          if (o.connector.nodeId !== c.nodeId) continue;

          if (
            o.connector.shape === c.shape &&
            o.connector.toEdgeId === c.toEdgeId &&
            o.connector.toDir === c.toDir &&
            o.s > v.s
          ) {
            const gap = o.s - v.s - (o.length + v.length) * 0.5;
            if (gap < 2.2) desiredSpeed = 0;
            else if (gap < 10.5) desiredSpeed = Math.min(desiredSpeed, Math.max(0, o.speed * ((gap - 2.2) / 8.3)));
          } else {
            // Crossing connector paths: yield if another vehicle is directly in front & has priority
            const dx = o.wx - v.wx;
            const dy = o.wy - v.wy;
            const dist = Math.hypot(dx, dy);
            const safeDist = (o.length + v.length) * 0.55 + 2.6;
            if (dist < safeDist) {
              const fwdDot = dist > 0.01 ? (dx * cHeadX + dy * cHeadY) / dist : 1;
              const vProg = v.s / Math.max(1, c.length);
              const oProg = o.s / Math.max(1, o.connector.length);
              const oHasPrio = oProg > vProg + 0.02 || (Math.abs(oProg - vProg) <= 0.02 && o.id < v.id);
              if (fwdDot > 0.15 && (oHasPrio || o.speed < 0.5)) {
                desiredSpeed = 0;
              }
            }
          }
        }

        // 2) Respect queued vehicles right at the entry of `toEdge` so we NEVER teleport onto them!
        const toEdgeCheck = this.net.edges[c.toEdgeId];
        const toStartNodeCheck = toEdgeCheck
          ? this.net.nodes[c.toDir === 'fwd' ? toEdgeCheck.fromNodeId : toEdgeCheck.toNodeId]
          : null;
        const entryPullback =
          toEdgeCheck && toStartNodeCheck
            ? getNodePullback(toStartNodeCheck, getIncidentEdges(this.net, toStartNodeCheck.id, toEdgeCheck.elevation), toEdgeCheck)
            : 4;
        const remConn = c.length - v.s;
        if (toEdgeCheck && remConn < 22) {
          const entryLane = Math.min(
            (c.toDir === 'fwd' ? toEdgeCheck.lanesForward : toEdgeCheck.lanesBackward) - 1,
            Math.max(0, c.toLane)
          );
          const ent = this.isEdgeEntryBlocked(c.toEdgeId, c.toDir, entryLane, entryPullback, v.length, v.id, toEdgeCheck.elevation);
          if (ent.gap + remConn < 3.2) {
            desiredSpeed = 0;
            mustHoldAtExit = true;
          } else if (ent.gap + remConn < 14) {
            desiredSpeed = Math.min(desiredSpeed, Math.max(0, ent.leaderSpeed * 0.65));
          }
          if (ent.blocked && remConn <= 4.0) {
            mustHoldAtExit = true;
            desiredSpeed = 0;
          }
        }

        const dv = desiredSpeed - v.speed;
        v.accel = desiredSpeed === 0 && v.speed < 3 ? -v.comfortDecel * 2.2 : Math.max(-v.comfortDecel * 1.8, Math.min(v.maxAccel, dv * 2.8));
        v.speed = Math.max(0, v.speed + v.accel * dt);
        v.isBraking = v.accel < -1.0 || desiredSpeed === 0;
        if (v.speed < 0.8) v.waitTime += dt;
        v.s += v.speed * dt;
        v.totalDist += v.speed * dt;

        // Hold neatly at connector exit if downstream edge entry is still occupied!
        if (v.s >= c.length && mustHoldAtExit) {
          v.s = Math.max(0, c.length - 0.1);
          v.speed = 0;
          v.isBraking = true;
        }

        if (v.s >= c.length) {
          const toEdge = this.net.edges[c.toEdgeId];
          const toCurve = toEdge ? getEdgeCurve(toEdge, this.net.nodes) : null;
          if (!toEdge || !toCurve) {
            this.recordCompletion(v);
            continue;
          }
          const toStartNode = this.net.nodes[c.toDir === 'fwd' ? toEdge.fromNodeId : toEdge.toNodeId];
          const pullback = toStartNode
            ? getNodePullback(toStartNode, getIncidentEdges(this.net, toStartNode.id, toEdge.elevation), toEdge)
            : 4;
          const clampedLane = Math.min(
            (c.toDir === 'fwd' ? toEdge.lanesForward : toEdge.lanesBackward) - 1,
            Math.max(0, c.toLane)
          );
          const enterS = Math.min(Math.max(1.5, toCurve.length - 2), pullback + (v.s - c.length));
          const finalCheck = this.isEdgeEntryBlocked(toEdge.id, c.toDir, clampedLane, enterS, v.length, v.id, toEdge.elevation);
          if (finalCheck.blocked) {
            v.s = Math.max(0, c.length - 0.1);
            v.speed = 0;
            v.isBraking = true;
            survivors.push(v);
            continue;
          }
          v.mode = 'edge';
          v.edgeId = c.toEdgeId;
          v.dir = c.toDir;
          v.lane = clampedLane;
          v.s = enterS;
          v.elevation = toEdge.elevation;
          v.connector = undefined;
          v.blinker = 'none';
          v.isViolating = false;
          v.blockedBox = false;

          let arr = this.edgeFlowWindow.get(toEdge.id);
          if (!arr) {
            arr = [];
            this.edgeFlowWindow.set(toEdge.id, arr);
          }
          arr.push(this.simTime);

          if (v.route.length > 0 && v.route[0].edgeId === toEdge.id && v.route[0].dir === c.toDir) {
            v.route.shift();
          }

          const pt = sampleLanePoint(toEdge, this.net.nodes, v.dir, v.lane, v.s);
          if (pt) {
            v.wx = pt.x;
            v.wy = pt.y;
            v.heading = pt.heading;
          }
          survivors.push(v);
          continue;
        }

        const t = Math.max(0, Math.min(1, v.s / c.length));
        if (c.shape === 'arc' && c.arc) {
          // EXACT circular orbit around roundabout ring (ZERO chance of clipping island!)
          const { cx, cy, r, startAngle, sweepAngle } = c.arc;
          const rStart = Math.hypot(c.p0.x - cx, c.p0.y - cy);
          const rEnd = Math.hypot(c.p2.x - cx, c.p2.y - cy);
          let curR = r;
          if (t < 0.14) {
            const f = t / 0.14;
            curR = rStart + (r - rStart) * (f * f * (3 - 2 * f));
          } else if (t > 0.86) {
            const f = (t - 0.86) / 0.14;
            curR = r + (rEnd - r) * (f * f * (3 - 2 * f));
          }
          const ang = startAngle - t * sweepAngle;
          v.wx = cx + Math.cos(ang) * curR;
          v.wy = cy + Math.sin(ang) * curR;
          // Exact counter-clockwise tangent heading in canvas coordinates (+y down)
          v.heading = Math.atan2(-Math.cos(ang), Math.sin(ang));
          v.blinker = t > 0.72 ? 'right' : 'none';
        } else {
          const p = quadPoint(c.p0, c.p1, c.p2, t);
          const tan = quadTangent(c.p0, c.p1, c.p2, t);
          v.wx = p.x;
          v.wy = p.y;
          v.heading = Math.atan2(tan.y, tan.x);
          v.blinker = c.turnType === 'right' ? 'right' : c.turnType === 'left' || c.turnType === 'uturn' ? 'left' : 'none';
        }
        v.elevation = c.elevation;
        survivors.push(v);
        continue;
      }

      // --- Edge driving mode ---
      const edge = this.net.edges[v.edgeId];
      const curve = edge ? getEdgeCurve(edge, this.net.nodes) : null;
      if (!edge || !curve) {
        this.recordCompletion(v);
        continue;
      }

      // Reset per-tick U-turn waiting state before re-checking openings
      const wasWaitingUTurn = !!v.waitingForUTurnGap;
      v.waitingForUTurnGap = false;
      v.uturnQueueLane = undefined;
      if ((v.medianCrossTimer ?? 0) > 0) {
        v.medianCrossTimer = Math.max(0, (v.medianCrossTimer ?? 0) - dt);
      }

      // Check movable U-Turn openings AND two-point median-cut segments right along this boulevard!
      // Reckless / rule-breaker / impatient drivers ALSO attempt U-turns from the 2nd lane (`maxLanes - 2`),
      // and impatient followers cascade right behind them into a double-queue U-turn!
      const myDirLanes = v.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
      const isInnermostLane = v.lane === myDirLanes - 1;
      const quirks = this.getActiveQuirks();

      // Phase AF: Continue in-progress 3-phase U-turn maneuver (`in_cut` -> `merging_opposite`)
      if (v.uturnPhase === 'in_cut' && v.uturnCutId && v.uturnCutNewDir) {
        v.uturnPhaseTimer = (v.uturnPhaseTimer ?? 0) - dt;
        v.blinker = 'left';
        v.speed = Math.min(v.speed, 3.6);
        const oppLanes = v.uturnCutNewDir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
        const innerTarget = Math.max(0, oppLanes - 1);
        let chosenOppLane = Math.max(0, Math.min(oppLanes - 1, v.uturnTargetLane ?? innerTarget));
        const originLane = v.uturnOriginLane ?? myDirLanes - 1;
        const isOuterCut = originLane < myDirLanes - 1;
        const cutNewS = v.uturnCutS ?? Math.max(6, Math.min(curve.length - 6, curve.length - v.s));

        // Conflict check: is another vehicle simultaneously inside the SAME U-turn cut?
        const rivalInCut = this.vehicles.find(
          (o) =>
            o.id !== v.id &&
            o.edgeId === edge.id &&
            o.uturnPhase === 'in_cut' &&
            o.uturnCutId === v.uturnCutId
        );
        const myGap = this.checkUTurnGap(v, edge, v.uturnCutNewDir, chosenOppLane, cutNewS);

        // Mid-U-turn lane switch: if target lane blocked, check an adjacent opposite lane!
        if (myGap !== 'clear' && oppLanes >= 2 && (v.behavior !== 'cautious') && Math.random() < quirks.midUTurnLaneSwitchProb * dt * 4) {
          for (let alt = oppLanes - 1; alt >= 0; alt--) {
            if (alt === chosenOppLane) continue;
            if (this.checkUTurnGap(v, edge, v.uturnCutNewDir, alt, cutNewS) === 'clear') {
              chosenOppLane = alt;
              v.uturnTargetLane = alt;
              this.midUTurnSwitchCount++;
              v.isViolating = true;
              break;
            }
          }
        }

        const rivalIsOuter = rivalInCut && (rivalInCut.uturnOriginLane ?? myDirLanes - 1) < originLane;
        const outerRefusesYield =
          rivalInCut &&
          isOuterCut &&
          (v.behavior === 'impatient' || v.behavior === 'reckless' || v.behavior === 'rule_breaker') &&
          Math.random() < quirks.noYieldToInnerProb;

        if (rivalIsOuter && (rivalInCut.behavior === 'reckless' || rivalInCut.behavior === 'rule_breaker' || rivalInCut.behavior === 'impatient')) {
          // Inner lane forced to yield / hold inside cut because outer lane refuses to yield!
          v.uturnPhaseTimer = Math.max(v.uturnPhaseTimer, 0.35);
          v.speed = Math.min(v.speed, 1.0);
        } else if ((v.uturnPhaseTimer ?? 0) <= 0 && (this.checkUTurnGap(v, edge, v.uturnCutNewDir, chosenOppLane, cutNewS) === 'clear' || outerRefusesYield)) {
          if (outerRefusesYield && rivalInCut) {
            this.uturnNoYieldCount++;
            this.violationsCount++;
            v.isViolating = true;
          }
          if (isOuterCut) {
            this.secondLaneUTurnsCount++;
            this.violationsCount++;
            v.isViolating = true;
          }
          if (originLane <= myDirLanes - 3) {
            this.allLaneUTurnCount++;
          }
          v.dir = v.uturnCutNewDir;
          v.lane = chosenOppLane;
          v.s = cutNewS;
          v.speed = Math.min(v.speed, isOuterCut ? 4.8 : 6.4);
          v.lastUTurnId = v.uturnCutId;
          v.route = [];
          v.uturnPhase = 'none';
          v.uturnCutId = undefined;
          v.uturnCutNewDir = undefined;
          v.uturnOriginLane = undefined;
          v.uturnTargetLane = undefined;
          v.uturnCutS = undefined;
        }
      }

      const isSecondLane = myDirLanes >= 2 && v.lane === myDirLanes - 2;
      const isThirdPlusLane = myDirLanes >= 3 && v.lane <= myDirLanes - 3;
      const canOuterLaneUTurn =
        v.behavior !== 'cautious' &&
        (isSecondLane
          ? (v.behavior === 'reckless' ||
              v.behavior === 'rule_breaker' ||
              (v.behavior === 'impatient' && quirks.secondLaneUTurnChance > 0) ||
              (v.behavior === 'normal' &&
                this.vehicles.some(
                  (o) =>
                    o.id !== v.id &&
                    o.mode === 'edge' &&
                    o.edgeId === edge.id &&
                    o.dir === v.dir &&
                    o.lane === v.lane &&
                    o.s > v.s &&
                    o.s - v.s < 20 &&
                    (o.waitingForUTurnGap || o.uturnQueueLane === v.lane)
                )))
          : isThirdPlusLane &&
            quirks.allLaneUTurn &&
            (v.behavior === 'reckless' || v.behavior === 'rule_breaker' || v.behavior === 'impatient'));

      if (v.uturnPhase !== 'in_cut' && edge.lanesForward > 0 && edge.lanesBackward > 0 && (isInnermostLane || canOuterLaneUTurn)) {
        let didUTurn = false;
        if (edge.uturns && edge.uturns.length > 0) {
          for (const ut of edge.uturns) {
            if (ut.blocked) continue;
            if (ut.direction === 'fwd_to_bwd' && v.dir !== 'fwd') continue;
            if (ut.direction === 'bwd_to_fwd' && v.dir !== 'bwd') continue;
            if (v.lastUTurnId === ut.id) continue;
            const utS = (v.dir === 'fwd' ? ut.t : 1 - ut.t) * curve.length;
            const hitTol = Math.max(4.5, (ut.openingLength ?? 16) * 0.35);
            if (Math.abs(v.s - utS) < hitTol && v.s > 14 && v.s < curve.length - 14) {
              const chance = isThirdPlusLane
                ? quirks.thirdPlusLaneUTurnChance
                : isSecondLane
                ? Math.max(quirks.secondLaneUTurnChance, v.behavior === 'reckless' || v.behavior === 'rule_breaker' ? 0.24 : 0.14)
                : v.behavior === 'impatient' || v.behavior === 'reckless'
                ? 0.28
                : 0.14;
              if (chance > 0 && (wasWaitingUTurn || Math.random() < chance * dt * 10)) {
                const newDir: 'fwd' | 'bwd' = v.dir === 'fwd' ? 'bwd' : 'fwd';
                const oppLanes = newDir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
                const oppLane = Math.max(0, oppLanes - 1);
                const newS = Math.max(6, Math.min(curve.length - 6, curve.length - utS));
                const gapState = this.checkUTurnGap(v, edge, newDir, oppLane, newS);
                if (gapState === 'clear' || (canOuterLaneUTurn && quirks.noYieldToInnerProb > 0.35)) {
                  // Enter 3-phase `in_cut` maneuver instead of teleporting instantaneously!
                  v.uturnPhase = 'in_cut';
                  v.uturnPhaseTimer = isInnermostLane ? 0.85 : isSecondLane ? 1.15 : 1.4;
                  v.uturnOriginLane = v.lane;
                  v.uturnTargetLane = oppLane;
                  v.uturnCutNewDir = newDir;
                  v.uturnCutId = ut.id;
                  v.uturnCutS = newS;
                  v.blinker = 'left';
                  v.speed = Math.min(v.speed, 3.6);
                  didUTurn = true;
                  break;
                } else {
                  v.waitingForUTurnGap = true;
                  v.uturnQueueLane = v.lane;
                  v.blinker = 'left';
                  v.speed = Math.min(v.speed, 2.2);
                  if (gapState === 'blocked_reckless_oncoming' && !wasWaitingUTurn) {
                    this.uturnYieldBlocksCount++;
                  }
                }
              }
            }
          }
        }
        if (!didUTurn && edge.medianSegments && edge.medianSegments.length > 0) {
          for (const seg of edge.medianSegments) {
            if (!seg.allowUTurn) continue;
            if (seg.style !== 'none' && seg.style !== 'double_yellow') continue;
            if (seg.uturnDirection === 'fwd_to_bwd' && v.dir !== 'fwd') continue;
            if (seg.uturnDirection === 'bwd_to_fwd' && v.dir !== 'bwd') continue;
            if (v.lastUTurnId === seg.id) continue;
            const rawA = Math.max(0, Math.min(curve.length, Math.min(seg.startM, seg.endM)));
            const rawB = Math.max(0, Math.min(curve.length, Math.max(seg.startM, seg.endM)));
            const segS0 = v.dir === 'fwd' ? rawA : curve.length - rawB;
            const segS1 = v.dir === 'fwd' ? rawB : curve.length - rawA;
            if (v.s >= segS0 + 1.5 && v.s <= segS1 - 1.5 && v.s > 8 && v.s < curve.length - 8) {
              v.blinker = 'left';
              const chance = isSecondLane
                ? 0.28
                : v.behavior === 'impatient' || v.behavior === 'reckless'
                ? 0.36
                : 0.22;
              if (wasWaitingUTurn || Math.random() < chance * dt * 6) {
                const newDir: 'fwd' | 'bwd' = v.dir === 'fwd' ? 'bwd' : 'fwd';
                const oppLanes = newDir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
                const oppLane = Math.max(0, oppLanes - 1);
                const newS = Math.max(6, Math.min(curve.length - 6, curve.length - v.s));
                const gapState = this.checkUTurnGap(v, edge, newDir, oppLane, newS);
                if (gapState === 'clear') {
                  if (isSecondLane) {
                    this.secondLaneUTurnsCount++;
                    this.violationsCount++;
                    v.isViolating = true;
                  }
                  v.dir = newDir;
                  v.lane = oppLane;
                  v.s = newS;
                  v.speed = Math.min(v.speed, isSecondLane ? 4.8 : 6.2);
                  v.lastUTurnId = seg.id;
                  v.route = [];
                  v.blinker = 'left';
                  break;
                } else {
                  v.waitingForUTurnGap = true;
                  v.uturnQueueLane = v.lane;
                  v.blinker = 'left';
                  v.speed = Math.min(v.speed, 2.0);
                  if (gapState === 'blocked_reckless_oncoming' && !wasWaitingUTurn) {
                    this.uturnYieldBlocksCount++;
                  }
                }
              }
            }
          }
        }
      }

      // Check Dual-Carriageway Median U-Turn cuts (crossing between two separate parallel one-way edges!)
      if (this.net.dualMedians) {
        for (const strip of Object.values(this.net.dualMedians)) {
          if (!strip.cuts || strip.cuts.length === 0) continue;
          const isSideA = strip.sideAEdgeIds.includes(edge.id);
          const isSideB = strip.sideBEdgeIds.includes(edge.id);
          if (!isSideA && !isSideB) continue;
          const geo = computeDualMedianGeometry(this.net, strip);
          if (geo.pairLinks.length < 2) continue;
          for (const cut of strip.cuts) {
            if (!cut.allowUTurn) continue;
            if (cut.style !== 'none' && cut.style !== 'double_yellow') continue;
            if (v.lastUTurnId === cut.id) continue;
            if (cut.uturnDirection === 'fwd_to_bwd' && !isSideA) continue;
            if (cut.uturnDirection === 'bwd_to_fwd' && !isSideB) continue;
            const cA = Math.min(cut.startM, cut.endM);
            const cB = Math.max(cut.startM, cut.endM);
            const match = geo.pairLinks.find(
              (lk) =>
                lk.s >= cA &&
                lk.s <= cB &&
                (isSideA ? lk.edgeAId === edge.id && Math.abs(lk.localSA - v.s) < 5.5 : lk.edgeBId === edge.id && Math.abs(lk.localSB - v.s) < 5.5)
            );
            if (!match) continue;
            const chance = v.behavior === 'impatient' || v.behavior === 'reckless' ? 0.32 : 0.18;
            if (Math.random() < chance * dt * 6) {
              const targetEdgeId = isSideA ? match.edgeBId : match.edgeAId;
              const targetEdge = this.net.edges[targetEdgeId];
              const targetDir: 'fwd' | 'bwd' = isSideA ? match.dirB : match.dirA;
              const targetS = isSideA ? match.localSB : match.localSA;
              if (targetEdge && targetEdge.lanesForward + targetEdge.lanesBackward > 0) {
                const targetLane = Math.max(0, (targetDir === 'fwd' ? targetEdge.lanesForward : targetEdge.lanesBackward) - 1);
                if (this.isTargetClearForUTurn(v, targetEdge, targetDir, targetLane, targetS)) {
                  v.edgeId = targetEdgeId;
                  v.dir = targetDir;
                  v.lane = targetLane;
                  v.s = Math.max(4, targetS);
                  v.speed = Math.min(v.speed, 6.2);
                  v.lastUTurnId = cut.id;
                  v.route = [];
                  v.blinker = 'left';
                  break;
                }
              }
            }
          }
        }
      }

      const endNodeId = v.dir === 'fwd' ? edge.toNodeId : edge.fromNodeId;
      const endNode = this.net.nodes[endNodeId];
      if (!endNode) {
        this.recordCompletion(v);
        continue;
      }

      const incident = getIncidentEdges(this.net, endNodeId, edge.elevation);
      const pullback = getNodePullback(endNode, incident, edge);
      const stopLineS = Math.max(2, curve.length - pullback);
      const distToStop = stopLineS - v.s - v.length * 0.5;

      const allConns = this.getAllowedConnections(endNodeId, edge.id, v.dir);
      // Phase AQ: Terminal turnaround — when a transit vehicle finishes outbound, chain inbound branch once
      if (v.route.length === 0 && v.assignedRouteId && !this.transitTurnedAround.has(v.id)) {
        const tr = this.net.transitRoutes?.[v.assignedRouteId];
        if (tr) {
          const retChain = resolveRouteEdgeChain(this.net, tr, 'inbound');
          if (retChain.length > 0 && !(retChain.length === 1 && retChain[0].edgeId === edge.id)) {
            v.route = retChain;
            this.transitTurnedAround.add(v.id);
          }
        }
      }
      const nextStep = v.route[0];
      let targetConn: LaneConnection | undefined;

      if (nextStep) {
        targetConn = allConns.find(
          (c) => c.fromLane === v.lane && c.toEdgeId === nextStep.edgeId && c.toDir === nextStep.dir
        );
        if (!targetConn) {
          targetConn = allConns.find((c) => c.toEdgeId === nextStep.edgeId && c.toDir === nextStep.dir);
        }
      }
      if (!targetConn) {
        targetConn = allConns.find((c) => c.fromLane === v.lane) ?? allConns[0];
      }

      const leader = this.findLeaderOnEdge(v, curve.length);
      const maxLanes = v.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward;

      // Lane changing: turn preparation OR impatient/reckless overtaking!
      v.laneChangeTimer -= dt;
      if (v.laneChangeTimer <= 0 && maxLanes > 1 && distToStop > 18) {
        if (targetConn && targetConn.fromLane !== v.lane && distToStop < 165) {
          const stepDir = targetConn.fromLane > v.lane ? 1 : -1;
          if (this.canChangeLane(v, v.lane + stepDir)) {
            v.lane += stepDir;
            v.laneChangeTimer = v.behavior === 'reckless' ? 0.5 : 1.3;
          }
        } else if (leader.gap < Math.max(24, quirks.shortHorizonLookAheadM) && leader.speed < v.maxSpeed * 0.92 && Math.random() < Math.min(0.96, Math.max(0.28, v.laneAggression * 1.15))) {
          // Overtaking slower vehicle: short-horizon opportunistic lane jump ("2 cars ahead")!
          let changed = false;
          const tryOrder = v.lane === maxLanes - 1 ? [v.lane - 1] : [v.lane + 1, v.lane - 1];
          const lookAhead = v.behavior === 'cautious' ? 55 : quirks.shortHorizonLookAheadM;
          const minGain = v.behavior === 'cautious' ? 18 : v.behavior === 'normal' ? quirks.minOvertakeGainM * 1.4 : quirks.minOvertakeGainM;
          const curClear = Math.min(lookAhead, leader.gap);
          for (const tl of tryOrder) {
            if (!this.canChangeLane(v, tl)) continue;
            const adjClear = this.measureLaneClearanceAhead(v, tl, lookAhead);
            const gainM = adjClear - curClear;
            if (gainM >= minGain) {
              v.blinker = tl > v.lane ? 'left' : 'right';
              v.lane = tl;
              v.laneChangeTimer = (v.behavior === 'reckless' ? 0.55 : 1.35) * quirks.overtakeCooldownMult;
              this.overtakesCount++;
              if (gainM < 12 && v.behavior !== 'cautious') this.shortHorizonOvertakesCount++;
              changed = true;
              break;
            }
          }
          // Non-physical center median (`double_yellow` / `painted` / `none`) does NOT stop reckless/impatient overtaking!
          if (
            !changed &&
            v.lane === maxLanes - 1 &&
            edge.lanesForward > 0 &&
            edge.lanesBackward > 0 &&
            (v.medianCrossTimer ?? 0) <= 0 &&
            (v.behavior === 'reckless' || v.behavior === 'rule_breaker' || v.behavior === 'impatient')
          ) {
            const sEdgeCheck = v.dir === 'fwd' ? v.s : Math.max(0, curve.length - v.s);
            if (!this.isPhysicalMedianAt(edge, sEdgeCheck)) {
              const oppDir: 'fwd' | 'bwd' = v.dir === 'fwd' ? 'bwd' : 'fwd';
              const oppLane = Math.max(0, (oppDir === 'fwd' ? edge.lanesForward : edge.lanesBackward) - 1);
              if (this.checkUTurnGap(v, edge, oppDir, oppLane, Math.max(4, curve.length - v.s)) === 'clear') {
                v.medianCrossTimer = 2.4;
                v.laneChangeTimer = 2.8;
                v.isViolating = true;
                v.blinker = 'left';
                this.medianCrossCount++;
              }
            }
          }
        }
      }

      const s0 = v.type === 'motorcycle' ? 1.4 : v.behavior === 'reckless' ? 1.7 : 2.3;
      const desiredGap =
        s0 +
        Math.max(
          0,
          v.speed * v.timeHeadway +
            (v.speed * (v.speed - leader.speed)) / (2 * Math.sqrt(v.maxAccel * v.comfortDecel))
        );
      // Double-parked vehicle holds stationary in the lane with hazard flashers until timer expires!
      if (v.isDoubleParked) {
        v.doubleParkTimer = Math.max(0, (v.doubleParkTimer ?? 0) - dt);
        v.speed = 0;
        v.accel = 0;
        v.isBraking = true;
        v.waitTime += dt;
        if (v.doubleParkTimer <= 0) {
          v.isDoubleParked = false;
          v.isViolating = false;
        }
        const ptHold = sampleLanePoint(edge, this.net.nodes, v.dir, v.lane, v.s);
        if (ptHold) {
          v.wx = ptHold.x;
          v.wy = ptHold.y;
          v.heading = ptHold.heading;
        }
        survivors.push(v);
        continue;
      }

      // Exact station-based lateral-clearance factor from two-point `widthOverrides`, `workZones` & `curbParking`!
      const sEdgeNow = v.dir === 'fwd' ? v.s : Math.max(0, curve.length - v.s);
      let widthSpeedMult = 1.0;
      let targetLatShift = v.type === 'motorcycle' ? v.lateralOffset : 0;
      if (edge.widthOverrides && edge.widthOverrides.length > 0) {
        const sEdge = sEdgeNow;
        for (const ov of edge.widthOverrides) {
          const s0 = Math.min(ov.startM, ov.endM);
          const s1 = Math.max(ov.startM, ov.endM);
          if (sEdge < s0 || sEdge > s1) continue;
          const span = Math.max(0.5, s1 - s0);
          const tIn = Math.max(0, Math.min(span * 0.48, ov.taperInM || 0));
          const tOut = Math.max(0, Math.min(span * 0.48, ov.taperOutM || 0));
          const ramp =
            tIn > 0.05 && sEdge < s0 + tIn
              ? (sEdge - s0) / tIn
              : tOut > 0.05 && sEdge > s1 - tOut
              ? (s1 - sEdge) / tOut
              : 1;
          // Right-hand traffic: fwd lane sits on rightNormal side (+1), bwd sits on left side (-1)
          const sideDelta = (v.dir === 'fwd' ? ov.rightDeltaM : ov.leftDeltaM) || 0;
          const effDelta = sideDelta * ramp;
          if (effDelta < -0.1) {
            widthSpeedMult = Math.min(widthSpeedMult, Math.max(0.55, 1 + effDelta / Math.max(2.5, edge.laneWidth * 1.4)));
          } else if (effDelta > 0.1) {
            widthSpeedMult = Math.max(widthSpeedMult, Math.min(1.15, 1 + effDelta * 0.04));
          }
        }
      }

      // Partial-width excavations / roadworks (`workZones`) — slows, shifts laterally, or forces lane merge!
      if (edge.workZones && edge.workZones.length > 0) {
        const dirW = Math.max(2.0, maxLanes * edge.laneWidth);
        for (const wz of edge.workZones) {
          if (!wz.enabled || wz.blockedWidthM <= 0.05) continue;
          const s0 = Math.min(wz.startM, wz.endM);
          const s1 = Math.max(wz.startM, wz.endM);
          const lookAhead = Math.max(12, wz.taperInM || 10);
          const inActive = sEdgeNow >= s0 - wz.taperInM && sEdgeNow <= s1 + wz.taperOutM;
          const approaching =
            v.dir === 'fwd'
              ? sEdgeNow >= s0 - lookAhead - 18 && sEdgeNow < s0
              : sEdgeNow <= s1 + lookAhead + 18 && sEdgeNow > s1;

          const affectsMyDir =
            wz.anchor === 'center' ||
            (wz.anchor === 'right_curb' && v.dir === 'fwd') ||
            (wz.anchor === 'left_curb' && v.dir === 'bwd');
          if (!affectsMyDir) continue;

          // Effective lane-merge pressure when excavation blocks >= 65% of one lane width
          const blocksWholeLane = wz.blockedWidthM >= 0.65 * edge.laneWidth && wz.offsetFromAnchorM < edge.laneWidth * 0.8;
          const laneAtRisk = wz.anchor === 'center' ? v.lane === maxLanes - 1 : v.lane === 0;
          if ((inActive || approaching) && blocksWholeLane && laneAtRisk && maxLanes > 1 && v.laneChangeTimer <= 0) {
            const safeLane = wz.anchor === 'center' ? v.lane - 1 : v.lane + 1;
            if (safeLane >= 0 && safeLane < maxLanes && this.canChangeLane(v, safeLane)) {
              v.lane = safeLane;
              v.laneChangeTimer = 1.6;
            }
          }

          if (inActive) {
            const effBlocked = wz.anchor === 'center' ? wz.blockedWidthM * 0.5 : wz.blockedWidthM;
            const remainRatio = Math.max(0.28, (dirW - effBlocked) / dirW);
            const wzMult = blocksWholeLane && laneAtRisk ? Math.min(0.42, remainRatio) : Math.max(0.48, remainRatio);
            widthSpeedMult = Math.min(widthSpeedMult, wzMult);
            if (v.type !== 'motorcycle') {
              // +lateralOffset is right/curb side of travel; shift away from the cones/barriers!
              const shiftSign = wz.anchor === 'center' ? 1 : -1;
              targetLatShift = shiftSign * Math.min(1.15, effBlocked * 0.55);
            }
            if (v.speed < 8.5) this.workZoneSlowdownsCount++;
          }
        }
      }

      // Phase 3: Recessed Bays & Road Segment Modifiers (`bus_bay`, `parking_bay`, `widening`, `sidewalk_convert`, `narrowing`)
      if (edge.modifiers && edge.modifiers.length > 0) {
        const smooth = (u: number) => {
          const c = Math.max(0, Math.min(1, u));
          return c * c * (3 - 2 * c);
        };
        for (const m of edge.modifiers) {
          const s0 = Math.min(m.startM, m.endM);
          const s1 = Math.max(m.startM, m.endM);
          if (sEdgeNow < s0 || sEdgeNow > s1) continue;
          const affectsMyDir =
            m.side === 'both' || (m.side === 1 && v.dir === 'fwd') || (m.side === -1 && v.dir === 'bwd');
          if (!affectsMyDir) continue;

          const span = Math.max(0.5, s1 - s0);
          const tIn = Math.max(0, Math.min(span * 0.45, m.taperInM || 6));
          const tOut = Math.max(0, Math.min(span * 0.45, m.taperOutM || 6));
          const factor =
            sEdgeNow < s0 + tIn && tIn > 0.1
              ? smooth((sEdgeNow - s0) / tIn)
              : sEdgeNow > s1 - tOut && tOut > 0.1
              ? smooth((s1 - sEdgeNow) / tOut)
              : 1;
          const wAbs = Math.max(0.2, Math.abs(m.extraWidth));

          if (m.blocked) {
            if (v.lane === 0) {
              widthSpeedMult = Math.min(widthSpeedMult, 0.72);
              if (v.type !== 'motorcycle') targetLatShift = Math.min(targetLatShift, -0.45 * factor);
            }
            continue;
          }

          if (m.kind === 'narrowing') {
            const effW = Math.max(2.0, maxLanes * edge.laneWidth - wAbs * factor);
            widthSpeedMult = Math.min(widthSpeedMult, Math.max(0.45, effW / Math.max(2.0, maxLanes * edge.laneWidth)));
            if (v.lane === 0 && v.type !== 'motorcycle') {
              targetLatShift = Math.min(targetLatShift, -Math.min(1.2, wAbs * 0.6) * factor);
            }
          } else if (m.kind === 'widening' || m.kind === 'sidewalk_convert') {
            // Extra lateral clearance relieves congestion slightly along the widened span
            widthSpeedMult = Math.max(widthSpeedMult, 1.0 + Math.min(0.12, (wAbs / 14) * factor));
          } else if (m.kind === 'parking_bay') {
            // Recessed bay sits OUTSIDE travel lane 0: full lane stays open, only minor curb-opening caution
            if (v.lane === 0) widthSpeedMult = Math.min(widthSpeedMult, 1 - 0.06 * factor);
          } else if (m.kind === 'bus_bay') {
            if (this.net.layers?.[SPECIALIZED_LAYER_IDS.busStops]?.activeInSim === false) continue;
            if (v.type === 'bus' && v.lane === 0) {
              // Bus smoothly pulls right INTO the recessed bay so through-traffic stays unobstructed!
              targetLatShift = Math.max(targetLatShift, Math.min(2.6, wAbs * 0.78) * factor);
              const midS = (s0 + s1) * 0.5;
              const atStop = Math.abs(sEdgeNow - midS) < Math.max(4, span * 0.16);
              if (atStop && v.didBusBayEdgeId !== `${edge.id}:${m.id}`) {
                v.busBayTimer = randRange(4.0, 8.5);
                v.didBusBayEdgeId = `${edge.id}:${m.id}`;
              }
            }
          }
        }
      }

      // Active dwell inside a recessed bus bay: hold bus stationary off the main lane
      if ((v.busBayTimer ?? 0) > 0) {
        v.busBayTimer = Math.max(0, (v.busBayTimer ?? 0) - dt);
        v.speed = 0;
        v.accel = 0;
        v.isBraking = true;
        v.waitTime += dt;
        const ptBus = sampleLanePoint(edge, this.net.nodes, v.dir, v.lane, v.s);
        if (ptBus) {
          const rx = -Math.sin(ptBus.heading);
          const ry = Math.cos(ptBus.heading);
          v.lateralOffset += (targetLatShift - v.lateralOffset) * Math.min(1, dt * 4.5);
          v.wx = ptBus.x + rx * v.lateralOffset;
          v.wy = ptBus.y + ry * v.lateralOffset;
          v.heading = ptBus.heading;
        }
        survivors.push(v);
        continue;
      }

      // Curbside parked cars (`curbParking`) + reckless double-parking with hazard flashers!
      if (edge.curbParking && edge.curbParking.length > 0) {
        for (const cp of edge.curbParking) {
          if (!cp.enabled || cp.occupancy <= 0.05) continue;
          const s0 = Math.min(cp.startM, cp.endM);
          const s1 = Math.max(cp.startM, cp.endM);
          if (sEdgeNow < s0 - 16 || sEdgeNow > s1 + 16) continue;
          const affectsMyDir =
            cp.side === 'both' ||
            (cp.side === 'right' && v.dir === 'fwd') ||
            (cp.side === 'left' && v.dir === 'bwd');
          if (!affectsMyDir) continue;
          const inside = sEdgeNow >= s0 && sEdgeNow <= s1;

          // Heavy curb parking forces traffic out of the outermost curb lane (`lane === 0`)
          if (cp.occupancy > 0.35 && v.lane === 0) {
            if (maxLanes > 1 && v.laneChangeTimer <= 0) {
              if (this.canChangeLane(v, 1)) {
                v.lane = 1;
                v.laneChangeTimer = 1.4;
              } else if (inside) {
                widthSpeedMult = Math.min(widthSpeedMult, 0.58);
              }
            } else if (inside) {
              widthSpeedMult = Math.min(widthSpeedMult, Math.max(0.5, 1 - cp.occupancy * 0.38));
              if (v.type !== 'motorcycle') targetLatShift = Math.min(targetLatShift, -0.55);
            }
          }

          // Reckless / rule-breaker drivers double-park beside parked cars; at severe risk (>=0.65),
          // impatient/normal taxis & cars also make brief curb drop-off/delivery stops!
          const allowTempStop =
            v.behavior === 'reckless' ||
            v.behavior === 'rule_breaker' ||
            (cp.doubleParkRisk >= 0.65 && (v.type === 'taxi' || v.behavior === 'impatient'));
          if (
            inside &&
            cp.doubleParkRisk > 0 &&
            cp.occupancy > 0.35 &&
            maxLanes >= 2 &&
            v.lane === 1 &&
            v.didDoubleParkEdgeId !== edge.id &&
            v.type !== 'bus' &&
            v.type !== 'truck' &&
            allowTempStop &&
            sEdgeNow > s0 + 8 &&
            sEdgeNow < s1 - 8 &&
            Math.random() < cp.doubleParkRisk * dt * (v.behavior === 'reckless' || v.behavior === 'rule_breaker' ? 0.14 : 0.08)
          ) {
            v.isDoubleParked = true;
            v.doubleParkTimer = randRange(14, 34);
            v.didDoubleParkEdgeId = edge.id;
            v.isViolating = true;
            v.speed = 0;
            v.accel = 0;
            v.isBraking = true;
            this.violationsCount++;
            break;
          }
        }
      }
      // Phase BB: Urban Friction (street vendors, repair-shop sidewalk block, clinic double-park, alley gates)
      if (this.net.urbanFrictionCases) {
        const ufHour = Math.floor((9 + this.simTime / 180) % 24);
        const uf = computeEdgeFrictionImpact(this.net, edge.id, ufHour);
        if (uf.activeCases.length > 0) {
          widthSpeedMult = Math.min(widthSpeedMult, uf.speedFactor);
          if (uf.effectiveLaneLossM > 0 && v.lane === 0 && maxLanes >= 2 && v.laneChangeTimer <= 0) {
            targetLatShift = Math.min(targetLatShift, -Math.min(1.1, uf.effectiveLaneLossM * 0.28));
          }
          if (uf.ambulanceBlocked && (v.type === 'ambulance' || v.type === 'fire')) {
            widthSpeedMult = Math.min(widthSpeedMult, 0.28);
            this.emergencyDelaySec += dt;
          } else if (uf.ambulanceBlocked && (v.type === 'van' || v.type === 'bus' || v.type === 'truck')) {
            widthSpeedMult = Math.min(widthSpeedMult, 0.35);
          }
        }
      }
      // Phase 4: M/M/c/K TripGenerator spillback onto main curb lane 0 (plus optional opposite-boulevard link!)
      if (this.generatorStates.size > 0 && v.lane === 0) {
        for (const [bId, st] of this.generatorStates) {
          if (!st.spillbackActive || st.spillbackCars <= 0) continue;
          const b = this.net.buildings[bId];
          if (!b) continue;
          const hitsPrimary = b.attachedEdgeId === edge.id;
          const hitsOpposite = Boolean(b.oppositeEdgeId && b.oppositeEdgeId === edge.id);
          if (!hitsPrimary && !hitsOpposite) continue;
          const sGen = (b.attachedT ?? 0.5) * curve.length;
          const tailLen = Math.min(curve.length * 0.65, 12 + st.spillbackCars * 6.5);
          const inTail =
            v.dir === 'fwd'
              ? v.s >= sGen - tailLen && v.s <= sGen + 6
              : curve.length - v.s >= sGen - tailLen && curve.length - v.s <= sGen + 6;
          if (!inTail) continue;
          if (maxLanes > 1 && v.laneChangeTimer <= 0 && this.canChangeLane(v, 1)) {
            v.lane = 1;
            v.laneChangeTimer = 1.5;
          } else {
            const multSpill = hitsOpposite ? 0.52 : Math.max(0.24, 0.48 - st.spillbackCars * 0.03);
            widthSpeedMult = Math.min(widthSpeedMult, multSpill);
            if (v.type !== 'motorcycle') targetLatShift = Math.min(targetLatShift, -0.45);
          }
          break;
        }
      }
      // Phase C: Speed Bumps, Speed Cameras (Kangaroo Braking) & Traffic Signs!
      v.kangarooBraking = false;
      const bumpsActive = this.net.layers?.[SPECIALIZED_LAYER_IDS.speedBumps]?.activeInSim !== false;
      if (bumpsActive && edge.speedBumps && edge.speedBumps.length > 0) {
        for (const sb of edge.speedBumps) {
          if (!sb.enabled) continue;
          const distAhead = v.dir === 'fwd' ? sb.stationM - sEdgeNow : sEdgeNow - sb.stationM;
          const sfBumpBonus = getEdgeSafetyModifiers(edge, sb.stationM, this.net.timeOfDay === 'night').bumpDetectBonusM;
          const detectDist =
            (v.behavior === 'cautious' ? 32 : v.behavior === 'normal' ? 21 : v.behavior === 'impatient' ? 12 : 8) + sfBumpBonus;
          if (distAhead >= -3.5 && distAhead <= detectDist) {
            const behavMult =
              v.behavior === 'cautious' ? 0.88 : v.behavior === 'normal' ? 1.0 : v.behavior === 'impatient' ? 1.22 : 1.38;
            const heavyMult = v.type === 'bus' || v.type === 'truck' ? 0.82 : 1.0;
            const bumpTargetMs = Math.max(2.5, (sb.targetSpeedKmh / 3.6) * behavMult * heavyMult);
            const curLimitMs = Math.max(2, edge.speedLimit / 3.6);
            widthSpeedMult = Math.min(widthSpeedMult, Math.max(0.18, bumpTargetMs / curLimitMs));
            if (distAhead <= 3.5 && distAhead >= -3.5 && v.lastBumpId !== sb.id) {
              v.lastBumpId = sb.id;
              this.speedBumpSlowdownsCount++;
            }
          }
        }
      }

      const camsActive = this.net.layers?.[SPECIALIZED_LAYER_IDS.cameras]?.activeInSim !== false;
      if (camsActive && edge.speedCameras && edge.speedCameras.length > 0) {
        for (const cam of edge.speedCameras) {
          if (!cam.enabled) continue;
          if (cam.dir !== 'both' && cam.dir !== v.dir) continue;
          const distAhead = v.dir === 'fwd' ? cam.stationM - sEdgeNow : sEdgeNow - cam.stationM;
          const limitMs = Math.max(3, cam.limitKmh / 3.6);
          const detectDist = cam.kind === 'average' ? 160 : v.behavior === 'cautious' ? 95 : 68;

          // Kangaroo Braking: fast drivers slam brakes before the camera, then speed back up afterwards!
          if (distAhead > 0 && distAhead < detectDist && v.speed > limitMs * 1.04) {
            const brakesForCam =
              v.behavior === 'rule_breaker' ? distAhead < 28 && v.speed > limitMs * 1.25 : true;
            if (brakesForCam) {
              v.kangarooBraking = true;
              const curLimitMs = Math.max(2, edge.speedLimit / 3.6);
              widthSpeedMult = Math.min(widthSpeedMult, Math.max(0.35, (limitMs * 0.96) / curLimitMs));
              if (v.lastCameraId !== `kb:${cam.id}`) {
                v.lastCameraId = `kb:${cam.id}`;
                this.kangarooBrakesCount++;
              }
            }
          }

          // Camera flash / violation logging right at enforcement line
          if (Math.abs(distAhead) <= Math.max(4.5, v.speed * dt + 2)) {
            if (v.speed * 3.6 > cam.limitKmh + 4 && v.lastCameraId !== cam.id) {
              v.lastCameraId = cam.id;
              cam.violationsLogged = (cam.violationsLogged ?? 0) + 1;
              this.speedCameraViolationsCount++;
              this.violationsCount++;
              v.isViolating = true;
            }
          }
        }
      }

      const signsActive = this.net.layers?.[SPECIALIZED_LAYER_IDS.signs]?.activeInSim !== false;
      if (signsActive && edge.trafficSigns && edge.trafficSigns.length > 0) {
        for (const sg of edge.trafficSigns) {
          if (!sg.enabled) continue;
          const distAhead = v.dir === 'fwd' ? sg.stationM - sEdgeNow : sEdgeNow - sg.stationM;
          if (sg.kind === 'school_zone' && Math.abs(distAhead) < 28) {
            widthSpeedMult = Math.min(widthSpeedMult, v.behavior === 'reckless' ? 0.92 : 0.72);
          } else if (sg.kind === 'stop' && distAhead > 0 && distAhead < 14 && v.behavior !== 'rule_breaker') {
            widthSpeedMult = Math.min(widthSpeedMult, 0.32);
          }
        }
      }

      // Phase E: Weather (rain traction / curb-lane flooding) & longitudinal bridge/underpass grade
      let weatherAccelMult = 1.0;
      const weather = this.net.weather ?? 'clear';
      const isNight = this.net.timeOfDay === 'night';
      const safetyMod = getEdgeSafetyModifiers(edge, sEdgeNow, isNight);
      widthSpeedMult = Math.min(widthSpeedMult, safetyMod.speedMult);
      if (isNight && safetyMod.nightVisBonus > 0) widthSpeedMult = Math.min(1.0, widthSpeedMult + safetyMod.nightVisBonus);
      // Phase O: Unlit / failed street lighting increases night-time braking caution & speed loss!
      if (isNight && edge.lightingStatus) {
        if (edge.lightingStatus === 'missing' || edge.lightingStatus === 'out') widthSpeedMult *= 0.80;
        else if (edge.lightingStatus === 'dim') widthSpeedMult *= 0.90;
      }
      // Phase P: Asphalt distress (potholes, sunken utility trenches, rutting, cracks) slows & dodges vehicles!
      if (edge.asphaltDistresses && edge.asphaltDistresses.length > 0) {
        const pav = getEdgePavementSpeedEffect(edge, sEdgeNow, v.lane, weather !== 'clear');
        if (pav.hitPothole) {
          widthSpeedMult = Math.min(widthSpeedMult, pav.speedMult);
          v.isBraking = true;
          if (pav.dodgeLatM !== 0 && v.type !== 'bus' && v.type !== 'truck') {
            targetLatShift = pav.dodgeLatM;
          }
        }
      }
      // Phase Q: Clogged drainage grates (rain curb ponding) & tree/billboard sign obstructions!
      if (edge.infraDefects && edge.infraDefects.length > 0) {
        const inf = getEdgeInfraDefectEffect(edge, sEdgeNow, v.lane, weather !== 'clear');
        if (inf.obstructed) {
          widthSpeedMult = Math.min(widthSpeedMult, inf.speedMult);
          v.isBraking = true;
          if (inf.dodgeLatM !== 0 && v.type !== 'bus' && v.type !== 'truck') {
            targetLatShift = inf.dodgeLatM;
          }
        }
      }
      if (weather === 'rain') {
        widthSpeedMult *= isNight ? 0.78 : 0.86;
        weatherAccelMult = isNight ? 0.76 : 0.82;
      } else if (weather === 'flood_curb') {
        if (isNight) widthSpeedMult *= 0.9;
        weatherAccelMult = 0.72;
        if (v.lane === 0) {
          // Outer right curb lane pools rainwater near clogged Shiraz stormwater grates
          widthSpeedMult *= v.type === 'bus' || v.type === 'truck' ? 0.56 : 0.48;
          if (v.type !== 'motorcycle') targetLatShift = Math.min(targetLatShift, -0.55);
        } else {
          widthSpeedMult *= 0.84;
        }
      }

      const nFromElev = this.net.nodes[edge.fromNodeId]?.elevation ?? edge.elevation;
      const nToElev = this.net.nodes[edge.toNodeId]?.elevation ?? edge.elevation;
      if (nFromElev !== nToElev || (edge.gradeOverridePct !== undefined && edge.gradeOverridePct !== 0)) {
        const gInfo = computeEdgeGradeInfo(edge, this.net.nodes);
        const dirGrade = v.dir === 'fwd' ? gInfo.gradePct : -gInfo.gradePct;
        if (dirGrade > 1.5) {
          const penaltyPerPct = v.type === 'bus' || v.type === 'truck' ? 0.055 : 0.025;
          widthSpeedMult *= Math.max(0.55, 1 - dirGrade * penaltyPerPct);
        } else if (dirGrade < -1.5) {
          widthSpeedMult *= Math.min(1.08, 1 + Math.abs(dirGrade) * 0.015);
        }
      }

      // Phase AP: Low vertical clearance caution on underpasses/tunnels for tall trucks & buses
      if (edge.clearanceM !== undefined) {
        if ((v.type === 'truck' && edge.clearanceM < 4.5) || (v.type === 'bus' && edge.clearanceM < 3.9)) {
          widthSpeedMult *= 0.38;
          v.isBraking = true;
        }
      }

      // Phase AD: Detained freight vehicle pulled over by field inspector halts cleanly until released!
      if (v.detainedByInspector) {
        widthSpeedMult = 0;
        v.speed = Math.max(0, v.speed - 7.5 * dt);
        v.isBraking = true;
        v.blinker = 'right';
        if (v.lane === 0) targetLatShift = Math.max(targetLatShift, 0.9);
      } else if (
        v.type === 'truck' &&
        this.net.freightZones &&
        (v.weightTons ?? 12) > 0
      ) {
        // Cautious creep inside active daytime FreightZone restrictions (simulated daytime clock starts 09:00)
        const simHour = Math.floor((9 + this.simTime / 180) % 24);
        const wTons = v.weightTons ?? 12;
        for (const fz of Object.values(this.net.freightZones)) {
          if (
            isTruckRestrictedAtHour(fz, wTons, simHour) &&
            pointInPolygon({ x: v.wx, y: v.wy }, fz.polygon)
          ) {
            widthSpeedMult *= 0.82;
            break;
          }
        }
      }

      // Phase J: Fixed-line transit boarding dwell at matching TransitStops (blocks trailing cars until they brake or overtake!)
      if (v.assignedRouteId && this.net.transitRoutes?.[v.assignedRouteId]) {
        if ((v.stopDwellTimer ?? 0) > 0) {
          v.stopDwellTimer = Math.max(0, (v.stopDwellTimer ?? 0) - dt);
          widthSpeedMult = 0;
          v.speed = Math.max(0, v.speed - 6.0 * dt);
          v.isBraking = true;
          if (v.lane === 0) targetLatShift = Math.max(targetLatShift, 0.75);
        } else if (this.net.transitStops) {
          const tr = this.net.transitRoutes[v.assignedRouteId];
          for (const st of Object.values(this.net.transitStops)) {
            if (!st.enabled || st.kind === 'dock_station' || v.lastTransitStopId === st.id) continue;
            // AC-4: Stop strictly at stops assigned to THIS route (legacy stops with no routeIds match by mode)
            const matchesRoute =
              st.routeIds && st.routeIds.length > 0
                ? st.routeIds.includes(tr.id)
                : st.mode === tr.mode;
            if (!matchesRoute) continue;
            const pNow = quadPoint(curve.p0, curve.p1, curve.p2, Math.max(0, Math.min(1, v.s / Math.max(1, curve.length))));
            if (Math.hypot(pNow.x - st.x, pNow.y - st.y) <= 22) {
              v.lastTransitStopId = st.id;
              v.stopDwellTimer = tr.dwellSec ?? (tr.mode === 'brt' || tr.mode === 'bus' ? 8.5 : tr.mode === 'midibus' || tr.mode === 'van' ? 5.5 : 4.0);
              widthSpeedMult = 0;
              v.speed = Math.max(0, v.speed - 6.0 * dt);
              v.isBraking = true;
              break;
            }
          }
        }
      }

      // Phase G: Active traffic accidents (lane squeeze + rubbernecking slowdown)
      if (this.net.incidents && this.net.incidents.length > 0) {
        for (const inc of this.net.incidents) {
          if (inc.edgeId !== edge.id) continue;
          const distAhead = v.dir === 'fwd' ? inc.stationM - sEdgeNow : sEdgeNow - inc.stationM;
          if (distAhead >= -12 && distAhead <= 65) {
            const sevMult = inc.severity === 'major' ? 0.24 : 0.42;
            widthSpeedMult = Math.min(widthSpeedMult, sevMult);
            if (v.lane === 0 && v.type !== 'motorcycle') targetLatShift = Math.min(targetLatShift, -0.95);
            if (distAhead > 0 && distAhead < 38) v.kangarooBraking = true;
          }
        }
      }

      // Phase H: Segment-based plastic-separated BRT / bus-only lane with broken-bollard camera dodge (e.g. Setad <-> Namazi)
      v.inIllegalBusLane = false;
      const bLanesActive = this.net.layers?.[SPECIALIZED_LAYER_IDS.busLanes]?.activeInSim !== false;
      if (bLanesActive && edge.busLaneSegments && edge.busLaneSegments.length > 0 && v.type !== 'bus') {
        for (const seg of edge.busLaneSegments) {
          if (!seg.exclusive) continue;
          if (seg.dir !== 'both' && seg.dir !== v.dir) continue;
          if (sEdgeNow < seg.startM || sEdgeNow > seg.endM) continue;
          const maxLanesDir = Math.max(1, v.dir === 'fwd' ? edge.lanesForward : edge.lanesBackward);
          const blIdx = Math.max(0, Math.min(maxLanesDir - 1, seg.laneIndex));
          const distToEnd = v.dir === 'fwd' ? curve.length - sEdgeNow : sEdgeNow;
          if (seg.allowRightTurnAccess && blIdx === 0 && distToEnd <= 30) continue;
          const nearGap = seg.brokenGapStationsM.some((g) => Math.abs(sEdgeNow - g) <= 14);
          const camAhead = (edge.speedCameras ?? []).find((cam) => {
            if (!cam.enabled) return false;
            if (cam.dir !== 'both' && cam.dir !== v.dir) return false;
            const dA = v.dir === 'fwd' ? cam.stationM - sEdgeNow : sEdgeNow - cam.stationM;
            return dA > 0 && dA <= 62;
          });
          const canViolate = v.behavior === 'rule_breaker' || v.behavior === 'reckless';
          if (v.lane === blIdx) {
            v.inIllegalBusLane = true;
            if (seg.anprPointToPoint) v.enteredBusLaneSegId = seg.id;
            if (camAhead && nearGap && maxLanesDir >= 2) {
              v.lane = blIdx === 0 ? 1 : blIdx - 1;
              v.inIllegalBusLane = false;
              this.busLaneDodgesCount++;
              // Point-to-point ANPR still catches drivers who entered bus lane & dodged out before camera!
              if (seg.anprPointToPoint && v.enteredBusLaneSegId === seg.id) {
                v.enteredBusLaneSegId = undefined;
                this.busLaneViolationsCount++;
                this.violationsCount++;
              }
            } else if (!canViolate && (!seg.hasPlasticSeparator || nearGap) && maxLanesDir >= 2) {
              v.lane = blIdx === 0 ? 1 : blIdx - 1;
              v.inIllegalBusLane = false;
            }
          } else if (canViolate && !camAhead && maxLanesDir >= 2 && (!seg.hasPlasticSeparator || nearGap)) {
            v.lane = blIdx;
            v.inIllegalBusLane = true;
            this.busLaneDodgesCount++;
          }
          if (v.inIllegalBusLane && edge.speedCameras && edge.speedCameras.length > 0) {
            for (const cam of edge.speedCameras) {
              if (!cam.enabled || (cam.dir !== 'both' && cam.dir !== v.dir)) continue;
              const dCam = Math.abs(sEdgeNow - cam.stationM);
              if (dCam <= 6 && v.lastCameraId !== cam.id) {
                v.lastCameraId = cam.id;
                cam.violationsLogged = (cam.violationsLogged ?? 0) + 1;
                this.busLaneViolationsCount++;
                this.violationsCount++;
              }
            }
          }
          break;
        }
      }

      // Phase 1 visual polish: slight left swing across non-physical double-yellow line during overtaking
      if ((v.medianCrossTimer ?? 0) > 0 && v.type !== 'motorcycle') {
        targetLatShift = Math.min(targetLatShift, -1.15);
      }
      if (v.type !== 'motorcycle') {
        v.lateralOffset += (targetLatShift - v.lateralOffset) * Math.min(1, dt * 4.0);
      }

      const speedLimitMs = (edge.speedLimit / 3.6) * this.getVehicleDimensions(v.type).baseSpeedMult * widthSpeedMult;
      const vTarget = widthSpeedMult <= 0.01 ? 0 : Math.max(3, Math.min(v.maxSpeed * 1.15 * widthSpeedMult, speedLimitMs * v.speedFactor));

      let accel =
        v.maxAccel *
        weatherAccelMult *
        (1 -
          Math.pow(v.speed / Math.max(1, vTarget), 4) -
          (leader.gap < 150 ? Math.pow(desiredGap / Math.max(1.2, leader.gap), 2) : 0));

      // Signal / yield compliance shaped by Driver Behavior + Yellow-Light Dilemma Zone + Blocking the Box!
      let mustStopAtLine = false;
      const reactionSec = v.reactionTimeSec ?? 1.0;
      const lightState = this.isConnectionGreen(endNodeId, targetConn);
      if (incident.length > 1 && isNodeSignalized(endNode)) {
        if (lightState === 'green' && targetConn && distToStop < 18 && distToStop > 0.2) {
          const tc = targetConn;
          // Check downstream exit-edge entry clearance ("blocking the box" check!)
          const exitBlocked = this.vehicles.some(
            (ov) =>
              ov.id !== v.id &&
              ov.mode === 'edge' &&
              ov.edgeId === tc.toEdgeId &&
              ov.dir === tc.toDir &&
              ov.lane === tc.toLane &&
              ov.s < v.length + 5.0 &&
              ov.speed < 2.2
          );
          if (exitBlocked) {
            if (v.behavior === 'cautious' || v.behavior === 'normal') {
              // Law-abiding drivers hold at the stop line instead of trapping the intersection box!
              mustStopAtLine = true;
            } else if (!v.blockedBox) {
              // Impatient/reckless/rule-breaker drivers push into the box anyway and gridlock it!
              v.blockedBox = true;
              this.blockingBoxCount++;
            }
          }
        }
        if (lightState === 'red') {
          // Rule-breakers & reckless drivers may run a red light when approaching fast!
          const runsRed =
            v.redLightRisk > 0 &&
            distToStop < 16 &&
            distToStop > 0 &&
            v.speed > 5 &&
            Math.random() < v.redLightRisk * dt * 6;
          if (runsRed) {
            v.isViolating = true;
            this.violationsCount++;
          } else {
            mustStopAtLine = true;
          }
        } else if (lightState === 'yellow' && distToStop > 1.5) {
          // Physical stopping distance + per-driver reaction time (dilemma zone!)
          const dStop = (v.speed * v.speed) / Math.max(2, 2 * v.comfortDecel) + v.speed * reactionSec * 0.65;
          if (v.behavior === 'cautious') {
            // Cautious driver brakes early even inside the dilemma zone!
            if (distToStop > dStop * 0.65) mustStopAtLine = true;
          } else if (bMeta.ignoresYellow || (v.behavior === 'normal' && quirks.yellowChaseProb > 0.35 && Math.random() < quirks.yellowChaseProb)) {
            // Impatient/reckless/rule-breaker pushes through yellow (boosted by active quirk profile)!
            if (distToStop > Math.max(dStop * (1.35 + quirks.yellowChaseProb * 0.4), v.speed * 4.2)) {
              mustStopAtLine = true;
            } else if (!v.isViolating) {
              this.yellowRunsCount++;
              v.isViolating = true;
            }
          } else {
            // Normal driver stops safely when outside stopping distance
            if (distToStop > dStop * 0.9) mustStopAtLine = true;
          }
        }
      } else if (incident.length > 2 && (endNode.control === 'yield' || endNode.control === 'roundabout' || endNode.control === 'stop')) {
        const ignoresYield = v.behavior === 'rule_breaker' || (v.behavior === 'reckless' && Math.random() < 0.25);
        if (!ignoresYield && distToStop < 22 && v.waitTime < (v.behavior === 'impatient' ? 4.5 : 9.0)) {
          const checkRad = endNode.control === 'roundabout' ? (endNode.roundaboutRadius ?? 26) + 12 : 20;
          if (this.isNodeConflictBusy(endNodeId, v.id, checkRad)) {
            mustStopAtLine = true;
          }
        }
      }

      // Phase 5: Crosswalk pedestrian yield physics (matches deterministic zebra animation in renderer!)
      if (edge.crosswalks && edge.crosswalks.length > 0 && !mustStopAtLine) {
        for (const cw of edge.crosswalks) {
          if (!cw.enabled || cw.pedFlowPerHour <= 0) continue;
          const period = Math.max(10, 3600 / Math.max(20, cw.pedFlowPerHour));
          const phase = (this.simTime + cw.stationM * 0.37) % period;
          const pedCrossing = phase < Math.min(period * 0.6, 5.5);
          if (!pedCrossing) continue;
          if (cw.signalized && isNodeSignalized(endNode) && lightState === 'green') continue;
          const sCw = v.dir === 'fwd' ? cw.stationM : Math.max(0, curve.length - cw.stationM);
          const distCw = sCw - v.s;
          const visMult = this.net.timeOfDay === 'night' && (this.net.weather ?? 'clear') !== 'clear' ? 0.62 : 1.0;
          if (distCw > 0 && distCw < Math.max(9, (v.speed * 1.9 + 5) * visMult)) {
            mustStopAtLine = true;
            if (v.didYieldCrosswalkId !== cw.id) {
              v.didYieldCrosswalkId = cw.id;
              this.pedestrianYieldsCount++;
            }
            break;
          }
        }
      }

      // Per-driver startup reaction & hesitation wave (armed while held stopped; fires ONCE when light turns green / leader moves!)
      const isCurrentlyStopped = v.speed < 0.35;
      const canBeginMoving = !mustStopAtLine && leader.gap > 2.2;
      if (isCurrentlyStopped && !canBeginMoving) {
        v.startupDelayArmed = true;
        v.startupDelayLeft = reactionSec;
      } else if (v.startupDelayArmed && canBeginMoving) {
        if ((v.startupDelayLeft ?? 0) > 0) {
          const prevLeft = v.startupDelayLeft ?? 0;
          if (prevLeft >= reactionSec - 0.001) {
            this.startupDelaySum += reactionSec;
            this.startupDelaySamples++;
          }
          v.startupDelayLeft = Math.max(0, prevLeft - dt);
        }
        if ((v.startupDelayLeft ?? 0) <= 0.02) {
          v.startupDelayArmed = false;
        }
      } else if (!isCurrentlyStopped) {
        v.startupDelayArmed = false;
        v.startupDelayLeft = 0;
      }
      const waitingStartupReaction = !!v.startupDelayArmed && (v.startupDelayLeft ?? 0) > 0.02;

      // Boost speed slightly while executing a non-physical median overtake pass
      if ((v.medianCrossTimer ?? 0) > 0 && !mustStopAtLine) {
        accel = Math.max(accel, v.maxAccel * 0.85);
      }
      if (v.waitingForUTurnGap) {
        accel = Math.min(accel, -v.comfortDecel * 1.4);
      }

      if (mustStopAtLine || waitingStartupReaction) {
        if (waitingStartupReaction && !mustStopAtLine) {
          accel = Math.min(accel, -v.comfortDecel * 0.8);
          v.speed = Math.min(v.speed, 0.2);
        } else if (distToStop <= 2.5) {
          accel = -v.comfortDecel * 2.4;
        } else {
          const stopGap = Math.max(0.8, distToStop);
          const stopAccel =
            v.maxAccel *
            (1 - Math.pow(v.speed / Math.max(1, vTarget), 4) - Math.pow((1.8 + v.speed * 0.9) / stopGap, 2));
          accel = Math.min(accel, stopAccel);
        }
      }

      v.accel = Math.max(-v.comfortDecel * 2.2, Math.min(v.maxAccel, accel));
      v.speed = Math.max(0, v.speed + v.accel * dt);
      v.wasStopped = v.speed < 0.35;
      v.isBraking = v.accel < -1.1 || (v.speed < 0.8 && mustStopAtLine) || Boolean(v.kangarooBraking);
      if (v.speed < 1.2) v.waitTime += dt;
      else v.waitTime = Math.max(0, v.waitTime - dt * 0.35);

      // Immediate hard bumper check before integrating longitudinal step
      if (leader.gap <= 1.2 && v.speed > leader.speed) {
        v.speed = Math.max(0, Math.min(v.speed, leader.speed * Math.max(0, leader.gap / 1.2)));
        v.isBraking = true;
      }

      v.s += v.speed * dt;
      v.totalDist += v.speed * dt;

      if (distToStop < 55 && targetConn && (targetConn.turnType === 'left' || targetConn.turnType === 'right')) {
        v.blinker = targetConn.turnType;
      } else if (v.waitingForUTurnGap || (v.medianCrossTimer ?? 0) > 0) {
        v.blinker = 'left';
      } else {
        v.blinker = 'none';
      }

      // Stop line crossing & connector entry
      if (v.s >= stopLineS) {
        // ... preserve junction box / spillback check: wait at stopLine if immediate downstream connector already occupied!
        if (
          (v.route.length === 0 && v.destNodeId === endNodeId) ||
          endNode.kind === 'portal' ||
          incident.length <= 1 ||
          !targetConn
        ) {
          this.recordCompletion(v);
          continue;
        }
        const currentLaneConn = allConns.find((c) => c.fromLane === v.lane);
        if (
          currentLaneConn &&
          targetConn.fromLane !== v.lane &&
          this.isConnectionGreen(endNodeId, currentLaneConn) === 'green' &&
          v.speed < 2
        ) {
          targetConn = currentLaneConn;
        }
        const boxSpill = this.vehicles.some((o) => {
          if (o.id === v.id || o.elevation !== v.elevation) return false;
          if (o.mode === 'connector' && o.connector?.nodeId === endNodeId) {
            return (
              o.s < (o.length + v.length) * 0.5 + 2.2 &&
              o.connector.fromEdgeId === edge.id &&
              o.connector.fromDir === v.dir &&
              o.connector.fromLane === v.lane
            );
          }
          return false;
        });
        const toEdgeSpillCheck = targetConn ? this.net.edges[targetConn.toEdgeId] : undefined;
        const toStartSpill = toEdgeSpillCheck
          ? this.net.nodes[targetConn.toDir === 'fwd' ? toEdgeSpillCheck.fromNodeId : toEdgeSpillCheck.toNodeId]
          : undefined;
        const toPullSpill =
          toEdgeSpillCheck && toStartSpill
            ? getNodePullback(toStartSpill, getIncidentEdges(this.net, toStartSpill.id, toEdgeSpillCheck.elevation), toEdgeSpillCheck)
            : 4;
        const destSpill =
          toEdgeSpillCheck && targetConn
            ? this.isEdgeEntryBlocked(
                toEdgeSpillCheck.id,
                targetConn.toDir,
                targetConn.toLane,
                toPullSpill,
                v.length,
                v.id,
                toEdgeSpillCheck.elevation
              ).blocked
            : false;
        if (
          boxSpill ||
          destSpill ||
          (!v.isViolating &&
            this.isConnectionGreen(endNodeId, targetConn) !== 'green' &&
            endNode.control === 'signal' &&
            v.s < stopLineS + 2.5 &&
            v.waitTime < 75) ||
          (mustStopAtLine && v.s < stopLineS + 2.5 && v.waitTime < 40 && endNode.control !== 'signal')
        ) {
          v.s = Math.min(v.s, stopLineS);
          v.speed = 0;
          v.isBraking = true;
        } else {
          const toEdge = this.net.edges[targetConn.toEdgeId];
          const p0Pt = sampleLanePoint(edge, this.net.nodes, v.dir, v.lane, stopLineS);
          const toStartNode = toEdge
            ? this.net.nodes[targetConn.toDir === 'fwd' ? toEdge.fromNodeId : toEdge.toNodeId]
            : null;
          const toPullback =
            toEdge && toStartNode
              ? getNodePullback(toStartNode, getIncidentEdges(this.net, toStartNode.id, toEdge.elevation), toEdge)
              : 4;
          const p2Pt = toEdge
            ? sampleLanePoint(toEdge, this.net.nodes, targetConn.toDir, targetConn.toLane, toPullback)
            : null;

          if (!toEdge || !p0Pt || !p2Pt) {
            this.recordCompletion(v);
            continue;
          }

          if (endNode.control === 'roundabout' || endNode.kind === 'roundabout') {
            // Exact circular arc strictly around the roundabout circulating carriageway!
            const R = endNode.roundaboutRadius ?? 26;
            const rw = (endNode.roundaboutLanes ?? 2) * 3.5 + 1.8;
            const laneRingOffset =
              targetConn.turnType === 'right' || targetConn.turnType === 'straight'
                ? rw * 0.72
                : rw * 0.32;
            const orbitR = R + laneRingOffset;
            const a0 = Math.atan2(p0Pt.y - endNode.y, p0Pt.x - endNode.x);
            const a2 = Math.atan2(p2Pt.y - endNode.y, p2Pt.x - endNode.x);
            let sweep = a0 - a2;
            while (sweep <= 0.14) sweep += Math.PI * 2;
            while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
            const arcLen = Math.max(10, orbitR * sweep);

            v.mode = 'connector';
            v.s = 0;
            v.connector = {
              nodeId: endNodeId,
              fromEdgeId: edge.id,
              fromDir: v.dir,
              fromLane: v.lane,
              toEdgeId: toEdge.id,
              toDir: targetConn.toDir,
              toLane: targetConn.toLane,
              turnType: targetConn.turnType,
              shape: 'arc',
              p0: { x: p0Pt.x, y: p0Pt.y },
              p1: { x: endNode.x, y: endNode.y },
              p2: { x: p2Pt.x, y: p2Pt.y },
              arc: {
                cx: endNode.x,
                cy: endNode.y,
                r: orbitR,
                startAngle: a0,
                sweepAngle: sweep,
              },
              length: arcLen,
              elevation: Math.max(edge.elevation, toEdge.elevation) as -1 | 0 | 1 | 2,
            };
          } else {
            const fillet = getCornerFillet(endNode, edge.id, toEdge.id);
            let p1: Point2D = { x: endNode.x, y: endNode.y };
            if (fillet && fillet.mode !== 'auto') {
              const mx = (p0Pt.x + p2Pt.x) * 0.5;
              const my = (p0Pt.y + p2Pt.y) * 0.5;
              const pull = fillet.mode === 'chamfer' ? 0.15 : Math.max(0.25, Math.min(1.45, fillet.radiusM / 18));
              p1 = { x: mx + (endNode.x - mx) * pull, y: my + (endNode.y - my) * pull };
            }
            const len = Math.max(8, quadLength({ x: p0Pt.x, y: p0Pt.y }, p1, { x: p2Pt.x, y: p2Pt.y }, 16));
            v.mode = 'connector';
            v.s = 0;
            v.connector = {
              nodeId: endNodeId,
              fromEdgeId: edge.id,
              fromDir: v.dir,
              fromLane: v.lane,
              toEdgeId: toEdge.id,
              toDir: targetConn.toDir,
              toLane: targetConn.toLane,
              turnType: targetConn.turnType,
              shape: 'bezier',
              p0: { x: p0Pt.x, y: p0Pt.y },
              p1,
              p2: { x: p2Pt.x, y: p2Pt.y },
              length: len,
              elevation: Math.max(edge.elevation, toEdge.elevation) as -1 | 0 | 1 | 2,
            };
          }
          v.wx = p0Pt.x;
          v.wy = p0Pt.y;
          v.heading = p0Pt.heading;
          survivors.push(v);
          continue;
        }
      }

      const pt = sampleLanePoint(edge, this.net.nodes, v.dir, v.lane, v.s);
      if (pt) {
        // Apply subtle lateral filtering offset (especially visible for motorcycles!)
        const rx = -Math.sin(pt.heading);
        const ry = Math.cos(pt.heading);
        v.wx = pt.x + rx * v.lateralOffset;
        v.wy = pt.y + ry * v.lateralOffset;
        v.heading = pt.heading;
      }
      v.elevation = edge.elevation;
      survivors.push(v);
    }

    // Post-step hard bumper-to-bumper enforcement on EVERY (edgeId, dir, lane)
    // Guarantees vehicles can NEVER stack/overlap in queues or on short ramps!
    const byLane = new Map<string, Vehicle[]>();
    for (const v of survivors) {
      if (v.mode !== 'edge') continue;
      const key = `${v.edgeId}:${v.dir}:${v.lane}`;
      let arr = byLane.get(key);
      if (!arr) {
        arr = [];
        byLane.set(key, arr);
      }
      arr.push(v);
    }
    for (const laneVehs of byLane.values()) {
      if (laneVehs.length < 2) continue;
      laneVehs.sort((a, b) => b.s - a.s);
      for (let i = 1; i < laneVehs.length; i++) {
        const leader = laneVehs[i - 1];
        const v = laneVehs[i];
        if (
          v.type === 'motorcycle' &&
          Math.abs(v.lateralOffset - leader.lateralOffset) > (v.width + leader.width) * 0.5 + 0.3 &&
          leader.speed < 2.5
        ) {
          continue;
        }
        const minGap = v.type === 'motorcycle' ? 0.65 : 1.05;
        const maxS = leader.s - (leader.length + v.length) * 0.5 - minGap;
        if (v.s > maxS) {
          v.s = Math.max(0.2, maxS);
          v.speed = Math.min(v.speed, leader.speed);
          v.isBraking = true;
          const ed = this.net.edges[v.edgeId];
          const pt = ed ? sampleLanePoint(ed, this.net.nodes, v.dir, v.lane, v.s) : null;
          if (pt) {
            const rx = -Math.sin(pt.heading);
            const ry = Math.cos(pt.heading);
            v.wx = pt.x + rx * v.lateralOffset;
            v.wy = pt.y + ry * v.lateralOffset;
            v.heading = pt.heading;
          }
        }
      }
    }

    this.vehicles = survivors;
  }

  private recordCompletion(v: Vehicle): void {
    this.completedTrips++;
    this.completionTimestamps.push(this.simTime);
    this.completedDelays.push(v.waitTime);
    if (this.completedDelays.length > 200) this.completedDelays.shift();
  }

  private computeMetrics(): SimMetrics {
    const edgeStats: Record<string, EdgeMetrics> = {};
    const nodeStats: Record<string, NodeMetrics> = {};
    const losDist: Record<LosGrade, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
    const behaviorCounts: Record<DriverBehavior, number> = {
      cautious: 0,
      normal: 0,
      impatient: 0,
      reckless: 0,
      rule_breaker: 0,
    };
    const vehicleTypeCounts: Record<VehicleType, number> = {
      sedan: 0,
      hatchback: 0,
      suv: 0,
      taxi: 0,
      motorcycle: 0,
      van: 0,
      bus: 0,
      truck: 0,
      ambulance: 0,
      fire: 0,
    };

    const edgeVehCount = new Map<string, number>();
    const edgeSpeedSum = new Map<string, number>();
    const edgeWaitSum = new Map<string, number>();
    const edgeQueue = new Map<string, number>();
    const nodeQueue = new Map<string, number>();
    const nodeWaitSum = new Map<string, number>();
    const nodeVehCount = new Map<string, number>();

    let totalSpeedMs = 0;
    let totalWait = 0;
    let idlingCount = 0;

    for (const v of this.vehicles) {
      totalSpeedMs += v.speed;
      totalWait += v.waitTime;
      behaviorCounts[v.behavior]++;
      vehicleTypeCounts[v.type]++;
      if (v.speed < 2.2) idlingCount++;

      if (v.mode === 'edge') {
        edgeVehCount.set(v.edgeId, (edgeVehCount.get(v.edgeId) ?? 0) + 1);
        edgeSpeedSum.set(v.edgeId, (edgeSpeedSum.get(v.edgeId) ?? 0) + v.speed);
        edgeWaitSum.set(v.edgeId, (edgeWaitSum.get(v.edgeId) ?? 0) + v.waitTime);
        if (v.speed < 2.0) {
          edgeQueue.set(v.edgeId, (edgeQueue.get(v.edgeId) ?? 0) + 1);
          const e = this.net.edges[v.edgeId];
          if (e) {
            const endNodeId = v.dir === 'fwd' ? e.toNodeId : e.fromNodeId;
            nodeQueue.set(endNodeId, (nodeQueue.get(endNodeId) ?? 0) + 1);
            nodeWaitSum.set(endNodeId, (nodeWaitSum.get(endNodeId) ?? 0) + v.waitTime);
            nodeVehCount.set(endNodeId, (nodeVehCount.get(endNodeId) ?? 0) + 1);
          }
        }
      }
    }

    const cutoff = this.simTime - 60;
    const layerStats: Record<string, { edgeCount: number; vehicleCount: number; avgSpeedKmh: number }> = {};
    const layerSpeedAcc: Record<string, { sum: number; count: number }> = {};
    for (const lid of Object.keys(this.net.layers ?? {})) {
      layerStats[lid] = { edgeCount: 0, vehicleCount: 0, avgSpeedKmh: 0 };
      layerSpeedAcc[lid] = { sum: 0, count: 0 };
    }

    for (const e of Object.values(this.net.edges)) {
      const active = isEdgeActive(this.net, e);
      if (e.layerId && layerStats[e.layerId]) {
        layerStats[e.layerId].edgeCount++;
      }
      const curve = getEdgeCurve(e, this.net.nodes);
      const lenKm = Math.max(0.05, (curve?.length ?? 100) / 1000);
      const lanes = Math.max(1, e.lanesForward + e.lanesBackward);
      const count = active ? edgeVehCount.get(e.id) ?? 0 : 0;
      const avgMs = count > 0 ? (edgeSpeedSum.get(e.id) ?? 0) / count : e.speedLimit / 3.6;
      const avgKmh = Math.round(avgMs * 3.6);
      if (e.layerId && layerStats[e.layerId] && count > 0) {
        layerStats[e.layerId].vehicleCount += count;
        layerSpeedAcc[e.layerId].sum += edgeSpeedSum.get(e.id) ?? 0;
        layerSpeedAcc[e.layerId].count += count;
      }
      const delay = count > 0 ? (edgeWaitSum.get(e.id) ?? 0) / count : 0;
      const queue = active ? edgeQueue.get(e.id) ?? 0 : 0;
      const density = count / (lenKm * lanes);
      const ratio = active
        ? Math.min(
            1,
            Math.max(0, 1 - avgKmh / Math.max(15, e.speedLimit)) * 0.75 + Math.min(1, queue / (lanes * 6)) * 0.45
          )
        : 0;
      const los = delayToLos(delay, ratio);
      if (active) losDist[los]++;

      let flowArr = this.edgeFlowWindow.get(e.id) ?? [];
      if (flowArr.length > 0) {
        flowArr = flowArr.filter((t) => t >= cutoff);
        this.edgeFlowWindow.set(e.id, flowArr);
      }
      const flowVehH = Math.round(flowArr.length * 60);

      edgeStats[e.id] = {
        edgeId: e.id,
        vehicleCount: count,
        avgSpeedKmh: avgKmh,
        densityVehKmLane: Math.round(density),
        flowVehH,
        delaySec: Math.round(delay * 10) / 10,
        queueCount: queue,
        los,
        congestionRatio: Math.round(ratio * 100) / 100,
      };
    }

    let globalMaxQueue = 0;
    const bottlenecks: SimMetrics['topBottlenecks'] = [];

    for (const n of Object.values(this.net.nodes)) {
      const q = nodeQueue.get(n.id) ?? 0;
      const prevMax = this.nodeMaxQueues.get(n.id) ?? 0;
      const maxQ = Math.max(prevMax, q);
      this.nodeMaxQueues.set(n.id, maxQ);
      if (q > globalMaxQueue) globalMaxQueue = q;

      const nv = nodeVehCount.get(n.id) ?? 0;
      const avgDelay = nv > 0 ? (nodeWaitSum.get(n.id) ?? 0) / nv : 0;
      const los = delayToLos(avgDelay, Math.min(1, q / 16));

      const rt = this.signalStates.get(n.id);
      const phase = n.signal?.phases[rt?.phaseIndex ?? 0];
      const greenDur = phase?.duration ?? 10;
      const yellowDur = phase?.yellowDuration ?? 2.5;
      const timeLeft = rt ? Math.max(0, (rt.inYellow ? yellowDur : greenDur) - rt.elapsed) : 0;

      const greenCounts: Record<string, number> = {};
      if (n.signal) {
        for (const v of this.vehicles) {
          if (v.mode !== 'edge' || v.speed > 2.2) continue;
          const e = this.net.edges[v.edgeId];
          if (!e) continue;
          const endNode = v.dir === 'fwd' ? e.toNodeId : e.fromNodeId;
          if (endNode !== n.id) continue;
          const key = `${v.edgeId}:${v.dir}:${v.lane}`;
          greenCounts[key] = (greenCounts[key] ?? 0) + 1;
        }
      }

      nodeStats[n.id] = {
        nodeId: n.id,
        queueCount: q,
        maxQueue: maxQ,
        avgDelaySec: Math.round(avgDelay * 10) / 10,
        los,
        currentPhaseIndex: rt?.phaseIndex ?? 0,
        phaseTimeLeft: Math.round(timeLeft * 10) / 10,
        phaseIsYellow: rt?.inYellow ?? false,
        phaseGreenCounts: greenCounts,
      };

      if (q >= 2 || avgDelay >= 12) {
        bottlenecks.push({
          kind: 'node',
          id: n.id,
          name: n.label ?? 'تقاطع بدون نام',
          x: n.x,
          y: n.y,
          delaySec: Math.round(avgDelay),
          queue: q,
          los,
        });
      }
    }

    bottlenecks.sort((a, b) => b.queue * 4 + b.delaySec - (a.queue * 4 + a.delaySec));

    const active = this.vehicles.length;
    const avgSpeedKmh = active > 0 ? Math.round((totalSpeedMs / active) * 3.6) : 0;
    const avgDelaySec = active > 0 ? Math.round((totalWait / active) * 10) / 10 : 0;
    const congestionIndex =
      active > 0
        ? Math.min(
            100,
            Math.round((1 - Math.min(1, avgSpeedKmh / 58)) * 65 + (idlingCount / active) * 35)
          )
        : 0;
    const throughputPerHour = Math.round(this.completionTimestamps.length * 60);
    const fuelLitersPerHour = Math.round((active * 1.1 + idlingCount * 1.8) * 10) / 10;
    const co2KgPerHour = Math.round(fuelLitersPerHour * 2.31 * 10) / 10;

    for (const lid of Object.keys(layerStats)) {
      const acc = layerSpeedAcc[lid];
      layerStats[lid].avgSpeedKmh = acc.count > 0 ? Math.round((acc.sum / acc.count) * 3.6) : 0;
    }

    return {
      simTime: this.simTime,
      activeVehicles: active,
      completedTrips: this.completedTrips,
      throughputPerHour,
      avgSpeedKmh,
      avgDelaySec,
      maxQueue: globalMaxQueue,
      congestionIndex,
      overallLos: delayToLos(avgDelaySec, congestionIndex / 100),
      fuelLitersPerHour,
      co2KgPerHour,
      totalBudget: this.net.budgetSpent,
      violationsCount: this.violationsCount,
      yellowRunsCount: this.yellowRunsCount,
      medianCrossCount: this.medianCrossCount,
      secondLaneUTurnsCount: this.secondLaneUTurnsCount,
      uturnYieldBlocksCount: this.uturnYieldBlocksCount,
      uturnNoYieldCount: this.uturnNoYieldCount,
      midUTurnSwitchCount: this.midUTurnSwitchCount,
      allLaneUTurnCount: this.allLaneUTurnCount,
      shortHorizonOvertakesCount: this.shortHorizonOvertakesCount,
      avgStartupDelaySec:
        this.startupDelaySamples > 0 ? Number((this.startupDelaySum / this.startupDelaySamples).toFixed(2)) : 0,
      doubleParkedActive: this.vehicles.filter((v) => v.isDoubleParked).length,
      workZoneSlowdownsCount: this.workZoneSlowdownsCount,
      spillbackQueuesActive: Array.from(this.generatorStates.values()).filter((s) => s.spillbackActive).length,
      generatorQueuedTotal: Array.from(this.generatorStates.values()).reduce((sum, s) => sum + s.queueCount, 0),
      blockingBoxCount: this.blockingBoxCount,
      pedestrianYieldsCount: this.pedestrianYieldsCount,
      speedCameraViolationsCount: this.speedCameraViolationsCount,
      kangarooBrakesCount: this.kangarooBrakesCount,
      speedBumpSlowdownsCount: this.speedBumpSlowdownsCount,
      activeIncidentsCount: this.net.incidents?.length ?? 0,
      weatherIncidentsCount: this.weatherIncidentsCount,
      closedRiverbankCount: Object.values(this.net.edges).filter((e) => e.closedByWeather && e.elevation !== -1).length,
      closedUnderpassesCount: Object.values(this.net.edges).filter((e) => e.closedByWeather && e.elevation === -1).length,
      busLaneViolationsCount: this.busLaneViolationsCount,
      busLaneDodgesCount: this.busLaneDodgesCount,
      overtakesCount: this.overtakesCount,
      transitDispatchedCount: this.transitDispatchedCount,
      behaviorCounts,
      vehicleTypeCounts,
      losDistribution: losDist,
      edgeMetrics: edgeStats,
      nodeMetrics: nodeStats,
      layerStats,
      topBottlenecks: bottlenecks.slice(0, 6),
    };
  }

  public getGeneratorStates(): Record<string, GeneratorRuntimeState> {
    const out: Record<string, GeneratorRuntimeState> = {};
    for (const [id, st] of this.generatorStates) {
      out[id] = {
        buildingId: id,
        busyServers: st.busyTimers.length,
        servers: st.servers,
        queueCount: st.queueCount,
        queueCap: st.queueCap,
        parkedCount: st.parkedCount,
        parkingCap: st.parkingCap,
        spillbackActive: st.spillbackActive,
        spillbackCars: st.spillbackCars,
        utilization: st.utilization,
      };
    }
    return out;
  }
}
