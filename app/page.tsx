"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  limit,
} from "firebase/firestore";
import {
  LayoutDashboard,
  Users,
  Layers,
  Radio,
  Plus,
  ArrowUpRight,
  LogOut,
  RefreshCw,
  Link2,
  Settings,
  CircleHelp,
  Check,
  CalendarClock,
} from "lucide-react";
import { api, services } from "@/lib/firebase";
type Row = { id: string; [key: string]: unknown };
type Account = Row & {
  displayName: string;
  enabled: boolean;
  topicCategories: string[];
  tone: string;
  dailyPostLimit: number;
  timezone: string;
  status: string;
  sourceIds: string[];
  linkPolicy: { enabled: boolean; maxInRecent: number; repeatWindow: number };
  generationEnabled: boolean;
  generationIntervalHours: number;
};
type Post = Row & {
  accountId: string;
  topic: string;
  body: string;
  link: string;
  status: string;
  createdAt: number;
  scheduledAt?: number;
  publishedAt?: number;
  errorMessage?: string;
  permalink?: string;
  needsReview?: boolean;
  retryCount?: number;
};
const labels: Record<string, string> = {
  draft: "초안",
  approved: "승인 완료",
  queued: "예약됨",
  publishing: "발행 중",
  published: "발행 완료",
  failed: "실패",
  cancelled: "취소",
  connected: "연결됨",
  disconnected: "미연결",
  token_expired: "토큰 만료",
  success: "완료",
  running: "진행 중",
};
const nav = [
  { name: "운영 현황", icon: LayoutDashboard },
  { name: "계정 관리", icon: Users },
  { name: "콘텐츠 소스", icon: Link2 },
  { name: "콘텐츠 큐", icon: Layers },
  { name: "실행 기록", icon: Radio },
  { name: "운영 설정", icon: Settings },
];
const defaultAccount = {
  displayName: "",
  topicCategories: [],
  tone: "친근하고 정확하게",
  dailyPostLimit: 3,
  timezone: "Asia/Seoul",
  enabled: false,
  sourceIds: [],
  linkPolicy: { enabled: true, maxInRecent: 3, repeatWindow: 10 },
  generationEnabled: false,
  generationIntervalHours: 24,
};
const format = (n: unknown) =>
  typeof n === "number" && n > 0
    ? new Intl.DateTimeFormat("ko-KR", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(n)
    : "—";
const demoAccounts: Account[] = [
  {
    ...defaultAccount,
    id: "example",
    displayName: "여행 편집실 · 예시",
    topicCategories: ["일본 여행", "여행 준비"],
    enabled: false,
    status: "disconnected",
  },
];
const demoPosts: Post[] = [
  {
    id: "example-post",
    accountId: "example",
    topic: "여행 가방을 닫기 전",
    body: "여행 준비가 끝났다고 느껴질 때, 한 번 더 확인하는 것.\n\n충전기보다 먼저 여권과 예약 정보를 확인해 보세요. 이동 중에는 작은 확인이 마음의 여유를 만들어 줍니다.",
    link: "",
    status: "draft",
    createdAt: 0,
  },
];
export default function Page() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [demo, setDemo] = useState(true),
    [tab, setTab] = useState("운영 현황"),
    [accounts, setAccounts] = useState<Account[]>([]),
    [sources, setSources] = useState<Row[]>([]),
    [posts, setPosts] = useState<Post[]>([]),
    [runs, setRuns] = useState<Row[]>([]),
    [settings, setSettings] = useState<Row[]>([]),
    [filter, setFilter] = useState("all"),
    [accountFilter, setAccountFilter] = useState("all"),
    [modal, setModal] = useState<string | null>(null),
    [editing, setEditing] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    const s = services();
    if (!s) {
      setReady(true);
      return;
    }
    return onAuthStateChanged(s.auth, (u) => {
      setUser(u);
      setDemo(!u);
      setReady(true);
    });
  }, []);
  useEffect(() => {
    if (!user) return;
    const s = services();
    if (!s) return;
    const stops = [
      ["accounts", setAccounts],
      ["contentSources", setSources],
      ["posts", setPosts],
      ["agentRuns", setRuns],
      ["settings", setSettings],
    ].map(([name, set]) => {
      const base = collection(s.db, "tenants", user.uid, name as string);
      const q =
        name === "posts"
          ? query(base, orderBy("createdAt", "desc"), limit(500))
          : name === "agentRuns"
            ? query(base, orderBy("startedAt", "desc"), limit(100))
            : query(base);
      return onSnapshot(
        q,
        (snap) => {
          (set as (r: Row[]) => void)(
            snap.docs.map((d) => ({ ...d.data(), id: d.id })),
          );
        },
        () =>
          setError(
            "데이터를 읽을 수 없습니다. 운영자 권한과 연결 상태를 확인해 주세요.",
          ),
      );
    });
    return () => stops.forEach((stop) => stop());
  }, [user]);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement as HTMLElement;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setModal(null);
        return;
      }
      if (event.key === "Tab") {
        const nodes = Array.from(
          document.querySelectorAll<HTMLElement>(
            '[role="dialog"] button:not(:disabled),[role="dialog"] input,[role="dialog"] select,[role="dialog"] textarea,[role="dialog"] a[href]',
          ),
        );
        const first = nodes[0],
          last = nodes.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      previous?.focus();
    };
  }, [modal, busy]);
  const shownAccounts = demo ? demoAccounts : accounts,
    shownPosts = demo ? demoPosts : posts;
  async function run(
    action: () => Promise<unknown>,
    success = "저장했습니다.",
  ) {
    if (demo) {
      setNotice(
        "예시 화면입니다. 로그인하면 실제 데이터를 관리할 수 있습니다.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (
        result &&
        typeof result === "object" &&
        ("failed" in result || "skipped" in result)
      ) {
        setNotice("처리 결과를 콘텐츠 큐에서 확인해 주세요.");
      } else setNotice(success);
      setModal(null);
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "처리 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  }
  function leaveWorkspace() {
    if (demo) {
      setDemo(false);
      setNotice("");
      return;
    }
    run(async () => {
      await signOut(services()!.auth);
      setAccounts([]);
      setPosts([]);
      setSources([]);
      setRuns([]);
      setSettings([]);
    });
  }
  function open(kind: string, row: Row | null = null) {
    setEditing(row);
    setModal(kind);
    setError("");
  }
  function form(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return new FormData(event.currentTarget);
  }
  const nameFor = (accountId: string) =>
    shownAccounts.find((a) => a.id === accountId)?.displayName || "계정";
  const today = new Date().toLocaleDateString("en-CA");
  const countToday = (field: "createdAt" | "publishedAt") =>
    shownPosts.filter(
      (p) =>
        p[field] && new Date(p[field]!).toLocaleDateString("en-CA") === today,
    ).length;
  const visible = shownPosts.filter(
    (p) =>
      (filter === "all" || p.status === filter) &&
      (accountFilter === "all" || p.accountId === accountFilter),
  );
  function queue(items: Post[]) {
    return (
      <div className="post-list">
        {items.length ? (
          items.map((p) => (
            <article className="post" key={p.id}>
              <div className="post-meta">
                <span className={`badge ${p.status}`}>{labels[p.status]}</span>
                <span>{nameFor(p.accountId)}</span>
                <time>{format(p.scheduledAt || p.createdAt)}</time>
              </div>
              <h3>{p.topic}</h3>
              <p className="post-body">{p.body}</p>
              {p.link && (
                <a
                  href={p.link}
                  target="_blank"
                  rel="noreferrer"
                  className="source-link"
                >
                  <Link2 size={14} />
                  {p.link}
                </a>
              )}
              {p.errorMessage && (
                <p className="inline-error">{p.errorMessage}</p>
              )}
              <div className="post-actions">
                {["draft", "approved"].includes(p.status) && (
                  <button onClick={() => open("post", p)}>수정</button>
                )}
                {p.status === "draft" && (
                  <button
                    onClick={() =>
                      run(
                        () =>
                          api("posts/transition", {
                            id: p.id,
                            action: "approve",
                          }),
                        "본문을 승인했습니다. 예약 시간을 지정해 주세요.",
                      )
                    }
                  >
                    <Check size={14} />
                    본문 승인
                  </button>
                )}
                {p.status === "approved" && (
                  <>
                    <button onClick={() => open("schedule", p)}>
                      <CalendarClock size={14} />
                      예약
                    </button>
                    <button onClick={() => open("publish", p)}>
                      테스트 발행
                    </button>
                  </>
                )}
                {p.status === "failed" &&
                  !p.needsReview &&
                  (p.retryCount || 0) < 3 && (
                    <button
                      onClick={() =>
                        run(() =>
                          api("posts/transition", {
                            id: p.id,
                            action: "retry",
                          }),
                        )
                      }
                    >
                      재시도
                    </button>
                  )}
                {p.needsReview && (
                  <button onClick={() => open("reconcile", p)}>
                    실제 게시 확인
                  </button>
                )}
                {["draft", "approved", "queued", "failed"].includes(p.status) &&
                  !p.needsReview && (
                    <button
                      onClick={() =>
                        run(
                          () =>
                            api("posts/transition", {
                              id: p.id,
                              action: "cancel",
                            }),
                          "취소했습니다.",
                        )
                      }
                    >
                      취소
                    </button>
                  )}
                {p.permalink && (
                  <a href={p.permalink} target="_blank" rel="noreferrer">
                    Threads에서 보기 <ArrowUpRight size={14} />
                  </a>
                )}
              </div>
            </article>
          ))
        ) : (
          <Empty
            title="아직 콘텐츠가 없습니다."
            body="소스를 등록한 뒤 AI로 첫 초안을 만들어 보세요."
          />
        )}
      </div>
    );
  }
  if (!ready)
    return <main className="loading">운영실을 준비하고 있습니다.</main>;
  if (!user && !demo)
    return (
      <main className="login">
        <section className="login-intro">
          <div className="wordmark">
            @ <span>threads desk</span>
          </div>
          <div>
            <span className="eyebrow">나만의 콘텐츠 운영실</span>
            <h1>
              아이디어에서
              <br />
              다음 게시물까지.
            </h1>
            <p>
              여러 계정의 콘텐츠를 준비하고,
              <br />
              검수한 글을 원하는 시간에 발행하세요.
            </p>
          </div>
          <div className="flow">
            <span>아이디어</span>
            <i />
            <span>초안</span>
            <i />
            <span>검수</span>
            <i />
            <span>발행</span>
          </div>
        </section>
        <section className="login-form">
          <span className="eyebrow">WORKSPACE ACCESS</span>
          <h2>운영실에 로그인</h2>
          <p>승인된 운영자 계정으로 시작하세요.</p>
          {!services() && (
            <div className="alert">
              Firebase 프로젝트 연결을 준비 중입니다. 아래에서 화면 예시를
              확인할 수 있습니다.
            </div>
          )}
          <form
            onSubmit={(e) => {
              const f = form(e);
              run(async () => {
                const s = services();
                if (!s) throw new Error("Firebase 프로젝트 연결이 필요합니다.");
                await signInWithEmailAndPassword(
                  s.auth,
                  String(f.get("email")),
                  String(f.get("password")),
                );
              }, "로그인했습니다.");
            }}
          >
            <label>
              이메일
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                placeholder="name@example.com"
              />
            </label>
            <label>
              비밀번호
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                minLength={8}
              />
            </label>
            {error && (
              <div role="alert" className="alert error">
                {error}
              </div>
            )}
            <button className="primary" disabled={busy || !services()}>
              {busy ? "로그인 중…" : "로그인"}
            </button>
          </form>
          <button
            className="text-button"
            onClick={() => {
              setDemo(true);
              setError("");
            }}
          >
            연결 전 화면 예시 보기 <ArrowUpRight size={15} />
          </button>
          <small>초안은 승인 후에만 예약·발행됩니다.</small>
        </section>
      </main>
    );
  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="wordmark">
          @ <span>threads desk</span>
        </div>
        <div className="workspace-label">
          <span className="avatar">T</span>
          <div>
            나의 운영실<small>{demo ? "화면 예시" : "개인 워크스페이스"}</small>
          </div>
        </div>
        <nav>
          {nav.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={tab === name ? "selected" : ""}
              onClick={() => setTab(name)}
            >
              <Icon size={18} />
              {name}
              {name === "콘텐츠 큐" && (
                <span className="nav-count">
                  {shownPosts.filter((p) => p.status === "queued").length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <p>
            <CircleHelp size={16} /> 발행 전 검수
          </p>
          <small>
            AI 초안을 확인하고 승인하세요.
            <br />
            예약된 글만 자동 발행됩니다.
          </small>
          {services() && (
            <button onClick={leaveWorkspace}>
              <LogOut size={16} />
              {demo ? "운영자 로그인" : "로그아웃"}
            </button>
          )}
        </div>
      </aside>
      <main className="main">
        <header>
          <div className="breadcrumb">
            나의 운영실 <span>/</span> {tab}
          </div>
          <span className="connection">
            <i className={demo ? "offline" : ""} />
            {demo ? "예시 데이터" : "실시간 연결"}
          </span>
          {services() && (
            <button
              className="mobile-signout"
              onClick={leaveWorkspace}
              aria-label={demo ? "운영자 로그인" : "로그아웃"}
            >
              <LogOut size={16} />
            </button>
          )}
        </header>
        {demo && (
          <div className="demo-banner">
            화면 예시 · 실제 계정, 발행 기록과 연결되지 않았습니다.
          </div>
        )}
        <div className="page-heading">
          <div>
            <span className="eyebrow">THREADS WORKSPACE</span>
            <h1>{tab}</h1>
            <p>
              {tab === "운영 현황"
                ? "준비 중인 콘텐츠와 오늘의 발행 흐름을 확인하세요."
                : tab === "계정 관리"
                  ? "계정마다 주제와 운영 속도를 설정하세요."
                  : tab === "콘텐츠 소스"
                    ? "글의 출발점이 되는 사이트, RSS와 아이디어입니다."
                    : tab === "콘텐츠 큐"
                      ? "초안을 검수하고 다음 게시물을 예약하세요."
                      : tab === "실행 기록"
                        ? "콘텐츠 생성과 발행 결과를 시간순으로 확인하세요."
                        : "링크 사용과 검수 기준을 관리하세요."}
            </p>
          </div>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              open(
                tab === "계정 관리"
                  ? "account"
                  : tab === "콘텐츠 소스"
                    ? "source"
                    : "generate",
              )
            }
          >
            <Plus size={17} />
            {tab === "계정 관리"
              ? "계정 추가"
              : tab === "콘텐츠 소스"
                ? "소스 추가"
                : "AI 초안 만들기"}
          </button>
        </div>
        {notice && (
          <div role="status" className="alert notice">
            {notice}
            <button aria-label="알림 닫기" onClick={() => setNotice("")}>
              ×
            </button>
          </div>
        )}
        {error && !modal && (
          <div role="alert" className="alert error">
            {error}
          </div>
        )}
        {tab === "운영 현황" && (
          <>
            <div className="stats">
              {[
                ["등록 계정", shownAccounts.length],
                [
                  "활성 에이전트",
                  shownAccounts.filter((a) => a.enabled).length,
                ],
                ["오늘 생성", countToday("createdAt")],
                ["오늘 발행", countToday("publishedAt")],
                [
                  "예약 대기",
                  shownPosts.filter((p) => p.status === "queued").length,
                ],
                [
                  "확인할 실패",
                  shownPosts.filter((p) => p.status === "failed").length,
                ],
              ].map(([label, value]) => (
                <div key={label} className="stat">
                  <span>{label}</span>
                  <strong>
                    {value}
                    <small>건</small>
                  </strong>
                </div>
              ))}
            </div>
            <div className="overview-grid">
              <section>
                <div className="section-heading">
                  <h2>다음 콘텐츠</h2>
                  <button onClick={() => setTab("콘텐츠 큐")}>
                    전체 보기 <ArrowUpRight size={15} />
                  </button>
                </div>
                {queue(
                  shownPosts
                    .filter((p) =>
                      ["draft", "approved", "queued"].includes(p.status),
                    )
                    .slice(0, 4),
                )}
              </section>
              <section className="side-panel">
                <div className="section-heading">
                  <h2>계정 상태</h2>
                  <Users size={17} />
                </div>
                {shownAccounts.length ? (
                  shownAccounts.map((a) => (
                    <div className="account-mini" key={a.id}>
                      <span className="avatar">{a.displayName[0]}</span>
                      <div>
                        <strong>{a.displayName}</strong>
                        <small>
                          {labels[a.status] || a.status} ·{" "}
                          {a.enabled ? "ON" : "OFF"}
                        </small>
                      </div>
                      <i className={`dot ${a.enabled ? "on" : ""}`} />
                    </div>
                  ))
                ) : (
                  <Empty
                    title="첫 계정을 연결하세요."
                    body="계정 관리에서 Threads 계정을 추가할 수 있습니다."
                  />
                )}
                <section className="recent-runs">
                  <div className="section-heading">
                    <h2>최근 실행</h2>
                    <button onClick={() => setTab("실행 기록")}>
                      전체 보기
                    </button>
                  </div>
                  {runs.length ? (
                    runs.slice(0, 3).map((r) => (
                      <div className="account-mini" key={r.id}>
                        <span className={`badge ${String(r.status)}`}>
                          {labels[String(r.status)] || String(r.status)}
                        </span>
                        <div>
                          <strong>
                            {r.agentType === "generation"
                              ? "AI 초안 생성"
                              : "Threads 발행"}
                          </strong>
                          <small>{format(r.startedAt)}</small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="muted">아직 실행 기록이 없습니다.</p>
                  )}
                </section>
                <div className="editor-note">
                  <span>EDITOR’S NOTE</span>
                  <h3>
                    좋은 글에는
                    <br />
                    검수할 시간이 필요해요.
                  </h3>
                  <p>
                    링크는 도움이 될 때만.
                    <br />
                    최근 글과 다른 이야기를 준비하세요.
                  </p>
                </div>
              </section>
            </div>
          </>
        )}
        {tab === "계정 관리" && (
          <div className="account-grid">
            {shownAccounts.map((a) => (
              <article className="account-card" key={a.id}>
                <div className="section-heading">
                  <span className="avatar large">{a.displayName[0]}</span>
                  <button
                    aria-label={`${a.displayName} 에이전트 ${a.enabled ? "끄기" : "켜기"}`}
                    className={`toggle ${a.enabled ? "on" : ""}`}
                    onClick={() =>
                      run(() =>
                        api("accounts/save", { ...a, enabled: !a.enabled }),
                      )
                    }
                  >
                    {a.enabled ? "ON" : "OFF"}
                  </button>
                </div>
                <h2>{a.displayName}</h2>
                <span
                  className={`badge ${a.status === "connected" ? "published" : "draft"}`}
                >
                  {labels[a.status] || a.status}
                </span>
                <p>
                  {a.topicCategories.join(" · ") || "주제를 추가해 주세요."}
                </p>
                <dl>
                  <div>
                    <dt>발행 시도 상한</dt>
                    <dd>하루 {a.dailyPostLimit}회</dd>
                  </div>
                  <div>
                    <dt>시간대</dt>
                    <dd>{a.timezone}</dd>
                  </div>
                  <div>
                    <dt>자동 초안</dt>
                    <dd>
                      {a.generationEnabled
                        ? `${a.generationIntervalHours}시간 간격`
                        : "꺼짐"}
                    </dd>
                  </div>
                  <div>
                    <dt>최근 발행</dt>
                    <dd>
                      {format(
                        shownPosts.find(
                          (p) =>
                            p.accountId === a.id && p.status === "published",
                        )?.publishedAt,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>콘텐츠 소스</dt>
                    <dd>{a.sourceIds.length}개</dd>
                  </div>
                </dl>
                <div className="post-actions">
                  <button onClick={() => open("account", a)}>설정 수정</button>
                  <button onClick={() => open("connect", a)}>
                    {a.status === "connected" ? "토큰 갱신" : "계정 연결"}
                  </button>
                </div>
              </article>
            ))}
            {!shownAccounts.length && (
              <Empty
                title="운영할 계정을 추가하세요."
                body="처음에는 한 계정으로 연결과 발행을 확인하세요."
              />
            )}
          </div>
        )}
        {tab === "콘텐츠 소스" && (
          <section className="panel">
            {sources.length ? (
              sources.map((s) => (
                <div className="source-row" key={s.id}>
                  <span className="source-icon">
                    <Link2 size={20} />
                  </span>
                  <div>
                    <h3>{String(s.siteName)}</h3>
                    <p>{String(s.url || s.excerpt).slice(0, 120)}</p>
                    <small>
                      {String(s.sourceType)} · {s.enabled ? "활성" : "중지"}
                    </small>
                  </div>
                  <button onClick={() => open("source", s)}>수정</button>
                </div>
              ))
            ) : (
              <Empty
                title="좋은 소재를 모아 두세요."
                body="웹사이트·RSS 주소나 직접 정리한 아이디어를 등록하세요."
              />
            )}
          </section>
        )}
        {tab === "콘텐츠 큐" && (
          <>
            <div className="filters">
              <div className="filter-tabs">
                {[
                  "all",
                  "draft",
                  "approved",
                  "queued",
                  "published",
                  "failed",
                  "cancelled",
                ].map((f) => (
                  <button
                    className={filter === f ? "active" : ""}
                    key={f}
                    onClick={() => setFilter(f)}
                  >
                    {f === "all" ? "전체" : labels[f]}
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor="account-filter">
                계정 필터
              </label>
              <select
                id="account-filter"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
              >
                <option value="all">모든 계정</option>
                {shownAccounts.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.displayName}
                  </option>
                ))}
              </select>
              <button onClick={() => open("post")}>직접 작성</button>
            </div>
            {queue(visible)}
            <small className="muted">
              최근 500개 게시물을 표시합니다. 표시 시간은 현재 기기의 시간대
              기준입니다.
            </small>
          </>
        )}
        {tab === "실행 기록" && (
          <section className="panel">
            {runs.length ? (
              runs.map((r) => (
                <div className="run-row" key={r.id}>
                  <span className={`badge ${String(r.status)}`}>
                    {labels[String(r.status)] || String(r.status)}
                  </span>
                  <div>
                    <strong>
                      {r.agentType === "generation"
                        ? "AI 콘텐츠 생성"
                        : "Threads 발행"}{" "}
                      · {nameFor(String(r.accountId))}
                    </strong>
                    <p>
                      {r.error
                        ? String(r.error)
                        : `생성 ${r.generatedCount || 0} · 발행 ${r.publishedCount || 0}`}
                    </p>
                  </div>
                  <time>{format(r.startedAt)}</time>
                </div>
              ))
            ) : (
              <Empty
                title="아직 실행 기록이 없습니다."
                body="초안을 생성하거나 예약 글이 발행되면 여기에 기록됩니다."
              />
            )}
          </section>
        )}
        {tab === "운영 설정" && (
          <section className="panel settings-panel">
            <h2>공통 링크 정책</h2>
            <p>
              아래 숫자는 운영자가 정하는 편집 기준입니다. 플랫폼의 안전 기준을
              의미하지 않습니다.
            </p>
            <form
              key={JSON.stringify(settings)}
              onSubmit={(e) => {
                const f = form(e);
                run(() =>
                  api("settings/save", {
                    requireApproval: true,
                    linkPolicy: {
                      enabled: f.get("enabled") === "on",
                      maxInRecent: Number(f.get("max")),
                      repeatWindow: Number(f.get("window")),
                    },
                  }),
                );
              }}
            >
              <label className="check">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={
                    (settings[0]?.linkPolicy as Account["linkPolicy"])
                      ?.enabled ?? true
                  }
                />
                관련성이 높은 링크 허용
              </label>
              <label>
                최근 10개 글에서 링크 포함 상한
                <input
                  name="max"
                  type="number"
                  min={0}
                  max={10}
                  defaultValue={
                    (settings[0]?.linkPolicy as Account["linkPolicy"])
                      ?.maxInRecent ?? 3
                  }
                />
              </label>
              <label>
                동일 URL 반복 검사 범위
                <input
                  name="window"
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={
                    (settings[0]?.linkPolicy as Account["linkPolicy"])
                      ?.repeatWindow ?? 10
                  }
                />
              </label>
              <div className="alert">
                모든 AI 글은 초안으로 저장됩니다. 본문 승인 후에만 예약·발행할
                수 있습니다.
              </div>
              <button className="primary" disabled={busy}>
                설정 저장
              </button>
            </form>
          </section>
        )}
        <footer>
          Threads Desk <span>·</span> 콘텐츠는 차분하게, 운영은 한눈에.
        </footer>
      </main>
      {modal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setModal(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <div className="section-heading">
              <h2 id="modal-title">
                {
                  {
                    account: "계정 설정",
                    source: "콘텐츠 소스",
                    post: "Threads 초안",
                    generate: "AI 초안 만들기",
                    connect: "Threads 계정 연결",
                    schedule: "발행 예약",
                    publish: "테스트 발행",
                    reconcile: "실제 게시 확인",
                  }[modal]
                }
              </h2>
              <button
                aria-label="닫기"
                disabled={busy}
                onClick={() => setModal(null)}
              >
                ×
              </button>
            </div>
            {error && (
              <div role="alert" className="alert error">
                {error}
              </div>
            )}
            {modal === "account" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(() =>
                    api("accounts/save", {
                      ...defaultAccount,
                      ...editing,
                      displayName: f.get("name"),
                      topicCategories: String(f.get("topics"))
                        .split(",")
                        .map((v) => v.trim())
                        .filter(Boolean),
                      tone: f.get("tone"),
                      dailyPostLimit: Number(f.get("limit")),
                      timezone: f.get("timezone"),
                      sourceIds: f.getAll("sources"),
                      generationEnabled: f.get("generation") === "on",
                      generationIntervalHours: Number(f.get("interval")),
                      linkPolicy: {
                        enabled: f.get("links") === "on",
                        maxInRecent: Number(f.get("maxlinks")),
                        repeatWindow: Number(f.get("repeat")),
                      },
                    }),
                  );
                }}
              >
                <label>
                  계정 이름
                  <input
                    autoFocus
                    required
                    name="name"
                    defaultValue={String(editing?.displayName || "")}
                  />
                </label>
                <label>
                  주제 (쉼표로 구분)
                  <input
                    name="topics"
                    defaultValue={(
                      (editing?.topicCategories as string[]) || []
                    ).join(", ")}
                  />
                </label>
                <label>
                  글의 말투
                  <input
                    name="tone"
                    defaultValue={String(editing?.tone || defaultAccount.tone)}
                  />
                </label>
                <div className="form-grid">
                  <label>
                    하루 발행 시도 상한
                    <input
                      name="limit"
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={Number(editing?.dailyPostLimit || 3)}
                    />
                  </label>
                  <label>
                    계정 시간대
                    <input
                      name="timezone"
                      defaultValue={String(editing?.timezone || "Asia/Seoul")}
                    />
                  </label>
                </div>
                <fieldset>
                  <legend>콘텐츠 소스</legend>
                  {sources.length ? (
                    sources.map((s) => (
                      <label className="check" key={s.id}>
                        <input
                          name="sources"
                          type="checkbox"
                          value={s.id}
                          defaultChecked={(
                            (editing?.sourceIds as string[]) || []
                          ).includes(s.id)}
                        />
                        {String(s.siteName)}
                      </label>
                    ))
                  ) : (
                    <p>콘텐츠 소스를 먼저 등록해 주세요.</p>
                  )}
                </fieldset>
                <label className="check">
                  <input
                    name="generation"
                    type="checkbox"
                    defaultChecked={!!editing?.generationEnabled}
                  />
                  정기적으로 AI 초안 생성
                </label>
                <label>
                  생성 간격 (시간)
                  <input
                    name="interval"
                    type="number"
                    min={1}
                    max={168}
                    defaultValue={Number(
                      editing?.generationIntervalHours || 24,
                    )}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="links"
                    defaultChecked={
                      (editing?.linkPolicy as Account["linkPolicy"])?.enabled ??
                      true
                    }
                  />
                  관련 링크 허용
                </label>
                <div className="form-grid">
                  <label>
                    최근 10개 중 링크 상한
                    <input
                      name="maxlinks"
                      type="number"
                      min={0}
                      max={10}
                      defaultValue={
                        (editing?.linkPolicy as Account["linkPolicy"])
                          ?.maxInRecent ?? 3
                      }
                    />
                  </label>
                  <label>
                    동일 URL 검사 범위
                    <input
                      name="repeat"
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={
                        (editing?.linkPolicy as Account["linkPolicy"])
                          ?.repeatWindow ?? 10
                      }
                    />
                  </label>
                </div>
                <button disabled={busy} className="primary">
                  계정 저장
                </button>
              </form>
            )}
            {modal === "source" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(() =>
                    api("sources/save", {
                      ...editing,
                      siteName: f.get("name"),
                      sourceType: f.get("type"),
                      url: f.get("url"),
                      category: f.get("category"),
                      excerpt: f.get("excerpt"),
                      enabled: f.get("enabled") === "on",
                      priority: 50,
                    }),
                  );
                }}
              >
                <label>
                  소스 이름
                  <input
                    autoFocus
                    required
                    name="name"
                    defaultValue={String(editing?.siteName || "")}
                  />
                </label>
                <label>
                  종류
                  <select
                    name="type"
                    defaultValue={String(editing?.sourceType || "idea")}
                  >
                    <option value="idea">직접 입력한 아이디어</option>
                    <option value="website">웹사이트</option>
                    <option value="rss">RSS</option>
                  </select>
                </label>
                <label>
                  URL
                  <input
                    type="url"
                    name="url"
                    placeholder="https://"
                    defaultValue={String(editing?.url || "")}
                  />
                </label>
                <label>
                  카테고리
                  <input
                    name="category"
                    defaultValue={String(editing?.category || "")}
                  />
                </label>
                <label>
                  아이디어 또는 원문 발췌
                  <textarea
                    name="excerpt"
                    rows={6}
                    maxLength={12000}
                    defaultValue={String(editing?.excerpt || "")}
                  />
                </label>
                <small>
                  웹사이트·RSS는 발췌가 없으면 주소에서 내용을 읽습니다.
                </small>
                <label className="check">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={editing?.enabled !== false}
                  />
                  소스 활성화
                </label>
                <button disabled={busy} className="primary">
                  소스 저장
                </button>
              </form>
            )}
            {modal === "connect" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  const token = String(f.get("token"));
                  e.currentTarget.reset();
                  run(
                    () =>
                      api("accounts/connect", {
                        accountId: editing?.id,
                        token,
                      }),
                    "Threads 계정 연결을 확인했습니다.",
                  );
                }}
              >
                <p>
                  Meta 공식 API에서 발급한 액세스 토큰을 입력하세요. 토큰은
                  서버에서 암호화해 보관됩니다.
                </p>
                <label>
                  액세스 토큰
                  <input
                    autoFocus
                    name="token"
                    type="password"
                    required
                    autoComplete="off"
                  />
                </label>
                <small>
                  threads_basic · threads_content_publish 권한이 필요합니다.
                </small>
                <button disabled={busy} className="primary">
                  계정 확인 및 연결
                </button>
              </form>
            )}
            {modal === "generate" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(
                    () =>
                      api("posts/generate", {
                        accountId: f.get("account"),
                        sourceId: f.get("source"),
                      }),
                    "AI 초안이 생성되었습니다. 콘텐츠 큐에서 검수해 주세요.",
                  );
                }}
              >
                <AccountSelect accounts={shownAccounts} />
                <label>
                  콘텐츠 소스
                  <select name="source" required>
                    {sources
                      .filter((s) => s.enabled)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {String(s.siteName)}
                        </option>
                      ))}
                  </select>
                </label>
                <p>
                  선택한 소스가 계정 설정에도 연결되어 있어야 합니다. 생성된
                  글은 초안으로 저장됩니다.
                </p>
                <button
                  className="primary"
                  disabled={busy || !sources.length || !shownAccounts.length}
                >
                  <RefreshCw size={16} />
                  {busy ? "초안 생성 중…" : "AI 초안 생성"}
                </button>
              </form>
            )}
            {modal === "post" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(() =>
                    api("posts/save", {
                      id: editing?.id,
                      accountId: f.get("account"),
                      topic: f.get("topic"),
                      body: f.get("body"),
                      link: f.get("link"),
                    }),
                  );
                }}
              >
                <AccountSelect
                  accounts={shownAccounts}
                  value={String(editing?.accountId || "")}
                />
                <label>
                  주제
                  <input
                    autoFocus
                    required
                    name="topic"
                    maxLength={200}
                    defaultValue={String(editing?.topic || "")}
                  />
                </label>
                <label>
                  본문 (최대 500자)
                  <textarea
                    required
                    name="body"
                    rows={8}
                    maxLength={500}
                    defaultValue={String(editing?.body || "")}
                  />
                </label>
                <label>
                  관련 링크 (선택)
                  <input
                    name="link"
                    type="url"
                    defaultValue={String(editing?.link || "")}
                  />
                </label>
                <button className="primary" disabled={busy}>
                  초안 저장
                </button>
              </form>
            )}
            {modal === "schedule" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(
                    () =>
                      api("posts/transition", {
                        id: editing?.id,
                        action: "schedule",
                        scheduledAt: new Date(String(f.get("time"))).getTime(),
                      }),
                    "발행을 예약했습니다.",
                  );
                }}
              >
                <p>{String(editing?.topic)}</p>
                <label>
                  예약 시간 (현재 기기 시간대)
                  <input autoFocus name="time" type="datetime-local" required />
                </label>
                <small>
                  실행 주기에 따라 예약 시각 이후 발행될 수 있습니다.
                </small>
                <button className="primary" disabled={busy}>
                  발행 예약
                </button>
              </form>
            )}
            {modal === "publish" && (
              <div>
                <p>
                  <strong>{nameFor(String(editing?.accountId))}</strong> 계정에
                  아래 글을 지금 공개합니다.
                </p>
                <blockquote>{String(editing?.body)}</blockquote>
                {!!editing?.link && <p>{String(editing.link)}</p>}
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => api("posts/test-publish", { id: editing?.id }),
                      "발행 요청을 처리했습니다. 콘텐츠 큐에서 결과를 확인해 주세요.",
                    )
                  }
                >
                  {busy ? "처리 중…" : "이 글을 Threads에 공개 발행"}
                </button>
              </div>
            )}
            {modal === "reconcile" && (
              <form
                onSubmit={(e) => {
                  const f = form(e);
                  run(
                    () =>
                      api("posts/reconcile", {
                        id: editing?.id,
                        threadsPostId: f.get("postId"),
                      }),
                    "실제 게시물과 기록을 연결했습니다.",
                  );
                }}
              >
                <p>
                  Threads에서 실제 게시 여부를 확인한 뒤 공식 API 게시물 ID를
                  입력하세요. 본문과 계정 소유권을 검증합니다.
                </p>
                <label>
                  Threads 게시물 ID
                  <input autoFocus required name="postId" />
                </label>
                <button disabled={busy} className="primary">
                  실제 게시 검증
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty">
      <Layers size={26} />
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}
function AccountSelect({
  accounts,
  value,
}: {
  accounts: Account[];
  value?: string;
}) {
  return (
    <label>
      계정
      <select required name="account" defaultValue={value}>
        {accounts.map((a) => (
          <option value={a.id} key={a.id}>
            {a.displayName}
          </option>
        ))}
      </select>
    </label>
  );
}
