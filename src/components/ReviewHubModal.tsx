import {
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Eye,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  collectStudyReviewCards,
  formatNextIntervalLabel,
  type ReviewRating,
} from '../utils/spacedRepetition';

function getNowTimestamp(): number {
  return Date.now();
}

export function ReviewHubModal() {
  const open = useAppStore((s) => s.reviewModalOpen);
  const setReviewModalOpen = useAppStore((s) => s.setReviewModalOpen);
  const notes = useAppStore((s) => s.notes);
  const unlockedNoteIds = useAppStore((s) => s.unlockedNoteIds);
  const reviewSchedules = useAppStore((s) => s.reviewSchedules);
  const rateReviewCard = useAppStore((s) => s.rateReviewCard);
  const setActiveNote = useAppStore((s) => s.setActiveNote);

  const [sessionStart, setSessionStart] = useState(getNowTimestamp);
  const [practiceAll, setPracticeAll] = useState(false);
  const [revealedCardId, setRevealedCardId] = useState<string | null>(null);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [practiceIndex, setPracticeIndex] = useState(0);

  const allCards = useMemo(
    () => collectStudyReviewCards(notes, unlockedNoteIds, reviewSchedules, sessionStart),
    [notes, unlockedNoteIds, reviewSchedules, sessionStart]
  );

  const dueCards = useMemo(
    () => allCards.filter((c) => c.progress.nextReviewAt <= sessionStart),
    [allCards, sessionStart]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setRevealedCardId(null);
        setPracticeAll(false);
        setPracticeIndex(0);
        setReviewModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setReviewModalOpen]);

  if (!open) return null;

  const activeDeck = practiceAll ? allCards : dueCards;
  const currentCard = practiceAll
    ? activeDeck.length > 0
      ? activeDeck[practiceIndex % activeDeck.length]
      : null
    : activeDeck[0] || null;

  const isRevealed = Boolean(currentCard && revealedCardId === currentCard.cardId);

  const handleRate = (rating: ReviewRating) => {
    if (!currentCard) return;
    rateReviewCard(currentCard.cardId, rating);
    setRevealedCardId(null);
    setReviewedCount((c) => c + 1);
    if (practiceAll) {
      setPracticeIndex((idx) => idx + 1);
    } else {
      setSessionStart(getNowTimestamp());
    }
  };

  const closeModal = () => {
    setRevealedCardId(null);
    setPracticeAll(false);
    setPracticeIndex(0);
    setReviewModalOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-6"
      onClick={closeModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="오늘의 복습 (SM-2 간격 반복)"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-study-soft)] text-[var(--accent-study)]">
              <Brain className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                오늘의 복습 허브 (SM-2 간격 반복)
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                복습 대기 {dueCards.length}개 · 전체 암기 카드 {allCards.length}개 · 이번 세션 완료 {reviewedCount}개
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {allCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center space-y-2">
              <Sparkles className="mx-auto h-7 w-7 text-[var(--accent-study)] opacity-80" />
              <div className="text-sm font-bold text-[var(--text-primary)]">
                아직 복습할 퀴즈·가리기 카드가 없습니다
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                노트에서 <code className="sago-inline-code">/퀴즈</code>,{' '}
                <code className="sago-inline-code">/가리기</code> 또는 텍스트 선택 후{' '}
                <strong>가리기 테이프</strong>를 적용하면 자동으로 복습 카드가 모입니다.
              </p>
            </div>
          ) : !currentCard ? (
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-8 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600 dark:text-emerald-400" />
              <div>
                <div className="text-base font-bold text-[var(--text-primary)]">
                  오늘 예정된 복습을 모두 완료했습니다!
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  총 {reviewedCount}개의 카드를 복습했습니다. 망각 곡선 주기에 맞춰 다음 복습 시점에 다시 출제됩니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPracticeAll(true);
                  setPracticeIndex(0);
                  setRevealedCardId(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> 전체 카드 ({allCards.length}개) 자유 복습하기
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Source Note + Card Type Badge */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-study-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-study)]">
                  {currentCard.kind === 'quiz'
                    ? '퀴즈 카드'
                    : currentCard.kind === 'clozeBlock'
                    ? '가리기 영역'
                    : '인라인 암기 테이프'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNote(currentCard.noteId);
                    closeModal();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]"
                >
                  <span>
                    {currentCard.noteIcon} {currentCard.noteTitle}
                  </span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>

              {/* Prompt Card */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5 space-y-4">
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    질문 / 빈칸 문맥
                  </div>
                  <p className="text-sm sm:text-[15px] font-medium leading-7 text-[var(--text-primary)] whitespace-pre-wrap">
                    {currentCard.prompt}
                  </p>
                </div>

                {/* Answer Reveal Area */}
                <div className="border-t border-[var(--border-subtle)] pt-4">
                  {!isRevealed ? (
                    <button
                      type="button"
                      onClick={() => setRevealedCardId(currentCard.cardId)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-study)] px-4 py-3 text-xs font-bold text-white hover:opacity-95 transition-opacity"
                    >
                      <Eye className="h-4 w-4" /> 정답 확인하기
                    </button>
                  ) : (
                    <div className="space-y-4 animate-sago-pop">
                      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-1">
                          정답
                        </div>
                        <p className="text-sm font-semibold leading-6 text-[var(--text-primary)] whitespace-pre-wrap">
                          {currentCard.answer}
                        </p>
                      </div>

                      <div>
                        <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-2 text-center">
                          얼마나 잘 기억나셨나요? (SM-2 다음 복습 주기 자동 계산)
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          {(
                            [
                              {
                                rating: 'again' as const,
                                label: '다시',
                                cls: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white',
                              },
                              {
                                rating: 'hard' as const,
                                label: '어려움',
                                cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-white',
                              },
                              {
                                rating: 'good' as const,
                                label: '보통',
                                cls: 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white',
                              },
                              {
                                rating: 'easy' as const,
                                label: '완벽',
                                cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white',
                              },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.rating}
                              type="button"
                              onClick={() => handleRate(opt.rating)}
                              className={`flex flex-col items-center rounded-xl border px-2 py-2 transition-colors ${opt.cls}`}
                            >
                              <span className="text-xs font-bold">{opt.label}</span>
                              <span className="mt-0.5 text-[10px] opacity-80">
                                {formatNextIntervalLabel(opt.rating, currentCard.progress)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
