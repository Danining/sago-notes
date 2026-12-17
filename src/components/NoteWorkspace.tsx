import {
  Brain,
  Columns2,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FolderInput,
  Globe,
  History,
  Keyboard,
  Lock,
  LockOpen,
  Menu,
  Moon,
  Network,
  PanelRight,
  PenTool,
  Plus,
  Printer,
  Redo2,
  Search,
  Sun,
  Timer,
  Undo2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { BlockType, Note } from '../types/note';
import type { DeviceMode } from '../types/ui';
import { BackupReminderBanner } from './BackupReminderBanner';
import { BlockEditor } from './BlockEditor';
import { FindReplaceBar } from './FindReplaceBar';
import { HandwritingCanvas } from './HandwritingCanvas';
import { LockedNoteGate } from './LockedNoteGate';
import { MobileQuickToolbar } from './MobileQuickToolbar';
import { PenToolbar } from './PenToolbar';
import { ZoomBoxPanel } from './ZoomBoxPanel';

interface NoteWorkspaceProps {
  activeNote: Note | null;
  deviceMode: DeviceMode;
  keyboardInset: number;
  onToggleLeftSidebar: () => void;
  onToggleRightPanel: () => void;
}

export function NoteWorkspace({
  activeNote,
  deviceMode,
  keyboardInset,
  onToggleLeftSidebar,
  onToggleRightPanel,
}: NoteWorkspaceProps) {
  const folders = useAppStore((s) => s.folders);
  const theme = useAppStore((s) => s.theme);
  const penConfig = useAppStore((s) => s.penConfig);
  const studyHideAll = useAppStore((s) => s.studyHideAll);
  const activeNoteId = activeNote?.id ?? null;
  const noteHistory = useAppStore((s) => (activeNoteId ? s.docHistory[activeNoteId] : undefined));
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);
  const splitNoteId = useAppStore((s) => s.splitNoteId);
  const findReplaceOpen = useAppStore((s) => s.findReplaceOpen);

  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const togglePenToolbar = useAppStore((s) => s.togglePenToolbar);
  const toggleStudyHideAll = useAppStore((s) => s.toggleStudyHideAll);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const setHistoryModalOpen = useAppStore((s) => s.setHistoryModalOpen);
  const setLockModalOpen = useAppStore((s) => s.setLockModalOpen);
  const setReviewModalOpen = useAppStore((s) => s.setReviewModalOpen);
  const setFindReplaceOpen = useAppStore((s) => s.setFindReplaceOpen);
  const setShortcutsModalOpen = useAppStore((s) => s.setShortcutsModalOpen);
  const setPomodoroOpen = useAppStore((s) => s.setPomodoroOpen);
  const setSplitNoteId = useAppStore((s) => s.setSplitNoteId);
  const updatePenConfig = useAppStore((s) => s.updatePenConfig);
  const undoDocument = useAppStore((s) => s.undoDocument);
  const redoDocument = useAppStore((s) => s.redoDocument);
  const openGoogleResearch = useAppStore((s) => s.openGoogleResearch);
  const importSagoFromFile = useAppStore((s) => s.importSagoFromFile);
  const createNote = useAppStore((s) => s.createNote);
  const moveNoteToFolder = useAppStore((s) => s.moveNoteToFolder);
  const updateNoteCanvasSettings = useAppStore((s) => s.updateNoteCanvasSettings);
  const setGraphModalOpen = useAppStore((s) => s.setGraphModalOpen);
  const pushToast = useAppStore((s) => s.pushToast);

  const isActiveLocked = Boolean(activeNote?.isLocked && !unlockedNoteIds[activeNote.id]);
  const canUndoDoc = Boolean(!isActiveLocked && noteHistory && noteHistory.past.length > 0);
  const canRedoDoc = Boolean(!isActiveLocked && noteHistory && noteHistory.future.length > 0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const sagoInputRef = useRef<HTMLInputElement | null>(null);
  const quickInsertRef = useRef<{ insertBlock: (type: BlockType) => void } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [stageSize, setStageSize] = useState({ width: 820, height: 1100 });
  const [dragOverSago, setDragOverSago] = useState(false);
  const [zoomTargetRect, setZoomTargetRect] = useState({ x: 48, y: 140, width: 260, height: 85 });

  // Measure synchronized overlay canvas dimensions via debounced + thresholded ResizeObserver
  // so normal line-wrapping while typing on mobile never reallocates GPU canvas textures!
  useEffect(() => {
    const el = stageRef.current;
    if (!el || activeNote?.canvasMode === 'editor-only') return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const applyMeasure = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(300, Math.floor(rect.width));
      const nextHeight = Math.max(
        el.scrollHeight,
        activeNote?.canvasHeight || 1050,
        window.innerHeight - 100
      );
      setStageSize((prev) => {
        if (Math.abs(prev.width - nextWidth) < 2 && Math.abs(prev.height - nextHeight) < 48) {
          return prev;
        }
        return { width: nextWidth, height: nextHeight };
      });
    };

    const scheduleMeasure = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(applyMeasure, 120);
    };

    applyMeasure();
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      ro.disconnect();
    };
  }, [activeNote?.id, activeNote?.blocks.length, activeNote?.canvasHeight, activeNote?.canvasMode]);

  const handleQuickActionReady = useCallback(
    (api: { insertBlock: (type: BlockType) => void }) => {
      quickInsertRef.current = api;
    },
    []
  );

  const handleDropSago = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverSago(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.name.endsWith('.sago') || file.name.endsWith('.zip'))) {
      importSagoFromFile(file);
    }
  };

  const handleToggleSplitView = () => {
    if (splitNoteId) {
      setSplitNoteId(null);
      return;
    }
    const candidate = useAppStore.getState().notes.find((n) => n.id !== activeNote?.id);
    if (!candidate) {
      pushToast('분할 화면에 띄울 다른 노트를 먼저 하나 만들어 주세요.', 'info');
      return;
    }
    setSplitNoteId(candidate.id);
  };

  const paperClass =
    activeNote?.paperStyle === 'lined'
      ? 'paper-lined'
      : activeNote?.paperStyle === 'grid'
      ? 'paper-grid'
      : activeNote?.paperStyle === 'dot'
      ? 'paper-dot'
      : 'paper-blank';

  const activeCanvasZoom = activeNote?.canvasMode === 'canvas-only' ? penConfig.canvasZoom || 1 : 1;

  return (
    <main
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOverSago(true);
        }
      }}
      onDragLeave={() => setDragOverSago(false)}
      onDrop={handleDropSago}
      className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] overflow-hidden"
    >
      {/* Top Workspace Header Bar */}
      <header className="no-print flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:bg-[var(--bg-surface)]/85 sm:backdrop-blur-md px-2.5 sm:px-3.5 pt-safe">
        <div className="flex items-center gap-1.5 min-w-0">
          {deviceMode !== 'mobile' && (
            <button
              type="button"
              onClick={onToggleLeftSidebar}
              title="폴더/노트 사이드바 토글 (Ctrl+\)"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}

          {activeNote && (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="hidden sm:flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-secondary)]">
                <FolderInput className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                <select
                  aria-label="노트 폴더 이동"
                  value={activeNote.folderId || ''}
                  onChange={(e) => moveNoteToFolder(activeNote.id, e.target.value || null)}
                  className="min-w-[122px] max-w-[168px] truncate bg-transparent text-xs outline-none cursor-pointer"
                >
                  <option value="">최상위 서고</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <span className="truncate text-xs font-bold text-[var(--text-primary)] sm:hidden">
                {activeNote.icon} {activeNote.title}
              </span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Document Multi-Step Undo / Redo */}
          {activeNote && !isActiveLocked && (
            <div className="hidden sm:flex items-center shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
              <button
                type="button"
                disabled={!canUndoDoc}
                onClick={() => undoDocument(activeNote.id)}
                title="문서 실행 취소 (Ctrl+Alt+Z)"
                aria-label="문서 실행 취소"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedoDoc}
                onClick={() => redoDocument(activeNote.id)}
                title="문서 다시 실행 (Ctrl+Alt+Y)"
                aria-label="문서 다시 실행"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* In-Note Find & Replace (Ctrl+F) */}
          {activeNote && !isActiveLocked && (
            <button
              type="button"
              onClick={() => setFindReplaceOpen(!findReplaceOpen)}
              title="현재 노트 내 찾기/바꾸기 (Ctrl+F / Ctrl+H)"
              aria-label="노트 내 찾기"
              className={`hidden md:inline-flex shrink-0 rounded-lg border p-1.5 transition-colors ${
                findReplaceOpen
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Dual Split-Screen View (PC & Tablet) */}
          {deviceMode !== 'mobile' && activeNote && (
            <button
              type="button"
              onClick={handleToggleSplitView}
              title={splitNoteId ? '분할 화면 닫기' : '듀얼 분할 화면 열기 (PDF 왼쪽 + 요약 오른쪽)'}
              aria-label="분할 화면 토글"
              className={`shrink-0 rounded-lg border p-1.5 transition-colors ${
                splitNoteId
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Snapshot Version History & AES-GCM Note Lock */}
          {activeNote && (
            <>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(true)}
                title="로컬 스냅샷 버전 기록 (5분 자동·수동 복원)"
                aria-label="버전 기록"
                className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)] transition-colors"
              >
                <History className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLockModalOpen(true)}
                title={
                  activeNote.isLocked
                    ? isActiveLocked
                      ? 'AES-GCM 암호로 잠긴 노트'
                      : '암호 잠금 보호 중 (현재 열람 허용 · 클릭하여 재잠금/해제)'
                    : 'AES-GCM 노트 암호 잠금 설정'
                }
                aria-label="노트 암호 잠금"
                className={`shrink-0 rounded-lg border p-1.5 transition-colors ${
                  activeNote.isLocked
                    ? isActiveLocked
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {activeNote.isLocked && !isActiveLocked ? (
                  <LockOpen className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}

          {/* SM-2 Spaced Repetition Review Hub & Focus Pomodoro */}
          <button
            type="button"
            onClick={() => setReviewModalOpen(true)}
            title="오늘의 복습 (SM-2 퀴즈·가리기 간격 반복)"
            aria-label="오늘의 복습"
            className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-[var(--accent-study)] hover:bg-[var(--accent-study-soft)] transition-colors"
          >
            <Brain className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setPomodoroOpen(true)}
            title="집중 포모도로 타이머 & 일일 학습 통계"
            aria-label="포모도로 타이머"
            className="hidden sm:inline-flex shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-[var(--accent-primary)] hover:bg-[var(--accent-soft)] transition-colors"
          >
            <Timer className="h-3.5 w-3.5" />
          </button>

          {activeNote && !isActiveLocked && (
            <button
              type="button"
              onClick={() => window.print()}
              title="인쇄 / 시스템 PDF로 출력 (Ctrl+P)"
              aria-label="인쇄 및 PDF 출력"
              className="hidden xl:inline-flex shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Keyboard Shortcut Cheat Sheet (Ctrl+/) */}
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            title="키보드 단축키 치트시트 (Ctrl+/)"
            aria-label="단축키 안내"
            className="hidden xl:inline-flex shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>

          {/* Quick Google Research Tab Trigger */}
          <button
            type="button"
            onClick={() => openGoogleResearch()}
            title="구글 자료 조사·검색 탭 열기 (Ctrl+Shift+G)"
            aria-label="구글 조사"
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/45 hover:text-[var(--accent-primary)] transition-colors"
          >
            <Globe className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="hidden 2xl:inline">구글 조사</span>
          </button>

          {/* Study Cloze Hide/Reveal All */}
          {activeNote && !isActiveLocked && (
            <button
              type="button"
              onClick={toggleStudyHideAll}
              title="암기 모드: 텍스트·퀴즈·PDF·캔버스 모든 가리기 테이프 일괄 토글"
              aria-label={studyHideAll ? '정답 보기' : '암기 가리기'}
              className={`hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                studyHideAll
                  ? 'bg-[var(--accent-study)] text-white'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {studyHideAll ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
              <span className="hidden 2xl:inline">{studyHideAll ? '정답 보기' : '암기 가리기'}</span>
            </button>
          )}

          {/* Toggle GoodNotes Vector Pen Toolbar */}
          {activeNote && !isActiveLocked && (
            <button
              type="button"
              onClick={togglePenToolbar}
              title="벡터 손글씨·드로잉 툴바 토글"
              aria-label="펜 필기"
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                penConfig.toolbarVisible
                  ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <PenTool className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden 2xl:inline">펜 필기</span>
            </button>
          )}

          {/* .sago Export & Import */}
          {activeNote && (
            <>
              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                title="저장 경로 선택 또는 Sago Notes 폴더에 .sago 내보내기"
                aria-label="내보내기(.sago)"
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                <span className="hidden 2xl:inline">내보내기(.sago)</span>
              </button>
              <input
                ref={sagoInputRef}
                type="file"
                accept=".sago,.zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importSagoFromFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => sagoInputRef.current?.click()}
                title=".sago 파일 불러오기"
                aria-label=".sago 불러오기"
                className="hidden md:inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden 2xl:inline">불러오기</span>
              </button>
            </>
          )}

          {deviceMode === 'tablet' && (
            <button
              type="button"
              onClick={() => setGraphModalOpen(true)}
              title="지식 그래프 뷰"
              className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <Network className="h-4 w-4" />
            </button>
          )}

          {deviceMode !== 'desktop' && (
            <button
              type="button"
              onClick={toggleTheme}
              title="테마 전환"
              className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          )}

          {deviceMode !== 'mobile' && (
            <button
              type="button"
              onClick={onToggleRightPanel}
              title="백링크·그래프·목차 패널 토글"
              className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Gentle 7-Day Local Vault Backup Reminder */}
      <BackupReminderBanner />

      {/* Main Scrollable Document + Vector Handwriting Canvas Stage */}
      {!activeNote ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <PenTool className="h-8 w-8" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">선택된 노트가 없습니다</h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              새 노트를 만들거나 기존 .sago 파일을 불러와 지식·필기 작업을 시작하세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => createNote()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white"
          >
            <FilePlus2 className="h-4 w-4" /> 첫 노트 만들기
          </button>
        </div>
      ) : isActiveLocked ? (
        <LockedNoteGate note={activeNote} />
      ) : (
        <div
          onTouchStart={(e) => {
            if (activeNote.canvasMode === 'canvas-only' && e.touches.length === 2) {
              const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
              pinchStartRef.current = { dist, zoom: activeCanvasZoom };
            }
          }}
          onTouchMove={(e) => {
            if (
              activeNote.canvasMode === 'canvas-only' &&
              e.touches.length === 2 &&
              pinchStartRef.current &&
              pinchStartRef.current.dist > 10
            ) {
              const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
              const ratio = dist / pinchStartRef.current.dist;
              const nextZoom = Math.max(
                0.7,
                Math.min(2.4, Math.round(pinchStartRef.current.zoom * ratio * 20) / 20)
              );
              if (Math.abs(nextZoom - activeCanvasZoom) >= 0.05) {
                updatePenConfig({ canvasZoom: nextZoom });
              }
            }
          }}
          onTouchEnd={() => {
            pinchStartRef.current = null;
          }}
          className={`relative flex-1 overflow-y-auto ${
            activeCanvasZoom > 1 ? 'overflow-x-auto' : 'overflow-x-hidden'
          } ${paperClass} ${deviceMode === 'mobile' ? 'pb-28' : ''}`}
        >
          {/* In-Note Find & Replace Floating Bar (Ctrl+F / Ctrl+H) */}
          <FindReplaceBar note={activeNote} />

          {/* GoodNotes Floating / Sticky Pen Toolbar */}
          {penConfig.toolbarVisible && (
            <PenToolbar
              noteId={activeNote.id}
              canvasMode={activeNote.canvasMode}
              paperStyle={activeNote.paperStyle}
              deviceMode={deviceMode}
            />
          )}

          {/* Synchronized Hybrid Document + Vector Canvas Container */}
          <div
            ref={stageRef}
            style={{
              minHeight: Math.max(920, activeNote.canvasHeight || 1050),
              transform: activeCanvasZoom !== 1 ? `scale(${activeCanvasZoom})` : undefined,
              transformOrigin: 'top left',
              width: activeCanvasZoom !== 1 ? `${100 / activeCanvasZoom}%` : '100%',
            }}
            className="relative"
          >
            {activeNote.canvasMode !== 'canvas-only' ? (
              <BlockEditor note={activeNote} onQuickActionReady={handleQuickActionReady} />
            ) : (
              <div className="mx-auto max-w-4xl px-6 pt-6 pb-20">
                <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <div className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
                    <span>{activeNote.icon}</span>
                    <span>{activeNote.title}</span>
                    <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                      전용 필기 캔버스 ({Math.round(activeCanvasZoom * 100)}%)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateNoteCanvasSettings(activeNote.id, {
                        canvasHeight: (activeNote.canvasHeight || 1100) + 420,
                      })
                    }
                    className="relative z-30 inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> 용지 아래로 확장
                  </button>
                </div>
              </div>
            )}

            {/* Vector PointerEvent Handwriting & Lasso & Canvas Cloze Layer */}
            {activeNote.canvasMode !== 'editor-only' && (
              <HandwritingCanvas
                note={activeNote}
                width={stageSize.width}
                height={stageSize.height}
                canvasZoom={activeCanvasZoom}
                zoomBoxTarget={penConfig.zoomBoxOpen ? zoomTargetRect : null}
              />
            )}
          </div>

          {/* GoodNotes-style Zoom Box Magnified Handwriting Dock */}
          {penConfig.zoomBoxOpen && activeNote.canvasMode !== 'editor-only' && (
            <ZoomBoxPanel
              note={activeNote}
              stageWidth={stageSize.width}
              stageHeight={stageSize.height}
              targetRect={zoomTargetRect}
              onChangeTarget={setZoomTargetRect}
            />
          )}
        </div>
      )}

      {/* Mobile Keyboard-Pinned Quick Insert Toolbar */}
      {deviceMode === 'mobile' && activeNote && !isActiveLocked && (
        <MobileQuickToolbar
          keyboardInset={keyboardInset}
          onInsertBlock={(type) => quickInsertRef.current?.insertBlock(type)}
        />
      )}

      {/* Drag-and-Drop .sago Overlay */}
      {dragOverSago && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-[var(--accent-primary)]/15 backdrop-blur-xs border-4 border-dashed border-[var(--accent-primary)] m-2 rounded-2xl">
          <div className="rounded-2xl bg-[var(--bg-surface)] px-6 py-4 text-center shadow-xl">
            <Upload className="mx-auto h-7 w-7 text-[var(--accent-primary)] mb-2" />
            <div className="text-sm font-bold text-[var(--text-primary)]">.sago 파일을 여기에 놓아 복원하세요</div>
            <div className="text-xs text-[var(--text-muted)]">텍스트·벡터 필기·이미지·오디오 100% 복원</div>
          </div>
        </div>
      )}
    </main>
  );
}
