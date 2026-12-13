import {
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileCode2,
  FolderDown,
  HardDrive,
  Lock,
  Mic,
  Monitor,
  Moon,
  Share2,
  ShieldCheck,
  Smartphone,
  Sun,
  Tablet,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getRuntimePlatformLabel } from '../services/nativeBridge';
import { queryStorageEstimate, type StorageEstimateInfo } from '../services/permissions';
import { useAppStore } from '../store/useAppStore';
import type { DeviceModeSetting } from '../types/ui';
import { formatDateTimeStamp, formatFileSize } from '../utils/id';

export function SettingsModal() {
  const open = useAppStore((s) => s.settingsModalOpen);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const deviceModeSetting = useAppStore((s) => s.deviceModeSetting);
  const setDeviceModeSetting = useAppStore((s) => s.setDeviceModeSetting);
  const notes = useAppStore((s) => s.notes);
  const trashedNotes = useAppStore((s) => s.trashedNotes);
  const folders = useAppStore((s) => s.folders);
  const lastVaultBackupAt = useAppStore((s) => s.lastVaultBackupAt);
  const micPermission = useAppStore((s) => s.micPermission);
  const storagePersistence = useAppStore((s) => s.storagePersistence);

  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const requestMicAccess = useAppStore((s) => s.requestMicAccess);
  const requestStorageProtection = useAppStore((s) => s.requestStorageProtection);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const importSagoFromFile = useAppStore((s) => s.importSagoFromFile);
  const exportVaultBackup = useAppStore((s) => s.exportVaultBackup);
  const importVaultBackup = useAppStore((s) => s.importVaultBackup);
  const exportMarkdownVault = useAppStore((s) => s.exportMarkdownVault);
  const cleanupOrphanAssets = useAppStore((s) => s.cleanupOrphanAssets);
  const ingestSharedContent = useAppStore((s) => s.ingestSharedContent);

  const [tab, setTab] = useState<'permissions' | 'appearance' | 'data'>('permissions');
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimateInfo | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [vaultBusy, setVaultBusy] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);
  const backupRestoreRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    refreshPermissions().catch(() => undefined);
    queryStorageEstimate()
      .then((info) => {
        if (active) setStorageEstimate(info);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, refreshPermissions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !vaultBusy) {
        e.preventDefault();
        setSettingsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setSettingsModalOpen, vaultBusy]);

  if (!open) return null;

  const totalStrokes = notes.reduce((acc, n) => acc + (n.strokes?.length || 0), 0);
  const totalFootnotes = notes.reduce((acc, n) => acc + (n.footnotes?.length || 0), 0);

  const micMeta =
    micPermission === 'granted'
      ? {
          label: '허용됨',
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          desc: '마이크 접근이 허용되어 음성 녹음 블록을 즉시 사용할 수 있습니다.',
        }
      : micPermission === 'denied'
      ? {
          label: '차단됨',
          cls: 'bg-red-500/15 text-red-600 dark:text-red-400',
          desc: '브라우저 또는 기기 설정에서 마이크 권한이 차단되어 있습니다. 권한을 다시 허용한 뒤 요청 버튼을 눌러 주세요.',
        }
      : micPermission === 'unsupported'
      ? {
          label: '미지원 환경',
          cls: 'bg-[var(--bg-hover)] text-[var(--text-muted)]',
          desc: '현재 환경에서는 마이크 API를 사용할 수 없습니다. 오디오 파일 첨부 기능은 정상 작동합니다.',
        }
      : {
          label: '허용 요청 필요',
          cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
          desc: '실시간 음성 녹음 기능을 사용하려면 아래 버튼으로 마이크 접근 권한을 허용해 주세요.',
        };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-6"
      onClick={() => setSettingsModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sago Notes 로컬 저장소 및 권한 설정"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">Sago Notes 설정 &amp; 권한 관리</h2>
            <p className="text-xs text-[var(--text-muted)]">
              100% 로컬 전용 IndexedDB · 최소 필수 권한(마이크·저장소) · .sago 패키지 관리
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[var(--border-subtle)] px-5 gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('permissions')}
            className={`py-2.5 border-b-2 transition-colors ${
              tab === 'permissions'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-[var(--text-secondary)]'
            }`}
          >
            권한 &amp; 로컬 저장소
          </button>
          <button
            type="button"
            onClick={() => setTab('appearance')}
            className={`py-2.5 border-b-2 transition-colors ${
              tab === 'appearance'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-[var(--text-secondary)]'
            }`}
          >
            테마 &amp; 기기 레이아웃
          </button>
          <button
            type="button"
            onClick={() => setTab('data')}
            className={`py-2.5 border-b-2 transition-colors ${
              tab === 'data'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-[var(--text-secondary)]'
            }`}
          >
            .sago 패키지 &amp; 로컬 DB
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          {tab === 'permissions' && (
            <>
              {/* 100% Local-Only Privacy Banner */}
              <div className="rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)]/45 p-4 flex items-start gap-3">
                <Lock className="h-5 w-5 shrink-0 text-[var(--accent-primary)] mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    100% 로컬 전용 모드 (계정·구글 로그인 없음)
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    모든 노트, 필기, 이미지, 음성 파일은 외부 서버로 전송되지 않고 이 기기 내부에 직접 저장됩니다.
                    카메라·위치·연락처 같은 불필요한 권한은 일절 요구하지 않습니다.
                  </p>
                </div>
              </div>

              {/* Permission 1: Microphone (Required for Voice Memo recording) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                      <Mic className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          마이크 접근 권한 (필수 · 음성 녹음용)
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${micMeta.cls}`}>
                          {micMeta.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                        {micMeta.desc}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={micPermission === 'unsupported'}
                    onClick={() => requestMicAccess()}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-45 ${
                      micPermission === 'granted'
                        ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)]'
                    }`}
                  >
                    {micPermission === 'granted' ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> 허용 완료 (재확인)
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" /> 마이크 권한 요청
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Permission 2: Persistent Local Storage (Only other needed local-only permission) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <HardDrive className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          영구 로컬 저장소 보호 (선택 · 자동 삭제 방지)
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            storagePersistence === 'persisted'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {storagePersistence === 'persisted'
                            ? '보호됨'
                            : storagePersistence === 'unsupported'
                            ? '자동 관리'
                            : '요청 가능'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                        기기 용량이 부족할 때 브라우저가 로컬 노트(IndexedDB)를 임의로 정리하지 않도록 보호를 요청합니다.
                      </p>
                      {storageEstimate && storageEstimate.quotaBytes > 0 && (
                        <div className="mt-2 text-[11px] font-mono text-[var(--text-muted)]">
                          로컬 사용량: {formatFileSize(storageEstimate.usageBytes)} /{' '}
                          {formatFileSize(storageEstimate.quotaBytes)}
                        </div>
                      )}
                    </div>
                  </div>

                  {storagePersistence !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={() => requestStorageProtection()}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      {storagePersistence === 'persisted' ? '보호 확인됨' : '저장소 보호 요청'}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'appearance' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                  테마 모드 (눈이 편한 모던 미니멀리즘)
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
                      theme === 'light'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/60'
                        : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Sun className="h-5 w-5 text-amber-600" />
                    <div>
                      <div className="text-xs font-bold">라이트 (Warm Paper)</div>
                      <div className="text-[11px] text-[var(--text-muted)]">따뜻한 종이 질감과 깊은 잉크</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
                      theme === 'dark'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/60'
                        : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Moon className="h-5 w-5 text-blue-400" />
                    <div>
                      <div className="text-xs font-bold">다크 (Obsidian Slate)</div>
                      <div className="text-[11px] text-[var(--text-muted)]">야간 장시간 필기에 편안한 저눈부심</div>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                  기기별 적응형 UI 모드 (자동 전환 / 수동 미리보기)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'auto', label: '자동 (해상도)', desc: '반응형 자동 전환', icon: <ShieldCheck className="h-4 w-4" /> },
                      { id: 'desktop', label: 'PC 데스크톱', desc: '3단 분할 (≥1024px)', icon: <Monitor className="h-4 w-4" /> },
                      { id: 'tablet', label: '태블릿·펜', desc: '드로어+플로팅 펜', icon: <Tablet className="h-4 w-4" /> },
                      { id: 'mobile', label: '모바일 한 손', desc: '하단 탭+퀵 툴바', icon: <Smartphone className="h-4 w-4" /> },
                    ] as Array<{ id: DeviceModeSetting; label: string; desc: string; icon: React.ReactNode }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDeviceModeSetting(opt.id)}
                      className={`flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-all ${
                        deviceModeSetting === opt.id
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/60 text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {opt.icon}
                      <div className="text-xs font-bold text-[var(--text-primary)]">{opt.label}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-4">
              {/* Full Vault Backup / Restore (.sagobackup) */}
              <div className="rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]/35 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Archive className="h-4 w-4 text-[var(--accent-primary)]" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      전체 서고 일괄 백업 / 복원 (.sagobackup)
                    </h3>
                  </div>
                  <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                    {lastVaultBackupAt
                      ? `최근 백업: ${formatDateTimeStamp(new Date(lastVaultBackupAt))}`
                      : '아직 전체 백업 없음'}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  모든 폴더, 노트(암호화 잠금 포함), 휴지통, PDF·이미지·음성 파일, 스냅샷 버전 기록을
                  하나의 <code className="sago-inline-code">.sagobackup</code> 파일로 묶어 기기 교체나
                  브라우저 초기화 시에도 100% 무손실 복원합니다.
                </p>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={async () => {
                      setVaultBusy(true);
                      await exportVaultBackup('app-folder');
                      setVaultBusy(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-45"
                  >
                    <FolderDown className="h-4 w-4" /> Sago Notes 폴더에 전체 백업
                  </button>
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={async () => {
                      setVaultBusy(true);
                      await exportVaultBackup('path-picker');
                      setVaultBusy(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  >
                    <Download className="h-4 w-4 text-[var(--accent-primary)]" /> 저장 경로 선택 전체 백업
                  </button>
                </div>

                {/* Restore Mode Selector + File Picker */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">복원 방식:</span>
                    <div className="inline-flex rounded-lg bg-[var(--bg-sidebar)] p-0.5 border border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => setRestoreMode('merge')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          restoreMode === 'merge'
                            ? 'bg-[var(--accent-primary)] text-white'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        병합 복원
                      </button>
                      <button
                        type="button"
                        onClick={() => setRestoreMode('replace')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          restoreMode === 'replace'
                            ? 'bg-red-600 text-white'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        전체 덮어쓰기
                      </button>
                    </div>
                  </div>

                  <input
                    ref={backupRestoreRef}
                    type="file"
                    accept=".sagobackup,.zip"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setVaultBusy(true);
                        await importVaultBackup(f, restoreMode);
                        setVaultBusy(false);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={() => backupRestoreRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" /> .sagobackup 복원
                  </button>
                </div>
              </div>

              {/* Single-Note .sago Export / Import */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  단일 노트 멀티모달 포맷 (.sago) 내보내기 / 불러오기
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  하나의 <code className="sago-inline-code">.sago</code> 파일 안에{' '}
                  <code className="sago-inline-code">document.json</code>(메타데이터·블록·각주·수식·PDF 주석·퀴즈),{' '}
                  <code className="sago-inline-code">canvas.json</code>(벡터 펜 획 좌표/필압),{' '}
                  <code className="sago-inline-code">assets/</code>(PDF·이미지·음성 녹음 원본 바이너리)가 손실 없이
                  ZIP으로 패키징됩니다.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsModalOpen(false);
                      setExportModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--bg-hover)]"
                  >
                    <Download className="h-4 w-4 text-[var(--accent-primary)]" /> 현재 노트 내보내기 (.sago)
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".sago,.zip"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        importSagoFromFile(f);
                        setSettingsModalOpen(false);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => importRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--bg-hover)]"
                  >
                    <Upload className="h-4 w-4 text-[var(--accent-primary)]" /> .sago 파일 불러오기
                  </button>
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={async () => {
                      setVaultBusy(true);
                      await exportMarkdownVault();
                      setVaultBusy(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  >
                    <FileCode2 className="h-4 w-4 text-[var(--accent-primary)]" /> Markdown(.md) 일괄 내보내기
                  </button>
                </div>
              </div>

              {/* Android APK / PWA Native Hardware & Share Target Card */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    <Share2 className="h-4 w-4 text-[var(--accent-primary)]" />
                    하드웨어 · 공유 인텐트 연동
                  </div>
                  <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                    {getRuntimePlatformLabel()}
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-[var(--text-secondary)] list-disc pl-4 leading-relaxed">
                  <li>
                    <strong>S펜 / 스타일러스 사이드 버튼 지우개:</strong> 필기 중 펜 배럴 버튼을 누르고 있으면 자동으로 임시 지우개로 전환됩니다.
                  </li>
                  <li>
                    <strong>음성 녹음 화면 꺼짐 방지 (WakeLock):</strong> 긴 강의 녹음 중 화면 절전으로 녹음이 끊기지 않도록 자동 유지합니다.
                  </li>
                  <li>
                    <strong>안드로이드 / PWA 공유 수신 (Share Target):</strong> 다른 앱에서 텍스트·URL을 Sago Notes로 공유하면 즉시 새 스크랩 노트가 생성됩니다.
                  </li>
                </ul>
                <button
                  type="button"
                  onClick={() => {
                    ingestSharedContent({
                      title: '공유 인텐트 수신 테스트 스크랩',
                      text: '안드로이드 APK / PWA 공유 메뉴에서 Sago Notes로 텍스트나 웹 링크를 공유하면 이처럼 즉시 북마크와 본문이 정리됩니다.',
                      url: 'https://developer.mozilla.org/',
                    });
                    setSettingsModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Share2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" /> 공유 인텐트 수신 테스트
                </button>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    <Database className="h-4 w-4 text-[var(--accent-primary)]" />
                    로컬 IndexedDB (Dexie.js) 저장 현황
                  </div>
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={async () => {
                      setVaultBusy(true);
                      await cleanupOrphanAssets();
                      setVaultBusy(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
                  >
                    <Trash2 className="h-3 w-3 text-[var(--accent-primary)]" /> 미사용 고아 미디어 정리
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-2 text-center">
                  <div className="rounded-lg bg-[var(--bg-canvas)] p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-lg font-bold text-[var(--text-primary)]">{notes.length}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">노트</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-canvas)] p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-lg font-bold text-[var(--text-primary)]">{folders.length}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">폴더</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-canvas)] p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-lg font-bold text-[var(--text-primary)]">{trashedNotes.length}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">휴지통</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-canvas)] p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-lg font-bold text-[var(--text-primary)]">{totalFootnotes}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">각주</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-canvas)] p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-lg font-bold text-[var(--text-primary)]">{totalStrokes}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">벡터 획</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
