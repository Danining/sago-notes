import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Columns3,
  Plus,
  Rows3,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { NoteBlock } from '../types/note';

interface TableBlockProps {
  block: NoteBlock;
  onChange: (patch: Partial<NoteBlock>) => void;
}

type ColAlign = 'left' | 'center' | 'right';

export function TableBlock({ block, onChange }: TableBlockProps) {
  const rows =
    block.tableData && block.tableData.length > 0
      ? block.tableData
      : [
          ['항목', '내용'],
          ['', ''],
        ];
  const colCount = rows[0]?.length || 2;
  const colAligns: ColAlign[] = Array.from({ length: colCount }, (_, idx) => {
    return block.tableColAligns?.[idx] || 'left';
  });

  const [focusedCell, setFocusedCell] = useState<{ r: number; c: number } | null>(null);
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const focusCell = (r: number, c: number) => {
    setTimeout(() => {
      const el = inputRefs.current.get(`${r}:${c}`);
      el?.focus();
    }, 10);
  };

  const updateCell = (rIdx: number, cIdx: number, value: string) => {
    const next = rows.map((row, ri) =>
      ri === rIdx ? row.map((cell, ci) => (ci === cIdx ? value : cell)) : row
    );
    onChange({ tableData: next });
  };

  const addRowAt = (afterRowIdx: number) => {
    const next = [...rows];
    next.splice(afterRowIdx + 1, 0, Array(colCount).fill(''));
    onChange({ tableData: next });
    focusCell(afterRowIdx + 1, 0);
  };

  const removeRowAt = (rowIdx: number) => {
    if (rows.length <= 2) return;
    const safeIdx = Math.max(1, Math.min(rows.length - 1, rowIdx));
    onChange({ tableData: rows.filter((_, i) => i !== safeIdx) });
  };

  const addColumnAt = (afterColIdx: number) => {
    const insertIdx = Math.max(0, Math.min(colCount, afterColIdx + 1));
    const next = rows.map((row, ri) => {
      const copy = [...row];
      copy.splice(insertIdx, 0, ri === 0 ? `열 ${copy.length + 1}` : '');
      return copy;
    });
    const nextAligns = [...colAligns];
    nextAligns.splice(insertIdx, 0, 'left');
    onChange({ tableData: next, tableColAligns: nextAligns });
    focusCell(0, insertIdx);
  };

  const removeColAt = (colIdx: number) => {
    if (colCount <= 2) return;
    const safeIdx = Math.max(0, Math.min(colCount - 1, colIdx));
    const next = rows.map((r) => r.filter((_, ci) => ci !== safeIdx));
    const nextAligns = colAligns.filter((_, ci) => ci !== safeIdx);
    onChange({ tableData: next, tableColAligns: nextAligns });
  };

  const cycleColumnAlign = (cIdx: number) => {
    const order: ColAlign[] = ['left', 'center', 'right'];
    const cur = colAligns[cIdx] || 'left';
    const nextAlign = order[(order.indexOf(cur) + 1) % order.length];
    const nextAligns = colAligns.map((a, i) => (i === cIdx ? nextAlign : a));
    onChange({ tableColAligns: nextAligns });
  };

  /** Keyboard navigation: Tab / Shift+Tab / Enter (auto-adds row at end!) / ArrowUp / ArrowDown */
  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rIdx: number, cIdx: number) => {
    if (e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        if (cIdx > 0) focusCell(rIdx, cIdx - 1);
        else if (rIdx > 0) focusCell(rIdx - 1, colCount - 1);
      } else {
        if (cIdx < colCount - 1) focusCell(rIdx, cIdx + 1);
        else if (rIdx < rows.length - 1) focusCell(rIdx + 1, 0);
        else addRowAt(rows.length - 1);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (rIdx < rows.length - 1) {
        focusCell(rIdx + 1, cIdx);
      } else {
        addRowAt(rows.length - 1);
      }
      return;
    }

    if (e.key === 'ArrowDown' && rIdx < rows.length - 1) {
      e.preventDefault();
      focusCell(rIdx + 1, cIdx);
    } else if (e.key === 'ArrowUp' && rIdx > 0) {
      e.preventDefault();
      focusCell(rIdx - 1, cIdx);
    }
  };

  /** Excel / Google Sheets TSV multi-cell paste auto-expansion */
  const handleCellPaste = (e: React.ClipboardEvent<HTMLInputElement>, startR: number, startC: number) => {
    const raw = e.clipboardData.getData('text/plain');
    if (!raw || (!raw.includes('\t') && !raw.includes('\n'))) return;

    const pastedRows = raw
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''))
      .map((line) => line.split('\t'));

    if (pastedRows.length === 1 && pastedRows[0].length === 1) return;
    e.preventDefault();

    const neededRows = Math.max(rows.length, startR + pastedRows.length);
    const maxPastedCols = Math.max(...pastedRows.map((pr) => pr.length));
    const neededCols = Math.max(colCount, startC + maxPastedCols);

    const next: string[][] = Array.from({ length: neededRows }, (_, ri) =>
      Array.from({ length: neededCols }, (_, ci) => rows[ri]?.[ci] ?? '')
    );

    pastedRows.forEach((pRow, prIdx) => {
      pRow.forEach((val, pcIdx) => {
        next[startR + prIdx][startC + pcIdx] = val.trim();
      });
    });

    const nextAligns: ColAlign[] = Array.from({ length: neededCols }, (_, ci) => colAligns[ci] || 'left');
    onChange({ tableData: next, tableColAligns: nextAligns });
  };

  const activeRow = focusedCell ? focusedCell.r : rows.length - 1;
  const activeCol = focusedCell ? focusedCell.c : colCount - 1;
  const activeAlign = colAligns[activeCol] || 'left';

  return (
    <div className="my-2 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map((row, rIdx) => (
            <tr
              key={rIdx}
              className={
                rIdx === 0
                  ? 'bg-[var(--bg-sidebar)] font-semibold text-[var(--text-primary)]'
                  : 'border-t border-[var(--border-subtle)]'
              }
            >
              {row.map((cell, cIdx) => {
                const align = colAligns[cIdx] || 'left';
                const alignClass =
                  align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
                return (
                  <td
                    key={cIdx}
                    className="border-r border-[var(--border-subtle)] last:border-r-0 p-0 min-w-[110px]"
                  >
                    <input
                      ref={(el) => {
                        const key = `${rIdx}:${cIdx}`;
                        if (el) inputRefs.current.set(key, el);
                        else inputRefs.current.delete(key);
                      }}
                      type="text"
                      value={cell}
                      onFocus={() => setFocusedCell({ r: rIdx, c: cIdx })}
                      onChange={(e) => updateCell(rIdx, cIdx, e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                      onPaste={(e) => handleCellPaste(e, rIdx, cIdx)}
                      placeholder={rIdx === 0 ? `헤더 ${cIdx + 1}` : '입력...'}
                      className={`w-full bg-transparent px-3 py-2 text-[var(--text-primary)] outline-none focus:bg-[var(--accent-soft)]/50 transition-colors ${alignClass}`}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => addRowAt(activeRow)}
            title="현재 행 아래에 새 행 삽입"
            className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--bg-hover)] transition-colors"
          >
            <Rows3 className="h-3.5 w-3.5 text-[var(--accent-primary)]" /> 행 삽입
          </button>
          <button
            type="button"
            onClick={() => addColumnAt(activeCol)}
            title="현재 열 오른쪽에 새 열 삽입"
            className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--bg-hover)] transition-colors"
          >
            <Columns3 className="h-3.5 w-3.5 text-[var(--accent-primary)]" /> 열 삽입
          </button>
          <button
            type="button"
            onClick={() => cycleColumnAlign(activeCol)}
            title={`현재 ${activeCol + 1}번 열 정렬 전환 (왼쪽 → 가운데 → 오른쪽)`}
            className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--bg-hover)] transition-colors"
          >
            {activeAlign === 'center' ? (
              <AlignCenter className="h-3.5 w-3.5" />
            ) : activeAlign === 'right' ? (
              <AlignRight className="h-3.5 w-3.5" />
            ) : (
              <AlignLeft className="h-3.5 w-3.5" />
            )}
            <span>정렬</span>
          </button>
          {rows.length > 2 && (
            <button
              type="button"
              onClick={() => removeRowAt(activeRow)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-red-500/10 hover:text-red-600 transition-colors"
            >
              <Trash2 className="h-3 w-3" /> 행 삭제
            </button>
          )}
          {colCount > 2 && (
            <button
              type="button"
              onClick={() => removeColAt(activeCol)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-red-500/10 hover:text-red-600 transition-colors"
            >
              <Trash2 className="h-3 w-3" /> 열 삭제
            </button>
          )}
        </div>
        <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted)]">
          <Plus className="h-3 w-3 opacity-60" /> Tab/Enter 이동 · 엑셀 표 붙여넣기 자동 확장
        </span>
      </div>
    </div>
  );
}
