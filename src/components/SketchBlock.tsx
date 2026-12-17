import {
  Eraser,
  Maximize2,
  Minimize2,
  PenTool,
  Redo2,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isStylusSideButtonEraser } from '../services/nativeBridge';
import { useAppStore } from '../store/useAppStore';
import type { PaperStyle, PenToolType, StrokePoint, VectorStroke } from '../types/canvas';
import type { NoteBlock } from '../types/note';
import {
  eraseStrokePartially,
  isPointNearStroke,
  renderStroke,
  simplifyStrokePoints,
  straightenHighlighterIfNearlyAxisAligned,
} from '../utils/canvasEngine';
import { createId } from '../utils/id';
import { getShapeKoreanName, recognizeShape, shapeToSampledPoints } from '../utils/shapeRecognizer';

interface SketchBlockProps {
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

const PAPER_LABELS: Array<{ id: PaperStyle; label: string }> = [
  { id: 'blank', label: '무지' },
  { id: 'lined', label: '줄노트' },
  { id: 'grid', label: '모눈' },
  { id: 'dot', label: '도트' },
];

/**
 * Inline Drift-Free Vector Sketchpad Block (/그림판):
 * - Lives inside the document block flow so editing paragraphs above NEVER causes stroke coordinate drift.
 * - Uses 2-layer canvas (static committed cache + live active stroke layer) + RDP point simplification.
 * - Integrates cleanly with PenToolbar via activeCanvasTarget so switching pens never unlocks page overlay.
 * - Supports Two-Finger Pinch Zoom, Zoom controls, and Undo / Redo history.
 */
export function SketchBlock({ block, onChange }: SketchBlockProps) {
  const theme = useAppStore((s) => s.theme);
  const penConfig = useAppStore((s) => s.penConfig);
  const setActiveCanvasTarget = useAppStore((s) => s.setActiveCanvasTarget);
  const pushToast = useAppStore((s) => s.pushToast);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [width, setWidth] = useState(680);
  const [zoom, setZoom] = useState(1);
  const [undoStack, setUndoStack] = useState<VectorStroke[][]>([]);
  const [redoStack, setRedoStack] = useState<VectorStroke[][]>([]);

  const activeStrokeRef = useRef<VectorStroke | null>(null);
  const eraserWorkingRef = useRef<VectorStroke[] | null>(null);
  const eraserCursorRef = useRef<{ x: number; y: number } | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const canvasRectRef = useRef<DOMRect | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingStaticRef = useRef(false);
  const pendingLiveRef = useRef(false);

  const inkActive =
    penConfig.activeCanvasTarget !== 'page' &&
    penConfig.activeCanvasTarget.kind === 'sketch' &&
    penConfig.activeCanvasTarget.blockId === block.id;

  const height = block.sketchHeight || 340;
  const paperStyle = block.sketchPaperStyle || 'grid';
  const committedStrokes = useMemo(() => block.sketchStrokes || [], [block.sketchStrokes]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      const cur = useAppStore.getState().penConfig.activeCanvasTarget;
      if (cur !== 'page' && cur.kind === 'sketch' && cur.blockId === block.id) {
        useAppStore.getState().setActiveCanvasTarget('page');
      }
    };
  }, [block.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(260, Math.floor(el.clientWidth));
      setWidth((prev) => (Math.abs(prev - w) < 2 ? prev : w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const commitSketchStrokes = useCallback(
    (next: VectorStroke[]) => {
      setUndoStack((prev) => [...prev.slice(-29), committedStrokes]);
      setRedoStack([]);
      onChange({ sketchStrokes: next });
    },
    [committedStrokes, onChange]
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [committedStrokes, ...r.slice(0, 29)]);
    onChange({ sketchStrokes: prev });
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[0];
    setRedoStack((r) => r.slice(1));
    setUndoStack((s) => [...s.slice(-29), committedStrokes]);
    onChange({ sketchStrokes: next });
  };

  // Layer 1: Static Cache Canvas (reads eraserWorkingRef directly with zero React setState while erasing)
  const redrawStatic = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2);
    const drawW = Math.floor(width * zoom);
    const drawH = Math.floor(height * zoom);
    if (canvas.width !== Math.floor(drawW * dpr) || canvas.height !== Math.floor(drawH * dpr)) {
      canvas.width = Math.floor(drawW * dpr);
      canvas.height = Math.floor(drawH * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const strokesToDraw = eraserWorkingRef.current ?? committedStrokes;
    const isDark = theme === 'dark';
    for (const s of strokesToDraw) {
      if (s.tool === 'highlighter') renderStroke(ctx, s, { isDark });
    }
    for (const s of strokesToDraw) {
      if (s.tool !== 'highlighter') renderStroke(ctx, s, { isDark });
    }
    ctx.restore();
  }, [committedStrokes, height, theme, width, zoom]);

  // Layer 2: O(1) Live Stroke Canvas
  const redrawLive = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2);
    const drawW = Math.floor(width * zoom);
    const drawH = Math.floor(height * zoom);
    if (canvas.width !== Math.floor(drawW * dpr) || canvas.height !== Math.floor(drawH * dpr)) {
      canvas.width = Math.floor(drawW * dpr);
      canvas.height = Math.floor(drawH * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isDark = theme === 'dark';
    if (activeStrokeRef.current) {
      renderStroke(ctx, activeStrokeRef.current, { isDark });
    }
    if (eraserCursorRef.current) {
      ctx.beginPath();
      ctx.arc(
        eraserCursorRef.current.x,
        eraserCursorRef.current.y,
        penConfig.eraserWidth / zoom,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 1.4 / zoom;
      ctx.stroke();
    }
    ctx.restore();
  }, [height, penConfig.eraserWidth, theme, width, zoom]);

  const scheduleDraw = useCallback(
    (includeStatic = false) => {
      if (includeStatic) pendingStaticRef.current = true;
      pendingLiveRef.current = true;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingStaticRef.current) {
          pendingStaticRef.current = false;
          redrawStatic();
        }
        if (pendingLiveRef.current) {
          pendingLiveRef.current = false;
          redrawLive();
        }
      });
    },
    [redrawLive, redrawStatic]
  );

  useEffect(() => {
    redrawStatic();
  }, [redrawStatic]);

  useEffect(() => {
    redrawLive();
  }, [redrawLive]);

  const toLocal = (
    e: PointerEvent | React.PointerEvent<HTMLCanvasElement>,
    cachedRect?: DOMRect | null
  ) => {
    const rect = cachedRect ?? liveCanvasRef.current!.getBoundingClientRect();
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.52;
    return {
      x: (e.clientX - rect.left) / zoom,
      y: (e.clientY - rect.top) / zoom,
      pressure,
    };
  };

  const applyEraseAt = (x: number, y: number) => {
    const current = eraserWorkingRef.current ?? committedStrokes;
    const r = penConfig.eraserWidth / zoom;
    if (penConfig.eraserMode === 'stroke') {
      eraserWorkingRef.current = current.filter((s) => !isPointNearStroke(x, y, s, r));
    } else {
      const next: VectorStroke[] = [];
      for (const s of current) next.push(...eraseStrokePartially(s, x, y, r));
      eraserWorkingRef.current = next;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!inkActive) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch' && (e.width > 90 || e.height > 90)) return;
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) return;

    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on mobile WebViews
    }
    activePointerIdRef.current = e.pointerId;
    canvasRectRef.current = e.currentTarget.getBoundingClientRect();

    const pt = toLocal(e, canvasRectRef.current);
    const sideEraser = isStylusSideButtonEraser(e);

    if (sideEraser || penConfig.activeTool === 'eraser') {
      eraserWorkingRef.current = [...committedStrokes];
      eraserCursorRef.current = { x: pt.x, y: pt.y };
      applyEraseAt(pt.x, pt.y);
      scheduleDraw(true);
      return;
    }

    const tool: PenToolType =
      penConfig.activeTool === 'lasso' || penConfig.activeTool === 'clozeTape'
        ? 'ballpoint'
        : (penConfig.activeTool as PenToolType);
    const isHL = tool === 'highlighter';

    activeStrokeRef.current = {
      id: createId('skt'),
      tool,
      color: isHL ? penConfig.highlighterColor : penConfig.color,
      width: isHL ? penConfig.highlighterWidth : penConfig.width,
      opacity: isHL ? 0.42 : tool === 'pencil' ? 0.85 : 1,
      points: [[pt.x, pt.y, pt.pressure]],
      timestamps: [Date.now()],
      createdAt: Date.now(),
    };
    scheduleDraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = canvasRectRef.current ?? e.currentTarget.getBoundingClientRect();
    const native = e.nativeEvent;
    const events: PointerEvent[] =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [native];
    const list = events.length > 0 ? events : [native];

    if (eraserWorkingRef.current) {
      for (const ev of list) {
        const pt = toLocal(ev, rect);
        eraserCursorRef.current = { x: pt.x, y: pt.y };
        applyEraseAt(pt.x, pt.y);
      }
      scheduleDraw(true);
      return;
    }

    const active = activeStrokeRef.current;
    if (!active || active.shape) return;

    const now = Date.now();
    for (const ev of list) {
      const pt = toLocal(ev, rect);
      const last = active.points[active.points.length - 1];
      if (!last || Math.hypot(pt.x - last[0], pt.y - last[1]) >= 1.2) {
        active.points.push([pt.x, pt.y, pt.pressure] as StrokePoint);
        active.timestamps?.push(now);
      }
    }

    if (active.tool === 'shape') {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      holdTimerRef.current = setTimeout(() => {
        const cur = activeStrokeRef.current;
        if (!cur || cur.points.length < 4) return;
        const shape = recognizeShape(cur.points);
        if (shape) {
          cur.shape = shape;
          cur.points = shapeToSampledPoints(shape);
          scheduleDraw();
          pushToast(`도형 자동 보정: ${getShapeKoreanName(shape.kind)}`, 'info');
        }
      }, penConfig.autoShapeHoldMs);
    }

    scheduleDraw();
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    canvasRectRef.current = null;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    if (eraserWorkingRef.current) {
      const next = eraserWorkingRef.current;
      eraserWorkingRef.current = null;
      eraserCursorRef.current = null;
      commitSketchStrokes(next);
      redrawStatic();
      redrawLive();
      return;
    }

    const active = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!active) {
      redrawLive();
      return;
    }

    if (active.tool === 'highlighter' && active.points.length >= 2) {
      active.points = straightenHighlighterIfNearlyAxisAligned(active.points);
    } else if (active.tool === 'shape' && !active.shape && active.points.length >= 4) {
      const shape = recognizeShape(active.points);
      if (shape) {
        active.shape = shape;
        active.points = shapeToSampledPoints(shape);
        pushToast(`도형 자동 보정: ${getShapeKoreanName(shape.kind)}`, 'info');
      }
    } else if (!active.shape && active.points.length > 5) {
      active.points = simplifyStrokePoints(active.points, 0.6);
    }

    commitSketchStrokes([...committedStrokes, active]);
    redrawLive();
  };

  const paperClass =
    paperStyle === 'lined'
      ? 'paper-lined'
      : paperStyle === 'grid'
      ? 'paper-grid'
      : paperStyle === 'dot'
      ? 'paper-dot'
      : 'paper-blank';

  return (
    <div className="my-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/80 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <PenTool className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
          <input
            type="text"
            value={block.sketchTitle || ''}
            onChange={(e) => onChange({ sketchTitle: e.target.value })}
            placeholder="인라인 손글씨 그림판 (밀림 없는 본문 고정 필기)"
            className="min-w-0 bg-transparent text-xs font-semibold text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] w-44 sm:w-60"
          />
          <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
            {committedStrokes.length}획
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (!inkActive) {
                setActiveCanvasTarget({ kind: 'sketch', blockId: block.id });
              } else {
                setActiveCanvasTarget('page');
              }
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              inkActive
                ? 'bg-[var(--accent-primary)] text-white'
                : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <PenTool className="h-3 w-3" />
            {inkActive ? '그림판 필기 중' : '그림판 필기 켜기'}
          </button>

          <select
            aria-label="그림판 배경 용지"
            value={paperStyle}
            onChange={(e) => onChange({ sketchPaperStyle: e.target.value as PaperStyle })}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] text-[var(--text-secondary)] outline-none"
          >
            {PAPER_LABELS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          {/* Sketch Pinch / Button Zoom */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
              title="그림판 축소"
              className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="100% 배율 초기화"
              className="px-1 font-mono text-[10px] text-[var(--text-secondary)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
              title="그림판 확대 (두 손가락 핀치 줌 지원)"
              className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            disabled={height <= 220}
            onClick={() => onChange({ sketchHeight: Math.max(220, height - 100) })}
            title="그림판 높이 축소"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={height >= 840}
            onClick={() => onChange({ sketchHeight: Math.min(840, height + 100) })}
            title="그림판 높이 확장"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="그림판 실행 취소"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="그림판 다시 실행"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          {committedStrokes.length > 0 && (
            <button
              type="button"
              onClick={() => commitSketchStrokes([])}
              title="그림판 전체 지우기"
              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 2-Layer Zoomable Vector Drawing Surface */}
      <div
        ref={containerRef}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            // Cancel any in-progress 1-finger stroke when a 2-finger pinch begins
            if (activeStrokeRef.current) {
              activeStrokeRef.current = null;
              activePointerIdRef.current = null;
              canvasRectRef.current = null;
              redrawLive();
            }
            const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
            );
            pinchStartRef.current = { dist, zoom };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchStartRef.current && pinchStartRef.current.dist > 10) {
            const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
            );
            const ratio = dist / pinchStartRef.current.dist;
            const nextZoom = Math.max(
              0.75,
              Math.min(2.2, Math.round(pinchStartRef.current.zoom * ratio * 20) / 20)
            );
            if (Math.abs(nextZoom - zoom) >= 0.05) {
              setZoom(nextZoom);
            }
          }
        }}
        onTouchEnd={() => {
          pinchStartRef.current = null;
        }}
        style={{ height }}
        className={`relative w-full overflow-auto ${paperClass} bg-[var(--bg-canvas)]`}
      >
        <div
          style={{
            width: Math.floor(width * zoom),
            height: Math.floor(height * zoom),
            position: 'relative',
          }}
        >
          <canvas
            ref={staticCanvasRef}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
          />
          <canvas
            ref={liveCanvasRef}
            data-sketch-canvas={block.id}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
            onLostPointerCapture={finishPointer}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: inkActive ? 'auto' : 'none',
              touchAction: inkActive ? 'none' : 'pan-y pinch-zoom',
              cursor: inkActive
                ? penConfig.activeTool === 'eraser'
                  ? 'cell'
                  : 'crosshair'
                : 'default',
            }}
          />
        </div>
        {!inkActive && committedStrokes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center px-4">
            <Eraser className="h-5 w-5 text-[var(--text-muted)] opacity-50" />
            <span className="text-xs font-medium text-[var(--text-muted)]">
              &apos;그림판 필기 켜기&apos;를 눌러 도식·수식 풀이·손글씨를 그려 넣으세요
            </span>
            <span className="text-[11px] text-[var(--text-muted)] opacity-75">
              문단 흐름에 고정되어 위 텍스트를 편집해도 필기 좌표가 밀리지 않습니다
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
