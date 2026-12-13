import type { CanvasClozeRegion, CanvasMode, PaperStyle, VectorStroke } from './canvas';

export type BlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'numberedList'
  | 'todo'
  | 'quote'
  | 'code'
  | 'divider'
  | 'table'
  | 'toggle'
  | 'callout'
  | 'image'
  | 'audio'
  | 'file'
  | 'timestamp'
  | 'bookmark'
  | 'quiz'
  | 'clozeBlock'
  | 'math'
  | 'pdf'
  | 'sketch';

export type CalloutTone = 'info' | 'tip' | 'warn' | 'study';

export type QuizMastery = 'new' | 'review' | 'mastered';

export interface ReviewCardProgress {
  cardId: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: number;
  lastReviewedAt: number;
}

export interface NoteFootnote {
  id: string;
  content: string;
  createdAt: number;
}

export interface EncryptedNotePayload {
  alg: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  hint?: string;
}

export interface AudioBookmark {
  id: string;
  time: number;
  label: string;
}

export interface StudyStats {
  dailyMinutes: Record<string, number>;
  dailyReviews: Record<string, number>;
  totalPomodoros: number;
}

export interface NoteBlock {
  id: string;
  type: BlockType;
  /** Rich HTML for textual blocks, raw text for code blocks */
  content: string;
  checked?: boolean;
  language?: string;
  isOpen?: boolean;
  toggleBody?: string;
  calloutEmoji?: string;
  calloutTone?: CalloutTone;
  tableData?: string[][];
  tableColAligns?: Array<'left' | 'center' | 'right'>;
  assetId?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  imageWidth?: number;
  caption?: string;
  audioDuration?: number;
  audioBookmarks?: AudioBookmark[];
  bookmarkUrl?: string;
  bookmarkTitle?: string;
  bookmarkDescription?: string;
  timestampValue?: string;
  quizQuestion?: string;
  quizAnswer?: string;
  quizRevealed?: boolean;
  quizMastery?: QuizMastery;
  clozeTitle?: string;
  clozeHint?: string;
  clozeRevealed?: boolean;
  /** LaTeX expression for 'math' block */
  mathLatex?: string;
  /** PDF annotator metadata & per-page vector annotations */
  pdfPageCount?: number;
  pdfScale?: number;
  pdfCurrentPage?: number;
  pdfViewAllPages?: boolean;
  pdfPageStrokes?: Record<number, VectorStroke[]>;
  pdfPageClozes?: Record<number, CanvasClozeRegion[]>;
  /** Inline drift-free vector sketchpad block fields */
  sketchTitle?: string;
  sketchHeight?: number;
  sketchPaperStyle?: PaperStyle;
  sketchStrokes?: VectorStroke[];
  sketchClozes?: CanvasClozeRegion[];
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  order: number;
}

export interface NoteAsset {
  id: string;
  noteId: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: number;
  isEncrypted?: boolean;
  remoteUrl?: string;
}

export interface NoteSnapshot {
  id: string;
  noteId: string;
  label: string;
  kind: 'auto' | 'manual';
  title: string;
  blocks: NoteBlock[];
  footnotes: NoteFootnote[];
  strokes: VectorStroke[];
  canvasClozes: CanvasClozeRegion[];
  createdAt: number;
}

export interface Note {
  id: string;
  title: string;
  icon: string;
  folderId: string | null;
  blocks: NoteBlock[];
  footnotes: NoteFootnote[];
  strokes: VectorStroke[];
  canvasClozes: CanvasClozeRegion[];
  canvasHeight: number;
  canvasMode: CanvasMode;
  paperStyle: PaperStyle;
  /** Merged deduplicated manualTags + inline #tags */
  tags: string[];
  manualTags: string[];
  /** Extracted [[WikiLink]] titles */
  links: string[];
  isPinned: boolean;
  isLocked?: boolean;
  encryptedPayload?: EncryptedNotePayload | null;
  createdAt: number;
  updatedAt: number;
  syncStatus: 'local';
  deletedAt?: number | null;
}

export interface AssetManifestEntry {
  assetId: string;
  archivePath: string;
  originalName: string;
  mimeType: string;
  size: number;
  isEncrypted?: boolean;
}

export interface SagoDocumentPayload {
  format: 'sago';
  version: '1.0.0';
  exportedAt: string;
  metadata: {
    id: string;
    title: string;
    icon: string;
    createdAt: number;
    updatedAt: number;
    tags: string[];
    manualTags: string[];
    links: string[];
    canvasMode: CanvasMode;
    paperStyle: PaperStyle;
    isPinned: boolean;
    isLocked?: boolean;
  };
  blocks: NoteBlock[];
  footnotes?: NoteFootnote[];
  encryptedPayload?: EncryptedNotePayload | null;
  studyData: {
    canvasClozes: CanvasClozeRegion[];
    quizBlockIds: string[];
  };
  assetManifest: AssetManifestEntry[];
}

export interface SagoCanvasPayload {
  version: '1.0.0';
  canvasHeight: number;
  strokes: VectorStroke[];
}

export interface BacklinkReference {
  sourceNoteId: string;
  sourceTitle: string;
  sourceIcon: string;
  snippet: string;
  updatedAt: number;
}
