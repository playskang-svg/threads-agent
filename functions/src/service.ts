import { getFirestore, FieldValue } from "firebase-admin/firestore";
import {
  accountSchema,
  sourceSchema,
  postSchema,
  settingsSchema,
  publicUrl,
  encrypt,
  decrypt,
  qualityIssue,
  localDay,
  retryDecision,
  type Account,
  type Content,
} from "./domain";
import { ThreadsPublisher } from "./publishers/threads";
import { provider, generatedSchema, promptFor } from "./ai";
import { sourceText } from "./sources";
import { randomUUID } from "node:crypto";
export type Config = {
  encryptionKey: string;
  aiKey: string;
  aiProvider: string;
  aiModel: string;
};
const db = () => getFirestore();
export const root = (uid: string) => db().collection("tenants").doc(uid);
const collection = (uid: string, c: string) => root(uid).collection(c);
const id = (s: string) => {
  if (!/^[\w-]{1,128}$/.test(s)) throw new Error("잘못된 문서 ID입니다.");
  return s;
};
const now = () => Date.now();
async function recent(uid: string, accountId: string) {
  const q = await collection(uid, "posts")
    .where("accountId", "==", accountId)
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();
  return q.docs
    .filter((d) => d.data().status !== "cancelled")
    .map((d) => ({ ...d.data(), id: d.id })) as (Content & { id: string })[];
}
async function account(uid: string, accountId: string) {
  const snap = await collection(uid, "accounts").doc(id(accountId)).get();
  if (!snap.exists) throw new Error("계정을 찾을 수 없습니다.");
  return snap.data() as Account & { threadsUserId: string; status: string };
}
export async function saveAccount(uid: string, data: Record<string, unknown>) {
  const value = accountSchema.parse(data),
    ref = data.id
      ? collection(uid, "accounts").doc(id(String(data.id)))
      : collection(uid, "accounts").doc();
  const existing = await ref.get();
  if (!existing.exists && data.id) throw new Error("계정을 찾을 수 없습니다.");
  for (const sourceId of value.sourceIds)
    if (!(await collection(uid, "contentSources").doc(sourceId).get()).exists)
      throw new Error("소스를 찾을 수 없습니다.");
  await ref.set(
    {
      ...value,
      updatedAt: now(),
      ...(!existing.exists
        ? {
            createdAt: now(),
            status: "disconnected",
            threadsUserId: "",
            nextGenerationAt: now(),
          }
        : {}),
    },
    { merge: true },
  );
  await root(uid).set({ active: true }, { merge: true });
  return { id: ref.id };
}
export async function connectAccount(
  uid: string,
  accountId: string,
  token: string,
  c: Config,
) {
  await account(uid, accountId);
  if (token.length < 20 || token.length > 4096)
    throw new Error("유효한 액세스 토큰을 입력해 주세요.");
  const p = await new ThreadsPublisher(token).profile();
  const ref = collection(uid, "accounts").doc(accountId);
  const duplicate = await collection(uid, "accounts")
    .where("threadsUserId", "==", p.id)
    .get();
  if (duplicate.docs.some((d) => d.id !== accountId))
    throw new Error("이미 연결된 Threads 계정입니다.");
  const batch = db().batch();
  batch.set(
    collection(uid, "credentials").doc(accountId),
    encrypt(token, c.encryptionKey, `${uid}/${accountId}`),
  );
  batch.update(ref, {
    threadsUserId: p.id,
    username: p.username,
    status: "connected",
    connectedAt: now(),
    updatedAt: now(),
  });
  await batch.commit();
  return { username: p.username, threadsUserId: p.id };
}
export async function saveSource(uid: string, data: Record<string, unknown>) {
  const value = sourceSchema.parse(data);
  if (value.url) value.url = publicUrl(value.url);
  if (value.sourceType !== "idea" && !value.url)
    throw new Error("소스 URL을 입력해 주세요.");
  if (value.sourceType === "idea" && !value.excerpt.trim())
    throw new Error("아이디어 내용을 입력해 주세요.");
  const ref = data.id
    ? collection(uid, "contentSources").doc(id(String(data.id)))
    : collection(uid, "contentSources").doc();
  await ref.set(
    { ...value, updatedAt: now(), createdAt: now() },
    { merge: true },
  );
  return { id: ref.id };
}
export async function saveSettings(uid: string, data: unknown) {
  await collection(uid, "settings")
    .doc("general")
    .set(settingsSchema.parse(data));
  return { ok: true };
}
async function policy(uid: string, a: Account) {
  const global = (
    await collection(uid, "settings").doc("general").get()
  ).data();
  return {
    ...a.linkPolicy,
    enabled: a.linkPolicy.enabled && (global?.linkPolicy?.enabled ?? true),
    maxInRecent: Math.min(
      a.linkPolicy.maxInRecent,
      global?.linkPolicy?.maxInRecent ?? 10,
    ),
    repeatWindow: Math.max(
      a.linkPolicy.repeatWindow,
      global?.linkPolicy?.repeatWindow ?? 1,
    ),
  };
}
export async function saveDraft(uid: string, data: Record<string, unknown>) {
  const value = postSchema.parse(data),
    a = await account(uid, value.accountId);
  const past = (await recent(uid, value.accountId)).filter(
    (p) => p.id !== data.id,
  );
  const issue = qualityIssue(value, past, await policy(uid, a));
  if (issue) throw new Error(issue);
  const ref = data.id
    ? collection(uid, "posts").doc(id(String(data.id)))
    : collection(uid, "posts").doc();
  await db().runTransaction(async (tx) => {
    const old = await tx.get(ref);
    if (
      data.id &&
      (!old.exists || !["draft", "approved"].includes(old.data()!.status))
    )
      throw new Error("초안 또는 승인 상태에서만 편집할 수 있습니다.");
    tx.set(
      ref,
      {
        ...value,
        linkIncluded: !!value.link,
        status: "draft",
        updatedAt: now(),
        ...(!old.exists ? { createdAt: now(), retryCount: 0 } : {}),
      },
      { merge: true },
    );
  });
  return { id: ref.id };
}
export async function transition(
  uid: string,
  postId: string,
  action: string,
  scheduledAt?: number,
) {
  const ref = collection(uid, "posts").doc(id(postId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error("게시물을 찾을 수 없습니다.");
    const p = snap.data()!;
    if (action === "approve" && p.status === "draft")
      tx.update(ref, {
        status: "approved",
        approvedAt: now(),
        approvedBy: uid,
      });
    else if (action === "schedule" && p.status === "approved") {
      if (
        !scheduledAt ||
        !Number.isFinite(scheduledAt) ||
        scheduledAt < now() - 60000
      )
        throw new Error("올바른 예약 시간을 선택해 주세요.");
      tx.update(ref, { status: "queued", scheduledAt, updatedAt: now() });
    } else if (
      action === "cancel" &&
      ["draft", "approved", "queued", "failed"].includes(p.status) &&
      !p.needsReview
    )
      tx.update(ref, { status: "cancelled", updatedAt: now() });
    else if (
      action === "retry" &&
      p.status === "failed" &&
      !p.needsReview &&
      p.retryCount < 3
    )
      tx.update(ref, {
        status: "queued",
        scheduledAt: now(),
        updatedAt: now(),
      });
    else throw new Error("현재 상태에서는 이 작업을 할 수 없습니다.");
  });
  return { ok: true };
}
export async function generate(
  uid: string,
  accountId: string,
  sourceId: string,
  c: Config,
) {
  const a = await account(uid, accountId);
  const source = (
    await collection(uid, "contentSources").doc(id(sourceId)).get()
  ).data();
  if (!source?.enabled) throw new Error("활성 콘텐츠 소스가 필요합니다.");
  if (!a.sourceIds.includes(sourceId))
    throw new Error("계정에 연결된 소스를 선택해 주세요.");
  const ref = collection(uid, "agentRuns").doc(),
    lock = collection(uid, "locks").doc(`generate-${accountId}`),
    lease = randomUUID();
  await db().runTransaction(async (tx) => {
    const s = await tx.get(lock);
    if (s.exists && s.data()!.until > now())
      throw new Error("이 계정의 콘텐츠 생성이 진행 중입니다.");
    tx.set(lock, { lease, until: now() + 240000 });
  });
  await ref.set({
    agentType: "generation",
    accountId,
    startedAt: now(),
    status: "running",
    generatedCount: 0,
  });
  try {
    const text = await sourceText(
      source as { sourceType: string; url: string; excerpt: string },
    );
    const past = await recent(uid, accountId),
      rules = await policy(uid, a),
      ai = provider(c.aiProvider, c.aiKey, c.aiModel);
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = generatedSchema.parse(
        JSON.parse(
          (
            await ai.generate(
              promptFor({
                topics: a.topicCategories,
                tone: a.tone,
                source: text,
                sourceUrl: source.url,
                recent: past.slice(0, 10),
                linkPolicy: rules,
                attempt,
              }),
            )
          ).replace(/^```(?:json)?\s*|\s*```$/g, ""),
        ),
      );
      const link =
        result.includeLink &&
        rules.enabled &&
        result.linkReason.trim() &&
        source.url
          ? source.url
          : "";
      const value = { accountId, topic: result.topic, body: result.body, link };
      if (qualityIssue(value, past, rules)) continue;
      const saved = await saveDraft(uid, value);
      await collection(uid, "posts")
        .doc(saved.id)
        .update({
          sourceId,
          linkReason: result.linkReason,
          aiProvider: c.aiProvider,
          aiModel: c.aiModel,
        });
      await ref.update({
        completedAt: now(),
        status: "success",
        generatedCount: 1,
      });
      return saved;
    }
    throw new Error("중복·링크 정책을 통과하는 글을 생성하지 못했습니다.");
  } catch (error) {
    await ref.update({
      completedAt: now(),
      status: "failed",
      error: "콘텐츠 생성 실패. 소스 및 AI 설정을 확인해 주세요.",
    });
    throw error;
  } finally {
    await db().runTransaction(async (tx) => {
      const s = await tx.get(lock);
      if (s.data()?.lease === lease) tx.delete(lock);
    });
  }
}
async function publisher(uid: string, accountId: string, c: Config) {
  const s = await collection(uid, "credentials").doc(accountId).get();
  if (!s.exists) throw new Error("Threads 계정 연결이 필요합니다.");
  return new ThreadsPublisher(
    decrypt(
      s.data() as { iv: string; data: string; tag: string },
      c.encryptionKey,
      `${uid}/${accountId}`,
    ),
  );
}
export async function publishOne(uid: string, postId: string, c: Config) {
  const ref = collection(uid, "posts").doc(id(postId)),
    run = collection(uid, "agentRuns").doc(),
    lease = randomUUID();
  const claimed = await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const p = s.data()!;
    if (p.status !== "queued" || p.scheduledAt > now()) return null;
    const aRef = collection(uid, "accounts").doc(p.accountId),
      aSnap = await tx.get(aRef);
    const a = aSnap.data();
    if (!a?.enabled || a.status !== "connected") return null;
    const lock = collection(uid, "locks").doc(`publish-${p.accountId}`),
      l = await tx.get(lock);
    if (l.exists && l.data()!.until > now()) return null;
    const day = localDay(now(), a.timezone),
      budget = collection(uid, "budgets").doc(`${p.accountId}-${day}`),
      b = await tx.get(budget);
    if ((b.data()?.attempts || 0) >= a.dailyPostLimit) {
      tx.update(ref, {
        scheduledAt: now() + 3600000,
        errorMessage: "계정 일일 발행 시도 상한에 도달했습니다.",
      });
      return null;
    }
    tx.set(budget, { attempts: FieldValue.increment(1) }, { merge: true });
    tx.set(lock, { lease, until: now() + 600000 });
    tx.update(ref, {
      status: "publishing",
      lease,
      leaseUntil: now() + 600000,
      updatedAt: now(),
    });
    return { p, a };
  });
  if (!claimed) return { skipped: true };
  let attempted = false,
    publishedId = "";
  const { p, a } = claimed;
  await run.set({
    agentType: "publishing",
    accountId: p.accountId,
    postId,
    startedAt: now(),
    status: "running",
    publishedCount: 0,
  });
  try {
    const pub = await publisher(uid, p.accountId, c);
    const issue = qualityIssue(
      p as Content,
      (await recent(uid, p.accountId)).filter((v) => v.id !== postId),
      await policy(uid, a as Account),
    );
    if (issue) throw new Error(issue);
    await pub.quota(a.threadsUserId);
    let container = p.containerId as string | undefined;
    if (!container) {
      container = await pub.create(a.threadsUserId, p.body, p.link || "");
      await ref.update({ containerId: container });
    }
    const state = await pub.status(container!);
    if (state.status !== "FINISHED")
      throw new Error("컨테이너 준비 상태를 확인해야 합니다.");
    await ref.update({ publishAttemptedAt: now() });
    attempted = true;
    publishedId = await pub.publish(a.threadsUserId, container!);
    await ref.update({
      status: "published",
      threadsPostId: publishedId,
      publishedAt: now(),
      errorMessage: "",
      needsReview: false,
    });
    let permalink = "";
    try {
      const verified = await pub.verify(publishedId);
      permalink = verified.permalink || "";
      await ref.update({ permalink, verifiedAt: now() });
    } catch {
      await ref.update({ verificationPending: true });
    }
    await run.update({
      status: "success",
      completedAt: now(),
      publishedCount: 1,
    });
    return { published: true, threadsPostId: publishedId, permalink };
  } catch (error) {
    if (publishedId) {
      await ref.set(
        {
          status: "published",
          threadsPostId: publishedId,
          publishedAt: now(),
          verificationPending: true,
        },
        { merge: true },
      );
      return { published: true, threadsPostId: publishedId };
    }
    const count = (p.retryCount || 0) + 1,
      d = retryDecision(error, count, attempted);
    await ref.update({
      status: d.retry ? "queued" : "failed",
      retryCount: count,
      needsReview: d.review,
      errorCategory: d.category,
      errorMessage: d.review
        ? "발행 응답이 불확실합니다. Threads 계정에서 실제 게시 여부를 확인하세요."
        : error instanceof Error && !(error instanceof SyntaxError)
          ? error.message.slice(0, 200)
          : "발행 처리 오류",
      ...(d.retry ? { scheduledAt: now() + d.delayMs } : {}),
      updatedAt: now(),
    });
    if (d.category === "auth")
      await collection(uid, "accounts")
        .doc(p.accountId)
        .update({ status: "token_expired", enabled: false });
    await run.update({
      status: "failed",
      completedAt: now(),
      errorCategory: d.category,
      publishedCount: 0,
    });
    return { failed: true, needsReview: d.review };
  } finally {
    const lock = collection(uid, "locks").doc(`publish-${p.accountId}`);
    await db().runTransaction(async (tx) => {
      const s = await tx.get(lock);
      if (s.data()?.lease === lease) tx.delete(lock);
    });
  }
}
export async function reconcile(
  uid: string,
  postId: string,
  threadsPostId: string,
  c: Config,
) {
  const ref = collection(uid, "posts").doc(id(postId)),
    s = await ref.get();
  if (!s.exists || !s.data()!.needsReview)
    throw new Error("확인이 필요한 게시물만 복구할 수 있습니다.");
  const p = s.data()!,
    pub = await publisher(uid, p.accountId, c),
    actual = await pub.verify(id(threadsPostId));
  if (actual.text !== p.body)
    throw new Error("게시물 본문이 일치하지 않습니다.");
  const profile = await pub.profile();
  const own = await pub.request(`${profile.id}/threads`, "GET", {
    fields: "id",
    limit: "100",
  });
  if (!own.data?.some((v: { id: string }) => v.id === threadsPostId))
    throw new Error("연결 계정의 최근 게시물에서 확인할 수 없습니다.");
  await ref.update({
    status: "published",
    threadsPostId,
    permalink: actual.permalink || "",
    publishedAt: Date.parse(actual.timestamp) || now(),
    needsReview: false,
    errorMessage: "",
    verifiedAt: now(),
  });
  return { ok: true };
}
export async function worker(c: Config) {
  const lock = db().doc("system/worker"),
    lease = randomUUID();
  const held = await db().runTransaction(async (tx) => {
    const l = await tx.get(lock);
    if (l.data()?.until > now()) return false;
    tx.set(lock, { lease, until: now() + 600000 });
    return true;
  });
  if (!held) return { skipped: true };
  const started = now();
  let published = 0,
    generated = 0,
    failed = 0;
  try {
    const tenants = await db()
      .collection("tenants")
      .where("active", "==", true)
      .limit(100)
      .get();
    for (const tenant of tenants.docs) {
      if (now() - started > 210000) break;
      const uid = tenant.id;
      const stale = await collection(uid, "posts")
        .where("status", "==", "publishing")
        .limit(100)
        .get();
      for (const s of stale.docs) {
        await db().runTransaction(async (tx) => {
          const fresh = await tx.get(s.ref),
            p = fresh.data()!;
          if (p.status !== "publishing" || p.leaseUntil >= now()) return;
          tx.update(s.ref, {
            status: p.publishAttemptedAt ? "failed" : "queued",
            needsReview: !!p.publishAttemptedAt,
            errorMessage:
              "이전 실행이 중단되었습니다. 발행 시도 여부를 확인하세요.",
            scheduledAt: now(),
          });
        });
      }
      const due = await collection(uid, "posts")
        .where("status", "==", "queued")
        .where("scheduledAt", "<=", now())
        .orderBy("scheduledAt")
        .limit(20)
        .get();
      for (const p of due.docs) {
        if (now() - started > 210000) break;
        const r = await publishOne(uid, p.id, c);
        if ("published" in r) published++;
        if ("failed" in r) failed++;
      }
      const accounts = await collection(uid, "accounts")
        .where("generationEnabled", "==", true)
        .get();
      for (const a of accounts.docs) {
        if (now() - started > 150000 || generated >= 3) break;
        const data = a.data();
        if (
          !data.enabled ||
          data.nextGenerationAt > now() ||
          !data.sourceIds?.length
        )
          continue;
        await a.ref.update({
          nextGenerationAt: now() + data.generationIntervalHours * 3600000,
        });
        try {
          await generate(uid, a.id, data.sourceIds[0], c);
          generated++;
        } catch {
          failed++;
        }
      }
    }
    return { published, generated, failed };
  } finally {
    await db().runTransaction(async (tx) => {
      const s = await tx.get(lock);
      if (s.data()?.lease === lease)
        tx.set(lock, {
          lease: "",
          until: 0,
          lastCompletedAt: now(),
          published,
          generated,
          failed,
        });
    });
  }
}
