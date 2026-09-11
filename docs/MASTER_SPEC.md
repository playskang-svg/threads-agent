# Threads AI 자동화 에이전트 개발 지시서

## 1. 프로젝트 목표

Firebase 기반의 **Threads 다계정 콘텐츠 자동 발행 에이전트**를 구축한다.

초기에는 개인 운영용 내부 도구로 사용하지만, 향후 여러 사용자에게 제공할 수 있는 SaaS 구조로 확장 가능하도록 설계한다.

핵심 목표:

- Threads 공식 API 기반 자동 발행
- 여러 Threads 계정 관리가 가능한 구조
- AI 콘텐츠 자동 생성
- 예약 발행 및 스케줄 관리
- 웹사이트 콘텐츠와 자연스러운 링크 연결
- Firebase 기반 인증/DB/백엔드
- GitHub 기반 코드 관리
- GitHub Actions 기반 예약 실행
- 웹 대시보드에서 전체 에이전트 상태 확인
- 향후 20~100개 이상의 계정/에이전트로 확장 가능한 구조

---

## 2. 기본 기술 스택

가능하면 다음 구성을 우선 사용한다.

- Frontend: Next.js + TypeScript
- UI: Tailwind CSS
- Backend/Database: Firebase
- Authentication: Firebase Authentication
- Database: Cloud Firestore
- 필요 시 Backend Logic: Cloud Functions 또는 적절한 Firebase 서버 환경
- CLI: Firebase CLI
- Repository: GitHub
- Scheduler: GitHub Actions
- Threads Publishing: Meta Threads 공식 API
- AI Provider: 특정 모델에 강하게 종속되지 않도록 Provider Adapter 구조
- Deployment: Firebase Hosting 또는 Firebase App Hosting 중 프로젝트 구조에 적합한 방식 선택

Firebase CLI를 적극적으로 사용하여 초기 프로젝트 연결, 설정, 배포 구성을 자동화한다.

---

## 3. 중요한 개발 원칙

### 공식 API 우선

Threads 자동화는 반드시 Meta가 공식적으로 제공하는 Threads API 범위에서 구현한다.

비공식 브라우저 자동화, 로그인 우회, CAPTCHA 우회, 계정 제한 회피를 위한 기법은 사용하지 않는다.

API 제한이나 정책상 구현할 수 없는 기능이 발견되면 임의로 우회하지 말고 해당 기능을 비활성화하고 이유를 문서화한다.

### Secrets 관리

다음 정보는 절대로 GitHub 저장소나 프론트엔드 코드에 직접 저장하지 않는다.

- Threads Access Token
- Meta App Secret
- Firebase Admin Credentials
- AI API Keys
- 기타 비밀키

GitHub Actions에서 필요한 값은 GitHub Secrets를 사용한다.

Firebase 서버 환경에서 필요한 비밀정보는 적절한 Firebase/Google Cloud Secret 관리 방식을 사용한다.

---

## 4. 전체 시스템 구조

기본 흐름:

웹 대시보드  
→ Firebase Authentication  
→ Firestore  
→ 콘텐츠 생성 에이전트  
→ 게시 Queue  
→ GitHub Actions Scheduler  
→ Threads 공식 API  
→ 게시 결과 저장  
→ Dashboard 표시

대시보드는 시스템의 관제센터 역할을 한다.

---

## 5. Firestore 데이터 구조

확장성을 고려하여 최소 다음 개념을 분리한다.

### accounts

Threads 계정 정보

예시 필드:

- id
- displayName
- threadsUserId
- status
- enabled
- topicCategories
- tone
- dailyPostLimit
- timezone
- createdAt
- updatedAt

민감한 Access Token 자체를 일반 Firestore 문서에 평문으로 저장하지 않는다.

### contentSources

콘텐츠 출처 관리

예:

- 웹사이트
- 카테고리
- RSS
- 직접 입력한 아이디어
- 기존 게시글
- 향후 외부 데이터 소스

필드 예:

- sourceType
- siteName
- url
- category
- enabled
- priority

### posts

생성된 Threads 콘텐츠

필드 예:

- accountId
- topic
- body
- link
- linkIncluded
- status
- scheduledAt
- publishedAt
- threadsPostId
- retryCount
- errorMessage
- createdAt

상태 예:

- draft
- approved
- queued
- publishing
- published
- failed
- cancelled

### agentRuns

에이전트 실행 기록

- agentType
- accountId
- startedAt
- completedAt
- status
- generatedCount
- publishedCount
- error

### settings

시스템 공통 설정

- 기본 발행 정책
- 콘텐츠 생성 규칙
- 링크 정책
- AI Provider 설정
- 기타 운영 설정

---

## 6. AI 콘텐츠 생성 에이전트

에이전트는 지정된 사이트 또는 주제에서 Threads에 적합한 콘텐츠 아이디어를 만든다.

기본 생성 흐름:

콘텐츠 소스  
→ 핵심 주제 추출  
→ Threads용 아이디어 생성  
→ Hook 생성  
→ 본문 생성  
→ 링크 필요 여부 판단  
→ 게시 Queue 저장

콘텐츠는 단순히 웹사이트 글을 복사해서는 안 된다.

Threads 환경에 맞게 짧고 자연스럽게 재구성한다.

---

## 7. 링크 삽입 정책

모든 게시물에 링크를 강제로 삽입하지 않는다.

링크는 해당 Threads 콘텐츠와 실제로 관련성이 높은 경우에만 사용한다.

에이전트가 다음을 판단하도록 설계한다.

- 링크가 사용자에게 추가 정보를 제공하는가?
- 게시물 내용과 목적지가 직접 관련되어 있는가?
- 동일 URL이 지나치게 반복되고 있지 않은가?
- 최근 게시물들이 링크 위주로 구성되어 있지 않은가?

링크 없는 정보성 콘텐츠도 충분히 생성한다.

관리자가 대시보드에서 링크 정책을 변경할 수 있도록 한다.

특정 비율을 플랫폼의 '안전 기준'이라고 하드코딩하지 않는다.

---

## 8. 콘텐츠 중복 방지

다음 항목을 검사한다.

- 동일 문장 반복
- 유사 Hook 반복
- 동일 URL 연속 사용
- 동일 주제 과도한 반복
- 동일 CTA 반복

최근 게시물을 조회하여 지나치게 유사하면 다시 생성한다.

향후 필요하면 Embedding 기반 유사도 검사도 추가할 수 있도록 구조를 분리한다.

---

## 9. 예약 발행

게시물에는 scheduledAt 값을 저장한다.

GitHub Actions가 일정 간격으로 실행되어 현재 발행 가능한 Queue를 확인한다.

예:

GitHub Actions  
→ Firebase에서 due posts 조회  
→ Threads API 호출  
→ 성공 여부 확인  
→ Firestore 업데이트

GitHub Actions의 cron 자체를 계정별 예약시간의 유일한 저장소로 사용하지 않는다.

실제 게시 예약시간은 Firestore에 저장하고 Actions는 Queue Worker 역할을 하게 한다.

---

## 10. 실패 처리

게시 실패 시:

1. 오류 저장
2. retryCount 증가
3. 재시도 가능한 오류인지 판단
4. 일정 횟수 이상 실패하면 자동 재시도 중단
5. Dashboard에 경고 표시

무한 재시도를 금지한다.

API Rate Limit 오류는 별도로 처리한다.

---

## 11. Dashboard

초기 Dashboard는 화려한 디자인보다 운영 효율을 우선한다.

### Overview

표시:

- 등록 계정 수
- 활성 에이전트
- 오늘 생성된 콘텐츠
- 오늘 발행
- 예약 게시물
- 실패 게시물
- 최근 Agent Run

### Accounts

계정별:

- ON/OFF
- 주제
- 콘텐츠 소스
- Tone
- 하루 발행 상한
- 링크 정책
- 최근 게시
- 상태

### Content Queue

- Draft
- Scheduled
- Published
- Failed

필터 기능을 제공한다.

### Agent Activity

현재 또는 최근 에이전트 작업을 확인할 수 있게 한다.

예:

`21:05 여행 콘텐츠 아이디어 생성`

`21:06 Threads 글 생성 완료`

`21:10 게시 Queue 등록`

`21:30 Threads 발행 성공`

---

## 12. 다계정 확장

처음에는 계정 1개로 실제 동작을 검증한다.

그러나 데이터 모델과 코드 구조는 처음부터 다계정 구조로 만든다.

계정별로 다음 설정을 독립적으로 변경할 수 있어야 한다.

- 콘텐츠 주제
- 사이트
- Tone
- 발행량
- 링크 정책
- 스케줄
- 에이전트 ON/OFF

향후 20개 → 50개 → 100개 수준으로 늘어나도 전체 시스템을 다시 작성하지 않도록 한다.

단, Meta API의 실제 앱/계정별 제한과 정책은 구현 시 공식 문서를 기준으로 확인한다.

---

## 13. 향후 확장

현재 버전에서는 Threads에 집중한다.

하지만 이후 다음 채널을 연결할 수 있도록 publishing layer를 분리한다.

예:

`publishers/threads`

향후:

`publishers/youtube`

`publishers/instagram`

`publishers/blog`

같은 방식으로 확장할 수 있도록 한다.

---

## 14. 향후 Shorts 에이전트

현재 개발 범위에 Shorts 자동 생성 기능을 억지로 포함하지 않는다.

다만 향후 다음 파이프라인을 연결할 수 있도록 확장성을 확보한다.

웹사이트 콘텐츠  
→ AI 주제 선정  
→ 15~30초 Script  
→ AI Voice  
→ 이미지/영상 Asset  
→ 자막  
→ 영상 Rendering  
→ 검수/Queue  
→ 공식 플랫폼 API를 통한 게시

Threads와 Shorts가 동일한 contentSources를 공유할 수 있도록 설계한다.

---

## 15. 개발 진행 순서

한 번에 모든 코드를 생성하지 말고 아래 순서대로 진행한다.

### Phase 1 — 환경 확인

먼저 현재 개발 환경을 검사한다.

확인:

- Node.js
- npm/pnpm
- Firebase CLI
- Git
- GitHub CLI 사용 가능 여부
- 현재 Firebase 로그인 상태
- 현재 GitHub 로그인 상태

없는 도구가 있으면 설치 방법 또는 설치 명령을 제시한다.

### Phase 2 — 프로젝트 생성

- Next.js + TypeScript
- Firebase SDK
- Firebase CLI 연결
- 환경변수 구조
- 기본 폴더 구조

### Phase 3 — Firebase

- Firebase 프로젝트 연결
- Authentication
- Firestore
- 필요한 Security Rules
- Hosting/App Hosting 결정
- 로컬 Emulator 사용 가능하면 개발 환경 구성

### Phase 4 — Dashboard

먼저 Mock Data로 Dashboard UI를 완성한다.

### Phase 5 — Firestore 연결

Mock Data를 실제 Firestore 데이터로 교체한다.

### Phase 6 — Threads API

계정 1개로 테스트한다.

테스트 발행 기능을 별도로 만들어 실제 게시 성공 여부를 검증한다.

### Phase 7 — Queue

예약 콘텐츠 생성 및 게시 Queue를 구현한다.

### Phase 8 — GitHub Actions

Scheduler/Worker를 연결한다.

### Phase 9 — AI Agent

AI 콘텐츠 생성 기능을 추가한다.

### Phase 10 — 다계정

계정 추가 구조를 활성화한다.

### Phase 11 — 운영 안정화

- Logging
- Retry
- Error handling
- Rate limit handling
- Duplicate prevention
- Security review

---

## 16. GitHub

프로젝트를 Git repository로 초기화한다.

적절한 `.gitignore`를 반드시 생성한다.

다음은 커밋하지 않는다.

- `.env`
- `.env.local`
- service account JSON
- access token
- API secret

GitHub 연결 권한이 확보되어 있다면 Repository 생성/연결과 초기 Push까지 진행한다.

권한이 없거나 로그인이 필요하면 정확히 필요한 사용자 작업만 요청한다.

---

## 17. Firebase CLI 작업 방식

가능한 설정 작업은 Firebase CLI를 사용한다.

단, 위험하거나 되돌리기 어려운 작업은 실행 전에 설명한다.

Firebase 프로젝트가 이미 존재하는 경우 새로운 프로젝트를 임의로 만들지 말고 먼저 현재 프로젝트 목록과 연결 상태를 확인한다.

프로덕션 데이터를 삭제하거나 기존 Firebase 리소스를 임의로 변경하지 않는다.

---

## 18. 완료 기준

MVP 완료 조건:

1. Dashboard 로그인 가능
2. Threads 계정 최소 1개 등록/연결
3. 콘텐츠 소스 등록 가능
4. AI Threads 글 생성 가능
5. 예약 Queue 저장 가능
6. Scheduler가 Queue를 읽을 수 있음
7. 공식 Threads API를 통해 실제 테스트 게시 성공
8. 성공/실패 결과 Firestore 기록
9. Dashboard에서 게시 상태 확인 가능
10. Agent ON/OFF 가능
11. GitHub에 정상 Push
12. 배포된 Dashboard 접근 가능

---

## 19. 에이전트에게 주는 최종 실행 명령

이 문서를 프로젝트의 MASTER SPEC으로 사용한다.

먼저 코딩하지 말고 현재 개발 환경, Firebase CLI 상태, Git/GitHub 상태와 기존 프로젝트 파일을 검사한다.

검사 후 기존 파일을 파괴하지 않는 방식으로 프로젝트 구조를 제안하고 즉시 Phase 1부터 진행한다.

각 Phase가 끝날 때마다:

- 완료한 작업
- 생성/수정한 파일
- 실행한 주요 명령
- 테스트 결과
- 다음 Phase

를 간단히 기록한다.

사소한 구현 선택은 스스로 판단하여 진행한다.

보안, 외부 서비스 인증, 결제, 기존 리소스 삭제, 프로덕션 데이터 변경처럼 사용자의 승인이 필요한 작업에서만 중단하고 확인한다.

최종 목표는 설명용 데모가 아니라 **실제로 운영 가능한 Threads 자동화 MVP**이다.
