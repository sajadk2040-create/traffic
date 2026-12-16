import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  CircleDot,
  GitBranch,
  Layers,
  Zap,
} from 'lucide-react';
import type {
  ControlType,
  LaneConnection,
  NodeMetrics,
  RoadEdge,
  ShirazNetwork,
} from '../sim/types';
import { classifyTurn, getEdgeOutwardTangent, getIncidentEdges, rightNormal } from '../sim/geometry';
import {
  buildSplitLeftTurnPhases,
  computeGreenWaveOffsets,
  ensureNodeSignalConfig,
  generateDefaultConnections,
  generateSmartPhases,
  getTotalCycleDuration,
  isNodeSignalized,
  nextConnId,
  nextPhaseId,
} from '../sim/signals';
import { LOS_STYLE } from '../utils/format';

interface SignalEditorProps {
  net: ShirazNetwork;
  nodeId: string;
  nodeMetrics?: NodeMetrics;
  onUpdateNetwork: (mutator: (net: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onJumpToPhase: (nodeId: string, phaseIndex: number) => void;
  onApplyUpgrade: (kind: 'roundabout' | 'diamond' | 'stack' | 'slip', nodeId: string) => void;
  onClose: () => void;
}

const CONN_COLORS = ['#7c3aed', '#b45309', '#16a34a', '#2563eb', '#dc2626', '#0d9488', '#db2777'];

interface PortDef {
  key: string;
  edgeId: string;
  dir: 'fwd' | 'bwd';
  lane: number;
  kind: 'in' | 'out';
  x: number;
  y: number;
  outX: number;
  outY: number;
}

interface LegVisual {
  edge: RoadEdge;
  ang: number;
  dirX: number;
  dirY: number;
  inPorts: PortDef[];
  outPorts: PortDef[];
  roadWidth: number;
}

/**
 * Computes clean geometric ports for a zoomed SVG schematic (128x118 viewBox)
 * faithfully reflecting the real node's leg angles & lane counts!
 */
function buildSchematic(net: ShirazNetwork, nodeId: string): LegVisual[] {
  const node = net.nodes[nodeId];
  if (!node) return [];
  const edges = getIncidentEdges(net, nodeId);
  const cx = 64;
  const cy = 60;
  const stopRadius = 26;

  return edges.map((edge) => {
    const out = getEdgeOutwardTangent(edge, nodeId, net.nodes);
    const inDir: 'fwd' | 'bwd' = edge.toNodeId === nodeId ? 'fwd' : 'bwd';
    const outDir: 'fwd' | 'bwd' = edge.fromNodeId === nodeId ? 'fwd' : 'bwd';
    const inLanes = inDir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
    const outLanes = outDir === 'fwd' ? edge.lanesForward : edge.lanesBackward;
    const laneStep = Math.min(7.5, Math.max(5.0, 26 / Math.max(2, inLanes + outLanes)));
    const total = (inLanes + outLanes) * laneStep;
    const half = total / 2;
    const rn = rightNormal(out.x, out.y);

    // Outgoing lanes sit on RIGHT side of outward vector (rn > 0)
    // Incoming lanes sit on LEFT side of outward vector (rn < 0)
    const outPorts: PortDef[] = [];
    for (let l = 0; l < outLanes; l++) {
      const off = half - (l + 0.5) * laneStep;
      outPorts.push({
        key: `out:${edge.id}:${outDir}:${l}`,
        edgeId: edge.id,
        dir: outDir,
        lane: l,
        kind: 'out',
        x: cx + out.x * stopRadius + rn.x * off,
        y: cy + out.y * stopRadius + rn.y * off,
        outX: out.x,
        outY: out.y,
      });
    }

    const inPorts: PortDef[] = [];
    for (let l = 0; l < inLanes; l++) {
      // l=0 = rightmost curb for INCOMING driver = most negative rn relative to outward vector!
      const off = -half + (l + 0.5) * laneStep;
      inPorts.push({
        key: `in:${edge.id}:${inDir}:${l}`,
        edgeId: edge.id,
        dir: inDir,
        lane: l,
        kind: 'in',
        x: cx + out.x * stopRadius + rn.x * off,
        y: cy + out.y * stopRadius + rn.y * off,
        outX: out.x,
        outY: out.y,
      });
    }

    return {
      edge,
      ang: Math.atan2(out.y, out.x),
      dirX: out.x,
      dirY: out.y,
      inPorts,
      outPorts,
      roadWidth: Math.max(12, total + 4),
    };
  });
}

const IntersectionMiniSvg: React.FC<{
  legs: LegVisual[];
  connections: LaneConnection[];
  mode: 'connections' | 'phase';
  greenSet?: Set<string>;
  dragSource?: PortDef | null;
  dragPos?: { x: number; y: number } | null;
  onStartDrag?: (port: PortDef) => void;
  onEndDrag?: (port: PortDef) => void;
  onDeleteConn?: (connId: string) => void;
  onToggleConn?: (conn: LaneConnection) => void;
  onTogglePortGroup?: (port: PortDef) => void;
  onMoveDrag?: (pt: { x: number; y: number }) => void;
  onCancelDrag?: () => void;
}> = ({
  legs,
  connections,
  mode,
  greenSet,
  dragSource,
  dragPos,
  onStartDrag,
  onEndDrag,
  onDeleteConn,
  onToggleConn,
  onTogglePortGroup,
  onMoveDrag,
  onCancelDrag,
}) => {
  const portLookup = useMemo(() => {
    const map = new Map<string, PortDef>();
    for (const leg of legs) {
      for (const p of leg.inPorts) map.set(`in:${p.edgeId}:${p.dir}:${p.lane}`, p);
      for (const p of leg.outPorts) map.set(`out:${p.edgeId}:${p.dir}:${p.lane}`, p);
    }
    return map;
  }, [legs]);

  const toSvgPt = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 128,
      y: ((e.clientY - rect.top) / rect.height) * 120,
    };
  };

  return (
    <svg
      viewBox="0 0 128 120"
      className="w-full h-full select-none touch-none"
      onPointerMove={(e) => {
        if (dragSource && onMoveDrag) onMoveDrag(toSvgPt(e));
      }}
      onPointerUp={() => {
        if (dragSource && onCancelDrag) onCancelDrag();
      }}
    >
      {/* Background tile matching Trafficity panel */}
      <rect x="0" y="0" width="128" height="120" rx="6" fill="#f3f3ef" />

      {/* Outer road casings */}
      {legs.map((leg) => (
        <line
          key={`case_${leg.edge.id}`}
          x1="64"
          y1="60"
          x2={64 + leg.dirX * 84}
          y2={60 + leg.dirY * 84}
          stroke="#8d969c"
          strokeWidth={leg.roadWidth + 3}
          strokeLinecap="butt"
        />
      ))}
      <circle cx="64" cy="60" r={21} fill="#8d969c" />

      {/* Crisp white asphalt fill */}
      {legs.map((leg) => (
        <line
          key={`fill_${leg.edge.id}`}
          x1="64"
          y1="60"
          x2={64 + leg.dirX * 86}
          y2={60 + leg.dirY * 86}
          stroke="#ffffff"
          strokeWidth={leg.roadWidth}
          strokeLinecap="butt"
        />
      ))}
      <circle cx="64" cy="60" r={20} fill="#ffffff" />

      {/* Yellow center divider lines */}
      {legs.map((leg) => {
        if (leg.inPorts.length === 0 || leg.outPorts.length === 0) return null;
        const n = rightNormal(leg.dirX, leg.dirY);
        const shift = ((leg.outPorts.length - leg.inPorts.length) * 3.1);
        return (
          <line
            key={`div_${leg.edge.id}`}
            x1={64 + leg.dirX * 26 + n.x * shift}
            y1={60 + leg.dirY * 26 + n.y * shift}
            x2={64 + leg.dirX * 82 + n.x * shift}
            y2={60 + leg.dirY * 82 + n.y * shift}
            stroke="#f0d74a"
            strokeWidth="1.2"
          />
        );
      })}

      {/* Connection Bezier arrows */}
      {connections.map((c, idx) => {
        const pIn = portLookup.get(`in:${c.fromEdgeId}:${c.fromDir}:${c.fromLane}`);
        const pOut = portLookup.get(`out:${c.toEdgeId}:${c.toDir}:${c.toLane}`);
        if (!pIn || !pOut) return null;
        const isGreen = mode === 'connections' ? true : greenSet?.has(c.id) ?? false;
        const stroke =
          mode === 'connections'
            ? CONN_COLORS[idx % CONN_COLORS.length]
            : isGreen
            ? '#52b838'
            : '#d9483b';
        const opacity = mode === 'connections' ? 0.92 : isGreen ? 0.95 : 0.25;
        const d = `M ${pIn.x.toFixed(1)} ${pIn.y.toFixed(1)} Q 64 60 ${pOut.x.toFixed(1)} ${pOut.y.toFixed(1)}`;
        // Tiny arrowhead near pOut
        const ax = pOut.x - 64;
        const ay = pOut.y - 60;
        const al = Math.hypot(ax, ay) || 1;
        const ux = ax / al;
        const uy = ay / al;
        const headX = pOut.x - ux * 2;
        const headY = pOut.y - uy * 2;
        const px = -uy;
        const py = ux;
        const arrowPts = `${headX.toFixed(1)},${headY.toFixed(1)} ${(headX - ux * 6 + px * 3.2).toFixed(1)},${(headY - uy * 6 + py * 3.2).toFixed(1)} ${(headX - ux * 6 - px * 3.2).toFixed(1)},${(headY - uy * 6 - py * 3.2).toFixed(1)}`;

        return (
          <g
            key={c.id}
            style={{ cursor: 'pointer', opacity }}
            onContextMenu={(ev) => {
              ev.preventDefault();
              if (mode === 'connections' && onDeleteConn) onDeleteConn(c.id);
            }}
            onClick={(ev) => {
              ev.stopPropagation();
              if (mode === 'phase' && onToggleConn) onToggleConn(c);
            }}
          >
            {/* Fat invisible hit path */}
            <path d={d} stroke="transparent" strokeWidth="9" fill="none" />
            <path d={d} stroke={stroke} strokeWidth={isGreen || mode === 'connections' ? 2.4 : 1.7} fill="none" strokeLinecap="round" />
            <polygon points={arrowPts} fill={stroke} />
          </g>
        );
      })}

      {/* Dragging preview line inside Connections card */}
      {mode === 'connections' && dragSource && dragPos && (
        <path
          d={`M ${dragSource.x} ${dragSource.y} Q 64 60 ${dragPos.x} ${dragPos.y}`}
          stroke="#2563eb"
          strokeWidth="2.6"
          strokeDasharray="4 3"
          fill="none"
        />
      )}

      {/* Outgoing port target dots (visible during drag in Connections mode) */}
      {mode === 'connections' &&
        legs.map((leg) =>
          leg.outPorts.map((p) => (
            <circle
              key={p.key}
              cx={p.x}
              cy={p.y}
              r={dragSource ? 4.4 : 2.8}
              fill={dragSource ? '#dbeafe' : '#ffffff'}
              stroke={dragSource ? '#2563eb' : '#9aa3aa'}
              strokeWidth="1.4"
              style={{ cursor: dragSource ? 'crosshair' : 'default' }}
              onPointerUp={(ev) => {
                ev.stopPropagation();
                if (dragSource && onEndDrag) onEndDrag(p);
              }}
            />
          ))
        )}

      {/* Incoming port dots (drag source in Connections mode; clickable red/green toggle in Phase mode!) */}
      {legs.map((leg) =>
        leg.inPorts.map((p) => {
          const connsFromPort = connections.filter(
            (c) => c.fromEdgeId === p.edgeId && c.fromDir === p.dir && c.fromLane === p.lane
          );
          const anyGreen = connsFromPort.some((c) => greenSet?.has(c.id));
          const dotColor =
            mode === 'connections'
              ? '#1a1e21'
              : connsFromPort.length === 0
              ? '#9ca3af'
              : anyGreen
              ? '#52b838'
              : '#c63b2f';

          return (
            <circle
              key={p.key}
              cx={p.x}
              cy={p.y}
              r={mode === 'phase' ? 4.3 : 3.8}
              fill={dotColor}
              stroke="#ffffff"
              strokeWidth="1.4"
              style={{ cursor: mode === 'connections' ? 'grab' : 'pointer' }}
              onPointerDown={(ev) => {
                if (mode === 'connections' && onStartDrag) {
                  ev.stopPropagation();
                  onStartDrag(p);
                }
              }}
              onClick={(ev) => {
                if (mode === 'phase' && onTogglePortGroup) {
                  ev.stopPropagation();
                  onTogglePortGroup(p);
                }
              }}
            />
          );
        })
      )}
    </svg>
  );
};

export const SignalEditor: React.FC<SignalEditorProps> = ({
  net,
  nodeId,
  nodeMetrics,
  onUpdateNetwork,
  onJumpToPhase,
  onApplyUpgrade,
  onClose,
}) => {
  const node = net.nodes[nodeId];
  const [dragSource, setDragSource] = useState<PortDef | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const legs = useMemo(() => buildSchematic(net, nodeId), [net, nodeId]);

  if (!node) return null;
  const sig = ensureNodeSignalConfig(net, nodeId, false);
  const activePhaseIdx = nodeMetrics?.currentPhaseIndex ?? 0;
  const los = nodeMetrics?.los ?? 'A';
  const losStyle = LOS_STYLE[los];

  const handleControlChange = (ctrl: ControlType) => {
    onUpdateNetwork((draft) => {
      const n = draft.nodes[nodeId];
      if (!n) return;
      n.control = ctrl;
      if (ctrl === 'roundabout') {
        n.kind = 'roundabout';
        n.roundaboutRadius = n.roundaboutRadius ?? 38;
        n.roundaboutLanes = n.roundaboutLanes ?? 2;
      } else {
        if (n.kind === 'roundabout') n.kind = 'junction';
      }
      if (ctrl === 'signal') ensureNodeSignalConfig(draft, nodeId, false);
    });
  };

  const handleAddConnection = (from: PortDef, to: PortDef) => {
    onUpdateNetwork((draft) => {
      const n = draft.nodes[nodeId];
      if (!n) return;
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      const exists = cfg.connections.some(
        (c) =>
          c.fromEdgeId === from.edgeId &&
          c.fromDir === from.dir &&
          c.fromLane === from.lane &&
          c.toEdgeId === to.edgeId &&
          c.toDir === to.dir &&
          c.toLane === to.lane
      );
      if (exists) return;
      const enterDir = { x: -from.outX, y: -from.outY };
      const exitDir = { x: to.outX, y: to.outY };
      const turnType = from.edgeId === to.edgeId ? 'uturn' : classifyTurn(enterDir, exitDir);
      const conn: LaneConnection = {
        id: nextConnId(),
        fromEdgeId: from.edgeId,
        fromDir: from.dir,
        fromLane: from.lane,
        toEdgeId: to.edgeId,
        toDir: to.dir,
        toLane: to.lane,
        turnType,
      };
      cfg.connections.push(conn);
      if (cfg.phases.length > 0) {
        cfg.phases[0].greenConnectionIds.push(conn.id);
      }
    });
  };

  const handleDeleteConnection = (connId: string) => {
    onUpdateNetwork((draft) => {
      const cfg = draft.nodes[nodeId]?.signal;
      if (!cfg) return;
      cfg.connections = cfg.connections.filter((c) => c.id !== connId);
      for (const p of cfg.phases) {
        p.greenConnectionIds = p.greenConnectionIds.filter((id) => id !== connId);
      }
    });
  };

  const handleToggleConnInPhase = (phaseIdx: number, connId: string) => {
    onUpdateNetwork((draft) => {
      const cfg = draft.nodes[nodeId]?.signal;
      const phase = cfg?.phases[phaseIdx];
      if (!phase) return;
      const idx = phase.greenConnectionIds.indexOf(connId);
      if (idx >= 0) phase.greenConnectionIds.splice(idx, 1);
      else phase.greenConnectionIds.push(connId);
    }, false);
  };

  const handleTogglePortInPhase = (phaseIdx: number, port: PortDef) => {
    onUpdateNetwork((draft) => {
      const cfg = draft.nodes[nodeId]?.signal;
      const phase = cfg?.phases[phaseIdx];
      if (!cfg || !phase) return;
      const portConns = cfg.connections.filter(
        (c) => c.fromEdgeId === port.edgeId && c.fromDir === port.dir && c.fromLane === port.lane
      );
      const anyGreen = portConns.some((c) => phase.greenConnectionIds.includes(c.id));
      if (anyGreen) {
        const drop = new Set(portConns.map((c) => c.id));
        phase.greenConnectionIds = phase.greenConnectionIds.filter((id) => !drop.has(id));
      } else {
        for (const c of portConns) {
          if (!phase.greenConnectionIds.includes(c.id)) phase.greenConnectionIds.push(c.id);
        }
      }
    }, false);
  };

  const handleChangeDuration = (phaseIdx: number, delta: number) => {
    onUpdateNetwork((draft) => {
      const phase = draft.nodes[nodeId]?.signal?.phases[phaseIdx];
      if (!phase) return;
      phase.duration = Math.max(4, Math.min(90, phase.duration + delta));
    }, false);
  };

  const handleMovePhase = (phaseIdx: number, dir: -1 | 1) => {
    onUpdateNetwork((draft) => {
      const phases = draft.nodes[nodeId]?.signal?.phases;
      if (!phases) return;
      const target = phaseIdx + dir;
      if (target < 0 || target >= phases.length) return;
      const tmp = phases[phaseIdx];
      phases[phaseIdx] = phases[target];
      phases[target] = tmp;
    });
  };

  const handleDeletePhase = (phaseIdx: number) => {
    onUpdateNetwork((draft) => {
      const phases = draft.nodes[nodeId]?.signal?.phases;
      if (!phases || phases.length <= 1) return;
      phases.splice(phaseIdx, 1);
    });
  };

  const handleAddPhase = () => {
    onUpdateNetwork((draft) => {
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      cfg.phases.push({
        id: nextPhaseId(),
        duration: 10,
        yellowDuration: 3,
        greenConnectionIds: [],
      });
    });
  };

  const handleAutoOptimize = () => {
    onUpdateNetwork((draft) => {
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      cfg.phases = generateSmartPhases(
        draft,
        nodeId,
        cfg.connections,
        nodeMetrics?.phaseGreenCounts
      );
    });
  };

  const handleResetConnections = () => {
    onUpdateNetwork((draft) => {
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      cfg.connections = generateDefaultConnections(draft, nodeId);
      cfg.phases = generateSmartPhases(draft, nodeId, cfg.connections);
    });
  };

  const handleSplitLeftTurns = () => {
    onUpdateNetwork((draft) => {
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      cfg.phases = buildSplitLeftTurnPhases(draft, nodeId, cfg.connections);
    });
  };

  const handleAddPedPhase = () => {
    onUpdateNetwork((draft) => {
      const cfg = ensureNodeSignalConfig(draft, nodeId, false);
      cfg.phases.push({
        id: nextPhaseId(),
        duration: 12,
        yellowDuration: 2,
        allRedDuration: 2,
        pedestrianOnly: true,
        label: 'فاز عابر پیاده',
        greenConnectionIds: [],
      });
    });
  };

  const handleToggleTurnTypeInPhase = (phaseIdx: number, types: Array<'straight' | 'left' | 'uturn' | 'right'>) => {
    onUpdateNetwork((draft) => {
      const cfg = draft.nodes[nodeId]?.signal;
      const phase = cfg?.phases[phaseIdx];
      if (!cfg || !phase) return;
      phase.pedestrianOnly = false;
      const targetIds = cfg.connections.filter((c) => types.includes(c.turnType)).map((c) => c.id);
      const anyOn = targetIds.some((id) => phase.greenConnectionIds.includes(id));
      if (anyOn) {
        const drop = new Set(targetIds);
        phase.greenConnectionIds = phase.greenConnectionIds.filter((id) => !drop.has(id));
      } else {
        for (const id of targetIds) {
          if (!phase.greenConnectionIds.includes(id)) phase.greenConnectionIds.push(id);
        }
      }
    });
  };

  const handleChangeAllRed = (phaseIdx: number, delta: number) => {
    onUpdateNetwork((draft) => {
      const phase = draft.nodes[nodeId]?.signal?.phases[phaseIdx];
      if (!phase) return;
      phase.allRedDuration = Math.max(0, Math.min(6, (phase.allRedDuration ?? 0) + delta));
    }, false);
  };

  const handleSyncGreenWave = (speedKmh = 50) => {
    onUpdateNetwork((draft) => {
      computeGreenWaveOffsets(draft, nodeId, speedKmh);
    });
  };

  const signalActive = isNodeSignalized(node);
  const totalCycleSec = getTotalCycleDuration(sig);

  return (
    <div className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-30 w-[min(96vw,1080px)] rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-hud overflow-hidden">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-black/5 bg-[#fafaf7]">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#5bc13d]" />
            <input
              type="text"
              value={node.label ?? ''}
              placeholder="نام تقاطع..."
              onChange={(e) => {
                const val = e.target.value;
                onUpdateNetwork((d) => {
                  if (d.nodes[nodeId]) d.nodes[nodeId].label = val;
                }, false);
              }}
              className="text-sm font-bold text-[#1a1e21] bg-transparent border-b border-transparent focus:border-[#5bc13d] outline-none w-44"
            />
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${losStyle.bg} ${losStyle.text} ${losStyle.border}`}
          >
            LOS {los}
          </span>
          <span className="text-[11px] text-neutral-500 tabular-nums">
            صف: <strong className="text-neutral-800">{nodeMetrics?.queueCount ?? 0}</strong> خودرو · تأخیر:{' '}
            <strong className="text-neutral-800">{nodeMetrics?.avgDelaySec ?? 0}s</strong>
          </span>
        </div>

        {/* Control mode switcher & quick geometric upgrade buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'signal', label: 'چراغدار' },
              { id: 'roundabout', label: 'میدان' },
              { id: 'yield', label: 'حق تقدم' },
              { id: 'none', label: 'آزاد' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => handleControlChange(m.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                node.control === m.id
                  ? 'bg-[#1a1e21] text-white'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {m.label}
            </button>
          ))}
          {node.control === 'roundabout' && (
            <button
              onClick={() =>
                onUpdateNetwork((d) => {
                  const rn = d.nodes[nodeId];
                  if (!rn) return;
                  rn.roundaboutMetered = !rn.roundaboutMetered;
                  if (rn.roundaboutMetered) ensureNodeSignalConfig(d, nodeId, false);
                })
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                node.roundaboutMetered
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
              title="فعال/غیرفعال کردن چراغ‌های ورودی میدان (Signalized Roundabout)"
            >
              {node.roundaboutMetered ? '🚦 میدان چراغ‌دار: فعال' : '🚦 چراغ‌دار کردن میدان'}
            </button>
          )}

          <div className="h-4 w-px bg-neutral-200 mx-1" />

          <button
            onClick={() => onApplyUpgrade('roundabout', nodeId)}
            title="تبدیل به میدان"
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 transition"
          >
            <CircleDot className="w-3.5 h-3.5" />
            میدان
          </button>
          <button
            onClick={() => onApplyUpgrade('diamond', nodeId)}
            title="تبدیل به روگذر الماسی"
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200 transition"
          >
            <GitBranch className="w-3.5 h-3.5" />
            روگذر الماسی
          </button>
          <button
            onClick={() => onApplyUpgrade('stack', nodeId)}
            title="تبدیل به تقاطع چهارسطحی"
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-violet-50 text-violet-800 hover:bg-violet-100 border border-violet-200 transition"
          >
            <Layers className="w-3.5 h-3.5" />
            چهارسطحی
          </button>

          <button
            onClick={onClose}
            className="mr-1 p-1 rounded-lg text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Trafficity-Style Cards Row */}
      <div className="flex items-stretch gap-3 px-4 py-3 overflow-x-auto studio-scroll">
        {/* Card 1: CONNECTIONS (drag-to-add, right-click to delete!) */}
        <div className="shrink-0 w-[166px] flex flex-col">
          <div className="text-[11px] font-extrabold tracking-wide text-neutral-500 text-center pb-1.5">
            اتصالات لاین
          </div>
          <div className="w-[166px] h-[152px] rounded-xl border border-neutral-200 bg-[#f3f3ef] p-1 overflow-hidden">
            <IntersectionMiniSvg
              legs={legs}
              connections={sig.connections}
              mode="connections"
              dragSource={dragSource}
              dragPos={dragPos}
              onStartDrag={(p) => {
                setDragSource(p);
                setDragPos({ x: p.x, y: p.y });
              }}
              onMoveDrag={(pt) => setDragPos(pt)}
              onEndDrag={(p) => {
                if (dragSource) handleAddConnection(dragSource, p);
                setDragSource(null);
                setDragPos(null);
              }}
              onCancelDrag={() => {
                setDragSource(null);
                setDragPos(null);
              }}
              onDeleteConn={handleDeleteConnection}
            />
          </div>
          <div className="flex items-center justify-between pt-1.5 text-[10px] text-neutral-500">
            <span>بکشید: اتصال · راست‌کلیک: حذف</span>
            <button
              onClick={handleResetConnections}
              title="بازنشانی اتصالات پیش‌فرض"
              className="p-0.5 rounded hover:bg-neutral-100 text-neutral-500 hover:text-neutral-900"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Vertical divider matching Trafficity frame */}
        <div className="w-px bg-neutral-200 shrink-0 my-1" />

        {/* Phase Cards (both intersections AND metered roundabouts!) */}
        {signalActive ? (
          <>
            {sig.phases.map((phase, idx) => {
              const isCurrent = idx === activePhaseIdx % Math.max(1, sig.phases.length);
              const greenSet = new Set(phase.pedestrianOnly ? [] : phase.greenConnectionIds);
              const pTitle = phase.label ? phase.label : `فاز ${idx + 1}`;
              return (
                <div key={phase.id} className="shrink-0 w-[176px] flex flex-col">
                  <button
                    onClick={() => onJumpToPhase(nodeId, idx)}
                    className={`text-[10.5px] font-extrabold text-center py-1 px-1 truncate rounded-t-xl transition ${
                      isCurrent
                        ? phase.pedestrianOnly
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#66c03b] text-white'
                        : phase.pedestrianOnly
                        ? 'bg-sky-50 text-sky-800 hover:bg-sky-100'
                        : 'bg-transparent text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    {isCurrent
                      ? `${pTitle} (${Math.ceil(nodeMetrics?.phaseTimeLeft ?? phase.duration)}s)`
                      : pTitle}
                  </button>
                  <div
                    className={`w-[176px] h-[142px] p-1 overflow-hidden border-2 ${
                      isCurrent
                        ? phase.pedestrianOnly
                          ? 'border-sky-600 rounded-b-xl bg-sky-50/70'
                          : 'border-[#66c03b] rounded-b-xl bg-[#eef8e8]'
                        : 'border-neutral-200 rounded-xl bg-[#f3f3ef]'
                    }`}
                  >
                    {phase.pedestrianOnly ? (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-sky-900">
                        <span className="text-2xl">🚶</span>
                        <span className="text-[11px] font-extrabold">همه خودروها قرمز</span>
                        <span className="text-[9.5px] text-sky-700">عبور ایمن عابرین</span>
                      </div>
                    ) : (
                      <IntersectionMiniSvg
                        legs={legs}
                        connections={sig.connections}
                        mode="phase"
                        greenSet={greenSet}
                        onToggleConn={(c) => handleToggleConnInPhase(idx, c.id)}
                        onTogglePortGroup={(p) => handleTogglePortInPhase(idx, p)}
                      />
                    )}
                  </div>
                  {/* Quick per-movement toggle pills: straight vs protected left-turn vs right! */}
                  {!phase.pedestrianOnly && (
                    <div className="grid grid-cols-3 gap-0.5 pt-1 text-[9px] font-bold">
                      <button
                        onClick={() => handleToggleTurnTypeInPhase(idx, ['straight'])}
                        className="py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                        title="روشن/خاموش کردن همه حرکات مستقیم"
                      >
                        ↑ مستقیم
                      </button>
                      <button
                        onClick={() => handleToggleTurnTypeInPhase(idx, ['left', 'uturn'])}
                        className="py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200"
                        title="روشن/خاموش کردن همه چپ‌گردها و دوربرگردان‌ها"
                      >
                        ↰ چپ‌گرد
                      </button>
                      <button
                        onClick={() => handleToggleTurnTypeInPhase(idx, ['right'])}
                        className="py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200"
                        title="روشن/خاموش کردن همه راست‌گردها"
                      >
                        ↱ راست
                      </button>
                    </div>
                  )}
                  {/* Phase Footer Controls: reorder, delete, green & all-red steppers */}
                  <div className="flex items-center justify-between pt-1 px-0.5 text-[10px] text-neutral-600">
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => handleMovePhase(idx, -1)}
                        disabled={idx === 0}
                        className="p-0.5 rounded hover:bg-neutral-100 disabled:opacity-30"
                        title="جابه‌جایی به راست"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => handleMovePhase(idx, 1)}
                        disabled={idx === sig.phases.length - 1}
                        className="p-0.5 rounded hover:bg-neutral-100 disabled:opacity-30"
                        title="جابه‌جایی به چپ"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => handleDeletePhase(idx)}
                        disabled={sig.phases.length <= 1}
                        className="p-0.5 rounded hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                        title="حذف فاز"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1" dir="ltr">
                      <div className="flex items-center gap-0.5 bg-neutral-100 rounded px-1 py-0.5 tabular-nums" title="مدت سبز">
                        <button onClick={() => handleChangeDuration(idx, -2)} className="w-3.5 h-3.5 font-bold">-</button>
                        <span className="font-bold text-[#1a1e21] min-w-[22px] text-center">{phase.duration}s</span>
                        <button onClick={() => handleChangeDuration(idx, 2)} className="w-3.5 h-3.5 font-bold">+</button>
                      </div>
                      <div className="flex items-center gap-0.5 bg-rose-50 border border-rose-200 rounded px-1 py-0.5 tabular-nums" title="زمان تمام‌قرمز تخلیه (All-Red)">
                        <button onClick={() => handleChangeAllRed(idx, -1)} className="w-3 h-3 font-bold text-rose-700">-</button>
                        <span className="font-bold text-rose-800 min-w-[16px] text-center">{phase.allRedDuration ?? 0}</span>
                        <button onClick={() => handleChangeAllRed(idx, 1)} className="w-3 h-3 font-bold text-rose-700">+</button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Add Phase & Smart Tools Column */}
            <div className="shrink-0 w-[150px] flex flex-col justify-center gap-1.5 pt-5 pb-3">
              <button
                onClick={handleAddPhase}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl border-2 border-dashed border-neutral-300 text-neutral-600 hover:border-[#66c03b] hover:text-[#418c22] hover:bg-emerald-50/40 text-[10.5px] font-bold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                افزودن فاز
              </button>
              <button
                onClick={handleSplitLeftTurns}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-amber-600 text-white text-[10px] font-bold hover:bg-amber-700 transition"
                title="تفکیک خودکار چراغ مستقیم از چپ‌گرد در تمام محورها"
              >
                ↱ تفکیک مستقیم و چپ‌گرد
              </button>
              <button
                onClick={handleAddPedPhase}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-sky-600 text-white text-[10px] font-bold hover:bg-sky-700 transition"
                title="افزودن فاز اختصاصی عبور عابر پیاده (همه خودروها قرمز)"
              >
                🚶 + فاز عابر پیاده
              </button>
              <button
                onClick={handleAutoOptimize}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-neutral-900 text-white text-[10px] font-semibold hover:bg-neutral-800 transition"
              >
                <Sparkles className="w-3.5 h-3.5" />
                بهینه‌سازی خودکار
              </button>
              <button
                onClick={() =>
                  onUpdateNetwork((d) => {
                    const cfg = ensureNodeSignalConfig(d, nodeId, false);
                    cfg.adaptive = !cfg.adaptive;
                  })
                }
                className={`flex items-center justify-center gap-1 py-1 rounded-xl text-[10px] font-semibold border transition ${
                  sig.adaptive
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                <Zap className="w-3 h-3" />
                {sig.adaptive ? 'تطبیقی: فعال' : 'تطبیقی هوشمند'}
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col justify-center gap-3 px-4 py-2 text-xs text-neutral-600">
            <div className="font-bold text-neutral-800 text-sm">
              {node.control === 'roundabout'
                ? 'میدان با اولویت حرکت دورانی (پادساعتگرد)'
                : node.control === 'yield'
                ? 'تقاطع با حق تقدم / مثلث ایست'
                : 'تقاطع بدون چراغ / جریان آزاد'}
            </div>
            <p className="leading-relaxed">
              {node.control === 'roundabout'
                ? 'خودروهای داخل حلقه میدان حق تقدم دارند. می‌توانید شعاع میدان یا تعداد لاین دورانی را تنظیم کنید، یا در صورت ترافیک سنگین آن را چراغدار یا روگذر کنید.'
                : 'برای مدیریت دقیق فازهای سبز و قرمز، حالت تقاطع را به «چراغدار» تغییر دهید.'}
            </p>
            {node.control === 'roundabout' && (
              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="flex items-center gap-2">
                  <span className="font-semibold text-neutral-700">شعاع میدان:</span>
                  <input
                    type="range"
                    min={26}
                    max={68}
                    step={2}
                    value={node.roundaboutRadius ?? 38}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateNetwork((d) => {
                        if (d.nodes[nodeId]) d.nodes[nodeId].roundaboutRadius = val;
                      }, false);
                    }}
                    className="studio-range w-28"
                  />
                  <span className="tabular-nums font-bold">{node.roundaboutRadius ?? 38}m</span>
                </label>
                <label className="flex items-center gap-2">
                  <span className="font-semibold text-neutral-700">لاین دورانی:</span>
                  <select
                    value={node.roundaboutLanes ?? 2}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateNetwork((d) => {
                        if (d.nodes[nodeId]) d.nodes[nodeId].roundaboutLanes = val;
                      });
                    }}
                    className="rounded-lg border border-neutral-200 px-2 py-1 text-xs font-bold bg-white"
                  >
                    <option value={1}>۱ لاین</option>
                    <option value={2}>۲ لاین</option>
                    <option value={3}>۳ لاین</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      {signalActive && (
        <div className="px-4 py-2 bg-[#fafaf7] border-t border-black/5 text-[10.5px] text-neutral-600 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <label className="flex items-center gap-1.5 font-semibold text-neutral-700">
              <span>آفست همزمانی (Offset):</span>
              <input
                type="range"
                min={0}
                max={Math.max(5, Math.round(totalCycleSec))}
                step={1}
                value={Math.round(sig.cycleOffset ?? 0)}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onUpdateNetwork((d) => {
                    const cfg = ensureNodeSignalConfig(d, nodeId, false);
                    cfg.cycleOffset = v;
                  }, false);
                }}
                className="w-24 accent-emerald-600"
              />
              <span className="tabular-nums font-extrabold text-emerald-800 min-w-[26px]" dir="ltr">
                {Math.round(sig.cycleOffset ?? 0)}s
              </span>
            </label>
            <button
              onClick={() => handleSyncGreenWave(50)}
              className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
              title="محاسبه خودکار آفست همه چراغ‌های متصل برای حرکت روان با سرعت ۵۰ km/h"
            >
              🌊 موج سبز خودکار (۵۰ km/h)
            </button>
          </div>
          <span className="tabular-nums">
            مجموع سیکل (سبز + زرد + تمام‌قرمز):{' '}
            <strong className="text-neutral-900">{Math.round(totalCycleSec)}s</strong>
          </span>
        </div>
      )}
    </div>
  );
};
