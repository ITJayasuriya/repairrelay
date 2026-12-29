// A separate, uniquely named local Supabase stack; never reset/link/push a database.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const root = process.cwd();
const source = await readFile("supabase/config.toml", "utf8");
assert.match(source, /^project_id = "repairrelay"$/m);
const projectId = `repairrelay-fresh-${randomUUID().slice(0, 8)}`;
const directory = await mkdtemp(join(tmpdir(), "repairrelay-fresh-"));
const container = `supabase_db_${projectId}`;
const run = promisify(execFile);
const cli = async (...args) =>
  run("npx", ["--no-install", "supabase", "--workdir", directory, ...args], {
    cwd: root,
    maxBuffer: 16 * 1024 * 1024,
  });
const sql = (input) =>
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-X",
      "-qAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  );
const migrations = [];
const tests = [];
let started = false,
  phase = "prepare";
let evidence;
try {
  await cp("supabase/migrations", join(directory, "supabase/migrations"), {
    recursive: true,
  });
  const config = source
    .replace(/^project_id = "repairrelay"$/m, `project_id = "${projectId}"`)
    .replace(/543(\d{2})/g, "553$1")
    .replace(/^inspector_port = 8083$/m, "inspector_port = 8183");
  await writeFile(join(directory, "supabase/config.toml"), config);
  // No credentials, ignored .temp/.branches or application fixtures are copied.
  await writeFile(
    join(directory, "supabase/seed.sql"),
    "-- Intentionally empty disposable verification database.\n",
  );
  for (const name of (await readdir("supabase/migrations")).sort()) {
    const content = await readFile(join("supabase/migrations", name));
    migrations.push({
      name,
      sha256: createHash("sha256").update(content).digest("hex"),
    });
  }
  phase = "fresh local start";
  console.log(
    "Starting separate disposable database/Auth/REST on ports55321–55322; credentials suppressed.",
  );
  started = true;
  await cli(
    "start",
    "--exclude",
    "realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor",
  );
  assert.equal(sql("select count(*) from public.events;").trim(), "0");
  const applied = sql(
    "select string_agg(version,',' order by version) from supabase_migrations.schema_migrations;",
  ).trim();
  assert.equal(
    applied,
    migrations.map(({ name }) => name.split("_")[0]).join(","),
  );
  console.log(
    `Fresh start applied all${migrations.length}committed migrations with zero repair events.`,
  );
  phase = "fresh SQL/RLS suites";
  for (const name of (await readdir("supabase/tests"))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    sql(await readFile(join("supabase/tests", name), "utf8"));
    tests.push({ name, result: "passed" });
    console.log(`PASS: fresh database ${name}`);
  }
  assert.equal(sql("select count(*) from public.events;").trim(), "0");
  evidence = {
    recorded_at: new Date().toISOString(),
    application_revision: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    method:
      "Separate new local Supabase stack; copied committed config/migrations only, remapped ports553xx, empty seed; no existing database/env/history/credentials reused. Installed Docker images/CLI reused; not a clean-machine installation. SQL tests rollback fixtures.",
    migrations,
    tests,
    result: "passed",
    excluded_services: [
      "realtime",
      "storage-api",
      "imgproxy",
      "mailpit",
      "postgres-meta",
      "studio",
      "edge-runtime",
      "logflare",
      "vector",
      "supavisor",
    ],
    limits:
      "Fresh SQL/RLS suites only; browser/race suites use original disposable stack. No hosted migration/OAuth or phone validation.",
  };
} catch {
  // CLI start/status may contain credentials: never print command output or error objects.
  console.error(
    `Fresh database verification failed during ${phase}; no hosted service was used.`,
  );
  process.exitCode = 1;
} finally {
  let cleanupComplete = !started;
  if (started) {
    try {
      await cli("stop", "--no-backup");
      console.log("Removed only this run's disposable stack and volumes.");
      cleanupComplete = true;
    } catch {
      console.error(
        `Cleanup needs attention: local project${projectId}, directory${directory}.`,
      );
      process.exitCode = 1;
    }
  }
  if (cleanupComplete) await rm(directory, { recursive: true, force: true });
}

if (evidence && !process.exitCode) {
  await writeFile(
    resolve(
      `docs/evidence/fresh-database-${evidence.recorded_at.slice(0, 10)}.json`,
    ),
    JSON.stringify(
      {
        ...evidence,
        cleanup:
          "Own disposable stack/volumes/temp directory removed; original stack preserved.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "PASS: fresh database migration chain and SQL/RLS suites; evidence saved after cleanup.",
  );
}
