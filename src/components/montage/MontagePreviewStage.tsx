import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Film,
  RotateCcw,
  Wand2
} from 'lucide-react';
import type {
  AspectRatioMode,
  LetterboxMode,
  MediaClip,
  OverlayItem,
  TextLayer,
  TimelineItem
} from '../../types/project';
import {
  computeItemFrameTransform,
  computeKaraokeWordIndexForLayer,
  formatTimePrecise,
  getSubtitleStylePalette,
  isWordSyncedSubtitleStyle,
  wrapSubtitleLines
} from '../../core/timelineEngine';
import {
  STICKER_PRESETS,
  computeCardAnimationState,
  computeOverlayVisualState,
  computeSubtitleAnimationState
} from '../../core/overlayTemplates';

interface MontagePreviewStageProps {
  playerBoxRef: React.RefObject<HTMLDivElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  aspectMode: AspectRatioMode;
  letterbox: LetterboxMode;
  watermarkText: string;
  vignette: number;
  activeItem?: TimelineItem;
  activeClip?: MediaClip;
  activeSourceUrl: string;
  combinedFilterCss: string;
  transitionVisual: { opacity: number; overlayColor?: string };
  activeOverlays?: OverlayItem[];
  clipMap?: Map<string, MediaClip>;
  selectedOverlayId?: string | null;
  activeSubs: TextLayer[];
  activeTitleCard: TimelineItem['titleCard'] | null;
  activeOutroCard: TimelineItem['outroCard'] | null;
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  isFullscreen: boolean;
  volume: number;
  isMuted: boolean;
  muteSourceAudio?: boolean;
  hasClips: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleFullscreen: () => void;
  onToggleMute: () => void;
  onVolumeChange: (val: number) => void;
  onImportClick: () => void;
  onOpenSmartMontage?: () => void;
  onUpdateItemFraming?: (itemId: string, updates: Partial<Pick<TimelineItem, 'panX' | 'panY'>>) => void;
  onUpdateSubtitlePosition?: (subId: string, positionY: number) => void;
  onUpdateOverlayPosition?: (overlayId: string, x: number, y: number) => void;
  onSelectOverlay?: (overlayId: string) => void;
}

const ASPECT_RATIO_NUMERIC: Record<AspectRatioMode, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
  '4:3': 4 / 3
};

interface PanDragState {
  itemId: string;
  startX: number;
  startY: number;
  basePanX: number;
  basePanY: number;
  width: number;
  height: number;
  panX: number;
  panY: number;
  moved: boolean;
}

export function MontagePreviewStage({
  playerBoxRef,
  videoRef,
  aspectMode,
  letterbox,
  watermarkText,
  vignette,
  activeItem,
  activeClip,
  activeSourceUrl,
  combinedFilterCss,
  transitionVisual,
  activeOverlays = [],
  clipMap,
  selectedOverlayId,
  activeSubs,
  activeTitleCard,
  activeOutroCard,
  currentTime,
  totalDuration,
  isPlaying,
  isFullscreen,
  volume,
  isMuted,
  muteSourceAudio = false,
  hasClips,
  onTogglePlay,
  onStop,
  onToggleFullscreen,
  onToggleMute,
  onVolumeChange,
  onImportClick,
  onOpenSmartMontage,
  onUpdateItemFraming,
  onUpdateSubtitlePosition,
  onUpdateOverlayPosition,
  onSelectOverlay
}: MontagePreviewStageProps) {
  const [panDrag, setPanDrag] = useState<PanDragState | null>(null);
  const panDragRef = useRef<PanDragState | null>(null);
  const [subDrag, setSubDrag] = useState<{
    subId: string;
    startY: number;
    basePosY: number;
    frameHeight: number;
    posY: number;
  } | null>(null);
  const subDragRef = useRef<{
    subId: string;
    startY: number;
    basePosY: number;
    frameHeight: number;
    posY: number;
  } | null>(null);
  const [ovDrag, setOvDrag] = useState<{
    overlayId: string;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    frameWidth: number;
    frameHeight: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const ovDragRef = useRef<typeof ovDrag>(null);
  const overlayVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const frameBoxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Sync V2 video overlay playback with master timeline playhead
  useEffect(() => {
    overlayVideoRefs.current.forEach((vidEl, ovId) => {
      const ov = activeOverlays.find((item) => item.id === ovId);
      if (!ov) {
        if (!vidEl.paused) vidEl.pause();
        return;
      }
      const clip = ov.clipId && clipMap ? clipMap.get(ov.clipId) : undefined;
      if (!clip || clip.type !== 'video') return;
      const elapsed = Math.max(0, currentTime - ov.timelineStart);
      const targetTime = Math.max(
        0,
        Math.min(Math.max(0, (clip.duration || 1) - 0.02), (ov.sourceStart || 0) + elapsed)
      );
      vidEl.volume = isMuted || muteSourceAudio || ov.muted
        ? 0
        : Math.min(1, volume * (ov.volume ?? 0.75));
      if (Math.abs(vidEl.currentTime - targetTime) > (isPlaying ? 0.35 : 0.08)) {
        try {
          vidEl.currentTime = targetTime;
        } catch {}
      }
      if (isPlaying && vidEl.paused) {
        void vidEl.play().catch(() => {});
      } else if (!isPlaying && !vidEl.paused) {
        vidEl.pause();
      }
    });
  }, [activeOverlays, clipMap, currentTime, isPlaying, isMuted, muteSourceAudio, volume]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const w = Math.max(0, el.clientWidth - padX);
      const h = Math.max(0, el.clientHeight - padY);
      setStageSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const targetRatio = ASPECT_RATIO_NUMERIC[aspectMode];
  const fittedFrameStyle = React.useMemo<React.CSSProperties>(() => {
    if (stageSize.width <= 0 || stageSize.height <= 0) {
      return { aspectRatio: String(targetRatio), width: '100%', maxHeight: '100%' };
    }
    const stageRatio = stageSize.width / stageSize.height;
    if (stageRatio > targetRatio) {
      const height = Math.floor(stageSize.height);
      const width = Math.floor(height * targetRatio);
      return { width: `${width}px`, height: `${height}px` };
    }
    const width = Math.floor(stageSize.width);
    const height = Math.floor(width / targetRatio);
    return { width: `${width}px`, height: `${height}px` };
  }, [stageSize.width, stageSize.height, targetRatio]);

  const fitClass =
    activeItem?.fitMode === 'fill'
      ? 'object-cover'
      : 'object-contain';

  const itemProgress = activeItem
    ? Math.max(
        0,
        Math.min(1, (currentTime - activeItem.timelineStart) / Math.max(0.1, activeItem.duration))
      )
    : 0;

  const liveActiveItem =
    panDrag && activeItem && panDrag.itemId === activeItem.id
      ? { ...activeItem, panX: panDrag.panX, panY: panDrag.panY }
      : activeItem;

  const frameTransform = computeItemFrameTransform(
    liveActiveItem,
    activeClip?.type,
    itemProgress
  );
  const transformStyle = `translate(${frameTransform.translateXPct}%, ${frameTransform.translateYPct}%) scale(${frameTransform.scale}) rotate(${activeItem?.rotation ?? 0}deg)`;
  const letterboxHeightPct = letterbox === '2.39:1' ? 12 : letterbox === '1.85:1' ? 5 : 0;

  const hasCustomPan =
    Math.abs(liveActiveItem?.panX || 0) > 0.005 || Math.abs(liveActiveItem?.panY || 0) > 0.005;
  const canDragPan = Boolean(activeItem && activeSourceUrl && onUpdateItemFraming);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canDragPan || !activeItem) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const initial: PanDragState = {
      itemId: activeItem.id,
      startX: e.clientX,
      startY: e.clientY,
      basePanX: activeItem.panX || 0,
      basePanY: activeItem.panY || 0,
      width: rect.width,
      height: rect.height,
      panX: activeItem.panX || 0,
      panY: activeItem.panY || 0,
      moved: false
    };
    panDragRef.current = initial;
    setPanDrag(initial);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const moved = drag.moved || Math.hypot(dx, dy) >= 3;
    if (!moved) return;

    const clampPan = (v: number) => Math.max(-0.5, Math.min(0.5, Math.round(v * 1000) / 1000));
    const next: PanDragState = {
      ...drag,
      panX: clampPan(drag.basePanX + dx / drag.width),
      panY: clampPan(drag.basePanY + dy / drag.height),
      moved: true
    };
    panDragRef.current = next;
    setPanDrag(next);
  };

  const finishStagePointerDrag = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = panDragRef.current;
    if (!drag) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (commit && drag.moved && onUpdateItemFraming) {
      onUpdateItemFraming(drag.itemId, { panX: drag.panX, panY: drag.panY });
    }
    panDragRef.current = null;
    setPanDrag(null);
  };

  return (
    <div
      ref={playerBoxRef}
      className="studio-card flex-1 min-h-0 flex flex-col bg-[#0B0C0E] border border-white/[0.08] rounded-2xl overflow-hidden"
    >
      {/* Video / Image Viewport */}
      <div
        ref={stageRef}
        data-testid="preview-canvas-stage"
        className="flex-1 min-h-0 relative flex items-center justify-center bg-[#07080A] p-2.5 sm:p-3 overflow-hidden"
      >
        {!hasClips && activeOverlays.length === 0 ? (
          <div className="w-full max-w-md rounded-2xl border border-dashed border-white/[0.15] bg-[#13151A]/85 px-5 py-5 sm:px-6 sm:py-9 flex flex-col items-center justify-center text-center gap-2.5 sm:gap-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="studio-icon-badge w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center">
              <Film className="w-5 h-5 sm:w-6 sm:h-6 text-[#2DD4DF]" />
            </div>
            <div className="space-y-1">
              <p className="font-display text-sm sm:text-base font-semibold text-white">
                Dodaj wideo lub zdjęcia
              </p>
              <p className="text-xs text-[#A9B3C1] leading-snug sm:leading-relaxed max-w-xs">
                Importuj pliki na oś czasu albo uruchom inteligentnego montażystę AI.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onImportClick}
                className="inline-flex items-center justify-center px-5 h-9 sm:h-10 rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#061517] text-xs font-bold active:scale-[0.97] transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
              >
                Importuj media
              </button>
              {onOpenSmartMontage && (
                <button
                  type="button"
                  onClick={onOpenSmartMontage}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-9 sm:h-10 rounded-xl bg-[#1C1F26] hover:bg-[#262A32] border border-white/[0.1] text-[#F5F7FA] text-xs font-semibold active:scale-[0.97] transition-all cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#2DD4DF]" />
                  <span>Auto-Montaż AI</span>
                </button>
              )}
            </div>
            <p className="text-[11px] font-mono text-[#7B8696]">
              MP4 · MOV · WebM · JPG · PNG · MP3
            </p>
          </div>
        ) : (
          <div
            ref={frameBoxRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={(e) => finishStagePointerDrag(e, true)}
            onPointerCancel={(e) => finishStagePointerDrag(e, false)}
            style={fittedFrameStyle}
            title={canDragPan ? 'Przeciągnij palcem lub myszą, aby przesunąć kadr' : undefined}
            className={`relative bg-[#0B0D12] overflow-hidden rounded-lg shadow-[0_12px_40px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.08] flex items-center justify-center shrink-0 ${
              canDragPan ? 'touch-none cursor-grab active:cursor-grabbing' : ''
            }`}
          >
            {!hasClips && (
              <div className="absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 pointer-events-none select-none opacity-45 px-4 text-center">
                <Film className="w-6 h-6 text-[#2DD4DF]" />
                <span className="text-xs text-[#A9B3C1]">
                  Warstwa V1 pusta — zaimportuj główne wideo lub zdjęcie
                </span>
              </div>
            )}

            {/* Blurred fill backdrop when fitMode === 'blur' */}
            {activeItem?.fitMode === 'blur' && activeSourceUrl && (
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-cover bg-center scale-110 blur-xl opacity-45"
                style={{
                  backgroundImage: `url(${activeClip?.thumbnailUrl || activeSourceUrl})`
                }}
              />
            )}

            {/* Main Video or Image Layer */}
            {hasClips && (activeClip?.type === 'image' ? (
              activeSourceUrl && (
                <img
                  src={activeSourceUrl}
                  alt={activeClip.name}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className={`relative z-10 w-full h-full ${fitClass} select-none pointer-events-none`}
                  style={{
                    filter: combinedFilterCss,
                    transform: transformStyle
                  }}
                />
              )
            ) : (
              <video
                ref={videoRef}
                playsInline
                preload="metadata"
                poster={activeClip?.thumbnailUrl || undefined}
                muted={isMuted || muteSourceAudio || Boolean(activeItem?.muted)}
                className={`relative z-10 w-full h-full ${fitClass} pointer-events-none`}
                style={{
                  filter: combinedFilterCss,
                  transform: transformStyle
                }}
              />
            ))}

            {/* Framing Crosshair & Live Coordinates While Dragging */}
            {panDrag?.moved && (
              <div
                aria-hidden="true"
                className="absolute inset-0 z-30 pointer-events-none"
              >
                <div className="absolute inset-y-0 left-1/2 w-px bg-[#00C2CB]/45" />
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#00C2CB]/45" />
                <div className="absolute bottom-2.5 left-2.5 rounded-md bg-black/80 border border-[#00C2CB]/40 px-2 py-1 font-mono tabular-nums text-[11px] text-[#2DD4DF]">
                  X {panDrag.panX >= 0 ? '+' : ''}{Math.round(panDrag.panX * 100)}% · Y{' '}
                  {panDrag.panY >= 0 ? '+' : ''}{Math.round(panDrag.panY * 100)}%
                </div>
              </div>
            )}

            {/* Quick Reset Pan Button when paused with custom framing */}
            {!isPlaying && !panDrag?.moved && hasCustomPan && activeItem && onUpdateItemFraming && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateItemFraming(activeItem.id, { panX: 0, panY: 0 });
                }}
                aria-label="Wyśrodkuj kadr"
                className="absolute top-2.5 left-2.5 z-40 h-7 px-2 rounded-md bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] font-medium text-[#2DD4DF] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Wyśrodkuj</span>
              </button>
            )}

            {/* Vignette */}
            {vignette > 0 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 z-20 pointer-events-none"
                style={{
                  background: `radial-gradient(circle, transparent 52%, rgba(0,0,0,${(vignette / 140).toFixed(2)}) 100%)`
                }}
              />
            )}

            {/* Transition Overlay */}
            {transitionVisual.overlayColor && (
              <div
                aria-hidden="true"
                className="absolute inset-0 z-25 pointer-events-none"
                style={{ background: transitionVisual.overlayColor }}
              />
            )}

            {/* Letterbox Bars */}
            {letterboxHeightPct > 0 && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute top-0 inset-x-0 bg-black z-30 pointer-events-none"
                  style={{ height: `${letterboxHeightPct}%` }}
                />
                <div
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 bg-black z-30 pointer-events-none"
                  style={{ height: `${letterboxHeightPct}%` }}
                />
              </>
            )}

            {/* V2 Overlays: PiP, B-roll, Lower-Thirds & Stickers */}
            {activeOverlays.map((ov) => {
              const rawElapsed = Math.max(0, currentTime - ov.timelineStart);
              const previewElapsed =
                !isPlaying && rawElapsed < 0.08 ? Math.min(0.45, ov.duration * 0.35) : rawElapsed;
              const visual = computeOverlayVisualState(ov, previewElapsed);
              if (visual.opacity <= 0.01) return null;
              const liveX = ovDrag?.overlayId === ov.id ? ovDrag.x : ov.x;
              const liveY = ovDrag?.overlayId === ov.id ? ovDrag.y : ov.y;
              const isSelectedOv = selectedOverlayId === ov.id;
              const ovClip = ov.clipId && clipMap ? clipMap.get(ov.clipId) : undefined;
              const ovSrc = ovClip ? ovClip.objectUrl || ovClip.thumbnailUrl : '';
              const isFullBroll = ov.kind === 'broll' && ov.widthPct >= 0.94;
              const canDragOv = Boolean(onUpdateOverlayPosition && !isFullBroll);

              const handleOvDown = (e: React.PointerEvent<HTMLDivElement>) => {
                e.stopPropagation();
                onSelectOverlay?.(ov.id);
                if (!canDragOv) return;
                const boxRect = frameBoxRef.current?.getBoundingClientRect();
                if (!boxRect || boxRect.width <= 0 || boxRect.height <= 0) return;
                const init = {
                  overlayId: ov.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  baseX: ov.x,
                  baseY: ov.y,
                  frameWidth: boxRect.width,
                  frameHeight: boxRect.height,
                  x: ov.x,
                  y: ov.y,
                  moved: false
                };
                ovDragRef.current = init;
                setOvDrag(init);
                e.currentTarget.setPointerCapture?.(e.pointerId);
              };

              const handleOvMove = (e: React.PointerEvent<HTMLDivElement>) => {
                const d = ovDragRef.current;
                if (!d || d.overlayId !== ov.id) return;
                e.stopPropagation();
                const dx = e.clientX - d.startX;
                const dy = e.clientY - d.startY;
                const moved = d.moved || Math.hypot(dx, dy) >= 3;
                if (!moved) return;
                const clampPos = (v: number) => Math.max(0.08, Math.min(0.92, Math.round(v * 1000) / 1000));
                const next = {
                  ...d,
                  x: clampPos(d.baseX + dx / d.frameWidth),
                  y: clampPos(d.baseY + dy / d.frameHeight),
                  moved: true
                };
                ovDragRef.current = next;
                setOvDrag(next);
              };

              const handleOvUp = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
                const d = ovDragRef.current;
                if (!d || d.overlayId !== ov.id) return;
                e.stopPropagation();
                e.currentTarget.releasePointerCapture?.(e.pointerId);
                if (commit && d.moved && onUpdateOverlayPosition) {
                  onUpdateOverlayPosition(ov.id, d.x, d.y);
                }
                ovDragRef.current = null;
                setOvDrag(null);
              };

              const stickerPreset =
                ov.kind === 'sticker'
                  ? STICKER_PRESETS.find((s) => s.id === ov.stickerId) || STICKER_PRESETS[0]
                  : null;

              return (
                <div
                  key={ov.id}
                  onPointerDown={handleOvDown}
                  onPointerMove={handleOvMove}
                  onPointerUp={(e) => handleOvUp(e, true)}
                  onPointerCancel={(e) => handleOvUp(e, false)}
                  title={canDragOv ? 'Przeciągnij nakładkę V2 w kadrze' : ov.name}
                  className={`absolute z-[32] select-none ${
                    canDragOv ? 'cursor-move touch-none' : 'pointer-events-none'
                  } ${
                    isSelectedOv && !isFullBroll ? 'ring-2 ring-[#00C2CB] ring-offset-1 ring-offset-black/40' : ''
                  }`}
                  style={
                    isFullBroll
                      ? {
                          inset: 0,
                          opacity: visual.opacity,
                          transform: `translate(${visual.translateXPct}%, ${visual.translateYPct}%) scale(${visual.scale})`
                        }
                      : {
                          left: `${liveX * 100}%`,
                          top: `${liveY * 100}%`,
                          width: ov.kind === 'pip' || ov.kind === 'broll' ? `${ov.widthPct * 100}%` : undefined,
                          opacity: visual.opacity,
                          transform: `translate(calc(-50% + ${visual.translateXPct}%), calc(-50% + ${visual.translateYPct}%)) scale(${visual.scale})`,
                          borderRadius: `${ov.borderRadius}px`
                        }
                  }
                >
                  {(ov.kind === 'pip' || ov.kind === 'broll') && ovClip && (
                    <div
                      className="w-full h-full overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.65)]"
                      style={{
                        borderRadius: isFullBroll ? 0 : `${ov.borderRadius}px`,
                        border:
                          !isFullBroll && ov.borderColor && ov.borderColor !== 'transparent'
                            ? `2px solid ${ov.borderColor}`
                            : 'none',
                        aspectRatio: isFullBroll
                          ? undefined
                          : `${Math.max(1, ovClip.width || 16)} / ${Math.max(1, ovClip.height || 9)}`
                      }}
                    >
                      {ovClip.type === 'image' ? (
                        <img
                          src={ovSrc}
                          alt={ov.name}
                          draggable={false}
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      ) : (
                        <video
                          ref={(el) => {
                            if (el) overlayVideoRefs.current.set(ov.id, el);
                            else overlayVideoRefs.current.delete(ov.id);
                          }}
                          src={ovSrc}
                          playsInline
                          preload="metadata"
                          muted={isMuted || Boolean(ov.muted)}
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      )}
                    </div>
                  )}

                  {ov.kind === 'lower_third' && (
                    <div
                      className={`px-3.5 py-2 shadow-[0_10px_26px_rgba(0,0,0,0.6)] border border-white/15 flex items-center gap-2.5 max-w-[290px] sm:max-w-[340px] ${
                        ov.lowerThirdVariant === 'glass_pill'
                          ? 'rounded-full bg-[#0F141C]/85 backdrop-blur-md'
                          : ov.lowerThirdVariant === 'editorial_tag'
                            ? 'rounded-lg bg-[#0B0D12]/90 border-t-2'
                            : 'rounded-lg bg-[#0C0F16]/90'
                      }`}
                      style={{
                        borderTopColor:
                          ov.lowerThirdVariant === 'editorial_tag'
                            ? ov.accentColor || '#00C2CB'
                            : undefined
                      }}
                    >
                      {ov.lowerThirdVariant !== 'glass_pill' &&
                        ov.lowerThirdVariant !== 'editorial_tag' && (
                          <span
                            className="w-1 self-stretch rounded-full shrink-0"
                            style={{ backgroundColor: ov.accentColor || '#00C2CB' }}
                          />
                        )}
                      <div className="min-w-0 text-left">
                        <p className="text-xs sm:text-sm font-bold text-white leading-tight truncate">
                          {ov.titleText || ov.name}
                        </p>
                        {ov.subtitleText && (
                          <p
                            className="text-[10.5px] sm:text-xs font-medium leading-tight truncate mt-0.5"
                            style={{
                              color:
                                ov.lowerThirdVariant === 'editorial_tag'
                                  ? '#CBD5E1'
                                  : ov.accentColor || '#00C2CB'
                            }}
                          >
                            {ov.subtitleText}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {ov.kind === 'sticker' && stickerPreset && (
                    <div
                      className="px-3 py-1.5 font-extrabold text-[11px] sm:text-xs tracking-wide uppercase flex items-center gap-1.5 shadow-[0_8px_20px_rgba(0,0,0,0.5)] whitespace-nowrap"
                      style={{
                        backgroundColor: stickerPreset.bgColor,
                        color: stickerPreset.textColor,
                        border: `1.5px solid ${ov.accentColor || stickerPreset.accentColor}`,
                        borderRadius: `${ov.borderRadius || 999}px`
                      }}
                    >
                      {stickerPreset.id === 'rec_badge' && (
                        <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                      )}
                      <span>{ov.stickerLabel || stickerPreset.label}</span>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Animated Title / Outro Card */}
            {(activeTitleCard || activeOutroCard) &&
              activeItem &&
              (() => {
                const isIntro = Boolean(activeTitleCard);
                const card = (activeTitleCard || activeOutroCard)!;
                const itemOffset = Math.max(0, currentTime - activeItem.timelineStart);
                const outroStart = Math.max(0, activeItem.duration - card.duration);
                const rawCardElapsed = isIntro ? itemOffset : Math.max(0, itemOffset - outroStart);
                const cardElapsed =
                  !isPlaying && rawCardElapsed < 0.08 ? Math.min(0.6, card.duration * 0.35) : rawCardElapsed;
                const anim = computeCardAnimationState(card, cardElapsed);
                const accent = card.accentColor || '#2DD4DF';
                const cardStyle = card.templateStyle || 'minimal';
                const rawText = card.text || '';
                const visibleText =
                  card.animation === 'typewriter'
                    ? rawText.slice(0, anim.visibleCharsCount) +
                      (anim.visibleCharsCount < rawText.length ? '|' : '')
                    : rawText;

                return (
                  <div
                    className="absolute inset-0 z-[35] flex flex-col items-center justify-center p-6 text-center pointer-events-none"
                    style={{
                      backgroundColor: card.backgroundColor || 'rgba(11, 13, 18, 0.78)',
                      opacity: anim.opacity
                    }}
                  >
                    {(cardStyle === 'neon_burst' || cardStyle === 'tiktok_hook') && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background: `radial-gradient(circle, ${accent}${cardStyle === 'tiktok_hook' ? '26' : '33'} 0%, transparent 65%)`
                        }}
                      />
                    )}
                    <div
                      className={`relative flex flex-col items-center max-w-[85%] ${
                        cardStyle === 'editorial_card'
                          ? 'px-6 py-4 rounded-xl bg-[#0F1219]/90 border border-white/15 border-l-4'
                          : cardStyle === 'glass_badge'
                            ? 'px-6 py-5 rounded-3xl bg-[#121926]/78 backdrop-blur-md border border-white/25 shadow-[0_14px_34px_rgba(0,0,0,0.45)]'
                            : ''
                      }`}
                      style={{
                        borderLeftColor: cardStyle === 'editorial_card' ? accent : undefined,
                        transform: `translateY(${anim.translateYPct}%) scale(${anim.scale})`
                      }}
                    >
                      {cardStyle === 'glass_badge' && (
                        <div
                          className="h-1 mb-3 rounded-full"
                          style={{
                            width: `${Math.round(anim.accentLineProgress * 56)}px`,
                            backgroundColor: accent
                          }}
                        />
                      )}
                      {cardStyle === 'tiktok_hook' && (
                        <span
                          className="px-2.5 py-0.5 mb-2.5 rounded-full text-[10px] font-black tracking-wider uppercase text-[#07090D]"
                          style={{ backgroundColor: accent }}
                        >
                          UWAGA
                        </span>
                      )}
                      {cardStyle === 'cinema_bar' && (
                        <div
                          className="h-0.5 mb-3 rounded-full"
                          style={{
                            width: `${Math.round(anim.accentLineProgress * 120)}px`,
                            backgroundColor: accent
                          }}
                        />
                      )}
                      <p
                        className={`font-display text-xl sm:text-3xl font-extrabold text-white tracking-tight ${
                          cardStyle === 'tiktok_hook'
                            ? '[text-shadow:_-2px_-2px_0_#000,_2px_-2px_0_#000,_-2px_2px_0_#000,_2px_2px_0_#000]'
                            : 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]'
                        }`}
                      >
                        {visibleText}
                      </p>
                      {(cardStyle === 'neon_burst' ||
                        cardStyle === 'minimal' ||
                        cardStyle === 'split_accent') && (
                        <div
                          className="h-0.5 mt-2 rounded-full"
                          style={{
                            width: `${Math.round(anim.accentLineProgress * (cardStyle === 'split_accent' ? 148 : 96))}px`,
                            backgroundColor: accent
                          }}
                        />
                      )}
                      {card.subtitle && (
                        <p
                          className="mt-2 text-xs sm:text-sm font-semibold"
                          style={{ color: cardStyle === 'tiktok_hook' ? '#F8FAFC' : accent }}
                        >
                          {card.subtitle}
                        </p>
                      )}
                      {cardStyle === 'cinema_bar' && (
                        <div
                          className="h-0.5 mt-3 rounded-full"
                          style={{
                            width: `${Math.round(anim.accentLineProgress * 120)}px`,
                            backgroundColor: accent
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })()}

            {/* Subtitles (directly draggable vertically on preview) */}
            {subDrag && (
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-1/2 h-px bg-[#00C2CB]/45 z-35 pointer-events-none"
              />
            )}
            {activeSubs.map((sub) => {
              const palette = getSubtitleStylePalette(sub.style, sub.color, sub.backgroundColor);
              const sizeRatio = Math.max(0.6, Math.min(2.2, (sub.fontSize || 22) / 22));
              const isWordSynced = isWordSyncedSubtitleStyle(sub.style);
              const rawSubElapsed = Math.max(0, currentTime - sub.timelineStart);
              const previewSubElapsed =
                !isPlaying && rawSubElapsed < 0.08
                  ? Math.min(0.45, sub.duration * 0.4)
                  : rawSubElapsed;
              const subAnim = computeSubtitleAnimationState(sub, previewSubElapsed);
              const effectiveSubText =
                sub.animation === 'typewriter' && !isWordSynced
                  ? sub.text.slice(0, subAnim.visibleCharsCount) +
                    (subAnim.visibleCharsCount < sub.text.length ? '|' : '')
                  : sub.text;
              const lines = wrapSubtitleLines(effectiveSubText, aspectMode === '9:16' ? 24 : 40);
              const livePosY = subDrag && subDrag.subId === sub.id ? subDrag.posY : sub.positionY;
              const canDragSub = Boolean(onUpdateSubtitlePosition);
              const activeWordIdx = isWordSynced
                ? computeKaraokeWordIndexForLayer(sub, currentTime)
                : -1;
              let wordCursor = 0;

              return (
                <div
                  key={sub.id}
                  style={{
                    top: `${livePosY * 100}%`,
                    opacity: subAnim.opacity
                  }}
                  className="absolute inset-x-4 -translate-y-1/2 z-40 flex justify-center pointer-events-none"
                >
                  <div
                    role={canDragSub ? 'slider' : undefined}
                    aria-label={canDragSub ? `Przeciągnij napis w pionie: ${sub.text}` : undefined}
                    aria-valuemin={canDragSub ? 10 : undefined}
                    aria-valuemax={canDragSub ? 92 : undefined}
                    aria-valuenow={canDragSub ? Math.round(livePosY * 100) : undefined}
                    onPointerDown={(e) => {
                      if (!canDragSub) return;
                      e.stopPropagation();
                      const h = frameBoxRef.current?.getBoundingClientRect().height || 300;
                      const initial = {
                        subId: sub.id,
                        startY: e.clientY,
                        basePosY: sub.positionY,
                        frameHeight: h,
                        posY: sub.positionY
                      };
                      subDragRef.current = initial;
                      setSubDrag(initial);
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      const d = subDragRef.current;
                      if (!d || d.subId !== sub.id) return;
                      e.stopPropagation();
                      const dy = (e.clientY - d.startY) / Math.max(80, d.frameHeight);
                      const nextPos = Math.max(0.1, Math.min(0.92, Math.round((d.basePosY + dy) * 1000) / 1000));
                      const updated = { ...d, posY: nextPos };
                      subDragRef.current = updated;
                      setSubDrag(updated);
                    }}
                    onPointerUp={(e) => {
                      const d = subDragRef.current;
                      if (!d || d.subId !== sub.id) return;
                      e.stopPropagation();
                      e.currentTarget.releasePointerCapture?.(e.pointerId);
                      onUpdateSubtitlePosition?.(sub.id, d.posY);
                      subDragRef.current = null;
                      setSubDrag(null);
                    }}
                    onPointerCancel={(e) => {
                      const d = subDragRef.current;
                      if (!d || d.subId !== sub.id) return;
                      e.stopPropagation();
                      e.currentTarget.releasePointerCapture?.(e.pointerId);
                      subDragRef.current = null;
                      setSubDrag(null);
                    }}
                    title={canDragSub ? 'Przeciągnij w górę lub w dół, aby ustawić wysokość napisu' : undefined}
                    className={`px-3 py-1.5 rounded-lg text-center max-w-[92%] leading-snug select-none ${
                      canDragSub ? 'pointer-events-auto cursor-ns-resize touch-none' : ''
                    } ${subDrag?.subId === sub.id ? 'ring-2 ring-[#00C2CB]' : ''}`}
                    style={{
                      fontSize: `calc(clamp(12px, 1.55vw, 19px) * ${sizeRatio.toFixed(2)})`,
                      fontWeight: palette.fontWeight,
                      color: palette.textColor,
                      backgroundColor: palette.backgroundColor,
                      textShadow: palette.textShadow,
                      border: palette.borderColor ? `1px solid ${palette.borderColor}` : 'none',
                      transform:
                        subAnim.translateYPct !== 0 || subAnim.scale !== 1
                          ? `translateY(${subAnim.translateYPct}%) scale(${subAnim.scale})`
                          : undefined
                    }}
                  >
                    {isWordSynced
                      ? lines.map((line, i) => {
                          const words = line.split(/\s+/).filter(Boolean);
                          return (
                            <div key={i} className="my-0.5">
                              {words.map((word, wi) => {
                                const idx = wordCursor++;
                                const isActive = idx === activeWordIdx;
                                const isPast = idx < activeWordIdx;

                                if (sub.style === 'youtube_block' && isActive) {
                                  return (
                                    <span
                                      key={`${i}_${wi}`}
                                      className="inline-block bg-[#FFD600] text-black font-black px-1.5 py-0.5 rounded shadow-md mx-0.5 transform scale-105"
                                      style={{ textShadow: 'none' }}
                                    >
                                      {word}
                                      {wi < words.length - 1 ? ' ' : ''}
                                    </span>
                                  );
                                }

                                if (sub.style === 'tiktok_bounce') {
                                  return (
                                    <span
                                      key={`${i}_${wi}`}
                                      className={`inline-block transition-transform duration-75 ${
                                        isActive
                                          ? 'text-[#FFE600] font-black transform scale-115 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]'
                                          : isPast
                                            ? 'text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]'
                                            : 'text-white/80'
                                      }`}
                                    >
                                      {word}
                                      {wi < words.length - 1 ? ' ' : ''}
                                    </span>
                                  );
                                }

                                if (sub.style === 'reel_glow') {
                                  return (
                                    <span
                                      key={`${i}_${wi}`}
                                      className="inline-block transition-all duration-100"
                                      style={{
                                        color: isActive
                                          ? '#00F0FF'
                                          : isPast
                                            ? '#FFFFFF'
                                            : palette.textColor,
                                        textShadow: isActive
                                          ? '0 0 10px #00F0FF, 0 0 20px rgba(0, 240, 255, 0.7)'
                                          : undefined,
                                        fontWeight: isActive ? 900 : palette.fontWeight
                                      }}
                                    >
                                      {word}
                                      {wi < words.length - 1 ? ' ' : ''}
                                    </span>
                                  );
                                }

                                return (
                                  <span
                                    key={`${i}_${wi}`}
                                    style={{
                                      color: isActive
                                        ? palette.activeWordColor
                                        : isPast
                                          ? '#FFFFFF'
                                          : palette.textColor
                                    }}
                                  >
                                    {word}
                                    {wi < words.length - 1 ? ' ' : ''}
                                  </span>
                                );
                              })}
                            </div>
                          );
                        })
                      : lines.map((line, i) => <div key={i}>{line}</div>)}
                  </div>
                </div>
              );
            })}

            {/* Watermark */}
            {watermarkText.trim() && (
              <div className="absolute top-3 right-3 z-40 text-[11px] font-medium text-white/60 pointer-events-none select-none">
                {watermarkText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transport Bar */}
      <div className="h-12 shrink-0 px-3 bg-[#14161A] border-t border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!hasClips}
            aria-label={isPlaying ? 'Pauza' : 'Odtwórz'}
            title={isPlaying ? 'Pauza (Spacja)' : 'Odtwórz (Spacja)'}
            className="w-9 h-9 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] disabled:opacity-35 text-[#071618] flex items-center justify-center cursor-pointer transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={onStop}
            disabled={!hasClips}
            aria-label="Zatrzymaj i wróć na początek"
            className="w-9 h-9 rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] flex items-center justify-center cursor-pointer transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>

        <div className="font-mono tabular-nums text-xs sm:text-sm text-[#F5F7FA] flex items-center gap-1.5">
          <span>{formatTimePrecise(currentTime)}</span>
          <span className="text-[#7E8A9B]">/</span>
          <span className="text-[#B4BECC]">{formatTimePrecise(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Włącz dźwięk podglądu' : 'Wycisz podgląd'}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={isMuted ? 0 : Math.round(volume * 100)}
            aria-label="Głośność podglądu"
            onChange={(e) => onVolumeChange(parseInt(e.target.value, 10) / 100)}
            className="hidden sm:block w-20 cursor-pointer"
          />
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Pełny ekran'}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
