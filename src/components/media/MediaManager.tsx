import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus,
  Search,
  Grid,
  List,
  Star,
  Trash2,
  Film,
  Image as ImageIcon,
  Music,
  MoreHorizontal,
  CheckSquare,
  Square,
  ArrowRight,
  Eye,
  X
} from 'lucide-react';
import type { MediaClip, MediaType } from '../../types/project';
import { formatTimeSimple } from '../../core/timelineEngine';
import { ConfirmModal } from '../common/ConfirmModal';
import { useStudioToast } from '../common/ToastContext';

interface MediaManagerProps {
  clips: MediaClip[];
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => Promise<void>;
  onAddClipsToTimeline: (clips: MediaClip[]) => void;
  onUpdateClip: (clipId: string, updates: Partial<MediaClip>) => void;
  onRemoveClips: (clipIds: string[]) => void;
}

type FilterMode = 'all' | MediaType | 'favorites';

export function MediaManager({
  clips,
  isImporting,
  onImportFiles,
  onAddClipsToTimeline,
  onUpdateClip,
  onRemoveClips
}: MediaManagerProps) {
  const safeClips = Array.isArray(clips) ? clips : [];
  const toast = useStudioToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isOverflowOpen, setIsOverflowOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [previewClip, setPreviewClip] = useState<MediaClip | null>(null);

  useEffect(() => {
    if (!isOverflowOpen) return;
    const onDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setIsOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isOverflowOpen]);

  useEffect(() => {
    if (!previewClip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewClip(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewClip]);

  const filteredClips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeClips.filter((clip) => {
      if (filterMode === 'favorites' && !clip.isFavorite) return false;
      if (filterMode !== 'all' && filterMode !== 'favorites' && clip.type !== filterMode) {
        return false;
      }
      if (q && !clip.name.toLowerCase().includes(q) && !clip.tags.some((t) => t.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [safeClips, search, filterMode]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const visibleIds = filteredClips.map((clip) => clip.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleSelectAll = () => {
    const visibleSet = new Set(visibleIds);
    setSelectedIds((prev) => {
      if (allVisibleSelected) return prev.filter((id) => !visibleSet.has(id));
      return Array.from(new Set([...prev, ...visibleIds]));
    });
  };

  useEffect(() => {
    const availableIds = new Set(safeClips.map((clip) => clip.id));
    setSelectedIds((prev) => prev.filter((id) => availableIds.has(id)));
  }, [safeClips]);

  const handleAddSelectedToTimeline = () => {
    const chosen = safeClips.filter((c) => selectedIds.includes(c.id));
    if (chosen.length === 0) return;
    onAddClipsToTimeline(chosen);
    setSelectedIds([]);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    onRemoveClips(selectedIds);
    toast.showInfo(`Usunięto ${selectedIds.length} plików z biblioteki.`);
    setSelectedIds([]);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void onImportFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto studio-scroll custom-scrollbar bg-[#0B0C0E]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*,audio/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
          className="hidden"
        />

        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Biblioteka mediów</h1>
            <p className="text-xs sm:text-sm text-[#A9B3C1] mt-0.5 font-mono tabular-nums">
              {safeClips.length} plików · {safeClips.filter((c) => c.usageCount > 0).length} na osi czasu
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
              className="px-4 py-2 min-h-[44px] rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>{isImporting ? 'Wczytywanie...' : 'Dodaj do biblioteki'}</span>
            </button>

            <div ref={overflowRef} className="relative">
              <button
                type="button"
                onClick={() => setIsOverflowOpen((p) => !p)}
                aria-expanded={isOverflowOpen}
                aria-label="Więcej akcji biblioteki"
                className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-[#14161A] hover:bg-[#1D2026] border border-white/[0.08] text-[#A9B3C1] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {isOverflowOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl bg-[#14161A] border border-white/[0.1] shadow-2xl p-1.5 z-30 space-y-1 animate-fade-in">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOverflowOpen(false);
                      toggleSelectAll();
                    }}
                    className="w-full px-3 py-2 min-h-[40px] rounded-lg text-left text-xs text-[#F5F7FA] hover:bg-[#1D2026] cursor-pointer"
                  >
                    {allVisibleSelected ? 'Odznacz widoczne' : 'Zaznacz wszystkie widoczne'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOverflowOpen(false);
                      safeClips.forEach((c) => {
                        if (c.isFavorite) onUpdateClip(c.id, { isFavorite: false });
                      });
                      toast.showInfo('Wyczyszczono oznaczenia ulubionych.');
                    }}
                    className="w-full px-3 py-2 min-h-[40px] rounded-lg text-left text-xs text-[#F5F7FA] hover:bg-[#1D2026] cursor-pointer"
                  >
                    Wyczyść gwiazdki ulubionych
                  </button>
                  <div className="h-px bg-white/[0.08] my-1" />
                  <button
                    type="button"
                    disabled={safeClips.length === 0}
                    onClick={() => {
                      setIsOverflowOpen(false);
                      setConfirmClearAll(true);
                    }}
                    className="w-full px-3 py-2 min-h-[40px] rounded-lg text-left text-xs text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer"
                  >
                    Wyczyść całą bibliotekę
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Search, Filter Segmented Bar & View Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 lg:max-w-md">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#7B8696] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Szukaj po nazwie lub tagu..."
                aria-label="Szukaj plików w bibliotece"
                className="w-full pl-9 pr-3 h-11 rounded-xl bg-[#14161A] border border-white/[0.08] text-sm text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none"
              />
            </div>

            <div className="lg:hidden flex items-center bg-[#14161A] border border-white/[0.08] rounded-xl p-1 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Widok siatki"
                className={`w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer ${
                  viewMode === 'grid' ? 'bg-[#1D2026] text-[#00C2CB]' : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <Grid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Widok listy"
                className={`w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer ${
                  viewMode === 'list' ? 'bg-[#1D2026] text-[#00C2CB]' : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#14161A] border border-white/[0.08] overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: 'all', label: 'Wszystkie' },
                  { id: 'video', label: 'Wideo' },
                  { id: 'image', label: 'Zdjęcia' },
                  { id: 'audio', label: 'Audio' },
                  { id: 'favorites', label: 'Ulubione' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`px-3 min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    filterMode === tab.id
                      ? 'bg-[#00C2CB] text-[#071618] font-semibold'
                      : 'text-[#A9B3C1] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="hidden lg:flex items-center bg-[#14161A] border border-white/[0.08] rounded-xl p-1 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Widok siatki"
                className={`p-2 rounded-lg cursor-pointer ${
                  viewMode === 'grid' ? 'bg-[#1D2026] text-[#00C2CB]' : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <Grid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Widok listy"
                className={`p-2 rounded-lg cursor-pointer ${
                  viewMode === 'list' ? 'bg-[#1D2026] text-[#00C2CB]' : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Batch Action Bar */}
        {selectedIds.length > 0 && (
          <div className="rounded-xl bg-[#1D2026] border border-[#00C2CB]/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 animate-fade-in">
            <span className="text-xs sm:text-sm font-medium text-white">
              Zaznaczono: <strong className="font-mono tabular-nums text-[#2DD4DF]">{selectedIds.length}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddSelectedToTimeline}
                className="px-3.5 min-h-[38px] rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Dodaj na oś czasu</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="px-3 min-h-[38px] rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Usuń</span>
              </button>
            </div>
          </div>
        )}

        {/* Drag & Drop Visual Notice */}
        {isDragOver && (
          <div className="rounded-2xl border-2 border-dashed border-[#00C2CB] bg-[#00C2CB]/10 py-10 text-center text-sm font-semibold text-[#2DD4DF]">
            Upuść pliki wideo, zdjęcia lub muzykę, aby zapisać je w bibliotece
          </div>
        )}

        {/* Media Items */}
        {filteredClips.length === 0 ? (
          <div className="rounded-2xl bg-[#14161A] border border-white/[0.08] py-14 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-white">
              {safeClips.length === 0
                ? 'Biblioteka jest pusta'
                : 'Brak plików pasujących do wybranego filtra'}
            </p>
            <p className="text-xs text-[#A9B3C1]">
              {safeClips.length === 0
                ? 'Przeciągnij tutaj pliki MP4, MOV, JPG, PNG lub MP3 albo kliknij „Dodaj do biblioteki”. Import nie przerywa pracy ani nie zmienia osi czasu.'
                : 'Zmień wyszukiwaną frazę lub wyłącz aktywny filtr kategorii.'}
            </p>
            {safeClips.length > 0 && (search.trim() !== '' || filterMode !== 'all') && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setFilterMode('all');
                  }}
                  className="px-4 min-h-[40px] rounded-xl bg-[#1D2026] hover:bg-[#262A32] border border-white/[0.1] text-xs font-semibold text-[#2DD4DF] cursor-pointer transition-colors"
                >
                  Wyczyść filtr
                </button>
              </div>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredClips.map((clip) => {
              const isSelected = selectedIds.includes(clip.id);
              const TypeIcon =
                clip.type === 'image' ? ImageIcon : clip.type === 'audio' ? Music : Film;
              return (
                <div
                  key={clip.id}
                  className={`rounded-xl overflow-hidden bg-[#14161A] border transition-colors flex flex-col ${
                    isSelected ? 'border-[#00C2CB]' : 'border-white/[0.08] hover:border-white/[0.18]'
                  }`}
                >
                  <div className="relative aspect-video bg-[#0B0C0E] flex items-center justify-center overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      aria-label={`Podgląd ${clip.name}`}
                      className="w-full h-full flex items-center justify-center cursor-pointer group/thumb focus-visible:outline-none"
                    >
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover/thumb:scale-[1.03]"
                        />
                      ) : (
                        <TypeIcon className="w-7 h-7 text-[#7B8696]" />
                      )}
                      <span className="opacity-0 group-hover/thumb:opacity-100 transition-opacity absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none">
                        <span className="w-10 h-10 rounded-full bg-black/80 border border-white/20 flex items-center justify-center text-white">
                          <Eye className="w-4 h-4" />
                        </span>
                      </span>
                    </button>

                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none" />

                    <button
                      type="button"
                      onClick={() => toggleSelect(clip.id)}
                      aria-label={isSelected ? `Odznacz ${clip.name}` : `Zaznacz ${clip.name}`}
                      className="absolute top-2 left-2 w-9 h-9 rounded-lg bg-black/70 text-white flex items-center justify-center cursor-pointer hover:bg-black z-10"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#00C2CB]" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-300" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateClip(clip.id, { isFavorite: !clip.isFavorite })}
                      aria-label={
                        clip.isFavorite
                          ? `Usuń ${clip.name} z ulubionych`
                          : `Dodaj ${clip.name} do ulubionych`
                      }
                      className="absolute top-2 right-2 w-9 h-9 rounded-lg bg-black/70 flex items-center justify-center cursor-pointer hover:bg-black z-10"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          clip.isFavorite ? 'text-[#00C2CB] fill-[#00C2CB]' : 'text-zinc-300'
                        }`}
                      />
                    </button>

                    <span className="absolute bottom-2 right-2.5 text-[11px] font-mono tabular-nums text-white pointer-events-none">
                      {formatTimeSimple(clip.duration)}
                    </span>
                  </div>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-white truncate" title={clip.name}>
                        {clip.name}
                      </p>
                      <p className="text-xs text-[#A9B3C1] font-mono tabular-nums truncate">
                        {clip.type === 'audio'
                          ? `Audio · ${clip.usageCount > 0 ? `Użyty ×${clip.usageCount}` : 'Nieużyty'}`
                          : `${clip.width}×${clip.height} · ${clip.aspectRatio} · ${
                              clip.usageCount > 0 ? `Użyty ×${clip.usageCount}` : 'Nieużyty'
                            }`}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => onAddClipsToTimeline([clip])}
                        className="flex-1 min-h-[38px] px-2.5 rounded-lg bg-[#1D2026] hover:bg-[#00C2CB] hover:text-[#071618] text-[#F5F7FA] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        + Na oś
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveClips([clip.id]);
                          toast.showInfo(`Usunięto „${clip.name}”.`);
                        }}
                        aria-label={`Usuń ${clip.name}`}
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl bg-[#14161A] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
            {filteredClips.map((clip) => {
              const isSelected = selectedIds.includes(clip.id);
              return (
                <div
                  key={clip.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#1D2026]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelect(clip.id)}
                      aria-label={`Zaznacz ${clip.name}`}
                      className="text-[#A9B3C1] hover:text-white cursor-pointer shrink-0 p-1"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#00C2CB]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      className="w-14 h-9 rounded-md bg-[#0B0C0E] overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
                    >
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : clip.type === 'audio' ? (
                        <Music className="w-4 h-4 text-[#7B8696]" />
                      ) : (
                        <Film className="w-4 h-4 text-[#7B8696]" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white truncate">{clip.name}</p>
                      <p className="text-xs text-[#A9B3C1] font-mono tabular-nums truncate">
                        {formatTimeSimple(clip.duration)}
                        {clip.type !== 'audio' ? ` · ${clip.width}×${clip.height}` : ' · Audio'} ·{' '}
                        {clip.usageCount > 0 ? `Na osi (${clip.usageCount})` : 'Nieużyty'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAddClipsToTimeline([clip])}
                      className="px-3 min-h-[38px] rounded-lg bg-[#1D2026] hover:bg-[#00C2CB] hover:text-[#071618] text-xs font-semibold text-[#F5F7FA] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      + Na oś
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveClips([clip.id])}
                      aria-label={`Usuń ${clip.name}`}
                      className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ConfirmModal
          isOpen={confirmClearAll}
          title="Wyczyścić bibliotekę mediów?"
          message="Wszystkie pliki z biblioteki oraz powiązane z nimi ujęcia na osi czasu zostaną usunięte."
          confirmLabel="Wyczyść bibliotekę"
          destructive
          onConfirm={() => {
            setConfirmClearAll(false);
            onRemoveClips(safeClips.map((c) => c.id));
            setSelectedIds([]);
            toast.showInfo('Biblioteka mediów została wyczyszczona.');
          }}
          onCancel={() => setConfirmClearAll(false)}
        />

        {/* Media Lightbox Preview Modal */}
        {previewClip && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Podgląd materiału ${previewClip.name}`}
            className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fade-in"
            onClick={() => setPreviewClip(null)}
          >
            <div
              className="w-full max-w-2xl bg-[#14161A] border border-white/[0.1] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{previewClip.name}</p>
                  <p className="text-[11px] text-[#A9B3C1] font-mono tabular-nums">
                    {previewClip.type === 'audio'
                      ? `Audio · ${formatTimeSimple(previewClip.duration)}`
                      : `${previewClip.width}×${previewClip.height} · ${previewClip.aspectRatio} · ${formatTimeSimple(
                          previewClip.duration
                        )}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewClip(null)}
                  aria-label="Zamknij podgląd"
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-black flex items-center justify-center p-4 min-h-[240px] max-h-[60dvh]">
                {previewClip.type === 'video' ? (
                  <video
                    src={previewClip.objectUrl || previewClip.thumbnailUrl}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-[54dvh] w-full object-contain rounded-lg"
                  />
                ) : previewClip.type === 'audio' ? (
                  <div className="w-full max-w-md py-6 space-y-4 text-center">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-[#1D2026] flex items-center justify-center text-[#00C2CB]">
                      <Music className="w-7 h-7" />
                    </div>
                    <audio
                      src={previewClip.objectUrl}
                      controls
                      autoPlay
                      className="w-full"
                    />
                  </div>
                ) : (
                  <img
                    src={previewClip.objectUrl || previewClip.thumbnailUrl}
                    alt={previewClip.name}
                    referrerPolicy="no-referrer"
                    className="max-h-[54dvh] w-full object-contain rounded-lg"
                  />
                )}
              </div>

              <div className="px-4 py-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(previewClip.id, { isFavorite: !previewClip.isFavorite })
                  }
                  className="px-3 min-h-[40px] rounded-xl bg-[#1D2026] hover:bg-[#262A32] text-xs font-medium text-[#F5F7FA] flex items-center gap-1.5 cursor-pointer"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      previewClip.isFavorite ? 'text-[#00C2CB] fill-[#00C2CB]' : 'text-[#A9B3C1]'
                    }`}
                  />
                  <span>{previewClip.isFavorite ? 'Ulubione' : 'Dodaj do ulubionych'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onAddClipsToTimeline([previewClip]);
                    setPreviewClip(null);
                  }}
                  className="px-4 min-h-[40px] rounded-xl bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Dodaj na oś</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
