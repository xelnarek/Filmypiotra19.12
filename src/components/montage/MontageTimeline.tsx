import React from 'react';
import {
  Scissors,
  Copy,
  Trash2,
  Plus,
  ZoomIn,
  ZoomOut,
  Music,
  Mic,
  Type,
  Smartphone,
  ArrowLeftToLine,
  ArrowRightToLine,
  Blend,
  Wand2,
  Layers,
  Zap,
  Magnet
} from 'lucide-react';
import type {
  AspectRatioMode,
  AudioTrackItem,
  MediaClip,
  OverlayItem,
  ProjectState,
  TextLayer,
  TimelineItem
} from '../../types/project';
import {
  formatTimeSimple,
  type AudioTrackEditMode,
  type SubtitleEditMode,
  type TimelineTrimEdge
} from '../../core/timelineEngine';
import { sliceWaveformPeaksForRange, type BpmBeatGrid } from '../../core/audioAnalyzer';
import { getOrCreateSfxWavUrl } from '../../core/sfxLibrary';

interface MontageTimelineProps {
  project: ProjectState;
  clipMap: Map<string, MediaClip>;
  displayItems: TimelineItem[];
  displayOverlays: OverlayItem[];
  displayDuration: number;
  displayCurrentTime: number;
  displayAudioTracks: AudioTrackItem[];
  displaySubtitles: TextLayer[];
  selectedItemId: string | null;
  selectedOverlayId: string | null;
  timelineZoom: number;
  trackMinWidthPx: number;
  timeRulerTicks: number[];
  isScrubbingRuler: boolean;
  draggedIdx: number | null;
  dragOverIdx: number | null;
  videoTrackRef: React.RefObject<HTMLDivElement | null>;
  overlayTrackRef: React.RefObject<HTMLDivElement | null>;
  subtitleTrackRef: React.RefObject<HTMLDivElement | null>;
  audioTrackLaneRef: React.RefObject<HTMLDivElement | null>;
  aspectMode: AspectRatioMode;
  targetFps: number;
  onZoomChange: (zoom: number) => void;
  onSelectItem: (id: string, seekStart?: number) => void;
  onSelectOverlay: (id: string, seekStart?: number) => void;
  onSeekPointer: (clientX: number, rect: DOMRect) => void;
  onSetScrubbing: (scrubbing: boolean) => void;
  onSplitAtPlayhead: () => void;
  onTrimStartToPlayhead: () => void;
  onTrimEndToPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onImportClick: () => void;
  onOpenSmartMontage?: () => void;
  onChangeAspectRatio: (ratio: AspectRatioMode) => void;
  onSwitchSequence: (seqId: string) => void;
  onOpenNewSequence: () => void;
  onDuplicateAsReels: () => void;
  onDeleteSequence: (seqId: string) => void;
  onOpenOverlaysTab: () => void;
  onOpenSubtitlesTab: () => void;
  onOpenAudioTab: () => void;
  onSetDraggedIdx: (idx: number | null) => void;
  onSetDragOverIdx: (idx: number | null) => void;
  onDropReorder: (from: number, to: number) => void;
  onBeginTrim: (e: React.PointerEvent<HTMLDivElement>, item: TimelineItem, clip: MediaClip, edge: TimelineTrimEdge) => void;
  onPreviewTrim: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFinishTrim: (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => void;
  onNudgeTrim: (e: React.KeyboardEvent<HTMLDivElement>, item: TimelineItem, clip: MediaClip, edge: TimelineTrimEdge) => void;
  onBeginOverlay: (e: React.PointerEvent<HTMLDivElement>, overlay: OverlayItem, mode: SubtitleEditMode) => void;
  onPreviewOverlay: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFinishOverlay: (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => void;
  onNudgeOverlay: (e: React.KeyboardEvent<HTMLDivElement>, overlay: OverlayItem, mode: SubtitleEditMode) => void;
  onBeginSubtitle: (e: React.PointerEvent<HTMLDivElement>, layer: TextLayer, mode: SubtitleEditMode) => void;
  onPreviewSubtitle: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFinishSubtitle: (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => void;
  onNudgeSubtitle: (e: React.KeyboardEvent<HTMLDivElement>, layer: TextLayer, mode: SubtitleEditMode) => void;
  onBeginAudio: (e: React.PointerEvent<HTMLDivElement>, track: AudioTrackItem, mode: AudioTrackEditMode) => void;
  onPreviewAudio: (e: React.PointerEvent<HTMLDivElement>) => void;
  onFinishAudio: (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => void;
  onNudgeAudio: (e: React.KeyboardEvent<HTMLDivElement>, track: AudioTrackItem, mode: AudioTrackEditMode) => void;
  onSeekTime: (timeSec: number) => void;
  isTrimmingItemId: string | null;
  activeOverlayId: string | null;
  activeSubtitleId: string | null;
  waveformPeaksByUrl?: Record<string, number[]>;
  bpmGrid?: BpmBeatGrid | null;
  beatSnapEnabled?: boolean;
  onToggleBeatSnap?: () => void;
}

export function MontageTimeline({
  project,
  clipMap,
  displayItems,
  displayOverlays,
  displayDuration,
  displayCurrentTime,
  displayAudioTracks,
  displaySubtitles,
  selectedItemId,
  selectedOverlayId,
  timelineZoom,
  trackMinWidthPx,
  timeRulerTicks,
  isScrubbingRuler,
  draggedIdx,
  dragOverIdx,
  videoTrackRef,
  overlayTrackRef,
  subtitleTrackRef,
  audioTrackLaneRef,
  aspectMode,
  targetFps,
  onZoomChange,
  onSelectItem,
  onSelectOverlay,
  onSeekPointer,
  onSetScrubbing,
  onSplitAtPlayhead,
  onTrimStartToPlayhead,
  onTrimEndToPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onImportClick,
  onOpenSmartMontage,
  onChangeAspectRatio,
  onSwitchSequence,
  onOpenNewSequence,
  onDuplicateAsReels,
  onDeleteSequence,
  onOpenOverlaysTab,
  onOpenSubtitlesTab,
  onOpenAudioTab,
  onSetDraggedIdx,
  onSetDragOverIdx,
  onDropReorder,
  onBeginTrim,
  onPreviewTrim,
  onFinishTrim,
  onNudgeTrim,
  onBeginOverlay,
  onPreviewOverlay,
  onFinishOverlay,
  onNudgeOverlay,
  onBeginSubtitle,
  onPreviewSubtitle,
  onFinishSubtitle,
  onNudgeSubtitle,
  onBeginAudio,
  onPreviewAudio,
  onFinishAudio,
  onNudgeAudio,
  onSeekTime,
  isTrimmingItemId,
  activeOverlayId,
  activeSubtitleId,
  waveformPeaksByUrl = {},
  bpmGrid = null,
  beatSnapEnabled = true,
  onToggleBeatSnap
}: MontageTimelineProps) {
  const playheadPct = displayDuration > 0 ? Math.min(100, (displayCurrentTime / displayDuration) * 100) : 0;
  const hasSelected = Boolean(selectedItemId);
  const hasSelectedAny = Boolean(selectedItemId || selectedOverlayId);
  const canDeleteSeq = project.sequences.length > 1;

  const timelineScaleDuration = Math.max(
    displayDuration,
    ...displayOverlays.map((ov) => ov.timelineStart + ov.duration),
    ...displayAudioTracks.map((tr) => tr.timelineStart + tr.duration),
    ...displaySubtitles.map((sub) => sub.timelineStart + sub.duration),
    displayDuration > 0 ? 0 : 10
  );

  // Assign overlapping V2 overlays to compact non-overlapping horizontal sub-lanes
  const overlayLanes: OverlayItem[][] = [];
  const sortedOverlays = [...displayOverlays].sort((a, b) => a.timelineStart - b.timelineStart);
  for (const ov of sortedOverlays) {
    let placed = false;
    for (const lane of overlayLanes) {
      const last = lane[lane.length - 1];
      if (last.timelineStart + last.duration <= ov.timelineStart + 0.01) {
        lane.push(ov);
        placed = true;
        break;
      }
    }
    if (!placed) overlayLanes.push([ov]);
  }
  const overlayLaneCount = Math.max(1, overlayLanes.length);

  return (
    <section
      aria-label="Oś czasu montażu"
      className="studio-card shrink-0 bg-[#13151A] border border-white/[0.08] rounded-2xl p-2 sm:p-2.5 space-y-2"
    >
      {/* Top Timeline Toolbar: Row 1 Sequences + Aspect | Row 2 Segment Actions + Zoom */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
        {/* Sequences + Aspect */}
        <div className="flex items-center gap-1.5 min-w-0">
          <select
            value={project.activeSequenceId}
            onChange={(e) => onSwitchSequence(e.target.value)}
            aria-label="Aktywna sekwencja"
            className="toolbar-select h-8 pl-2.5 pr-7 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs font-medium text-[#F5F7FA] max-w-[165px] min-w-0 flex-1 sm:flex-initial focus:border-[#00C2CB] focus:outline-none cursor-pointer"
          >
            {project.sequences.map((seq) => (
              <option key={seq.id} value={seq.id}>
                {seq.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenNewSequence}
            title="Nowa sekwencja"
            aria-label="Nowa sekwencja"
            className="h-8 px-2.5 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span className="hidden sm:inline">Nowa</span>
          </button>

          {aspectMode !== '9:16' && displayItems.length > 0 && (
            <button
              type="button"
              onClick={onDuplicateAsReels}
              title="Sklonuj aktywną sekwencję do pionowego formatu 9:16"
              className="h-8 px-2.5 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#2DD4DF] text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>9:16</span>
            </button>
          )}

          {canDeleteSeq && (
            <button
              type="button"
              onClick={() => onDeleteSequence(project.activeSequenceId)}
              title="Usuń bieżącą sekwencję"
              aria-label="Usuń bieżącą sekwencję"
              className="h-8 w-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          <select
            value={aspectMode}
            onChange={(e) => onChangeAspectRatio(e.target.value as AspectRatioMode)}
            aria-label="Proporcje kadru"
            className="toolbar-select h-8 pl-2 pr-6 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs font-mono tabular-nums text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none cursor-pointer shrink-0"
          >
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
            <option value="4:3">4:3</option>
          </select>

          <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-[#7B8696] pl-1 whitespace-nowrap">
            {targetFps} FPS
          </span>

          {bpmGrid && onToggleBeatSnap && (
            <button
              type="button"
              onClick={onToggleBeatSnap}
              aria-pressed={beatSnapEnabled}
              title={
                beatSnapEnabled
                  ? `Przyciąganie do rytmu ${bpmGrid.bpm} BPM włączone`
                  : `Przyciąganie do rytmu ${bpmGrid.bpm} BPM wyłączone`
              }
              className={`h-8 px-2 rounded-lg border text-[11px] font-mono tabular-nums flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                beatSnapEnabled
                  ? 'bg-[#00C2CB]/15 border-[#00C2CB]/45 text-[#2DD4DF] font-semibold'
                  : 'bg-[#0B0C0E] border-white/[0.1] text-[#8E99AA] hover:text-white'
              }`}
            >
              <Magnet className="w-3 h-3 shrink-0" />
              <span>{bpmGrid.bpm} BPM</span>
            </button>
          )}
        </div>

        {/* Segment Actions + Zoom */}
        <div className="flex items-center justify-between lg:justify-end gap-1.5 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSplitAtPlayhead}
              disabled={!hasSelected}
              title="Rozdziel klip w miejscu kursora (S)"
              aria-label="Rozdziel klip"
              className="h-8 px-2.5 rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Scissors className="w-3.5 h-3.5 text-[#00C2CB]" />
              <span>Rozdziel</span>
            </button>

            <button
              type="button"
              onClick={onTrimStartToPlayhead}
              disabled={!hasSelected}
              title="Przytnij początek do kursora (Q)"
              aria-label="Przytnij początek do kursora"
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] cursor-pointer transition-colors"
            >
              <ArrowLeftToLine className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onTrimEndToPlayhead}
              disabled={!hasSelected}
              title="Przytnij koniec do kursora (W)"
              aria-label="Przytnij koniec do kursora"
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] cursor-pointer transition-colors"
            >
              <ArrowRightToLine className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onDuplicateSelected}
              disabled={!hasSelectedAny}
              title="Duplikuj zaznaczony element (Ctrl+D)"
              aria-label="Duplikuj klip"
              className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] cursor-pointer transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onDeleteSelected}
              disabled={!hasSelectedAny}
              title="Usuń zaznaczony element (Delete)"
              aria-label="Usuń klip"
              className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#1D2026] hover:bg-rose-500/20 disabled:opacity-35 text-[#A9B3C1] hover:text-rose-300 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {onOpenSmartMontage && (
              <button
                type="button"
                onClick={onOpenSmartMontage}
                title="Inteligentny Montażysta AI"
                className="hidden lg:flex h-8 px-2.5 rounded-lg bg-[#1D2026] hover:bg-[#262A32] border border-[#00C2CB]/35 text-[#2DD4DF] text-xs font-semibold items-center gap-1 active:scale-95 cursor-pointer whitespace-nowrap transition-all"
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                <span>Auto AI</span>
              </button>
            )}

            <button
              type="button"
              onClick={onImportClick}
              title="Dodaj plik na oś czasu"
              className="h-8 px-2.5 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Plik</span>
            </button>

            <div className="hidden md:flex items-center bg-[#0B0C0E] border border-white/[0.1] rounded-lg px-0.5">
              <button
                type="button"
                onClick={() => onZoomChange(Math.max(100, timelineZoom - 25))}
                aria-label="Oddal oś czasu"
                className="w-7 h-7 flex items-center justify-center text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-[#F5F7FA] w-10 text-center">
                {timelineZoom}%
              </span>
              <button
                type="button"
                onClick={() => onZoomChange(Math.min(250, timelineZoom + 25))}
                aria-label="Powiększ oś czasu"
                className="w-7 h-7 flex items-center justify-center text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Track Area with pinned Desktop Track Label Rail */}
      <div className="flex items-stretch gap-1.5 min-w-0">
        {/* Desktop Track Labels (pinned while tracks scroll horizontally) */}
        <div
          aria-hidden="true"
          className="hidden sm:flex flex-col gap-1.5 w-8 shrink-0 select-none pb-1"
        >
          {displayDuration > 0 && <div className="h-6" />}
          <div className="flex flex-col gap-1">
            {Array.from({ length: overlayLaneCount }).map((_, idx) => (
              <div
                key={`v2_rail_${idx}`}
                className="h-8 rounded-md bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-center text-[10px] font-mono font-semibold text-[#2DD4DF]"
              >
                {overlayLaneCount > 1 ? `V2.${idx + 1}` : 'V2'}
              </div>
            ))}
          </div>
          <div className="h-[72px] rounded-md bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-center text-[10px] font-mono font-semibold text-[#A9B3C1]">
            V1
          </div>
          <div className="h-8 rounded-md bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-center text-[10px] font-mono font-semibold text-indigo-300">
            T1
          </div>
          <div className="flex flex-col gap-1">
            {displayAudioTracks.length === 0 ? (
              <div className="h-8 rounded-md bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-center text-[10px] font-mono font-semibold text-emerald-300">
                A1
              </div>
            ) : (
              displayAudioTracks.map((track, idx) => (
                <div
                  key={track.id}
                  className={`h-8 rounded-md bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-center text-[10px] font-mono font-semibold ${
                    track.trackType === 'voiceover'
                      ? 'text-[#2DD4DF]'
                      : track.trackType === 'sfx'
                        ? 'text-violet-300'
                        : 'text-emerald-300'
                  }`}
                >
                  {track.trackType === 'sfx' ? 'SFX' : `A${idx + 1}`}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Scrollable Tracks */}
        <div className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden custom-scrollbar pb-1 space-y-1.5 select-none">
          {/* Time Ruler */}
          {displayDuration > 0 && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Kursor czasu na osi montażu"
              aria-valuemin={0}
              aria-valuemax={Number(displayDuration.toFixed(2))}
              aria-valuenow={Number(displayCurrentTime.toFixed(2))}
              style={{ width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                onSetScrubbing(true);
                onSeekPointer(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerMove={(e) => {
                if (!isScrubbingRuler) return;
                onSeekPointer(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerUp={(e) => {
                if (isScrubbingRuler) {
                  e.currentTarget.releasePointerCapture?.(e.pointerId);
                  onSetScrubbing(false);
                }
              }}
              onPointerCancel={() => onSetScrubbing(false)}
              className="relative h-6 bg-[#0B0C0E] rounded-md border border-white/[0.06] cursor-ew-resize overflow-hidden touch-none"
            >
              {timeRulerTicks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${(t / displayDuration) * 100}%` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                >
                  <span
                    className={`text-[10px] font-mono tabular-nums text-[#A9B3C1] pt-0.5 leading-none ${
                      t === 0 ? 'pl-2.5' : 'pl-1'
                    }`}
                  >
                    {formatTimeSimple(t)}
                  </span>
                  <span className="w-px h-1.5 bg-white/20" />
                </div>
              ))}
              {bpmGrid &&
                bpmGrid.beats.map((bt) => {
                  const isBar = bpmGrid.bars.includes(bt);
                  return (
                    <div
                      key={`ruler_bpm_${bt}`}
                      aria-hidden="true"
                      style={{ left: `${(bt / displayDuration) * 100}%` }}
                      className={`absolute bottom-0 w-px pointer-events-none ${
                        isBar ? 'h-2.5 bg-emerald-400/75' : 'h-1.5 bg-emerald-400/30'
                      }`}
                    />
                  );
                })}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#00C2CB] pointer-events-none z-10"
                style={{ left: `${playheadPct}%` }}
              >
                <span className="block w-3 h-2.5 -ml-[5px] bg-[#00C2CB] rounded-b-sm" />
              </div>
            </div>
          )}

          {/* Track V2: PiP, B-roll, Lower-Thirds & Stickers */}
          <div
            ref={overlayTrackRef}
            data-testid="overlay-timeline-track"
            style={
              displayItems.length > 0 || displayOverlays.length > 0
                ? { width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }
                : { width: '100%' }
            }
            className="space-y-1 relative"
          >
            {displayOverlays.length === 0 ? (
              <div className="h-8 relative rounded-lg bg-[#0B0C0E] border border-white/[0.06] overflow-hidden flex items-center">
                <button
                  type="button"
                  onClick={onOpenOverlaysTab}
                  className="w-full h-full px-2.5 flex items-center gap-1.5 text-[11px] text-[#A9B3C1] hover:text-white cursor-pointer truncate"
                >
                  <Layers className="w-3 h-3 text-[#2DD4DF] shrink-0" />
                  <span className="truncate">
                    Warstwa V2 — dodaj PiP, B-roll, napis dolny lub naklejkę
                  </span>
                </button>
              </div>
            ) : (
              overlayLanes.map((lane, laneIdx) => (
                <div
                  key={`v2_lane_${laneIdx}`}
                  className="h-8 relative rounded-lg bg-[#0B0C0E] border border-white/[0.06] overflow-hidden"
                >
                  {lane.map((ov) => {
                    const leftPct = (ov.timelineStart / timelineScaleDuration) * 100;
                    const widthPct = (ov.duration / timelineScaleDuration) * 100;
                    const isSelectedOv = selectedOverlayId === ov.id || activeOverlayId === ov.id;
                    const maxStart = Math.max(0, timelineScaleDuration - ov.duration);
                    const maxDur = Math.max(0.4, timelineScaleDuration - ov.timelineStart);

                    return (
                      <div
                        key={ov.id}
                        style={{ left: `${leftPct}%`, width: `max(${widthPct}%, 72px)` }}
                        title={`${ov.name} (${formatTimeSimple(ov.timelineStart)} – ${formatTimeSimple(ov.timelineStart + ov.duration)})`}
                        className={`absolute inset-y-0.5 rounded bg-[#14333C] border transition-colors overflow-hidden ${
                          isSelectedOv
                            ? 'border-[#00C2CB] ring-1 ring-[#00C2CB]/70 z-10'
                            : 'border-[#00C2CB]/40 hover:border-[#2DD4DF]'
                        }`}
                      >
                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label={`Przytnij początek nakładki ${ov.name}`}
                          aria-valuemin={0}
                          aria-valuemax={ov.timelineStart + ov.duration - 0.4}
                          aria-valuenow={ov.timelineStart}
                          onPointerDown={(event) => onBeginOverlay(event, ov, 'trim-start')}
                          onPointerMove={onPreviewOverlay}
                          onPointerUp={(event) => onFinishOverlay(event, true)}
                          onPointerCancel={(event) => onFinishOverlay(event, false)}
                          onLostPointerCapture={(event) => {
                            if (activeOverlayId === ov.id) onFinishOverlay(event, false);
                          }}
                          onKeyDown={(event) => onNudgeOverlay(event, ov, 'trim-start')}
                          onClick={(event) => event.stopPropagation()}
                          className="absolute inset-y-0 left-0 w-3 z-20 cursor-ew-resize touch-none flex items-center justify-center"
                        >
                          <span className="w-0.5 h-3.5 rounded-full bg-[#2DD4DF]/75" />
                        </div>

                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label={`Przesuń nakładkę ${ov.name}`}
                          aria-valuemin={0}
                          aria-valuemax={maxStart}
                          aria-valuenow={ov.timelineStart}
                          onPointerDown={(event) => onBeginOverlay(event, ov, 'move')}
                          onPointerMove={onPreviewOverlay}
                          onPointerUp={(event) => onFinishOverlay(event, true)}
                          onPointerCancel={(event) => onFinishOverlay(event, false)}
                          onLostPointerCapture={(event) => {
                            if (activeOverlayId === ov.id) onFinishOverlay(event, false);
                          }}
                          onKeyDown={(event) => onNudgeOverlay(event, ov, 'move')}
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelectOverlay(ov.id, ov.timelineStart);
                          }}
                          className="absolute inset-y-0 left-3 right-3 flex items-center px-1 cursor-grab active:cursor-grabbing touch-none overflow-hidden"
                        >
                          <span className="text-[10px] font-medium text-cyan-100 truncate select-none pointer-events-none">
                            {ov.name}
                          </span>
                        </div>

                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label={`Przytnij koniec nakładki ${ov.name}`}
                          aria-valuemin={0.4}
                          aria-valuemax={maxDur}
                          aria-valuenow={ov.duration}
                          onPointerDown={(event) => onBeginOverlay(event, ov, 'trim-end')}
                          onPointerMove={onPreviewOverlay}
                          onPointerUp={(event) => onFinishOverlay(event, true)}
                          onPointerCancel={(event) => onFinishOverlay(event, false)}
                          onLostPointerCapture={(event) => {
                            if (activeOverlayId === ov.id) onFinishOverlay(event, false);
                          }}
                          onKeyDown={(event) => onNudgeOverlay(event, ov, 'trim-end')}
                          onClick={(event) => event.stopPropagation()}
                          className="absolute inset-y-0 right-0 w-3 z-20 cursor-ew-resize touch-none flex items-center justify-center"
                        >
                          <span className="w-0.5 h-3.5 rounded-full bg-[#2DD4DF]/75" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
            {displayDuration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#00C2CB] pointer-events-none z-20"
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>

          {/* Track V1: Video & Images (Steel Blue semantic lane) */}
          <div
            data-testid="video-timeline-track"
            ref={videoTrackRef}
            style={
              displayItems.length > 0
                ? { width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }
                : { width: '100%' }
            }
            onClick={(e) => onSeekPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onTouchStart={(e) => {
              if (e.touches[0]) onSeekPointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }}
            onTouchMove={(e) => {
              if (e.touches[0]) onSeekPointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }}
            className="relative h-16 sm:h-[72px] bg-[#0B0C0E] rounded-lg border border-white/[0.08] overflow-hidden flex cursor-pointer touch-none"
          >
            {displayItems.length === 0 ? (
              <div className="w-full h-full px-3 flex items-center justify-center text-center text-xs text-[#7B8696] truncate">
                Brak ujęć — dodaj plik powyżej
              </div>
            ) : (
              displayItems.map((item, idx) => {
                const clip = clipMap.get(item.clipId);
                const widthPct =
                  displayDuration > 0 ? (item.duration / displayDuration) * 100 : 100 / displayItems.length;
                const isSelected = item.id === selectedItemId;
                const isTrimming = isTrimmingItemId === item.id;
                const trimEdges: TimelineTrimEdge[] =
                  clip?.type === 'video' ? ['start', 'end'] : clip?.type === 'image' ? ['end'] : [];
                const hasLeftHandle = trimEdges.includes('start');
                const hasRightHandle = trimEdges.includes('end');
                const hasTransition = item.transitionIn !== 'cut' || item.transitionOut !== 'cut';

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      onSetDraggedIdx(idx);
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIdx !== idx) onSetDragOverIdx(idx);
                    }}
                    onDragLeave={() => onSetDragOverIdx(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const from = Number(e.dataTransfer.getData('text/plain'));
                      onSetDraggedIdx(null);
                      onSetDragOverIdx(null);
                      if (!Number.isNaN(from) && from !== idx) {
                        onDropReorder(from, idx);
                      }
                    }}
                    style={{ width: `${widthPct}%`, minWidth: '78px' }}
                    className={`h-full shrink-0 relative border-r border-[#0B0C0E] overflow-hidden transition-colors ${
                      draggedIdx === idx ? 'opacity-40' : ''
                    } ${
                      dragOverIdx === idx ? 'ring-2 ring-inset ring-emerald-400' : ''
                    } ${
                      isSelected
                        ? 'ring-2 ring-inset ring-[#00C2CB] z-10 bg-[#2C3E50]'
                        : 'bg-[#2C3E50]/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectItem(item.id, item.timelineStart);
                      }}
                      className={`absolute inset-0 w-full h-full text-left py-1.5 flex flex-col justify-between overflow-hidden cursor-grab active:cursor-grabbing ${
                        hasLeftHandle ? 'pl-4' : 'pl-2'
                      } ${hasRightHandle ? 'pr-4' : 'pr-2'}`}
                      aria-label={`Ujęcie ${idx + 1}: ${clip?.name || 'Ujęcie'}, ${formatTimeSimple(item.duration)}`}
                    >
                      {clip?.thumbnailUrl && (
                        <div
                          className={`absolute inset-0 bg-cover ${
                            clip.orientation === 'portrait' ? 'bg-[position:50%_30%]' : 'bg-center'
                          } opacity-45 pointer-events-none`}
                          style={{ backgroundImage: `url(${clip.thumbnailUrl})` }}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/30 to-black/62 pointer-events-none" />

                      {clip?.type === 'video' &&
                        clip.hasAudio &&
                        !item.muted &&
                        clip.objectUrl &&
                        waveformPeaksByUrl[clip.objectUrl]?.length > 0 && (() => {
                          const totalClipDur = Math.max(0.2, clip.duration || item.sourceEnd || 1);
                          const startRatio = Math.max(0, Math.min(0.98, item.sourceStart / totalClipDur));
                          const endRatio = Math.max(startRatio + 0.02, Math.min(1, item.sourceEnd / totalClipDur));
                          const clipPeaks = sliceWaveformPeaksForRange(
                            waveformPeaksByUrl[clip.objectUrl],
                            startRatio,
                            endRatio,
                            44
                          );
                          return (
                            <svg
                              aria-hidden="true"
                              viewBox={`0 0 ${clipPeaks.length} 24`}
                              preserveAspectRatio="none"
                              className="absolute bottom-0 inset-x-0 h-[42%] w-full pointer-events-none opacity-65"
                            >
                              {clipPeaks.map((amp, pIdx) => {
                                const h = Math.max(2, amp * 22);
                                return (
                                  <rect
                                    key={pIdx}
                                    x={pIdx + 0.15}
                                    y={24 - h}
                                    width={0.7}
                                    height={h}
                                    rx={0.2}
                                    fill="#2DD4DF"
                                    fillOpacity={0.55}
                                  />
                                );
                              })}
                            </svg>
                          );
                        })()}

                      <div className="relative z-10 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                        <span className="text-white font-semibold flex items-center gap-1">
                          <span>#{idx + 1}</span>
                          {hasTransition && (
                            <Blend
                              className="w-2.5 h-2.5 text-[#2DD4DF] shrink-0"
                              aria-label="Ma przejście"
                            />
                          )}
                        </span>
                        <span className="text-[#2DD4DF] font-semibold shrink-0">
                          {formatTimeSimple(item.duration)}
                        </span>
                      </div>

                      <p className="relative z-10 text-[11px] font-medium text-white truncate">
                        {clip?.name || 'Ujęcie'}
                      </p>
                    </button>

                    {/* Touch-friendly trim handles safely inset from label text */}
                    {clip &&
                      trimEdges.map((edge) => (
                        <div
                          key={edge}
                          role="slider"
                          tabIndex={0}
                          aria-label={`Przytnij ${edge === 'start' ? 'początek' : 'koniec'} klipu ${clip.name}`}
                          aria-valuemin={0}
                          aria-valuemax={clip.type === 'image' ? 20 : clip.duration}
                          aria-valuenow={edge === 'start' ? item.sourceStart : item.sourceEnd}
                          title={`Przeciągnij, aby przyciąć ${edge === 'start' ? 'początek' : 'koniec'}`}
                          onPointerDown={(event) => onBeginTrim(event, item, clip, edge)}
                          onPointerMove={onPreviewTrim}
                          onPointerUp={(event) => onFinishTrim(event, true)}
                          onPointerCancel={(event) => onFinishTrim(event, false)}
                          onLostPointerCapture={(event) => {
                            if (isTrimming) onFinishTrim(event, false);
                          }}
                          onKeyDown={(event) => onNudgeTrim(event, item, clip, edge)}
                          onClick={(event) => event.stopPropagation()}
                          className={`absolute top-0 bottom-0 z-30 w-4 cursor-ew-resize touch-none flex items-center justify-center ${
                            edge === 'start' ? 'left-0' : 'right-0'
                          }`}
                        >
                          <span
                            className={`w-1 h-7 rounded-full transition-colors ${
                              isTrimming || isSelected ? 'bg-[#00C2CB]' : 'bg-white/35 hover:bg-[#00C2CB]'
                            }`}
                          />
                        </div>
                      ))}
                  </div>
                );
              })
            )}

            {displayDuration > 0 && bpmGrid &&
              bpmGrid.bars.map((bt) => (
                <div
                  key={`v1_bpm_${bt}`}
                  aria-hidden="true"
                  style={{ left: `${(bt / displayDuration) * 100}%` }}
                  className="absolute top-0 bottom-0 w-px bg-emerald-400/20 pointer-events-none z-10"
                />
              ))}

            {displayDuration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#00C2CB] pointer-events-none z-20"
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>

          {/* Track T1: Interactive Subtitles Lane (move + trim start/end) */}
          <div
            ref={subtitleTrackRef}
            data-testid="subtitle-timeline-track"
            style={
              displayItems.length > 0 || displaySubtitles.length > 0
                ? { width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }
                : { width: '100%' }
            }
            className="h-8 relative rounded-lg bg-[#0B0C0E] border border-white/[0.06] overflow-hidden flex items-center"
          >
            {displaySubtitles.length === 0 ? (
              <button
                type="button"
                onClick={onOpenSubtitlesTab}
                className="w-full h-full px-2.5 flex items-center gap-1.5 text-[11px] text-[#A9B3C1] hover:text-white cursor-pointer truncate"
              >
                <Type className="w-3 h-3 text-indigo-300 shrink-0" />
                <span className="truncate">Napisy (T1) — dodaj ręcznie lub z dźwięku</span>
              </button>
            ) : (
              displaySubtitles.map((sub) => {
                const leftPct = displayDuration > 0 ? (sub.timelineStart / displayDuration) * 100 : 0;
                const widthPct = displayDuration > 0 ? (sub.duration / displayDuration) * 100 : 12;
                const isEditingSub = activeSubtitleId === sub.id;
                const maxStart = Math.max(0, displayDuration - sub.duration);
                const maxDur = Math.max(0.4, displayDuration - sub.timelineStart);
                return (
                  <div
                    key={sub.id}
                    style={{ left: `${leftPct}%`, width: `max(${widthPct}%, 52px)` }}
                    title={`${sub.text} (${formatTimeSimple(sub.timelineStart)} – ${formatTimeSimple(sub.timelineStart + sub.duration)})`}
                    className={`absolute inset-y-0.5 rounded bg-[#262B47] border transition-colors overflow-hidden ${
                      isEditingSub
                        ? 'border-[#00C2CB] ring-1 ring-[#00C2CB]/60 z-10'
                        : 'border-indigo-400/45 hover:border-indigo-300'
                    }`}
                  >
                    {/* Left trim handle */}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`Przytnij początek napisu: ${sub.text}`}
                      aria-valuemin={0}
                      aria-valuemax={sub.timelineStart + sub.duration - 0.4}
                      aria-valuenow={sub.timelineStart}
                      onPointerDown={(event) => onBeginSubtitle(event, sub, 'trim-start')}
                      onPointerMove={onPreviewSubtitle}
                      onPointerUp={(event) => onFinishSubtitle(event, true)}
                      onPointerCancel={(event) => onFinishSubtitle(event, false)}
                      onLostPointerCapture={(event) => {
                        if (isEditingSub) onFinishSubtitle(event, false);
                      }}
                      onKeyDown={(event) => onNudgeSubtitle(event, sub, 'trim-start')}
                      onClick={(event) => event.stopPropagation()}
                      className="absolute inset-y-0 left-0 w-3 z-20 cursor-ew-resize touch-none flex items-center justify-center"
                    >
                      <span className="w-0.5 h-3.5 rounded-full bg-indigo-200/70" />
                    </div>

                    {/* Move handle */}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`Przesuń napis: ${sub.text}`}
                      aria-valuemin={0}
                      aria-valuemax={maxStart}
                      aria-valuenow={sub.timelineStart}
                      onPointerDown={(event) => onBeginSubtitle(event, sub, 'move')}
                      onPointerMove={onPreviewSubtitle}
                      onPointerUp={(event) => onFinishSubtitle(event, true)}
                      onPointerCancel={(event) => onFinishSubtitle(event, false)}
                      onLostPointerCapture={(event) => {
                        if (isEditingSub) onFinishSubtitle(event, false);
                      }}
                      onKeyDown={(event) => onNudgeSubtitle(event, sub, 'move')}
                      className="absolute inset-y-0 left-3 right-3 flex items-center px-0.5 cursor-grab active:cursor-grabbing touch-none overflow-hidden"
                    >
                      <span className="text-[10px] font-medium text-indigo-100 truncate select-none pointer-events-none">
                        {sub.text}
                      </span>
                    </div>

                    {/* Right trim handle */}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`Przytnij koniec napisu: ${sub.text}`}
                      aria-valuemin={0.4}
                      aria-valuemax={maxDur}
                      aria-valuenow={sub.duration}
                      onPointerDown={(event) => onBeginSubtitle(event, sub, 'trim-end')}
                      onPointerMove={onPreviewSubtitle}
                      onPointerUp={(event) => onFinishSubtitle(event, true)}
                      onPointerCancel={(event) => onFinishSubtitle(event, false)}
                      onLostPointerCapture={(event) => {
                        if (isEditingSub) onFinishSubtitle(event, false);
                      }}
                      onKeyDown={(event) => onNudgeSubtitle(event, sub, 'trim-end')}
                      onClick={(event) => event.stopPropagation()}
                      className="absolute inset-y-0 right-0 w-3 z-20 cursor-ew-resize touch-none flex items-center justify-center"
                    >
                      <span className="w-0.5 h-3.5 rounded-full bg-indigo-200/70" />
                    </div>
                  </div>
                );
              })
            )}
            {displayDuration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#00C2CB] pointer-events-none z-20"
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>

          {/* Track A1/A2: Music & Voiceover Lanes */}
          <div
            ref={audioTrackLaneRef}
            style={
              displayItems.length > 0 || displayAudioTracks.length > 0
                ? { width: `${timelineZoom}%`, minWidth: `${trackMinWidthPx}px` }
                : { width: '100%' }
            }
            className="space-y-1 relative"
          >
            {displayAudioTracks.length === 0 ? (
              <button
                type="button"
                onClick={onOpenAudioTab}
                className="w-full h-8 px-2.5 rounded-lg border border-dashed border-white/[0.12] flex items-center gap-1.5 text-[11px] text-[#A9B3C1] hover:text-white cursor-pointer"
              >
                <Music className="w-3 h-3 text-emerald-300 shrink-0" />
                <span>Audio (A1/A2) — dodaj muzykę lub nagraj lektora</span>
              </button>
            ) : (
              displayAudioTracks.map((track) => {
                const sourceDuration = track.sourceDuration || track.duration;
                const leftPct = (track.timelineStart / timelineScaleDuration) * 100;
                const widthPct = (track.duration / timelineScaleDuration) * 100;
                const maxStart = Math.max(0, timelineScaleDuration - track.duration);
                const isVoice = track.trackType === 'voiceover';
                const isSfx = track.trackType === 'sfx';

                return (
                  <div
                    key={track.id}
                    className="h-8 relative rounded-lg border border-white/[0.06] bg-[#0B0C0E] overflow-hidden"
                  >
                    <div
                      style={{ left: `${leftPct}%`, width: `max(${widthPct}%, 78px)` }}
                      className={`absolute inset-y-0 rounded-md border overflow-hidden ${
                        isVoice
                          ? 'bg-[#163644]/90 border-[#00C2CB]/45 text-cyan-100'
                          : isSfx
                            ? 'bg-violet-950/90 border-violet-400/50 text-violet-100'
                            : 'bg-[#1B4332]/90 border-emerald-400/35 text-emerald-100'
                      } ${track.muted ? 'opacity-45' : ''}`}
                    >
                      {!track.muted && (() => {
                        const url = track.objectUrl || (track.sfxId ? getOrCreateSfxWavUrl(track.sfxId) : '');
                        const peaks = url ? waveformPeaksByUrl[url] : undefined;
                        if (!peaks || peaks.length === 0) return null;
                        const srcDur = Math.max(0.2, track.sourceDuration || track.duration);
                        const ratio = Math.max(0.05, Math.min(1, track.duration / srcDur));
                        const trackPeaks = sliceWaveformPeaksForRange(peaks, 0, ratio, 56);
                        const waveColor = isVoice ? '#2DD4DF' : isSfx ? '#C4B5FD' : '#34D399';
                        return (
                          <svg
                            aria-hidden="true"
                            viewBox={`0 0 ${trackPeaks.length} 24`}
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none opacity-40"
                          >
                            {trackPeaks.map((amp, pIdx) => {
                              const barH = Math.max(2, amp * 20);
                              return (
                                <rect
                                  key={pIdx}
                                  x={pIdx + 0.15}
                                  y={(24 - barH) / 2}
                                  width={0.68}
                                  height={barH}
                                  rx={0.2}
                                  fill={waveColor}
                                />
                              );
                            })}
                          </svg>
                        );
                      })()}

                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label={`Przesuń ścieżkę audio ${track.name}`}
                        aria-valuemin={0}
                        aria-valuemax={maxStart}
                        aria-valuenow={track.timelineStart}
                        onPointerDown={(event) => onBeginAudio(event, track, 'move')}
                        onPointerMove={onPreviewAudio}
                        onPointerUp={(event) => onFinishAudio(event, true)}
                        onPointerCancel={(event) => onFinishAudio(event, false)}
                        onLostPointerCapture={(event) => onFinishAudio(event, false)}
                        onKeyDown={(event) => onNudgeAudio(event, track, 'move')}
                        className="relative z-10 h-full pr-5 flex items-center gap-1.5 px-2 cursor-grab active:cursor-grabbing touch-none"
                      >
                        {isVoice ? (
                          <Mic className="w-3.5 h-3.5 text-[#2DD4DF] shrink-0" />
                        ) : isSfx ? (
                          <Zap className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                        ) : (
                          <Music className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                        )}
                        <span className="truncate text-[11px] font-medium drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                          {track.name}
                        </span>
                      </div>

                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label={`Przytnij koniec ${track.name}`}
                        aria-valuemin={0.5}
                        aria-valuemax={sourceDuration}
                        aria-valuenow={track.duration}
                        onPointerDown={(event) => onBeginAudio(event, track, 'trim')}
                        onPointerMove={onPreviewAudio}
                        onPointerUp={(event) => onFinishAudio(event, true)}
                        onPointerCancel={(event) => onFinishAudio(event, false)}
                        onLostPointerCapture={(event) => onFinishAudio(event, false)}
                        onKeyDown={(event) => onNudgeAudio(event, track, 'trim')}
                        className="absolute inset-y-0 right-0 w-4 cursor-ew-resize touch-none flex items-center justify-center"
                      >
                        <span className="w-1 h-4 rounded-full bg-white/40" />
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {displayDuration > 0 && bpmGrid &&
              bpmGrid.beats.map((bt) => {
                const isBar = bpmGrid.bars.includes(bt);
                return (
                  <div
                    key={`audio_bpm_${bt}`}
                    aria-hidden="true"
                    style={{ left: `${(bt / timelineScaleDuration) * 100}%` }}
                    className={`absolute top-0 bottom-0 w-px pointer-events-none z-10 ${
                      isBar ? 'bg-emerald-400/35' : 'bg-emerald-400/15'
                    }`}
                  />
                );
              })}

            {displayDuration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#00C2CB] pointer-events-none z-20"
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
