import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// The app uses the real SDK with a synthetic saved session and intercepted Auth.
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
  await page.getByRole("button", { name: "Review sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Keep your handoff work" }),
  ).toBeFocused();
  await expect(
    page.getByText("1 queued change on this account at review time."),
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
  expect(recovery.workspaces).toHaveLength(1);
  expect(recovery.workspaces[0].eventId).toBe(fixture.eventId);
  expect(recovery.workspaces[0].pending).toHaveLength(1);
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
  expect(retained).toEqual({ active: null, commands: 2, deliveries: 2 });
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
