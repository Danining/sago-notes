import { Compass, Hash, Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

interface GraphNode {
  id: string;
  label: string;
  kind: 'note' | 'tag';
  noteId?: string;
  tag?: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  degree: number;
}

interface GraphEdge {
  source: string;
  target: string;
  kind: 'link' | 'tag';
}

interface GraphViewProps {
  compact?: boolean;
  onExpand?: () => void;
  onSelectNoteCallback?: () => void;
}

export function GraphView({ compact = false, onExpand, onSelectNoteCallback }: GraphViewProps) {
  const notes = useAppStore((s) => s.notes);
  const activeNoteId = useAppStore((s) => s.activeNoteId);
  const theme = useAppStore((s) => s.theme);
  const setActiveNote = useAppStore((s) => s.setActiveNote);
  const setSelectedTag = useAppStore((s) => s.setSelectedTag);

  const [showTags, setShowTags] = useState(true);
  const [localOnly, setLocalOnly] = useState(false);
  const [zoom, setZoom] = useState(1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<GraphNode[]>([]);
  const edgesRef = useRef<GraphEdge[]>([]);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const hoverIdRef = useRef<string | null>(null);
  const dragNodeRef = useRef<GraphNode | null>(null);
  const panStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    zoomRef.current = zoom;
    wakeRef.current?.();
  }, [zoom]);

  // Build and sync graph topology inside an effect so render stays 100% pure
  useEffect(() => {
    const titleToNote = new Map<string, string>();
    for (const n of notes) {
      titleToNote.set(n.title.trim().toLowerCase(), n.id);
    }

    const nodeMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const edgeSet = new Set<string>();

    const addEdge = (a: string, b: string, kind: 'link' | 'tag') => {
      if (a === b) return;
      const key = a < b ? `${a}|${b}|${kind}` : `${b}|${a}|${kind}`;
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      edges.push({ source: a, target: b, kind });
    };

    const existingPos = new Map(nodesRef.current.map((n) => [n.id, { x: n.x, y: n.y }]));
    const count = Math.max(1, notes.length);

    notes.forEach((n, idx) => {
      const prev = existingPos.get(n.id);
      const angle = (idx / count) * Math.PI * 2;
      const radius = compact ? 72 : 135;
      nodeMap.set(n.id, {
        id: n.id,
        label: n.title || '제목 없음',
        kind: 'note',
        noteId: n.id,
        x: prev ? prev.x : Math.cos(angle) * radius,
        y: prev ? prev.y : Math.sin(angle) * radius,
        vx: 0,
        vy: 0,
        degree: 0,
      });
    });

    let tagIdx = 0;
    for (const n of notes) {
      for (const linkTitle of n.links) {
        const targetId = titleToNote.get(linkTitle.trim().toLowerCase());
        if (targetId && nodeMap.has(targetId)) {
          addEdge(n.id, targetId, 'link');
        }
      }

      if (showTags) {
        for (const tag of n.tags) {
          const tagId = `tag_${tag}`;
          if (!nodeMap.has(tagId)) {
            const prev = existingPos.get(tagId);
            const angle = tagIdx * 2.39996;
            tagIdx += 1;
            const r = compact ? 105 : 195;
            nodeMap.set(tagId, {
              id: tagId,
              label: `#${tag}`,
              kind: 'tag',
              tag,
              x: prev ? prev.x : Math.cos(angle) * r,
              y: prev ? prev.y : Math.sin(angle) * r,
              vx: 0,
              vy: 0,
              degree: 0,
            });
          }
          addEdge(n.id, tagId, 'tag');
        }
      }
    }

    let finalNodes = Array.from(nodeMap.values());
    let finalEdges = edges;

    if (localOnly && activeNoteId && nodeMap.has(activeNoteId)) {
      const allowed = new Set<string>([activeNoteId]);
      for (const e of edges) {
        if (e.source === activeNoteId) allowed.add(e.target);
        if (e.target === activeNoteId) allowed.add(e.source);
      }
      finalNodes = finalNodes.filter((n) => allowed.has(n.id));
      finalEdges = edges.filter((e) => allowed.has(e.source) && allowed.has(e.target));
    }

    for (const e of finalEdges) {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (s) s.degree += 1;
      if (t) t.degree += 1;
    }

    nodesRef.current = finalNodes;
    edgesRef.current = finalEdges;
    wakeRef.current?.();
  }, [activeNoteId, compact, localOnly, notes, showTags]);

  // Physics simulation + High-DPI Canvas rendering loop with Sleep-on-Settle battery guard
  useEffect(() => {
    let rafId = 0;
    let running = false;
    let settledFrames = 0;

    const tick = () => {
      rafId = 0;
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        running = false;
        return;
      }

      const rect = container.getBoundingClientRect();
      const w = Math.max(220, rect.width);
      const h = Math.max(200, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      const repulsion = compact ? 2550 : 3400;
      const springLen = compact ? 76 : 118;
      const springK = 0.021;
      const centerGravity = 0.011;
      const damping = 0.84;

      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i];
        a.vx += -a.x * centerGravity;
        a.vy += -a.y * centerGravity;

        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 28;
          const d = Math.sqrt(distSq);
          const force = repulsion / distSq;
          dx /= d;
          dy /= d;
          a.vx -= dx * force;
          a.vy -= dy * force;
          b.vx += dx * force;
          b.vy += dy * force;
        }
      }

      for (const e of edges) {
        const s = nodeById.get(e.source);
        const t = nodeById.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const targetLen = e.kind === 'tag' ? springLen * 0.88 : springLen;
        const f = (d - targetLen) * springK;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        s.vx += fx;
        s.vy += fy;
        t.vx -= fx;
        t.vy -= fy;
      }

      let kineticEnergy = 0;
      for (const n of nodes) {
        if (dragNodeRef.current === n) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= damping;
        n.vy *= damping;
        n.x += Math.max(-14, Math.min(14, n.vx));
        n.y += Math.max(-14, Math.min(14, n.vy));
        kineticEnergy += n.vx * n.vx + n.vy * n.vy;
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        const isDark = theme === 'dark';
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        ctx.translate(w / 2 + panRef.current.x, h / 2 + panRef.current.y);
        ctx.scale(zoomRef.current, zoomRef.current);

        const hoveredId = hoverIdRef.current;
        const connectedToHover = new Set<string>();
        if (hoveredId) {
          connectedToHover.add(hoveredId);
          for (const e of edges) {
            if (e.source === hoveredId) connectedToHover.add(e.target);
            if (e.target === hoveredId) connectedToHover.add(e.source);
          }
        }

        for (const e of edges) {
          const s = nodeById.get(e.source);
          const t = nodeById.get(e.target);
          if (!s || !t) continue;

          const highlighted =
            !hoveredId || (connectedToHover.has(s.id) && connectedToHover.has(t.id));

          ctx.save();
          ctx.beginPath();
          if (e.kind === 'tag') ctx.setLineDash([3, 3]);
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(t.x, t.y);
          ctx.lineWidth = e.kind === 'link' ? 1.4 : 1;
          ctx.strokeStyle =
            e.kind === 'link'
              ? isDark
                ? highlighted
                  ? 'rgba(91, 155, 248, 0.55)'
                  : 'rgba(255,255,255,0.08)'
                : highlighted
                ? 'rgba(30, 78, 140, 0.45)'
                : 'rgba(28,27,24,0.08)'
              : isDark
              ? highlighted
                ? 'rgba(232, 146, 79, 0.38)'
                : 'rgba(255,255,255,0.06)'
              : highlighted
              ? 'rgba(200, 90, 23, 0.35)'
              : 'rgba(28,27,24,0.06)';
          ctx.stroke();
          ctx.restore();
        }

        for (const n of nodes) {
          const isActive = n.kind === 'note' && n.noteId === activeNoteId;
          const isHovered = hoveredId === n.id;
          const dimmed = Boolean(hoveredId && !connectedToHover.has(n.id));
          const r = n.kind === 'tag' ? 5.5 : Math.min(13, 6.5 + n.degree * 1.15);

          ctx.save();
          ctx.globalAlpha = dimmed ? 0.25 : 1;

          if (isActive || isHovered) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, r + 4.5, 0, Math.PI * 2);
            ctx.fillStyle =
              n.kind === 'tag'
                ? 'rgba(200, 90, 23, 0.22)'
                : isDark
                ? 'rgba(91, 155, 248, 0.25)'
                : 'rgba(30, 78, 140, 0.2)';
            ctx.fill();
          }

          ctx.beginPath();
          if (n.kind === 'tag') {
            ctx.moveTo(n.x, n.y - r);
            ctx.lineTo(n.x + r, n.y);
            ctx.lineTo(n.x, n.y + r);
            ctx.lineTo(n.x - r, n.y);
            ctx.closePath();
            ctx.fillStyle = isDark ? '#E8924F' : '#C85A17';
          } else {
            ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
            ctx.fillStyle = isActive
              ? isDark
                ? '#5B9BF8'
                : '#1E4E8C'
              : isDark
              ? '#D7D2C8'
              : '#3F3D36';
          }
          ctx.fill();

          const showLabel =
            n.kind === 'note'
              ? true
              : !compact || isHovered || Boolean(hoveredId && connectedToHover.has(n.id));
          if (showLabel) {
            ctx.font = `${isActive || isHovered ? '600 ' : '400 '}${
              compact ? 10 : 11.5
            }px "Noto Sans KR", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            const maxChars = compact ? 12 : 18;
            const shortLabel =
              n.label.length > maxChars ? `${n.label.slice(0, maxChars - 1)}…` : n.label;
            const metrics = ctx.measureText(shortLabel);
            const padX = 4;
            const ly = n.y + r + 4;
            ctx.fillStyle = isDark ? 'rgba(20, 20, 19, 0.78)' : 'rgba(250, 248, 245, 0.84)';
            ctx.fillRect(n.x - metrics.width / 2 - padX, ly - 1, metrics.width + padX * 2, 14);
            ctx.fillStyle = isDark ? '#EDEAE4' : '#1C1B18';
            ctx.fillText(shortLabel, n.x, ly);
          }

          ctx.restore();
        }

        ctx.restore();
      }

      const interacting = Boolean(dragNodeRef.current || panStartRef.current);
      if (!interacting && kineticEnergy < 0.018) {
        settledFrames += 1;
      } else {
        settledFrames = 0;
      }

      if (settledFrames < 22) {
        rafId = requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };

    const wake = () => {
      settledFrames = 0;
      if (!running) {
        running = true;
        rafId = requestAnimationFrame(tick);
      }
    };

    wakeRef.current = wake;
    wake();

    const ro = containerRef.current ? new ResizeObserver(wake) : null;
    if (containerRef.current && ro) {
      ro.observe(containerRef.current);
    }

    return () => {
      wakeRef.current = null;
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [activeNoteId, compact, theme]);

  const screenToWorld = (clientX: number, clientY: number): { wx: number; wy: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left - rect.width / 2 - panRef.current.x;
    const sy = clientY - rect.top - rect.height / 2 - panRef.current.y;
    return { wx: sx / zoomRef.current, wy: sy / zoomRef.current };
  };

  const hitTestNode = (wx: number, wy: number): GraphNode | null => {
    for (let i = nodesRef.current.length - 1; i >= 0; i -= 1) {
      const n = nodesRef.current[i];
      const r = (n.kind === 'tag' ? 9 : Math.min(16, 10 + n.degree)) / zoomRef.current;
      if (Math.hypot(n.x - wx, n.y - wy) <= Math.max(12, r)) {
        return n;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    const { wx, wy } = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(wx, wy);
    if (hit) {
      dragNodeRef.current = hit;
    } else {
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        px: panRef.current.x,
        py: panRef.current.y,
      };
    }
    wakeRef.current?.();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { wx, wy } = screenToWorld(e.clientX, e.clientY);
    if (dragNodeRef.current) {
      dragNodeRef.current.x = wx;
      dragNodeRef.current.y = wy;
      wakeRef.current?.();
      return;
    }
    if (panStartRef.current) {
      panRef.current = {
        x: panStartRef.current.px + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.y),
      };
      wakeRef.current?.();
      return;
    }
    const hit = hitTestNode(wx, wy);
    const nextHover = hit ? hit.id : null;
    if (hoverIdRef.current !== nextHover) {
      hoverIdRef.current = nextHover;
      wakeRef.current?.();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const down = pointerDownPosRef.current;
    const movedDist = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 999;

    if (movedDist < 6) {
      const { wx, wy } = screenToWorld(e.clientX, e.clientY);
      const hit = hitTestNode(wx, wy);
      if (hit) {
        if (hit.kind === 'note' && hit.noteId) {
          setActiveNote(hit.noteId);
          onSelectNoteCallback?.();
        } else if (hit.kind === 'tag' && hit.tag) {
          setSelectedTag(hit.tag);
          onSelectNoteCallback?.();
        }
      }
    }

    dragNodeRef.current = null;
    panStartRef.current = null;
    pointerDownPosRef.current = null;
    wakeRef.current?.();
  };

  // Non-passive wheel listener so zoom prevents page scroll cleanly without browser console warnings
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.max(0.4, Math.min(2.5, z - e.deltaY * 0.001)));
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  return (
    <div className="flex h-full flex-col">
      {/* Graph Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLocalOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              localOnly
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Compass className="h-3 w-3" />
            {localOnly ? '로컬' : '전체'}
          </button>
          <button
            type="button"
            onClick={() => setShowTags((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              showTags
                ? 'bg-[var(--accent-study-soft)] text-[var(--accent-study)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Hash className="h-3 w-3" /> 태그
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="확대"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, z - 0.2))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="축소"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              panRef.current = { x: 0, y: 0 };
              setZoom(1);
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            title="위치 초기화"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              title="전체 화면 그래프 열기"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Physics Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-[240px] bg-[var(--bg-canvas)]/60">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="h-full w-full cursor-grab active:cursor-grabbing touch-none"
        />
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-2.5 rounded-lg bg-[var(--bg-surface)]/85 px-2 py-1 text-[10px] text-[var(--text-muted)] backdrop-blur-xs border border-[var(--border-subtle)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)]" /> 노트 ({notes.length})
          </span>
          {showTags && (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rotate-45 bg-[var(--accent-study)]" /> #태그
            </span>
          )}
          <span>클릭하여 이동 · 드래그 탐색</span>
        </div>
      </div>
    </div>
  );
}
