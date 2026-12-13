import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { Note } from '../types/note';

interface LockedNoteGateProps {
  note: Note;
}

export function LockedNoteGate({ note }: LockedNoteGateProps) {
  const unlockNoteWithPassword = useAppStore((s) => s.unlockNoteWithPassword);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('암호를 입력해 주세요.');
      return;
    }
    setUnlocking(true);
    setError(null);
    const ok = await unlockNoteWithPassword(note.id, password);
    setUnlocking(false);
    if (!ok) {
      setError('암호가 일치하지 않습니다. 다시 확인해 주세요.');
      return;
    }
    setPassword('');
  };

  return (
    <div className="flex flex-1 items-center justify-center p-6 sm:p-10">
      <div
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5 animate-sago-pop"
      >
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--accent-primary)]">
              <ShieldCheck className="h-3 w-3" /> Web Crypto AES-GCM 256-bit
            </span>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              {note.icon || '🔒'} {note.title || '잠긴 노트'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              이 노트는 로컬 IndexedDB와 .sago 파일 내부까지 암호화되어 있습니다.
              열람·편집하려면 설정한 암호를 입력하세요.
            </p>
          </div>
        </div>

        {note.encryptedPayload?.hint && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">암호 힌트:</span>{' '}
            {note.encryptedPayload.hint}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              autoFocus
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="노트 암호 입력..."
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-2.5 pl-9 pr-10 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="button"
              aria-label={showPw ? '암호 숨기기' : '암호 보기'}
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={unlocking || !password}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-45 transition-colors"
          >
            <Lock className="h-3.5 w-3.5" />
            {unlocking ? '복호화 중...' : '암호 확인 및 잠금 해제'}
          </button>
        </form>
      </div>
    </div>
  );
}
