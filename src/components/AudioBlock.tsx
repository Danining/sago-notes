import {
  Bookmark,
  Download,
  Mic,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { useAppStore } from '../store/useAppStore';
import type { AudioBookmark, NoteBlock } from '../types/note';
import { createId, formatDateTimeStamp, formatDuration, formatFileSize } from '../utils/id';
import { saveNamedBlobDirect } from '../utils/sagoFormat';

interface AudioBlockProps {
  noteId: string;
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

export function AudioBlock({ noteId, block, onChange }: AudioBlockProps) {
  const saveNoteAsset = useAppStore((s) => s.saveNoteAsset);
  const getAssetUrl = useAppStore((s) => s.getAssetUrl);
  const getAssetBlob = useAppStore((s) => s.getAssetBlob);
  const pushToast = useAppStore((s) => s.pushToast);
  const micPermission = useAppStore((s) => s.micPermission);
  const requestMicAccess = useAppStore((s) => s.requestMicAccess);

  const recorder = useAudioRecorder();
  const [loadedAudio, setLoadedAudio] = useState<{ id: string; url: string } | null>(null);
  const audioUrl = block.assetId && loadedAudio?.id === block.assetId ? loadedAudio.url : null;
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(block.audioDuration || 0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const [liveRecordingBookmarks, setLiveRecordingBookmarks] = useState<AudioBookmark[]>([]);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const bookmarks = block.audioBookmarks || [];

  useEffect(() => {
    let active = true;
    const targetId = block.assetId;
    if (!targetId) return;
    getAssetUrl(targetId).then((url) => {
      if (active && url) setLoadedAudio({ id: targetId, url });
    });
    return () => {
      active = false;
    };
  }, [block.assetId, getAssetUrl]);

  const handleStartRecording = async () => {
    if (micPermission !== 'granted') {
      const ok = await requestMicAccess();
      if (!ok) return;
    }
    setLiveRecordingBookmarks([]);
    await recorder.startRecording();
  };

  const handleDropLiveBookmark = () => {
    const label = bookmarkDraft.trim() || `중요 포인트 #${liveRecordingBookmarks.length + 1}`;
    const bm: AudioBookmark = {
      id: createId('abm'),
      time: recorder.elapsedSeconds,
      label,
    };
    setLiveRecordingBookmarks((prev) => [...prev, bm]);
    setBookmarkDraft('');
    pushToast(`${formatDuration(bm.time)} 시점에 타임스탬프 책갈피를 찍었습니다.`, 'info');
  };

  const handleStopAndSave = async () => {
    const recorded = await recorder.stopRecording();
    if (!recorded) return;
    const ext = recorded.mimeType.includes('mp4')
      ? 'm4a'
      : recorded.mimeType.includes('ogg')
      ? 'ogg'
      : 'webm';
    const fileName = `음성메모_${Date.now()}.${ext}`;
    const asset = await saveNoteAsset(noteId, recorded.blob, fileName, recorded.mimeType);
    const mergedBookmarks = [...bookmarks, ...liveRecordingBookmarks].sort((a, b) => a.time - b.time);
    setLiveRecordingBookmarks([]);
    onChange({
      assetId: asset.id,
      fileName: asset.originalName,
      fileSize: asset.size,
      mimeType: asset.mimeType,
      audioDuration: recorded.duration,
      audioBookmarks: mergedBookmarks,
      caption: block.caption || `녹음 시각: ${formatDateTimeStamp()}`,
    });
    setDuration(recorded.duration);
    pushToast('음성 녹음과 타임스탬프 책갈피가 로컬 DB에 저장되었습니다 (.sago 포함).', 'success');
  };

  const handleUploadAudio = async (file: File) => {
    const asset = await saveNoteAsset(noteId, file, file.name, file.type || 'audio/mpeg');
    onChange({
      assetId: asset.id,
      fileName: file.name,
      fileSize: file.size,
      mimeType: asset.mimeType,
      caption: block.caption || file.name,
    });
    pushToast(`'${file.name}' 오디오 파일을 첨부했습니다.`, 'success');
  };

  const togglePlayback = () => {
    const el = audioElRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
    } else {
      el.play().catch(() => undefined);
    }
  };

  const skipBy = (deltaSec: number) => {
    const el = audioElRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(duration > 0 ? duration : el.duration || 0, el.currentTime + deltaSec));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const seekTo = (timeSec: number) => {
    const el = audioElRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, timeSec);
    setCurrentTime(Math.max(0, timeSec));
    if (!isPlaying) {
      el.play().catch(() => undefined);
    }
  };

  const addPlaybackBookmark = () => {
    const t = Math.floor(currentTime);
    const label = bookmarkDraft.trim() || `책갈피 (${formatDuration(t)})`;
    const next: AudioBookmark[] = [
      ...bookmarks,
      { id: createId('abm'), time: t, label },
    ].sort((a, b) => a.time - b.time);
    onChange({ audioBookmarks: next });
    setBookmarkDraft('');
    pushToast(`${formatDuration(t)} 타임스탬프 책갈피를 추가했습니다.`, 'success');
  };

  const removeBookmark = (id: string) => {
    onChange({ audioBookmarks: bookmarks.filter((b) => b.id !== id) });
  };

  const cycleSpeed = () => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(next);
    if (audioElRef.current) audioElRef.current.playbackRate = next;
  };

  const handleDownloadAudio = async () => {
    if (!block.assetId) return;
    const blob = await getAssetBlob(block.assetId);
    if (!blob) {
      pushToast('오디오 원본을 로컬 DB에서 찾을 수 없습니다.', 'error');
      return;
    }
    const res = await saveNamedBlobDirect(blob, block.fileName || 'voice_memo.webm');
    if (!res.cancelled) {
      pushToast(`오디오 저장 완료: ${res.folderPathLabel}`, 'success');
    }
  };

  if (audioUrl) {
    const safeDuration = duration > 0 ? duration : 1;
    const progressPct = Math.min(100, (currentTime / safeDuration) * 100);

    return (
      <div className="my-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-xs space-y-2.5">
        <audio
          ref={audioElRef}
          src={audioUrl}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        />

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => skipBy(-10)}
            title="10초 뒤로"
            aria-label="10초 뒤로"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-[10px] font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={togglePlayback}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
            title={isPlaying ? '일시정지' : '재생'}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => skipBy(10)}
            title="10초 앞으로"
            aria-label="10초 앞으로"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-[10px] font-bold"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)] truncate">
                <Volume2 className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                {block.fileName || '음성 녹음'}
              </span>
              <span className="font-mono shrink-0">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
            </div>

            <div className="mt-2 flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={safeDuration}
                step={0.1}
                value={currentTime}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setCurrentTime(t);
                  if (audioElRef.current) audioElRef.current.currentTime = t;
                }}
                style={{
                  background: `linear-gradient(to right, var(--accent-primary) ${progressPct}%, var(--border-subtle) ${progressPct}%)`,
                }}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full"
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <input
                type="text"
                value={block.caption || ''}
                onChange={(e) => onChange({ caption: e.target.value })}
                placeholder="음성 메모 설명 입력..."
                className="min-w-0 flex-1 bg-transparent text-[var(--text-secondary)] outline-none placeholder:text-[var(--text-muted)]"
              />
              <div className="flex items-center gap-1.5">
                {block.fileSize ? (
                  <span className="text-[11px] text-[var(--text-muted)]">{formatFileSize(block.fileSize)}</span>
                ) : null}
                <button
                  type="button"
                  onClick={cycleSpeed}
                  title="재생 속도 변경 (0.75x ~ 2x)"
                  className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[11px] hover:bg-[var(--bg-hover)]"
                >
                  {playbackRate}x
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAudio}
                  className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  title="오디오 다운로드 (웹·APK 지원)"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Timestamp Bookmarks Section */}
        <div className="border-t border-[var(--border-subtle)]/70 pt-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={bookmarkDraft}
              onChange={(e) => setBookmarkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addPlaybackBookmark();
                }
              }}
              placeholder={`현재 시점(${formatDuration(currentTime)}) 메모 입력 후 추가 (예: 시험 출제 강조)`}
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="button"
              onClick={addPlaybackBookmark}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
            >
              <Bookmark className="h-3 w-3" /> 타임스탬프 추가
            </button>
          </div>

          {bookmarks.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {bookmarks.map((bm) => (
                <span
                  key={bm.id}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-2 pr-1 py-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => seekTo(bm.time)}
                    className="inline-flex items-center gap-1 hover:text-[var(--accent-primary)] transition-colors"
                    title={`${formatDuration(bm.time)} 위치로 바로 이동하여 재생`}
                  >
                    <span className="font-mono font-semibold text-[var(--accent-primary)]">
                      {formatDuration(bm.time)}
                    </span>
                    <span className="text-[var(--text-primary)]">{bm.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeBookmark(bm.id)}
                    title="책갈피 삭제"
                    className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-red-500"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const micBadge =
    micPermission === 'granted'
      ? { label: '마이크 허용됨', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
      : micPermission === 'denied'
      ? { label: '마이크 차단됨', cls: 'bg-red-500/15 text-red-600 dark:text-red-400' }
      : micPermission === 'unsupported'
      ? { label: '녹음 미지원 환경', cls: 'bg-[var(--bg-hover)] text-[var(--text-muted)]' }
      : { label: '마이크 권한 필요', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' };

  return (
    <div className="my-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadAudio(f);
          e.target.value = '';
        }}
      />

      {recorder.isRecording ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-red-600" />
              </span>
              <span className="font-mono text-sm font-semibold text-red-600 dark:text-red-400">
                {recorder.isPaused ? '일시정지' : '녹음 중'} · {formatDuration(recorder.elapsedSeconds)}
              </span>
              <div className="flex h-7 items-center gap-0.5">
                {recorder.levels.map((lv, idx) => (
                  <span
                    key={idx}
                    className="w-1 rounded-full bg-[var(--accent-primary)] transition-all duration-75"
                    style={{ height: `${Math.round(lv * 26)}px` }}
                  />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={recorder.togglePause}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              >
                {recorder.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {recorder.isPaused ? '재개' : '일시정지'}
              </button>
              <button
                type="button"
                onClick={handleStopAndSave}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                <Square className="h-3 w-3 fill-current" /> 저장 완료
              </button>
            </div>
          </div>

          {/* Live Recording Timestamp Dropper */}
          <div className="flex items-center gap-1.5 border-t border-[var(--border-subtle)]/70 pt-2.5">
            <input
              type="text"
              value={bookmarkDraft}
              onChange={(e) => setBookmarkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleDropLiveBookmark();
                }
              }}
              placeholder="녹음 중 중요 구간 메모 입력 (예: 기말고사 핵심)..."
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="button"
              onClick={handleDropLiveBookmark}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white"
            >
              <Bookmark className="h-3.5 w-3.5" /> {formatDuration(recorder.elapsedSeconds)} 찍기
            </button>
          </div>
          {liveRecordingBookmarks.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {liveRecordingBookmarks.map((bm) => (
                <span
                  key={bm.id}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]"
                >
                  <span className="font-mono font-bold">{formatDuration(bm.time)}</span>
                  <span>{bm.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] shrink-0">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">실시간 음성 녹음 · 강의 책갈피</span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${micBadge.cls}`}>
                  <ShieldCheck className="h-3 w-3" />
                  {micBadge.label}
                </span>
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                녹음·재생 중 타임스탬프 책갈피와 ±10초 이동 지원 · `.sago`에 무손실 포함
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {micPermission !== 'granted' && micPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => requestMicAccess()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> 마이크 권한 요청
              </button>
            )}
            <button
              type="button"
              onClick={handleStartRecording}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
            >
              <Mic className="h-3.5 w-3.5" /> 녹음 시작
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <Upload className="h-3.5 w-3.5" /> 오디오 첨부
            </button>
          </div>
        </div>
      )}

      {recorder.error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">{recorder.error}</p>
      )}
    </div>
  );
}
