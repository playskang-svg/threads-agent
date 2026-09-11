import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import {
  saveAccount,
  saveSource,
  saveDraft,
  transition,
  connectAccount,
  publishOne,
  root,
} from "../src/service";
import { ThreadsPublisher } from "../src/publishers/threads";
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
test(
  "Firestore rejects cross-tenant access, credential reads, unapproved users and client writes",
  { skip: !enabled },
  async () => {
    const env = await initializeTestEnvironment({
      projectId: "demo-threads-agent",
      firestore: { rules: readFileSync("../firestore.rules", "utf8") },
    });
    try {
      await env.withSecurityRulesDisabled(async (c) => {
        await setDoc(doc(c.firestore(), "tenants/alice/accounts/a"), {
          name: "Alice",
        });
        await setDoc(doc(c.firestore(), "tenants/alice/credentials/a"), {
          data: "ciphertext",
        });
      });
      const alice = env
          .authenticatedContext("alice", { operator: true })
          .firestore(),
        bob = env.authenticatedContext("bob", { operator: true }).firestore();
      await assertSucceeds(getDoc(doc(alice, "tenants/alice/accounts/a")));
      await assertFails(getDoc(doc(bob, "tenants/alice/accounts/a")));
      await assertFails(getDoc(doc(alice, "tenants/alice/credentials/a")));
      await assertFails(
        setDoc(doc(alice, "tenants/alice/posts/test"), { status: "published" }),
      );
      await assertFails(
        getDoc(
          doc(
            env.authenticatedContext("alice").firestore(),
            "tenants/alice/accounts/a",
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            env.unauthenticatedContext().firestore(),
            "tenants/alice/accounts/a",
          ),
        ),
      );
    } finally {
      await env.cleanup();
    }
  },
);
test(
  "concurrent workers publish once, enforce approval, isolate accounts and stop ambiguous retry",
  { skip: !enabled },
  async () => {
    initializeApp({ projectId: "demo-threads-agent" });
    const uid = "test-" + Date.now(),
      cfg = {
        encryptionKey: randomBytes(32).toString("base64"),
        aiKey: "",
        aiProvider: "gemini",
        aiModel: "",
      };
    const a = await saveAccount(uid, {
      displayName: "테스트 계정",
      topicCategories: ["여행"],
      enabled: true,
      dailyPostLimit: 5,
    });
    const source = await saveSource(uid, {
      siteName: "자료",
      sourceType: "idea",
      excerpt: "여행 가방 이야기",
    });
    assert.ok(source.id);
    let calls = 0;
    const proto = ThreadsPublisher.prototype;
    const originals = {
      profile: proto.profile,
      quota: proto.quota,
      create: proto.create,
      status: proto.status,
      publish: proto.publish,
      verify: proto.verify,
    };
    proto.profile = async () => ({ id: "123", username: "test" });
    proto.quota = async () => ({});
    proto.create = async () => "container-1";
    proto.status = async () => ({ status: "FINISHED" });
    proto.publish = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 30));
      return "post-1";
    };
    proto.verify = async () => ({
      id: "post-1",
      permalink: "https://www.threads.net/@test/post/1",
    });
    try {
      await connectAccount(uid, a.id, "test-token-with-sufficient-length", cfg);
      const first = await saveDraft(uid, {
        accountId: a.id,
        topic: "여행 체크",
        body: "가방을 닫기 전에 확인해야 할 준비물입니다.",
      });
      await assert.rejects(() =>
        transition(uid, first.id, "schedule", Date.now()),
      );
      await assert.rejects(() =>
        saveDraft("other", {
          accountId: a.id,
          topic: "외부",
          body: "다른 계정 접근",
        }),
      );
      await transition(uid, first.id, "approve");
      await transition(uid, first.id, "schedule", Date.now());
      await Promise.all([
        publishOne(uid, first.id, cfg),
        publishOne(uid, first.id, cfg),
      ]);
      assert.equal(calls, 1);
      assert.equal(
        (await root(uid).collection("posts").doc(first.id).get()).data()
          ?.status,
        "published",
      );
      const second = await saveDraft(uid, {
        accountId: a.id,
        topic: "철도 시간표",
        body: "금요일 저녁 출발 열차의 좌석 방향을 알아봅니다.",
      });
      await transition(uid, second.id, "approve");
      await transition(uid, second.id, "schedule", Date.now());
      proto.publish = async () => {
        calls++;
        throw new Error("connection reset after remote publish");
      };
      await publishOne(uid, second.id, cfg);
      const result = (
        await root(uid).collection("posts").doc(second.id).get()
      ).data()!;
      assert.equal(result.status, "failed");
      assert.equal(result.needsReview, true);
      await assert.rejects(() => transition(uid, second.id, "retry"));
      await publishOne(uid, second.id, cfg);
      assert.equal(calls, 2);
    } finally {
      Object.assign(proto, originals);
      await getFirestore().recursiveDelete(root(uid));
    }
  },
);

test(
  "AI output remains a draft and disabled accounts cannot publish",
  { skip: !enabled },
  async () => {
    const { generate } = await import("../src/service");
    const uid = "generation-" + Date.now(),
      cfg = {
        encryptionKey: randomBytes(32).toString("base64"),
        aiKey: "test-only",
        aiProvider: "gemini",
        aiModel: "test-model",
      };
    const source = await saveSource(uid, {
      siteName: "운영 자료",
      sourceType: "idea",
      excerpt: "서울역에서 출발하는 여행을 계획할 때 이동 시간을 점검한다.",
    });
    const a = await saveAccount(uid, {
      displayName: "생성 계정",
      topicCategories: ["여행"],
      sourceIds: [source.id],
      enabled: false,
    });
    const original = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
      if (
        String(input).startsWith("https://generativelanguage.googleapis.com/")
      )
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        topic: "출발 전 이동 시간",
                        body: "서울역까지 이동하는 시간을 먼저 확인해 보세요. 기차 시간에 맞춘 준비가 한결 편해집니다.",
                        includeLink: false,
                        linkReason: "자료에 공개 URL이 없습니다.",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      return original(input, options);
    };
    try {
      const p = await generate(uid, a.id, source.id, cfg);
      const saved = (
        await root(uid).collection("posts").doc(p.id).get()
      ).data()!;
      assert.equal(saved.status, "draft");
      assert.equal(saved.sourceId, source.id);
      await transition(uid, p.id, "approve");
      await transition(uid, p.id, "schedule", Date.now());
      assert.equal((await publishOne(uid, p.id, cfg)).skipped, true);
      assert.equal(
        (await root(uid).collection("posts").doc(p.id).get()).data()?.status,
        "queued",
      );
    } finally {
      globalThis.fetch = original;
      await getFirestore().recursiveDelete(root(uid));
    }
  },
);
