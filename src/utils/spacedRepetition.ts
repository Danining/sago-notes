import type { Note, ReviewCardProgress } from '../types/note';
import { htmlToPlainText } from './markdownParser';

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface StudyReviewCard {
  cardId: string;
  noteId: string;
  noteTitle: string;
  noteIcon: string;
  blockId: string;
  kind: 'quiz' | 'clozeBlock' | 'inlineCloze';
  prompt: string;
  answer: string;
  progress: ReviewCardProgress;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MIN_MS = 10 * 60 * 1000;

export function createInitialProgress(cardId: string, now = Date.now()): ReviewCardProgress {
  return {
    cardId,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    nextReviewAt: now,
    lastReviewedAt: 0,
  };
}

/**
 * Standard SM-2 Spaced Repetition scheduler adapted for fast active-recall study sessions.
 */
export function calculateNextReview(
  prev: ReviewCardProgress,
  rating: ReviewRating,
  now = Date.now()
): ReviewCardProgress {
  const qualityMap: Record<ReviewRating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];

  let repetitions = prev.repetitions;
  let intervalDays = prev.intervalDays;
  let easeFactor = prev.easeFactor || 2.5;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
    return {
      cardId: prev.cardId,
      repetitions,
      intervalDays,
      easeFactor: Math.round(easeFactor * 100) / 100,
      nextReviewAt: now + TEN_MIN_MS,
      lastReviewedAt: now,
    };
  }

  if (repetitions === 0) {
    intervalDays = rating === 'hard' ? 1 : rating === 'good' ? 2 : 4;
  } else if (repetitions === 1) {
    intervalDays = rating === 'hard' ? 2 : rating === 'good' ? 6 : 9;
  } else {
    const mult = rating === 'hard' ? 1.2 : rating === 'easy' ? easeFactor * 1.3 : easeFactor;
    intervalDays = Math.max(1, Math.round(intervalDays * mult));
  }

  repetitions += 1;
  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  easeFactor = Math.max(1.3, Math.round(easeFactor * 100) / 100);

  return {
    cardId: prev.cardId,
    repetitions,
    intervalDays,
    easeFactor,
    nextReviewAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
  };
}

export function formatNextIntervalLabel(rating: ReviewRating, prev: ReviewCardProgress): string {
  const sim = calculateNextReview(prev, rating, 0);
  if (sim.intervalDays === 0) return '10분 후';
  if (sim.intervalDays === 1) return '1일 후';
  return `${sim.intervalDays}일 후`;
}

/**
 * Scan all unlocked notes and collect active-recall cards from:
 * 1) Quiz blocks (`quiz`)
 * 2) Cloze tape blocks (`clozeBlock`)
 * 3) Inline Cloze spans (`.sago-cloze`) inside rich text blocks
 */
export function collectStudyReviewCards(
  notes: Note[],
  unlockedNoteIds: Record<string, boolean>,
  scheduleMap: Record<string, ReviewCardProgress>,
  now = Date.now()
): StudyReviewCard[] {
  const cards: StudyReviewCard[] = [];

  for (const note of notes) {
    if (note.deletedAt) continue;
    if (note.isLocked && !unlockedNoteIds[note.id]) continue;

    for (const block of note.blocks) {
      if (block.type === 'quiz') {
        const prompt = (block.quizQuestion || '').trim();
        const answer = (block.quizAnswer || '').trim();
        if (!prompt && !answer) continue;
        const cardId = `quiz:${note.id}:${block.id}`;
        cards.push({
          cardId,
          noteId: note.id,
          noteTitle: note.title,
          noteIcon: note.icon || '📝',
          blockId: block.id,
          kind: 'quiz',
          prompt: prompt || '(질문 없음)',
          answer: answer || '(정답 미입력)',
          progress: scheduleMap[cardId] || createInitialProgress(cardId, now),
        });
      } else if (block.type === 'clozeBlock') {
        const answer = (block.content || '').trim();
        if (!answer) continue;
        const cardId = `clozeblk:${note.id}:${block.id}`;
        cards.push({
          cardId,
          noteId: note.id,
          noteTitle: note.title,
          noteIcon: note.icon || '📝',
          blockId: block.id,
          kind: 'clozeBlock',
          prompt: block.clozeTitle?.trim() || '가리기 암기 영역',
          answer,
          progress: scheduleMap[cardId] || createInitialProgress(cardId, now),
        });
      } else if (block.content && block.content.includes('sago-cloze')) {
        // Extract inline cloze terms with surrounding context
        const clozeRe = /<span[^>]*class="[^"]*sago-cloze[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
        let match: RegExpExecArray | null;
        let occurrence = 0;
        while ((match = clozeRe.exec(block.content)) !== null) {
          const answer = htmlToPlainText(match[1]).trim();
          if (!answer) continue;
          const maskedHtml =
            block.content.slice(0, match.index) +
            ' [ ____ ] ' +
            block.content.slice(match.index + match[0].length);
          const prompt = htmlToPlainText(maskedHtml).trim();
          const cardId = `inline:${note.id}:${block.id}:${occurrence}`;
          cards.push({
            cardId,
            noteId: note.id,
            noteTitle: note.title,
            noteIcon: note.icon || '📝',
            blockId: block.id,
            kind: 'inlineCloze',
            prompt: prompt || '[ ____ ]',
            answer,
            progress: scheduleMap[cardId] || createInitialProgress(cardId, now),
          });
          occurrence += 1;
        }
      }
    }
  }

  return cards.sort((a, b) => a.progress.nextReviewAt - b.progress.nextReviewAt);
}
