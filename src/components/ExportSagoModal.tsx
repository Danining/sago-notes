import { CheckCircle2, FolderCheck, FolderPlus, FolderSync, HardDriveDownload, Package, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  clearSavedExportFolder,
  getSavedExportFolderInfo,
  listExportedSagoFiles,
  SAGO_EXPORT_FOLDER_NAME,
  supportsNativeFilePickers,
} from '../utils/sagoFormat';

export function ExportSagoModal() {
  const open = useAppStore((s) => s.exportModalOpen);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const exportActiveNoteToPath = useAppStore((s) => s.exportActiveNoteToPath);
  const exportActiveNoteToAppFolder = useAppStore((s) => s.exportActiveNoteToAppFolder);

  const [folderLabel, setFolderLabel] = useState<string | null>(null);
  const [hasSavedHandle, setHasSavedHandle] = useState(false);
  const [savedFiles, setSavedFiles] = useState<string[]>([]);
  const [busyMode, setBusyMode] = useState<'path' | 'folder' | 'repick' | null>(null);

  const activeNote = notes.find((n) => n.id === activeNoteId) || null;
  const fsSupport = supportsNativeFilePickers();

  const refreshFolderStatus = async () => {
    const [info, list] = await Promise.all([getSavedExportFolderInfo(), listExportedSagoFiles()]);
    setHasSavedHandle(info.hasHandle);
    setFolderLabel(info.label);
    setSavedFiles(list);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([getSavedExportFolderInfo(), listExportedSagoFiles()])
      .then(([info, list]) => {
        if (!active) return;
        setHasSavedHandle(info.hasHandle);
        setFolderLabel(info.label);
        setSavedFiles(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyMode) {
        e.preventDefault();
        setExportModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyMode, open, setExportModalOpen]);

  if (!open || !activeNote) return null;

  const handlePathExport = async () => {
    setBusyMode('path');
    try {
      const done = await exportActiveNoteToPath();
      if (done) setExportModalOpen(false);
    } finally {
      setBusyMode(null);
    }
  };

  const handleAppFolderExport = async (forcePickBaseFolder = false) => {
    setBusyMode(forcePickBaseFolder ? 'repick' : 'folder');
    try {
      const done = await exportActiveNoteToAppFolder(forcePickBaseFolder);
      await refreshFolderStatus();
      if (done) setExportModalOpen(false);
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={() => setExportModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label=".sago 파일 내보내기 및 저장 위치 선택"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Package className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                내보내기 (.sago 패키지)
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {activeNote.icon} {activeNote.title} · 블록 {activeNote.blocks.length}개 · 획 {activeNote.strokes.length}개
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setExportModalOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          {/* Mode 1: Save directly to Sago Notes App Folder (idempotent, never duplicates) */}
          <div className="rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]/35 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                {hasSavedHandle || folderLabel ? (
                  <FolderCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-primary)]" />
                ) : (
                  <FolderPlus className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-primary)]" />
                )}
                <div>
                  <div className="text-[13px] font-bold text-[var(--text-primary)]">
                    앱 전용 폴더 ({SAGO_EXPORT_FOLDER_NAME})에 자동 저장
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                    {hasSavedHandle || folderLabel ? (
                      <>
                        이미 생성된 <strong className="text-[var(--accent-primary)]">{folderLabel || SAGO_EXPORT_FOLDER_NAME}</strong> 폴더를
                        중복 생성 없이 그대로 사용해 저장합니다.
                      </>
                    ) : (
                      <>
                        선택한 위치에 <strong>{SAGO_EXPORT_FOLDER_NAME}</strong> 폴더가 없으면 한 번만 자동 생성하고,
                        이미 폴더가 있으면 새로 만들지 않고 그 안에 바로 저장합니다.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => handleAppFolderExport(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 transition-colors"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busyMode === 'folder'
                  ? '저장 중...'
                  : hasSavedHandle
                  ? `'${folderLabel || SAGO_EXPORT_FOLDER_NAME}'에 바로 저장`
                  : `'${SAGO_EXPORT_FOLDER_NAME}' 폴더 생성·연결 후 저장`}
              </button>

              {hasSavedHandle && fsSupport.directoryPicker && (
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => handleAppFolderExport(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  <FolderSync className="h-3.5 w-3.5" /> 폴더 위치 변경
                </button>
              )}

              {hasSavedHandle && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearSavedExportFolder();
                    await refreshFolderStatus();
                  }}
                  className="rounded-lg px-2 py-1.5 text-[11px] text-[var(--text-muted)] hover:text-red-500"
                >
                  연결 해제
                </button>
              )}
            </div>
          </div>

          {/* Mode 2: Native Save As Path Picker */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <HardDriveDownload className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
              <div>
                <div className="text-[13px] font-bold text-[var(--text-primary)]">
                  저장 경로 및 파일명 직접 선택
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                  {fsSupport.saveFilePicker
                    ? 'OS 파일 탐색기를 열어 원하는 폴더와 파일 이름으로 .sago를 저장합니다.'
                    : '브라우저 다운로드 경로로 .sago 패키지를 즉시 저장합니다.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={handlePathExport}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {busyMode === 'path' ? '저장 중...' : '경로 선택 저장'}
            </button>
          </div>

          {/* Saved files preview in the Sago Notes folder */}
          {savedFiles.length > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-3">
              <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
                {folderLabel || SAGO_EXPORT_FOLDER_NAME} 폴더에 저장된 .sago 파일 ({savedFiles.length})
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {savedFiles.map((f) => (
                  <span
                    key={f}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
