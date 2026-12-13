# Sago Notes (사고전서)

100% 로컬 우선(Local-First) 올인원 지식·필기·PDF 학습 통합 노트 앱입니다.  
PC 웹 브라우저(PWA)와 안드로이드 태블릿·모바일(APK) 환경 모두에서 오프라인으로 즉시 실행됩니다.

## 바로 사용하기

- **웹앱(PWA) 바로 열기 (HTTPS · 오프라인 설치 지원)**: https://danining.github.io/sago-notes/
- **정식 서명 Android APK 다운로드**: https://github.com/Danining/sago-notes/releases/latest

## 핵심 기능

- **기기별 적응형 UI**: PC 3단 분할 + 듀얼 노트 분할 화면(Split View) / 태블릿 S펜 플로팅 툴바 / 모바일 한 손 하단 탭 + 키보드 고정 퀵 툴바
- **독자 패키지 양식 (`.sago` / `.sagobackup`)**: 텍스트·벡터 필기·이미지·PDF·음성 녹음을 ZIP 컨테이너로 무손실 저장/복원 + Obsidian 호환 마크다운 내보내기
- **고성능 2-레이어 벡터 필기**: 6종 펜(연필·샤프·볼펜·만년필·형광펜·자동 도형 보정), 펜 즐겨찾기 프리셋(6슬롯), 확대 필기 창(2.2x Zoom Box), 올가미, S펜 측면 지우개, 손가락 스크롤/펜 분리, 본문 고정 인라인 그림판(`/그림판`)
- **PDF 교재 주석 & 내보내기**: 2-레이어 PDF 필기·페이지별 Undo/Redo·본문 텍스트 검색/복사·페이지 점프·핀치 줌·주석 합성 PDF 내보내기
- **하이브리드 학습 에디터**: 실시간 마크다운, 슬래시(`/`) 커맨드(각주·KaTeX 수식·표 엑셀 붙여넣기·학습 템플릿 4종), 가리기 테이프·퀴즈 블록·SM-2 오늘의 복습·집중 포모도로 타이머
- **지식 그래프 & 초성 검색**: `[[위키링크]]` 자동완성 및 제목 변경 시 자동 리팩터링, 백링크, 에너지 절약형 인터랙티브 지식 그래프, 한글 초성 통합 검색(`Ctrl+K`), 노트 내 찾기/바꾸기(`Ctrl+F`/`Ctrl+H`)
- **강력한 로컬 프라이버시**: 외부 로그인 없음, 최소 권한(마이크만), Web Crypto AES-GCM 256비트 노트·첨부 미디어 암호화, 로컬 스냅샷 버전 기록

## 로컬 개발 및 빌드

```bash
npm ci
npm run dev       # 로컬 개발 서버
npm run test      # Vitest 단위 테스트 (18 tests)
npm run lint      # Oxlint 정적 분석
npm run build     # 프로덕션 PWA 빌드 (dist/)
npm run cap:sync  # 웹 빌드 + Capacitor Android 동기화
```
