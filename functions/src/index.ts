import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret, defineString } from "firebase-functions/params";
import { timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";
import * as service from "./service";
initializeApp();
const encryption = defineSecret("THREADS_ENCRYPTION_KEY"),
  aiKey = defineSecret("AI_API_KEY"),
  schedulerKey = defineSecret("SCHEDULER_KEY");
const aiProvider = defineString("AI_PROVIDER", { default: "gemini" }),
  aiModel = defineString("AI_MODEL", { default: "" });
export const api = onRequest(
  {
    region: "asia-northeast3",
    timeoutSeconds: 300,
    memory: "512MiB",
    maxInstances: 3,
    minInstances: 0,
    secrets: [encryption, aiKey, schedulerKey],
    cors: false,
  },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    if (req.path === "/api/health" && req.method === "GET") {
      res.json({ ok: true, service: "threads-agent" });
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ error: "POST 요청이 필요합니다." });
      return;
    }
    if (Number(req.headers["content-length"] || 0) > 32768) {
      res.status(413).json({ error: "요청이 너무 큽니다." });
      return;
    }
    const config = () => ({
      encryptionKey: encryption.value(),
      aiKey: aiKey.value(),
      aiProvider: aiProvider.value(),
      aiModel: aiModel.value(),
    });
    try {
      if (req.path === "/api/worker") {
        const given = Buffer.from(req.get("X-Scheduler-Key") || ""),
          expected = Buffer.from(schedulerKey.value());
        if (
          !expected.length ||
          given.length !== expected.length ||
          !timingSafeEqual(given, expected)
        ) {
          res.status(401).json({ error: "Scheduler 인증 실패" });
          return;
        }
        res.json(await service.worker(config()));
        return;
      }
      const bearer = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
      if (!bearer) {
        res.status(401).json({ error: "로그인이 필요합니다." });
        return;
      }
      let user;
      try {
        user = await getAuth().verifyIdToken(bearer, true);
      } catch {
        res.status(401).json({ error: "로그인 세션이 만료되었습니다." });
        return;
      }
      if (user.operator !== true) {
        res
          .status(403)
          .json({ error: "관리자가 승인한 운영 계정만 사용할 수 있습니다." });
        return;
      }
      const uid = user.uid,
        b = req.body || {};
      let result: unknown;
      switch (req.path) {
        case "/api/accounts/save":
          result = await service.saveAccount(uid, b);
          break;
        case "/api/accounts/connect":
          result = await service.connectAccount(
            uid,
            String(b.accountId || ""),
            String(b.token || ""),
            config(),
          );
          break;
        case "/api/sources/save":
          result = await service.saveSource(uid, b);
          break;
        case "/api/settings/save":
          result = await service.saveSettings(uid, b);
          break;
        case "/api/posts/save":
          result = await service.saveDraft(uid, b);
          break;
        case "/api/posts/transition":
          result = await service.transition(
            uid,
            String(b.id || ""),
            String(b.action || ""),
            b.scheduledAt,
          );
          break;
        case "/api/posts/generate":
          result = await service.generate(
            uid,
            String(b.accountId || ""),
            String(b.sourceId || ""),
            config(),
          );
          break;
        case "/api/posts/test-publish": {
          const s = await service
            .root(uid)
            .collection("posts")
            .doc(String(b.id || ""))
            .get();
          if (s.data()?.status !== "approved") {
            res
              .status(409)
              .json({ error: "먼저 본문을 검수하고 승인해 주세요." });
            return;
          }
          await service.transition(uid, b.id, "schedule", Date.now());
          result = await service.publishOne(uid, b.id, config());
          break;
        }
        case "/api/posts/reconcile":
          result = await service.reconcile(
            uid,
            String(b.id || ""),
            String(b.threadsPostId || ""),
            config(),
          );
          break;
        default:
          res.status(404).json({ error: "지원하지 않는 요청입니다." });
          return;
      }
      res.json(result);
    } catch (error) {
      const safe =
        error instanceof ZodError
          ? "입력값을 확인해 주세요."
          : error instanceof Error && /^[가-힣]/.test(error.message)
            ? error.message
            : "요청 처리에 실패했습니다. 설정과 연결 상태를 확인해 주세요.";
      res.status(400).json({ error: safe });
    }
  },
);
