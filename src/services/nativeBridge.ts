import { App as CapApp } from '@capacitor/app';
import { Browser as CapBrowser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share as CapShare } from '@capacitor/share';

/**
 * Native Capacitor / Android APK & Stylus Hardware Integration Bridge:
 * 1. S-Pen / Stylus barrel side-button eraser detection (W3C PointerEvent bitmask)
 * 2. Web Share Target & Capacitor Android ACTION_SEND / Deep-Link Share Intent ingestion
 * 3. Screen WakeLock for uninterrupted lecture voice recording
 * 4. Chunked OOM-safe Capacitor Filesystem writer + Android Share Sheet
 * 5. Chrome Custom Tabs (@capacitor/browser) for safe Google Research opening in APK
 */

export interface IncomingSharedContent {
  title: string;
  text: string;
  url: string;
}

export interface IncomingFileOpen {
  name: string;
  base64: string;
}

interface NativeShareWindow extends Window {
  __SAGO_PENDING_SHARE__?: IncomingSharedContent | null;
  __SAGO_PENDING_FILE__?: IncomingFileOpen | null;
  SagoNativeIntents?: {
    consumePendingShareJson: () => string;
    consumePendingFileJson: () => string;
  };
}

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Detect whether a Stylus (Samsung S-Pen, Wacom, Surface Pen) barrel/side eraser button is held down.
 * Bit 32 = Eraser button (standard W3C PointerEvents); Bit 2 = Pen secondary side button on Android WebView/DeX.
 */
export function isStylusSideButtonEraser(e: PointerEvent | React.PointerEvent): boolean {
  if (e.pointerType !== 'pen') return false;
  const nativeBtn = e.buttons;
  return (nativeBtn & 32) !== 0 || (nativeBtn & 2) !== 0 || e.button === 5 || e.button === 2;
}

/** Open an external research/bookmark URL cleanly via Chrome Custom Tabs in APK or new tab on Web */
export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isNativeCapacitor()) {
    try {
      await CapBrowser.open({ url, presentationStyle: 'popover' });
      return;
    } catch {
      // Fall through to standard window.open
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToFile(base64: string, fileName: string, mimeType = 'application/zip'): File {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType });
}

/**
 * OOM-safe chunked file writer for Capacitor Android APK (Documents/Sago Notes/<fileName>).
 * Writes in 3 MB base64-aligned slices (multiple of 3 bytes!) so 150 MB+ vault backups never OOM WebView.
 */
export async function writeBlobChunkedToCapacitorAppFolder(
  blob: Blob,
  folderName: string,
  fileName: string
): Promise<{ fullPath: string; uri: string | null; folderCreated: boolean }> {
  let folderCreated = false;
  try {
    await Filesystem.stat({ path: folderName, directory: Directory.Documents });
  } catch {
    await Filesystem.mkdir({ path: folderName, directory: Directory.Documents, recursive: true });
    folderCreated = true;
  }

  const targetPath = `${folderName}/${fileName}`;
  const CHUNK_SIZE = 3 * 1024 * 1024;
  const total = blob.size;

  if (total === 0) {
    await Filesystem.writeFile({ path: targetPath, data: '', directory: Directory.Documents });
  } else {
    for (let offset = 0; offset < total; offset += CHUNK_SIZE) {
      const slice = blob.slice(offset, Math.min(total, offset + CHUNK_SIZE));
      const b64 = arrayBufferToBase64(await slice.arrayBuffer());
      if (offset === 0) {
        await Filesystem.writeFile({ path: targetPath, data: b64, directory: Directory.Documents });
      } else {
        await Filesystem.appendFile({ path: targetPath, data: b64, directory: Directory.Documents });
      }
    }
  }

  let uri: string | null = null;
  try {
    const res = await Filesystem.getUri({ path: targetPath, directory: Directory.Documents });
    uri = res.uri;
  } catch {
    uri = null;
  }

  return {
    fullPath: `Documents/${targetPath}`,
    uri,
    folderCreated,
  };
}

/** Offer Android native system Share Sheet for an exported .sago / .sagobackup / .pdf file */
export async function shareUriOnNative(uri: string, title: string): Promise<boolean> {
  if (!isNativeCapacitor() || !uri) return false;
  try {
    await CapShare.share({
      title,
      url: uri,
      dialogTitle: `${title} 내보내기 / 공유`,
    });
    return true;
  } catch {
    return false;
  }
}

/** Extract shared title/text/url from Web Share Target query params or Android deep link */
export function parseSharedContentFromUrl(rawUrl: string): IncomingSharedContent | null {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const title = (parsed.searchParams.get('shared_title') || parsed.searchParams.get('title') || '').trim();
    const text = (parsed.searchParams.get('shared_text') || parsed.searchParams.get('text') || '').trim();
    const url = (parsed.searchParams.get('shared_url') || parsed.searchParams.get('url') || '').trim();
    if (!title && !text && !url) return null;
    return { title, text, url };
  } catch {
    return null;
  }
}

/** Check incoming Web Share Target URL params or Android ACTION_SEND payload on launch */
export async function consumeIncomingShareIntent(): Promise<IncomingSharedContent | null> {
  const win = window as NativeShareWindow;
  try {
    const raw = win.SagoNativeIntents?.consumePendingShareJson();
    if (raw) {
      const parsed = JSON.parse(raw) as IncomingSharedContent;
      if (parsed && (parsed.title || parsed.text || parsed.url)) return parsed;
    }
  } catch {
    // Ignore malformed native JSON
  }

  if (win.__SAGO_PENDING_SHARE__) {
    const payload = win.__SAGO_PENDING_SHARE__;
    win.__SAGO_PENDING_SHARE__ = null;
    if (payload.title || payload.text || payload.url) return payload;
  }

  const fromQuery = parseSharedContentFromUrl(window.location.href);
  if (fromQuery) {
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('shared_title');
      cleanUrl.searchParams.delete('shared_text');
      cleanUrl.searchParams.delete('shared_url');
      window.history.replaceState({}, '', cleanUrl.toString());
    } catch {
      // Ignore history restrictions in sandboxed environments
    }
    return fromQuery;
  }

  return null;
}

/** Check incoming Android ACTION_VIEW (.sago / .sagobackup) file payload buffered by MainActivity */
export function consumeIncomingFileOpen(): IncomingFileOpen | null {
  const win = window as NativeShareWindow;
  try {
    const raw = win.SagoNativeIntents?.consumePendingFileJson();
    if (raw) {
      const parsed = JSON.parse(raw) as IncomingFileOpen;
      if (parsed && parsed.base64 && parsed.name) return parsed;
    }
  } catch {
    // Ignore malformed native JSON
  }

  if (win.__SAGO_PENDING_FILE__) {
    const payload = win.__SAGO_PENDING_FILE__;
    win.__SAGO_PENDING_FILE__ = null;
    if (payload.base64 && payload.name) return payload;
  }
  return null;
}

/** Subscribe to live Capacitor Android deep-link & ACTION_SEND events while app is running */
export function subscribeNativeShareIntent(
  onShared: (content: IncomingSharedContent) => void
): () => void {
  let removeCapListener: (() => void) | null = null;

  const onCustomShare = (ev: Event) => {
    const detail = (ev as CustomEvent<IncomingSharedContent>).detail;
    if (detail && (detail.title || detail.text || detail.url)) {
      try {
        (window as NativeShareWindow).SagoNativeIntents?.consumePendingShareJson();
      } catch {
        // Optional native bridge
      }
      onShared(detail);
    }
  };
  window.addEventListener('sago-share-intent', onCustomShare);

  if (isNativeCapacitor()) {
    CapApp.addListener('appUrlOpen', (data) => {
      if (!data?.url) return;
      const parsed = parseSharedContentFromUrl(data.url);
      if (parsed) onShared(parsed);
    })
      .then((handle) => {
        removeCapListener = () => {
          handle.remove().catch(() => undefined);
        };
      })
      .catch(() => undefined);
  }

  return () => {
    window.removeEventListener('sago-share-intent', onCustomShare);
    removeCapListener?.();
  };
}

/** Subscribe to live Android ACTION_VIEW file-open events (.sago / .sagobackup) */
export function subscribeNativeFileOpen(
  onFileOpen: (payload: IncomingFileOpen) => void
): () => void {
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<IncomingFileOpen>).detail;
    if (detail && detail.base64 && detail.name) {
      try {
        (window as NativeShareWindow).SagoNativeIntents?.consumePendingFileJson();
      } catch {
        // Optional native bridge
      }
      onFileOpen(detail);
    }
  };
  window.addEventListener('sago-open-file', handler);
  return () => window.removeEventListener('sago-open-file', handler);
}

/**
 * Subscribe to Android Hardware Back Button via @capacitor/app.
 * If `onBack()` returns true, navigation/modal closing was handled inside Sago Notes;
 * otherwise exit cleanly after a 2-second double-back confirmation.
 */
export function subscribeNativeBackButton(
  onBack: () => boolean,
  onWarnExit: () => void
): () => void {
  if (!isNativeCapacitor()) return () => undefined;
  let removeCapListener: (() => void) | null = null;
  let lastExitPromptAt = 0;

  CapApp.addListener('backButton', () => {
    const handled = onBack();
    if (handled) return;

    const now = Date.now();
    if (now - lastExitPromptAt < 2200) {
      CapApp.exitApp().catch(() => undefined);
    } else {
      lastExitPromptAt = now;
      onWarnExit();
    }
  })
    .then((handle) => {
      removeCapListener = () => {
        handle.remove().catch(() => undefined);
      };
    })
    .catch(() => undefined);

  return () => {
    removeCapListener?.();
  };
}

/** Keep mobile/tablet screen awake during active lecture voice recording */
export async function acquireRecordingWakeLock(): Promise<() => void> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock?.request) {
    return () => undefined;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    return () => {
      sentinel.release().catch(() => undefined);
    };
  } catch {
    return () => undefined;
  }
}

export function getRuntimePlatformLabel(): string {
  if (isNativeCapacitor()) {
    return `Capacitor Native (${Capacitor.getPlatform() || 'android'})`;
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) {
    return '설치형 PWA 앱';
  }
  return '웹 브라우저 (오프라인 PWA 지원)';
}
