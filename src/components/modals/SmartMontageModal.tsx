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
  ArrowUp,
  ArrowDown,
  Trash2,
  Star,
  Music,
  Film,
  Image as ImageIcon,
  SlidersHorizontal
} from 'lucide-react';
import type {
  AspectRatioMode,
  MediaClip,
  ProjectState,
  SubtitleStyle,
  TextLayer,
  TransitionType
} from '../../types/project';
import {
  applySmartMontagePlan,
  analyzeSmartMontageFrames,
  extractClipKeyframes,
  generateLocalSmartMontagePlan,
  getSmartMontagePlannedDuration,
  sanitizeSmartMontagePlan,
  type SmartMontageApplyToggles,
  type SmartMontageClipVisualInsight,
  type SmartMontagePacing,
  type SmartMontagePlan
} from '../../core/smartMontage';
import { COLOR_GRADE_PRESETS, formatTimeSimple, getTotalTimelineDuration } from '../../core/timelineEngine';
import {
  buildSubtitleLayersFromTranscription,
  extractTimelineSpeechPcmWindows,
  transcribeProjectSubtitles
} from '../../core/audioExtractor';
import { mapWhisperWordsToTextLayers, mergeGeneratedSubtitleLayers } from '../../core/localWhisper';
import { runLocalWhisperInWorker } from '../../core/whisperClient';

interface SmartMontageModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectState;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onApplyPlanProject: (nextProject: ProjectState, generatedSubtitles?: TextLayer[]) => void;
}

const PACING_OPTIONS: Array<{ id: SmartMontagePacing; label: string }> = [
  { id: 'dynamic', label: 'Dynamiczny (TikTok / Reels)' },
  { id: 'balanced', label: 'Zrównoważony' },
  { id: 'vlog', label: 'Kinowy Vlog' },
  { id: 'calm', label: 'Spokojny' }
];

const SUBTITLE_STYLE_OPTIONS: Array<{ id: SubtitleStyle; label: string; badge?: string }> = [
  { id: 'tiktok_bounce', label: 'TikTok Bounce', badge: '⚡' },
  { id: 'reel_glow', label: 'Reels Glow', badge: '✨' },
  { id: 'youtube_block', label: 'Shorts Block', badge: '🟨' },
  { id: 'karaoke', label: 'Karaoke', badge: '🎤' },
  { id: 'cinematic', label: 'Kinowy', badge: '🎬' },
  { id: 'minimal', label: 'Minimalny' }
];

const QUICK_PROMPT_CHIPS = [
  'Rolka 9:16 — szybkie cięcia i mocny start',
  'Vlog / Podróż — naturalne kolory, płynne przejścia',
  'Dynamiczny skrót — najlepsze momenty pod muzykę',
  'Prezentacja — wyraźne karty rozdziałów i spokojne tempo'
];

const TRANSITION_CYCLE: TransitionType[] = [
  'cut',
  'dissolve',
  'fade',
  'light_leak',
  'dip_black',
  'dip_white'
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
  const wasOpenRef = useRef(false);
  const prevClipIdsRef = useRef<Set<string>>(new Set());
  const appliedPlanRef = useRef(false);
  const appliedProjectRef = useRef<ProjectState | null>(null);
  const busyAbortRef = useRef<AbortController | null>(null);

  const visualClips = useMemo(
    () => project.mediaLibrary.filter((c) => c.type === 'video' || c.type === 'image'),
    [project.mediaLibrary]
  );

  const musicTrack = useMemo(
    () => project.audioTracks.find((t) => t.trackType === 'music' && !t.muted) || null,
    [project.audioTracks]
  );
  const hasVoiceover = useMemo(
    () => project.audioTracks.some((t) => t.trackType === 'voiceover' && !t.muted),
    [project.audioTracks]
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
  const [muteOriginalAudio, setMuteOriginalAudio] = useState(false);
  const [generateSubtitles, setGenerateSubtitles] = useState(true);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>('cinematic');

  // Rich AI Montage configuration options
  const [engineMode, setEngineMode] = useState<'local_ai' | 'gemini_cloud'>('local_ai');
  const [beatSync, setBeatSync] = useState(Boolean(musicTrack));
  const [customBpm, setCustomBpm] = useState<number>(musicTrack?.bpm || 120);
  const [boostFavorites, setBoostFavorites] = useState(true);
  const [trimSilence, setTrimSilence] = useState(true);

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
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);

  // Initialize once per modal open (never reset user choices when importing clips inside modal)
  useEffect(() => {
    if (!isOpen) {
      busyAbortRef.current?.abort();
      busyAbortRef.current = null;
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    appliedPlanRef.current = false;
    appliedProjectRef.current = null;
    setFallbackNotice('');

    setTargetAspect(project.settings.aspectRatio);
    if (project.settings.aspectRatio === '9:16') {
      setSubtitleStyle('tiktok_bounce');
    }
    if (musicTrack?.bpm) {
      setCustomBpm(musicTrack.bpm);
      setBeatSync(true);
    }
    setSelectedIds(visualClips.map((c) => c.id));
    prevClipIdsRef.current = new Set(visualClips.map((c) => c.id));
    setErrorMsg('');

    let active = true;
    fetch('/api/capabilities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active) setAiReady(Boolean(data?.smartMontage ?? data?.aiSubtitles));
      })
      .catch(() => {
        if (active) setAiReady(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, project.settings.aspectRatio, visualClips, musicTrack]);

  // Keep selectedIds synchronized when user imports new files while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const currentSet = new Set(visualClips.map((c) => c.id));
    const newlyAdded = visualClips
      .filter((c) => !prevClipIdsRef.current.has(c.id))
      .map((c) => c.id);
    prevClipIdsRef.current = currentSet;

    setSelectedIds((prev) => {
      const kept = prev.filter((id) => currentSet.has(id));
      const merged = Array.from(new Set([...kept, ...newlyAdded]));
      return merged.length > 0 ? merged : visualClips.map((c) => c.id);
    });
  }, [isOpen, visualClips]);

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

  const movePlannedClip = (index: number, delta: -1 | 1) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const target = index + delta;
      if (target < 0 || target >= prev.clips.length) return prev;
      const next = [...prev.clips];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return {
        ...prev,
        clips: next.map((c, idx) => ({
          ...c,
          transitionIn: idx === 0 ? 'cut' : c.transitionIn
        }))
      };
    });
  };

  const removePlannedClip = (index: number) => {
    setPlan((prev) => {
      if (!prev || prev.clips.length <= 1) return prev;
      const next = prev.clips.filter((_, idx) => idx !== index);
      return {
        ...prev,
        clips: next.map((c, idx) => ({
          ...c,
          transitionIn: idx === 0 ? 'cut' : c.transitionIn
        }))
      };
    });
  };

  const cyclePlannedTransition = (index: number) => {
    if (index === 0) return;
    setPlan((prev) => {
      if (!prev) return prev;
      const item = prev.clips[index];
      if (!item) return prev;
      const curIdx = TRANSITION_CYCLE.indexOf(item.transitionIn);
      const nextTrans = TRANSITION_CYCLE[(curIdx + 1) % TRANSITION_CYCLE.length];
      return {
        ...prev,
        clips: prev.clips.map((c, idx) =>
          idx === index ? { ...c, transitionIn: nextTrans } : c
        )
      };
    });
  };

  const collectLocalVisualAnalysis = async (): Promise<Record<string, SmartMontageClipVisualInsight>> => {
    const analysis: Record<string, SmartMontageClipVisualInsight> = {};
    const clipsToInspect = chosenClips.slice(0, 12);
    let cursor = 0;
    let completed = 0;
    const workerCount = Math.min(3, clipsToInspect.length);

    const worker = async () => {
      while (cursor < clipsToInspect.length) {
        const index = cursor++;
        const clip = clipsToInspect[index];
        setBusyLabel(`Lokalna analiza klatek (${index + 1}/${clipsToInspect.length}): ${clip.name}`);
        try {
          const frames = await extractClipKeyframes(clip, 240);
          const insight = await analyzeSmartMontageFrames(frames);
          if (insight) analysis[clip.id] = insight;
        } catch {
          // A media decoding issue only skips visual scoring for this clip.
        }
        completed++;
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return analysis;
  };

  const handleCancelBusy = () => {
    busyAbortRef.current?.abort();
  };

  const handleGenerate = async (withFeedback = false) => {
    if (chosenClips.length === 0) {
      setErrorMsg('Wybierz lub dodaj co najmniej jedno wideo albo zdjęcie.');
      return;
    }

    const controller = new AbortController();
    busyAbortRef.current = controller;
    setErrorMsg('');
    setFallbackNotice('');
    setIsBusy(true);
    appliedPlanRef.current = false;
    appliedProjectRef.current = null;
    try {
      const currentTimeline =
        project.timelineItems.length > 0
          ? {
              items: project.timelineItems.map((it) => ({
                id: it.id,
                clipId: it.clipId,
                name: clipMap.get(it.clipId)?.name || it.clipId,
                timelineStart: it.timelineStart,
                duration: it.duration,
                sourceStart: it.sourceStart,
                sourceEnd: it.sourceEnd,
                speed: it.speed,
                volume: it.volume,
                muted: it.muted,
                scale: it.scale,
                rotation: it.rotation,
                fitMode: it.fitMode,
                transitionIn: it.transitionIn,
                transitionOut: it.transitionOut
              })),
              colorPreset: project.settings.colorPreset,
              letterbox: project.settings.letterbox,
              targetFps: project.settings.targetFps,
              watermarkText: project.settings.watermarkText,
              subtitleCount: project.textLayers.length
            }
          : undefined;

      if (engineMode === 'local_ai') {
        setBusyLabel('Lokalny reżyser przygotowuje analizę kadrów...');
        const visualAnalysis = await collectLocalVisualAnalysis();
        if (controller.signal.aborted) return;
        setBusyLabel('Układam narrację, tempo i cięcia...');
        const directorPrompt = [prompt.trim(), withFeedback ? feedback.trim() : '']
          .filter(Boolean)
          .join('. ');
        const localPlan = generateLocalSmartMontagePlan(chosenClips, currentTimeline?.items, {
          visualAnalysis,
          prompt: directorPrompt,
          pacing,
          targetAspectRatio: targetAspect,
          targetDurationSec: targetDuration > 0 ? targetDuration : undefined,
          introText,
          outroText,
          includeCards,
          includeTransitions,
          includeColor,
          muteOriginalAudio,
          subtitleStyle,
          hasMusicTrack: Boolean(musicTrack),
          musicBpm: beatSync ? customBpm : undefined,
          musicDurationSec: musicTrack?.duration,
          beatSync,
          boostFavorites,
          trimSilence
        });

        if (muteOriginalAudio) {
          localPlan.muteOriginalAudio = true;
          localPlan.clips = localPlan.clips.map((c) => ({ ...c, muted: true }));
        }

        setPlan(localPlan);
        setApplyToggles({
          applyOrderAndCuts: true,
          applyTransitions: includeTransitions,
          applyCards: includeCards,
          applyColorAndFormat: includeColor
        });
        setStep('preview');
        if (withFeedback) setFeedback('');
        return;
      }

      // Gemini Cloud engine mode
      const results = new Array(chosenClips.length);
      let cursor = 0;
      let doneCount = 0;
      const workerCount = Math.min(3, chosenClips.length);

      const extractWorker = async () => {
        while (cursor < chosenClips.length) {
          if (controller.signal.aborted) return;
          const idx = cursor++;
          const clip = chosenClips[idx];
          setBusyLabel(`Analiza klatek (${doneCount + 1}/${chosenClips.length}): ${clip.name}`);
          const frames = await extractClipKeyframes(clip, 360);
          results[idx] = {
            id: clip.id,
            name: clip.name,
            type: clip.type === 'image' ? 'image' : 'video',
            duration: clip.duration,
            width: clip.width,
            height: clip.height,
            orientation: clip.orientation,
            aspectRatio: clip.aspectRatio,
            hasAudio: clip.hasAudio,
            isFavorite: clip.isFavorite,
            frames
          };
          doneCount++;
          setBusyLabel(`Przeanalizowano ${doneCount}/${chosenClips.length} materiałów…`);
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => extractWorker()));
      if (controller.signal.aborted) return;

      setBusyLabel('Chmura Gemini analizuje kompozycję i plan montażu…');
      const res = await fetch('/api/smart-montage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          clips: results,
          currentTimeline,
          prompt,
          pacing,
          targetAspectRatio: targetAspect,
          targetDurationSec: targetDuration > 0 ? targetDuration : undefined,
          introText,
          outroText,
          includeCards,
          includeTransitions,
          includeColor,
          muteOriginalAudio,
          subtitleStyle,
          hasMusicTrack: Boolean(musicTrack),
          musicTrackName: musicTrack?.name,
          musicBpm: beatSync ? customBpm : musicTrack?.bpm,
          musicDurationSec: musicTrack?.duration,
          hasVoiceover,
          feedback: withFeedback ? feedback : undefined
        })
      });

      const data = (await res.json().catch(() => ({}))) as { plan?: unknown; error?: string };
      if (!res.ok || !data.plan) {
        // Graceful fallback to local smart montage if Gemini API key is missing or errored
        const localVisualAnalysis = await collectLocalVisualAnalysis();
        if (controller.signal.aborted) return;
        const localFallback = generateLocalSmartMontagePlan(chosenClips, currentTimeline?.items, {
          visualAnalysis: localVisualAnalysis,
          prompt,
          pacing,
          targetAspectRatio: targetAspect,
          targetDurationSec: targetDuration > 0 ? targetDuration : undefined,
          introText,
          outroText,
          includeCards,
          includeTransitions,
          includeColor,
          muteOriginalAudio,
          subtitleStyle,
          hasMusicTrack: Boolean(musicTrack),
          musicBpm: beatSync ? customBpm : undefined,
          musicDurationSec: musicTrack?.duration,
          beatSync,
          boostFavorites,
          trimSilence
        });
        if (muteOriginalAudio) {
          localFallback.muteOriginalAudio = true;
          localFallback.clips = localFallback.clips.map((c) => ({ ...c, muted: true }));
        }
        setFallbackNotice(
          data.error
            ? `Chmura Gemini nie odpowiedziała (${data.error.slice(0, 70)}) — ułożono plan lokalnym reżyserem AI.`
            : 'Chmura Gemini nie jest dostępna — ułożono plan lokalnym reżyserem AI.'
        );
        setPlan(localFallback);
        setApplyToggles({
          applyOrderAndCuts: true,
          applyTransitions: includeTransitions,
          applyCards: includeCards,
          applyColorAndFormat: includeColor
        });
        setStep('preview');
        if (withFeedback) setFeedback('');
        return;
      }

      const validated = sanitizeSmartMontagePlan(data.plan, chosenClips, targetAspect, {
        targetDurationSec: targetDuration > 0 ? targetDuration : undefined,
        forcedIntroText: introText,
        forcedOutroText: outroText,
        includeCards,
        includeTransitions,
        includeColor,
        musicBpm: beatSync ? customBpm : musicTrack?.bpm
      });
      if (muteOriginalAudio) {
        validated.muteOriginalAudio = true;
        validated.clips = validated.clips.map((c) => ({ ...c, muted: true }));
      }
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
      if (controller.signal.aborted) {
        setBusyLabel('');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Wystąpił błąd podczas generowania montażu AI.');
      }
    } finally {
      busyAbortRef.current = null;
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    setErrorMsg('');
    const baseApplied =
      appliedPlanRef.current && appliedProjectRef.current
        ? appliedProjectRef.current
        : applySmartMontagePlan(project, plan, applyToggles);
    const nextProject = baseApplied;

    const hasSpeechSources =
      nextProject.timelineItems.some((item) => {
        const clip = clipMap.get(item.clipId);
        return clip?.type === 'video' && clip.hasAudio && !item.muted;
      }) ||
      (nextProject.overlayItems || []).some((ov) => {
        if ((ov.kind !== 'pip' && ov.kind !== 'broll') || ov.muted || !ov.clipId) return false;
        const clip = clipMap.get(ov.clipId);
        return clip?.type === 'video' && clip.hasAudio;
      }) ||
      nextProject.audioTracks.some(
        (track) => track.trackType === 'voiceover' && !track.muted && Boolean(track.objectUrl)
      );

    if (!generateSubtitles || !hasSpeechSources) {
      if (!appliedPlanRef.current) {
        onApplyPlanProject(nextProject);
        appliedPlanRef.current = true;
        appliedProjectRef.current = nextProject;
      }
      onClose();
      return;
    }

    const controller = new AbortController();
    busyAbortRef.current = controller;
    setIsBusy(true);
    try {
      let generated: TextLayer[] = [];
      const subtitleStyleToUse = plan.subtitleStyle || subtitleStyle;

      if (engineMode === 'gemini_cloud' && aiReady === true) {
        setBusyLabel('Gemini rozpoznaje polską mowę i synchronizuje napisy...');
        const { segments, totalDurationSec } = await transcribeProjectSubtitles(
          nextProject,
          setBusyLabel,
          controller.signal
        );
        if (controller.signal.aborted) return;
        generated = buildSubtitleLayersFromTranscription(
          segments,
          totalDurationSec,
          subtitleStyleToUse
        );
      } else {
        setBusyLabel('Przygotowuję dźwięk z gotowego montażu...');
        const { windows, totalDurationSec } = await extractTimelineSpeechPcmWindows(
          nextProject,
          setBusyLabel,
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (windows.length > 0) {
          setBusyLabel('Whisper Large v3 Turbo rozpoznaje polską mowę...');
          const result = await runLocalWhisperInWorker('local_webgpu', windows, {
            signal: controller.signal,
            onStatus: setBusyLabel,
            onFallbackNotice: (notice) => setFallbackNotice(notice),
            onDownloadProgress: (progress) => {
              const file = progress.activeFile ? ` · ${progress.activeFile}` : '';
              setBusyLabel(`Pobieranie modelu Whisper: ${progress.percent}%${file}`);
            },
            onTranscribeProgress: (progress) => {
              setBusyLabel(
                `Transkrypcja polskiej mowy: ${progress.percent}% (${progress.completedWindows}/${progress.totalWindows} fragmentów)`
              );
            }
          });
          generated = mapWhisperWordsToTextLayers(
            result.words,
            Math.max(totalDurationSec, getTotalTimelineDuration(nextProject.timelineItems)),
            subtitleStyleToUse
          );
        }
      }

      const mergedSubtitles = mergeGeneratedSubtitleLayers(nextProject.textLayers, generated);
      const updatedProject = { ...nextProject, textLayers: mergedSubtitles };
      appliedProjectRef.current = updatedProject;
      appliedPlanRef.current = true;
      onApplyPlanProject(updatedProject);

      if (generated.length === 0) {
        setErrorMsg('Montaż zastosowano. Nie wykryto polskiej mowy do utworzenia napisów.');
        return;
      }
      onClose();
    } catch (err) {
      if (!appliedPlanRef.current) {
        onApplyPlanProject(nextProject);
        appliedPlanRef.current = true;
        appliedProjectRef.current = nextProject;
      }
      if (controller.signal.aborted) {
        setErrorMsg('Montaż zastosowano, ale generowanie napisów AI zostało anulowane. Możesz ponowić lub zamknąć okno.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? `Montaż zastosowano, ale generowanie napisów nie powiodło się: ${err.message}`
            : 'Montaż zastosowano, ale nie udało się wygenerować napisów.'
        );
      }
    } finally {
      busyAbortRef.current = null;
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inteligentny Montażysta AI"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="animate-sheet-up studio-card w-full sm:max-w-3xl xl:max-w-4xl max-h-[min(94dvh,920px)] rounded-t-3xl sm:rounded-2xl bg-[#14161A] border border-white/[0.1] flex flex-col overflow-hidden shadow-2xl"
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
        <div className="px-3 sm:px-5 py-3 sm:py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-[#00C2CB] shrink-0" />
              <span>{step === 'setup' ? 'Inteligentny Montażysta AI' : 'Podgląd propozycji montażu'}</span>
            </h2>
            <p className="text-xs text-[#A9B3C1] mt-0.5">
              {step === 'setup'
                ? 'Wybierz klipy i kierunek — AI wybierze najlepsze fragmenty, przejścia, karty, kolor i napisy.'
                : 'Sprawdź i dostosuj kolejność ujęć przed nałożeniem na oś czasu (możesz cofnąć Ctrl+Z).'}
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
        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll custom-scrollbar px-3 sm:px-5 py-3 sm:py-4 space-y-4 sm:space-y-5 text-xs">
          {/* Engine Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[#A9B3C1] font-semibold text-[11px]">
              <span>SILNIK MONTAŻYSTY AI</span>
              <span className="text-[#00C2CB]">
                {engineMode === 'local_ai' ? 'Lokalna analiza · bez wysyłania plików' : 'Gemini · wymaga serwera API'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0C0E] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setEngineMode('local_ai')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  engineMode === 'local_ai'
                    ? 'bg-[#00C2CB] text-[#071618] shadow-sm'
                    : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <span>⚡ Reżyser lokalny</span>
              </button>
              <button
                type="button"
                onClick={() => setEngineMode('gemini_cloud')}
                disabled={aiReady !== true || isBusy}
                title={aiReady === false ? 'Gemini wymaga osobnego serwera API; dostępny jest lokalny reżyser.' : 'Analiza klatek przez Gemini'}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  engineMode === 'gemini_cloud'
                    ? 'bg-[#00C2CB] text-[#071618] shadow-sm'
                    : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <span>☁️ Gemini — analiza AI</span>
              </button>
            </div>
          </div>

          {engineMode === 'gemini_cloud' && aiReady === false && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex items-start gap-2.5 text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Publiczna wersja na GitHub Pages jest statyczna i nie ma własnego endpointu Gemini. Lokalny reżyser działa bez serwera i nadal przygotuje montaż oraz polskie napisy.
              </span>
            </div>
          )}

          {engineMode === 'local_ai' && (
            <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] px-3 py-2.5 text-[11px] leading-relaxed text-[#A9B3C1]">
              Reżyser lokalny ocenia ekspozycję, kontrast i szczegóły kadrów, uwzględnia ulubione materiały,
              proporcje obrazu i rytm BPM. Analizuje maksymalnie 12 wybranych materiałów; pliki nie opuszczają urządzenia.
            </div>
          )}


          {fallbackNotice && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex items-start gap-2.5 text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{fallbackNotice}</span>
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
                  <div className="flex items-center gap-1.5">
                    {visualClips.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds(
                            chosenClips.length === visualClips.length
                              ? []
                              : visualClips.map((c) => c.id)
                          )
                        }
                        className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1D2026] border border-white/[0.08] text-[#A9B3C1] hover:text-white font-medium cursor-pointer"
                      >
                        {chosenClips.length === visualClips.length ? 'Odznacz' : 'Wszystkie'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 px-3 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#2DD4DF] font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Dodaj pliki</span>
                    </button>
                  </div>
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
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-[30dvh] sm:max-h-56 overflow-y-auto studio-scroll custom-scrollbar pr-0.5">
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
                          {clip.isFavorite && (
                            <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300 absolute top-1.5 left-1.5" />
                          )}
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

              {/* Music / Audio Context Notice */}
              {musicTrack && (
                <div className="rounded-xl bg-[#00C2CB]/10 border border-[#00C2CB]/25 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-[#2DD4DF]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Muzyka na osi: <strong className="text-white">{musicTrack.name}</strong>
                      {musicTrack.bpm ? ` (${musicTrack.bpm} BPM)` : ''}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#A9B3C1] shrink-0">AI zsynchronizuje cięcia</span>
                </div>
              )}

              {/* Creative Prompt + Quick Chips */}
              <div className="space-y-2">
                <label htmlFor="sm-prompt" className="font-semibold text-white block">
                  Jaki film chcesz uzyskać? (opcjonalnie)
                </label>
                <textarea
                  id="sm-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="np. Dynamiczny montaż ok. 30 s, żywe kolory, płynne przejścia i napisy"
                  className="w-full rounded-xl bg-[#0B0C0E] border border-white/[0.12] px-3 py-2 text-xs text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none resize-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPT_CHIPS.map((chipText) => (
                    <button
                      key={chipText}
                      type="button"
                      onClick={() =>
                        setPrompt((prev) =>
                          prev.trim() ? `${prev.trim()}. ${chipText}` : chipText
                        )
                      }
                      className="px-2.5 h-7 rounded-lg bg-[#0B0C0E] hover:bg-[#1D2026] border border-white/[0.08] text-[11px] text-[#A9B3C1] hover:text-white transition-colors cursor-pointer"
                    >
                      + {chipText.split(' — ')[0]}
                    </button>
                  ))}
                </div>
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
                        Długość (s, 0 = auto)
                      </label>
                      <input
                        id="sm-dur"
                        type="number"
                        min={0}
                        step={5}
                        inputMode="numeric"
                        value={targetDuration}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          setTargetDuration(Number.isFinite(v) && v >= 0 ? v : 0);
                        }}
                        placeholder="0 = auto"
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] font-mono tabular-nums text-white focus:border-[#00C2CB] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { val: 0, label: 'Auto' },
                      { val: 15, label: '15s' },
                      { val: 30, label: '30s' },
                      { val: 60, label: '60s' },
                      { val: 120, label: '2m' }
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setTargetDuration(preset.val)}
                        className={`px-2 h-6 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                          targetDuration === preset.val
                            ? 'bg-[#00C2CB]/20 text-[#2DD4DF] border border-[#00C2CB]/45'
                            : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08] hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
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
                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={beatSync}
                      disabled={!musicTrack}
                      title={!musicTrack ? 'Dodaj utwór muzyczny na oś czasu, aby włączyć synchronizację BPM.' : 'Synchronizuj rytm cięć z muzyką.'}
                      onChange={(e) => setBeatSync(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded disabled:opacity-40"
                    />
                    <div className="flex-1 flex items-center justify-between gap-1">
                      <span className={musicTrack ? 'text-[#F5F7FA]' : 'text-[#7B8696]'}>Rytm muzyki (Beat-Sync)</span>
                      {beatSync && (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={50}
                            max={220}
                            value={customBpm}
                            onChange={(e) => setCustomBpm(Math.max(50, Math.min(220, parseInt(e.target.value) || 120)))}
                            className="w-12 h-6 px-1 text-center bg-[#1D2026] border border-white/[0.15] rounded text-[11px] font-mono text-[#00C2CB]"
                          />
                          <span className="text-[10px] text-[#A9B3C1]">BPM</span>
                        </div>
                      )}
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={boostFavorites}
                      onChange={(e) => setBoostFavorites(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Wyróżnij ulubione ujęcia (★)</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trimSilence}
                      onChange={(e) => setTrimSilence(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Pomiń ok. 0,4 s początku długich klipów</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeTransitions}
                      onChange={(e) => setIncludeTransitions(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Dobierz przejścia wideo</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCards}
                      onChange={(e) => setIncludeCards(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Karty tekstowe i plansze</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeColor}
                      onChange={(e) => setIncludeColor(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Kolorystyka i kadrowanie</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={generateSubtitles}
                      onChange={(e) => setGenerateSubtitles(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Napisy AI z mowy (PL)</span>
                  </label>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={muteOriginalAudio}
                      onChange={(e) => setMuteOriginalAudio(e.target.checked)}
                      className="accent-[#00C2CB] w-4 h-4 rounded"
                    />
                    <span className="text-[#F5F7FA]">Wycisz dźwięk z klipów pod muzykę</span>
                  </label>
                </div>

                {generateSubtitles && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[#A9B3C1] text-[11px] font-semibold block">Styl napisów AI:</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {SUBTITLE_STYLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSubtitleStyle(opt.id)}
                          className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-all flex items-center gap-1.5 ${
                            subtitleStyle === opt.id
                              ? 'bg-[#00C2CB] text-[#071618] shadow-sm scale-102'
                              : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08] hover:text-white hover:border-white/20'
                          }`}
                        >
                          {opt.badge && <span>{opt.badge}</span>}
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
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
                    {plan.targetFps && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{plan.targetFps} FPS</span>
                      </>
                    )}
                    {plan.letterbox !== 'none' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Pasy {plan.letterbox}</span>
                      </>
                    )}
                    {plan.watermarkText && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Znak: {plan.watermarkText}</span>
                      </>
                    )}
                    {plan.muteOriginalAudio && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Klipy wyciszone</span>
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

                {/* Planned clip sequence with quick reorder / transition / remove */}
                <div className="divide-y divide-white/[0.06] border-t border-b border-white/[0.06]">
                  {plan.clips.map((item, idx) => {
                    const clip = clipMap.get(item.clipId);
                    const dur = (item.sourceEnd - item.sourceStart) / Math.max(0.25, item.speed || 1);
                    return (
                      <div key={`${item.clipId}_${idx}`} className="py-2.5 flex items-center gap-2.5">
                        <span className="w-5 text-center font-mono tabular-nums text-[#7B8696] shrink-0">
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
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="font-medium text-white truncate">{clip?.name || item.clipId}</p>
                            {item.overlayText && applyToggles.applyCards && (
                              <span className="px-1.5 py-0.5 rounded bg-[#00C2CB]/15 text-[#2DD4DF] text-[10px] font-medium truncate max-w-[140px] shrink-0">
                                {item.overlayText}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono tabular-nums text-[#A9B3C1] truncate">
                            {formatTimeSimple(item.sourceStart)}–{formatTimeSimple(item.sourceEnd)} ({dur.toFixed(1)} s)
                            {item.speed !== 1 ? ` · ${item.speed}x` : ''}
                            {item.scale && item.scale !== 1 ? ` · ${item.scale.toFixed(1)}× zoom` : ''}
                            {item.rotation ? ` · ${item.rotation}°` : ''}
                            {item.muted ? ' · wyciszony' : item.volume !== undefined && item.volume !== 1 ? ` · ${Math.round(item.volume * 100)}%` : ''}
                            {KEN_BURNS_LABELS[item.kenBurns] ? ` · ${KEN_BURNS_LABELS[item.kenBurns]}` : ''}
                          </p>
                          {item.reason && (
                            <p className="text-[11px] text-[#7B8696] truncate mt-0.5">{item.reason}</p>
                          )}
                        </div>

                        {/* Interactive clip controls */}
                        <div className="flex items-center gap-1 shrink-0">
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => cyclePlannedTransition(idx)}
                              title="Kliknij, aby zmienić przejście"
                              className="h-7 px-2 rounded-md bg-[#0B0C0E] hover:bg-[#1D2026] border border-white/[0.08] text-[10px] text-[#2DD4DF] cursor-pointer whitespace-nowrap"
                            >
                              {TRANSITION_LABELS[item.transitionIn] || item.transitionIn}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => movePlannedClip(idx, -1)}
                            aria-label={`Przesuń ujęcie ${idx + 1} wyżej`}
                            className="w-7 h-7 rounded-md bg-[#0B0C0E] hover:bg-[#1D2026] text-[#A9B3C1] hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === plan.clips.length - 1}
                            onClick={() => movePlannedClip(idx, 1)}
                            aria-label={`Przesuń ujęcie ${idx + 1} niżej`}
                            className="w-7 h-7 rounded-md bg-[#0B0C0E] hover:bg-[#1D2026] text-[#A9B3C1] hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={plan.clips.length <= 1}
                            onClick={() => removePlannedClip(idx)}
                            aria-label={`Usuń ujęcie ${idx + 1} z planu`}
                            className="w-7 h-7 rounded-md bg-[#0B0C0E] hover:bg-rose-500/15 text-[#A9B3C1] hover:text-rose-300 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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
        <div className="px-3 sm:px-5 py-3 border-t border-white/[0.08] bg-[#14161A] flex items-center justify-between gap-2 sm:gap-3 pb-safe shrink-0">
          {isBusy ? (
            <div className="flex items-center justify-between gap-3 w-full min-w-0">
              <div className="flex items-center gap-2.5 text-xs text-[#2DD4DF] min-w-0">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span className="truncate">{busyLabel || 'Przetwarzanie…'}</span>
              </div>
              <button
                type="button"
                onClick={handleCancelBusy}
                className="h-9 px-3 rounded-lg bg-[#1D2026] hover:bg-rose-500/20 border border-white/[0.1] text-xs font-medium text-[#F5F7FA] hover:text-rose-200 shrink-0 cursor-pointer transition-colors"
              >
                Anuluj
              </button>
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
                className="h-10 px-3 sm:px-5 rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>{appliedPlanRef.current ? 'Ponów napisy AI' : 'Zastosuj na osi'}</span>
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
                className="h-10 px-3 sm:px-5 rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] disabled:opacity-40 text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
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
