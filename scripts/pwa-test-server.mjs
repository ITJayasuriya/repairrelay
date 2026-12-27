// Disposable secret-free production builds. Control endpoints exist only here.
import { build } from "vite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, extname, resolve, sep } from "node:path";

// Test builds deliberately exclude connected-service configuration.
process.env.VITE_SUPABASE_URL = "";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "";
const directory = await mkdtemp(join(tmpdir(), "repairrelay-pwa-"));
for (const version of ["one", "two"]) {
  await build({
    build: { outDir: join(directory, version), emptyOutDir: true },
    plugins: [
      {
        name: "test-build-marker",
        transformIndexHtml() {
          return [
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
let version = "one";
let broken = false;
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:4175");
  response.setHeader("Cache-Control", "no-store");
  if (url.pathname.startsWith("/__pwa/release/") && request.method === "POST") {
    version = url.pathname.endsWith("two") ? "two" : "one";
    broken = url.searchParams.has("broken");
    response.end("ok");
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
