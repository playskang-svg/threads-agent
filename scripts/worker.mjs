const base = process.env.WORKER_URL,
  key = process.env.SCHEDULER_KEY;
if (!base || !key)
  throw new Error("WORKER_URL and SCHEDULER_KEY must be configured.");
const url = new URL(base);
if (url.protocol !== "https:" || !url.pathname.endsWith("/api/worker"))
  throw new Error("WORKER_URL must be an HTTPS /api/worker endpoint.");
const response = await fetch(url, {
  method: "POST",
  redirect: "error",
  headers: { "X-Scheduler-Key": key, "Content-Type": "application/json" },
  body: "{}",
  signal: AbortSignal.timeout(310000),
});
if (!response.ok) {
  console.error(`Worker failed: HTTP ${response.status}`);
  process.exit(1);
}
const result = await response.json();
console.log(
  JSON.stringify({
    published: result.published || 0,
    generated: result.generated || 0,
    failed: result.failed || 0,
    skipped: !!result.skipped,
  }),
);
if (result.failed) process.exitCode = 1;
