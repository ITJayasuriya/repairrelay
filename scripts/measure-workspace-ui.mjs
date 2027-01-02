import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform, totalmem } from "node:os";
import { expect } from "@playwright/test";

// Actual production UI and disposable local Auth/Postgres. No imported dev APIs.
export async function measureWorkspaceUI(
  browser,
  origin,
  local,
  actors,
  password,
  sql,
) {
  assert.equal(local.API_URL, "http://127.0.0.1:54321");
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const login = await fetch(
    `${local.API_URL}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: local.ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: `${actors[0]}@example.invalid`, password }),
      signal: AbortSignal.timeout(10000),
    },
  );
  assert.equal(login.status, 200);
  const identity = await login.json();
  assert.equal(identity.user.id, actors[0]);
  const profiles = [
    { name: "localhost", cpu: 1, latency: 0, download: -1, upload: -1 },
    {
      name: "constrained",
      cpu: 4,
      latency: 150,
      download: 200000,
      upload: 93750,
    },
  ];
  const results = [];
  for (const profile of profiles) {
    const eventId = randomUUID();
    let context;
    try {
      sql(`begin;
        insert into public.events(id,owner_id,title,event_date,timezone,next_ticket_no)
          values('${eventId}','${actors[0]}','Synthetic UI bench','2026-12-31','Asia/Colombo',501);
        insert into public.repair_cases(id,event_id,ticket_no,category,fault,assigned_to)
          select gen_random_uuid(),'${eventId}',i,'Electronics','Synthetic UI fault ' || i,
            case when i % 3 = 0 then null when i % 3 = 1 then '${actors[0]}'::uuid else '${actors[1]}'::uuid end
          from generate_series(1,500) as i;
        insert into public.case_notes(id,event_id,case_id,author_id,body)
          select gen_random_uuid(),'${eventId}',id,'${actors[0]}','Synthetic starting note'
          from public.repair_cases cross join generate_series(1,10) where event_id='${eventId}';
        commit;`);
      // Isolate cold HTTP/CPU costs from worker caches. PWA offline/rollback is
      // independently verified by the ordinary production acceptance journeys.
      context = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 360, height: 800 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: profile.latency,
        downloadThroughput: profile.download,
        uploadThroughput: profile.upload,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
      await context.addInitScript(
        ({ key, identity }) => {
          localStorage.setItem(
            key,
            JSON.stringify({
              ...identity,
              expires_at: Math.floor(Date.now() / 1000) + identity.expires_in,
            }),
          );
          window.__repairUIBoot = null;
          const observer = new MutationObserver(() => {
            if (document.querySelector(".team-entry h2")) {
              observer.disconnect();
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  window.__repairUIBoot = performance.now();
                }),
              );
            }
          });
          observer.observe(document, { childList: true, subtree: true });
        },
        { key: `repairrelay-auth:${new URL(local.API_URL).host}`, identity },
      );
      const coldBoot = [],
        cachedOpen = [],
        filter = [],
        localSave = [];
      for (let sample = 0; sample < 5; sample++) {
        await cdp.send("Network.clearBrowserCache");
        await page.goto(`${origin}/events`);
        await page.waitForFunction(() => window.__repairUIBoot !== null);
        coldBoot.push(await page.evaluate(() => window.__repairUIBoot));
      }
      const confirm = async () => {
        await page
          .getByRole("button", { name: "Confirm existing sign-in" })
          .click();
        await expect(
          page.getByRole("heading", { name: "Account confirmed", exact: true }),
        ).toBeVisible();
      };
      // Browser event -> matching DOM update -> two animation frames. Host
      // automation/actionability time and text entry are outside this interval.
      const measure = async (
        trigger,
        selector,
        text,
        action,
        event = "click",
      ) => {
        await page.evaluate(
          ({ selector, text }) => {
            window.__repairUITiming = { start: null, elapsed: null };
            const observer = new MutationObserver(() => {
              const timing = window.__repairUITiming;
              if (
                timing.start !== null &&
                [...document.querySelectorAll(selector)].some((element) =>
                  element.textContent.includes(text),
                )
              ) {
                observer.disconnect();
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    timing.elapsed = performance.now() - timing.start;
                  }),
                );
              }
            });
            observer.observe(document, {
              childList: true,
              subtree: true,
              characterData: true,
            });
          },
          { selector, text },
        );
        await trigger.evaluate((element, event) => {
          element.addEventListener(
            event,
            () => {
              window.__repairUITiming.start = performance.now();
            },
            { once: true, capture: true },
          );
        }, event);
        await action();
        await page.waitForFunction(
          () => window.__repairUITiming.elapsed !== null,
          null,
          { timeout: 180000 },
        );
        return page.evaluate(() => window.__repairUITiming.elapsed);
      };
      await confirm();
      await page.getByLabel("Event ID", { exact: true }).fill(eventId);
      const download = page.getByRole("button", {
        name: "Download event",
        exact: true,
      });
      const remoteOpen = await measure(
        download,
        ".team-tickets h4",
        "Ticket 1",
        () => download.click(),
      );
      const tickets = page.getByRole("region", {
        name: "Confirmed tickets",
        exact: true,
      });
      await expect(
        tickets.getByRole("heading", { name: /^Ticket \d/ }),
      ).toHaveCount(10);
      assert.ok((await tickets.locator("*").count()) < 1200);
      for (let sample = 0; sample < 5; sample++) {
        await page.reload();
        await confirm();
        const saved = page.getByRole("button", {
          name: "Open saved event Synthetic UI bench",
          exact: true,
        });
        cachedOpen.push(
          await measure(saved, ".team-tickets h4", "Ticket 1", () =>
            saved.click(),
          ),
        );
      }
      const assignment = tickets.getByLabel("Ticket assignment");
      for (let sample = 0; sample < 5; sample++) {
        filter.push(
          await measure(
            assignment,
            "#confirmed-tickets-heading ~ p[role=status]",
            "of 167",
            () => assignment.selectOption("mine"),
            "change",
          ),
        );
        await assignment.selectOption("all");
        await expect(tickets.getByRole("status").first()).toContainText(
          "of 500",
        );
      }
      const note = tickets.getByLabel("Handoff note", { exact: true }).first();
      const save = tickets
        .getByRole("button", { name: "Save pending note", exact: true })
        .first();
      for (let sample = 0; sample < 100; sample++) {
        await note.fill(`Synthetic measured handoff ${sample}`);
        localSave.push(
          await measure(
            save,
            ".team-tickets > li:first-child form:last-of-type [role=status]",
            "Saved on this device",
            () => save.click(),
          ),
        );
      }
      await expect(
        page.getByText("100 queued changes on this device", { exact: false }),
      ).toBeVisible();
      assert.equal(
        sql(
          `select count(*) from public.applied_commands where event_id='${eventId}';`,
        ),
        "0",
      );
      await mkdir("test-results", { recursive: true });
      await page.screenshot({
        path: `test-results/ui-${profile.name}-pending-360.png`,
        fullPage: true,
      });
      const sync = page.getByRole("button", {
        name: "Sync queued changes",
        exact: true,
      });
      const profiling =
        process.env.REPAIRRELAY_PROFILE_UI === "1" &&
        profile.name === "constrained";
      if (profiling) {
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.setSamplingInterval", { interval: 2000 });
        await cdp.send("Profiler.start");
        await page.evaluate(() => {
          window.__repairSyncStorageRequests = {};
          for (const method of [
            "get",
            "getAll",
            "put",
            "add",
            "delete",
            "openCursor",
          ]) {
            const original = IDBObjectStore.prototype[method];
            IDBObjectStore.prototype[method] = function (...args) {
              const key = `${this.name}.${method}`;
              const counts = window.__repairSyncStorageRequests;
              counts[key] = (counts[key] ?? 0) + 1;
              return original.apply(this, args);
            };
          }
        });
      }
      const sync100 = await measure(
        sync,
        "#workspace-heading ~ p[role=status]",
        "Sync pass finished",
        () => sync.click(),
      );
      let syncProfile;
      if (profiling) {
        const { profile: cpu } = await cdp.send("Profiler.stop");
        assert.equal(cpu.samples.length, cpu.timeDeltas.length);
        const selfTime = new Map();
        for (const [index, nodeId] of cpu.samples.entries())
          selfTime.set(
            nodeId,
            (selfTime.get(nodeId) ?? 0) + cpu.timeDeltas[index],
          );
        syncProfile = {
          sample_interval_us: 2000,
          elapsed_ms: (cpu.endTime - cpu.startTime) / 1000,
          object_store_requests: await page.evaluate(
            () => window.__repairSyncStorageRequests,
          ),
          hottest_sample_nodes: cpu.nodes
            .filter((node) => selfTime.has(node.id))
            .sort((a, b) => selfTime.get(b.id) - selfTime.get(a.id))
            .slice(0, 30)
            .map(({ id, callFrame }) => ({
              function: callFrame.functionName,
              asset: callFrame.url ? new URL(callFrame.url).pathname : null,
              line: callFrame.lineNumber,
              column: callFrame.columnNumber,
              self_ms: selfTime.get(id) / 1000,
            })),
          limits:
            "Sampling and request instrumentation add overhead. Counts exclude index/cursor iteration. Generated asset locations are zero-based; no repair payloads are captured. Raw CPU profile is ignored under test-results.",
        };
        await writeFile("test-results/sync100.cpuprofile", JSON.stringify(cpu));
      }
      await expect(
        page.getByText("0 queued changes on this device", { exact: false }),
      ).toBeVisible();
      assert.equal(
        sql(
          `select count(*) from public.applied_commands where event_id='${eventId}';`,
        ),
        "100",
      );
      assert.equal(
        sql(
          `select count(*) from public.case_notes where event_id='${eventId}';`,
        ),
        "5100",
      );
      assert.equal(
        sql(`select change_seq from public.events where id='${eventId}';`),
        "100",
      );
      await page.setViewportSize({ width: 1280, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: `test-results/ui-${profile.name}-confirmed-1280.png`,
        fullPage: true,
      });
      results.push({
        profile,
        syncProfile,
        samples: {
          cold_team_shell_ms: coldBoot,
          remote_download_and_render_ms: remoteOpen,
          cached_open_and_render_ms: cachedOpen,
          filter_and_render_ms: filter,
          note_submit_to_rendered_ack_ms: localSave,
          manual_sync_100_to_rendered_finish_ms: sync100,
        },
      });
    } finally {
      await context?.close();
      sql(
        `begin; delete from public.event_changes where event_id='${eventId}'; delete from public.applied_commands where event_id='${eventId}'; delete from public.case_notes where event_id='${eventId}'; delete from public.repair_cases where event_id='${eventId}'; delete from public.event_members where event_id='${eventId}'; delete from public.events where id='${eventId}'; commit;`,
      );
    }
  }
  const stats = (values) => {
    const ordered = [...values].sort((a, b) => a - b);
    return {
      count: values.length,
      p50_ms: ordered[Math.ceil(ordered.length * 0.5) - 1],
      p95_ms: ordered[Math.ceil(ordered.length * 0.95) - 1],
      max_ms: ordered.at(-1),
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
    harness_sha256: createHash("sha256")
      .update(await readFile("scripts/measure-workspace-ui.mjs"))
      .digest("hex"),
    environment: {
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      cpu_count: cpus().length,
      ram_bytes: totalmem(),
      node: process.version,
      browser: browser.version(),
      viewport: "360x800; confirmed screenshot1280x900",
      build:
        "Production Vite artifact, actual SDK/Auth/REST/Postgres; service workers blocked for network/CPU isolation",
      network:
        "CDP emulation over localhost, rates in bytes/second, latency in ms; CPU slowdown relative to this desktop, not a phone",
      fixture_login:
        "Real disposable local Auth session established outside timings",
    },
    fixture: {
      cases: 500,
      initial_notes: 5000,
      visible_tickets: 10,
      notes_saved_through_UI_per_profile: 100,
      review_disclosures:
        "Closure, retention and device-work review remain collapsed and unopened during intake/sync",
      cleanup:
        "Each measurement event and all its rows removed before report; outer runner removes disposable Auth users",
    },
    profiles: results.map(({ profile, samples, syncProfile }) => ({
      profile,
      sync_profile: syncProfile,
      samples,
      statistics: {
        cold_team_shell: stats(samples.cold_team_shell_ms),
        cached_open: stats(samples.cached_open_and_render_ms),
        filter: stats(samples.filter_and_render_ms),
        local_save: stats(samples.note_submit_to_rendered_ack_ms),
      },
      targets: {
        cached_open_max_below_2000ms:
          Math.max(...samples.cached_open_and_render_ms) < 2000,
        local_save_p95_below_150ms:
          stats(samples.note_submit_to_rendered_ack_ms).p95_ms < 150,
        manual_sync100_below_30000ms:
          samples.manual_sync_100_to_rendered_finish_ms < 30000,
      },
    })),
    limits: [
      "One desktop lab session; emulation is not physical phone/WAN or field Web Vitals",
      "Five boot/restore/filter samples and one sync batch per profile are exploratory distributions",
      "Acknowledgment interval starts at submit-button click and ends after status DOM update plus two animation frames; excludes typing and automation setup",
      "Cold shell ends at team connection render; SDK sign-in confirmation and initial event download are separate",
      "Cached open excludes shell/login setup; actual worker cold-offline recovery is covered separately",
    ],
  };
  await mkdir("docs/evidence", { recursive: true });
  const output = `docs/evidence/workspace-ui-${report.measured_at.replaceAll(":", "-")}.json`;
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(
    `PASS: production UI integrity and fixture cleanup verified; raw lab samples saved to ${output}`,
  );
  console.log(
    JSON.stringify(
      report.profiles.map(({ profile, statistics, targets }) => ({
        name: profile.name,
        statistics,
        targets,
      })),
    ),
  );
}
