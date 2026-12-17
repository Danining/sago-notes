import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  Grid2x2,
  Layers,
  MoreHorizontal,
  PenTool,
  Redo2,
  Search,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isStylusSideButtonEraser } from '../services/nativeBridge';
import { useAppStore } from '../store/useAppStore';
import type { CanvasClozeRegion, PenToolType, StrokePoint, VectorStroke } from '../types/canvas';
import type { NoteBlock } from '../types/note';
import {
  eraseStrokePartially,
  isPointNearStroke,
  renderStroke,
  simplifyStrokePoints,
  straightenHighlighterIfNearlyAxisAligned,
} from '../utils/canvasEngine';
import { createId, formatFileSize } from '../utils/id';
import { buildAnnotatedPdfBlob } from '../utils/pdfExporter';
import { saveNamedBlobDirect } from '../utils/sagoFormat';
import { getShapeKoreanName, recognizeShape, shapeToSampledPoints } from '../utils/shapeRecognizer';

let pdfWorkerInitPromise: Promise<void> | null = null;

function ensurePdfWorkerReady(): Promise<void> {
  if (GlobalWorkerOptions.workerSrc) return Promise.resolve();
  if (!pdfWorkerInitPromise) {
    pdfWorkerInitPromise = import('pdfjs-dist/build/pdf.worker.min.mjs?raw')
      .then((mod) => {
        const blob = new Blob([mod.default], { type: 'text/javascript' });
        GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
      })
      .catch((err) => {
        pdfWorkerInitPromise = null;
        throw err;
      });
  }
  return pdfWorkerInitPromise;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  pdfInkMode: boolean;
  virtualized: boolean;
  strokes: VectorStroke[];
  clozes: CanvasClozeRegion[];
  onCommitStrokes: (next: VectorStroke[]) => void;
  onAddCloze: (region: CanvasClozeRegion) => void;
  onToggleCloze: (id: string) => void;
  onDeleteCloze: (id: string) => void;
}

/**
 * 2-Layer High-Performance PDF Page View:
 * - Static ink cache canvas (`staticInkRef`) + O(1) Live ink canvas (`liveInkRef`) for lag-free 120Hz annotation.
 * - IntersectionObserver virtualization in '전체 펼치기' mode so 200-page PDFs never OOM mobile WebView.
 */
function PdfPageView({
  pdfDoc,
  pageNumber,
  scale,
  pdfInkMode,
  virtualized,
  strokes,
  clozes,
  onCommitStrokes,
  onAddCloze,
  onToggleCloze,
  onDeleteCloze,
}: PdfPageCanvasProps) {
  const theme = useAppStore((s) => s.theme);
  const penConfig = useAppStore((s) => s.penConfig);
  const pushToast = useAppStore((s) => s.pushToast);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticInkRef = useRef<HTMLCanvasElement | null>(null);
  const liveInkRef = useRef<HTMLCanvasElement | null>(null);

  const [observedVisible, setObservedVisible] = useState(true);
  const isVisible = !virtualized || observedVisible;
  const [pageSize, setPageSize] = useState({ width: 620, height: 840 });

  const activeStrokeRef = useRef<VectorStroke | null>(null);
  const eraserWorkingRef = useRef<VectorStroke[] | null>(null);
  const clozeDraftRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const canvasRectRef = useRef<DOMRect | null>(null);
  const tempStylusEraserRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const pendingStaticRef = useRef(false);
  const pendingLiveRef = useRef(false);

  // Virtualize pages when viewing all pages simultaneously to prevent multi-hundred canvas OOM
  useEffect(() => {
    if (!virtualized) return;
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setObservedVisible(entry.isIntersecting);
        }
      },
      { rootMargin: '650px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [virtualized]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // Render PDF page via pdfjs-dist only while visible
  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
        const canvas = pdfCanvasRef.current;
        if (!canvas) return;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        setPageSize({ width: viewport.width, height: viewport.height });

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport, canvas }) as unknown as {
          cancel: () => void;
          promise: Promise<void>;
        };
        return renderTask.promise;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [isVisible, pdfDoc, pageNumber, scale]);

  // Layer 1: Static Committed Vector Strokes Cache (reads eraserWorkingRef directly without React setState)
  const redrawStatic = useCallback(() => {
    if (!isVisible) return;
    const canvas = staticInkRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
    const w = Math.max(100, Math.floor(pageSize.width));
    const h = Math.max(100, Math.floor(pageSize.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.clearRect(0, 0, w / scale, h / scale);

    const strokesToDraw = eraserWorkingRef.current ?? strokes;
    const isDark = theme === 'dark';
    for (const s of strokesToDraw) {
      if (s.tool === 'highlighter') renderStroke(ctx, s, { isDark });
    }
    for (const s of strokesToDraw) {
      if (s.tool !== 'highlighter') renderStroke(ctx, s, { isDark });
    }
    ctx.restore();
  }, [isVisible, pageSize.height, pageSize.width, scale, strokes, theme]);

  // Layer 2: O(1) Live Active Stroke / Cloze Draft Layer
  const redrawLive = useCallback(() => {
    if (!isVisible) return;
    const canvas = liveInkRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
    const w = Math.max(100, Math.floor(pageSize.width));
    const h = Math.max(100, Math.floor(pageSize.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.clearRect(0, 0, w / scale, h / scale);

    const isDark = theme === 'dark';
    if (activeStrokeRef.current) {
      renderStroke(ctx, activeStrokeRef.current, { isDark });
    }
    if (clozeDraftRef.current) {
      const { x0, y0, x1, y1 } = clozeDraftRef.current;
      ctx.fillStyle = 'rgba(200, 90, 23, 0.32)';
      ctx.strokeStyle = '#C85A17';
      ctx.lineWidth = 1.6 / scale;
      ctx.setLineDash([4 / scale, 4 / scale]);
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    }

    ctx.restore();
  }, [isVisible, pageSize.height, pageSize.width, scale, theme]);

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

  const toPdfSpace = (
    e: PointerEvent | React.PointerEvent<HTMLCanvasElement>,
    cachedRect?: DOMRect | null
  ) => {
    const rect = cachedRect ?? liveInkRef.current!.getBoundingClientRect();
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.52;
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
      pressure,
    };
  };

  const applyPdfEraseAt = (x: number, y: number) => {
    const current = eraserWorkingRef.current ?? strokes;
    const radius = penConfig.eraserWidth / scale;
    if (penConfig.eraserMode === 'stroke') {
      eraserWorkingRef.current = current.filter((s) => !isPointNearStroke(x, y, s, radius));
    } else {
      const next: VectorStroke[] = [];
      for (const s of current) next.push(...eraseStrokePartially(s, x, y, radius));
      eraserWorkingRef.current = next;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pdfInkMode) return;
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

    const pt = toPdfSpace(e, canvasRectRef.current);
    const sideEraser = isStylusSideButtonEraser(e);
    tempStylusEraserRef.current = sideEraser;

    if (sideEraser || penConfig.activeTool === 'eraser') {
      eraserWorkingRef.current = [...strokes];
      applyPdfEraseAt(pt.x, pt.y);
      scheduleDraw(true);
      return;
    }

    if (penConfig.activeTool === 'clozeTape') {
      clozeDraftRef.current = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      scheduleDraw();
      return;
    }

    const tool: PenToolType =
      penConfig.activeTool === 'lasso' ? 'ballpoint' : (penConfig.activeTool as PenToolType);
    const isHL = tool === 'highlighter';

    activeStrokeRef.current = {
      id: createId('pstrk'),
      tool,
      color: isHL ? penConfig.highlighterColor : penConfig.color,
      width: (isHL ? penConfig.highlighterWidth : penConfig.width) / Math.max(0.8, scale * 0.9),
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
        const pt = toPdfSpace(ev, rect);
        applyPdfEraseAt(pt.x, pt.y);
      }
      scheduleDraw(true);
      return;
    }

    if (clozeDraftRef.current) {
      const pt = toPdfSpace(e, rect);
      clozeDraftRef.current.x1 = pt.x;
      clozeDraftRef.current.y1 = pt.y;
      scheduleDraw();
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    const now = Date.now();
    let appended = false;
    for (const ev of list) {
      const pt = toPdfSpace(ev, rect);
      const last = active.points[active.points.length - 1];
      if (!last || Math.hypot(pt.x - last[0], pt.y - last[1]) >= 1.2) {
        active.points.push([pt.x, pt.y, pt.pressure] as StrokePoint);
        active.timestamps?.push(now);
        appended = true;
      }
    }
    if (appended) scheduleDraw();
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    canvasRectRef.current = null;
    tempStylusEraserRef.current = false;

    if (eraserWorkingRef.current) {
      const next = eraserWorkingRef.current;
      eraserWorkingRef.current = null;
      onCommitStrokes(next);
      redrawStatic();
      redrawLive();
      return;
    }

    if (clozeDraftRef.current) {
      const { x0, y0, x1, y1 } = clozeDraftRef.current;
      clozeDraftRef.current = null;
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      if (rw >= 18 && rh >= 12) {
        onAddCloze({
          id: createId('pclz'),
          x: Math.min(x0, x1),
          y: Math.min(y0, y1),
          width: rw,
          height: rh,
          color: '#C85A17',
          revealed: false,
        });
      }
      redrawLive();
      return;
    }

    const active = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!active) return;

    if (active.tool === 'highlighter' && active.points.length >= 2) {
      active.points = straightenHighlighterIfNearlyAxisAligned(active.points);
    } else if (active.tool === 'shape' && active.points.length >= 4) {
      const shape = recognizeShape(active.points);
      if (shape) {
        active.shape = shape;
        active.points = shapeToSampledPoints(shape);
        pushToast(`PDF 도형 보정: ${getShapeKoreanName(shape.kind)}`, 'info');
      }
    } else if (!active.shape && active.points.length > 5) {
      active.points = simplifyStrokePoints(active.points, 0.55);
    }

    onCommitStrokes([...strokes, active]);
    redrawLive();
  };

  return (
    <div
      ref={wrapperRef}
      style={{ width: pageSize.width, height: pageSize.height }}
      className="relative mx-auto my-2 rounded-lg border border-[var(--border-subtle)] bg-white shadow-sm overflow-hidden"
    >
      <div className="absolute right-2 top-2 z-20 rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white pointer-events-none">
        p.{pageNumber}
      </div>

      {isVisible ? (
        <>
          <canvas
            ref={pdfCanvasRef}
            style={{ width: pageSize.width, height: pageSize.height, display: 'block' }}
          />
          <canvas
            ref={staticInkRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: pageSize.width,
              height: pageSize.height,
              pointerEvents: 'none',
            }}
          />
          <canvas
            ref={liveInkRef}
            data-pdf-ink-page={pageNumber}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
            onLostPointerCapture={finishPointer}
            style={{
              position: 'absolute',
              inset: 0,
              width: pageSize.width,
              height: pageSize.height,
              pointerEvents: pdfInkMode ? 'auto' : 'none',
              touchAction: pdfInkMode ? 'none' : 'pan-y pinch-zoom',
              cursor: pdfInkMode ? 'crosshair' : 'default',
            }}
          />
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[var(--bg-sidebar)]/40 text-xs text-[var(--text-muted)]">
          p.{pageNumber} (스크롤 시 즉시 렌더링)
        </div>
      )}

      {/* Per-Page PDF Cloze Tape Regions */}
      {clozes.map((region) => (
        <div
          key={region.id}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCloze(region.id);
          }}
          style={{
            left: region.x * scale,
            top: region.y * scale,
            width: region.width * scale,
            height: region.height * scale,
          }}
          className={`group absolute z-20 flex items-center justify-center rounded border-2 cursor-pointer select-none transition-all ${
            region.revealed
              ? 'border-[var(--accent-study)]/60 bg-[var(--accent-study)]/10'
              : 'border-[var(--accent-study)] bg-[repeating-linear-gradient(-45deg,#C85A17,#C85A17_8px,#DC7633_8px,#DC7633_16px)]'
          }`}
        >
          <span
            className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-bold ${
              region.revealed
                ? 'bg-white/85 text-[var(--accent-study)] opacity-0 group-hover:opacity-100'
                : 'bg-black/25 text-white'
            }`}
          >
            {region.revealed ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteCloze(region.id);
            }}
            className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white opacity-0 group-hover:opacity-100"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

interface PdfAnnotatorBlockProps {
  noteId: string;
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

interface PdfLoadState {
  assetId: string;
  doc: PDFDocumentProxy | null;
  url: string | null;
  error: string | null;
}

interface PdfSearchHit {
  pageNumber: number;
  snippet: string;
}

export function PdfAnnotatorBlock({ noteId, block, onChange }: PdfAnnotatorBlockProps) {
  const saveNoteAsset = useAppStore((s) => s.saveNoteAsset);
  const getAssetBlob = useAppStore((s) => s.getAssetBlob);
  const getAssetUrl = useAppStore((s) => s.getAssetUrl);
  const penConfig = useAppStore((s) => s.penConfig);
  const setActiveCanvasTarget = useAppStore((s) => s.setActiveCanvasTarget);
  const pushToast = useAppStore((s) => s.pushToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const textCacheRef = useRef<Map<number, string>>(new Map());

  const [pdfLoad, setPdfLoad] = useState<PdfLoadState | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [thumbStripOpen, setThumbStripOpen] = useState(false);
  const [pageJumpDraft, setPageJumpDraft] = useState<string | null>(null);

  // Per-page Undo / Redo stacks
  const [undoHistory, setUndoHistory] = useState<Record<number, VectorStroke[][]>>({});
  const [redoHistory, setRedoHistory] = useState<Record<number, VectorStroke[][]>>({});

  // In-PDF Text Search & Copy Drawer
  const [searchOpen, setSearchOpen] = useState(false);
  const [pdfQuery, setPdfQuery] = useState('');
  const [searchingPdf, setSearchingPdf] = useState(false);
  const [pdfHits, setPdfHits] = useState<PdfSearchHit[]>([]);

  const pdfInkMode =
    penConfig.activeCanvasTarget !== 'page' &&
    penConfig.activeCanvasTarget.kind === 'pdf' &&
    penConfig.activeCanvasTarget.blockId === block.id;

  const isCurrentAsset = Boolean(block.assetId && pdfLoad?.assetId === block.assetId);
  const loading = Boolean(block.assetId && !isCurrentAsset);
  const pdfDoc = isCurrentAsset ? pdfLoad?.doc ?? null : null;
  const loadError = isCurrentAsset ? pdfLoad?.error ?? null : null;

  const pageCount = pdfDoc?.numPages || block.pdfPageCount || 1;
  const currentPage = Math.max(1, Math.min(block.pdfCurrentPage || 1, pageCount));
  const scale = block.pdfScale || 1.15;
  const viewAllPages = Boolean(block.pdfViewAllPages);
  const pageStrokesMap = block.pdfPageStrokes || {};
  const pageClozesMap = block.pdfPageClozes || {};

  useEffect(() => {
    return () => {
      const cur = useAppStore.getState().penConfig.activeCanvasTarget;
      if (cur !== 'page' && cur.kind === 'pdf' && cur.blockId === block.id) {
        useAppStore.getState().setActiveCanvasTarget('page');
      }
    };
  }, [block.id]);

  useEffect(() => {
    let active = true;
    let loadingTask: ReturnType<typeof getDocument> | null = null;
    const assetId = block.assetId;
    textCacheRef.current.clear();
    if (!assetId) return;

    Promise.all([getAssetBlob(assetId), getAssetUrl(assetId)])
      .then(async ([blob, url]) => {
        if (!active) return;
        if (!blob) {
          setPdfLoad({
            assetId,
            doc: null,
            url,
            error: 'PDF 원본 데이터를 로컬 DB에서 찾을 수 없습니다.',
          });
          return;
        }
        const buffer = await blob.arrayBuffer();
        await ensurePdfWorkerReady();
        if (!active) return;
        const task = getDocument({ data: buffer });
        loadingTask = task;
        const doc = await task.promise;
        if (!active) {
          task.destroy().catch(() => undefined);
          return;
        }
        setPdfLoad({ assetId, doc, url, error: null });
        if (block.pdfPageCount !== doc.numPages) {
          onChange({ pdfPageCount: doc.numPages });
        }
      })
      .catch((err) => {
        if (!active) return;
        setPdfLoad({
          assetId,
          doc: null,
          url: null,
          error: err instanceof Error ? `PDF 파싱 실패: ${err.message}` : 'PDF 파일을 열 수 없습니다.',
        });
      });

    return () => {
      active = false;
      loadingTask?.destroy().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.assetId]);

  const handleUploadPdf = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      pushToast('PDF 파일(.pdf)만 불러올 수 있습니다.', 'warning');
      return;
    }
    const asset = await saveNoteAsset(noteId, file, file.name, 'application/pdf');
    onChange({
      assetId: asset.id,
      fileName: file.name,
      fileSize: file.size,
      mimeType: 'application/pdf',
      pdfCurrentPage: 1,
      pdfScale: block.pdfScale || 1.15,
      pdfPageStrokes: {},
      pdfPageClozes: {},
    });
    setUndoHistory({});
    setRedoHistory({});
    pushToast(`'${file.name}' PDF 문서를 로컬 서고에 첨부했습니다.`, 'success');
  };

  const updatePageStrokes = (pageNum: number, nextStrokes: VectorStroke[], recordHistory = true) => {
    if (recordHistory) {
      const prevStrokes = pageStrokesMap[pageNum] || [];
      setUndoHistory((h) => ({
        ...h,
        [pageNum]: [...(h[pageNum] || []).slice(-29), prevStrokes],
      }));
      setRedoHistory((h) => ({ ...h, [pageNum]: [] }));
    }
    onChange({
      pdfPageStrokes: {
        ...pageStrokesMap,
        [pageNum]: nextStrokes,
      },
    });
  };

  const undoPageStrokes = (pageNum: number) => {
    const past = undoHistory[pageNum] || [];
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    const curr = pageStrokesMap[pageNum] || [];
    setUndoHistory((h) => ({ ...h, [pageNum]: past.slice(0, -1) }));
    setRedoHistory((h) => ({ ...h, [pageNum]: [curr, ...(h[pageNum] || []).slice(0, 29)] }));
    updatePageStrokes(pageNum, prev, false);
  };

  const redoPageStrokes = (pageNum: number) => {
    const future = redoHistory[pageNum] || [];
    if (future.length === 0) return;
    const next = future[0];
    const curr = pageStrokesMap[pageNum] || [];
    setRedoHistory((h) => ({ ...h, [pageNum]: future.slice(1) }));
    setUndoHistory((h) => ({ ...h, [pageNum]: [...(h[pageNum] || []).slice(-29), curr] }));
    updatePageStrokes(pageNum, next, false);
  };

  const getPagePlainText = async (pageNum: number): Promise<string> => {
    if (!pdfDoc) return '';
    if (textCacheRef.current.has(pageNum)) {
      return textCacheRef.current.get(pageNum) || '';
    }
    try {
      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      textCacheRef.current.set(pageNum, text);
      return text;
    } catch {
      return '';
    }
  };

  const handleSearchPdf = async () => {
    if (!pdfDoc || !pdfQuery.trim()) {
      setPdfHits([]);
      return;
    }
    setSearchingPdf(true);
    try {
      const q = pdfQuery.trim().toLowerCase();
      const hits: PdfSearchHit[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        const text = await getPagePlainText(p);
        const idx = text.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const start = Math.max(0, idx - 32);
          const snippet = `${start > 0 ? '…' : ''}${text.slice(start, idx + q.length + 52)}`;
          hits.push({ pageNumber: p, snippet });
        }
      }
      setPdfHits(hits);
      if (hits.length === 0) {
        pushToast(`PDF 본문에서 '${pdfQuery.trim()}'을(를) 찾지 못했습니다.`, 'info');
      }
    } finally {
      setSearchingPdf(false);
    }
  };

  const handleCopyCurrentPageText = async () => {
    const text = await getPagePlainText(currentPage);
    if (!text) {
      pushToast(`p.${currentPage}에서 추출할 텍스트가 없습니다 (스캔 이미지 PDF일 수 있음).`, 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      pushToast(`p.${currentPage} 본문 텍스트(${text.length}자)를 클립보드에 복사했습니다.`, 'success');
    } catch {
      pushToast('클립보드 복사에 실패했습니다.', 'warning');
    }
  };

  const addPageCloze = (pageNum: number, region: CanvasClozeRegion) => {
    onChange({
      pdfPageClozes: {
        ...pageClozesMap,
        [pageNum]: [...(pageClozesMap[pageNum] || []), region],
      },
    });
  };

  const togglePageCloze = (pageNum: number, id: string) => {
    onChange({
      pdfPageClozes: {
        ...pageClozesMap,
        [pageNum]: (pageClozesMap[pageNum] || []).map((c) =>
          c.id === id ? { ...c, revealed: !c.revealed } : c
        ),
      },
    });
  };

  const deletePageCloze = (pageNum: number, id: string) => {
    onChange({
      pdfPageClozes: {
        ...pageClozesMap,
        [pageNum]: (pageClozesMap[pageNum] || []).filter((c) => c.id !== id),
      },
    });
  };

  const totalPdfStrokes = Object.values(pageStrokesMap).reduce((sum, arr) => sum + (arr?.length || 0), 0);
  const canUndoPage = (undoHistory[currentPage]?.length || 0) > 0;
  const canRedoPage = (redoHistory[currentPage]?.length || 0) > 0;

  if (!block.assetId) {
    return (
      <div className="my-2.5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-center">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleUploadPdf(f);
            e.target.value = '';
          }}
        />
        <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
          <FileText className="h-5 w-5" />
        </div>
        <div className="text-sm font-bold text-[var(--text-primary)]">PDF 교재 · 강의자료 주석 필기</div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          PDF를 불러오면 2-레이어 벡터 필기·형광펜·가리기 테이프·본문 텍스트 검색 및 주석 합성 PDF 내보내기를 지원합니다.
        </p>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
        >
          <Upload className="h-3.5 w-3.5" /> PDF 파일 선택하기
        </button>
      </div>
    );
  }

  const pagesToRender = viewAllPages
    ? Array.from({ length: pageCount }, (_, i) => i + 1)
    : [currentPage];

  return (
    <div className="my-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadPdf(f);
          e.target.value = '';
        }}
      />

      {/* Compact Single-Line-Friendly PDF Toolbar Header (zero wrapping at 1440px!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/80 px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
          <span className="font-semibold text-[var(--text-primary)] truncate max-w-[150px] sm:max-w-[200px]">
            {block.fileName || 'PDF 문서'}
          </span>
          {block.fileSize ? (
            <span className="text-[10.5px] text-[var(--text-muted)] hidden xl:inline shrink-0">
              {formatFileSize(block.fileSize)}
            </span>
          ) : null}
          <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)] shrink-0">
            {totalPdfStrokes}획
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {/* Enable Pen Annotate right on PDF (locks global page overlay via activeCanvasTarget!) */}
          <button
            type="button"
            onClick={() => {
              if (!pdfInkMode) {
                setActiveCanvasTarget({ kind: 'pdf', blockId: block.id });
              } else {
                setActiveCanvasTarget('page');
              }
            }}
            className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
              pdfInkMode
                ? 'bg-[var(--accent-primary)] text-white'
                : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
            title="PDF 위에 펜 필기 주석 켜기/잠금"
          >
            <PenTool className="h-3 w-3" />
            {pdfInkMode ? '필기 중' : 'PDF 필기'}
          </button>

          {/* PDF Page Undo / Redo */}
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              disabled={!canUndoPage}
              onClick={() => undoPageStrokes(currentPage)}
              title={`p.${currentPage} 필기 실행 취소`}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedoPage}
              onClick={() => redoPageStrokes(currentPage)}
              title={`p.${currentPage} 필기 다시 실행`}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Page Navigation + Direct Page Number Jump */}
          {!viewAllPages && (
            <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => onChange({ pdfCurrentPage: Math.max(1, currentPage - 1) })}
                className="rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {pageJumpDraft !== null ? (
                <input
                  autoFocus
                  type="number"
                  min={1}
                  max={pageCount}
                  value={pageJumpDraft}
                  onChange={(e) => setPageJumpDraft(e.target.value)}
                  onBlur={() => {
                    const n = parseInt(pageJumpDraft, 10);
                    if (Number.isFinite(n)) {
                      onChange({ pdfCurrentPage: Math.max(1, Math.min(pageCount, n)) });
                    }
                    setPageJumpDraft(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const n = parseInt(pageJumpDraft, 10);
                      if (Number.isFinite(n)) {
                        onChange({ pdfCurrentPage: Math.max(1, Math.min(pageCount, n)) });
                      }
                      setPageJumpDraft(null);
                    } else if (e.key === 'Escape') {
                      setPageJumpDraft(null);
                    }
                  }}
                  className="w-10 bg-transparent text-center font-mono text-[11px] outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPageJumpDraft(String(currentPage))}
                  title="클릭하여 페이지 번호 직접 점프"
                  className="px-1 font-mono text-[11px] hover:text-[var(--accent-primary)]"
                >
                  {currentPage}/{pageCount}
                </button>
              )}
              <button
                type="button"
                disabled={currentPage >= pageCount}
                onClick={() => onChange({ pdfCurrentPage: Math.min(pageCount, currentPage + 1) })}
                className="rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Zoom */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5">
            <button
              type="button"
              onClick={() => onChange({ pdfScale: Math.max(0.75, Math.round((scale - 0.15) * 100) / 100) })}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              title="PDF 축소"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="font-mono text-[10px] text-[var(--text-muted)] px-0.5">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onChange({ pdfScale: Math.min(2.0, Math.round((scale + 0.15) * 100) / 100) })}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              title="PDF 확대"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>

          {/* PDF In-Document Text Search & Page Strip */}
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="PDF 본문 텍스트 검색 및 복사"
            className={`rounded-lg p-1 transition-colors ${
              searchOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setThumbStripOpen((v) => !v)}
            title="페이지 썸네일/바로가기 목록"
            className={`rounded-lg p-1 transition-colors ${
              thumbStripOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
          </button>

          {/* 1-Click Annotated PDF Export */}
          <button
            type="button"
            disabled={exportingPdf}
            onClick={async () => {
              if (!block.assetId) return;
              setExportingPdf(true);
              try {
                const rawBlob = await getAssetBlob(block.assetId);
                if (!rawBlob) throw new Error('PDF 원본을 찾을 수 없습니다.');
                const annotated = await buildAnnotatedPdfBlob(await rawBlob.arrayBuffer(), pageStrokesMap);
                const base = (block.fileName || 'document.pdf').replace(/\.pdf$/i, '');
                const res = await saveNamedBlobDirect(annotated, `${base}_주석포함.pdf`);
                if (!res.cancelled) {
                  pushToast(`필기 주석이 합성된 PDF를 저장했습니다: ${res.folderPathLabel}`, 'success');
                }
              } catch (err) {
                pushToast(
                  err instanceof Error ? `PDF 내보내기 실패: ${err.message}` : 'PDF 내보내기 실패',
                  'error'
                );
              } finally {
                setExportingPdf(false);
              }
            }}
            title="필기 주석을 원본 PDF에 합성해 인쇄/제출용 PDF로 내보내기"
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white disabled:opacity-45 transition-colors"
          >
            <FileDown className="h-3 w-3" />
            {exportingPdf ? '합성 중...' : '주석 PDF'}
          </button>

          {/* Compact Overflow Menu for Secondary PDF Actions (keeps header 1-line clean!) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              title="PDF 추가 도구 (전체 펼치기, 텍스트 복사, 원본 저장, 교체, 초기화)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {moreMenuOpen && (
              <div
                style={{ boxShadow: 'var(--shadow-float)' }}
                className="absolute right-0 top-full z-30 mt-1 w-48 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs animate-sago-pop"
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange({ pdfViewAllPages: !viewAllPages });
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <Layers className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  {viewAllPages ? '단일 페이지 보기' : '전체 페이지 펼치기 (가상화)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCopyCurrentPageText();
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  p.{currentPage} 텍스트 복사
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setMoreMenuOpen(false);
                    if (!block.assetId) return;
                    const blob = await getAssetBlob(block.assetId);
                    if (!blob) return;
                    const res = await saveNamedBlobDirect(blob, block.fileName || 'document.pdf');
                    if (!res.cancelled) pushToast(`원본 PDF 저장 완료: ${res.folderPathLabel}`, 'success');
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <Download className="h-3.5 w-3.5" /> 원본 PDF 다운로드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <Upload className="h-3.5 w-3.5" /> 다른 PDF로 교체
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    updatePageStrokes(currentPage, []);
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-600 dark:text-red-400 hover:bg-red-500/10"
                >
                  <Eraser className="h-3.5 w-3.5" /> p.{currentPage} 필기 지우기
                </button>
                {totalPdfStrokes > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ pdfPageStrokes: {} });
                      setUndoHistory({});
                      setRedoHistory({});
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> PDF 전체 필기 초기화
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Optional In-PDF Text Search Bar */}
      {searchOpen && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 space-y-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            <input
              type="text"
              value={pdfQuery}
              onChange={(e) => setPdfQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearchPdf();
                }
              }}
              placeholder="PDF 전체 페이지 본문 키워드 검색..."
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              disabled={searchingPdf}
              onClick={handleSearchPdf}
              className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
            >
              {searchingPdf ? '검색 중...' : '검색'}
            </button>
            <button
              type="button"
              onClick={handleCopyCurrentPageText}
              title="현재 페이지 텍스트 복사"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3 w-3" /> p.{currentPage} 복사
            </button>
          </div>
          {pdfHits.length > 0 && (
            <div className="max-h-32 overflow-y-auto space-y-1">
              {pdfHits.map((hit) => (
                <button
                  key={hit.pageNumber}
                  type="button"
                  onClick={() => onChange({ pdfCurrentPage: hit.pageNumber, pdfViewAllPages: false })}
                  className="flex w-full items-start gap-2 rounded-lg px-2 py-1 text-left hover:bg-[var(--accent-soft)] transition-colors"
                >
                  <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent-primary)]">
                    p.{hit.pageNumber}
                  </span>
                  <span className="line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                    {hit.snippet}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Optional Page Navigator / Thumbnail Jump Strip */}
      {thumbStripOpen && pageCount > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-3 py-2">
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((pNum) => {
            const pStrokes = pageStrokesMap[pNum]?.length || 0;
            const isActive = pNum === currentPage;
            return (
              <button
                key={pNum}
                type="button"
                onClick={() => onChange({ pdfCurrentPage: pNum, pdfViewAllPages: false })}
                className={`flex h-11 min-w-[44px] shrink-0 flex-col items-center justify-center rounded-lg border px-2 text-[11px] font-mono transition-all ${
                  isActive
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-bold text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span>p.{pNum}</span>
                {pStrokes > 0 && (
                  <span className="text-[9px] text-[var(--accent-study)]">{pStrokes}획</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* PDF Canvas Viewport (Two-Finger Pinch-to-Zoom + Virtualized Multi-Page) */}
      <div
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
            );
            pinchStartRef.current = { dist, scale };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchStartRef.current && pinchStartRef.current.dist > 10) {
            const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
            );
            const ratio = dist / pinchStartRef.current.dist;
            const nextScale = Math.max(
              0.7,
              Math.min(2.2, Math.round(pinchStartRef.current.scale * ratio * 20) / 20)
            );
            if (Math.abs(nextScale - scale) >= 0.05) {
              onChange({ pdfScale: nextScale });
            }
          }
        }}
        onTouchEnd={() => {
          pinchStartRef.current = null;
        }}
        className="max-h-[760px] overflow-auto bg-[var(--bg-sidebar)]/50 p-3"
      >
        {loading && (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--text-muted)]">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)]" />
            <span>PDF 페이지를 렌더링하는 중...</span>
          </div>
        )}

        {loadError && (
          <div className="rounded-xl bg-red-500/10 p-4 text-center text-xs text-red-600 dark:text-red-400">
            {loadError}
          </div>
        )}

        {pdfDoc &&
          pagesToRender.map((pNum) => (
            <PdfPageView
              key={`${block.assetId}-${pNum}`}
              pdfDoc={pdfDoc}
              pageNumber={pNum}
              scale={scale}
              pdfInkMode={pdfInkMode}
              virtualized={viewAllPages && pageCount > 3}
              strokes={pageStrokesMap[pNum] || []}
              clozes={pageClozesMap[pNum] || []}
              onCommitStrokes={(next) => updatePageStrokes(pNum, next)}
              onAddCloze={(region) => addPageCloze(pNum, region)}
              onToggleCloze={(id) => togglePageCloze(pNum, id)}
              onDeleteCloze={(id) => deletePageCloze(pNum, id)}
            />
          ))}
      </div>
    </div>
  );
}
