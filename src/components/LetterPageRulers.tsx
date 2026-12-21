import React, { useEffect, useRef, useState } from 'react';
import { DEMO_MARGIN_MAX, DEMO_MARGIN_MIN, demoPageDimensions, type DemoPageLayout } from '../sim/letterPageLayoutDemo';

type Side = keyof DemoPageLayout['margins'];
const labels: Record<Side, string> = { top: 'بالا', bottom: 'پایین', left: 'چپ', right: 'راست' };
const fa = (n: number) => new Intl.NumberFormat('fa-IR').format(n);
const clamp = (n: number) => Math.min(DEMO_MARGIN_MAX, Math.max(DEMO_MARGIN_MIN, Math.round(n)));

/** The overlay represents one nominal sheet, not document pagination. */
export function LetterPageRulers({ layout, onChange, children }: { layout: DemoPageLayout; onChange: (layout: DemoPageLayout) => void; children: (margins: DemoPageLayout['margins']) => React.ReactNode }) {
  const [showGuides, setShowGuides] = useState(true);
  const [draft, setDraft] = useState<DemoPageLayout['margins'] | null>(null);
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
  const move = (event: React.PointerEvent) => {
    const current = drag.current, rect = overlay.current?.getBoundingClientRect();
    if (!current || current.pointer !== event.pointerId || !rect || !rect.width || !rect.height) return;
    const horizontal = current.side === 'left' || current.side === 'right';
    const distance = horizontal ? (event.clientX - rect.left) / rect.width * width : (event.clientY - rect.top) / rect.height * height;
    current.value = clamp(current.side === 'right' ? width - distance : current.side === 'bottom' ? height - distance : distance);
    setDraft({ ...current.initial.margins, [current.side]: current.value });
  };
  const ticks = (length: number, vertical: boolean) => Array.from({ length: Math.floor(length / 5) + 1 }, (_, i) => {
    const mm = i * 5, major = mm % 10 === 0, position = `${mm / length * 100}%`;
    return <span key={mm} className={`letter-ruler-tick ${vertical ? 'vertical' : ''} ${major ? 'major' : ''}`} style={vertical ? { top: position } : { left: position }}>{major && <span>{fa(mm / 10)}</span>}</span>;
  });
  return <><div className="mx-auto max-w-[682px] text-right"><button type="button" className="min-h-[44px] rounded px-2 text-xs text-slate-700 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" aria-pressed={showGuides} onClick={() => { if (drag.current) stop(false); setShowGuides(value => !value); }}>{showGuides ? 'پنهان‌کردن خطوط حاشیه' : 'نمایش خطوط حاشیه'}</button></div><div className="letter-ruler-frame" dir="ltr"><div className="letter-ruler-page" style={{ '--page-aspect': `${width} / ${height}` } as React.CSSProperties}>
    {children(margins)}
    <div ref={overlay} className="letter-ruler-overlay" style={{ aspectRatio: `${width} / ${height}` }}>
      <div className="letter-ruler-horizontal" aria-hidden="true">{ticks(width, false)}</div>
      <div className="letter-ruler-vertical" aria-hidden="true">{ticks(height, true)}</div>
      {showGuides && (['left', 'right', 'top', 'bottom'] as Side[]).map(side => {
        const horizontal = side === 'left' || side === 'right';
        const position = side === 'left' ? margins.left / width * 100 : side === 'right' ? (width - margins.right) / width * 100 : side === 'top' ? margins.top / height * 100 : (height - margins.bottom) / height * 100;
        return <div key={side} role="slider" tabIndex={0} aria-label={`حاشیه ${labels[side]}`} aria-valuemin={DEMO_MARGIN_MIN} aria-valuemax={DEMO_MARGIN_MAX} aria-valuenow={margins[side]} aria-valuetext={`${fa(margins[side])} میلی‌متر`} aria-orientation={horizontal ? 'horizontal' : 'vertical'} title={`حاشیه ${labels[side]}: ${fa(margins[side])} میلی‌متر`} className={`letter-margin-line ${horizontal ? 'vertical' : 'horizontal'} ${draft && drag.current?.side === side ? 'active' : ''}`} style={horizontal ? { left: `${position}%` } : { top: `${position}%` }}
          onPointerDown={event => { if (event.button !== 0 || drag.current) return; event.preventDefault(); event.currentTarget.focus(); drag.current = { side, pointer: event.pointerId, initial: layout, value: layout.margins[side] }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={move} onPointerUp={event => { if (drag.current?.pointer === event.pointerId) { move(event); stop(true); } }} onPointerCancel={() => stop(false)} onLostPointerCapture={() => stop(false)}
          onKeyDown={event => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const increment = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1; const sign = side === 'right' || side === 'bottom' ? -1 : 1; const value = event.key === 'Home' ? DEMO_MARGIN_MIN : event.key === 'End' ? DEMO_MARGIN_MAX : clamp(layout.margins[side] + increment * sign); onChange({ ...layout, margins: { ...layout.margins, [side]: value } }); }}><span aria-hidden="true" className="letter-margin-value" dir="rtl">{labels[side]}: {fa(margins[side])} میلی‌متر</span></div>;
      })}
    </div>
  </div></div></>;
}
