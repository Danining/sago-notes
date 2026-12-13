import { BookmarkPlus, Clock, History, RotateCcw, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { NoteSnapshot } from '../types/note';
import { formatDateTimeStamp, formatRelativeTime } from '../utils/id';

interface LoadedSnapshots {
  key: string;
  items: NoteSnapshot[];
}

export function VersionHistoryModal() {
  const open = useAppStore((s) => s.historyModalOpen);
  const setHistoryModalOpen = useAppStore((s) => s.setHistoryModalOpen);
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);

  const createManualSnapshot = useAppStore((s) => s.createManualSnapshot);
  const listNoteSnapshots = useAppStore((s) => s.listNoteSnapshots);
  const restoreNoteSnapshot = useAppStore((s) => s.restoreNoteSnapshot);
  const deleteNoteSnapshot = useAppStore((s) => s.deleteNoteSnapshot);

  const [label, setLabel] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<LoadedSnapshots | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeNote = notes.find((n) => n.id === activeNoteId) || null;
  const loadKey = open && activeNote ? `${activeNote.id}:${refreshTick}` : '';

  const triggerReload = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!open || !activeNote) return;
    let active = true;
    const targetKey = `${activeNote.id}:${refreshTick}`;
    listNoteSnapshots(activeNote.id)
      .then((items) => {
        if (active) setLoaded({ key: targetKey, items });
      })
      .catch(() => {
        if (active) setLoaded({ key: targetKey, items: [] });
      });
    return () => {
      active = false;
    };
  }, [activeNote, listNoteSnapshots, open, refreshTick]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyId) {
        e.preventDefault();
        setHistoryModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyId, open, setHistoryModalOpen]);

  if (!open || !activeNote) return null;

  const isLockedHidden = Boolean(activeNote.isLocked && !unlockedNoteIds[activeNote.id]);
  const loading = Boolean(loadKey && loaded?.key !== loadKey);
  const snapshots = loaded?.key === loadKey ? loaded.items : [];

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    await createManualSnapshot(activeNote.id, label.trim() || undefined);
    setLabel('');
    setBusyId(null);
    triggerReload();
  };

  const handleRestore = async (snapshotId: string) => {
    setBusyId(snapshotId);
    const ok = await restoreNoteSnapshot(activeNote.id, snapshotId);
    setBusyId(null);
    if (ok) {
      triggerReload();
    }
  };

  const handleDelete = async (snapshotId: string) => {
    setBusyId(snapshotId);
    await deleteNoteSnapshot(snapshotId);
    setBusyId(null);
    triggerReload();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-6"
      onClick={() => setHistoryModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="노트 스냅샷 버전 기록"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">로컬 스냅샷 버전 기록</h2>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {activeNote.icon || '📝'} {activeNote.title} · 5분 자동 스냅샷 &amp; 수동 체크포인트
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHistoryModalOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Manual Snapshot Creator */}
        {!isLockedHidden && (
          <form
            onSubmit={handleCreateSnapshot}
            className="flex items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 px-5 py-3"
          >
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="수동 스냅샷 이름 (예: 시험 전 최종 정리)..."
              className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-45"
            >
              <BookmarkPlus className="h-3.5 w-3.5" /> 현재 시점 저장
            </button>
          </form>
        )}

        {/* Snapshot Timeline List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isLockedHidden ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-xs text-[var(--text-muted)]">
              잠긴 노트의 버전 기록을 보려면 먼저 암호를 해제해 주세요.
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--text-muted)]">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)]" />
              <span>저장된 스냅샷을 불러오는 중...</span>
            </div>
          ) : snapshots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-8 text-center space-y-1.5">
              <Clock className="mx-auto h-6 w-6 text-[var(--text-muted)] opacity-60" />
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                아직 저장된 스냅샷이 없습니다
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                편집 시 5분마다 자동으로 스냅샷이 쌓이며, 위 입력창으로 언제든 수동 체크포인트를 만들 수 있습니다.
              </p>
            </div>
          ) : (
            snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 hover:border-[var(--accent-primary)]/40 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        snap.kind === 'manual'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {snap.kind === 'manual' ? '수동' : '자동'}
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {snap.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>{formatDateTimeStamp(new Date(snap.createdAt))}</span>
                    <span>({formatRelativeTime(snap.createdAt)})</span>
                    <span>·</span>
                    <span>블록 {snap.blocks.length}개</span>
                    <span>·</span>
                    <span>필기 {snap.strokes.length}획</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === snap.id}
                    onClick={() => handleRestore(snap.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors disabled:opacity-45"
                  >
                    <RotateCcw className="h-3 w-3" /> 이 시점으로 복원
                  </button>
                  <button
                    type="button"
                    disabled={busyId === snap.id}
                    onClick={() => handleDelete(snap.id)}
                    title="스냅샷 삭제"
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 px-5 py-2.5 text-[11px] text-[var(--text-muted)]">
          복원 시 현재 작성 중이던 내용도 <strong>&apos;복원 직전 안전 백업&apos;</strong> 스냅샷으로 자동 보관됩니다.
        </div>
      </div>
    </div>
  );
}
