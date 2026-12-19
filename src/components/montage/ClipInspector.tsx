import React, { useState } from 'react';
import {
  Sliders,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Trash2,
  Copy,
  Volume2,
  VolumeX,
  RotateCcw,
  Layers,
  X
} from 'lucide-react';
import type {
  CardTemplateStyle,
  FitMode,
  KenBurnsPreset,
  LowerThirdVariant,
  MediaClip,
  OverlayAnimation,
  OverlayItem,
  TimelineItem,
  TitleEntranceStyle,
  TransitionType
} from '../../types/project';
import {
  TITLE_CARD_TEMPLATES,
  createCardOverlayFromTemplate
} from '../../core/overlayTemplates';
import { formatTimeSimple } from '../../core/timelineEngine';

interface ClipInspectorProps {
  selectedItem: TimelineItem | null;
  selectedClip: MediaClip | null;
  selectedOverlay?: OverlayItem | null;
  selectedOverlayClip?: MediaClip | null;
  canMovePrev: boolean;
  canMoveNext: boolean;
  onUpdateItem: (id: string, updates: Partial<TimelineItem>) => void;
  onDeleteItem: (id: string) => void;
  onDuplicateItem: (id: string) => void;
  onMoveOrder: (direction: 'prev' | 'next') => void;
  onApplyDurationToAllImages: (durationSec: number) => void;
  onUpdateOverlay?: (id: string, updates: Partial<OverlayItem>) => void;
  onDeleteOverlay?: (id: string) => void;
  onDuplicateOverlay?: (id: string) => void;
  onClearSelectedOverlay?: () => void;
}

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'cut', label: 'Brak (Cięcie)' },
  { value: 'fade', label: 'Płynne wejście' },
  { value: 'dissolve', label: 'Przenikanie' },
  { value: 'dip_black', label: 'Przejście przez czerń' },
  { value: 'dip_white', label: 'Błysk bieli' },
  { value: 'light_leak', label: 'Refleks filmowy' }
];

const KEN_BURNS_OPTIONS: Array<{ value: KenBurnsPreset; label: string }> = [
  { value: 'zoom_in', label: 'Przybliżenie (Ken Burns)' },
  { value: 'zoom_out', label: 'Oddalenie' },
  { value: 'pan_left', label: 'Panorama w lewo' },
  { value: 'pan_right', label: 'Panorama w prawo' },
  { value: 'none', label: 'Bez ruchu (Statyczny)' }
];

const CARD_STYLE_OPTIONS: Array<{ value: CardTemplateStyle; label: string }> = [
  { value: 'cinema_bar', label: 'Kinowe linie' },
  { value: 'tiktok_hook', label: 'TikTok Hook' },
  { value: 'glass_badge', label: 'Szklana karta' },
  { value: 'editorial_card', label: 'Karta edytorska' },
  { value: 'split_accent', label: 'Podzielona linia' },
  { value: 'neon_burst', label: 'Dynamiczny błysk' },
  { value: 'minimal', label: 'Minimalistyczna' }
];

const CARD_ANIM_OPTIONS: Array<{ value: TitleEntranceStyle; label: string }> = [
  { value: 'zoom_fade', label: 'Zoom + wygaszenie' },
  { value: 'slide_up', label: 'Wysunięcie z dołu' },
  { value: 'pop_scale', label: 'Sprężyste powiększenie' },
  { value: 'typewriter', label: 'Pisanie literowe' },
  { value: 'fade_in', label: 'Płynne pojawienie' },
  { value: 'none', label: 'Bez animacji' }
];

const OVERLAY_ANIM_OPTIONS: Array<{ value: OverlayAnimation; label: string }> = [
  { value: 'fade', label: 'Płynne wejście' },
  { value: 'slide_up', label: 'Wysunięcie z dołu' },
  { value: 'slide_left', label: 'Wjazd z boku' },
  { value: 'pop', label: 'Sprężysty wyskok' },
  { value: 'none', label: 'Statyczna' }
];

export function ClipInspector({
  selectedItem,
  selectedClip,
  selectedOverlay,
  selectedOverlayClip,
  canMovePrev,
  canMoveNext,
  onUpdateItem,
  onDeleteItem,
  onDuplicateItem,
  onMoveOrder,
  onApplyDurationToAllImages,
  onUpdateOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onClearSelectedOverlay
}: ClipInspectorProps) {
  const [section, setSection] = useState<'basic' | 'fx'>('basic');

  if (selectedOverlay && onUpdateOverlay) {
    const kindLabel =
      selectedOverlay.kind === 'pip'
        ? 'Obraz w obrazie (PiP)'
        : selectedOverlay.kind === 'broll'
          ? 'Nakładka B-roll'
          : selectedOverlay.kind === 'lower_third'
            ? 'Napis dolny'
            : 'Naklejka';

    return (
      <div className="h-full bg-[#14161A] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
        <div className="h-11 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Layers className="w-3.5 h-3.5 text-[#00C2CB] shrink-0" />
            <span className="text-xs font-semibold text-white truncate">Warstwa V2</span>
          </div>
          {onClearSelectedOverlay && (
            <button
              type="button"
              onClick={onClearSelectedOverlay}
              title="Wróć do ustawień klipu V1"
              aria-label="Zamknij inspekcję nakładki"
              className="w-7 h-7 rounded-md flex items-center justify-center text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3.5 custom-scrollbar text-xs">
          <div className="pb-2.5 border-b border-white/[0.06]">
            <p className="font-semibold text-white truncate">{selectedOverlay.name}</p>
            <p className="text-[11px] text-[#A9B3C1] font-mono tabular-nums mt-0.5">
              {kindLabel} · {formatTimeSimple(selectedOverlay.timelineStart)} –{' '}
              {formatTimeSimple(selectedOverlay.timelineStart + selectedOverlay.duration)}
            </p>
          </div>

          {selectedOverlay.kind === 'lower_third' && (
            <div className="space-y-2">
              <label className="text-[#A9B3C1] font-medium block">Tekst belki</label>
              <input
                type="text"
                value={selectedOverlay.titleText || ''}
                onChange={(e) => onUpdateOverlay(selectedOverlay.id, { titleText: e.target.value })}
                placeholder="Imię lub tytuł"
                aria-label="Tekst główny napisu dolnego"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
              />
              <input
                type="text"
                value={selectedOverlay.subtitleText || ''}
                onChange={(e) => onUpdateOverlay(selectedOverlay.id, { subtitleText: e.target.value })}
                placeholder="Podpis / rola"
                aria-label="Podpis napisu dolnego"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'modern_bar', label: 'Belka' },
                    { id: 'glass_pill', label: 'Panel' },
                    { id: 'editorial_tag', label: 'Edytor' }
                  ] as Array<{ id: LowerThirdVariant; label: string }>
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onUpdateOverlay(selectedOverlay.id, { lowerThirdVariant: v.id })}
                    className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                      (selectedOverlay.lowerThirdVariant || 'modern_bar') === v.id
                        ? 'bg-[#00C2CB] text-[#071618] font-bold'
                        : 'bg-[#1D2026] text-[#F5F7FA] hover:bg-[#262A32]'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[#A9B3C1]">Kolor akcentu</span>
                <input
                  type="color"
                  value={selectedOverlay.accentColor || '#00C2CB'}
                  onChange={(e) => onUpdateOverlay(selectedOverlay.id, { accentColor: e.target.value })}
                  aria-label="Kolor akcentu napisu dolnego"
                  className="w-9 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                />
              </div>
            </div>
          )}

          {selectedOverlay.kind === 'sticker' && (
            <div className="space-y-2">
              <label className="text-[#A9B3C1] font-medium block">Tekst naklejki</label>
              <input
                type="text"
                value={selectedOverlay.stickerLabel || selectedOverlay.name}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, {
                    stickerLabel: e.target.value,
                    name: e.target.value || selectedOverlay.name
                  })
                }
                aria-label="Etykieta naklejki"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white focus:border-[#00C2CB] focus:outline-none"
              />
            </div>
          )}

          {/* Timing */}
          <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
            <div className="flex justify-between">
              <span className="text-[#A9B3C1]">Czas startu</span>
              <span className="font-mono tabular-nums text-white">
                {selectedOverlay.timelineStart.toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(10, Number((selectedOverlay.timelineStart + 20).toFixed(0)))}
              step={0.1}
              value={selectedOverlay.timelineStart}
              aria-label="Początek nakładki na osi"
              onChange={(e) =>
                onUpdateOverlay(selectedOverlay.id, { timelineStart: parseFloat(e.target.value) })
              }
              className="w-full cursor-pointer"
            />

            <div className="flex justify-between">
              <span className="text-[#A9B3C1]">Czas trwania</span>
              <span className="font-mono tabular-nums text-[#00C2CB] font-semibold">
                {selectedOverlay.duration.toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={30}
              step={0.1}
              value={selectedOverlay.duration}
              aria-label="Czas trwania nakładki"
              onChange={(e) =>
                onUpdateOverlay(selectedOverlay.id, { duration: parseFloat(e.target.value) })
              }
              className="w-full cursor-pointer"
            />
          </div>

          {/* Position & Size */}
          <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
            <div className="flex justify-between">
              <span className="text-[#A9B3C1]">Szerokość na kadrze</span>
              <span className="font-mono tabular-nums text-white">
                {Math.round(selectedOverlay.widthPct * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={12}
              max={100}
              value={Math.round(selectedOverlay.widthPct * 100)}
              aria-label="Rozmiar nakładki"
              onChange={(e) =>
                onUpdateOverlay(selectedOverlay.id, {
                  widthPct: parseInt(e.target.value, 10) / 100
                })
              }
              className="w-full cursor-pointer"
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#A9B3C1]">Pozycja X</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedOverlay.x * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={92}
                  value={Math.round(selectedOverlay.x * 100)}
                  aria-label="Pozycja pozioma nakładki"
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { x: parseInt(e.target.value, 10) / 100 })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#A9B3C1]">Pozycja Y</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedOverlay.y * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={92}
                  value={Math.round(selectedOverlay.y * 100)}
                  aria-label="Pozycja pionowa nakładki"
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { y: parseInt(e.target.value, 10) / 100 })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            </div>

            <div className="flex justify-between">
              <span className="text-[#A9B3C1]">Krycie (Przezroczystość)</span>
              <span className="font-mono tabular-nums text-white">
                {Math.round(selectedOverlay.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={Math.round(selectedOverlay.opacity * 100)}
              aria-label="Przezroczystość nakładki"
              onChange={(e) =>
                onUpdateOverlay(selectedOverlay.id, { opacity: parseInt(e.target.value, 10) / 100 })
              }
              className="w-full cursor-pointer"
            />

            {(selectedOverlay.kind === 'pip' || selectedOverlay.kind === 'broll') && (
              <>
                <div className="flex justify-between">
                  <span className="text-[#A9B3C1]">Zaokrąglenie rogów</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedOverlay.borderRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={32}
                  value={selectedOverlay.borderRadius}
                  aria-label="Zaokrąglenie rogów nakładki"
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, {
                      borderRadius: parseInt(e.target.value, 10)
                    })
                  }
                  className="w-full cursor-pointer"
                />
              </>
            )}

            <div className="space-y-1 pt-1">
              <label htmlFor="ov-anim" className="text-[#A9B3C1] block">
                Animacja pojawienia
              </label>
              <select
                id="ov-anim"
                value={selectedOverlay.animation}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, {
                    animation: e.target.value as OverlayAnimation
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
              >
                {OVERLAY_ANIM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Audio controls for video PiP / B-roll */}
          {selectedOverlayClip?.type === 'video' && selectedOverlayClip.hasAudio && (
            <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
              <div className="flex items-center justify-between">
                <span className="text-[#A9B3C1]">Dźwięk nakładki</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, { muted: !selectedOverlay.muted })
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#F5F7FA] hover:text-[#00C2CB] cursor-pointer"
                >
                  {selectedOverlay.muted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {selectedOverlay.muted
                      ? 'Wyciszony'
                      : `${Math.round((selectedOverlay.volume ?? 0.75) * 100)}%`}
                  </span>
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={selectedOverlay.muted ? 0 : Math.round((selectedOverlay.volume ?? 0.75) * 100)}
                aria-label="Głośność nakładki wideo"
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, {
                    muted: false,
                    volume: parseInt(e.target.value, 10) / 100
                  })
                }
                className="w-full cursor-pointer"
              />
            </div>
          )}

          {/* Actions */}
          <div className="grid grid-cols-2 gap-1.5 pt-3 border-t border-white/[0.06]">
            {onDuplicateOverlay && (
              <button
                type="button"
                onClick={() => onDuplicateOverlay(selectedOverlay.id)}
                className="h-9 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplikuj</span>
              </button>
            )}
            {onDeleteOverlay && (
              <button
                type="button"
                onClick={() => onDeleteOverlay(selectedOverlay.id)}
                className="h-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Usuń</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!selectedItem || !selectedClip) {
    return (
      <div className="h-full bg-[#14161A] border border-white/[0.08] rounded-xl p-5 flex flex-col items-center justify-center text-center gap-2">
        <Sliders className="w-5 h-5 text-[#7B8696]" />
        <p className="text-xs font-semibold text-white">Brak zaznaczonego ujęcia</p>
        <p className="text-[11px] text-[#A9B3C1]">
          Kliknij klip na osi czasu, aby zmienić jego czas, kadr, przejście lub planszę tytułową.
        </p>
      </div>
    );
  }

  const isImage = selectedClip.type === 'image';
  const speed = selectedItem.speed || 1;
  const fullVideoDuration = Math.max(0.5, Number((selectedClip.duration / speed).toFixed(2)));
  const isTrimmedVideo =
    !isImage &&
    (selectedItem.sourceStart > 0.05 || Math.abs(selectedItem.duration - fullVideoDuration) > 0.15);

  return (
    <div className="h-full bg-[#14161A] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
      <div className="h-11 px-2 border-b border-white/[0.08] flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSection('basic')}
            className={`px-2.5 h-8 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              section === 'basic'
                ? 'bg-[#1D2026] text-[#00C2CB] font-semibold'
                : 'text-[#A9B3C1] hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Klip</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('fx')}
            className={`px-2.5 h-8 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              section === 'fx'
                ? 'bg-[#1D2026] text-[#00C2CB] font-semibold'
                : 'text-[#A9B3C1] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Efekty</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onMoveOrder('prev')}
            disabled={!canMovePrev}
            aria-label="Przesuń ujęcie w lewo"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onMoveOrder('next')}
            disabled={!canMoveNext}
            aria-label="Przesuń ujęcie w prawo"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 custom-scrollbar text-xs">
        <div className="pb-2.5 border-b border-white/[0.06]">
          <p className="font-semibold text-white truncate">{selectedClip.name}</p>
          <p className="text-[11px] text-[#A9B3C1] font-mono tabular-nums mt-0.5">
            {isImage ? 'Zdjęcie' : 'Wideo'} · {selectedClip.width}×{selectedClip.height} ·{' '}
            {formatTimeSimple(selectedItem.duration)}
          </p>
        </div>

        {section === 'basic' ? (
          <div className="space-y-4">
            {/* Duration */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="inspector-duration" className="text-[#A9B3C1] font-medium">
                  Czas trwania
                </label>
                <span className="font-mono tabular-nums text-[#00C2CB] font-semibold">
                  {selectedItem.duration.toFixed(1)}s
                </span>
              </div>
              <input
                id="inspector-duration"
                type="range"
                min={0.5}
                max={isImage ? 120 : Math.max(1, Number(((selectedClip.duration - selectedItem.sourceStart) / speed).toFixed(2)))}
                step={0.1}
                value={selectedItem.duration}
                onChange={(e) => {
                  const nextDur = parseFloat(e.target.value);
                  onUpdateItem(selectedItem.id, {
                    duration: nextDur,
                    sourceEnd: Number((selectedItem.sourceStart + nextDur * speed).toFixed(2))
                  });
                }}
                className="w-full cursor-pointer"
              />
              {isImage && (
                <button
                  type="button"
                  onClick={() => onApplyDurationToAllImages(selectedItem.duration)}
                  className="text-[11px] text-[#00C2CB] hover:underline cursor-pointer"
                >
                  Zastosuj {selectedItem.duration.toFixed(1)}s do wszystkich zdjęć
                </button>
              )}
              {isTrimmedVideo && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateItem(selectedItem.id, {
                      sourceStart: 0,
                      sourceEnd: selectedClip.duration,
                      duration: fullVideoDuration
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#00C2CB] hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Przywróć pełny klip</span>
                </button>
              )}
            </div>

            {/* Speed (for video) */}
            {!isImage && (
              <div className="space-y-2 pt-3 border-t border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <label htmlFor="inspector-speed" className="text-[#A9B3C1] font-medium">
                    Prędkość
                  </label>
                  <span className="font-mono tabular-nums text-white">{speed.toFixed(2)}×</span>
                </div>
                <input
                  id="inspector-speed"
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={speed}
                  onChange={(e) => {
                    const nextSpeed = parseFloat(e.target.value);
                    const sourceSpan = Math.max(0.2, selectedItem.sourceEnd - selectedItem.sourceStart);
                    onUpdateItem(selectedItem.id, {
                      speed: nextSpeed,
                      duration: Number((sourceSpan / nextSpeed).toFixed(2))
                    });
                  }}
                  className="w-full cursor-pointer"
                />
              </div>
            )}

            {/* Audio volume (for video) */}
            {!isImage && selectedClip.hasAudio && (
              <div className="space-y-2 pt-3 border-t border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <span className="text-[#A9B3C1] font-medium">Głośność klipu</span>
                  <button
                    type="button"
                    onClick={() => onUpdateItem(selectedItem.id, { muted: !selectedItem.muted })}
                    className="inline-flex items-center gap-1 text-[11px] text-[#F5F7FA] hover:text-[#00C2CB] cursor-pointer"
                  >
                    {selectedItem.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>{selectedItem.muted ? 'Wyciszony' : `${Math.round(selectedItem.volume * 100)}%`}</span>
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={selectedItem.muted ? 0 : Math.round(selectedItem.volume * 100)}
                  aria-label="Głośność klipu"
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      muted: false,
                      volume: parseInt(e.target.value, 10) / 100
                    })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            )}

            {/* Framing, Ken Burns & Rotation */}
            <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
              <p className="text-[#A9B3C1] font-medium">Kadrowanie, ruch i obrót</p>
              <div className="grid grid-cols-3 gap-1.5">
                {(['fit', 'fill', 'blur'] as FitMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateItem(selectedItem.id, { fitMode: mode })}
                    className={`h-8 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                      selectedItem.fitMode === mode
                        ? 'bg-[#00C2CB] text-[#071618] font-bold'
                        : 'bg-[#1D2026] text-[#F5F7FA] hover:bg-[#262A32]'
                    }`}
                  >
                    {mode === 'fit' ? 'Dopasuj' : mode === 'fill' ? 'Wypełnij' : 'Rozmyj'}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                <label htmlFor="inspector-ken-burns" className="text-[#A9B3C1] block">
                  Ruch kadru (Ken Burns)
                </label>
                <select
                  id="inspector-ken-burns"
                  value={selectedItem.kenBurns ?? (isImage ? 'zoom_in' : 'none')}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { kenBurns: e.target.value as KenBurnsPreset })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
                >
                  {KEN_BURNS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A9B3C1]">Powiększenie</span>
                <span className="font-mono tabular-nums text-white">{selectedItem.scale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={selectedItem.scale}
                aria-label="Powiększenie kadru"
                onChange={(e) => onUpdateItem(selectedItem.id, { scale: parseFloat(e.target.value) })}
                className="w-full cursor-pointer"
              />

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[#A9B3C1]">Pozycja kadru</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono tabular-nums text-[11px] text-white">
                    X {Math.round((selectedItem.panX || 0) * 100)}% · Y {Math.round((selectedItem.panY || 0) * 100)}%
                  </span>
                  {(Math.abs(selectedItem.panX || 0) > 0.005 || Math.abs(selectedItem.panY || 0) > 0.005) && (
                    <button
                      type="button"
                      onClick={() => onUpdateItem(selectedItem.id, { panX: 0, panY: 0 })}
                      className="text-[11px] font-semibold text-[#00C2CB] hover:underline cursor-pointer"
                    >
                      Wyśrodkuj
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[10px] leading-snug text-[#7B8696]">
                Przeciągnij kadr bezpośrednio na podglądzie palcem lub myszą.
              </p>

              <button
                type="button"
                onClick={() =>
                  onUpdateItem(selectedItem.id, {
                    rotation: ((selectedItem.rotation + 90) % 360) as 0 | 90 | 180 | 270
                  })
                }
                className="w-full h-9 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#00C2CB]" />
                <span>Obróć o 90° ({selectedItem.rotation}°)</span>
              </button>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-1.5 pt-3 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => onDuplicateItem(selectedItem.id)}
                className="h-9 rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplikuj</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteItem(selectedItem.id)}
                className="h-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Usuń</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="trans-in" className="text-[#A9B3C1] font-medium block">
                Przejście wejścia
              </label>
              <select
                id="trans-in"
                value={selectedItem.transitionIn}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, { transitionIn: e.target.value as TransitionType })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="trans-out" className="text-[#A9B3C1] font-medium block">
                Przejście wyjścia
              </label>
              <select
                id="trans-out"
                value={selectedItem.transitionOut}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, { transitionOut: e.target.value as TransitionType })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white focus:border-[#00C2CB] focus:outline-none"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#A9B3C1]">Czas przejścia</span>
                <span className="font-mono tabular-nums text-white">
                  {selectedItem.transitionDuration.toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={4}
                step={0.1}
                value={selectedItem.transitionDuration}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, { transitionDuration: parseFloat(e.target.value) })
                }
                className="w-full cursor-pointer"
              />
            </div>

            {/* Title card */}
            <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[#F5F7FA] font-medium">Plansza tytułowa (Intro)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedItem.titleCard?.enabled)}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      titleCard: {
                        enabled: e.target.checked,
                        text: selectedItem.titleCard?.text || 'Tytuł sceny',
                        subtitle: selectedItem.titleCard?.subtitle || '',
                        duration: selectedItem.titleCard?.duration || 2.0,
                        backgroundColor:
                          selectedItem.titleCard?.backgroundColor || 'rgba(11, 13, 18, 0.78)',
                        accentColor: selectedItem.titleCard?.accentColor || '#00C2CB',
                        animation: selectedItem.titleCard?.animation || 'zoom_fade',
                        templateStyle: selectedItem.titleCard?.templateStyle || 'cinema_bar'
                      }
                    })
                  }
                  className="accent-[#00C2CB] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.titleCard?.enabled && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {TITLE_CARD_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          onUpdateItem(selectedItem.id, {
                            titleCard: createCardOverlayFromTemplate(
                              tpl,
                              'intro',
                              selectedItem.titleCard?.text,
                              selectedItem.titleCard?.subtitle,
                              selectedItem.titleCard?.duration || 2.5
                            )
                          })
                        }
                        className={`h-7 px-2 rounded-md text-[10.5px] font-medium truncate cursor-pointer ${
                          selectedItem.titleCard?.templateStyle === tpl.templateStyle &&
                          selectedItem.titleCard?.animation === tpl.animation
                            ? 'bg-[#00C2CB]/20 border border-[#00C2CB] text-[#2DD4DF]'
                            : 'bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white'
                        }`}
                      >
                        {tpl.name}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={selectedItem.titleCard.text}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        titleCard: { ...selectedItem.titleCard!, text: e.target.value }
                      })
                    }
                    placeholder="Tekst główny"
                    aria-label="Tekst planszy tytułowej"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={selectedItem.titleCard.subtitle || ''}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        titleCard: { ...selectedItem.titleCard!, subtitle: e.target.value }
                      })
                    }
                    placeholder="Podtytuł (opcjonalnie)"
                    aria-label="Podtytuł planszy tytułowej"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={selectedItem.titleCard.templateStyle || 'cinema_bar'}
                      aria-label="Styl planszy tytułowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          titleCard: {
                            ...selectedItem.titleCard!,
                            templateStyle: e.target.value as CardTemplateStyle
                          }
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    >
                      {CARD_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={selectedItem.titleCard.animation || 'zoom_fade'}
                      aria-label="Animacja planszy tytułowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          titleCard: {
                            ...selectedItem.titleCard!,
                            animation: e.target.value as TitleEntranceStyle
                          }
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    >
                      {CARD_ANIM_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#A9B3C1]">Czas planszy</span>
                      <span className="font-mono tabular-nums text-white">
                        {selectedItem.titleCard.duration.toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#A9B3C1]">Kolor akcentu</span>
                      <input
                        type="color"
                        value={selectedItem.titleCard.accentColor || '#00C2CB'}
                        aria-label="Kolor akcentu planszy tytułowej"
                        onChange={(e) =>
                          onUpdateItem(selectedItem.id, {
                            titleCard: {
                              ...selectedItem.titleCard!,
                              accentColor: e.target.value
                            }
                          })
                        }
                        className="w-8 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={Math.max(0.5, Number(selectedItem.duration.toFixed(1)))}
                      step={0.1}
                      value={Math.min(selectedItem.titleCard.duration, selectedItem.duration)}
                      aria-label="Czas trwania planszy tytułowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          titleCard: {
                            ...selectedItem.titleCard!,
                            duration: parseFloat(e.target.value)
                          }
                        })
                      }
                      className="w-full cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Outro card */}
            <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[#F5F7FA] font-medium">Plansza końcowa (Outro)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedItem.outroCard?.enabled)}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, {
                      outroCard: {
                        enabled: e.target.checked,
                        text: selectedItem.outroCard?.text || 'Dziękujemy za obejrzenie',
                        subtitle: selectedItem.outroCard?.subtitle || '',
                        duration: selectedItem.outroCard?.duration || 2.0,
                        backgroundColor:
                          selectedItem.outroCard?.backgroundColor || 'rgba(11, 13, 18, 0.8)',
                        accentColor: selectedItem.outroCard?.accentColor || '#00C2CB',
                        animation: selectedItem.outroCard?.animation || 'slide_up',
                        templateStyle: selectedItem.outroCard?.templateStyle || 'editorial_card'
                      }
                    })
                  }
                  className="accent-[#00C2CB] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.outroCard?.enabled && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {TITLE_CARD_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          onUpdateItem(selectedItem.id, {
                            outroCard: createCardOverlayFromTemplate(
                              tpl,
                              'outro',
                              selectedItem.outroCard?.text,
                              selectedItem.outroCard?.subtitle,
                              selectedItem.outroCard?.duration || 2.5
                            )
                          })
                        }
                        className={`h-7 px-2 rounded-md text-[10.5px] font-medium truncate cursor-pointer ${
                          selectedItem.outroCard?.templateStyle === tpl.templateStyle &&
                          selectedItem.outroCard?.animation === tpl.animation
                            ? 'bg-[#00C2CB]/20 border border-[#00C2CB] text-[#2DD4DF]'
                            : 'bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white'
                        }`}
                      >
                        {tpl.name}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={selectedItem.outroCard.text}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        outroCard: { ...selectedItem.outroCard!, text: e.target.value }
                      })
                    }
                    placeholder="Tekst końcowy"
                    aria-label="Tekst planszy końcowej"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={selectedItem.outroCard.subtitle || ''}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {
                        outroCard: { ...selectedItem.outroCard!, subtitle: e.target.value }
                      })
                    }
                    placeholder="Podpis (opcjonalnie)"
                    aria-label="Podpis planszy końcowej"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={selectedItem.outroCard.templateStyle || 'editorial_card'}
                      aria-label="Styl planszy końcowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          outroCard: {
                            ...selectedItem.outroCard!,
                            templateStyle: e.target.value as CardTemplateStyle
                          }
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    >
                      {CARD_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={selectedItem.outroCard.animation || 'slide_up'}
                      aria-label="Animacja planszy końcowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          outroCard: {
                            ...selectedItem.outroCard!,
                            animation: e.target.value as TitleEntranceStyle
                          }
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    >
                      {CARD_ANIM_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#A9B3C1]">Czas planszy</span>
                      <span className="font-mono tabular-nums text-white">
                        {selectedItem.outroCard.duration.toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#A9B3C1]">Kolor akcentu</span>
                      <input
                        type="color"
                        value={selectedItem.outroCard.accentColor || '#00C2CB'}
                        aria-label="Kolor akcentu planszy końcowej"
                        onChange={(e) =>
                          onUpdateItem(selectedItem.id, {
                            outroCard: {
                              ...selectedItem.outroCard!,
                              accentColor: e.target.value
                            }
                          })
                        }
                        className="w-8 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={Math.max(0.5, Number(selectedItem.duration.toFixed(1)))}
                      step={0.1}
                      value={Math.min(selectedItem.outroCard.duration, selectedItem.duration)}
                      aria-label="Czas trwania planszy końcowej"
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          outroCard: {
                            ...selectedItem.outroCard!,
                            duration: parseFloat(e.target.value)
                          }
                        })
                      }
                      className="w-full cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
