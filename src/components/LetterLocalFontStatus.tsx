import React, { useEffect, useState } from 'react';
import { probeDemoLocalMitra, type LocalFontProbeResult } from './letterLocalFont';

/** Local availability is advisory only; no font list, server request, or upload. */
export function LetterLocalFontStatus() {
  const [check, setCheck] = useState(0), [status, setStatus] = useState<LocalFontProbeResult | 'checking'>('checking');
  useEffect(() => {
    let active = true;
    setStatus('checking');
    void probeDemoLocalMitra().then(result => { if (active) setStatus(result); });
    return () => { active = false; };
  }, [check]);
  return <div className="my-1 text-xs leading-6 text-slate-600" role="group" aria-label="وضعیت قلم محلی B Mitra">
    <span role="status" aria-live="polite">
      {status === 'checking' ? 'در حال بررسی دسترسی محلی به B Mitra…' : status === 'available' ? 'مرورگر توانست قلم محلی B Mitra را بارگذاری کند؛ وجود نسخه ضخیم و نمایش در Word جداگانه بررسی نشده است.' : status === 'unsupported' ? 'این مرورگر امکان بررسی قلم محلی را ارائه نمی‌کند؛ ممکن است قلم جایگزین نمایش داده شود.' : 'دسترسی به B Mitra در مرورگر تأیید نشد؛ ممکن است نصب نباشد یا مرورگر دسترسی را محدود کند و قلم جایگزین نمایش داده شود.'}
    </span>{' '}قلم در نمونه توزیع نمی‌شود؛ در Word نیز باید نسخه مجاز روی دستگاه مقصد موجود باشد. <button type="button" className="min-h-[44px] px-1 text-sky-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={() => setCheck(value => value + 1)}>بررسی دوباره قلم</button>
    <span className="block">قالب و بارگذاری مشترک راهبر هنوز به احراز هویت و ذخیره‌سازی واقعی متصل نیست.</span>
  </div>;
}
