import type { Folder, Note } from '../types/note';
import { formatDateTimeStamp } from './id';
import { buildFootnoteRefHtml, buildInlineMathHtml, buildWikiLinkHtml } from './markdownParser';

export const SEED_VERSION = 'v3_sago_notes_local_research';

export const LEGACY_SEED_NOTE_IDS = [
  'note_welcome',
  'note_spaced_repetition',
  'note_forgetting_curve',
  'note_meeting',
];

export const LEGACY_SEED_FOLDER_IDS = ['fld_study', 'fld_cognitive', 'fld_work'];

/**
 * Create exactly two mutually linked starter notes for Sago Notes (100% Local-First):
 * 1) Sago Notes 완전 사용 가이드 — hands-on walkthrough exercising every core feature
 * 2) Sago Notes 기타 안내 및 아키텍처 — .sago format, 100% local storage, mic permission, Google research tab
 */
export function createSeedData(): { folders: Folder[]; notes: Note[] } {
  const now = Date.now();

  const folders: Folder[] = [
    {
      id: 'fld_sago_start',
      name: '시작 가이드',
      parentId: null,
      createdAt: now - 600_000,
      updatedAt: now - 600_000,
      order: 0,
    },
  ];

  const guideTitle = 'Sago Notes 완전 사용 가이드';
  const infoTitle = 'Sago Notes 기타 안내 및 아키텍처';

  const inlineEuler = buildInlineMathHtml('e^{i\\pi} + 1 = 0');
  const guideFn1 = buildFootnoteRefHtml('fn_guide_1', 1);
  const guideFn2 = buildFootnoteRefHtml('fn_guide_2', 2);
  const infoFn1 = buildFootnoteRefHtml('fn_info_1', 1);

  const notes: Note[] = [
    {
      id: 'note_sago_guide',
      title: guideTitle,
      icon: '📘',
      folderId: 'fld_sago_start',
      isPinned: true,
      canvasMode: 'overlay',
      paperStyle: 'blank',
      canvasHeight: 1480,
      manualTags: ['가이드', '사용법'],
      tags: ['가이드', '사용법', 'SagoNotes'],
      links: [infoTitle],
      createdAt: now - 300_000,
      updatedAt: now - 60_000,
      syncStatus: 'local',
      canvasClozes: [],
      strokes: [],
      footnotes: [
        {
          id: 'fn_guide_1',
          content:
            '슬래시(/)를 입력하고 "각주"를 선택하면 본문 커서 위치에 번호가 자동 부여되고, 문서 하단 각주 목록과 양방향으로 이동할 수 있습니다.',
          createdAt: now - 280_000,
        },
        {
          id: 'fn_guide_2',
          content:
            'KaTeX 엔진이 내장되어 있어 인터넷이 끊긴 오프라인 웹·안드로이드 APK 환경에서도 수식이 선명하게 렌더링됩니다.',
          createdAt: now - 260_000,
        },
      ],
      blocks: [
        {
          id: 'blk_g1',
          type: 'callout',
          calloutEmoji: '👋',
          calloutTone: 'info',
          content: `<b>Sago Notes</b>에 오신 것을 환영합니다! 계정 로그인 없이 기기 내부에 100% 안전하게 저장되는 로컬 전용 올인원 노트 앱입니다. 파일 형식·권한·구글 자료 조사 탭 안내는 ${buildWikiLinkHtml(infoTitle)}노트에서 이어서 확인하세요. #SagoNotes`,
        },
        {
          id: 'blk_g2',
          type: 'heading2',
          content: '1. 실시간 마크다운 &amp; 슬래시(/) 빠른 입력',
        },
        {
          id: 'blk_g3',
          type: 'paragraph',
          content:
            '빈 줄에서 <code># </code>(대제목), <code>## </code>(중제목), <code>### </code>(소제목), <code>- </code>(글머리 기호), <code>1. </code>(번호 목록), <code>[] </code>(체크박스), <code>&gt; </code>(인용구), <code>```</code>(코드), <code>---</code>(구분선)을 입력하면 즉시 서식으로 바뀝니다.',
        },
        {
          id: 'blk_g4',
          type: 'bulletList',
          content:
            '어디서든 <code>/</code>를 입력하면 <b>표, 코드, 인용문, 토글, 콜아웃, 이미지, 실시간 음성 녹음, 파일 첨부, 각주, 수식(블록/인라인), 퀴즈, 가리기 영역</b>을 빠르게 삽입할 수 있으며 명령 입력 시 <code>/</code> 기호는 깔끔하게 사라집니다.',
        },
        {
          id: 'blk_g5',
          type: 'numberedList',
          content:
            '텍스트를 드래그해 선택하면 <b>플로팅 서식 툴바</b>가 나타나 굵게·기울임·색상·형광펜·가리기 테이프뿐만 아니라 <b>구글링</b> 버튼으로 바로 자료 조사를 시작할 수 있습니다.',
        },
        {
          id: 'blk_g6',
          type: 'numberedList',
          content: `본문 중간에 <code>/각주</code>를 넣어 학술·정리용 주석을 달 수 있습니다.${guideFn1} 번호를 클릭하면 하단 각주 설명으로 즉시 이동합니다.`,
        },
        {
          id: 'blk_g7',
          type: 'heading2',
          content: '2. 수식 입력 (블록 수식 &amp; 인라인 수식)',
        },
        {
          id: 'blk_g8',
          type: 'paragraph',
          content: `문장 안에 <code>/인라인수식</code>으로 ${inlineEuler} 같은 수식을 자연스럽게 삽입하거나,${guideFn2} 아래처럼 <code>/수식</code> 블록으로 독립 수식을 작성할 수 있습니다. 수식을 클릭하면 기호 버튼 팔레트와 함께 즉시 편집됩니다.`,
        },
        {
          id: 'blk_g9',
          type: 'math',
          content: '',
          mathLatex: '\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
        },
        {
          id: 'blk_g10',
          type: 'heading2',
          content: '3. 표·토글·인용구·코드 블록 예시',
        },
        {
          id: 'blk_g11',
          type: 'table',
          content: '',
          tableData: [
            ['입력 방식', '사용 예', '적용 결과'],
            ['마크다운', '# , - , 1. , [] , > ', '제목, 목록, 체크박스, 인용문 즉시 변환'],
            ['슬래시 메뉴', '/표, /수식, /각주, /음성', '원하는 블록 및 빠른 기호 즉시 삽입'],
            ['구글 자료 조사', '우측 구글 탭 / Ctrl+Shift+G', '구글 검색·학술 검색·요약 조회 및 노트에 1클릭 스크랩'],
            ['양방향 링크', '[[노트 제목]]', '노트 연결 + 백링크 + 그래프 뷰 반영'],
          ],
        },
        {
          id: 'blk_g12',
          type: 'quote',
          content: '“기록은 흘러가는 생각을 붙잡고, 연결은 흩어진 지식을 체계로 바꾼다.”',
        },
        {
          id: 'blk_g13',
          type: 'toggle',
          isOpen: false,
          content: '토글 접기/펼치기 예시 (클릭해서 세부 팁 보기)',
          toggleBody:
            '• 상단 태그 바의 <b>×</b> 버튼을 누르면 수동 태그뿐 아니라 본문에 입력된 <code>#해시태그</code>도 함께 깔끔하게 삭제됩니다.<br/>• 상단 <b>펜 필기</b> 버튼을 켜면 연필·샤프·볼펜·만년필·형광펜·자동 도형 보정·지우개(획/부분)·올가미 툴을 바로 사용할 수 있습니다.',
        },
        {
          id: 'blk_g14',
          type: 'code',
          language: 'typescript',
          content:
            '// Sago Notes 블록 에디터의 코드 블록 예시\nfunction greetSago(name: string): string {\n  return `Hello, ${name}! Ready to write, research & sketch.`;\n}',
        },
        {
          id: 'blk_g15',
          type: 'heading2',
          content: '4. 굿노트식 암기 도구 (가리기 테이프 &amp; 퀴즈 카드)',
        },
        {
          id: 'blk_g16',
          type: 'paragraph',
          content:
            '가려진 핵심어를 클릭(탭)하면 정답이 나타납니다: Sago Notes에서 여러 기기의 텍스트·필기·이미지를 하나로 묶어 보관하는 전용 파일 확장자는 <span class="sago-cloze" data-cloze-id="clz_g1" data-revealed="false">.sago</span>이며, 모바일과 태블릿에서 손가락 스크롤과 스타일러스 필기를 분리하는 기능은 <span class="sago-cloze" data-cloze-id="clz_g2" data-revealed="false">손가락 스크롤 / 펜 분리 모드</span>입니다.',
        },
        {
          id: 'blk_g17',
          type: 'quiz',
          content: '',
          quizQuestion: '다른 노트를 현재 문장에 연결하고 그래프 뷰에 선으로 이어주려면 어떤 기호를 입력해야 하나요?',
          quizAnswer:
            '대괄호 두 개([[)를 입력하면 기존 노트 자동완성 팝업이 열리며, 선택 시 양방향 링크와 백링크가 자동으로 생성됩니다.',
          quizRevealed: false,
          quizMastery: 'new',
        },
        {
          id: 'blk_g18',
          type: 'todo',
          checked: false,
          content: `연결된 ${buildWikiLinkHtml(infoTitle)}노트로 이동해 .sago 저장 폴더, 마이크 권한, 구글 자료 조사 탭 사용법 살펴보기`,
        },
      ],
    },
    {
      id: 'note_sago_info',
      title: infoTitle,
      icon: '⚙️',
      folderId: 'fld_sago_start',
      isPinned: false,
      canvasMode: 'overlay',
      paperStyle: 'dot',
      canvasHeight: 1180,
      manualTags: ['안내', '아키텍처'],
      tags: ['안내', '아키텍처', '로컬저장'],
      links: [guideTitle],
      createdAt: now - 250_000,
      updatedAt: now - 30_000,
      syncStatus: 'local',
      canvasClozes: [],
      strokes: [],
      footnotes: [
        {
          id: 'fn_info_1',
          content:
            '브라우저가 File System Access API를 지원하면 OS 저장 경로 선택 또는 지정 폴더 내 Sago Notes 하위 폴더를 중복 없이 한 번만 자동 생성해 저장합니다.',
          createdAt: now - 200_000,
        },
      ],
      blocks: [
        {
          id: 'blk_i1',
          type: 'timestamp',
          content: '',
          timestampValue: formatDateTimeStamp(new Date(now)),
        },
        {
          id: 'blk_i2',
          type: 'paragraph',
          content: `이 노트는 ${buildWikiLinkHtml(guideTitle)}와 양방향으로 연결된 보조 설명서입니다. 우측 패널의 <b>백링크</b>, <b>그래프 뷰</b>, <b>구글 조사</b> 탭을 함께 활용해 보세요. #로컬저장`,
        },
        {
          id: 'blk_i3',
          type: 'heading2',
          content: '1. 100% 로컬 전용 저장 &amp; 최소 권한 원칙',
        },
        {
          id: 'blk_i4',
          type: 'callout',
          calloutEmoji: '🔒',
          calloutTone: 'tip',
          content:
            '<b>로그인 없는 완전 로컬 아키텍처</b>: 외부 계정 로그인이나 클라우드 전송 없이 모든 노트·수식·각주·벡터 필기·이미지·음성 파일이 기기 내부 IndexedDB(Dexie.js)에 즉시 저장됩니다. 권한 역시 음성 녹음용 <b>마이크 권한</b>과 로컬 데이터 보호용 <b>영구 저장소 권한</b> 등 꼭 필요한 항목만 요청합니다.',
        },
        {
          id: 'blk_i5',
          type: 'heading2',
          content: '2. 독자 패키지 포맷 (.sago) 및 폴더 저장',
        },
        {
          id: 'blk_i6',
          type: 'bulletList',
          content: '<code>document.json</code>: 노트 메타데이터, 블록, 각주, 수식, 퀴즈 및 가리기 영역 데이터를 저장합니다.',
        },
        {
          id: 'blk_i7',
          type: 'bulletList',
          content: '<code>canvas.json</code>: 6종 펜의 벡터 획(색상, 굵기, <code>[x, y, pressure]</code> 좌표, 보정 도형)을 무손실로 저장합니다.',
        },
        {
          id: 'blk_i8',
          type: 'bulletList',
          content: `<code>assets/</code>: 첨부한 이미지, 실시간 음성 녹음(<code>.webm</code>), 일반 파일 원본 바이너리를 함께 압축합니다. 상단의 <b>내보내기(.sago)</b>를 누르면 경로를 직접 선택하거나 앱이 <code>Sago Notes</code> 폴더를 자동 생성(이미 존재하면 재사용)해 저장합니다.${infoFn1}`,
        },
        {
          id: 'blk_i9',
          type: 'heading2',
          content: '3. 구글 자료 조사 탭 &amp; 기기별 단축키',
        },
        {
          id: 'blk_i10',
          type: 'paragraph',
          content:
            '우측 패널의 <b>구글</b> 탭(또는 상단 <b>구글 조사</b> 버튼, <code>Ctrl+Shift+G</code>)을 열면 Google 일반 검색, 학술(Scholar), 이미지, 뉴스, PDF, 위키백과로 즉시 구글링하고, 요약 자료·링크·출처를 현재 노트에 인용구·북마크·각주로 바로 스크랩할 수 있습니다.',
        },
        {
          id: 'blk_i11',
          type: 'table',
          content: '',
          tableData: [
            ['구분', '적용 조건 / 단축키', '주요 특징'],
            ['PC 데스크톱', '1024px 이상', '좌측 폴더·태그 + 중앙 에디터 + 우측 백링크·그래프·목차·구글 3단 분할'],
            ['태블릿 모드', '768px ~ 1023px', '드로어 사이드바 + 이동 가능한 플로팅 펜 툴바 + 손가락/펜 분리'],
            ['모바일 모드', '767px 이하', '하단 4탭 네비게이션 + 키보드 상단 퀵 입력바 (APK/PWA 호환)'],
            ['통합 검색', 'Ctrl / Cmd + K', '노트 제목·본문·수식·각주·#태그 실시간 검색'],
            ['구글 자료 조사', 'Ctrl / Cmd + Shift + G', '구글 검색·학술 자료 조사 탭 즉시 열기'],
            ['즉시 저장', 'Ctrl / Cmd + S', '로컬 IndexedDB 즉시 저장 확인'],
          ],
        },
        {
          id: 'blk_i12',
          type: 'paragraph',
          content: `기본 사용법과 실습 예제로 돌아가기: ${buildWikiLinkHtml(guideTitle)}`,
        },
      ],
    },
  ];

  return { folders, notes };
}
