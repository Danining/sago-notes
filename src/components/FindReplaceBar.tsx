import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { Note } from '../types/note';
import { htmlToPlainText } from '../utils/markdownParser';

interface FindReplaceBarProps {
  note: Note;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safely replace text inside HTML string while skipping all HTML tags and attributes
 * so inline math, cloze spans, and [[WikiLinks]] stay 100% intact.
 */
function replaceTextInHtmlSafe(
  html: string,
  query: string,
  replacement: string,
  replaceAll: boolean
): { html: string; count: number } {
  if (!query) return { html, count: 0 };
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return { html, count: 0 };

  const rx = new RegExp(escapeRegExp(query), replaceAll ? 'gi' : 'i');
  let count = 0;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    // Do not mutate KaTeX rendered internals
    const parentEl = current.parentElement;
    if (!parentEl?.closest('.sago-inline-math')) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }

  for (const node of textNodes) {
    const val = node.nodeValue || '';
    if (!rx.test(val)) continue;
    rx.lastIndex = 0;
    const nextVal = val.replace(rx, () => {
      count += 1;
      return replacement;
    });
    node.nodeValue = nextVal;
    if (!replaceAll && count > 0) break;
  }

  return { html: root.innerHTML, count };
}

export function FindReplaceBar({ note }: FindReplaceBarProps) {
  const open = useAppStore((s) => s.findReplaceOpen);
  const setFindReplaceOpen = useAppStore((s) => s.setFindReplaceOpen);
  const updateNoteBlocks = useAppStore((s) => s.updateNoteBlocks);
  const pushToast = useAppStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFindReplaceOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setFindReplaceOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const list: Array<{ blockId: string; blockIndex: number; occurrences: number }> = [];
    note.blocks.forEach((b, idx) => {
      const text =
        b.type === 'code'
          ? b.content
          : b.type === 'quiz'
          ? `${b.quizQuestion || ''} ${b.quizAnswer || ''}`
          : htmlToPlainText(b.content || '');
      const lower = text.toLowerCase();
      let pos = 0;
      let occ = 0;
      while (true) {
        const found = lower.indexOf(q, pos);
        if (found === -1) break;
        occ += 1;
        pos = found + q.length;
      }
      if (occ > 0) {
        list.push({ blockId: b.id, blockIndex: idx, occurrences: occ });
      }
    });
    return list;
  }, [note.blocks, query]);

  const totalOccurrences = useMemo(
    () => matches.reduce((sum, m) => sum + m.occurrences, 0),
    [matches]
  );

  const safeIdx = matches.length > 0 ? Math.min(activeMatchIdx, matches.length - 1) : 0;

  const jumpToBlock = (idx: number) => {
    const item = matches[idx];
    if (!item) return;
    const el = document.getElementById(`block-${item.blockId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('sago-pulse-target');
    void el.offsetWidth;
    el.classList.add('sago-pulse-target');
    setTimeout(() => el.classList.remove('sago-pulse-target'), 1100);
  };

  const goNext = () => {
    if (matches.length === 0) return;
    const next = (safeIdx + 1) % matches.length;
    setActiveMatchIdx(next);
    jumpToBlock(next);
  };

  const goPrev = () => {
    if (matches.length === 0) return;
    const prev = (safeIdx - 1 + matches.length) % matches.length;
    setActiveMatchIdx(prev);
    jumpToBlock(prev);
  };

  const handleReplaceOne = () => {
    const q = query.trim();
    if (!q || matches.length === 0) return;
    const targetMatch = matches[safeIdx];
    const nextBlocks = note.blocks.map((b) => {
      if (b.id !== targetMatch.blockId) return b;
      if (b.type === 'code') {
        return { ...b, content: b.content.replace(new RegExp(escapeRegExp(q), 'i'), replacement) };
      }
      if (b.type === 'quiz') {
        const rx = new RegExp(escapeRegExp(q), 'i');
        if (b.quizQuestion && rx.test(b.quizQuestion)) {
          return { ...b, quizQuestion: b.quizQuestion.replace(rx, replacement) };
        }
        return { ...b, quizAnswer: (b.quizAnswer || '').replace(rx, replacement) };
      }
      const res = replaceTextInHtmlSafe(b.content || '', q, replacement, false);
      return { ...b, content: res.html };
    });
    updateNoteBlocks(note.id, nextBlocks, true);
    useAppStore.setState((s) => ({ editorSyncVersion: s.editorSyncVersion + 1 }));
    pushToast('1개 항목을 바꾸었습니다.', 'success');
  };

  const handleReplaceAll = () => {
    const q = query.trim();
    if (!q || matches.length === 0) return;
    let totalReplaced = 0;
    const rx = new RegExp(escapeRegExp(q), 'gi');
    const nextBlocks = note.blocks.map((b) => {
      if (b.type === 'code') {
        const nextContent = b.content.replace(rx, () => {
          totalReplaced += 1;
          return replacement;
        });
        return { ...b, content: nextContent };
      }
      if (b.type === 'quiz') {
        const nextQ = (b.quizQuestion || '').replace(rx, () => {
          totalReplaced += 1;
          return replacement;
        });
        const nextA = (b.quizAnswer || '').replace(rx, () => {
          totalReplaced += 1;
          return replacement;
        });
        return { ...b, quizQuestion: nextQ, quizAnswer: nextA };
      }
      if (!b.content) return b;
      const res = replaceTextInHtmlSafe(b.content, q, replacement, true);
      totalReplaced += res.count;
      return res.count > 0 ? { ...b, content: res.html } : b;
    });

    if (totalReplaced > 0) {
      updateNoteBlocks(note.id, nextBlocks, true);
      useAppStore.setState((s) => ({ editorSyncVersion: s.editorSyncVersion + 1 }));
      pushToast(`노트 내에서 총 ${totalReplaced}건을 모두 바꾸었습니다.`, 'success');
    }
  };

  if (!open) return null;

  return (
    <div
      style={{ boxShadow: 'var(--shadow-float)' }}
      className="no-print sticky top-2 z-30 mx-auto my-1.5 w-[95%] max-w-2xl rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/98 backdrop-blur-md px-3 py-2 text-xs animate-sago-pop"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Search className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveMatchIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setFindReplaceOpen(false);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) goPrev();
              else goNext();
            }
          }}
          placeholder="현재 노트 내 단어 찾기 (Enter 다음 · Shift+Enter 이전)..."
          className="min-w-[140px] flex-1 bg-transparent text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />
        <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
          {query.trim()
            ? matches.length > 0
              ? `${safeIdx + 1}/${matches.length}블록 (${totalOccurrences}건)`
              : '0건'
            : ''}
        </span>
        <button
          type="button"
          disabled={matches.length === 0}
          onClick={goPrev}
          title="이전 결과"
          className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={matches.length === 0}
          onClick={goNext}
          title="다음 결과"
          className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setShowReplace((v) => !v)}
          title="바꾸기 열기/닫기 (Ctrl+H)"
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            showReplace
              ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Replace className="h-3 w-3" /> 바꾸기
        </button>
        <button
          type="button"
          onClick={() => setFindReplaceOpen(false)}
          title="찾기 닫기 (Esc)"
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {showReplace && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)]/70 pt-2">
          <Replace className="h-3.5 w-3.5 text-[var(--accent-study)] shrink-0" />
          <input
            type="text"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleReplaceOne();
              }
            }}
            placeholder="바꿀 텍스트 입력..."
            className="min-w-[140px] flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={handleReplaceOne}
            className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            1건 바꾸기
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={handleReplaceAll}
            className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-35"
          >
            모두 바꾸기
          </button>
        </div>
      )}
    </div>
  );
}
