import { db, getSetting, setSetting } from '../store/db';
import type { AssetManifestEntry, Folder, Note, NoteAsset, NoteSnapshot } from '../types/note';
import { saveNamedBlobToAppFolder, saveNamedBlobWithPathPicker, type ExportSaveResult } from './sagoFormat';

export const LAST_BACKUP_AT_KEY = 'lastVaultBackupAt';

interface VaultBackupPayload {
  format: 'sagobackup';
  version: '1.0.0';
  appName: 'Sago Notes';
  exportedAt: string;
  folders: Folder[];
  notes: Note[];
  snapshots: NoteSnapshot[];
  researchHistory: unknown[];
  assetManifest: Array<AssetManifestEntry & { noteId: string; createdAt: number }>;
}

function buildBackupFilename(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate()
  ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `SagoNotes_Vault_${stamp}.sagobackup`;
}

export async function createVaultBackupBlob(): Promise<{
  blob: Blob;
  fileName: string;
  stats: { notes: number; folders: number; assets: number; snapshots: number };
}> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const [folders, notes, assets, snapshots, researchHistory] = await Promise.all([
    db.folders.toArray(),
    db.notes.toArray(),
    db.assets.toArray(),
    db.snapshots.toArray(),
    getSetting<unknown[]>('researchHistory', []),
  ]);

  const assetsFolder = zip.folder('assets');
  const assetManifest: VaultBackupPayload['assetManifest'] = [];

  for (const asset of assets) {
    const safeExt = asset.filename.includes('.') ? asset.filename.split('.').pop() : 'bin';
    const archiveFilename = `${asset.id}.${safeExt}`;
    const archivePath = `assets/${archiveFilename}`;
    assetsFolder?.file(archiveFilename, asset.blob);
    assetManifest.push({
      assetId: asset.id,
      noteId: asset.noteId,
      archivePath,
      originalName: asset.originalName,
      mimeType: asset.mimeType || 'application/octet-stream',
      size: asset.blob.size || asset.size,
      createdAt: asset.createdAt,
      isEncrypted: Boolean(asset.isEncrypted),
    });
  }

  const payload: VaultBackupPayload = {
    format: 'sagobackup',
    version: '1.0.0',
    appName: 'Sago Notes',
    exportedAt: new Date().toISOString(),
    folders,
    notes,
    snapshots,
    researchHistory,
    assetManifest,
  };

  zip.file('vault.json', JSON.stringify(payload, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/x-sagobackup+zip',
  });

  return {
    blob,
    fileName: buildBackupFilename(),
    stats: {
      notes: notes.length,
      folders: folders.length,
      assets: assets.length,
      snapshots: snapshots.length,
    },
  };
}

export async function exportFullVaultBackup(
  destination: 'app-folder' | 'path-picker'
): Promise<{ result: ExportSaveResult; stats: { notes: number; folders: number; assets: number; snapshots: number } }> {
  const { blob, fileName, stats } = await createVaultBackupBlob();
  const result =
    destination === 'app-folder'
      ? await saveNamedBlobToAppFolder(blob, fileName)
      : await saveNamedBlobWithPathPicker(blob, fileName, 'Sago Notes 전체 서고 백업 (.sagobackup)', [
          '.sagobackup',
          '.zip',
        ]);

  if (!result.cancelled) {
    await setSetting(LAST_BACKUP_AT_KEY, Date.now());
  }
  return { result, stats };
}

export async function restoreFullVaultBackup(
  file: File,
  mode: 'merge' | 'replace'
): Promise<{ notesRestored: number; foldersRestored: number; assetsRestored: number; snapshotsRestored: number }> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(file);
  const vaultEntry = zip.file('vault.json');
  if (!vaultEntry) {
    throw new Error('유효한 전체 서고 백업 파일(.sagobackup)이 아닙니다: vault.json을 찾을 수 없습니다.');
  }

  const parsed = JSON.parse(await vaultEntry.async('string')) as VaultBackupPayload;
  if (!parsed || parsed.format !== 'sagobackup' || !Array.isArray(parsed.notes)) {
    throw new Error('손상되었거나 지원하지 않는 백업 파일 형식입니다.');
  }

  const restoredAssets: NoteAsset[] = [];
  for (const meta of parsed.assetManifest || []) {
    const zipObj = zip.file(meta.archivePath);
    if (!zipObj) continue;
    const raw = await zipObj.async('arraybuffer');
    const blob = new Blob([raw], {
      type: meta.isEncrypted ? 'application/x-sago-encrypted' : meta.mimeType || 'application/octet-stream',
    });
    restoredAssets.push({
      id: meta.assetId,
      noteId: meta.noteId,
      filename: meta.archivePath.split('/').pop() || `${meta.assetId}.bin`,
      originalName: meta.originalName,
      mimeType: meta.mimeType || 'application/octet-stream',
      size: blob.size,
      blob,
      createdAt: meta.createdAt || Date.now(),
      isEncrypted: Boolean(meta.isEncrypted),
    });
  }

  if (mode === 'replace') {
    await Promise.all([db.notes.clear(), db.folders.clear(), db.assets.clear(), db.snapshots.clear()]);
  }

  if (Array.isArray(parsed.folders) && parsed.folders.length > 0) {
    await db.folders.bulkPut(parsed.folders);
  }
  if (Array.isArray(parsed.notes) && parsed.notes.length > 0) {
    await db.notes.bulkPut(
      parsed.notes.map((n) => ({
        ...n,
        syncStatus: 'local' as const,
        footnotes: Array.isArray(n.footnotes) ? n.footnotes : [],
      }))
    );
  }
  if (restoredAssets.length > 0) {
    await db.assets.bulkPut(restoredAssets);
  }
  if (Array.isArray(parsed.snapshots) && parsed.snapshots.length > 0) {
    await db.snapshots.bulkPut(parsed.snapshots);
  }
  if (Array.isArray(parsed.researchHistory)) {
    await setSetting('researchHistory', parsed.researchHistory);
  }

  return {
    notesRestored: parsed.notes.length,
    foldersRestored: parsed.folders?.length || 0,
    assetsRestored: restoredAssets.length,
    snapshotsRestored: parsed.snapshots?.length || 0,
  };
}
