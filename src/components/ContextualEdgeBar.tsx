import React from 'react';
import {
  Building,
  CloudRain,
  GitCompare,
  Layers,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { createChangeCard } from '../sim/changeProposals';
import { setEdgeWaterDepth } from '../sim/hazardMatrix';
import type { ShirazNetwork } from '../sim/types';

export interface ContextualEdgeBarProps {
  net: ShirazNetwork;
  edgeId: string;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onOpenTisOnEdge: (edgeId: string) => void;
  onOpenOpsLab: () => void;
  onOpenGradeLoops?: () => void;
  onClearSelection: () => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const ContextualEdgeBar: React.FC<ContextualEdgeBarProps> = ({
  net,
  edgeId,
  onUpdateNetwork,
  onOpenTisOnEdge,
  onOpenOpsLab,
  onOpenGradeLoops,
  onClearSelection,
  onToast,
}) => {
  const edge = net.edges[edgeId];
  if (!edge) return null;
  const floodOv = net.hazardMatrix?.floodOverrides[edgeId];
  const isFloodBlocked = Boolean(floodOv && floodOv.depthCm > 25);

  return (
    <div
      dir="rtl"
      className="fixed bottom-20 sm:bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar max-w-[calc(100vw-1rem)] items-center justify-start sm:justify-center gap-1.5 px-3 py-2 rounded-2xl bg-slate-900/95 text-white shadow-2xl border border-white/15 backdrop-blur-md text-[10px]"
    >
      <span className="font-extrabold text-sky-300 max-w-[140px] truncate px-1" title={edge.name || edge.id}>
        {edge.name || edge.id}
      </span>

      <span className="h-4 w-px bg-white/20" />

      {/* Speed quick adjust */}
      <div className="flex items-center gap-0.5 bg-white/10 rounded-lg px-1 py-0.5 tabular-nums">
        <button
          onClick={() =>
            onUpdateNetwork((d) => {
              const e = d.edges[edgeId];
              if (e) e.speedLimit = Math.max(20, e.speedLimit - 10);
            }, true)
          }
          className="p-0.5 hover:bg-white/20 rounded"
          title="کاهش سرعت مجاز"
        >
          <Minus className="w-3 h-3" />
        </button>
        <span className="px-1 font-bold">{edge.speedLimit} km/h</span>
        <button
          onClick={() =>
            onUpdateNetwork((d) => {
              const e = d.edges[edgeId];
              if (e) e.speedLimit = Math.min(120, e.speedLimit + 10);
            }, true)
          }
          className="p-0.5 hover:bg-white/20 rounded"
          title="افزایش سرعت مجاز"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>

      {/* Add lane */}
      <button
        onClick={() => {
          onUpdateNetwork((d) => {
            const e = d.edges[edgeId];
            if (e) e.lanesForward = Math.min(6, e.lanesForward + 1);
          }, true);
          onToast('یک لاین به معبر اضافه شد');
        }}
        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-bold"
        title="افزودن ۱ لاین حرکتی"
      >
        +۱ لاین ({edge.lanesForward})
      </button>

      {/* Flood toggle */}
      <button
        onClick={() => {
          const nextCm = isFloodBlocked ? 0 : 35;
          onUpdateNetwork((d) => { setEdgeWaterDepth(d, edgeId, nextCm); }, true);
          onToast(nextCm > 0 ? `${edge.name || edge.id} در اثر آب‌گرفتگی 35cm مسدود شد` : 'آب‌گرفتگی معبر برطرف شد');
        }}
        className={`flex items-center gap-1 px-2 py-1 rounded-lg font-bold transition ${
          isFloodBlocked ? 'bg-rose-600 text-white' : 'bg-sky-700/80 hover:bg-sky-600 text-white'
        }`}
        title="تغییر سریع وضعیت آب‌گرفتگی و انسداد"
      >
        <CloudRain className="w-3 h-3" />
        {isFloodBlocked ? 'خشک‌سازی' : 'آب‌گرفتگی'}
      </button>

      {/* Propose A/B Change Card */}
      <button
        onClick={() => {
          onUpdateNetwork((d) => {
            createChangeCard(d, {
              title: `اصلاح پیشنهادی ${edge.name || edge.id}`,
              kind: 'widen',
              edgeIds: [edgeId],
              submitForReview: true,
            });
          }, false);
          onOpenOpsLab();
          onToast('کارت تغییر A/B روی این معبر ساخته شد');
        }}
        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 font-bold"
        title="ایجاد کارت تغییر A/B برای بررسی معاونت"
      >
        <GitCompare className="w-3 h-3" /> A/B
      </button>

      {/* TIS study */}
      <button
        onClick={() => onOpenTisOnEdge(edgeId)}
        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 font-bold"
        title="مطالعه ترافیک‌زایی (TIS) مجاور این معبر"
      >
        <Building className="w-3 h-3" /> TIS
      </button>

      {/* Loops / Structures / Execution Plan */}
      {onOpenGradeLoops && (
        <button
          onClick={onOpenGradeLoops}
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 font-bold"
          title="افزودن/حذف لوپ و رمپ روی زیرگذر، روگذر، تونل و پل + پلان اجرایی"
        >
          <Layers className="w-3 h-3" /> لوپ / سازه
        </button>
      )}

      <button
        onClick={onClearSelection}
        className="p-1 rounded-lg hover:bg-white/20 text-slate-300"
        title="بستن نوار اقدام"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
