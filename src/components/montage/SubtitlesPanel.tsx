import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Plus,
  Trash2,
  Download,
  Upload,
  Loader2,
  AlertCircle,
  CheckCheck,
  Cpu,
  Cloud,
  Zap,
  HardDrive,
  X
} from 'lucide-react';
import type {
  ProjectState,
  SubtitleEngineMode,
  SubtitleStyle,
  TextLayer,
  TitleEntranceStyle
} from '../../types/project';
import {
  exportSubtitlesToSrt,
  formatTimeSimple,
  getSubtitleStylePalette,
  getTotalTimelineDuration,
  parseSrtToTextLayers,
  slugifyFileName
} from '../../core/timelineEngine';
import {
  ANIMATED_SUBTITLE_PRESETS,
  type AnimatedSubtitlePreset
} from '../../core/overlayTemplates';
import {
  buildSubtitleLayersFromTranscription,
  extractTimelineSpeechPcmWindows,
  transcribeProjectSubtitles
} from '../../core/audioExtractor';
import { mapWhisperWordsToTextLayers, mergeGeneratedSubtitleLayers } from '../../core/localWhisper';
import {
  isLocalWhisperModelCached,
  runLocalWhisperInWorker
} from '../../core/whisperClient';
import { useStudioToast } from '../common/ToastContext';

interface SubtitlesPanelProps {
  project: ProjectState;
  currentTime: number;
  onSaveTextLayers: (layers: TextLayer[]) => void;
  onSeek: (timeSec: number) => void;
}

const POSITION_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'Góra', value: 0.16 },
  { label: 'Środek', value: 0.5 },
  { label: 'Dół', value: 0.85 }
];

const ENGINE_STORAGE_KEY = 'kapi_subtitle_engine_v1';

const ENGINE_OPTIONS: Array<{
  id: SubtitleEngineMode;
  label: string;
  sublabel: string;
  icon: 'webgpu' | 'cpu' | 'cloud';
}> = [
  {
    id: 'local_webgpu',
    label: 'Lokalny AI (Darmowy – Najwyższa jakość WebGPU)',
    sublabel: 'Whisper Large v3 Turbo • Offline w przeglądarce',
    icon: 'webgpu'
  },
  {
    id: 'local_cpu',
    label: 'Lokalny AI (Szybki – Telefon / CPU)',
    sublabel: 'Whisper Small (WASM) • Lżejszy dla starszych urządzeń',
    icon: 'cpu'
  },
  {
    id: 'gemini_cloud',
    label: 'Chmura Gemini',
    sublabel: 'Tryb zapasowy online przez API serwera',
    icon: 'cloud'
  }
];

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readStoredEngineMode(): SubtitleEngineMode {
  try {
    const raw = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (raw === 'local_webgpu' || raw === 'local_cpu' || raw === 'gemini_cloud') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'local_webgpu';
}

export function SubtitlesPanel({
  project,
  currentTime,
  onSaveTextLayers,
  onSeek
}: SubtitlesPanelProps) {
  const toast = useStudioToast();
  const srtInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [newText, setNewText] = useState('');
  const [newDuration, setNewDuration] = useState('3.0');
  const [newStyle, setNewStyle] = useState<SubtitleStyle>('cinematic');
  const [newAnimation, setNewAnimation] = useState<TitleEntranceStyle>('fade_in');
  const [newPositionY, setNewPositionY] = useState<number>(0.85);
  const [newFontSize, setNewFontSize] = useState<number>(22);
  const [engineMode, setEngineMode] = useState<SubtitleEngineMode>(readStoredEngineMode);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [isModelCached, setIsModelCached] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiError, setAiError] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<{
    percent: number;
    loadedBytes: number;
    totalBytes: number;
    activeFile?: string;
  } | null>(null);
  const [transcribePercent, setTranscribePercent] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/capabilities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setAiAvailable(Boolean(data.aiSubtitles));
      })
      .catch(() => {
        if (active) setAiAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (engineMode === 'gemini_cloud') {
      setIsModelCached(false);
      return;
    }
    isLocalWhisperModelCached(engineMode).then((cached) => {
      if (active) setIsModelCached(cached);
    });
    return () => {
      active = false;
    };
  }, [engineMode]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSelectEngine = (mode: SubtitleEngineMode) => {
    setEngineMode(mode);
    setAiError('');
    setFallbackNotice('');
    try {
      localStorage.setItem(ENGINE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const sortedLayers = [...project.textLayers].sort(
    (a, b) => a.timelineStart - b.timelineStart
  );

  const handleAddCue = () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const dur = Math.max(0.4, Math.min(3600, parseFloat(newDuration) || 3));
    const palette = getSubtitleStylePalette(newStyle);
    const layer: TextLayer = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: trimmed,
      style: newStyle,
      animation: newAnimation,
      timelineStart: Number(currentTime.toFixed(2)),
      duration: Number(dur.toFixed(2)),
      positionY: newPositionY,
      fontSize: newFontSize,
      color: palette.textColor,
      backgroundColor: palette.backgroundColor
    };
    onSaveTextLayers([...project.textLayers, layer]);
    setNewText('');
    toast.showSuccess('Dodano napis w miejscu kursora.');
  };

  const handleUpdateLayer = (id: string, updates: Partial<TextLayer>) => {
    onSaveTextLayers(
      project.textLayers.map((l) => {
        if (l.id !== id) return l;
        const merged: TextLayer = { ...l, ...updates };
        if (updates.style) {
          const pal = getSubtitleStylePalette(updates.style);
          merged.color = pal.textColor;
          merged.backgroundColor = pal.backgroundColor;
        }
        if (updates.text !== undefined && Array.isArray(l.words)) {
          const nextTokens = updates.text.trim().split(/\s+/).filter(Boolean);
          const sameWordCount =
            nextTokens.length === l.words.length &&
            nextTokens.every((tok, idx) => tok === l.words![idx].text);
          if (!sameWordCount) {
            merged.words = undefined;
          }
        }
        return merged;
      })
    );
  };

  const handleApplyStyleToAll = (override?: AnimatedSubtitlePreset) => {
    if (project.textLayers.length === 0) return;
    const targetStyle = override ? override.style : newStyle;
    const targetAnim = override ? override.animation : newAnimation;
    const targetPosY = override ? override.positionY : newPositionY;
    const targetFontSize = override ? override.fontSize : newFontSize;
    const palette = getSubtitleStylePalette(targetStyle);
    onSaveTextLayers(
      project.textLayers.map((l) => ({
        ...l,
        style: targetStyle,
        animation: targetAnim,
        positionY: targetPosY,
        fontSize: targetFontSize,
        color: palette.textColor,
        backgroundColor: palette.backgroundColor
      }))
    );
    toast.showSuccess(
      `Zastosowano szablon, animację i rozmiar do wszystkich napisów (${project.textLayers.length}).`
    );
  };

  const handleSelectSubtitlePreset = (preset: AnimatedSubtitlePreset) => {
    setNewStyle(preset.style);
    setNewAnimation(preset.animation);
    setNewFontSize(preset.fontSize);
    setNewPositionY(preset.positionY);
    if (project.textLayers.length > 0) {
      handleApplyStyleToAll(preset);
    } else {
      toast.showInfo(`Wybrano szablon „${preset.name}”.`);
    }
  };

  const handleDeleteLayer = (id: string) => {
    onSaveTextLayers(project.textLayers.filter((l) => l.id !== id));
  };

  const handleCancelAi = () => {
    abortRef.current?.abort();
  };

  const handleGenerateAi = async () => {
    const hasAudioOverlay = (project.overlayItems || []).some(
      (ov) => (ov.kind === 'pip' || ov.kind === 'broll') && !ov.muted && Boolean(ov.clipId)
    );
    if (
      getTotalTimelineDuration(project.timelineItems) <= 0 &&
      project.audioTracks.length === 0 &&
      !hasAudioOverlay
    ) {
      setAiError('Dodaj najpierw klip z dźwiękiem lub nagranie audio na oś czasu.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setAiError('');
    setFallbackNotice('');
    setDownloadProgress(null);
    setTranscribePercent(null);
    setAiStatus('Przygotowuję ścieżkę audio 16 kHz…');

    try {
      if (engineMode === 'gemini_cloud') {
        const { segments, totalDurationSec } = await transcribeProjectSubtitles(
          project,
          (msg) => setAiStatus(msg),
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (segments.length === 0) {
          toast.showInfo('Nie wykryto mowy ludzkiej w tym materiale.');
          return;
        }
        const generated = buildSubtitleLayersFromTranscription(
          segments,
          Math.max(getTotalTimelineDuration(project.timelineItems), totalDurationSec),
          newStyle,
          { positionY: newPositionY, fontSize: newFontSize }
        ).map((l) => ({ ...l, animation: newAnimation }));
        onSaveTextLayers(mergeGeneratedSubtitleLayers(project.textLayers, generated));
        toast.showSuccess(`Wygenerowano ${generated.length} zsynchronizowanych napisów PL (Gemini).`);
        return;
      }

      const { windows, totalDurationSec } = await extractTimelineSpeechPcmWindows(
        project,
        (msg) => setAiStatus(msg),
        controller.signal
      );

      if (controller.signal.aborted) return;

      if (windows.length === 0) {
        toast.showInfo('Nie wykryto aktywnej mowy (VAD) w ścieżkach dźwiękowych — pominięto ciszę i tło.');
        return;
      }

      setAiStatus(
        `Wykryto ${windows.length} ${windows.length === 1 ? 'fragment mowy' : 'fragmenty mowy'} — uruchamiam lokalny model Whisper…`
      );
      setTranscribePercent(0);

      const result = await runLocalWhisperInWorker(engineMode, windows, {
        signal: controller.signal,
        onStatus: (msg) => setAiStatus(msg),
        onFallbackNotice: (notice) => setFallbackNotice(notice),
        onDownloadProgress: (dl) => {
          if (dl.totalBytes > 0 || dl.percent > 0 || dl.loadedBytes > 0) {
            setDownloadProgress({
              percent: dl.percent,
              loadedBytes: dl.loadedBytes,
              totalBytes: dl.totalBytes,
              activeFile: dl.activeFile
            });
          }
        },
        onTranscribeProgress: (prog) => {
          // Model loading completed once transcription progress starts
          setDownloadProgress(null);
          setTranscribePercent(prog.percent);
        }
      });

      isLocalWhisperModelCached(
        result.deviceUsed === 'webgpu' ? 'local_webgpu' : 'local_cpu'
      ).then((cached) => setIsModelCached(cached));

      if (result.words.length === 0) {
        toast.showInfo('Lokalny model nie rozpoznał wyraźnych słów w tym materiale.');
        return;
      }

      const generated = mapWhisperWordsToTextLayers(
        result.words,
        Math.max(getTotalTimelineDuration(project.timelineItems), totalDurationSec),
        newStyle,
        { positionY: newPositionY, fontSize: newFontSize }
      ).map((l) => ({ ...l, animation: newAnimation }));

      if (generated.length === 0) {
        toast.showInfo('Nie udało się zbudować napisów z rozpoznanej mowy.');
        return;
      }

      onSaveTextLayers(mergeGeneratedSubtitleLayers(project.textLayers, generated));
      const engineBadge = result.deviceUsed === 'webgpu' ? 'WebGPU' : 'CPU/WASM';
      toast.showSuccess(
        `Wygenerowano ${generated.length} napisów PL ze znacznikami słów (${engineBadge}).`
      );
    } catch (reason) {
      if (controller.signal.aborted) {
        toast.showInfo('Anulowano generowanie napisów AI.');
      } else {
        setAiError(
          reason instanceof Error ? reason.message : 'Błąd podczas generowania napisów AI.'
        );
      }
    } finally {
      abortRef.current = null;
      setIsGenerating(false);
      setAiStatus('');
      setDownloadProgress(null);
      setTranscribePercent(null);
    }
  };

  const handleExportSrt = () => {
    if (sortedLayers.length === 0) return;
    const srt = exportSubtitlesToSrt(sortedLayers);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFileName(project.name, 'napisy')}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.showSuccess('Pobrano plik napisów (.srt).');
  };

  const handleImportSrt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseSrtToTextLayers(content);
      if (parsed.length === 0) {
        toast.showError('Nie znaleziono poprawnych napisów w pliku SRT.');
        return;
      }
      onSaveTextLayers(parsed);
      toast.showSuccess(`Zaimportowano ${parsed.length} napisów z pliku SRT.`);
    } finally {
      e.target.value = '';
    }
  };

  const isCloudUnavailable = engineMode === 'gemini_cloud' && aiAvailable === false;

  return (
    <div className="space-y-4">
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,text/plain"
        onChange={handleImportSrt}
        className="hidden"
      />

      {/* AI Generation & Engine Selection */}
      <section className="space-y-2.5">
        <div className="space-y-1.5" role="radiogroup" aria-label="Silnik rozpoznawania mowy">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#F5F7FA]">Silnik transkrypcji PL</span>
            {engineMode !== 'gemini_cloud' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#2DD4DF]">
                <HardDrive className="w-3 h-3" />
                {isModelCached ? 'W cache offline' : 'Pobierze do cache PWA'}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {ENGINE_OPTIONS.map((opt) => {
              const selected = engineMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isGenerating}
                  onClick={() => handleSelectEngine(opt.id)}
                  className={`w-full min-h-[44px] px-2.5 py-2 rounded-lg border text-left flex items-start gap-2 cursor-pointer transition-colors disabled:opacity-55 ${
                    selected
                      ? 'bg-[#00C2CB]/14 border-[#00C2CB] text-white'
                      : 'bg-[#0B0C0E] border-white/[0.08] text-[#C8D0DC] hover:border-white/20'
                  }`}
                >
                  <span className="mt-0.5 shrink-0 text-[#00C2CB]">
                    {opt.icon === 'webgpu' && <Zap className="w-3.5 h-3.5" />}
                    {opt.icon === 'cpu' && <Cpu className="w-3.5 h-3.5" />}
                    {opt.icon === 'cloud' && <Cloud className="w-3.5 h-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold leading-tight break-words">
                      {opt.label}
                    </span>
                    <span className="block text-[10px] text-[#8E99AA] mt-0.5 leading-tight">
                      {opt.sublabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[10px] leading-relaxed text-[#8E99AA]">
          {engineMode === 'local_webgpu'
            ? 'Whisper Large v3 Turbo: około 560–600 MB przy pierwszym pobraniu. To wagi modelu, nie rozmiar transkrypcji. Po zapisaniu w cache przeglądarki działa offline i nie powinien pobierać ich ponownie.'
            : engineMode === 'local_cpu'
              ? 'Whisper Small: około 250 MB przy pierwszym pobraniu. Mniejszy model jest lżejszy, ale może rozpoznawać mowę mniej dokładnie niż Large v3 Turbo.'
              : 'Transkrypcja polskiej mowy online przez API serwera.'}
        </p>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={handleGenerateAi}
            disabled={isGenerating || isCloudUnavailable}
            className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] disabled:opacity-45 text-[#071618] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" />
            )}
            <span>{isGenerating ? 'Rozpoznawanie mowy…' : 'Auto-napisy PL (z dźwięku)'}</span>
          </button>
          {isGenerating && (
            <button
              type="button"
              onClick={handleCancelAi}
              aria-label="Anuluj transkrypcję"
              title="Anuluj transkrypcję"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg bg-[#1D2026] hover:bg-rose-500/20 border border-white/[0.1] text-[#F5F7FA] hover:text-rose-200 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* First-run model weights download progress bar */}
        {downloadProgress && (
          <div className="rounded-lg bg-[#12151A] border border-[#00C2CB]/30 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[#E5E9F0] truncate">
                Pobieranie wag modelu{downloadProgress.activeFile ? `: ${downloadProgress.activeFile}` : '…'}
              </span>
              <span className="font-mono tabular-nums text-[#00C2CB] shrink-0">
                {downloadProgress.percent}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#00C2CB] transition-all duration-150"
                style={{ width: `${downloadProgress.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#8E99AA]">
              <span>Zapisywane w cache offline (PWA)</span>
              <span className="font-mono tabular-nums">
                {downloadProgress.totalBytes > 0
                  ? `${formatMb(downloadProgress.loadedBytes)} / ${formatMb(downloadProgress.totalBytes)}`
                  : downloadProgress.loadedBytes > 0
                    ? `${formatMb(downloadProgress.loadedBytes)}`
                    : `${downloadProgress.percent}%`}
              </span>
            </div>
          </div>
        )}

        {/* Transcription progress bar */}
        {transcribePercent !== null && (
          <div className="rounded-lg bg-[#12151A] border border-white/[0.08] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[#E5E9F0]">Postęp transkrypcji mowy</span>
              <span className="font-mono tabular-nums text-[#2DD4DF] font-semibold">
                {transcribePercent}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#2DD4DF] transition-all duration-200"
                style={{ width: `${transcribePercent}%` }}
              />
            </div>
          </div>
        )}

        {aiStatus && <p className="text-[11px] text-[#A9B3C1] leading-snug">{aiStatus}</p>}

        {fallbackNotice && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{fallbackNotice}</span>
          </div>
        )}

        {isCloudUnavailable && (
          <p className="text-[11px] text-[#A9B3C1]">
            Chmura Gemini nie jest skonfigurowana na serwerze. Wybierz jeden z darmowych silników lokalnych powyżej.
          </p>
        )}

        {aiError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => srtInputRef.current?.click()}
            className="min-h-[40px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span>Wczytaj SRT</span>
          </button>
          <button
            type="button"
            onClick={handleExportSrt}
            disabled={sortedLayers.length === 0}
            className="min-h-[40px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-40 text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span>Eksport SRT</span>
          </button>
        </div>
      </section>

      {/* Style, Animation Library & Manual add */}
      <section className="space-y-2.5 pt-3 border-t border-white/[0.08]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#F5F7FA]">Biblioteka animowanych napisów</span>
          <span className="font-mono tabular-nums text-[11px] text-[#00C2CB]">
            {formatTimeSimple(currentTime)}
          </span>
        </div>

        {/* Visual Animated Presets Gallery */}
        <div className="grid grid-cols-2 gap-1.5 pb-1">
          {ANIMATED_SUBTITLE_PRESETS.map((preset) => {
            const isSelected = newStyle === preset.style && newAnimation === preset.animation;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectSubtitlePreset(preset)}
                className={`p-2 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
                  isSelected
                    ? 'bg-[#00C2CB]/14 border-[#00C2CB] ring-1 ring-[#00C2CB]/35'
                    : 'bg-[#0B0C0E] border-white/[0.08] hover:border-white/25'
                }`}
              >
                <div className="h-8 rounded-md bg-[#12151B] border border-white/[0.06] flex items-center justify-center px-1.5 overflow-hidden">
                  <span
                    className={`text-[10.5px] font-extrabold truncate ${
                      preset.style === 'youtube_block'
                        ? 'bg-[#FFD600] text-black px-1.5 py-px rounded'
                        : preset.style === 'cinematic'
                          ? 'bg-black/75 text-white px-2 py-0.5 rounded-full border border-white/15'
                          : ''
                    }`}
                    style={
                      preset.style !== 'youtube_block' && preset.style !== 'cinematic'
                        ? {
                            color: preset.accentColor,
                            textShadow:
                              preset.style === 'reel_glow'
                                ? `0 0 8px ${preset.accentColor}`
                                : '0 1px 3px rgba(0,0,0,0.9)'
                          }
                        : undefined
                    }
                  >
                    {preset.sampleText}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-white truncate leading-tight">
                    {preset.name}
                  </p>
                  <p className="text-[9.5px] text-[#8E99AA] truncate">{preset.badge}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={newStyle}
            onChange={(e) => setNewStyle(e.target.value as SubtitleStyle)}
            aria-label="Styl napisu"
            className="toolbar-select h-10 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs text-white focus:border-[#00C2CB] focus:outline-none"
          >
            <option value="tiktok_bounce">TikTok Bounce (żółty akcent)</option>
            <option value="reel_glow">Reels Glow (neon turkus)</option>
            <option value="youtube_block">YouTube Shorts Block (badge)</option>
            <option value="karaoke">Karaoke (słowo po słowie)</option>
            <option value="cinematic">Kinowy</option>
            <option value="standard">Klasyczny</option>
            <option value="minimal">Minimalny (bez tła)</option>
          </select>
          <select
            value={newAnimation}
            onChange={(e) => setNewAnimation(e.target.value as TitleEntranceStyle)}
            aria-label="Animacja wejścia napisów"
            className="toolbar-select h-10 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs text-white focus:border-[#00C2CB] focus:outline-none"
          >
            <option value="pop_scale">Animacja: Pop (sprężysta)</option>
            <option value="slide_up">Animacja: Wysunięcie</option>
            <option value="fade_in">Animacja: Płynne wejście</option>
            <option value="zoom_fade">Animacja: Najazd Zoom</option>
            <option value="typewriter">Animacja: Maszynopis</option>
            <option value="none">Bez animacji wejścia</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#A9B3C1]">Rozmiar</span>
              <span className="font-mono tabular-nums text-white">{newFontSize} px</span>
            </div>
            <input
              type="range"
              min={12}
              max={72}
              step={1}
              value={newFontSize}
              aria-label="Rozmiar czcionki napisów"
              onChange={(e) => setNewFontSize(parseInt(e.target.value, 10))}
              className="w-full cursor-pointer"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-[#A9B3C1] block">Czas (s)</span>
            <input
              type="number"
              step="0.5"
              min="0.4"
              max="3600"
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
              aria-label="Czas trwania w sekundach"
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs font-mono tabular-nums text-white focus:border-[#00C2CB] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {POSITION_PRESETS.map((pos) => {
            const active = Math.abs(newPositionY - pos.value) < 0.08;
            return (
              <button
                key={pos.label}
                type="button"
                aria-pressed={active}
                onClick={() => setNewPositionY(pos.value)}
                className={`min-h-[38px] rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#00C2CB]/15 border border-[#00C2CB] text-[#2DD4DF] font-semibold'
                    : 'bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white'
                }`}
              >
                {pos.label}
              </button>
            );
          })}
        </div>

        {sortedLayers.length > 0 && (
          <button
            type="button"
            onClick={() => handleApplyStyleToAll()}
            className="w-full min-h-[38px] rounded-lg bg-[#00C2CB]/12 hover:bg-[#00C2CB]/22 border border-[#00C2CB]/35 text-[#2DD4DF] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Zastosuj styl i animację do wszystkich ({sortedLayers.length})</span>
          </button>
        )}

        <textarea
          rows={2}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Wpisz treść nowego napisu..."
          className="w-full rounded-lg bg-[#0B0C0E] border border-white/[0.12] px-2.5 py-2 text-xs text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none resize-none"
        />
        <button
          type="button"
          onClick={handleAddCue}
          disabled={!newText.trim()}
          className="w-full min-h-[40px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[#00C2CB]" />
          <span>Dodaj napis w miejscu kursora</span>
        </button>
      </section>

      {/* Cue list */}
      <section className="space-y-2 pt-3 border-t border-white/[0.08]">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#F5F7FA]">Lista napisów ({sortedLayers.length})</span>
          </div>
          {sortedLayers.length > 0 && (
            <p className="text-[11px] text-[#7B8696]">
              Przesuwaj napisy na osi T1 lub ustaw wysokość bezpośrednio na podglądzie.
            </p>
          )}
        </div>
        {sortedLayers.length === 0 ? (
          <p className="text-[11px] text-[#7B8696] py-3 text-center">
            Brak napisów na ścieżce T1.
          </p>
        ) : (
          <div className="space-y-2">
            {sortedLayers.map((layer) => (
              <div
                key={layer.id}
                className="rounded-lg bg-[#1D2026] border border-white/[0.06] p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSeek(layer.timelineStart)}
                    className="font-mono tabular-nums text-[11px] text-[#00C2CB] hover:underline cursor-pointer"
                  >
                    {formatTimeSimple(layer.timelineStart)} → {formatTimeSimple(layer.timelineStart + layer.duration)}
                  </button>
                  <div className="flex items-center gap-1.5">
                    {Array.isArray(layer.words) && layer.words.length > 0 && (
                      <span className="text-[10px] text-[#2DD4DF]/80 font-mono">
                        {layer.words.length} sł.
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteLayer(layer.id)}
                      aria-label="Usuń napis"
                      className="w-8 h-8 flex items-center justify-center rounded-md text-[#A9B3C1] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={layer.text}
                  aria-label="Treść napisu"
                  onChange={(e) => handleUpdateLayer(layer.id, { text: e.target.value })}
                  className="w-full bg-[#0B0C0E] border border-white/[0.1] rounded-md px-2 py-1.5 text-xs text-white focus:border-[#00C2CB] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={layer.style}
                    onChange={(e) =>
                      handleUpdateLayer(layer.id, { style: e.target.value as SubtitleStyle })
                    }
                    aria-label="Styl tego napisu"
                    className="toolbar-select h-9 px-1.5 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  >
                    <option value="tiktok_bounce">TikTok Bounce</option>
                    <option value="reel_glow">Reels Glow</option>
                    <option value="youtube_block">Shorts Block</option>
                    <option value="karaoke">Karaoke</option>
                    <option value="cinematic">Kinowy</option>
                    <option value="standard">Klasyczny</option>
                    <option value="minimal">Minimalny</option>
                  </select>
                  <select
                    value={layer.animation || 'none'}
                    onChange={(e) =>
                      handleUpdateLayer(layer.id, {
                        animation: e.target.value as TitleEntranceStyle
                      })
                    }
                    aria-label="Animacja tego napisu"
                    className="toolbar-select h-9 px-1.5 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  >
                    <option value="none">Bez animacji</option>
                    <option value="pop_scale">Pop (skala)</option>
                    <option value="slide_up">Wysunięcie</option>
                    <option value="fade_in">Płynne wejście</option>
                    <option value="zoom_fade">Najazd Zoom</option>
                    <option value="typewriter">Maszynopis</option>
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    min="0.4"
                    max="3600"
                    value={layer.duration}
                    aria-label="Czas trwania napisu w sekundach"
                    onChange={(e) => {
                      const next = parseFloat(e.target.value);
                      if (Number.isFinite(next) && next >= 0.4) {
                        handleUpdateLayer(layer.id, {
                          duration: Math.min(3600, Math.round(next * 10) / 10)
                        });
                      }
                    }}
                    className="h-9 px-2 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] font-mono tabular-nums text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <input
                    type="number"
                    min={12}
                    max={72}
                    value={layer.fontSize}
                    aria-label="Rozmiar czcionki napisu"
                    onChange={(e) => {
                      const next = parseInt(e.target.value, 10);
                      if (Number.isFinite(next) && next >= 12) {
                        handleUpdateLayer(layer.id, {
                          fontSize: Math.min(72, Math.max(12, next))
                        });
                      }
                    }}
                    className="h-9 px-2 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] font-mono tabular-nums text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
