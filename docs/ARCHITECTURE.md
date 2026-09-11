# Threads Desk — 아키텍처

Next.js App Router 정적 내보내기 → Firebase Hosting. Firebase Auth 이메일 로그인 → 운영자 custom claim → Firestore 실시간 읽기. 모든 쓰기는 ID 토큰을 검증하는 Cloud Functions API를 통한다. 비승인 사용자와 다른 테넌트 접근은 차단한다.

## 데이터

`tenants/{uid}` 아래 accounts, contentSources, posts, agentRuns, settings를 분리했다. credentials, locks, budgets는 서버만 접근한다. 숫자 타임스탬프는 UTC epoch milliseconds이며 UI는 기기 시간대, 일일 예산은 계정 IANA 시간대를 따른다.

계정 토큰은 AES-256-GCM으로 암호화한다. UID/계정 ID를 AAD로 연결하고, 암호화 키는 Secret Manager에 보관한다. 키를 덮어쓰면 기존 토큰을 읽지 못하므로 키 교체 시 이전 키로 복호화 후 재암호화하는 별도 이관이 필요하다. 인증 오류 시 계정 OFF 및 재연결을 요구한다. 초기 MVP는 수동으로 발급한 공식 API 토큰을 연결하며, SaaS OAuth 앱 심사/권한 동의 UI와 자동 토큰 갱신은 후속 작업이다.

## 생성과 검수

Gemini와 OpenAI API는 AIProvider 인터페이스로 분리한다. 소스는 아이디어, HTTPS 웹 페이지, RSS를 지원한다. 내부 IP를 차단하고 DNS 결과를 연결에 고정하며, 리디렉션마다 검증하고 크기·시간을 제한한다. 입력은 프롬프트 내 비신뢰 자료로 표시한다.

한 계정에서 생성은 직렬화한다. 최대 3회 생성 후 중복/Hook/CTA/주제/링크 정책을 통과한 글만 draft로 저장한다. 의미 기반 사실 검증은 사람이 수행한다. 링크가 도움이 된다는 AI 판단이 있어야 소스 URL을 제안하며 최종 검수자가 관련성을 확인한다. 공통 정책과 계정 정책 중 더 엄격한 조건을 적용한다. 생성 자동화는 계정별 간격으로 실행하되 반드시 초안으로 저장한다.

## 예약과 발행

`draft → approved → queued → publishing → published` 또는 `failed/cancelled`. 수정 시 승인을 무효화하고 draft로 되돌린다. queued 글은 취소 후 새 초안으로 수정한다. 일정은 Firestore가 원본이고 GitHub cron은 10분마다 due queue를 읽는다. GitHub cron 지연 때문에 정시 발행을 보장하지 않는다.

Worker 전역 lease + 계정별 lease + 게시물 상태 전이를 Firestore transaction으로 처리한다. 계정별 일일 **발행 시도** 상한은 성공 건수보다 보수적이다. Meta 발행 quota는 공식 API 응답을 조회하고 숫자를 하드코딩하지 않는다.

컨테이너 생성 ID를 먼저 저장하고, 공개 발행 호출 직전에 publishAttemptedAt을 기록한다. 발행 요청 뒤 응답이 불확실하면 자동 재시도를 차단하고 사람이 실제 게시물 ID를 입력해 본문·계정 소유권을 확인한다. Threads API와 Firestore 사이 분산 transaction이 없으므로 exactly-once 보장이 아니라 중복 위험을 줄이는 보수적 처리다. 실제로 게시되지 않은 불확실 결과를 다시 발행하려면 운영자가 Threads에서 확인 후 새 초안을 만들어야 한다.

401/403은 재연결, rate limit은 1시간 대기, 일시 오류는 지수 지연, 최대 실패 3회 이후 중단한다. 컨테이너 미준비 상태도 제한된 재시도로 처리한다. Worker는 시간 제한 안에서 처리하고 남은 작업은 다음 tick으로 넘긴다. 활성 테넌트 최대 100개, tick당 테넌트의 due 글 최대 20개를 조회한다. 계정 20~100개 운영을 위한 데이터 구조이나 해당 부하에서의 성능 검증은 미실시다. 다수 테넌트 상용화 시 공정한 큐 분배/페이지네이션/관측성을 추가해야 한다.

## 배포 경계

Firebase Hosting만 정적 파일을 제공한다. `/api/**`는 서울 리전의 `api` Function으로 rewrite한다. Cloudflare 배포는 사용하지 않는다. GitHub에는 코드와 검증/스케줄 워크플로를 저장하고 Firebase CLI로 배포한다. 스케줄은 SCHEDULER_ENABLED가 true일 때만 동작한다. AI 키/토큰을 넣기 전 자동화는 OFF다.

## 공식 근거

- Firebase CLI: https://firebase.google.com/docs/cli
- Hosting rewrites: https://firebase.google.com/docs/hosting/full-config
- Functions secrets: https://firebase.google.com/docs/functions/config-env
- Emulator: https://firebase.google.com/docs/emulator-suite/connect_firestore
- Meta 공식 Threads API 컬렉션: https://www.postman.com/meta/threads/documentation/dht3nzz/threads-api
- Meta quota: https://www.postman.com/meta/threads/request/7evieur/retrieve-publishing-quota-limit
- Gemini generateContent: https://ai.google.dev/api/generate-content

2026-09-11 확인. Meta 개발자 문서는 429로 일부 조회 제한이 있어 Meta 공식 Postman 컬렉션을 함께 사용했다.

- OpenAI Chat API: https://developers.openai.com/api/reference/resources/chat
