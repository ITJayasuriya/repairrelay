import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus, platform, arch, totalmem } from "node:os";

// Optional lab measurement inside the existing disposable local fixture runner.
// Seeding is excluded; this tests storage/sender/RPC costs, not UI/field Web Vitals.
export async function measureEventEnvelope(
  page,
  browser,
  local,
  actors,
  token,
  eventId,
  sql,
) {
  assert.equal(local.API_URL, "http://127.0.0.1:54321");
  assert.equal(actors.length, 10);
  const caseIds = Array.from({ length: 500 }, () => randomUUID());
  const ids = actors.map((id) => `'${id}'`).join(",");
  sql(`begin;
    insert into public.events(id,owner_id,title,event_date,timezone,next_ticket_no) values('${eventId}','${actors[0]}','Synthetic envelope fixture','2026-12-28','Asia/Colombo',501);
    insert into public.event_members(event_id,user_id,role) select '${eventId}',id,'coordinator' from auth.users where id in (${ids}) and id <> '${actors[0]}';
    insert into public.repair_cases(id,event_id,ticket_no,category,fault)
      select id,'${eventId}',ordinality,'Electronics','Synthetic dial fixture' from unnest(array[${caseIds.map((id) => `'${id}'::uuid`).join(",")}]) with ordinality as fixture(id,ordinality);
    insert into public.case_notes(id,event_id,case_id,author_id,body)
      select gen_random_uuid(),'${eventId}',id,'${actors[0]}','Synthetic starting note' from public.repair_cases cross join generate_series(1,10) where event_id='${eventId}';
    commit;`);
  const browserSamples = await page.evaluate(
    async ({ config, accountId, accessToken, eventId, caseIds }) => {
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      const { activateTeamAccount, cacheTeamBootstrap } =
        await import("/src/local/team-cache.ts");
      const { readTeamWorkspace, queueTeamIntent } =
        await import("/src/local/team-outbox.ts");
      const { syncTeamEvent } = await import("/src/sync/team-sync.ts");
      const transport = await createTeamTransport(
        config,
        accountId,
        accessToken,
      );
      const session = await activateTeamAccount(accountId);
      const bootstrapAndCache = [],
        cachedRestore = [],
        localSave = [];
      for (let sample = 0; sample < 5; sample++) {
        let started = performance.now();
        await cacheTeamBootstrap(
          session,
          eventId,
          await transport.bootstrap(eventId),
        );
        bootstrapAndCache.push(performance.now() - started);
        started = performance.now();
        const workspace = await readTeamWorkspace(session, eventId);
        cachedRestore.push(performance.now() - started);
        if (
          workspace.snapshot.cases.length !== 500 ||
          workspace.snapshot.notes.length !== 5000
        )
          throw new Error("Envelope seed mismatch");
      }
      for (let i = 0; i < 100; i++) {
        const started = performance.now();
        await queueTeamIntent(session, eventId, {
          commandId: crypto.randomUUID(),
          caseId: caseIds[i],
          kind: "note",
          payload: { body: "Synthetic measured pending note" },
        });
        localSave.push(performance.now() - started);
      }
      const started = performance.now();
      await syncTeamEvent(session, eventId, transport);
      const sync100 = performance.now() - started;
      const final = await readTeamWorkspace(session, eventId);
      if (
        final.pending.length !== 0 ||
        final.snapshot.cursor !== 100 ||
        final.snapshot.notes.length !== 5100
      )
        throw new Error("Incomplete measured sync");
      return { bootstrapAndCache, cachedRestore, localSave, sync100 };
    },
    {
      config: { url: local.API_URL, publishableKey: local.ANON_KEY },
      accountId: actors[0],
      accessToken: token(actors[0]),
      eventId,
      caseIds,
    },
  );
  const concurrentStarted = performance.now();
  const actorSamples = await Promise.all(
    actors.map(async (actor, index) => {
      const started = performance.now();
      const requestSamples = [];
      for (let i = 0; i < 10; i++) {
        const requestStarted = performance.now();
        const response = await fetch(
          `${local.API_URL}/rest/v1/rpc/apply_repair_command`,
          {
            method: "POST",
            headers: {
              apikey: local.ANON_KEY,
              Authorization: `Bearer ${token(actor)}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              p_event_id: eventId,
              p_command_id: randomUUID(),
              p_case_id: caseIds[index * 10 + i],
              p_base_version: 0,
              p_kind: "note",
              p_payload: { body: "Synthetic concurrent note" },
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
        assert.equal(response.status, 200);
        assert.equal((await response.json()).status, "applied");
        requestSamples.push(performance.now() - requestStarted);
      }
      return {
        actor_index: index,
        total_ms: performance.now() - started,
        request_ms: requestSamples,
      };
    }),
  );
  const concurrent100 = performance.now() - concurrentStarted;
  assert.equal(
    sql(`select change_seq from public.events where id='${eventId}';`),
    "200",
  );
  assert.equal(
    sql(
      `select count(*) from public.applied_commands where event_id='${eventId}';`,
    ),
    "200",
  );
  assert.equal(
    sql(`select count(*) from public.case_notes where event_id='${eventId}';`),
    "5200",
  );
  const stats = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      count: values.length,
      p50_ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
      p95_ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
      max_ms: sorted.at(-1),
    };
  };
  const report = {
    measured_at: new Date().toISOString(),
    revision: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    application_source_dirty:
      execFileSync("git", ["status", "--porcelain", "--", "src"], {
        encoding: "utf8",
      }).trim().length > 0,
    environment: {
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      cpu_count: cpus().length,
      ram_bytes: totalmem(),
      node: process.version,
      browser: browser.version(),
      network:
        "Unthrottled localhost REST through local Supabase/Docker; no WAN or CPU throttling",
      build:
        "Vite development modules; pure storage/sender APIs, no rendering or React timings",
    },
    fixture: {
      initial_cases: 500,
      initial_notes: 5000,
      actors: 10,
      foreground_pending_commands: 100,
      concurrent_actor_commands: 100,
      seed: "Direct SQL synthetic snapshot, excluded from timing; mutations use actual authenticated RPCs",
    },
    samples: {
      bootstrap_and_cache_ms: browserSamples.bootstrapAndCache,
      cached_restore_ms: browserSamples.cachedRestore,
      local_save_ms: browserSamples.localSave,
      foreground_sync_100_ms: browserSamples.sync100,
      concurrent_100_ms: concurrent100,
      concurrent_actors: actorSamples,
    },
    statistics: {
      bootstrap_and_cache: stats(browserSamples.bootstrapAndCache),
      cached_restore: stats(browserSamples.cachedRestore),
      local_save: stats(browserSamples.localSave),
    },
    targets: {
      local_save_p95_below_150ms: stats(browserSamples.localSave).p95_ms < 150,
      cached_restore_max_below_2000ms:
        Math.max(...browserSamples.cachedRestore) < 2000,
      foreground_100_below_30000ms: browserSamples.sync100 < 30000,
    },
    limits: [
      "Single desktop lab run; not phone or WAN evidence",
      "Five restore samples and one sync/concurrent batch are a baseline, not a throughput guarantee",
      "Does not measure UI render, PWA cold boot, browser input acknowledgment or field Web Vitals",
    ],
  };
  await mkdir("docs/evidence", { recursive: true });
  const output = `docs/evidence/event-envelope-${report.measured_at.replaceAll(":", "-")}.json`;
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(
    `PASS: envelope integrity verified; raw lab measurement saved to ${output}`,
  );
  console.log(
    JSON.stringify({
      statistics: report.statistics,
      foreground_sync_100_ms: browserSamples.sync100,
      concurrent_100_ms: concurrent100,
      targets: report.targets,
    }),
  );
}
