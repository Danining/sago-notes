import { ArrowLeftRight, Columns2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { BlockEditor } from './BlockEditor';
import { LockedNoteGate } from './LockedNoteGate';

/**
 * Dual Split-Screen Secondary Note Pane (PC Desktop & Tablet):
 * Study a PDF textbook / lecture note on the left while taking linked summary notes on the right simultaneously!
 */
export function SplitNotePane() {
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const splitNoteId = useAppStore((s) => s.splitNoteId);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);
  const setSplitNoteId = useAppStore((s) => s.setSplitNoteId);
  const setActiveNote = useAppStore((s) => s.setActiveNote);

  if (!splitNoteId) return null;
  const splitNote = notes.find((n) => n.id === splitNoteId);
  if (!splitNote) return null;

  const isLocked = Boolean(splitNote.isLocked && !unlockedNoteIds[splitNote.id]);
  const selectableNotes = notes.filter((n) => n.id !== activeNoteId);

  const handleSwapPanes = () => {
    const prevActive = activeNoteId;
    setActiveNote(splitNote.id);
    if (prevActive && prevActive !== splitNote.id) {
      setSplitNoteId(prevActive);
    }
  };

  return (
    <section
      aria-label="분할 화면 보조 노트"
      className="no-print flex h-full min-w-0 flex-1 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden"
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/85 px-3 text-xs">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Columns2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
          <span className="hidden xl:inline shrink-0 font-semibold text-[var(--text-muted)]">분할 창</span>
          <select
            aria-label="분할 화면 노트 선택"
            value={splitNote.id}
            onChange={(e) => setSplitNoteId(e.target.value)}
            className="min-w-0 flex-1 max-w-[240px] truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] outline-none cursor-pointer"
          >
            {selectableNotes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.icon} {n.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleSwapPanes}
            title="좌·우 노트 위치 맞바꾸기"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSplitNoteId(null)}
            title="분할 화면 닫기"
            aria-label="분할 화면 닫기"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isLocked ? (
        <LockedNoteGate note={splitNote} />
      ) : (
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          <BlockEditor note={splitNote} />
        </div>
      )}
    </section>
  );
}
