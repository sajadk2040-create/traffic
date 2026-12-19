import React, { useId, useRef, useState } from 'react';
import { PROCUREMENT_BRANCHES, PROCUREMENT_STAGES } from '../sim/procurementCaseDemo';

const width = 1000, height = 1510;
const positions = [40, 190, 480, 630, 780, 930, 1220, 1370];
const state = { done: 'پایان‌یافته فرضی', active: 'در جریان فرضی', future: 'مرحله پیشنهادی بعدی' };
const btn = 'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold';

/** Fixed illustration only: layout and edges do not execute workflow rules. */
export function ProcurementFlowchartDemo({ onOpen }: { onOpen: (id: string) => void }) {
  const [zoom, setZoom] = useState(1);
  const current = useRef<HTMLButtonElement>(null);
  const marker = useId().replace(/:/g, '');
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={zoom <= 0.75} onClick={() => setZoom(z => Math.max(0.75, z - 0.25))}>کوچک‌نمایی</button><button type="button" className={btn} disabled={zoom >= 1.5} onClick={() => setZoom(z => Math.min(1.5, z + 0.25))}>بزرگ‌نمایی</button><button type="button" className={btn} onClick={() => { current.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); current.current?.focus({ preventScroll: true }); }}>رفتن به مرحله جاری</button><span className="self-center">اندازه: {new Intl.NumberFormat('fa-IR').format(zoom * 100)}٪</span></div>
    <p>مسیر از بالا به پایین است. لوزی‌ها تصمیم فرضی و خط‌چین‌ها مسیرهای احتمالی هستند؛ انتخاب هر مرحله جزئیات نمونه را باز می‌کند.</p>
    <div dir="ltr" tabIndex={0} role="region" aria-label="فلوچارت فرضی؛ برای مشاهده بخش‌های دیگر جابه‌جا کنید" className="max-h-[70dvh] overflow-auto rounded-xl border border-slate-300 bg-slate-50">
      <div style={{ width: width * zoom, height: height * zoom, position: 'relative' }}>
        <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: 'top left', position: 'absolute', top: 0, left: 0 }}>
          <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0">
            <defs><marker id={marker} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 Z" fill="#334155" /></marker></defs>
            <g fill="none" stroke="#334155" strokeWidth="3" markerEnd={`url(#${marker})`}>
              <path d="M740 130 V190 M740 280 V315 M740 425 V480 M740 570 V630 M740 720 V780 M740 870 V930 M740 1020 V1055 M740 1165 V1220 M740 1310 V1370" />
              <path d="M660 370 H390" strokeDasharray="8 5" /><path d="M120 370 H55 V85 H600" strokeDasharray="8 5" />
              <path d="M660 1110 H390" strokeDasharray="8 5" />
            </g>
            <g fill="#fef3c7" stroke="#b45309" strokeWidth="3"><path d="M740 315 L820 370 L740 425 L660 370 Z" /><path d="M740 1055 L820 1110 L740 1165 L660 1110 Z" /></g>
            <g direction="rtl" textAnchor="middle" fill="#78350f" fontSize="15" fontWeight="bold"><text x="740" y="365">نیاز به</text><text x="740" y="385">اصلاح؟</text><text x="740" y="1105">پیشنهاد</text><text x="740" y="1125">معتبر؟</text></g>
            <g direction="rtl" fill="#334155" fontSize="16" fontWeight="bold"><text x="850" y="455">خیر</text><text x="850" y="1195">بله</text><text x="500" y="355">بله</text><text x="500" y="1095">خیر / نامشخص</text><text x="135" y="68">بازگشت برای اصلاح</text></g>
          </svg>
          {PROCUREMENT_STAGES.map((s, i) => <button key={s.id} ref={s.status === 'active' ? current : undefined} dir="rtl" type="button" onClick={() => onOpen(s.id)} style={{ position: 'absolute', left: 600, top: positions[i], width: 280, height: 90 }} className={`rounded-xl border-2 p-2 text-right shadow-sm focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-teal-900 ${s.status === 'active' ? 'border-teal-700 bg-teal-100 ring-2 ring-teal-300' : s.status === 'done' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-400 bg-white'}`}><strong className="block">{s.title}</strong><span className="block text-xs">{s.unit}</span><span className="block text-xs font-bold">{state[s.status]} · جزئیات</span></button>)}
          {PROCUREMENT_BRANCHES.map((b, i) => <button key={b.stage.id} dir="rtl" type="button" onClick={() => onOpen(b.stage.id)} style={{ position: 'absolute', left: 120, top: i === 0 ? 325 : 1065, width: 270, height: 90 }} className="rounded-xl border-2 border-dashed border-amber-600 bg-amber-50 p-2 text-right focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-amber-900"><strong className="block">{b.stage.title}</strong><span className="block text-xs">شاخه فرضی · اجرا نشده · جزئیات</span></button>)}
          <p dir="rtl" style={{ position: 'absolute', left: 120, top: 1165, width: 270 }} className="text-xs text-slate-700">ادامه یا تجدید فقط پس از تصمیم مرجع مجاز؛ ادامه مسیر در این نمودار تعیین نشده است.</p>
        </div>
      </div>
    </div>
  </div>;
}
