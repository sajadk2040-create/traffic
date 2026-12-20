import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { previewDemoPinMove } from '../sim/letterDirectoryDemo';

type Session = { id: string; type: 'mouse' | 'touch'; touchId: number; startX: number; startY: number; x: number; y: number; anchor: number; offsetX: number; offsetY: number; active: boolean; ghost: HTMLElement | null; timer: ReturnType<typeof setTimeout> | null; scrollTimer: ReturnType<typeof setInterval> | null };
/** A local visual preview; storage is updated only after a successful drop. */
export function useDemoPinDrag(pins: string[], setPins: React.Dispatch<React.SetStateAction<string[]>>, announce: (message: string) => void, label = 'پین‌ها') {
  const listRef = useRef<HTMLUListElement>(null);
  const previewRef = useRef<string[] | null>(null);
  const [preview, setPreview] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const positions = useRef<Map<string, DOMRect> | null>(null);
  const session = useRef<Session | null>(null);
  const latest = useRef({ pins, setPins, announce }); latest.current = { pins, setPins, announce };
  const cleanupRef = useRef<(() => void) | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const elements = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-demo-pin]') ?? []);
  const capture = () => { positions.current = new Map(elements().map(element => [element.dataset.demoPin!, element.getBoundingClientRect()])); };
  useLayoutEffect(() => {
    const before = positions.current; positions.current = null;
    if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    elements().forEach(element => {
      const old = before.get(element.dataset.demoPin!); if (!old || element.dataset.demoPin === dragging) return;
      const delta = old.top - element.getBoundingClientRect().top;
      if (delta && typeof element.animate === 'function') element.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], { duration: 160, easing: 'ease-out' });
    });
  }, [preview, dragging]);
  useEffect(() => () => { cleanupRef.current?.(); }, []);
  const start = (id: string, handle: HTMLElement, type: 'mouse' | 'touch', x: number, y: number, touchId = -1) => {
    if (session.current) return;
    const row = handle.closest<HTMLElement>('[data-demo-pin]'), list = listRef.current;
    if (!row || !list) return;
    const rect = row.getBoundingClientRect(), scrollBox = list.closest<HTMLElement>('[data-pin-scroll]') ?? list.closest<HTMLElement>('dialog') ?? document.scrollingElement as HTMLElement | null;
    const current: Session = { id, type, touchId, startX: x, startY: y, x, y, anchor: y + (scrollBox?.scrollTop ?? 0), offsetX: x - rect.left, offsetY: y - rect.top, active: false, ghost: null, timer: null, scrollTimer: null };
    session.current = current;
    const render = () => {
      if (!current.active || !current.ghost || !listRef.current) return;
      const top = current.y - current.offsetY, left = current.x - current.offsetX;
      current.ghost.style.top = `${top}px`; current.ghost.style.left = `${left}px`;
      const relative = current.y + (scrollBox?.scrollTop ?? 0), delta = relative - current.anchor;
      const listBounds = listRef.current.getBoundingClientRect();
      if (Math.abs(delta) < 3 || current.x < listBounds.left || current.x > listBounds.right) return;
      const targets = elements().map(element => ({ id: element.dataset.demoPin!, ...((r: DOMRect) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }))(element.getBoundingClientRect()) }));
      const previous = previewRef.current ?? latest.current.pins;
      const next = previewDemoPinMove(previous, id, { left, right: left + rect.width, top, bottom: top + rect.height }, targets, delta < 0 ? -1 : 1);
      if (next.some((value, index) => value !== previous[index])) { capture(); previewRef.current = next; setPreview(next); current.anchor = relative; }
    };
    const activate = () => {
      if (session.current !== current || !row.isConnected) return;
      const ghost = row.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('data-demo-pin'); ghost.removeAttribute('id'); ghost.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      ghost.setAttribute('aria-hidden', 'true'); ghost.setAttribute('inert', '');
      Object.assign(ghost.style, { position: 'fixed', zIndex: '9999', pointerEvents: 'none', margin: '0', width: `${rect.width}px`, height: `${rect.height}px`, boxSizing: 'border-box', opacity: '0.65', border: 'none', background: 'white', boxShadow: '0 10px 25px rgba(15,23,42,.25)', overflow: 'hidden' });
      (listRef.current?.closest('dialog') ?? document.body).appendChild(ghost);
      current.ghost = ghost; current.active = true; previewRef.current = [...latest.current.pins]; setDragging(id); render();
      current.scrollTimer = setInterval(() => {
        if (!current.active || !scrollBox) return;
        const bounds = scrollBox.getBoundingClientRect(), edge = Math.min(60, bounds.height / 5);
        if (current.x < bounds.left || current.x > bounds.right || current.y < bounds.top - 25 || current.y > bounds.bottom + 25) return;
        if (current.y < bounds.top + edge) scrollBox.scrollTop -= 10;
        else if (current.y > bounds.bottom - edge) scrollBox.scrollTop += 10;
        render();
      }, 30);
    };
    const finish = (commit: boolean, unmount = false) => {
      if (session.current !== current) return;
      if (current.timer) clearTimeout(current.timer); if (current.scrollTimer) clearInterval(current.scrollTimer);
      const order = previewRef.current, ghost = current.ghost;
      if (current.active && !unmount) {
        capture();
        if (commit && order) { latest.current.setPins(order); latest.current.announce(`ترتیب ${label} تغییر کرد.`); }
        else latest.current.announce(`جابه‌جایی ${label} لغو شد.`);
        previewRef.current = null; setPreview(null); setDragging(null);
      }
      if (ghost) {
        if (unmount || window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof ghost.animate !== 'function') ghost.remove();
        else requestAnimationFrame(() => {
          const destination = elements().find(element => element.dataset.demoPin === id)?.getBoundingClientRect(), origin = ghost.getBoundingClientRect();
          if (!destination || !ghost.isConnected) { ghost.remove(); return; }
          const animation = ghost.animate([{ transform: 'translate(0, 0)', opacity: 0.65 }, { transform: `translate(${destination.left - origin.left}px, ${destination.top - origin.top}px)`, opacity: 0 }], { duration: 180, easing: 'ease-out' });
          animation.onfinish = () => ghost.remove(); animation.oncancel = () => ghost.remove();
        });
      }
      session.current = null; cleanupRef.current = null; cancelRef.current = null;
      window.removeEventListener('mousemove', mouseMove); window.removeEventListener('mouseup', mouseUp);
      window.removeEventListener('touchmove', touchMove); window.removeEventListener('touchend', touchEnd); window.removeEventListener('touchcancel', cancel); window.removeEventListener('touchstart', extraTouch);
      window.removeEventListener('keydown', keyDown, true); window.removeEventListener('blur', cancel);
    };
    const cancel = () => finish(false);
    const keyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); } };
    const update = (nextX: number, nextY: number) => {
      current.x = nextX; current.y = nextY;
      const distance = Math.hypot(nextX - current.startX, nextY - current.startY);
      if (!current.active && type === 'mouse' && distance > 5) activate();
      else if (!current.active && type === 'touch' && distance > 8) { finish(false); return; }
      render();
    };
    const mouseMove = (event: MouseEvent) => { update(event.clientX, event.clientY); if (current.active) event.preventDefault(); };
    const mouseUp = () => finish(true);
    const touchMove = (event: TouchEvent) => { const touch = Array.from(event.touches).find(item => item.identifier === touchId); if (!touch || event.touches.length !== 1) { finish(false); return; } update(touch.clientX, touch.clientY); if (current.active && event.cancelable) event.preventDefault(); };
    const extraTouch = (event: TouchEvent) => { if (event.touches.length !== 1) finish(false); };
    const touchEnd = (event: TouchEvent) => { if (Array.from(event.changedTouches).some(touch => touch.identifier === touchId)) finish(true); };
    if (type === 'mouse') { window.addEventListener('mousemove', mouseMove); window.addEventListener('mouseup', mouseUp); }
    else { current.timer = setTimeout(activate, 450); window.addEventListener('touchmove', touchMove, { passive: false }); window.addEventListener('touchend', touchEnd); window.addEventListener('touchcancel', cancel); window.addEventListener('touchstart', extraTouch, { passive: true }); }
    window.addEventListener('keydown', keyDown, true); window.addEventListener('blur', cancel);
    cleanupRef.current = () => finish(false, true);
    cancelRef.current = () => finish(false);
  };
  return { listRef, preview, dragging, start, cancel: () => cancelRef.current?.() };
}
