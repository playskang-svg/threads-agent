import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  encrypt,
  decrypt,
  qualityIssue,
  similarity,
  localDay,
  retryDecision,
  UpstreamError,
  accountSchema,
  publicUrl,
} from "../src/domain";
import { publicAddress } from "../src/sources";
const policy = { enabled: true, maxInRecent: 3, repeatWindow: 10 };
test("encrypted tokens cannot be decrypted across tenants or with a modified tag", () => {
  const key = randomBytes(32).toString("base64");
  const box = encrypt("secret-token", key, "alice/account");
  assert.equal(decrypt(box, key, "alice/account"), "secret-token");
  assert.throws(() => decrypt(box, key, "bob/account"));
  assert.throws(() =>
    decrypt(
      { ...box, tag: randomBytes(16).toString("base64") },
      key,
      "alice/account",
    ),
  );
  assert.ok(!JSON.stringify(box).includes("secret-token"));
});
test("duplicate hook and paraphrased body are rejected", () => {
  const body = "기차를 타기 전에 확인하는 여행 준비 이야기";
  assert.equal(similarity(body, body), 1);
  assert.ok(
    qualityIssue(
      { topic: "여행", body: body + "\n다른 마무리" },
      [{ topic: "준비", body: body + "\n원래 마무리" }],
      policy,
    ),
  );
});
test("URLs cannot bypass disabled link policy inside body", () => {
  assert.ok(
    qualityIssue(
      { topic: "정보", body: "이 주소 https://example.com 확인" },
      [],
      policy,
    ),
  );
});
test("tracking variants count as repeated links", () => {
  assert.ok(
    qualityIssue(
      {
        topic: "새 정보",
        body: "기차 좌석의 방향을 확인하는 방법입니다.",
        link: "https://example.com/article?utm_source=threads",
      },
      [
        {
          topic: "과거",
          body: "전혀 다른 설명입니다.",
          link: "https://example.com/article",
        },
      ],
      policy,
    ),
  );
});
test("link ratio is an editable editorial rule", () => {
  assert.ok(
    qualityIssue(
      { topic: "가", body: "새로운 단문", link: "https://example.com/a" },
      [],
      { ...policy, maxInRecent: 0 },
    ),
  );
  assert.equal(
    qualityIssue({ topic: "가", body: "새로운 단문" }, [], {
      ...policy,
      enabled: false,
    }),
    null,
  );
});
test("retry never republishes ambiguous results or retries auth failures", () => {
  assert.equal(
    retryDecision(new UpstreamError("transient", 503), 1, true).retry,
    false,
  );
  assert.equal(
    retryDecision(new UpstreamError("auth", 401), 1, false).retry,
    false,
  );
  assert.equal(
    retryDecision(new UpstreamError("rate_limit", 429), 1, false).delayMs,
    3600000,
  );
  assert.equal(
    retryDecision(new UpstreamError("transient", 503), 3, false).retry,
    false,
  );
  assert.equal(
    retryDecision(new UpstreamError("transient", 503), 1, false).retry,
    true,
  );
});
test("daily budgets follow account timezone", () => {
  assert.equal(
    localDay(Date.parse("2026-09-10T16:00:00Z"), "Asia/Seoul"),
    "2026-09-11",
  );
  assert.equal(
    localDay(Date.parse("2026-09-10T16:00:00Z"), "America/Los_Angeles"),
    "2026-09-10",
  );
});
test("input limits and timezone validation", () => {
  assert.equal(
    accountSchema.safeParse({
      displayName: "A",
      topicCategories: [],
      timezone: "invalid",
    }).success,
    false,
  );
  assert.throws(() => publicUrl("http://localhost"));
  assert.throws(() => publicUrl("https://user:pass@example.com"));
});
test("source fetch blocks loopback, private, link local and mapped IPv6", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "100.64.0.1",
  ])
    assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("8.8.8.8"), true);
});
