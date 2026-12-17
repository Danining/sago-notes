import {
  BookmarkPlus,
  Eraser,
  EyeOff,
  Feather,
  GripHorizontal,
  Hand,
  Highlighter,
  Lasso,
  Layers,
  Lock,
  Pen,
  Pencil,
  PenTool,
  Redo2,
  RotateCcw,
  ScanSearch,
  Shapes,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  type CanvasMode,
  type CanvasToolType,
  type InputSeparationMode,
  type PaperStyle,
} from '../types/canvas';
import type { DeviceMode } from '../types/ui';

interface PenToolbarProps {
  noteId: string;
  canvasMode: CanvasMode;
  paperStyle: PaperStyle;
  deviceMode: DeviceMode;
}

const PEN_ITEMS: Array<{ tool: CanvasToolType; label: string; short: string; icon: ReactNode }> = [
  { tool: 'pencil', label: '연필 (그래파이트 질감)', short: '연필', icon: <Pencil className="h-4 w-4" /> },
  { tool: 'mechanical', label: '샤프 (세밀 균일선)', short: '샤프', icon: <PenTool className="h-4 w-4" /> },
  { tool: 'ballpoint', label: '볼펜 (부드러운 선)', short: '볼펜', icon: <Pen className="h-4 w-4" /> },
  { tool: 'fountain', label: '만년필 (필압·속도 강약)', short: '만년필', icon: <Feather className="h-4 w-4" /> },
  { tool: 'highlighter', label: '형광펜 (투명·직선 보정)', short: '형광펜', icon: <Highlighter className="h-4 w-4" /> },
  { tool: 'shape', label: '자동 도형 보정 (직선/원/삼각/사각)', short: '도형', icon: <Shapes className="h-4 w-4" /> },
  { tool: 'eraser', label: '지우개 (획 / 부분 전환)', short: '지우개', icon: <Eraser className="h-4 w-4" /> },
  { tool: 'lasso', label: '올가미 툴 (선택·이동·크기·색상)', short: '올가미', icon: <Lasso className="h-4 w-4" /> },
  { tool: 'clozeTape', label: '캔버스 가리기 테이프 영역', short: '테이프', icon: <EyeOff className="h-4 w-4" /> },
];

export function PenToolbar({ noteId, canvasMode, paperStyle, deviceMode }: PenToolbarProps) {
  const penConfig = useAppStore((s) => s.penConfig);
  const updatePenConfig = useAppStore((s) => s.updatePenConfig);
  const setActiveCanvasTarget = useAppStore((s) => s.setActiveCanvasTarget);
  const applyPenPreset = useAppStore((s) => s.applyPenPreset);
  const saveCurrentPenToPreset = useAppStore((s) => s.saveCurrentPenToPreset);
  const resetPenPresets = useAppStore((s) => s.resetPenPresets);
  const undoCanvas = useAppStore((s) => s.undoCanvas);
  const redoCanvas = useAppStore((s) => s.redoCanvas);
  const clearCanvasStrokes = useAppStore((s) => s.clearCanvasStrokes);
  const updateNoteCanvasSettings = useAppStore((s) => s.updateNoteCanvasSettings);
  const strokeHistory = useAppStore((s) => s.strokeHistory[noteId]);

  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragStartRef = useRef<{ ptrX: number; ptrY: number; ox: number; oy: number } | null>(null);

  const canUndo = (strokeHistory?.past.length || 0) > 0;
  const canRedo = (strokeHistory?.future.length || 0) > 0;

  const isSubTarget = penConfig.activeCanvasTarget !== 'page';
  const isHighlighter = penConfig.activeTool === 'highlighter';
  const isEraser = penConfig.activeTool === 'eraser';
  const palette = isHighlighter ? HIGHLIGHTER_COLORS : PEN_COLORS;
  const currentColor = isHighlighter ? penConfig.highlighterColor : penConfig.color;
  const currentWidth = isHighlighter
    ? penConfig.highlighterWidth
    : isEraser
    ? penConfig.eraserWidth
    : penConfig.width;

  const selectTool = (tool: CanvasToolType) => {
    const patch: Partial<typeof penConfig> = { activeTool: tool, activePresetId: null };
    // CRITICAL FIX: Never unlock the global page overlay while the user is actively drawing inside a PDF or Inline Sketch block!
    if (!isSubTarget && penConfig.inputMode === 'locked') {
      patch.inputMode = deviceMode === 'mobile' ? 'touch-and-pen' : 'pen-only';
    }
    updatePenConfig(patch);
  };

  const setInputMode = (mode: InputSeparationMode) => {
    if (mode !== 'locked' && isSubTarget) {
      setActiveCanvasTarget('page');
    }
    updatePenConfig({ inputMode: mode });
  };

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      ptrX: e.clientX,
      ptrY: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const rawX = dragStartRef.current.ox + (e.clientX - dragStartRef.current.ptrX);
    const rawY = dragStartRef.current.oy + (e.clientY - dragStartRef.current.ptrY);
    const maxX = Math.max(120, window.innerWidth * 0.35);
    const maxY = Math.max(200, window.innerHeight * 0.65);
    setOffset({
      x: Math.max(-maxX, Math.min(maxX, rawX)),
      y: Math.max(-24, Math.min(maxY, rawY)),
    });
  };

  const handleDragPointerUp = () => {
    dragStartRef.current = null;
  };

  return (
    <div
      style={{
        transform: deviceMode === 'mobile' ? undefined : `translate(${offset.x}px, ${offset.y}px)`,
        boxShadow: 'var(--shadow-float)',
      }}
      className={`${
        deviceMode === 'mobile'
          ? 'sticky top-0 z-30 mx-2 my-1.5 bg-[var(--bg-surface)]'
          : 'sticky top-3 z-30 mx-auto my-2 max-w-[96%] bg-[var(--bg-surface)]/95 backdrop-blur-md'
      } no-print w-fit rounded-2xl border border-[var(--border-subtle)] px-2.5 py-2 select-none`}
    >
      {/* Active Sub-Canvas Target Indicator (PDF / Inline Sketch) */}
      {isSubTarget && (
        <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)]">
          <span>
            {penConfig.activeCanvasTarget !== 'page' && penConfig.activeCanvasTarget.kind === 'pdf'
              ? '📄 PDF 주석 필기 연동 중 (도구·색상 변경 시 전역 오버레이 잠금 유지)'
              : '🎨 인라인 그림판 필기 연동 중 (도구·색상 변경 시 전역 오버레이 잠금 유지)'}
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveCanvasTarget('page');
              updatePenConfig({ inputMode: 'pen-only' });
            }}
            className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] hover:bg-[var(--bg-hover)]"
          >
            전체 페이지 필기로 전환
          </button>
        </div>
      )}

      {/* Row 1: Drag handle + 6 Pens + Eraser + Lasso + Cloze + ZoomBox + Undo/Redo + Close */}
      <div className="flex flex-wrap items-center gap-1">
        {deviceMode !== 'mobile' && (
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerUp}
            onDoubleClick={() => setOffset({ x: 0, y: 0 })}
            title="드래그하여 플로팅 툴바 이동 (더블클릭 시 위치 초기화)"
            className="flex h-8 w-5 cursor-grab active:cursor-grabbing items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] touch-none"
          >
            <GripHorizontal className="h-4 w-4" />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-0.5">
          {PEN_ITEMS.map((item) => {
            const active =
              penConfig.activeTool === item.tool && (isSubTarget || penConfig.inputMode !== 'locked');
            return (
              <button
                key={item.tool}
                type="button"
                onClick={() => selectTool(item.tool)}
                title={item.label}
                className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.icon}
                {deviceMode !== 'mobile' && <span className="hidden xl:inline">{item.short}</span>}
              </button>
            );
          })}
        </div>

        <div className="mx-0.5 h-5 w-px bg-[var(--border-subtle)]" />

        {/* GoodNotes-style Zoom Box Writing Magnifier */}
        <button
          type="button"
          onClick={() =>
            updatePenConfig({
              zoomBoxOpen: !penConfig.zoomBoxOpen,
              ...(penConfig.inputMode === 'locked' && !isSubTarget ? { inputMode: 'pen-only' } : {}),
            })
          }
          title="굿노트식 확대 필기 창 (Zoom Box) 열기/닫기"
          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors ${
            penConfig.zoomBoxOpen
              ? 'bg-[var(--accent-study)] text-white'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <ScanSearch className="h-4 w-4" />
          {deviceMode !== 'mobile' && <span className="hidden xl:inline">확대창</span>}
        </button>

        {/* Undo / Redo / Clear */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => undoCanvas(noteId)}
            title="실행 취소 (Ctrl+Z)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => redoCanvas(noteId)}
            title="다시 실행 (Ctrl+Y)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => clearCanvasStrokes(noteId)}
            title="현재 페이지 필기 전체 지우기"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            updatePenConfig({
              toolbarVisible: false,
              inputMode: 'locked',
              zoomBoxOpen: false,
              activeCanvasTarget: 'page',
            })
          }
          title="필기 툴바 닫기 (텍스트 편집 모드)"
          className="ml-auto rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Row 2: Favorite Pen Presets (4-6 slots) + Save Current Pen */}
      <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)]/70 pt-1.5 text-[11px]">
        <span className="text-[10.5px] font-semibold text-[var(--text-muted)] mr-0.5">즐겨찾기:</span>
        {penConfig.presets.map((preset, idx) => {
          const isSelected = penConfig.activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPenPreset(preset.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                saveCurrentPenToPreset(idx);
              }}
              title={`${preset.name} (${preset.tool}, ${preset.width}px) · 우클릭 시 현재 펜으로 덮어쓰기`}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium transition-all ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] shadow-2xs'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full border border-black/15 shrink-0"
                style={{ backgroundColor: preset.color }}
              />
              <span className="max-w-[66px] truncate">{preset.name}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            const activeIdx = penConfig.presets.findIndex((p) => p.id === penConfig.activePresetId);
            const targetIdx =
              penConfig.presets.length < 6 ? penConfig.presets.length : Math.max(0, activeIdx);
            saveCurrentPenToPreset(targetIdx);
          }}
          title="현재 펜 도구·색상·굵기를 즐겨찾기 슬롯에 저장 (최대 6개)"
          className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
        >
          <BookmarkPlus className="h-3 w-3" />
          <span>현재 펜 저장</span>
        </button>
        <button
          type="button"
          onClick={resetPenPresets}
          title="펜 프리셋 기본값 복원"
          className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>

      {/* Row 3: Color Palette + Custom Color + Width + Separation Switch + Canvas Mode & Zoom */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)]/70 pt-1.5 text-xs">
        {isEraser ? (
          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-0.5">
            <button
              type="button"
              onClick={() => updatePenConfig({ eraserMode: 'stroke' })}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                penConfig.eraserMode === 'stroke'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              획 단위 지우개
            </button>
            <button
              type="button"
              onClick={() => updatePenConfig({ eraserMode: 'partial' })}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                penConfig.eraserMode === 'partial'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              부분 픽셀 지우개
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            {palette.map((hex) => {
              const selected = currentColor.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    updatePenConfig(
                      isHighlighter
                        ? { highlighterColor: hex, activePresetId: null }
                        : { color: hex, activePresetId: null }
                    )
                  }
                  className={`h-5 w-5 rounded-full border transition-transform ${
                    selected
                      ? 'scale-115 ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                      : 'border-[var(--border-strong)] hover:scale-110'
                  }`}
                  style={{ backgroundColor: hex }}
                  title={hex}
                />
              );
            })}
            <label
              title={`커스텀 HEX 색상 선택 (현재: ${currentColor})`}
              className="relative flex h-5 px-1.5 cursor-pointer items-center gap-1 overflow-hidden rounded-full border border-dashed border-[var(--border-strong)] text-[10px] font-mono text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
            >
              <span
                className="h-2.5 w-2.5 rounded-full border border-black/20"
                style={{ backgroundColor: currentColor }}
              />
              <span>HEX</span>
              <input
                type="color"
                aria-label="커스텀 펜 색상"
                value={currentColor}
                onChange={(e) =>
                  updatePenConfig(
                    isHighlighter
                      ? { highlighterColor: e.target.value, activePresetId: null }
                      : { color: e.target.value, activePresetId: null }
                  )
                }
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
        )}

        {/* Stroke Width Slider */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)]">굵기</span>
          <input
            type="range"
            min={isHighlighter ? 10 : isEraser ? 8 : 1}
            max={isHighlighter ? 34 : isEraser ? 48 : 16}
            step={0.5}
            value={currentWidth}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (isHighlighter) updatePenConfig({ highlighterWidth: val, activePresetId: null });
              else if (isEraser) updatePenConfig({ eraserWidth: val });
              else updatePenConfig({ width: val, activePresetId: null });
            }}
            className="w-16 sm:w-20 accent-[var(--accent-primary)]"
          />
          <span className="w-6 font-mono text-[11px] text-[var(--text-secondary)]">{currentWidth}</span>
        </div>

        {/* Finger Scroll / Stylus Pen Separation Switch */}
        <div
          className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5"
          title="모바일·태블릿에서 손가락 터치 스크롤과 S펜/애플펜슬 필기 충돌을 방지합니다"
        >
          <button
            type="button"
            onClick={() => setInputMode('pen-only')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              !isSubTarget && penConfig.inputMode === 'pen-only'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Pen className="h-3 w-3" />
            <span>손가락 스크롤 / 펜 분리</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('touch-and-pen')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              !isSubTarget && penConfig.inputMode === 'touch-and-pen'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Hand className="h-3 w-3" />
            <span>터치 필기</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('locked')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              penConfig.inputMode === 'locked'
                ? 'bg-[var(--accent-study)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Lock className="h-3 w-3" />
            <span>잠금(편집)</span>
          </button>
        </div>

        {/* Overlay vs Dedicated Canvas Mode + Paper Template + Dedicated Canvas Zoom */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const nextMode = canvasMode === 'canvas-only' ? 'overlay' : 'canvas-only';
              updateNoteCanvasSettings(noteId, { canvasMode: nextMode });
              if (nextMode !== 'canvas-only' && penConfig.canvasZoom !== 1) {
                updatePenConfig({ canvasZoom: 1 });
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="텍스트 위 오버레이 필기 / 전용 백지 캔버스 전환"
          >
            <Layers className="h-3 w-3 text-[var(--accent-primary)]" />
            {canvasMode === 'canvas-only' ? '전용 캔버스' : '오버레이'}
          </button>

          {canvasMode === 'canvas-only' && (
            <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1 py-0.5">
              <button
                type="button"
                onClick={() =>
                  updatePenConfig({
                    canvasZoom: Math.max(0.7, Math.round((penConfig.canvasZoom - 0.15) * 100) / 100),
                  })
                }
                title="전용 캔버스 축소"
                className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => updatePenConfig({ canvasZoom: 1 })}
                title="100% 배율 복원"
                className="px-1 font-mono text-[10.5px] text-[var(--text-secondary)]"
              >
                {Math.round(penConfig.canvasZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() =>
                  updatePenConfig({
                    canvasZoom: Math.min(2.4, Math.round((penConfig.canvasZoom + 0.15) * 100) / 100),
                  })
                }
                title="전용 캔버스 확대 (두 손가락 핀치 줌 지원)"
                className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
            </div>
          )}

          <select
            value={paperStyle}
            onChange={(e) => updateNoteCanvasSettings(noteId, { paperStyle: e.target.value as PaperStyle })}
            title="노트 용지 서식"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-1 text-[11px] text-[var(--text-secondary)] outline-none cursor-pointer"
          >
            <option value="blank">무지</option>
            <option value="lined">줄노트</option>
            <option value="grid">모눈</option>
            <option value="dot">도트</option>
          </select>
        </div>
      </div>
    </div>
  );
}
