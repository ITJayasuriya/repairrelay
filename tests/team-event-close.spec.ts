import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
});

const accountId = "10000000-0000-4000-8000-000000000001";
const eventId = "20000000-0000-4000-8000-000000000001";
async function bench(page: Page, role = "owner") {
  const server = {
    cursor: 3,
    membership: 1,
    status: "open",
    unfinished: false,
    loseResponse: false,
    denied: false,
    bodies: [] as string[],
    receipts: new Map<string, unknown>(),
    consoleErrors: [] as string[],
  };
  page.on("console", (message) => {
    if (message.type() === "error") server.consoleErrors.push(message.text());
  });
  const event = () => ({
    id: eventId,
    owner_id: accountId,
    title: "Saturday repair bench",
    event_date: "2026-12-27",
    timezone: "Asia/Colombo",
    status: server.status,
    membership_version: server.membership,
    change_seq: server.cursor,
    next_ticket_no: 2,
    created_at: "2026-12-27T00:00:00Z",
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
        role,
        cursor: server.cursor,
        event: event(),
        notes: [],
        cases: [
          {
            id: "30000000-0000-4000-8000-000000000001",
            event_id: eventId,
            ticket_no: 1,
            category: "Small electrical",
            fault: "Synthetic kettle switch",
            assigned_to: accountId,
            status: server.unfinished ? "in-progress" : "completed",
            outcome: server.unfinished ? null : "repaired",
            version: 3,
            archived_at: null,
          },
        ],
      },
    }),
  );
  await page.route("**/rpc/close_repair_event", async (route) => {
    server.bodies.push(route.request().postData()!);
    const input = route.request().postDataJSON();
    if (server.denied) return route.fulfill({ status: 403, json: {} });
    if (server.receipts.has(input.p_command_id))
      return route.fulfill({ json: server.receipts.get(input.p_command_id) });
    if (
      input.p_expected_change_seq !== server.cursor ||
      input.p_expected_membership_version !== server.membership
    )
      return route.fulfill({ json: { status: "conflict", event: event() } });
    server.status = "closed";
    server.cursor++;
    const receipt = { status: "applied", seq: server.cursor, event: event() };
    server.receipts.set(input.p_command_id, receipt);
    if (server.loseResponse) {
      server.loseResponse = false;
      return route.abort("failed");
    }
    await route.fulfill({ json: receipt });
  });
  const panel = page.getByRole("region", {
    name: /Finish the shared repair bench|Event close awaiting confirmation|Event closed on server/,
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
    await page.getByText("Close this repair event", { exact: true }).click();
  };
  const prepare = async () => {
    await panel
      .getByRole("button", { name: "Refresh close checklist" })
      .click();
    await expect(
      panel.getByText("Checklist refreshed online.", { exact: false }),
    ).toBeVisible();
  };
  const save = async () => {
    await prepare();
    await panel
      .getByLabel("Every volunteer has synced", { exact: false })
      .check();
    await panel
      .getByLabel("I reviewed the ticket outcomes", { exact: false })
      .check();
    await panel
      .getByLabel("I understand that closing", { exact: false })
      .check();
    await panel
      .getByRole("button", { name: "Save reviewed close request" })
      .click();
    await expect(
      panel.getByRole("heading", { name: "Event close awaiting confirmation" }),
    ).toBeFocused();
  };
  await open();
  return { server, panel, open, prepare, save };
}

test("reviewed closure persists before send and recovers a lost server response after reload", async ({
  page,
  browserName,
}, testInfo) => {
  const { server, panel, open, save } = await bench(page);
  await save();
  expect(server.bodies).toEqual([]);
  server.loseResponse = true;
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(panel.getByRole("alert")).toContainText("unavailable");
  await expect(
    panel.getByRole("heading", { name: "Event close awaiting confirmation" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review sign out" }).click();
  await expect(
    page.getByText("1 queued change on this account at review time.", {
      exact: true,
    }),
  ).toBeVisible();
  await open();
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(
    panel.getByText("Server closure and confirmed snapshot", { exact: false }),
  ).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "Event closed on server" }),
  ).toBeVisible();
  expect(server.bodies).toHaveLength(2);
  expect(server.bodies[0]).toBe(server.bodies[1]);
  expect(server.cursor).toBe(4);
  expect(server.receipts.size).toBe(1);
  expect(
    server.consoleErrors.filter((text) => text.includes("same key")),
  ).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Save provisional intake" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await panel.screenshot({
      path: testInfo.outputPath(`closure-${width}.png`),
    });
  }
});

test("stale closure is retained and a fresh checklist never silently rebases the request", async ({
  page,
  browserName,
}, testInfo) => {
  const { server, panel, save, prepare } = await bench(page);
  await save();
  server.cursor++;
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(
    panel.getByText("Server state changed.", { exact: false }),
  ).toBeVisible();
  expect(server.receipts.size).toBe(0);
  await prepare();
  await expect(
    panel.getByLabel("Every volunteer has synced", { exact: false }),
  ).not.toBeChecked();
  expect(server.bodies).toHaveLength(1);
  await panel
    .getByLabel("Every volunteer has synced", { exact: false })
    .check();
  await panel
    .getByLabel("I reviewed the ticket outcomes", { exact: false })
    .check();
  await panel.getByLabel("I understand that closing", { exact: false }).check();
  // A refresh of identical versions still resets deliberate checklist consent.
  await prepare();
  await expect(
    panel.getByLabel("Every volunteer has synced", { exact: false }),
  ).not.toBeChecked();
  await panel
    .getByRole("button", { name: "Save reviewed close request" })
    .click();
  await expect(
    panel.getByRole("heading", { name: "Finish the shared repair bench" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await panel.screenshot({
      path: testInfo.outputPath(`checklist-${width}.png`),
    });
  }
  await save();
  server.denied = true;
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(panel.getByRole("alert")).toContainText("permission");
  server.denied = false;
  server.status = "closed";
  server.cursor++;
  await panel
    .getByLabel("Check the current server event", { exact: false })
    .check();
  await panel
    .getByRole("button", { name: "Review saved close request online" })
    .click();
  await expect(
    panel.getByText("Changed or closed event verified online.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Retry saved close request" }),
  ).toHaveCount(0);
  const records = await page.evaluate(
    async ({ accountId, eventId }) => {
      const path = "/src/local/team-recovery.ts";
      const cachePath = "/src/local/team-cache.ts";
      const {
        exportTeamRecovery,
      }: typeof import("../src/local/team-recovery") = await import(path);
      const { activateTeamAccount }: typeof import("../src/local/team-cache") =
        await import(cachePath);
      return (
        await exportTeamRecovery((await activateTeamAccount(accountId))!)
      ).eventClosures.filter((row) => row.eventId === eventId);
    },
    { accountId, eventId },
  );
  expect(records).toHaveLength(2);
  expect(records.filter((row) => row.reviewedAt !== null)).toHaveLength(1);
});

test("unfinished outcomes and pending device work disable closure and account changes hide the checklist", async ({
  page,
}) => {
  const { server, panel, prepare } = await bench(page);
  server.unfinished = true;
  server.cursor++;
  await prepare();
  await expect(
    panel.getByText("1 ticket without outcomes", { exact: false }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save reviewed close request" }),
  ).toBeDisabled();
  server.unfinished = false;
  server.cursor++;
  await page.getByLabel("Item category", { exact: true }).fill("Other");
  await page
    .getByLabel("Fault description", { exact: true })
    .fill("Provisional synthetic case");
  await page.getByRole("button", { name: "Save provisional intake" }).click();
  await prepare();
  await expect(
    panel.getByText("1 queued case change", { exact: false }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save reviewed close request" }),
  ).toBeDisabled();
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(path);
    await activateTeamAccount(null);
  });
  await expect(
    page.getByText("Close this repair event", { exact: true }),
  ).toHaveCount(0);
  expect(server.bodies).toEqual([]);
});

test("repairers see a truthful close permission boundary", async ({ page }) => {
  const { panel } = await bench(page, "repairer");
  await expect(
    panel.getByText("An event owner or coordinator must", { exact: false }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Refresh close checklist" }),
  ).toHaveCount(0);
});
