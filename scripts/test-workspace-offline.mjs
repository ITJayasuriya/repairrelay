import { measureWorkspaceUI } from "./measure-workspace-ui.mjs";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "vite";
import { execFileSync } from "node:child_process";
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Real local Auth/RPCs, production assets and worker; no hosted service or mocked receipts.
export async function verifyOfflineWorkspace(
  browser,
  local,
  actors,
  password,
  eventId,
  rpc,
  sql,
) {
  const directory = await mkdtemp(join(tmpdir(), "repairrelay-team-offline-"));
  let server, context;
  try {
    assert.equal(
      (
        await rpc(0, "create_event", {
          p_event_id: eventId,
          p_title: "Offline recovery bench",
          p_event_date: "2026-12-28",
          p_timezone: "Asia/Colombo",
        })
      ).http,
      200,
    );
    assert.equal(
      (
        await rpc(0, "set_event_member", {
          p_event_id: eventId,
          p_user_id: actors[1],
          p_expected_version: 0,
          p_role: "coordinator",
        })
      ).http,
      200,
    );
    // Vite's earlier dev server sets NODE_ENV in this process. Isolate the
    // production build so React/worker behavior cannot silently become dev mode.
    execFileSync(
      process.execPath,
      ["node_modules/vite/bin/vite.js", "build", "--outDir", directory],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          VITE_SUPABASE_URL: local.API_URL,
          VITE_SUPABASE_PUBLISHABLE_KEY: local.ANON_KEY,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    server = await preview({
      build: { outDir: directory },
      preview: { host: "127.0.0.1", port: 0, open: false },
    });
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    if (process.env.REPAIRRELAY_MEASURE_UI === "1")
      await measureWorkspaceUI(browser, origin, local, actors, password, sql);
    context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${origin}/events`);
    const login = async (accountId) => {
      assert.equal(
        await page.evaluate(
          async ({ url, key, accountId, password }) => {
            const response = await fetch(
              `${url}/auth/v1/token?grant_type=password`,
              {
                method: "POST",
                headers: { apikey: key, "Content-Type": "application/json" },
                body: JSON.stringify({
                  email: `${accountId}@example.invalid`,
                  password,
                }),
                signal: AbortSignal.timeout(10000),
              },
            );
            if (!response.ok) return false;
            const saved = await response.json();
            localStorage.setItem(
              `repairrelay-auth:${new URL(url).host}`,
              JSON.stringify({
                ...saved,
                expires_at: Math.floor(Date.now() / 1000) + saved.expires_in,
              }),
            );
            return saved.user.id === accountId;
          },
          { url: local.API_URL, key: local.ANON_KEY, accountId, password },
        ),
        true,
      );
      await page.reload();
      await page
        .getByRole("button", { name: "Confirm existing sign-in" })
        .click();
      await expect(
        page.getByRole("heading", { name: "Account confirmed", exact: true }),
      ).toBeVisible();
    };
    await login(actors[1]);
    await page.getByLabel("Event ID", { exact: true }).fill(eventId);
    await page
      .getByRole("button", { name: "Download event", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Offline recovery bench",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByText("Device storage and offline app", { exact: true })
      .click();
    await expect(
      page.getByText("Static app saved for offline opening on this browser.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.evaluate(() => {
      const key = "repairrelay-auth:127.0.0.1:54321";
      const saved = JSON.parse(localStorage.getItem(key));
      saved.expires_at = Math.floor(Date.now() / 1000) - 120;
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await context.setOffline(true);
    const reopen = async () => {
      await page.reload();
      await page
        .getByRole("button", { name: "Open saved team work on this device" })
        .click();
      await expect(
        page.getByRole("heading", { name: "Saved device work", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", {
          name: "Open saved event Offline recovery bench",
          exact: true,
        })
        .click();
      await expect(
        page.getByText("Loaded from device storage", { exact: false }),
      ).toBeVisible();
    };
    await reopen();
    for (let i = 0; i < 5; i++) {
      await page.getByLabel("Item category", { exact: true }).fill("Radio");
      await page
        .getByLabel("Fault description", { exact: true })
        .fill(`Cold offline dial ${i}`);
      await page
        .getByRole("button", { name: "Save provisional intake" })
        .click();
      if (i === 0)
        await page
          .getByText("Review device work awaiting confirmation", {
            exact: true,
          })
          .click();
      const draft = page.getByRole("listitem").filter({
        has: page.getByText(`Cold offline dial ${i}`, { exact: true }),
      });
      await draft
        .getByLabel("Handoff note", { exact: true })
        .fill(`Keep original dial ${i}`);
      await draft.getByRole("button", { name: "Save pending note" }).click();
      await expect(draft.getByRole("status")).toHaveText(
        "Saved on this device. Awaiting server confirmation.",
      );
    }
    await expect(
      page.getByText("10 queued changes on this device", { exact: false }),
    ).toBeVisible();
    await reopen();
    await expect(
      page.getByText("10 queued changes on this device", { exact: false }),
    ).toBeVisible();
    await page
      .getByText("Review device work awaiting confirmation", { exact: true })
      .click();
    const first = page
      .getByRole("listitem")
      .filter({ has: page.getByText("Cold offline dial 0", { exact: true }) });
    await first
      .getByLabel("Handoff note", { exact: true })
      .fill("Second offline handoff");
    await first.getByRole("button", { name: "Save pending note" }).click();
    await expect(first.getByRole("status")).toHaveText(
      "Saved on this device. Awaiting server confirmation.",
    );
    await reopen();
    await expect(
      page.getByText("11 queued changes on this device", { exact: false }),
    ).toBeVisible();
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: `/tmp/repairrelay-dec28-real-offline-${width}.png`,
        fullPage: true,
      });
    }
    const envelopes = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/rpc/apply_repair_command"))
        envelopes.push(request.postData());
    });
    await page.route(
      "**/rpc/apply_repair_command",
      async (route) => {
        assert.equal((await route.fetch()).status(), 200);
        await route.abort("failed");
      },
      { times: 1 },
    );
    await context.setOffline(false);
    await expect(page.getByRole("heading", { name: /^Ticket \d/ })).toHaveCount(
      5,
      { timeout: 30000 },
    );
    await expect(
      page.getByText("0 queued changes on this device", { exact: false }),
    ).toBeVisible({ timeout: 30000 });
    assert.equal(envelopes.length, 12);
    assert.equal(envelopes[0], envelopes[1]);
    assert.equal(
      sql(
        `select count(*) from public.applied_commands where event_id='${eventId}';`,
      ),
      "11",
    );
    assert.equal(
      sql(
        `select count(*) from public.case_notes where event_id='${eventId}';`,
      ),
      "6",
    );
    assert.equal(
      sql(
        `select count(distinct ticket_no) from public.repair_cases where event_id='${eventId}';`,
      ),
      "5",
    );
    console.log(
      "PASS: production cold offline reload with expired credentials retains 11 dependent writes; real Auth refresh and lost-response reconnect allocate 5 tickets exactly once",
    );

    await context.setOffline(true);
    await page.getByLabel("Item category", { exact: true }).fill("Lamp");
    await page
      .getByLabel("Fault description", { exact: true })
      .fill("Revoked coordinator draft");
    await page.getByRole("button", { name: "Save provisional intake" }).click();
    await expect(
      page.getByText("1 queued changes on this device", { exact: false }),
    ).toBeVisible();
    assert.equal(
      (
        await rpc(0, "set_event_member", {
          p_event_id: eventId,
          p_user_id: actors[1],
          p_expected_version: 1,
          p_role: null,
        })
      ).http,
      200,
    );
    await context.setOffline(false);
    await expect(page.getByRole("alert")).toContainText("permission");
    await expect(
      page.getByText("1 queued changes on this device", { exact: false }),
    ).toBeVisible();
    assert.equal(
      sql(
        `select count(*) from public.repair_cases where event_id='${eventId}';`,
      ),
      "5",
    );
    await context.setOffline(true);
    await page.getByRole("button", { name: "Review sign out" }).click();
    await expect(
      page.getByText("1 queued change on this account at review time."),
    ).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download recovery record" })
      .click();
    const download = await downloadPromise;
    assert.ok(await download.path());
    await page.getByRole("button", { name: "Sign out and keep work" }).click();
    await expect(
      page.getByText("Signed out on this browser.", { exact: false }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "Open saved team work on this device" })
      .click();
    await expect(page.getByRole("alert")).toContainText("authentication");
    await context.setOffline(false);
    await login(actors[2]);
    await expect(
      page.getByRole("button", {
        name: "Open saved event Offline recovery bench",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByText("Revoked coordinator draft", { exact: true }),
    ).toHaveCount(0);
    console.log(
      "PASS: real server revocation rejects late offline intake without losing recovery; offline signout blocks cold local reopening and account B sees none of account A's work",
    );
  } finally {
    await context?.close();
    await server?.close();
    await rm(directory, { recursive: true, force: true });
  }
}
