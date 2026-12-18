import React, { useState, useEffect } from 'react';
import {
  Film,
  Scissors,
  Download,
  Settings,
  Undo2,
  Redo2,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Save,
  Edit2,
  Cloud,
  Smartphone,
  AlertCircle,
  Check,
  Loader2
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
  hideMobileBottomNav?: boolean;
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
  onOpenSaveDestination,
  hideMobileBottomNav = false
}: StudioLayoutProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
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
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setIsMobileDrawerOpen(false);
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

  // Single canonical place for secondary utilities (no header/panel duplication)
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
    <div className="studio-shell h-[100dvh] w-full flex overflow-hidden bg-[#0B0C0E] text-[#F5F7FA]">
      {/* Mobile Utilities Drawer (single home for secondary actions on phone) */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex animate-fade-in">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu studia"
            className="relative w-[78vw] max-w-[300px] h-full bg-[#14161A] border-r border-white/[0.08] flex flex-col justify-between p-4 z-10 pt-safe pb-safe"
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#00C2CB] text-[#071618] flex items-center justify-center shrink-0">
                    <Scissors className="w-4 h-4 stroke-[2.4]" />
                  </div>
                  <span className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap">
                    Kapi-Studio
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#A9B3C1] hover:text-white bg-[#1D2026] cursor-pointer"
                  aria-label="Zamknij menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                <p className="px-2 pb-1 text-xs font-medium text-[#7B8696]">Obszar roboczy</p>
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsMobileDrawerOpen(false);
                        onTabChange(item.id);
                      }}
                      className={`w-full flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#00C2CB] text-[#071618] font-semibold'
                          : 'text-[#F5F7FA] hover:bg-[#1D2026] font-medium'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#071618]' : 'text-[#A9B3C1]'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-2 border-t border-white/[0.08]">
                <p className="px-2 pb-1 text-xs font-medium text-[#7B8696]">Dodatkowe</p>
                {utilityTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setIsMobileDrawerOpen(false);
                        tool.action();
                      }}
                      className="w-full flex items-center gap-3 px-3 min-h-[46px] rounded-xl text-sm font-medium text-[#F5F7FA] hover:bg-[#1D2026] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Icon className="w-4 h-4 text-[#00C2CB] shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {cloudUserEmail && (
              <div className="pt-3 border-t border-white/[0.08] text-xs text-[#A9B3C1]">
                <p className="text-[#7B8696]">Synchronizacja w chmurze</p>
                <p className="truncate font-medium text-[#F5F7FA] mt-0.5">{cloudUserEmail}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Desktop Collapsible Navigation Rail */}
      <aside
        aria-label="Nawigacja główna"
        className={`hidden lg:flex shrink-0 h-full flex-col justify-between bg-[#14161A] border-r border-white/[0.08] transition-[width] duration-200 ${
          isSidebarCollapsed ? 'w-[68px]' : 'w-[224px]'
        }`}
      >
        <div
          className={`h-[52px] border-b border-white/[0.08] flex items-center ${
            isSidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-3'
          }`}
        >
          {!isSidebarCollapsed && (
            <button
              type="button"
              onClick={() => onTabChange('montage')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
              title="Kapi-Studio"
            >
              <div className="w-7 h-7 rounded-lg bg-[#00C2CB] text-[#071618] flex items-center justify-center shrink-0">
                <Scissors className="w-4 h-4 stroke-[2.4]" />
              </div>
              <span className="font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap truncate">
                Kapi-Studio
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0 transition-colors"
            aria-label={isSidebarCollapsed ? 'Rozwiń pasek boczny' : 'Zwiń pasek boczny'}
            title={isSidebarCollapsed ? 'Rozwiń menu (Ctrl+B)' : 'Zwiń menu (Ctrl+B)'}
          >
            {isSidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1 custom-scrollbar">
          {!isSidebarCollapsed && (
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[#7B8696]">Obszar roboczy</p>
          )}
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={isSidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center ${
                  isSidebarCollapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
                } h-10 rounded-xl text-sm transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#00C2CB] text-[#071618] font-semibold'
                    : 'text-[#A9B3C1] hover:text-white hover:bg-white/[0.05] font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#071618]' : 'text-[#A9B3C1]'}`}
                />
                {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="px-2.5 py-3 border-t border-white/[0.08] space-y-1">
          {!isSidebarCollapsed && (
            <p className="px-2.5 pb-1 text-[11px] font-medium text-[#7B8696]">Chmura i dodatki</p>
          )}
          {utilityTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.action}
                title={isSidebarCollapsed ? tool.label : undefined}
                className={`w-full flex items-center ${
                  isSidebarCollapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
                } h-9 rounded-xl text-[13px] font-medium text-[#A9B3C1] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap`}
              >
                <Icon className="w-4 h-4 text-[#00C2CB] shrink-0" />
                {!isSidebarCollapsed && <span className="truncate">{tool.label}</span>}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Focused 3-Zone Top Bar */}
        <header className="h-[52px] shrink-0 bg-[#14161A] border-b border-white/[0.08] px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 z-30">
          {/* Zone 1: Mobile Menu Trigger + Editable Project Title */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#F5F7FA] bg-[#1D2026] hover:bg-[#262A32] cursor-pointer shrink-0 transition-colors"
              aria-label="Otwórz menu"
            >
              <Menu className="w-4 h-4" />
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
                className="bg-[#0B0C0E] border border-[#00C2CB] rounded-lg px-2.5 py-1 text-sm font-semibold text-white w-full max-w-[280px] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingName(true)}
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.05] text-left min-w-0 max-w-[300px] cursor-pointer group transition-colors"
                title="Kliknij, aby zmienić nazwę projektu"
              >
                <span className="font-display font-semibold text-sm text-white truncate">
                  {projectName}
                </span>
                <Edit2 className="w-3.5 h-3.5 text-[#7B8696] group-hover:text-[#00C2CB] shrink-0 transition-colors" />
              </button>
            )}
          </div>

          {/* Zone 2: History Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer transition-colors"
              aria-label="Cofnij"
              title="Cofnij (Ctrl+Z)"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer transition-colors"
              aria-label="Ponów"
              title="Ponów (Ctrl+Y)"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {/* Zone 3: Single Save Status + Primary Export CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSaveDestination || onSaveNow}
              title={onOpenSaveDestination ? 'Wybierz miejsce zapisu projektu (Ctrl+S)' : saveTitle}
              aria-label={onOpenSaveDestination ? 'Wybierz miejsce zapisu projektu' : saveTitle}
              className={`h-9 sm:h-8 px-2.5 flex items-center gap-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                hasError
                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25'
                  : saveStatus === 'unsaved'
                    ? 'bg-[#00C2CB]/15 text-[#2DD4DF] border border-[#00C2CB]/40 hover:bg-[#00C2CB]/25'
                    : 'bg-[#1D2026] text-[#A9B3C1] hover:text-white hover:bg-[#262A32] border border-white/[0.06]'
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
                className="hidden md:flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#00C2CB] hover:bg-[#2DD4DF] text-[#071618] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Eksportuj</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col pb-[calc(62px+env(safe-area-inset-bottom))] lg:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (hidden in MontageView so CapCut contextual bar sits cleanly at the bottom) */}
      {!hideMobileBottomNav && (
        <nav
          aria-label="Nawigacja mobilna"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(60px+env(safe-area-inset-bottom))] bg-[#14161A]/95 backdrop-blur-md border-t border-white/[0.08] px-1.5 pb-safe grid grid-cols-4 items-center"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-h-[46px] rounded-xl transition-colors cursor-pointer ${
                  isActive ? 'text-[#00C2CB] font-semibold bg-[#00C2CB]/[0.08]' : 'text-[#A9B3C1] hover:text-white'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {installHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Instalacja Kapi-Studio"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setInstallHelpOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Zainstaluj Kapi-Studio</h2>
                <p className="mt-1 text-xs text-[#A9B3C1]">
                  Aplikacja uruchomi się w osobnym oknie i zachowa lokalne projekty offline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInstallHelpOpen(false)}
                aria-label="Zamknij"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-[#A9B3C1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-white/[0.08] text-xs leading-relaxed text-[#A9B3C1]">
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
              className="h-10 w-full rounded-lg bg-[#00C2CB] text-xs font-bold text-[#071618] hover:bg-[#2DD4DF] cursor-pointer"
            >
              Gotowe
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
