import { Flame, Pause, Play, RotateCcw, Timer, Trophy, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

type TimerPreset = { id: string; label: string; minutes: number; kind: 'focus' | 'break' };

const PRESETS: TimerPreset[] = [
  { id: 'focus25', label: '25분 집중', minutes: 25, kind: 'focus' },
  { id: 'focus50', label: '50분 딥워크', minutes: 50, kind: 'focus' },
  { id: 'break5', label: '5분 휴식', minutes: 5, kind: 'break' },
];

function getDateKeyOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function playGentleChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.55);
  } catch {
    // Audio chime optional
  }
}

export function PomodoroStatsModal() {
  const open = useAppStore((s) => s.pomodoroOpen);
  const setPomodoroOpen = useAppStore((s) => s.setPomodoroOpen);
  const studyStats = useAppStore((s) => s.studyStats);
  const recordStudyMinutes = useAppStore((s) => s.recordStudyMinutes);
  const pushToast = useAppStore((s) => s.pushToast);

  const [activePreset, setActivePreset] = useState<TimerPreset>(PRESETS[0]);
  const [remainingSec, setRemainingSec] = useState(PRESETS[0].minutes * 60);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playGentleChime();
          if (activePreset.kind === 'focus') {
            recordStudyMinutes(activePreset.minutes, true);
            pushToast(`포모도로 ${activePreset.minutes}분 집중 완료! 오늘의 학습 기록에 추가되었습니다.`, 'success');
          } else {
            pushToast('휴식 시간이 끝났습니다. 다시 집중해 볼까요?', 'info');
          }
          return activePreset.minutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [activePreset, pushToast, recordStudyMinutes, running]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPomodoroOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setPomodoroOpen]);

  const last7Days = useMemo(() => {
    const arr: Array<{ key: string; label: string; minutes: number; reviews: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const key = getDateKeyOffset(i);
      const label = i === 0 ? '오늘' : `${key.slice(5)}`;
      arr.push({
        key,
        label,
        minutes: studyStats.dailyMinutes[key] || 0,
        reviews: studyStats.dailyReviews[key] || 0,
      });
    }
    return arr;
  }, [studyStats.dailyMinutes, studyStats.dailyReviews]);

  const streakDays = useMemo(() => {
    let streak = 0;
    for (let i = 0; i < 365; i += 1) {
      const key = getDateKeyOffset(i);
      const active = (studyStats.dailyMinutes[key] || 0) > 0 || (studyStats.dailyReviews[key] || 0) > 0;
      if (active) streak += 1;
      else if (i > 0) break;
    }
    return streak;
  }, [studyStats.dailyMinutes, studyStats.dailyReviews]);

  if (!open) return null;

  const todayKey = getDateKeyOffset(0);
  const todayMinutes = studyStats.dailyMinutes[todayKey] || 0;
  const todayReviews = studyStats.dailyReviews[todayKey] || 0;
  const totalSec = activePreset.minutes * 60;
  const progressPct = Math.round(((totalSec - remainingSec) / Math.max(1, totalSec)) * 100);
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  const maxBarVal = Math.max(25, ...last7Days.map((d) => d.minutes));

  const selectPreset = (p: TimerPreset) => {
    setRunning(false);
    setActivePreset(p);
    setRemainingSec(p.minutes * 60);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={() => setPomodoroOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="집중 포모도로 타이머 및 일일 학습 통계"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">집중 포모도로 · 학습 통계</h2>
          </div>
          <button
            type="button"
            onClick={() => setPomodoroOpen(false)}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Preset Selector */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--bg-sidebar)] p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPreset(p)}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                  activePreset.id === p.id
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Live Clock & Controls */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5 text-center space-y-3">
            <div className="font-mono text-4xl font-extrabold tracking-tight text-[var(--text-primary)]">
              {mm}:{ss}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
              >
                {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {running ? '일시정지' : '집중 시작'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setRemainingSec(activePreset.minutes * 60);
                }}
                title="타이머 초기화"
                className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
            {running && (
              <p className="text-[11px] text-[var(--text-muted)]">
                창을 닫아도 타이머는 백그라운드에서 계속 흐릅니다.
              </p>
            )}
          </div>

          {/* Daily Summary KPI Cards */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">오늘 집중</div>
              <div className="mt-0.5 text-base font-extrabold text-[var(--accent-primary)]">
                {todayMinutes}분
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">오늘 SM-2 복습</div>
              <div className="mt-0.5 text-base font-extrabold text-[var(--accent-study)]">
                {todayReviews}장
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-2.5">
              <div className="flex items-center justify-center gap-0.5 text-[11px] text-[var(--text-muted)]">
                <Flame className="h-3 w-3 text-amber-500" /> 연속 학습
              </div>
              <div className="mt-0.5 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                {streakDays}일
              </div>
            </div>
          </div>

          {/* 7-Day Focus Mini Bar Chart */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-secondary)]">최근 7일 집중 추이</span>
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <Trophy className="h-3 w-3 text-amber-500" /> 누적 {studyStats.totalPomodoros}회 완료
              </span>
            </div>
            <div className="grid grid-cols-7 items-end gap-1.5 h-20 pt-2">
              {last7Days.map((d) => {
                const pct = Math.max(6, Math.round((d.minutes / maxBarVal) * 100));
                return (
                  <div key={d.key} className="flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      title={`${d.label}: 집중 ${d.minutes}분 · 복습 ${d.reviews}장`}
                      style={{ height: `${pct}%` }}
                      className={`w-full max-w-[24px] rounded-t-md transition-all ${
                        d.minutes > 0 ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                    <span className="text-[9.5px] font-mono text-[var(--text-muted)]">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
