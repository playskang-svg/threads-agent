# Threads Desk

Firebase 기반 Threads 다계정 운영실. Next.js 대시보드에서 콘텐츠 소스를 등록하고 AI 초안을 검수한 다음 예약 발행한다.

**대시보드 주소:** https://threads-desk-adbles.web.app/ — 로그인 없이 바로 열립니다. 별도 도메인을 연결하지 않습니다. 현재 공개 화면은 예시 데이터이며, 실제 로그인·AI 생성·Threads 발행에는 서버와 API 키 연결이 남아 있습니다.

화면만 배포할 때는 `firebase deploy --only hosting --config firebase.dashboard.json --project threads-desk-adbles`를 사용합니다. 전체 서버 배포 설정은 `firebase.json`에 분리되어 있습니다.

- 소스: `/Users/sgk/dev/threads-agent`
- 원본 명세: [docs/MASTER_SPEC.md](docs/MASTER_SPEC.md)
- 설계와 제약: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 단계별 증거: [docs/PROGRESS.md](docs/PROGRESS.md)
- 데스크톱/모바일 화면: [docs/screenshots](docs/screenshots)

## 로컬 실행

Node.js 22 이상, Firebase CLI 15.29.0, Java 21이 필요하다. Mac에는 Node 24.18.0 및 Java 21을 확인했다. Cloud Functions 런타임과 CI는 Node 22다.

```bash
npm ci
npm ci --prefix functions
npm run check
npm run dev
```

http://localhost:3100 에서 대시보드가 바로 열린다. Firebase 설정이 없으면 예시 데이터가 표시되며 실제 쓰기 작업은 차단된다.

```bash
PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH" firebase emulators:exec --project demo-threads-agent --only firestore 'npm test'
PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH" firebase emulators:exec --project demo-threads-agent --only auth,firestore,functions 'node scripts/emulator-http-test.mjs'
```

로컬 Functions에는 `functions/.secret.local`에 **테스트 전용** AI_API_KEY, THREADS_ENCRYPTION_KEY(32바이트 base64), SCHEDULER_KEY를 둔다. 이 파일은 git에서 제외된다. 실제 키를 넣지 않는다. 웹 환경변수 예시는 `docs/environment.example`을 참고한다.

## Firebase 연결

1. `firebase projects:list`로 기존 프로젝트를 확인한다. 기존 프로젝트에 rules를 배포하면 기존 데이터 접근이 바뀌므로 전용 새 프로젝트 권장. 새 프로젝트 생성 또는 기존 리소스 변경은 대상 선택 후 진행한다.
2. 전용 프로젝트가 결정되면 아래 명령을 사용한다. PROJECT_ID는 실제 승인한 ID로 설정한다.

```bash
firebase projects:create "$PROJECT_ID" --display-name "Threads Desk"
firebase apps:create WEB "Threads Desk" --project "$PROJECT_ID"
firebase firestore:databases:create '(default)' --location asia-northeast3 --project "$PROJECT_ID"
```

기존 프로젝트를 선택했다면 projects:create를 실행하지 않는다. Firestore가 이미 있으면 databases:create도 생략한다. CLI가 출력한 web app ID로 `firebase apps:sdkconfig WEB "$APP_ID" --project "$PROJECT_ID"`를 조회하고 `docs/environment.example`의 공개 웹 설정을 `.env.local`에 작성한다. `.firebaserc`의 `projects.default`를 해당 ID로 설정한다.

3. Firebase Authentication에서 이메일/비밀번호 로그인을 활성화하고 운영자 계정을 만든다. 인증된 ADC 환경에서 `GOOGLE_CLOUD_PROJECT="$PROJECT_ID" node scripts/grant-operator.mjs <운영자 이메일>`로 operator claim을 부여한다. 서비스 계정 JSON을 저장소에 넣지 않는다. 임의의 첫 로그인 사용자에게 운영 권한을 주는 경로는 없다.
4. Functions 배포에는 Blaze 요금제와 결제 계정 연결이 필요하다. 결제 연결은 사용자가 승인한 경우에만 한다.
5. 아래 Secret Manager 값을 설정한다. CLI 프롬프트나 표준입력을 사용하고 값을 명령 인수·채팅·로그에 쓰지 않는다.

```bash
firebase functions:secrets:set THREADS_ENCRYPTION_KEY --project "$PROJECT_ID"
firebase functions:secrets:set AI_API_KEY --project "$PROJECT_ID"
firebase functions:secrets:set SCHEDULER_KEY --project "$PROJECT_ID"
```

THREADS_ENCRYPTION_KEY는 32바이트 난수의 base64 문자열이다. 이미 설정된 키를 임의로 재생성하지 않는다. AI 제공자는 `functions/.env.<project-id>`에서 AI_PROVIDER=gemini 또는 openai, AI_MODEL=<사용 가능한 모델 ID>로 지정한다. 비밀키는 이 파일 대신 Secret Manager를 사용한다. API 키의 제공자와 모델을 일치시킨다.

## 검증 및 배포

작업한 변경을 검증·커밋·push한 clean main만 배포한다. 기존 원격 저장소에서는 작업 브랜치 → PR → merge를 거친다.

```bash
node scripts/deploy.mjs "$PROJECT_ID"
```

배포 스크립트는 원격 main 동기화, 브랜치/dirty 상태 및 프로젝트 ID 확인, 빌드·테스트, Firebase 배포와 `/api/health` 응답을 검사한다. 이후 실제 로그인과 계정/소스 저장을 확인한다. UI 빌드만 성공했다고 연결 완료로 판단하지 않는다.

## 첫 계정 운영

1. 콘텐츠 소스에 아이디어 또는 사이트/RSS를 저장한다.
2. 계정을 추가하고 주제·말투·소스를 연결한다.
3. 계정 연결에서 Meta 공식 Threads 토큰을 입력한다. `threads_basic`, `threads_content_publish` 권한 필요. 프로필 조회가 성공해야 연결됨이 표시된다.
4. AI 초안을 생성하고 본문·사실·링크 관련성을 검수한다.
5. 본문을 승인한 뒤 ‘테스트 발행’을 눌러 공개할 계정과 내용을 확인한다. 해당 버튼은 **실제 공개 발행**한다.
6. Threads permalink와 Firestore published 상태 및 실행 기록을 확인한다.
7. 테스트가 확인된 다음 계정 ON 및 스케줄을 운영한다. 계정 OFF면 발행하지 않는다. 정기 생성도 ON 계정에서만 실행한다.

## GitHub Scheduler

`.github/workflows/scheduler.yml`은 10분마다 실행 가능하다. 예약 시간은 Firestore에 저장된다. GitHub Actions 지연으로 발행이 늦을 수 있다.

- Repository secret `SCHEDULER_KEY`: Firebase의 동일한 키. CLI 표준입력으로 등록한다.
- Repository variable `WORKER_URL`: `https://<project-id>.web.app/api/worker`
- Repository variable `SCHEDULER_ENABLED`: 실계정 테스트 후 `true`로 설정.

키가 없어도 워크플로가 돌아가는 것처럼 보이지 않도록 초기 상태는 비활성이다. 검증 워크플로는 build/typecheck/unit/Firestore Emulator 검사를 실행한다.

## 운영 시 알아둘 점

- AI 결과는 초안이다. 자동 생성만 켜도 승인 없이 공개되지 않는다.
- 일일 상한은 **발행 시도 횟수**이며 실패한 시도도 포함한다.
- 응답이 끊긴 발행은 자동 재시도하지 않는다. 실제 게시물 ID로 확인·복구한다.
- 토큰 만료 시 계정 OFF 및 재연결. 자동 토큰 갱신과 SaaS OAuth 온보딩은 후속 범위다.
- 큐는 최근 500개, 실행 기록은 최근 100개 표시한다. 계정 100개 실제 부하 검증은 아직 하지 않았다.
- 내부 운영 도구이므로 검색엔진 색인은 차단한다.
