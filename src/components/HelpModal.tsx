import React from 'react';
import { X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/25 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto studio-scroll rounded-t-2xl sm:rounded-2xl bg-white border border-black/10 shadow-hud safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/5 bg-[#fafaf7]">
          <h2 className="text-sm font-extrabold text-[#1a1e21]">راهنمای سریع شیرازترافیک</h2>
          <button onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-900">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-neutral-700 leading-relaxed">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
              <div className="font-bold text-neutral-900 mb-1">رسم روان معابر (R)</div>
              کلیک اول نقطه شروع، کلیک دوم نقطه پایان. با کلیدهای <strong>Q / E</strong> ارتفاع پل و زیرگذر را عوض کنید و با <strong>Shift</strong> زاویه را قفل کنید.
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
              <div className="font-bold text-neutral-900 mb-1">ویرایشگر چراغ و لاین</div>
              در حالت انتخاب (<strong>V</strong>) روی هر تقاطع کلیک کنید تا پنل اتصالات لاین و فازهای سبز/قرمز باز شود.
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
              <div className="font-bold text-neutral-900 mb-1">اصلاح هندسی و کنارگذر (J)</div>
              تبدیل تقاطع به <strong>میدان</strong>، <strong>روگذر الماسی</strong>، <strong>چهارسطحی</strong>، <strong>کندرو موازی</strong>، <strong>کنارگذر سریع</strong> یا افزودن <strong>دوربرگردان قابل جابه‌جایی</strong>.
            </div>
            <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
              <div className="font-bold text-neutral-900 mb-1">بلوار وسط و دوربرگردان‌ها</div>
              با انتخاب هر معبر می‌توانید نوع و عرض <strong>رفوژ/بلوار وسط</strong> را عوض کنید. نشانگر <strong>دوربرگردان</strong> را مستقیماً روی معبر بکشید تا جابه‌جا شود!
            </div>
          </div>

          <div className="border-t border-neutral-100 pt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">Space</kbd> توقف/ادامه شبیه‌سازی</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">Q / E</kbd> تغییر ارتفاع پل</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">Ctrl+Z</kbd> واگرد</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">Esc</kbd> لغو رسم / بستن پنل</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">چرخ ماوس</kbd> زوم روی مکان‌نما</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-neutral-100 font-bold">کلیک میانی / Alt+درگ</kbd> جابه‌جایی نقشه</span>
          </div>
        </div>
      </div>
    </div>
  );
};
