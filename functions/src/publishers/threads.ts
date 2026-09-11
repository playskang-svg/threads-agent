import { UpstreamError } from "../domain";
const base = "https://graph.threads.net/v1.0";
export class ThreadsPublisher {
  constructor(private token: string) {}
  async request(
    path: string,
    method = "GET",
    params: Record<string, string> = {},
  ) {
    const url = new URL(`${base}/${path}`);
    if (method === "GET")
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let r: Response;
    try {
      r = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${this.token}` },
        body: method === "POST" ? new URLSearchParams(params) : undefined,
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw new UpstreamError("transient", 0);
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) {
      const code = data.error?.code;
      throw new UpstreamError(
        r.status === 429 || [4, 17, 32, 613].includes(code)
          ? "rate_limit"
          : r.status === 401 || r.status === 403 || code === 190
            ? "auth"
            : r.status >= 500
              ? "transient"
              : "permanent",
        r.status,
      );
    }
    return data;
  }
  async profile() {
    const p = await this.request("me", "GET", { fields: "id,username" });
    if (!p.id) throw new UpstreamError("permanent", 502);
    return p as { id: string; username: string };
  }
  async quota(userId: string) {
    const q = await this.request(`${userId}/threads_publishing_limit`, "GET", {
      fields: "quota_usage,config",
    });
    const v = q.data?.[0];
    if (
      typeof v?.quota_usage !== "number" ||
      typeof v?.config?.quota_total !== "number"
    )
      throw new UpstreamError("permanent", 502);
    if (v.quota_usage >= v.config.quota_total)
      throw new UpstreamError("rate_limit", 429);
    return v;
  }
  async create(userId: string, body: string, link: string) {
    const p: Record<string, string> = { media_type: "TEXT", text: body };
    if (link) p.link_attachment = link;
    const r = await this.request(`${userId}/threads`, "POST", p);
    if (!r.id) throw new UpstreamError("permanent", 502);
    return String(r.id);
  }
  async status(containerId: string) {
    return this.request(containerId, "GET", { fields: "status,error_message" });
  }
  async publish(userId: string, containerId: string) {
    const r = await this.request(`${userId}/threads_publish`, "POST", {
      creation_id: containerId,
    });
    if (!r.id) throw new UpstreamError("transient", 502);
    return String(r.id);
  }
  async verify(postId: string) {
    return this.request(postId, "GET", {
      fields: "id,permalink,text,timestamp",
    });
  }
}
