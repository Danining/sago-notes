import Dexie, { type Table } from 'dexie';
import type { Folder, Note, NoteAsset, NoteSnapshot } from '../types/note';

export interface AppSettingRecord {
  key: string;
  value: unknown;
}

export class SagoDatabase extends Dexie {
  notes!: Table<Note, string>;
  folders!: Table<Folder, string>;
  assets!: Table<NoteAsset, string>;
  settings!: Table<AppSettingRecord, string>;
  snapshots!: Table<NoteSnapshot, string>;

  constructor() {
    super('SagojeonseoDB');
    this.version(1).stores({
      notes: 'id, title, folderId, updatedAt, createdAt, *tags, *links, syncStatus, isPinned',
      folders: 'id, name, parentId, order, createdAt',
      assets: 'id, noteId, mimeType, createdAt',
      settings: 'key',
    });
    this.version(2).stores({
      notes: 'id, title, folderId, updatedAt, createdAt, *tags, *links, syncStatus, isPinned, deletedAt',
      folders: 'id, name, parentId, order, createdAt',
      assets: 'id, noteId, mimeType, createdAt',
      settings: 'key',
      snapshots: 'id, noteId, createdAt',
    });
  }
}

export const db = new SagoDatabase();

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const rec = await db.settings.get(key);
    if (rec === undefined) return fallback;
    return rec.value as T;
  } catch {
    return fallback;
  }
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  try {
    await db.settings.put({ key, value });
  } catch {
    // Graceful fallback when IndexedDB is unavailable
  }
}
