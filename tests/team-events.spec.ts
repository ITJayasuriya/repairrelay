import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
});

const accountId = "10000000-0000-4000-8000-000000000001";

test("organiser saves before send, reloads lost response, discovers and selects confirmed event", async ({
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
    route.fulfill({ json: { id: accountId } }),
  );
  const bodies: string[] = [];
  let event: Record<string, unknown> | null = null;
  await page.route("**/rpc/create_event", async (route) => {
    bodies.push(route.request().postData()!);
    const input = route.request().postDataJSON();
    event = {
      id: input.p_event_id,
      owner_id: accountId,
      title: input.p_title,
      event_date: input.p_event_date,
      timezone: input.p_timezone,
      status: "open",
      membership_version: 0,
      change_seq: 0,
      next_ticket_no: 1,
      created_at: "2026-12-23T00:00:00Z",
    };
    if (bodies.length === 1) await route.abort("failed");
    else await route.fulfill({ json: event });
  });
  await page.route("**/rest/v1/events?**", (route) =>
    route.fulfill({ json: event ? [event] : [] }),
  );
  const confirm = async () => {
    await page
      .getByRole("button", { name: "Confirm existing sign-in" })
      .click();
    await expect(
      page.getByRole("button", { name: "Find my events" }),
    ).toBeEnabled();
  };
  await page.goto("/events");
  await confirm();
  await page.getByRole("button", { name: "Find my events" }).click();
  await expect(
    page.getByText("No events found for this account."),
  ).toBeVisible();
  await page.getByLabel("Event title", { exact: true }).fill(" Repair bench ");
  await page.getByLabel("Event date", { exact: true }).fill("2026-12-23");
  await page.getByLabel("Event timezone", { exact: true }).fill("Asia/Colombo");
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { teamCache } = (await import(
      path
    )) as typeof import("../src/local/team-cache");
    let fail = true;
    teamCache.creations.hook("creating", () => {
      if (fail) {
        fail = false;
        throw new Error("Synthetic storage failure");
      }
    });
  });
  await page.getByRole("button", { name: "Save event request" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not save");
  await expect(page.getByLabel("Event title", { exact: true })).toHaveValue(
    " Repair bench ",
  );
  expect(bodies).toHaveLength(0);
  await page.getByRole("button", { name: "Save event request" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Event creation awaiting confirmation" }),
  ).toBeVisible();
  expect(bodies).toHaveLength(0);
  await page
    .getByRole("button", { name: "Retry saved event creation" })
    .click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await expect(
    page.getByRole("heading", { name: "Event confirmed by server" }),
  ).toHaveCount(0);
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({
        path: testInfo.outputPath(`organiser-pending-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await page.getByRole("button", { name: "Review sign out" }).click();
  await expect(
    page.getByText("1 queued change on this account at review time."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await page.reload();
  await confirm();
  await expect(
    page.getByRole("heading", { name: "Event creation awaiting confirmation" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Retry saved event creation" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Event confirmed by server" }),
  ).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
  await page.getByRole("button", { name: "Use confirmed event" }).click();
  await expect(page.getByLabel("Event ID", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Event ID", { exact: true })).toHaveValue(
    String(event!.id),
  );
  await page.getByRole("button", { name: "Find my events" }).click();
  await expect(
    page.getByRole("button", { name: "Use event Repair bench" }),
  ).toBeVisible();
  await page.route("**/rest/v1/events?**", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await page.getByRole("button", { name: "Find my events" }).click();
  await expect(page.getByRole("alert")).toContainText("permission");
  await expect(
    page.getByRole("button", { name: "Use event Repair bench" }),
  ).toHaveCount(0);
});
