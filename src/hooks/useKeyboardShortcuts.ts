import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const state = useAppStore.getState();
      const keyLower = e.key.toLowerCase();

      // Ctrl/Cmd + K: Global Omnibox Search (with Korean Choseong)
      if (mod && keyLower === 'k') {
        e.preventDefault();
        state.setSearchModalOpen(!state.searchModalOpen);
        return;
      }

      // Ctrl/Cmd + F or Ctrl/Cmd + H: In-Note Find & Replace
      if (mod && !e.shiftKey && (keyLower === 'f' || keyLower === 'h')) {
        e.preventDefault();
        state.setFindReplaceOpen(true);
        return;
      }

      // Ctrl/Cmd + /: Keyboard Shortcut Cheat Sheet
      if (mod && e.key === '/') {
        e.preventDefault();
        state.setShortcutsModalOpen(!state.shortcutsModalOpen);
        return;
      }

      // Ctrl/Cmd + Shift + G: Open Google Research Tab immediately
      if (mod && e.shiftKey && keyLower === 'g') {
        e.preventDefault();
        state.openGoogleResearch();
        return;
      }

      // Ctrl/Cmd + S: Immediate Local Save
      if (mod && keyLower === 's') {
        e.preventDefault();
        state.flushSaveActiveNote().catch(() => undefined);
        return;
      }

      // Ctrl/Cmd + \: Toggle Left Sidebar
      if (mod && e.key === '\\') {
        e.preventDefault();
        state.setLeftSidebarOpen(!state.leftSidebarOpen);
        return;
      }

      // Document & Canvas Undo / Redo shortcuts
      const activeEl = document.activeElement as HTMLElement | null;
      const isEditingText =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.isContentEditable);

      if (state.activeNoteId) {
        const isUndo = mod && keyLower === 'z' && !e.shiftKey;
        const isRedo = (mod && keyLower === 'z' && e.shiftKey) || (mod && keyLower === 'y');

        // Explicit Document Undo/Redo anywhere via Ctrl/Cmd+Alt+Z / Y
        if (e.altKey && (isUndo || isRedo)) {
          e.preventDefault();
          if (isUndo) state.undoDocument(state.activeNoteId);
          else state.redoDocument(state.activeNoteId);
          return;
        }

        if (!isEditingText && (isUndo || isRedo)) {
          e.preventDefault();
          const canvasActive = state.penConfig.inputMode !== 'locked';
          if (canvasActive) {
            if (isUndo) state.undoCanvas(state.activeNoteId);
            else state.redoCanvas(state.activeNoteId);
          } else {
            if (isUndo) state.undoDocument(state.activeNoteId);
            else state.redoDocument(state.activeNoteId);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
