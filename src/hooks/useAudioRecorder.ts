import { useCallback, useEffect, useRef, useState } from 'react';
import { acquireRecordingWakeLock } from '../services/nativeBridge';

export interface RecordedAudioResult {
  blob: Blob;
  duration: number;
  mimeType: string;
}

interface NativeRecorderWindow extends Window {
  SagoNativeRecorder?: {
    startForegroundRecording: () => void;
    stopForegroundRecording: () => void;
  };
}

export function useAudioRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(16).fill(0.18));
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const elapsedRef = useRef(0);
  const resolveStopRef = useRef<((result: RecordedAudioResult | null) => void) | null>(null);
  const releaseWakeLockRef = useRef<(() => void) | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    releaseWakeLockRef.current?.();
    releaseWakeLockRef.current = null;
    try {
      (window as NativeRecorderWindow).SagoNativeRecorder?.stopForegroundRecording();
    } catch {
      // Optional native bridge
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setIsPaused(false);
    setLevels(Array(16).fill(0.18));
  }, []);

  useEffect(() => cleanup, [cleanup]);

  // Background resilience: flush MediaRecorder buffers when switching apps & re-acquire WakeLock on return
  useEffect(() => {
    if (!isRecording) return;
    const onVisibility = () => {
      const rec = mediaRecorderRef.current;
      if (document.visibilityState === 'hidden') {
        if (rec && rec.state === 'recording') {
          try {
            rec.requestData();
          } catch {
            // Ignore unsupported requestData
          }
        }
      } else if (document.visibilityState === 'visible') {
        acquireRecordingWakeLock().then((release) => {
          releaseWakeLockRef.current?.();
          releaseWakeLockRef.current = release;
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [isRecording]);

  const startRecording = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('이 환경에서는 마이크 녹음 API(MediaRecorder)를 지원하지 않습니다.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      releaseWakeLockRef.current = await acquireRecordingWakeLock();
      try {
        (window as NativeRecorderWindow).SagoNativeRecorder?.startForegroundRecording();
      } catch {
        // Optional native foreground mic notification on Android APK
      }

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType =
        preferredTypes.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ||
        '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      elapsedRef.current = 0;
      setElapsedSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const duration = Math.max(1, elapsedRef.current);
        const resolver = resolveStopRef.current;
        resolveStopRef.current = null;
        cleanup();
        resolver?.({ blob, duration, mimeType: finalMime });
      };

      // Live audio frequency visualizer
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateWave = () => {
          analyser.getByteFrequencyData(dataArray);
          const bars: number[] = [];
          for (let i = 0; i < 16; i += 1) {
            const val = dataArray[i] / 255;
            bars.push(Math.max(0.15, Math.min(1, val * 1.35)));
          }
          setLevels(bars);
          rafRef.current = requestAnimationFrame(updateWave);
        };
        rafRef.current = requestAnimationFrame(updateWave);
      } catch {
        // Visualizer optional
      }

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setIsPaused(false);

      timerRef.current = setInterval(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          elapsedRef.current += 1;
          setElapsedSeconds(elapsedRef.current);
        }
      }, 1000);

      return true;
    } catch (err) {
      cleanup();
      setError(
        err instanceof Error
          ? `마이크 접근 실패: ${err.message}`
          : '마이크 권한이 거부되었거나 입력 장치를 찾을 수 없습니다.'
      );
      return false;
    }
  }, [cleanup]);

  const togglePause = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setIsPaused(true);
    } else if (rec.state === 'paused') {
      rec.resume();
      setIsPaused(false);
    }
  }, []);

  const stopRecording = useCallback((): Promise<RecordedAudioResult | null> => {
    return new Promise((resolve) => {
      const rec = mediaRecorderRef.current;
      if (!rec || rec.state === 'inactive') {
        cleanup();
        resolve(null);
        return;
      }
      resolveStopRef.current = resolve;
      rec.stop();
    });
  }, [cleanup]);

  return {
    isRecording,
    isPaused,
    elapsedSeconds,
    levels,
    error,
    startRecording,
    togglePause,
    stopRecording,
  };
}
