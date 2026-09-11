import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const project = process.argv[2];
if (
  !project ||
  !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
  project.startsWith("demo-")
)
  throw new Error("Pass the approved production Firebase project ID.");
const rc = JSON.parse(readFileSync(".firebaserc", "utf8"));
if (rc.projects?.default !== project)
  throw new Error("Project ID does not match .firebaserc.");
const env = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
if (
  /NEXT_PUBLIC_USE_EMULATORS\s*=\s*true/.test(env) ||
  !env.includes(`NEXT_PUBLIC_FIREBASE_PROJECT_ID=${project}`)
)
  throw new Error(
    "Production .env.local configuration must match the target project, with emulators disabled.",
  );
function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${cmd} failed`);
}
run("git", ["pull", "--ff-only", "origin", "main"]);
const branch = spawnSync("git", ["branch", "--show-current"], {
  encoding: "utf8",
}).stdout.trim();
const dirty = spawnSync(
  "git",
  ["--no-optional-locks", "status", "--porcelain"],
  { encoding: "utf8" },
).stdout.trim();
if (branch !== "main" || dirty)
  throw new Error("Deploy only clean main. Commit and push changes first.");
const head = spawnSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).stdout.trim();
const remoteHead = spawnSync("git", ["rev-parse", "origin/main"], {
  encoding: "utf8",
}).stdout.trim();
if (head !== remoteHead)
  throw new Error("Push all local main commits before deployment.");
run("npm", ["run", "check"]);
run("firebase", [
  "deploy",
  "--only",
  "hosting,functions:threads-agent,firestore",
  "--project",
  project,
]);
const r = await fetch(`https://${project}.web.app/api/health`);
if (!r.ok || (await r.json()).service !== "threads-agent")
  throw new Error("Live API verification failed.");
console.log(`Verified: https://${project}.web.app`);
