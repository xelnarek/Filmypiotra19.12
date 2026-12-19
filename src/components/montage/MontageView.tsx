import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { X } from 'lucide-react';
import type {
  AspectRatioMode,
  AudioTrackItem,
  ColorAdjustments,
  ColorGradePreset,
  MediaClip,
  OverlayItem,
  ProjectSettings,
  ProjectState,
  TextLayer,
  TimelineItem
} from '../../types/project';
import {
  computeColorFilterCss,
  computeTimeRulerTicks,
  computeTransitionVisual,
  editAudioTrackInTimeline,
  editOverlayInTimeline,
  editSubtitleInTimeline,
  getAudioTrackDuckFactor,
  getAudioTrackFadeGain,
  getSoloAudioTrackIds,
  getTotalTimelineDuration,
  resequenceTimelineItems,
  snapTimeToTargets,
  trimTimelineItemAtEdge,
  type AudioTrackEditMode,
  type SubtitleEditMode,
  type TimelineTrimEdge
} from '../../core/timelineEngine';
import {
  createCardOverlayFromTemplate,
  type TitleCardTemplatePreset
} from '../../core/overlayTemplates';
import {
  computeBpmBeatMarkers,
  extractAudioWaveformPeaksFromUrl
} from '../../core/audioAnalyzer';
import { getOrCreateSfxWavUrl } from '../../core/sfxLibrary';
import { MontagePreviewStage } from './MontagePreviewStage';
import { MontageTimeline } from './MontageTimeline';
import { ResourceBrowser, type ResourcePanelTab } from './ResourceBrowser';
import { ClipInspector } from './ClipInspector';
import { MobileCapCutBar, type MobileCapCutSheet } from './MobileCapCutBar';
import { useStudioToast } from '../common/ToastContext';

interface MontageViewProps {
  project: ProjectState;
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onUpdateTimelineItem: (id: string, updates: Partial<TimelineItem>) => void;
  onReplaceTimelineItems: (items: TimelineItem[]) => void;
  onDeleteTimelineItem: (id: string) => void;
  onDuplicateTimelineItem: (id: string) => void;
  onMoveTimelineItemOrder: (fromIndex: number, toIndex: number) => void;
  onSplitTimelineItem: (id: string, timelineTimeSec: number) => boolean;
  onTrimToPlayhead: (id: string, playheadSec: number, edge: 'start' | 'end') => boolean;
  onAddClipsToTimeline: (clips: MediaClip[]) => void;
  onAddAudioTrack: (track: AudioTrackItem) => void;
  onUpdateAudioTrack: (id: string, updates: Partial<AudioTrackItem>) => void;
  onRemoveAudioTrack: (id: string) => void;
  onSaveTextLayers: (layers: TextLayer[]) => void;
  onAddOverlayItem: (item: OverlayItem) => void;
  onUpdateOverlayItem: (id: string, updates: Partial<OverlayItem>) => void;
  onRemoveOverlayItem: (id: string) => void;
  onDuplicateOverlayItem: (id: string) => void;
  onImportOverlayFiles: (
    files: FileList | File[],
    mode: 'pip' | 'broll',
    startTimeSec: number
  ) => Promise<OverlayItem[]>;
  onSelectColorPreset: (preset: ColorGradePreset) => void;
  onUpdateColorGrade: (updates: Partial<ColorAdjustments>) => void;
  onChangeAspectRatio: (ratio: AspectRatioMode) => void;
  onCreateSequence: (name: string, aspectRatio: AspectRatioMode) => void;
  onSwitchSequence: (sequenceId: string) => void;
  onDuplicateSequenceAsReels: () => void;
  onDeleteSequence: (sequenceId: string) => boolean;
  onUpdatePreviewVolume: (volume: number) => void;
  onUpdateSettings: (updates: Partial<ProjectSettings>) => void;
  onOpenSmartMontage?: () => void;
  onOpenExport?: () => void;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

interface TrimDragState {
  item: TimelineItem;
  clip: MediaClip;
  edge: TimelineTrimEdge;
  startX: number;
  secondsPerPixel: number;
}

interface AudioDragState {
  track: AudioTrackItem;
  mode: AudioTrackEditMode;
  startX: number;
  secondsPerPixel: number;
}

interface SubtitleDragState {
  layer: TextLayer;
  mode: SubtitleEditMode;
  startX: number;
  secondsPerPixel: number;
  moved: boolean;
}

interface OverlayDragState {
  overlay: OverlayItem;
  mode: SubtitleEditMode;
  startX: number;
  secondsPerPixel: number;
  moved: boolean;
}

export function MontageView({
  project,
  onImportFiles,
  onUpdateTimelineItem,
  onReplaceTimelineItems,
  onDeleteTimelineItem,
  onDuplicateTimelineItem,
  onMoveTimelineItemOrder,
  onSplitTimelineItem,
  onTrimToPlayhead,
  onAddClipsToTimeline,
  onAddAudioTrack,
  onUpdateAudioTrack,
  onRemoveAudioTrack,
  onSaveTextLayers,
  onAddOverlayItem,
  onUpdateOverlayItem,
  onRemoveOverlayItem,
  onDuplicateOverlayItem,
  onImportOverlayFiles,
  onSelectColorPreset,
  onUpdateColorGrade,
  onChangeAspectRatio,
  onCreateSequence,
  onSwitchSequence,
  onDuplicateSequenceAsReels,
  onDeleteSequence,
  onUpdatePreviewVolume,
  onUpdateSettings,
  onOpenSmartMontage,
  onOpenExport
}: MontageViewProps) {
  const toast = useStudioToast();
  const isDesktop = useIsDesktop();

  const clipMap = useMemo(
    () => new Map<string, MediaClip>(project.mediaLibrary.map((c) => [c.id, c])),
    [project.mediaLibrary]
  );
  const sortedItems = useMemo(
    () => [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart),
    [project.timelineItems]
  );
  const totalDuration = useMemo(() => getTotalTimelineDuration(sortedItems), [sortedItems]);
  const soloAudioTrackIds = useMemo(
    () => getSoloAudioTrackIds(project.audioTracks),
    [project.audioTracks]
  );
  const hasSoloAudioTracks = soloAudioTrackIds.size > 0;

  const [resourceTab, setResourceTab] = useState<ResourcePanelTab>('media');
  const [mobileSheet, setMobileSheet] = useState<MobileCapCutSheet>(null);
  const [mobileClipBarActive, setMobileClipBarActive] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(sortedItems[0]?.id || null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(project.settings.previewVolume ?? 0.9);
  const [isMuted, setIsMuted] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isScrubbingRuler, setIsScrubbingRuler] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [isNewSeqOpen, setIsNewSeqOpen] = useState(false);
  const [newSeqName, setNewSeqName] = useState('');
  const [newSeqAspect, setNewSeqAspect] = useState<AspectRatioMode>('16:9');
  const [trimPreview, setTrimPreview] = useState<{
    itemId: string;
    updates: Pick<TimelineItem, 'sourceStart' | 'sourceEnd' | 'duration'>;
  } | null>(null);
  const [audioPreview, setAudioPreview] = useState<{
    trackId: string;
    updates: Pick<AudioTrackItem, 'timelineStart' | 'duration' | 'sourceDuration'>;
  } | null>(null);
  const [subtitlePreview, setSubtitlePreview] = useState<{
    layerId: string;
    updates: Pick<TextLayer, 'timelineStart' | 'duration'>;
  } | null>(null);
  const [overlayPreview, setOverlayPreview] = useState<{
    overlayId: string;
    updates: Pick<OverlayItem, 'timelineStart' | 'duration'>;
  } | null>(null);

  const quickImportRef = useRef<HTMLInputElement>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const videoTrackRef = useRef<HTMLDivElement>(null);
  const overlayTrackRef = useRef<HTMLDivElement>(null);
  const subtitleTrackRef = useRef<HTMLDivElement>(null);
  const audioTrackLaneRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trimDragRef = useRef<TrimDragState | null>(null);
  const audioDragRef = useRef<AudioDragState | null>(null);
  const subtitleDragRef = useRef<SubtitleDragState | null>(null);
  const overlayDragRef = useRef<OverlayDragState | null>(null);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const lastUiTickRef = useRef<number>(0);
  const playbackTimeRef = useRef(0);
  const lastLoadedSrcRef = useRef<string>('');
  const [waveformPeaksByUrl, setWaveformPeaksByUrl] = useState<Record<string, number[]>>({});
  const waveformPendingRef = useRef<Set<string>>(new Set());
  const [beatSnapEnabled, setBeatSnapEnabled] = useState(true);

  useEffect(() => {
    setVolume(project.settings.previewVolume ?? 0.9);
  }, [project.settings.previewVolume]);

  useEffect(() => {
    if (sortedItems.length === 0) {
      if (selectedItemId !== null) setSelectedItemId(null);
    } else if (!selectedItemId || !sortedItems.some((i) => i.id === selectedItemId)) {
      setSelectedItemId(sortedItems[0].id);
    }
  }, [sortedItems, selectedItemId]);

  useEffect(() => {
    if (selectedOverlayId && !(project.overlayItems || []).some((ov) => ov.id === selectedOverlayId)) {
      setSelectedOverlayId(null);
    }
  }, [project.overlayItems, selectedOverlayId]);

  useEffect(() => {
    if (totalDuration === 0) {
      setCurrentTime(0);
      setIsPlaying(false);
    } else if (currentTime > totalDuration) {
      setCurrentTime(Math.max(0, totalDuration - 0.05));
    }
  }, [totalDuration, currentTime]);

  const selectedItem = sortedItems.find((i) => i.id === selectedItemId) || null;
  const selectedClip = selectedItem ? clipMap.get(selectedItem.clipId) || null : null;
  const selectedIdx = sortedItems.findIndex((i) => i.id === selectedItemId);

  const displayItems = useMemo(() => {
    if (!trimPreview) return sortedItems;
    return resequenceTimelineItems(
      sortedItems.map((item) =>
        item.id === trimPreview.itemId ? { ...item, ...trimPreview.updates } : item
      ),
      true
    );
  }, [sortedItems, trimPreview]);

  const displayDuration = useMemo(() => getTotalTimelineDuration(displayItems), [displayItems]);
  const displayCurrentTime = Math.min(currentTime, displayDuration);
  const displayAudioTracks = useMemo(
    () =>
      project.audioTracks.map((track) =>
        track.id === audioPreview?.trackId ? { ...track, ...audioPreview.updates } : track
      ),
    [project.audioTracks, audioPreview]
  );
  const displaySubtitles = useMemo(
    () =>
      project.textLayers.map((layer) =>
        layer.id === subtitlePreview?.layerId ? { ...layer, ...subtitlePreview.updates } : layer
      ),
    [project.textLayers, subtitlePreview]
  );
  const displayOverlays = useMemo(
    () =>
      (project.overlayItems || []).map((ov) =>
        ov.id === overlayPreview?.overlayId ? { ...ov, ...overlayPreview.updates } : ov
      ),
    [project.overlayItems, overlayPreview]
  );

  const selectedOverlay = useMemo(
    () => displayOverlays.find((ov) => ov.id === selectedOverlayId) || null,
    [displayOverlays, selectedOverlayId]
  );
  const selectedOverlayClip = useMemo(
    () => (selectedOverlay?.clipId ? clipMap.get(selectedOverlay.clipId) || null : null),
    [selectedOverlay, clipMap]
  );

  const activeOverlays = useMemo(
    () =>
      displayOverlays.filter(
        (ov) => currentTime >= ov.timelineStart && currentTime < ov.timelineStart + ov.duration
      ),
    [displayOverlays, currentTime]
  );

  const activeBpmTrack = useMemo(
    () =>
      displayAudioTracks.find((t) => !t.muted && t.trackType === 'music' && (t.bpm || 0) > 0) ||
      displayAudioTracks.find((t) => !t.muted && (t.bpm || 0) > 0) ||
      null,
    [displayAudioTracks]
  );

  const bpmGrid = useMemo(
    () =>
      activeBpmTrack?.bpm && displayDuration > 0
        ? computeBpmBeatMarkers(activeBpmTrack.bpm, displayDuration, activeBpmTrack.timelineStart)
        : null,
    [activeBpmTrack?.bpm, activeBpmTrack?.timelineStart, displayDuration]
  );

  // Extract normalized waveform peaks non-blockingly for unmuted video audio & timeline audio tracks
  useEffect(() => {
    const urls = new Set<string>();
    for (const item of project.timelineItems) {
      const clip = clipMap.get(item.clipId);
      if (clip?.type === 'video' && clip.hasAudio && clip.objectUrl) {
        urls.add(clip.objectUrl);
      }
    }
    for (const track of project.audioTracks) {
      const url = track.objectUrl || (track.sfxId ? getOrCreateSfxWavUrl(track.sfxId) : '');
      if (url) urls.add(url);
    }

    let cancelled = false;
    urls.forEach((url) => {
      if (waveformPeaksByUrl[url] || waveformPendingRef.current.has(url)) return;
      waveformPendingRef.current.add(url);
      void extractAudioWaveformPeaksFromUrl(url, 120)
        .then((peaks) => {
          if (cancelled || peaks.length === 0) return;
          setWaveformPeaksByUrl((prev) => (prev[url] ? prev : { ...prev, [url]: peaks }));
        })
        .finally(() => {
          waveformPendingRef.current.delete(url);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [project.timelineItems, project.audioTracks, clipMap, waveformPeaksByUrl]);

  const snapTargets = useMemo(() => {
    const pts = [0];
    sortedItems.forEach((it) => {
      pts.push(it.timelineStart, it.timelineStart + it.duration);
    });
    if (beatSnapEnabled && bpmGrid) {
      bpmGrid.beats.forEach((bt) => pts.push(bt));
    }
    return pts;
  }, [sortedItems, beatSnapEnabled, bpmGrid]);

  const activeItem = useMemo(() => {
    if (sortedItems.length === 0) return undefined;
    return (
      sortedItems.find(
        (item) => currentTime >= item.timelineStart && currentTime < item.timelineStart + item.duration
      ) || sortedItems[sortedItems.length - 1]
    );
  }, [sortedItems, currentTime]);

  const activeClip = activeItem ? clipMap.get(activeItem.clipId) : undefined;
  const activeSourceUrl = activeClip ? activeClip.objectUrl || activeClip.thumbnailUrl : '';

  const activeSubs = useMemo(
    () =>
      displaySubtitles.filter(
        (tl) => currentTime >= tl.timelineStart && currentTime < tl.timelineStart + tl.duration
      ),
    [displaySubtitles, currentTime]
  );

  const activeTitleCard = useMemo(() => {
    if (!activeItem?.titleCard?.enabled) return null;
    const offset = currentTime - activeItem.timelineStart;
    return offset >= 0 && offset < activeItem.titleCard.duration ? activeItem.titleCard : null;
  }, [activeItem, currentTime]);

  const activeOutroCard = useMemo(() => {
    if (!activeItem?.outroCard?.enabled) return null;
    const offset = currentTime - activeItem.timelineStart;
    return offset >= Math.max(0, activeItem.duration - activeItem.outroCard.duration)
      ? activeItem.outroCard
      : null;
  }, [activeItem, currentTime]);

  const transitionVisual = useMemo(
    () => computeTransitionVisual(activeItem, currentTime),
    [activeItem, currentTime]
  );
  const combinedFilterCss = useMemo(
    () => computeColorFilterCss(project.settings.colorGrade, activeItem?.colorAdjustments),
    [project.settings.colorGrade, activeItem?.colorAdjustments]
  );
  const timeRulerTicks = useMemo(
    () => computeTimeRulerTicks(displayDuration, timelineZoom),
    [displayDuration, timelineZoom]
  );
  const trackMinWidthPx = Math.max(560, sortedItems.length * 76);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(totalDuration || 0, timeSec));
      playbackTimeRef.current = clamped;
      setCurrentTime(clamped);
    },
    [totalDuration]
  );

  // Playback loop (30 Hz UI updates, native media playback)
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      playbackTimeRef.current = currentTime;
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      audioElsRef.current.forEach((el) => {
        if (!el.paused) el.pause();
      });
      return;
    }

    lastTickRef.current = performance.now();
    lastUiTickRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const nextTime = playbackTimeRef.current + dt;

      if (nextTime >= totalDuration) {
        playbackTimeRef.current = 0;
        setCurrentTime(0);
        setIsPlaying(false);
        return;
      }

      playbackTimeRef.current = nextTime;
      if (now - lastUiTickRef.current >= 32) {
        lastUiTickRef.current = now;
        setCurrentTime(nextTime);
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, totalDuration]);

  // Synchronize active <video> element
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeClip || activeClip.type !== 'video' || !activeItem) return;
    if (lastLoadedSrcRef.current !== activeSourceUrl && activeSourceUrl) {
      lastLoadedSrcRef.current = activeSourceUrl;
      vid.src = activeSourceUrl;
    }
    const targetSrcTime =
      activeItem.sourceStart + Math.max(0, currentTime - activeItem.timelineStart) * (activeItem.speed || 1);
    vid.playbackRate = Math.max(0.25, Math.min(4, activeItem.speed || 1));
    vid.volume = isMuted || activeItem.muted || hasSoloAudioTracks
      ? 0
      : Math.min(1, volume * (activeItem.volume ?? 1));
    if (Math.abs(vid.currentTime - targetSrcTime) > (isPlaying ? 0.35 : 0.08)) {
      try {
        vid.currentTime = Math.max(0, Math.min(activeClip.duration - 0.02, targetSrcTime));
      } catch {}
    }
    if (isPlaying && vid.paused) {
      void vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [activeClip, activeItem, activeSourceUrl, currentTime, isPlaying, isMuted, volume, hasSoloAudioTracks]);

  // Synchronize audio tracks
  useEffect(() => {
    const activeIds = new Set(project.audioTracks.map((t) => t.id));
    audioElsRef.current.forEach((el, id) => {
      if (!activeIds.has(id)) {
        el.pause();
        el.src = '';
        audioElsRef.current.delete(id);
      }
    });

    const voiceActive = project.audioTracks.some(
      (t) =>
        (!hasSoloAudioTracks || soloAudioTrackIds.has(t.id)) &&
        t.trackType === 'voiceover' &&
        !t.muted &&
        currentTime >= t.timelineStart &&
        currentTime < t.timelineStart + t.duration
    );

    project.audioTracks.forEach((track) => {
      if (!track.objectUrl) return;
      let el = audioElsRef.current.get(track.id);
      if (!el) {
        el = new Audio(track.objectUrl);
        audioElsRef.current.set(track.id, el);
      } else if (el.src !== track.objectUrl) {
        el.src = track.objectUrl;
      }

      const elapsed = currentTime - track.timelineStart;
      const inRange =
        !track.muted &&
        (!hasSoloAudioTracks || soloAudioTrackIds.has(track.id)) &&
        elapsed >= 0 &&
        elapsed < track.duration;
      const duckFactor = getAudioTrackDuckFactor(track, voiceActive, project.settings);
      const fadeGain = inRange ? getAudioTrackFadeGain(track, elapsed) : 0;
      el.volume = isMuted ? 0 : Math.min(1, volume * track.volume * duckFactor * fadeGain);

      if (isPlaying && inRange) {
        if (Math.abs(el.currentTime - elapsed) > 0.35) {
          try {
            el.currentTime = elapsed;
          } catch {}
        }
        if (el.paused) void el.play().catch(() => {});
      } else if (!el.paused) {
        el.pause();
      }
    });
  }, [
    project.audioTracks,
    project.settings.audioDucking,
    project.settings.duckingIntensity,
    currentTime,
    isPlaying,
    isMuted,
    volume,
    hasSoloAudioTracks,
    soloAudioTrackIds
  ]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!activeItem) return;
    const ok = onSplitTimelineItem(activeItem.id, currentTime);
    if (ok) toast.showSuccess('Rozdzielono ujęcie w miejscu kursora.');
    else toast.showInfo('Przesuń kursor wewnątrz klipu (min. 0.2 s od krawędzi).');
  }, [activeItem, currentTime, onSplitTimelineItem, toast]);

  const handleTrimEdgeToPlayhead = useCallback(
    (edge: 'start' | 'end') => {
      if (!activeItem) return;
      const ok = onTrimToPlayhead(activeItem.id, currentTime, edge);
      if (ok) toast.showSuccess(edge === 'start' ? 'Przycięto początek do kursora.' : 'Przycięto koniec do kursora.');
      else toast.showInfo('Ustaw kursor wewnątrz zaznaczonego ujęcia.');
    },
    [activeItem, currentTime, onTrimToPlayhead, toast]
  );

  // Editor keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) return;

      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (totalDuration > 0) setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        handleSeek(currentTime - (e.shiftKey ? 3 : 1));
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleSeek(currentTime + (e.shiftKey ? 3 : 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleSeek(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        handleSeek(totalDuration);
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key.toLowerCase() === 'q') {
        e.preventDefault();
        handleTrimEdgeToPlayhead('start');
      } else if (e.key.toLowerCase() === 'w') {
        e.preventDefault();
        handleTrimEdgeToPlayhead('end');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedOverlayId) {
          e.preventDefault();
          onDuplicateOverlayItem(selectedOverlayId);
        } else if (selectedItemId) {
          e.preventDefault();
          onDuplicateTimelineItem(selectedItemId);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedOverlayId) {
          e.preventDefault();
          onRemoveOverlayItem(selectedOverlayId);
          setSelectedOverlayId(null);
        } else if (selectedItemId) {
          e.preventDefault();
          onDeleteTimelineItem(selectedItemId);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const fps = project.settings.targetFps || 30;
        handleSeek(currentTime - (e.shiftKey ? 1 : 1 / fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const fps = project.settings.targetFps || 30;
        handleSeek(currentTime + (e.shiftKey ? 1 : 1 / fps));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    totalDuration,
    project.settings.targetFps,
    selectedItemId,
    selectedOverlayId,
    currentTime,
    handleSplitAtPlayhead,
    handleTrimEdgeToPlayhead,
    onDuplicateTimelineItem,
    onDeleteTimelineItem,
    onDuplicateOverlayItem,
    onRemoveOverlayItem,
    handleSeek
  ]);

  const handleTrackPointerSeek = (clientX: number, rect: DOMRect) => {
    if (displayDuration <= 0 || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const rawTime = ratio * displayDuration;
    const snapped = snapTimeToTargets(rawTime, snapTargets, Math.max(0.08, displayDuration * 0.008));
    handleSeek(snapped.time);
  };

  // Timeline video/image trim handlers
  const beginTimelineTrim = (
    event: React.PointerEvent<HTMLDivElement>,
    item: TimelineItem,
    clip: MediaClip,
    edge: TimelineTrimEdge
  ) => {
    event.stopPropagation();
    const width = videoTrackRef.current?.getBoundingClientRect().width || 600;
    trimDragRef.current = {
      item,
      clip,
      edge,
      startX: event.clientX,
      secondsPerPixel: displayDuration > 0 ? displayDuration / width : 0.02
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const previewTimelineTrim = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = trimDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const deltaSec = (event.clientX - drag.startX) * drag.secondsPerPixel;
    const updates = trimTimelineItemAtEdge(drag.item, drag.clip, drag.edge, deltaSec);
    setTrimPreview({ itemId: drag.item.id, updates });
  };

  const finishTimelineTrim = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = trimDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (commit && trimPreview && trimPreview.itemId === drag.item.id) {
      onUpdateTimelineItem(drag.item.id, trimPreview.updates);
    }
    trimDragRef.current = null;
    setTrimPreview(null);
  };

  const nudgeTimelineTrim = (
    event: React.KeyboardEvent<HTMLDivElement>,
    item: TimelineItem,
    clip: MediaClip,
    edge: TimelineTrimEdge
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.2;
    const delta = event.key === 'ArrowRight' ? step : -step;
    onUpdateTimelineItem(item.id, trimTimelineItemAtEdge(item, clip, edge, delta));
  };

  // Audio drag/trim handlers
  const beginAudioEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    track: AudioTrackItem,
    mode: AudioTrackEditMode
  ) => {
    event.stopPropagation();
    const width = audioTrackLaneRef.current?.getBoundingClientRect().width || 600;
    audioDragRef.current = {
      track,
      mode,
      startX: event.clientX,
      secondsPerPixel: displayDuration > 0 ? displayDuration / width : 0.02
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const previewAudioEdit = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = audioDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const deltaSec = (event.clientX - drag.startX) * drag.secondsPerPixel;
    const updates = editAudioTrackInTimeline(drag.track, drag.mode, deltaSec, displayDuration);
    setAudioPreview({ trackId: drag.track.id, updates });
  };

  const finishAudioEdit = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = audioDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (commit && audioPreview && audioPreview.trackId === drag.track.id) {
      onUpdateAudioTrack(drag.track.id, audioPreview.updates);
    }
    audioDragRef.current = null;
    setAudioPreview(null);
  };

  const nudgeAudioTrack = (
    event: React.KeyboardEvent<HTMLDivElement>,
    track: AudioTrackItem,
    mode: AudioTrackEditMode
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.2;
    const delta = event.key === 'ArrowRight' ? step : -step;
    onUpdateAudioTrack(track.id, editAudioTrackInTimeline(track, mode, delta, displayDuration));
  };

  // Interactive T1 subtitle move & trim handlers
  const beginSubtitleEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    layer: TextLayer,
    mode: SubtitleEditMode
  ) => {
    event.stopPropagation();
    const width = subtitleTrackRef.current?.getBoundingClientRect().width || 600;
    subtitleDragRef.current = {
      layer,
      mode,
      startX: event.clientX,
      secondsPerPixel: displayDuration > 0 ? displayDuration / width : 0.02,
      moved: false
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const previewSubtitleEdit = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = subtitleDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    const deltaSec = dx * drag.secondsPerPixel;
    const updates = editSubtitleInTimeline(drag.layer, drag.mode, deltaSec, displayDuration);
    setSubtitlePreview({ layerId: drag.layer.id, updates });
  };

  const finishSubtitleEdit = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = subtitleDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (commit) {
      if (drag.moved && subtitlePreview && subtitlePreview.layerId === drag.layer.id) {
        onSaveTextLayers(
          project.textLayers.map((l) =>
            l.id === drag.layer.id ? { ...l, ...subtitlePreview.updates } : l
          )
        );
      } else if (!drag.moved && drag.mode === 'move') {
        handleSeek(drag.layer.timelineStart);
        openPanelTab('subtitles');
      }
    }
    subtitleDragRef.current = null;
    setSubtitlePreview(null);
  };

  const nudgeSubtitleLayer = (
    event: React.KeyboardEvent<HTMLDivElement>,
    layer: TextLayer,
    mode: SubtitleEditMode
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.2;
    const delta = event.key === 'ArrowRight' ? step : -step;
    const updates = editSubtitleInTimeline(layer, mode, delta, displayDuration);
    onSaveTextLayers(
      project.textLayers.map((l) => (l.id === layer.id ? { ...l, ...updates } : l))
    );
  };

  // Interactive V2 overlay move & trim handlers
  const beginOverlayEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    overlay: OverlayItem,
    mode: SubtitleEditMode
  ) => {
    event.stopPropagation();
    const width = overlayTrackRef.current?.getBoundingClientRect().width || 600;
    overlayDragRef.current = {
      overlay,
      mode,
      startX: event.clientX,
      secondsPerPixel: displayDuration > 0 ? displayDuration / width : 0.02,
      moved: false
    };
    setSelectedOverlayId(overlay.id);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const previewOverlayEdit = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = overlayDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    const deltaSec = dx * drag.secondsPerPixel;
    const maxBounds = Math.max(displayDuration, drag.overlay.timelineStart + drag.overlay.duration);
    const updates = editOverlayInTimeline(drag.overlay, drag.mode, deltaSec, maxBounds);
    setOverlayPreview({ overlayId: drag.overlay.id, updates });
  };

  const finishOverlayEdit = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = overlayDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (commit) {
      if (drag.moved && overlayPreview && overlayPreview.overlayId === drag.overlay.id) {
        onUpdateOverlayItem(drag.overlay.id, overlayPreview.updates);
      } else if (!drag.moved && drag.mode === 'move') {
        handleSeek(drag.overlay.timelineStart);
        if (!isDesktop) setMobileClipBarActive(true);
      }
    }
    overlayDragRef.current = null;
    setOverlayPreview(null);
  };

  const nudgeOverlay = (
    event: React.KeyboardEvent<HTMLDivElement>,
    overlay: OverlayItem,
    mode: SubtitleEditMode
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.2;
    const delta = event.key === 'ArrowRight' ? step : -step;
    const maxBounds = Math.max(displayDuration, overlay.timelineStart + overlay.duration);
    onUpdateOverlayItem(overlay.id, editOverlayInTimeline(overlay, mode, delta, maxBounds));
  };

  const handleApplyCardTemplate = useCallback(
    (preset: TitleCardTemplatePreset, mode: 'intro' | 'outro') => {
      if (sortedItems.length === 0) {
        toast.showInfo('Dodaj najpierw ujęcie na oś główną V1.');
        return;
      }
      const targetItem = mode === 'intro' ? sortedItems[0] : sortedItems[sortedItems.length - 1];
      const existing = mode === 'intro' ? targetItem.titleCard : targetItem.outroCard;
      const card = createCardOverlayFromTemplate(
        preset,
        mode,
        existing?.text,
        existing?.subtitle,
        existing?.duration || 2.5
      );
      onUpdateTimelineItem(
        targetItem.id,
        mode === 'intro' ? { titleCard: card } : { outroCard: card }
      );
      setSelectedItemId(targetItem.id);
      setSelectedOverlayId(null);
      if (mode === 'intro') {
        handleSeek(targetItem.timelineStart + Math.min(0.45, card.duration * 0.25));
      } else {
        handleSeek(
          Math.max(
            targetItem.timelineStart,
            targetItem.timelineStart + targetItem.duration - Math.min(card.duration * 0.6, targetItem.duration * 0.4)
          )
        );
      }
      toast.showSuccess(`Zastosowano planszę ${mode === 'intro' ? 'Intro' : 'Outro'}: „${preset.name}”.`);
    },
    [sortedItems, onUpdateTimelineItem, handleSeek, toast]
  );

  const handleUpdateOverlayPosition = useCallback(
    (overlayId: string, x: number, y: number) => {
      onUpdateOverlayItem(overlayId, { x, y });
    },
    [onUpdateOverlayItem]
  );

  const handleToggleFullscreen = () => {
    const el = playerBoxRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      void document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleUpdateSubtitlePosition = useCallback(
    (subId: string, positionY: number) => {
      onSaveTextLayers(
        project.textLayers.map((layer) =>
          layer.id === subId ? { ...layer, positionY } : layer
        )
      );
    },
    [project.textLayers, onSaveTextLayers]
  );

  const openPanelTab = (tab: ResourcePanelTab) => {
    setResourceTab(tab);
    if (!isDesktop) setMobileSheet(tab);
  };

  const sharedResourceBrowser = (
    <ResourceBrowser
      project={project}
      selectedItem={selectedItem}
      selectedClip={selectedClip}
      activeTab={resourceTab}
      onTabChange={openPanelTab}
      currentTime={currentTime}
      onSeek={handleSeek}
      onAddClipToTimeline={(clip) => {
        onAddClipsToTimeline([clip]);
        toast.showSuccess(`Dodano „${clip.name}” na oś czasu.`);
      }}
      onImportClick={() => quickImportRef.current?.click()}
      onAddOverlayItem={(item) => {
        onAddOverlayItem(item);
        setSelectedOverlayId(item.id);
      }}
      onImportOverlayFiles={async (files, mode) => {
        const created = await onImportOverlayFiles(files, mode, currentTime);
        if (created[0]) {
          setSelectedOverlayId(created[0].id);
        }
      }}
      onApplyCardTemplate={handleApplyCardTemplate}
      onSelectOverlay={(id) => {
        setSelectedOverlayId(id);
        const found = (project.overlayItems || []).find((ov) => ov.id === id);
        if (found) handleSeek(found.timelineStart);
      }}
      onSelectColorPreset={onSelectColorPreset}
      onUpdateColorGrade={onUpdateColorGrade}
      onSaveTextLayers={onSaveTextLayers}
      onAddAudioTrack={onAddAudioTrack}
      onUpdateAudioTrack={onUpdateAudioTrack}
      onRemoveAudioTrack={onRemoveAudioTrack}
      onReplaceTimelineItems={onReplaceTimelineItems}
      onUpdateSettings={onUpdateSettings}
    />
  );

  const sharedInspector = (
    <ClipInspector
      selectedItem={selectedItem}
      selectedClip={selectedClip}
      selectedOverlay={selectedOverlay}
      selectedOverlayClip={selectedOverlayClip}
      canMovePrev={selectedIdx > 0}
      canMoveNext={selectedIdx >= 0 && selectedIdx < sortedItems.length - 1}
      onUpdateItem={onUpdateTimelineItem}
      onDeleteItem={onDeleteTimelineItem}
      onDuplicateItem={onDuplicateTimelineItem}
      onMoveOrder={(dir) => {
        if (selectedIdx === -1) return;
        const target = dir === 'prev' ? selectedIdx - 1 : selectedIdx + 1;
        onMoveTimelineItemOrder(selectedIdx, target);
      }}
      onApplyDurationToAllImages={(durationSec) => {
        onReplaceTimelineItems(
          sortedItems.map((item) => {
            const c = clipMap.get(item.clipId);
            return c?.type === 'image' ? { ...item, duration: durationSec, sourceEnd: durationSec } : item;
          })
        );
        toast.showSuccess(`Ustawiono ${durationSec.toFixed(1)}s dla wszystkich zdjęć.`);
      }}
      onUpdateOverlay={onUpdateOverlayItem}
      onDeleteOverlay={(id) => {
        onRemoveOverlayItem(id);
        setSelectedOverlayId(null);
      }}
      onDuplicateOverlay={onDuplicateOverlayItem}
      onClearSelectedOverlay={() => setSelectedOverlayId(null)}
    />
  );

  const timelineEl = (
    <MontageTimeline
      project={project}
      clipMap={clipMap}
      displayItems={displayItems}
      displayOverlays={displayOverlays}
      displayDuration={displayDuration}
      displayCurrentTime={displayCurrentTime}
      displayAudioTracks={displayAudioTracks}
      displaySubtitles={displaySubtitles}
      selectedItemId={selectedItemId}
      selectedOverlayId={selectedOverlayId}
      timelineZoom={timelineZoom}
      trackMinWidthPx={trackMinWidthPx}
      timeRulerTicks={timeRulerTicks}
      isScrubbingRuler={isScrubbingRuler}
      draggedIdx={draggedIdx}
      dragOverIdx={dragOverIdx}
      videoTrackRef={videoTrackRef}
      overlayTrackRef={overlayTrackRef}
      subtitleTrackRef={subtitleTrackRef}
      audioTrackLaneRef={audioTrackLaneRef}
      aspectMode={project.settings.aspectRatio}
      targetFps={project.settings.targetFps}
      onZoomChange={setTimelineZoom}
      onSelectItem={(id, seekStart) => {
        setSelectedItemId(id);
        setSelectedOverlayId(null);
        if (!isDesktop) setMobileClipBarActive(true);
        if (seekStart !== undefined) {
          const clicked = project.timelineItems.find((item) => item.id === id);
          if (clicked && clicked.transitionIn !== 'cut') {
            const transitionDur = Math.min(clicked.transitionDuration || 0.5, clicked.duration * 0.45);
            handleSeek(clicked.timelineStart + Math.min(transitionDur + 0.05, clicked.duration * 0.48));
          } else {
            handleSeek(seekStart);
          }
        }
      }}
      onSelectOverlay={(id, seekStart) => {
        setSelectedOverlayId(id);
        if (!isDesktop) setMobileClipBarActive(true);
        if (seekStart !== undefined) handleSeek(seekStart);
      }}
      onSeekPointer={handleTrackPointerSeek}
      onSetScrubbing={setIsScrubbingRuler}
      onSplitAtPlayhead={handleSplitAtPlayhead}
      onTrimStartToPlayhead={() => handleTrimEdgeToPlayhead('start')}
      onTrimEndToPlayhead={() => handleTrimEdgeToPlayhead('end')}
      onDuplicateSelected={() => {
        if (selectedOverlayId) onDuplicateOverlayItem(selectedOverlayId);
        else if (selectedItemId) onDuplicateTimelineItem(selectedItemId);
      }}
      onDeleteSelected={() => {
        if (selectedOverlayId) {
          onRemoveOverlayItem(selectedOverlayId);
          setSelectedOverlayId(null);
        } else if (selectedItemId) {
          onDeleteTimelineItem(selectedItemId);
        }
      }}
      onImportClick={() => quickImportRef.current?.click()}
      onOpenSmartMontage={onOpenSmartMontage}
      onChangeAspectRatio={onChangeAspectRatio}
      onSwitchSequence={onSwitchSequence}
      onOpenNewSequence={() => setIsNewSeqOpen(true)}
      onDuplicateAsReels={onDuplicateSequenceAsReels}
      onDeleteSequence={onDeleteSequence}
      onOpenOverlaysTab={() => openPanelTab('overlays')}
      onOpenSubtitlesTab={() => openPanelTab('subtitles')}
      onOpenAudioTab={() => openPanelTab('audio')}
      onSetDraggedIdx={setDraggedIdx}
      onSetDragOverIdx={setDragOverIdx}
      onDropReorder={(from, to) => {
        onMoveTimelineItemOrder(from, to);
        toast.showSuccess(`Przeniesiono ujęcie na pozycję #${to + 1}.`);
      }}
      onBeginTrim={beginTimelineTrim}
      onPreviewTrim={previewTimelineTrim}
      onFinishTrim={finishTimelineTrim}
      onNudgeTrim={nudgeTimelineTrim}
      onBeginOverlay={beginOverlayEdit}
      onPreviewOverlay={previewOverlayEdit}
      onFinishOverlay={finishOverlayEdit}
      onNudgeOverlay={nudgeOverlay}
      onBeginSubtitle={beginSubtitleEdit}
      onPreviewSubtitle={previewSubtitleEdit}
      onFinishSubtitle={finishSubtitleEdit}
      onNudgeSubtitle={nudgeSubtitleLayer}
      onBeginAudio={beginAudioEdit}
      onPreviewAudio={previewAudioEdit}
      onFinishAudio={finishAudioEdit}
      onNudgeAudio={nudgeAudioTrack}
      onSeekTime={handleSeek}
      isTrimmingItemId={trimDragRef.current?.item.id || null}
      activeOverlayId={overlayDragRef.current?.overlay.id || overlayPreview?.overlayId || null}
      activeSubtitleId={subtitleDragRef.current?.layer.id || subtitlePreview?.layerId || null}
      waveformPeaksByUrl={waveformPeaksByUrl}
      bpmGrid={bpmGrid}
      beatSnapEnabled={beatSnapEnabled}
      onToggleBeatSnap={() => setBeatSnapEnabled((v) => !v)}
    />
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 p-2 sm:p-3 overflow-hidden">
      <input
        ref={quickImportRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"
        onChange={(e) => {
          if (e.target.files?.length) void onImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {isDesktop ? (
        <>
          {/* DESKTOP 3-PANE WORKSPACE */}
          <div className="flex flex-1 min-h-0 gap-2.5 overflow-hidden">
            <div className="w-[clamp(240px,27vw,356px)] 2xl:w-[388px] shrink-0 min-w-0 min-h-0 overflow-hidden">{sharedResourceBrowser}</div>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
              <MontagePreviewStage
                playerBoxRef={playerBoxRef}
                videoRef={videoRef}
                aspectMode={project.settings.aspectRatio}
                letterbox={project.settings.letterbox}
                watermarkText={project.settings.watermarkText}
                vignette={project.settings.colorGrade.vignette}
                activeItem={activeItem}
                activeClip={activeClip}
                activeSourceUrl={activeSourceUrl}
                combinedFilterCss={combinedFilterCss}
                transitionVisual={transitionVisual}
                activeOverlays={activeOverlays}
                clipMap={clipMap}
                selectedOverlayId={selectedOverlayId}
                activeSubs={activeSubs}
                activeTitleCard={activeTitleCard}
                activeOutroCard={activeOutroCard}
                currentTime={currentTime}
                totalDuration={totalDuration}
                isPlaying={isPlaying}
                isFullscreen={isFullscreen}
                volume={volume}
                isMuted={isMuted}
                muteSourceAudio={hasSoloAudioTracks}
                hasClips={sortedItems.length > 0}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onStop={() => {
                  setIsPlaying(false);
                  handleSeek(0);
                }}
                onToggleFullscreen={handleToggleFullscreen}
                onToggleMute={() => setIsMuted((m) => !m)}
                onVolumeChange={(v) => {
                  setIsMuted(false);
                  setVolume(v);
                  onUpdatePreviewVolume(v);
                }}
                onImportClick={() => quickImportRef.current?.click()}
                onOpenSmartMontage={onOpenSmartMontage}
                onUpdateItemFraming={onUpdateTimelineItem}
                onUpdateSubtitlePosition={handleUpdateSubtitlePosition}
                onUpdateOverlayPosition={handleUpdateOverlayPosition}
                onSelectOverlay={(id) => setSelectedOverlayId(id)}
              />
            </div>
            <div className="w-[clamp(236px,21vw,268px)] 2xl:w-[296px] shrink-0 min-w-0 min-h-0 overflow-y-auto custom-scrollbar">{sharedInspector}</div>
          </div>

          {/* Desktop Timeline */}
          <div>{timelineEl}</div>
        </>
      ) : (
        /* MOBILE CAPCUT LAYOUT: Live Preview + Always-Visible Timeline + Contextual Bottom Bar & Sheet */
        <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-hidden">
          <div className="mobile-editor-preview flex-1 min-h-[clamp(110px,18dvh,190px)] flex flex-col min-w-0">
              <MontagePreviewStage
                playerBoxRef={playerBoxRef}
                videoRef={videoRef}
                aspectMode={project.settings.aspectRatio}
                letterbox={project.settings.letterbox}
                watermarkText={project.settings.watermarkText}
                vignette={project.settings.colorGrade.vignette}
                activeItem={activeItem}
                activeClip={activeClip}
                activeSourceUrl={activeSourceUrl}
                combinedFilterCss={combinedFilterCss}
                transitionVisual={transitionVisual}
                activeOverlays={activeOverlays}
                clipMap={clipMap}
                selectedOverlayId={selectedOverlayId}
                activeSubs={activeSubs}
                activeTitleCard={activeTitleCard}
                activeOutroCard={activeOutroCard}
                currentTime={currentTime}
                totalDuration={totalDuration}
                isPlaying={isPlaying}
                isFullscreen={isFullscreen}
                volume={volume}
                isMuted={isMuted}
                muteSourceAudio={hasSoloAudioTracks}
                hasClips={sortedItems.length > 0}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onStop={() => {
                  setIsPlaying(false);
                  handleSeek(0);
                }}
                onToggleFullscreen={handleToggleFullscreen}
                onToggleMute={() => setIsMuted((m) => !m)}
                onVolumeChange={(v) => {
                  setIsMuted(false);
                  setVolume(v);
                  onUpdatePreviewVolume(v);
                }}
                onImportClick={() => quickImportRef.current?.click()}
                onOpenSmartMontage={onOpenSmartMontage}
                onUpdateItemFraming={onUpdateTimelineItem}
                onUpdateSubtitlePosition={handleUpdateSubtitlePosition}
                onUpdateOverlayPosition={handleUpdateOverlayPosition}
                onSelectOverlay={(id) => setSelectedOverlayId(id)}
              />
            </div>

          <div className="mobile-editor-timeline shrink-0 overflow-y-auto max-h-[min(34dvh,340px)] custom-scrollbar">
            {timelineEl}
          </div>

          {/* CapCut Contextual Slide-Up Tool Sheet */}
          {mobileSheet && (
            <div
              role="dialog"
              aria-modal="false"
              aria-label="Panel narzędzia"
              className="animate-sheet-up fixed inset-x-2 bottom-[calc(114px+env(safe-area-inset-bottom))] z-45 max-h-[50dvh] rounded-2xl bg-[#14171E] border border-white/[0.12] shadow-[0_-16px_44px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col overflow-hidden"
            >
              <div className="px-4 py-2 border-b border-white/[0.08] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-1 rounded-full bg-white/20" />
                  <span className="text-xs font-semibold text-white">
                    {mobileSheet === 'inspector' && (selectedOverlay ? 'Ustawienia warstwy V2' : 'Ustawienia klipu')}
                    {mobileSheet === 'media' && 'Media projektu'}
                    {mobileSheet === 'overlays' && 'Warstwa V2 i plansze'}
                    {mobileSheet === 'subtitles' && 'Napisy i AI'}
                    {mobileSheet === 'audio' && 'Dźwięk i muzyka'}
                    {mobileSheet === 'color' && 'Kolor i filtry'}
                    {mobileSheet === 'format' && 'Format i kadrowanie'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSheet(null)}
                  aria-label="Zamknij panel"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A9B3C1] hover:text-white bg-[#1D2026] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2.5">
                {mobileSheet === 'inspector' && sharedInspector}
                {mobileSheet === 'format' && (
                  <div className="space-y-4 p-1.5 text-xs">
                    <div className="space-y-1.5">
                      <p className="font-semibold text-white">Proporcje kadru</p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(['16:9', '9:16', '1:1', '4:3'] as const).map((ratio) => (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() => onChangeAspectRatio(ratio)}
                            className={`h-10 rounded-lg font-mono font-semibold cursor-pointer ${
                              project.settings.aspectRatio === ratio
                                ? 'bg-[#00C2CB] text-[#071618]'
                                : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08]'
                            }`}
                          >
                            {ratio}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="font-semibold text-white">Kadrowanie domyślne</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'fit', label: 'Dopasuj' },
                            { id: 'fill', label: 'Wypełnij' },
                            { id: 'blur', label: 'Rozmycie' }
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onUpdateSettings({ fitMode: opt.id });
                              if (selectedItem) onUpdateTimelineItem(selectedItem.id, { fitMode: opt.id });
                            }}
                            className={`h-10 rounded-lg font-medium cursor-pointer ${
                              (selectedItem?.fitMode || project.settings.fitMode) === opt.id
                                ? 'bg-[#00C2CB] text-[#071618] font-bold'
                                : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="font-semibold text-white">Pasy kinowe (Letterbox)</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'Brak' },
                            { id: '1.85:1', label: '1.85:1' },
                            { id: '2.39:1', label: '2.39:1' }
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateSettings({ letterbox: opt.id })}
                            className={`h-10 rounded-lg font-mono font-medium cursor-pointer ${
                              project.settings.letterbox === opt.id
                                ? 'bg-[#00C2CB] text-[#071618] font-bold'
                                : 'bg-[#0B0C0E] text-[#A9B3C1] border border-white/[0.08]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {(mobileSheet === 'media' ||
                  mobileSheet === 'overlays' ||
                  mobileSheet === 'subtitles' ||
                  mobileSheet === 'audio' ||
                  mobileSheet === 'color') &&
                  sharedResourceBrowser}
              </div>
            </div>
          )}

          {/* CapCut-Style Fixed Bottom Contextual Toolbar */}
          <MobileCapCutBar
            hasSelectedClip={Boolean(mobileClipBarActive && (selectedItem || selectedOverlay))}
            activeSheet={mobileSheet}
            onDeselectClip={() => {
              setMobileClipBarActive(false);
              setMobileSheet(null);
              setSelectedOverlayId(null);
            }}
            onOpenSmartMontage={() => {
              setMobileSheet(null);
              onOpenSmartMontage?.();
            }}
            onOpenSheet={(sheet) => {
              if (mobileSheet === sheet) {
                setMobileSheet(null);
                return;
              }
              if (
                sheet === 'media' ||
                sheet === 'overlays' ||
                sheet === 'subtitles' ||
                sheet === 'audio' ||
                sheet === 'color'
              ) {
                setResourceTab(sheet);
              }
              setMobileSheet(sheet);
            }}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onDuplicateSelected={() => {
              if (selectedOverlayId) onDuplicateOverlayItem(selectedOverlayId);
              else if (selectedItemId) onDuplicateTimelineItem(selectedItemId);
            }}
            onDeleteSelected={() => {
              if (selectedOverlayId) {
                onRemoveOverlayItem(selectedOverlayId);
                setSelectedOverlayId(null);
              } else if (selectedItemId) {
                onDeleteTimelineItem(selectedItemId);
              }
              setMobileClipBarActive(false);
              setMobileSheet(null);
            }}
          />
        </div>
      )}

      {/* New Sequence Modal */}
      {isNewSeqOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nowa sekwencja"
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsNewSeqOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#14161A] border border-white/[0.1] rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Nowa sekwencja</h2>
              <button
                type="button"
                onClick={() => setIsNewSeqOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white cursor-pointer"
                aria-label="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <input
                type="text"
                value={newSeqName}
                onChange={(e) => setNewSeqName(e.target.value)}
                placeholder="np. Wersja skrócona"
                className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
              />
              <select
                value={newSeqAspect}
                onChange={(e) => setNewSeqAspect(e.target.value as AspectRatioMode)}
                className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
              >
                <option value="16:9">16:9 (Poziomo)</option>
                <option value="9:16">9:16 (Pionowo / Reels)</option>
                <option value="1:1">1:1 (Kwadrat)</option>
                <option value="4:3">4:3 (Klasyczny)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                onCreateSequence(newSeqName, newSeqAspect);
                setNewSeqName('');
                setIsNewSeqOpen(false);
                toast.showSuccess('Utworzono nową sekwencję.');
              }}
              className="w-full h-10 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold cursor-pointer"
            >
              Utwórz sekwencję
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
