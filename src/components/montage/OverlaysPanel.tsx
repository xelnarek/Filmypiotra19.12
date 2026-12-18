import React, { useRef, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Layers,
  PictureInPicture2,
  Plus,
  Sparkles,
  Tag,
  Type,
  Upload
} from 'lucide-react';
import type { MediaClip, OverlayItem, OverlayKind, ProjectState } from '../../types/project';
import {
  LOWER_THIRD_PRESETS,
  STICKER_PRESETS,
  TITLE_CARD_TEMPLATES,
  type TitleCardTemplatePreset
} from '../../core/overlayTemplates';
import { formatTimeSimple } from '../../core/timelineEngine';
import { useStudioToast } from '../common/ToastContext';

interface OverlaysPanelProps {
  project: ProjectState;
  currentTime: number;
  onAddOverlayItem: (item: OverlayItem) => void;
  onImportOverlayFiles: (files: FileList | File[], mode: 'pip' | 'broll') => Promise<void>;
  onApplyCardTemplate: (preset: TitleCardTemplatePreset, mode: 'intro' | 'outro') => void;
  onSelectOverlay?: (id: string) => void;
}

export function OverlaysPanel({
  project,
  currentTime,
  onAddOverlayItem,
  onImportOverlayFiles,
  onApplyCardTemplate,
  onSelectOverlay
}: OverlaysPanelProps) {
  const toast = useStudioToast();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [visualMode, setVisualMode] = useState<'pip' | 'broll'>('pip');
  const visualClips = project.mediaLibrary.filter((c) => c.type === 'video' || c.type === 'image');

  const handleAddMediaOverlay = (clip: MediaClip, mode: 'pip' | 'broll') => {
    const id = `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultDur = clip.type === 'image' ? 3.5 : Math.min(8, Math.max(1.5, clip.duration || 3));
    const item: OverlayItem = {
      id,
      kind: mode as OverlayKind,
      name: mode === 'pip' ? `PiP: ${clip.name}` : `B-roll: ${clip.name}`,
      clipId: clip.id,
      timelineStart: Number(Math.max(0, currentTime).toFixed(2)),
      duration: Number(defaultDur.toFixed(2)),
      sourceStart: 0,
      x: mode === 'pip' ? 0.76 : 0.5,
      y: mode === 'pip' ? 0.72 : 0.5,
      widthPct: mode === 'pip' ? 0.3 : 1.0,
      opacity: 1,
      borderRadius: mode === 'pip' ? 14 : 0,
      borderColor: mode === 'pip' ? 'rgba(255,255,255,0.28)' : 'transparent',
      muted: mode === 'pip',
      volume: 0.75,
      animation: mode === 'pip' ? 'pop' : 'fade'
    };
    onAddOverlayItem(item);
    onSelectOverlay?.(id);
    toast.showSuccess(
      mode === 'pip'
        ? `Dodano nakładkę PiP „${clip.name}” na warstwę V2.`
        : `Dodano przebitkę B-roll „${clip.name}” na warstwę V2.`
    );
  };

  const handleAddLowerThird = (presetId: string) => {
    const preset = LOWER_THIRD_PRESETS.find((p) => p.id === presetId) || LOWER_THIRD_PRESETS[0];
    const id = `ov_lt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const item: OverlayItem = {
      id,
      kind: 'lower_third',
      name: preset.name,
      timelineStart: Number(Math.max(0, currentTime).toFixed(2)),
      duration: 3.5,
      x: 0.34,
      y: 0.82,
      widthPct: 0.48,
      opacity: 1,
      borderRadius: 12,
      animation: preset.animation,
      titleText: preset.defaultTitle,
      subtitleText: preset.defaultSubtitle,
      accentColor: preset.accentColor,
      lowerThirdVariant: preset.variant
    };
    onAddOverlayItem(item);
    onSelectOverlay?.(id);
    toast.showSuccess(`Dodano „${preset.name}” na warstwę V2.`);
  };

  const handleAddSticker = (stickerId: string) => {
    const preset = STICKER_PRESETS.find((s) => s.id === stickerId) || STICKER_PRESETS[0];
    const id = `ov_st_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const item: OverlayItem = {
      id,
      kind: 'sticker',
      name: preset.name,
      timelineStart: Number(Math.max(0, currentTime).toFixed(2)),
      duration: 2.5,
      x: 0.82,
      y: 0.16,
      widthPct: preset.defaultWidthPct,
      opacity: 1,
      borderRadius: 16,
      animation: 'pop',
      stickerId: preset.id,
      stickerLabel: preset.label,
      accentColor: preset.accentColor
    };
    onAddOverlayItem(item);
    onSelectOverlay?.(id);
    toast.showSuccess(`Dodano naklejkę „${preset.label}” na warstwę V2.`);
  };

  return (
    <div className="space-y-4">
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept="video/*,image/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
        onChange={(e) => {
          if (e.target.files?.length) {
            void onImportOverlayFiles(e.target.files, visualMode);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* PiP & B-roll section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
            <PictureInPicture2 className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span>PiP i nakładki B-roll (V2)</span>
          </h3>
          <div className="grid grid-cols-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setVisualMode('pip')}
              className={`px-2 h-6 rounded-md font-medium cursor-pointer transition-colors ${
                visualMode === 'pip'
                  ? 'bg-[#00C2CB] text-[#071618] font-bold'
                  : 'text-[#A9B3C1] hover:text-white'
              }`}
            >
              PiP
            </button>
            <button
              type="button"
              onClick={() => setVisualMode('broll')}
              className={`px-2 h-6 rounded-md font-medium cursor-pointer transition-colors ${
                visualMode === 'broll'
                  ? 'bg-[#00C2CB] text-[#071618] font-bold'
                  : 'text-[#A9B3C1] hover:text-white'
              }`}
            >
              B-roll
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => uploadInputRef.current?.click()}
          className="w-full min-h-[38px] px-3 rounded-lg bg-[#00C2CB]/15 hover:bg-[#00C2CB]/25 border border-[#00C2CB]/40 text-[#2DD4DF] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>
            {visualMode === 'pip' ? 'Wgraj wideo/zdjęcie jako PiP' : 'Wgraj przebitkę B-roll'}
          </span>
        </button>

        {visualClips.length === 0 ? (
          <p className="text-[11px] text-[#7B8696] py-2 text-center">
            Dodaj najpierw wideo lub zdjęcia do projektu, aby użyć ich na warstwie V2.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {visualClips.map((clip) => (
              <button
                key={clip.id}
                type="button"
                onClick={() => handleAddMediaOverlay(clip, visualMode)}
                className="group text-left rounded-lg overflow-hidden bg-[#1D2026] border border-white/[0.07] hover:border-[#00C2CB]/70 transition-colors cursor-pointer"
              >
                <div className="relative aspect-video bg-[#0B0C0E] flex items-center justify-center overflow-hidden">
                  {clip.thumbnailUrl ? (
                    <img
                      src={clip.thumbnailUrl}
                      alt={clip.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : clip.type === 'image' ? (
                    <ImageIcon className="w-4 h-4 text-[#7B8696]" />
                  ) : (
                    <Film className="w-4 h-4 text-[#7B8696]" />
                  )}
                  <span className="absolute bottom-1 right-1 text-[10px] font-mono tabular-nums text-white bg-black/75 px-1 rounded">
                    {formatTimeSimple(clip.duration)}
                  </span>
                </div>
                <div className="px-2 py-1 flex items-center justify-between gap-1">
                  <p className="text-[10.5px] font-medium text-[#F5F7FA] truncate">{clip.name}</p>
                  <Plus className="w-3 h-3 text-[#00C2CB] shrink-0" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Lower Thirds */}
      <section className="space-y-2 pt-3 border-t border-white/[0.08]">
        <h3 className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
          <Type className="w-3.5 h-3.5 text-[#00C2CB]" />
          <span>Animowane napisy dolne</span>
        </h3>
        <div className="space-y-1.5">
          {LOWER_THIRD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleAddLowerThird(preset.id)}
              className="w-full text-left p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] hover:border-[#00C2CB]/60 flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span
                  className="w-1 h-7 rounded-full shrink-0"
                  style={{ backgroundColor: preset.accentColor }}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{preset.name}</p>
                  <p className="text-[10.5px] text-[#A9B3C1] truncate">{preset.description}</p>
                </div>
              </div>
              <Plus className="w-3.5 h-3.5 text-[#00C2CB] shrink-0" />
            </button>
          ))}
        </div>
      </section>

      {/* Vector Stickers */}
      <section className="space-y-2 pt-3 border-t border-white/[0.08]">
        <h3 className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-[#00C2CB]" />
          <span>Naklejki i plakietki</span>
        </h3>
        <div className="grid grid-cols-2 gap-1.5">
          {STICKER_PRESETS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => handleAddSticker(st.id)}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] hover:border-[#00C2CB]/60 flex items-center justify-between gap-1.5 cursor-pointer transition-colors"
            >
              <span
                className="text-[10.5px] font-bold px-2 py-0.5 rounded-full truncate"
                style={{
                  backgroundColor: st.bgColor,
                  color: st.textColor,
                  border: `1px solid ${st.accentColor}`
                }}
              >
                {st.label}
              </span>
              <Plus className="w-3 h-3 text-[#00C2CB] shrink-0" />
            </button>
          ))}
        </div>
      </section>

      {/* Animated Intro / Outro Card Presets */}
      <section className="space-y-2 pt-3 border-t border-white/[0.08]">
        <h3 className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#00C2CB]" />
          <span>Gotowe plansze Intro i Outro</span>
        </h3>
        <div className="space-y-1.5">
          {TITLE_CARD_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{tpl.name}</p>
                <p className="text-[10.5px] text-[#A9B3C1] truncate">{tpl.description}</p>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onApplyCardTemplate(tpl, 'intro')}
                  disabled={project.timelineItems.length === 0}
                  className="h-8 rounded-md bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Layers className="w-3 h-3 text-[#00C2CB]" />
                  <span>Ustaw Intro</span>
                </button>
                <button
                  type="button"
                  onClick={() => onApplyCardTemplate(tpl, 'outro')}
                  disabled={project.timelineItems.length === 0}
                  className="h-8 rounded-md bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-35 text-[#F5F7FA] text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Layers className="w-3 h-3 text-[#2DD4DF]" />
                  <span>Ustaw Outro</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
