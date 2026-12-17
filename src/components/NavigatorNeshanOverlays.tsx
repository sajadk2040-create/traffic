import React, { useEffect, useMemo, useState } from 'react';
import { CloudSun, HardDriveDownload, MapPin, Plus, Share2, X } from 'lucide-react';
import {
  buildDemoShirazHighwayAmenities,
  buildShareLinks,
  DARK_REPORT_GRID_9,
  DEFAULT_PROVINCIAL_PACKS,
  DEMO_GEO_ADS,
  evaluateAdEligibility,
  HIGHWAY_AMENITY_META,
  isIntercityRoute,
  projectHighwayAmenities,
  TRIP_MODES_META,
  type OfflineProvincePack,
  type ProjectedAmenity,
  type TripTravelMode,
} from '../sim/navigatorEnhancements';

export interface NavigatorNeshanOverlaysProps {
  routePoints: Array<{ x: number; y: number }>;
  routeLengthM: number;
  progressedM: number;
  speedKmh: number;
  nextManeuverDistM: number;
  hasActiveHazard: boolean;
  onAddWaypoint?: (pt: { x: number; y: number }, name: string) => void;
  onQuickReport?: (reportId: string, label: string) => void;
  onToast?: (msg: string, tone?: 'ok' | 'warn') => void;
}

export const NavigatorNeshanOverlays: React.FC<NavigatorNeshanOverlaysProps> = ({
  routePoints,
  routeLengthM,
  progressedM,
  speedKmh,
  nextManeuverDistM,
  hasActiveHazard,
  onAddWaypoint,
  onQuickReport,
  onToast,
}) => {
  const [tripMode, setTripMode] = useState<TripTravelMode>('car');
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [selectedAmenity, setSelectedAmenity] = useState<ProjectedAmenity | null>(null);
  const [reportGridOpen, setReportGridOpen] = useState(false);
  const [packsOpen, setPacksOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [packs, setPacks] = useState<OfflineProvincePack[]>(DEFAULT_PROVINCIAL_PACKS);

  // Strict 5-gate safety-locked ad tracking
  const [stoppedDwellMs, setStoppedDwellMs] = useState(0);
  const [adDismissed, setAdDismissed] = useState(false);
  const [adsShownInTrip, setAdsShownInTrip] = useState(0);
  const [lastAdMs, setLastAdMs] = useState(0);
  const [adVisible, setAdVisible] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (speedKmh <= 8) setStoppedDwellMs((prev) => prev + 500);
      else setStoppedDwellMs(0);
    }, 500);
    return () => window.clearInterval(id);
  }, [speedKmh]);

  const gate = useMemo(
    () =>
      evaluateAdEligibility({
        speedKmh,
        stoppedDwellMs,
        currentlyVisible: adVisible,
        nextManeuverDistM,
        hasActiveHazard,
        hasEmergencyP0P1: hasActiveHazard,
        msSinceLastAd: Date.now() - lastAdMs,
        adsShownInTrip,
        userDismissed: adDismissed,
      }),
    [speedKmh, stoppedDwellMs, adVisible, nextManeuverDistM, hasActiveHazard, lastAdMs, adsShownInTrip, adDismissed],
  );

  useEffect(() => {
    if (gate.allowed && !adVisible) {
      setAdVisible(true);
      setAdsShownInTrip((c) => c + 1);
      setLastAdMs(Date.now());
    } else if (!gate.allowed && adVisible) {
      setAdVisible(false);
    }
  }, [gate.allowed, adVisible]);

  // Show highway amenities on intercity routes (>=10km) or allow demo preview via route >= 2 points
  const showHighwayStrip = isIntercityRoute(routeLengthM) || routePoints.length >= 2;
  const amenities = useMemo(() => {
    if (!showHighwayStrip) return [];
    const demo = buildDemoShirazHighwayAmenities(routePoints);
    return projectHighwayAmenities(routePoints, demo, { maxLateralM: 400, progressedM, limit: 6 });
  }, [showHighwayStrip, routePoints, progressedM]);

  const shareLinks = buildShareLinks(selectedAmenity?.name ?? 'موقعیت فعلی در مسیریاب شیراز');
  const activeAd = DEMO_GEO_ADS[0];

  return (
    <div className="pointer-events-none space-y-1.5 w-full max-w-md mx-auto">
      {/* 1. Weather/AQI + Toll Toggle + 5-Mode Strip + Quick Tools */}
      <div className="pointer-events-auto flex items-center gap-1 overflow-x-auto no-scrollbar text-[9.5px] px-0.5">
        <span className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-full bg-white/95 text-slate-900 border border-slate-200 shadow font-bold">
          <CloudSun className="w-3 h-3 text-amber-500" /> ۲۱° · AQI سالم
        </span>
        <button
          onClick={() => {
            setAvoidTolls((v) => !v);
            onToast?.(!avoidTolls ? 'پرهیز از مسیرهای عوارضی فعال شد' : 'عبور از عوارضی مجاز شد');
          }}
          className={`shrink-0 px-2 py-1 rounded-full border shadow font-bold ${
            avoidTolls ? 'bg-amber-500 text-white border-amber-600' : 'bg-white/95 text-slate-900 border-slate-200'
          }`}
        >
          عوارضی: {avoidTolls ? 'نرو' : 'آره برو'}
        </button>
        {TRIP_MODES_META.map((m) => (
          <button
            key={m.id}
            onClick={() => setTripMode(m.id)}
            className={`shrink-0 px-2 py-1 rounded-full border shadow font-bold ${
              tripMode === m.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white/95 text-slate-800 border-slate-200'
            }`}
          >
            {m.icon} {m.label}
          </button>
        ))}
        <button
          onClick={() => setReportGridOpen(true)}
          className="shrink-0 px-2 py-1 rounded-full bg-slate-900 text-white border border-slate-700 shadow font-bold"
        >
          ۳×۳ گزارش
        </button>
        <button
          onClick={() => setPacksOpen(true)}
          className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-full bg-white/95 text-slate-900 border border-slate-200 shadow font-bold"
        >
          <HardDriveDownload className="w-3 h-3 text-sky-600" /> آفلاین
        </button>
        <button
          onClick={() => setShareOpen(true)}
          className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-full bg-white/95 text-slate-900 border border-slate-200 shadow font-bold"
        >
          <Share2 className="w-3 h-3 text-emerald-600" /> اشتراک
        </button>
      </div>

      {/* 2. Intercity Highway Amenities Distance Strip above the map */}
      {amenities.length > 0 && (
        <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5">
          {amenities.map((am) => {
            const meta = HIGHWAY_AMENITY_META[am.kind];
            const distTxt = am.distanceAheadM >= 1000
              ? `${(am.distanceAheadM / 1000).toFixed(1)} km`
              : `${am.distanceAheadM} m`;
            return (
              <button
                key={am.id}
                onClick={() => setSelectedAmenity(am)}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/88 text-white border border-slate-600 shadow text-[9.5px] font-bold hover:bg-slate-800"
              >
                <span>{meta.icon}</span>
                <span>{meta.label}</span>
                <span className="text-sky-300 tabular-nums">{distTxt}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 3. Place Detail Card for tapped amenity */}
      {selectedAmenity && (
        <div className="pointer-events-auto rounded-2xl bg-white text-slate-900 p-3 shadow-2xl border border-slate-200 space-y-2 text-[10.5px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-extrabold flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-sky-600" />
                {HIGHWAY_AMENITY_META[selectedAmenity.kind].icon} {selectedAmenity.name}
              </div>
              <div className="text-[9.5px] text-slate-500">
                فاصله جلوتر: <b>{selectedAmenity.distanceAheadM} m</b> · انحراف از مسیر: <b>{selectedAmenity.lateralOffsetM} m</b> · امتیاز: ★{selectedAmenity.rating} · {selectedAmenity.open24h ? 'شبانه روزی' : 'ساعت اداری'}
              </div>
            </div>
            <button onClick={() => setSelectedAmenity(null)} className="p-1 rounded-lg bg-slate-100"><X className="w-3.5 h-3.5" /></button>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                onAddWaypoint?.({ x: selectedAmenity.x, y: selectedAmenity.y }, selectedAmenity.name);
                onToast?.(`«${selectedAmenity.name}» به عنوان توقف میانی اضافه شد`);
                setSelectedAmenity(null);
              }}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-xl bg-sky-600 text-white font-extrabold"
            >
              <Plus className="w-3.5 h-3.5" /> افزودن توقف میانی
            </button>
            <button onClick={() => setShareOpen(true)} className="px-3 py-1.5 rounded-xl bg-slate-100 font-bold">اشتراک</button>
          </div>
        </div>
      )}

      {/* 4. Safety-Gated Geo-Targeted Ad Banner (ONLY visible when speed<=8km/h for >=3s, >150m from maneuver, no hazard) */}
      <div
        style={{ transitionDuration: `${gate.fadeOutMs}ms` }}
        className={`transition-opacity ${adVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none h-0 overflow-hidden'}`}
      >
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-3 py-2 shadow-xl flex items-center justify-between gap-2 text-[10px]">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-black text-[8.5px]">آگهی ایمن (توقف ≤۸ km/h)</span>
              <span className="font-extrabold text-slate-900 truncate">{activeAd.advertiser}</span>
            </div>
            <div className="text-slate-700 truncate">{activeAd.headline}</div>
          </div>
          <button
            onClick={() => {
              setAdDismissed(true);
              setAdVisible(false);
            }}
            className="p-1 rounded-full bg-white border border-amber-300 text-slate-700 shrink-0"
            title="بستن آگهی"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 5. Dark 3x3 Quick Report Grid Modal */}
      {reportGridOpen && (
        <div className="pointer-events-auto rounded-2xl bg-slate-950/96 text-white p-3 shadow-2xl border border-slate-700 space-y-2">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span>ثبت سریع گزارش مردمی (۳×۳)</span>
            <button onClick={() => setReportGridOpen(false)} className="p-1 rounded-lg bg-white/10"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {DARK_REPORT_GRID_9.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  onQuickReport?.(item.id, item.label);
                  onToast?.(`گزارش «${item.label}» روی موقعیت فعلی ثبت شد`);
                  setReportGridOpen(false);
                }}
                className="rounded-xl bg-slate-800/90 hover:bg-slate-700 py-2.5 px-1 flex flex-col items-center gap-1 text-[10px] font-bold border border-slate-700"
              >
                <span className="text-lg">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 6. Provincial Offline Map Packs Manager */}
      {packsOpen && (
        <div className="pointer-events-auto rounded-2xl bg-white text-slate-900 p-3 shadow-2xl border border-slate-200 space-y-2 text-[10.5px]">
          <div className="flex items-center justify-between font-extrabold">
            <span>مدیریت نقشه‌های آفلاین استانی</span>
            <button onClick={() => setPacksOpen(false)} className="p-1 rounded-lg bg-slate-100"><X className="w-3.5 h-3.5" /></button>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {packs.map((pk) => (
              <div key={pk.id} className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                <div>
                  <div className="font-bold">{pk.province}</div>
                  <div className="text-[9px] text-slate-500">{pk.sizeMb} MB · نسخه {pk.version}</div>
                </div>
                <button
                  onClick={() => {
                    setPacks((prev) => prev.map((x) => (x.id === pk.id ? { ...x, installed: !x.installed } : x)));
                    onToast?.(pk.installed ? `پک ${pk.province} حذف شد` : `پک آفلاین ${pk.province} آماده شد`);
                  }}
                  className={`px-2 py-1 rounded-lg text-[9.5px] font-bold ${
                    pk.installed ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-600 text-white'
                  }`}
                >
                  {pk.installed ? 'نصب‌شده ✓' : 'دانلود'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. Share Sheet (Snapp / Tapsi / WhatsApp / Copy) */}
      {shareOpen && (
        <div className="pointer-events-auto rounded-2xl bg-white text-slate-900 p-3 shadow-2xl border border-slate-200 space-y-2 text-[10.5px]">
          <div className="flex items-center justify-between font-extrabold">
            <span>اشتراک‌گذاری موقعیت و درخواست خودرو</span>
            <button onClick={() => setShareOpen(false)} className="p-1 rounded-lg bg-slate-100"><X className="w-3.5 h-3.5" /></button>
          </div>
          <div className="grid grid-cols-2 gap-2 font-bold">
            <a href={shareLinks.snappUrl} target="_blank" rel="noopener noreferrer" className="py-2 rounded-xl bg-emerald-600 text-white text-center">اسنپ</a>
            <a href={shareLinks.tapsiUrl} target="_blank" rel="noopener noreferrer" className="py-2 rounded-xl bg-orange-600 text-white text-center">تپسی</a>
            <a href={shareLinks.whatsappUrl} target="_blank" rel="noopener noreferrer" className="py-2 rounded-xl bg-green-700 text-white text-center">واتساپ</a>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(shareLinks.deepText).catch(() => {});
                onToast?.('لینک موقعیت کپی شد');
                setShareOpen(false);
              }}
              className="py-2 rounded-xl bg-slate-900 text-white"
            >
              کپی لینک
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
