import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Plus, Trash2, Download, Upload, Loader2, AlertCircle, CheckCheck } from 'lucide-react';
import type { ProjectState, SubtitleStyle, TextLayer } from '../../types/project';
import {
  exportSubtitlesToSrt,
  formatTimeSimple,
  getSubtitleStylePalette,
  getTotalTimelineDuration,
  parseSrtToTextLayers,
  slugifyFileName
} from '../../core/timelineEngine';
import {
  buildSubtitleLayersFromTranscription,
  transcribeProjectSubtitles
} from '../../core/audioExtractor';
import { useStudioToast } from '../common/ToastContext';

interface SubtitlesPanelProps {
  project: ProjectState;
  currentTime: number;
  onSaveTextLayers: (layers: TextLayer[]) => void;
  onSeek: (timeSec: number) => void;
}

const POSITION_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'Góra', value: 0.16 },
  { label: 'Środek', value: 0.5 },
  { label: 'Dół', value: 0.85 }
];

export function SubtitlesPanel({
  project,
  currentTime,
  onSaveTextLayers,
  onSeek
}: SubtitlesPanelProps) {
  const toast = useStudioToast();
  const srtInputRef = useRef<HTMLInputElement>(null);

  const [newText, setNewText] = useState('');
  const [newDuration, setNewDuration] = useState('3.0');
  const [newStyle, setNewStyle] = useState<SubtitleStyle>('cinematic');
  const [newPositionY, setNewPositionY] = useState<number>(0.85);
  const [newFontSize, setNewFontSize] = useState<number>(22);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/capabilities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setAiAvailable(Boolean(data.aiSubtitles));
      })
      .catch(() => {
        if (active) setAiAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sortedLayers = [...project.textLayers].sort(
    (a, b) => a.timelineStart - b.timelineStart
  );

  const handleAddCue = () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const dur = Math.max(0.4, Math.min(3600, parseFloat(newDuration) || 3));
    const palette = getSubtitleStylePalette(newStyle);
    const layer: TextLayer = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: trimmed,
      style: newStyle,
      timelineStart: Number(currentTime.toFixed(2)),
      duration: Number(dur.toFixed(2)),
      positionY: newPositionY,
      fontSize: newFontSize,
      color: palette.textColor,
      backgroundColor: palette.backgroundColor
    };
    onSaveTextLayers([...project.textLayers, layer]);
    setNewText('');
    toast.showSuccess('Dodano napis w miejscu kursora.');
  };

  const handleUpdateLayer = (id: string, updates: Partial<TextLayer>) => {
    onSaveTextLayers(
      project.textLayers.map((l) => {
        if (l.id !== id) return l;
        const merged = { ...l, ...updates };
        if (updates.style) {
          const pal = getSubtitleStylePalette(updates.style);
          merged.color = pal.textColor;
          merged.backgroundColor = pal.backgroundColor;
        }
        return merged;
      })
    );
  };

  const handleApplyStyleToAll = () => {
    if (project.textLayers.length === 0) return;
    const palette = getSubtitleStylePalette(newStyle);
    onSaveTextLayers(
      project.textLayers.map((l) => ({
        ...l,
        style: newStyle,
        positionY: newPositionY,
        fontSize: newFontSize,
        color: palette.textColor,
        backgroundColor: palette.backgroundColor
      }))
    );
    toast.showSuccess(`Zastosowano styl, rozmiar i pozycję do wszystkich napisów (${project.textLayers.length}).`);
  };

  const handleDeleteLayer = (id: string) => {
    onSaveTextLayers(project.textLayers.filter((l) => l.id !== id));
  };

  const handleGenerateAi = async () => {
    if (getTotalTimelineDuration(project.timelineItems) <= 0 && project.audioTracks.length === 0) {
      setAiError('Dodaj najpierw klip z dźwiękiem lub nagranie audio na oś czasu.');
      return;
    }
    setIsGenerating(true);
    setAiError('');
    setAiStatus('Analizuję ścieżkę dźwiękową…');
    try {
      const { segments, totalDurationSec } = await transcribeProjectSubtitles(
        project,
        (msg) => setAiStatus(msg)
      );
      if (segments.length === 0) {
        toast.showInfo('Nie wykryto mowy ludzkiej w tym materiale.');
        return;
      }
      const generated = buildSubtitleLayersFromTranscription(
        segments,
        Math.max(getTotalTimelineDuration(project.timelineItems), totalDurationSec),
        newStyle,
        { positionY: newPositionY, fontSize: newFontSize }
      );
      onSaveTextLayers(generated);
      toast.showSuccess(`Wygenerowano ${generated.length} zsynchronizowanych napisów PL.`);
    } catch (reason) {
      setAiError(
        reason instanceof Error ? reason.message : 'Błąd podczas generowania napisów AI.'
      );
    } finally {
      setIsGenerating(false);
      setAiStatus('');
    }
  };

  const handleExportSrt = () => {
    if (sortedLayers.length === 0) return;
    const srt = exportSubtitlesToSrt(sortedLayers);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFileName(project.name, 'napisy')}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.showSuccess('Pobrano plik napisów (.srt).');
  };

  const handleImportSrt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseSrtToTextLayers(content);
      if (parsed.length === 0) {
        toast.showError('Nie znaleziono poprawnych napisów w pliku SRT.');
        return;
      }
      onSaveTextLayers(parsed);
      toast.showSuccess(`Zaimportowano ${parsed.length} napisów z pliku SRT.`);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,text/plain"
        onChange={handleImportSrt}
        className="hidden"
      />

      {/* AI Generation */}
      <section className="space-y-2.5">
        <button
          type="button"
          onClick={handleGenerateAi}
          disabled={isGenerating || aiAvailable === false}
          className="w-full min-h-[42px] px-3 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] disabled:opacity-45 text-[#071618] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          {isGenerating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>{isGenerating ? 'Rozpoznawanie mowy…' : 'Auto-napisy PL (z dźwięku)'}</span>
        </button>

        {aiStatus && <p className="text-[11px] text-[#A9B3C1]">{aiStatus}</p>}
        {aiAvailable === false && (
          <p className="text-[11px] text-[#A9B3C1]">
            Transkrypcja serwerowa jest obecnie niedostępna. Możesz dodawać napisy ręcznie lub wczytać plik SRT.
          </p>
        )}
        {aiError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => srtInputRef.current?.click()}
            className="min-h-[38px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span>Wczytaj SRT</span>
          </button>
          <button
            type="button"
            onClick={handleExportSrt}
            disabled={sortedLayers.length === 0}
            className="min-h-[38px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-40 text-[#F5F7FA] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#00C2CB]" />
            <span>Eksport SRT</span>
          </button>
        </div>
      </section>

      {/* Style, Size, Position & Manual add */}
      <section className="space-y-2.5 pt-3 border-t border-white/[0.08]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#F5F7FA]">Wygląd i nowy napis</span>
          <span className="font-mono tabular-nums text-[11px] text-[#00C2CB]">
            {formatTimeSimple(currentTime)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={newStyle}
            onChange={(e) => setNewStyle(e.target.value as SubtitleStyle)}
            aria-label="Styl napisu"
            className="toolbar-select h-9 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs text-white focus:border-[#00C2CB] focus:outline-none"
          >
            <option value="cinematic">Kinowy</option>
            <option value="karaoke">Karaoke (słowo po słowie)</option>
            <option value="standard">Klasyczny</option>
            <option value="minimal">Minimalny (bez tła)</option>
          </select>
          <input
            type="number"
            step="0.5"
            min="0.4"
            max="3600"
            value={newDuration}
            onChange={(e) => setNewDuration(e.target.value)}
            aria-label="Czas trwania w sekundach"
            className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.12] text-xs font-mono tabular-nums text-white focus:border-[#00C2CB] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#A9B3C1]">Rozmiar czcionki</span>
            <span className="font-mono tabular-nums text-white">{newFontSize} px</span>
          </div>
          <input
            type="range"
            min={12}
            max={72}
            step={1}
            value={newFontSize}
            aria-label="Rozmiar czcionki napisów"
            onChange={(e) => setNewFontSize(parseInt(e.target.value, 10))}
            className="w-full cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-3 gap-1">
          {POSITION_PRESETS.map((pos) => {
            const active = Math.abs(newPositionY - pos.value) < 0.08;
            return (
              <button
                key={pos.label}
                type="button"
                aria-pressed={active}
                onClick={() => setNewPositionY(pos.value)}
                className={`h-8 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#00C2CB]/15 border border-[#00C2CB] text-[#2DD4DF] font-semibold'
                    : 'bg-[#0B0C0E] border border-white/[0.08] text-[#A9B3C1] hover:text-white'
                }`}
              >
                {pos.label}
              </button>
            );
          })}
        </div>

        {sortedLayers.length > 0 && (
          <button
            type="button"
            onClick={handleApplyStyleToAll}
            className="w-full min-h-[34px] rounded-lg bg-[#00C2CB]/12 hover:bg-[#00C2CB]/22 border border-[#00C2CB]/35 text-[#2DD4DF] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Zastosuj styl i rozmiar do wszystkich ({sortedLayers.length})</span>
          </button>
        )}

        <textarea
          rows={2}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Wpisz treść nowego napisu..."
          className="w-full rounded-lg bg-[#0B0C0E] border border-white/[0.12] px-2.5 py-2 text-xs text-white placeholder:text-[#7B8696] focus:border-[#00C2CB] focus:outline-none resize-none"
        />
        <button
          type="button"
          onClick={handleAddCue}
          disabled={!newText.trim()}
          className="w-full min-h-[38px] rounded-lg bg-[#1D2026] hover:bg-[#262A32] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[#00C2CB]" />
          <span>Dodaj napis w miejscu kursora</span>
        </button>
      </section>

      {/* Cue list */}
      <section className="space-y-2 pt-3 border-t border-white/[0.08]">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#F5F7FA]">Lista napisów ({sortedLayers.length})</span>
          </div>
          {sortedLayers.length > 0 && (
            <p className="text-[11px] text-[#7B8696]">
              Przesuwaj napisy na osi T1 lub ustaw wysokość bezpośrednio na podglądzie.
            </p>
          )}
        </div>
        {sortedLayers.length === 0 ? (
          <p className="text-[11px] text-[#7B8696] py-3 text-center">
            Brak napisów na ścieżce T1.
          </p>
        ) : (
          <div className="space-y-2">
            {sortedLayers.map((layer) => (
              <div
                key={layer.id}
                className="rounded-lg bg-[#1D2026] border border-white/[0.06] p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSeek(layer.timelineStart)}
                    className="font-mono tabular-nums text-[11px] text-[#00C2CB] hover:underline cursor-pointer"
                  >
                    {formatTimeSimple(layer.timelineStart)} → {formatTimeSimple(layer.timelineStart + layer.duration)}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteLayer(layer.id)}
                    aria-label="Usuń napis"
                    className="w-7 h-7 flex items-center justify-center rounded-md text-[#A9B3C1] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={layer.text}
                  aria-label="Treść napisu"
                  onChange={(e) => handleUpdateLayer(layer.id, { text: e.target.value })}
                  className="w-full bg-[#0B0C0E] border border-white/[0.1] rounded-md px-2 py-1.5 text-xs text-white focus:border-[#00C2CB] focus:outline-none"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={layer.style}
                    onChange={(e) =>
                      handleUpdateLayer(layer.id, { style: e.target.value as SubtitleStyle })
                    }
                    aria-label="Styl tego napisu"
                    className="toolbar-select h-8 px-1.5 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  >
                    <option value="cinematic">Kinowy</option>
                    <option value="karaoke">Karaoke</option>
                    <option value="standard">Klasyczny</option>
                    <option value="minimal">Minimalny</option>
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    min="0.4"
                    max="3600"
                    value={layer.duration}
                    aria-label="Czas trwania napisu w sekundach"
                    onChange={(e) => {
                      const next = parseFloat(e.target.value);
                      if (Number.isFinite(next) && next >= 0.4) {
                        handleUpdateLayer(layer.id, {
                          duration: Math.min(3600, Math.round(next * 10) / 10)
                        });
                      }
                    }}
                    className="h-8 px-2 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] font-mono tabular-nums text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  />
                  <input
                    type="number"
                    min={12}
                    max={72}
                    value={layer.fontSize}
                    aria-label="Rozmiar czcionki napisu"
                    onChange={(e) => {
                      const next = parseInt(e.target.value, 10);
                      if (Number.isFinite(next) && next >= 12) {
                        handleUpdateLayer(layer.id, {
                          fontSize: Math.min(72, Math.max(12, next))
                        });
                      }
                    }}
                    className="h-8 px-2 rounded-md bg-[#0B0C0E] border border-white/[0.08] text-[11px] font-mono tabular-nums text-[#F5F7FA] focus:border-[#00C2CB] focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
