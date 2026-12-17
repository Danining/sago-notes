import { ArrowUpRight, CornerDownLeft, Hash, Link2, Plus, Superscript, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEmptyBlock, useAppStore } from '../store/useAppStore';
import type { BlockType, Note, NoteBlock, NoteFootnote } from '../types/note';
import { createId, formatRelativeTime } from '../utils/id';
import {
  buildFootnoteRefHtml,
  buildInlineMathHtml,
  buildWikiLinkHtml,
  htmlToPlainText,
  renderKatexHtml,
  stripTriggerFromHtml,
} from '../utils/markdownParser';
import { createTemplateBlocks, type StudyTemplateId } from '../utils/studyTemplates';
import { BlockItem } from './BlockItem';
import { FloatingFormatToolbar } from './FloatingFormatToolbar';
import { InlineMathModal } from './InlineMathModal';
import { SlashCommandMenu, type SlashActionType } from './SlashCommandMenu';
import { WikiLinkPopup } from './WikiLinkPopup';

const NOTE_EMOJIS = ['📘', '⚙️', '📝', '🧠', '📈', '🗂️', '⚡', '🔬', '🎨', '📚', '💡', '🎯'];

const STRUCTURED_BLOCK_TYPES = new Set<BlockType>([
  'divider',
  'table',
  'code',
  'math',
  'pdf',
  'sketch',
  'image',
  'audio',
  'file',
  'timestamp',
  'bookmark',
  'quiz',
  'clozeBlock',
]);

interface BlockEditorProps {
  note: Note;
  onQuickActionReady?: (api: { insertBlock: (type: BlockType) => void }) => void;
}

export function BlockEditor({ note, onQuickActionReady }: BlockEditorProps) {
  const editorSyncVersion = useAppStore((s) => s.editorSyncVersion);
  const updateNoteTitle = useAppStore((s) => s.updateNoteTitle);
  const updateNoteIcon = useAppStore((s) => s.updateNoteIcon);
  const updateNoteBlocks = useAppStore((s) => s.updateNoteBlocks);
  const addManualTag = useAppStore((s) => s.addManualTag);
  const removeTag = useAppStore((s) => s.removeTag);
  const updateNoteFootnotes = useAppStore((s) => s.updateNoteFootnotes);
  const deleteNoteFootnote = useAppStore((s) => s.deleteNoteFootnote);
  const saveNoteAsset = useAppStore((s) => s.saveNoteAsset);
  const openOrCreateNoteByTitle = useAppStore((s) => s.openOrCreateNoteByTitle);
  const setActiveNote = useAppStore((s) => s.setActiveNote);
  const getBacklinksForNote = useAppStore((s) => s.getBacklinksForNote);
  const pushToast = useAppStore((s) => s.pushToast);

  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [localSyncToken, setLocalSyncToken] = useState(0);
  const [tagDraft, setTagDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; position: 'before' | 'after' } | null>(null);
  const [titleDraft, setTitleDraft] = useState<{ noteId: string; value: string } | null>(null);
  const isTitleComposingRef = useRef(false);

  // Slash command popup state
  const [slashState, setSlashState] = useState<{
    blockId: string;
    query: string;
    rect: DOMRect;
  } | null>(null);

  // Wiki-link popup state
  const [wikiState, setWikiState] = useState<{
    blockId: string;
    query: string;
    rect: DOMRect;
  } | null>(null);

  // Inline Math insert/edit modal state
  const [inlineMathState, setInlineMathState] = useState<{
    blockId: string;
    initialLatex: string;
  } | null>(null);
  const inlineMathTargetSpanRef = useRef<HTMLElement | null>(null);

  // Floating rich-text selection toolbar state
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null);

  const editableRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const footnoteInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const editorWrapperRef = useRef<HTMLDivElement | null>(null);
  const draggedIdxRef = useRef<number | null>(null);

  const noteId = note.id;
  const displayedTitle = titleDraft?.noteId === noteId ? titleDraft.value : note.title;

  // Combine store-wide DOM sync version (tag/footnote/study mutations) + local slash/wikilink syncs
  const effectiveSyncToken = localSyncToken + editorSyncVersion * 1000;

  // Hide floating selection toolbar cleanly whenever selection collapses or moves outside editor
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionRect(null);
        return;
      }
      if (sel.anchorNode && !editorWrapperRef.current?.contains(sel.anchorNode)) {
        setSelectionRect(null);
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  const registerEditableRef = useCallback((blockId: string, el: HTMLDivElement | null) => {
    if (el) editableRefs.current.set(blockId, el);
    else editableRefs.current.delete(blockId);
  }, []);

  // All block mutation handlers read latest note blocks from store directly so callbacks stay
  // 100% referentially stable (zero stale closures with React.memo(BlockItem)).
  const updateBlock = useCallback(
    (blockId: string, patch: Partial<NoteBlock>) => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote) return;
      const next = latestNote.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b));
      updateNoteBlocks(noteId, next);
    },
    [noteId, updateNoteBlocks]
  );

  const insertBlockAt = useCallback(
    (afterIndex: number, type: BlockType = 'paragraph', content = '') => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote) return;
      const newBlock = createEmptyBlock(type, content);
      const next = [...latestNote.blocks];
      next.splice(afterIndex + 1, 0, newBlock);
      updateNoteBlocks(noteId, next, true);
      setFocusedBlockId(newBlock.id);
    },
    [noteId, updateNoteBlocks]
  );

  const deleteBlockAt = useCallback(
    (index: number) => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote || latestNote.blocks.length <= 1) return;
      const prev = latestNote.blocks[Math.max(0, index - 1)];
      const next = latestNote.blocks.filter((_, idx) => idx !== index);
      updateNoteBlocks(noteId, next, true);
      if (prev) setFocusedBlockId(prev.id);
    },
    [noteId, updateNoteBlocks]
  );

  const moveBlock = useCallback(
    (index: number, direction: 'up' | 'down') => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote) return;
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= latestNote.blocks.length) return;
      const next = [...latestNote.blocks];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      updateNoteBlocks(noteId, next, true);
    },
    [noteId, updateNoteBlocks]
  );

  const reorderBlock = useCallback(
    (fromIndex: number, targetIndex: number, position: 'before' | 'after') => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote || fromIndex < 0 || fromIndex >= latestNote.blocks.length) return;
      const next = [...latestNote.blocks];
      const [moved] = next.splice(fromIndex, 1);
      let insertAt = position === 'after' ? targetIndex + 1 : targetIndex;
      if (fromIndex < insertAt) {
        insertAt -= 1;
      }
      if (insertAt === fromIndex) return;
      next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, moved);
      updateNoteBlocks(noteId, next, true);
      setLocalSyncToken((t) => t + 1);
    },
    [noteId, updateNoteBlocks]
  );

  const handleFocusHandled = useCallback(() => setFocusedBlockId(null), []);

  const handleDragStartBlock = useCallback((fromIdx: number) => {
    draggedIdxRef.current = fromIdx;
    setDraggedIdx(fromIdx);
    setDropTarget(null);
  }, []);

  const handleDragOverBlock = useCallback((overIdx: number, position: 'before' | 'after') => {
    const currentDragged = draggedIdxRef.current;
    if (currentDragged === null || currentDragged === overIdx) {
      setDropTarget(null);
      return;
    }
    setDropTarget((prev) =>
      prev?.index === overIdx && prev.position === position ? prev : { index: overIdx, position }
    );
  }, []);

  const handleDropOnBlock = useCallback(
    (targetIdx: number, position: 'before' | 'after') => {
      const currentDragged = draggedIdxRef.current;
      if (currentDragged !== null && currentDragged !== targetIdx) {
        reorderBlock(currentDragged, targetIdx, position);
      }
      draggedIdxRef.current = null;
      setDraggedIdx(null);
      setDropTarget(null);
    },
    [reorderBlock]
  );

  const handleDragEndBlock = useCallback(() => {
    draggedIdxRef.current = null;
    setDraggedIdx(null);
    setDropTarget(null);
  }, []);

  const handleOpenSlash = useCallback((blockId: string, query: string, rect: DOMRect) => {
    setSlashState({ blockId, query, rect });
  }, []);

  const handleCloseSlash = useCallback(() => setSlashState(null), []);

  const handleOpenWikiLink = useCallback((blockId: string, query: string, rect: DOMRect) => {
    setWikiState({ blockId, query, rect });
  }, []);

  const handleCloseWikiLink = useCallback(() => setWikiState(null), []);

  const handleNavigateWikiLink = useCallback(
    (title: string) => {
      openOrCreateNoteByTitle(title).catch(() => undefined);
    },
    [openOrCreateNoteByTitle]
  );

  const handleEditInlineMath = useCallback(
    (blockId: string, targetSpan: HTMLElement, currentLatex: string) => {
      inlineMathTargetSpanRef.current = targetSpan;
      setInlineMathState({ blockId, initialLatex: currentLatex });
    },
    []
  );

  const handleFocusSibling = useCallback(
    (index: number, dir: 'prev' | 'next') => {
      const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
      if (!latestNote) return;
      const targetIdx = dir === 'prev' ? index - 1 : index + 1;
      if (targetIdx >= 0 && targetIdx < latestNote.blocks.length) {
        setFocusedBlockId(latestNote.blocks[targetIdx].id);
      }
    },
    [noteId]
  );

  // Expose quick insert API for Mobile Quick Toolbar
  useEffect(() => {
    onQuickActionReady?.({
      insertBlock: (type: BlockType) => {
        const latestNote = useAppStore.getState().notes.find((n) => n.id === noteId);
        const lastIdx = latestNote ? latestNote.blocks.length - 1 : 0;
        insertBlockAt(lastIdx, type);
      },
    });
  }, [insertBlockAt, noteId, onQuickActionReady]);

  const pulseElement = (el: HTMLElement | null) => {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('sago-pulse-target');
    void el.offsetWidth;
    el.classList.add('sago-pulse-target');
    setTimeout(() => el.classList.remove('sago-pulse-target'), 1200);
  };

  const jumpToFootnote = useCallback((footnoteId: string) => {
    const row = document.getElementById(`footnote-${footnoteId}`);
    pulseElement(row);
    const input = footnoteInputRefs.current.get(footnoteId);
    if (input) {
      setTimeout(() => input.focus(), 250);
    }
  }, []);

  const jumpBackToFootnoteRef = useCallback((footnoteId: string) => {
    const refEl = editorWrapperRef.current?.querySelector(
      `.sago-footnote-ref[data-footnote-id="${CSS.escape(footnoteId)}"]`
    ) as HTMLElement | null;
    pulseElement(refEl);
  }, []);

  /**
   * Bulletproof Slash Command Handler:
   * Reads live DOM innerHTML, strips the `/query` trigger completely (even with `<br>`, `&nbsp;`,
   * Korean IME, or mid-line positions), updates DOM immediately, and cleanly transforms or inserts
   * the selected block, footnote, or inline KaTeX formula with zero leftover `/`.
   */
  const handleSelectSlashCommand = useCallback(
    (action: SlashActionType) => {
      if (!slashState) return;
      const { blockId, query } = slashState;
      const blockIdx = note.blocks.findIndex((b) => b.id === blockId);
      if (blockIdx === -1) {
        setSlashState(null);
        return;
      }

      const currentBlock = note.blocks[blockIdx];
      const liveEl = editableRefs.current.get(blockId);
      const rawHtml = liveEl ? liveEl.innerHTML : currentBlock.content;

      // Strip `/query` cleanly (and defensively strip any trailing `/token` if IME updated mid-click)
      let cleanedHtml = stripTriggerFromHtml(rawHtml, '/', query);
      if (cleanedHtml === rawHtml) {
        const trailingTokenMatch = htmlToPlainText(rawHtml).match(/\/([가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9_-]*)$/);
        if (trailingTokenMatch) {
          cleanedHtml = stripTriggerFromHtml(rawHtml, '/', trailingTokenMatch[1]);
        }
      }

      // Immediately reflect clean HTML into live DOM so `/` vanishes with zero delay
      if (liveEl) {
        liveEl.innerHTML = cleanedHtml;
      }

      setSlashState(null);

      // Special Action 1: Footnote insertion ([n] + footer entry)
      if (action === 'footnote') {
        const currentFootnotes = note.footnotes || [];
        const newFn: NoteFootnote = {
          id: createId('fn'),
          content: '',
          createdAt: Date.now(),
        };
        const nextNum = currentFootnotes.length + 1;
        const refChip = buildFootnoteRefHtml(newFn.id, nextNum);
        const withFootnoteHtml = `${cleanedHtml}${refChip}`;
        if (liveEl) liveEl.innerHTML = withFootnoteHtml;

        const nextBlocks = note.blocks.map((b, i) =>
          i === blockIdx ? { ...b, content: withFootnoteHtml } : b
        );
        const nextFootnotes = [...currentFootnotes, newFn];
        updateNoteFootnotes(note.id, nextFootnotes, nextBlocks);
        setLocalSyncToken((t) => t + 1);
        pushToast(`각주 [${nextNum}]을 삽입했습니다. 하단에서 각주 설명을 입력하세요.`, 'success');
        setTimeout(() => jumpToFootnote(newFn.id), 120);
        return;
      }

      // Special Action 2: Inline KaTeX Math insertion
      if (action === 'inlineMath') {
        const nextBlocks = note.blocks.map((b, i) =>
          i === blockIdx ? { ...b, content: cleanedHtml } : b
        );
        updateNoteBlocks(note.id, nextBlocks);
        setLocalSyncToken((t) => t + 1);
        setInlineMathState({ blockId, initialLatex: 'a^2 + b^2 = c^2' });
        return;
      }

      // Special Action 3: Study Templates (/템플릿, /코넬, /오답, /강의, /논문)
      if (action.startsWith('template:')) {
        const templateId = action.replace('template:', '') as StudyTemplateId;
        const tplBlocks = createTemplateBlocks(templateId);
        const plainLeft = htmlToPlainText(cleanedHtml);
        const nextBlocks = [...note.blocks];
        if (!plainLeft) {
          nextBlocks.splice(blockIdx, 1, ...tplBlocks);
        } else {
          nextBlocks[blockIdx] = { ...currentBlock, content: cleanedHtml };
          nextBlocks.splice(blockIdx + 1, 0, ...tplBlocks);
        }
        updateNoteBlocks(note.id, nextBlocks, true);
        setLocalSyncToken((t) => t + 1);
        pushToast(`학습 템플릿 블록(${tplBlocks.length}개)을 삽입했습니다.`, 'success');
        return;
      }

      const blockType = action as BlockType;
      const plainRemaining = htmlToPlainText(cleanedHtml);
      const hasRichChip = /class="sago-(wikilink|cloze|footnote-ref|inline-math)"/.test(cleanedHtml);
      const isEffectivelyEmpty = !plainRemaining && !hasRichChip;

      // Structured non-rich-text blocks (table, code, math, divider, media, quiz, etc.)
      if (STRUCTURED_BLOCK_TYPES.has(blockType)) {
        if (isEffectivelyEmpty) {
          const template = createEmptyBlock(blockType, '');
          const merged: NoteBlock = { ...template, id: currentBlock.id };
          const next = note.blocks.map((b, i) => (i === blockIdx ? merged : b));
          if (blockType === 'divider') {
            const after = createEmptyBlock('paragraph', '');
            next.splice(blockIdx + 1, 0, after);
            updateNoteBlocks(note.id, next);
            setLocalSyncToken((t) => t + 1);
            setFocusedBlockId(after.id);
            return;
          }
          updateNoteBlocks(note.id, next);
          setLocalSyncToken((t) => t + 1);
          return;
        }

        // Preserve user's preceding text (with `/` stripped) and insert structured block right below
        const next = note.blocks.map((b, i) => (i === blockIdx ? { ...b, content: cleanedHtml } : b));
        const inserted = createEmptyBlock(blockType, '');
        next.splice(blockIdx + 1, 0, inserted);
        updateNoteBlocks(note.id, next);
        setLocalSyncToken((t) => t + 1);
        return;
      }

      // Rich-text block conversion (heading, bulletList, numberedList, todo, quote, callout, toggle, paragraph)
      const template = createEmptyBlock(blockType, cleanedHtml);
      const merged: NoteBlock = {
        ...template,
        id: currentBlock.id,
        content: cleanedHtml,
      };
      const next = note.blocks.map((b, i) => (i === blockIdx ? merged : b));
      updateNoteBlocks(note.id, next);
      setLocalSyncToken((t) => t + 1);
      setFocusedBlockId(merged.id);
    },
    [jumpToFootnote, note.blocks, note.footnotes, note.id, pushToast, slashState, updateNoteBlocks, updateNoteFootnotes]
  );

  const handleConfirmInlineMath = useCallback(
    (latex: string) => {
      if (!inlineMathState) return;
      const { blockId } = inlineMathState;
      const editTargetSpan = inlineMathTargetSpanRef.current;
      const liveEl = editableRefs.current.get(blockId);

      if (editTargetSpan && liveEl && liveEl.contains(editTargetSpan)) {
        const { html } = renderKatexHtml(latex, false);
        editTargetSpan.dataset.latex = latex;
        editTargetSpan.innerHTML = html;
        updateBlock(blockId, { content: liveEl.innerHTML });
      } else {
        const block = note.blocks.find((b) => b.id === blockId);
        if (block) {
          const baseHtml = liveEl ? liveEl.innerHTML : block.content;
          const nextHtml = `${baseHtml}${buildInlineMathHtml(latex)}`;
          if (liveEl) liveEl.innerHTML = nextHtml;
          updateBlock(blockId, { content: nextHtml });
        }
      }
      inlineMathTargetSpanRef.current = null;
      setLocalSyncToken((t) => t + 1);
      setInlineMathState(null);
      setFocusedBlockId(blockId);
    },
    [inlineMathState, note.blocks, updateBlock]
  );

  const handleSelectWikiLink = useCallback(
    (targetTitle: string) => {
      if (!wikiState) return;
      const { blockId, query } = wikiState;
      const block = note.blocks.find((b) => b.id === blockId);
      if (!block) {
        setWikiState(null);
        return;
      }

      const liveEl = editableRefs.current.get(blockId);
      const rawHtml = liveEl ? liveEl.innerHTML : block.content;
      const cleanedHtml = stripTriggerFromHtml(rawHtml, '[[', query);
      const finalHtml = `${cleanedHtml}${buildWikiLinkHtml(targetTitle)}`;

      if (liveEl) liveEl.innerHTML = finalHtml;
      updateBlock(blockId, { content: finalHtml });
      setLocalSyncToken((t) => t + 1);
      setWikiState(null);
      setFocusedBlockId(blockId);
    },
    [note.blocks, updateBlock, wikiState]
  );

  // Support Ctrl+V pasting screenshots/images directly into the editor
  const handlePasteImage = useCallback(
    async (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          const name = file.name && file.name !== 'image.png' ? file.name : `붙여넣기_${Date.now()}.png`;
          const asset = await saveNoteAsset(note.id, file, name, file.type);
          const imgBlock: NoteBlock = {
            id: createId('blk'),
            type: 'image',
            content: '',
            assetId: asset.id,
            fileName: asset.originalName,
            fileSize: asset.size,
            mimeType: asset.mimeType,
            imageWidth: 90,
          };
          updateNoteBlocks(note.id, [...note.blocks, imgBlock]);
          pushToast('클립보드 이미지를 노트에 바로 삽입했습니다.', 'success');
          return;
        }
      }
    },
    [note.blocks, note.id, pushToast, saveNoteAsset, updateNoteBlocks]
  );

  const checkSelectionToolbar = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      setSelectionRect(null);
      return;
    }
    const anchor = sel.anchorNode;
    if (!anchor || !editorWrapperRef.current?.contains(anchor)) {
      setSelectionRect(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width > 2 && rect.height > 2) {
      setSelectionRect(rect);
    } else {
      setSelectionRect(null);
    }
  }, []);

  const syncAfterToolbarApply = useCallback(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const container =
      node instanceof HTMLElement
        ? node.closest('[id^="block-"]')
        : node?.parentElement?.closest('[id^="block-"]');
    if (container) {
      const blockId = container.id.replace(/^block-/, '');
      const editable = editableRefs.current.get(blockId);
      if (editable) {
        updateBlock(blockId, { content: editable.innerHTML });
      }
    }
    setTimeout(checkSelectionToolbar, 30);
  }, [checkSelectionToolbar, updateBlock]);

  const notesCount = useAppStore((s) => s.notes.length);
  const backlinks = useMemo(
    () => getBacklinksForNote(note.title, note.id),
    // Recompute when note identity/title, note count, or explicit sync version changes (not every single keystroke)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [note.title, note.id, notesCount, editorSyncVersion, getBacklinksForNote]
  );

  const numberedIndices = useMemo(() => {
    let counter = 0;
    return note.blocks.map((b) => {
      if (b.type === 'numberedList') {
        counter += 1;
        return counter;
      }
      counter = 0;
      return 0;
    });
  }, [note.blocks]);

  const footnotes = note.footnotes || [];

  return (
    <div
      ref={editorWrapperRef}
      onPaste={handlePasteImage}
      className="relative mx-auto w-full max-w-3xl px-4 sm:px-10 pt-8 pb-36"
      onClick={() => {
        if (showEmojiPicker) setShowEmojiPicker(false);
      }}
    >
      {/* Note Header: Icon, Title, Metadata, Tags */}
      <div className="mb-6 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-start gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowEmojiPicker((v) => !v);
              }}
              className="mt-1 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl hover:bg-[var(--bg-hover)] transition-colors"
              title="노트 아이콘 변경"
            >
              {note.icon || '📝'}
            </button>
            {showEmojiPicker && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-0 top-13 z-30 grid grid-cols-6 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-xl animate-sago-pop"
              >
                {NOTE_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      updateNoteIcon(note.id, emoji);
                      setShowEmojiPicker(false);
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-lg hover:bg-[var(--bg-hover)]"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="sr-only">{note.title || '제목 없는 노트'}</h1>
            <input
              type="text"
              value={displayedTitle}
              onCompositionStart={() => {
                isTitleComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isTitleComposingRef.current = false;
                const val = e.currentTarget.value;
                setTitleDraft(null);
                updateNoteTitle(note.id, val);
              }}
              onChange={(e) => {
                const val = e.target.value;
                const nativeComposing = Boolean((e.nativeEvent as InputEvent | undefined)?.isComposing);
                if (isTitleComposingRef.current || nativeComposing) {
                  setTitleDraft({ noteId: note.id, value: val });
                  return;
                }
                setTitleDraft(null);
                updateNoteTitle(note.id, val);
              }}
              onBlur={(e) => {
                isTitleComposingRef.current = false;
                const val = e.currentTarget.value;
                if (titleDraft?.noteId === note.id) {
                  setTitleDraft(null);
                  updateNoteTitle(note.id, val);
                }
              }}
              placeholder="노트 제목을 입력하세요..."
              style={{ fontFamily: 'var(--font-serif)' }}
              className="w-full bg-transparent text-[20px] sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>수정: {formatRelativeTime(note.updatedAt)}</span>
              <span className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 text-[11px]">
                블록 {note.blocks.length}개
              </span>
              {footnotes.length > 0 && (
                <span className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 text-[11px]">
                  각주 {footnotes.length}개
                </span>
              )}
              <span className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 text-[11px]">
                벡터 획 {note.strokes.length}개
              </span>
              {note.links.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                  <Link2 className="h-3 w-3" /> 연결 {note.links.length}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Tags Bar: Every tag pill (both manual AND inline #tag) can be deleted cleanly */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          {note.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Hash className="h-3 w-3 text-[var(--accent-primary)]" />
              <span>{tag}</span>
              <button
                type="button"
                aria-label={`${tag} 태그 삭제`}
                onClick={() => removeTag(note.id, tag)}
                className="ml-0.5 rounded-full p-0.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 transition-colors"
                title={`'#${tag}' 태그 삭제 (본문 내 #태그 포함)`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (tagDraft.trim()) {
                addManualTag(note.id, tagDraft);
                setTagDraft('');
              }
            }}
            className="inline-flex items-center"
          >
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="+ #태그 추가"
              className="w-24 rounded-full bg-transparent px-2 py-0.5 text-xs text-[var(--text-secondary)] outline-none placeholder:text-[var(--text-muted)] focus:w-32 focus:bg-[var(--bg-surface)] focus:ring-1 focus:ring-[var(--border-strong)] transition-all"
            />
          </form>
        </div>
      </div>

      {/* Block List */}
      <div className="space-y-1">
        {note.blocks.map((block, idx) => (
          <BlockItem
            key={block.id}
            noteId={note.id}
            block={block}
            index={idx}
            totalBlocks={note.blocks.length}
            numberedIndex={numberedIndices[idx]}
            forceSyncToken={effectiveSyncToken}
            isFocusedTarget={focusedBlockId === block.id}
            isDragging={draggedIdx === idx}
            dropIndicator={dropTarget?.index === idx ? dropTarget.position : null}
            onFocusHandled={handleFocusHandled}
            onUpdate={updateBlock}
            onInsertBelow={insertBlockAt}
            onDelete={deleteBlockAt}
            onMove={moveBlock}
            onDragStartBlock={handleDragStartBlock}
            onDragOverBlock={handleDragOverBlock}
            onDropOnBlock={handleDropOnBlock}
            onDragEndBlock={handleDragEndBlock}
            onOpenSlash={handleOpenSlash}
            onCloseSlash={handleCloseSlash}
            onOpenWikiLink={handleOpenWikiLink}
            onCloseWikiLink={handleCloseWikiLink}
            onNavigateWikiLink={handleNavigateWikiLink}
            onJumpToFootnote={jumpToFootnote}
            onEditInlineMath={handleEditInlineMath}
            onFocusSibling={handleFocusSibling}
            onSelectionChange={checkSelectionToolbar}
            registerEditableRef={registerEditableRef}
          />
        ))}
      </div>

      {/* Quick add block button at bottom */}
      <div className="mt-4 sm:pl-12">
        <button
          type="button"
          onClick={() => insertBlockAt(note.blocks.length - 1, 'paragraph', '')}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
        >
          <Plus className="h-3.5 w-3.5" /> 새 블록 추가 또는 &apos;/&apos; 빠른 입력 사용
        </button>
      </div>

      {/* Academic Footnotes Footer Section */}
      {footnotes.length > 0 && (
        <section className="mt-10 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <Superscript className="h-4 w-4 text-[var(--accent-primary)]" />
              각주 목록 ({footnotes.length})
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">/각주 명령으로 추가</span>
          </div>
          <ol className="space-y-2">
            {footnotes.map((fn, idx) => (
              <li
                key={fn.id}
                id={`footnote-${fn.id}`}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 transition-colors"
              >
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-bold text-[var(--accent-primary)] shrink-0">
                  {idx + 1}
                </span>
                <input
                  ref={(el) => {
                    if (el) footnoteInputRefs.current.set(fn.id, el);
                    else footnoteInputRefs.current.delete(fn.id);
                  }}
                  type="text"
                  value={fn.content}
                  onChange={(e) => {
                    const updated = footnotes.map((item) =>
                      item.id === fn.id ? { ...item, content: e.target.value } : item
                    );
                    updateNoteFootnotes(note.id, updated);
                  }}
                  placeholder={`각주 [${idx + 1}] 설명이나 출처를 입력하세요...`}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="button"
                  onClick={() => jumpBackToFootnoteRef(fn.id)}
                  title="본문 각주 위치로 이동"
                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]"
                >
                  <CornerDownLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteNoteFootnote(note.id, fn.id)}
                  title="각주 및 본문 참조 삭제"
                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Obsidian-style Backlinks Footer */}
      <section className="mt-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            <Link2 className="h-4 w-4 text-[var(--accent-primary)]" />
            이 노트를 참조한 백링크 ({backlinks.length})
          </h2>
          <span className="text-[11px] text-[var(--text-muted)]">[[{note.title}]]</span>
        </div>

        {backlinks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            아직 이 노트를 참조하는 다른 노트가 없습니다. 다른 노트에서{' '}
            <code className="sago-inline-code">[[{note.title}]]</code>를 입력하면 자동으로 연결됩니다.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {backlinks.map((ref) => (
              <button
                key={ref.sourceNoteId}
                type="button"
                onClick={() => setActiveNote(ref.sourceNoteId)}
                className="group flex flex-col items-start rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-left hover:border-[var(--accent-primary)]/50 transition-all"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)] truncate">
                    <span>{ref.sourceIcon}</span>
                    <span className="truncate">{ref.sourceTitle}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent-primary)]" />
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                  {ref.snippet}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Floating Rich Text Formatting Toolbar */}
      {selectionRect && (
        <FloatingFormatToolbar rect={selectionRect} onApplied={syncAfterToolbarApply} />
      )}

      {/* Slash (/) Command Palette */}
      {slashState && (
        <SlashCommandMenu
          query={slashState.query}
          position={{ top: slashState.rect.bottom + 8, left: slashState.rect.left }}
          onSelect={handleSelectSlashCommand}
          onClose={() => setSlashState(null)}
        />
      )}

      {/* WikiLink ([[) Autocomplete */}
      {wikiState && (
        <WikiLinkPopup
          query={wikiState.query}
          notes={useAppStore.getState().notes}
          currentNoteId={note.id}
          position={{ top: wikiState.rect.bottom + 8, left: wikiState.rect.left }}
          onSelect={handleSelectWikiLink}
          onClose={() => setWikiState(null)}
        />
      )}

      {/* Inline KaTeX Math Modal */}
      {inlineMathState && (
        <InlineMathModal
          initialLatex={inlineMathState.initialLatex}
          onConfirm={handleConfirmInlineMath}
          onClose={() => setInlineMathState(null)}
        />
      )}
    </div>
  );
}
