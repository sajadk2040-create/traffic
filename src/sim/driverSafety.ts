import type { CrowdReportCategory } from './types';

function normalizePersianQuery(raw: string): string {
  return raw
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip diacritics
    .replace(/[\u200c\u200f]+/g, ' ') // ZWNJ / RLM -> space
    .replace(/[.,!؟،؛:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const VOICE_REPORT_RULES: Array<{
  category: CrowdReportCategory;
  keywords: string[];
}> = [
  { category: 'speed_cam', keywords: ['دوربین سرعت', 'سرعت سنج', 'رادار', 'کنترل سرعت', 'دوربین'] },
  { category: 'traffic_cam', keywords: ['دوربین ترافیک', 'کنترل ترافیک', 'دوربین چهارراه'] },
  {
    category: 'police_opposite',
    keywords: [
      'پلیس در لاین مجاور',
      'پلیس در لاین مخالف',
      'پلیس در لاین مقابل',
      'پلیس لاین مجاور',
      'پلیس لاین مخالف',
      'پلیس لاین مقابل',
      'پلیس در سمت مقابل',
      'پلیس در خط مقابل',
      'پلیس در خط مخالف',
      'پلیس اون طرف',
      'پلیس اون سمت',
      'پلیس سمت مقابل',
    ],
  },
  { category: 'police', keywords: ['پلیس', 'راهنمایی', 'راهور', 'گشت', 'ایست بازرسی', 'مامور'] },
  { category: 'crash', keywords: ['تصادف', 'سانحه', 'برخورد', 'واژگونی'] },
  { category: 'heavy_traffic', keywords: ['ترافیک سنگین', 'شلوغ', 'قفل', 'بند اومده', 'راهبندان', 'ترافیک'] },
  { category: 'calm_traffic', keywords: ['ترافیک روان', 'خلوت', 'آرام', 'مسیر باز'] },
  { category: 'speed_bump', keywords: ['سرعت گیر', 'دست انداز', 'گارد سرعت'] },
  { category: 'pothole', keywords: ['چاله', 'آسفالت', 'خرابی', 'حفره', 'ترک'] },
  { category: 'manhole', keywords: ['منهول', 'درپوش', 'فاضلاب', 'چاه'] },
  { category: 'street_vendor', keywords: ['سد معبر', 'بارفروش', 'وانت بار', 'میوه فروش', 'دستفروش', 'بساط'] },
  { category: 'repair_sidewalk', keywords: ['تعمیرگاه', 'اشغال پیاده راه', 'پیاده رو بسته', 'مکانیکی', 'آپاراتی'] },
  { category: 'clinic_double_park', keywords: ['پارک دوبل', 'کلینیک', 'بیمارستان', 'مطب', 'درمانگاه', 'دوبل پارک'] },
  { category: 'alley_gate', keywords: ['گیت کوچه', 'کوچه بسته', 'راهبند محلی', 'مسدودسازی کوچه', 'درب کوچه'] },
];

/**
 * Parses a natural spoken Persian phrase (e.g., "یه دوربین سرعت جلوتره") into a crowd report category.
 * Checks multi-word specific phrases before generic single words!
 */
export function parsePersianVoiceReportCommand(
  transcript: string
): { category: CrowdReportCategory; matchedKeyword: string } | null {
  const norm = normalizePersianQuery(transcript);
  if (!norm) return null;

  // Check multi-word exact phrases first for maximum precision
  let best: { category: CrowdReportCategory; matchedKeyword: string; len: number } | null = null;
  for (const rule of VOICE_REPORT_RULES) {
    for (const kw of rule.keywords) {
      if (norm.includes(kw) && (!best || kw.length > best.len)) {
        best = { category: rule.category, matchedKeyword: kw, len: kw.length };
      }
    }
  }
  return best ? { category: best.category, matchedKeyword: best.matchedKeyword } : null;
}

/** Gentle tactile vibration cues on supported mobile browsers (safe no-op on desktop). */
export function triggerHaptic(
  pattern: 'turn' | 'hazard' | 'report' | 'arrive',
  enabled = true
): boolean {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    const seq =
      pattern === 'hazard'
        ? [80, 50, 80]
        : pattern === 'arrive'
        ? [120, 60, 120, 60, 180]
        : pattern === 'report'
        ? [45]
        : [60];
    return navigator.vibrate(seq);
  } catch {
    return false;
  }
}

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
}

/** Safe Screen Wake Lock controller so driver's phone screen stays awake during navigation. */
export class WakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  async acquire(): Promise<boolean> {
    if (!this.isSupported()) return false;
    try {
      if (this.sentinel && !this.sentinel.released) return true;
      const wl = (navigator as unknown as {
        wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
      }).wakeLock;
      this.sentinel = await wl.request('screen');
      return true;
    } catch {
      return false;
    }
  }

  async release(): Promise<void> {
    try {
      if (this.sentinel && !this.sentinel.released) {
        await this.sentinel.release();
      }
    } catch { /* ignore */ }
    this.sentinel = null;
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
  length: number;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export function isVoiceCommandSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Launches one-shot Persian hands-free voice report recognition (`fa-IR`). */
export function startPersianVoiceReportListener(handlers: {
  onTranscript: (text: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    handlers.onError('این مرورگر از تشخیص گفتار فارسی (SpeechRecognition) پشتیبانی نمی‌کند؛ از دکمه‌های بزرگ لمسی استفاده کنید.');
    return null;
  }
  try {
    const rec = new Ctor();
    rec.lang = 'fa-IR';
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 2;
    rec.onresult = (ev) => {
      const first = ev.results?.[0]?.[0]?.transcript ?? '';
      if (first.trim()) handlers.onTranscript(first.trim());
    };
    rec.onerror = (ev) => {
      handlers.onError(
        ev.error === 'not-allowed'
          ? 'اجازه دسترسی به میکروفون داده نشد.'
          : 'صدایی تشخیص داده نشد؛ لطفاً واضح‌تر بگویید «دوربین سرعت»، «پلیس»، «چاله» یا «تصادف».'
      );
    };
    rec.onend = () => handlers.onEnd();
    rec.start();
    return () => {
      try { rec.stop(); } catch { /* ignore */ }
    };
  } catch {
    handlers.onError('خطا در راه‌اندازی میکروفون.');
    return null;
  }
}
