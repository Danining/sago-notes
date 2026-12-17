import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownLeft,
  ScanSearch,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { PenToolType, StrokePoint, VectorStroke } from '../types/canvas';
import type { Note } from '../types/note';
import {
  renderStroke,
  simplifyStrokePoints,
  straightenHighlighterIfNearlyAxisAligned,
} from '../utils/canvasEngine';
import { createId } from '../utils/id';

interface ZoomBoxPanelProps {
  note: Note;
  stageWidth: number;
  stageHeight: number;
  targetRect: { x: number; y: number; width: number; height: number };
  onChangeTarget: (next: { x: number; y: number; width: number; height: number }) => void;
}

const ZOOM_MAG = 2.2;
const BOX_DISPLAY_H = 188;

/**
 * GoodNotes-style Magnified Zoom Writing Box:
 * Write neat, tiny handwriting in a comfortable 2.2x magnified dock at the bottom of the screen.
 * Strokes map cleanly back to exact page coordinates and auto-advance rightward as you write!
 */
export function ZoomBoxPanel({
  note,
  stageWidth,
  stageHeight,
  targetRect,
  onChangeTarget,
}: ZoomBoxPanelProps) {
  const theme = useAppStore((s) => s.theme);
  const penConfig = useAppStore((s) => s.penConfig);
  const updatePenConfig = useAppStore((s) => s.updatePenConfig);
  const commitNoteStrokes = useAppStore((s) => s.commitNoteStrokes);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeStrokeRef = useRef<VectorStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const canvasRectRef = useRef<DOMRect | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const [autoAdvance, setAutoAdvance] = useState(true);
  const [boxWidth, setBoxWidth] = useState(560);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(280, Math.floor(el.clientWidth));
      setBoxWidth(w);
      const pageW = Math.round(w / ZOOM_MAG);
      const pageH = Math.round(BOX_DISPLAY_H / ZOOM_MAG);
      if (Math.abs(targetRect.width - pageW) > 6 || Math.abs(targetRect.height - pageH) > 4) {
        onChangeTarget({
          x: Math.max(0, Math.min(Math.max(0, stageWidth - pageW), targetRect.x)),
          y: Math.max(0, Math.min(Math.max(0, stageHeight - pageH), targetRect.y)),
          width: pageW,
          height: pageH,
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onChangeTarget, stageHeight, stageWidth, targetRect.height, targetRect.width, targetRect.x, targetRect.y]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, boxWidth < 768 ? 1.5 : 2);
    if (canvas.width !== Math.floor(boxWidth * dpr) || canvas.height !== Math.floor(BOX_DISPLAY_H * dpr)) {
      canvas.width = Math.floor(boxWidth * dpr);
      canvas.height = Math.floor(BOX_DISPLAY_H * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boxWidth, BOX_DISPLAY_H);

    // Subtle ruled baseline guide inside Zoom Box
    ctx.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(30,78,140,0.12)';
    ctx.lineWidth = 1;
    for (let y = 46; y < BOX_DISPLAY_H; y += 46) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(boxWidth, y);
      ctx.stroke();
    }

    // Right auto-advance shaded trigger zone (rightmost 22%)
    if (autoAdvance) {
      const zoneX = boxWidth * 0.78;
      ctx.fillStyle = theme === 'dark' ? 'rgba(91,155,248,0.11)' : 'rgba(30,78,140,0.08)';
      ctx.fillRect(zoneX, 0, boxWidth - zoneX, BOX_DISPLAY_H);
      ctx.strokeStyle = theme === 'dark' ? 'rgba(91,155,248,0.35)' : 'rgba(30,78,140,0.3)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(zoneX, 0);
      ctx.lineTo(zoneX, BOX_DISPLAY_H);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Render existing page strokes inside magnified target window
    ctx.save();
    ctx.scale(ZOOM_MAG, ZOOM_MAG);
    ctx.translate(-targetRect.x, -targetRect.y);

    const isDark = theme === 'dark';
    for (const s of note.strokes) {
      if (s.tool === 'highlighter') renderStroke(ctx, s, { isDark });
    }
    for (const s of note.strokes) {
      if (s.tool !== 'highlighter') renderStroke(ctx, s, { isDark });
    }
    if (activeStrokeRef.current) {
      renderStroke(ctx, activeStrokeRef.current, { isDark });
    }

    ctx.restore();
    ctx.restore();
  }, [autoAdvance, boxWidth, note.strokes, targetRect.x, targetRect.y, theme]);

  const scheduleRedraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      redraw();
    });
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const moveTarget = (dx: number, dy: number) => {
    const nextX = Math.max(0, Math.min(Math.max(0, stageWidth - targetRect.width), targetRect.x + dx));
    const nextY = Math.max(0, Math.min(Math.max(0, stageHeight - targetRect.height), targetRect.y + dy));
    onChangeTarget({ ...targetRect, x: Math.round(nextX), y: Math.round(nextY) });
  };

  const newlineTarget = () => {
    const nextY = Math.min(Math.max(0, stageHeight - targetRect.height), targetRect.y + Math.round(targetRect.height * 0.72));
    onChangeTarget({ ...targetRect, x: 48, y: Math.round(nextY) });
  };

  const toPagePoint = (
    e: PointerEvent | React.PointerEvent<HTMLCanvasElement>,
    cachedRect?: DOMRect | null
  ): StrokePoint => {
    const rect = cachedRect ?? canvasRef.current!.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.52;
    return [targetRect.x + lx / ZOOM_MAG, targetRect.y + ly / ZOOM_MAG, pressure];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (penConfig.inputMode === 'pen-only' && e.pointerType === 'touch') return;
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on mobile WebViews
    }
    activePointerIdRef.current = e.pointerId;
    canvasRectRef.current = e.currentTarget.getBoundingClientRect();

    const tool: PenToolType =
      penConfig.activeTool === 'eraser' ||
      penConfig.activeTool === 'lasso' ||
      penConfig.activeTool === 'clozeTape'
        ? 'ballpoint'
        : penConfig.activeTool;

    const isHl = tool === 'highlighter';
    activeStrokeRef.current = {
      id: createId('strk'),
      tool,
      color: isHl ? penConfig.highlighterColor : penConfig.color,
      width: isHl ? penConfig.highlighterWidth : penConfig.width,
      opacity: isHl ? 0.42 : tool === 'pencil' ? 0.84 : 1,
      points: [toPagePoint(e, canvasRectRef.current)],
      timestamps: [Date.now()],
      createdAt: Date.now(),
    };
    scheduleRedraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const rect = canvasRectRef.current ?? e.currentTarget.getBoundingClientRect();
    const pt = toPagePoint(e, rect);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.9) {
      pts.push(pt);
      activeStrokeRef.current.timestamps?.push(Date.now());
      scheduleRedraw();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    canvasRectRef.current = null;
    const active = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!active) return;

    if (active.tool === 'highlighter' && active.points.length >= 2) {
      active.points = straightenHighlighterIfNearlyAxisAligned(active.points);
    } else if (active.points.length > 5) {
      active.points = simplifyStrokePoints(active.points, 0.55);
    }

    commitNoteStrokes(note.id, [...note.strokes, active], true);

    // Auto-advance rightward when stroke finishes inside the right 22% trigger margin
    if (autoAdvance && active.points.length > 0) {
      const maxX = Math.max(...active.points.map((p) => p[0]));
      const triggerX = targetRect.x + targetRect.width * 0.78;
      if (maxX >= triggerX) {
        const shift = Math.round(targetRect.width * 0.52);
        if (targetRect.x + targetRect.width + 24 < stageWidth) {
          moveTarget(shift, 0);
        } else {
          newlineTarget();
        }
      }
    }
    redraw();
  };

  return (
    <div
      style={{ boxShadow: 'var(--shadow-float)' }}
      className="no-print sticky bottom-2 z-30 mx-auto my-2 w-[96%] max-w-3xl overflow-hidden rounded-2xl border-2 border-[var(--accent-primary)]/50 bg-[var(--bg-surface)]/98 backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <ScanSearch className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
          <span className="font-bold text-[var(--text-primary)]">확대 필기 창 ({ZOOM_MAG}x)</span>
          <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            자동 우측 이동
          </label>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => moveTarget(-Math.round(targetRect.width * 0.45), 0)}
            title="왼쪽으로 이동"
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 hover:bg-[var(--bg-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => moveTarget(Math.round(targetRect.width * 0.45), 0)}
            title="오른쪽으로 이동"
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 hover:bg-[var(--bg-hover)]"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => moveTarget(0, -Math.round(targetRect.height * 0.65))}
            title="위로 이동"
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 hover:bg-[var(--bg-hover)]"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => moveTarget(0, Math.round(targetRect.height * 0.65))}
            title="아래로 이동"
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 hover:bg-[var(--bg-hover)]"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={newlineTarget}
            title="다음 줄 왼쪽 시작으로 줄바꿈"
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-primary-hover)]"
          >
            <CornerDownLeft className="h-3 w-3" /> 줄바꿈
          </button>
          <button
            type="button"
            onClick={() => updatePenConfig({ zoomBoxOpen: false })}
            title="확대 필기 창 닫기"
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full bg-[var(--bg-canvas)]" style={{ height: BOX_DISPLAY_H }}>
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ width: '100%', height: BOX_DISPLAY_H, touchAction: 'none', cursor: 'crosshair' }}
        />
      </div>
    </div>
  );
}
