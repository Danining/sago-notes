import { Columns2, FilePlus2, Hash, Lock, Network, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { findMatchIndexWithChoseong, getCachedNoteSearchEntry } from '../utils/hangulSearch';
import { formatRelativeTime } from '../utils/id';

export function SearchModal() {
  const open = useAppStore((s) => s.searchModalOpen);
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);
  const setSearchModalOpen = useAppStore((s) => s.setSearchModalOpen);
  const setActiveNote = useAppStore((s) => s.setActiveNote);
  const setSplitNoteId = useAppStore((s) => s.setSplitNoteId);
  const createNote = useAppStore((s) => s.createNote);
  const setGraphModalOpen = useAppStore((s) => s.setGraphModalOpen);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  // Incremental cached search index + Korean Choseong matching (e.g. 'ㄱㅇ' -> '가이드')
  const results = useMemo(() => {
    const q = query.trim();
    return notes
      .map((note) => {
        const isLockedHidden = Boolean(note.isLocked && !unlockedNoteIds[note.id]);
        const entry = getCachedNoteSearchEntry(note, isLockedHidden);

        const titleIdx = q
          ? findMatchIndexWithChoseong(note.title, entry.titleLower, entry.titleChoseong, q)
          : 0;
        const titleMatch = titleIdx >= 0;

        const tagMatch = q
          ? note.tags.some(
              (t, i) =>
                findMatchIndexWithChoseong(t, entry.tagsLower[i], entry.tagsChoseong[i], q) >= 0
            )
          : false;

        if (isLockedHidden) {
          if (q && !titleMatch && !tagMatch) return null;
          const score = (titleMatch ? 10 : 0) + (tagMatch ? 6 : 0);
          return {
            note,
            isLockedHidden: true,
            snippet: '🔒 AES-GCM 암호로 잠긴 노트 (열람 시 암호 필요)',
            score,
          };
        }

        const bodyIdx = q
          ? findMatchIndexWithChoseong(entry.plain, entry.plainLower, entry.plainChoseong, q)
          : 0;
        const bodyMatch = bodyIdx >= 0;

        if (q && !titleMatch && !tagMatch && !bodyMatch) return null;

        let snippet = entry.plain.slice(0, 100);
        if (q && bodyIdx >= 0) {
          const start = Math.max(0, bodyIdx - 30);
          snippet = `${start > 0 ? '…' : ''}${entry.plain.slice(start, bodyIdx + q.length + 60)}`;
        }
        const score = (titleMatch ? 10 : 0) + (tagMatch ? 6 : 0) + (bodyMatch ? 3 : 0);
        return { note, isLockedHidden: false, snippet: snippet.replace(/\s+/g, ' '), score };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt);
  }, [notes, query, unlockedNoteIds]);

  const safeSelectedIdx = results.length > 0 ? Math.min(selectedIdx, results.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchModalOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length > 0 ? (i + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length > 0 ? (i - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[safeSelectedIdx]) {
        e.preventDefault();
        setActiveNote(results[safeSelectedIdx].note.id);
        setSearchModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, safeSelectedIdx, setActiveNote, setSearchModalOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 backdrop-blur-xs pt-[10vh] px-4"
      onClick={() => setSearchModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sago Notes 통합 검색"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="제목, 본문, 각주, 수식, #태그, 한글 초성(예: ㄱㅇ) 즉시 검색..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <button
            type="button"
            onClick={() => setSearchModalOpen(false)}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-[var(--text-muted)]">일치하는 노트가 없습니다.</p>
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    createNote({ title: query.trim() });
                    setSearchModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <FilePlus2 className="h-3.5 w-3.5" /> &apos;{query.trim()}&apos; 새 노트 만들기
                </button>
              )}
            </div>
          ) : (
            results.map(({ note, isLockedHidden, snippet }, idx) => (
              <div
                key={note.id}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`group flex w-full items-start gap-2 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                  idx === safeSelectedIdx
                    ? 'bg-[var(--accent-soft)]'
                    : 'hover:bg-[var(--bg-hover)]/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveNote(note.id);
                    setSearchModalOpen(false);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)] truncate">
                      <span>{note.icon || '📝'}</span>
                      <span className="truncate">{note.title}</span>
                      {isLockedHidden && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {formatRelativeTime(note.updatedAt)}
                    </span>
                  </div>
                  {snippet && (
                    <p className="mt-1 line-clamp-1 text-xs text-[var(--text-secondary)]">{snippet}</p>
                  )}
                  {note.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {note.tags.slice(0, 5).map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] border border-[var(--border-subtle)]"
                        >
                          <Hash className="h-2.5 w-2.5" />
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
                {note.id !== activeNoteId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSplitNoteId(note.id);
                      setSearchModalOpen(false);
                    }}
                    title="우측 분할 화면으로 열기"
                    className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    <Columns2 className="h-3 w-3" /> 분할
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-4 py-2 text-[11px] text-[var(--text-muted)]">
          <span>↑↓ 이동 · Enter 열기 · 한글 초성 지원 · Esc 닫기</span>
          <button
            type="button"
            onClick={() => {
              setSearchModalOpen(false);
              setGraphModalOpen(true);
            }}
            className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
          >
            <Network className="h-3.5 w-3.5" /> 지식 그래프 뷰 열기
          </button>
        </div>
      </div>
    </div>
  );
}
