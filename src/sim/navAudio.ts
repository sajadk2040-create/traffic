import { speakPersianDetailed, type NavStep } from './navigator';

export type NavAudioCue =
  | 'start'
  | 'turn_right'
  | 'turn_left'
  | 'uturn'
  | 'exit_right'
  | 'exit_left'
  | 'go_straight'
  | 'roundabout_1'
  | 'roundabout_2'
  | 'roundabout_3'
  | 'roundabout_4'
  | 'then_right'
  | 'then_left'
  | 'then_uturn'
  | 'then_straight'
  | 'speed_cam'
  | 'police'
  | 'crash_jam'
  | 'arrive';

export const NAV_AUDIO_CUES: Record<NavAudioCue, { url: string; label: string }> = {
  start: { url: '/audio/nav/start.mp3?v=5', label: 'مسیریاب آماده است' },
  turn_right: { url: '/audio/nav/turn_right.mp3?v=5', label: 'به راست برانید' },
  turn_left: { url: '/audio/nav/turn_left.mp3?v=5', label: 'به چپ برانید' },
  uturn: { url: '/audio/nav/uturn.mp3?v=8', label: 'دور بزنید' },
  exit_right: { url: '/audio/nav/exit_right.mp3?v=8', label: 'از سمت راست خارج شوید' },
  exit_left: { url: '/audio/nav/exit_left.mp3?v=9', label: 'از سمت چپ خارج شوید' },
  go_straight: { url: '/audio/nav/go_straight.mp3?v=5', label: 'مستقیم ادامه دهید' },
  roundabout_1: { url: '/audio/nav/roundabout_1.mp3?v=5', label: 'میدان: اولین خروجی' },
  roundabout_2: { url: '/audio/nav/roundabout_2.mp3?v=5', label: 'میدان: دومین خروجی' },
  roundabout_3: { url: '/audio/nav/roundabout_3.mp3?v=5', label: 'میدان: سومین خروجی' },
  roundabout_4: { url: '/audio/nav/roundabout_4.mp3?v=5', label: 'میدان: چهارمین خروجی' },
  then_right: { url: '/audio/nav/then_right.mp3?v=11', label: 'سپس به راست بپیچید' },
  then_left: { url: '/audio/nav/then_left.mp3?v=11', label: 'سپس به چپ بپیچید' },
  then_uturn: { url: '/audio/nav/then_uturn.mp3?v=11', label: 'سپس دور بزنید' },
  then_straight: { url: '/audio/nav/then_straight.mp3?v=11', label: 'سپس مستقیم بروید' },
  speed_cam: { url: '/audio/nav/speed_cam.mp3?v=5', label: 'دوربین کنترل سرعت' },
  police: { url: '/audio/nav/police.mp3?v=5', label: 'به پلیس نزدیک می‌شوید' },
  crash_jam: { url: '/audio/nav/crash_jam.mp3?v=5', label: 'ترافیک یا تصادف' },
  arrive: { url: '/audio/nav/arrive.mp3?v=5', label: 'به مقصد رسیدید' },
};

/** 3-mode audio setting: full spoken+alerts, alerts_only (chimes only, no speech), or muted. */
export type NavAudioMode = 'full' | 'alerts_only' | 'muted';
export const AUDIO_MODE_STORAGE_KEY = 'shiraz_nav_audio_mode_v1';

export function loadAudioMode(): NavAudioMode {
  try {
    if (typeof localStorage === 'undefined') return 'full';
    const raw = localStorage.getItem(AUDIO_MODE_STORAGE_KEY);
    return raw === 'alerts_only' || raw === 'muted' ? raw : 'full';
  } catch {
    return 'full';
  }
}

export function saveAudioMode(mode: NavAudioMode): NavAudioMode {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIO_MODE_STORAGE_KEY, mode);
    }
  } catch { /* ignore */ }
  return mode;
}

/** Road surface hazards that use strong repeating warning tones ONLY (never spoken text). */
export const SHORT_CHIME_HAZARDS = new Set<string>(['speed_bump', 'pothole', 'manhole']);

export function isShortChimeHazard(kind: string): boolean {
  return SHORT_CHIME_HAZARDS.has(kind);
}

export type VoicePackId = 'news' | 'warm';
export const VOICE_PACK_STORAGE_KEY = 'shiraz_nav_voice_pack_v1';

/** All 19 clips synthesized in `/audio/nav_warm/` (100% parity with `/audio/nav/`). */
export const WARM_PACK_READY_CUES = new Set<NavAudioCue>([
  'start',
  'turn_right',
  'turn_left',
  'uturn',
  'exit_right',
  'exit_left',
  'go_straight',
  'then_right',
  'then_left',
  'then_uturn',
  'then_straight',
  'roundabout_1',
  'roundabout_2',
  'roundabout_3',
  'roundabout_4',
  'speed_cam',
  'police',
  'crash_jam',
  'arrive',
]);

const WARM_V11_CUES = new Set<NavAudioCue>([
  'roundabout_4',
  'speed_cam',
  'police',
  'crash_jam',
  'arrive',
]);

const WARM_V13_CUES = new Set<NavAudioCue>([
  'then_left',
  'then_uturn',
]);

const WARM_V14_CUES = new Set<NavAudioCue>([
  'then_right',
  'then_straight',
]);

export function loadVoicePack(): VoicePackId {
  try {
    if (typeof localStorage === 'undefined') return 'news';
    return localStorage.getItem(VOICE_PACK_STORAGE_KEY) === 'warm' ? 'warm' : 'news';
  } catch {
    return 'news';
  }
}

export function saveVoicePack(pack: VoicePackId): VoicePackId {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_PACK_STORAGE_KEY, pack);
    }
  } catch { /* ignore */ }
  return pack;
}

export function resolveNavCueUrl(cue: NavAudioCue, pack: VoicePackId = 'news'): string {
  const base = NAV_AUDIO_CUES[cue]?.url ?? '';
  if (pack === 'warm' && WARM_PACK_READY_CUES.has(cue)) {
    const v = WARM_V14_CUES.has(cue) ? 14 : WARM_V13_CUES.has(cue) ? 13 : WARM_V11_CUES.has(cue) ? 11 : 10;
    return `/audio/nav_warm/${cue}.mp3?v=${v}`;
  }
  return base;
}

export function mapFollowupTurnToThenCue(turn?: NavStep['turn']): NavAudioCue | null {
  switch (turn) {
    case 'right':
    case 'exit_right':
      return 'then_right';
    case 'left':
    case 'exit_left':
      return 'then_left';
    case 'uturn':
      return 'then_uturn';
    case 'straight':
      return 'then_straight';
    default:
      return null;
  }
}

export const VOICE_RATE_STORAGE_KEY = 'shiraz_nav_voice_rate_v1';
export const VOICE_RATE_MIN = 0.75;
export const VOICE_RATE_MAX = 1.5;
export const VOICE_RATE_PRESETS: Array<{ rate: number; label: string }> = [
  { rate: 0.85, label: 'آرام' },
  { rate: 1.0, label: 'عادی' },
  { rate: 1.2, label: 'سریع' },
  { rate: 1.35, label: 'تند' },
];

export function clampVoiceRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1.0;
  return Number(Math.max(VOICE_RATE_MIN, Math.min(VOICE_RATE_MAX, rate)).toFixed(2));
}

export function loadVoiceRate(): number {
  try {
    if (typeof localStorage === 'undefined') return 1.0;
    const raw = Number(localStorage.getItem(VOICE_RATE_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampVoiceRate(raw) : 1.0;
  } catch {
    return 1.0;
  }
}

export function saveVoiceRate(rate: number): number {
  const clamped = clampVoiceRate(rate);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_RATE_STORAGE_KEY, String(clamped));
    }
  } catch { /* ignore */ }
  updateActiveNavAudioRate(clamped);
  return clamped;
}

export function updateActiveNavAudioRate(rate: number): void {
  const clamped = clampVoiceRate(rate);
  try {
    if (activeBufferSrc) {
      activeBufferSrc.playbackRate.value = clamped;
    }
    if (activeAudioEl) {
      activeAudioEl.playbackRate = clamped;
    }
    audioCache.forEach((el) => {
      el.playbackRate = clamped;
    });
  } catch { /* ignore */ }
}

export function mapHazardToAudioCue(kind: string): NavAudioCue | null {
  switch (kind) {
    case 'speed_cam':
    case 'traffic_cam':
      return 'speed_cam';
    case 'police':
    case 'police_opposite':
      return 'police';
    case 'crash':
    case 'heavy_traffic':
      return 'crash_jam';
    // speed_bump, pothole & manhole deliberately use repeating warning tones ONLY (no spoken text)
    case 'speed_bump':
    case 'pothole':
    case 'manhole':
    default:
      return null;
  }
}

export function mapTurnToAudioCue(turn: NavStep['turn']): NavAudioCue | null {
  switch (turn) {
    case 'start':
      return 'start';
    case 'right':
      return 'turn_right';
    case 'left':
      return 'turn_left';
    case 'uturn':
      return 'uturn';
    case 'exit_right':
      return 'exit_right';
    case 'exit_left':
      return 'exit_left';
    case 'straight':
      return 'go_straight';
    case 'arrive':
      return 'arrive';
    default:
      return null;
  }
}

/** Detects roundabout exit phrases, U-turns, and left/right exits or falls back to turn direction. */
export function mapStepToAudioCue(turn: NavStep['turn'], instruction = ''): NavAudioCue | null {
  const norm = instruction.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u064B-\u065F]/g, '');
  if (norm.includes('سمت چپ خارج')) return 'exit_left';
  if (norm.includes('سمت راست خارج')) return 'exit_right';
  if (norm.includes('دور بزنید') || norm.includes('دوربرگردان')) return 'uturn';
  if (norm.includes('میدان')) {
    if (/اول|۱|(?<!\d)1(?!\d)/.test(norm)) return 'roundabout_1';
    if (/دوم|۲|(?<!\d)2(?!\d)/.test(norm)) return 'roundabout_2';
    if (/سوم|۳|(?<!\d)3(?!\d)/.test(norm)) return 'roundabout_3';
    if (/چهارم|۴|(?<!\d)4(?!\d)/.test(norm)) return 'roundabout_4';
  }
  return mapTurnToAudioCue(turn);
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeBufferSrc: AudioBufferSourceNode | null = null;
const audioCache = new Map<string, HTMLAudioElement>();
const decodedCueCache = new Map<string, { buf: AudioBuffer; gain: number }>();

function computeNormalizationGain(buf: AudioBuffer): number {
  let peak = 0;
  let sumSq = 0;
  let activeCount = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
      if (a > 0.015) {
        sumSq += a * a;
        activeCount++;
      }
    }
  }
  if (peak < 0.005 || activeCount === 0) return 1.0;
  const activeRms = Math.sqrt(sumSq / activeCount);
  const targetRms = 0.22;
  const byRms = targetRms / activeRms;
  const maxSafeByPeak = 0.94 / peak;
  return Math.max(0.75, Math.min(3.5, Math.min(byRms, maxSafeByPeak)));
}

let activeSeqToken = 0;

export function stopActiveNavAudio(): void {
  activeSeqToken++;
  try {
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl = null;
    }
  } catch { /* ignore */ }
  try {
    if (activeBufferSrc) {
      activeBufferSrc.stop();
      activeBufferSrc.disconnect();
      activeBufferSrc = null;
    }
  } catch { /* ignore */ }
}

/**
 * Plays a pre-recorded offline Persian news-style MP3 cue bundled in `/audio/nav/*.mp3`.
 * Automatically normalizes RMS/peak loudness across all clips so quiet TTS generations
 * (e.g. shorter phrases) match the exact broadcast level of the rest of the pack.
 * Falls back cleanly to `HTMLAudioElement` (pitch-preserved) and then Web Speech API.
 */
export async function playNavCue(
  cue: NavAudioCue,
  opts: {
    enabled?: boolean;
    audioMode?: NavAudioMode;
    useEmbeddedPack?: boolean;
    voicePack?: VoicePackId;
    rate?: number;
    voiceUri?: string;
    fallbackText?: string;
    priority?: 'urgent' | 'normal';
    awaitEnd?: boolean;
  } = {}
): Promise<'mp3' | 'tts' | 'none'> {
  if (opts.enabled === false) return 'none';
  if (opts.audioMode === 'muted' || opts.audioMode === 'alerts_only') return 'none';
  const meta = NAV_AUDIO_CUES[cue];
  if (!meta) return 'none';
  const url = resolveNavCueUrl(cue, opts.voicePack ?? 'news');

  const rate = clampVoiceRate(opts.rate ?? 1.0);
  const tryMp3 = opts.useEmbeddedPack !== false && typeof Audio !== 'undefined';
  if (tryMp3) {
    // 1. Try loudness-leveled Web Audio playback (guarantees uniform volume across all clips)
    try {
      const ctx = getAlertAudioCtx();
      if (ctx) {
        let entry = decodedCueCache.get(url);
        if (!entry) {
          const resp = await fetch(url);
          if (resp.ok) {
            const arr = await resp.arrayBuffer();
            const buf = await ctx.decodeAudioData(arr);
            entry = { buf, gain: computeNormalizationGain(buf) };
            decodedCueCache.set(url, entry);
          }
        }
        // Keep pitch-preserving HTMLAudioElement when user dramatically speeds up/down an already-loud clip
        const shouldUseNormalized = entry && (entry.gain > 1.2 || Math.abs(rate - 1.0) <= 0.15);
        if (entry && shouldUseNormalized) {
          stopActiveNavAudio();
          if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
          const src = ctx.createBufferSource();
          src.buffer = entry.buf;
          src.playbackRate.value = rate;
          const gainNode = ctx.createGain();
          gainNode.gain.value = entry.gain;
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -16;
          comp.knee.value = 12;
          comp.ratio.value = 3;
          comp.attack.value = 0.004;
          comp.release.value = 0.12;
          src.connect(gainNode);
          gainNode.connect(comp);
          comp.connect(ctx.destination);
          activeBufferSrc = src;
          if (opts.awaitEnd) {
            await new Promise<void>((resolve) => {
              src.onended = () => {
                if (activeBufferSrc === src) activeBufferSrc = null;
                resolve();
              };
              src.start(0);
            });
          } else {
            src.onended = () => {
              if (activeBufferSrc === src) activeBufferSrc = null;
            };
            src.start(0);
          }
          return 'mp3';
        }
      }
    } catch {
      // Fall through to standard HTMLAudioElement playback
    }

    // 2. Fallback: pitch-preserving HTMLAudioElement at max volume
    try {
      stopActiveNavAudio();
      let el = audioCache.get(url);
      if (!el) {
        el = new Audio(url);
        el.preload = 'auto';
        audioCache.set(url, el);
      }
      el.currentTime = 0;
      el.volume = 1.0;
      el.playbackRate = rate;
      if ('preservesPitch' in el) {
        (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
      }
      if ('webkitPreservesPitch' in el) {
        (el as HTMLAudioElement & { webkitPreservesPitch: boolean }).webkitPreservesPitch = true;
      }
      activeAudioEl = el;
      if (opts.awaitEnd) {
        await new Promise<void>((resolve) => {
          const done = () => {
            el?.removeEventListener('ended', done);
            el?.removeEventListener('error', done);
            resolve();
          };
          el.addEventListener('ended', done, { once: true });
          el.addEventListener('error', done, { once: true });
          el.play().catch(done);
        });
      } else {
        await el.play();
      }
      return 'mp3';
    } catch {
      // Autoplay restriction or missing audio file -> fall through to TTS gracefully
    }
  }

  if (opts.fallbackText) {
    const res = speakPersianDetailed(opts.fallbackText, {
      enabled: true,
      rate: opts.rate,
      voiceUri: opts.voiceUri,
      priority: opts.priority,
    });
    return res.spoken ? 'tts' : 'none';
  }
  return 'none';
}

/**
 * Plays a sequence of cues back-to-back (e.g. `['turn_right', 'then_left']`) with a brief
 * natural breath pause so compound nested maneuvers sound fluent and unambiguous.
 */
export async function playNavCueSequence(
  cues: NavAudioCue[],
  opts: {
    enabled?: boolean;
    audioMode?: NavAudioMode;
    useEmbeddedPack?: boolean;
    voicePack?: VoicePackId;
    rate?: number;
    voiceUri?: string;
    fallbackText?: string;
    priority?: 'urgent' | 'normal';
    gapMs?: number;
  } = {}
): Promise<'mp3' | 'tts' | 'none'> {
  if (cues.length === 0) return 'none';
  if (cues.length === 1) return playNavCue(cues[0], opts);
  if (opts.enabled === false || opts.audioMode === 'muted' || opts.audioMode === 'alerts_only') {
    return 'none';
  }
  const token = ++activeSeqToken;
  const gapMs = opts.gapMs ?? 125;
  let lastResult: 'mp3' | 'tts' | 'none' = 'none';
  for (let i = 0; i < cues.length; i++) {
    if (token !== activeSeqToken) return lastResult;
    const res = await playNavCue(cues[i], {
      ...opts,
      fallbackText: i === 0 ? opts.fallbackText : undefined,
      awaitEnd: i < cues.length - 1,
    });
    lastResult = res;
    if (res !== 'mp3') return res; // TTS fallback already spoke the full combined sentence
    if (i < cues.length - 1 && token === activeSeqToken) {
      await new Promise((r) => window.setTimeout(r, gapMs));
    }
  }
  return lastResult;
}

/** Soft 2-tone WebAudio confirmation chime for instant tactile feedback on report submission. */
export function playReportChime(enabled = true): boolean {
  if (!enabled || typeof window === 'undefined') return false;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(990, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
    window.setTimeout(() => ctx.close().catch(() => {}), 300);
    return true;
  } catch {
    return false;
  }
}

export type HazardChimeKind = 'bump' | 'pothole' | 'camera' | 'police' | 'urgent';

export const HAZARD_ALERT_WAVS: Record<HazardChimeKind, string> = {
  bump: '/audio/alerts/bump.wav?v=7',
  pothole: '/audio/alerts/pothole.wav?v=7',
  camera: '/audio/alerts/camera.wav?v=7',
  police: '/audio/alerts/police.wav?v=7',
  urgent: '/audio/alerts/urgent.wav?v=7',
};

const alertWavCache = new Map<HazardChimeKind, HTMLAudioElement>();

let sharedAlertCtx: AudioContext | null = null;
function getAlertAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAlertCtx || sharedAlertCtx.state === 'closed') {
    sharedAlertCtx = new Ctx();
  }
  if (sharedAlertCtx.state === 'suspended') {
    sharedAlertCtx.resume().catch(() => {});
  }
  return sharedAlertCtx;
}

/** Adaptive repeat cadence: faster pulsing as the driver gets closer to the bump/pothole. */
export function getHazardRepeatIntervalMs(distM?: number): number {
  if (typeof distM === 'number' && distM <= 85) return 750;
  if (typeof distM === 'number' && distM <= 160) return 1050;
  return 1350;
}

function playFallbackSineBell(kind: HazardChimeKind): boolean {
  try {
    const ctx = getAlertAudioCtx();
    if (!ctx) return false;
    const now = ctx.currentTime;
    const note = (offset: number, dur: number, freq: number, amp = 0.28) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(amp, now + offset + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.01);
    };
    if (kind === 'bump') { note(0, 0.24, 587.33); note(0.16, 0.34, 880); }
    else if (kind === 'pothole') { note(0, 0.22, 1174.66); note(0.15, 0.3, 783.99); }
    else if (kind === 'camera') { note(0, 0.22, 987.77); note(0.13, 0.3, 1318.51); }
    else if (kind === 'police') { note(0, 0.14, 830.61); note(0.13, 0.14, 830.61); note(0.26, 0.26, 1046.5); }
    else { note(0, 0.15, 987.77); note(0.11, 0.19, 1318.51); note(0.31, 0.15, 987.77); note(0.42, 0.26, 1318.51); }
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a studio-rendered normalized bell WAV chime (`-1.5 dBFS`) from `/audio/alerts/*.wav`,
 * with pure-sine Web Audio bell fallback. Zero harsh sawtooth/triangle buzz.
 */
export function playHazardAlertChime(kind: HazardChimeKind = 'bump', enabled = true): boolean {
  if (!enabled || typeof window === 'undefined') return false;
  if (typeof Audio !== 'undefined') {
    try {
      const url = HAZARD_ALERT_WAVS[kind];
      let el = alertWavCache.get(kind);
      if (!el) {
        el = new Audio(url);
        el.preload = 'auto';
        alertWavCache.set(kind, el);
      }
      el.currentTime = 0;
      el.volume = 1.0;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => { playFallbackSineBell(kind); });
      }
      return true;
    } catch {
      return playFallbackSineBell(kind);
    }
  }
  return playFallbackSineBell(kind);
}

/** Demonstrates how a repeating hazard alert pulses as a driver approaches (e.g. 3 pulses). */
export function playHazardAlertRepeatPreview(kind: HazardChimeKind = 'bump', count = 3, intervalMs = 850): () => void {
  let i = 0;
  playHazardAlertChime(kind, true);
  i++;
  const timer = window.setInterval(() => {
    if (i >= count) {
      window.clearInterval(timer);
      return;
    }
    playHazardAlertChime(kind, true);
    i++;
  }, intervalMs);
  return () => window.clearInterval(timer);
}
