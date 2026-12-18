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
  RotateCcw
} from 'lucide-react';
import type {
  FitMode,
  KenBurnsPreset,
  MediaClip,
  TimelineItem,
  TransitionType
} from '../../types/project';
import { formatTimeSimple } from '../../core/timelineEngine';

interface ClipInspectorProps {
  selectedItem: TimelineItem | null;
  selectedClip: MediaClip | null;
  canMovePrev: boolean;
  canMoveNext: boolean;
  onUpdateItem: (id: string, updates: Partial<TimelineItem>) => void;
  onDeleteItem: (id: string) => void;
  onDuplicateItem: (id: string) => void;
  onMoveOrder: (direction: 'prev' | 'next') => void;
  onApplyDurationToAllImages: (durationSec: number) => void;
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

export function ClipInspector({
  selectedItem,
  selectedClip,
  canMovePrev,
  canMoveNext,
  onUpdateItem,
  onDeleteItem,
  onDuplicateItem,
  onMoveOrder,
  onApplyDurationToAllImages
}: ClipInspectorProps) {
  const [section, setSection] = useState<'basic' | 'fx'>('basic');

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
                max={isImage ? 20 : Math.max(1, Number(((selectedClip.duration - selectedItem.sourceStart) / speed).toFixed(2)))}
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
                max={2.2}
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
                max={2}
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
                <span className="text-[#F5F7FA] font-medium">Plansza tytułowa</span>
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
                          selectedItem.titleCard?.backgroundColor || 'rgba(13, 15, 18, 0.72)'
                      }
                    })
                  }
                  className="accent-[#00C2CB] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.titleCard?.enabled && (
                <div className="space-y-2">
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
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#A9B3C1]">Czas planszy</span>
                      <span className="font-mono tabular-nums text-white">
                        {selectedItem.titleCard.duration.toFixed(1)}s
                      </span>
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
                <span className="text-[#F5F7FA] font-medium">Plansza końcowa</span>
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
                          selectedItem.outroCard?.backgroundColor || 'rgba(13, 15, 18, 0.78)'
                      }
                    })
                  }
                  className="accent-[#00C2CB] w-4 h-4 cursor-pointer"
                />
              </label>
              {selectedItem.outroCard?.enabled && (
                <div className="space-y-2">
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
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#A9B3C1]">Czas planszy</span>
                      <span className="font-mono tabular-nums text-white">
                        {selectedItem.outroCard.duration.toFixed(1)}s
                      </span>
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
