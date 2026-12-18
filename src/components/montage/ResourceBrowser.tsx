import React from 'react';
import { Film, Layers, Palette, Plus, Music, Type, Mic } from 'lucide-react';
import type {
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
import type { TitleCardTemplatePreset } from '../../core/overlayTemplates';
import { formatTimeSimple } from '../../core/timelineEngine';
import { ColorPanel } from './ColorPanel';
import { SubtitlesPanel } from './SubtitlesPanel';
import { AudioPanel } from './AudioPanel';
import { OverlaysPanel } from './OverlaysPanel';

export type ResourcePanelTab = 'media' | 'overlays' | 'subtitles' | 'audio' | 'color';

interface ResourceBrowserProps {
  project: ProjectState;
  selectedItem: TimelineItem | null;
  selectedClip: MediaClip | null;
  activeTab: ResourcePanelTab;
  onTabChange: (tab: ResourcePanelTab) => void;
  currentTime: number;
  onSeek: (timeSec: number) => void;
  onAddClipToTimeline: (clip: MediaClip) => void;
  onImportClick: () => void;
  onAddOverlayItem: (item: OverlayItem) => void;
  onImportOverlayFiles: (files: FileList | File[], mode: 'pip' | 'broll') => Promise<void>;
  onApplyCardTemplate: (preset: TitleCardTemplatePreset, mode: 'intro' | 'outro') => void;
  onSelectOverlay?: (id: string) => void;
  onSelectColorPreset: (preset: ColorGradePreset) => void;
  onUpdateColorGrade: (updates: Partial<ColorAdjustments>) => void;
  onSaveTextLayers: (layers: TextLayer[]) => void;
  onAddAudioTrack: (track: AudioTrackItem) => void;
  onUpdateAudioTrack: (id: string, updates: Partial<AudioTrackItem>) => void;
  onRemoveAudioTrack: (id: string) => void;
  onReplaceTimelineItems: (items: TimelineItem[]) => void;
  onUpdateSettings: (updates: Partial<ProjectSettings>) => void;
}

const TABS: Array<{
  id: ResourcePanelTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'overlays', label: 'Nakładki', icon: Layers },
  { id: 'subtitles', label: 'Napisy', icon: Type },
  { id: 'audio', label: 'Audio', icon: Mic },
  { id: 'color', label: 'Kolor', icon: Palette }
];

export function ResourceBrowser({
  project,
  selectedItem,
  selectedClip,
  activeTab,
  onTabChange,
  currentTime,
  onSeek,
  onAddClipToTimeline,
  onImportClick,
  onAddOverlayItem,
  onImportOverlayFiles,
  onApplyCardTemplate,
  onSelectOverlay,
  onSelectColorPreset,
  onUpdateColorGrade,
  onSaveTextLayers,
  onAddAudioTrack,
  onUpdateAudioTrack,
  onRemoveAudioTrack,
  onReplaceTimelineItems,
  onUpdateSettings
}: ResourceBrowserProps) {
  return (
    <div className="h-full bg-[#14161A] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
      <div className="hidden lg:flex h-11 px-1.5 border-b border-white/[0.08] items-center justify-between gap-0.5 shrink-0">
        {TABS.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              title={t.label}
              className={`h-8 px-2 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#00C2CB]/[0.12] text-[#00C2CB] font-semibold'
                  : 'text-[#A9B3C1] hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3 custom-scrollbar space-y-3">
        {activeTab === 'media' && (
          <>
            <button
              type="button"
              onClick={onImportClick}
              className="w-full min-h-[40px] px-3 rounded-lg bg-[#00C2CB]/15 hover:bg-[#00C2CB]/25 border border-[#00C2CB]/40 text-[#2DD4DF] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Dodaj wideo, zdjęcie lub audio</span>
            </button>

            {project.mediaLibrary.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#7B8696]">
                Brak plików w projekcie. Dodaj pierwsze ujęcia powyżej.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {project.mediaLibrary.map((clip) => (
                  <button
                    key={clip.id}
                    type="button"
                    onClick={() => onAddClipToTimeline(clip)}
                    title={`Dodaj „${clip.name}” na oś czasu`}
                    className="group text-left rounded-lg overflow-hidden bg-[#1D2026] border border-white/[0.07] hover:border-[#00C2CB]/70 transition-colors cursor-pointer"
                  >
                    <div className="relative aspect-video bg-[#0B0C0E] flex items-center justify-center overflow-hidden">
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover ${
                            clip.orientation === 'portrait' ? 'object-[50%_30%]' : 'object-center'
                          } group-hover:scale-105 transition-transform duration-200`}
                        />
                      ) : clip.type === 'audio' ? (
                        <Music className="w-5 h-5 text-emerald-300" />
                      ) : (
                        <Film className="w-5 h-5 text-[#7B8696]" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent pointer-events-none" />
                      <span className="absolute bottom-1 right-1.5 text-[10px] font-mono tabular-nums font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                        {formatTimeSimple(clip.duration)}
                      </span>
                    </div>
                    <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                      <p className="text-[11px] font-medium text-[#F5F7FA] truncate">{clip.name}</p>
                      <Plus className="w-3.5 h-3.5 text-[#00C2CB] shrink-0 opacity-75 group-hover:opacity-100" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'overlays' && (
          <OverlaysPanel
            project={project}
            currentTime={currentTime}
            onAddOverlayItem={onAddOverlayItem}
            onImportOverlayFiles={onImportOverlayFiles}
            onApplyCardTemplate={onApplyCardTemplate}
            onSelectOverlay={onSelectOverlay}
          />
        )}

        {activeTab === 'subtitles' && (
          <SubtitlesPanel
            project={project}
            currentTime={currentTime}
            onSaveTextLayers={onSaveTextLayers}
            onSeek={onSeek}
          />
        )}

        {activeTab === 'audio' && (
          <AudioPanel
            project={project}
            selectedItem={selectedItem}
            selectedClip={selectedClip}
            audioTracks={project.audioTracks}
            audioDucking={project.settings.audioDucking}
            duckingIntensity={project.settings.duckingIntensity}
            currentTime={currentTime}
            onAddAudioTrack={onAddAudioTrack}
            onUpdateAudioTrack={onUpdateAudioTrack}
            onRemoveAudioTrack={onRemoveAudioTrack}
            onReplaceTimelineItems={onReplaceTimelineItems}
            onUpdateSettings={onUpdateSettings}
          />
        )}

        {activeTab === 'color' && (
          <ColorPanel
            colorPreset={project.settings.colorPreset}
            colorGrade={project.settings.colorGrade}
            onSelectPreset={onSelectColorPreset}
            onUpdateGrade={onUpdateColorGrade}
          />
        )}
      </div>
    </div>
  );
}
