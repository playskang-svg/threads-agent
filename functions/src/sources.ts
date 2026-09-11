import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { Agent, fetch } from "undici";
import { XMLParser } from "fast-xml-parser";
import { publicUrl } from "./domain";
export function publicAddress(address: string) {
  try {
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}
export async function fetchSource(raw: string): Promise<string> {
  let url = publicUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url),
      addresses = await lookup(u.hostname.replace(/^\[|\]$/g, ""), {
        all: true,
      });
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new Error("내부 네트워크 주소는 콘텐츠 소스로 사용할 수 없습니다.");
    const pinned = addresses[0];
    const dispatcher = new Agent({
      connect: {
        lookup: (_host, options, cb) => {
          if ((options as { all?: boolean }).all)
            (cb as Function)(null, [pinned]);
          else cb(null, pinned.address, pinned.family);
        },
      },
    });
    try {
      const response = await fetch(url, {
        dispatcher,
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
        headers: { "User-Agent": "ThreadsDesk/1.0 (+content-source-reader)" },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error("잘못된 이동 주소입니다.");
        url = publicUrl(new URL(location, url).toString());
        continue;
      }
      if (!response.ok)
        throw new Error(`콘텐츠 소스 응답 오류 (${response.status})`);
      const type = response.headers.get("content-type") || "";
      if (!/text|xml|json/.test(type))
        throw new Error("텍스트 또는 RSS 소스가 필요합니다.");
      let total = 0;
      const chunks: Buffer[] = [];
      if (response.body)
        for await (const c of response.body) {
          total += c.length;
          if (total > 1000000) throw new Error("콘텐츠 소스가 너무 큽니다.");
          chunks.push(Buffer.from(c));
        }
      return Buffer.concat(chunks).toString("utf8");
    } finally {
      await dispatcher.close();
    }
  }
  throw new Error("리디렉션이 너무 많습니다.");
}
export function stripHtml(s: string) {
  return s
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export async function sourceText(source: {
  sourceType: string;
  url: string;
  excerpt: string;
}) {
  if (source.excerpt.trim()) return source.excerpt.slice(0, 12000);
  if (source.sourceType === "idea")
    throw new Error("아이디어 내용을 입력해 주세요.");
  const raw = await fetchSource(source.url);
  if (source.sourceType === "rss") {
    const parsed = new XMLParser({
      ignoreAttributes: true,
      processEntities: false,
    }).parse(raw);
    return stripHtml(JSON.stringify(parsed)).slice(0, 12000);
  }
  return stripHtml(raw).slice(0, 12000);
}
