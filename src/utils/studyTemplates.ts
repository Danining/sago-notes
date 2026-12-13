import type { NoteBlock } from '../types/note';
import { createId, formatDateTimeStamp } from './id';

export type StudyTemplateId = 'cornell' | 'errorNote' | 'lecture' | 'paperReview';

export interface StudyTemplateMeta {
  id: StudyTemplateId;
  icon: string;
  name: string;
  shortDesc: string;
  defaultTags: string[];
}

export const STUDY_TEMPLATES: StudyTemplateMeta[] = [
  {
    id: 'cornell',
    icon: '📐',
    name: '코넬 노트 (Cornell)',
    shortDesc: '핵심 단서·질문 / 상세 필기 / 하단 3줄 요약 구조',
    defaultTags: ['코넬노트', '학습'],
  },
  {
    id: 'errorNote',
    icon: '🎯',
    name: '오답노트 (시험 대비)',
    shortDesc: '틀린 원인 분석 + 핵심 개념 + 자가 테스트 퀴즈 + 가리기 테이프',
    defaultTags: ['오답노트', '복습'],
  },
  {
    id: 'lecture',
    icon: '🎓',
    name: '강의 요약 노트',
    shortDesc: '수업 시각 스탬프 + 강의 녹음 + 도식 그림판 + 과제 체크리스트',
    defaultTags: ['강의필기', '요약'],
  },
  {
    id: 'paperReview',
    icon: '📚',
    name: '논문·도서 리뷰',
    shortDesc: '서지 정보 + 핵심 주장 비교표 + 인용구 + 지식 연결',
    defaultTags: ['리뷰', '독서'],
  },
];

export function createTemplateBlocks(templateId: StudyTemplateId): NoteBlock[] {
  const stamp = formatDateTimeStamp();

  switch (templateId) {
    case 'cornell':
      return [
        { id: createId('blk'), type: 'timestamp', content: '', timestampValue: stamp },
        {
          id: createId('blk'),
          type: 'callout',
          calloutEmoji: '📐',
          calloutTone: 'info',
          content: '<b>코넬 노트 학습법</b> — 상단에는 핵심 질문·키워드, 중단에는 상세 내용, 하단에는 내 언어로 3줄 요약을 적으세요.',
        },
        { id: createId('blk'), type: 'heading2', content: '1. 핵심 단서 · 질문 (Cues)' },
        {
          id: createId('blk'),
          type: 'table',
          content: '',
          tableData: [
            ['핵심 질문 / 키워드', '핵심 답변 · 필기 (Notes)'],
            ['이 주제의 핵심 원리는?', '여기에 상세 설명을 정리하세요.'],
            ['시험에 나올 포인트는?', ''],
          ],
          tableColAligns: ['left', 'left'],
        },
        { id: createId('blk'), type: 'heading2', content: '2. 상세 개념 및 도식화' },
        { id: createId('blk'), type: 'paragraph', content: '핵심 개념을 정리하고 필요하면 <code>/그림판</code>이나 <code>/수식</code>을 추가하세요.' },
        { id: createId('blk'), type: 'heading2', content: '3. 하단 3줄 요약 (Summary)' },
        {
          id: createId('blk'),
          type: 'clozeBlock',
          content: '',
          clozeTitle: '오늘 배운 핵심 3줄 요약 (클릭해서 가리며 복습)',
          clozeHint: '핵심 키워드 3가지를 떠올려 보세요',
          clozeRevealed: true,
        },
      ];

    case 'errorNote':
      return [
        { id: createId('blk'), type: 'timestamp', content: '', timestampValue: stamp },
        {
          id: createId('blk'),
          type: 'callout',
          calloutEmoji: '🎯',
          calloutTone: 'study',
          content: '<b>오답 원인 분석</b> — 단순히 정답만 적지 말고, <i>왜 틀렸는지(개념 부족 / 조건 누락 / 계산 실수)</i>를 꼭 기록하세요.',
        },
        { id: createId('blk'), type: 'heading2', content: '1. 문제 출처 및 내가 고른 오답' },
        {
          id: createId('blk'),
          type: 'table',
          content: '',
          tableData: [
            ['항목', '내용'],
            ['출처 / 단원', '예: 기출 2026년 3월 #14'],
            ['실수 유형', '개념 혼동 / 조건 미확인 / 시간 부족'],
            ['틀린 이유', ''],
          ],
          tableColAligns: ['left', 'left'],
        },
        { id: createId('blk'), type: 'heading2', content: '2. 풀이 및 도식 (인라인 그림판)' },
        {
          id: createId('blk'),
          type: 'sketch',
          content: '',
          sketchTitle: '오답 재풀이 스케치',
          sketchHeight: 280,
          sketchPaperStyle: 'grid',
          sketchStrokes: [],
        },
        { id: createId('blk'), type: 'heading2', content: '3. 자가 복습 퀴즈 (SM-2 오늘의 복습 자동 연동)' },
        {
          id: createId('blk'),
          type: 'quiz',
          content: '',
          quizQuestion: '이 문제에서 절대 놓치면 안 되는 핵심 조건/공식은 무엇인가?',
          quizAnswer: '여기에 정답과 핵심 풀이를 적어두면 [오늘의 복습]에 자동 출제됩니다.',
          quizRevealed: false,
          quizMastery: 'new',
        },
      ];

    case 'lecture':
      return [
        { id: createId('blk'), type: 'timestamp', content: '', timestampValue: stamp },
        { id: createId('blk'), type: 'heading2', content: '1. 강의 정보 및 녹음' },
        {
          id: createId('blk'),
          type: 'callout',
          calloutEmoji: '🎓',
          calloutTone: 'tip',
          content: '<b>과목명 / 교수명 / 주차:</b> 여기에 입력 (녹음 중 중요 구간에 타임스탬프 책갈피를 찍어두세요)',
        },
        { id: createId('blk'), type: 'audio', content: '' },
        { id: createId('blk'), type: 'heading2', content: '2. 강의 핵심 필기' },
        { id: createId('blk'), type: 'bulletList', content: '핵심 주제 1:' },
        { id: createId('blk'), type: 'bulletList', content: '핵심 주제 2:' },
        { id: createId('blk'), type: 'heading2', content: '3. 칠판 필기 / 다이어그램' },
        {
          id: createId('blk'),
          type: 'sketch',
          content: '',
          sketchTitle: '강의 도식 메모',
          sketchHeight: 300,
          sketchPaperStyle: 'lined',
          sketchStrokes: [],
        },
        { id: createId('blk'), type: 'heading2', content: '4. 복습 · 과제 체크리스트' },
        { id: createId('blk'), type: 'todo', checked: false, content: '강의 핵심 개념 10분 내 복습하기' },
        { id: createId('blk'), type: 'todo', checked: false, content: '다음 주 예습 및 과제 제출 확인' },
      ];

    case 'paperReview':
      return [
        { id: createId('blk'), type: 'timestamp', content: '', timestampValue: stamp },
        { id: createId('blk'), type: 'heading2', content: '1. 서지 정보 (Metadata)' },
        {
          id: createId('blk'),
          type: 'table',
          content: '',
          tableData: [
            ['구분', '내용'],
            ['제목 / 저자', ''],
            ['발행 연도 / 출처', ''],
            ['한 줄 핵심 질문', ''],
          ],
          tableColAligns: ['left', 'left'],
        },
        { id: createId('blk'), type: 'heading2', content: '2. 핵심 인용구' },
        { id: createId('blk'), type: 'quote', content: '가장 인상 깊었던 원문 문장이나 핵심 테제를 인용하세요.' },
        { id: createId('blk'), type: 'heading2', content: '3. 방법론 · 주장 분석' },
        { id: createId('blk'), type: 'bulletList', content: '핵심 주장 및 근거:' },
        { id: createId('blk'), type: 'bulletList', content: '한계점 및 반론:' },
        { id: createId('blk'), type: 'heading2', content: '4. 나의 통찰 및 연결 노트' },
        { id: createId('blk'), type: 'paragraph', content: '관련된 기존 노트를 <code>[[</code> 입력으로 양방향 연결해 지식 그래프를 확장하세요.' },
      ];
  }
}

export function getStudyTemplateMeta(templateId: StudyTemplateId): StudyTemplateMeta {
  return STUDY_TEMPLATES.find((t) => t.id === templateId) || STUDY_TEMPLATES[0];
}
