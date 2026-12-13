export type PenToolType =
  | 'pencil'
  | 'mechanical'
  | 'ballpoint'
  | 'fountain'
  | 'highlighter'
  | 'shape';

export type CanvasToolType = PenToolType | 'eraser' | 'lasso' | 'clozeTape';

export type EraserMode = 'stroke' | 'partial';

/**
 * Controls how touch, stylus pen, and mouse input interact with the canvas and scroll container:
 * - 'pen-only': Fingers scroll & tap UI normally while stylus (S-Pen / Apple Pencil) & desktop mouse draw.
 * - 'touch-and-pen': Both fingers and stylus draw directly on the canvas (touch scroll disabled on canvas).
 * - 'locked': Canvas is read-only / locked so all input passes straight through to the block editor.
 */
export type InputSeparationMode = 'pen-only' | 'touch-and-pen' | 'locked';

export type PaperStyle = 'blank' | 'lined' | 'grid' | 'dot';

export type CanvasMode = 'overlay' | 'canvas-only' | 'editor-only';

/** Tuple matching .sago canvas.json specification: [x, y, pressure] */
export type StrokePoint = [number, number, number];

export interface RecognizedShape {
  kind: 'line' | 'circle' | 'ellipse' | 'triangle' | 'rectangle';
  vertices: [number, number][];
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
}

export interface VectorStroke {
  id: string;
  tool: PenToolType;
  color: string;
  width: number;
  opacity: number;
  points: StrokePoint[];
  timestamps?: number[];
  shape?: RecognizedShape;
  createdAt: number;
}

export interface CanvasClozeRegion {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  label?: string;
  revealed: boolean;
}

export interface PenPreset {
  id: string;
  name: string;
  tool: PenToolType;
  color: string;
  width: number;
}

export type ActiveCanvasTarget = 'page' | { kind: 'pdf' | 'sketch'; blockId: string };

export const DEFAULT_PEN_PRESETS: PenPreset[] = [
  { id: 'preset_black_ball', name: '검정 필기', tool: 'ballpoint', color: '#1C1B18', width: 2.5 },
  { id: 'preset_blue_fountain', name: '파랑 만년필', tool: 'fountain', color: '#1E4E8C', width: 3.5 },
  { id: 'preset_red_mech', name: '빨강 채점', tool: 'mechanical', color: '#B91C1C', width: 2 },
  { id: 'preset_yellow_hl', name: '노랑 형광', tool: 'highlighter', color: '#FDE047', width: 18 },
  { id: 'preset_green_pencil', name: '초록 연필', tool: 'pencil', color: '#15803D', width: 3 },
];

export interface PenConfig {
  activeTool: CanvasToolType;
  color: string;
  width: number;
  highlighterColor: string;
  highlighterWidth: number;
  eraserMode: EraserMode;
  eraserWidth: number;
  inputMode: InputSeparationMode;
  autoShapeHoldMs: number;
  toolbarVisible: boolean;
  presets: PenPreset[];
  activePresetId: string | null;
  activeCanvasTarget: ActiveCanvasTarget;
  zoomBoxOpen: boolean;
  canvasZoom: number;
}

export const PEN_COLORS = [
  '#1C1B18',
  '#1E4E8C',
  '#B91C1C',
  '#15803D',
  '#C85A17',
  '#6D28D9',
  '#0F766E',
  '#FFFFFF',
] as const;

export const HIGHLIGHTER_COLORS = [
  '#FDE047',
  '#86EFAC',
  '#93C5FD',
  '#FDBA74',
  '#F9A8D4',
  '#CBD5E1',
] as const;
