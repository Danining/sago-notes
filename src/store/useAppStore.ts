import { create } from 'zustand';
import {
  base64ToFile,
  consumeIncomingFileOpen,
  consumeIncomingShareIntent,
  subscribeNativeBackButton,
  subscribeNativeFileOpen,
  subscribeNativeShareIntent,
  type IncomingFileOpen,
  type IncomingSharedContent,
} from '../services/nativeBridge';
import {
  queryMicrophonePermission,
  queryStoragePersistence,
  requestMicrophonePermission,
  requestStoragePersistence,
  subscribeMicrophonePermission,
  type MicrophonePermissionState,
  type StoragePersistenceState,
} from '../services/permissions';
import {
  DEFAULT_PEN_PRESETS,
  type ActiveCanvasTarget,
  type CanvasClozeRegion,
  type CanvasMode,
  type PaperStyle,
  type PenConfig,
  type PenPreset,
  type PenToolType,
  type VectorStroke,
} from '../types/canvas';
import type {
  BacklinkReference,
  BlockType,
  Folder,
  Note,
  NoteAsset,
  NoteBlock,
  NoteFootnote,
  NoteSnapshot,
  ReviewCardProgress,
  StudyStats,
} from '../types/note';
import type { DeviceModeSetting, MobileTab, RightPanelTab, ThemeMode, ToastMessage } from '../types/ui';
import {
  decryptBinaryBlob,
  decryptNoteSecret,
  encryptBinaryBlob,
  encryptNoteSecret,
} from '../utils/cryptoVault';
import { createId, formatDateTimeStamp, formatFileSize } from '../utils/id';
import { createMarkdownVaultZip } from '../utils/markdownExporter';
import {
  escapeHtml,
  extractNotePlainText,
  extractWikiLinks,
  mergeNoteTags,
  removeFootnoteRefFromBlocks,
  stripHashtagFromBlocks,
  syncFootnoteNumbersInBlocks,
} from '../utils/markdownParser';
import {
  exportNoteToAppFolder,
  exportNoteWithPathPicker,
  importSagoFile,
  saveNamedBlobDirect,
} from '../utils/sagoFormat';
import {
  createSeedData,
  LEGACY_SEED_FOLDER_IDS,
  LEGACY_SEED_NOTE_IDS,
  SEED_VERSION,
} from '../utils/seedData';
import {
  calculateNextReview,
  createInitialProgress,
  type ReviewRating,
} from '../utils/spacedRepetition';
import {
  createTemplateBlocks,
  getStudyTemplateMeta,
  type StudyTemplateId,
} from '../utils/studyTemplates';
import {
  exportFullVaultBackup,
  LAST_BACKUP_AT_KEY,
  restoreFullVaultBackup,
} from '../utils/vaultBackup';
import { db, getSetting, setSetting } from './db';

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTO_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const REVIEW_SCHEDULES_KEY = 'reviewSchedules';
const PEN_PRESETS_KEY = 'penPresets';
const STUDY_STATS_KEY = 'studyStats';

function getTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function escapeRegExpLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const objectUrlCache = new Map<string, string>();
const noteAssetUrlIds = new Map<string, Set<string>>();
/** Volatile RAM-only passwords for currently unlocked AES-GCM notes (never persisted!) */
const unlockedPasswords = new Map<string, string>();
const lastDocHistoryAt = new Map<string, number>();
const lastAutoSnapshotAt = new Map<string, number>();
const lastAutoSnapshotDigest = new Map<string, string>();

let micPermUnsubscribe: (() => void) | null = null;
let shareIntentUnsubscribe: (() => void) | null = null;
let fileOpenUnsubscribe: (() => void) | null = null;
let backButtonUnsubscribe: (() => void) | null = null;

function registerObjectUrl(noteId: string, assetId: string, url: string): void {
  const prev = objectUrlCache.get(assetId);
  if (prev && prev !== url) {
    URL.revokeObjectURL(prev);
  }
  objectUrlCache.set(assetId, url);
  let set = noteAssetUrlIds.get(noteId);
  if (!set) {
    set = new Set<string>();
    noteAssetUrlIds.set(noteId, set);
  }
  set.add(assetId);
}

function revokeObjectUrl(assetId: string): void {
  const existing = objectUrlCache.get(assetId);
  if (existing) {
    URL.revokeObjectURL(existing);
    objectUrlCache.delete(assetId);
  }
  for (const idSet of noteAssetUrlIds.values()) {
    idSet.delete(assetId);
  }
}

function revokeCachedObjectUrlsForNote(noteId: string): void {
  const ids = noteAssetUrlIds.get(noteId);
  if (!ids) return;
  for (const assetId of ids) {
    const url = objectUrlCache.get(assetId);
    if (url) URL.revokeObjectURL(url);
    objectUrlCache.delete(assetId);
  }
  noteAssetUrlIds.delete(noteId);
}

async function persistNoteToDisk(note: Note): Promise<void> {
  try {
    if (note.isLocked) {
      const ramPassword = unlockedPasswords.get(note.id);
      if (ramPassword) {
        const encryptedPayload = await encryptNoteSecret(
          {
            blocks: note.blocks,
            footnotes: note.footnotes || [],
            strokes: note.strokes || [],
            canvasClozes: note.canvasClozes || [],
          },
          ramPassword,
          note.encryptedPayload?.hint
        );
        const sanitizedForDisk: Note = {
          ...note,
          blocks: [],
          footnotes: [],
          strokes: [],
          canvasClozes: [],
          links: [],
          encryptedPayload,
        };
        await db.notes.put(sanitizedForDisk);
        return;
      }
      // Locked and not unlocked in RAM: keep encryptedPayload intact with empty plaintext
      await db.notes.put({
        ...note,
        blocks: [],
        footnotes: [],
        strokes: [],
        canvasClozes: [],
        links: [],
      });
      return;
    }
    await db.notes.put(note);
  } catch (err) {
    console.warn('[DB] Local save skipped:', err);
  }
}

function scheduleNotePersist(note: Note): void {
  const existing = saveTimers.get(note.id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    saveTimers.delete(note.id);
    persistNoteToDisk(note).catch(() => undefined);
    maybeRecordAutoSnapshot(note).catch(() => undefined);
  }, 240);
  saveTimers.set(note.id, timer);
}

async function maybeRecordAutoSnapshot(note: Note): Promise<void> {
  if (note.isLocked || note.deletedAt) return;
  const now = Date.now();
  const prev = lastAutoSnapshotAt.get(note.id) || 0;
  if (now - prev < AUTO_SNAPSHOT_INTERVAL_MS) return;

  // Deduplicate identical states so IndexedDB snapshot storage stays compact
  const digest = `${note.title}|${note.blocks.length}|${note.strokes.length}|${note.footnotes.length}|${JSON.stringify(
    note.blocks.map((b) => [b.id, b.type, b.content?.length || 0, b.sketchStrokes?.length || 0])
  )}`;
  if (lastAutoSnapshotDigest.get(note.id) === digest) return;

  lastAutoSnapshotAt.set(note.id, now);
  lastAutoSnapshotDigest.set(note.id, digest);

  try {
    const snap: NoteSnapshot = {
      id: createId('snp'),
      noteId: note.id,
      label: `자동 스냅샷 (${formatDateTimeStamp(new Date(now))})`,
      kind: 'auto',
      title: note.title,
      blocks: structuredClone(note.blocks),
      footnotes: structuredClone(note.footnotes || []),
      strokes: structuredClone(note.strokes || []),
      canvasClozes: structuredClone(note.canvasClozes || []),
      createdAt: now,
    };
    await db.snapshots.put(snap);

    // Keep up to 12 auto snapshots per note to keep storage lean
    const allAuto = (await db.snapshots.where('noteId').equals(note.id).toArray())
      .filter((s) => s.kind === 'auto')
      .sort((a, b) => b.createdAt - a.createdAt);
    if (allAuto.length > 12) {
      await db.snapshots.bulkDelete(allAuto.slice(12).map((s) => s.id));
    }
  } catch {
    // Snapshots optional when IndexedDB is restricted
  }
}

export interface ResearchHistoryItem {
  id: string;
  query: string;
  vertical: string;
  timestamp: number;
}

export interface DocSnapshot {
  title: string;
  blocks: NoteBlock[];
  footnotes: NoteFootnote[];
}

interface DocHistoryEntry {
  past: DocSnapshot[];
  future: DocSnapshot[];
}

interface StrokeHistoryEntry {
  past: VectorStroke[][];
  future: VectorStroke[][];
}

export function createEmptyBlock(type: BlockType = 'paragraph', content = ''): NoteBlock {
  const base: NoteBlock = {
    id: createId('blk'),
    type,
    content,
  };
  if (type === 'todo') base.checked = false;
  if (type === 'code') base.language = 'typescript';
  if (type === 'toggle') {
    base.isOpen = true;
    base.toggleBody = '';
  }
  if (type === 'callout') {
    base.calloutEmoji = '💡';
    base.calloutTone = 'info';
  }
  if (type === 'table') {
    base.tableData = [
      ['항목', '핵심 내용', '비고'],
      ['', '', ''],
      ['', '', ''],
    ];
  }
  if (type === 'timestamp') {
    base.timestampValue = formatDateTimeStamp();
  }
  if (type === 'bookmark') {
    base.bookmarkUrl = '';
    base.bookmarkTitle = '';
    base.bookmarkDescription = '';
  }
  if (type === 'quiz') {
    base.quizQuestion = '';
    base.quizAnswer = '';
    base.quizRevealed = false;
    base.quizMastery = 'new';
  }
  if (type === 'clozeBlock') {
    base.clozeTitle = '핵심 암기 영역';
    base.clozeHint = '클릭하여 가려진 핵심 내용을 확인하세요';
    base.clozeRevealed = false;
  }
  if (type === 'math') {
    base.mathLatex = content || 'a^2 + b^2 = c^2';
    base.content = '';
  }
  if (type === 'pdf') {
    base.content = '';
    base.pdfScale = 1.15;
    base.pdfCurrentPage = 1;
    base.pdfViewAllPages = false;
    base.pdfPageStrokes = {};
    base.pdfPageClozes = {};
  }
  if (type === 'sketch') {
    base.content = '';
    base.sketchTitle = '';
    base.sketchHeight = 340;
    base.sketchPaperStyle = 'grid';
    base.sketchStrokes = [];
    base.sketchClozes = [];
  }
  return base;
}

interface AppState {
  initialized: boolean;
  notes: Note[];
  trashedNotes: Note[];
  folders: Folder[];
  activeNoteId: string | null;
  selectedFolderId: string | null;
  selectedTag: string | null;
  editorSyncVersion: number;
  lastVaultBackupAt: number | null;

  // Layout & UI
  theme: ThemeMode;
  deviceModeSetting: DeviceModeSetting;
  leftSidebarOpen: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  mobileTab: MobileTab;
  mobileExploreView: 'graph' | 'research';
  tabletRightDrawerOpen: boolean;
  searchModalOpen: boolean;
  settingsModalOpen: boolean;
  graphModalOpen: boolean;
  exportModalOpen: boolean;
  historyModalOpen: boolean;
  lockModalOpen: boolean;
  reviewModalOpen: boolean;
  findReplaceOpen: boolean;
  shortcutsModalOpen: boolean;
  pomodoroOpen: boolean;
  splitNoteId: string | null;
  backupReminderDismissed: boolean;
  studyHideAll: boolean;
  toasts: ToastMessage[];

  // Volatile unlock flags for AES-GCM locked notes
  unlockedNoteIds: Record<string, boolean>;

  // SM-2 Spaced Repetition Study Schedules & Daily Study Stats
  reviewSchedules: Record<string, ReviewCardProgress>;
  studyStats: StudyStats;

  // Google Research Panel
  researchQuery: string;
  researchHistory: ResearchHistoryItem[];

  // Local Permissions (only Microphone + optional Persistent Storage)
  micPermission: MicrophonePermissionState;
  storagePersistence: StoragePersistenceState;

  // Undo/Redo stacks (Document blocks + Vector canvas strokes)
  docHistory: Record<string, DocHistoryEntry>;
  strokeHistory: Record<string, StrokeHistoryEntry>;

  // Handwriting Pen Configuration
  penConfig: PenConfig;

  // Bootstrap
  initialize: () => Promise<void>;
  reloadFromDisk: () => Promise<void>;

  // Permissions
  refreshPermissions: () => Promise<void>;
  requestMicAccess: () => Promise<boolean>;
  requestStorageProtection: () => Promise<boolean>;

  // UI controls
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDeviceModeSetting: (mode: DeviceModeSetting) => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  setMobileTab: (tab: MobileTab) => void;
  setMobileExploreView: (view: 'graph' | 'research') => void;
  setTabletRightDrawerOpen: (open: boolean) => void;
  setSearchModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setGraphModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setHistoryModalOpen: (open: boolean) => void;
  setLockModalOpen: (open: boolean) => void;
  setReviewModalOpen: (open: boolean) => void;
  setFindReplaceOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  setPomodoroOpen: (open: boolean) => void;
  setSplitNoteId: (noteId: string | null) => void;
  dismissBackupReminder: () => void;
  handleNativeBackButton: () => boolean;
  setSelectedFolderId: (folderId: string | null) => void;
  setSelectedTag: (tag: string | null) => void;
  toggleStudyHideAll: () => void;
  rateReviewCard: (cardId: string, rating: ReviewRating) => void;
  recordStudyMinutes: (minutes: number, completedPomodoro?: boolean) => void;
  pushToast: (
    text: string,
    tone?: ToastMessage['tone'],
    action?: { label: string; onAction: () => void }
  ) => void;
  dismissToast: (id: string) => void;

  // Google Research & Native Share / File-Open Intent actions
  setResearchQuery: (q: string) => void;
  openGoogleResearch: (initialQuery?: string) => void;
  addResearchHistory: (query: string, vertical: string) => void;
  removeResearchHistoryItem: (id: string) => void;
  clearResearchHistory: () => void;
  appendBlockToActiveNote: (block: NoteBlock) => void;
  appendFootnoteToActiveNote: (content: string) => void;
  ingestSharedContent: (shared: IncomingSharedContent) => Promise<Note>;
  ingestNativeFileOpen: (payload: IncomingFileOpen) => Promise<void>;

  // Pen controls & Favorite Presets
  updatePenConfig: (patch: Partial<PenConfig>) => void;
  togglePenToolbar: () => void;
  setActiveCanvasTarget: (target: ActiveCanvasTarget) => void;
  applyPenPreset: (presetId: string) => void;
  saveCurrentPenToPreset: (slotIndex: number, customName?: string) => void;
  resetPenPresets: () => void;

  // Folders CRUD
  createFolder: (name: string, parentId?: string | null) => Promise<Folder>;
  renameFolder: (folderId: string, name: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;

  // Notes CRUD & Trash (30-day retention) & Study Templates
  setActiveNote: (noteId: string) => void;
  createNote: (options?: {
    title?: string;
    folderId?: string | null;
    canvasMode?: CanvasMode;
    paperStyle?: PaperStyle;
  }) => Promise<Note>;
  createNoteFromTemplate: (templateId: StudyTemplateId, folderId?: string | null) => Promise<Note>;
  openOrCreateNoteByTitle: (title: string) => Promise<Note>;
  deleteNote: (noteId: string) => Promise<void>;
  restoreNoteFromTrash: (noteId: string) => Promise<void>;
  permanentlyDeleteNote: (noteId: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
  duplicateNote: (noteId: string) => Promise<Note | null>;
  moveNoteToFolder: (noteId: string, folderId: string | null) => Promise<void>;
  togglePinNote: (noteId: string) => Promise<void>;
  updateNoteTitle: (noteId: string, title: string) => void;
  updateNoteIcon: (noteId: string, icon: string) => void;
  updateNoteBlocks: (noteId: string, blocks: NoteBlock[], forceCheckpoint?: boolean) => void;
  addManualTag: (noteId: string, tag: string) => void;
  removeTag: (noteId: string, tag: string) => void;
  updateNoteFootnotes: (noteId: string, footnotes: NoteFootnote[], blocksOverride?: NoteBlock[]) => void;
  deleteNoteFootnote: (noteId: string, footnoteId: string) => void;
  updateNoteCanvasSettings: (
    noteId: string,
    patch: Partial<Pick<Note, 'canvasMode' | 'paperStyle' | 'canvasHeight'>>
  ) => void;
  flushSaveActiveNote: () => Promise<void>;

  // Document Undo/Redo
  undoDocument: (noteId: string) => void;
  redoDocument: (noteId: string) => void;

  // AES-GCM Encryption / Note Lock (text + media assets)
  lockNoteWithPassword: (noteId: string, password: string, hint?: string) => Promise<boolean>;
  unlockNoteWithPassword: (noteId: string, password: string) => Promise<boolean>;
  relockNote: (noteId: string) => void;
  removeNoteLock: (noteId: string, password: string) => Promise<boolean>;

  // Snapshot Version History
  createManualSnapshot: (noteId: string, label?: string) => Promise<NoteSnapshot | null>;
  listNoteSnapshots: (noteId: string) => Promise<NoteSnapshot[]>;
  restoreNoteSnapshot: (noteId: string, snapshotId: string) => Promise<boolean>;
  deleteNoteSnapshot: (snapshotId: string) => Promise<void>;

  // Vector Canvas Strokes + Undo/Redo + Canvas Cloze Tapes
  commitNoteStrokes: (noteId: string, nextStrokes: VectorStroke[], recordHistory?: boolean) => void;
  undoCanvas: (noteId: string) => void;
  redoCanvas: (noteId: string) => void;
  clearCanvasStrokes: (noteId: string) => void;
  addCanvasCloze: (noteId: string, region: CanvasClozeRegion) => void;
  toggleCanvasCloze: (noteId: string, regionId: string) => void;
  deleteCanvasCloze: (noteId: string, regionId: string) => void;

  // Binary Assets & Storage Garbage Collection
  saveNoteAsset: (noteId: string, file: Blob, originalName: string, mimeType: string) => Promise<NoteAsset>;
  getAssetUrl: (assetId: string) => Promise<string | null>;
  getAssetBlob: (assetId: string) => Promise<Blob | null>;
  cleanupOrphanAssets: () => Promise<{ removedCount: number; reclaimedBytes: number }>;

  // .sago Package, Full Vault Backup (.sagobackup), & Obsidian Markdown Export
  exportActiveNoteToPath: () => Promise<boolean>;
  exportActiveNoteToAppFolder: (forcePickBaseFolder?: boolean) => Promise<boolean>;
  importSagoFromFile: (file: File) => Promise<void>;
  exportVaultBackup: (destination: 'app-folder' | 'path-picker') => Promise<boolean>;
  importVaultBackup: (file: File, mode: 'merge' | 'replace') => Promise<boolean>;
  exportMarkdownVault: () => Promise<boolean>;

  // Derived knowledge helpers
  getBacklinksForNote: (noteTitle: string, excludeNoteId?: string) => BacklinkReference[];
  getAllTagCounts: () => Array<{ tag: string; count: number }>;
}

function recordDocHistory(
  currentMap: Record<string, DocHistoryEntry>,
  note: Note,
  forceCheckpoint: boolean
): Record<string, DocHistoryEntry> {
  const now = Date.now();
  const prevAt = lastDocHistoryAt.get(note.id) || 0;
  if (!forceCheckpoint && now - prevAt < 1200) {
    return currentMap;
  }
  lastDocHistoryAt.set(note.id, now);
  const existing = currentMap[note.id] || { past: [], future: [] };
  const snap: DocSnapshot = {
    title: note.title,
    blocks: structuredClone(note.blocks),
    footnotes: structuredClone(note.footnotes || []),
  };
  return {
    ...currentMap,
    [note.id]: {
      past: [...existing.past.slice(-39), snap],
      future: [],
    },
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  notes: [],
  trashedNotes: [],
  folders: [],
  activeNoteId: null,
  selectedFolderId: null,
  selectedTag: null,
  editorSyncVersion: 0,
  lastVaultBackupAt: null,

  theme: 'light',
  deviceModeSetting: 'auto',
  leftSidebarOpen: true,
  rightPanelOpen: true,
  rightPanelTab: 'backlinks',
  mobileTab: 'editor',
  mobileExploreView: 'graph',
  tabletRightDrawerOpen: false,
  searchModalOpen: false,
  settingsModalOpen: false,
  graphModalOpen: false,
  exportModalOpen: false,
  historyModalOpen: false,
  lockModalOpen: false,
  reviewModalOpen: false,
  findReplaceOpen: false,
  shortcutsModalOpen: false,
  pomodoroOpen: false,
  splitNoteId: null,
  backupReminderDismissed: false,
  studyHideAll: false,
  toasts: [],

  unlockedNoteIds: {},
  reviewSchedules: {},
  studyStats: { dailyMinutes: {}, dailyReviews: {}, totalPomodoros: 0 },

  researchQuery: '',
  researchHistory: [],

  micPermission: 'prompt',
  storagePersistence: 'not-persisted',

  docHistory: {},
  strokeHistory: {},

  penConfig: {
    activeTool: 'ballpoint',
    color: '#1E4E8C',
    width: 3,
    highlighterColor: '#FDE047',
    highlighterWidth: 18,
    eraserMode: 'stroke',
    eraserWidth: 20,
    inputMode: 'locked',
    autoShapeHoldMs: 420,
    toolbarVisible: false,
    presets: DEFAULT_PEN_PRESETS,
    activePresetId: 'preset_blue_fountain',
    activeCanvasTarget: 'page',
    zoomBoxOpen: false,
    canvasZoom: 1,
  },

  initialize: async () => {
    if (get().initialized) return;

    let savedTheme: ThemeMode = 'light';
    let savedDeviceSetting: DeviceModeSetting = 'auto';
    let savedResearchHistory: ResearchHistoryItem[] = [];
    let savedReviewSchedules: Record<string, ReviewCardProgress> = {};
    let savedPenPresets: PenPreset[] = DEFAULT_PEN_PRESETS;
    let savedStudyStats: StudyStats = { dailyMinutes: {}, dailyReviews: {}, totalPomodoros: 0 };
    let lastBackupAt: number | null = null;
    let folders: Folder[] = [];
    let activeNotes: Note[] = [];
    let trashedNotes: Note[] = [];
    let lastActiveId: string | null = null;

    try {
      const [t, d, hist, revSched, presets, stats, backupAt, currentSeedVersion] = await Promise.all([
        getSetting<ThemeMode>('theme', 'light'),
        getSetting<DeviceModeSetting>('deviceModeSetting', 'auto'),
        getSetting<ResearchHistoryItem[]>('researchHistory', []),
        getSetting<Record<string, ReviewCardProgress>>(REVIEW_SCHEDULES_KEY, {}),
        getSetting<PenPreset[] | null>(PEN_PRESETS_KEY, null),
        getSetting<StudyStats | null>(STUDY_STATS_KEY, null),
        getSetting<number | null>(LAST_BACKUP_AT_KEY, null),
        getSetting<string | null>('seedVersion', null),
      ]);
      savedTheme = t;
      savedDeviceSetting = d;
      savedResearchHistory = Array.isArray(hist) ? hist : [];
      savedReviewSchedules = revSched && typeof revSched === 'object' ? revSched : {};
      if (Array.isArray(presets) && presets.length > 0) {
        savedPenPresets = presets;
      }
      if (stats && typeof stats === 'object') {
        savedStudyStats = {
          dailyMinutes: stats.dailyMinutes || {},
          dailyReviews: stats.dailyReviews || {},
          totalPomodoros: stats.totalPomodoros || 0,
        };
      }
      lastBackupAt = backupAt;

      if (currentSeedVersion !== SEED_VERSION) {
        await db.notes.bulkDelete(LEGACY_SEED_NOTE_IDS);
        await db.folders.bulkDelete(LEGACY_SEED_FOLDER_IDS);
        const seed = createSeedData();
        await db.folders.bulkPut(seed.folders);
        await db.notes.bulkPut(seed.notes);
        await setSetting('seedVersion', SEED_VERSION);
        if (!currentSeedVersion) {
          await setSetting('activeNoteId', 'note_sago_guide');
        }
      }

      // Auto-purge trashed notes older than 30 days
      const now = Date.now();
      const allNotesRaw = await db.notes.toArray();
      const expiredIds = allNotesRaw
        .filter((n) => n.deletedAt && now - n.deletedAt > TRASH_RETENTION_MS)
        .map((n) => n.id);
      if (expiredIds.length > 0) {
        await db.notes.bulkDelete(expiredIds);
        for (const eid of expiredIds) {
          await db.assets.where('noteId').equals(eid).delete();
          await db.snapshots.where('noteId').equals(eid).delete();
        }
      }

      folders = await db.folders.orderBy('order').toArray();
      const normalized = allNotesRaw
        .filter((n) => !expiredIds.includes(n.id))
        .map((n) => ({
          ...n,
          syncStatus: 'local' as const,
          footnotes: Array.isArray(n.footnotes) ? n.footnotes : [],
          tags: n.isLocked ? n.manualTags || [] : mergeNoteTags(n.manualTags || [], n.blocks || []),
        }));

      activeNotes = normalized.filter((n) => !n.deletedAt);
      trashedNotes = normalized
        .filter((n) => Boolean(n.deletedAt))
        .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));

      if (activeNotes.length === 0 && trashedNotes.length === 0 && folders.length === 0) {
        const seed = createSeedData();
        await db.folders.bulkPut(seed.folders);
        await db.notes.bulkPut(seed.notes);
        folders = seed.folders;
        activeNotes = seed.notes;
      }

      lastActiveId = await getSetting<string | null>('activeNoteId', null);
    } catch (err) {
      console.warn('[DB] IndexedDB unavailable, falling back to in-memory mode:', err);
      const seed = createSeedData();
      folders = seed.folders;
      activeNotes = seed.notes;
      lastActiveId = seed.notes[0]?.id || null;
    }

    document.documentElement.classList.toggle('dark', savedTheme === 'dark');
    activeNotes.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);

    const activeNoteId = activeNotes.some((n) => n.id === lastActiveId)
      ? lastActiveId
      : activeNotes[0]?.id || null;

    const [micPerm, storagePersist] = await Promise.all([
      queryMicrophonePermission(),
      queryStoragePersistence(),
    ]);

    set((s) => ({
      initialized: true,
      folders,
      notes: activeNotes,
      trashedNotes,
      activeNoteId,
      lastVaultBackupAt: lastBackupAt,
      reviewSchedules: savedReviewSchedules,
      studyStats: savedStudyStats,
      penConfig: {
        ...s.penConfig,
        presets: savedPenPresets,
      },
      theme: savedTheme,
      deviceModeSetting: savedDeviceSetting,
      researchHistory: savedResearchHistory,
      micPermission: micPerm,
      storagePersistence: storagePersist,
    }));

    micPermUnsubscribe?.();
    micPermUnsubscribe = subscribeMicrophonePermission((nextState) => {
      set({ micPermission: nextState });
    });

    // Handle PWA Web Share Target or Capacitor Android Share Intent
    const incomingShare = await consumeIncomingShareIntent();
    if (incomingShare) {
      await get().ingestSharedContent(incomingShare);
    }
    shareIntentUnsubscribe?.();
    shareIntentUnsubscribe = subscribeNativeShareIntent((shared) => {
      get().ingestSharedContent(shared).catch(() => undefined);
    });

    // Handle Android ACTION_VIEW direct .sago / .sagobackup file opening
    const incomingFile = consumeIncomingFileOpen();
    if (incomingFile) {
      await get().ingestNativeFileOpen(incomingFile);
    }
    fileOpenUnsubscribe?.();
    fileOpenUnsubscribe = subscribeNativeFileOpen((payload) => {
      get().ingestNativeFileOpen(payload).catch(() => undefined);
    });

    // Handle Android Hardware Back Button cleanly
    backButtonUnsubscribe?.();
    backButtonUnsubscribe = subscribeNativeBackButton(
      () => get().handleNativeBackButton(),
      () => get().pushToast('뒤로가기를 한 번 더 누르면 Sago Notes를 종료합니다.', 'info')
    );
  },

  reloadFromDisk: async () => {
    try {
      const [folders, allNotes, hist, backupAt] = await Promise.all([
        db.folders.orderBy('order').toArray(),
        db.notes.toArray(),
        getSetting<ResearchHistoryItem[]>('researchHistory', []),
        getSetting<number | null>(LAST_BACKUP_AT_KEY, null),
      ]);
      const normalized = allNotes.map((n) => ({
        ...n,
        syncStatus: 'local' as const,
        footnotes: Array.isArray(n.footnotes) ? n.footnotes : [],
        tags: n.isLocked ? n.manualTags || [] : mergeNoteTags(n.manualTags || [], n.blocks || []),
      }));
      const notes = normalized
        .filter((n) => !n.deletedAt)
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);
      const trashedNotes = normalized
        .filter((n) => Boolean(n.deletedAt))
        .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));

      unlockedPasswords.clear();
      set((s) => ({
        folders,
        notes,
        trashedNotes,
        activeNoteId: notes.some((n) => n.id === s.activeNoteId) ? s.activeNoteId : notes[0]?.id || null,
        researchHistory: Array.isArray(hist) ? hist : [],
        lastVaultBackupAt: backupAt,
        unlockedNoteIds: {},
        editorSyncVersion: s.editorSyncVersion + 1,
      }));
    } catch (err) {
      console.error('[DB] reloadFromDisk failed:', err);
    }
  },

  refreshPermissions: async () => {
    const [micPermission, storagePersistence] = await Promise.all([
      queryMicrophonePermission(),
      queryStoragePersistence(),
    ]);
    set({ micPermission, storagePersistence });
  },

  requestMicAccess: async () => {
    const res = await requestMicrophonePermission();
    set({ micPermission: res.state });
    get().pushToast(res.message, res.granted ? 'success' : 'warning');
    return res.granted;
  },

  requestStorageProtection: async () => {
    const state = await requestStoragePersistence();
    set({ storagePersistence: state });
    if (state === 'persisted') {
      get().pushToast('영구 로컬 저장소 보호가 활성화되었습니다.', 'success');
      return true;
    }
    if (state === 'unsupported') {
      get().pushToast('이 브라우저는 영구 저장소 API를 별도 요구하지 않습니다.', 'info');
      return false;
    }
    get().pushToast('브라우저 정책상 자동 보호가 보류되었습니다. .sagobackup으로 정기 백업하세요.', 'info');
    return false;
  },

  setTheme: (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    set({ theme });
    setSetting('theme', theme).catch(() => undefined);
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  setDeviceModeSetting: (deviceModeSetting) => {
    set({ deviceModeSetting });
    setSetting('deviceModeSetting', deviceModeSetting).catch(() => undefined);
  },

  setLeftSidebarOpen: (leftSidebarOpen) => set({ leftSidebarOpen }),
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setRightPanelTab: (rightPanelTab) => set({ rightPanelTab }),
  setMobileTab: (mobileTab) => set({ mobileTab }),
  setMobileExploreView: (mobileExploreView) => set({ mobileExploreView }),
  setTabletRightDrawerOpen: (tabletRightDrawerOpen) => set({ tabletRightDrawerOpen }),
  setSearchModalOpen: (searchModalOpen) => set({ searchModalOpen }),
  setSettingsModalOpen: (settingsModalOpen) => set({ settingsModalOpen }),
  setGraphModalOpen: (graphModalOpen) => set({ graphModalOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setHistoryModalOpen: (historyModalOpen) => set({ historyModalOpen }),
  setLockModalOpen: (lockModalOpen) => set({ lockModalOpen }),
  setReviewModalOpen: (reviewModalOpen) => set({ reviewModalOpen }),
  setFindReplaceOpen: (findReplaceOpen) => set({ findReplaceOpen }),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),
  setPomodoroOpen: (pomodoroOpen) => set({ pomodoroOpen }),
  setSplitNoteId: (splitNoteId) =>
    set((s) => ({
      splitNoteId: splitNoteId && splitNoteId === s.activeNoteId ? null : splitNoteId,
    })),
  dismissBackupReminder: () => set({ backupReminderDismissed: true }),

  handleNativeBackButton: () => {
    const s = get();
    if (s.searchModalOpen) {
      set({ searchModalOpen: false });
      return true;
    }
    if (s.settingsModalOpen) {
      set({ settingsModalOpen: false });
      return true;
    }
    if (s.exportModalOpen) {
      set({ exportModalOpen: false });
      return true;
    }
    if (s.historyModalOpen) {
      set({ historyModalOpen: false });
      return true;
    }
    if (s.lockModalOpen) {
      set({ lockModalOpen: false });
      return true;
    }
    if (s.reviewModalOpen) {
      set({ reviewModalOpen: false });
      return true;
    }
    if (s.shortcutsModalOpen) {
      set({ shortcutsModalOpen: false });
      return true;
    }
    if (s.pomodoroOpen) {
      set({ pomodoroOpen: false });
      return true;
    }
    if (s.graphModalOpen) {
      set({ graphModalOpen: false });
      return true;
    }
    if (s.findReplaceOpen) {
      set({ findReplaceOpen: false });
      return true;
    }
    if (s.tabletRightDrawerOpen) {
      set({ tabletRightDrawerOpen: false });
      return true;
    }
    if (s.splitNoteId) {
      set({ splitNoteId: null });
      return true;
    }
    if (s.penConfig.zoomBoxOpen) {
      set((st) => ({ penConfig: { ...st.penConfig, zoomBoxOpen: false } }));
      return true;
    }
    if (s.mobileTab !== 'notes' && typeof window !== 'undefined' && window.innerWidth <= 767) {
      set({ mobileTab: 'notes' });
      return true;
    }
    return false;
  },

  setSelectedFolderId: (selectedFolderId) => set({ selectedFolderId, selectedTag: null }),
  setSelectedTag: (selectedTag) => set({ selectedTag, selectedFolderId: null }),

  rateReviewCard: (cardId, rating) => {
    const today = getTodayDateKey();
    set((s) => {
      const prev = s.reviewSchedules[cardId] || createInitialProgress(cardId);
      const next = calculateNextReview(prev, rating);
      const updated = { ...s.reviewSchedules, [cardId]: next };
      const nextStats: StudyStats = {
        ...s.studyStats,
        dailyReviews: {
          ...s.studyStats.dailyReviews,
          [today]: (s.studyStats.dailyReviews[today] || 0) + 1,
        },
      };
      setSetting(REVIEW_SCHEDULES_KEY, updated).catch(() => undefined);
      setSetting(STUDY_STATS_KEY, nextStats).catch(() => undefined);
      return { reviewSchedules: updated, studyStats: nextStats };
    });
  },

  recordStudyMinutes: (minutes, completedPomodoro = false) => {
    if (minutes <= 0 && !completedPomodoro) return;
    const today = getTodayDateKey();
    set((s) => {
      const nextStats: StudyStats = {
        dailyMinutes: {
          ...s.studyStats.dailyMinutes,
          [today]: (s.studyStats.dailyMinutes[today] || 0) + Math.max(0, Math.round(minutes)),
        },
        dailyReviews: s.studyStats.dailyReviews,
        totalPomodoros: s.studyStats.totalPomodoros + (completedPomodoro ? 1 : 0),
      };
      setSetting(STUDY_STATS_KEY, nextStats).catch(() => undefined);
      return { studyStats: nextStats };
    });
  },

  setResearchQuery: (researchQuery) => set({ researchQuery }),

  openGoogleResearch: (initialQuery) => {
    set((s) => ({
      researchQuery: initialQuery !== undefined ? initialQuery : s.researchQuery,
      rightPanelOpen: true,
      rightPanelTab: 'research',
      tabletRightDrawerOpen: true,
      mobileTab: window.innerWidth <= 767 ? 'graph' : s.mobileTab,
      mobileExploreView: 'research',
    }));
  },

  addResearchHistory: (query, vertical) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    set((s) => {
      const deduped = s.researchHistory.filter(
        (h) => !(h.query.toLowerCase() === trimmed.toLowerCase() && h.vertical === vertical)
      );
      const next: ResearchHistoryItem[] = [
        { id: createId('res'), query: trimmed, vertical, timestamp: Date.now() },
        ...deduped,
      ].slice(0, 20);
      setSetting('researchHistory', next).catch(() => undefined);
      return { researchHistory: next };
    });
  },

  removeResearchHistoryItem: (id) => {
    set((s) => {
      const next = s.researchHistory.filter((h) => h.id !== id);
      setSetting('researchHistory', next).catch(() => undefined);
      return { researchHistory: next };
    });
  },

  clearResearchHistory: () => {
    set({ researchHistory: [] });
    setSetting('researchHistory', []).catch(() => undefined);
  },

  appendBlockToActiveNote: (block) => {
    const { activeNoteId, notes, unlockedNoteIds } = get();
    if (!activeNoteId) {
      get().pushToast('삽입할 노트를 먼저 선택하세요.', 'warning');
      return;
    }
    const target = notes.find((n) => n.id === activeNoteId);
    if (!target) return;
    if (target.isLocked && !unlockedNoteIds[target.id]) {
      get().pushToast('잠긴 노트의 암호를 먼저 해제해 주세요.', 'warning');
      return;
    }
    get().updateNoteBlocks(activeNoteId, [...target.blocks, block], true);
    set((s) => ({ editorSyncVersion: s.editorSyncVersion + 1 }));
    get().pushToast('조사 자료를 현재 노트에 삽입했습니다.', 'success');
  },

  appendFootnoteToActiveNote: (content) => {
    const { activeNoteId, notes, unlockedNoteIds } = get();
    if (!activeNoteId) {
      get().pushToast('각주를 추가할 노트를 먼저 선택하세요.', 'warning');
      return;
    }
    const target = notes.find((n) => n.id === activeNoteId);
    if (!target) return;
    if (target.isLocked && !unlockedNoteIds[target.id]) {
      get().pushToast('잠긴 노트의 암호를 먼저 해제해 주세요.', 'warning');
      return;
    }
    const nextFn: NoteFootnote = {
      id: createId('fn'),
      content,
      createdAt: Date.now(),
    };
    get().updateNoteFootnotes(activeNoteId, [...(target.footnotes || []), nextFn]);
    get().pushToast('출처를 현재 노트의 각주 목록에 추가했습니다.', 'success');
  },

  ingestSharedContent: async (shared) => {
    const blocks: NoteBlock[] = [createEmptyBlock('timestamp')];
    if (shared.url) {
      const bm = createEmptyBlock('bookmark');
      bm.bookmarkTitle = shared.title || shared.url;
      bm.bookmarkUrl = shared.url;
      bm.bookmarkDescription = shared.text || '외부 앱에서 Sago Notes로 공유된 링크';
      blocks.push(bm);
    }
    if (shared.text) {
      blocks.push(createEmptyBlock('paragraph', escapeHtml(shared.text)));
    }
    const note = await get().createNote({
      title: shared.title || '외부 공유 스크랩',
    });
    get().updateNoteBlocks(note.id, blocks, true);
    get().addManualTag(note.id, '공유스크랩');
    get().pushToast(`공유된 콘텐츠를 '${note.title}' 노트로 가져왔습니다.`, 'success');
    return note;
  },

  ingestNativeFileOpen: async (payload) => {
    try {
      const file = base64ToFile(payload.base64, payload.name);
      if (payload.name.toLowerCase().endsWith('.sagobackup')) {
        await get().importVaultBackup(file, 'merge');
      } else {
        await get().importSagoFromFile(file);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '파일 열기 오류';
      get().pushToast(`외부 파일 열기 실패: ${msg}`, 'error');
    }
  },

  toggleStudyHideAll: () => {
    const nextHide = !get().studyHideAll;
    const { activeNoteId, notes, unlockedNoteIds } = get();
    set({ studyHideAll: nextHide });

    if (activeNoteId) {
      const target = notes.find((n) => n.id === activeNoteId);
      if (target && (!target.isLocked || unlockedNoteIds[target.id])) {
        const revealedVal = nextHide ? 'false' : 'true';
        const updatedBlocks = target.blocks.map((b) => {
          let content = b.content;
          if (content && content.includes('sago-cloze')) {
            content = content.replace(/data-revealed="(true|false)"/g, `data-revealed="${revealedVal}"`);
          }
          if (b.type === 'quiz') return { ...b, content, quizRevealed: !nextHide };
          if (b.type === 'clozeBlock') return { ...b, content, clozeRevealed: !nextHide };
          if (b.type === 'pdf' && b.pdfPageClozes) {
            const nextPdfClozes: Record<number, CanvasClozeRegion[]> = {};
            for (const [pageKey, list] of Object.entries(b.pdfPageClozes)) {
              nextPdfClozes[Number(pageKey)] = (list || []).map((c) => ({
                ...c,
                revealed: !nextHide,
              }));
            }
            return { ...b, content, pdfPageClozes: nextPdfClozes };
          }
          if (b.type === 'sketch' && b.sketchClozes) {
            return {
              ...b,
              content,
              sketchClozes: b.sketchClozes.map((c) => ({ ...c, revealed: !nextHide })),
            };
          }
          return { ...b, content };
        });
        const updatedClozes = (target.canvasClozes || []).map((c) => ({
          ...c,
          revealed: !nextHide,
        }));
        const updatedNote: Note = {
          ...target,
          blocks: updatedBlocks,
          canvasClozes: updatedClozes,
          updatedAt: Date.now(),
        };
        set((s) => ({
          notes: s.notes.map((n) => (n.id === activeNoteId ? updatedNote : n)),
          editorSyncVersion: s.editorSyncVersion + 1,
        }));
        scheduleNotePersist(updatedNote);
      }
    }

    get().pushToast(
      nextHide ? '암기 모드: 텍스트·퀴즈·PDF·캔버스 정답을 모두 숨겼습니다.' : '학습 보기: 모든 정답을 표시했습니다.',
      'info'
    );
  },

  pushToast: (text, tone = 'info', action) => {
    const id = createId('toast');
    set((s) => ({
      toasts: [
        ...s.toasts.slice(-3),
        { id, text, tone, actionLabel: action?.label, onAction: action?.onAction },
      ],
    }));
    setTimeout(() => {
      get().dismissToast(id);
    }, action ? 5200 : 3400);
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  updatePenConfig: (patch) => {
    set((s) => ({
      penConfig: { ...s.penConfig, ...patch },
    }));
  },

  setActiveCanvasTarget: (target) => {
    set((s) => ({
      penConfig: {
        ...s.penConfig,
        activeCanvasTarget: target,
        toolbarVisible: target !== 'page' ? true : s.penConfig.toolbarVisible,
        inputMode: target !== 'page' ? 'locked' : s.penConfig.inputMode,
      },
    }));
  },

  applyPenPreset: (presetId) => {
    const { penConfig } = get();
    const preset = penConfig.presets.find((p) => p.id === presetId);
    if (!preset) return;
    const isHl = preset.tool === 'highlighter';
    const patch: Partial<PenConfig> = {
      activeTool: preset.tool,
      activePresetId: preset.id,
      ...(isHl
        ? { highlighterColor: preset.color, highlighterWidth: preset.width }
        : { color: preset.color, width: preset.width }),
    };
    // Only auto-unlock page canvas if we are targeting the global page (NOT inside PDF or Sketch!)
    if (penConfig.activeCanvasTarget === 'page' && penConfig.inputMode === 'locked') {
      patch.inputMode = 'pen-only';
    }
    set((s) => ({ penConfig: { ...s.penConfig, ...patch } }));
  },

  saveCurrentPenToPreset: (slotIndex, customName) => {
    const { penConfig } = get();
    const tool = penConfig.activeTool;
    const validPenTools: PenToolType[] = [
      'pencil',
      'mechanical',
      'ballpoint',
      'fountain',
      'highlighter',
      'shape',
    ];
    if (!validPenTools.includes(tool as PenToolType)) {
      get().pushToast('펜·형광펜·도형 도구를 선택한 상태에서 프리셋을 저장해 주세요.', 'warning');
      return;
    }
    const penTool = tool as PenToolType;
    const isHl = penTool === 'highlighter';
    const nextPresets = [...penConfig.presets];
    const existing = nextPresets[slotIndex];
    const updated: PenPreset = {
      id: existing?.id || createId('preset'),
      name: customName?.trim() || existing?.name || `프리셋 ${slotIndex + 1}`,
      tool: penTool,
      color: isHl ? penConfig.highlighterColor : penConfig.color,
      width: isHl ? penConfig.highlighterWidth : penConfig.width,
    };
    if (slotIndex >= 0 && slotIndex < nextPresets.length) {
      nextPresets[slotIndex] = updated;
    } else if (nextPresets.length < 6) {
      nextPresets.push(updated);
    }
    set((s) => ({
      penConfig: { ...s.penConfig, presets: nextPresets, activePresetId: updated.id },
    }));
    setSetting(PEN_PRESETS_KEY, nextPresets).catch(() => undefined);
    get().pushToast(`'${updated.name}' 펜 프리셋을 저장했습니다.`, 'success');
  },

  resetPenPresets: () => {
    set((s) => ({
      penConfig: {
        ...s.penConfig,
        presets: DEFAULT_PEN_PRESETS,
        activePresetId: DEFAULT_PEN_PRESETS[0].id,
      },
    }));
    setSetting(PEN_PRESETS_KEY, DEFAULT_PEN_PRESETS).catch(() => undefined);
    get().pushToast('펜 프리셋을 기본값으로 복원했습니다.', 'info');
  },

  togglePenToolbar: () => {
    set((s) => {
      const nextVisible = !s.penConfig.toolbarVisible;
      const onSubCanvas = s.penConfig.activeCanvasTarget !== 'page';
      const nextInputMode = onSubCanvas
        ? 'locked'
        : nextVisible && s.penConfig.inputMode === 'locked'
        ? 'pen-only'
        : !nextVisible
        ? 'locked'
        : s.penConfig.inputMode;
      return {
        penConfig: {
          ...s.penConfig,
          toolbarVisible: nextVisible,
          inputMode: nextInputMode,
          zoomBoxOpen: nextVisible ? s.penConfig.zoomBoxOpen : false,
        },
      };
    });
  },

  createFolder: async (name, parentId = null) => {
    const trimmed = name.trim() || '새 폴더';
    const siblings = get().folders.filter((f) => f.parentId === parentId);
    const now = Date.now();
    const folder: Folder = {
      id: createId('fld'),
      name: trimmed,
      parentId,
      createdAt: now,
      updatedAt: now,
      order: siblings.length,
    };
    await db.folders.put(folder).catch(() => undefined);
    set((s) => ({ folders: [...s.folders, folder] }));
    get().pushToast(`'${trimmed}' 폴더를 생성했습니다.`, 'success');
    return folder;
  },

  renameFolder: async (folderId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const now = Date.now();
    await db.folders.update(folderId, { name: trimmed, updatedAt: now }).catch(() => undefined);
    set((s) => ({
      folders: s.folders.map((f) => (f.id === folderId ? { ...f, name: trimmed, updatedAt: now } : f)),
    }));
    get().pushToast(`폴더 이름을 '${trimmed}'(으)로 변경했습니다.`, 'success');
  },

  deleteFolder: async (folderId) => {
    const allFolders = get().folders;
    const toRemove = new Set<string>([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of allFolders) {
        if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
          toRemove.add(f.id);
          added = true;
        }
      }
    }

    await db.folders.bulkDelete(Array.from(toRemove)).catch(() => undefined);

    const now = Date.now();
    const updatedNotes = get().notes.map((n) => {
      if (n.folderId && toRemove.has(n.folderId)) {
        const updated: Note = { ...n, folderId: null, updatedAt: now, syncStatus: 'local' };
        persistNoteToDisk(updated).catch(() => undefined);
        return updated;
      }
      return n;
    });

    set((s) => ({
      folders: s.folders.filter((f) => !toRemove.has(f.id)),
      notes: updatedNotes,
      selectedFolderId: s.selectedFolderId && toRemove.has(s.selectedFolderId) ? null : s.selectedFolderId,
    }));
    get().pushToast('폴더를 삭제했습니다. 내부 노트는 최상위로 이동되었습니다.', 'info');
  },

  setActiveNote: (noteId) => {
    set({ activeNoteId: noteId, mobileTab: 'editor' });
    setSetting('activeNoteId', noteId).catch(() => undefined);
  },

  createNote: async (options) => {
    const now = Date.now();
    const state = get();
    const folderId = options?.folderId !== undefined ? options.folderId : state.selectedFolderId;
    const note: Note = {
      id: createId('note'),
      title: options?.title ?? '제목 없는 노트',
      icon: '📝',
      folderId: folderId ?? null,
      blocks: [createEmptyBlock('paragraph', '')],
      footnotes: [],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1050,
      canvasMode: options?.canvasMode || 'overlay',
      paperStyle: options?.paperStyle || 'blank',
      manualTags: state.selectedTag ? [state.selectedTag] : [],
      tags: state.selectedTag ? [state.selectedTag] : [],
      links: [],
      isPinned: false,
      isLocked: false,
      encryptedPayload: null,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      deletedAt: null,
    };

    await db.notes.put(note).catch(() => undefined);
    set((s) => ({
      notes: [note, ...s.notes],
      activeNoteId: note.id,
      mobileTab: 'editor',
    }));
    setSetting('activeNoteId', note.id).catch(() => undefined);
    return note;
  },

  openOrCreateNoteByTitle: async (title) => {
    const cleaned = title.trim();
    const existing = get().notes.find((n) => n.title.trim().toLowerCase() === cleaned.toLowerCase());
    if (existing) {
      get().setActiveNote(existing.id);
      return existing;
    }
    const created = await get().createNote({ title: cleaned });
    get().pushToast(`'${cleaned}' 새 노트를 생성하고 연결했습니다.`, 'success');
    return created;
  },

  /** Soft-delete note into 30-day Trash with instant Undo toast */
  deleteNote: async (noteId) => {
    const note = get().notes.find((n) => n.id === noteId);
    if (!note) return;

    const trashed: Note = {
      ...note,
      deletedAt: Date.now(),
      isPinned: false,
    };
    await persistNoteToDisk(trashed);

    set((s) => {
      const remaining = s.notes.filter((n) => n.id !== noteId);
      const nextActive = s.activeNoteId === noteId ? remaining[0]?.id || null : s.activeNoteId;
      return {
        notes: remaining,
        trashedNotes: [trashed, ...s.trashedNotes.filter((t) => t.id !== noteId)],
        activeNoteId: nextActive,
      };
    });

    get().pushToast(`'${note.title}' 노트를 휴지통으로 이동했습니다 (30일 보관).`, 'info', {
      label: '실행 취소',
      onAction: () => {
        get().restoreNoteFromTrash(noteId).catch(() => undefined);
      },
    });
  },

  restoreNoteFromTrash: async (noteId) => {
    const target = get().trashedNotes.find((n) => n.id === noteId);
    if (!target) return;

    const restored: Note = {
      ...target,
      deletedAt: null,
      updatedAt: Date.now(),
    };
    await persistNoteToDisk(restored);

    set((s) => ({
      trashedNotes: s.trashedNotes.filter((n) => n.id !== noteId),
      notes: [restored, ...s.notes].sort(
        (a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt
      ),
      activeNoteId: restored.id,
    }));
    get().pushToast(`'${restored.title}' 노트를 복원했습니다.`, 'success');
  },

  permanentlyDeleteNote: async (noteId) => {
    const target = get().trashedNotes.find((n) => n.id === noteId);
    if (!target) return;

    unlockedPasswords.delete(noteId);
    revokeCachedObjectUrlsForNote(noteId);
    await db.notes.delete(noteId).catch(() => undefined);
    await db.assets.where('noteId').equals(noteId).delete().catch(() => undefined);
    await db.snapshots.where('noteId').equals(noteId).delete().catch(() => undefined);

    set((s) => ({
      trashedNotes: s.trashedNotes.filter((n) => n.id !== noteId),
    }));
    get().pushToast(`'${target.title}' 노트를 영구 삭제했습니다.`, 'info');
  },

  emptyTrash: async () => {
    const ids = get().trashedNotes.map((n) => n.id);
    if (ids.length === 0) return;
    for (const id of ids) {
      unlockedPasswords.delete(id);
      revokeCachedObjectUrlsForNote(id);
      await db.assets.where('noteId').equals(id).delete().catch(() => undefined);
      await db.snapshots.where('noteId').equals(id).delete().catch(() => undefined);
    }
    await db.notes.bulkDelete(ids).catch(() => undefined);
    set({ trashedNotes: [] });
    get().pushToast(`휴지통의 노트 ${ids.length}개를 영구 삭제했습니다.`, 'info');
  },

  createNoteFromTemplate: async (templateId, folderId) => {
    const meta = getStudyTemplateMeta(templateId);
    const now = Date.now();
    const blocks = createTemplateBlocks(templateId);
    const note: Note = {
      id: createId('note'),
      title: `${meta.name}`,
      icon: meta.icon,
      folderId: folderId !== undefined ? folderId : get().selectedFolderId,
      blocks,
      footnotes: [],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1120,
      canvasMode: 'overlay',
      paperStyle: 'lined',
      tags: [...meta.defaultTags],
      manualTags: [...meta.defaultTags],
      links: extractWikiLinks(blocks),
      isPinned: false,
      isLocked: false,
      encryptedPayload: null,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      deletedAt: null,
    };
    await db.notes.put(note).catch(() => undefined);
    set((s) => ({
      notes: [note, ...s.notes],
      activeNoteId: note.id,
      mobileTab: 'editor',
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    setSetting('activeNoteId', note.id).catch(() => undefined);
    get().pushToast(`'${meta.name}' 학습 템플릿 노트를 생성했습니다.`, 'success');
    return note;
  },

  duplicateNote: async (noteId) => {
    const src = get().notes.find((n) => n.id === noteId);
    if (!src) return null;
    if (src.isLocked && !get().unlockedNoteIds[src.id]) {
      get().pushToast('잠긴 노트는 암호 해제 후 복제할 수 있습니다.', 'warning');
      return null;
    }
    const now = Date.now();
    const newNoteId = createId('note');
    const clonedBlocks = structuredClone(src.blocks);

    // Deep-clone referenced db.assets so permanently deleting the source note NEVER breaks the copy!
    const assetIdMap = new Map<string, string>();
    const ramPassword = unlockedPasswords.get(src.id);
    for (const blk of clonedBlocks) {
      if (!blk.assetId) continue;
      let mappedId = assetIdMap.get(blk.assetId);
      if (!mappedId) {
        try {
          const origAsset = await db.assets.get(blk.assetId);
          if (origAsset) {
            mappedId = createId('ast');
            let blobToStore = origAsset.blob;
            if (origAsset.isEncrypted && ramPassword) {
              blobToStore = await decryptBinaryBlob(origAsset.blob, ramPassword, origAsset.mimeType);
            }
            const clonedAsset: NoteAsset = {
              ...origAsset,
              id: mappedId,
              noteId: newNoteId,
              filename: `${mappedId}_${origAsset.originalName}`,
              blob: blobToStore,
              isEncrypted: false,
              createdAt: now,
            };
            await db.assets.put(clonedAsset);
            assetIdMap.set(blk.assetId, mappedId);
          }
        } catch {
          mappedId = blk.assetId;
        }
      }
      if (mappedId) {
        blk.assetId = mappedId;
      }
    }

    const copy: Note = {
      ...structuredClone(src),
      id: newNoteId,
      title: `${src.title} (사본)`,
      blocks: clonedBlocks,
      isPinned: false,
      isLocked: false,
      encryptedPayload: null,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    };
    await db.notes.put(copy).catch(() => undefined);
    set((s) => ({ notes: [copy, ...s.notes], activeNoteId: copy.id }));
    get().pushToast('노트와 첨부 미디어를 독립 복제했습니다.', 'success');
    return copy;
  },

  moveNoteToFolder: async (noteId, folderId) => {
    const now = Date.now();
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      folderId,
      updatedAt: now,
      syncStatus: 'local',
    };
    await persistNoteToDisk(updated);
    set((s) => ({ notes: s.notes.map((n) => (n.id === noteId ? updated : n)) }));
  },

  togglePinNote: async (noteId) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      isPinned: !target.isPinned,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    await persistNoteToDisk(updated);
    set((s) => ({
      notes: s.notes
        .map((n) => (n.id === noteId ? updated : n))
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt),
    }));
  },

  updateNoteTitle: (noteId, title) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;

    const oldTrimmed = target.title.trim();
    const newTrimmed = title.trim();
    const shouldRefactorLinks = Boolean(
      oldTrimmed &&
        newTrimmed &&
        oldTrimmed.toLowerCase() !== newTrimmed.toLowerCase()
    );

    const nextDocHistory = recordDocHistory(state.docHistory, target, false);
    const now = Date.now();
    const updatedTarget: Note = {
      ...target,
      title,
      updatedAt: now,
      syncStatus: 'local',
    };

    const refactoredNotes: Note[] = [];
    const oldEscapedHtml = escapeHtml(oldTrimmed);
    const newEscapedHtml = escapeHtml(newTrimmed);
    const attrRegex = shouldRefactorLinks
      ? new RegExp(
          `(data-note-title=")${escapeRegExpLiteral(oldEscapedHtml)}("[^>]*>\\s*(?:\\[\\[)?)${escapeRegExpLiteral(
            oldEscapedHtml
          )}((?:\\]\\])?\\s*<)`,
          'gi'
        )
      : null;
    const rawWikiRegex = shouldRefactorLinks
      ? new RegExp(`\\[\\[${escapeRegExpLiteral(oldTrimmed)}\\]\\]`, 'gi')
      : null;

    const nextNotes = state.notes.map((n) => {
      if (n.id === noteId) return updatedTarget;
      if (!shouldRefactorLinks || (n.isLocked && !state.unlockedNoteIds[n.id])) return n;

      const hasRef = n.links.some((l) => l.trim().toLowerCase() === oldTrimmed.toLowerCase());
      if (!hasRef) return n;

      let changed = false;
      const nextBlocks = n.blocks.map((blk) => {
        if (!blk.content) return blk;
        let nextContent = blk.content;
        if (attrRegex) {
          nextContent = nextContent.replace(attrRegex, `$1${newEscapedHtml}$2${newEscapedHtml}$3`);
        }
        if (rawWikiRegex) {
          nextContent = nextContent.replace(rawWikiRegex, `[[${newTrimmed}]]`);
        }
        if (nextContent !== blk.content) {
          changed = true;
          return { ...blk, content: nextContent };
        }
        return blk;
      });

      if (!changed) return n;
      const refactored: Note = {
        ...n,
        blocks: nextBlocks,
        links: extractWikiLinks(nextBlocks),
        updatedAt: now,
        syncStatus: 'local',
      };
      refactoredNotes.push(refactored);
      return refactored;
    });

    set((s) => ({
      notes: nextNotes,
      docHistory: nextDocHistory,
      editorSyncVersion: refactoredNotes.length > 0 ? s.editorSyncVersion + 1 : s.editorSyncVersion,
    }));

    scheduleNotePersist(updatedTarget);
    for (const rn of refactoredNotes) {
      scheduleNotePersist(rn);
    }
  },

  updateNoteIcon: (noteId, icon) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      icon,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  updateNoteBlocks: (noteId, blocks, forceCheckpoint = false) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const structuralChange = forceCheckpoint || blocks.length !== target.blocks.length;
    const nextDocHistory = recordDocHistory(state.docHistory, target, structuralChange);
    const tags = mergeNoteTags(target.manualTags, blocks);
    const links = extractWikiLinks(blocks);
    const updated: Note = {
      ...target,
      blocks,
      tags,
      links,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set({
      notes: state.notes.map((n) => (n.id === noteId ? updated : n)),
      docHistory: nextDocHistory,
    });
    scheduleNotePersist(updated);
  },

  addManualTag: (noteId, rawTag) => {
    const tag = rawTag.replace(/^#/, '').trim();
    if (!tag) return;
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const manualTags = Array.from(new Set([...target.manualTags, tag]));
    const updated: Note = {
      ...target,
      manualTags,
      tags: mergeNoteTags(manualTags, target.blocks),
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  removeTag: (noteId, rawTag) => {
    const tag = rawTag.replace(/^#/, '').trim();
    if (!tag) return;
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;

    const nextDocHistory = recordDocHistory(state.docHistory, target, true);
    const manualTags = target.manualTags.filter((t) => t !== tag);
    const cleanedBlocks = stripHashtagFromBlocks(target.blocks, tag);
    const nextTags = mergeNoteTags(manualTags, cleanedBlocks).filter((t) => t !== tag);

    const updated: Note = {
      ...target,
      manualTags,
      blocks: cleanedBlocks,
      tags: nextTags,
      links: extractWikiLinks(cleanedBlocks),
      updatedAt: Date.now(),
      syncStatus: 'local',
    };

    const nextNotes = state.notes.map((n) => (n.id === noteId ? updated : n));
    const stillExistsAnywhere = nextNotes.some((n) => n.tags.includes(tag));

    set((s) => ({
      notes: nextNotes,
      docHistory: nextDocHistory,
      selectedTag: s.selectedTag === tag && !stillExistsAnywhere ? null : s.selectedTag,
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    scheduleNotePersist(updated);
    get().pushToast(`'#${tag}' 태그를 삭제했습니다.`, 'info');
  },

  updateNoteFootnotes: (noteId, footnotes, blocksOverride) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const nextDocHistory = recordDocHistory(state.docHistory, target, true);
    const baseBlocks = blocksOverride ?? target.blocks;
    const syncedBlocks = syncFootnoteNumbersInBlocks(baseBlocks, footnotes);
    const updated: Note = {
      ...target,
      blocks: syncedBlocks,
      footnotes,
      tags: mergeNoteTags(target.manualTags, syncedBlocks),
      links: extractWikiLinks(syncedBlocks),
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? updated : n)),
      docHistory: nextDocHistory,
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    scheduleNotePersist(updated);
  },

  deleteNoteFootnote: (noteId, footnoteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const nextDocHistory = recordDocHistory(state.docHistory, target, true);
    const nextFootnotes = (target.footnotes || []).filter((fn) => fn.id !== footnoteId);
    const withoutRef = removeFootnoteRefFromBlocks(target.blocks, footnoteId);
    const renumberedBlocks = syncFootnoteNumbersInBlocks(withoutRef, nextFootnotes);
    const updated: Note = {
      ...target,
      blocks: renumberedBlocks,
      footnotes: nextFootnotes,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? updated : n)),
      docHistory: nextDocHistory,
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    scheduleNotePersist(updated);
    get().pushToast('각주와 본문 참조 번호를 삭제했습니다.', 'info');
  },

  updateNoteCanvasSettings: (noteId, patch) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      ...patch,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  flushSaveActiveNote: async () => {
    const { activeNoteId, notes } = get();
    if (!activeNoteId) return;
    const note = notes.find((n) => n.id === activeNoteId);
    if (!note) return;
    const pending = saveTimers.get(note.id);
    if (pending) {
      clearTimeout(pending);
      saveTimers.delete(note.id);
    }
    await persistNoteToDisk(note);
    get().pushToast(
      note.isLocked ? '암호화된 노트를 로컬 DB에 즉시 저장했습니다.' : '로컬 IndexedDB에 즉시 저장되었습니다.',
      'success'
    );
  },

  undoDocument: (noteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    const entry = state.docHistory[noteId];
    if (!target || !entry || entry.past.length === 0) return;

    const prevSnap = entry.past[entry.past.length - 1];
    const currSnap: DocSnapshot = {
      title: target.title,
      blocks: structuredClone(target.blocks),
      footnotes: structuredClone(target.footnotes || []),
    };

    const updated: Note = {
      ...target,
      title: prevSnap.title,
      blocks: prevSnap.blocks,
      footnotes: prevSnap.footnotes,
      tags: mergeNoteTags(target.manualTags, prevSnap.blocks),
      links: extractWikiLinks(prevSnap.blocks),
      updatedAt: Date.now(),
    };

    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? updated : n)),
      docHistory: {
        ...s.docHistory,
        [noteId]: {
          past: entry.past.slice(0, -1),
          future: [currSnap, ...entry.future.slice(0, 39)],
        },
      },
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    scheduleNotePersist(updated);
  },

  redoDocument: (noteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    const entry = state.docHistory[noteId];
    if (!target || !entry || entry.future.length === 0) return;

    const nextSnap = entry.future[0];
    const currSnap: DocSnapshot = {
      title: target.title,
      blocks: structuredClone(target.blocks),
      footnotes: structuredClone(target.footnotes || []),
    };

    const updated: Note = {
      ...target,
      title: nextSnap.title,
      blocks: nextSnap.blocks,
      footnotes: nextSnap.footnotes,
      tags: mergeNoteTags(target.manualTags, nextSnap.blocks),
      links: extractWikiLinks(nextSnap.blocks),
      updatedAt: Date.now(),
    };

    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? updated : n)),
      docHistory: {
        ...s.docHistory,
        [noteId]: {
          past: [...entry.past.slice(-39), currSnap],
          future: entry.future.slice(1),
        },
      },
      editorSyncVersion: s.editorSyncVersion + 1,
    }));
    scheduleNotePersist(updated);
  },

  lockNoteWithPassword: async (noteId, password, hint) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return false;
    try {
      const encryptedPayload = await encryptNoteSecret(
        {
          blocks: target.blocks,
          footnotes: target.footnotes || [],
          strokes: target.strokes || [],
          canvasClozes: target.canvasClozes || [],
        },
        password,
        hint
      );

      // Also encrypt all attached media binaries (PDFs, images, audio) at rest in IndexedDB
      const attachedAssets = await db.assets.where('noteId').equals(noteId).toArray().catch(() => []);
      for (const asset of attachedAssets) {
        if (!asset.isEncrypted) {
          const encBlob = await encryptBinaryBlob(asset.blob, password);
          await db.assets
            .put({
              ...asset,
              blob: encBlob,
              size: encBlob.size,
              isEncrypted: true,
            })
            .catch(() => undefined);
        }
      }

      unlockedPasswords.delete(noteId);
      revokeCachedObjectUrlsForNote(noteId);

      const lockedNote: Note = {
        ...target,
        isLocked: true,
        encryptedPayload,
        blocks: [],
        footnotes: [],
        strokes: [],
        canvasClozes: [],
        links: [],
        tags: target.manualTags || [],
        updatedAt: Date.now(),
      };

      await db.notes.put(lockedNote).catch(() => undefined);
      set((s) => {
        const nextUnlocked = { ...s.unlockedNoteIds };
        delete nextUnlocked[noteId];
        return {
          notes: s.notes.map((n) => (n.id === noteId ? lockedNote : n)),
          unlockedNoteIds: nextUnlocked,
          editorSyncVersion: s.editorSyncVersion + 1,
        };
      });
      get().pushToast('AES-GCM 256비트 암호화로 노트 본문·필기·첨부 미디어를 잠갔습니다.', 'success');
      return true;
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : '노트 잠금 설정에 실패했습니다.', 'error');
      return false;
    }
  },

  unlockNoteWithPassword: async (noteId, password) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target || !target.encryptedPayload) return false;
    try {
      const decrypted = await decryptNoteSecret(target.encryptedPayload, password);
      unlockedPasswords.set(noteId, password);
      const hydrated: Note = {
        ...target,
        blocks: decrypted.blocks.length > 0 ? decrypted.blocks : [createEmptyBlock('paragraph', '')],
        footnotes: decrypted.footnotes,
        strokes: decrypted.strokes,
        canvasClozes: decrypted.canvasClozes,
        tags: mergeNoteTags(target.manualTags || [], decrypted.blocks),
        links: extractWikiLinks(decrypted.blocks),
      };
      set((s) => ({
        notes: s.notes.map((n) => (n.id === noteId ? hydrated : n)),
        unlockedNoteIds: { ...s.unlockedNoteIds, [noteId]: true },
        editorSyncVersion: s.editorSyncVersion + 1,
      }));
      get().pushToast('암호가 확인되어 노트를 열었습니다. 저장 시 자동으로 다시 암호화됩니다.', 'success');
      return true;
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : '암호가 올바르지 않습니다.', 'error');
      return false;
    }
  },

  relockNote: (noteId) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target || !target.isLocked) return;

    // Persist latest changes encrypted before clearing RAM & decrypted media URLs
    persistNoteToDisk(target)
      .then(async () => {
        unlockedPasswords.delete(noteId);
        revokeCachedObjectUrlsForNote(noteId);
        const onDisk = await db.notes.get(noteId).catch(() => undefined);
        const relocked: Note = onDisk
          ? {
              ...onDisk,
              blocks: [],
              footnotes: [],
              strokes: [],
              canvasClozes: [],
              links: [],
              tags: onDisk.manualTags || [],
            }
          : {
              ...target,
              blocks: [],
              footnotes: [],
              strokes: [],
              canvasClozes: [],
              links: [],
              tags: target.manualTags || [],
            };
        set((s) => {
          const nextUnlocked = { ...s.unlockedNoteIds };
          delete nextUnlocked[noteId];
          return {
            notes: s.notes.map((n) => (n.id === noteId ? relocked : n)),
            unlockedNoteIds: nextUnlocked,
            editorSyncVersion: s.editorSyncVersion + 1,
          };
        });
        get().pushToast('노트를 다시 잠그고 메모리 캐시를 정리했습니다.', 'info');
      })
      .catch(() => undefined);
  },

  removeNoteLock: async (noteId, password) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target || !target.encryptedPayload) return false;
    try {
      const decrypted = await decryptNoteSecret(target.encryptedPayload, password);

      // Decrypt attached encrypted media binaries back to plaintext
      const attachedAssets = await db.assets.where('noteId').equals(noteId).toArray().catch(() => []);
      for (const asset of attachedAssets) {
        if (asset.isEncrypted) {
          const plainBlob = await decryptBinaryBlob(asset.blob, asset.mimeType, password);
          await db.assets
            .put({
              ...asset,
              blob: plainBlob,
              size: plainBlob.size,
              isEncrypted: false,
            })
            .catch(() => undefined);
        }
      }

      unlockedPasswords.delete(noteId);
      revokeCachedObjectUrlsForNote(noteId);

      const plainBlocks =
        get().unlockedNoteIds[noteId] && target.blocks.length > 0 ? target.blocks : decrypted.blocks;
      const plainFootnotes = get().unlockedNoteIds[noteId] ? target.footnotes : decrypted.footnotes;
      const plainStrokes = get().unlockedNoteIds[noteId] ? target.strokes : decrypted.strokes;
      const plainClozes = get().unlockedNoteIds[noteId] ? target.canvasClozes : decrypted.canvasClozes;

      const unlockedNote: Note = {
        ...target,
        isLocked: false,
        encryptedPayload: null,
        blocks: plainBlocks.length > 0 ? plainBlocks : [createEmptyBlock('paragraph', '')],
        footnotes: plainFootnotes,
        strokes: plainStrokes,
        canvasClozes: plainClozes,
        tags: mergeNoteTags(target.manualTags || [], plainBlocks),
        links: extractWikiLinks(plainBlocks),
        updatedAt: Date.now(),
      };
      await db.notes.put(unlockedNote).catch(() => undefined);
      set((s) => {
        const nextUnlocked = { ...s.unlockedNoteIds };
        delete nextUnlocked[noteId];
        return {
          notes: s.notes.map((n) => (n.id === noteId ? unlockedNote : n)),
          unlockedNoteIds: nextUnlocked,
          editorSyncVersion: s.editorSyncVersion + 1,
        };
      });
      get().pushToast('노트 및 첨부 미디어의 암호 잠금을 영구 해제했습니다.', 'success');
      return true;
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : '암호가 올바르지 않습니다.', 'error');
      return false;
    }
  },

  createManualSnapshot: async (noteId, label) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return null;
    if (target.isLocked && !get().unlockedNoteIds[noteId]) {
      get().pushToast('잠긴 노트는 암호 해제 후 스냅샷을 저장할 수 있습니다.', 'warning');
      return null;
    }
    const now = Date.now();
    const snap: NoteSnapshot = {
      id: createId('snp'),
      noteId,
      label: label?.trim() || `수동 스냅샷 (${formatDateTimeStamp(new Date(now))})`,
      kind: 'manual',
      title: target.title,
      blocks: structuredClone(target.blocks),
      footnotes: structuredClone(target.footnotes || []),
      strokes: structuredClone(target.strokes || []),
      canvasClozes: structuredClone(target.canvasClozes || []),
      createdAt: now,
    };
    await db.snapshots.put(snap).catch(() => undefined);
    get().pushToast(`'${snap.label}' 스냅샷을 저장했습니다.`, 'success');
    return snap;
  },

  listNoteSnapshots: async (noteId) => {
    try {
      const list = await db.snapshots.where('noteId').equals(noteId).toArray();
      return list.sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  },

  restoreNoteSnapshot: async (noteId, snapshotId) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return false;
    try {
      const snap = await db.snapshots.get(snapshotId);
      if (!snap) return false;

      // Save safety checkpoint before restoring
      await get().createManualSnapshot(noteId, '복원 직전 안전 백업');

      const restored: Note = {
        ...target,
        title: snap.title,
        blocks: structuredClone(snap.blocks),
        footnotes: structuredClone(snap.footnotes || []),
        strokes: structuredClone(snap.strokes || []),
        canvasClozes: structuredClone(snap.canvasClozes || []),
        tags: mergeNoteTags(target.manualTags || [], snap.blocks),
        links: extractWikiLinks(snap.blocks),
        updatedAt: Date.now(),
      };

      set((s) => ({
        notes: s.notes.map((n) => (n.id === noteId ? restored : n)),
        editorSyncVersion: s.editorSyncVersion + 1,
      }));
      await persistNoteToDisk(restored);
      get().pushToast(`'${snap.label}' 시점으로 노트를 복원했습니다.`, 'success');
      return true;
    } catch {
      get().pushToast('스냅샷 복원 중 오류가 발생했습니다.', 'error');
      return false;
    }
  },

  deleteNoteSnapshot: async (snapshotId) => {
    await db.snapshots.delete(snapshotId).catch(() => undefined);
  },

  commitNoteStrokes: (noteId, nextStrokes, recordHistory = true) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;

    let nextHistory = state.strokeHistory;
    if (recordHistory) {
      const prevEntry = state.strokeHistory[noteId] || { past: [], future: [] };
      nextHistory = {
        ...state.strokeHistory,
        [noteId]: {
          past: [...prevEntry.past.slice(-39), target.strokes],
          future: [],
        },
      };
    }

    const updated: Note = {
      ...target,
      strokes: nextStrokes,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };

    set({
      notes: state.notes.map((n) => (n.id === noteId ? updated : n)),
      strokeHistory: nextHistory,
    });
    scheduleNotePersist(updated);
  },

  undoCanvas: (noteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    const entry = state.strokeHistory[noteId];
    if (!target || !entry || entry.past.length === 0) return;

    const previous = entry.past[entry.past.length - 1];
    const nextPast = entry.past.slice(0, -1);
    const updated: Note = {
      ...target,
      strokes: previous,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };

    set({
      notes: state.notes.map((n) => (n.id === noteId ? updated : n)),
      strokeHistory: {
        ...state.strokeHistory,
        [noteId]: {
          past: nextPast,
          future: [target.strokes, ...entry.future.slice(0, 39)],
        },
      },
    });
    scheduleNotePersist(updated);
  },

  redoCanvas: (noteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    const entry = state.strokeHistory[noteId];
    if (!target || !entry || entry.future.length === 0) return;

    const restored = entry.future[0];
    const nextFuture = entry.future.slice(1);
    const updated: Note = {
      ...target,
      strokes: restored,
      updatedAt: Date.now(),
      syncStatus: 'local',
    };

    set({
      notes: state.notes.map((n) => (n.id === noteId ? updated : n)),
      strokeHistory: {
        ...state.strokeHistory,
        [noteId]: {
          past: [...entry.past.slice(-39), target.strokes],
          future: nextFuture,
        },
      },
    });
    scheduleNotePersist(updated);
  },

  clearCanvasStrokes: (noteId) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target || target.strokes.length === 0) return;
    get().commitNoteStrokes(noteId, [], true);
    get().pushToast('캔버스 필기를 모두 지웠습니다. (Ctrl+Z로 복원 가능)', 'info');
  },

  addCanvasCloze: (noteId, region) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      canvasClozes: [...(target.canvasClozes || []), region],
      updatedAt: Date.now(),
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  toggleCanvasCloze: (noteId, regionId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      canvasClozes: (target.canvasClozes || []).map((c) =>
        c.id === regionId ? { ...c, revealed: !c.revealed } : c
      ),
      updatedAt: Date.now(),
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  deleteCanvasCloze: (noteId, regionId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const updated: Note = {
      ...target,
      canvasClozes: (target.canvasClozes || []).filter((c) => c.id !== regionId),
      updatedAt: Date.now(),
    };
    set({ notes: state.notes.map((n) => (n.id === noteId ? updated : n)) });
    scheduleNotePersist(updated);
  },

  saveNoteAsset: async (noteId, blob, originalName, mimeType) => {
    const id = createId('ast');
    const safeExt = originalName.includes('.') ? originalName.split('.').pop() : 'bin';
    const resolvedMime = mimeType || blob.type || 'application/octet-stream';
    const ramPassword = unlockedPasswords.get(noteId);

    const diskBlob = ramPassword ? await encryptBinaryBlob(blob, ramPassword) : blob;
    const asset: NoteAsset = {
      id,
      noteId,
      filename: `${id}.${safeExt}`,
      originalName,
      mimeType: resolvedMime,
      size: diskBlob.size,
      blob: diskBlob,
      createdAt: Date.now(),
      isEncrypted: Boolean(ramPassword),
    };
    await db.assets.put(asset).catch(() => undefined);
    // Keep plaintext object URL in volatile RAM cache (revoked on relock / delete)
    const url = URL.createObjectURL(blob);
    registerObjectUrl(noteId, id, url);
    return asset;
  },

  getAssetUrl: async (assetId) => {
    const cached = objectUrlCache.get(assetId);
    if (cached) return cached;
    try {
      const asset = await db.assets.get(assetId);
      if (!asset) return null;
      let playableBlob = asset.blob;
      if (asset.isEncrypted) {
        const ramPassword = unlockedPasswords.get(asset.noteId);
        if (!ramPassword) return null;
        playableBlob = await decryptBinaryBlob(asset.blob, asset.mimeType, ramPassword);
      }
      const url = URL.createObjectURL(playableBlob);
      registerObjectUrl(asset.noteId, assetId, url);
      return url;
    } catch {
      return null;
    }
  },

  getAssetBlob: async (assetId) => {
    try {
      const asset = await db.assets.get(assetId);
      if (!asset) return null;
      if (asset.isEncrypted) {
        const ramPassword = unlockedPasswords.get(asset.noteId);
        if (!ramPassword) return null;
        return decryptBinaryBlob(asset.blob, asset.mimeType, ramPassword);
      }
      return asset.blob;
    } catch {
      return null;
    }
  },

  cleanupOrphanAssets: async () => {
    try {
      const [allAssets, allNotes, allSnapshots] = await Promise.all([
        db.assets.toArray(),
        db.notes.toArray(),
        db.snapshots.toArray(),
      ]);

      const referencedAssetIds = new Set<string>();
      const lockedNoteIds = new Set<string>();

      for (const n of allNotes) {
        if (n.isLocked) {
          // Never purge assets belonging to an encrypted note whose blocks are encrypted on disk
          lockedNoteIds.add(n.id);
        }
        for (const b of n.blocks || []) {
          if (b.assetId) referencedAssetIds.add(b.assetId);
        }
      }
      for (const n of get().notes) {
        for (const b of n.blocks || []) {
          if (b.assetId) referencedAssetIds.add(b.assetId);
        }
      }
      for (const s of allSnapshots) {
        for (const b of s.blocks || []) {
          if (b.assetId) referencedAssetIds.add(b.assetId);
        }
      }

      const orphanAssets = allAssets.filter(
        (a) => !referencedAssetIds.has(a.id) && !lockedNoteIds.has(a.noteId)
      );

      let reclaimedBytes = 0;
      for (const orphan of orphanAssets) {
        reclaimedBytes += orphan.blob?.size || orphan.size || 0;
        revokeObjectUrl(orphan.id);
      }

      if (orphanAssets.length > 0) {
        await db.assets.bulkDelete(orphanAssets.map((a) => a.id));
        get().pushToast(
          `미사용 미디어 ${orphanAssets.length}개(${formatFileSize(reclaimedBytes)})를 정리했습니다.`,
          'success'
        );
      } else {
        get().pushToast('정리할 미사용 고아 미디어 파일이 없습니다.', 'info');
      }

      return { removedCount: orphanAssets.length, reclaimedBytes };
    } catch (err) {
      console.error('[GC] cleanupOrphanAssets failed:', err);
      get().pushToast('저장소 정리 중 오류가 발생했습니다.', 'error');
      return { removedCount: 0, reclaimedBytes: 0 };
    }
  },

  exportActiveNoteToPath: async () => {
    const { activeNoteId, notes } = get();
    const active = notes.find((n) => n.id === activeNoteId);
    if (!active) {
      get().pushToast('내보낼 노트를 먼저 선택하세요.', 'warning');
      return false;
    }
    try {
      await persistNoteToDisk(active);
      const diskCopy = (await db.notes.get(active.id).catch(() => undefined)) || active;
      const res = await exportNoteWithPathPicker(diskCopy);
      if (res.cancelled) return false;
      get().pushToast(`저장 완료: ${res.folderPathLabel}`, 'success');
      return true;
    } catch (err) {
      console.error(err);
      get().pushToast('내보내기 중 오류가 발생했습니다.', 'error');
      return false;
    }
  },

  exportActiveNoteToAppFolder: async (forcePickBaseFolder = false) => {
    const { activeNoteId, notes } = get();
    const active = notes.find((n) => n.id === activeNoteId);
    if (!active) {
      get().pushToast('내보낼 노트를 먼저 선택하세요.', 'warning');
      return false;
    }
    try {
      await persistNoteToDisk(active);
      const diskCopy = (await db.notes.get(active.id).catch(() => undefined)) || active;
      const res = await exportNoteToAppFolder(diskCopy, { forcePickBaseFolder });
      if (res.cancelled) return false;
      const folderNotice = res.folderCreated
        ? `새 폴더 생성 후 저장: ${res.folderPathLabel}`
        : `기존 폴더 재사용 저장: ${res.folderPathLabel}`;
      get().pushToast(folderNotice, 'success');
      return true;
    } catch (err) {
      console.error(err);
      get().pushToast('폴더 저장 중 오류가 발생했습니다.', 'error');
      return false;
    }
  },

  importSagoFromFile: async (file) => {
    try {
      const { note, restoredAssetCount } = await importSagoFile(file, get().selectedFolderId);
      set((s) => ({
        notes: [note, ...s.notes],
        activeNoteId: note.id,
        mobileTab: 'editor',
      }));
      setSetting('activeNoteId', note.id).catch(() => undefined);
      get().pushToast(
        `'${note.title}' 복원 완료 (블록 ${note.blocks.length}개 · 획 ${note.strokes.length}개 · 미디어 ${restoredAssetCount}개)`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '알 수 없는 오류';
      get().pushToast(`.sago 불러오기 실패: ${msg}`, 'error');
    }
  },

  exportVaultBackup: async (destination) => {
    try {
      // Flush active note before full vault backup
      const { activeNoteId, notes } = get();
      const active = notes.find((n) => n.id === activeNoteId);
      if (active) await persistNoteToDisk(active);

      const { result, stats } = await exportFullVaultBackup(destination);
      if (result.cancelled) return false;
      set({ lastVaultBackupAt: Date.now() });
      get().pushToast(
        `전체 서고 백업 완료 (노트 ${stats.notes} · 폴더 ${stats.folders} · 미디어 ${stats.assets}) → ${result.folderPathLabel}`,
        'success'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '백업 오류';
      get().pushToast(`전체 서고 백업 실패: ${msg}`, 'error');
      return false;
    }
  },

  importVaultBackup: async (file, mode) => {
    try {
      const stats = await restoreFullVaultBackup(file, mode);
      await get().reloadFromDisk();
      get().pushToast(
        `전체 서고 ${mode === 'replace' ? '덮어쓰기' : '병합'} 복원 완료 (노트 ${stats.notesRestored} · 미디어 ${stats.assetsRestored})`,
        'success'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '복원 오류';
      get().pushToast(`서고 복원 실패: ${msg}`, 'error');
      return false;
    }
  },

  exportMarkdownVault: async () => {
    try {
      const { notes, folders, unlockedNoteIds } = get();
      const { blob, fileName, exportedCount, skippedLockedCount } = await createMarkdownVaultZip(
        notes,
        folders,
        unlockedNoteIds
      );
      const res = await saveNamedBlobDirect(blob, fileName);
      if (res.cancelled) return false;
      const skipMsg = skippedLockedCount > 0 ? ` (잠긴 노트 ${skippedLockedCount}개 제외)` : '';
      get().pushToast(
        `Markdown ${exportedCount}개 내보내기 완료${skipMsg} → ${res.folderPathLabel}`,
        'success'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '내보내기 오류';
      get().pushToast(`Markdown 내보내기 실패: ${msg}`, 'error');
      return false;
    }
  },

  getBacklinksForNote: (noteTitle, excludeNoteId) => {
    const normalizedTarget = noteTitle.trim().toLowerCase();
    if (!normalizedTarget) return [];
    const results: BacklinkReference[] = [];
    const unlockedIds = get().unlockedNoteIds;

    for (const note of get().notes) {
      if (note.id === excludeNoteId) continue;
      // Never leak locked note contents in backlinks while locked
      if (note.isLocked && !unlockedIds[note.id]) continue;
      const matched = note.links.some((l) => l.trim().toLowerCase() === normalizedTarget);
      if (!matched) continue;

      const plain = extractNotePlainText(note.blocks, note.footnotes);
      const idx = plain.toLowerCase().indexOf(`[[${normalizedTarget}]]`);
      const start = Math.max(0, idx - 36);
      const end = Math.min(plain.length, idx + normalizedTarget.length + 60);
      const snippet =
        idx >= 0
          ? `${start > 0 ? '…' : ''}${plain.slice(start, end).replace(/\s+/g, ' ')}${end < plain.length ? '…' : ''}`
          : plain.slice(0, 90).replace(/\s+/g, ' ');

      results.push({
        sourceNoteId: note.id,
        sourceTitle: note.title,
        sourceIcon: note.icon,
        snippet,
        updatedAt: note.updatedAt,
      });
    }
    return results;
  },

  getAllTagCounts: () => {
    const counts = new Map<string, number>();
    for (const note of get().notes) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ko'));
  },
}));
