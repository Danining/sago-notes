import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  ImagePlus,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { openExternalUrl } from '../services/nativeBridge';
import { useAppStore } from '../store/useAppStore';
import type { BlockType, CalloutTone, NoteBlock } from '../types/note';
import { sanitizeRichHtml } from '../utils/htmlSanitizer';
import { formatDateTimeStamp, formatFileSize } from '../utils/id';
import { detectMarkdownShortcut, escapeHtml } from '../utils/markdownParser';
import { saveNamedBlobDirect } from '../utils/sagoFormat';
import { AudioBlock } from './AudioBlock';
import { MathBlock } from './MathBlock';
import { QuizBlock } from './QuizBlock';
import { SketchBlock } from './SketchBlock';
import { TableBlock } from './TableBlock';

// Lazy-load PdfAnnotatorBlock (+ pdfjs-dist) so notes without PDFs stay ultra-fast on startup
const PdfAnnotatorBlock = lazy(() =>
  import('./PdfAnnotatorBlock').then((m) => ({ default: m.PdfAnnotatorBlock }))
);

interface BlockItemProps {
  noteId: string;
  block: NoteBlock;
  index: number;
  totalBlocks: number;
  numberedIndex: number;
  forceSyncToken: number;
  isFocusedTarget: boolean;
  isDragging?: boolean;
  dropIndicator?: 'before' | 'after' | null;
  onFocusHandled: () => void;
  onUpdate: (blockId: string, patch: Partial<NoteBlock>) => void;
  onInsertBelow: (afterIndex: number, type?: BlockType, content?: string) => void;
  onDelete: (index: number) => void;
  onMove: (index: number, direction: 'up' | 'down') => void;
  onDragStartBlock?: (index: number) => void;
  onDragOverBlock?: (index: number, position: 'before' | 'after') => void;
  onDropOnBlock?: (targetIndex: number, position: 'before' | 'after') => void;
  onDragEndBlock?: () => void;
  onOpenSlash: (blockId: string, query: string, rect: DOMRect) => void;
  onCloseSlash: () => void;
  onOpenWikiLink: (blockId: string, query: string, rect: DOMRect) => void;
  onCloseWikiLink: () => void;
  onNavigateWikiLink: (title: string) => void;
  onJumpToFootnote: (footnoteId: string) => void;
  onEditInlineMath: (blockId: string, targetSpan: HTMLElement, currentLatex: string) => void;
  onFocusSibling: (index: number, direction: 'prev' | 'next') => void;
  onSelectionChange: () => void;
  registerEditableRef: (blockId: string, el: HTMLDivElement | null) => void;
}

const CALLOUT_TONES: Record<CalloutTone, string> = {
  info: 'bg-[var(--accent-soft)] border-[var(--accent-primary)]/30',
  tip: 'bg-emerald-500/10 border-emerald-500/30',
  warn: 'bg-amber-500/10 border-amber-500/35',
  study: 'bg-[var(--accent-study-soft)] border-[var(--accent-study)]/35',
};

const CALLOUT_EMOJIS = ['💡', '✨', '📌', '⚠️', '🧠', '🎯', '📎'];

function getCaretRect(fallbackEl: HTMLElement): DOMRect {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(true);
    const rects = range.getClientRects();
    if (rects.length > 0 && rects[0].width + rects[0].height > 0) {
      return rects[0];
    }
  }
  return fallbackEl.getBoundingClientRect();
}

function getTextBeforeCaret(container: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);
  range.setStart(container, 0);
  return range.toString();
}

function placeCaretAtEnd(el: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

export const BlockItem = memo(function BlockItem({
  noteId,
  block,
  index,
  totalBlocks,
  numberedIndex,
  forceSyncToken,
  isFocusedTarget,
  isDragging,
  dropIndicator,
  onFocusHandled,
  onUpdate,
  onInsertBelow,
  onDelete,
  onMove,
  onDragStartBlock,
  onDragOverBlock,
  onDropOnBlock,
  onDragEndBlock,
  onOpenSlash,
  onCloseSlash,
  onOpenWikiLink,
  onCloseWikiLink,
  onNavigateWikiLink,
  onJumpToFootnote,
  onEditInlineMath,
  onFocusSibling,
  onSelectionChange,
  registerEditableRef,
}: BlockItemProps) {
  const saveNoteAsset = useAppStore((s) => s.saveNoteAsset);
  const getAssetUrl = useAppStore((s) => s.getAssetUrl);
  const getAssetBlob = useAppStore((s) => s.getAssetBlob);
  const pushToast = useAppStore((s) => s.pushToast);

  const emitUpdate = useCallback(
    (patch: Partial<NoteBlock>) => {
      onUpdate(block.id, patch);
    },
    [onUpdate, block.id]
  );

  const editableRef = useRef<HTMLDivElement | null>(null);
  const toggleBodyRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);
  const isToggleComposingRef = useRef(false);
  const lastCommittedHtmlRef = useRef(block.content);
  const lastSyncTokenRef = useRef(forceSyncToken);

  const [loadedAsset, setLoadedAsset] = useState<{ id: string; url: string } | null>(null);
  const assetUrl = block.assetId && loadedAsset?.id === block.assetId ? loadedAsset.url : null;
  const [copiedCode, setCopiedCode] = useState(false);

  // Register live contentEditable DOM reference
  useEffect(() => {
    const el = editableRef.current;
    if (!el) return;
    registerEditableRef(block.id, el);
    return () => registerEditableRef(block.id, null);
  }, [block.id, block.type, registerEditableRef]);

  // Synchronize rich-text DOM accurately without caret jumps or Korean IME interruption
  useEffect(() => {
    const el = editableRef.current;
    if (!el) return;
    const isActive = document.activeElement === el;
    const tokenChanged = forceSyncToken !== lastSyncTokenRef.current;
    lastSyncTokenRef.current = forceSyncToken;

    // Never overwrite DOM while the user is actively composing Hangul/CJK IME text
    if (isActive && isComposingRef.current && !tokenChanged) {
      return;
    }

    // Only sync from props when the block is not focused OR an explicit external sync token fired
    // (Undo/Redo, Slash Command, WikiLink, Find/Replace, Block conversion).
    // Comparing block.content !== lastCommittedHtmlRef while focused breaks rapid mobile IME input
    // when an earlier render commits while a newer jamo is already in the DOM.
    if (!isActive || tokenChanged) {
      const targetHtml = block.content || '';
      if (el.innerHTML !== targetHtml) {
        el.innerHTML = targetHtml;
        if (isActive) {
          placeCaretAtEnd(el);
        }
      }
      lastCommittedHtmlRef.current = targetHtml;
    }
  }, [block.content, block.type, forceSyncToken]);

  useEffect(() => {
    const el = toggleBodyRef.current;
    if (!el) return;
    if (document.activeElement !== el && !isToggleComposingRef.current && el.innerHTML !== (block.toggleBody || '')) {
      el.innerHTML = block.toggleBody || '';
    }
  }, [block.toggleBody, block.isOpen]);

  // Focus newly created or transformed block cleanly
  useEffect(() => {
    if (!isFocusedTarget) return;
    const el = editableRef.current;
    if (el) {
      el.focus();
      placeCaretAtEnd(el);
    }
    onFocusHandled();
  }, [isFocusedTarget, onFocusHandled]);

  // Load binary asset URL for image / file blocks
  useEffect(() => {
    let active = true;
    const targetId = block.assetId;
    if (!targetId || (block.type !== 'image' && block.type !== 'file')) {
      return;
    }
    getAssetUrl(targetId).then((url) => {
      if (active && url) setLoadedAsset({ id: targetId, url });
    });
    return () => {
      active = false;
    };
  }, [block.assetId, block.type, getAssetUrl]);

  const flushRichContent = useCallback(
    (runTriggers: boolean) => {
      const el = editableRef.current;
      if (!el) return;

      const plain = el.textContent || '';

      // 1. Real-time Markdown prefix triggers (only when not mid-IME composition)
      if (runTriggers) {
        const mdTrigger = detectMarkdownShortcut(plain, block.type);
        if (mdTrigger) {
          onCloseSlash();
          if (mdTrigger.type === 'divider') {
            el.innerHTML = '';
            lastCommittedHtmlRef.current = '';
            emitUpdate({ type: 'divider', content: '' });
            onInsertBelow(index, 'paragraph', '');
            return;
          }
          const safeRemainder = escapeHtml(mdTrigger.remainingText);
          el.innerHTML = safeRemainder;
          lastCommittedHtmlRef.current = safeRemainder;
          emitUpdate({ type: mdTrigger.type, content: safeRemainder });
          placeCaretAtEnd(el);
          return;
        }
      }

      const html = el.innerHTML;
      if (html !== lastCommittedHtmlRef.current) {
        lastCommittedHtmlRef.current = html;
        emitUpdate({ content: html });
      }

      if (!runTriggers) return;

      // 2. Detect [[WikiLink]] trigger before caret
      const beforeCaret = getTextBeforeCaret(el).replace(/\u00A0/g, ' ');
      const wikiMatch = beforeCaret.match(/\[\[([^[\]\n]*)$/);
      if (wikiMatch) {
        onCloseSlash();
        onOpenWikiLink(block.id, wikiMatch[1], getCaretRect(el));
        return;
      }
      onCloseWikiLink();

      // 3. Detect /Slash Command trigger at start of line or after whitespace
      const slashMatch = beforeCaret.match(/(?:^|\s)\/([가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9_-]*)$/);
      if (slashMatch) {
        onOpenSlash(block.id, slashMatch[1], getCaretRect(el));
        return;
      }
      onCloseSlash();
    },
    [block.id, block.type, emitUpdate, index, onCloseSlash, onCloseWikiLink, onInsertBelow, onOpenSlash, onOpenWikiLink]
  );

  const handleRichInput = (e?: React.FormEvent<HTMLDivElement>) => {
    const nativeInput = e?.nativeEvent as InputEvent | undefined;
    const isNativeComposing = Boolean(nativeInput?.isComposing);
    if (isComposingRef.current || isNativeComposing) {
      // Let mobile/desktop Korean IME finish composing natively in DOM with zero React re-renders
      return;
    }
    flushRichContent(true);
  };

  const handleRichBlur = () => {
    isComposingRef.current = false;
    flushRichContent(false);
  };

  const handleRichKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Guard against Korean/CJK IME composition keys (including Android WebView keyCode 229 / 'Process')
    if (isComposingRef.current || e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) {
      return;
    }
    const el = editableRef.current;
    if (!el) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const plain = (el.textContent || '').trim();
      if (
        plain === '' &&
        (block.type === 'bulletList' ||
          block.type === 'numberedList' ||
          block.type === 'todo' ||
          block.type === 'quote')
      ) {
        emitUpdate({ type: 'paragraph', content: '' });
        return;
      }
      const nextType: BlockType =
        block.type === 'bulletList' || block.type === 'numberedList' || block.type === 'todo'
          ? block.type
          : 'paragraph';
      onInsertBelow(index, nextType, '');
      return;
    }

    if (e.key === 'Backspace') {
      const plain = el.textContent || '';
      const hasChip =
        el.querySelectorAll('a, span.sago-cloze, sup.sago-footnote-ref, span.sago-inline-math').length > 0;
      if (plain === '' && !hasChip) {
        e.preventDefault();
        if (block.type !== 'paragraph') {
          emitUpdate({ type: 'paragraph', content: '' });
        } else if (totalBlocks > 1) {
          onDelete(index);
        }
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      const before = getTextBeforeCaret(el);
      if (before.length === 0) {
        e.preventDefault();
        onFocusSibling(index, 'prev');
      }
    } else if (e.key === 'ArrowDown') {
      const before = getTextBeforeCaret(el);
      const total = (el.textContent || '').length;
      if (before.length >= total) {
        e.preventDefault();
        onFocusSibling(index, 'next');
      }
    }
  };

  const handleRichClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    // 1. Toggle GoodNotes inline Cloze tape
    const clozeEl = target.closest('.sago-cloze') as HTMLElement | null;
    if (clozeEl) {
      e.preventDefault();
      e.stopPropagation();
      const nextRevealed = clozeEl.dataset.revealed === 'true' ? 'false' : 'true';
      clozeEl.dataset.revealed = nextRevealed;
      if (editableRef.current) {
        const html = editableRef.current.innerHTML;
        lastCommittedHtmlRef.current = html;
        emitUpdate({ content: html });
      }
      return;
    }

    // 2. Navigate Obsidian [[WikiLink]]
    const wikiEl = target.closest('.sago-wikilink') as HTMLElement | null;
    if (wikiEl) {
      e.preventDefault();
      e.stopPropagation();
      const title = wikiEl.dataset.linkTarget || wikiEl.textContent?.replace(/^\[\[|\]\]$/g, '') || '';
      if (title) onNavigateWikiLink(title);
      return;
    }

    // 3. Jump to Footnote entry at bottom of note
    const fnEl = target.closest('.sago-footnote-ref') as HTMLElement | null;
    if (fnEl) {
      e.preventDefault();
      e.stopPropagation();
      const fnId = fnEl.dataset.footnoteId;
      if (fnId) onJumpToFootnote(fnId);
      return;
    }

    // 4. Edit existing Inline KaTeX Math formula
    const mathEl = target.closest('.sago-inline-math') as HTMLElement | null;
    if (mathEl) {
      e.preventDefault();
      e.stopPropagation();
      onEditInlineMath(block.id, mathEl, mathEl.dataset.latex || '');
    }
  };

  const handleImageUpload = async (file: File) => {
    const asset = await saveNoteAsset(noteId, file, file.name, file.type || 'image/png');
    emitUpdate({
      assetId: asset.id,
      fileName: file.name,
      fileSize: file.size,
      mimeType: asset.mimeType,
      imageWidth: block.imageWidth || 100,
    });
    pushToast(`이미지 '${file.name}'이(가) 로컬 DB에 저장되었습니다.`, 'success');
  };

  const handleGeneralFileUpload = async (file: File) => {
    const asset = await saveNoteAsset(noteId, file, file.name, file.type || 'application/octet-stream');
    emitUpdate({
      assetId: asset.id,
      fileName: file.name,
      fileSize: file.size,
      mimeType: asset.mimeType,
    });
    pushToast(`파일 '${file.name}'이(가) 첨부되었습니다 (.sago 포함).`, 'success');
  };

  const textStyleClass: Record<string, string> = {
    paragraph: 'text-[15.5px] leading-7 text-[var(--text-primary)]',
    heading1: 'text-2xl sm:text-[26px] font-bold tracking-tight leading-snug pt-3 pb-1 text-[var(--text-primary)]',
    heading2: 'text-xl font-bold tracking-tight leading-snug pt-2.5 pb-0.5 text-[var(--text-primary)]',
    heading3: 'text-lg font-semibold leading-snug pt-1.5 text-[var(--text-primary)]',
    bulletList: 'text-[15.5px] leading-7 text-[var(--text-primary)]',
    numberedList: 'text-[15.5px] leading-7 text-[var(--text-primary)]',
    todo: `text-[15.5px] leading-7 ${
      block.checked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
    }`,
    quote: 'text-[15px] leading-7 italic text-[var(--text-secondary)]',
    callout: 'text-[14.5px] leading-6 text-[var(--text-primary)]',
    toggle: 'text-[15.5px] font-medium leading-7 text-[var(--text-primary)]',
  };

  const placeholderMap: Record<string, string> = {
    paragraph: "'/' 빠른 입력(표·수식·각주 등), '[[' 노트 연결...",
    heading1: '대제목 (H1)',
    heading2: '중제목 (H2)',
    heading3: '소제목 (H3)',
    bulletList: '목록 항목...',
    numberedList: '번호 항목...',
    todo: '할 일 입력...',
    quote: '인용문 입력...',
    callout: '강조할 핵심 내용을 입력하세요...',
    toggle: '토글 제목...',
  };

  const handleRichPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    // Allow BlockEditor's image paste handler to handle clipboard images
    const items = e.clipboardData?.items;
    if (items) {
      for (const item of items) {
        if (item.type.startsWith('image/')) return;
      }
    }
    const rawHtml = e.clipboardData?.getData('text/html');
    const rawText = e.clipboardData?.getData('text/plain');
    if (!rawHtml && !rawText) return;

    e.preventDefault();
    const safeHtml = rawHtml ? sanitizeRichHtml(rawHtml) : escapeHtml(rawText || '').replace(/\n/g, '<br>');
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = safeHtml;
      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      while (temp.firstChild) {
        lastNode = frag.appendChild(temp.firstChild);
      }
      range.insertNode(frag);
      if (lastNode) {
        const after = document.createRange();
        after.setStartAfter(lastNode);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
    }
    handleRichInput();
  };

  const renderEditable = (extraClass = '') => (
    <div
      ref={editableRef}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholderMap[block.type] || '내용 입력...'}
      onInput={handleRichInput}
      onBlur={handleRichBlur}
      onPaste={handleRichPaste}
      onKeyDown={handleRichKeyDown}
      onClick={handleRichClick}
      onMouseUp={onSelectionChange}
      onKeyUp={(e) => {
        if (!isComposingRef.current && !e.nativeEvent.isComposing) {
          onSelectionChange();
        }
      }}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={() => {
        isComposingRef.current = false;
        flushRichContent(true);
      }}
      className={`min-h-[1.75rem] w-full outline-none break-words ${textStyleClass[block.type] || ''} ${extraClass}`}
    />
  );

  const renderBlockContent = () => {
    switch (block.type) {
      case 'divider':
        return (
          <div className="py-3">
            <hr className="border-t border-[var(--border-strong)]" />
          </div>
        );

      case 'math':
        return <MathBlock block={block} onChange={emitUpdate} />;

      case 'pdf':
        return (
          <Suspense
            fallback={
              <div className="my-2 flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-8 text-xs text-[var(--text-muted)]">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)]" />
                <span>PDF 필기 엔진을 불러오는 중...</span>
              </div>
            }
          >
            <PdfAnnotatorBlock noteId={noteId} block={block} onChange={emitUpdate} />
          </Suspense>
        );

      case 'sketch':
        return <SketchBlock block={block} onChange={emitUpdate} />;

      case 'bulletList':
        return (
          <div className="flex items-start gap-2.5 pl-1">
            <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
            <div className="min-w-0 flex-1">{renderEditable()}</div>
          </div>
        );

      case 'numberedList':
        return (
          <div className="flex items-start gap-2 pl-1">
            <span className="mt-[2px] min-w-[1.4rem] text-sm font-semibold text-[var(--accent-primary)] select-none">
              {numberedIndex}.
            </span>
            <div className="min-w-0 flex-1">{renderEditable()}</div>
          </div>
        );

      case 'todo':
        return (
          <div className="flex items-start gap-2.5 pl-0.5">
            <button
              type="button"
              onClick={() => emitUpdate({ checked: !block.checked })}
              aria-label="체크박스 토글"
              className={`mt-[5px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border transition-colors ${
                block.checked
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]'
              }`}
            >
              {block.checked && <Check className="h-3 w-3 stroke-[3]" />}
            </button>
            <div className="min-w-0 flex-1">{renderEditable()}</div>
          </div>
        );

      case 'quote':
        return (
          <div className="my-1.5 border-l-[3px] border-[var(--accent-primary)] bg-[var(--bg-sidebar)]/55 pl-4 pr-3 py-2 rounded-r-lg">
            {renderEditable()}
          </div>
        );

      case 'callout': {
        const tone = block.calloutTone || 'info';
        return (
          <div className={`my-2 flex items-start gap-3 rounded-xl border px-4 py-3 ${CALLOUT_TONES[tone]}`}>
            <button
              type="button"
              onClick={() => {
                const idx = CALLOUT_EMOJIS.indexOf(block.calloutEmoji || '💡');
                const nextEmoji = CALLOUT_EMOJIS[(idx + 1) % CALLOUT_EMOJIS.length];
                const tones: CalloutTone[] = ['info', 'tip', 'warn', 'study'];
                const nextTone = tones[(tones.indexOf(tone) + 1) % tones.length];
                emitUpdate({ calloutEmoji: nextEmoji, calloutTone: nextTone });
              }}
              title="아이콘·강조 색상 변경"
              className="mt-0.5 text-lg leading-none hover:scale-110 transition-transform select-none"
            >
              {block.calloutEmoji || '💡'}
            </button>
            <div className="min-w-0 flex-1">{renderEditable()}</div>
          </div>
        );
      }

      case 'toggle':
        return (
          <div className="my-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-3 py-2">
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => emitUpdate({ isOpen: !block.isOpen })}
                className="mt-1 rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                {block.isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              <div className="min-w-0 flex-1">{renderEditable()}</div>
            </div>
            {block.isOpen && (
              <div className="mt-2 ml-6 border-l-2 border-[var(--border-subtle)] pl-3">
                <div
                  ref={toggleBodyRef}
                  contentEditable
                  suppressContentEditableWarning
                  data-placeholder="접혀 있을 세부 내용을 입력하세요..."
                  onCompositionStart={() => {
                    isToggleComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    isToggleComposingRef.current = false;
                    emitUpdate({ toggleBody: e.currentTarget.innerHTML });
                  }}
                  onInput={(e) => {
                    const nativeInput = e.nativeEvent as InputEvent;
                    if (isToggleComposingRef.current || nativeInput?.isComposing) return;
                    emitUpdate({ toggleBody: e.currentTarget.innerHTML });
                  }}
                  onBlur={(e) => {
                    isToggleComposingRef.current = false;
                    emitUpdate({ toggleBody: e.currentTarget.innerHTML });
                  }}
                  className="min-h-[1.5rem] text-sm leading-6 text-[var(--text-secondary)] outline-none"
                />
              </div>
            )}
          </div>
        );

      case 'code':
        return (
          <div className="my-2 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#1A1A18] text-[#EAE7DF]">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-xs">
              <select
                value={block.language || 'typescript'}
                onChange={(e) => emitUpdate({ language: e.target.value })}
                className="bg-transparent text-xs text-[#B8B3A7] outline-none cursor-pointer"
              >
                <option value="typescript" className="bg-[#1A1A18]">TypeScript</option>
                <option value="javascript" className="bg-[#1A1A18]">JavaScript</option>
                <option value="python" className="bg-[#1A1A18]">Python</option>
                <option value="sql" className="bg-[#1A1A18]">SQL</option>
                <option value="bash" className="bg-[#1A1A18]">Bash</option>
                <option value="markdown" className="bg-[#1A1A18]">Markdown</option>
                <option value="json" className="bg-[#1A1A18]">JSON</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(block.content || '').catch(() => undefined);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1500);
                }}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[#B8B3A7] hover:bg-white/10 hover:text-white"
              >
                {copiedCode ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedCode ? '복사됨' : '복사'}
              </button>
            </div>
            <textarea
              value={block.content || ''}
              onChange={(e) => emitUpdate({ content: e.target.value })}
              rows={Math.max(3, (block.content || '').split('\n').length)}
              spellCheck={false}
              placeholder="// 코드를 입력하세요..."
              style={{ fontFamily: 'var(--font-mono)' }}
              className="w-full resize-y bg-transparent p-3.5 text-[13px] leading-6 text-[#EAE7DF] outline-none"
            />
          </div>
        );

      case 'table':
        return <TableBlock block={block} onChange={emitUpdate} />;

      case 'audio':
        return <AudioBlock noteId={noteId} block={block} onChange={emitUpdate} />;

      case 'quiz':
        return <QuizBlock block={block} onChange={emitUpdate} />;

      case 'clozeBlock': {
        const revealed = Boolean(block.clozeRevealed);
        return (
          <div className="my-2 rounded-xl border border-[var(--accent-study)]/35 bg-[var(--bg-surface)] overflow-hidden">
            <div className="flex items-center justify-between bg-[var(--accent-study-soft)] px-3.5 py-2">
              <input
                type="text"
                value={block.clozeTitle || ''}
                onChange={(e) => emitUpdate({ clozeTitle: e.target.value })}
                placeholder="암기 영역 제목..."
                className="bg-transparent text-xs font-semibold text-[var(--accent-study)] outline-none flex-1"
              />
              <button
                type="button"
                onClick={() => emitUpdate({ clozeRevealed: !revealed })}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
              >
                {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {revealed ? '테이프 덮기' : '테이프 열기'}
              </button>
            </div>
            <div
              onClick={() => {
                if (!revealed) emitUpdate({ clozeRevealed: true });
              }}
              className={`relative p-3.5 transition-all ${!revealed ? 'cursor-pointer' : ''}`}
            >
              <textarea
                rows={2}
                value={block.content || ''}
                onChange={(e) => emitUpdate({ content: e.target.value })}
                placeholder="가려둘 핵심 암기 내용을 입력하세요..."
                className={`w-full resize-none bg-transparent text-sm leading-6 outline-none transition-all ${
                  revealed ? 'text-[var(--text-primary)]' : 'blur-md select-none pointer-events-none opacity-40'
                }`}
              />
              {!revealed && (
                <div className="absolute inset-0 flex items-center justify-center bg-[repeating-linear-gradient(-45deg,rgba(200,90,23,0.18),rgba(200,90,23,0.18)_10px,rgba(200,90,23,0.08)_10px,rgba(200,90,23,0.08)_20px)]">
                  <span className="rounded-full bg-[var(--accent-study)] px-3 py-1 text-xs font-semibold text-white shadow-sm">
                    탭하여 가리기 테이프 확인
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'image':
        return (
          <div className="my-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file);
                e.target.value = '';
              }}
            />
            {assetUrl ? (
              <div className="space-y-2">
                <div className="flex justify-center">
                  <img
                    src={assetUrl}
                    alt={block.caption || block.fileName || '첨부 이미지'}
                    style={{ width: `${block.imageWidth || 100}%` }}
                    className="max-h-[480px] rounded-lg object-contain border border-[var(--border-subtle)]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <input
                    type="text"
                    value={block.caption || ''}
                    onChange={(e) => emitUpdate({ caption: e.target.value })}
                    placeholder="이미지 설명(캡션) 입력..."
                    className="min-w-0 flex-1 bg-transparent text-[var(--text-secondary)] outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-[11px]">크기 {block.imageWidth || 100}%</span>
                    <input
                      type="range"
                      min={30}
                      max={100}
                      value={block.imageWidth || 100}
                      onChange={(e) => emitUpdate({ imageWidth: Number(e.target.value) })}
                      className="w-20 accent-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="rounded border border-[var(--border-subtle)] px-2 py-0.5 hover:bg-[var(--bg-hover)]"
                    >
                      교체
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] py-8 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 transition-colors"
              >
                <ImagePlus className="h-6 w-6 text-[var(--accent-primary)]" />
                <span className="font-medium">클릭하여 이미지 선택 (PNG, JPG, WebP)</span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  원본 파일이 IndexedDB와 .sago에 함께 저장됩니다
                </span>
              </button>
            )}
          </div>
        );

      case 'file':
        return (
          <div className="my-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleGeneralFileUpload(f);
                e.target.value = '';
              }}
            />
            {block.assetId ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate text-[var(--text-primary)]">
                      {block.fileName || '첨부 파일'}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {block.fileSize ? formatFileSize(block.fileSize) : ''} · {block.mimeType || 'binary'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {block.assetId && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!block.assetId) return;
                        const blob = await getAssetBlob(block.assetId);
                        if (!blob) {
                          pushToast('첨부 파일 원본을 찾을 수 없습니다.', 'error');
                          return;
                        }
                        const res = await saveNamedBlobDirect(blob, block.fileName || 'attachment');
                        if (!res.cancelled) {
                          pushToast(`첨부 파일 저장 완료: ${res.folderPathLabel}`, 'success');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" /> 다운로드
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                  >
                    변경
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] py-4 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50"
              >
                <Upload className="h-4 w-4 text-[var(--accent-primary)]" />
                PDF, 문서, 압축 파일 등 일반 파일 첨부하기
              </button>
            )}
          </div>
        );

      case 'timestamp':
        return (
          <div className="my-1.5 inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-1.5 text-xs font-mono text-[var(--text-secondary)]">
            <CalendarClock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>{block.timestampValue || formatDateTimeStamp()}</span>
            <button
              type="button"
              onClick={() => emitUpdate({ timestampValue: formatDateTimeStamp() })}
              title="현재 시각으로 갱신"
              className="rounded p-0.5 hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        );

      case 'bookmark':
        return (
          <div className="my-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 hover:border-[var(--accent-primary)]/45 transition-colors">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                <Bookmark className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <input
                  type="text"
                  value={block.bookmarkTitle || ''}
                  onChange={(e) => emitUpdate({ bookmarkTitle: e.target.value })}
                  placeholder="웹 북마크 제목..."
                  className="w-full bg-transparent text-sm font-semibold text-[var(--text-primary)] outline-none"
                />
                <input
                  type="text"
                  value={block.bookmarkDescription || ''}
                  onChange={(e) => emitUpdate({ bookmarkDescription: e.target.value })}
                  placeholder="간단한 메모 또는 요약..."
                  className="w-full bg-transparent text-xs text-[var(--text-secondary)] outline-none"
                />
                <div className="flex items-center gap-2 pt-0.5">
                  <input
                    type="url"
                    value={block.bookmarkUrl || ''}
                    onChange={(e) => emitUpdate({ bookmarkUrl: e.target.value })}
                    placeholder="https://example.com"
                    className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-[var(--accent-primary)] outline-none"
                  />
                  {block.bookmarkUrl && /^https?:\/\//i.test(block.bookmarkUrl) && (
                    <button
                      type="button"
                      onClick={() => openExternalUrl(block.bookmarkUrl!)}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
                    >
                      열기 <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );

      default:
        return renderEditable();
    }
  };

  return (
    <div
      id={`block-${block.id}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = e.currentTarget.getBoundingClientRect();
        const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        onDragOverBlock?.(index, pos);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        onDropOnBlock?.(index, pos);
      }}
      className={`group relative flex items-start gap-1 py-0.5 rounded-lg hover:bg-[var(--bg-hover)]/25 transition-all ${
        isDragging ? 'opacity-45 bg-[var(--accent-soft)]/35' : ''
      }`}
    >
      {/* Visual Drag-and-Drop Insertion Bar */}
      {dropIndicator === 'before' && (
        <div className="pointer-events-none absolute -top-0.5 left-10 right-2 z-20 h-0.5 rounded-full bg-[var(--accent-primary)] shadow-xs" />
      )}
      {dropIndicator === 'after' && (
        <div className="pointer-events-none absolute -bottom-0.5 left-10 right-2 z-20 h-0.5 rounded-full bg-[var(--accent-primary)] shadow-xs" />
      )}

      {/* Left quick gutter controls + Drag-and-Drop Grip */}
      <div className="hidden sm:flex w-13 shrink-0 items-center justify-end gap-0.5 pt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity select-none">
        <button
          type="button"
          onClick={() => onInsertBelow(index, 'paragraph', '')}
          title="아래에 새 블록 추가"
          className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', block.id);
            onDragStartBlock?.(index);
          }}
          onDragEnd={() => onDragEndBlock?.()}
          title="드래그하여 블록 순서 이동"
          aria-label="블록 순서 드래그 이동"
          className="cursor-grab active:cursor-grabbing rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </div>
        <div className="flex flex-col">
          {index > 0 && (
            <button
              type="button"
              onClick={() => onMove(index, 'up')}
              title="위로 이동"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ArrowUp className="h-2.5 w-2.5" />
            </button>
          )}
          {index < totalBlocks - 1 && (
            <button
              type="button"
              onClick={() => onMove(index, 'down')}
              title="아래로 이동"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ArrowDown className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Block Content */}
      <div className="min-w-0 flex-1 pr-6">{renderBlockContent()}</div>

      {/* Delete block button */}
      {totalBlocks > 1 && (
        <button
          type="button"
          onClick={() => onDelete(index)}
          title="블록 삭제"
          className="absolute right-0.5 top-1 rounded p-1 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-500 transition-all"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});
