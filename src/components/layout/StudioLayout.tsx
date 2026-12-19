import React, { useState, useEffect, useRef } from 'react';
import {
  Film,
  Scissors,
  Download,
  Settings,
  Undo2,
  Redo2,
  Bookmark,
  X,
  Save,
  Edit2,
  Cloud,
  Smartphone,
  AlertCircle,
  Check,
  Loader2,
  MoreVertical
} from 'lucide-react';

export type StudioTab = 'montage' | 'media' | 'export' | 'settings';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface StudioLayoutProps {
  children: React.ReactNode;
  activeTab: StudioTab;
  onTabChange: (tab: StudioTab) => void;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  saveStatus: 'saved' | 'saving' | 'unsaved' | 'error';
  lastSavedAt: string | null;
  cloudStatus?: 'off' | 'syncing' | 'synced' | 'error';
  cloudUserEmail?: string | null;
  onSaveNow: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenTemplates: () => void;
  onOpenDrive: () => void;
  onOpenSaveDestination?: () => void;
}

const NAV_ITEMS: Array<{
  id: StudioTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'montage', label: 'Edytor', icon: Scissors },
  { id: 'media', label: 'Biblioteka', icon: Film },
  { id: 'export', label: 'Eksport', icon: Download },
  { id: 'settings', label: 'Projekt', icon: Settings }
];

export function StudioLayout({
  children,
  activeTab,
  onTabChange,
  projectName,
  onProjectNameChange,
  saveStatus,
  lastSavedAt,
  cloudStatus = 'off',
  cloudUserEmail = null,
  onSaveNow,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenTemplates,
  onOpenDrive,
  onOpenSaveDestination
}: StudioLayoutProps) {
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [appInstalled, setAppInstalled] = useState(
    typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );

  useEffect(() => {
    if (!isEditingName) setDraftName(projectName);
  }, [projectName, isEditingName]);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setAppInstalled(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!isMoreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isMoreMenuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      if (e.key === 'Escape') {
        setIsMoreMenuOpen(false);
        setInstallHelpOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const commitName = () => {
    setIsEditingName(false);
    const cleaned = draftName.trim();
    if (cleaned && cleaned !== projectName) {
      onProjectNameChange(cleaned);
    } else {
      setDraftName(projectName);
    }
  };

  const handleInstallApp = async () => {
    if (appInstalled) return;
    if (!installPrompt) {
      setInstallHelpOpen(true);
      return;
    }
    try {
      await installPrompt.prompt();
      const result = await installPrompt.userChoice;
      if (result.outcome === 'accepted') setAppInstalled(true);
    } finally {
      setInstallPrompt(null);
    }
  };

  const utilityTools = [
    { id: 'templates', label: 'Formaty', icon: Bookmark, action: onOpenTemplates },
    { id: 'drive', label: 'Dysk Google', icon: Cloud, action: onOpenDrive },
    ...(!appInstalled
      ? [{ id: 'install', label: 'Zainstaluj aplikację', icon: Smartphone, action: handleInstallApp }]
      : [])
  ];

  const isBusySaving = saveStatus === 'saving' || cloudStatus === 'syncing';
  const hasError = saveStatus === 'error' || cloudStatus === 'error';

  const saveLabel = isBusySaving
    ? 'Zapisywanie'
    : hasError
      ? 'Błąd zapisu'
      : saveStatus === 'unsaved'
        ? 'Zapisz'
        : cloudStatus === 'synced'
          ? 'W chmurze'
          : lastSavedAt
            ? `${lastSavedAt}`
            : 'Zapisano';

  const saveTitle =
    hasError
      ? 'Nie udało się zapisać zmian — kliknij, aby spróbować ponownie (Ctrl+S)'
      : cloudUserEmail && cloudStatus === 'synced'
        ? `Zapisano lokalnie i zsynchronizowano z kontem ${cloudUserEmail} (Ctrl+S)`
        : 'Zapisz projekt (Ctrl+S)';

  return (
    <div className="studio-shell h-[100dvh] min-h-0 w-full flex flex-col overflow-hidden bg-[#0B0C0E] text-[#F5F7FA]">
      {/* Responsive top bar: compact on phones, full navigation on desktop. */}
      <header className="h-[calc(50px+env(safe-area-inset-top))] shrink-0 pt-[env(safe-area-inset-top)] bg-[#121418]/95 backdrop-blur-md border-b border-white/[0.08] shadow-[inset_0_-1px_0_rgba(255,255,255,0.03)] px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3 z-30">
        {/* Zone 1: Brand Mark + Editable Project Title */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onTabChange('montage')}
            className="flex items-center gap-2 shrink-0 cursor-pointer group lg:pr-3 lg:mr-0.5 lg:border-r lg:border-white/[0.08]"
            title="Kapi-Studio"
            aria-label="Kapi-Studio — przejdź do edytora"
          >
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#2DD4DF] to-[#0099A3] text-[#051416] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform group-hover:scale-105">
              <Scissors className="w-3.5 h-3.5 stroke-[2.4]" />
            </div>
            <span className="hidden lg:inline font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap">
              Kapi-Studio
            </span>
          </button>

          {isEditingName ? (
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') {
                  setDraftName(projectName);
                  setIsEditingName(false);
                }
              }}
              aria-label="Nazwa projektu"
              autoFocus
              className="bg-[#0B0C0E] border border-[#00C2CB] rounded-lg px-2.5 py-1 text-sm font-semibold text-white w-full max-w-[240px] focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingName(true)}
              className="flex items-center gap-1.5 px-1.5 py-1.5 rounded-lg hover:bg-white/[0.05] text-left min-w-0 max-w-[240px] sm:max-w-[280px] cursor-pointer group transition-colors"
              title="Kliknij, aby zmienić nazwę projektu"
            >
              <span className="font-display font-semibold text-sm text-white truncate">
                {projectName}
              </span>
              <Edit2 className="w-3.5 h-3.5 text-[#7E8A9B] group-hover:text-[#2DD4DF] shrink-0 transition-colors" />
            </button>
          )}
        </div>

        {/* Zone 2: History Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#B4BECC] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 active:scale-95 cursor-pointer transition-all"
            aria-label="Cofnij"
            title="Cofnij (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#B4BECC] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 active:scale-95 cursor-pointer transition-all"
            aria-label="Ponów"
            title="Ponów (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop primary navigation */}
        <nav
          aria-label="Nawigacja główna"
          className="hidden xl:flex items-center gap-1 shrink-0 rounded-xl border border-white/[0.07] bg-[#0B0C0E] p-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTabChange(item.id);
                  setIsMoreMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`h-8 px-2.5 2xl:px-3 rounded-lg flex items-center justify-center gap-1.5 text-[11px] 2xl:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#00C2CB]/15 text-[#2DD4DF] shadow-[inset_0_0_0_1px_rgba(0,194,203,0.18)]'
                    : 'text-[#A9B3C1] hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Utilities + Save Destination + Export */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Desktop inline utilities */}
          <div className="hidden 2xl:flex items-center gap-1 pr-1.5 mr-0.5 border-r border-white/[0.08]">
            {utilityTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={tool.action}
                  title={tool.label}
                  className="h-8 px-2.5 flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#B4BECC] hover:text-white hover:bg-white/[0.06] active:scale-95 cursor-pointer whitespace-nowrap transition-all"
                >
                  <Icon className="w-3.5 h-3.5 text-[#00C2CB] shrink-0" />
                  <span>{tool.label === 'Zainstaluj aplikację' ? 'Zainstaluj' : tool.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenSaveDestination || onSaveNow}
            title={onOpenSaveDestination ? 'Wybierz miejsce zapisu projektu (Ctrl+S)' : saveTitle}
            aria-label={onOpenSaveDestination ? 'Wybierz miejsce zapisu projektu' : saveTitle}
            className={`h-8 px-2.5 flex items-center gap-1.5 rounded-lg text-xs font-medium active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              hasError
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25'
                : saveStatus === 'unsaved'
                  ? 'bg-[#00C2CB]/15 text-[#2DD4DF] border border-[#00C2CB]/40 hover:bg-[#00C2CB]/25'
                  : 'bg-[#1B1E24] text-[#B4BECC] hover:text-white hover:bg-[#252932] border border-white/[0.07]'
            }`}
          >
            {isBusySaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00C2CB]" />
            ) : hasError ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : saveStatus === 'saved' ? (
              <Check className="w-3.5 h-3.5 text-[#22C55E]" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline font-mono tabular-nums text-[11px]">{saveLabel}</span>
          </button>

          {activeTab !== 'export' && (
            <button
              type="button"
              onClick={() => onTabChange('export')}
              aria-label="Eksportuj projekt"
              title="Eksportuj gotowy film"
              className="hidden sm:flex h-8 px-3 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#061517] text-xs font-bold active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0 items-center justify-center gap-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
            >
              <Download className="w-3.5 h-3.5 stroke-[2.4]" />
              <span>Eksportuj</span>
            </button>
          )}

          {/* Mobile compact right-side utilities popover (Formaty / Dysk Google / Zainstaluj) */}
          <div ref={moreMenuRef} className="relative 2xl:hidden">
            <button
              type="button"
              onClick={() => setIsMoreMenuOpen((prev) => !prev)}
              aria-label="Więcej narzędzi"
              aria-expanded={isMoreMenuOpen}
              aria-haspopup="menu"
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#1B1E24] hover:bg-[#252932] border border-white/[0.07] text-[#B4BECC] hover:text-white active:scale-95 transition-all cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMoreMenuOpen && (
              <div
                role="menu"
                aria-label="Dodatkowe narzędzia"
                className="animate-fade-slide-in absolute right-0 top-10 w-[min(18rem,calc(100vw-1rem))] max-h-[min(70dvh,520px)] overflow-y-auto custom-scrollbar rounded-2xl bg-[#161920] border border-white/[0.1] shadow-[0_16px_40px_rgba(0,0,0,0.72)] p-1.5 z-50"
              >
                {utilityTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        tool.action();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 min-h-[42px] rounded-xl text-xs font-medium text-[#F5F7FA] hover:bg-white/[0.06] active:scale-[0.98] transition-all cursor-pointer text-left"
                    >
                      <Icon className="w-4 h-4 text-[#2DD4DF] shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Active View Viewport (100% full width across all breakpoints) */}
      <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col pb-[calc(58px+env(safe-area-inset-bottom))] xl:pb-0">
        {children}
      </main>

      {/* Mobile and tablet navigation; desktop uses the top navigation. */}
      <nav
        aria-label="Nawigacja główna"
        className="fixed bottom-0 left-0 right-0 z-40 h-[calc(58px+env(safe-area-inset-bottom))] xl:hidden bg-[#121418]/96 backdrop-blur-md border-t border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] px-1.5 pb-safe flex items-center justify-center"
      >
        <div className="w-full max-w-2xl grid grid-cols-4 gap-1 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] rounded-xl active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[#2DD4DF] font-semibold bg-[#00C2CB]/[0.12]'
                    : 'text-[#A9B3C1] hover:text-white hover:bg-white/[0.04] font-medium'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2px] rounded-full bg-[#2DD4DF]"
                  />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="text-[11px] leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {installHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Instalacja Kapi-Studio"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setInstallHelpOpen(false)}
        >
          <div
            className="studio-card w-full max-w-md space-y-4 rounded-2xl border border-white/[0.09] bg-[#14161A] p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Zainstaluj Kapi-Studio</h2>
                <p className="mt-1 text-xs text-[#B4BECC]">
                  Aplikacja uruchomi się w osobnym oknie i zachowa lokalne projekty offline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInstallHelpOpen(false)}
                aria-label="Zamknij"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-[#B4BECC] hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-white/[0.08] text-xs leading-relaxed text-[#B4BECC]">
              <div className="py-2.5">
                <p className="font-semibold text-white">Android / Chrome</p>
                <p className="mt-0.5">Otwórz menu przeglądarki i wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.</p>
              </div>
              <div className="py-2.5">
                <p className="font-semibold text-white">iPhone / iPad</p>
                <p className="mt-0.5">W Safari kliknij „Udostępnij”, a następnie „Do ekranu początkowego”.</p>
              </div>
              <div className="py-2.5">
                <p className="font-semibold text-white">Komputer / Chrome / Edge</p>
                <p className="mt-0.5">Kliknij ikonę instalacji w pasku adresu przeglądarki.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInstallHelpOpen(false)}
              className="h-10 w-full rounded-xl bg-[#00C2CB] text-xs font-bold text-[#061517] hover:bg-[#2DD4DF] active:scale-[0.98] transition-all cursor-pointer"
            >
              Gotowe
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
