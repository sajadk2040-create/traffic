import React, { useMemo, useState } from 'react';
import type { ShirazNetwork } from '../sim/types';
import { publishLiveNavEvent } from '../sim/liveNavSync';
import {
  buildBridgeFrameSvg,
  buildDemoCrisisMediaScenario,
  canShareCrisisMediaExternally,
  chooseAdaptiveMediaPlan,
  evaluateCrisisDecision,
  validateCrisisMediaSubmission,
  type CrisisAnnotation,
  type CrisisCaptureSource,
  type CrisisFollowUpRequest,
  type CrisisRiskLevel,
} from '../sim/crisisMedia';

interface CrisisMediaTabProps {
  net: ShirazNetwork;
  edgeIds: string[];
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

export const CrisisMediaTab: React.FC<CrisisMediaTabProps> = ({ edgeIds, onToast }) => {
  const demo = useMemo(() => buildDemoCrisisMediaScenario(edgeIds), [edgeIds]);
  const [riskLevel, setRiskLevel] = useState<CrisisRiskLevel>(demo.media.riskLevel);
  const [captureSource, setCaptureSource] = useState<CrisisCaptureSource>(demo.media.captureSource);
  const [linkKbps, setLinkKbps] = useState(420);
  const [safetyOk, setSafetyOk] = useState(true);
  const [redacted, setRedacted] = useState(false);
  const [dutyManagerId, setDutyManagerId] = useState('mgr_moradi');
  const [annotations, setAnnotations] = useState<CrisisAnnotation[]>(demo.annotations);
  const [newNote, setNewNote] = useState('پایش شمع شرقی — آبشستگی جزئی');
  const [newRole, setNewRole] = useState<CrisisAnnotation['authorRole']>('structural_engineer');
  const [requests, setRequests] = useState<CrisisFollowUpRequest[]>(demo.requests);
  const [angleText, setAngleText] = useState('بالادست رودخانه — نمای خط تراز دیواره');
  const [lastDecisionMsg, setLastDecisionMsg] = useState<string>('');

  const activeMedia = useMemo(
    () => ({ ...demo.media, riskLevel, captureSource, expertSafetyConfirmed: safetyOk, redactedForPublic: redacted }),
    [demo.media, riskLevel, captureSource, safetyOk, redacted],
  );

  const adaptive = useMemo(() => chooseAdaptiveMediaPlan(linkKbps, activeMedia.sizeKb), [linkKbps, activeMedia.sizeKb]);
  const validation = useMemo(
    () => validateCrisisMediaSubmission(activeMedia, new Set<string>()),
    [activeMedia],
  );
  const svgDataUri = useMemo(() => {
    const svg = buildBridgeFrameSvg(activeMedia.assetName, riskLevel, annotations);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [activeMedia.assetName, riskLevel, annotations]);

  const handleAddPin = () => {
    if (!newNote.trim()) return;
    const idx = annotations.length;
    setAnnotations((prev) => [
      ...prev,
      {
        id: `ann_${Date.now()}`,
        mediaId: activeMedia.id,
        authorId: 'remote_eng',
        authorRole: newRole,
        xPct: Math.min(90, 20 + idx * 18),
        yPct: Math.min(82, 46 + (idx % 2) * 16),
        note: newNote.trim(),
        createdAtIso: new Date().toISOString(),
      },
    ]);
    setNewNote('');
    onToast('حاشیه‌نویسی کارشناس روی فریم ثبت شد (بدون نیاز به اعزام به صحنه).');
  };

  const handleAddRequest = () => {
    if (!angleText.trim()) return;
    setRequests((prev) => [
      {
        id: `req_${Date.now()}`,
        assetId: activeMedia.assetId,
        requestedAngle: angleText.trim(),
        requestedByRole: newRole,
        status: 'pending',
      },
      ...prev,
    ]);
    setAngleText('');
    onToast('درخواست شات تکمیلی برای همان کارشناس میدانی ارسال شد.');
  };

  const handleIssueDecision = () => {
    if (!validation.ok) {
      onToast(validation.errors[0] ?? 'خطا در اعتبارسنجی مدرک میدانی', 'warn');
      return;
    }
    const res = evaluateCrisisDecision({
      mediaId: activeMedia.id,
      assetName: activeMedia.assetName,
      riskLevel,
      fieldExpertId: activeMedia.expertId,
      dutyManagerId,
    });
    if (!res.ok || !res.decision) {
      onToast(res.error ?? 'امضای دوم الزامی است.', 'warn');
      return;
    }
    setLastDecisionMsg(res.decision.advisoryMessage);
    if (res.decision.publishSseAdvisory) {
      publishLiveNavEvent({
        kind: 'emergency_applied',
        edgeIds: [activeMedia.edgeId],
        priority: riskLevel === 'red' ? 'P0' : 'P1',
        confidential: false,
        message: res.decision.advisoryMessage,
      });
    }
    onToast(`تصمیم ${res.decision.actionCode} ثبت شد${res.decision.rerouteFireAndEms ? ' و مسیر امداد بازمسیریابی شد.' : '.'}`);
  };

  return (
    <div className="space-y-3 text-xs" dir="rtl">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-indigo-950">📹 فاز CK — اتاق بحران مجازی (پایش تصویری/ویدیویی از راه دور)</div>
          <span className="rounded-full bg-white border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
            واترمارک: {activeMedia.watermarkLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px]">
          <label className="space-y-1">
            <span className="font-bold text-slate-700">سطح ریسک پل/سازه</span>
            <select
              value={riskLevel}
              onChange={(e) => setRiskLevel(e.target.value as CrisisRiskLevel)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="green">سبز — پایش عادی</option>
              <option value="yellow">زرد — محدودیت سرعت/تناژ</option>
              <option value="orange">نارنجی — انسداد جزئی (دوامضایی)</option>
              <option value="red">قرمز — انسداد کامل + بازمسیریابی امداد</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-700">منبع ضبط</span>
            <select
              value={captureSource}
              onChange={(e) => setCaptureSource(e.target.value as CrisisCaptureSource)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="live_camera">دوربین زنده درون‌برنامه‌ای</option>
              <option value="gallery">انتخاب از گالری (دارای هشدار)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-700">سرعت اینترنت صحنه (kbps): {linkKbps}</span>
            <input
              type="range"
              min={80}
              max={4000}
              step={20}
              value={linkKbps}
              onChange={(e) => setLinkKbps(Number(e.target.value))}
              className="w-full studio-range"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-700">امضاکننده دوم (مدیر کشیک)</span>
            <input
              value={dutyManagerId}
              onChange={(e) => setDutyManagerId(e.target.value)}
              placeholder="mgr_moradi"
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <label className="flex items-center gap-1.5 font-bold text-slate-700">
            <input type="checkbox" checked={safetyOk} onChange={(e) => setSafetyOk(e.target.checked)} />
            تأیید فاصله امن کارشناس صحنه از لبه پل/سیلاب
          </label>
          <label className="flex items-center gap-1.5 font-bold text-slate-700">
            <input type="checkbox" checked={redacted} onChange={(e) => setRedacted(e.target.checked)} />
            تارکردن چهره و پلاک‌ها برای انتشار عمومی
          </label>
          <span className="text-[10.5px] text-slate-600">
            حالت ارسال تطبیقی: <b>{adaptive.mode}</b> (اولین فریم ≈ {adaptive.estimatedFirstFrameSec}s
            {adaptive.offlineQueueRecommended ? ' · صف آفلاین IndexedDB فعال' : ''})
          </span>
        </div>

        {!validation.ok && (
          <div className="rounded-lg bg-rose-100 border border-rose-300 px-2.5 py-1.5 text-[11px] text-rose-900">
            {validation.errors.join(' · ')}
          </div>
        )}
        {validation.warnings.length > 0 && (
          <div className="rounded-lg bg-amber-100 border border-amber-300 px-2.5 py-1.5 text-[11px] text-amber-900">
            ⚠️ {validation.warnings.join(' · ')}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleIssueDecision}
            className="rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold px-3 py-1.5"
          >
            ثبت تصمیم دوامضایی و اعمال روی نقشه/SSE
          </button>
          <span className="self-center text-[10.5px] font-bold text-slate-600">
            اجازه انتشار عمومی/رسانه‌ای: {canShareCrisisMediaExternally(activeMedia, 'public_media') ? '✅ مجاز (تارشده)' : '🔒 قفل (محرمانه اتاق بحران)'}
          </span>
        </div>
        {lastDecisionMsg && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-300 px-2.5 py-1.5 text-[11px] text-emerald-950 font-bold">
            ✅ {lastDecisionMsg}
          </div>
        )}
      </div>

      {/* Interactive Telestration Frame & Follow-up Angle Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div className="font-extrabold text-slate-900">🖼️ فریم زنده/کلیدی با حاشیه‌نویسی مشترک مهندسان</div>
          <img
            src={svgDataUri}
            alt="فریم بازرسی پل"
            className="w-full rounded-lg border border-slate-200 bg-slate-100"
          />
          <div className="space-y-1 text-[10.5px]">
            {annotations.map((a, idx) => (
              <div key={a.id} className="rounded bg-slate-50 border border-slate-200 px-2 py-1">
                <b className="text-rose-700">#{idx + 1}</b> [{a.authorRole}] {a.note}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as CrisisAnnotation['authorRole'])}
              className="rounded border border-slate-300 px-2 py-1 text-[10.5px] bg-white"
            >
              <option value="structural_engineer">مهندس سازه</option>
              <option value="hydrology">کارشناس آب</option>
              <option value="traffic_control">کنترل ترافیک</option>
              <option value="fire_cmd">فرمانده آتش‌نشانی</option>
              <option value="ems_cmd">فرمانده ۱۱۵</option>
            </select>
            <input
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="یادداشت فنی روی تصویر..."
              className="flex-1 min-w-[140px] rounded border border-slate-300 px-2 py-1 text-[10.5px]"
            />
            <button type="button" onClick={handleAddPin} className="rounded bg-slate-900 text-white px-2.5 py-1 text-[10.5px] font-bold">
              ثبت پین
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div className="font-extrabold text-slate-900">📸 چک‌لیست درخواست زاویه تکمیلی (کاهش حضور فیزیکی)</div>
          <div className="text-[10.5px] text-slate-600">
            به‌جای اعزام چند کارشناس دیگر به صحنه، همان کارشناس مستقر زوایای موردنیاز را با مهر زمانی و GPS ثبت می‌کند:
          </div>
          <div className="space-y-1.5">
            {requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10.5px]">
                <span>
                  <b>[{r.requestedByRole}]</b> {r.requestedAngle}
                </span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 font-bold ${r.status === 'fulfilled' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {r.status === 'fulfilled' ? 'ارسال شد' : 'در انتظار'}
                </span>
              </div>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input
              value={angleText}
              onChange={(e) => setAngleText(e.target.value)}
              placeholder="مثلاً: نمای تکیه‌گاه شمالی با زوم روی ترک..."
              className="flex-1 rounded border border-slate-300 px-2 py-1 text-[10.5px]"
            />
            <button type="button" onClick={handleAddRequest} className="rounded bg-indigo-600 text-white px-2.5 py-1 text-[10.5px] font-bold">
              درخواست شات
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
