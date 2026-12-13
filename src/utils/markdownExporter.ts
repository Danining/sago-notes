import type { Folder, Note, NoteBlock } from '../types/note';
import { htmlToPlainText } from './markdownParser';

function sanitizeMdFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, ' ')
      .slice(0, 70) || 'Untitled'
  );
}

function richHtmlToMarkdown(html: string): string {
  if (!html) return '';
  let md = html;
  // Convert inline KaTeX spans back to $latex$
  md = md.replace(
    /<span[^>]*class="[^"]*sago-inline-math[^"]*"[^>]*data-latex="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,
    (_m, latex) => `$${latex}$`
  );
  // Convert footnote superscripts to Markdown [^n]
  md = md.replace(
    /<sup[^>]*class="[^"]*sago-footnote-ref[^"]*"[^>]*data-footnote-num="(\d+)"[^>]*>[\s\S]*?<\/sup>/gi,
    (_m, num) => `[^${num}]`
  );
  // Preserve [[WikiLinks]]
  md = md.replace(
    /<span[^>]*class="[^"]*sago-wikilink[^"]*"[^>]*data-link-target="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,
    (_m, target) => `[[${target}]]`
  );
  // Cloze tapes -> Obsidian highlight ==text==
  md = md.replace(
    /<span[^>]*class="[^"]*sago-cloze[^"]*"[^>]*>([\s\S]*?)<\/span>/gi,
    (_m, inner) => `==${htmlToPlainText(inner)}==`
  );
  // Basic inline styles
  md = md.replace(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/gi, '**$1**');
  md = md.replace(/<(?:i|em)>([\s\S]*?)<\/(?:i|em)>/gi, '*$1*');
  md = md.replace(/<(?:s|del|strike)>([\s\S]*?)<\/(?:s|del|strike)>/gi, '~~$1~~');
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  md = md.replace(/<br\s*\/?>/gi, '\n');
  return htmlToPlainText(md);
}

function blockToMarkdown(block: NoteBlock, numberedIdx: number): string {
  switch (block.type) {
    case 'heading1':
      return `# ${richHtmlToMarkdown(block.content)}`;
    case 'heading2':
      return `## ${richHtmlToMarkdown(block.content)}`;
    case 'heading3':
      return `### ${richHtmlToMarkdown(block.content)}`;
    case 'bulletList':
      return `- ${richHtmlToMarkdown(block.content)}`;
    case 'numberedList':
      return `${numberedIdx}. ${richHtmlToMarkdown(block.content)}`;
    case 'todo':
      return `- [${block.checked ? 'x' : ' '}] ${richHtmlToMarkdown(block.content)}`;
    case 'quote':
      return `> ${richHtmlToMarkdown(block.content)}`;
    case 'callout':
      return `> [!note] ${block.calloutEmoji || '💡'}\n> ${richHtmlToMarkdown(block.content)}`;
    case 'toggle':
      return `<details>\n<summary>${richHtmlToMarkdown(block.content)}</summary>\n\n${richHtmlToMarkdown(
        block.toggleBody || ''
      )}\n</details>`;
    case 'code':
      return `\`\`\`${block.language || ''}\n${block.content || ''}\n\`\`\``;
    case 'math':
      return `$$\n${block.mathLatex || ''}\n$$`;
    case 'divider':
      return '---';
    case 'table': {
      const rows = block.tableData || [];
      if (rows.length === 0) return '';
      const header = `| ${rows[0].map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`;
      const sep = `| ${rows[0].map(() => '---').join(' | ')} |`;
      const body = rows
        .slice(1)
        .map((r) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`)
        .join('\n');
      return [header, sep, body].filter(Boolean).join('\n');
    }
    case 'bookmark':
      return `[${block.bookmarkTitle || block.bookmarkUrl || '북마크'}](${block.bookmarkUrl || ''})${
        block.bookmarkDescription ? `\n> ${block.bookmarkDescription}` : ''
      }`;
    case 'timestamp':
      return `\`${block.timestampValue || ''}\``;
    case 'quiz':
      return `> [!question] 퀴즈\n> **Q:** ${block.quizQuestion || ''}\n> **A:** ${block.quizAnswer || ''}`;
    case 'clozeBlock':
      return `> [!tip] ${block.clozeTitle || '암기 영역'}\n> ==${block.content || ''}==`;
    case 'image':
      return `![${block.caption || block.fileName || 'image'}](${block.fileName || 'image.png'})`;
    case 'audio':
      return `🎙️ 첨부 음성: ${block.fileName || 'recording.webm'}`;
    case 'pdf':
      return `📄 첨부 PDF: ${block.fileName || 'document.pdf'} (${block.pdfPageCount || 1}페이지)`;
    case 'sketch':
      return `✏️ 인라인 스케치: ${block.sketchTitle || '손글씨 그림판'} (${(block.sketchStrokes || []).length}획)`;
    case 'file':
      return `📎 첨부 파일: ${block.fileName || 'attachment'}`;
    default:
      return richHtmlToMarkdown(block.content);
  }
}

export function noteToMarkdown(note: Note): string {
  const tagsYaml = note.tags.length > 0 ? `[${note.tags.map((t) => `"${t}"`).join(', ')}]` : '[]';
  const frontmatter = [
    '---',
    `title: "${note.title.replace(/"/g, '\\"')}"`,
    `tags: ${tagsYaml}`,
    `created: ${new Date(note.createdAt).toISOString()}`,
    `updated: ${new Date(note.updatedAt).toISOString()}`,
    '---',
    '',
  ].join('\n');

  let numCounter = 0;
  const bodyLines = note.blocks.map((b) => {
    if (b.type === 'numberedList') numCounter += 1;
    else numCounter = 0;
    return blockToMarkdown(b, numCounter);
  });

  const footnoteLines =
    note.footnotes && note.footnotes.length > 0
      ? [
          '',
          '---',
          ...note.footnotes.map((fn, i) => `[^${i + 1}]: ${fn.content}`),
        ]
      : [];

  return `${frontmatter}${bodyLines.join('\n\n')}${footnoteLines.join('\n')}\n`;
}

function resolveFolderPath(folderId: string | null, folderMap: Map<string, Folder>): string {
  const segments: string[] = [];
  let cursor = folderId;
  let guard = 0;
  while (cursor && guard < 12) {
    const f = folderMap.get(cursor);
    if (!f) break;
    segments.unshift(sanitizeMdFilename(f.name));
    cursor = f.parentId;
    guard += 1;
  }
  return segments.join('/');
}

export async function createMarkdownVaultZip(
  notes: Note[],
  folders: Folder[],
  unlockedNoteIds: Record<string, boolean>
): Promise<{ blob: Blob; fileName: string; exportedCount: number; skippedLockedCount: number }> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const usedPaths = new Set<string>();
  let exportedCount = 0;
  let skippedLockedCount = 0;

  for (const note of notes) {
    if (note.deletedAt) continue;
    if (note.isLocked && !unlockedNoteIds[note.id]) {
      skippedLockedCount += 1;
      continue;
    }

    const dir = resolveFolderPath(note.folderId, folderMap);
    const baseName = sanitizeMdFilename(note.title);
    let path = dir ? `${dir}/${baseName}.md` : `${baseName}.md`;
    let suffix = 2;
    while (usedPaths.has(path)) {
      path = dir ? `${dir}/${baseName}_${suffix}.md` : `${baseName}_${suffix}.md`;
      suffix += 1;
    }
    usedPaths.add(path);
    zip.file(path, noteToMarkdown(note));
    exportedCount += 1;
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/zip',
  });

  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate()
  ).padStart(2, '0')}`;
  return {
    blob,
    fileName: `SagoNotes_Markdown_${stamp}.zip`,
    exportedCount,
    skippedLockedCount,
  };
}
