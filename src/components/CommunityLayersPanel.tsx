import React, { useMemo, useRef, useState } from 'react';
import { FileUp, Layers, MapPin, Plus, QrCode, RefreshCw, ScanLine, Smartphone, Share2, CheckCircle2 } from 'lucide-react';
import {
  CUSTOM_LAYER_TEMPLATES,
  addCustomLayer,
  importCustomLayerFileIntoNetwork,
} from '../sim/customLayers';
import {
  CROWD_CATEGORY_META,
  exportNormalizedReportsCsv,
  decodeShareCodeIntoNetwork,
  encodePagedQrShareCodes,
  encodeQrSafeShareCode,
  encodeShareCode,
  exportNormalizedReportsJson,
  flushOfflineQueueIntoNetwork,
  getOfflineQueueCount,
  importCrowdReportsJson,
  loadSyncEndpointUrl,
  normalizeCrowdReports,
  promoteClusterToNetwork,
  pullReportsFromEndpoint,
  recordReporterFeedback,
  saveSyncEndpointUrl,
  submitCrowdReport,
  syncReportsToEndpoint,
} from '../sim/crowdReports';
import { QR_MAX_BYTES } from '../sim/qrCode';
import { loadProbeLog } from '../sim/liveTraffic';
import { planNavigationRoutes, type NavigationRouteOption } from '../sim/navigator';
import { latLonToWorld } from '../sim/geo';
import { downloadTextFile } from '../sim/safety';
import type { CrowdReportCategory, ShirazNetwork } from '../sim/types';
import {
  DriverNavigatorModal,
  type NavMapPickRole,
  type NavPickedPoint,
} from './DriverNavigatorModal';
import { PagedQrView, QrCodeView } from './QrCodeView';
import { QrScannerModal } from './QrScannerModal';
import { ProbeValidationChart } from './ProbeValidationChart';

interface CommunityLayersPanelProps {
  net: ShirazNetwork;
  onUpdateNetwork: (mutator: (draft: ShirazNetwork) => void, recordHistory?: boolean) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onToast?: (msg: string) => void;
  onRequestNavMapPick?: (role: NavMapPickRole) => void;
  navPickRole?: NavMapPickRole | null;
  pickedNavPoint?: NavPickedPoint | null;
  onApplyCalibratedDemand?: (mult: number) => void;
  onOpenDriverNav?: () => void;
}

const ALL_CATS = Object.keys(CROWD_CATEGORY_META) as CrowdReportCategory[];

export const CommunityLayersPanel: React.FC<CommunityLayersPanelProps> = ({
  net,
  onUpdateNetwork,
  onFocusPoint,
  onToast,
  onRequestNavMapPick,
  navPickRole = null,
  pickedNavPoint = null,
  onApplyCalibratedDemand,
  onOpenDriverNav,
}) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#0ea5e9');
  const [targetLayerId, setTargetLayerId] = useState('');
  const [reportCat, setReportCat] = useState<CrowdReportCategory>('speed_cam');
  const [reportNote, setReportNote] = useState('');
  const [gpsStatus, setGpsStatus] = useState('');
  const [shareCode, setShareCode] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [qrMultiPage, setQrMultiPage] = useState(true);
  const [scanOpen, setScanOpen] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [syncUrl, setSyncUrl] = useState(() => loadSyncEndpointUrl());
  const [syncStatus, setSyncStatus] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [navFrom, setNavFrom] = useState('');
  const [navTo, setNavTo] = useState('');
  const [navOpts, setNavOpts] = useState<NavigationRouteOption[]>([]);
  const [pickedNav, setPickedNav] = useState<string>('fastest');
  const [driverOpen, setDriverOpen] = useState(false);
  const nodeIds = useMemo(() => Object.keys(net.nodes).slice(0, 80), [net.nodes]);
  const layerFileRef = useRef<HTMLInputElement>(null);
  const crowdFileRef = useRef<HTMLInputElement>(null);

  const customLayers = useMemo(
    () => Object.values(net.layers ?? {}).filter((l) => !l.isDefault),
    [net.layers]
  );
  const clusters = useMemo(
    () => net.normalizedCrowdClusters ?? normalizeCrowdReports(net.crowdReports ?? []),
    [net.normalizedCrowdClusters, net.crowdReports]
  );
  const qrPayload = useMemo(
    () => (showQr && !qrMultiPage ? encodeQrSafeShareCode(net, QR_MAX_BYTES) : null),
    [showQr, qrMultiPage, net.crowdReports]
  );
  const pagedQrPayload = useMemo(
    () => (showQr && qrMultiPage ? encodePagedQrShareCodes(net, 780, true, 300) : null),
    [showQr, qrMultiPage, net.crowdReports]
  );

  const handleImportLayerFile = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      onUpdateNetwork((d) => {
        let lid = targetLayerId && d.layers?.[targetLayerId] ? targetLayerId : '';
        if (!lid) {
          const created = addCustomLayer(d, file.name.replace(/\.[^.]+$/, ''), newColor, `واردشده از ${file.name}`);
          lid = created.id;
          setTargetLayerId(lid);
        }
        const res = importCustomLayerFileIntoNetwork(d, file.name, text, lid);
        onToast?.(res.warning ?? `${res.added} عارضه (${res.format.toUpperCase()}) وارد شد`);
      });
    };
    reader.readAsText(file, 'utf-8');
    ev.target.value = '';
  };

  const handleMobileSubmit = (useGps: boolean) => {
    const sendAt = (x: number, y: number, src: string) => {
      onUpdateNetwork((d) => {
        submitCrowdReport(d, reportCat, x, y, reportNote);
      });
      setReportNote('');
      setGpsStatus(`ثبت شد (${src})`);
      onToast?.(`گزارش «${CROWD_CATEGORY_META[reportCat].label}» ثبت و نرمال‌سازی شد`);
    };

    if (useGps && typeof navigator !== 'undefined' && navigator.geolocation) {
      setGpsStatus('در حال دریافت GPS...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const w = latLonToWorld(pos.coords.latitude, pos.coords.longitude);
          sendAt(w.x, w.y, 'GPS گوشی');
        },
        () => {
          const firstNode = Object.values(net.nodes)[0];
          sendAt(firstNode?.x ?? 0, firstNode?.y ?? 0, 'مرکز نقشه (عدم دسترسی GPS)');
        },
        { timeout: 5000 }
      );
      return;
    }
    const firstNode = Object.values(net.nodes)[0];
    sendAt(firstNode?.x ?? 0, firstNode?.y ?? 0, 'نقطه منتخب نقشه');
  };

  return (
    <details className="rounded-xl border border-fuchsia-200 bg-fuchsia-50/40 p-2 text-[9.5px] space-y-2">
      <summary className="cursor-pointer font-extrabold text-fuchsia-950 flex items-center gap-1.5 select-none">
        <Layers className="w-3.5 h-3.5 text-fuchsia-700" />
        لایه‌های باز، ورود چندفرمتی و گزارش مردمی (موبایل)
      </summary>

      <div className="pt-2 space-y-2">
        {/* 1. Open-Ended Custom Layer Builder */}
        <div className="rounded-lg bg-white border border-fuchsia-200 p-2 space-y-1.5">
          <div className="font-extrabold text-slate-900">ساخت لایه دلخواه (باز و قابل گسترش)</div>
          <div className="flex flex-wrap gap-1">
            {CUSTOM_LAYER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                onClick={() => {
                  onUpdateNetwork((d) => {
                    const lay = addCustomLayer(d, tpl.name, tpl.color, tpl.description, tpl.group);
                    setTargetLayerId(lay.id);
                  });
                  onToast?.(`لایه «${tpl.name}» ساخته شد`);
                }}
                className="px-1.5 py-0.5 rounded-full text-[8.2px] font-bold text-white"
                style={{ background: tpl.color }}
              >
                + {tpl.name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="نام لایه جدید (مثلاً دوربین محلی...)"
              className="flex-1 rounded border border-slate-300 px-1.5 py-0.5 text-[8.8px]"
            />
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              className="w-6 h-6 rounded border cursor-pointer"
            />
            <button
              onClick={() => {
                if (!newName.trim()) return;
                onUpdateNetwork((d) => {
                  const lay = addCustomLayer(d, newName, newColor);
                  setTargetLayerId(lay.id);
                });
                setNewName('');
              }}
              className="px-2 py-1 rounded bg-fuchsia-700 text-white font-bold flex items-center gap-0.5 text-[8.5px]"
            >
              <Plus className="w-3 h-3" /> ایجاد
            </button>
          </div>

          {/* Multi-format Importer (GeoJSON / JSON / CSV / KML / WKT) */}
          <div className="flex items-center gap-1 pt-1 border-t border-fuchsia-100">
            <select
              value={targetLayerId}
              onChange={(e) => setTargetLayerId(e.target.value)}
              className="flex-1 rounded border border-slate-300 px-1 py-0.5 text-[8.2px] bg-white"
            >
              <option value="">ساخت لایه خودکار هنگام ورود</option>
              {customLayers.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
            <input
              ref={layerFileRef}
              type="file"
              accept=".geojson,.json,.csv,.kml,.wkt,.txt"
              onChange={handleImportLayerFile}
              className="hidden"
            />
            <button
              onClick={() => layerFileRef.current?.click()}
              className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-800 text-white font-bold flex items-center gap-1 text-[8.2px]"
            >
              <FileUp className="w-3 h-3" />
              ورود GeoJSON/CSV/KML/WKT
            </button>
          </div>
          {(net.customLayerFeatures?.length ?? 0) > 0 && (
            <div className="text-[8.2px] text-slate-600 font-semibold">
              مجموع عوارض واردشده در لایه‌های سفارشی: <b>{net.customLayerFeatures?.length}</b> عارضه ({customLayers.length} لایه)
            </div>
          )}
        </div>

        {/* 2. Mobile-Friendly Crowdsourced Field Reporter + Normalization */}
        <div className="rounded-lg bg-white border border-indigo-200 p-2 space-y-1.5">
          <div className="font-extrabold text-indigo-950 flex items-center gap-1">
            <Smartphone className="w-3.5 h-3.5 text-indigo-700" />
            ثبت میدانی نسخه موبایل و نرمال‌سازی گزارش‌ها
          </div>
          <div className="grid grid-cols-3 gap-1">
            {ALL_CATS.map((cat) => {
              const m = CROWD_CATEGORY_META[cat];
              return (
                <button
                  key={cat}
                  onClick={() => setReportCat(cat)}
                  className={`py-1 px-1 rounded-lg text-[8px] font-bold border leading-tight ${reportCat === cat ? 'bg-indigo-700 text-white border-indigo-900' : 'bg-slate-50 text-slate-800 border-slate-200'}`}
                >
                  {m.emoji} {m.label}
                </button>
              );
            })}
          </div>
          <input
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            placeholder="توضیح کوتاه (اختیاری)..."
            className="w-full rounded border border-slate-300 px-1.5 py-1 text-[8.6px]"
          />
          <div className="grid grid-cols-2 gap-1">
            <button
              onClick={() => handleMobileSubmit(true)}
              className="py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center justify-center gap-1 text-[8.6px]"
            >
              <MapPin className="w-3 h-3" /> ثبت با GPS گوشی
            </button>
            <button
              onClick={() => handleMobileSubmit(false)}
              className="py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-[8.6px]"
            >
              ثبت روی مرکز نقشه
            </button>
          </div>
          {gpsStatus && <div className="text-[8px] text-emerald-800 font-bold">{gpsStatus}</div>}

          {/* Share / Merge normalized reports across users */}
          <div className="flex flex-wrap gap-1 pt-1 border-t border-indigo-100">
            <button
              onClick={() => downloadTextFile('shiraz_crowd_reports.json', exportNormalizedReportsJson(net), 'application/json')}
              className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-bold text-[8px] flex items-center gap-0.5"
            >
              <Share2 className="w-2.5 h-2.5" /> خروجی اشتراک JSON
            </button>
            <button
              onClick={() => downloadTextFile('shiraz_crowd_normalized.csv', exportNormalizedReportsCsv(clusters), 'text/csv;charset=utf-8;')}
              className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-800 font-bold text-[8px]"
            >
              CSV نرمال‌شده
            </button>
            <input
              ref={crowdFileRef}
              type="file"
              accept=".json"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                if (!file) return;
                const rd = new FileReader();
                rd.onload = () => {
                  try {
                    onUpdateNetwork((d) => {
                      const r = importCrowdReportsJson(d, String(rd.result ?? ''));
                      onToast?.(`${r.merged} گزارش ادغام شد (${r.clusters} خوشه نرمال‌شده)`);
                    });
                  } catch {
                    onToast?.('فایل JSON گزارش نامعتبر است');
                  }
                };
                rd.readAsText(file, 'utf-8');
                ev.target.value = '';
              }}
              className="hidden"
            />
            <button
              onClick={() => crowdFileRef.current?.click()}
              className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold text-[8px]"
            >
              ادغام گزارش سایر کاربران
            </button>
          </div>

          {/* Phase S: Sync Share Code & Offline Queue Flush */}
          <div className="flex flex-wrap gap-1 pt-0.5 text-[7.8px]">
            <button
              onClick={() => {
                const code = encodeShareCode(net);
                setShareCode(code);
                navigator.clipboard?.writeText(code).catch(() => {});
                onToast?.('کد اشتراک‌گذاری همگام‌سازی ساخته و کپی شد');
              }}
              className="px-1.5 py-0.5 rounded bg-teal-700 text-white font-bold"
            >
              تولید کد همگام‌سازی
            </button>
            <button
              onClick={() => {
                if (!shareCode.trim()) return;
                try {
                  onUpdateNetwork((d) => {
                    const r = decodeShareCodeIntoNetwork(d, shareCode);
                    onToast?.(`${r.merged} گزارش از کد همگام‌سازی ادغام شد`);
                  });
                } catch { onToast?.('کد همگام‌سازی نامعتبر است'); }
              }}
              className="px-1.5 py-0.5 rounded bg-white border border-teal-400 text-teal-900 font-bold"
            >
              ادغام کد
            </button>
            <button
              onClick={() => setShowQr((q) => !q)}
              className={`px-1.5 py-0.5 rounded font-bold flex items-center gap-0.5 border ${
                showQr ? 'bg-slate-900 text-white border-slate-900' : 'bg-teal-50 border-teal-400 text-teal-950'
              }`}
            >
              <QrCode className="w-2.5 h-2.5" /> {showQr ? 'بستن QR' : 'کد QR انتقال'}
            </button>
            <button
              onClick={() => setScanOpen(true)}
              className="px-1.5 py-0.5 rounded font-bold flex items-center gap-0.5 bg-indigo-700 hover:bg-indigo-800 text-white"
            >
              <ScanLine className="w-2.5 h-2.5" /> اسکن QR
            </button>
            {getOfflineQueueCount() > 0 && (
              <button
                onClick={() => onUpdateNetwork((d) => {
                  const n = flushOfflineQueueIntoNetwork(d);
                  onToast?.(`${n} گزارش آفلاین به نقشه افزوده شد`);
                })}
                className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold"
              >
                تخلیه صف آفلاین ({getOfflineQueueCount()})
              </button>
            )}
          </div>
          <input
            value={shareCode}
            onChange={(e) => setShareCode(e.target.value)}
            placeholder="کد همگام‌سازی SHZ1:... یا Base64 برای اشتراک بین گوشی و سیستم..."
            className="w-full rounded border border-slate-300 px-1 py-0.5 text-[7.8px]"
          />

          {/* Phase U+V+W: Standards-compliant QR Code Transfer (compact SHZ1: + animated paged SHZ1M:) */}
          {showQr && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-[7.8px] font-bold text-teal-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qrMultiPage}
                  onChange={(e) => setQrMultiPage(e.target.checked)}
                  className="accent-teal-700"
                />
                حالت چندصفحه‌ای متحرک (SHZ1M — انتقال بیش از ۱۰۰ گزارش کاملاً آفلاین)
              </label>
              {qrMultiPage && pagedQrPayload ? (
                <PagedQrView
                  pages={pagedQrPayload.pages}
                  size={188}
                  caption={
                    pagedQrPayload.total === 0
                      ? 'هنوز گزارشی ثبت نشده (قالب فشرده SHZ1: آماده تست)'
                      : pagedQrPayload.isMultiPage
                      ? `پخش خودکار ${pagedQrPayload.totalPages} صفحه برای انتقال کامل ${pagedQrPayload.included} گزارش (شناسه: ${pagedQrPayload.sessionId})`
                      : `همه ${pagedQrPayload.included} گزارش در ۱ صفحه فشرده SHZ1: جای گرفت — آماده اسکن`
                  }
                />
              ) : qrPayload ? (
                <QrCodeView
                  value={qrPayload.code}
                  size={188}
                  caption={
                    qrPayload.total === 0
                      ? 'هنوز گزارشی ثبت نشده (قالب فشرده SHZ1: آماده تست)'
                      : qrPayload.included < qrPayload.total
                      ? `قالب فشرده SHZ1: شامل ${qrPayload.included} گزارش آخر از ${qrPayload.total} گزارش (${qrPayload.byteLength} بایت)`
                      : `قالب فشرده SHZ1: شامل همه ${qrPayload.included} گزارش ثبت‌شده (${qrPayload.byteLength} بایت)`
                  }
                />
              ) : null}
            </div>
          )}

          {/* Phase V: In-app Camera QR Scanner (BarcodeDetector + image upload + clipboard fallback) */}
          <QrScannerModal
            open={scanOpen}
            onClose={() => setScanOpen(false)}
            onToast={onToast}
            onDecoded={(raw) => {
              setShareCode(raw);
              try {
                onUpdateNetwork((d) => {
                  const r = decodeShareCodeIntoNetwork(d, raw);
                  onToast?.(`${r.merged} گزارش از کد QR ادغام شد (${r.clusters} خوشه نرمال‌شده)`);
                });
              } catch {
                onToast?.('کد QR اسکن‌شده نامعتبر است');
              }
            }}
          />

          {/* Phase U: Live Sync Server URL Settings (POST push / GET pull) */}
          <div className="rounded-lg bg-teal-50/70 border border-teal-200 p-1.5 space-y-1 text-[7.9px]">
            <div className="font-extrabold text-teal-950 flex items-center gap-1">
              <RefreshCw className={`w-3 h-3 text-teal-700 ${syncBusy ? 'animate-spin' : ''}`} />
              تنظیمات سرور همگام‌سازی زنده (REST API)
            </div>
            <div className="flex gap-1">
              <input
                value={syncUrl}
                onChange={(e) => setSyncUrl(e.target.value)}
                dir="ltr"
                placeholder="https://example.ir/api/shiraz-reports"
                className="flex-1 rounded border border-teal-300 bg-white px-1.5 py-0.5 text-[7.8px]"
              />
              <button
                onClick={() => {
                  const saved = saveSyncEndpointUrl(syncUrl);
                  setSyncUrl(saved);
                  setSyncStatus(saved ? 'آدرس سرور ذخیره شد' : 'آدرس سرور پاک شد');
                  onToast?.(saved ? 'آدرس سرور همگام‌سازی ذخیره شد' : 'آدرس سرور پاک شد');
                }}
                className="px-1.5 py-0.5 rounded bg-teal-700 text-white font-bold"
              >
                ذخیره
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                disabled={syncBusy}
                onClick={async () => {
                  const saved = saveSyncEndpointUrl(syncUrl);
                  setSyncBusy(true);
                  const res = await syncReportsToEndpoint(saved, net);
                  setSyncBusy(false);
                  setSyncStatus(res.message);
                  onToast?.(res.message);
                }}
                className="py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-bold disabled:opacity-50"
              >
                ارسال به سرور (POST)
              </button>
              <button
                disabled={syncBusy}
                onClick={async () => {
                  const saved = saveSyncEndpointUrl(syncUrl);
                  setSyncBusy(true);
                  let msg = '';
                  const draftCopy = { ...net, crowdReports: [...(net.crowdReports ?? [])] };
                  const res = await pullReportsFromEndpoint(saved, draftCopy);
                  msg = res.message;
                  if (res.ok) {
                    onUpdateNetwork((d) => {
                      d.crowdReports = draftCopy.crowdReports;
                      d.normalizedCrowdClusters = draftCopy.normalizedCrowdClusters;
                    });
                  }
                  setSyncBusy(false);
                  setSyncStatus(msg);
                  onToast?.(msg);
                }}
                className="py-1 rounded bg-white border border-teal-400 text-teal-950 font-bold disabled:opacity-50"
              >
                دریافت از سرور (GET)
              </button>
            </div>
            {syncStatus && <div className="text-[7.6px] font-bold text-teal-900">{syncStatus}</div>}
          </div>

          {/* Phase V: Hourly GPS Probe vs Simulator Validation Chart */}
          <button
            onClick={() => setShowValidation((v) => !v)}
            className="w-full py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 font-bold text-[8.2px]"
          >
            {showValidation ? 'بستن نمودار مقایسه سرعت GPS Probe با شبیه‌ساز' : '📊 نمودار اعتبارسنجی ساعتی GPS Probe در برابر شبیه‌ساز'}
          </button>
          {showValidation && (
            <ProbeValidationChart net={net} samples={loadProbeLog()} />
          )}

          {/* Phase S: Multi-Criteria Turn-by-Turn Navigator Preview */}
          <button
            onClick={() => (onOpenDriverNav ? onOpenDriverNav() : setDriverOpen(true))}
            className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[9.2px] shadow"
          >
            🚘 باز کردن حالت تمام‌صفحه مسیریاب راننده (جستجو / چندمقصدی / سخنگو)
          </button>
          {!onOpenDriverNav && (
            <DriverNavigatorModal
              open={driverOpen}
              onClose={() => setDriverOpen(false)}
              net={net}
              onUpdateNetwork={onUpdateNetwork}
              onFocusPoint={onFocusPoint}
              onToast={onToast}
              onRequestMapPick={onRequestNavMapPick}
              mapPickActive={Boolean(navPickRole)}
              pickedPoint={pickedNavPoint}
              onApplyCalibratedDemand={onApplyCalibratedDemand}
            />
          )}
          <div className="rounded-lg bg-sky-50 border border-sky-200 p-1.5 space-y-1 text-[8.2px]">
            <div className="font-extrabold text-sky-950">🧭 مسیریاب هوشمند شیراز (۳ پروفایل)</div>
            <div className="grid grid-cols-2 gap-1">
              <select value={navFrom} onChange={(e) => setNavFrom(e.target.value)} className="rounded border border-sky-300 bg-white px-1 py-0.5">
                <option value="">مبدأ (گره)...</option>
                {nodeIds.map((nid) => <option key={nid} value={nid}>{net.nodes[nid]?.label || nid}</option>)}
              </select>
              <select value={navTo} onChange={(e) => setNavTo(e.target.value)} className="rounded border border-sky-300 bg-white px-1 py-0.5">
                <option value="">مقصد (گره)...</option>
                {nodeIds.map((nid) => <option key={nid} value={nid}>{net.nodes[nid]?.label || nid}</option>)}
              </select>
            </div>
            <div className="flex gap-1">
              <button
                onClick={() => {
                  const sId = navFrom || nodeIds[0];
                  const tId = navTo || nodeIds[nodeIds.length - 1];
                  const opts = planNavigationRoutes(net, sId, tId);
                  setNavOpts(opts);
                  if (opts[0]) {
                    setPickedNav(opts[0].profile);
                    onUpdateNetwork((d) => { d.activeNavRoute = { points: opts[0].points, color: opts[0].color, label: opts[0].label }; }, false);
                    onFocusPoint?.(opts[0].points[0].x, opts[0].points[0].y);
                    onToast?.(`${opts.length} مسیر محاسبه شد (سریع‌ترین: ${opts[0].etaMin} دقیقه)`);
                  } else {
                    onToast?.('مسیر جهت‌دار معتبری بین مبدأ و مقصد یافت نشد');
                  }
                }}
                className="flex-1 py-1 rounded bg-sky-700 text-white font-bold"
              >
                مسیریابی (سریع / ایمن / هموار)
              </button>
              {net.activeNavRoute && (
                <button onClick={() => onUpdateNetwork((d) => { d.activeNavRoute = null; }, false)} className="px-2 rounded bg-white border border-sky-300">پاک</button>
              )}
            </div>
            {navOpts.map((opt, idx) => (
              <button
                key={`${opt.profile}_${idx}`}
                onClick={() => {
                  setPickedNav(opt.profile);
                  onUpdateNetwork((d) => { d.activeNavRoute = { points: opt.points, color: opt.color, label: opt.label }; }, false);
                }}
                className={`w-full text-right rounded border px-1.5 py-1 text-[8px] ${pickedNav === opt.profile ? 'bg-white border-sky-700 shadow-sm' : 'bg-sky-50/70 border-sky-200'}`}
              >
                <div className="font-bold flex justify-between gap-1" style={{ color: opt.color }}>
                  <span className="truncate">{opt.label}</span>
                  <span className="shrink-0 tabular-nums">{opt.etaMin}m · {(opt.distanceM / 1000).toFixed(2)}km</span>
                </div>
                {opt.profile === 'multimodal' ? (
                  <div className="text-slate-600 tabular-nums">
                    کرایه تخمینی: <b>{(opt.fareToman ?? 0).toLocaleString('fa-IR')} تومان</b> · {opt.multimodalLegs?.length ?? 0} بخش سفر
                  </div>
                ) : (
                  <div className="text-slate-600">PCI میانگین: {opt.avgPci} · معابر تاریک: {opt.unlitEdges} · هشدار: {opt.hazardsOnRoute.length}</div>
                )}
              </button>
            ))}
          </div>

          {clusters.length > 0 && (
            <div className="space-y-1 max-h-28 overflow-y-auto studio-scroll pt-1">
              <div className="font-bold text-slate-700 text-[8.2px]">
                خوشه‌های نرمال‌شده ({clusters.length} از {net.crowdReports?.length ?? 0} گزارش خام):
              </div>
              {clusters.slice(0, 6).map((cl) => (
                <div key={cl.id} className="flex items-center justify-between gap-1 rounded bg-slate-50 border border-slate-200 px-1.5 py-1 text-[8px]">
                  <span className="truncate">
                    {CROWD_CATEGORY_META[cl.category].emoji} <b>{CROWD_CATEGORY_META[cl.category].label}</b> ({cl.reportCount} گزارش · {cl.confidencePct}٪)
                  </span>
                  <div className="flex gap-0.5 shrink-0">
                    <button
                      onClick={() => onFocusPoint?.(cl.x, cl.y)}
                      className="px-1 py-0.5 rounded bg-white border border-slate-300"
                    >
                      پرش
                    </button>
                    {!cl.promoted && (
                      <>
                        <button
                          onClick={() => {
                            recordReporterFeedback('mob_local', true);
                            onUpdateNetwork((d) => {
                              const msg = promoteClusterToNetwork(d, cl);
                              onToast?.(msg);
                            });
                          }}
                          className="px-1 py-0.5 rounded bg-emerald-700 text-white font-bold flex items-center gap-0.5"
                        >
                          <CheckCircle2 className="w-2.5 h-2.5" /> تایید
                        </button>
                        <button
                          onClick={() => {
                            recordReporterFeedback('mob_local', false);
                            onToast?.('گزارش رد شد و امتیاز اعتبار تعدیل گردید');
                          }}
                          className="px-1 py-0.5 rounded bg-rose-100 text-rose-800 font-bold"
                          title="رد / رفع‌شده (کاهش اعتبار اسپم)"
                        >
                          رد
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </details>
  );
};
