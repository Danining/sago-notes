import { Keyboard, X } from 'lucide-react';
import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string; desc: string }>;
}> = [
  {
    title: '탐색 · 검색 · 화면',
    items: [
      { keys: 'Ctrl/Cmd + K', desc: '전체 노트·초성 통합 검색 (예: ㄱㅇ → 가이드)' },
      { keys: 'Ctrl/Cmd + F', desc: '현재 노트 내 단어 찾기 / 이동' },
      { keys: 'Ctrl/Cmd + H', desc: '현재 노트 내 찾기 및 바꾸기' },
      { keys: 'Ctrl/Cmd + Shift + G', desc: '구글 자료 조사·검색 탭 즉시 열기' },
      { keys: 'Ctrl/Cmd + \\', desc: '좌측 폴더/태그 사이드바 토글' },
      { keys: 'Ctrl/Cmd + /', desc: '단축키 치트시트 열기/닫기' },
    ],
  },
  {
    title: '문서 편집 · 마크다운',
    items: [
      { keys: '/ (슬래시)', desc: '블록·각주·수식·PDF·그림판·템플릿 커맨드 팔레트' },
      { keys: '[[', desc: '기존 노트 제목 양방향 위키링크 자동완성' },
      { keys: '# / ## / ### + Space', desc: '대제목·중제목·소제목 즉시 변환' },
      { keys: '- / 1. / [] / > + Space', desc: '목록·번호·체크박스·인용구 즉시 변환' },
      { keys: 'Ctrl/Cmd + Alt + Z / Y', desc: '문서 블록 실행 취소 / 다시 실행' },
      { keys: 'Ctrl/Cmd + S', desc: 'IndexedDB 즉시 저장' },
    ],
  },
  {
    title: '필기 캔버스 · PDF · 표',
    items: [
      { keys: 'Ctrl/Cmd + Z / Y', desc: '펜 캔버스 필기 실행 취소 / 다시 실행' },
      { keys: 'S펜 측면 버튼 누른 채 드래그', desc: '도구 전환 없이 즉시 지우개 동작' },
      { keys: '두 손가락 핀치', desc: 'PDF · 인라인 그림판 · 전용 캔버스 확대/축소' },
      { keys: 'Tab / Shift+Tab / Enter', desc: '표 블록 셀 이동 및 끝 행 자동 추가' },
      { keys: '엑셀 복사 후 표에 Ctrl+V', desc: '다중 행·열 자동 확장 붙여넣기' },
    ],
  },
  {
    title: '학습 · 복습 · 출력',
    items: [
      { keys: 'Ctrl/Cmd + P', desc: '인쇄 및 시스템 PDF 깔끔 출력' },
      { keys: 'Esc', desc: '열린 모달·검색창·찾기 바 닫기' },
    ],
  },
];

export function ShortcutsModal() {
  const open = useAppStore((s) => s.shortcutsModalOpen);
  const setShortcutsModalOpen = useAppStore((s) => s.setShortcutsModalOpen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setShortcutsModalOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={() => setShortcutsModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sago Notes 키보드 단축키 치트시트"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-float)' }}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-sago-pop"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">키보드 단축키 · 마크다운 치트시트</h2>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid max-h-[72vh] grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
            >
              <h3 className="text-xs font-bold text-[var(--accent-primary)]">{group.title}</h3>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-start justify-between gap-2 text-[11.5px]"
                  >
                    <kbd className="shrink-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--text-primary)]">
                      {item.keys}
                    </kbd>
                    <span className="text-right text-[var(--text-secondary)]">{item.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
