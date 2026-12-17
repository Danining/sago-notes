import { Copy, Eraser, Eye, EyeOff, Palette, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isStylusSideButtonEraser } from '../services/nativeBridge';
import { useAppStore } from '../store/useAppStore';
import {
  PEN_COLORS,
  type CanvasClozeRegion,
  type PenToolType,
  type StrokePoint,
  type VectorStroke,
} from '../types/canvas';
import type { Note } from '../types/note';
import {
  eraseStrokePartially,
  findStrokesInsideLasso,
  getStrokesBoundingBox,
  isPointNearStroke,
  renderStroke,
  scaleStrokes,
  simplifyStrokePoints,
  straightenHighlighterIfNearlyAxisAligned,
  translateStrokes,
  type BoundingBox,
} from '../utils/canvasEngine';
import { createId } from '../utils/id';
import { getShapeKoreanName, recognizeShape, shapeToSampledPoints } from '../utils/shapeRecognizer';

interface HandwritingCanvasProps {
  note: Note;
  width: number;
  height: number;
  canvasZoom?: number;
  zoomBoxTarget?: { x: number; y: number; width: number; height: number } | null;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

export function HandwritingCanvas({
  note,
  width,
  height,
  canvasZoom = 1,
  zoomBoxTarget = null,
}: HandwritingCanvasProps) {
  const theme = useAppStore((s) => s.theme);
  const penConfig = useAppStore((s) => s.penConfig);
  const commitNoteStrokes = useAppStore((s) => s.commitNoteStrokes);
  const addCanvasCloze = useAppStore((s) => s.addCanvasCloze);
  const toggleCanvasCloze = useAppStore((s) => s.toggleCanvasCloze);
  const deleteCanvasCloze = useAppStore((s) => s.deleteCanvasCloze);
  const pushToast = useAppStore((s) => s.pushToast);

  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<VectorStroke | null>(null);
  const predictedTailRef = useRef<StrokePoint[]>([]);
  const lassoPolygonRef = useRef<[number, number][]>([]);
  const clozeDraftRef = useRef<{ startX: number; startY: number; currX: number; currY: number } | null>(null);
  const eraserActiveRef = useRef(false);
  const eraserWorkingStrokesRef = useRef<VectorStroke[] | null>(null);
  const eraserCursorRef = useRef<{ x: number; y: number } | null>(null);
  const holdShapeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const canvasRectRef = useRef<DOMRect | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingStaticRedrawRef = useRef(false);
  const pendingLiveRedrawRef = useRef(false);

  // Lasso Selection State scoped to active note and lasso tool
  const [lassoSelection, setLassoSelection] = useState<{ scopeKey: string; ids: string[] }>({
    scopeKey: '',
    ids: [],
  });
  const [showLassoColors, setShowLassoColors] = useState(false);
  const [liveStrokesPreview, setLiveStrokesPreview] = useState<VectorStroke[] | null>(null);
  const [stylusButtonErasing, setStylusButtonErasing] = useState(false);

  const dragTransformRef = useRef<{
    kind: 'move' | 'resize';
    corner?: ResizeCorner;
    startX: number;
    startY: number;
    initialBox: BoundingBox;
    initialStrokes: VectorStroke[];
  } | null>(null);

  const lassoScopeKey = `${note.id}:${penConfig.activeTool}`;
  const selectedIds = useMemo(
    () => (lassoSelection.scopeKey === lassoScopeKey ? lassoSelection.ids : []),
    [lassoScopeKey, lassoSelection]
  );
  const setSelectedIds = useCallback(
    (ids: string[]) => {
      setLassoSelection({ scopeKey: lassoScopeKey, ids });
    },
    [lassoScopeKey]
  );

  const renderedStrokes = liveStrokesPreview ?? note.strokes;
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedBoundingBox = useMemo(() => {
    if (selectedIds.length === 0) return null;
    const subset = renderedStrokes.filter((s) => selectedIdSet.has(s.id));
    return getStrokesBoundingBox(subset);
  }, [renderedStrokes, selectedIdSet, selectedIds.length]);

  const computeCanvasDims = useCallback(() => {
    const targetW = Math.max(300, Math.floor(width));
    const targetH = Math.max(600, Math.floor(height));
    // Guard against Chromium/Android WebView texture limits & keep mobile GPU memory lean
    const isMobileViewport = targetW < 768;
    const maxDprCap = isMobileViewport ? 1.5 : 2;
    const maxTexHeight = isMobileViewport ? 8192 : 14000;
    const maxSafeDpr = Math.min(window.devicePixelRatio || 1, maxDprCap, maxTexHeight / targetH);
    const dpr = Math.max(0.5, maxSafeDpr);
    return { targetW, targetH, dpr };
  }, [height, width]);

  // Layer 1: Static Committed Strokes Cache (only redraws on commit/erase/theme/resize -> supports 5,000+ strokes smoothly)
  const redrawStatic = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { targetW, targetH, dpr } = computeCanvasDims();
    const pixW = Math.floor(targetW * dpr);
    const pixH = Math.floor(targetH * dpr);
    if (canvas.width !== pixW || canvas.height !== pixH) {
      canvas.width = pixW;
      canvas.height = pixH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);

    const strokesToDraw = eraserWorkingStrokesRef.current ?? renderedStrokes;
    const isDark = theme === 'dark';

    for (const s of strokesToDraw) {
      if (s.tool === 'highlighter') {
        renderStroke(ctx, s, { isDark, isSelected: selectedIdSet.has(s.id) });
      }
    }
    for (const s of strokesToDraw) {
      if (s.tool !== 'highlighter') {
        renderStroke(ctx, s, { isDark, isSelected: selectedIdSet.has(s.id) });
      }
    }
    ctx.restore();
  }, [computeCanvasDims, renderedStrokes, selectedIdSet, theme]);

  // Layer 2: O(1) Live Stroke / Lasso / Cloze / Eraser Cursor Layer
  const redrawLive = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { targetW, targetH, dpr } = computeCanvasDims();
    const pixW = Math.floor(targetW * dpr);
    const pixH = Math.floor(targetH * dpr);
    if (canvas.width !== pixW || canvas.height !== pixH) {
      canvas.width = pixW;
      canvas.height = pixH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);

    const isDark = theme === 'dark';

    // Active live stroke (+ optional 120Hz predicted tail points for zero-lag stylus feel)
    if (activeStrokeRef.current) {
      const active = activeStrokeRef.current;
      if (predictedTailRef.current.length > 0 && !active.shape) {
        renderStroke(
          ctx,
          { ...active, points: [...active.points, ...predictedTailRef.current] },
          { isDark }
        );
      } else {
        renderStroke(ctx, active, { isDark });
      }
    }

    // Active Lasso freehand loop
    if (lassoPolygonRef.current.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#2563EB';
      ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(lassoPolygonRef.current[0][0], lassoPolygonRef.current[0][1]);
      for (let i = 1; i < lassoPolygonRef.current.length; i += 1) {
        ctx.lineTo(lassoPolygonRef.current[i][0], lassoPolygonRef.current[i][1]);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Active Canvas Cloze Tape drag preview
    if (clozeDraftRef.current) {
      const { startX, startY, currX, currY } = clozeDraftRef.current;
      const rx = Math.min(startX, currX);
      const ry = Math.min(startY, currY);
      const rw = Math.abs(currX - startX);
      const rh = Math.abs(currY - startY);
      ctx.save();
      ctx.fillStyle = 'rgba(200, 90, 23, 0.32)';
      ctx.strokeStyle = '#C85A17';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // Eraser circular indicator
    if (eraserActiveRef.current && eraserCursorRef.current) {
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(237,234,228,0.75)' : 'rgba(28,27,24,0.65)';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.1)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(
        eraserCursorRef.current.x,
        eraserCursorRef.current.y,
        penConfig.eraserWidth,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Optional GoodNotes Zoom Box target window frame
    if (zoomBoxTarget) {
      ctx.save();
      ctx.strokeStyle = '#1E4E8C';
      ctx.fillStyle = 'rgba(30, 78, 140, 0.08)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(zoomBoxTarget.x, zoomBoxTarget.y, zoomBoxTarget.width, zoomBoxTarget.height);
      ctx.strokeRect(zoomBoxTarget.x, zoomBoxTarget.y, zoomBoxTarget.width, zoomBoxTarget.height);
      ctx.restore();
    }

    ctx.restore();
  }, [computeCanvasDims, penConfig.eraserWidth, theme, zoomBoxTarget]);

  const scheduleRedraw = useCallback(
    (includeStatic = false) => {
      if (includeStatic || eraserActiveRef.current) {
        pendingStaticRedrawRef.current = true;
      }
      pendingLiveRedrawRef.current = true;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingStaticRedrawRef.current) {
          pendingStaticRedrawRef.current = false;
          redrawStatic();
        }
        if (pendingLiveRedrawRef.current) {
          pendingLiveRedrawRef.current = false;
          redrawLive();
        }
      });
    },
    [redrawLive, redrawStatic]
  );

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (holdShapeTimerRef.current) {
        clearTimeout(holdShapeTimerRef.current);
        holdShapeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    redrawStatic();
  }, [redrawStatic]);

  useEffect(() => {
    redrawLive();
  }, [redrawLive]);

  const getLocalCoords = (
    e: PointerEvent | React.PointerEvent,
    cachedRect?: DOMRect | null
  ): { x: number; y: number; pressure: number } => {
    const rect = cachedRect ?? canvasRef.current!.getBoundingClientRect();
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.52;
    const z = canvasZoom > 0 ? canvasZoom : 1;
    return {
      x: (e.clientX - rect.left) / z,
      y: (e.clientY - rect.top) / z,
      pressure,
    };
  };

  /** Determine whether this PointerEvent should draw vs pass through for scrolling (Palm Rejection & Separation) */
  const shouldAcceptPointer = (e: React.PointerEvent<HTMLCanvasElement>): boolean => {
    if (penConfig.inputMode === 'locked') return false;
    // Ignore secondary mouse buttons
    if (e.pointerType === 'mouse' && e.button !== 0) return false;

    // Realistic palm rejection threshold (normal fingers/thumbs on mobile report 35-65px; palms report 95px+)
    if (e.pointerType === 'touch' && (e.width > 90 || e.height > 90)) {
      return false;
    }

    // Finger Scroll / Pen Separation Mode: reject touch so native scroll/UI takes over, accept stylus & mouse!
    if (penConfig.inputMode === 'pen-only' && e.pointerType === 'touch') {
      return false;
    }

    return true;
  };

  const trySnapShapeHold = () => {
    const active = activeStrokeRef.current;
    if (!active || active.tool !== 'shape' || active.shape) return;
    const recognized = recognizeShape(active.points);
    if (recognized) {
      active.shape = recognized;
      active.points = shapeToSampledPoints(recognized);
      scheduleRedraw();
      pushToast(`자동 도형 보정: ${getShapeKoreanName(recognized.kind)}`, 'info');
    }
  };

  const applyEraserAt = (x: number, y: number) => {
    const current = eraserWorkingStrokesRef.current ?? note.strokes;
    const radius = penConfig.eraserWidth;

    if (penConfig.eraserMode === 'stroke') {
      eraserWorkingStrokesRef.current = current.filter((s) => !isPointNearStroke(x, y, s, radius));
    } else {
      const next: VectorStroke[] = [];
      for (const s of current) {
        const pieces = eraseStrokePartially(s, x, y, radius);
        next.push(...pieces);
      }
      eraserWorkingStrokesRef.current = next;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!shouldAcceptPointer(e)) return;

    // Ignore secondary finger touches while a stroke is already in progress (prevents pinch stray lines)
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      return;
    }

    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Some mobile WebViews throw if pointer capture is unavailable
    }
    activePointerIdRef.current = e.pointerId;
    canvasRectRef.current = e.currentTarget.getBoundingClientRect();

    const { x, y, pressure } = getLocalCoords(e, canvasRectRef.current);
    const tool = penConfig.activeTool;
    const spenEraser = isStylusSideButtonEraser(e);

    if (spenEraser || tool === 'eraser') {
      if (spenEraser) setStylusButtonErasing(true);
      eraserActiveRef.current = true;
      eraserWorkingStrokesRef.current = [...note.strokes];
      eraserCursorRef.current = { x, y };
      applyEraserAt(x, y);
      scheduleRedraw(true);
      return;
    }

    if (tool === 'lasso') {
      setSelectedIds([]);
      setShowLassoColors(false);
      lassoPolygonRef.current = [[x, y]];
      scheduleRedraw();
      return;
    }

    if (tool === 'clozeTape') {
      clozeDraftRef.current = { startX: x, startY: y, currX: x, currY: y };
      scheduleRedraw();
      return;
    }

    // 6 Pen Tools
    const penTool = tool as PenToolType;
    const isHL = penTool === 'highlighter';
    activeStrokeRef.current = {
      id: createId('stk'),
      tool: penTool,
      color: isHL ? penConfig.highlighterColor : penConfig.color,
      width: isHL ? penConfig.highlighterWidth : penConfig.width,
      opacity: isHL ? 0.42 : penTool === 'pencil' ? 0.85 : 1,
      points: [[x, y, pressure]],
      timestamps: [Date.now()],
      createdAt: Date.now(),
    };
    scheduleRedraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const rect = canvasRectRef.current ?? e.currentTarget.getBoundingClientRect();
    const coalesced =
      typeof e.nativeEvent.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents()
        : [e.nativeEvent];
    const eventsToProcess = coalesced.length > 0 ? coalesced : [e.nativeEvent];

    if (eraserActiveRef.current) {
      for (const ev of eventsToProcess) {
        const pt = getLocalCoords(ev, rect);
        eraserCursorRef.current = { x: pt.x, y: pt.y };
        applyEraserAt(pt.x, pt.y);
      }
      scheduleRedraw(true);
      return;
    }

    if (penConfig.activeTool === 'lasso' && lassoPolygonRef.current.length > 0) {
      const pt = getLocalCoords(e, rect);
      lassoPolygonRef.current.push([pt.x, pt.y]);
      scheduleRedraw();
      return;
    }

    if (clozeDraftRef.current) {
      const pt = getLocalCoords(e, rect);
      clozeDraftRef.current.currX = pt.x;
      clozeDraftRef.current.currY = pt.y;
      scheduleRedraw();
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;

    // If shape already snapped during hold, keep snapped geometry stable
    if (active.shape) return;

    const now = Date.now();
    for (const ev of eventsToProcess) {
      const pt = getLocalCoords(ev, rect);
      const last = active.points[active.points.length - 1];
      if (!last || Math.hypot(pt.x - last[0], pt.y - last[1]) >= 1.5) {
        active.points.push([pt.x, pt.y, pt.pressure] as StrokePoint);
        active.timestamps?.push(now);
      }
    }

    // 120Hz Stylus Prediction tail (only for hardware stylus to avoid jitter on touchscreens)
    const nativeWithPred = e.nativeEvent as PointerEvent & {
      getPredictedEvents?: () => PointerEvent[];
    };
    if (e.pointerType === 'pen' && typeof nativeWithPred.getPredictedEvents === 'function') {
      const predicted = nativeWithPred.getPredictedEvents();
      predictedTailRef.current = predicted.slice(0, 3).map((ev) => {
        const pt = getLocalCoords(ev, rect);
        return [pt.x, pt.y, pt.pressure] as StrokePoint;
      });
    } else {
      predictedTailRef.current = [];
    }

    // Hold-to-snap timer for Auto Shape tool
    if (active.tool === 'shape') {
      if (holdShapeTimerRef.current) clearTimeout(holdShapeTimerRef.current);
      holdShapeTimerRef.current = setTimeout(trySnapShapeHold, penConfig.autoShapeHoldMs);
    }

    scheduleRedraw();
  };

  const finalizePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    canvasRectRef.current = null;
    predictedTailRef.current = [];
    if (holdShapeTimerRef.current) {
      clearTimeout(holdShapeTimerRef.current);
      holdShapeTimerRef.current = null;
    }

    // Finish Eraser
    if (eraserActiveRef.current) {
      eraserActiveRef.current = false;
      eraserCursorRef.current = null;
      setStylusButtonErasing(false);
      const modified = eraserWorkingStrokesRef.current;
      eraserWorkingStrokesRef.current = null;
      if (modified && modified !== note.strokes) {
        commitNoteStrokes(note.id, modified, true);
      }
      redrawStatic();
      redrawLive();
      return;
    }

    // Finish Lasso selection
    if (penConfig.activeTool === 'lasso' && lassoPolygonRef.current.length > 2) {
      const found = findStrokesInsideLasso(note.strokes, lassoPolygonRef.current);
      lassoPolygonRef.current = [];
      setSelectedIds(found);
      if (found.length === 0) {
        pushToast('올가미 영역 안에 선택된 필기가 없습니다.', 'info');
      }
      redrawLive();
      return;
    }
    lassoPolygonRef.current = [];

    // Finish Canvas Cloze Tape creation
    if (clozeDraftRef.current) {
      const { startX, startY, currX, currY } = clozeDraftRef.current;
      clozeDraftRef.current = null;
      const rw = Math.abs(currX - startX);
      const rh = Math.abs(currY - startY);
      if (rw >= 24 && rh >= 16) {
        const region: CanvasClozeRegion = {
          id: createId('cclz'),
          x: Math.min(startX, currX),
          y: Math.min(startY, currY),
          width: rw,
          height: rh,
          color: '#C85A17',
          revealed: false,
        };
        addCanvasCloze(note.id, region);
        pushToast('가리기 테이프 영역을 추가했습니다. 탭하면 정답이 드러납니다.', 'success');
      }
      redrawLive();
      return;
    }

    // Finish Pen Stroke
    const active = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!active) return;

    if (active.tool === 'highlighter') {
      active.points = straightenHighlighterIfNearlyAxisAligned(active.points);
    } else if (active.tool === 'shape' && !active.shape) {
      const recognized = recognizeShape(active.points);
      if (recognized) {
        active.shape = recognized;
        active.points = shapeToSampledPoints(recognized);
        pushToast(`자동 도형 보정: ${getShapeKoreanName(recognized.kind)}`, 'info');
      }
    } else if (!active.shape && active.points.length > 5) {
      active.points = simplifyStrokePoints(active.points, 0.65);
    }

    commitNoteStrokes(note.id, [...note.strokes, active], true);
    redrawLive();
  };

  // Lasso Bounding Box Move & Resize Handlers
  const startLassoTransform = (
    e: React.PointerEvent,
    kind: 'move' | 'resize',
    corner?: ResizeCorner
  ) => {
    if (!selectedBoundingBox) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragTransformRef.current = {
      kind,
      corner,
      startX: e.clientX,
      startY: e.clientY,
      initialBox: selectedBoundingBox,
      initialStrokes: note.strokes,
    };
  };

  const moveLassoTransform = (e: React.PointerEvent) => {
    const t = dragTransformRef.current;
    if (!t) return;
    e.stopPropagation();
    const dx = e.clientX - t.startX;
    const dy = e.clientY - t.startY;

    if (t.kind === 'move') {
      setLiveStrokesPreview(translateStrokes(t.initialStrokes, selectedIdSet, dx, dy));
      return;
    }

    const box = t.initialBox;
    let anchorX = box.minX;
    let anchorY = box.minY;
    let nextW = box.width + dx;
    let nextH = box.height + dy;

    if (t.corner === 'nw') {
      anchorX = box.maxX;
      anchorY = box.maxY;
      nextW = box.width - dx;
      nextH = box.height - dy;
    } else if (t.corner === 'ne') {
      anchorX = box.minX;
      anchorY = box.maxY;
      nextW = box.width + dx;
      nextH = box.height - dy;
    } else if (t.corner === 'sw') {
      anchorX = box.maxX;
      anchorY = box.minY;
      nextW = box.width - dx;
      nextH = box.height + dy;
    }

    const sx = Math.max(0.25, nextW / Math.max(20, box.width));
    const sy = Math.max(0.25, nextH / Math.max(20, box.height));
    setLiveStrokesPreview(scaleStrokes(t.initialStrokes, selectedIdSet, sx, sy, anchorX, anchorY));
  };

  const finishLassoTransform = (e: React.PointerEvent) => {
    if (!dragTransformRef.current) return;
    e.stopPropagation();
    dragTransformRef.current = null;
    if (liveStrokesPreview) {
      commitNoteStrokes(note.id, liveStrokesPreview, true);
      setLiveStrokesPreview(null);
    }
  };

  const recolorSelected = (hex: string) => {
    const next = note.strokes.map((s) => (selectedIdSet.has(s.id) ? { ...s, color: hex } : s));
    commitNoteStrokes(note.id, next, true);
    setShowLassoColors(false);
  };

  const duplicateSelected = () => {
    const clones = note.strokes
      .filter((s) => selectedIdSet.has(s.id))
      .map((s) => ({
        ...s,
        id: createId('stk'),
        points: s.points.map(([x, y, p]) => [x + 22, y + 22, p] as StrokePoint),
        shape: s.shape
          ? {
              ...s.shape,
              cx: s.shape.cx !== undefined ? s.shape.cx + 22 : undefined,
              cy: s.shape.cy !== undefined ? s.shape.cy + 22 : undefined,
              vertices: s.shape.vertices.map(([vx, vy]) => [vx + 22, vy + 22] as [number, number]),
            }
          : undefined,
      }));
    commitNoteStrokes(note.id, [...note.strokes, ...clones], true);
    setSelectedIds(clones.map((c) => c.id));
  };

  const deleteSelected = () => {
    const remaining = note.strokes.filter((s) => !selectedIdSet.has(s.id));
    commitNoteStrokes(note.id, remaining, true);
    setSelectedIds([]);
  };

  const isLocked = penConfig.inputMode === 'locked';
  const isPenOnly = penConfig.inputMode === 'pen-only';

  return (
    <div
      className="absolute inset-0 z-20 overflow-hidden"
      style={{
        pointerEvents: 'none',
        height: Math.max(600, height),
      }}
    >
      {stylusButtonErasing && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-white shadow-lg">
          <Eraser className="h-3.5 w-3.5" />
          <span>S펜 사이드 버튼: 지우개 활성</span>
        </div>
      )}

      {/* Layer 1: Static Committed Strokes Cache (only redraws on commit/erase/theme/resize) */}
      <canvas
        ref={staticCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />

      {/* Layer 2: O(1) Live Active Stroke + 120Hz Predicted Tail + Lasso + Eraser Cursor Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finalizePointer}
        onPointerCancel={finalizePointer}
        onLostPointerCapture={finalizePointer}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: isLocked ? 'none' : 'auto',
          // CRITICAL: Allow native touch scroll in pen-only mode; disable browser scroll gesture in touch-and-pen mode
          touchAction: isPenOnly ? 'pan-y pinch-zoom' : 'none',
          cursor: isLocked
            ? 'default'
            : penConfig.activeTool === 'eraser'
            ? 'cell'
            : penConfig.activeTool === 'lasso'
            ? 'crosshair'
            : 'crosshair',
        }}
      />

      {/* Interactive Canvas Cloze Tape Regions (always clickable to toggle reveal/hide!) */}
      {(note.canvasClozes || []).map((region) => (
        <div
          key={region.id}
          onClick={(e) => {
            e.stopPropagation();
            toggleCanvasCloze(note.id, region.id);
          }}
          style={{
            left: region.x,
            top: region.y,
            width: region.width,
            height: region.height,
            pointerEvents: 'auto',
          }}
          className={`group absolute flex items-center justify-center rounded-md border-2 transition-all cursor-pointer select-none ${
            region.revealed
              ? 'border-[var(--accent-study)]/60 bg-[var(--accent-study)]/10'
              : 'border-[var(--accent-study)] bg-[repeating-linear-gradient(-45deg,#C85A17,#C85A17_8px,#DC7633_8px,#DC7633_16px)] shadow-sm'
          }`}
          title="클릭하여 암기 테이프 토글"
        >
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
              region.revealed
                ? 'bg-[var(--bg-surface)]/85 text-[var(--accent-study)] opacity-0 group-hover:opacity-100'
                : 'bg-black/25 text-white'
            }`}
          >
            {region.revealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {region.revealed ? '숨기기' : '정답 보기'}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteCanvasCloze(note.id, region.id);
            }}
            title="가리기 테이프 삭제"
            className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white opacity-0 shadow group-hover:opacity-100 transition-opacity"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}

      {/* Lasso Selection Bounding Box, Resize Handles, and Floating Action Bar */}
      {selectedBoundingBox && !isLocked && (
        <div
          style={{
            left: selectedBoundingBox.minX,
            top: selectedBoundingBox.minY,
            width: selectedBoundingBox.width,
            height: selectedBoundingBox.height,
            pointerEvents: 'auto',
            touchAction: 'none',
          }}
          onPointerDown={(e) => startLassoTransform(e, 'move')}
          onPointerMove={moveLassoTransform}
          onPointerUp={finishLassoTransform}
          className="absolute border-2 border-dashed border-blue-500 bg-blue-500/5 cursor-move rounded-sm"
        >
          {/* 4 Corner Resize Handles */}
          {(['nw', 'ne', 'sw', 'se'] as ResizeCorner[]).map((corner) => {
            const posClass =
              corner === 'nw'
                ? '-left-2 -top-2 cursor-nwse-resize'
                : corner === 'ne'
                ? '-right-2 -top-2 cursor-nesw-resize'
                : corner === 'sw'
                ? '-left-2 -bottom-2 cursor-nesw-resize'
                : '-right-2 -bottom-2 cursor-nwse-resize';
            return (
              <div
                key={corner}
                onPointerDown={(e) => startLassoTransform(e, 'resize', corner)}
                onPointerMove={moveLassoTransform}
                onPointerUp={finishLassoTransform}
                className={`absolute h-4 w-4 rounded-full border-2 border-blue-600 bg-white shadow ${posClass}`}
              />
            );
          })}

          {/* Floating Lasso Actions Bar */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ boxShadow: 'var(--shadow-float)' }}
            className="absolute -top-12 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs whitespace-nowrap"
          >
            <span className="px-1 text-[11px] font-semibold text-[var(--accent-primary)]">
              {selectedIds.length}획 선택
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowLassoColors((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]"
                title="선택 필기 색상 변경"
              >
                <Palette className="h-3.5 w-3.5" /> 색상
              </button>
              {showLassoColors && (
                <div className="absolute left-0 top-9 z-40 flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
                  {PEN_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => recolorSelected(hex)}
                      className="h-5 w-5 rounded-full border border-[var(--border-strong)] hover:scale-110 transition-transform"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={duplicateSelected}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]"
              title="선택 필기 복제"
            >
              <Copy className="h-3.5 w-3.5" /> 복제
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-red-500 hover:bg-red-500/10"
              title="선택 필기 삭제"
            >
              <Trash2 className="h-3.5 w-3.5" /> 삭제
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              title="선택 해제"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
