import { FilePlus2, Link2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Note } from '../types/note';

interface WikiLinkPopupProps {
  query: string;
  notes: Note[];
  currentNoteId: string;
  position: { top: number; left: number };
  onSelect: (title: string) => void;
  onClose: () => void;
}

export function WikiLinkPopup({
  query,
  notes,
  currentNoteId,
  position,
  onSelect,
  onClose,
}: WikiLinkPopupProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = notes
      .filter((n) => n.id !== currentNoteId)
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q)))
      .slice(0, 8)
      .map((n) => ({ title: n.title, icon: n.icon, isNew: false }));

    const exactExists = notes.some((n) => n.title.trim().toLowerCase() === q);
    if (q && !exactExists) {
      matches.push({ title: query.trim(), icon: '✨', isNew: true });
    }
    return matches;
  }, [notes, currentNoteId, query]);

  const safeActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setActiveIndex((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        if (items[safeActiveIndex]) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          onSelect(items[safeActiveIndex].title);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [items, onClose, onSelect, safeActiveIndex]);

  const clampedLeft = Math.min(position.left, Math.max(12, window.innerWidth - 280));
  const clampedTop = Math.min(position.top, Math.max(12, window.innerHeight - 280));

  return (
    <div
      style={{ top: clampedTop, left: clampedLeft, boxShadow: 'var(--shadow-float)' }}
      className="fixed z-50 w-64 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 animate-sago-pop"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
        <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
        <span>양방향 노트 링크 [[ ]]</span>
      </div>

      {items.length === 0 ? (
        <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
          연결할 노트 제목을 입력하세요.
        </div>
      ) : (
        <div className="space-y-0.5">
          {items.map((item, idx) => (
            <button
              key={`${item.title}-${item.isNew ? 'new' : 'old'}`}
              type="button"
              onClick={() => onSelect(item.title)}
              onMouseEnter={() => setActiveIndex(idx)}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                idx === safeActiveIndex
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {item.isNew ? (
                <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-study)]" />
              ) : (
                <span className="shrink-0">{item.icon || '📄'}</span>
              )}
              <span className="truncate flex-1">
                {item.isNew ? `'${item.title}' 새 노트 링크 만들기` : item.title}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
