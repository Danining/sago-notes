import {
  Brain,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Hash,
  Lock,
  Mic,
  Moon,
  Pencil,
  PenTool,
  Pin,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { Folder } from '../types/note';
import { extractChoseong, findMatchIndexWithChoseong } from '../utils/hangulSearch';
import { formatRelativeTime } from '../utils/id';
import { collectStudyReviewCards } from '../utils/spacedRepetition';
import { STUDY_TEMPLATES } from '../utils/studyTemplates';

interface SidebarProps {
  onCloseOverlay?: () => void;
}

export function Sidebar({ onCloseOverlay }: SidebarProps) {
  const notes = useAppStore((s) => s.notes);
  const trashedNotes = useAppStore((s) => s.trashedNotes);
  const folders = useAppStore((s) => s.folders);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const selectedFolderId = useAppStore((s) => s.selectedFolderId);
  const selectedTag = useAppStore((s) => s.selectedTag);
  const theme = useAppStore((s) => s.theme);
  const micPermission = useAppStore((s) => s.micPermission);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);
  const reviewSchedules = useAppStore((s) => s.reviewSchedules);

  const setActiveNote = useAppStore((s) => s.setActiveNote);
  const createNote = useAppStore((s) => s.createNote);
  const createNoteFromTemplate = useAppStore((s) => s.createNoteFromTemplate);
  const deleteNote = useAppStore((s) => s.deleteNote);
  const restoreNoteFromTrash = useAppStore((s) => s.restoreNoteFromTrash);
  const permanentlyDeleteNote = useAppStore((s) => s.permanentlyDeleteNote);
  const emptyTrash = useAppStore((s) => s.emptyTrash);
  const duplicateNote = useAppStore((s) => s.duplicateNote);
  const togglePinNote = useAppStore((s) => s.togglePinNote);
  const createFolder = useAppStore((s) => s.createFolder);
  const renameFolder = useAppStore((s) => s.renameFolder);
  const deleteFolder = useAppStore((s) => s.deleteFolder);
  const setSelectedFolderId = useAppStore((s) => s.setSelectedFolderId);
  const setSelectedTag = useAppStore((s) => s.setSelectedTag);
  const setSearchModalOpen = useAppStore((s) => s.setSearchModalOpen);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const setReviewModalOpen = useAppStore((s) => s.setReviewModalOpen);
  const setPomodoroOpen = useAppStore((s) => s.setPomodoroOpen);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const importSagoFromFile = useAppStore((s) => s.importSagoFromFile);
  const getAllTagCounts = useAppStore((s) => s.getAllTagCounts);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    fld_sago_start: true,
  });
  const [creatingUnderParent, setCreatingUnderParent] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [filterText, setFilterText] = useState('');
  const [trashOpen, setTrashOpen] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [nowRef] = useState(() => Date.now());

  const sagoInputRef = useRef<HTMLInputElement | null>(null);

  const dueReviewCount = useMemo(() => {
    const cards = collectStudyReviewCards(notes, unlockedNoteIds, reviewSchedules, nowRef);
    return cards.filter((c) => c.progress.nextReviewAt <= nowRef).length;
  }, [notes, nowRef, reviewSchedules, unlockedNoteIds]);

  const tagCounts = useMemo(
    () => getAllTagCounts(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, getAllTagCounts]
  );

  // Collect selected folder and all its nested descendant IDs
  const filteredNotes = useMemo(() => {
    let list = notes;

    if (selectedFolderId) {
      const descendants = new Set<string>([selectedFolderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of folders) {
          if (f.parentId && descendants.has(f.parentId) && !descendants.has(f.id)) {
            descendants.add(f.id);
            added = true;
          }
        }
      }
      list = list.filter((n) => n.folderId && descendants.has(n.folderId));
    }

    if (selectedTag) {
      list = list.filter((n) => n.tags.includes(selectedTag));
    }

    if (filterText.trim()) {
      const q = filterText.trim();
      list = list.filter((n) => {
        const tHit =
          findMatchIndexWithChoseong(n.title, n.title.toLowerCase(), extractChoseong(n.title), q) >= 0;
        const tagHit = n.tags.some(
          (t) => findMatchIndexWithChoseong(t, t.toLowerCase(), extractChoseong(t), q) >= 0
        );
        return tHit || tagHit;
      });
    }

    return list;
  }, [filterText, folders, notes, selectedFolderId, selectedTag]);

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) {
      setCreatingUnderParent(undefined);
      return;
    }
    const created = await createFolder(newFolderName, creatingUnderParent ?? null);
    if (creatingUnderParent) {
      setExpandedFolders((prev) => ({ ...prev, [creatingUnderParent]: true }));
    }
    setSelectedFolderId(created.id);
    setNewFolderName('');
    setCreatingUnderParent(undefined);
  };

  const handleRenameSubmit = async (e: React.FormEvent, folderId: string) => {
    e.preventDefault();
    if (renameDraft.trim()) {
      await renameFolder(folderId, renameDraft.trim());
    }
    setRenamingFolderId(null);
    setRenameDraft('');
  };

  const renderFolderBranch = (parentId: string | null, depth = 0) => {
    const children = folders.filter((f) => f.parentId === parentId);
    if (children.length === 0) return null;

    return children.map((folder: Folder) => {
      const subFolders = folders.filter((f) => f.parentId === folder.id);
      const isExpanded = Boolean(expandedFolders[folder.id]);
      const isSelected = selectedFolderId === folder.id;
      const directCount = notes.filter((n) => n.folderId === folder.id).length;

      return (
        <div key={folder.id}>
          {renamingFolderId === folder.id ? (
            <form
              onSubmit={(e) => handleRenameSubmit(e, folder.id)}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className="flex items-center gap-1 py-1 pr-1"
            >
              <input
                autoFocus
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => setRenamingFolderId(null)}
                className="min-w-0 flex-1 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs outline-none"
              />
            </form>
          ) : (
            <div
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className={`group flex items-center gap-1 rounded-lg pr-1.5 py-1.5 text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
              onClick={() => setSelectedFolderId(isSelected ? null : folder.id)}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedFolders((prev) => ({ ...prev, [folder.id]: !isExpanded }));
                }}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-black/5"
              >
                {subFolders.length > 0 ? (
                  isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )
                ) : (
                  <span className="w-2" />
                )}
              </button>
              {isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
              ) : (
                <FolderIcon className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate flex-1">{folder.name}</span>
              <span className="text-[10px] text-[var(--text-muted)] mr-0.5">{directCount}</span>
              <button
                type="button"
                title="폴더 이름 변경"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingFolderId(folder.id);
                  setRenameDraft(folder.name);
                }}
                className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-surface)]"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="하위 폴더 만들기"
                onClick={(e) => {
                  e.stopPropagation();
                  setCreatingUnderParent(folder.id);
                  setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                }}
                className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-surface)]"
              >
                <FolderPlus className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="폴더 삭제"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteFolder(folder.id);
                }}
                className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:text-red-500"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}

          {isExpanded && renderFolderBranch(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)] select-none">
      {/* Brand Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3.5 pb-2.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-white shadow-xs">
            <PenTool className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight truncate">Sago Notes</div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">100% 로컬 전용 서고</div>
          </div>
        </div>

        <div className="relative flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              createNote().then(() => onCloseOverlay?.());
            }}
            title="새 빈 노트 만들기"
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-2 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] transition-colors shadow-xs"
          >
            <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
            <span>새 노트</span>
          </button>
          <button
            type="button"
            onClick={() => setTemplateMenuOpen((v) => !v)}
            title="학습 템플릿으로 새 노트 만들기 (코넬·오답·강의·리뷰)"
            aria-label="학습 템플릿"
            className={`rounded-lg border px-1.5 py-1.5 text-xs transition-colors ${
              templateMenuOpen
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          {templateMenuOpen && (
            <div
              style={{ boxShadow: 'var(--shadow-float)' }}
              className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 animate-sago-pop"
            >
              <div className="px-2 py-1 text-[10.5px] font-bold text-[var(--text-muted)]">
                학습 템플릿으로 새 노트 만들기
              </div>
              {STUDY_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setTemplateMenuOpen(false);
                    createNoteFromTemplate(tpl.id).then(() => onCloseOverlay?.());
                  }}
                  className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--accent-soft)] transition-colors"
                >
                  <span className="text-sm leading-tight">{tpl.icon}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {tpl.name}
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)] line-clamp-1">
                      {tpl.shortDesc}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
          {onCloseOverlay && (
            <button
              type="button"
              onClick={onCloseOverlay}
              title="사이드바 닫기"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Omnibox Search Trigger + Review Hub + Pomodoro */}
      <div className="px-3 pt-2.5 pb-2 space-y-1.5">
        <button
          type="button"
          onClick={() => setSearchModalOpen(true)}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--border-strong)] transition-colors"
        >
          <span className="inline-flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5" /> 통합·초성 검색...
          </span>
          <kbd className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[10px] border border-[var(--border-subtle)]">
            Ctrl K
          </kbd>
        </button>

        {/* SM-2 Spaced Repetition Review Hub & Pomodoro Focus Timer */}
        <div className="grid grid-cols-[1fr_auto] gap-1.5">
          <button
            type="button"
            onClick={() => {
              setReviewModalOpen(true);
              onCloseOverlay?.();
            }}
            className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-[var(--accent-study)]/30 bg-[var(--accent-study-soft)]/70 px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-study)] hover:bg-[var(--accent-study-soft)] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Brain className="h-3.5 w-3.5 shrink-0" /> 오늘의 복습
            </span>
            <span className="rounded-full bg-[var(--accent-study)] px-1.5 py-0.5 text-[10px] font-bold text-white shrink-0">
              {dueReviewCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPomodoroOpen(true);
              onCloseOverlay?.();
            }}
            title="집중 포모도로 타이머 & 일일 학습 통계"
            aria-label="포모도로 타이머"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <Timer className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="목록 빠른 필터..."
            className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
          />
          <input
            ref={sagoInputRef}
            type="file"
            accept=".sago,.zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                importSagoFromFile(f).then(() => onCloseOverlay?.());
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => sagoInputRef.current?.click()}
            title=".sago 파일 불러오기"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <Upload className="h-3 w-3 text-[var(--accent-primary)]" /> .sago
          </button>
        </div>
      </div>

      {/* Scrollable Tree: Folders, Notes, Tags */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1.5 space-y-4">
        {/* Multi-level Folder Tree */}
        <div>
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              폴더 트리
            </span>
            <button
              type="button"
              onClick={() => setCreatingUnderParent(null)}
              title="최상위 폴더 추가"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedFolderId(null);
              setSelectedTag(null);
            }}
            className={`mb-0.5 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
              !selectedFolderId && !selectedTag
                ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span>전체 서고</span>
            <span className="text-[10px] text-[var(--text-muted)]">{notes.length}</span>
          </button>

          {renderFolderBranch(null, 0)}

          {creatingUnderParent !== undefined && (
            <form onSubmit={handleCreateFolderSubmit} className="mt-1.5 flex items-center gap-1 px-1">
              <input
                autoFocus
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onBlur={() => {
                  if (!newFolderName.trim()) setCreatingUnderParent(undefined);
                }}
                placeholder={creatingUnderParent ? '하위 폴더 이름...' : '새 폴더 이름...'}
                className="min-w-0 flex-1 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-[var(--accent-primary)] px-2 py-1 text-[11px] font-medium text-white"
              >
                추가
              </button>
            </form>
          )}
        </div>

        {/* Filtered Notes List */}
        <div>
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {selectedTag
                ? `#${selectedTag} 노트`
                : selectedFolderId
                ? `${folders.find((f) => f.id === selectedFolderId)?.name || '폴더'} (${filteredNotes.length})`
                : `노트 목록 (${filteredNotes.length})`}
            </span>
            {(selectedFolderId || selectedTag) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFolderId(null);
                  setSelectedTag(null);
                }}
                className="text-[10px] text-[var(--accent-primary)] hover:underline"
              >
                초기화
              </button>
            )}
          </div>

          {filteredNotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-xs text-[var(--text-muted)]">
              조건에 맞는 노트가 없습니다.
            </div>
          ) : (
            <div className="space-y-1">
              {filteredNotes.map((note) => {
                const isActive = note.id === activeNoteId;
                return (
                  <div
                    key={note.id}
                    onClick={() => {
                      setActiveNote(note.id);
                      onCloseOverlay?.();
                    }}
                    className={`group relative rounded-xl border px-2.5 py-2 transition-all cursor-pointer ${
                      isActive
                        ? 'border-[var(--accent-primary)]/40 bg-[var(--bg-surface)] shadow-xs'
                        : 'border-transparent hover:bg-[var(--bg-hover)]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm shrink-0">{note.icon || '📝'}</span>
                        <span
                          className={`truncate text-[13px] ${
                            isActive ? 'font-bold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]'
                          }`}
                        >
                          {note.title || '제목 없는 노트'}
                        </span>
                        {note.isLocked && (
                          <Lock
                            className="h-3 w-3 shrink-0 text-amber-500"
                            aria-label="암호로 잠긴 노트"
                          />
                        )}
                      </div>
                      {note.isPinned && <Pin className="h-3 w-3 shrink-0 text-[var(--accent-study)] mt-1" />}
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
                      <span>{formatRelativeTime(note.updatedAt)}</span>
                      <div className="flex items-center gap-1.5">
                        {note.strokes.length > 0 && (
                          <span className="rounded bg-[var(--accent-soft)] px-1 text-[9.5px] text-[var(--accent-primary)]">
                            필기 {note.strokes.length}
                          </span>
                        )}
                        <div className="hidden group-hover:flex items-center gap-0.5">
                          <button
                            type="button"
                            title={note.isPinned ? '고정 해제' : '상단 고정'}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePinNote(note.id);
                            }}
                            className="rounded p-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--accent-study)]"
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="노트 복제"
                            onClick={(e) => {
                              e.stopPropagation();
                              duplicateNote(note.id);
                            }}
                            className="rounded p-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="휴지통으로 이동"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteNote(note.id);
                            }}
                            className="rounded p-0.5 hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Auto-extracted #Tags Section */}
        <div>
          <div className="mb-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            자동 추출 #태그 ({tagCounts.length})
          </div>
          <div className="flex flex-wrap gap-1 px-1">
            {tagCounts.map(({ tag, count }) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(active ? null : tag)}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                    active
                      ? 'bg-[var(--accent-primary)] text-white font-semibold'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/40'
                  }`}
                >
                  <Hash className="h-2.5 w-2.5" />
                  <span>{tag}</span>
                  <span className="opacity-65">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 30-Day Local Trash (휴지통) */}
        <div className="border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center justify-between px-1.5">
            <button
              type="button"
              onClick={() => setTrashOpen((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {trashOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>휴지통 ({trashedNotes.length})</span>
            </button>
            {trashOpen && trashedNotes.length > 0 && (
              <button
                type="button"
                onClick={() => emptyTrash()}
                className="text-[10.5px] font-semibold text-red-500 hover:underline"
              >
                비우기
              </button>
            )}
          </div>

          {trashOpen && (
            <div className="mt-2 space-y-1.5 px-0.5">
              {trashedNotes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-2.5 py-3 text-center text-[11px] text-[var(--text-muted)]">
                  휴지통이 비어 있습니다. 삭제된 노트는 30일간 보관됩니다.
                </div>
              ) : (
                trashedNotes.map((tNote) => (
                  <div
                    key={tNote.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-2.5 py-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {tNote.icon || '📝'} {tNote.title || '제목 없는 노트'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                      <span>{tNote.deletedAt ? formatRelativeTime(tNote.deletedAt) : ''} · 30일 보관</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => restoreNoteFromTrash(tNote.id)}
                          className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
                        >
                          <RotateCcw className="h-2.5 w-2.5" /> 복원
                        </button>
                        <button
                          type="button"
                          onClick={() => permanentlyDeleteNote(tNote.id)}
                          className="rounded px-1.5 py-0.5 text-red-500 hover:bg-red-500/10"
                        >
                          영구 삭제
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer: Local Storage Status, Mic Indicator, Theme Switch, Settings */}
      <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] px-3 py-2.5">
        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <HardDrive className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="truncate">로컬 저장 · 권한</span>
          {micPermission === 'granted' && (
            <span title="마이크 권한 허용됨" className="ml-auto inline-flex items-center text-emerald-600 dark:text-emerald-400">
              <Mic className="h-3 w-3" />
            </span>
          )}
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? '라이트 테마로 전환' : '다크 테마로 전환'}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            title="로컬 저장소 및 권한 설정"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
