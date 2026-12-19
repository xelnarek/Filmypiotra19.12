import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { GoogleDriveUser } from '../../core/googleDriveAuth';
import {
  Download,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Cloud,
  ExternalLink,
  LoaderCircle,
  X,
  Film,
  Smartphone,
  Sparkles,
  Play,
  UploadCloud,
  Camera,
  Image as ImageIcon,
  RefreshCw,
  Zap
} from 'lucide-react';
import type {
  CloudExportRecord,
  ExportHistoryItem,
  ExportQuality,
  ExportResolution,
  LetterboxMode,
  ProjectSettings,
  ProjectState
} from '../../types/project';
import {
  formatTimeSimple,
  getResolutionDimensions,
  getTotalTimelineDuration,
  roundTime,
  slugifyFileName
} from '../../core/timelineEngine';
import {
  detectPreferredExportFormat,
  isWebCodecsEnvironmentAvailable,
  renderProjectToVideo,
  renderProjectThumbnailToBlob,
  type ExportEnginePreference
} from '../../core/videoExporter';
import {
  DriveApiError,
  findExportedVideoInDrive,
  uploadExportedVideoToDrive,
  type DriveExportUploadResult
} from '../../core/googleDrive';
import {
  googleSignIn,
  initAuth,
  invalidateAccessToken
} from '../../core/googleDriveAuth';
import { listCloudExports, saveCloudExportRecord } from '../../lib/cloudSync';
import { ConfirmModal } from '../common/ConfirmModal';
import { useStudioToast } from '../common/ToastContext';

interface ExportViewProps {
  project: ProjectState;
  exportHistory: ExportHistoryItem[];
  cloudUser?: User | null;
  onExportComplete: (item: ExportHistoryItem) => void;
  onUpdateSettings: (updates: Partial<ProjectSettings>) => void;
  onNavigateMontage: () => void;
}

type PresetId = 'reels_9_16' | 'yt_shorts' | 'smooth_60' | 'master_4k' | 'fast_720';

const EXPORT_PRESETS: Array<{
  id: PresetId;
  title: string;
  badge: string;
  spec: string;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  aspectRatio: '16:9' | '9:16';
  hint: string;
}> = [
  {
    id: 'reels_9_16',
    title: 'TikTok & Reels',
    badge: '⚡ 60 FPS',
    spec: '9:16 · 1080p · 60 FPS',
    resolution: 'vertical_1080p',
    fps: 60,
    quality: 'high',
    aspectRatio: '9:16',
    hint: 'Zoptymalizowany pod pionowe wideo TikTok i Instagram Reels'
  },
  {
    id: 'yt_shorts',
    title: 'YouTube Shorts',
    badge: '📱 30 FPS',
    spec: '9:16 · 1080p · 30 FPS',
    resolution: 'vertical_1080p',
    fps: 30,
    quality: 'high',
    aspectRatio: '9:16',
    hint: 'Standardowy profil pionowy dla filmów YouTube Shorts'
  },
  {
    id: 'smooth_60',
    title: 'YouTube 1080p',
    badge: '🎬 Płynne 60 FPS',
    spec: '16:9 · 1080p · 60 FPS',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    aspectRatio: '16:9',
    hint: 'Pełne Full HD w 60 klatkach na sekundę pod YouTube'
  },
  {
    id: 'master_4k',
    title: 'Master 4K UHD',
    badge: '✨ Ultra HD 4K',
    spec: '16:9 · 4K · 60 FPS',
    resolution: '4k',
    fps: 60,
    quality: 'maximum',
    aspectRatio: '16:9',
    hint: 'Najwyższa kinowa rozdzielczość 3840×2160 z maksymalnym bitrate'
  },
  {
    id: 'fast_720',
    title: 'WhatsApp / Lekki',
    badge: '🚀 Szybki',
    spec: '720p · 30 FPS',
    resolution: '720p',
    fps: 30,
    quality: 'standard',
    aspectRatio: '16:9',
    hint: 'Kompaktowy plik, błyskawiczny render i łatwe udostępnianie'
  }
];

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCloudDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
}

export function ExportView({
  project,
  exportHistory,
  cloudUser = null,
  onExportComplete,
  onUpdateSettings,
  onNavigateMontage
}: ExportViewProps) {
  const toast = useStudioToast();
  const [resolution, setResolution] = useState<ExportResolution>(project.settings.targetResolution);
  const [fps, setFps] = useState<24 | 30 | 60>(project.settings.targetFps);
  const [quality, setQuality] = useState<ExportQuality>(
    project.settings.targetResolution === '4k' ? 'maximum' : 'high'
  );
  const selectedPreset =
    EXPORT_PRESETS.find(
      (preset) =>
        preset.resolution === resolution &&
        preset.fps === fps &&
        preset.quality === quality &&
        (!preset.aspectRatio || preset.aspectRatio === project.settings.aspectRatio)
    )?.id ?? null;

  const webCodecsReady = useMemo(() => isWebCodecsEnvironmentAvailable(), []);
  const preferredFormat = useMemo(() => detectPreferredExportFormat(true), []);

  const [enginePreference, setEnginePreference] = useState<ExportEnginePreference>('auto');
  const [includeSubtitles, setIncludeSubtitles] = useState(true);
  const [includeLetterbox, setIncludeLetterbox] = useState(project.settings.letterbox !== 'none');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [isRendering, setIsRendering] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [latestOutput, setLatestOutput] = useState<ExportHistoryItem | null>(
    exportHistory[0] || null
  );
  const [cloudExports, setCloudExports] = useState<CloudExportRecord[]>([]);

  // Google Drive export state (access token stored strictly in memory via googleDriveAuth)
  const [driveUser, setDriveUser] = useState<GoogleDriveUser | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isSigningInDrive, setIsSigningInDrive] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveUploadPct, setDriveUploadPct] = useState(0);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [driveUploadsById, setDriveUploadsById] = useState<Record<string, DriveExportUploadResult>>({});
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    item: ExportHistoryItem;
    blob: Blob;
    existingFileId: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const thumbRequestIdRef = useRef(0);

  useEffect(
    () => () => {
      // Leaving the export screen must not leave a background canvas render
      // consuming CPU/GPU and media memory.
      abortRef.current?.abort();
      thumbRequestIdRef.current += 1;
      if (thumbPreviewUrlRef.current) {
        URL.revokeObjectURL(thumbPreviewUrlRef.current);
        thumbPreviewUrlRef.current = null;
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setDriveUser(user);
        setDriveToken(token);
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!cloudUser) {
      setCloudExports([]);
      return;
    }
    let active = true;
    void listCloudExports(project.id)
      .then((records) => {
        if (active) setCloudExports(records);
      })
      .catch(() => {
        if (active) setCloudExports([]);
      });
    return () => {
      active = false;
    };
  }, [cloudUser, project.id]);

  const totalDuration = useMemo(
    () => getTotalTimelineDuration(project.timelineItems),
    [project.timelineItems]
  );

  const dims = useMemo(
    () => getResolutionDimensions(resolution, project.settings.aspectRatio),
    [resolution, project.settings.aspectRatio]
  );

  const estimatedMb = useMemo(() => {
    const baseBitrateMbps: Record<ExportQuality, number> = {
      standard: 5,
      high: 10,
      maximum: 20
    };
    const pixelScale = Math.max(1, (dims.width * dims.height) / (1920 * 1080));
    const targetBitrateMbps = Math.min(50, baseBitrateMbps[quality] * Math.min(3, pixelScale));
    return Math.max(0.4, (totalDuration * targetBitrateMbps) / 8);
  }, [totalDuration, quality, dims.width, dims.height]);

  const applyPreset = (preset: (typeof EXPORT_PRESETS)[number]) => {
    setResolution(preset.resolution);
    setFps(preset.fps);
    setQuality(preset.quality);
    if (preset.aspectRatio) {
      onUpdateSettings({
        aspectRatio: preset.aspectRatio,
        targetResolution: preset.resolution,
        targetFps: preset.fps,
        fitMode: preset.aspectRatio === '9:16' ? 'fill' : project.settings.fitMode
      });
    } else {
      onUpdateSettings({ targetResolution: preset.resolution, targetFps: preset.fps });
    }
  };

  const persistCloudRecord = async (record: ExportHistoryItem, driveWebViewLink?: string) => {
    if (!cloudUser) return;
    try {
      await saveCloudExportRecord(project.id, {
        id: record.id,
        fileName: record.fileName,
        resolutionLabel: record.resolutionLabel,
        aspectRatio: record.aspectRatio,
        fps: record.fps,
        durationSec: record.durationSec,
        sizeBytes: record.sizeBytes,
        mimeType: record.mimeType,
        ...(driveWebViewLink ? { driveWebViewLink } : {})
      });
      const updated = await listCloudExports(project.id);
      setCloudExports(updated);
    } catch {
      // Non-blocking: local export already succeeded
    }
  };

  const ensureDriveSession = async (): Promise<string | null> => {
    if (driveToken) return driveToken;
    setIsSigningInDrive(true);
    try {
      const result = await googleSignIn();
      setDriveUser(result.user);
      setDriveToken(result.accessToken);
      return result.accessToken;
    } catch (reason: unknown) {
      toast.showError(
        reason instanceof Error ? reason.message : 'Logowanie przez Google zostało anulowane lub zablokowane.'
      );
      return null;
    } finally {
      setIsSigningInDrive(false);
    }
  };

  const resolveBlobForExportItem = async (item: ExportHistoryItem): Promise<Blob> => {
    if (item.blob && item.blob.size > 0) return item.blob;
    const response = await fetch(item.blobUrl);
    if (!response.ok) {
      throw new Error('Nie udało się odczytać wyrenderowanego pliku wideo z pamięci.');
    }
    const blob = await response.blob();
    if (blob.size === 0) {
      throw new Error('Wyrenderowany plik wideo jest pusty.');
    }
    return blob;
  };

  const performDriveUpload = async (
    item: ExportHistoryItem,
    blob: Blob,
    token: string,
    existingFileId?: string
  ) => {
    setIsUploadingDrive(true);
    setUploadingItemId(item.id);
    setDriveUploadPct(2);
    try {
      const uploaded = await uploadExportedVideoToDrive({
        blob,
        fileName: item.fileName,
        mimeType: item.mimeType,
        projectName: project.name,
        accessToken: token,
        existingFileId,
        onProgress: setDriveUploadPct
      });
      setDriveUploadsById((prev) => ({ ...prev, [item.id]: uploaded }));
      void persistCloudRecord(item, uploaded.webViewLink);
      toast.showSuccess(
        `Wysłano „${uploaded.fileName}” do folderu „${uploaded.folderName}” na Dysku Google.`
      );
    } catch (reason: unknown) {
      if (reason instanceof DriveApiError && reason.status === 401) {
        invalidateAccessToken();
        setDriveToken(null);
        toast.showError('Sesja Google wygasła. Kliknij ponownie eksport na Dysk, aby się zalogować.');
        return;
      }
      toast.showError(
        reason instanceof Error ? reason.message : 'Nie udało się przesłać wideo na Dysk Google.'
      );
    } finally {
      setIsUploadingDrive(false);
      setUploadingItemId(null);
      setDriveUploadPct(0);
    }
  };

  const handleUploadExportItemToDrive = async (
    item: ExportHistoryItem,
    overrideToken?: string
  ) => {
    const token = overrideToken || (await ensureDriveSession());
    if (!token) return;

    setIsUploadingDrive(true);
    setUploadingItemId(item.id);
    setDriveUploadPct(1);
    try {
      const blob = await resolveBlobForExportItem(item);
      const existing = await findExportedVideoInDrive(item.fileName, token);
      if (existing) {
        setIsUploadingDrive(false);
        setUploadingItemId(null);
        setDriveUploadPct(0);
        setPendingOverwrite({ item, blob, existingFileId: existing.id });
        return;
      }
      await performDriveUpload(item, blob, token);
    } catch (reason: unknown) {
      setIsUploadingDrive(false);
      setUploadingItemId(null);
      setDriveUploadPct(0);
      if (reason instanceof DriveApiError && reason.status === 401) {
        invalidateAccessToken();
        setDriveToken(null);
        toast.showError('Sesja Google wygasła. Zaloguj się ponownie do Dysku Google.');
        return;
      }
      toast.showError(
        reason instanceof Error ? reason.message : 'Nie udało się przygotować wysyłki na Dysk Google.'
      );
    }
  };

  const runExport = async (alsoUploadToDrive: boolean) => {
    if (project.timelineItems.length === 0) {
      toast.showWarning('Dodaj najpierw ujęcia na oś czasu, zanim uruchomisz eksport.');
      return;
    }

    let tokenForDrive: string | undefined;
    if (alsoUploadToDrive) {
      const token = await ensureDriveSession();
      if (!token) return;
      tokenForDrive = token;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRendering(true);
    setProgressPct(2);
    setStatusLabel('Inicjalizacja silnika renderowania...');

    try {
      const result = await renderProjectToVideo(project, {
        resolution,
        fps,
        quality,
        includeSubtitles,
        includeLetterbox,
        enginePreference,
        signal: controller.signal,
        onProgress: (pct, label) => {
          setProgressPct(pct);
          setStatusLabel(label);
        }
      });

      const safeSlug = slugifyFileName(project.name, 'kapi_studio_film');
      const fileName = `${safeSlug}_${resolution}.${result.fileExtension}`;

      const record: ExportHistoryItem = {
        id: `exp_${Date.now()}`,
        fileName,
        resolutionLabel: `${result.width}×${result.height}`,
        aspectRatio: project.settings.aspectRatio,
        fps,
        durationSec: result.durationSec,
        sizeBytes: result.blob.size,
        createdAt: new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }),
        blobUrl: result.blobUrl,
        mimeType: result.mimeType,
        blob: result.blob
      };

      setLatestOutput(record);
      onExportComplete(record);

      if (result.warnings.length > 0) {
        const warningText = result.warnings.slice(0, 2).join(' ');
        toast.showWarning(`Eksport zakończony, ale wymaga uwagi audio: ${warningText}`);
      }

      if (alsoUploadToDrive && tokenForDrive) {
        setIsRendering(false);
        abortRef.current = null;
        await handleUploadExportItemToDrive(record, tokenForDrive);
      } else {
        void persistCloudRecord(record);
        const engineLabel =
          result.engineUsed === 'webcodecs' ? ' (WebCodecs MP4 offline)' : '';
        if (result.warnings.length === 0) {
          toast.showSuccess(
            `Wyeksportowano plik ${fileName} (${formatSize(result.blob.size)})${engineLabel}.`
          );
        } else {
          toast.showInfo(`Zapisano ${fileName}${engineLabel}, ale sprawdź komunikat o dźwięku.`);
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('anulowany')) {
        toast.showInfo('Eksport został zatrzymany.');
      } else {
        toast.showError(message || 'Nie udało się wyrenderować wideo.');
      }
    } finally {
      setIsRendering(false);
      abortRef.current = null;
    }
  };

  // Interactive Thumbnail / Okładka filmu states and methods
  const [thumbTime, setThumbTime] = useState<number>(0);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string | null>(null);
  const [isCapturingThumb, setIsCapturingThumb] = useState(false);
  const thumbPreviewUrlRef = useRef<string | null>(null);
  const thumbDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const captureThumbnailFrame = async (targetSec: number) => {
    if (project.timelineItems.length === 0) return;
    const requestId = ++thumbRequestIdRef.current;
    setIsCapturingThumb(true);
    try {
      const snap = await renderProjectThumbnailToBlob(project, targetSec, {
        includeSubtitles,
        includeLetterbox,
        quality: 0.9
      });
      // Slider changes can start a newer snapshot before an older render ends.
      // Only the most recent request is allowed to replace the preview.
      const nextPreviewUrl = URL.createObjectURL(snap.blob);
      if (requestId === thumbRequestIdRef.current) {
        const previousPreviewUrl = thumbPreviewUrlRef.current;
        thumbPreviewUrlRef.current = nextPreviewUrl;
        setThumbPreviewUrl(nextPreviewUrl);
        if (previousPreviewUrl) URL.revokeObjectURL(previousPreviewUrl);
      } else {
        URL.revokeObjectURL(nextPreviewUrl);
      }
    } catch {
      // Non-blocking thumbnail snapshot
    } finally {
      if (requestId === thumbRequestIdRef.current) {
        setIsCapturingThumb(false);
      }
    }
  };

  useEffect(() => {
    if (project.timelineItems.length > 0) {
      if (thumbDebounceRef.current) clearTimeout(thumbDebounceRef.current);
      thumbDebounceRef.current = setTimeout(() => {
        void captureThumbnailFrame(thumbTime);
      }, 300);
    }
    return () => {
      if (thumbDebounceRef.current) clearTimeout(thumbDebounceRef.current);
    };
  }, [
    thumbTime,
    project.timelineItems,
    project.overlayItems,
    project.textLayers,
    project.settings.aspectRatio,
    project.settings.fitMode,
    project.settings.letterbox,
    project.settings.colorGrade,
    project.settings.watermarkText,
    includeSubtitles,
    includeLetterbox
  ]);

  const handleDownloadThumbnail = async (mimeType: 'image/jpeg' | 'image/png') => {
    if (project.timelineItems.length === 0) {
      toast.showWarning('Dodaj ujęcia na oś czasu, aby pobrać miniaturkę.');
      return;
    }
    setIsCapturingThumb(true);
    try {
      const snap = await renderProjectThumbnailToBlob(project, thumbTime, {
        mimeType,
        includeSubtitles,
        includeLetterbox,
        quality: 0.95
      });
      const ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const fileName = `${slugifyFileName(project.name, 'kapi_film')}_okladka_${thumbTime.toFixed(1)}s.${ext}`;
      const url = URL.createObjectURL(snap.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      toast.showSuccess(`Pobrano okładkę filmu ${fileName} (${snap.width}×${snap.height}).`);
    } catch (err: unknown) {
      toast.showError(err instanceof Error ? err.message : 'Nie udało się pobrać okładki.');
    } finally {
      setIsCapturingThumb(false);
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const latestDriveUpload = latestOutput ? driveUploadsById[latestOutput.id] : undefined;
  const isBusyAny = isRendering || isUploadingDrive || isSigningInDrive;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto studio-scroll custom-scrollbar bg-[#0B0C0E]">
      <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Eksport wideo</h1>
            <p className="text-xs sm:text-sm text-[#A9B3C1] mt-1">
              Wybierz profil jakości, wyrenderuj plik lub wyślij gotowy film na Dysk Google.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#A9B3C1]">
            {project.timelineItems.length} ujęć · {formatTimeSimple(totalDuration)} · {dims.width}×
            {dims.height} · ~{estimatedMb.toFixed(1)} MB · {preferredFormat.label}
          </div>
        </div>

        {/* Preset Selector Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-white">Profil eksportu</h2>
            <span className="text-[11px] font-mono tabular-nums text-[#2DD4DF] flex items-center gap-1.5">
              {webCodecsReady && enginePreference !== 'mediarecorder_realtime' ? (
                <>
                  <Zap className="w-3.5 h-3.5 text-[#00C2CB]" />
                  <span>WebCodecs MP4 (Offline H.264/AAC)</span>
                </>
              ) : (
                <span>Kodek przeglądarki: {preferredFormat.label}</span>
              )}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {EXPORT_PRESETS.map((preset, index) => {
              const isSelected = selectedPreset === preset.id;
              const isOddLast =
                index === EXPORT_PRESETS.length - 1 && EXPORT_PRESETS.length % 2 === 1;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isBusyAny}
                  onClick={() => applyPreset(preset)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    isOddLast ? 'col-span-2 sm:col-span-1' : ''
                  } ${
                    isSelected
                      ? 'bg-[#00C2CB]/15 border-[#00C2CB] text-white'
                      : 'bg-[#14161A] border-white/[0.08] hover:border-white/[0.2] text-[#F5F7FA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1.5">
                    {preset.id === 'reels_9_16' || preset.id === 'yt_shorts' ? (
                      <Smartphone className={`w-4 h-4 ${isSelected ? 'text-[#00C2CB]' : 'text-[#A9B3C1]'}`} />
                    ) : preset.id === 'master_4k' ? (
                      <Sparkles className={`w-4 h-4 ${isSelected ? 'text-[#00C2CB]' : 'text-[#A9B3C1]'}`} />
                    ) : (
                      <Film className={`w-4 h-4 ${isSelected ? 'text-[#00C2CB]' : 'text-[#A9B3C1]'}`} />
                    )}
                    {preset.badge && (
                      <span className="text-[10px] font-semibold text-[#2DD4DF]">{preset.badge}</span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold truncate">{preset.title}</div>
                  <div className="text-[11px] font-mono tabular-nums text-[#A9B3C1] mt-0.5">
                    {preset.spec}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] leading-relaxed text-[#7B8696]">
            Wszystkie profile (720p, 1080p, 9:16 i Master 4K 3840×2160) renderują w pełnej wybranej
            rozdzielczości bez sztucznych ograniczeń.
          </p>
        </section>

        {/* Collapsible Advanced Options */}
        <section className="rounded-2xl bg-[#14161A] border border-white/[0.08] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            aria-expanded={showAdvanced}
            className="w-full px-5 py-3 min-h-[48px] flex items-center justify-between gap-3 text-left text-sm font-semibold text-[#F5F7FA] hover:bg-white/[0.02] cursor-pointer"
          >
            <span className="leading-snug">Opcje zaawansowane (bitrate, pasy kinowe, znak wodny)</span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-[#A9B3C1] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#A9B3C1] shrink-0" />
            )}
          </button>

          {showAdvanced && (
            <div className="px-5 pb-5 pt-3 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="exp-quality" className="text-[#A9B3C1] font-medium block">
                  Bitrate i kompresja
                </label>
                <select
                  id="exp-quality"
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as ExportQuality)}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
                >
                  <option value="standard">Standardowy (mniejszy plik)</option>
                  <option value="high">Wysoki (zalecany na YouTube / Social)</option>
                  <option value="maximum">Maksymalny (archiwizacja Master)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-letterbox" className="text-[#A9B3C1] font-medium block">
                  Pasy kinowe (Letterbox)
                </label>
                <select
                  id="exp-letterbox"
                  value={project.settings.letterbox}
                  onChange={(e) => {
                    const lb = e.target.value as LetterboxMode;
                    onUpdateSettings({ letterbox: lb });
                    setIncludeLetterbox(lb !== 'none');
                  }}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
                >
                  <option value="none">Brak pasów (pełny kadr)</option>
                  <option value="1.85:1">Kinowy 1.85:1 (subtelne pasy)</option>
                  <option value="2.39:1">Anamorficzny 2.39:1 (szeroki ekran)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-watermark" className="text-[#A9B3C1] font-medium block">
                  Znak wodny w rogu (opcjonalny)
                </label>
                <input
                  id="exp-watermark"
                  type="text"
                  value={project.settings.watermarkText}
                  placeholder="np. © Kapi-Studio"
                  onChange={(e) => onUpdateSettings({ watermarkText: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-engine" className="text-[#A9B3C1] font-medium block">
                  Silnik renderowania wideo
                </label>
                <select
                  id="exp-engine"
                  value={enginePreference}
                  onChange={(e) => setEnginePreference(e.target.value as ExportEnginePreference)}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
                >
                  <option value="auto">
                    {webCodecsReady
                      ? 'Automatyczny (Szybki Offline WebCodecs MP4)'
                      : 'Automatyczny (MediaRecorder)'}
                  </option>
                  {webCodecsReady && (
                    <option value="webcodecs_offline">Tylko WebCodecs MP4 (H.264 + AAC offline)</option>
                  )}
                  <option value="mediarecorder_realtime">
                    Tryb zgodności (MediaRecorder czasu rzeczywistego)
                  </option>
                </select>
              </div>

              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2.5 cursor-pointer text-[#F5F7FA] min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={includeSubtitles}
                    onChange={(e) => setIncludeSubtitles(e.target.checked)}
                    className="accent-[#00C2CB] w-4 h-4 cursor-pointer"
                  />
                  <span>Wypal napisy bezpośrednio w obrazie wideo</span>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Primary Export CTA Card */}
        <section className="rounded-2xl bg-[#14161A] border border-white/[0.08] p-5 sm:p-6 space-y-4">
          {project.timelineItems.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Brak ujęć do wyrenderowania</p>
                <p className="text-xs text-[#A9B3C1] mt-0.5">
                  Dodaj przynajmniej jedno wideo lub zdjęcie na oś czasu, aby rozpocząć eksport.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateMontage}
                className="px-4 min-h-[44px] rounded-xl bg-[#1D2026] hover:bg-[#262A32] border border-white/[0.08] text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                Wróć do edytora
              </button>
            </div>
          ) : isRendering ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-white">{statusLabel}</span>
                <span className="text-sm font-mono tabular-nums font-bold text-[#2DD4DF]">
                  {progressPct}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#0B0C0E] overflow-hidden">
                <div
                  className="h-full bg-[#00C2CB] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-3.5 min-h-[40px] rounded-lg bg-[#1D2026] hover:bg-rose-500/15 text-xs font-medium text-rose-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Anuluj renderowanie</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
                <div className="space-y-1 min-w-0">
                  <p className="font-display text-sm font-bold text-white">Gotowy do renderowania</p>
                  <p className="text-xs text-[#A9B3C1] font-mono tabular-nums truncate">
                    {project.name} · {dims.width}×{dims.height} · {fps} FPS ·{' '}
                    {formatTimeSimple(totalDuration)}
                  </p>
                </div>
                <div className="flex flex-col sm:items-end gap-0.5 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-[#A9B3C1]">
                    Szacowany rozmiar: ~{estimatedMb.toFixed(1)} MB ·{' '}
                    {webCodecsReady && enginePreference !== 'mediarecorder_realtime'
                      ? 'tryb: Offline szybciej niż czas filmu'
                      : `czas: ~${formatTimeSimple(totalDuration)}`}
                  </span>
                  {driveUser?.email && driveToken && (
                    <p className="text-[11px] text-[#22C55E] flex items-center gap-1.5">
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Dysk Google: {driveUser.email}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void runExport(true)}
                  disabled={isBusyAny}
                  className="px-4 min-h-[44px] rounded-xl border border-white/[0.12] bg-[#1D2026] hover:bg-[#262A32] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isSigningInDrive || (isUploadingDrive && !uploadingItemId) ? (
                    <LoaderCircle className="w-4 h-4 animate-spin text-[#00C2CB]" />
                  ) : (
                    <Cloud className="w-4 h-4 text-[#00C2CB]" />
                  )}
                  <span>
                    {driveToken ? 'Renderuj i wyślij na Dysk' : 'Eksportuj na Dysk Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void runExport(false)}
                  disabled={isBusyAny}
                  className="sm:ml-auto px-6 min-h-[44px] rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  <span>Rozpocznij renderowanie</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Interactive Thumbnail Picker / Okładka filmu (1080p) */}
        <section className="rounded-2xl bg-[#14161A] border border-white/[0.08] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#00C2CB]" />
                <span>Okładka filmu (Miniaturka 1080p)</span>
              </h3>
              <p className="text-xs text-[#A9B3C1] mt-0.5">
                Wybierz klatkę z osi czasu na okładkę YouTube, TikTok lub Instagram Reels.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isCapturingThumb || project.timelineItems.length === 0}
                onClick={() => void handleDownloadThumbnail('image/jpeg')}
                className="px-3.5 py-2 rounded-lg bg-[#00C2CB]/15 hover:bg-[#00C2CB]/25 border border-[#00C2CB]/40 text-[#2DD4DF] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Pobierz okładkę JPG (1080p)</span>
              </button>
              <button
                type="button"
                disabled={isCapturingThumb || project.timelineItems.length === 0}
                onClick={() => void handleDownloadThumbnail('image/png')}
                className="px-3.5 py-2 rounded-lg bg-[#1D2026] hover:bg-[#262A32] border border-white/[0.1] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <span>PNG</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={Math.max(0.1, totalDuration)}
                step={0.1}
                value={thumbTime}
                onChange={(e) => setThumbTime(parseFloat(e.target.value) || 0)}
                className="flex-1 accent-[#00C2CB] cursor-pointer"
              />
              <span className="font-mono tabular-nums text-xs font-semibold text-[#00C2CB] shrink-0">
                {formatTimeSimple(thumbTime)} / {formatTimeSimple(totalDuration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#7B8696] mr-1">Szybki wybór:</span>
              <button
                type="button"
                onClick={() => setThumbTime(0)}
                className="px-2.5 py-1 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                Hook (0s)
              </button>
              <button
                type="button"
                onClick={() => setThumbTime(Math.round(totalDuration * 0.25 * 10) / 10)}
                className="px-2.5 py-1 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                25%
              </button>
              <button
                type="button"
                onClick={() => setThumbTime(Math.round(totalDuration * 0.5 * 10) / 10)}
                className="px-2.5 py-1 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                Środek (50%)
              </button>
              <button
                type="button"
                onClick={() => setThumbTime(Math.round(totalDuration * 0.75 * 10) / 10)}
                className="px-2.5 py-1 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                Kulminacja (75%)
              </button>
              <button
                type="button"
                onClick={() => setThumbTime(Math.max(0, Math.round((totalDuration - 0.2) * 10) / 10))}
                className="px-2.5 py-1 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                Finał
              </button>
            </div>

            {thumbPreviewUrl ? (
              <div className="relative rounded-xl overflow-hidden bg-black/60 border border-white/[0.1] max-w-md mx-auto flex items-center justify-center">
                <img
                  src={thumbPreviewUrl}
                  alt="Podgląd wybranej klatki okładki"
                  className="w-full h-auto object-contain max-h-60"
                />
                {isCapturingThumb && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center backdrop-blur-xs">
                    <LoaderCircle className="w-5 h-5 animate-spin text-[#00C2CB]" />
                  </div>
                )}
              </div>
            ) : (
              <div className="h-32 rounded-xl bg-[#0B0C0E] border border-dashed border-white/[0.1] flex flex-col items-center justify-center gap-1.5 text-[#7B8696]">
                <ImageIcon className="w-5 h-5" />
                <span className="text-xs">Przesuń suwak, aby wygenerować kadr miniatury</span>
              </div>
            )}
          </div>
        </section>

        {/* Latest Rendered Output Preview with In-Page Player */}
        {latestOutput && (
          <section className="rounded-2xl bg-[#14161A] border border-[#22C55E]/35 p-5 space-y-4 animate-fade-in">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-[#22C55E] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{latestOutput.fileName}</p>
                  <p className="text-xs text-[#A9B3C1] font-mono tabular-nums">
                    {latestOutput.resolutionLabel} · {latestOutput.fps} FPS ·{' '}
                    {formatSize(latestOutput.sizeBytes)} · {latestOutput.createdAt}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                {latestDriveUpload ? (
                  <a
                    href={latestDriveUpload.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 min-h-[42px] rounded-xl border border-[#22C55E]/40 bg-[#22C55E]/15 hover:bg-[#22C55E]/25 text-emerald-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>Otwórz na Dysku Google</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isBusyAny}
                    onClick={() => void handleUploadExportItemToDrive(latestOutput)}
                    className="px-4 min-h-[42px] rounded-xl border border-white/[0.12] bg-[#1D2026] hover:bg-[#262A32] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingDrive && uploadingItemId === latestOutput.id ? (
                      <>
                        <LoaderCircle className="w-4 h-4 animate-spin text-[#00C2CB]" />
                        <span>Wysyłanie ({driveUploadPct}%)</span>
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-4 h-4 text-[#00C2CB]" />
                        <span>Wyślij na Dysk</span>
                      </>
                    )}
                  </button>
                )}

                <a
                  href={latestOutput.blobUrl}
                  download={latestOutput.fileName}
                  className="px-4 min-h-[42px] rounded-xl bg-[#22C55E] hover:bg-emerald-400 text-[#0B0C0E] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  <span>Pobierz wideo</span>
                </a>
              </div>
            </div>

            {/* In-Page Video Player */}
            <div className="rounded-xl overflow-hidden bg-black border border-white/[0.08] flex items-center justify-center">
              <video
                key={latestOutput.blobUrl}
                src={latestOutput.blobUrl}
                controls
                playsInline
                className="w-full max-h-80 object-contain"
              />
            </div>

            {isUploadingDrive && uploadingItemId === latestOutput.id && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#A9B3C1]">
                  <span>Przesyłanie gotowego wideo na Dysk Google…</span>
                  <span className="font-mono tabular-nums font-semibold text-white">{driveUploadPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#0B0C0E] overflow-hidden">
                  <div
                    className="h-full bg-[#22C55E] transition-all duration-150"
                    style={{ width: `${driveUploadPct}%` }}
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* Session Export History */}
        {exportHistory.length > 1 && (
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-[#F5F7FA]">
              Ostatnie eksporty w sesji ({exportHistory.length})
            </h2>
            <div className="rounded-xl bg-[#14161A] border border-white/[0.08] divide-y divide-white/[0.06]">
              {exportHistory.map((item) => {
                const uploaded = driveUploadsById[item.id];
                const isUploadingThis = isUploadingDrive && uploadingItemId === item.id;
                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">{item.fileName}</p>
                      <p className="text-[#A9B3C1] font-mono tabular-nums">
                        {item.resolutionLabel} · {formatSize(item.sizeBytes)} · {item.createdAt}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setLatestOutput(item)}
                        className="px-3 min-h-[36px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 text-[#00C2CB]" />
                        <span>Podgląd</span>
                      </button>

                      {uploaded ? (
                        <a
                          href={uploaded.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 min-h-[36px] rounded-lg bg-[#22C55E]/15 hover:bg-[#22C55E]/25 text-emerald-200 font-semibold flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Dysk</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusyAny}
                          onClick={() => void handleUploadExportItemToDrive(item)}
                          className="px-3 min-h-[36px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {isUploadingThis ? (
                            <LoaderCircle className="w-3 h-3 animate-spin" />
                          ) : (
                            <Cloud className="w-3 h-3 text-[#00C2CB]" />
                          )}
                          <span>{isUploadingThis ? `${driveUploadPct}%` : 'Na Dysk'}</span>
                        </button>
                      )}

                      <a
                        href={item.blobUrl}
                        download={item.fileName}
                        className="px-3 min-h-[36px] rounded-lg bg-[#00C2CB]/15 hover:bg-[#00C2CB]/25 text-[#2DD4DF] font-semibold flex items-center"
                      >
                        Pobierz
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Cloud Export History (Firestore) */}
        {cloudUser && cloudExports.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-[#F5F7FA]">
              Historia eksportów w chmurze ({cloudExports.length})
            </h2>
            <div className="rounded-xl bg-[#14161A] border border-white/[0.08] divide-y divide-white/[0.06]">
              {cloudExports.map((rec) => (
                <div
                  key={rec.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">{rec.fileName}</p>
                    <p className="text-[#A9B3C1] font-mono tabular-nums">
                      {rec.resolutionLabel} · {rec.fps} FPS · {formatSize(rec.sizeBytes)} ·{' '}
                      {formatCloudDate(rec.createdAt)}
                    </p>
                  </div>
                  {rec.driveWebViewLink && (
                    <a
                      href={rec.driveWebViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 min-h-[34px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#2DD4DF] font-medium flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Otwórz na Dysku</span>
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <ConfirmModal
        isOpen={pendingOverwrite !== null}
        title="Nadpisać wideo na Dysku Google?"
        message={
          pendingOverwrite
            ? `W folderze „Kapi-Studio — Eksporty” istnieje już plik „${pendingOverwrite.item.fileName}”. Czy zastąpić go nowo wyeksportowanym filmem?`
            : ''
        }
        confirmLabel="Nadpisz na Dysku"
        onCancel={() => setPendingOverwrite(null)}
        onConfirm={() => {
          const target = pendingOverwrite;
          setPendingOverwrite(null);
          if (!target) return;
          void (async () => {
            const token = driveToken || (await ensureDriveSession());
            if (!token) return;
            await performDriveUpload(
              target.item,
              target.blob,
              token,
              target.existingFileId
            );
          })();
        }}
      />
    </div>
  );
}
