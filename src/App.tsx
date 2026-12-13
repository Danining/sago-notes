import { Globe, Network, Search, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { GoogleResearchPanel } from './components/GoogleResearchPanel';
import { GraphView } from './components/GraphView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { NoteWorkspace } from './components/NoteWorkspace';
import { PomodoroStatsModal } from './components/PomodoroStatsModal';
import { RightPanel } from './components/RightPanel';
import { SearchModal } from './components/SearchModal';
import { Sidebar } from './components/Sidebar';
import { SplitNotePane } from './components/SplitNotePane';
import { useDeviceMode } from './hooks/useDeviceMode';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useAppStore } from './store/useAppStore';

// Lazy-load closed-at-startup modals to slim down initial JS bundle (Workbox precaches every chunk for 100% offline use).
// SearchModal (instant Ctrl+K) and PomodoroStatsModal (background countdown ticker) intentionally remain eager.
const ExportSagoModal = lazy(() =>
  import('./components/ExportSagoModal').then((m) => ({ default: m.ExportSagoModal }))
);
const NoteLockModal = lazy(() =>
  import('./components/NoteLockModal').then((m) => ({ default: m.NoteLockModal }))
);
const ReviewHubModal = lazy(() =>
  import('./components/ReviewHubModal').then((m) => ({ default: m.ReviewHubModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const VersionHistoryModal = lazy(() =>
  import('./components/VersionHistoryModal').then((m) => ({ default: m.VersionHistoryModal }))
);

export function App() {
  const initialized = useAppStore((s) => s.initialized);
  const initialize = useAppStore((s) => s.initialize);
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const splitNoteId = useAppStore((s) => s.splitNoteId);
  const leftSidebarOpen = useAppStore((s) => s.leftSidebarOpen);
  const rightPanelOpen = useAppStore((s) => s.rightPanelOpen);
  const mobileTab = useAppStore((s) => s.mobileTab);
  const mobileExploreView = useAppStore((s) => s.mobileExploreView);
  const tabletRightDrawerOpen = useAppStore((s) => s.tabletRightDrawerOpen);
  const graphModalOpen = useAppStore((s) => s.graphModalOpen);
  const settingsModalOpen = useAppStore((s) => s.settingsModalOpen);
  const exportModalOpen = useAppStore((s) => s.exportModalOpen);
  const historyModalOpen = useAppStore((s) => s.historyModalOpen);
  const lockModalOpen = useAppStore((s) => s.lockModalOpen);
  const reviewModalOpen = useAppStore((s) => s.reviewModalOpen);
  const shortcutsModalOpen = useAppStore((s) => s.shortcutsModalOpen);
  const toasts = useAppStore((s) => s.toasts);

  const setLeftSidebarOpen = useAppStore((s) => s.setLeftSidebarOpen);
  const setRightPanelOpen = useAppStore((s) => s.setRightPanelOpen);
  const setTabletRightDrawerOpen = useAppStore((s) => s.setTabletRightDrawerOpen);
  const setGraphModalOpen = useAppStore((s) => s.setGraphModalOpen);
  const setSearchModalOpen = useAppStore((s) => s.setSearchModalOpen);
  const setMobileTab = useAppStore((s) => s.setMobileTab);
  const setMobileExploreView = useAppStore((s) => s.setMobileExploreView);
  const updatePenConfig = useAppStore((s) => s.updatePenConfig);
  const dismissToast = useAppStore((s) => s.dismissToast);

  const device = useDeviceMode();
  useKeyboardShortcuts();

  const [tabletLeftDrawer, setTabletLeftDrawer] = useState(false);

  // Bootstrap 100% Local-First IndexedDB & Minimal Permissions
  useEffect(() => {
    initialize();
  }, [initialize]);

  // Tablet S-Pen / Apple Pencil Ergonomics: automatically open floating pen toolbar in Tablet mode
  useEffect(() => {
    if (device.mode === 'tablet') {
      updatePenConfig({ toolbarVisible: true });
    }
  }, [device.mode, updatePenConfig]);

  // Stylus pen detection automatically unlocks pen-only drawing (unless drawing inside PDF/Sketch)
  useEffect(() => {
    if (device.lastPointerType === 'pen') {
      const target = useAppStore.getState().penConfig.activeCanvasTarget;
      updatePenConfig(
        target === 'page'
          ? { toolbarVisible: true, inputMode: 'pen-only' }
          : { toolbarVisible: true }
      );
    }
  }, [device.lastPointerType, updatePenConfig]);

  // Close fullscreen Knowledge Graph modal cleanly on Escape (unless SearchModal is layered above it)
  useEffect(() => {
    if (!graphModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !useAppStore.getState().searchModalOpen) {
        e.preventDefault();
        setGraphModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [graphModalOpen, setGraphModalOpen]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || null,
    [notes, activeNoteId]
  );

  if (!initialized) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)]" />
          <p className="text-xs font-medium">Sago Notes 로컬 서고를 여는 중...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* MODE 1: PC DESKTOP (>= 1024px) — 3-Column Split Layout (+ Optional Dual Split Note Pane) */}
      {device.mode === 'desktop' && (
        <>
          {leftSidebarOpen && (
            <div className="no-print w-[272px] shrink-0 border-r border-[var(--border-subtle)] h-full">
              <Sidebar />
            </div>
          )}

          <div className="flex min-w-0 flex-1 h-full overflow-hidden">
            <NoteWorkspace
              activeNote={activeNote}
              deviceMode="desktop"
              keyboardInset={0}
              onToggleLeftSidebar={() => setLeftSidebarOpen(!leftSidebarOpen)}
              onToggleRightPanel={() => setRightPanelOpen(!rightPanelOpen)}
            />
            {splitNoteId && <SplitNotePane />}
          </div>

          {rightPanelOpen && (
            <div className="no-print w-[336px] shrink-0 border-l border-[var(--border-subtle)] h-full">
              <RightPanel activeNote={activeNote} />
            </div>
          )}
        </>
      )}

      {/* MODE 2: TABLET (768px ~ 1023px) — Full Writing Canvas (+ Optional Split View) + Overlay Drawers */}
      {device.mode === 'tablet' && (
        <>
          <div className="flex min-w-0 flex-1 h-full overflow-hidden">
            <NoteWorkspace
              activeNote={activeNote}
              deviceMode="tablet"
              keyboardInset={device.keyboardInset}
              onToggleLeftSidebar={() => setTabletLeftDrawer((v) => !v)}
              onToggleRightPanel={() => setTabletRightDrawerOpen(!tabletRightDrawerOpen)}
            />
            {splitNoteId && <SplitNotePane />}
          </div>

          {tabletLeftDrawer && (
            <div
              className="fixed inset-0 z-40 flex bg-black/35 backdrop-blur-[1px]"
              onClick={() => setTabletLeftDrawer(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="h-full w-[300px] max-w-[82vw] border-r border-[var(--border-subtle)] shadow-2xl"
              >
                <Sidebar onCloseOverlay={() => setTabletLeftDrawer(false)} />
              </div>
            </div>
          )}

          {tabletRightDrawerOpen && (
            <div
              className="fixed inset-0 z-40 flex justify-end bg-black/35 backdrop-blur-[1px]"
              onClick={() => setTabletRightDrawerOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="h-full w-[348px] max-w-[88vw] border-l border-[var(--border-subtle)] shadow-2xl"
              >
                <RightPanel
                  activeNote={activeNote}
                  onCloseOverlay={() => setTabletRightDrawerOpen(false)}
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* MODE 3: MOBILE (<= 767px) — One-Hand Bottom Tabs + Keyboard Quick Bar + Google Research */}
      {device.mode === 'mobile' && (
        <div className="flex h-full w-full flex-col pb-14">
          {mobileTab === 'notes' && (
            <div className="flex-1 overflow-hidden">
              <Sidebar onCloseOverlay={() => setMobileTab('editor')} />
            </div>
          )}

          {mobileTab === 'editor' && (
            <NoteWorkspace
              activeNote={activeNote}
              deviceMode="mobile"
              keyboardInset={device.keyboardInset}
              onToggleLeftSidebar={() => setMobileTab('notes')}
              onToggleRightPanel={() => setMobileTab('graph')}
            />
          )}

          {mobileTab === 'graph' && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-sidebar)] p-1 flex-1">
                  <button
                    type="button"
                    onClick={() => setMobileExploreView('research')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                      mobileExploreView === 'research'
                        ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" /> 구글 조사
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileExploreView('graph')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                      mobileExploreView === 'graph'
                        ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Network className="h-3.5 w-3.5" /> 지식 그래프
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchModalOpen(true)}
                  title="노트 내부 통합 검색"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-[var(--accent-primary)]"
                >
                  <Search className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">
                {mobileExploreView === 'research' ? (
                  <GoogleResearchPanel activeNote={activeNote} />
                ) : (
                  <GraphView onSelectNoteCallback={() => setMobileTab('editor')} />
                )}
              </div>
            </div>
          )}

          <MobileBottomNav />
        </div>
      )}

      {/* Fullscreen Interactive Knowledge Graph Modal */}
      {graphModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setGraphModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sago Notes 지식 연결 그래프"
            onClick={(e) => e.stopPropagation()}
            style={{ boxShadow: 'var(--shadow-float)' }}
            className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">Sago Notes 지식 연결 그래프 (Graph View)</h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  노트 노드 클릭 시 해당 노트로 즉시 이동 · 태그 노드 클릭 시 태그 필터링
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGraphModalOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <GraphView onSelectNoteCallback={() => setGraphModalOpen(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Global Modals (Search & background Pomodoro stay eager; on-demand modals load lazily) */}
      <SearchModal />
      <PomodoroStatsModal />
      <Suspense fallback={null}>
        {settingsModalOpen && <SettingsModal />}
        {exportModalOpen && <ExportSagoModal />}
        {historyModalOpen && <VersionHistoryModal />}
        {lockModalOpen && <NoteLockModal />}
        {reviewModalOpen && <ReviewHubModal />}
        {shortcutsModalOpen && <ShortcutsModal />}
      </Suspense>

      {/* Toast Notifications (with optional 1-click Undo / Action button) */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-28 sm:bottom-5 right-3 sm:right-4 z-[60] flex max-w-[92vw] flex-col items-end gap-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              onClick={() => dismissToast(toast.id)}
              style={{ boxShadow: 'var(--shadow-float)' }}
              className={`pointer-events-auto flex items-center gap-2.5 cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-medium animate-sago-pop ${
                toast.tone === 'error'
                  ? 'border-red-500/40 bg-red-600 text-white'
                  : toast.tone === 'success'
                  ? 'border-emerald-500/40 bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  : toast.tone === 'warning'
                  ? 'border-amber-500/40 bg-amber-500 text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
            >
              <span>{toast.text}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className="shrink-0 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
                >
                  {toast.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
