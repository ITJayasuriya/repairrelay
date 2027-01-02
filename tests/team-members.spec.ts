import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
});

const accountId = "10000000-0000-4000-8000-000000000001";
test("roster paginates consistently, hides revoked and stale data and fences account switches", async ({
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

  const eventId = "20000000-0000-4000-8000-000000000001";
  const event = {
    id: eventId,
    owner_id: accountId,
    title: "Repair bench",
    event_date: "2026-12-24",
    timezone: "Asia/Colombo",
    status: "open",
    membership_version: 1,
    change_seq: 0,
    next_ticket_no: 1,
    created_at: "2026-12-24T00:00:00Z",
  };
  const members = Array.from({ length: 51 }, (_, i) => ({
    event_id: eventId,
    user_id: `30000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    role: i === 0 ? "coordinator" : "repairer",
  }));
  await page.route("**/rpc/bootstrap_repair_event", (route) =>
    route.fulfill({
      json: {
        schema_version: 1,
        role: "owner",
        cursor: 0,
        event,
        cases: [],
        notes: [],
      },
    }),
  );
  let version = 1;
  let denied = false;
  let hold = false;
  let release: (() => void) | undefined;
  const cursors: (string | null)[] = [];
  await page.route("**/rpc/read_event_members", async (route) => {
    const after = route.request().postDataJSON().p_after;
    cursors.push(after);
    if (hold)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (denied) return route.fulfill({ status: 403, json: {} });
    await route.fulfill({
      json: {
        event: { ...event, membership_version: version },
        members: after ? members.slice(50) : members.slice(0, 50),
      },
    });
  });
  await page.goto("/events");
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByLabel("Event ID", { exact: true }).fill(eventId);
  await page.getByRole("button", { name: "Download event" }).click();
  await page.getByText("Review event members", { exact: true }).click();
  const roster = page.getByRole("region", {
    name: "Event members",
    exact: true,
  });
  await roster.getByRole("button", { name: "Refresh event members" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    roster.getByText("Membership version 1 · 50 members loaded"),
  ).toBeVisible();
  await roster.getByRole("button", { name: "More event members" }).click();
  await expect(
    roster.getByText("Membership version 1 · 51 members loaded"),
  ).toBeVisible();
  expect(cursors).toEqual([null, members[49]!.user_id]);
  await expect(
    roster.getByRole("button", { name: "More event members" }),
  ).toHaveCount(0);
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({
        path: testInfo.outputPath(`roster-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await roster.getByRole("button", { name: "Refresh event members" }).click();
  await expect(
    roster.getByText("Membership version 1 · 50 members loaded"),
  ).toBeVisible();
  version = 2;
  await roster.getByRole("button", { name: "More event members" }).click();
  await expect(roster.getByRole("alert")).toContainText(
    "Membership may have changed",
  );
  await expect(roster.getByText(members[0]!.user_id)).toHaveCount(0);
  denied = true;
  await roster.getByRole("button", { name: "Refresh event members" }).click();
  await expect(roster.getByRole("alert")).toContainText("permission");
  await expect(roster.getByText(/^Event owner · /)).toHaveCount(0);
  denied = false;
  await roster.getByRole("button", { name: "Refresh event members" }).click();
  await expect(
    roster.getByText("Membership version 2 · 50 members loaded"),
  ).toBeVisible();
  hold = true;
  await roster.getByRole("button", { name: "More event members" }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(path);
    await activateTeamAccount("40000000-0000-4000-8000-000000000001");
  });
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "Account or device storage changed. Confirm your sign-in again. Work is retained.",
    }),
  ).toBeVisible();
  await expect(roster).toHaveCount(0);
  const response = page.waitForResponse("**/rpc/read_event_members");
  release!();
  await response;
  await expect(roster.getByText(members[0]!.user_id)).toHaveCount(0);
});
