import { KeyRound, Lock, LockOpen, ShieldAlert, ShieldCheck, Unlock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

export function NoteLockModal() {
  const open = useAppStore((s) => s.lockModalOpen);
  const setLockModalOpen = useAppStore((s) => s.setLockModalOpen);
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);

  const lockNoteWithPassword = useAppStore((s) => s.lockNoteWithPassword);
  const unlockNoteWithPassword = useAppStore((s) => s.unlockNoteWithPassword);
  const relockNote = useAppStore((s) => s.relockNote);
  const removeNoteLock = useAppStore((s) => s.removeNoteLock);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        setPassword('');
        setConfirmPassword('');
        setHint('');
        setError(null);
        setLockModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, open, setLockModalOpen]);

  if (!open) return null;

  const activeNote = notes.find((n) => n.id === activeNoteId);
  if (!activeNote) return null;

  const isLocked = Boolean(activeNote.isLocked);
  const isUnlockedSession = Boolean(unlockedNoteIds[activeNote.id]);

  const closeAndReset = () => {
    setPassword('');
    setConfirmPassword('');
    setHint('');
    setError(null);
    setBusy(false);
    setLockModalOpen(false);
  };

  const handleSetLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 4) {
      setError('암호는 4자 이상으로 입력해 주세요.');
      return;
    }
    if (password !== confirmPassword) {
      setError('암호 확인이 일치하지 않습니다.');
      return;
    }
    setBusy(true);
    setError(null);
    const ok = await lockNoteWithPassword(activeNote.id, password, hint);
    setBusy(false);
    if (ok) closeAndReset();
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('암호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError(null);
    const ok = await unlockNoteWithPassword(activeNote.id, password);
    setBusy(false);
    if (!ok) {
      setError('암호가 올바르지 않습니다.');
      return;
    }
    closeAndReset();
  };

  const handleRemoveLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('현재 암호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError(null);
    const ok = await removeNoteLock(activeNote.id, password);
    setBusy(false);
    if (!ok) {
      setError('암호가 일치하지 않아 잠금을 해제할 수 없습니다.');
      return;
    }
    closeAndReset();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={closeAndReset}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="노트 암호 잠금 설정"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            {isLocked ? (
              <Lock className="h-4 w-4 shrink-0 text-amber-500" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                노트 암호 잠금 (AES-GCM 256-bit)
              </h2>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {activeNote.icon || '📝'} {activeNote.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAndReset}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Case 1: Unlocked regular note -> Set new password lock */}
          {!isLocked && (
            <form onSubmit={handleSetLock} className="space-y-3">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2.5 text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <span>
                  본문, 각주, 벡터 필기 획이 <strong>Web Crypto AES-GCM</strong>으로 암호화되어
                  로컬 DB·검색·백링크·.sago 파일에서 완전히 보호됩니다. 100% 로컬 방식이므로
                  <strong> 암호 분실 시 복구할 수 없습니다.</strong>
                </span>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[var(--text-secondary)]">새 암호 (4자 이상)</label>
                <input
                  autoFocus
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="암호 입력..."
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[var(--text-secondary)]">암호 확인</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="암호 한 번 더 입력..."
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[var(--text-secondary)]">암호 힌트 (선택)</label>
                <input
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="예: 좋아하는 책 제목"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              {error && <p className="font-medium text-red-600 dark:text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeAndReset}
                  className="rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-45"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {busy ? '암호화 중...' : '이 노트 잠그기'}
                </button>
              </div>
            </form>
          )}

          {/* Case 2: Locked note & currently unlocked in session */}
          {isLocked && isUnlockedSession && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <LockOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-bold text-[var(--text-primary)]">암호화 보호 중 (열람 허용)</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      변경 사항은 저장 시 자동으로 AES-GCM 재암호화됩니다.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    relockNote(activeNote.id);
                    closeAndReset();
                  }}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 font-semibold text-white hover:bg-amber-600"
                >
                  <Lock className="h-3.5 w-3.5" /> 지금 다시 잠그기
                </button>
              </div>

              <form
                onSubmit={handleRemoveLock}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5"
              >
                <div className="font-bold text-[var(--text-primary)]">암호 잠금 영구 해제</div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  현재 암호를 검증한 뒤 이 노트를 일반 평문 노트로 되돌립니다.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="현재 암호 입력..."
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-primary)]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !password}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 font-semibold text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white disabled:opacity-45 transition-colors"
                  >
                    <Unlock className="h-3.5 w-3.5" /> 잠금 해제
                  </button>
                </div>
                {error && <p className="font-medium text-red-600 dark:text-red-400">{error}</p>}
              </form>
            </div>
          )}

          {/* Case 3: Locked note & currently locked */}
          {isLocked && !isUnlockedSession && (
            <form onSubmit={handleUnlock} className="space-y-3">
              {activeNote.encryptedPayload?.hint && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11.5px]">
                  <span className="font-semibold">힌트:</span> {activeNote.encryptedPayload.hint}
                </div>
              )}
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  autoFocus
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="암호 입력하여 잠금 해제..."
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
              {error && <p className="font-medium text-red-600 dark:text-red-400">{error}</p>}
              <button
                type="submit"
                disabled={busy || !password}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-45"
              >
                <Unlock className="h-3.5 w-3.5" /> {busy ? '복호화 중...' : '잠금 해제'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
