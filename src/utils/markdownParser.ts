import katex from 'katex';
import type { BlockType, NoteBlock, NoteFootnote } from '../types/note';

/** Strip HTML tags cleanly to extract plain searchable text */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Extract all plain text across all blocks of a note for search, tag, and backlink parsing */
export function extractNotePlainText(blocks: NoteBlock[], footnotes?: NoteFootnote[]): string {
  const chunks: string[] = [];
  for (const b of blocks) {
    if (b.content) chunks.push(htmlToPlainText(b.content));
    if (b.toggleBody) chunks.push(htmlToPlainText(b.toggleBody));
    if (b.caption) chunks.push(b.caption);
    if (b.quizQuestion) chunks.push(b.quizQuestion);
    if (b.quizAnswer) chunks.push(b.quizAnswer);
    if (b.clozeTitle) chunks.push(b.clozeTitle);
    if (b.bookmarkTitle) chunks.push(b.bookmarkTitle);
    if (b.mathLatex) chunks.push(b.mathLatex);
    if (b.tableData) {
      for (const row of b.tableData) {
        chunks.push(row.join(' '));
      }
    }
  }
  if (footnotes) {
    for (const fn of footnotes) {
      if (fn.content) chunks.push(fn.content);
    }
  }
  return chunks.join('\n');
}

function stripCodeElements(html: string): string {
  return html
    .replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, ' ')
    .replace(/<span[^>]*class="[^"]*sago-inline-code[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' ');
}

/** Extract inline #tags (supports Korean, English, numbers, underscore, hyphen) while ignoring code & math blocks */
export function extractInlineTags(blocks: NoteBlock[]): string[] {
  const found = new Set<string>();
  const chunks: string[] = [];

  for (const b of blocks) {
    if (b.type === 'code' || b.type === 'math') continue;
    if (b.content) chunks.push(htmlToPlainText(stripCodeElements(b.content)));
    if (b.toggleBody) chunks.push(htmlToPlainText(stripCodeElements(b.toggleBody)));
    if (b.caption) chunks.push(b.caption);
    if (b.quizQuestion) chunks.push(b.quizQuestion);
    if (b.quizAnswer) chunks.push(b.quizAnswer);
    if (b.clozeTitle) chunks.push(b.clozeTitle);
    if (b.bookmarkTitle) chunks.push(b.bookmarkTitle);
    if (b.tableData) {
      for (const row of b.tableData) {
        chunks.push(row.join(' '));
      }
    }
  }

  const text = chunks.join('\n');
  const regex = /(?:^|[\s(])#([가-힣a-zA-Z][가-힣a-zA-Z0-9_-]{0,28})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const tag = match[1];
    if (!/^[0-9a-fA-F]{6}$/.test(tag) && !/^[0-9a-fA-F]{3}$/.test(tag)) {
      found.add(tag);
    }
  }
  return Array.from(found);
}

/**
 * Cleanly remove all occurrences of `#tag` from text blocks (HTML & plain fields)
 * while preserving surrounding formatting and never touching hex color codes.
 */
export function stripHashtagFromBlocks(blocks: NoteBlock[], rawTag: string): NoteBlock[] {
  const tag = rawTag.replace(/^#/, '').trim();
  if (!tag) return blocks;
  const safeTag = escapeRegex(tag);
  // Match `#tag` preceded by start, whitespace, non-breaking space, `>`, or `(`
  // and followed by end, whitespace, `<`, punctuation, or closing bracket
  const pattern = new RegExp(`(^|[\\s\\u00A0>(]|&nbsp;)#${safeTag}(?=$|[\\s\\u00A0<).,!?;:]|&nbsp;)`, 'g');

  const cleanStr = (val?: string): string | undefined => {
    if (!val || !val.includes(`#${tag}`)) return val;
    return val
      .replace(pattern, '$1')
      .replace(/ {2,}/g, ' ')
      .replace(/^\s+(?=<|$)/, '');
  };

  return blocks.map((b) => {
    const nextContent = cleanStr(b.content) ?? b.content;
    const nextToggle = cleanStr(b.toggleBody);
    const nextCaption = cleanStr(b.caption);
    const nextQuizQ = cleanStr(b.quizQuestion);
    const nextQuizA = cleanStr(b.quizAnswer);
    const nextTable = b.tableData
      ? b.tableData.map((row) => row.map((cell) => cleanStr(cell) ?? cell))
      : undefined;

    return {
      ...b,
      content: nextContent,
      toggleBody: nextToggle,
      caption: nextCaption,
      quizQuestion: nextQuizQ,
      quizAnswer: nextQuizA,
      tableData: nextTable,
    };
  });
}

/** Extract all [[WikiLink]] target note titles from blocks */
export function extractWikiLinks(blocks: NoteBlock[]): string[] {
  const found = new Set<string>();
  const regex = /\[\[([^[\]]+)\]\]/g;
  for (const b of blocks) {
    const sources = [
      htmlToPlainText(b.content || ''),
      htmlToPlainText(b.toggleBody || ''),
      b.quizQuestion || '',
      b.quizAnswer || '',
    ];
    for (const src of sources) {
      let match: RegExpExecArray | null;
      while ((match = regex.exec(src)) !== null) {
        const target = match[1].trim();
        if (target) found.add(target);
      }
    }
  }
  return Array.from(found);
}

/** Merge manual tags and extracted inline tags cleanly */
export function mergeNoteTags(manualTags: string[], blocks: NoteBlock[]): string[] {
  const inline = extractInlineTags(blocks);
  return Array.from(
    new Set([...manualTags.map((t) => t.replace(/^#/, '').trim()).filter(Boolean), ...inline])
  );
}

export interface MarkdownTriggerResult {
  type: BlockType;
  remainingText: string;
}

/**
 * Detect real-time markdown prefix triggers typed in a paragraph block.
 * Matches: "# ", "## ", "### ", "- ", "* ", "1. ", "[] ", "[ ] ", "> ", "```", "---"
 */
export function detectMarkdownShortcut(plainText: string, currentType: BlockType): MarkdownTriggerResult | null {
  if (currentType !== 'paragraph') return null;

  const normalized = plainText.replace(/\u00A0/g, ' ');

  if (/^###\s/.test(normalized)) {
    return { type: 'heading3', remainingText: normalized.replace(/^###\s/, '') };
  }
  if (/^##\s/.test(normalized)) {
    return { type: 'heading2', remainingText: normalized.replace(/^##\s/, '') };
  }
  if (/^#\s/.test(normalized)) {
    return { type: 'heading1', remainingText: normalized.replace(/^#\s/, '') };
  }
  if (/^[-*]\s/.test(normalized)) {
    return { type: 'bulletList', remainingText: normalized.replace(/^[-*]\s/, '') };
  }
  if (/^1\.\s/.test(normalized)) {
    return { type: 'numberedList', remainingText: normalized.replace(/^1\.\s/, '') };
  }
  if (/^(\[\]|\[ \])\s/.test(normalized)) {
    return { type: 'todo', remainingText: normalized.replace(/^(\[\]|\[ \])\s/, '') };
  }
  if (/^>\s/.test(normalized)) {
    return { type: 'quote', remainingText: normalized.replace(/^>\s/, '') };
  }
  if (/^```\s?$/.test(normalized) || /^```[a-zA-Z0-9+#-]+\s$/.test(normalized)) {
    return { type: 'code', remainingText: '' };
  }
  if (/^---\s?$/.test(normalized)) {
    return { type: 'divider', remainingText: '' };
  }
  return null;
}

/** Create HTML chip for a Wiki-link */
export function buildWikiLinkHtml(title: string): string {
  const safe = escapeHtml(title.trim());
  return `<a class="sago-wikilink" data-link-target="${safe}" contenteditable="false">[[${safe}]]</a>&nbsp;`;
}

/** Create HTML superscript chip for a Footnote reference */
export function buildFootnoteRefHtml(footnoteId: string, num: number): string {
  const safeId = escapeHtml(footnoteId);
  return `<sup class="sago-footnote-ref" data-footnote-id="${safeId}" contenteditable="false">[${num}]</sup>&nbsp;`;
}

/** Render LaTeX safely using KaTeX into HTML string */
export function renderKatexHtml(latex: string, displayMode: boolean): { html: string; error: string | null } {
  const trimmed = latex.trim();
  if (!trimmed) return { html: '', error: null };
  try {
    const html = katex.renderToString(trimmed, {
      displayMode,
      throwOnError: true,
      strict: false,
      trust: false,
    });
    return { html, error: null };
  } catch (err) {
    const fallbackHtml = katex.renderToString(trimmed, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
    return {
      html: fallbackHtml,
      error: err instanceof Error ? err.message : '수식 문법을 확인해 주세요.',
    };
  }
}

/** Create HTML chip for an Inline Math formula */
export function buildInlineMathHtml(latex: string): string {
  const safeLatex = escapeHtml(latex.trim());
  const { html } = renderKatexHtml(latex, false);
  return `<span class="sago-inline-math" data-latex="${safeLatex}" contenteditable="false" title="클릭하여 수식 편집">${html}</span>&nbsp;`;
}

/** Remove all inline `<sup data-footnote-id="...">` references for a deleted footnote */
export function removeFootnoteRefFromBlocks(blocks: NoteBlock[], footnoteId: string): NoteBlock[] {
  const safeId = escapeRegex(footnoteId);
  const regex = new RegExp(
    `<sup[^>]*data-footnote-id="${safeId}"[^>]*>[\\s\\S]*?<\\/sup>(?:&nbsp;|\\u00A0)?`,
    'gi'
  );
  return blocks.map((b) =>
    b.content && b.content.includes(footnoteId) ? { ...b, content: b.content.replace(regex, '') } : b
  );
}

/** Synchronize footnote reference numbers ([1], [2], ...) across blocks based on footnotes array order */
export function syncFootnoteNumbersInBlocks(
  blocks: NoteBlock[],
  footnotes: NoteFootnote[]
): NoteBlock[] {
  if (!footnotes || footnotes.length === 0) return blocks;
  const numMap = new Map<string, number>();
  footnotes.forEach((fn, idx) => numMap.set(fn.id, idx + 1));

  return blocks.map((b) => {
    if (!b.content || !b.content.includes('data-footnote-id=')) return b;
    const updated = b.content.replace(
      /(<sup[^>]*data-footnote-id="([^"]+)"[^>]*>)(\[\d+\]|[^<]*)(<\/sup>)/gi,
      (_match, openTag: string, fnId: string, oldLabel: string, closeTag: string) => {
        const n = numMap.get(fnId);
        return `${openTag}${n ? `[${n}]` : oldLabel}${closeTag}`;
      }
    );
    return updated === b.content ? b : { ...b, content: updated };
  });
}

/**
 * Remove a slash (`/query`) or wikilink (`[[query`) trigger cleanly from an editable block's HTML,
 * even when browsers wrap text in `<br>`, `&nbsp;`, `<div>`, or when the trigger is in mid-sentence.
 */
export function stripTriggerFromHtml(html: string, prefix: '/' | '[[', query: string): string {
  const escapedPrefix = escapeRegex(prefix);
  const escapedQuery = escapeRegex(query);

  // Strip the trigger anywhere right before trailing tags/whitespace OR at the last occurrence
  const endRegex = new RegExp(
    `(?:&nbsp;|\\u00A0|\\s)?${escapedPrefix}${escapedQuery}(?:\\s|&nbsp;|\\u00A0|<br\\s*\\/?>|<\\/div>|<\\/p>|<\\/span>)*$`,
    'i'
  );

  let cleaned = html;
  if (endRegex.test(cleaned)) {
    cleaned = cleaned.replace(endRegex, (m) => {
      // Preserve closing wrapper tags if any existed after the trigger
      const closingTags = m.match(/(?:<\/(?:div|p|span)>)+$/i)?.[0] || '';
      return closingTags;
    });
  } else {
    // Fallback: remove last occurrence of prefix + query inside HTML text
    const fallbackRegex = new RegExp(`${escapedPrefix}${escapedQuery}(?![\\s\\S]*${escapedPrefix}${escapedQuery})`);
    cleaned = cleaned.replace(fallbackRegex, '');
  }

  // If only empty tags/whitespace remain, collapse cleanly to empty string
  const strippedPlain = htmlToPlainText(cleaned);
  const hasRichChip = /class="sago-(wikilink|cloze|footnote-ref|inline-math)"/.test(cleaned);
  if (!strippedPlain && !hasRichChip) {
    return '';
  }

  return cleaned.replace(/(?:<br\s*\/?>)+$/i, '').trimEnd();
}

/** Extract TOC headings from note blocks */
export interface TocItem {
  blockId: string;
  level: 1 | 2 | 3;
  text: string;
}

export function extractTableOfContents(blocks: NoteBlock[]): TocItem[] {
  const toc: TocItem[] = [];
  for (const b of blocks) {
    if (b.type === 'heading1' || b.type === 'heading2' || b.type === 'heading3') {
      const text = htmlToPlainText(b.content);
      if (text) {
        toc.push({
          blockId: b.id,
          level: b.type === 'heading1' ? 1 : b.type === 'heading2' ? 2 : 3,
          text,
        });
      }
    }
  }
  return toc;
}
