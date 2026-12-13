import { CheckCircle2, Eye, EyeOff, HelpCircle, RotateCcw } from 'lucide-react';
import type { NoteBlock, QuizMastery } from '../types/note';

interface QuizBlockProps {
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

const MASTERY_STYLES: Record<QuizMastery, { label: string; className: string }> = {
  new: {
    label: '미학습',
    className: 'bg-[var(--bg-hover)] text-[var(--text-secondary)]',
  },
  review: {
    label: '복습 필요',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  mastered: {
    label: '암기 완료',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

export function QuizBlock({ block, onChange }: QuizBlockProps) {
  const revealed = Boolean(block.quizRevealed);
  const mastery: QuizMastery = block.quizMastery || 'new';
  const badge = MASTERY_STYLES[mastery];

  return (
    <div className="my-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent-study-soft)] px-3.5 py-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-study)]">
          <HelpCircle className="h-3.5 w-3.5" />
          <span>자가 테스트 퀴즈 카드</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
            {badge.label}
          </span>
          <button
            type="button"
            onClick={() => onChange({ quizRevealed: !revealed })}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {revealed ? '정답 숨기기' : '정답 확인'}
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
            Q. 질문
          </label>
          <textarea
            rows={2}
            value={block.quizQuestion || ''}
            onChange={(e) => onChange({ quizQuestion: e.target.value })}
            placeholder="핵심 개념이나 시험 문제를 입력하세요..."
            className="w-full resize-none rounded-lg border border-transparent bg-[var(--bg-sidebar)]/50 px-3 py-2 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)] transition-colors"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              A. 숨겨진 정답
            </label>
            {revealed && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChange({ quizMastery: 'review' })}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors ${
                    mastery === 'review'
                      ? 'bg-amber-500 text-white'
                      : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:bg-amber-500/20'
                  }`}
                >
                  <RotateCcw className="h-3 w-3" /> 복습 필요
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ quizMastery: 'mastered' })}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors ${
                    mastery === 'mastered'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:bg-emerald-500/20'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" /> 알고 있음
                </button>
              </div>
            )}
          </div>

          {revealed ? (
            <textarea
              rows={2}
              value={block.quizAnswer || ''}
              onChange={(e) => onChange({ quizAnswer: e.target.value })}
              placeholder="정답 및 해설을 입력하세요..."
              className="w-full resize-none rounded-lg border border-[var(--accent-study)]/40 bg-[var(--accent-study-soft)]/50 px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-study)] transition-colors"
            />
          ) : (
            <button
              type="button"
              onClick={() => onChange({ quizRevealed: true })}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--accent-study)]/50 bg-[var(--accent-study-soft)]/60 py-5 text-xs font-medium text-[var(--accent-study)] hover:bg-[var(--accent-study-soft)] transition-colors"
            >
              <Eye className="h-4 w-4" />
              탭하거나 클릭하여 숨겨진 정답 확인하기
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
