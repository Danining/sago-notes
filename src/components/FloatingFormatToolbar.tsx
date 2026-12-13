import {
  Bold,
  Code,
  EyeOff,
  Globe,
  Highlighter,
  Italic,
  Palette,
  Strikethrough,
  Type,
  Underline,
} from 'lucide-react';
import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { createId } from '../utils/id';

interface FloatingFormatToolbarProps {
  rect: DOMRect;
  onApplied: () => void;
}

const TEXT_COLORS = [
  { label: '기본', value: 'inherit' },
  { label: '잉크 블루', value: '#1E4E8C' },
  { label: '크림슨', value: '#B91C1C' },
  { label: '에메랄드', value: '#15803D' },
  { label: '테라코타', value: '#C85A17' },
  { label: '틸', value: '#0F766E' },
  { label: '슬레이트', value: '#64748B' },
];

const HIGHLIGHT_COLORS = [
  { label: '없음', value: 'transparent' },
  { label: '레몬', value: 'rgba(253, 224, 71, 0.5)' },
  { label: '민트', value: 'rgba(134, 239, 172, 0.48)' },
  { label: '스카이', value: 'rgba(147, 197, 253, 0.48)' },
  { label: '피치', value: 'rgba(253, 186, 116, 0.5)' },
  { label: '로즈', value: 'rgba(249, 168, 212, 0.46)' },
];

const FONT_SIZES = [
  { label: '작게', px: '13px' },
  { label: '보통', px: '15px' },
  { label: '크게', px: '18px' },
  { label: '특대', px: '22px' },
];

export function FloatingFormatToolbar({ rect, onApplied }: FloatingFormatToolbarProps) {
  const openGoogleResearch = useAppStore((s) => s.openGoogleResearch);
  const [openMenu, setOpenMenu] = useState<'size' | 'color' | 'highlight' | null>(null);

  const wrapSelectionWithTag = (
    tagName: string,
    setup?: (el: HTMLElement) => void
  ) => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);

    // If selection is already directly inside the same formatting tag (e.g. toggling bold off), unwrap it cleanly
    const ancestor =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    if (
      !setup &&
      ancestor &&
      ancestor.tagName.toLowerCase() === tagName.toLowerCase() &&
      ancestor.textContent?.trim() === sel.toString().trim()
    ) {
      const parent = ancestor.parentNode;
      if (parent) {
        const frag = document.createDocumentFragment();
        while (ancestor.firstChild) frag.appendChild(ancestor.firstChild);
        parent.replaceChild(frag, ancestor);
        sel.removeAllRanges();
        onApplied();
        return;
      }
    }

    const el = document.createElement(tagName);
    setup?.(el);
    try {
      const fragment = range.extractContents();
      el.appendChild(fragment);
      range.insertNode(el);
      sel.removeAllRanges();
      const after = document.createRange();
      after.selectNodeContents(el);
      sel.addRange(after);
    } catch {
      el.textContent = sel.toString();
      range.deleteContents();
      range.insertNode(el);
    }
    onApplied();
  };

  const execFormat = (command: string, value?: string) => {
    if (command === 'bold') {
      wrapSelectionWithTag('strong');
      return;
    }
    if (command === 'italic') {
      wrapSelectionWithTag('em');
      return;
    }
    if (command === 'underline') {
      wrapSelectionWithTag('u');
      return;
    }
    if (command === 'strikeThrough') {
      wrapSelectionWithTag('s');
      return;
    }
    if (command === 'foreColor' && value) {
      wrapSelectionWithTag('span', (span) => {
        span.style.color = value;
      });
      return;
    }
    if (command === 'removeFormat') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const text = document.createTextNode(sel.toString());
        range.deleteContents();
        range.insertNode(text);
        sel.removeAllRanges();
        onApplied();
      }
    }
  };

  const wrapSelectionWithSpan = (setup: (span: HTMLSpanElement) => void) => {
    wrapSelectionWithTag('span', setup);
  };

  const applyClozeTape = () => {
    wrapSelectionWithSpan((span) => {
      span.className = 'sago-cloze';
      span.dataset.clozeId = createId('clz');
      span.dataset.revealed = 'false';
      span.title = '클릭하여 암기 테이프 토글';
    });
  };

  const applyInlineCode = () => {
    wrapSelectionWithSpan((span) => {
      span.className = 'sago-inline-code';
    });
  };

  const applyFontSize = (px: string) => {
    wrapSelectionWithSpan((span) => {
      span.style.fontSize = px;
    });
    setOpenMenu(null);
  };

  const applyTextColor = (color: string) => {
    if (color === 'inherit') {
      execFormat('removeFormat');
    } else {
      execFormat('foreColor', color);
    }
    setOpenMenu(null);
  };

  const applyHighlight = (bg: string) => {
    wrapSelectionWithSpan((span) => {
      span.style.backgroundColor = bg;
      if (bg !== 'transparent') {
        span.style.borderRadius = '3px';
        span.style.padding = '0 2px';
      }
    });
    setOpenMenu(null);
  };

  const searchSelectedOnGoogle = () => {
    const selectedText = window.getSelection()?.toString().trim() || '';
    if (!selectedText) return;
    openGoogleResearch(selectedText);
    window.open(`https://www.google.com/search?q=${encodeURIComponent(selectedText)}`, '_blank', 'noopener,noreferrer');
  };

  const top = Math.max(10, rect.top - 52);
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - 205, window.innerWidth - 420));

  return (
    <div
      style={{ top, left, boxShadow: 'var(--shadow-float)' }}
      className="fixed z-50 flex items-center gap-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 animate-sago-pop"
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        onClick={() => execFormat('bold')}
        className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        title="굵게 (Ctrl+B)"
      >
        <Bold className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => execFormat('italic')}
        className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        title="기울임 (Ctrl+I)"
      >
        <Italic className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => execFormat('underline')}
        className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        title="밑줄 (Ctrl+U)"
      >
        <Underline className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => execFormat('strikeThrough')}
        className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        title="취소선"
      >
        <Strikethrough className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={applyInlineCode}
        className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        title="인라인 코드"
      >
        <Code className="h-3.5 w-3.5" />
      </button>

      <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

      {/* Font Size */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'size' ? null : 'size')}
          className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          title="글자 크기"
        >
          <Type className="h-3.5 w-3.5" />
        </button>
        {openMenu === 'size' && (
          <div className="absolute left-0 top-9 z-10 flex flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg min-w-[82px]">
            {FONT_SIZES.map((s) => (
              <button
                key={s.px}
                type="button"
                onClick={() => applyFontSize(s.px)}
                className="rounded px-2.5 py-1 text-left text-xs hover:bg-[var(--bg-hover)]"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Text Color */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'color' ? null : 'color')}
          className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          title="글자 색상"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>
        {openMenu === 'color' && (
          <div className="absolute left-0 top-9 z-10 flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
            {TEXT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => applyTextColor(c.value)}
                title={c.label}
                className="h-5 w-5 rounded-full border border-[var(--border-strong)] transition-transform hover:scale-110"
                style={{
                  backgroundColor: c.value === 'inherit' ? 'var(--text-primary)' : c.value,
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Highlight Color */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'highlight' ? null : 'highlight')}
          className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          title="형광펜 하이라이트"
        >
          <Highlighter className="h-3.5 w-3.5" />
        </button>
        {openMenu === 'highlight' && (
          <div className="absolute right-0 top-9 z-10 flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => applyHighlight(c.value)}
                title={c.label}
                className="h-5 w-5 rounded-full border border-[var(--border-strong)] transition-transform hover:scale-110"
                style={{
                  backgroundColor: c.value === 'transparent' ? 'var(--bg-canvas)' : c.value,
                }}
              />
            ))}
          </div>
        )}
      </div>

      <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

      {/* GoodNotes Cloze Tape */}
      <button
        type="button"
        onClick={applyClozeTape}
        className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-study-soft)] px-2 py-1 text-xs font-semibold text-[var(--accent-study)] hover:bg-[var(--accent-study)] hover:text-white transition-colors"
        title="선택 영역을 암기 가리기 테이프로 덮기"
      >
        <EyeOff className="h-3.5 w-3.5" />
        <span>가리기</span>
      </button>

      {/* Instant Google Research on selected phrase */}
      <button
        type="button"
        onClick={searchSelectedOnGoogle}
        className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-1 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
        title="선택한 단어를 구글에서 즉시 검색하고 조사 탭에 열기"
      >
        <Globe className="h-3.5 w-3.5" />
        <span>구글링</span>
      </button>
    </div>
  );
}
