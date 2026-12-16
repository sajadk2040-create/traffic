import React from 'react';
import {
  Building2,
  ClipboardCheck,
  Compass,
  Fuel,
  GraduationCap,
  HardHat,
  KeyRound,
  Lock,
  Navigation,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { switchOrgRole } from '../sim/orgRbac';
import type { OrgRoleId, ShirazNetwork } from '../sim/types';

export interface PortalEntryModalProps {
  open: boolean;
  onClose: () => void;
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onOpenNavigatorGuest: () => void;
  onOpenFacilitiesGuest: () => void;
  onOpenGovernance: () => void;
  onOpenCompliance: () => void;
  onOpenGradeLoops: () => void;
  onOpenSecurityAdmin: () => void;
  onOpenPricingAcademic?: () => void;
  onToast: (text: string, tone?: 'ok' | 'warn') => void;
}

interface OrgPortalCard {
  id: string;
  title: string;
  subtitle: string;
  authBadge: string;
  roleId: OrgRoleId;
  colorCls: string;
  icon: React.ComponentType<{ className?: string }>;
  target: 'governance' | 'compliance' | 'loops' | 'security' | 'academic';
}

const ORG_PORTALS: OrgPortalCard[] = [
  {
    id: 'p_deputy',
    title: 'معاونت و سازمان‌های تابعه',
    subtitle: 'ریلی، مسافر، بار، ایمنی و مطالعات ترافیک (سهمیه ۱۰ کاربر)',
    authBadge: 'نام کاربری / SSO',
    roleId: 'deputy',
    colorCls: 'border-sky-300 bg-sky-50/70 hover:bg-sky-50',
    icon: Building2,
    target: 'governance',
  },
  {
    id: 'p_control',
    title: 'پلیس راهور و مرکز کنترل',
    subtitle: 'درگاه ایزوله ANPR، ثبت تصادفات رسمی و پایش لحظه‌ای',
    authBadge: 'MFA اجباری + IP مجاز',
    roleId: 'control_center',
    colorCls: 'border-rose-300 bg-rose-50/70 hover:bg-rose-50',
    icon: ShieldAlert,
    target: 'governance',
  },
  {
    id: 'p_inspector',
    title: 'بازرس میدانی و معاینه فنی',
    subtitle: 'رابط سریع موبایل، استعلام برخط مجوز بار و اسکن QR',
    authBadge: 'OTP پیامکی موبایل',
    roleId: 'field_inspector',
    colorCls: 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50',
    icon: ClipboardCheck,
    target: 'compliance',
  },
  {
    id: 'p_consultant',
    title: 'مهندسین مشاور و پیمانکاران',
    subtitle: 'طراحی لوپ/رمپ، متره BoQ، پلان اجرایی و مطالعات TIS',
    authBadge: 'حساب پروژه‌محور + انقضا',
    roleId: 'studies_dir',
    colorCls: 'border-violet-300 bg-violet-50/70 hover:bg-violet-50',
    icon: HardHat,
    target: 'loops',
  },
  {
    id: 'p_academic',
    title: 'دانشجویان، اساتید و پژوهشگران',
    subtitle: 'پایان‌نامه، آزمایشگاه کلاسی (۱۵ صندلی) و تخفیف ایمیل .ac.ir',
    authBadge: 'ایمیل .ac.ir / کارت دانشجویی',
    roleId: 'studies_dir',
    colorCls: 'border-indigo-300 bg-indigo-50/70 hover:bg-indigo-50',
    icon: GraduationCap,
    target: 'academic',
  },
  {
    id: 'p_super',
    title: 'مدیر کل پلتفرم (Super-Admin)',
    subtitle: 'مدیریت طرح شهرها، سهمیه کاربران، لاگ‌های قابل اقدام و نشست‌ها',
    authBadge: 'کلید امنیتی + ممیزی کامل',
    roleId: 'deputy',
    colorCls: 'border-amber-300 bg-amber-50/70 hover:bg-amber-50',
    icon: KeyRound,
    target: 'security',
  },
];

export const PortalEntryModal: React.FC<PortalEntryModalProps> = ({
  open,
  onClose,
  net,
  onUpdateNetwork,
  onOpenNavigatorGuest,
  onOpenFacilitiesGuest,
  onOpenGovernance,
  onOpenCompliance,
  onOpenGradeLoops,
  onOpenSecurityAdmin,
  onOpenPricingAcademic,
  onToast,
}) => {
  if (!open) return null;
  const activeRole = net.activeOrgRole ?? 'deputy';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 safe-top">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">انتخاب درگاه دسترسی (عمومی بدون ورود / سازمانی)</div>
              <div className="text-[10px] text-slate-300 truncate">
                شهروندان برای مسیریابی نیازی به ورود ندارند؛ درگاه‌های سازمانی با احراز هویت و نشست مجزا ایزوله هستند.
              </div>
            </div>
          </div>
          <button onClick={onClose} className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto studio-scroll flex-1 space-y-4 text-xs">
          {/* Public Citizen / Guest Zone */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-emerald-900 text-[12px] flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-600" /> خدمات عمومی شهروندان و رانندگان
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                بدون نیاز به ثبت‌نام یا ورود
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                onClick={() => {
                  onClose();
                  onOpenNavigatorGuest();
                  onToast('مسیریاب راننده در حالت عمومی (بدون نیاز به ورود) باز شد');
                }}
                className="text-right p-3.5 rounded-2xl border-2 border-emerald-400 bg-gradient-to-l from-emerald-50 to-white hover:from-emerald-100 transition flex items-start gap-3 min-h-[78px]"
              >
                <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0">
                  <Navigation className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-slate-900 text-[12.5px]">مسیریاب راننده و وضعیت ترافیک</div>
                  <div className="text-[10.5px] text-slate-600 mt-0.5 leading-relaxed">
                    مسیریابی هوشمند فارسی، هشدار آب‌گرفتگی زیرگذرها و مسیر جایگزین — بدون لاگین
                  </div>
                </div>
              </button>

              <button
                onClick={() => {
                  onClose();
                  onOpenFacilitiesGuest();
                  onToast('یافتن خلوت‌ترین جایگاه سوخت / CNG / EV بدون نیاز به ورود');
                }}
                className="text-right p-3.5 rounded-2xl border-2 border-cyan-300 bg-gradient-to-l from-cyan-50 to-white hover:from-cyan-100 transition flex items-start gap-3 min-h-[78px]"
              >
                <div className="p-2.5 rounded-xl bg-cyan-600 text-white shrink-0">
                  <Fuel className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-slate-900 text-[12.5px]">نزدیک‌ترین جایگاه سوخت / CNG / معاینه</div>
                  <div className="text-[10.5px] text-slate-600 mt-0.5 leading-relaxed">
                    مشاهده صف لحظه‌ای، وضعیت فشار گاز زمستان و پیشنهاد خلوت‌ترین جایگاه
                  </div>
                </div>
              </button>
            </div>
          </section>

          {/* Organizational Portals */}
          <section className="space-y-2 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[12px] flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-slate-700" /> درگاه‌های ورود سازمانی و تخصصی
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                نشست مجزا + کنترل سهمیه کاربر
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ORG_PORTALS.map((p) => {
                const Icon = p.icon;
                const isActive = activeRole === p.roleId && p.id !== 'p_super';
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      onUpdateNetwork((d) => { switchOrgRole(d, p.roleId); }, false);
                      onClose();
                      if (p.target === 'governance') onOpenGovernance();
                      else if (p.target === 'compliance') onOpenCompliance();
                      else if (p.target === 'loops') onOpenGradeLoops();
                      else if (p.target === 'academic') onOpenPricingAcademic?.();
                      else onOpenSecurityAdmin();
                      onToast(`ورود به درگاه «${p.title}»`);
                    }}
                    className={`text-right p-3 rounded-xl border transition flex items-start gap-2.5 min-h-[74px] ${p.colorCls} ${isActive ? 'ring-2 ring-slate-900/20' : ''}`}
                  >
                    <Icon className="w-5 h-5 text-slate-800 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1 flex-wrap">
                        <span className="font-extrabold text-slate-900 text-[11.5px]">{p.title}</span>
                        <span className="px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-[9px] font-bold text-slate-700">
                          {p.authBadge}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-600 mt-1 leading-relaxed">{p.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[10.5px] text-slate-600 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
              در محیط عملیاتی هر درگاه توکن JWT مجزا (`aud: citizen | org | control_center | inspector | consultant | super_admin`) و سیاست ضد اشتراک حساب مستقل دارد.
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
