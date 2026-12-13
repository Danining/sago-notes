import {
  BookmarkPlus,
  BookOpen,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Newspaper,
  Quote,
  Search,
  Sparkles,
  Superscript,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { isNativeCapacitor, openExternalUrl } from '../services/nativeBridge';
import { createEmptyBlock, useAppStore } from '../store/useAppStore';
import type { Note } from '../types/note';
import { escapeHtml } from '../utils/markdownParser';

type GoogleVertical = 'web' | 'scholar' | 'images' | 'news' | 'pdf' | 'wiki';

const VERTICALS: Array<{
  id: GoogleVertical;
  label: string;
  icon: ReactNode;
  buildUrl: (query: string) => string;
}> = [
  {
    id: 'web',
    label: 'Google 전체',
    icon: <Globe className="h-3 w-3" />,
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'scholar',
    label: '학술(Scholar)',
    icon: <GraduationCap className="h-3 w-3" />,
    buildUrl: (q) => `https://scholar.google.com/scholar?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'images',
    label: '이미지',
    icon: <ImageIcon className="h-3 w-3" />,
    buildUrl: (q) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`,
  },
  {
    id: 'news',
    label: '뉴스',
    icon: <Newspaper className="h-3 w-3" />,
    buildUrl: (q) => `https://www.google.com/search?tbm=nws&q=${encodeURIComponent(q)}`,
  },
  {
    id: 'pdf',
    label: 'PDF 자료',
    icon: <FileText className="h-3 w-3" />,
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} filetype:pdf`)}`,
  },
  {
    id: 'wiki',
    label: '위키백과',
    icon: <BookOpen className="h-3 w-3" />,
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} site:ko.wikipedia.org`)}`,
  },
];

interface QuickSummaryHit {
  title: string;
  snippet: string;
  url: string;
  sourceLabel: string;
}

interface GoogleResearchPanelProps {
  activeNote: Note | null;
}

export function GoogleResearchPanel({ activeNote }: GoogleResearchPanelProps) {
  const researchQuery = useAppStore((s) => s.researchQuery);
  const researchHistory = useAppStore((s) => s.researchHistory);
  const setResearchQuery = useAppStore((s) => s.setResearchQuery);
  const addResearchHistory = useAppStore((s) => s.addResearchHistory);
  const removeResearchHistoryItem = useAppStore((s) => s.removeResearchHistoryItem);
  const clearResearchHistory = useAppStore((s) => s.clearResearchHistory);
  const appendBlockToActiveNote = useAppStore((s) => s.appendBlockToActiveNote);
  const appendFootnoteToActiveNote = useAppStore((s) => s.appendFootnoteToActiveNote);
  const pushToast = useAppStore((s) => s.pushToast);

  const [vertical, setVertical] = useState<GoogleVertical>('web');
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaries, setSummaries] = useState<QuickSummaryHit[]>([]);
  const [summaryStatus, setSummaryStatus] = useState<string | null>(null);

  const currentVertical = VERTICALS.find((v) => v.id === vertical) || VERTICALS[0];

  const fetchQuickEncyclopedia = useCallback(async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSummaries([]);
      setSummaryStatus('현재 오프라인 상태입니다. 네트워크 연결 시 빠른 요약과 구글 검색을 이용할 수 있습니다.');
      return;
    }

    setLoadingSummary(true);
    setSummaryStatus(null);
    try {
      const apiUrl = `https://ko.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        q
      )}&srlimit=4&utf8=1&format=json&origin=*`;
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error('network');
      const data = (await res.json()) as {
        query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
      };
      const rawHits = data.query?.search || [];

      if (rawHits.length === 0) {
        setSummaries([]);
        setSummaryStatus('백과 요약 결과가 없습니다. 위의 "Google 바로 열기"로 전체 웹에서 즉시 검색하세요.');
      } else {
        const cleaned: QuickSummaryHit[] = rawHits.map((item) => ({
          title: item.title,
          snippet: item.snippet.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
          url: `https://ko.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`,
          sourceLabel: '한국어 위키백과',
        }));
        setSummaries(cleaned);
      }
    } catch {
      setSummaries([]);
      setSummaryStatus('패널 내 요약 조회가 제한된 네트워크입니다. "Google 바로 열기" 버튼으로 바로 검색하세요.');
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  const launchGoogleSearch = (rawQuery: string, targetVertical: GoogleVertical = vertical, openNewTab = true) => {
    const q = rawQuery.trim();
    if (!q) {
      pushToast('구글에서 조사할 검색어를 입력하세요.', 'warning');
      return;
    }
    const vObj = VERTICALS.find((v) => v.id === targetVertical) || VERTICALS[0];
    const url = vObj.buildUrl(q);
    addResearchHistory(q, vObj.label);

    if (openNewTab) {
      if (isNativeCapacitor()) {
        openExternalUrl(url).catch(() => undefined);
      } else {
        const popup = window.open(url, '_blank', 'noopener,noreferrer');
        if (!popup) {
          pushToast('팝업이 차단되었습니다. 아래 Google 링크 버튼을 눌러 열어주세요.', 'warning');
        }
      }
    }

    fetchQuickEncyclopedia(q).catch(() => undefined);
  };

  const clipSearchAsBookmark = (title: string, url: string, description: string) => {
    const block = createEmptyBlock('bookmark');
    block.bookmarkTitle = title;
    block.bookmarkUrl = url;
    block.bookmarkDescription = description;
    appendBlockToActiveNote(block);
  };

  const clipSummaryAsQuote = (hit: QuickSummaryHit) => {
    const block = createEmptyBlock(
      'quote',
      `<b>${escapeHtml(hit.title)}</b> — ${escapeHtml(hit.snippet)} (<a href="${escapeHtml(
        hit.url
      )}" target="_blank" rel="noopener noreferrer" class="underline text-[var(--accent-primary)]">${escapeHtml(
        hit.sourceLabel
      )}</a>)`
    );
    appendBlockToActiveNote(block);
  };

  const trimmedQuery = researchQuery.trim();
  const activeGoogleUrl = trimmedQuery ? currentVertical.buildUrl(trimmedQuery) : 'https://www.google.com';

  return (
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
      {/* Search Form Header */}
      <div className="border-b border-[var(--border-subtle)] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            <Globe className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            Google 자료 조사·검색
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">Enter 즉시 구글링</span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            launchGoogleSearch(researchQuery, vertical, true);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              placeholder="구글에서 바로 검색할 키워드..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-7 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
            />
            {researchQuery && (
              <button
                type="button"
                onClick={() => {
                  setResearchQuery('');
                  setSummaries([]);
                  setSummaryStatus(null);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="submit"
            title="Google 새 탭에서 즉시 검색"
            className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>검색</span>
          </button>
        </form>

        {/* Google Search Vertical Chips */}
        <div className="flex flex-wrap gap-1">
          {VERTICALS.map((v) => {
            const active = vertical === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setVertical(v.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {v.icon}
                <span>{v.label}</span>
              </button>
            );
          })}
        </div>

        {/* Direct Action Row when query exists */}
        {trimmedQuery && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <a
              href={activeGoogleUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => addResearchHistory(trimmedQuery, currentVertical.label)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
            >
              <ExternalLink className="h-3 w-3" /> {currentVertical.label} 열기
            </a>
            <button
              type="button"
              onClick={() => fetchQuickEncyclopedia(trimmedQuery)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <Sparkles className="h-3 w-3 text-[var(--accent-study)]" /> 빠른 요약
            </button>
            <button
              type="button"
              title="현재 구글 검색 링크를 노트에 북마크로 삽입"
              onClick={() =>
                clipSearchAsBookmark(
                  `Google 조사: ${trimmedQuery} (${currentVertical.label})`,
                  activeGoogleUrl,
                  `'${trimmedQuery}' 관련 ${currentVertical.label} 검색 결과`
                )
              }
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)]"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Body: Instant Summaries, Active Note Keywords, History */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
        {/* In-Panel Quick Encyclopedia Results (CORS-safe, zero broken iframe) */}
        {loadingSummary && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-muted)]">
            <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)]" />
            <span>빠른 요약 자료를 불러오는 중...</span>
          </div>
        )}

        {summaryStatus && !loadingSummary && (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-3 text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            {summaryStatus}
          </div>
        )}

        {summaries.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              패널 내 빠른 백과 요약 ({summaries.length})
            </div>
            {summaries.map((hit) => (
              <div
                key={hit.url}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <a
                    href={hit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[var(--accent-primary)] hover:underline leading-snug"
                  >
                    {hit.title}
                  </a>
                  <a
                    href={hit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="원문 열기"
                    className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--accent-primary)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                  {hit.snippet}…
                </p>
                <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => clipSummaryAsQuote(hit)}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-canvas)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    <Quote className="h-3 w-3" /> 인용 삽입
                  </button>
                  <button
                    type="button"
                    onClick={() => clipSearchAsBookmark(hit.title, hit.url, hit.snippet)}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-canvas)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    <BookmarkPlus className="h-3 w-3" /> 북마크
                  </button>
                  <button
                    type="button"
                    onClick={() => appendFootnoteToActiveNote(`${hit.title} (${hit.sourceLabel}): ${hit.url}`)}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-canvas)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    <Superscript className="h-3 w-3" /> 각주 출처
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Active Note Quick Google Chips */}
        {activeNote && (
          <div>
            <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              현재 노트 키워드 바로 구글링
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeNote.title.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setResearchQuery(activeNote.title);
                    launchGoogleSearch(activeNote.title, vertical, true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors"
                >
                  <Search className="h-3 w-3" />
                  <span className="max-w-[180px] truncate">{activeNote.title}</span>
                </button>
              )}
              {activeNote.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setResearchQuery(tag);
                    launchGoogleSearch(tag, vertical, true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors"
                >
                  #{tag}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Local Research History */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <Clock className="h-3 w-3" /> 최근 조사 기록 ({researchHistory.length})
            </span>
            {researchHistory.length > 0 && (
              <button
                type="button"
                onClick={clearResearchHistory}
                className="text-[10.5px] text-[var(--text-muted)] hover:text-red-500"
              >
                전체 삭제
              </button>
            )}
          </div>

          {researchHistory.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
              본문 텍스트를 드래그해 <b>구글링</b>을 누르거나 위 검색창에 키워드를 입력하면 즉시 구글 검색 및
              자료 스크랩을 할 수 있습니다.
            </p>
          ) : (
            <div className="space-y-1">
              {researchHistory.map((item) => (
                <div
                  key={item.id}
                  className="group flex items-center justify-between gap-1.5 rounded-lg border border-transparent bg-[var(--bg-surface)]/80 px-2.5 py-1.5 hover:border-[var(--border-subtle)]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setResearchQuery(item.query);
                      launchGoogleSearch(item.query, vertical, true);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <Search className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                    <span className="truncate font-medium text-[var(--text-primary)]">{item.query}</span>
                    <span className="shrink-0 rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-muted)]">
                      {item.vertical}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeResearchHistoryItem(item.id)}
                    title="기록 삭제"
                    className="rounded p-0.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-red-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
