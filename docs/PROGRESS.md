# 실행 기록 — 2026-09-11

## Phase 1 환경

macOS 로컬에서 실행. Node 24.18.0, npm 11.16.0, Git 2.50.1, gh 2.98.0, Firebase CLI 15.29.0 확인. GitHub playskang-svg 인증 정상. Firebase projects:list는 prophet-bae4a / prophot-51e54 / travelpromotion을 반환했다. 최초 샌드박스 권한 오류 후 정상 권한으로 재확인했다. 기존 newsiteplan에 다수 미커밋 변경이 있어 해당 소스를 수정하지 않고 threads-agent를 별도 초기화했다. 새 저장소에는 pull할 원격이 아직 없어 기존 원격을 검색한 뒤 초기화했다.

Java 21이 없어 brew install openjdk@21로 설치했다. 사용자의 브라우저 창을 활성화하지 않고 Playwright Chromium을 headless로 실행했다.

## Phase 2 프로젝트

Next.js 16.3.4 + TypeScript + Tailwind 4. Next 로컬 문서의 정적 export/Client Component 지침 확인. app/, lib/, functions/, scripts/, docs/, .github/ 분리. 최종 서버 SDK Firebase Admin 14.4.0 / Functions 7.3.2. Firebase Hosting(out) + Functions(서울) 구성.

## Phase 3 Firebase

firebase.json, Firestore rules/indexes, Auth/Firestore/Functions/Hosting emulator 설정 완료. 실프로젝트 연결은 사용자 대상 선택 대기. 기존 DB/rules/Auth는 변경하지 않았다. Secret Manager와 운영자 custom claim 구조 구현.

## Phase 4 Dashboard

운영 현황, 계정 관리, 콘텐츠 소스, 콘텐츠 큐, 실행 기록, 운영 설정 구현. 예시 데이터는 로그인 화면의 명시적 진입점에서만 사용. 예시임을 화면에 표시하고 실제 쓰기 작업은 차단.

## Phase 5 Firestore

실시간 읽기와 API를 통한 쓰기 연결 완료. Auth emulator에서 로그인 후 실제 HTTP로 계정/소스/초안 저장 → 승인 → 예약 성공. 비인증 요청과 Scheduler 무인증 요청 차단.

## Phase 6 Threads

공식 API 프로필, quota, 컨테이너 생성/상태, 발행, 실제 게시 조회 adapter 구현. 암호화 토큰 연결 화면과 승인 글 테스트 발행 기능 구현. 기존 자격증명 원본과 Agent/threads/.env의 Threads 토큰 값은 비어 있어 실계정 연결/공개 발행 미실시. API 호출 대역으로 동작 확인한 것을 실제 게시 성공으로 간주하지 않는다.

## Phase 7 Queue

상태 전이, 예약시간, lease, 계정별 일일 시도 예산, 승인 필수, OFF 제어, 제한 재시도, 불확실 결과 수동 검증 구현. 두 worker 동시 실행에서 publish 호출 1회 확인. 응답 불확실 시 재시도 차단 확인.

## Phase 8 GitHub Actions

검증 및 10분 Queue Worker workflow 작성. SCHEDULER_ENABLED=true일 때만 예약 작업 실행. 실제 WORKER_URL/SCHEDULER_KEY 및 스케줄 활성화는 라이브 검증 후 설정한다. 초기 저장소는 private로 생성/Push한다.

## Phase 9 AI

Gemini/OpenAI provider adapter, 소스 수집, 중복/Hook/CTA/주제/링크 정책, 생성 잠금과 최대 3회 시도 구현. 계정별 정기 생성 간격 지원. 대역 AI 응답이 draft로만 저장되는 것을 emulator에서 검증. 실제 AI 키/모델은 미설정이라 실제 모델 생성 미실시.

## Phase 10 다계정

UID 테넌트 아래 계정별 토큰·소스·주제·말투·예산·시간대·링크 정책·생성 간격 분리. 다른 테넌트 접근을 rules 및 API에서 차단. 20~100개 계정 실제 부하 검증은 미실시.

## Phase 11 검증

- npm run typecheck: 통과
- npm --prefix functions run build: 통과
- npm run build: 정적 export 성공
- Firebase auth/firestore/functions emulators:exec: 테스트 12/12 통과, skip 0
- HTTP 통합: 로그인, 권한, 소스/계정/초안, 승인, 예약, Scheduler 인증 통과
- Playwright: 1440px/390px, 메뉴 6개, 계정 모달, 가로 넘침 없음, pageerror 0
- 최종 화면: docs/screenshots/, 결과: docs/ui-test-results.json
- npm audit --omit=dev: web 0건. Functions high/critical 0, moderate 2건(uuid 및 이를 사용하는 gaxios 의존 경로). 호환 업데이트를 적용했으나 @google-cloud/storage 하위 gaxios 6 경로가 남았다. 현재 설치 코드의 gaxios는 uuid.v4()를 사용한다. 해당 감사 결과를 숨기거나 전체 취약점 0이라고 보고하지 않는다.

## 다음 실행 조건

1. Firebase 전용 프로젝트 생성 또는 사용할 기존 ID 지정. 기존 프로젝트 rules 덮어쓰기는 별도 영향 검토 필요.
2. Functions 사용을 위한 Blaze 결제 연결 승인/준비.
3. Firebase 운영자 계정과 operator claim.
4. AI 제공자/모델/API 키, Threads 공식 API 토큰 입력.
5. 비공개 GitHub 코드 확인 → Firebase CLI 배포 → 실제 로그인/저장 → 승인된 테스트 글 공개 → Threads permalink/Firestore/실행 기록 확인.
6. 성공 검증 후 Scheduler 활성화.

MVP의 로컬 구현은 준비되었으나, 명세의 실제 게시 및 배포 완료 기준은 아직 충족하지 않았다.

## 후속 변경 — 대시보드 바로 진입

사용자 요청으로 기존 Firebase 주소 https://threads-desk-adbles.web.app/ 를 유지하고 비로그인 방문자에게 대시보드를 바로 연다. 예시 데이터 표시 및 실제 API의 인증은 유지한다. 별도 도메인/DNS 변경은 하지 않는다. 반복 배포를 위해 firebase.dashboard.json과 .firebaserc를 저장소에 추가했다.
