import React, { useEffect, useId, useRef, useState } from 'react';
import { beginDemoTrace, advanceDemoTrace, backDemoTrace, demoPacketProgress, type DemoTrace } from '../sim/workflowTraceDemo';
import { selectWorkflowNode, movedPastClickThreshold, nodesInsideSelection } from '../sim/workflowSelection';
import { moveDemoGroup } from '../sim/workflowGroupsDemo';
import { workflowShortcutKey } from '../sim/workflowShortcuts';
import { WorkflowUnitPickerDemo } from './WorkflowUnitPickerDemo';
import { WorkflowQuickAddDemo } from './WorkflowQuickAddDemo';
import { boardEdgeGeometry, boardAttachmentOffsets, boardPortPoint, nearestBoardPort, BOARD_PORTS, type BoardPort } from '../sim/workflowBoardGeometry';
import type { WorkflowDraft, DemoStageForm, DemoAttachment } from '../sim/workflowBuilderDemo';

type Point = { x: number; y: number };
const W = 1200, H = 900, NW = 180, NH = 90;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40';
function boundary(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return a;
  const t = Math.min(dx ? (NW / 2 + 3) / Math.abs(dx) : Infinity, dy ? (NH / 2 + 3) / Math.abs(dy) : Infinity, 1);
  return { x: b.x - dx * t, y: b.y - dy * t };
}
function curve(a: Point, b: Point) {
  const bend = clamp(Math.abs(b.x - a.x) * .45, 70, 220);
  const dir = b.x >= a.x ? 1 : -1;
  return `M ${a.x} ${a.y} C ${a.x + bend * dir} ${a.y}, ${b.x - bend * dir} ${b.y}, ${b.x} ${b.y}`;
}
export function WorkflowBoardDemo({ draft, onEdit, onEndpoints, onEditEdge, onDeleteEdge, onQuickAdd, onDeleteNode, onMovePositions, onCopyNodes, onEdgeRoute, onMoveGroup, onCreateGroup, onAssignGroup, onRemoveGroup }: { draft: WorkflowDraft; onEdit: (id: string) => void; onEndpoints: (from: string, to: string, fromPort?: BoardPort, toPort?: BoardPort) => void; onEditEdge: (index: number) => void; onDeleteEdge: (index: number) => void; onQuickAdd: (title: string, role: string, position: Point, groupId?: string) => string | null; onDeleteNode: (id: string) => void; onMovePositions: (positions: Record<string, Point>) => void; onCopyNodes: (items: { name: string; role: string; form?: DemoStageForm; attachment?: DemoAttachment; position: Point }[]) => string[]; onEdgeRoute: (index: number, offset: number) => void; onMoveGroup: (id: string, dx: number, dy: number) => void; onCreateGroup: (unit: { id: string; name: string }, point: Point) => void; onAssignGroup: (id: string, groupId: string | null) => void; onRemoveGroup: (id: string) => void }) {
  const [groupPreview, setGroupPreview] = useState<WorkflowDraft | null>(null);
  const suppressGroupClick = useRef(false);
  const groupDrag = useRef<{ id: string; x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [previewPositions, setPreviewPositions] = useState<Record<string, Point>>({});
  const previewPositionsRef = useRef<Record<string, Point>>({});
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);
  const marqueeRef = useRef<{ pointerId: number; start: Point; end: Point; startClient: Point } | null>(null);
  const [marquee, setMarquee] = useState<{ start: Point; end: Point } | null>(null);
  const [routePreview, setRoutePreview] = useState<{ index: number; offset: number } | null>(null);
  const routeDrag = useRef<{ index: number; start: Point; offset: number; horizontal: boolean } | null>(null);
  const [trace, setTrace] = useState<DemoTrace | null>(null);
  const [pendingFlow, setPendingFlow] = useState<{ index: number; next: DemoTrace; duration: number } | null>(null);
  const [flowPaused, setFlowPaused] = useState(false);
  const [flowProgress, setFlowProgress] = useState(0);
  const progressRef = useRef(0);
  const flowPath = useRef<SVGPathElement | null>(null);
  const [flowAnimation, setFlowAnimation] = useState(true);
  const [flowDuration, setFlowDuration] = useState(2);
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { const query = window.matchMedia('(prefers-reduced-motion: reduce)'); const update = () => setReducedMotion(query.matches); query.addEventListener('change', update); return () => query.removeEventListener('change', update); }, []);
  useEffect(() => {
    if (!pendingFlow) return;
    if (reducedMotion) { setTrace(pendingFlow.next); setPendingFlow(null); setFlowPaused(false); return; }
    if (flowPaused) return;
    let frame = 0, previous: number | null = null;
    const tick = (now: number) => {
      if (previous !== null) progressRef.current = Math.min(1, progressRef.current + (now - previous) / (pendingFlow.duration * 1000));
      previous = now; setFlowProgress(progressRef.current);
      if (progressRef.current >= 1) { setTrace(pendingFlow.next); setPendingFlow(null); setFlowPaused(false); }
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [pendingFlow, flowPaused, reducedMotion]);
  const stopFlow = () => { setPendingFlow(null); setFlowPaused(false); progressRef.current = 0; setFlowProgress(0); };
  const startFlow = (index: number) => {
    if (!trace || pendingFlow) return;
    const next = advanceDemoTrace(draft, trace, index);
    if (next === trace) return;
    const edge = draft.edges[index];
    const hidden = boardEdgeGeometry(center(edge.from), center(edge.to), NW, NH, edge.fromPort, edge.toPort).overlap;
    if (!flowAnimation || reducedMotion || hidden) { setTrace(next); return; }
    progressRef.current = 0; setFlowProgress(0); setFlowPaused(false); setPendingFlow({ index, next, duration: flowDuration });
  };
  const clipboard = useRef<{ name: string; role: string; form?: DemoStageForm; attachment?: DemoAttachment; position: Point }[]>([]);
  const [clipboardCount, setClipboardCount] = useState(0);
  const [mode, setMode] = useState<'edit' | 'source' | 'target'>('edit');
  const [menu, setMenu] = useState<{ x: number; y: number; point: Point; groupId?: string } | null>(null);
  const [unitPicker, setUnitPicker] = useState<Point | null>(null);
  const [quick, setQuick] = useState<{ kind: 'stage' | 'role' | 'person'; point: Point; groupId?: string } | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longStart = useRef<Point | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null);
  const [nodeMenu, setNodeMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [edgeMenu, setEdgeMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [hoveredNode, setHoveredNode] = useState('');
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [source, setSource] = useState(''); const [focusId, setFocusId] = useState(''); const [notice, setNotice] = useState('');
  const [zoom, setZoom] = useState(1); const zoomRef = useRef(1);
  const viewport = useRef<HTMLDivElement>(null); const canvas = useRef<HTMLDivElement>(null);
  const pan = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; zoom: number; worldX: number; worldY: number } | null>(null);
  const touchGesture = useRef(false);
  const pointer = useRef<{ id: string; startX: number; startY: number; origins: Record<string, Point>; moved: boolean } | null>(null);
  const suppressClick = useRef(false); const connector = useRef<{ id: string; port: BoardPort } | null>(null); const [preview, setPreview] = useState<{ from: string; fromPort: BoardPort; point: Point; target: { id: string; port: BoardPort; point: Point } | null } | null>(null);
  const marker = useId().replace(/:/g, '');
  useEffect(() => { setSelectedEdge(null); setEdgeMenu(null); setTrace(null); stopFlow(); }, [draft.edges]);
  useEffect(() => { setTrace(null); stopFlow(); }, [draft.nodes]);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);
  useEffect(() => {
    if (!menu && !nodeMenu && !edgeMenu) return;
    const closeOutside = (e: PointerEvent) => { const target = e.target; if (!(target instanceof Element) || !target.closest('[data-board-popup]')) { setMenu(null); setNodeMenu(null); setEdgeMenu(null); } };
    const escape = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); setMenu(null); setNodeMenu(null); setEdgeMenu(null); viewport.current?.focus({ preventScroll: true }); };
    document.addEventListener('pointerdown', closeOutside, true); document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', closeOutside, true); document.removeEventListener('keydown', escape, true); };
  }, [menu, nodeMenu, edgeMenu]);
  const visualDraft = groupPreview ?? draft;
  const location = (id: string): Point => previewPositions[id] ?? visualDraft.positions?.[id] ?? { x: 50 + (draft.nodes.findIndex(n => n.id === id) % 4) * 260, y: 100 + Math.floor(draft.nodes.findIndex(n => n.id === id) / 4) * 220 };
  const center = (id: string) => { const p = location(id); return { x: p.x + NW / 2, y: p.y + NH / 2 }; };
  const attachments = boardAttachmentOffsets(draft.edges.map(e => {
    const geometry = boardEdgeGeometry(center(e.from), center(e.to), NW, NH, e.fromPort, e.toPort);
    return { from: e.from, to: e.to, startPort: geometry.startPort ?? e.fromPort ?? 'right', endPort: geometry.endPort ?? e.toPort ?? 'left' };
  }), NW, NH);
  const overlaps = draft.edges.some(e => draft.nodes.some(n => n.id === e.from) && draft.nodes.some(n => n.id === e.to) && boardEdgeGeometry(center(e.from), center(e.to), NW, NH).overlap);
  const active = draft.nodes.some(n => n.id === focusId) ? focusId : (draft.nodes[0]?.id ?? '');
  const move = (id: string, p: Point) => onMovePositions({ [id]: { x: clamp(p.x, 0, W - NW), y: clamp(p.y, 0, H - NH) } });
  const validSelection = selectedNodes.filter(id => draft.nodes.some(n => n.id === id));
  const copy = () => { clipboard.current = draft.nodes.filter(n => validSelection.includes(n.id)).map(n => ({ name: n.name, role: n.role, form: n.form, attachment: n.attachment, position: location(n.id) })); setClipboardCount(clipboard.current.length); setNotice(clipboard.current.length ? 'مرحله‌ها برای کپی آماده شدند؛ اتصال‌ها کپی نمی‌شوند.' : 'ابتدا مرحله‌ای انتخاب کنید.'); };
  const paste = () => { if (!clipboard.current.length) return; const items = clipboard.current.map(n => ({ ...n, position: { x: clamp(n.position.x + 35, 0, W - NW), y: clamp(n.position.y + 35, 0, H - NH) } })); const ids = onCopyNodes(items); setSelectedNodes(ids); if (ids.length) setNotice('مرحله‌های ساختگی کپی شدند؛ اتصال‌ها و عضویت گروه کپی نشده‌اند.'); };
  function zoomAt(next: number, clientX?: number, clientY?: number) {
    const el = viewport.current; if (!el) return;
    const z = clamp(next, .5, 2); const rect = el.getBoundingClientRect();
    const x = clientX === undefined ? el.clientWidth / 2 : clientX - rect.left;
    const y = clientY === undefined ? el.clientHeight / 2 : clientY - rect.top;
    const worldX = (el.scrollLeft + x) / zoomRef.current, worldY = (el.scrollTop + y) / zoomRef.current;
    zoomRef.current = z; setZoom(z);
    requestAnimationFrame(() => { el.scrollLeft = worldX * z - x; el.scrollTop = worldY * z - y; });
  }
  useEffect(() => {
    const el = viewport.current; if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, []);
  const choose = (id: string) => {
    setSelectedEdge(null); setFocusId(id);
    if (mode === 'edit') { setSelectedNodes([id]); setNotice('مرحله انتخاب شد؛ برای ویرایش دوبار کلیک کنید یا دکمه ویرایش را بزنید.'); return; }
    if (mode === 'source') { setSource(id); setMode('target'); setNotice('اکنون مرحله مقصد را انتخاب کنید.'); return; }
    if (!draft.nodes.some(n => n.id === source)) { setSource(''); setMode('source'); setNotice('مبدأ دیگر موجود نیست؛ مبدأ را دوباره انتخاب کنید.'); return; }
    if (id === source) { setNotice('مقصد باید با مبدأ متفاوت باشد.'); return; }
    onEndpoints(source, id); setMode('edit'); setSource(''); setNotice('مسیر را در پنجره بازشده تکمیل کنید.');
  };
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (mode !== 'edit' || e.button !== 0) return;
    const ids = validSelection.includes(id) ? validSelection : [id]; const origins = Object.fromEntries(ids.map(nodeId => [nodeId, location(nodeId)])); pointer.current = { id, startX: e.clientX, startY: e.clientY, origins, moved: false }; e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = pointer.current; if (!p || p.id !== e.currentTarget.dataset.node) return;
    const dx = e.clientX - p.startX, dy = e.clientY - p.startY;
    if (movedPastClickThreshold(dx, dy)) p.moved = true;
    if (p.moved) { const entries = Object.entries(p.origins); const deltaX = clamp(dx / zoomRef.current, Math.max(...entries.map(([, a]) => -a.x)), Math.min(...entries.map(([, a]) => W - NW - a.x))); const deltaY = clamp(dy / zoomRef.current, Math.max(...entries.map(([, a]) => -a.y)), Math.min(...entries.map(([, a]) => H - NH - a.y))); const updates = Object.fromEntries(entries.map(([id, a]) => [id, { x: a.x + deltaX, y: a.y + deltaY }])); previewPositionsRef.current = updates; setPreviewPositions(updates); }
  };
  const finish = (e: React.PointerEvent<HTMLButtonElement>) => { const p = pointer.current; if (!p) return; suppressClick.current = p.moved; if (p.moved) { onMovePositions(previewPositionsRef.current); setFocusId(p.id); setNotice('جای مرحله‌ها تغییر کرد؛ می‌توانید بازگردانی کنید.'); } previewPositionsRef.current = {}; setPreviewPositions({}); pointer.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); };
  const worldPoint = (x: number, y: number) => { const r = canvas.current!.getBoundingClientRect(); return { x: (x - r.left) / zoomRef.current, y: (y - r.top) / zoomRef.current }; };
  const groupBounds = (id: string) => {
    const group = visualDraft.groups?.find(g => g.id === id); if (!group) return null;
    const members = visualDraft.nodes.filter(n => n.groupId === id).map(n => location(n.id));
    return members.length ? { left: Math.max(0, Math.min(...members.map(p => p.x)) - 16), top: Math.max(0, Math.min(...members.map(p => p.y)) - 48), right: Math.min(W, Math.max(...members.map(p => p.x + NW)) + 16), bottom: Math.min(H, Math.max(...members.map(p => p.y + NH)) + 16) } : { left: group.x, top: group.y, right: group.x + 200, bottom: group.y + 120 };
  };
  const openMenu = (clientX: number, clientY: number, forcedGroupId?: string) => { if (!canvas.current) return; const point = worldPoint(clientX, clientY); const groupId = forcedGroupId ?? [...(visualDraft.groups ?? [])].reverse().find(g => { const b = groupBounds(g.id); return b && point.x >= b.left && point.x <= b.right && point.y >= b.top && point.y <= b.bottom; })?.id; setMenu({ x: clamp(clientX, 8, Math.max(8, window.innerWidth - 250)), y: clamp(clientY, 8, Math.max(8, window.innerHeight - 400)), point, groupId }); };
  const blankPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!(e.target instanceof HTMLElement && e.target.dataset.canvas === 'true') || (e.button !== 0 && e.button !== 2)) return;
    const el = e.currentTarget; el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId);
    if (e.pointerType !== 'touch' && e.button === 2) { pan.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false }; return; }
    if (e.button !== 0) return;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null;
        marqueeRef.current = null; setMarquee(null); touchGesture.current = true;
        const [a, b] = Array.from(touches.current.values()), r = el.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: zoomRef.current, worldX: (el.scrollLeft + mx) / zoomRef.current, worldY: (el.scrollTop + my) / zoomRef.current }; return;
      }
      if (touches.current.size > 1 || touchGesture.current) return;
      const x = e.clientX, y = e.clientY; longStart.current = { x, y };
      longPress.current = setTimeout(() => { marqueeRef.current = null; setMarquee(null); touchGesture.current = true; openMenu(x, y); }, 650);
    }
    const start = worldPoint(e.clientX, e.clientY); marqueeRef.current = { pointerId: e.pointerId, start, end: start, startClient: { x: e.clientX, y: e.clientY } }; setMarquee({ start, end: start });
  };
  const blankPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longStart.current && movedPastClickThreshold(e.clientX - longStart.current.x, e.clientY - longStart.current.y)) { if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null; }
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && touches.current.size === 2) {
      const [a, b] = Array.from(touches.current.values()), el = e.currentTarget, r = el.getBoundingClientRect(), p = pinch.current;
      const z = clamp(p.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, p.distance), .5, 2);
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      zoomRef.current = z; setZoom(z); requestAnimationFrame(() => { el.scrollLeft = p.worldX * z - mx; el.scrollTop = p.worldY * z - my; }); return;
    }
    if (marqueeRef.current?.pointerId === e.pointerId) { const end = worldPoint(e.clientX, e.clientY); marqueeRef.current.end = end; setMarquee({ start: marqueeRef.current.start, end }); return; }
    if (pan.current?.pointerId !== e.pointerId) return;
    if (movedPastClickThreshold(e.clientX - pan.current.x, e.clientY - pan.current.y)) pan.current.moved = true;
    if (pan.current.moved) { e.currentTarget.scrollLeft = pan.current.left - (e.clientX - pan.current.x); e.currentTarget.scrollTop = pan.current.top - (e.clientY - pan.current.y); }
  };
  const blankPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null;
    if (pan.current?.pointerId === e.pointerId) { if (!pan.current.moved) openMenu(e.clientX, e.clientY); pan.current = null; }
    const box = marqueeRef.current;
    if (box?.pointerId === e.pointerId && !touchGesture.current) {
      const end = worldPoint(e.clientX, e.clientY), moved = movedPastClickThreshold(e.clientX - box.startClient.x, e.clientY - box.startClient.y);
      const ids = moved ? nodesInsideSelection(box.start, end, draft.nodes.map(n => ({ id: n.id, ...location(n.id), width: NW, height: NH }))) : [];
      setSelectedNodes(ids); setSelectedEdge(null); setFocusId(''); setNotice(ids.length ? 'مرحله‌های برخوردکرده با کادر انتخاب شدند.' : moved ? 'هیچ مرحله‌ای با کادر برخورد نکرد.' : 'انتخاب لغو شد.');
      marqueeRef.current = null; setMarquee(null);
    }
    touches.current.delete(e.pointerId); if (!touches.current.size) { pinch.current = null; touchGesture.current = false; }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const blankPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPress.current) clearTimeout(longPress.current); longPress.current = null; longStart.current = null;
    if (marqueeRef.current?.pointerId === e.pointerId) { marqueeRef.current = null; setMarquee(null); }
    if (pan.current?.pointerId === e.pointerId) pan.current = null;
    touches.current.delete(e.pointerId); if (!touches.current.size) { pinch.current = null; touchGesture.current = false; }
  };
  const showNode = (id: string) => { if (hoverTimer.current) clearTimeout(hoverTimer.current); setHoveredNode(id); };
  const hideNode = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => setHoveredNode(''), 180); };
  const deleteEdge = (index: number) => { if (!draft.edges[index]) return; onDeleteEdge(index); setSelectedEdge(null); setEdgeMenu(null); setNotice('اتصال فرضی حذف شد؛ برای بازگردانی از دکمه بازگردانی استفاده کنید.'); };
  const deleteNode = (id: string) => { if (draft.nodes[0]?.id === id || draft.nodes[draft.nodes.length - 1]?.id === id) { setNotice('مرحله آغاز و پایان در این نمونه قابل حذف نیست.'); return; } onDeleteNode(id); setNodeMenu(null); setFocusId(''); setNotice('مرحله و اتصال‌های آن حذف شدند؛ برای بازگردانی از دکمه بازگردانی استفاده کنید.'); };
  const positionButtons = [['بالا', 0, -25], ['پایین', 0, 25], ['راست', 25, 0], ['چپ', -25, 0]] as const;
  return <section className="space-y-2 rounded-xl border border-indigo-300 bg-indigo-50 p-3" aria-label="تخته طراحی فرایند فرضی" onKeyDown={e => { const el = e.target as HTMLElement; if (!e.currentTarget.contains(el) || el.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return; if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return; const key = workflowShortcutKey(e.code, e.key); if (key === 'a') { e.preventDefault(); setSelectedNodes(draft.nodes.map(n => n.id)); setNotice('همه مرحله‌های نمونه انتخاب شدند.'); } else if (key === 'c' && validSelection.length) { e.preventDefault(); copy(); } else if (key === 'v' && clipboard.current.length) { e.preventDefault(); paste(); } }}>
    <h4 className="font-extrabold">تخته طراحی نمونه</h4>
    <p>برای افزودن گروه یا مرحله، روی فضای خالی کلیک راست یا لمس طولانی کنید؛ داخل هر گروه فهرست همان واحد نمایش داده می‌شود. با کلیک روی عنوان گروه گزینه‌های آن باز می‌شوند. با کشیدن چپ روی فضای خالی انتخاب کنید؛ با کشیدن راست بوم را حرکت دهید. چرخ ماوس اندازه را تغییر می‌دهد. مرحله را با یک کلیک انتخاب، با دوبار کلیک ویرایش یا برای جابه‌جایی بکشید. با Ctrl و کلیک انتخاب را اضافه یا حذف کنید؛ کلیک روی فضای خالی انتخاب را لغو می‌کند. با لمس دو انگشت روی فضای خالی بوم را حرکت دهید یا اندازه را تغییر دهید. برای اتصال، نشانگر را روی مرحله ببرید و یکی از نقاط لبه را تا نزدیکی نقطه مقصد بکشید. اتصال انتخاب‌شده را می‌توانید با کلید حذف پاک کنید. برای تغییر رنگ یا انتخاب مسیر شکسته، اتصال را ویرایش کنید؛ سپس دستگیره آن را بکشید یا از کنترل پنجره استفاده کنید.</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={() => { const r = viewport.current?.getBoundingClientRect(); if (r) openMenu(r.left + Math.min(r.width / 2, 250), r.top + Math.min(r.height / 2, 200)); }}>افزودن روی بوم</button><button type="button" className={btn} aria-pressed={mode !== 'edit'} onClick={() => { setMode('source'); setSource(''); setNotice('مرحله مبدأ را انتخاب کنید.'); }}>انتخاب مبدأ و مقصد بدون کشیدن</button>{mode !== 'edit' && <button type="button" className={btn} onClick={() => { setMode('edit'); setSource(''); setNotice('انتخاب اتصال لغو شد.'); }}>لغو انتخاب اتصال</button>}<button type="button" className={btn} onClick={() => zoomAt(zoomRef.current * 1.2)}>بزرگ‌نمایی</button><button type="button" className={btn} onClick={() => zoomAt(zoomRef.current / 1.2)}>کوچک‌نمایی</button><button type="button" className={btn} onClick={() => zoomAt(1)}>اندازه اولیه</button><button type="button" className={btn} onClick={() => { const el = viewport.current; if (!el) return; const z = clamp(Math.min(el.clientWidth / W, el.clientHeight / H), .5, 2); zoomRef.current = z; setZoom(z); requestAnimationFrame(() => { el.scrollLeft = 0; el.scrollTop = 0; }); }}>نمایش کل</button><button type="button" className={btn} onClick={() => { const updates = Object.fromEntries(draft.nodes.map((n, i) => [n.id, { x: 50 + (i % 4) * 260, y: 100 + Math.floor(i / 4) * 220 }])); onMovePositions(updates); setNotice('چیدمان اولیه اعمال شد؛ می‌توانید بازگردانی کنید.'); }}>مرتب‌سازی اولیه</button><span className="self-center">{new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 }).format(zoom * 100)}٪</span></div>
    <div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={() => { setSelectedNodes(draft.nodes.map(n => n.id)); setNotice('همه مرحله‌های نمونه انتخاب شدند.'); }}>انتخاب همه مرحله‌ها</button><button type="button" className={btn} onClick={() => { setSelectedNodes([]); setSelectedEdge(null); setNotice('انتخاب لغو شد.'); }}>لغو انتخاب</button><button type="button" className={btn} disabled={!validSelection.length} onClick={copy}>کپی مرحله‌ها</button><button type="button" className={btn} disabled={!clipboardCount} onClick={paste}>چسباندن مرحله‌ها</button><span className="self-center">انتخاب‌شده: {new Intl.NumberFormat('fa-IR').format(validSelection.length)}</span></div>
    <details className="rounded border bg-white p-2"><summary className="min-h-[44px] cursor-pointer font-bold">انتخاب مرحله‌ها بدون کشیدن</summary>{draft.nodes.map(n => <label key={n.id} className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={validSelection.includes(n.id)} onChange={() => setSelectedNodes(prev => prev.includes(n.id) ? prev.filter(id => id !== n.id) : [...prev, n.id])} />{n.name}</label>)}</details>
    {validSelection.length === 1 && <button type="button" className={btn} onClick={() => onEdit(validSelection[0])}>ویرایش مرحله انتخاب‌شده</button>}{validSelection.length === 1 && <button type="button" className={btn} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setNodeMenu({ id: validSelection[0], x: clamp(r.left, 8, Math.max(8, window.innerWidth - 230)), y: clamp(r.bottom, 8, Math.max(8, window.innerHeight - 220)) }); }}>گزینه‌های مرحله انتخاب‌شده</button>}
    <details className="rounded-lg border border-violet-300 bg-white p-3"><summary className="min-h-[44px] cursor-pointer font-extrabold">پیش‌نمایش مرحله‌به‌مرحله مسیر فرضی</summary><div className="space-y-2"><p>صرفاً نمایش محلی است؛ شرط‌ها بررسی نمی‌شوند و ارجاع، تأیید یا اقدام واقعی انجام نمی‌شود. مسیر بعدی را خودتان انتخاب کنید.</p><div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={!!pendingFlow} aria-pressed={flowAnimation} onClick={() => setFlowAnimation(v => !v)}>{flowAnimation ? 'خاموش کردن جلوه حرکت' : 'روشن کردن جلوه حرکت'}</button><button type="button" className={btn} onClick={() => { stopFlow(); setTrace(beginDemoTrace(draft)); }}>شروع از مرحله آغاز</button><button type="button" className={btn} disabled={!pendingFlow} onClick={() => setFlowPaused(v => !v)}>{flowPaused ? 'ادامه حرکت' : 'توقف موقت حرکت'}</button><button type="button" className={btn} disabled={!trace || (!pendingFlow && trace.nodes.length <= 1)} onClick={() => { if (pendingFlow) stopFlow(); else setTrace(t => t ? backDemoTrace(t) : null); }}>گام قبل</button><button type="button" className={btn} disabled={!trace} onClick={() => { stopFlow(); setTrace(null); }}>پایان پیش‌نمایش</button></div><label className="block">سرعت حرکت <select className={btn} value={flowDuration} disabled={!!pendingFlow} onChange={e => setFlowDuration(Number(e.target.value))}><option value={4}>آهسته</option><option value={2}>معمولی</option><option value={1}>سریع</option></select></label>{reducedMotion && <p>به دلیل تنظیم کاهش حرکت دستگاه، مراحل بدون حرکت نمایش داده می‌شوند.</p>}{trace && <><p role="status">{pendingFlow ? `در حال حرکت فرضی از ${draft.nodes.find(n => n.id === trace.nodes[trace.nodes.length - 1])?.name ?? 'نامشخص'} به ${draft.nodes.find(n => n.id === pendingFlow.next.nodes[pendingFlow.next.nodes.length - 1])?.name ?? 'نامشخص'}${flowPaused ? '؛ متوقف‌شده' : ''}` : <>مرحله فعلی فرضی: <strong>{draft.nodes.find(n => n.id === trace.nodes[trace.nodes.length - 1])?.name ?? 'نامشخص'}</strong></>}</p><p>{pendingFlow ? 'پس از رسیدن به مقصد، مسیر بعدی را انتخاب کنید.' : 'مسیر بعدی را انتخاب کنید:'}</p><div className="flex flex-wrap gap-2">{draft.edges.map((edge, index) => edge.from === trace.nodes[trace.nodes.length - 1] && draft.nodes.some(n => n.id === edge.to) ? <button type="button" key={index} className={btn} disabled={!!pendingFlow} onClick={() => startFlow(index)}>{edge.condition} ← {draft.nodes.find(n => n.id === edge.to)?.name}</button> : null)}</div>{!pendingFlow && !draft.edges.some(e => e.from === trace.nodes[trace.nodes.length - 1] && draft.nodes.some(n => n.id === e.to)) && <p>برای این مرحله مسیر بعدی تعریف نشده است.</p>}</>}</div></details>
    {selectedEdge !== null && draft.edges[selectedEdge] && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-300 bg-white p-2"><span>اتصال انتخاب‌شده: {draft.nodes.find(n => n.id === draft.edges[selectedEdge].from)?.name} ← {draft.nodes.find(n => n.id === draft.edges[selectedEdge].to)?.name} · {draft.edges[selectedEdge].condition}</span><button type="button" className={btn} onClick={() => onEditEdge(selectedEdge)}>ویرایش یا تغییر مقصد</button><button type="button" className={btn} onClick={() => deleteEdge(selectedEdge)}>حذف اتصال</button></div>}
    {overlaps && <p role="status" className="rounded bg-amber-100 p-2">برخی مرحله‌های متصل روی هم قرار دارند؛ برای دیدن پیکان‌ها آنها را از هم دور کنید.</p>}
    <p role="status" className="min-h-[1.5em]">{notice || 'حالت نمایش جزئیات و جابه‌جایی'}</p>
    <div ref={viewport} dir="ltr" role="region" tabIndex={0} aria-label="بوم فرایند فرضی؛ با کشیدن چپ انتخاب و با کشیدن راست جابه‌جا کنید" className="h-[min(65dvh,600px)] overflow-auto rounded-lg border bg-white" style={{ touchAction: 'none' }} onKeyDown={e => { const el = e.target as HTMLElement; if (el.closest('input,textarea,select,[contenteditable="true"]')) return; if (e.key === 'Delete' && !el.closest('input,textarea,select,[contenteditable="true"]')) { const node = el.closest<HTMLElement>('[data-node]')?.dataset.node; if (node) { e.preventDefault(); deleteNode(node); } else if (selectedEdge !== null && e.target === e.currentTarget) { e.preventDefault(); deleteEdge(selectedEdge); } } else if (e.key === 'Escape' && (validSelection.length > 0 || selectedEdge !== null || edgeMenu !== null || nodeMenu !== null)) { e.preventDefault(); e.stopPropagation(); setSelectedEdge(null); setSelectedNodes([]); setEdgeMenu(null); setNodeMenu(null); } }} onContextMenu={e => e.preventDefault()} onPointerDown={blankPointerDown} onPointerMove={blankPointerMove} onPointerUp={blankPointerUp} onPointerCancel={blankPointerCancel}><div data-canvas="true" style={{ width: W * zoom, height: H * zoom, position: 'relative' }}><div ref={canvas} data-canvas="true" style={{ width: W, height: H, position: 'absolute', transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
      {(visualDraft.groups ?? []).map(group => {
        const members = visualDraft.nodes.filter(n => n.groupId === group.id).map(n => location(n.id));
        const left = members.length ? Math.max(0, Math.min(...members.map(p => p.x)) - 16) : group.x;
        const top = members.length ? Math.max(0, Math.min(...members.map(p => p.y)) - 48) : group.y;
        const right = members.length ? Math.min(W, Math.max(...members.map(p => p.x + NW)) + 16) : group.x + 200;
        const bottom = members.length ? Math.min(H, Math.max(...members.map(p => p.y + NH)) + 16) : group.y + 120;
        const highlighted = !!trace && visualDraft.nodes.some(n => n.id === trace.nodes[trace.nodes.length - 1] && n.groupId === group.id);
        return <div key={group.id} aria-hidden="true" style={{ position: 'absolute', left, top, width: right - left, height: bottom - top, borderColor: group.color, backgroundColor: `${group.color}10`, pointerEvents: 'none' }} className={`rounded-2xl border-2 border-dashed motion-safe:transition-colors ${highlighted ? 'ring-4 ring-violet-300' : ''}`} />;
      })}
      {(visualDraft.groups ?? []).map(group => {
        const members = visualDraft.nodes.filter(n => n.groupId === group.id).map(n => location(n.id));
        const left = members.length ? Math.max(0, Math.min(...members.map(p => p.x)) - 16) : group.x;
        const top = members.length ? Math.max(0, Math.min(...members.map(p => p.y)) - 48) : group.y;
        return <button key={group.id} type="button" dir="rtl" title="برای حرکت گروه بکشید؛ دکمه‌های جهت در بخش گروه‌بندی نیز در دسترس‌اند" aria-label={`جابه‌جایی گروه ${group.name}؛ برای جابه‌جایی بدون کشیدن از دکمه‌های جهت استفاده کنید`} style={{ position: 'absolute', left: left + 3, top: top + 2, zIndex: 2, touchAction: 'none', borderColor: group.color }} className="max-w-[200px] truncate rounded-lg border-2 bg-white px-2 text-sm font-bold shadow-sm min-h-[40px] focus-visible:outline focus-visible:outline-4 focus-visible:outline-indigo-800" onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); groupDrag.current = { id: group.id, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { const g = groupDrag.current; if (!g || g.id !== group.id) return; if (movedPastClickThreshold(e.clientX - g.x, e.clientY - g.y)) g.moved = true; if (g.moved) { g.dx = (e.clientX - g.x) / zoomRef.current; g.dy = (e.clientY - g.y) / zoomRef.current; setGroupPreview(moveDemoGroup(draft, g.id, g.dx, g.dy)); } }} onPointerUp={e => { const g = groupDrag.current; if (!g || g.id !== group.id) return; groupDrag.current = null; suppressGroupClick.current = g.moved; setGroupPreview(null); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); if (g.moved) { onMoveGroup(g.id, g.dx, g.dy); setNotice('گروه و اعضایش جابه‌جا شدند؛ می‌توانید بازگردانی کنید.'); } }} onPointerCancel={() => { groupDrag.current = null; setGroupPreview(null); }} onClick={e => { if (suppressGroupClick.current) { suppressGroupClick.current = false; return; } const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left + r.width / 2, r.bottom, group.id); }}>{group.name}</button>;
      })}
      <style>{`@keyframes workflow-arrival { 0% { box-shadow: 0 0 0 0 rgba(124,58,237,.55); } 100% { box-shadow: 0 0 0 12px rgba(124,58,237,0); } } .workflow-arrival { animation: workflow-arrival .8s ease-out; } @keyframes workflow-demo-flow { to { stroke-dashoffset: -24; } } .workflow-demo-flow { stroke-dasharray: 10 7; animation: workflow-demo-flow 1s linear infinite; } @media (prefers-reduced-motion: reduce) { .workflow-demo-flow { animation: none; } }`}</style>
      <svg aria-hidden="true" width={W} height={H} className="absolute inset-0" style={{ pointerEvents: 'none' }}><defs><marker id={marker} markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 Z" fill="#4338ca" /></marker>{draft.edges.map((edge, i) => <marker key={i} id={`${marker}-${i}`} markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 Z" fill={pendingFlow?.index === i ? '#7c3aed' : trace?.edges.includes(i) ? '#a78bfa' : selectedEdge === i ? '#b45309' : (edge.color ?? '#4338ca')} /></marker>)}</defs>{draft.edges.map((e, i) => { if (!draft.nodes.some(n => n.id === e.from) || !draft.nodes.some(n => n.id === e.to)) return null; const a = center(e.from), b = center(e.to); const geometry = boardEdgeGeometry(a, b, NW, NH, e.fromPort, e.toPort, e.route, routePreview?.index === i ? routePreview.offset : e.routeOffset, attachments[i]?.from, attachments[i]?.to); if (geometry.overlap) return null; const d = geometry.path; return <g key={i}><path d={d} fill="none" ref={pendingFlow?.index === i ? flowPath : undefined} opacity={trace && pendingFlow?.index !== i && !trace.edges.includes(i) ? .4 : 1} stroke={pendingFlow?.index === i ? '#7c3aed' : trace?.edges.includes(i) ? '#a78bfa' : selectedEdge === i ? '#b45309' : (e.color ?? '#4338ca')} strokeWidth={pendingFlow?.index === i || selectedEdge === i ? 4 : 2.5} markerEnd={`url(#${marker}-${i})`} pointerEvents="none" />{pendingFlow?.index === i && flowPath.current && (() => { const path = flowPath.current; const length = path.getTotalLength(); return <g pointerEvents="none">{[0, 1, 2].map(packet => { const progress = demoPacketProgress(flowProgress, packet); if (progress === null) return null; const at = path.getPointAtLength(length * progress); return <g key={packet}><circle cx={at.x} cy={at.y} r="7" fill="#fbbf24" opacity="0.28" /><circle cx={at.x} cy={at.y} r="3.5" fill="#f59e0b" stroke="#fff7cc" strokeWidth="1" /></g>; })}</g>; })()}<path d={d} fill="none" stroke="transparent" strokeWidth="28" style={{ pointerEvents: 'stroke' }} onClick={() => { setSelectedEdge(i); setEdgeMenu(null); viewport.current?.focus({ preventScroll: true }); setNotice('اتصال انتخاب شد؛ ویرایش یا حذف را انتخاب کنید.'); }} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setSelectedEdge(i); setEdgeMenu({ index: i, x: clamp(event.clientX, 8, Math.max(8, window.innerWidth - 230)), y: clamp(event.clientY, 8, Math.max(8, window.innerHeight - 190)) }); }} />{selectedEdge === i && geometry.handle && <circle cx={geometry.handle.x} cy={geometry.handle.y} r="10" fill="#fff" stroke="#b45309" strokeWidth="3" style={{ pointerEvents: 'all', cursor: geometry.horizontalRoute ? 'ew-resize' : 'ns-resize', touchAction: 'none' }} onPointerDown={event => { if (event.button !== 0) return; event.stopPropagation(); routeDrag.current = { index: i, start: worldPoint(event.clientX, event.clientY), offset: e.routeOffset ?? 0, horizontal: !!geometry.horizontalRoute }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { const r = routeDrag.current; if (!r || r.index !== i) return; const p = worldPoint(event.clientX, event.clientY); setRoutePreview({ index: i, offset: clamp(r.offset + (r.horizontal ? p.x - r.start.x : p.y - r.start.y), -500, 500) }); }} onPointerUp={event => { const r = routeDrag.current; if (!r || r.index !== i) return; const p = worldPoint(event.clientX, event.clientY); const offset = clamp(r.offset + (r.horizontal ? p.x - r.start.x : p.y - r.start.y), -500, 500); routeDrag.current = null; setRoutePreview(null); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); if (Math.abs(offset - r.offset) > 1) onEdgeRoute(i, Math.round(offset)); }} onPointerCancel={() => { routeDrag.current = null; setRoutePreview(null); }} />}</g>; })}{preview && <path d={curve(boardPortPoint(center(preview.from), preview.fromPort, NW, NH), preview.target?.point ?? preview.point)} fill="none" stroke="#7c3aed" strokeWidth="3" strokeDasharray="8 6" markerEnd={`url(#${marker})`} />}</svg>
      {marquee && <div aria-hidden="true" style={{ position: 'absolute', left: Math.min(marquee.start.x, marquee.end.x), top: Math.min(marquee.start.y, marquee.end.y), width: Math.abs(marquee.end.x - marquee.start.x), height: Math.abs(marquee.end.y - marquee.start.y), pointerEvents: 'none' }} className="border-2 border-dashed border-fuchsia-600 bg-fuchsia-200/30" />}
      {draft.nodes.map(n => { const p = location(n.id); return <button type="button" key={n.id} data-node={n.id} dir="rtl" style={{ position: 'absolute', left: p.x, top: p.y, width: NW, height: NH, touchAction: 'none' }} className={`overflow-hidden rounded-2xl border-2 p-2 text-right shadow-sm motion-safe:transition-colors focus-visible:outline focus-visible:outline-4 focus-visible:outline-indigo-800 ${source === n.id && mode === 'target' ? 'border-amber-600 bg-amber-50' : trace?.nodes[trace.nodes.length - 1] === n.id ? 'border-violet-700 bg-violet-100 ring-4 ring-violet-300' : validSelection.includes(n.id) ? 'border-fuchsia-700 bg-fuchsia-50 ring-2 ring-fuchsia-400' : 'border-indigo-500 bg-indigo-50'}`} onPointerEnter={() => showNode(n.id)} onPointerLeave={hideNode} onFocus={() => showNode(n.id)} onBlur={hideNode} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setSelectedEdge(null); setNodeMenu({ id: n.id, x: clamp(e.clientX, 8, Math.max(8, window.innerWidth - 230)), y: clamp(e.clientY, 8, Math.max(8, window.innerHeight - 170)) }); }} onPointerDown={e => startDrag(e, n.id)} onPointerMove={drag} onPointerUp={finish} onPointerCancel={() => { pointer.current = null; previewPositionsRef.current = {}; setPreviewPositions({}); suppressClick.current = false; }} onDoubleClick={e => { if (mode === 'edit' && !e.ctrlKey && !e.metaKey && !e.shiftKey) onEdit(n.id); }} onKeyDown={e => { if (e.key === 'Enter' && mode === 'edit') { e.preventDefault(); e.stopPropagation(); setSelectedNodes([n.id]); onEdit(n.id); } }} onClick={e => { if (suppressClick.current) { suppressClick.current = false; return; } if (mode === 'edit' && (e.ctrlKey || e.metaKey || e.shiftKey)) { setSelectedNodes(prev => selectWorkflowNode(prev, n.id, e.ctrlKey || e.metaKey, e.shiftKey)); setSelectedEdge(null); setFocusId(n.id); setNotice('انتخاب مرحله تغییر کرد.'); return; } choose(n.id); }}><span key={!pendingFlow && trace?.nodes[trace.nodes.length - 1] === n.id && flowAnimation && !reducedMotion ? `arrival-${trace.nodes.length}` : 'static'} className={!pendingFlow && trace?.nodes[trace.nodes.length - 1] === n.id && flowAnimation && !reducedMotion && trace.edges.length ? 'workflow-arrival block rounded-lg' : 'block'}><strong className="block break-words">{n.name}</strong></span><span className="block break-words text-xs">{n.role}</span>{(n.form && n.form !== 'none' || n.attachment && n.attachment !== 'none') && <span className="block text-xs font-bold text-indigo-800">{n.form && n.form !== 'none' ? 'فرم فرضی' : ''}{n.form && n.form !== 'none' && n.attachment && n.attachment !== 'none' ? ' · ' : ''}{n.attachment === 'required' ? 'پیوست الزامی فرضی' : n.attachment === 'optional' ? 'پیوست اختیاری فرضی' : ''}</span>}</button>; })}
      {draft.nodes.flatMap(n => BOARD_PORTS.map(port => { const at = boardPortPoint(center(n.id), port, NW, NH); const visible = !!preview || hoveredNode === n.id || focusId === n.id; const target = preview?.target?.id === n.id && preview.target.port === port; return <button key={`port-${n.id}-${port}`} type="button" title="نقطه اتصال مرحله" aria-label={`نقطه اتصال ${port === 'top' ? 'بالا' : port === 'right' ? 'راست' : port === 'bottom' ? 'پایین' : 'چپ'} ${n.name}؛ برای اتصال بدون کشیدن از دکمه انتخاب مبدأ و مقصد استفاده کنید`} style={{ position: 'absolute', left: at.x - 20, top: at.y - 20, width: 40, height: 40, touchAction: 'none' }} className={`grid place-items-center rounded-full focus-visible:outline focus-visible:outline-4 focus-visible:outline-amber-500 ${visible ? '' : 'pointer-events-none opacity-0'}`} disabled={mode !== 'edit'} onPointerEnter={() => showNode(n.id)} onPointerLeave={hideNode} onFocus={() => showNode(n.id)} onBlur={hideNode} onPointerDown={e => { if (e.button !== 0) return; connector.current = { id: n.id, port }; setPreview({ from: n.id, fromPort: port, point: at, target: null }); e.currentTarget.setPointerCapture(e.pointerId); setNotice('به نقطه اتصال مقصد نزدیک شوید؛ نقطه انتخاب‌شده برجسته می‌شود.'); }} onPointerMove={e => { const start = connector.current; if (!start || start.id !== n.id || start.port !== port) return; const point = worldPoint(e.clientX, e.clientY); const candidates = draft.nodes.filter(x => x.id !== start.id && !boardEdgeGeometry(center(start.id), center(x.id), NW, NH).overlap).map(x => ({ id: x.id, center: center(x.id) })); const hit = nearestBoardPort(point, candidates, NW, NH, 36 / zoomRef.current); setPreview({ from: start.id, fromPort: start.port, point, target: hit }); }} onPointerUp={e => { const start = connector.current; connector.current = null; setPreview(null); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); if (!start) return; const point = worldPoint(e.clientX, e.clientY); const candidates = draft.nodes.filter(x => x.id !== start.id && !boardEdgeGeometry(center(start.id), center(x.id), NW, NH).overlap).map(x => ({ id: x.id, center: center(x.id) })); const hit = nearestBoardPort(point, candidates, NW, NH, 36 / zoomRef.current); if (!hit) { setNotice('اتصالی ثبت نشد؛ نزدیک نقطه مقصد رها کنید یا از انتخاب بدون کشیدن استفاده کنید.'); return; } onEndpoints(start.id, hit.id, start.port, hit.port); setNotice('مسیر را در پنجره بازشده تکمیل کنید.'); }} onPointerCancel={() => { connector.current = null; setPreview(null); setNotice('رسم اتصال لغو شد.'); }}><span aria-hidden="true" className={`block rounded-full border-2 border-white shadow ${target ? 'h-5 w-5 bg-amber-500 ring-4 ring-amber-300' : 'h-3 w-3 bg-indigo-700'}`} /></button>; }))}

    </div></div></div>
    {nodeMenu && draft.nodes.some(n => n.id === nodeMenu.id) && <div data-board-popup dir="rtl" role="group" aria-label="گزینه‌های مرحله فرضی" style={{ position: 'fixed', left: nodeMenu.x, top: nodeMenu.y, zIndex: 10000 }} className="w-56 space-y-1 rounded-xl border border-indigo-300 bg-white p-2 shadow-xl"><label className="block">گروه مرحله<select className="min-h-[44px] w-full rounded border p-2" value={draft.nodes.find(n => n.id === nodeMenu.id)?.groupId ?? ''} onChange={e => { onAssignGroup(nodeMenu.id, e.target.value || null); setNotice('عضویت مرحله تغییر کرد؛ امکان بازگردانی وجود دارد.'); setNodeMenu(null); }}><option value="">بدون گروه</option>{(draft.groups ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label><button type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-rose-50" onClick={() => deleteNode(nodeMenu.id)}>پاک کردن مرحله</button><button type="button" className={btn} onClick={() => setNodeMenu(null)}>بستن</button></div>}
    {edgeMenu && draft.edges[edgeMenu.index] && <div data-board-popup dir="rtl" role="group" aria-label="گزینه‌های اتصال فرضی" style={{ position: 'fixed', left: edgeMenu.x, top: edgeMenu.y, zIndex: 10000 }} className="w-56 space-y-1 rounded-xl border border-indigo-300 bg-white p-2 shadow-xl"><button type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-indigo-50" onClick={() => { const i = edgeMenu.index; setEdgeMenu(null); onEditEdge(i); }}>ویرایش یا تغییر مقصد</button><button type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-rose-50" onClick={() => deleteEdge(edgeMenu.index)}>حذف اتصال</button><button type="button" className={btn} onClick={() => setEdgeMenu(null)}>بستن</button></div>}
    {menu && <div data-board-popup dir="rtl" role="group" aria-label="افزودن در بوم" style={{ position: 'fixed', left: menu.x, top: menu.y, zIndex: 10000 }} className="w-60 max-h-[80dvh] overflow-y-auto space-y-1 rounded-xl border border-indigo-300 bg-white p-2 shadow-xl">{menu.groupId && <strong className="block">{draft.groups?.find(g => g.id === menu.groupId)?.name}</strong>}{([['stage', 'افزودن مرحله'], ['role', 'افزودن با سمت نمونه'], ['person', 'افزودن با شخص نمونه']] as const).map(([kind, title]) => <button key={kind} type="button" className="block min-h-[44px] w-full rounded p-2 text-right hover:bg-indigo-50 focus-visible:outline focus-visible:outline-indigo-700" onClick={() => { setQuick({ kind, point: menu.point, groupId: menu.groupId }); setMenu(null); }}>{title}</button>)}{!menu.groupId && <button type="button" className={btn} disabled={(draft.groups?.length ?? 0) >= 8} onClick={() => { setUnitPicker(menu.point); setMenu(null); }}>افزودن گروه واحد</button>}{menu.groupId && <><p>حرکت گروه بدون کشیدن:</p><div className="flex flex-wrap gap-1">{([['بالا', 0, -30], ['پایین', 0, 30], ['چپ', -30, 0], ['راست', 30, 0]] as const).map(([label, dx, dy]) => <button type="button" key={label} className={btn} onClick={() => { onMoveGroup(menu.groupId!, dx, dy); setMenu(null); setNotice('گروه و اعضا حرکت کردند؛ بازگردانی ممکن است.'); }}>{label}</button>)}</div><button type="button" className={btn} onClick={() => { onRemoveGroup(menu.groupId!); setMenu(null); setNotice('گروه حذف شد؛ مراحل و اتصال‌ها حفظ شدند.'); }}>حذف گروه</button></>}<button type="button" className={btn} onClick={() => setMenu(null)}>بستن</button></div>}
    {unitPicker && <WorkflowUnitPickerDemo close={() => setUnitPicker(null)} choose={unit => { onCreateGroup(unit, unitPicker); setUnitPicker(null); setNotice('گروه فرضی اضافه شد؛ برای افزودن مرحله داخل قاب کلیک راست کنید.'); }} />}
    {quick && <WorkflowQuickAddDemo kind={quick.kind} groupUnitId={quick.groupId ? draft.groups?.find(g => g.id === quick.groupId)?.unitId : undefined} close={() => setQuick(null)} add={(title, role) => { const id = onQuickAdd(title, role, { x: clamp(quick.point.x - NW / 2, 0, W - NW), y: clamp(quick.point.y - NH / 2, 0, H - NH) }, quick.groupId); if (id) { setNotice('مرحله ساختگی به بوم اضافه شد.'); } else setNotice('حداکثر تعداد مرحله‌های نمونه تکمیل شده است.'); setQuick(null); }} />}
    <fieldset className="rounded-lg border bg-white p-2"><legend className="font-bold">جابه‌جایی بدون کشیدن</legend><label className="block">مرحله انتخابی<select className="mt-1 block min-h-[44px] w-full rounded border p-2" value={active} onChange={e => setFocusId(e.target.value)}>{draft.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label><div className="mt-2 flex flex-wrap gap-2">{positionButtons.map(([label, dx, dy]) => <button key={label} type="button" className={btn} disabled={!active} onClick={() => { const p = location(active); move(active, { x: p.x + dx, y: p.y + dy }); setNotice(`مرحله انتخابی به ${label} جابه‌جا شد.`); }}>{label}</button>)}</div></fieldset>
    <p className="text-xs">برای نام شرط و اتصال‌های هم‌پوشان فهرست زیر را ببینید. چیدمان فقط محلی است؛ برای تغییر اندازه می‌توانید از دکمه‌ها یا حرکت دو انگشت روی فضای خالی استفاده کنید.</p>
  </section>;
}
