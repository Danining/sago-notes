import { Check, Pencil, Sigma } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { NoteBlock } from '../types/note';
import { renderKatexHtml } from '../utils/markdownParser';
import { QUICK_MATH_SYMBOLS } from '../utils/mathSymbols';

interface MathBlockProps {
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

export function MathBlock({ block, onChange }: MathBlockProps) {
  const latex = block.mathLatex ?? '';
  const [editing, setEditing] = useState(!latex.trim());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const rendered = useMemo(() => renderKatexHtml(latex, true), [latex]);

  const insertSymbol = (snippet: string) => {
    const el = inputRef.current;
    if (!el) {
      onChange({ mathLatex: `${latex}${snippet}` });
      return;
    }
    const start = el.selectionStart ?? latex.length;
    const end = el.selectionEnd ?? latex.length;
    const next = `${latex.slice(0, start)}${snippet}${latex.slice(end)}`;
    onChange({ mathLatex: next });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  if (!editing && latex.trim()) {
    return (
      <div
        onClick={() => setEditing(true)}
        title="클릭하여 수식 편집"
        className="group/math my-2.5 cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 hover:border-[var(--accent-primary)]/50 transition-all"
      >
        <div className="flex items-center justify-between mb-1">
          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
            <Sigma className="h-3 w-3 text-[var(--accent-primary)]" /> LaTeX 수식
          </span>
          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] opacity-0 group-hover/math:opacity-100 bg-[var(--bg-hover)] transition-opacity">
            <Pencil className="h-2.5 w-2.5" /> 편집
          </span>
        </div>
        <div
          className="overflow-x-auto py-1 text-center text-[var(--text-primary)]"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      </div>
    );
  }

  return (
    <div className="my-2.5 rounded-xl border border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] overflow-hidden shadow-xs">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/80 px-3 py-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)]">
          <Sigma className="h-3.5 w-3.5" /> 수식 입력 (KaTeX / LaTeX)
        </span>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={!latex.trim()}
          className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-40"
        >
          <Check className="h-3 w-3" /> 완료
        </button>
      </div>

      {/* Live Preview */}
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-4 py-3 text-center min-h-[54px] flex items-center justify-center overflow-x-auto">
        {latex.trim() ? (
          <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
        ) : (
          <span className="text-xs text-[var(--text-muted)]">아래에 수식을 입력하거나 기호 버튼을 누르세요</span>
        )}
      </div>

      {/* Quick Math Symbol Bar */}
      <div className="flex flex-wrap gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 px-2.5 py-2">
        {QUICK_MATH_SYMBOLS.map((sym) => (
          <button
            key={sym.label}
            type="button"
            title={`${sym.title} (${sym.snippet})`}
            onClick={() => insertSymbol(sym.snippet)}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors"
          >
            {sym.label}
          </button>
        ))}
      </div>

      {/* Raw LaTeX Editor */}
      <div className="p-2.5">
        <textarea
          ref={inputRef}
          rows={2}
          autoFocus
          value={latex}
          onChange={(e) => onChange({ mathLatex: e.target.value })}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && latex.trim()) {
              e.preventDefault();
              setEditing(false);
            }
          }}
          placeholder="예: \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
          style={{ fontFamily: 'var(--font-mono)' }}
          className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
        />
        {rendered.error && (
          <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
            문법 안내: {rendered.error}
          </p>
        )}
      </div>
    </div>
  );
}
