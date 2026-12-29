import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";

const accountId = "10000000-0000-4000-8000-000000000001";
test("incompatible service and saved versions pause sends, retain original recovery bytes and give a safe update path", async ({
  page,
  browserName,
}, testInfo) => {
  await page.route("**/src/team/TeamApp.tsx*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text())
        .replace(
          /import\.meta\.env\.VITE_SUPABASE_URL/g,
          '"https://example.supabase.co"',
        )
        .replace(
          /import\.meta\.env\.VITE_SUPABASE_PUBLISHABLE_KEY/g,
          '"public-test"',
        ),
    });
  });
  await page.addInitScript((id) => {
    const token = `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }))}.synthetic`;
    localStorage.setItem(
      "repairrelay-auth:example.supabase.co",
      JSON.stringify({
        access_token: token,
        refresh_token: "synthetic",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id, aud: "authenticated", role: "authenticated" },
      }),
    );
  }, accountId);
  let versions = [1];
  const bodies: string[] = [];
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({ json: { id: accountId } }),
  );
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({
      json: { command_versions: versions, snapshot_versions: versions },
    }),
  );
  await page.route("**/rest/v1/rpc/apply_repair_command", (route) => {
    bodies.push(route.request().postData()!);
    return route.fulfill({ status: 503, json: { message: "private" } });
  });
  await page.goto("/events");
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  const saved = await page.evaluate(async (accountId) => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      deliveryUrl = "/src/local/team-delivery.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxUrl);
    const { prepareTeamDelivery }: typeof import("../src/local/team-delivery") =
      await import(deliveryUrl);
    const session = (await activateTeamAccount(accountId))!;
    const eventId = crypto.randomUUID();
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: accountId,
        title: "Version recovery bench",
        event_date: "2026-12-29",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Other", fault: "Synthetic retained hinge" },
    });
    const envelope = await prepareTeamDelivery(session, eventId);
    return {
      eventId,
      envelope,
      row: await teamCache.events.get([accountId, eventId]),
    };
  }, accountId);
  await page
    .getByRole("button", {
      name: "Open saved event Version recovery bench",
      exact: true,
    })
    .click();
  versions = [2];
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await expect(page.getByRole("alert")).toContainText("incompatible versions");
  await expect(page.getByRole("alert")).toContainText(
    "Do not clear browser storage",
  );
  expect(bodies).toHaveLength(0);
  await expect(
    page.getByText("1 queued changes on this device", { exact: false }),
  ).toBeVisible();
  versions = [1, 2];
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  expect(JSON.parse(bodies[0]!)).toEqual(saved.envelope);
  // A newer bootstrap must never overwrite this client's saved schema-1 workspace.
  await page.route("**/rest/v1/rpc/bootstrap_repair_event", (route) =>
    route.fulfill({ json: { ...saved.row!.snapshot, schema_version: 2 } }),
  );
  await page
    .getByRole("button", { name: "Refresh membership and queue" })
    .click();
  await expect(page.getByRole("alert")).toContainText("incompatible versions");
  const unchanged = await page.evaluate(
    async ({ accountId, eventId }) => {
      const url = "/src/local/team-cache.ts";
      const { teamCache }: typeof import("../src/local/team-cache") =
        await import(url);
      return teamCache.events.get([accountId, eventId]);
    },
    { accountId, eventId: saved.eventId },
  );
  expect(unchanged).toEqual(saved.row);
  // Simulate a shared store last written by a future client, including unknown fields.
  await page.evaluate(
    async ({ accountId, eventId }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("repairrelay-team-cache-v1");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            tx = db.transaction(["events", "deliveries"], "readwrite");
          const events = tx.objectStore("events"),
            get = events.get([accountId, eventId]);
          get.onsuccess = () =>
            events.put({
              ...get.result,
              snapshot: {
                ...get.result.snapshot,
                schema_version: 2,
                future_field: "Keep exact future bytes",
              },
            });
          const deliveries = tx.objectStore("deliveries"),
            cursor = deliveries.openCursor();
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (row) {
              row.update({
                ...row.value,
                envelope: { ...row.value.envelope, p_schema_version: 2 },
              });
              row.continue();
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
      });
    },
    { accountId, eventId: saved.eventId },
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Open saved team work on this device" })
    .click();
  await expect(page.getByRole("alert")).toContainText("incompatible versions");
  await page.getByRole("button", { name: "Review sign out" }).click();
  const download = page.waitForEvent("download");
  const button = page.getByRole("button", { name: "Download recovery record" });
  await button.focus();
  await page.keyboard.press("Enter");
  const file = await download,
    record = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(record.workspaces[0].snapshot.schema_version).toBe(2);
  expect(record.workspaces[0].snapshot.future_field).toBe(
    "Keep exact future bytes",
  );
  expect(record.workspaces[0].pending).toHaveLength(1);
  expect(record.workspaces[0].deliveries[0].envelope).toEqual({
    ...saved.envelope,
    p_schema_version: 2,
  });
  expect(record.workspaces[0].warning).toContain("manual review");
  expect(JSON.stringify(record)).not.toMatch(
    /access_token|refresh_token|Bearer /,
  );
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`protocol-recovery-${width}.png`),
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(
    page.getByRole("button", { name: "Review sign out" }),
  ).toBeFocused();
});
