import { Check, Sigma, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { renderKatexHtml } from '../utils/markdownParser';
import { QUICK_MATH_SYMBOLS } from '../utils/mathSymbols';

interface InlineMathModalProps {
  initialLatex?: string;
  onConfirm: (latex: string) => void;
  onClose: () => void;
}

export function InlineMathModal({ initialLatex = '', onConfirm, onClose }: InlineMathModalProps) {
  const [latex, setLatex] = useState(initialLatex || 'x^2 + y^2 = r^2');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const rendered = useMemo(() => renderKatexHtml(latex, false), [latex]);

  const insertSymbol = (snippet: string) => {
    const el = inputRef.current;
    if (!el) {
      setLatex((prev) => `${prev}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? latex.length;
    const end = el.selectionEnd ?? latex.length;
    const next = `${latex.slice(0, start)}${snippet}${latex.slice(end)}`;
    setLatex(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="인라인 수식 입력"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--accent-primary)]">
            <Sigma className="h-4 w-4" /> 인라인 수식 입력 (KaTeX)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex min-h-[48px] items-center justify-center overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
            {latex.trim() ? (
              <span dangerouslySetInnerHTML={{ __html: rendered.html }} />
            ) : (
              <span className="text-xs text-[var(--text-muted)]">수식 미리보기</span>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            {QUICK_MATH_SYMBOLS.slice(0, 14).map((sym) => (
              <button
                key={sym.label}
                type="button"
                title={sym.title}
                onClick={() => insertSymbol(sym.snippet)}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
              >
                {sym.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (latex.trim()) onConfirm(latex.trim());
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              autoFocus
              type="text"
              value={latex}
              onChange={(e) => setLatex(e.target.value)}
              placeholder="예: E = mc^2"
              style={{ fontFamily: 'var(--font-mono)' }}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="submit"
              disabled={!latex.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" /> 삽입
            </button>
          </form>

          {rendered.error && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">문법 안내: {rendered.error}</p>
          )}
        </div>
      </div>
    </div>
  );
}
