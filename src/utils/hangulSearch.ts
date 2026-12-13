import type { Note } from '../types/note';
import { extractNotePlainText } from './markdownParser';

const CHOSEONG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const CHOSEONG_SET = new Set(CHOSEONG_LIST);

/** Extract Korean initial consonants (초성) while preserving ASCII digits/letters */
export function extractChoseong(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = Math.floor((code - 0xac00) / 588);
      out += CHOSEONG_LIST[idx] || text[i];
    } else {
      out += text[i].toLowerCase();
    }
  }
  return out;
}

/** Returns true if query consists solely of Korean initial consonants (and optional spaces) */
export function isChoseongQuery(query: string): boolean {
  const trimmed = query.replace(/\s+/g, '');
  if (!trimmed) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (!CHOSEONG_SET.has(trimmed[i])) return false;
  }
  return true;
}

/** Matches normal substring OR Korean Choseong substring (e.g. 'ㄱㅇ' -> '가이드') */
export function findMatchIndexWithChoseong(
  text: string,
  textLower: string,
  textChoseong: string,
  queryRaw: string
): number {
  const q = queryRaw.trim().toLowerCase();
  if (!q) return 0;

  const directIdx = textLower.indexOf(q);
  if (directIdx >= 0) return directIdx;

  if (isChoseongQuery(q)) {
    const qCompact = q.replace(/\s+/g, '');
    const choIdx = textChoseong.indexOf(qCompact);
    if (choIdx >= 0) return choIdx;

    // Also try space-stripped choseong comparison for multi-word queries like 'ㅅㄱㄴㅌ'
    let compactCho = '';
    const mapPos: number[] = [];
    for (let i = 0; i < text.length; i += 1) {
      if (!/\s/.test(text[i])) {
        compactCho += textChoseong[i] || '';
        mapPos.push(i);
      }
    }
    const compactIdx = compactCho.indexOf(qCompact);
    if (compactIdx >= 0) return mapPos[compactIdx] ?? 0;
  }

  return -1;
}

export interface CachedNoteSearchEntry {
  noteId: string;
  updatedAt: number;
  isLockedHidden: boolean;
  titleLower: string;
  titleChoseong: string;
  tagsLower: string[];
  tagsChoseong: string[];
  plain: string;
  plainLower: string;
  plainChoseong: string;
}

const searchIndexCache = new Map<string, CachedNoteSearchEntry>();

/**
 * Incremental cached search index for 500–1,000+ notes:
 * Re-computes plain text & Korean Choseong ONLY when a note's updatedAt or lock visibility changes.
 */
export function getCachedNoteSearchEntry(note: Note, isLockedHidden: boolean): CachedNoteSearchEntry {
  const cached = searchIndexCache.get(note.id);
  if (
    cached &&
    cached.updatedAt === note.updatedAt &&
    cached.isLockedHidden === isLockedHidden
  ) {
    return cached;
  }

  const plain = isLockedHidden ? '' : extractNotePlainText(note.blocks, note.footnotes);
  const entry: CachedNoteSearchEntry = {
    noteId: note.id,
    updatedAt: note.updatedAt,
    isLockedHidden,
    titleLower: note.title.toLowerCase(),
    titleChoseong: extractChoseong(note.title),
    tagsLower: note.tags.map((t) => t.toLowerCase()),
    tagsChoseong: note.tags.map((t) => extractChoseong(t)),
    plain,
    plainLower: plain.toLowerCase(),
    plainChoseong: extractChoseong(plain),
  };
  searchIndexCache.set(note.id, entry);
  return entry;
}

export function clearNoteSearchCache(): void {
  searchIndexCache.clear();
}
