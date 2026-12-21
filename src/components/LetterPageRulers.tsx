import React, { useEffect, useRef, useState } from 'react';
import { demoFloatingAlignmentTargets, demoImageAlignmentTargets, nearestDemoAlignment, nearestDemoAlignmentDelta } from './letterAlignmentGuide';
import { DEMO_MARGIN_MAX, DEMO_MARGIN_MIN, demoPageDimensions, type DemoPageLayout } from '../sim/letterPageLayoutDemo';

type Side = keyof DemoPageLayout['margins'];
const labels: Record<Side, string> = { top: 'بالا', bottom: 'پایین', left: 'چپ', right: 'راست' };
const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const clamp = (n: number) => Math.min(DEMO_MARGIN_MAX, Math.max(DEMO_MARGIN_MIN, Math.round(n)));

/** The overlay represents one nominal sheet, not document pagination. */
export function LetterPageRulers({ layout, onChange, showRulers, showMargins, showGrid, showImageAlignmentGuide, children }: { layout: DemoPageLayout; onChange: (layout: DemoPageLayout) => void; showRulers: boolean; showMargins: boolean; showGrid: boolean; showImageAlignmentGuide: boolean; children: (margins: DemoPageLayout['margins']) => React.ReactNode }) {
  const [draft, setDraft] = useState<DemoPageLayout['margins'] | null>(null);
  const [imageGuide, setImageGuide] = useState<{ x: number | null; y: number | null } | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const drag = useRef<{ side: Side; pointer: number; initial: DemoPageLayout; value: number } | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const latest = useRef({ layout, onChange }); latest.current = { layout, onChange };
  const { width, height } = demoPageDimensions(layout), margins = draft ?? layout.margins;
  const stop = (commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null; setDraft(null);
    if (commit) latest.current.onChange({ ...latest.current.layout, margins: { ...latest.current.layout.margins, [current.side]: current.value } });
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && drag.current) { event.preventDefault(); stop(false); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => { if (!showMargins && drag.current) stop(false); }, [showMargins]);
  const move = (event: React.PointerEvent) => {
    const current = drag.current, rect = overlay.current?.getBoundingClientRect();
    if (!current || current.pointer !== event.pointerId || !rect || !rect.width || !rect.height) return;
    const horizontal = current.side === 'left' || current.side === 'right';
    const distance = horizontal ? (event.clientX - rect.left) / rect.width * width : (event.clientY - rect.top) / rect.height * height;
    current.value = clamp(current.side === 'right' ? width - distance : current.side === 'bottom' ? height - distance : distance);
    setDraft({ ...current.initial.margins, [current.side]: current.value });
  };
  useEffect(() => {
    setImageGuide(null);
    if (!showImageAlignmentGuide) return;
    let image: HTMLImageElement | null = null, pointer: number | null = null, frame = 0, moving = false, floatResize = false;
    const clear = () => { image = null; pointer = null; cancelAnimationFrame(frame); frame = 0; setImageGuide(null); };
    const draw = () => {
      frame = 0;
      if (!image) { setImageGuide(null); return; }
      if (moving || floatResize) {
        const data = demoFloatingAlignmentTargets(image), rect = image.getBoundingClientRect();
        if (!data) { setImageGuide(null); return; }
        const x = nearestDemoAlignmentDelta(floatResize ? [rect.right] : [rect.left, (rect.left + rect.right) / 2, rect.right], data.x);
        const y = nearestDemoAlignmentDelta(floatResize ? [rect.bottom] : [rect.top, (rect.top + rect.bottom) / 2, rect.bottom], data.y);
        setImageGuide(x || y ? { x: x ? (x.target - data.sheet.left) / data.sheet.width * 100 : null, y: y ? (y.target - data.sheet.top) / data.sheet.height * 100 : null } : null);
      } else {
        const data = demoImageAlignmentTargets(image);
        if (!data) { setImageGuide(null); return; }
        const rect = image.getBoundingClientRect(), align = image.closest<HTMLElement>('.demo-resizable-image')?.dataset.demoImageAlign;
        const match = nearestDemoAlignment(align === 'left' ? rect.right : rect.left, data.targets);
        setImageGuide(match === null ? null : { x: (match - data.sheet.left) / data.sheet.width * 100, y: null });
      }
    };
    const schedule = () => { if (image && !frame) frame = requestAnimationFrame(draw); };
    const down = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest('.demo-image-resize, .demo-image-float-move') : null;
      if (event.button !== 0 || !target || !page.current?.contains(target)) return;
      const found = target.closest('.demo-image-frame')?.querySelector('img');
      if (!(found instanceof HTMLImageElement)) return;
      image = found; moving = target.classList.contains('demo-image-float-move'); floatResize = !moving && !!target.closest('.demo-resizable-image.is-floating'); pointer = event.pointerId; schedule();
    };
    const move = (event: PointerEvent) => { if (event.pointerId === pointer) schedule(); };
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) clear(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && image) clear(); };
    window.addEventListener('pointerdown', down, true); window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true); window.addEventListener('lostpointercapture', up, true);
    window.addEventListener('keydown', key, true); window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); window.removeEventListener('lostpointercapture', up, true); window.removeEventListener('keydown', key, true); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); cancelAnimationFrame(frame); };
  }, [showImageAlignmentGuide, margins.left, margins.right, margins.top, margins.bottom, width, height]);
  const ticks = (length: number, vertical: boolean) => Array.from({ length: Math.floor(length / 5) + 1 }, (_, i) => {
    const mm = i * 5, major = mm % 10 === 0, position = `${mm / length * 100}%`;
    return <span key={mm} className={`letter-ruler-tick ${vertical ? 'vertical' : ''} ${major ? 'major' : ''}`} style={vertical ? { top: position } : { left: position }}>{major && <span>{fa(mm / 10)}</span>}</span>;
  });
  return <div className="letter-ruler-frame" dir="ltr"><div ref={page} className="letter-ruler-page">
    {children(margins)}
    <div ref={overlay} className="letter-ruler-overlay" data-left-margin={margins.left / width} data-right-margin={margins.right / width} data-top-margin={margins.top / height} data-bottom-margin={margins.bottom / height} style={{ aspectRatio: `${width} / ${height}` }}>
      {imageGuide?.x != null && <div className="letter-image-alignment-guide" aria-hidden="true" style={{ left: `${imageGuide.x}%` }} />}
      {imageGuide?.y != null && <div className="letter-image-alignment-guide-horizontal" aria-hidden="true" style={{ top: `${imageGuide.y}%` }} />}
      {showGrid && <div className="letter-paper-grid" aria-hidden="true" style={{ backgroundSize: `${5 / width * 100}% ${5 / height * 100}%` }} />}
      <div hidden={!showRulers} className="letter-ruler-horizontal" aria-hidden="true">{ticks(width, false)}</div>
      <div hidden={!showRulers} className="letter-ruler-vertical" aria-hidden="true">{ticks(height, true)}</div>
      {showMargins && (['left', 'right', 'top', 'bottom'] as Side[]).map(side => {
        const horizontal = side === 'left' || side === 'right';
        const position = side === 'left' ? margins.left / width * 100 : side === 'right' ? (width - margins.right) / width * 100 : side === 'top' ? margins.top / height * 100 : (height - margins.bottom) / height * 100;
        return <div key={side} role="slider" tabIndex={0} aria-label={`حاشیه ${labels[side]}`} aria-valuemin={DEMO_MARGIN_MIN} aria-valuemax={DEMO_MARGIN_MAX} aria-valuenow={margins[side]} aria-valuetext={`${fa(margins[side])} میلی‌متر`} aria-orientation={horizontal ? 'horizontal' : 'vertical'} title={`حاشیه ${labels[side]}: ${fa(margins[side])} میلی‌متر`} className={`letter-margin-line ${horizontal ? 'vertical' : 'horizontal'} ${draft && drag.current?.side === side ? 'active' : ''}`} style={horizontal ? { left: `${position}%` } : { top: `${position}%` }}
          onPointerDown={event => { if (event.button !== 0 || drag.current) return; event.preventDefault(); event.currentTarget.focus(); drag.current = { side, pointer: event.pointerId, initial: layout, value: layout.margins[side] }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={move} onPointerUp={event => { if (drag.current?.pointer === event.pointerId) { move(event); stop(true); } }} onPointerCancel={() => stop(false)} onLostPointerCapture={() => stop(false)}
          onKeyDown={event => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const increment = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1; const sign = side === 'right' || side === 'bottom' ? -1 : 1; const value = event.key === 'Home' ? DEMO_MARGIN_MIN : event.key === 'End' ? DEMO_MARGIN_MAX : clamp(layout.margins[side] + increment * sign); onChange({ ...layout, margins: { ...layout.margins, [side]: value } }); }}><span aria-hidden="true" className="letter-margin-value" dir="rtl">{labels[side]}: {fa(margins[side])} میلی‌متر</span></div>;
      })}
    </div>
  </div></div>;
}
