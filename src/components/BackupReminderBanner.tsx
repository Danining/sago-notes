import { HardDriveDownload, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function getNowMs(): number {
  return Date.now();
}

/**
 * Gentle, dismissible 7-day unbacked-up reminder banner for Local-First safety.
 * Appears only when the user has 3+ notes (i.e. real user notes beyond the 2 starter notes)
 * AND has either never created a .sagobackup or 7+ days have elapsed since the last backup.
 */
export function BackupReminderBanner() {
  const notesCount = useAppStore((s) => s.notes.length);
  const lastVaultBackupAt = useAppStore((s) => s.lastVaultBackupAt);
  const dismissed = useAppStore((s) => s.backupReminderDismissed);
  const dismissBackupReminder = useAppStore((s) => s.dismissBackupReminder);
  const exportVaultBackup = useAppStore((s) => s.exportVaultBackup);

  const [nowMs] = useState(getNowMs);
  const [backingUp, setBackingUp] = useState(false);

  if (dismissed || notesCount < 3) return null;

  const elapsedMs = lastVaultBackupAt ? nowMs - lastVaultBackupAt : null;
  const needsBackup = elapsedMs === null || elapsedMs >= SEVEN_DAYS_MS;
  if (!needsBackup) return null;

  const elapsedDays = elapsedMs !== null ? Math.floor(elapsedMs / (24 * 60 * 60 * 1000)) : null;

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
      <div className="flex items-center gap-2 min-w-0">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span className="truncate">
          {elapsedDays !== null
            ? `마지막 전체 백업 후 ${elapsedDays}일이 지났습니다. 로컬 서고를 안전하게 백업해 두세요.`
            : `새 노트가 ${notesCount}개 작성되었습니다. 기기 초기화에 대비해 전체 백업(.sagobackup)을 권장합니다.`}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={backingUp}
          onClick={async () => {
            setBackingUp(true);
            try {
              await exportVaultBackup('app-folder');
            } finally {
              setBackingUp(false);
            }
          }}
          className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50 transition-colors"
        >
          <HardDriveDownload className="h-3 w-3" />
          {backingUp ? '백업 중...' : '지금 .sagobackup 저장'}
        </button>
        <button
          type="button"
          onClick={dismissBackupReminder}
          title="이번 세션 동안 숨기기"
          aria-label="백업 알림 닫기"
          className="rounded p-1 hover:bg-amber-500/20"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
