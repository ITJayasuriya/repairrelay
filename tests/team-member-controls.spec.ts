import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
});

const ownerId = "10000000-0000-4000-8000-000000000001";
const eventId = "20000000-0000-4000-8000-000000000001";
const volunteerId = "30000000-0000-4000-8000-000000000001";

async function bench(page: Page, accountId = ownerId) {
  const server = {
    version: 0,
    role: null as "repairer" | "coordinator" | null,
    loseResponse: false,
    denied: false,
    hold: false,
    release: null as (() => void) | null,
    bodies: [] as string[],
  };
  const event = () => ({
    id: eventId,
    owner_id: ownerId,
    title: "Saturday repair bench",
    event_date: "2026-12-26",
    timezone: "Asia/Colombo",
    status: "open",
    membership_version: server.version,
    change_seq: 0,
    next_ticket_no: 1,
    created_at: "2026-12-26T00:00:00Z",
  });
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
          user: { id: accountId, aud: "authenticated", role: "authenticated" },
        }),
      );
    },
    { accountId },
  );
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({ json: { id: accountId } }),
  );
  await page.route("**/rpc/bootstrap_repair_event", (route) =>
    route.fulfill({
      json: {
        schema_version: 1,
        role: accountId === ownerId ? "owner" : "repairer",
        cursor: 0,
        event: event(),
        cases: [],
        notes: [],
      },
    }),
  );
  await page.route("**/rpc/read_event_members", (route) =>
    route.fulfill({
      json: {
        event: event(),
        members: server.role
          ? [{ event_id: eventId, user_id: volunteerId, role: server.role }]
          : [],
      },
    }),
  );
  await page.route("**/rpc/set_event_member", async (route) => {
    server.bodies.push(route.request().postData()!);
    if (server.hold)
      await new Promise<void>((resolve) => {
        server.release = resolve;
      });
    if (server.denied) return route.fulfill({ status: 403, json: {} });
    const body = route.request().postDataJSON();
    expect(body.p_user_id).toBe(volunteerId);
    if (body.p_role !== server.role) {
      if (body.p_expected_version !== server.version)
        return route.fulfill({ status: 500, json: { code: "40001" } });
      server.role = body.p_role;
      server.version++;
    }
    if (server.loseResponse) {
      server.loseResponse = false;
      return route.abort("failed");
    }
    await route.fulfill({ json: server.version });
  });
  const open = async () => {
    await page.goto("/events");
    await page
      .getByRole("button", { name: "Confirm existing sign-in" })
      .click();
    await page.getByLabel("Event ID", { exact: true }).fill(eventId);
    await page
      .getByRole("button", { name: "Download event", exact: true })
      .click();
    await page.getByText("Review event members", { exact: true }).click();
  };
  await open();
  const roster = page.getByRole("region", {
    name: "Event members",
    exact: true,
  });
  const editor = page.getByRole("region", {
    name: "Manage exact account access",
  });
  const refresh = async () => {
    await roster.getByRole("button", { name: "Refresh event members" }).click();
    await expect(
      roster.getByText(`Membership version ${server.version} ·`, {
        exact: false,
      }),
    ).toBeVisible();
  };
  const save = async (role = "repairer") => {
    await refresh();
    await editor.getByLabel("Volunteer account ID").fill(volunteerId);
    await editor.getByLabel("Requested event access").selectOption(role);
    await editor.getByRole("button", { name: "Save member request" }).click();
    await expect(
      editor.getByRole("heading", {
        name: "Member change awaiting confirmation",
      }),
    ).toBeVisible();
  };
  return { server, open, roster, editor, refresh, save };
}

test("member controls preserve lost responses across reload and confirm add, role change and removal", async ({
  page,
  browserName,
}, testInfo) => {
  const { server, open, editor, refresh, save } = await bench(page);
  await save();
  await expect(
    editor.getByRole("heading", {
      name: "Member change awaiting confirmation",
    }),
  ).toBeFocused();
  expect(server.bodies).toEqual([]);
  server.loseResponse = true;
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("unavailable");
  expect(server.version).toBe(1);
  await page.reload();
  await open();
  await expect(
    editor.getByText("Saved against membership version 0"),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(
    editor.getByRole("heading", { name: "Member change confirmed by server" }),
  ).toBeFocused();
  expect(server.bodies.length).toBe(2);
  expect(server.bodies[0]).toBe(server.bodies[1]);
  expect(server.version).toBe(1);
  await save("coordinator");
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(
    editor.getByText("Confirmed at version 2", { exact: false }),
  ).toBeVisible();
  await save("remove");
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(
    editor.getByText("Confirmed at version 3", { exact: false }),
  ).toBeVisible();
  await refresh();
  expect(server.role).toBeNull();
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await editor.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`member-controls-${width}.png`),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("failed saves retain fields and stale membership requires explicit review with recovery history", async ({
  page,
  browserName,
}, testInfo) => {
  const { server, editor, refresh, save } = await bench(page);
  await refresh();
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(path);
    let once = true;
    teamCache.memberships.hook("creating", () => {
      if (once) {
        once = false;
        throw new Error("storage full");
      }
    });
  });
  await editor.getByLabel("Volunteer account ID").fill(volunteerId);
  await editor.getByRole("button", { name: "Save member request" }).click();
  await expect(editor.getByRole("alert")).toContainText("Could not finish");
  await expect(editor.getByLabel("Volunteer account ID")).toHaveValue(
    volunteerId,
  );
  expect(server.bodies).toEqual([]);
  await editor.getByRole("button", { name: "Save member request" }).click();
  await expect(
    editor.getByRole("heading", {
      name: "Member change awaiting confirmation",
    }),
  ).toBeVisible();
  server.version = 1;
  server.role = "coordinator";
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("rejected");
  await expect(editor.getByLabel("Volunteer account ID")).toHaveCount(0);
  await refresh();
  const stop = editor.getByRole("button", {
    name: "Keep reviewed request and stop retrying",
  });
  await stop.click();
  await expect(
    editor.getByRole("heading", {
      name: "Member change awaiting confirmation",
    }),
  ).toBeVisible();
  expect(server.bodies).toHaveLength(1);
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await stop.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`member-review-${width}.png`),
      });
    }
  }
  await editor.getByRole("checkbox").check();
  await stop.focus();
  await page.keyboard.press("Enter");
  await expect(
    editor.getByText("Original request kept in the recovery record.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    editor.getByRole("heading", { name: "Manage exact account access" }),
  ).toBeFocused();
  const history = await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts",
      recovery = "/src/local/team-recovery.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(path);
    const { exportTeamRecovery }: typeof import("../src/local/team-recovery") =
      await import(recovery);
    return exportTeamRecovery(
      (await teamCache.control.get("active"))!.session!,
    );
  });
  expect(history.memberships).toEqual([]);
  expect(history.membershipReviews).toMatchObject([
    {
      input: { role: "repairer", userId: volunteerId, expectedVersion: 0 },
      result: null,
      reviewedVersion: 1,
    },
  ]);
  await save("remove");
  await expect(
    editor.getByText("Saved against membership version 1"),
  ).toBeVisible();
  expect(server.bodies).toHaveLength(1);
});

test("permission denial retains membership intent and a late receipt cannot cross accounts", async ({
  page,
}) => {
  const { server, editor, save } = await bench(page);
  await save();
  server.denied = true;
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("permission");
  await expect(
    editor.getByRole("heading", {
      name: "Member change awaiting confirmation",
    }),
  ).toBeVisible();
  server.denied = false;
  server.hold = true;
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect.poll(() => Boolean(server.release)).toBe(true);
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(path);
    await activateTeamAccount("40000000-0000-4000-8000-000000000001");
  });
  await expect(editor).toHaveCount(0);
  const response = page.waitForResponse("**/rpc/set_event_member");
  server.release!();
  await response;
  const retained = await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(path);
    return teamCache.memberships.toArray();
  });
  expect(retained).toMatchObject([{ accountId: ownerId, result: null }]);
  await expect(editor).toHaveCount(0);
});

test("repairers can read the roster without owner edit controls", async ({
  page,
}) => {
  const { editor, refresh } = await bench(page, volunteerId);
  await refresh();
  await expect(editor.getByLabel("Volunteer account ID")).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Save member request" }),
  ).toHaveCount(0);
});
