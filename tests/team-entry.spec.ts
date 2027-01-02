import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// The app uses the real SDK with a synthetic saved session and intercepted Auth.
test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
});

const accountId = "10000000-0000-4000-8000-000000000001";
test("team entry verifies identity and reviews/downloads/retains pending work on logout", async ({
  page,
  browserName,
}, testInfo) => {
  await page.route("**/src/team/TeamApp.tsx*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(
        /import\.meta\.env\.VITE_SUPABASE_URL/g,
        '"https://example.supabase.co"',
      )
      .replace(
        /import\.meta\.env\.VITE_SUPABASE_PUBLISHABLE_KEY/g,
        '"public-test"',
      );
    await route.fulfill({ response, body });
  });
  await page.addInitScript(
    ({ accountId }) => {
      const token = `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify({ sub: accountId, exp: Math.floor(Date.now() / 1000) + 3600 }))}.synthetic`;
      localStorage.setItem(
        "repairrelay-auth:example.supabase.co",
        JSON.stringify({
          access_token: token,
          refresh_token: "synthetic",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: {
            id: accountId,
            aud: "authenticated",
            role: "authenticated",
            email: "synthetic@example.invalid",
          },
        }),
      );
    },
    { accountId },
  );
  await page.route("https://example.supabase.co/auth/v1/user", (route) =>
    route.fulfill({ status: 401, json: { message: "Private auth payload" } }),
  );
  await page.route("https://example.supabase.co/auth/v1/logout**", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto("/events");
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await expect(page.getByRole("alert")).toContainText("authentication");
  await expect(
    page.getByRole("heading", { name: "Account confirmed" }),
  ).toHaveCount(0);
  await page.route("https://example.supabase.co/auth/v1/user", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.context().setOffline(false);
  await page.unroute("https://example.supabase.co/auth/v1/user");
  await page.route("https://example.supabase.co/auth/v1/user", (route) =>
    route.fulfill({ json: { id: accountId } }),
  );

  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await expect(
    page.getByRole("heading", { name: "Account confirmed" }),
  ).toBeVisible();
  const fixture = await page.evaluate(async (accountId) => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      deliveryUrl = "/src/local/team-delivery.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxUrl);
    const { prepareTeamDelivery }: typeof import("../src/local/team-delivery") =
      await import(deliveryUrl);
    const seed = async (id: string, fault: string) => {
      const session = (await activateTeamAccount(id))!;
      const eventId = crypto.randomUUID(),
        caseId = crypto.randomUUID();
      await cacheTeamBootstrap(session, eventId, {
        schema_version: 1,
        role: "owner",
        cursor: 0,
        cases: [],
        notes: [],
        event: {
          id: eventId,
          owner_id: id,
          title: "Synthetic event",
          event_date: "2026-12-08",
          timezone: "Asia/Colombo",
          status: "open",
          membership_version: 0,
          change_seq: 0,
          next_ticket_no: 1,
          created_at: new Date().toISOString(),
        },
      });
      await queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "create",
        payload: { category: "Other", fault },
      });
      await prepareTeamDelivery(session, eventId);
      const membershipUrl = "/src/local/team-membership.ts";
      const { queueMembership }: typeof import("../src/local/team-membership") =
        await import(membershipUrl);
      // Membership recovery also works without a cached event snapshot.
      await queueMembership(session, crypto.randomUUID(), {
        eventId: crypto.randomUUID(),
        userId: crypto.randomUUID(),
        expectedVersion: 0,
        role: "repairer",
      });
      return eventId;
    };
    await seed(crypto.randomUUID(), "Other account private draft");
    const eventId = await seed(accountId, "Hinge pending");
    const session = (await activateTeamAccount(accountId))!;
    const recoveryUrl = "/src/local/team-recovery.ts";
    const { exportTeamRecovery }: typeof import("../src/local/team-recovery") =
      await import(recoveryUrl);
    await activateTeamAccount(crypto.randomUUID());
    let staleRejected = false;
    try {
      await exportTeamRecovery(session);
    } catch {
      staleRejected = true;
    }
    return { eventId, staleRejected };
  }, accountId);
  expect(fixture.staleRejected).toBe(true);
  // Reconfirm after the deliberately simulated A-B-A transition.
  await page.reload();
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  const snapshot = await page.evaluate(
    async ({ accountId, eventId }) => {
      const cacheUrl = "/src/local/team-cache.ts";
      const { teamCache }: typeof import("../src/local/team-cache") =
        await import(cacheUrl);
      return (await teamCache.events.get([accountId, eventId]))!.snapshot;
    },
    { accountId, eventId: fixture.eventId },
  );
  const confirmedId = "20000000-0000-4000-8000-000000000001";
  snapshot.cases.push({
    id: confirmedId,
    event_id: fixture.eventId,
    ticket_no: 1,
    category: "Lamp",
    fault: "Switch does not latch",
    assigned_to: accountId,
    status: "in-progress",
    outcome: null,
    version: 1,
    archived_at: null,
  });
  snapshot.cursor = snapshot.event.change_seq = 1;
  snapshot.event.next_ticket_no = 2;
  let requests = 0;
  await page.route(
    "https://example.supabase.co/rest/v1/rpc/bootstrap_repair_event",
    async (route) => {
      requests++;
      expect(route.request().postDataJSON()).toEqual({
        p_event_id: fixture.eventId,
      });
      await route.fulfill({ json: snapshot });
    },
  );
  await page.getByLabel("Event ID", { exact: true }).fill("invalid");
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Event could not be downloaded",
  );
  expect(requests).toBe(0);
  await page.getByLabel("Event ID", { exact: true }).fill(fixture.eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Synthetic event" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ticket 1 · Lamp", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Last confirmed role:", { exact: false }),
  ).toContainText("owner");
  await page
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await expect(
    page.getByText("Provisional intake · no ticket allocated"),
  ).toBeVisible();
  await expect(page.getByText("Hinge pending", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Other account private draft", { exact: true }),
  ).toHaveCount(0);
  const received = await page
    .locator("time")
    .evaluateAll((times) => times.map((time) => time.getAttribute("datetime")));
  expect(received).toHaveLength(3);
  await page.context().setOffline(true);
  await page.getByLabel("Item category", { exact: true }).fill("Radio");
  await page
    .getByLabel("Fault description", { exact: true })
    .fill("Dial jammed");
  await page.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(url);
    let fail = true;
    teamCache.commands.hook("creating", () => {
      if (fail) {
        fail = false;
        throw new DOMException("Synthetic quota failure", "QuotaExceededError");
      }
    });
  });
  await page.getByRole("button", { name: "Save provisional intake" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Could not save on this device",
  );
  await expect(
    page.getByLabel("Fault description", { exact: true }),
  ).toHaveValue("Dial jammed");
  await expect(
    page.getByText("queued changes on this device", { exact: false }),
  ).toContainText("1 queued");
  await expect(
    page.locator("li").filter({ hasText: "Dial jammed" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save provisional intake" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Save provisional intake" }),
  ).toBeFocused();
  await expect(page.getByText("Dial jammed", { exact: true })).toBeVisible();
  const provisional = page
    .getByRole("listitem")
    .filter({ hasText: "Dial jammed" });
  await provisional
    .getByLabel("Handoff note", { exact: true })
    .fill("Keep the original dial");
  await provisional.getByRole("button", { name: "Save pending note" }).click();
  await expect(
    page.getByText("Keep the original dial", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("queued changes on this device", { exact: false }),
  ).toContainText("3 queued");
  await expect(page.getByRole("heading", { name: /^Ticket/ })).toHaveCount(1);
  await page.context().setOffline(false);
  await page.route(
    "https://example.supabase.co/rest/v1/rpc/apply_repair_command",
    (route) =>
      route.fulfill({ status: 503, json: { message: "Private payload" } }),
  );
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await expect(
    page.getByText("queued changes on this device", { exact: false }),
  ).toContainText("3 queued");
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  for (const [width, font] of [
    [320, 16],
    [640, 16],
    [1280, 16],
    [1280, 32],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((font) => {
      document.documentElement.style.fontSize = `${font}px`;
    }, font);
    await page.screenshot({
      path: testInfo.outputPath(`team-workspace-${width}-${font}.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  expect(
    await page
      .locator("time")
      .evaluateAll((times) =>
        times.map((time) => time.getAttribute("datetime")),
      ),
  ).toEqual(received);
  snapshot.role = "repairer";
  snapshot.event.membership_version++;
  await page
    .getByRole("button", { name: "Refresh membership and queue" })
    .click();
  await expect(
    page.getByText("Last confirmed role:", { exact: false }),
  ).toContainText("repairer");
  await page.route("https://example.supabase.co/auth/v1/user", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.context().setOffline(true);
  await expect(
    page.getByText("Switch does not latch", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Refresh membership and queue" })
    .click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await expect(
    page.getByRole("heading", { name: "Synthetic event" }),
  ).toHaveCount(0);
  await page.context().setOffline(false);
  await page.unroute("https://example.supabase.co/auth/v1/user");
  await page.route("https://example.supabase.co/auth/v1/user", (route) =>
    route.fulfill({ json: { id: accountId } }),
  );
  await page.route(
    "https://example.supabase.co/rest/v1/rpc/bootstrap_repair_event",
    (route) =>
      route.fulfill({ status: 403, json: { message: "private payload" } }),
  );
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("permission");
  await expect(
    page.getByText("Switch does not latch", { exact: true }),
  ).toHaveCount(0);
  // A denied refresh hides stale authority but retains the snapshot and pending intent for recovery.
  await page.getByRole("button", { name: "Review sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Keep your handoff work" }),
  ).toBeFocused();
  await expect(
    page.getByText("4 queued changes on this account at review time."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(
    page.getByRole("button", { name: "Review sign out" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Review sign out" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download recovery record" }).click();
  const download = await downloadPromise;
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile((await download.path())!, "utf8");
  const recovery = JSON.parse(raw);
  expect(recovery.memberships).toHaveLength(1);
  expect(recovery.memberships[0]).toMatchObject({ accountId, result: null });
  expect(recovery.workspaces).toHaveLength(1);
  expect(recovery.workspaces[0].eventId).toBe(fixture.eventId);
  expect(recovery.workspaces[0].pending).toHaveLength(3);
  expect(recovery.workspaces[0].deliveries).toHaveLength(1);
  expect(raw).toContain("Hinge pending");
  expect(raw).not.toMatch(/Other account private|access_token|refresh_token/);
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({
      path: testInfo.outputPath("team-review-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath("team-review-desktop.png"),
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Sign out and keep work" }).click();
  await expect(
    page.getByText("Signed out on this browser.", { exact: false }),
  ).toBeVisible();
  const retained = await page.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(url);
    return {
      active: (await teamCache.control.get("active"))?.session,
      commands: await teamCache.commands.count(),
      deliveries: await teamCache.deliveries.count(),
    };
  });
  expect(retained).toEqual({ active: null, commands: 4, deliveries: 2 });
});

test("unconfigured team callback scrubs provider errors and demo remains independent offline", async ({
  page,
  context,
}) => {
  await page.goto(
    "/auth/callback?error=access_denied&error_description=private#secret",
  );
  await expect(page.getByRole("alert")).toContainText(
    "Sign-in could not finish",
  );
  await expect(page).toHaveURL("/events");
  await expect(
    page.getByText("Team sign-in is not configured", { exact: false }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Local demo", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "The repair bench" }),
  ).toBeVisible();
  await context.setOffline(true);
  await expect(
    page.getByRole("heading", { name: "The repair bench" }),
  ).toBeVisible();
});

test("failed team chunk load scrubs callback and gives a usable recovery route", async ({
  page,
}) => {
  await page.route("**/src/team/TeamApp.tsx*", (route) => route.abort());
  await page.goto("/auth/callback?code=synthetic-secret#private");
  await expect(
    page.getByRole("heading", { name: "Team connection unavailable" }),
  ).toBeVisible();
  await expect(page).toHaveURL("/events");
  await page.getByRole("link", { name: "Open the local demo" }).click();
  await expect(
    page.getByRole("heading", { name: "The repair bench" }),
  ).toBeVisible();
});
