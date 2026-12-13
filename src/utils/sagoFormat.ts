import type JSZip from 'jszip';
import {
  isNativeCapacitor,
  shareUriOnNative,
  writeBlobChunkedToCapacitorAppFolder,
} from '../services/nativeBridge';
import { db, getSetting, setSetting } from '../store/db';
import type {
  AssetManifestEntry,
  Note,
  NoteAsset,
  NoteBlock,
  SagoCanvasPayload,
  SagoDocumentPayload,
} from '../types/note';
import { sanitizeRichHtml } from './htmlSanitizer';
import { createId } from './id';
import { extractWikiLinks, mergeNoteTags } from './markdownParser';

export const SAGO_EXPORT_FOLDER_NAME = 'Sago Notes';
const EXPORT_HANDLE_KEY = 'sagoExportDirHandle';
const EXPORT_LABEL_KEY = 'sagoExportDirLabel';

// Minimal ambient typings for File System Access API (not always present in standard DOM lib)
interface FsPermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface FsWritableStream {
  write: (data: Blob | ArrayBuffer | string) => Promise<void>;
  close: () => Promise<void>;
}

interface FsFileHandle {
  name: string;
  createWritable: () => Promise<FsWritableStream>;
}

export interface FsDirectoryHandle {
  name: string;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<FsDirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FsFileHandle>;
  queryPermission?: (desc?: FsPermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: FsPermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
  keys?: () => AsyncIterable<string>;
}

interface WindowWithFsApi extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FsFileHandle>;
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FsDirectoryHandle>;
}

export interface ExportSaveResult {
  fileName: string;
  mode: 'path-picker' | 'app-folder-fs' | 'app-folder-capacitor' | 'app-folder-opfs-download' | 'download';
  folderPathLabel: string;
  folderCreated: boolean;
  cancelled?: boolean;
  nativeUri?: string | null;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return cleaned || 'untitled_note';
}

function extensionFromMime(mimeType: string, fallbackName?: string): string {
  if (fallbackName && fallbackName.includes('.')) {
    const ext = fallbackName.split('.').pop()?.toLowerCase();
    if (ext && /^[a-z0-9]{1,8}$/.test(ext)) return ext;
  }
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'audio/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/mp4': 'm4a',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
  };
  return map[mimeType] || 'bin';
}

export function supportsNativeFilePickers(): {
  saveFilePicker: boolean;
  directoryPicker: boolean;
} {
  const w = window as WindowWithFsApi;
  return {
    saveFilePicker: typeof w.showSaveFilePicker === 'function',
    directoryPicker: typeof w.showDirectoryPicker === 'function',
  };
}

export async function getSavedExportFolderInfo(): Promise<{
  hasHandle: boolean;
  label: string | null;
}> {
  const handle = await getSetting<FsDirectoryHandle | null>(EXPORT_HANDLE_KEY, null);
  const label = await getSetting<string | null>(EXPORT_LABEL_KEY, null);
  return {
    hasHandle: Boolean(handle),
    label,
  };
}

export async function clearSavedExportFolder(): Promise<void> {
  await setSetting(EXPORT_HANDLE_KEY, null);
  await setSetting(EXPORT_LABEL_KEY, null);
}

/**
 * Package a Note (document.json + canvas.json + assets/*) into a lossless .sago archive Blob.
 * Format remains 100% compatible with the Sago archive specification.
 */
export async function exportNoteToSagoBlob(note: Note): Promise<{ blob: Blob; fileName: string }> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  const referencedIds = new Set<string>();
  for (const block of note.blocks) {
    if (block.assetId) referencedIds.add(block.assetId);
  }

  const noteAssets = await db.assets.where('noteId').equals(note.id).toArray();
  const assetMap = new Map<string, NoteAsset>();
  for (const asset of noteAssets) {
    assetMap.set(asset.id, asset);
  }
  for (const id of referencedIds) {
    if (!assetMap.has(id)) {
      const extra = await db.assets.get(id);
      if (extra) assetMap.set(id, extra);
    }
  }

  const assetsFolder = zip.folder('assets');
  const assetManifest: AssetManifestEntry[] = [];

  for (const asset of assetMap.values()) {
    const ext = extensionFromMime(asset.mimeType, asset.originalName || asset.filename);
    const archiveFilename = `${asset.id}.${ext}`;
    const archivePath = `assets/${archiveFilename}`;
    if (assetsFolder) {
      assetsFolder.file(archiveFilename, asset.blob);
    }
    assetManifest.push({
      assetId: asset.id,
      archivePath,
      originalName: asset.originalName || asset.filename,
      mimeType: asset.mimeType || 'application/octet-stream',
      size: asset.blob.size || asset.size,
      isEncrypted: Boolean(asset.isEncrypted),
    });
  }

  const documentPayload: SagoDocumentPayload = {
    format: 'sago',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    metadata: {
      id: note.id,
      title: note.title,
      icon: note.icon,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      tags: note.tags,
      manualTags: note.manualTags,
      links: note.links,
      canvasMode: note.canvasMode,
      paperStyle: note.paperStyle,
      isPinned: note.isPinned,
      isLocked: Boolean(note.isLocked),
    },
    blocks: note.isLocked ? [] : note.blocks,
    footnotes: note.isLocked ? [] : note.footnotes || [],
    encryptedPayload: note.isLocked ? note.encryptedPayload || null : null,
    studyData: {
      canvasClozes: note.isLocked ? [] : note.canvasClozes || [],
      quizBlockIds: note.isLocked ? [] : note.blocks.filter((b) => b.type === 'quiz').map((b) => b.id),
    },
    assetManifest,
  };

  const canvasPayload: SagoCanvasPayload = {
    version: '1.0.0',
    canvasHeight: note.canvasHeight || 1100,
    strokes: note.isLocked
      ? []
      : (note.strokes || []).map((s) => ({
          ...s,
          points: s.points.map(([x, y, p]) => [
            Math.round(x * 100) / 100,
            Math.round(y * 100) / 100,
            Math.round(p * 1000) / 1000,
          ]),
        })),
  };

  zip.file('document.json', JSON.stringify(documentPayload, null, 2));
  zip.file('canvas.json', JSON.stringify(canvasPayload, null, 2));

  const rawBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/x-sago+zip',
  });

  const fileName = `${sanitizeFilename(note.title)}.sago`;
  return { blob: rawBlob, fileName };
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const downloadable =
    blob.type === 'application/pdf' ? new Blob([blob], { type: 'application/octet-stream' }) : blob;
  const url = URL.createObjectURL(downloadable);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Generic OS Save Path Picker helper shared by .sago and .sagobackup exports.
 */
/**
 * Direct 1-click download on Web (never hangs on modal OS Save dialogs) and
 * OOM-safe chunked Documents/Sago Notes + Share Sheet on Capacitor Android APK.
 */
export async function saveNamedBlobDirect(blob: Blob, fileName: string): Promise<ExportSaveResult> {
  if (isNativeCapacitor()) {
    const { fullPath, uri, folderCreated } = await writeBlobChunkedToCapacitorAppFolder(
      blob,
      SAGO_EXPORT_FOLDER_NAME,
      fileName
    );
    await setSetting(EXPORT_LABEL_KEY, `Documents/${SAGO_EXPORT_FOLDER_NAME}`);
    if (uri) {
      await shareUriOnNative(uri, fileName);
    }
    return {
      fileName,
      mode: 'app-folder-capacitor',
      folderPathLabel: fullPath,
      folderCreated,
      nativeUri: uri,
    };
  }

  triggerBrowserDownload(blob, fileName);
  return {
    fileName,
    mode: 'download',
    folderPathLabel: `브라우저 다운로드 폴더/${fileName}`,
    folderCreated: false,
  };
}

export async function saveNamedBlobWithPathPicker(
  blob: Blob,
  fileName: string,
  description = 'Sago Notes 패키지 파일 (.sago)',
  extensions: string[] = ['.sago']
): Promise<ExportSaveResult> {
  if (isNativeCapacitor()) {
    const { fullPath, uri, folderCreated } = await writeBlobChunkedToCapacitorAppFolder(
      blob,
      SAGO_EXPORT_FOLDER_NAME,
      fileName
    );
    await setSetting(EXPORT_LABEL_KEY, `Documents/${SAGO_EXPORT_FOLDER_NAME}`);
    if (uri) {
      await shareUriOnNative(uri, fileName);
    }
    return {
      fileName,
      mode: 'app-folder-capacitor',
      folderPathLabel: fullPath,
      folderCreated,
      nativeUri: uri,
    };
  }

  const w = window as WindowWithFsApi;

  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description,
            accept: { 'application/octet-stream': extensions },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        fileName: handle.name || fileName,
        mode: 'path-picker',
        folderPathLabel: `사용자 지정 경로/${handle.name || fileName}`,
        folderCreated: false,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          fileName,
          mode: 'path-picker',
          folderPathLabel: '',
          folderCreated: false,
          cancelled: true,
        };
      }
    }
  }

  triggerBrowserDownload(blob, fileName);
  return {
    fileName,
    mode: 'download',
    folderPathLabel: `브라우저 다운로드 폴더/${fileName}`,
    folderCreated: false,
  };
}

/**
 * Option 1: Let the user explicitly choose the save path and filename via native OS Save Dialog.
 */
export async function exportNoteWithPathPicker(note: Note): Promise<ExportSaveResult> {
  const { blob, fileName } = await exportNoteToSagoBlob(note);
  return saveNamedBlobWithPathPicker(blob, fileName, 'Sago Notes 패키지 파일 (.sago)', ['.sago']);
}

/**
 * Helper: Ensure `Sago Notes` subfolder exists inside a directory handle WITHOUT creating duplicates.
 */
async function ensureIdempotentAppFolder(
  baseHandle: FsDirectoryHandle
): Promise<{ targetDir: FsDirectoryHandle; folderCreated: boolean; label: string }> {
  if (baseHandle.name.trim().toLowerCase() === SAGO_EXPORT_FOLDER_NAME.toLowerCase()) {
    return {
      targetDir: baseHandle,
      folderCreated: false,
      label: baseHandle.name,
    };
  }

  try {
    const existing = await baseHandle.getDirectoryHandle(SAGO_EXPORT_FOLDER_NAME, { create: false });
    return {
      targetDir: existing,
      folderCreated: false,
      label: `${baseHandle.name}/${SAGO_EXPORT_FOLDER_NAME}`,
    };
  } catch {
    const created = await baseHandle.getDirectoryHandle(SAGO_EXPORT_FOLDER_NAME, { create: true });
    return {
      targetDir: created,
      folderCreated: true,
      label: `${baseHandle.name}/${SAGO_EXPORT_FOLDER_NAME}`,
    };
  }
}

async function verifyReadWritePermission(handle: FsDirectoryHandle): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (typeof handle.requestPermission === 'function') {
      const req = await handle.requestPermission({ mode: 'readwrite' });
      return req === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Generic idempotent `Sago Notes` folder saver shared by .sago and .sagobackup exports.
 */
export async function saveNamedBlobToAppFolder(
  blob: Blob,
  fileName: string,
  options: { forcePickBaseFolder?: boolean } = {}
): Promise<ExportSaveResult> {
  const w = window as WindowWithFsApi;

  // 1. Capacitor Native Android/iOS APK Filesystem (Documents/Sago Notes, OOM-safe chunked streaming)
  if (isNativeCapacitor()) {
    const { fullPath, uri, folderCreated } = await writeBlobChunkedToCapacitorAppFolder(
      blob,
      SAGO_EXPORT_FOLDER_NAME,
      fileName
    );
    await setSetting(EXPORT_LABEL_KEY, `Documents/${SAGO_EXPORT_FOLDER_NAME}`);
    return {
      fileName,
      mode: 'app-folder-capacitor',
      folderPathLabel: fullPath,
      folderCreated,
      nativeUri: uri,
    };
  }

  // 2. Desktop / Chromium File System Access API
  if (typeof w.showDirectoryPicker === 'function') {
    try {
      let targetDir: FsDirectoryHandle | null = null;
      let folderCreated = false;
      let label = await getSetting<string | null>(EXPORT_LABEL_KEY, null);

      if (!options.forcePickBaseFolder) {
        const saved = await getSetting<FsDirectoryHandle | null>(EXPORT_HANDLE_KEY, null);
        if (saved && (await verifyReadWritePermission(saved))) {
          targetDir = saved;
          folderCreated = false;
          label = label || saved.name;
        }
      }

      if (!targetDir) {
        const pickedBase = await w.showDirectoryPicker({
          id: 'sago-notes-app-folder',
          mode: 'readwrite',
          startIn: 'documents',
        });
        const ensured = await ensureIdempotentAppFolder(pickedBase);
        targetDir = ensured.targetDir;
        folderCreated = ensured.folderCreated;
        label = ensured.label;
        await setSetting(EXPORT_HANDLE_KEY, targetDir);
        await setSetting(EXPORT_LABEL_KEY, label);
      }

      const fileHandle = await targetDir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();

      return {
        fileName,
        mode: 'app-folder-fs',
        folderPathLabel: `${label || SAGO_EXPORT_FOLDER_NAME}/${fileName}`,
        folderCreated,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          fileName,
          mode: 'app-folder-fs',
          folderPathLabel: '',
          folderCreated: false,
          cancelled: true,
        };
      }
    }
  }

  // 3. Origin Private File System (idempotent `Sago Notes` folder) + Browser Download fallback
  let folderCreated = false;
  if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
    try {
      const opfsRoot = (await navigator.storage.getDirectory()) as unknown as FsDirectoryHandle;
      const ensured = await ensureIdempotentAppFolder(opfsRoot);
      folderCreated = ensured.folderCreated;
      const fileHandle = await ensured.targetDir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      await setSetting(EXPORT_LABEL_KEY, `앱 내장 보관함/${SAGO_EXPORT_FOLDER_NAME}`);
    } catch {
      // OPFS optional
    }
  }

  triggerBrowserDownload(blob, fileName);
  return {
    fileName,
    mode: 'app-folder-opfs-download',
    folderPathLabel: `${SAGO_EXPORT_FOLDER_NAME}/${fileName}`,
    folderCreated,
  };
}

/**
 * Option 2: Automatically create the app's dedicated `Sago Notes` folder (only once — never duplicates)
 * and save the `.sago` file directly inside it.
 */
export async function exportNoteToAppFolder(
  note: Note,
  options: { forcePickBaseFolder?: boolean } = {}
): Promise<ExportSaveResult> {
  const { blob, fileName } = await exportNoteToSagoBlob(note);
  return saveNamedBlobToAppFolder(blob, fileName, options);
}

/** List `.sago` files previously stored inside the linked folder or OPFS `Sago Notes` directory */
export async function listExportedSagoFiles(): Promise<string[]> {
  const files: string[] = [];
  try {
    const saved = await getSetting<FsDirectoryHandle | null>(EXPORT_HANDLE_KEY, null);
    if (saved && saved.keys && (await saved.queryPermission?.({ mode: 'read' })) === 'granted') {
      for await (const name of saved.keys()) {
        if (name.endsWith('.sago')) files.push(name);
      }
      return files.sort();
    }
  } catch {
    // Ignore permission errors
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
      const root = (await navigator.storage.getDirectory()) as unknown as FsDirectoryHandle;
      const dir = await root.getDirectoryHandle(SAGO_EXPORT_FOLDER_NAME, { create: false });
      if (dir.keys) {
        for await (const name of dir.keys()) {
          if (name.endsWith('.sago')) files.push(name);
        }
      }
    }
  } catch {
    // Folder not yet created
  }
  return files.sort();
}

/** Legacy direct download helper kept for compatibility */
export async function downloadNoteAsSago(note: Note): Promise<string> {
  const { blob, fileName } = await exportNoteToSagoBlob(note);
  triggerBrowserDownload(blob, fileName);
  return fileName;
}

/**
 * Unpack a .sago file and losslessly restore document.json, canvas.json, footnotes, and assets/* into IndexedDB.
 */
export async function importSagoFile(
  file: File,
  targetFolderId: string | null = null
): Promise<{ note: Note; restoredAssetCount: number }> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(file);

  const docEntry = zip.file('document.json');
  if (!docEntry) {
    throw new Error('유효한 .sago 파일이 아닙니다: document.json을 찾을 수 없습니다.');
  }

  const docText = await docEntry.async('string');
  const parsedDoc = JSON.parse(docText) as SagoDocumentPayload;

  if (!parsedDoc || !parsedDoc.metadata || !Array.isArray(parsedDoc.blocks)) {
    throw new Error('손상된 .sago 문서 구조입니다.');
  }

  let canvasData: SagoCanvasPayload = {
    version: '1.0.0',
    canvasHeight: 1100,
    strokes: [],
  };

  const canvasEntry = zip.file('canvas.json');
  if (canvasEntry) {
    try {
      const canvasText = await canvasEntry.async('string');
      const parsedCanvas = JSON.parse(canvasText) as SagoCanvasPayload;
      if (parsedCanvas && Array.isArray(parsedCanvas.strokes)) {
        canvasData = parsedCanvas;
      }
    } catch {
      // Preserve document even if optional canvas.json is malformed
    }
  }

  const newNoteId = createId('note');
  const assetIdMap = new Map<string, string>();
  const restoredAssets: NoteAsset[] = [];

  const manifest = Array.isArray(parsedDoc.assetManifest) ? parsedDoc.assetManifest : [];
  for (const entry of manifest) {
    const zipAsset = zip.file(entry.archivePath);
    if (!zipAsset) continue;
    const rawBytes = await zipAsset.async('arraybuffer');
    const typedBlob = new Blob([rawBytes], {
      type: entry.isEncrypted ? 'application/x-sago-encrypted' : entry.mimeType || 'application/octet-stream',
    });
    const newAssetId = createId('ast');
    assetIdMap.set(entry.assetId, newAssetId);
    restoredAssets.push({
      id: newAssetId,
      noteId: newNoteId,
      filename: `${newAssetId}.${extensionFromMime(entry.mimeType, entry.originalName)}`,
      originalName: entry.originalName,
      mimeType: entry.mimeType || 'application/octet-stream',
      size: typedBlob.size,
      blob: typedBlob,
      createdAt: Date.now(),
      isEncrypted: Boolean(entry.isEncrypted),
    });
  }

  const manifestPaths = new Set(manifest.map((m) => m.archivePath));
  const unlistedFiles: Array<{ path: string; zipObj: JSZip.JSZipObject }> = [];
  zip.folder('assets')?.forEach((relPath, zipObj) => {
    const fullPath = `assets/${relPath}`;
    if (!zipObj.dir && !manifestPaths.has(fullPath)) {
      unlistedFiles.push({ path: fullPath, zipObj });
    }
  });

  for (const item of unlistedFiles) {
    const rawBytes = await item.zipObj.async('arraybuffer');
    const baseName = item.path.split('/').pop() || 'asset.bin';
    const guessedId = baseName.replace(/\.[^.]+$/, '');
    const newAssetId = createId('ast');
    assetIdMap.set(guessedId, newAssetId);
    const typedBlob = new Blob([rawBytes], { type: 'application/octet-stream' });
    restoredAssets.push({
      id: newAssetId,
      noteId: newNoteId,
      filename: baseName,
      originalName: baseName,
      mimeType: 'application/octet-stream',
      size: typedBlob.size,
      blob: typedBlob,
      createdAt: Date.now(),
    });
  }

  if (restoredAssets.length > 0) {
    await db.assets.bulkPut(restoredAssets);
  }

  const restoredBlocks: NoteBlock[] = parsedDoc.blocks.map((block) => ({
    ...block,
    id: block.id || createId('blk'),
    content:
      block.type === 'code' || block.type === 'clozeBlock'
        ? block.content || ''
        : sanitizeRichHtml(block.content || ''),
    toggleBody: block.toggleBody ? sanitizeRichHtml(block.toggleBody) : block.toggleBody,
    assetId: block.assetId ? assetIdMap.get(block.assetId) || block.assetId : undefined,
  }));

  const now = Date.now();
  const manualTags = parsedDoc.metadata.manualTags || parsedDoc.metadata.tags || [];
  const note: Note = {
    id: newNoteId,
    title: parsedDoc.metadata.title || file.name.replace(/\.sago$/i, ''),
    icon: parsedDoc.metadata.icon || '📄',
    folderId: targetFolderId,
    blocks: restoredBlocks.length > 0 ? restoredBlocks : [{ id: createId('blk'), type: 'paragraph', content: '' }],
    footnotes: Array.isArray(parsedDoc.footnotes) ? parsedDoc.footnotes : [],
    strokes: Array.isArray(canvasData.strokes) ? canvasData.strokes : [],
    canvasClozes: parsedDoc.studyData?.canvasClozes || [],
    canvasHeight: canvasData.canvasHeight || 1100,
    canvasMode: parsedDoc.metadata.canvasMode || 'overlay',
    paperStyle: parsedDoc.metadata.paperStyle || 'blank',
    manualTags,
    tags: mergeNoteTags(manualTags, restoredBlocks),
    links: extractWikiLinks(restoredBlocks),
    isPinned: Boolean(parsedDoc.metadata.isPinned),
    isLocked: Boolean(parsedDoc.metadata.isLocked && parsedDoc.encryptedPayload),
    encryptedPayload: parsedDoc.encryptedPayload || null,
    createdAt: parsedDoc.metadata.createdAt || now,
    updatedAt: now,
    syncStatus: 'local',
    deletedAt: null,
  };

  await db.notes.put(note);
  return { note, restoredAssetCount: restoredAssets.length };
}
