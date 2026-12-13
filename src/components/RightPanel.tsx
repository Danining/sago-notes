import { ArrowUpRight, Globe, Link2, ListTree, Network, X } from 'lucide-react';
import { useMemo } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { Note } from '../types/note';
import { extractTableOfContents } from '../utils/markdownParser';
import { GoogleResearchPanel } from './GoogleResearchPanel';
import { GraphView } from './GraphView';

interface RightPanelProps {
  activeNote: Note | null;
  onCloseOverlay?: () => void;
}

export function RightPanel({ activeNote, onCloseOverlay }: RightPanelProps) {
  const notes = useAppStore((s) => s.notes);
  const rightPanelTab = useAppStore((s) => s.rightPanelTab);
  const setRightPanelTab = useAppStore((s) => s.setRightPanelTab);
  const setActiveNote = useAppStore((s) => s.setActiveNote);
  const openOrCreateNoteByTitle = useAppStore((s) => s.openOrCreateNoteByTitle);
  const setGraphModalOpen = useAppStore((s) => s.setGraphModalOpen);
  const getBacklinksForNote = useAppStore((s) => s.getBacklinksForNote);

  const backlinks = useMemo(
    () => (activeNote ? getBacklinksForNote(activeNote.title, activeNote.id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeNote?.title, activeNote?.id, notes, getBacklinksForNote]
  );

  const toc = useMemo(
    () => (activeNote ? extractTableOfContents(activeNote.blocks) : []),
    [activeNote]
  );

  const scrollToBlock = (blockId: string) => {
    const el = document.getElementById(`block-${blockId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onCloseOverlay?.();
    }
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
      {/* 4-Tab Switcher: Backlinks / Graph / TOC / Google Research */}
      <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] p-1.5">
        <div className="grid flex-1 grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => setRightPanelTab('backlinks')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
              rightPanelTab === 'backlinks'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span>백링크</span>
          </button>
          <button
            type="button"
            onClick={() => setRightPanelTab('graph')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
              rightPanelTab === 'graph'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Network className="h-3.5 w-3.5 shrink-0" />
            <span>그래프</span>
          </button>
          <button
            type="button"
            onClick={() => setRightPanelTab('toc')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
              rightPanelTab === 'toc'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <ListTree className="h-3.5 w-3.5 shrink-0" />
            <span>목차</span>
          </button>
          <button
            type="button"
            onClick={() => setRightPanelTab('research')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
              rightPanelTab === 'research'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span>구글</span>
          </button>
        </div>
        {onCloseOverlay && (
          <button
            type="button"
            onClick={onCloseOverlay}
            title="패널 닫기"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto">
        {rightPanelTab === 'backlinks' && (
          <div className="p-3.5 space-y-5">
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                참조된 백링크 ({backlinks.length})
              </h3>
              {backlinks.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-3 text-xs text-[var(--text-muted)] leading-relaxed">
                  다른 노트에서 <code className="sago-inline-code">[[{activeNote?.title || '노트'}]]</code>를
                  언급하면 여기에 자동으로 표시됩니다.
                </p>
              ) : (
                <div className="space-y-2">
                  {backlinks.map((b) => (
                    <button
                      key={b.sourceNoteId}
                      type="button"
                      onClick={() => {
                        setActiveNote(b.sourceNoteId);
                        onCloseOverlay?.();
                      }}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-left hover:border-[var(--accent-primary)]/45 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                        <span className="truncate">
                          {b.sourceIcon} {b.sourceTitle}
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {b.snippet}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                나가는 링크 ({activeNote?.links.length || 0})
              </h3>
              {!activeNote || activeNote.links.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  에디터에서 <code className="sago-inline-code">[[</code>를 입력해 다른 노트와 연결하세요.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeNote.links.map((title) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => {
                        openOrCreateNoteByTitle(title).then(() => onCloseOverlay?.());
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs hover:border-[var(--accent-primary)]/45 transition-colors"
                    >
                      <span className="truncate font-medium text-[var(--accent-primary)]">[[{title}]]</span>
                      <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {rightPanelTab === 'graph' && (
          <div className="h-full min-h-[360px]">
            <GraphView
              compact
              onExpand={() => setGraphModalOpen(true)}
              onSelectNoteCallback={onCloseOverlay}
            />
          </div>
        )}

        {rightPanelTab === 'toc' && (
          <div className="p-3.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
              문서 목차 (H1 ~ H3)
            </h3>
            {toc.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-3 text-xs text-[var(--text-muted)] leading-relaxed">
                <code className="sago-inline-code"># </code>, <code className="sago-inline-code">## </code>,{' '}
                <code className="sago-inline-code">### </code> 제목을 추가하면 목차가 자동 생성됩니다.
              </p>
            ) : (
              <nav className="space-y-1">
                {toc.map((item) => (
                  <button
                    key={item.blockId}
                    type="button"
                    onClick={() => scrollToBlock(item.blockId)}
                    style={{ paddingLeft: `${(item.level - 1) * 12 + 10}px` }}
                    className="block w-full rounded-lg py-1.5 pr-2 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)] transition-colors truncate"
                  >
                    <span className="mr-1.5 text-[10px] font-mono text-[var(--text-muted)]">
                      H{item.level}
                    </span>
                    {item.text}
                  </button>
                ))}
              </nav>
            )}
          </div>
        )}

        {rightPanelTab === 'research' && <GoogleResearchPanel activeNote={activeNote} />}
      </div>
    </aside>
  );
}
