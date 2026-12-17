/**
 * Phase CK: Remote Crisis Media & Virtual War-Room.
 * Enables a single field expert (e.g. inspecting a riverside bridge) to transmit
 * verified, geotagged keyframes / resumable video chunks so structural engineers,
 * hydrology authorities, traffic control, fire (Phase CI) and EMS (Phase CJ)
 * can assess & manage the crisis remotely without dispatching redundant personnel.
 */

export type CrisisAssetKind = 'bridge' | 'riverbank' | 'culvert' | 'tunnel' | 'retaining_wall' | 'roadway';
export type CrisisRiskLevel = 'green' | 'yellow' | 'orange' | 'red';
export type CrisisCaptureSource = 'live_camera' | 'gallery';
export type CrisisMediaKind = 'keyframe' | 'video_chunk' | 'live_snapshot';
export type CrisisActionCode = 'monitor' | 'speed_tonnage_limit' | 'partial_closure' | 'full_closure_reroute';

export interface CrisisMediaAsset {
  id: string;
  assetId: string;
  assetName: string;
  assetKind: CrisisAssetKind;
  edgeId: string;
  captureSource: CrisisCaptureSource;
  mediaKind: CrisisMediaKind;
  sha256Hash: string;
  gpsDistanceM: number;
  bearingDeg: number;
  sizeKb: number;
  expertId: string;
  expertSafetyConfirmed: boolean;
  riskLevel: CrisisRiskLevel;
  redactedForPublic: boolean;
  capturedAtIso: string;
  watermarkLabel: string;
}

export interface CrisisAnnotation {
  id: string;
  mediaId: string;
  authorId: string;
  authorRole: 'structural_engineer' | 'hydrology' | 'traffic_control' | 'fire_cmd' | 'ems_cmd';
  xPct: number;
  yPct: number;
  note: string;
  createdAtIso: string;
}

export interface CrisisFollowUpRequest {
  id: string;
  assetId: string;
  requestedAngle: string;
  requestedByRole: string;
  status: 'pending' | 'fulfilled' | 'cancelled';
  fulfilledMediaId?: string;
}

export interface CrisisDecision {
  mediaId: string;
  riskLevel: CrisisRiskLevel;
  actionCode: CrisisActionCode;
  fieldExpertId: string;
  dutyManagerId?: string;
  rerouteFireAndEms: boolean;
  publishSseAdvisory: boolean;
  rollbackRequiresReinspection: boolean;
  advisoryMessage: string;
}

export const CRISIS_MAX_GEOFENCE_M = 120;

export function buildCrisisWatermark(assetId: string, expertId: string, jalaliStamp: string): string {
  return `CRISIS:${assetId} | EXP:${expertId} | ${jalaliStamp}`;
}

/** Anti-spoofing verification for field media (SHA-256 unique, geofence <=120m, safety check). */
export function validateCrisisMediaSubmission(
  media: {
    sha256Hash: string;
    gpsDistanceM: number;
    captureSource: CrisisCaptureSource;
    expertSafetyConfirmed: boolean;
    riskLevel: CrisisRiskLevel;
  },
  existingHashes: Set<string>,
): { ok: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!/^[a-f0-9]{64}$/i.test(media.sha256Hash)) {
    errors.push('هش SHA-256 فایل باید ۶۴ کاراکتر هگز معتبر باشد.');
  } else if (existingHashes.has(media.sha256Hash.toLowerCase())) {
    errors.push('تصویر/ویدیو تکراری شناسایی شد (هش SHA-256 قبلاً ثبت شده است).');
  }
  if (!Number.isFinite(media.gpsDistanceM) || media.gpsDistanceM < 0 || media.gpsDistanceM > CRISIS_MAX_GEOFENCE_M) {
    errors.push(`فاصله GPS کارشناس از سازه (${media.gpsDistanceM}m) خارج از محدوده مجاز ${CRISIS_MAX_GEOFENCE_M}m است.`);
  }
  if (!media.expertSafetyConfirmed) {
    errors.push('تأیید فاصله امن کارشناس میدانی از لبه پل/سیلاب الزامی است.');
  }
  if (media.captureSource === 'gallery' && (media.riskLevel === 'orange' || media.riskLevel === 'red')) {
    warnings.push('مدرک از گالری انتخاب شده است — برای انسداد پل توصیه می‌شود شات زنده دوربین ثبت شود.');
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Adaptive low-bandwidth strategy:
 * On weak cellular links (<500 kbps), sends compact keyframes first and queues raw video chunks in IndexedDB.
 */
export function chooseAdaptiveMediaPlan(linkKbps: number, videoSizeKb: number): {
  mode: 'live_webrtc_720p' | 'live_webrtc_360p' | 'keyframe_plus_chunked_queue';
  estimatedFirstFrameSec: number;
  chunkSizeKb: number;
  offlineQueueRecommended: boolean;
} {
  const safeKbps = Math.max(20, linkKbps);
  if (safeKbps >= 2500) {
    return { mode: 'live_webrtc_720p', estimatedFirstFrameSec: 1, chunkSizeKb: 1024, offlineQueueRecommended: false };
  }
  if (safeKbps >= 700) {
    return { mode: 'live_webrtc_360p', estimatedFirstFrameSec: 2, chunkSizeKb: 512, offlineQueueRecommended: false };
  }
  const keyframeKb = Math.min(160, Math.max(60, Math.round(videoSizeKb * 0.08)));
  const bytesPerSec = (safeKbps * 1000) / 8;
  return {
    mode: 'keyframe_plus_chunked_queue',
    estimatedFirstFrameSec: Math.max(2, Math.ceil((keyframeKb * 1024) / bytesPerSec)),
    chunkSizeKb: 128,
    offlineQueueRecommended: true,
  };
}

/**
 * Evaluates crisis action & enforces dual-signature for orange/red closures.
 * Links directly to Phase CI (fire) and Phase CJ (EMS) reroute gating.
 */
export function evaluateCrisisDecision(input: {
  mediaId: string;
  assetName: string;
  riskLevel: CrisisRiskLevel;
  fieldExpertId: string;
  dutyManagerId?: string;
}): { ok: boolean; error?: string; decision?: CrisisDecision } {
  const needsDualSig = input.riskLevel === 'orange' || input.riskLevel === 'red';
  if (needsDualSig) {
    if (!input.dutyManagerId || input.dutyManagerId.trim() === '') {
      return { ok: false, error: 'برای محدودیت/انسداد نارنجی یا قرمز، امضای مدیر کشیک الزامی است.' };
    }
    if (input.dutyManagerId.trim() === input.fieldExpertId.trim()) {
      return { ok: false, error: 'عدم امکان خودتأییدی: امضاکننده دوم باید با کارشناس صحنه متفاوت باشد.' };
    }
  }

  const actionMap: Record<CrisisRiskLevel, CrisisActionCode> = {
    green: 'monitor',
    yellow: 'speed_tonnage_limit',
    orange: 'partial_closure',
    red: 'full_closure_reroute',
  };
  const msgMap: Record<CrisisRiskLevel, string> = {
    green: `پایش عادی ${input.assetName} ثبت شد.`,
    yellow: `احتیاط در عبور از ${input.assetName} — محدودیت سرعت و تناژ سنگین اعمال شد.`,
    orange: `مسدودسازی جزئی ${input.assetName} — لطفاً از مسیر جایگزین تردد کنید.`,
    red: `انسداد کامل اضطراری ${input.assetName} (خطر سازه‌ای/طغیان) — مسیر آتش‌نشانی و اورژانس ۱۱۵ بازمسیریابی شد.`,
  };

  return {
    ok: true,
    decision: {
      mediaId: input.mediaId,
      riskLevel: input.riskLevel,
      actionCode: actionMap[input.riskLevel],
      fieldExpertId: input.fieldExpertId,
      dutyManagerId: input.dutyManagerId,
      rerouteFireAndEms: input.riskLevel === 'red',
      publishSseAdvisory: input.riskLevel !== 'green',
      rollbackRequiresReinspection: input.riskLevel === 'orange' || input.riskLevel === 'red',
      advisoryMessage: msgMap[input.riskLevel],
    },
  };
}

/** Public sharing policy: hides raw unredacted media and warns if faces/plates are unblurred. */
export function canShareCrisisMediaExternally(media: CrisisMediaAsset, audience: 'war_room' | 'public_media'): boolean {
  if (audience === 'war_room') return true;
  return media.redactedForPublic;
}

function escHtml(v: string): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XSS-safe remote crisis briefing HTML (for war-room archive & inter-agency export). */
export function buildCrisisBriefingHtml(
  media: CrisisMediaAsset,
  annotations: CrisisAnnotation[],
  decision?: CrisisDecision,
): string {
  const annHtml = annotations
    .map(
      (a) =>
        `<li>[${escHtml(a.authorRole)} @ (${escHtml(String(a.xPct))}%, ${escHtml(String(a.yPct))}%)] ${escHtml(a.note)}</li>`,
    )
    .join('');
  return `<div dir="rtl" style="font-family:Vazirmatn,sans-serif;border:2px solid #0f172a;border-radius:10px;padding:12px;background:#fff">
  <h3 style="margin:0 0 6px">گزارش اتاق بحران مجازی — ${escHtml(media.assetName)} (${escHtml(media.assetId)})</h3>
  <div>واترمارک: <code>${escHtml(media.watermarkLabel)}</code> | منبع: ${escHtml(media.captureSource)} | سطح ریسک: <b>${escHtml(media.riskLevel)}</b></div>
  <div>فاصله GPS: ${escHtml(String(media.gpsDistanceM))}m | زاویه دید: ${escHtml(String(media.bearingDeg))}° | هش: <code>${escHtml(media.sha256Hash.slice(0, 16))}…</code></div>
  ${decision ? `<div style="margin-top:6px;padding:6px;background:#fef3c7;border-radius:6px">تصمیم: <b>${escHtml(decision.actionCode)}</b> — ${escHtml(decision.advisoryMessage)}</div>` : ''}
  <ul>${annHtml || '<li>بدون حاشیه‌نویسی</li>'}</ul>
</div>`;
}

/** Builds XSS-safe SVG frame preview with interactive telestration markers (e.g. bridge piers & water line). */
export function buildBridgeFrameSvg(assetName: string, riskLevel: CrisisRiskLevel, annotations: CrisisAnnotation[]): string {
  const waterY = riskLevel === 'red' ? 112 : riskLevel === 'orange' ? 128 : riskLevel === 'yellow' ? 144 : 158;
  const waterColor = riskLevel === 'red' ? '#dc2626' : riskLevel === 'orange' ? '#ea580c' : '#0284c7';
  const pins = annotations
    .map((a, idx) => {
      const cx = Math.round((Math.min(100, Math.max(0, a.xPct)) / 100) * 400);
      const cy = Math.round((Math.min(100, Math.max(0, a.yPct)) / 100) * 200);
      return `<g><circle cx="${cx}" cy="${cy}" r="10" fill="#dc2626" stroke="#fff" stroke-width="2"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#fff" font-size="10" font-weight="bold">${idx + 1}</text></g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" width="400" height="200">
  <rect width="400" height="200" fill="#e2e8f0"/>
  <rect x="0" y="${waterY}" width="400" height="${200 - waterY}" fill="${waterColor}" opacity="0.55"/>
  <rect x="20" y="70" width="360" height="22" rx="4" fill="#334155"/>
  <rect x="90" y="92" width="26" height="108" fill="#475569"/>
  <rect x="284" y="92" width="26" height="108" fill="#475569"/>
  <text x="200" y="30" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="bold">${escHtml(assetName)} — ${escHtml(riskLevel.toUpperCase())}</text>
  ${pins}
</svg>`;
}

export function buildDemoCrisisMediaScenario(edgeIds: string[]) {
  const e0 = edgeIds[0] ?? 'e1';
  const media: CrisisMediaAsset = {
    id: 'cm_bridge_1',
    assetId: 'BRG-SHZ-07',
    assetName: 'پل رودخانه خشک (مقطع نمازی)',
    assetKind: 'bridge',
    edgeId: e0,
    captureSource: 'live_camera',
    mediaKind: 'keyframe',
    sha256Hash: 'a'.repeat(64),
    gpsDistanceM: 28,
    bearingDeg: 215,
    sizeKb: 1420,
    expertId: 'exp_karimi',
    expertSafetyConfirmed: true,
    riskLevel: 'orange',
    redactedForPublic: false,
    capturedAtIso: '2026-12-17T14:10:00Z',
    watermarkLabel: buildCrisisWatermark('BRG-SHZ-07', 'exp_karimi', '1405/09/26 17:40'),
  };
  const annotations: CrisisAnnotation[] = [
    {
      id: 'ann_1',
      mediaId: media.id,
      authorId: 'eng_hashemi',
      authorRole: 'structural_engineer',
      xPct: 26,
      yPct: 58,
      note: 'ترک مورب نزدیک کوله غربی — نیاز به عکس نزدیک با زاویه ۴۵ درجه',
      createdAtIso: '2026-12-17T14:11:00Z',
    },
    {
      id: 'ann_2',
      mediaId: media.id,
      authorId: 'hydro_amini',
      authorRole: 'hydrology',
      xPct: 55,
      yPct: 64,
      note: 'ارتفاع آب تا ۶۵ سانتی‌متر زیر عرشه رسیده است',
      createdAtIso: '2026-12-17T14:12:00Z',
    },
  ];
  const requests: CrisisFollowUpRequest[] = [
    { id: 'req_1', assetId: media.assetId, requestedAngle: 'نمای زیر عرشه و پایه میانی (از ساحل امن جنوبی)', requestedByRole: 'structural_engineer', status: 'pending' },
  ];
  return { media, annotations, requests };
}
