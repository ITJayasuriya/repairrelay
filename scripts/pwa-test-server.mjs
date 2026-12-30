// Disposable secret-free production builds. Control endpoints exist only here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { build } from "vite";
import { mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, extname, resolve, sep } from "node:path";

// Synthetic public configuration only; never connect these builds to a real service.
process.env.VITE_SUPABASE_URL = "http://127.0.0.1:4175";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "synthetic-public-test";
const rollbackRef = process.env.REPAIRRELAY_ROLLBACK_REF;
if (
  process.env.npm_lifecycle_event?.startsWith("test:rollback") &&
  !rollbackRef
)
  throw new Error(
    "Set REPAIRRELAY_ROLLBACK_REF to a reviewed compatible PWA commit before running the rollback rehearsal.",
  );
const directory = await mkdtemp(join(tmpdir(), "repairrelay-pwa-"));
const currentSha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
let previousSha = currentSha,
  previousRoot = process.cwd();
try {
  if (rollbackRef) {
    previousSha = execFileSync(
      "git",
      ["rev-parse", "--verify", "--end-of-options", `${rollbackRef}^{commit}`],
      { encoding: "utf8" },
    ).trim();
    assert.notEqual(
      previousSha,
      currentSha,
      "Rollback needs two different reviewed source revisions.",
    );
    previousRoot = join(directory, "previous-source");
    await mkdir(previousRoot);
    const archive = execFileSync("git", ["archive", previousSha], {
      maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", previousRoot], { input: archive });
    assert.deepEqual(
      await readFile(join(previousRoot, "package-lock.json")),
      await readFile("package-lock.json"),
      "Rehearsal requires the same checked dependency lock; build changed dependencies independently.",
    );
    await symlink(
      resolve("node_modules"),
      join(previousRoot, "node_modules"),
      "dir",
    );
  }
  for (const version of ["one", "two"]) {
    const revision = version === "one" ? previousSha : currentSha;
    await build({
      root: version === "one" ? previousRoot : process.cwd(),
      define: { __APP_REVISION__: JSON.stringify(revision.slice(0, 7)) },
      build: { outDir: join(directory, version), emptyOutDir: true },
      plugins: [
        {
          name: "test-build-marker",
          transformIndexHtml() {
            return [
              {
                tag: "meta",
                attrs: { name: "pwa-test-revision", content: revision },
                injectTo: "head",
              },
              {
                tag: "meta",
                attrs: { name: "pwa-test-version", content: version },
                injectTo: "head",
              },
            ];
          },
        },
      ],
    });
  }
} catch {
  await rm(directory, { recursive: true, force: true });
  throw new Error(
    "Disposable PWA build failed; check the reviewed reference, dependency lock and build output.",
  );
}
let version = "one";
let broken = false;
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
async function fixtureInput(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:4175");
  response.setHeader("Cache-Control", "no-store");
  if (url.pathname.startsWith("/__pwa/release/") && request.method === "POST") {
    version = url.pathname.endsWith("two") ? "two" : "one";
    broken = url.searchParams.has("broken");
    response.end("ok");
    return;
  }
  if (url.pathname === "/rest/v1/rpc/delete_repair_event") {
    const input = await fixtureInput(request);
    assert.equal(input.p_event_id, "20000000-0000-4000-8000-000000000003");
    assert.equal(input.p_expected_change_seq, 3);
    assert.equal(input.p_expected_membership_version, 1);
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        status: "deleted",
        event_id: input.p_event_id,
        owner_id: "10000000-0000-4000-8000-000000000001",
        command_id: input.p_command_id,
        deleted_at: "2026-12-30T12:00:00Z",
      }),
    );
    return;
  }
  if (url.pathname === "/rest/v1/rpc/apply_repair_command") {
    response.writeHead(503, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        message: "Synthetic unavailable; retain frozen request.",
      }),
    );
    return;
  }
  if (url.pathname === "/rest/v1/rpc/read_repair_protocol") {
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({ command_versions: [1], snapshot_versions: [1] }),
    );
    return;
  }
  if (
    url.pathname === "/auth/v1/user" ||
    url.pathname === "/rest/v1/rpc/bootstrap_repair_event"
  ) {
    response.setHeader("Content-Type", "application/json");
    const accountId = "10000000-0000-4000-8000-000000000001";
    const retention =
      url.pathname === "/rest/v1/rpc/bootstrap_repair_event" &&
      (await fixtureInput(request)).p_event_id ===
        "20000000-0000-4000-8000-000000000003";
    response.end(
      JSON.stringify(
        url.pathname === "/auth/v1/user"
          ? { id: accountId }
          : {
              schema_version: 1,
              role: "owner",
              cursor: retention ? 3 : 0,
              cases: [],
              notes: [],
              event: {
                id: retention
                  ? "20000000-0000-4000-8000-000000000003"
                  : "20000000-0000-4000-8000-000000000002",
                owner_id: accountId,
                title: "Saved repair bench",
                event_date: "2026-12-28",
                timezone: "Asia/Colombo",
                status: retention ? "closed" : "open",
                membership_version: retention ? 1 : 0,
                change_seq: retention ? 3 : 0,
                next_ticket_no: 1,
                created_at: "2026-12-28T00:00:00Z",
              },
            },
      ),
    );
    return;
  }
  if (url.pathname === "/api/probe" || url.pathname === "/auth/callback") {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ source: "network", method: request.method }));
    return;
  }
  if (broken && url.pathname === "/index.html") {
    response.writeHead(503);
    response.end("fixture installation failure");
    return;
  }
  let name = decodeURIComponent(url.pathname).slice(1);
  if (
    !name ||
    name === "demo" ||
    name === "events" ||
    name.startsWith("events/")
  )
    name = "index.html";
  const root = resolve(directory, version);
  const path = resolve(root, name);
  if (!path.startsWith(root + sep)) {
    response.writeHead(403);
    response.end();
    return;
  }
  try {
    const data = await readFile(path);
    response.setHeader(
      "Content-Type",
      types[extname(name)] || "application/octet-stream",
    );
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end("missing fixture asset");
  }
});
server.on("error", async (error) => {
  await rm(directory, { recursive: true, force: true });
  console.error(error);
  process.exit(1);
});
server.listen(4175, "127.0.0.1");
async function stop() {
  server.close();
  await rm(directory, { recursive: true, force: true });
  process.exit();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
