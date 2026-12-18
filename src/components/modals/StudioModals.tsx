import React from 'react';
import { X, Bookmark } from 'lucide-react';
import type { ProjectTemplate } from '../../types/project';
import { COLOR_GRADE_PRESETS } from '../../core/timelineEngine';
import { PROJECT_TEMPLATES } from '../../core/demoProject';

function ModalFrame({
  title,
  subtitle,
  onClose,
  children
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] bg-[#14161A] border border-white/[0.1] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-base font-bold text-white">{title}</h2>
            {subtitle && <p className="text-xs text-[#A9B3C1] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Zamknij ${title}`}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 custom-scrollbar">{children}</div>
      </div>
    </div>
  );
}

export function TemplatesModal({
  isOpen,
  onClose,
  onApplyTemplate
}: {
  isOpen: boolean;
  onClose: () => void;
  onApplyTemplate: (template: ProjectTemplate) => void;
}) {
  if (!isOpen) return null;

  return (
    <ModalFrame
      title="Formaty projektów"
      subtitle="Wybierz proporcje, klatkaż i styl kolorów dla bieżącego projektu."
      onClose={onClose}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        {PROJECT_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            onClick={() => {
              onApplyTemplate(tpl);
              onClose();
            }}
            className="text-left p-4 rounded-xl bg-[#1D2026] hover:bg-[#262A32] border border-white/[0.08] hover:border-[#00C2CB]/60 transition-colors space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-white">{tpl.title}</span>
              <Bookmark className="w-4 h-4 text-[#00C2CB] shrink-0" />
            </div>
            <p className="text-[#A9B3C1] leading-relaxed">{tpl.subtitle}</p>
            <p className="font-mono tabular-nums text-[11px] text-[#2DD4DF] pt-1">
              {tpl.aspectRatio} · {tpl.fps} FPS · {COLOR_GRADE_PRESETS[tpl.colorPreset].name}
            </p>
          </button>
        ))}
      </div>
    </ModalFrame>
  );
}
