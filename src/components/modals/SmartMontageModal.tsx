import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wand2,
  X,
  Plus,
  Check,
  Loader2,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
  Film,
  Image as ImageIcon,
  SlidersHorizontal
} from 'lucide-react';
import type {
  AspectRatioMode,
  MediaClip,
  ProjectState,
  SubtitleStyle,
  TextLayer
} from '../../types/project';
import {
  applySmartMontagePlan,
  extractClipKeyframes,
  getSmartMontagePlannedDuration,
  sanitizeSmartMontagePlan,
  type SmartMontageApplyToggles,
  type SmartMontagePacing,
  type SmartMontagePlan
} from '../../core/smartMontage';
import { COLOR_GRADE_PRESETS, formatTimeSimple } from '../../core/timelineEngine';
import {
  buildSubtitleLayersFromTranscription,
  extractTimelineSpeechAudio
} from '../../core/audioExtractor';

interface SmartMontageModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onApplyPlanProject: (nextProject: ProjectState, generatedSubtitles?: TextLayer[]) => void;
}

const PACING_OPTIONS: Array<{ id: SmartMontagePacing; label: string }> = [
  { id: 'dynamic', label: 'Dynamiczny' },
  { id: 'balanced', label: 'Zrównoważony' },
  { id: 'calm', label: 'Spokojny' },
  { id: 'vlog', label: 'Vlog' }
];

const SUBTITLE_STYLE_OPTIONS: Array<{ id: SubtitleStyle; label: string }> = [
  { id: 'cinematic', label: 'Kinowy' },
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'standard', label: 'Klasyczny' },
  { id: 'minimal', label: 'Minimalny' }
];

const TRANSITION_LABELS: Record<string, string> = {
  cut: 'Cięcie',
  fade: 'Przenikanie',
  dissolve: 'Rozpuszczenie',
  dip_black: 'Czerń',
  dip_white: 'Biel',
  light_leak: 'Błysk światła'
};

const KEN_BURNS_LABELS: Record<string, string> = {
  none: '',
  zoom_in: 'Przybliżenie',
  zoom_out: 'Oddalenie',
  pan_left: 'Ruch w lewo',
  pan_right: 'Ruch w prawo'
};

export function SmartMontageModal({
  isOpen,
  onClose,
  project,
  onImportFiles,
  onApplyPlanProject
}: SmartMontageModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const visualClips = useMemo(
    () => project.mediaLibrary.filter((c) => c.type === 'video' || c.type === 'image'),
    [project.mediaLibrary]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('');
  const [pacing, setPacing] = useState<SmartMontagePacing>('balanced');
  const [targetAspect, setTargetAspect] = useState<AspectRatioMode>(project.settings.aspectRatio);
  const [targetDuration, setTargetDuration] = useState<number>(0); // 0 = auto
  const [introText, setIntroText] = useState('');
  const [outroText, setOutroText] = useState('');
  const [includeTransitions, setIncludeTransitions] = useState(true);
  const [includeCards, setIncludeCards] = useState(true);
  const [includeColor, setIncludeColor] = useState(true);
  const [generateSubtitles, setGenerateSubtitles] = useState(true);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>('cinematic');

  const [step, setStep] = useState<'setup' | 'preview'>('setup');
  const [plan, setPlan] = useState<SmartMontagePlan | null>(null);
  const [feedback, setFeedback] = useState('');
  const [applyToggles, setApplyToggles] = useState<SmartMontageApplyToggles>({
    applyOrderAndCuts: true,
    applyTransitions: true,
    applyCards: true,
    applyColorAndFormat: true
  });

  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTargetAspect(project.settings.aspectRatio);
    setSelectedIds((prev) => {
      const stillValid = prev.filter((id) => visualClips.some((c) => c.id === id));
      return stillValid.length > 0 ? stillValid : visualClips.map((c) => c.id);
    });
    setErrorMsg('');

    let active = true;
    fetch('/api/capabilities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setAiReady(Boolean(data.smartMontage ?? data.aiSubtitles));
      })
      .catch(() => {
        if (active) setAiReady(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, project.settings.aspectRatio, visualClips]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const clipMap = new Map<string, MediaClip>(visualClips.map((c) => [c.id, c]));
  const chosenClips = selectedIds
    .map((id) => clipMap.get(id))
    .filter((c): c is MediaClip => Boolean(c));

  const toggleClip = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleGenerate = async (withFeedback = false) => {
    if (chosenClips.length === 0) {
      setErrorMsg('Wybierz lub dodaj co najmniej jedno wideo albo zdjęcie.');
      return;
    }

    setErrorMsg('');
    setIsBusy(true);
    try {
      const limitedClips = chosenClips.slice(0, 16);
      const payloadClips = [];
      for (let i = 0; i < limitedClips.length; i++) {
        const clip = limitedClips[i];
        setBusyLabel(`Analiza klatek (${i + 1}/${limitedClips.length}): ${clip.name}`);
        const frames = await extractClipKeyframes(clip, 384);
        payloadClips.push({
          id: clip.id,
          name: clip.name,
          type: clip.type === 'image' ? 'image' : 'video',
          duration: clip.duration,
          width: clip.width,
          height: clip.height,
          orientation: clip.orientation,
          hasAudio: clip.hasAudio,
          frames
        });
      }

      setBusyLabel('AI układa kolejność, cięcia, przejścia i kolory…');
      const res = await fetch('/api/smart-montage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: payloadClips,
          prompt,
          pacing,
          targetAspectRatio: targetAspect,
          targetDurationSec: targetDuration > 0 ? targetDuration : undefined,
          introText,
          outroText,
          includeCards,
          includeTransitions,
          includeColor,
          subtitleStyle,
          hasMusicTrack: project.audioTracks.some((t) => t.trackType === 'music'),
          feedback: withFeedback ? feedback : undefined
        })
      });

      const data = (await res.json().catch(() => ({}))) as { plan?: unknown; error?: string };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Nie udało się wygenerować planu montażu.');
      }

      const validated = sanitizeSmartMontagePlan(data.plan, limitedClips, targetAspect);
      setPlan(validated);
      setApplyToggles({
        applyOrderAndCuts: true,
        applyTransitions: includeTransitions,
        applyCards: includeCards,
        applyColorAndFormat: includeColor
      });
      setStep('preview');
      if (withFeedback) setFeedback('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Wystąpił błąd podczas generowania montażu AI.');
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    setErrorMsg('');
    const nextProject = applySmartMontagePlan(project, plan, applyToggles);
    const hasSpeechClips = nextProject.timelineItems.some((item) => {
      const clip = clipMap.get(item.clipId);
      return clip?.type === 'video' && clip.hasAudio && !item.muted;
    });

    if (!generateSubtitles || !hasSpeechClips || aiReady === false) {
      onApplyPlanProject(nextProject);
      onClose();
      return;
    }

    setIsBusy(true);
    try {
      setBusyLabel('Przygotowanie dźwięku do napisów AI…');
      const extracted = await extractTimelineSpeechAudio(nextProject, setBusyLabel);
      setBusyLabel('Generowanie polskich napisów AI…');
      const res = await fetch('/api/transcribe-subtitles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: extracted.audioBase64,
          mimeType: extracted.mimeType,
          totalDurationSec: extracted.durationSec
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        segments?: Array<{ startSec: number; endSec: number; text: string }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Nie udało się wygenerować napisów AI.');
      }
      const subs = buildSubtitleLayersFromTranscription(
        data.segments || [],
        extracted.durationSec,
        plan.subtitleStyle || subtitleStyle
      );
      onApplyPlanProject(nextProject, subs);
      onClose();
    } catch (err) {
      // Apply the montage structure even if speech transcription hit a limit, and surface the subtitle note
      onApplyPlanProject(nextProject);
      setErrorMsg(
        err instanceof Error
          ? `Zastosowano montaż, ale napisy AI nie zostały dodane: ${err.message}`
          : 'Zastosowano montaż bez napisów AI.'
      );
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inteligentny Montażysta AI"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-[#14161A] border border-white/[0.1] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void onImportFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Mobile drag handle */}
        <div className="sm:hidden pt-2.5 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-[#00C2CB] shrink-0" />
              <span>{step === 'setup' ? 'Inteligentny Montażysta AI' : 'Podgląd propozycji montażu'}</span>
            </h2>
            <p className="text-xs text-[#A9B3C1] mt-0.5">
              {step === 'setup'
                ? 'Wybierz klipy i opisz efekt — AI ułoży kolejność, cięcia, przejścia, karty, kolory i napisy.'
                : 'Sprawdź ułożenie ujęć i wybierz, które zmiany nałożyć na oś czasu (możesz cofnąć Ctrl+Z).'}
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Zamknij"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-5 text-xs">
          {aiReady === false && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex items-start gap-2.5 text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Klucz AI nie jest jeszcze skonfigurowany na serwerze. Uzupełnij GEMINI_API_KEY w Settings &gt; Secrets, aby uruchomić automatyczny montaż.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {step === 'setup' ? (
            <>
              {/* Clip Selection */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">
                    Materiały ({chosenClips.length}/{visualClips.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#2DD4DF] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj pliki</span>
                  </button>
                </div>

                {visualClips.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-7 px-4 rounded-xl border border-dashed border-white/[0.16] hover:border-[#00C2CB]/70 bg-[#0B0C0E] flex flex-col items-center gap-2 text-center cursor-pointer transition-colors"
                  >
                    <Film className="w-6 h-6 text-[#00C2CB]" />
                    <span className="text-sm font-semibold text-white">Dodaj filmy lub zdjęcia</span>
                    <span className="text-[11px] text-[#7B8696]">
                      Możesz zaznaczyć kilka plików naraz z galerii lub dysku
                    </span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto custom-scrollbar pr-0.5">
                    {visualClips.map((clip) => {
                      const active = selectedIds.includes(clip.id);
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => toggleClip(clip.id)}
                          className={`relative h-20 rounded-xl overflow-hidden text-left border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#00C2CB] ring-1 ring-[#00C2CB]/50'
                              : 'border-white/[0.08] opacity-65 hover:opacity-100'
                          }`}
                        >
                          {clip.thumbnailUrl ? (
                            <img
                              src={clip.thumbnailUrl}
                              alt={clip.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#1D2026] flex items-center justify-center">
                              {clip.type === 'image' ? (
                                <ImageIcon className="w-5 h-5 text-[#7B8696]" />
                              ) : (
                                <Film className="w-5 h-5 text-[#7B8696]" />
                              )}
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                          <div
                            className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center ${
                              active ? 'bg-[#00C2CB] text-[#071618]' : 'bg-black/60 text-transparent border border-white/25'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                          <div className="absolute inset-x-1.5 bottom-1">
                            <p className="text-[10px] font-medium text-white truncate">{clip.name}</p>
                            <p className="text-[10px] font-mono tabular-nums text-[#2DD4DF]">
                              {formatTimeSimple(clip.duration)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Creative Prompt */}
              <div className="space-y-1.5">
                <label htmlFor="sm-prompt" className="font-semibold text-white block">
                  Jaki film chcesz uzyskać? (opcjonalnie)
                </label>
                <textarea
                  id="sm-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="np. Dynamiczny montaż ok. 30 s, żywe kolory, płynne przejścia, na końcu krótkie podsumowanie"
                  className="w-full rounded-xl bg-[#0B0C0E] border border-white/[0.12] px-3 py-2.5 text-xs text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none resize-none"
                />
              </div>

              {/* Pacing & Format */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="font-semibold text-white block">Tempo montażu</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PACING_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPacing(opt.id)}
                        className={`h-9 rounded-lg font-medium transition-colors cursor-pointer ${
                          pacing === opt.id
                            ? 'bg-[#00C2CB] text-[#071618] font-bold'
                            : 'bg-[#0B0C0E] text-[#A9B3C1] hover:text-white border border-white/[0.08]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="sm-aspect" className="text-[#A9B3C1] font-medium block">
                        Format
                      </label>
                      <select
                        id="sm-aspect"
                        value={targetAspect}
                        onChange={(e) => setTargetAspect(e.target.value as AspectRatioMode)}
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
                      >
                        <option value="16:9">16:9 Poziomo</option>
                        <option value="9:16">9:16 Pionowo</option>
                        <option value="1:1">1:1 Kwadrat</option>
                        <option value="4:3">4:3 Klasyczny</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="sm-dur" className="text-[#A9B3C1] font-medium block">
                        Długość
                      </label>
                      <select
                        id="sm-dur"
                        value={targetDuration}
                        onChange={(e) => setTargetDuration(Number(e.target.value))}
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
                      >
                        <option value={0}>Automatyczna</option>
                        <option value={15}>Ok. 15 s</option>
                        <option value={30}>Ok. 30 s</option>
                        <option value={60}>Ok. 60 s</option>
                        <option value={90}>Ok. 90 s</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Optional Title/Outro Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="sm-intro" className="text-[#A9B3C1] font-medium block">
                    Karta na początek (opcjonalnie)
                  </label>
                  <input
                    id="sm-intro"
                    type="text"
                    value={introText}
                    onChange={(e) => setIntroText(e.target.value)}
                    placeholder="np. Podsumowanie roku"
                    className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="sm-outro" className="text-[#A9B3C1] font-medium block">
                    Karta na koniec (opcjonalnie)
                  </label>
                  <input
                    id="sm-outro"
                    type="text"
                    value={outroText}
                    onChange={(e) => setOutroText(e.target.value)}
                    placeholder="np. Dziękujemy za oglądanie"
                    className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                </div>
              </div>

              {/* Feature Toggles */}
              <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[#A9B3C1] font-medium">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#00C2CB]" />
                  <span>Co ma przygotować AI</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { checked: includeTransitions, set: setIncludeTransitions, label: 'Dobierz przejścia' },
                    { checked: includeCards, set: setIncludeCards, label: 'Karty tekstowe (intro / outro)' },
                    { checked: includeColor, set: setIncludeColor, label: 'Kolory i kadrowanie' },
                    { checked: generateSubtitles, set: setGenerateSubtitles, label: 'Napisy AI z mowy (PL)' }
                  ].map((opt) => (
                    <label
                      key={opt.label}
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={opt.checked}
                        onChange={(e) => opt.set(e.target.checked)}
                        className="accent-[#00C2CB] w-4 h-4 rounded"
                      />
                      <span className="text-[#F5F7FA]">{opt.label}</span>
                    </label>
                  ))}
                </div>

                {generateSubtitles && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[#A9B3C1] mr-1">Styl napisów:</span>
                    {SUBTITLE_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSubtitleStyle(opt.id)}
                        className={`h-8 px-3 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          subtitleStyle === opt.id
                            ? 'bg-[#00C2CB]/18 text-[#2DD4DF] border border-[#00C2CB]/45'
                            : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            plan && (
              <div className="space-y-4">
                {/* Summary */}
                <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3.5 space-y-2">
                  <p className="text-sm font-medium text-white leading-relaxed">{plan.summary}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-[#A9B3C1]">
                    <span>{plan.aspectRatio}</span>
                    <span aria-hidden="true">·</span>
                    <span>{plan.clips.length} ujęć</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#2DD4DF]">{formatTimeSimple(getSmartMontagePlannedDuration(plan))}</span>
                    <span aria-hidden="true">·</span>
                    <span>{COLOR_GRADE_PRESETS[plan.colorPreset]?.name || 'Naturalny'}</span>
                    {plan.letterbox !== 'none' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Pasy {plan.letterbox}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Apply toggles */}
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'applyOrderAndCuts' as const, label: 'Kolejność i cięcia' },
                    { key: 'applyTransitions' as const, label: 'Przejścia' },
                    { key: 'applyCards' as const, label: 'Karty tekstowe' },
                    { key: 'applyColorAndFormat' as const, label: 'Kolor i format' }
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2 px-3 h-9 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={applyToggles[item.key]}
                        onChange={(e) =>
                          setApplyToggles((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="accent-[#00C2CB] w-3.5 h-3.5"
                      />
                      <span className="text-[#F5F7FA]">{item.label}</span>
                    </label>
                  ))}
                </div>

                {/* Planned cards */}
                {(plan.introCard.enabled || plan.outroCard.enabled) && applyToggles.applyCards && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {plan.introCard.enabled && (
                      <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.08] px-3 py-2">
                        <p className="text-[11px] text-[#7B8696]">Karta startowa · {plan.introCard.duration.toFixed(1)} s</p>
                        <p className="font-semibold text-white mt-0.5">{plan.introCard.text}</p>
                        {plan.introCard.subtitle && (
                          <p className="text-[11px] text-[#2DD4DF]">{plan.introCard.subtitle}</p>
                        )}
                      </div>
                    )}
                    {plan.outroCard.enabled && (
                      <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.08] px-3 py-2">
                        <p className="text-[11px] text-[#7B8696]">Karta końcowa · {plan.outroCard.duration.toFixed(1)} s</p>
                        <p className="font-semibold text-white mt-0.5">{plan.outroCard.text}</p>
                        {plan.outroCard.subtitle && (
                          <p className="text-[11px] text-[#2DD4DF]">{plan.outroCard.subtitle}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Planned clip sequence */}
                <div className="divide-y divide-white/[0.06] border-t border-b border-white/[0.06]">
                  {plan.clips.map((item, idx) => {
                    const clip = clipMap.get(item.clipId);
                    const dur = (item.sourceEnd - item.sourceStart) / Math.max(0.25, item.speed || 1);
                    return (
                      <div key={`${item.clipId}_${idx}`} className="py-2.5 flex items-center gap-3">
                        <span className="w-6 text-center font-mono tabular-nums text-[#7B8696] shrink-0">
                          {idx + 1}
                        </span>
                        <div className="w-12 h-8 rounded-md bg-[#1D2026] overflow-hidden shrink-0">
                          {clip?.thumbnailUrl ? (
                            <img
                              src={clip.thumbnailUrl}
                              alt={clip.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-white truncate">{clip?.name || item.clipId}</p>
                          <p className="text-[11px] font-mono tabular-nums text-[#A9B3C1] truncate">
                            {formatTimeSimple(item.sourceStart)}–{formatTimeSimple(item.sourceEnd)} ({dur.toFixed(1)} s)
                            {item.speed !== 1 ? ` · ${item.speed}x` : ''}
                            {idx > 0 ? ` · ${TRANSITION_LABELS[item.transitionIn] || item.transitionIn}` : ''}
                            {KEN_BURNS_LABELS[item.kenBurns] ? ` · ${KEN_BURNS_LABELS[item.kenBurns]}` : ''}
                          </p>
                          {item.reason && (
                            <p className="text-[11px] text-[#7B8696] truncate mt-0.5">{item.reason}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Regenerate with feedback */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Np. zrób krótsze ujęcia, zmień kolor na chłodniejszy…"
                    className="flex-1 h-10 px-3 rounded-xl bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleGenerate(true)}
                    className="h-10 px-3.5 rounded-xl bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Popraw</span>
                  </button>
                </div>
              </div>
            )
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#14161A] flex items-center justify-between gap-3 pb-safe shrink-0">
          {isBusy ? (
            <div className="flex items-center gap-2.5 text-xs text-[#2DD4DF] min-w-0">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span className="truncate">{busyLabel || 'Przetwarzanie…'}</span>
            </div>
          ) : step === 'preview' ? (
            <>
              <button
                type="button"
                onClick={() => setStep('setup')}
                className="h-10 px-3.5 rounded-xl bg-[#1D2026] hover:bg-[#262A32] text-xs font-medium text-[#F5F7FA] flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Ustawienia</span>
              </button>
              <button
                type="button"
                onClick={() => void handleApply()}
                className="h-10 px-5 rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Zastosuj na osi</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl bg-[#1D2026] hover:bg-[#262A32] text-xs font-medium text-[#F5F7FA] cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={chosenClips.length === 0}
                onClick={() => void handleGenerate(false)}
                className="h-10 px-5 rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] disabled:opacity-40 text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Wand2 className="w-4 h-4" />
                <span>Ułóż montaż AI</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
