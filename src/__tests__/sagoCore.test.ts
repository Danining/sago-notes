import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import type { Note } from '../types/note';
import { renderStroke, simplifyStrokePoints } from '../utils/canvasEngine';
import {
  decryptBinaryBuffer,
  decryptNoteSecret,
  encryptBinaryBuffer,
  encryptNoteSecret,
  isEncryptedBinaryBuffer,
} from '../utils/cryptoVault';
import {
  clearNoteSearchCache,
  extractChoseong,
  findMatchIndexWithChoseong,
  getCachedNoteSearchEntry,
} from '../utils/hangulSearch';
import { sanitizeRichHtml } from '../utils/htmlSanitizer';
import { createMarkdownVaultZip, noteToMarkdown } from '../utils/markdownExporter';
import {
  detectMarkdownShortcut,
  extractInlineTags,
  extractWikiLinks,
  stripHashtagFromBlocks,
  stripTriggerFromHtml,
} from '../utils/markdownParser';
import { ObjectUrlPool } from '../utils/objectUrlPool';
import { buildAnnotatedPdfBlob } from '../utils/pdfExporter';
import { recognizeShape } from '../utils/shapeRecognizer';
import {
  calculateNextReview,
  collectStudyReviewCards,
  createInitialProgress,
} from '../utils/spacedRepetition';
import { createTemplateBlocks, STUDY_TEMPLATES } from '../utils/studyTemplates';

describe('cryptoVault — Web Crypto AES-GCM 256-bit (Note & Binary Assets)', () => {
  it('encrypts and decrypts note payload losslessly and rejects wrong passwords', async () => {
    const secret = {
      blocks: [{ id: 'b1', type: 'paragraph' as const, content: '비밀 전공 필기 데이터' }],
      footnotes: [{ id: 'fn1', content: '참고 문헌 1', createdAt: 1000 }],
      strokes: [],
      canvasClozes: [],
    };
    const enc = await encryptNoteSecret(secret, 'sago-pass-2026', '힌트');
    expect(enc.alg).toBe('AES-GCM');
    expect(enc.hint).toBe('힌트');
    expect(enc.ciphertextB64).not.toContain('비밀');

    const dec = await decryptNoteSecret(enc, 'sago-pass-2026');
    expect(dec.blocks[0].content).toBe('비밀 전공 필기 데이터');
    expect(dec.footnotes[0].content).toBe('참고 문헌 1');

    await expect(decryptNoteSecret(enc, 'wrong-password')).rejects.toThrow();
  });

  it('encrypts and decrypts binary media buffers with SAGOENC1 header', async () => {
    const plainBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 1, 2, 3, 4]);
    expect(isEncryptedBinaryBuffer(plainBytes.buffer)).toBe(false);

    const encBuf = await encryptBinaryBuffer(plainBytes.buffer, 'media-pass-99');
    expect(isEncryptedBinaryBuffer(encBuf)).toBe(true);
    expect(encBuf.byteLength).toBeGreaterThan(plainBytes.byteLength);

    // Re-encrypting already encrypted buffer must be a safe no-op
    const encAgain = await encryptBinaryBuffer(encBuf, 'media-pass-99');
    expect(encAgain.byteLength).toBe(encBuf.byteLength);

    const decBuf = await decryptBinaryBuffer(encBuf, 'media-pass-99');
    expect(Array.from(new Uint8Array(decBuf))).toEqual(Array.from(plainBytes));

    await expect(decryptBinaryBuffer(encBuf, 'bad-pass')).rejects.toThrow();
  });
});

describe('htmlSanitizer — XSS neutralization while preserving Sago rich formatting', () => {
  it('strips scripts, iframes, event handlers, and javascript: links', () => {
    const malicious =
      '<img src=x onerror="alert(1)"><script>evil()</script><iframe src="https://evil.test"></iframe>' +
      '<a href="javascript:alert(2)" onclick="hack()">Click</a><b onmouseover="x()">SafeBold</b>';
    const clean = sanitizeRichHtml(malicious);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('onmouseover');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<b>SafeBold</b>');
  });

  it('preserves Sago Cloze tapes, WikiLinks, Footnote refs, and safe color spans', () => {
    const rich =
      '핵심 <span class="sago-cloze" data-cloze-id="c1" data-revealed="false">정답</span> ' +
      '<span class="sago-wikilink" data-link-target="다른 노트">[[다른 노트]]</span>' +
      '<sup class="sago-footnote-ref" data-footnote-id="f1" data-footnote-num="1">[1]</sup> ' +
      '<span style="color: #1E4E8C; background-color: rgba(253, 224, 71, 0.5)">강조</span>';
    const clean = sanitizeRichHtml(rich);
    expect(clean).toContain('class="sago-cloze"');
    expect(clean).toContain('data-cloze-id="c1"');
    expect(clean).toContain('class="sago-wikilink"');
    expect(clean).toContain('data-footnote-id="f1"');
    expect(clean).toContain('#1E4E8C');
  });
});

describe('markdownParser — Zero lingering slash, shortcuts, hashtags, and WikiLinks', () => {
  it('detects all real-time Markdown block prefixes', () => {
    expect(detectMarkdownShortcut('# 대제목', 'paragraph')?.type).toBe('heading1');
    expect(detectMarkdownShortcut('## 중제목', 'paragraph')?.type).toBe('heading2');
    expect(detectMarkdownShortcut('- 항목', 'paragraph')?.type).toBe('bulletList');
    expect(detectMarkdownShortcut('1. 번호', 'paragraph')?.type).toBe('numberedList');
    expect(detectMarkdownShortcut('[] 할일', 'paragraph')?.type).toBe('todo');
    expect(detectMarkdownShortcut('> 인용', 'paragraph')?.type).toBe('quote');
    expect(detectMarkdownShortcut('```', 'paragraph')?.type).toBe('code');
    expect(detectMarkdownShortcut('---', 'paragraph')?.type).toBe('divider');
  });

  it('strips /query triggers cleanly with zero leftover slash across edge cases', () => {
    expect(stripTriggerFromHtml('/표', '/', '표')).toBe('');
    expect(stripTriggerFromHtml('/pdf<br>', '/', 'pdf')).toBe('');
    expect(stripTriggerFromHtml('문장 앞&nbsp;/수식', '/', '수식')).toBe('문장 앞');
    expect(stripTriggerFromHtml('앞 내용 /그림판', '/', '그림판')).toBe('앞 내용');
  });

  it('extracts and completely removes hashtags while ignoring code & math blocks', () => {
    const blocks = [
      { id: '1', type: 'paragraph' as const, content: '오늘 정리 #알고리즘 #자료구조' },
      { id: '2', type: 'code' as const, content: '#notATag in python' },
      { id: '3', type: 'math' as const, content: '', mathLatex: '\\#mathNotTag' },
    ];
    expect(extractInlineTags(blocks)).toEqual(['알고리즘', '자료구조']);

    const stripped = stripHashtagFromBlocks(blocks, '알고리즘');
    expect(extractInlineTags(stripped)).toEqual(['자료구조']);
  });

  it('extracts [[WikiLinks]] reliably', () => {
    const links = extractWikiLinks([
      { id: '1', type: 'paragraph', content: '연결 [[운영체제]] 및 [[데이터베이스]] 정리' },
    ]);
    expect(links).toEqual(['운영체제', '데이터베이스']);
  });
});

describe('spacedRepetition — SM-2 Scheduling & Active Recall Extraction', () => {
  it('computes proper SM-2 interval progression across Again/Hard/Good/Easy', () => {
    const t0 = 1_700_000_000_000;
    const init = createInitialProgress('card-1', t0);
    const good1 = calculateNextReview(init, 'good', t0);
    expect(good1.repetitions).toBe(1);
    expect(good1.intervalDays).toBe(2);

    const good2 = calculateNextReview(good1, 'good', t0);
    expect(good2.repetitions).toBe(2);
    expect(good2.intervalDays).toBe(6);

    const again = calculateNextReview(good2, 'again', t0);
    expect(again.repetitions).toBe(0);
    expect(again.intervalDays).toBe(0);
    expect(again.nextReviewAt).toBe(t0 + 10 * 60 * 1000);
  });

  it('extracts quiz, clozeBlock, and inline cloze cards while hiding locked notes', () => {
    const sampleNotes: Note[] = [
      {
        id: 'n1',
        title: '생물학',
        icon: '🧬',
        folderId: null,
        blocks: [
          { id: 'b1', type: 'quiz', content: '', quizQuestion: 'ATP란?', quizAnswer: '아데노신 삼인산' },
          { id: 'b2', type: 'clozeBlock', content: '미토콘드리아', clozeTitle: '세포 소기관' },
          {
            id: 'b3',
            type: 'paragraph',
            content: '광합성은 <span class="sago-cloze">엽록체</span>에서 일어난다.',
          },
        ],
        footnotes: [],
        strokes: [],
        canvasClozes: [],
        canvasHeight: 1100,
        canvasMode: 'overlay',
        paperStyle: 'blank',
        tags: [],
        manualTags: [],
        links: [],
        isPinned: false,
        createdAt: 1,
        updatedAt: 1,
        syncStatus: 'local',
      },
      {
        id: 'n2',
        title: '잠긴 노트',
        icon: '🔒',
        folderId: null,
        blocks: [{ id: 'b4', type: 'quiz', content: '', quizQuestion: '비밀', quizAnswer: '비밀정답' }],
        footnotes: [],
        strokes: [],
        canvasClozes: [],
        canvasHeight: 1100,
        canvasMode: 'overlay',
        paperStyle: 'blank',
        tags: [],
        manualTags: [],
        links: [],
        isPinned: false,
        isLocked: true,
        createdAt: 1,
        updatedAt: 1,
        syncStatus: 'local',
      },
    ];

    const cards = collectStudyReviewCards(sampleNotes, {}, {}, 1000);
    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.kind)).toEqual(['quiz', 'clozeBlock', 'inlineCloze']);
    expect(cards[2].answer).toBe('엽록체');
  });
});

describe('shapeRecognizer, markdownExporter, and pdfExporter', () => {
  it('recognizes a straight line accurately', () => {
    const pts: Array<[number, number, number]> = Array.from({ length: 12 }, (_, i) => [
      10 + i * 20,
      50 + i * 2,
      0.5,
    ]);
    const shape = recognizeShape(pts);
    expect(shape?.kind).toBe('line');
  });

  it('exports Obsidian-compatible Markdown & ZIP while skipping locked notes', async () => {
    const note: Note = {
      id: 'n1',
      title: '미적분학 정리',
      icon: '📐',
      folderId: null,
      blocks: [
        { id: '1', type: 'heading1', content: '미적분 기본정리' },
        { id: '2', type: 'math', content: '', mathLatex: '\\int_a^b f(x)dx = F(b) - F(a)' },
        { id: '3', type: 'todo', content: '연습문제 풀기', checked: true },
      ],
      footnotes: [{ id: 'f1', content: 'Stewart Calculus', createdAt: 1 }],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1100,
      canvasMode: 'overlay',
      paperStyle: 'blank',
      tags: ['수학'],
      manualTags: ['수학'],
      links: [],
      isPinned: false,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      syncStatus: 'local',
    };
    const md = noteToMarkdown(note);
    expect(md).toContain('# 미적분 기본정리');
    expect(md).toContain('$$');
    expect(md).toContain('- [x] 연습문제 풀기');
    expect(md).toContain('[^1]: Stewart Calculus');

    const { blob, exportedCount } = await createMarkdownVaultZip([note], [], {});
    expect(exportedCount).toBe(1);
    expect(blob.size).toBeGreaterThan(50);
  });

  it('bakes vector annotations onto a real PDF via pdf-lib', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    const rawBytes = await doc.save();
    const rawBuf = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(rawBuf).set(rawBytes);

    const outBlob = await buildAnnotatedPdfBlob(rawBuf, {
      1: [
        {
          id: 's1',
          tool: 'ballpoint',
          color: '#1E4E8C',
          width: 3,
          opacity: 1,
          points: [
            [50, 100, 0.5],
            [200, 150, 0.5],
          ],
          createdAt: Date.now(),
        },
      ],
    });
    const outArr = new Uint8Array(await outBlob.arrayBuffer());
    const header = new TextDecoder().decode(outArr.slice(0, 5));
    expect(header).toBe('%PDF-');
    expect(outBlob.size).toBeGreaterThan(rawBytes.byteLength);
  });
});

describe('hangulSearch, RDP stroke compression, studyTemplates, and store bug fixes', () => {
  it('matches Korean Choseong queries and invalidates cached search entries cleanly', () => {
    clearNoteSearchCache();
    expect(extractChoseong('사고 노트 가이드')).toBe('ㅅㄱ ㄴㅌ ㄱㅇㄷ');
    expect(findMatchIndexWithChoseong('사용 가이드', '사용 가이드', extractChoseong('사용 가이드'), 'ㄱㅇ')).toBeGreaterThanOrEqual(0);
    expect(findMatchIndexWithChoseong('사고 노트', '사고 노트', extractChoseong('사고 노트'), 'ㅅㄱㄴㅌ')).toBe(0);

    const sample: Note = {
      id: 'search_test_1',
      title: '운영체제 정리',
      icon: '💻',
      folderId: null,
      blocks: [{ id: 'b1', type: 'paragraph', content: '프로세스 스케줄링' }],
      footnotes: [],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1000,
      canvasMode: 'overlay',
      paperStyle: 'blank',
      tags: ['컴공'],
      manualTags: ['컴공'],
      links: [],
      isPinned: false,
      createdAt: 10,
      updatedAt: 100,
      syncStatus: 'local',
    };
    const e1 = getCachedNoteSearchEntry(sample, false);
    const e2 = getCachedNoteSearchEntry(sample, false);
    expect(e1).toBe(e2);
    const e3 = getCachedNoteSearchEntry({ ...sample, updatedAt: 200 }, false);
    expect(e3).not.toBe(e1);
  });

  it('compresses collinear stroke points with RDP while preserving endpoints and pressure', () => {
    const dense: Array<[number, number, number]> = Array.from({ length: 40 }, (_, i) => [
      i * 3,
      50 + Math.sin(i * 0.01) * 0.1,
      0.7,
    ]);
    const simplified = simplifyStrokePoints(dense, 0.65);
    expect(simplified.length).toBeLessThan(dense.length / 2);
    expect(simplified[0]).toEqual(dense[0]);
    expect(simplified[simplified.length - 1]).toEqual(dense[dense.length - 1]);
  });

  it('builds valid structured blocks for all 4 study templates', () => {
    expect(STUDY_TEMPLATES).toHaveLength(4);
    for (const tpl of STUDY_TEMPLATES) {
      const blocks = createTemplateBlocks(tpl.id);
      expect(blocks.length).toBeGreaterThanOrEqual(5);
    }
    expect(createTemplateBlocks('errorNote').some((b) => b.type === 'quiz')).toBe(true);
    expect(createTemplateBlocks('lecture').some((b) => b.type === 'audio')).toBe(true);
    expect(createTemplateBlocks('cornell').some((b) => b.type === 'table')).toBe(true);
    expect(createTemplateBlocks('paperReview').some((b) => b.type === 'quote')).toBe(true);
  });

  it('auto-refactors [[WikiLinks]] across notes on rename and toggles PDF/Sketch clozes globally', () => {
    const noteA: Note = {
      id: 'na',
      title: '원래 제목',
      icon: '📘',
      folderId: null,
      blocks: [
        {
          id: 'pdf1',
          type: 'pdf',
          content: '',
          pdfPageClozes: {
            1: [{ id: 'pc1', x: 10, y: 10, width: 40, height: 20, color: '#C85A17', revealed: true }],
          },
        },
      ],
      footnotes: [],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1000,
      canvasMode: 'overlay',
      paperStyle: 'blank',
      tags: [],
      manualTags: [],
      links: [],
      isPinned: false,
      createdAt: 1,
      updatedAt: 1,
      syncStatus: 'local',
    };
    const noteB: Note = {
      id: 'nb',
      title: '참조 노트',
      icon: '📝',
      folderId: null,
      blocks: [
        {
          id: 'b2',
          type: 'paragraph',
          content:
            '참고: <span class="sago-wikilink" data-note-title="원래 제목">[[원래 제목]]</span> 내용',
        },
      ],
      footnotes: [],
      strokes: [],
      canvasClozes: [],
      canvasHeight: 1000,
      canvasMode: 'overlay',
      paperStyle: 'blank',
      tags: [],
      manualTags: [],
      links: ['원래 제목'],
      isPinned: false,
      createdAt: 1,
      updatedAt: 1,
      syncStatus: 'local',
    };

    useAppStore.setState({ notes: [noteA, noteB], activeNoteId: 'na', studyHideAll: false });

    // Rename noteA -> noteB's [[원래 제목]] must automatically become [[바뀐 제목]]
    useAppStore.getState().updateNoteTitle('na', '바뀐 제목');
    const updatedB = useAppStore.getState().notes.find((n) => n.id === 'nb')!;
    expect(updatedB.links).toContain('바뀐 제목');
    expect(updatedB.blocks[0].content).toContain('바뀐 제목');
    expect(updatedB.blocks[0].content).not.toContain('원래 제목');

    // Toggle Study Hide All -> PDF page clozes must flip to revealed: false
    useAppStore.getState().toggleStudyHideAll();
    const updatedA = useAppStore.getState().notes.find((n) => n.id === 'na')!;
    expect(updatedA.blocks[0].pdfPageClozes?.[1]?.[0]?.revealed).toBe(false);
  });

  it('keeps global page canvas locked when switching presets inside PDF/Sketch and handles back button stack', () => {
    const store = useAppStore.getState();
    store.setActiveCanvasTarget({ kind: 'pdf', blockId: 'pdf1' });
    expect(useAppStore.getState().penConfig.inputMode).toBe('locked');

    store.applyPenPreset('preset_red_mech');
    expect(useAppStore.getState().penConfig.activeTool).toBe('mechanical');
    // Must stay locked so global page overlay never hijacks PDF drawing!
    expect(useAppStore.getState().penConfig.inputMode).toBe('locked');

    store.setActiveCanvasTarget('page');
    store.setShortcutsModalOpen(true);
    expect(useAppStore.getState().handleNativeBackButton()).toBe(true);
    expect(useAppStore.getState().shortcutsModalOpen).toBe(false);
  });
});


describe('ObjectUrlPool — safe LRU eviction for Blob Object URLs', () => {
  it('caps cache size, evicts oldest inactive URLs first, and never revokes protected notes', () => {
    const revoked: string[] = [];
    const pool = new ObjectUrlPool(3, (u) => revoked.push(u));

    pool.register('active', 'a1', 'blob:a1', ['active']);
    pool.register('active', 'a2', 'blob:a2', ['active']);
    pool.register('old', 'o1', 'blob:o1', ['active']);
    pool.register('old', 'o2', 'blob:o2', ['active']);

    // Over cap (4 > 3): oldest *inactive* entry (o1) is evicted, active a1/a2 untouched
    expect(pool.size).toBe(3);
    expect(revoked).toEqual(['blob:o1']);
    expect(pool.get('a1')).toBe('blob:a1');
    expect(pool.get('a2')).toBe('blob:a2');
    expect(pool.get('o1')).toBeNull();

    // If every entry belongs to protected (visible) notes, it temporarily exceeds the cap rather than break images
    const pool2 = new ObjectUrlPool(2, (u) => revoked.push(u));
    pool2.register('active', 'x1', 'blob:x1', ['active', 'split']);
    pool2.register('split', 'x2', 'blob:x2', ['active', 'split']);
    pool2.register('active', 'x3', 'blob:x3', ['active', 'split']);
    expect(pool2.size).toBe(3);
    expect(revoked).not.toContain('blob:x1');
  });

  it('refreshes recency on get() and cleans per-note URLs on revokeForNote()', () => {
    const revoked: string[] = [];
    const pool = new ObjectUrlPool(2, (u) => revoked.push(u));
    pool.register('n1', 'k1', 'blob:k1', []);
    pool.register('n2', 'k2', 'blob:k2', []);
    pool.get('k1'); // k1 becomes most recently used
    pool.register('n3', 'k3', 'blob:k3', ['n3']);
    expect(revoked).toEqual(['blob:k2']);
    expect(pool.get('k1')).toBe('blob:k1');

    pool.revokeForNote('n1');
    expect(revoked).toContain('blob:k1');
    expect(pool.get('k1')).toBeNull();

    // Re-registering the same asset with a new URL revokes the stale URL exactly once
    pool.register('n3', 'k3', 'blob:k3-new', ['n3']);
    expect(revoked.filter((u) => u === 'blob:k3')).toHaveLength(1);
    pool.revoke('k3');
    expect(pool.size).toBe(0);
  });
});

describe('CanvasEngine — mobile draw-call batching', () => {
  it('renders uniform-pressure touch ballpoint stroke in 1 single stroke() call and batches fountain pen', () => {
    let strokeCalls = 0;
    const mockCtx = {
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      stroke: () => {
        strokeCalls += 1;
      },
      arc: () => undefined,
      fill: () => undefined,
      lineJoin: 'round',
      lineCap: 'round',
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      strokeStyle: '#000',
      fillStyle: '#000',
      lineWidth: 2,
    } as unknown as CanvasRenderingContext2D;

    const touchPoints: Array<[number, number, number]> = Array.from({ length: 120 }, (_, i) => [
      i * 2,
      Math.sin(i * 0.1) * 10 + 50,
      0.52,
    ]);

    renderStroke(
      mockCtx,
      {
        id: 'touch-bp',
        tool: 'ballpoint',
        color: '#1E4E8C',
        width: 2.5,
        opacity: 1,
        points: touchPoints,
        createdAt: Date.now(),
      },
      { isDark: false }
    );
    expect(strokeCalls).toBe(1);

    // Fountain pen with smooth pressure should batch segments instead of 119 separate strokes
    strokeCalls = 0;
    const fountainPoints: Array<[number, number, number]> = Array.from({ length: 120 }, (_, i) => [
      i * 2,
      50,
      0.4 + (i / 120) * 0.4,
    ]);
    renderStroke(
      mockCtx,
      {
        id: 'fountain-1',
        tool: 'fountain',
        color: '#1E4E8C',
        width: 3,
        opacity: 1,
        points: fountainPoints,
        timestamps: Array.from({ length: 120 }, (_, i) => 1000 + i * 16),
        createdAt: Date.now(),
      },
      { isDark: false }
    );
    expect(strokeCalls).toBeGreaterThan(0);
    expect(strokeCalls).toBeLessThan(25);
  });
});

