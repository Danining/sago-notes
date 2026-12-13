/**
 * Safe LRU pool for Blob Object URLs.
 * Caps long-session browser memory usage while guaranteeing URLs belonging
 * to currently visible notes (activeNoteId / splitNoteId) are never revoked mid-render.
 */
export class ObjectUrlPool {
  private readonly maxEntries: number;
  private readonly revokeFn: (url: string) => void;
  private readonly entries = new Map<string, { url: string; noteId: string }>();
  private readonly noteAssetIds = new Map<string, Set<string>>();

  constructor(maxEntries = 80, revokeFn: (url: string) => void = (u) => URL.revokeObjectURL(u)) {
    this.maxEntries = Math.max(1, maxEntries);
    this.revokeFn = revokeFn;
  }

  get size(): number {
    return this.entries.size;
  }

  get(assetId: string): string | null {
    const existing = this.entries.get(assetId);
    if (!existing) return null;
    // Refresh LRU order (move to Map tail = most recently used)
    this.entries.delete(assetId);
    this.entries.set(assetId, existing);
    return existing.url;
  }

  register(noteId: string, assetId: string, url: string, protectedNoteIds?: Iterable<string>): void {
    const prev = this.entries.get(assetId);
    if (prev && prev.url !== url) {
      this.revokeFn(prev.url);
    }
    this.entries.delete(assetId);
    this.entries.set(assetId, { url, noteId });

    let ids = this.noteAssetIds.get(noteId);
    if (!ids) {
      ids = new Set<string>();
      this.noteAssetIds.set(noteId, ids);
    }
    ids.add(assetId);

    this.evictInactive(protectedNoteIds ? new Set(protectedNoteIds) : new Set([noteId]));
  }

  revoke(assetId: string): void {
    const existing = this.entries.get(assetId);
    if (existing) {
      this.revokeFn(existing.url);
      this.entries.delete(assetId);
      const idSet = this.noteAssetIds.get(existing.noteId);
      if (idSet) {
        idSet.delete(assetId);
        if (idSet.size === 0) this.noteAssetIds.delete(existing.noteId);
      }
      return;
    }
    for (const [nId, idSet] of this.noteAssetIds.entries()) {
      idSet.delete(assetId);
      if (idSet.size === 0) this.noteAssetIds.delete(nId);
    }
  }

  revokeForNote(noteId: string): void {
    const ids = this.noteAssetIds.get(noteId);
    if (!ids) return;
    for (const assetId of ids) {
      const entry = this.entries.get(assetId);
      if (entry) {
        this.revokeFn(entry.url);
        this.entries.delete(assetId);
      }
    }
    this.noteAssetIds.delete(noteId);
  }

  private evictInactive(protectedNoteIds: Set<string>): void {
    if (this.entries.size <= this.maxEntries) return;
    for (const [assetId, entry] of this.entries.entries()) {
      if (this.entries.size <= this.maxEntries) break;
      if (protectedNoteIds.has(entry.noteId)) continue;
      this.revokeFn(entry.url);
      this.entries.delete(assetId);
      const idSet = this.noteAssetIds.get(entry.noteId);
      if (idSet) {
        idSet.delete(assetId);
        if (idSet.size === 0) this.noteAssetIds.delete(entry.noteId);
      }
    }
  }
}
