export type MicrophonePermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';
export type StoragePersistenceState = 'persisted' | 'not-persisted' | 'unsupported';

export interface PermissionRequestResult {
  granted: boolean;
  state: MicrophonePermissionState;
  message: string;
}

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
}

export async function queryMicrophonePermission(): Promise<MicrophonePermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }

  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Some WebViews / Safari throw on permissions.query({ name: 'microphone' }) — treat as promptable
  }

  return 'prompt';
}

export function subscribeMicrophonePermission(
  onChange: (state: MicrophonePermissionState) => void
): () => void {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return () => undefined;
  }

  let active = true;
  let permStatus: PermissionStatus | null = null;

  const handler = () => {
    if (!active || !permStatus) return;
    if (permStatus.state === 'granted' || permStatus.state === 'denied' || permStatus.state === 'prompt') {
      onChange(permStatus.state);
    }
  };

  navigator.permissions
    .query({ name: 'microphone' as PermissionName })
    .then((status) => {
      if (!active) return;
      permStatus = status;
      handler();
      status.addEventListener('change', handler);
    })
    .catch(() => undefined);

  return () => {
    active = false;
    permStatus?.removeEventListener('change', handler);
  };
}

/**
 * Explicitly request OS / browser microphone permission via MediaDevices API.
 * Immediately stops the temporary probe stream once granted so the mic stays idle until recording begins.
 */
export async function requestMicrophonePermission(): Promise<PermissionRequestResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      granted: false,
      state: 'unsupported',
      message: '이 브라우저/환경에서는 마이크 녹음 API(getUserMedia)를 지원하지 않습니다.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return {
      granted: true,
      state: 'granted',
      message: '마이크 접근 권한이 허용되었습니다. 이제 음성 녹음 블록을 바로 사용할 수 있습니다.',
    };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        granted: false,
        state: 'denied',
        message:
          '마이크 권한이 거부되었거나 임베드 창에서 차단되었습니다. 브라우저 주소창 자물쇠(권한) 또는 기기 앱 설정에서 마이크를 허용해 주세요.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        granted: false,
        state: 'prompt',
        message: '연결된 마이크 장치를 찾을 수 없습니다. 마이크 연결 상태를 확인해 주세요.',
      };
    }
    return {
      granted: false,
      state: 'denied',
      message:
        err instanceof Error
          ? `마이크 권한 요청 실패: ${err.message}`
          : '마이크 권한을 요청할 수 없습니다. HTTPS 또는 앱 환경에서 다시 시도해 주세요.',
    };
  }
}

export async function queryStoragePersistence(): Promise<StoragePersistenceState> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return 'unsupported';
  }
  try {
    const persisted = await navigator.storage.persisted();
    return persisted ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

/**
 * Request persistent local IndexedDB storage protection so OS/browser will not auto-evict local notes.
 */
export async function requestStoragePersistence(): Promise<StoragePersistenceState> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return 'unsupported';
  }
  try {
    const granted = await navigator.storage.persist();
    return granted ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

export async function queryStorageEstimate(): Promise<StorageEstimateInfo | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    return {
      usageBytes: est.usage ?? 0,
      quotaBytes: est.quota ?? 0,
    };
  } catch {
    return null;
  }
}
