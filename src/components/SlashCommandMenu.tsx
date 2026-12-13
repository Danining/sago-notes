import {
  Bookmark,
  CalendarClock,
  CheckSquare,
  ChevronRight,
  Code2,
  EyeOff,
  FileUp,
  Heading1,
  Heading2,
  Heading3,
  HelpCircle,
  Image,
  List,
  ListOrdered,
  Mic,
  Minus,
  Quote,
  Sigma,
  Sparkles,
  Superscript,
  Table2,
  Type,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BlockType } from '../types/note';

export type SlashActionType =
  | BlockType
  | 'footnote'
  | 'inlineMath'
  | 'template:cornell'
  | 'template:errorNote'
  | 'template:lecture'
  | 'template:paperReview';

export interface SlashCommandItem {
  type: SlashActionType;
  label: string;
  description: string;
  category: '기본' | '기호·수식' | '구조' | '미디어·첨부' | '학습·암기' | '학습 템플릿';
  keywords: string[];
  icon: ReactNode;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    type: 'paragraph',
    label: '텍스트',
    description: '일반 본문 문단 블록',
    category: '기본',
    keywords: ['text', 'paragraph', '본문', '텍스트'],
    icon: <Type className="h-4 w-4" />,
  },
  {
    type: 'heading1',
    label: '제목 1 (대제목)',
    description: '큰 섹션 제목 (# )',
    category: '기본',
    keywords: ['h1', 'heading1', '대제목', '제목'],
    icon: <Heading1 className="h-4 w-4" />,
  },
  {
    type: 'heading2',
    label: '제목 2 (중제목)',
    description: '중간 섹션 제목 (## )',
    category: '기본',
    keywords: ['h2', 'heading2', '중제목', '제목'],
    icon: <Heading2 className="h-4 w-4" />,
  },
  {
    type: 'heading3',
    label: '제목 3 (소제목)',
    description: '작은 소제목 (### )',
    category: '기본',
    keywords: ['h3', 'heading3', '소제목', '제목'],
    icon: <Heading3 className="h-4 w-4" />,
  },
  {
    type: 'bulletList',
    label: '글머리 기호 목록',
    description: '간단한 항목 나열 (- )',
    category: '기본',
    keywords: ['bullet', 'list', '목록', '글머리', '나열', '기호'],
    icon: <List className="h-4 w-4" />,
  },
  {
    type: 'numberedList',
    label: '번호 매기기 목록',
    description: '순서가 있는 목록 (1. )',
    category: '기본',
    keywords: ['number', 'ordered', '번호', '목록', '기호'],
    icon: <ListOrdered className="h-4 w-4" />,
  },
  {
    type: 'todo',
    label: '체크박스 할 일',
    description: '완료 여부를 체크하는 항목 ([] )',
    category: '기본',
    keywords: ['todo', 'check', '체크', '할일'],
    icon: <CheckSquare className="h-4 w-4" />,
  },
  {
    type: 'quote',
    label: '인용구',
    description: '문장이나 출처를 강조 (> )',
    category: '기본',
    keywords: ['quote', '인용', '인용문', '강조'],
    icon: <Quote className="h-4 w-4" />,
  },
  {
    type: 'code',
    label: '코드 블록',
    description: '고정폭 코드 스니펫 (```)',
    category: '기본',
    keywords: ['code', 'snippet', '코드', '프로그래밍'],
    icon: <Code2 className="h-4 w-4" />,
  },
  {
    type: 'divider',
    label: '구분선',
    description: '영역을 나누는 가로선 (---)',
    category: '기본',
    keywords: ['divider', 'hr', 'line', '구분선'],
    icon: <Minus className="h-4 w-4" />,
  },
  {
    type: 'footnote',
    label: '각주 삽입 ([1])',
    description: '본문 각주 번호 삽입 및 하단 주석 양방향 연결',
    category: '기호·수식',
    keywords: ['footnote', 'fn', 'note', '각주', '주석', '기호'],
    icon: <Superscript className="h-4 w-4" />,
  },
  {
    type: 'math',
    label: '수식 블록 (LaTeX)',
    description: 'KaTeX 독립 수식 편집기 및 수학 기호 팔레트',
    category: '기호·수식',
    keywords: ['math', 'latex', 'katex', 'formula', 'equation', '수식', '공식', '기호'],
    icon: <Sigma className="h-4 w-4" />,
  },
  {
    type: 'inlineMath',
    label: '인라인 수식 삽입',
    description: '현재 문장 안에 수식 칩 바로 삽입',
    category: '기호·수식',
    keywords: ['inline', 'math', 'latex', '수식', '인라인수식', '인라인', '기호'],
    icon: <Sigma className="h-4 w-4" />,
  },
  {
    type: 'table',
    label: '표 (Table)',
    description: '행·열을 자유롭게 편집하는 데이터 표',
    category: '구조',
    keywords: ['table', '표', '테이블'],
    icon: <Table2 className="h-4 w-4" />,
  },
  {
    type: 'toggle',
    label: '토글 접기/펼치기',
    description: '클릭해서 세부 내용을 접고 펼침',
    category: '구조',
    keywords: ['toggle', 'collapse', '토글', '접기'],
    icon: <ChevronRight className="h-4 w-4" />,
  },
  {
    type: 'callout',
    label: '콜아웃 박스',
    description: '아이콘과 함께 핵심 정보를 강조',
    category: '구조',
    keywords: ['callout', 'alert', '콜아웃', '알림'],
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    type: 'sketch',
    label: '인라인 그림판 (밀림 없는 필기)',
    description: '본문 흐름에 고정되는 2-레이어 벡터 손글씨·도식 캔버스',
    category: '미디어·첨부',
    keywords: ['sketch', 'draw', 'canvas', 'pen', '그림판', '필기', '손글씨', '스케치', '도식'],
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    type: 'image',
    label: '이미지 삽입',
    description: '사진·다이어그램을 로컬 DB와 .sago에 포함',
    category: '미디어·첨부',
    keywords: ['image', 'photo', '이미지', '사진'],
    icon: <Image className="h-4 w-4" />,
  },
  {
    type: 'audio',
    label: '실시간 음성 녹음',
    description: '마이크 녹음 및 오디오 파형 재생',
    category: '미디어·첨부',
    keywords: ['audio', 'voice', 'record', '음성', '녹음'],
    icon: <Mic className="h-4 w-4" />,
  },
  {
    type: 'pdf',
    label: 'PDF 불러오기 & 필기 주석',
    description: 'PDF 강의안·논문 위에 페이지별 벡터 펜 필기 및 가리기',
    category: '미디어·첨부',
    keywords: ['pdf', 'document', 'annotate', '피디에프', '강의안', '논문', '주석'],
    icon: <FileUp className="h-4 w-4 text-[var(--accent-primary)]" />,
  },
  {
    type: 'file',
    label: '일반 파일 첨부',
    description: '문서·압축 파일 등 원본 파일 첨부',
    category: '미디어·첨부',
    keywords: ['file', 'attach', '파일', '첨부'],
    icon: <FileUp className="h-4 w-4" />,
  },
  {
    type: 'timestamp',
    label: '날짜/시간 스탬프',
    description: '현재 시각을 타임스탬프로 기록',
    category: '미디어·첨부',
    keywords: ['date', 'time', 'stamp', '날짜', '시간', '스탬프'],
    icon: <CalendarClock className="h-4 w-4" />,
  },
  {
    type: 'bookmark',
    label: '웹 북마크 링크',
    description: 'URL과 설명을 깔끔한 카드로 보관',
    category: '미디어·첨부',
    keywords: ['bookmark', 'url', 'link', '북마크', '웹', '링크'],
    icon: <Bookmark className="h-4 w-4" />,
  },
  {
    type: 'quiz',
    label: '가리기 퀴즈 블록',
    description: '질문과 숨겨진 정답으로 자가 테스트',
    category: '학습·암기',
    keywords: ['quiz', 'flashcard', '퀴즈', '암기', '문제'],
    icon: <HelpCircle className="h-4 w-4" />,
  },
  {
    type: 'clozeBlock',
    label: '가리기 암기 영역',
    description: '탭할 때마다 가려졌다 드러나는 암기 카드',
    category: '학습·암기',
    keywords: ['cloze', 'tape', 'hide', '가리기', '테이프', '암기'],
    icon: <EyeOff className="h-4 w-4" />,
  },
  {
    type: 'template:cornell',
    label: '템플릿: 코넬 노트 (Cornell)',
    description: '핵심 단서·질문 / 상세 필기 / 하단 3줄 요약 블록 세트 삽입',
    category: '학습 템플릿',
    keywords: ['template', 'cornell', '템플릿', '코넬', '학습'],
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    type: 'template:errorNote',
    label: '템플릿: 오답노트 (시험 대비)',
    description: '오답 원인 표 + 인라인 풀이 그림판 + SM-2 복습 퀴즈 세트 삽입',
    category: '학습 템플릿',
    keywords: ['template', 'error', 'wrong', '템플릿', '오답', '오답노트', '시험'],
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    type: 'template:lecture',
    label: '템플릿: 강의 요약 노트',
    description: '시각 스탬프 + 강의 녹음 + 도식 그림판 + 체크리스트 세트 삽입',
    category: '학습 템플릿',
    keywords: ['template', 'lecture', 'class', '템플릿', '강의', '수업', '요약'],
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    type: 'template:paperReview',
    label: '템플릿: 논문·도서 리뷰',
    description: '서지 정보 표 + 핵심 인용구 + 주장/반론 분석 세트 삽입',
    category: '학습 템플릿',
    keywords: ['template', 'paper', 'book', 'review', '템플릿', '논문', '도서', '리뷰'],
    icon: <Sparkles className="h-4 w-4" />,
  },
];

interface SlashCommandMenuProps {
  query: string;
  position: { top: number; left: number };
  onSelect: (type: SlashActionType) => void;
  onClose: () => void;
}

export function SlashCommandMenu({ query, position, onSelect, onClose }: SlashCommandMenuProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [query]);

  const safeActiveIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter') {
        if (filtered[safeActiveIndex]) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          onSelect(filtered[safeActiveIndex].type);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [filtered, onClose, onSelect, safeActiveIndex]);

  const clampedLeft = Math.min(position.left, Math.max(12, window.innerWidth - 316));
  const clampedTop = Math.min(position.top, Math.max(12, window.innerHeight - 360));

  return (
    <div
      style={{ top: clampedTop, left: clampedLeft, boxShadow: 'var(--shadow-float)' }}
      className="fixed z-50 w-76 max-h-84 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 animate-sago-pop"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-muted)] flex items-center justify-between">
        <span>슬래시 빠른 입력 (/)</span>
        {query && <span className="font-mono text-[var(--accent-primary)]">/{query}</span>}
      </div>

      {filtered.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
          일치하는 블록 또는 기호 명령이 없습니다.
        </div>
      ) : (
        <div className="space-y-0.5">
          {filtered.map((item, idx) => {
            const isSelected = idx === safeActiveIndex;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => onSelect(item.type)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  isSelected
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  {item.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{item.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{item.description}</div>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] shrink-0">{item.category}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
