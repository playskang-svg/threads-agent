import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
const require = createRequire(
  new URL("../functions/package.json", import.meta.url),
);
const { initializeApp } = require("firebase-admin/app"),
  { getAuth } = require("firebase-admin/auth");
if (
  !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
  !process.env.FIRESTORE_EMULATOR_HOST
)
  throw new Error("Emulators required");
initializeApp({ projectId: "demo-threads-agent" });
const email = `test-${Date.now()}@example.test`,
  password = randomBytes(20).toString("hex");
const u = await getAuth().createUser({ email, password });
await getAuth().setCustomUserClaims(u.uid, { operator: true });
const signin = await fetch(
  "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  },
);
const session = await signin.json();
assert.ok(session.idToken);
const base =
  "http://127.0.0.1:5001/demo-threads-agent/asia-northeast3/api/api/";
async function call(path, data = {}, token = session.idToken) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(data),
  });
  return { status: r.status, data: await r.json() };
}
assert.equal((await call("accounts/save", {}, "")).status, 401);
const source = await call("sources/save", {
  siteName: "로컬 검증 소재",
  sourceType: "idea",
  excerpt: "반드시 직접 확인할 여행 예약 정보",
});
assert.equal(source.status, 200);
const a = await call("accounts/save", {
  displayName: "로컬 검증 계정",
  topicCategories: ["여행"],
  sourceIds: [source.data.id],
});
assert.equal(a.status, 200);
const p = await call("posts/save", {
  accountId: a.data.id,
  topic: "여행 체크리스트",
  body: "출발 전에는 여권과 예약 정보를 다시 확인하세요.",
});
assert.equal(p.status, 200);
assert.equal(
  (
    await call("posts/transition", {
      id: p.data.id,
      action: "schedule",
      scheduledAt: Date.now(),
    })
  ).status,
  400,
);
assert.equal(
  (await call("posts/transition", { id: p.data.id, action: "approve" })).status,
  200,
);
assert.equal(
  (
    await call("posts/transition", {
      id: p.data.id,
      action: "schedule",
      scheduledAt: Date.now() + 3600000,
    })
  ).status,
  200,
);
assert.equal((await call("worker")).status, 401);
await getAuth().setCustomUserClaims(u.uid, { operator: false });
await getAuth().revokeRefreshTokens(u.uid);
await getAuth().deleteUser(u.uid);
console.log(
  "HTTP integration: login, operator authorization, source/account/draft, approval, schedule, scheduler auth PASS",
);
