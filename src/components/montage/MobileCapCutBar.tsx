import React from 'react';
import {
  Wand2,
  Film,
  Type,
  Music,
  Palette,
  Maximize,
  ChevronLeft,
  Scissors,
  Gauge,
  Volume2,
  Blend,
  Crop,
  Copy,
  Trash2,
  Download
} from 'lucide-react';

export type MobileCapCutSheet =
  | null
  | 'media'
  | 'subtitles'
  | 'audio'
  | 'color'
  | 'inspector'
  | 'format';

interface MobileCapCutBarProps {
  hasSelectedClip: boolean;
  activeSheet: MobileCapCutSheet;
  onDeselectClip: () => void;
  onOpenSmartMontage: () => void;
  onOpenSheet: (sheet: Exclude<MobileCapCutSheet, null>) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onOpenExport?: () => void;
}

interface BarAction {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
  accent?: boolean;
  danger?: boolean;
  onClick: () => void;
}

export function MobileCapCutBar({
  hasSelectedClip,
  activeSheet,
  onDeselectClip,
  onOpenSmartMontage,
  onOpenSheet,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onOpenExport
}: MobileCapCutBarProps) {
  const defaultActions: BarAction[] = [
    {
      id: 'smart',
      label: 'Auto AI',
      icon: Wand2,
      accent: true,
      onClick: onOpenSmartMontage
    },
    {
      id: 'media',
      label: 'Media',
      icon: Film,
      active: activeSheet === 'media',
      onClick: () => onOpenSheet('media')
    },
    {
      id: 'subtitles',
      label: 'Tekst',
      icon: Type,
      active: activeSheet === 'subtitles',
      onClick: () => onOpenSheet('subtitles')
    },
    {
      id: 'audio',
      label: 'Audio',
      icon: Music,
      active: activeSheet === 'audio',
      onClick: () => onOpenSheet('audio')
    },
    {
      id: 'color',
      label: 'Kolor',
      icon: Palette,
      active: activeSheet === 'color',
      onClick: () => onOpenSheet('color')
    },
    {
      id: 'format',
      label: 'Format',
      icon: Maximize,
      active: activeSheet === 'format',
      onClick: () => onOpenSheet('format')
    },
    ...(onOpenExport
      ? [
          {
            id: 'export',
            label: 'Eksport',
            icon: Download,
            onClick: onOpenExport
          }
        ]
      : [])
  ];

  const clipActions: BarAction[] = [
    {
      id: 'back',
      label: 'Wstecz',
      icon: ChevronLeft,
      onClick: onDeselectClip
    },
    {
      id: 'split',
      label: 'Podziel',
      icon: Scissors,
      accent: true,
      onClick: onSplitAtPlayhead
    },
    {
      id: 'speed',
      label: 'Prędkość',
      icon: Gauge,
      active: activeSheet === 'inspector',
      onClick: () => onOpenSheet('inspector')
    },
    {
      id: 'volume',
      label: 'Dźwięk',
      icon: Volume2,
      active: activeSheet === 'audio',
      onClick: () => onOpenSheet('audio')
    },
    {
      id: 'transition',
      label: 'Przejścia',
      icon: Blend,
      active: activeSheet === 'inspector',
      onClick: () => onOpenSheet('inspector')
    },
    {
      id: 'color',
      label: 'Kolor',
      icon: Palette,
      active: activeSheet === 'color',
      onClick: () => onOpenSheet('color')
    },
    {
      id: 'crop',
      label: 'Kadruj',
      icon: Crop,
      active: activeSheet === 'format',
      onClick: () => onOpenSheet('format')
    },
    {
      id: 'duplicate',
      label: 'Kopiuj',
      icon: Copy,
      onClick: onDuplicateSelected
    },
    {
      id: 'delete',
      label: 'Usuń',
      icon: Trash2,
      danger: true,
      onClick: onDeleteSelected
    }
  ];

  const actions = hasSelectedClip ? clipActions : defaultActions;

  return (
    <nav
      aria-label={hasSelectedClip ? 'Narzędzia zaznaczonego klipu' : 'Narzędzia montażu'}
      data-testid="mobile-capcut-bar"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(62px+env(safe-area-inset-bottom))] bg-[#14161A]/96 backdrop-blur-md border-t border-white/[0.08] pb-safe flex items-center"
    >
      <div className="w-full flex items-center gap-0.5 overflow-x-auto no-scrollbar px-1.5">
        {actions.map((action) => {
          const Icon = action.icon;
          const colorClass = action.danger
            ? 'text-rose-300 hover:text-rose-200'
            : action.active
              ? 'text-[#00C2CB] bg-[#00C2CB]/[0.12]'
              : action.accent
                ? 'text-[#2DD4DF] hover:text-white'
                : 'text-[#A9B3C1] hover:text-white';
          return (
            <button
              key={action.id}
              type="button"
              onClick={action.onClick}
              className={`min-w-[60px] flex-1 min-h-[48px] px-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${colorClass}`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[11px] leading-none font-medium whitespace-nowrap">
                {action.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
