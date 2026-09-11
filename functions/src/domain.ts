import { z } from "zod";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
export const linkPolicy = z.object({
  enabled: z.boolean().default(true),
  maxInRecent: z.number().int().min(0).max(10).default(3),
  repeatWindow: z.number().int().min(1).max(100).default(10),
});
export const accountSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  topicCategories: z.array(z.string().trim().min(1).max(100)).max(20),
  tone: z.string().max(300).default("친근하고 정확하게"),
  dailyPostLimit: z.number().int().min(1).max(100).default(3),
  timezone: z
    .string()
    .refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return true;
      } catch {
        return false;
      }
    })
    .default("Asia/Seoul"),
  enabled: z.boolean().default(false),
  sourceIds: z
    .array(z.string().regex(/^[\w-]+$/))
    .max(30)
    .default([]),
  linkPolicy: linkPolicy.default({
    enabled: true,
    maxInRecent: 3,
    repeatWindow: 10,
  }),
  generationEnabled: z.boolean().default(false),
  generationIntervalHours: z.number().int().min(1).max(168).default(24),
});
export const sourceSchema = z.object({
  siteName: z.string().trim().min(1).max(100),
  sourceType: z.enum(["idea", "website", "rss"]),
  url: z.string().max(2000).default(""),
  category: z.string().max(100).default(""),
  excerpt: z.string().max(12000).default(""),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(100).default(50),
});
export const postSchema = z.object({
  accountId: z.string().regex(/^[\w-]+$/),
  topic: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(500),
  link: z.string().max(2000).default(""),
});
export const settingsSchema = z.object({
  linkPolicy: linkPolicy,
  requireApproval: z.literal(true).default(true),
});
export type Account = z.infer<typeof accountSchema>;
export type Content = { body: string; topic: string; link?: string };
export function publicUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    throw new Error("HTTPS 공개 URL만 사용할 수 있습니다.");
  return u.toString();
}
const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function similarity(a: string, b: string) {
  const grams = (s: string) =>
    new Set(
      Array.from({ length: Math.max(0, s.length - 2) }, (_, i) =>
        s.slice(i, i + 3),
      ),
    );
  const x = grams(normalize(a)),
    y = grams(normalize(b));
  if (!x.size || !y.size) return normalize(a) === normalize(b) ? 1 : 0;
  return [...x].filter((v) => y.has(v)).length / Math.min(x.size, y.size);
}
export function qualityIssue(
  post: Content,
  recent: Content[],
  policy: z.infer<typeof linkPolicy>,
): string | null {
  if (Array.from(post.body).length > 500 || !post.body.trim())
    return "본문은 1~500자로 작성해 주세요.";
  if (/https?:\/\//i.test(post.body))
    return "본문 URL은 링크 필드로 분리해 주세요.";
  const hook = post.body.split("\n")[0],
    cta = post.body.split("\n").at(-1) || "";
  if (
    recent.some(
      (p) =>
        similarity(p.body, post.body) > 0.82 ||
        similarity(p.body.split("\n")[0], hook) > 0.88,
    )
  )
    return "최근 글과 본문 또는 첫 문장이 너무 비슷합니다.";
  if (
    recent
      .slice(0, 5)
      .filter((p) => normalize(p.topic) === normalize(post.topic)).length >= 2
  )
    return "최근 같은 주제가 반복되었습니다.";
  if (
    cta.length > 12 &&
    recent.slice(0, 5).some((p) => p.body.split("\n").at(-1) === cta)
  )
    return "최근 글과 마무리 문장이 같습니다.";
  if (post.link) {
    publicUrl(post.link);
    if (!policy.enabled) return "이 계정은 링크 사용이 꺼져 있습니다.";
    if (
      recent
        .slice(0, policy.repeatWindow)
        .some(
          (p) => p.link && canonicalUrl(p.link) === canonicalUrl(post.link!),
        )
    )
      return "최근 사용한 링크입니다.";
    if (recent.slice(0, 10).filter((p) => p.link).length >= policy.maxInRecent)
      return "운영자가 설정한 최근 링크 사용 상한에 도달했습니다.";
  }
  return null;
}
export function canonicalUrl(s: string) {
  const u = new URL(s);
  u.hash = "";
  for (const k of [...u.searchParams.keys()])
    if (k.startsWith("utm_")) u.searchParams.delete(k);
  return u.toString();
}
export function encrypt(token: string, key: string, aad: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    data: data.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}
export function decrypt(
  box: { iv: string; data: string; tag: string },
  key: string,
  aad: string,
) {
  const d = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key, "base64"),
    Buffer.from(box.iv, "base64"),
  );
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([
    d.update(Buffer.from(box.data, "base64")),
    d.final(),
  ]).toString("utf8");
}
export function localDay(ms: number, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}
export class UpstreamError extends Error {
  constructor(
    public category: "auth" | "rate_limit" | "transient" | "permanent",
    public status: number,
  ) {
    super(`외부 API 오류: ${category} (${status})`);
  }
}
export function retryDecision(
  error: unknown,
  count: number,
  publishAttempted: boolean,
) {
  const kind = error instanceof UpstreamError ? error.category : "transient";
  return {
    retry:
      !publishAttempted &&
      count < 3 &&
      (kind === "transient" || kind === "rate_limit"),
    review: publishAttempted,
    delayMs:
      kind === "rate_limit" ? 3600000 : Math.min(3600000, 60000 * 2 ** count),
    category: kind,
  };
}
