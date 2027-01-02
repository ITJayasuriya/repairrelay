import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
// All data in this file is synthetic; retain useful state if setup fails in CI.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus || page.isClosed()) return;
  const state = await page
    .evaluate(() => ({
      path: location.pathname,
      visibleState: [
        ...document.querySelectorAll("h1, h2, h3, [role=alert], [role=status]"),
      ]
        .filter((el) => el.getClientRects().length)
        .map((el) => el.textContent?.trim().slice(0, 240)),
    }))
    .catch(() => null);
  console.log("Retention fixture state:", JSON.stringify(state));
});
const accountId = "10000000-0000-4000-8000-000000000001",
  eventId = "20000000-0000-4000-8000-000000000001";
async function bench(page: Page, role = "owner") {
  const server = {
    loseResponse: false,
    denied: false,
    bodies: [] as string[],
    deleted: false,
  };
  const event = {
    id: eventId,
    owner_id: accountId,
    title: "Saturday repair bench",
    event_date: "2026-12-30",
    timezone: "Asia/Colombo",
    status: "closed",
    membership_version: 1,
    change_seq: 3,
    next_ticket_no: 1,
    created_at: "2026-12-30T00:00:00Z",
  };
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
  await page.route("**/rest/v1/rpc/read_repair_protocol", (route) =>
    route.fulfill({ json: { command_versions: [1], snapshot_versions: [1] } }),
  );
  await page.route("**/rpc/bootstrap_repair_event", (route) =>
    route.fulfill({
      json: { schema_version: 1, role, cursor: 3, cases: [], notes: [], event },
    }),
  );
  await page.route("**/rpc/delete_repair_event", async (route) => {
    const body = route.request().postData()!;
    server.bodies.push(body);
    const value = route.request().postDataJSON();
    if (server.denied) return route.fulfill({ status: 403, json: {} });
    server.deleted = true;
    if (server.loseResponse) {
      server.loseResponse = false;
      return route.abort("failed");
    }
    return route.fulfill({
      json: {
        status: "deleted",
        event_id: eventId,
        owner_id: accountId,
        command_id: value.p_command_id,
        deleted_at: "2026-12-30T12:00:00+00:00",
      },
    });
  });
  const panel = page.getByRole("region", {
    name: /Keep only the copies you need|Deletion awaiting server confirmation/,
  });
  async function open(saved = false) {
    await page.goto("/events");
    await page
      .getByRole("button", { name: "Confirm existing sign-in" })
      .click();
    if (saved)
      await page.getByRole("button", { name: /Saturday repair bench/ }).click();
    else {
      await page.getByLabel("Event ID", { exact: true }).fill(eventId);
      await page
        .getByRole("button", { name: "Download event", exact: true })
        .click();
    }
    await page
      .getByText("Event deletion and device copies", { exact: true })
      .click();
  }
  async function prepare() {
    await panel
      .getByRole("button", { name: "Refresh deletion checklist" })
      .click();
    await expect(
      panel.getByText("Closed event refreshed online.", { exact: false }),
    ).toBeVisible();
  }
  async function save() {
    await prepare();
    await panel.getByLabel("I checked any summary", { exact: false }).check();
    await panel.getByLabel("I agreed retention", { exact: false }).check();
    await panel.getByLabel("Type DELETE", { exact: false }).fill("DELETE");
    await panel
      .getByRole("button", { name: "Save permanent deletion request" })
      .click();
    await expect(
      panel.getByRole("heading", {
        name: "Deletion awaiting server confirmation",
      }),
    ).toBeFocused();
  }
  return { server, panel, open, prepare, save, event };
}
test("reviewed owner deletion survives reload and lost response, clears its copy only after server receipt", async ({
  page,
  browserName,
}) => {
  const { server, panel, open, save } = await bench(page);
  await open();
  await save();
  expect(server.bodies).toEqual([]);
  server.loseResponse = true;
  await panel
    .getByRole("button", { name: "Retry saved deletion request" })
    .click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await open(true);
  await expect(
    panel.getByRole("heading", {
      name: "Deletion awaiting server confirmation",
    }),
  ).toBeVisible();
  if (browserName === "chromium")
    expect(
      (await new AxeBuilder({ page }).include(".event-retention").analyze())
        .violations,
    ).toEqual([]);
  await panel
    .getByRole("button", { name: "Retry saved deletion request" })
    .click();
  await expect(
    page.getByText(
      "Server deletion confirmed. This account’s event copy was cleared",
      { exact: false },
    ),
  ).toBeVisible();
  expect(server.bodies).toHaveLength(2);
  expect(server.bodies[0]).toBe(server.bodies[1]);
  const stored = await page.evaluate(async () => {
    const p = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(p);
    return {
      events: await teamCache.events.count(),
      receipts: await teamCache.deletions.toArray(),
    };
  });
  expect(stored.events).toBe(0);
  expect(stored.receipts[0]!.result!.status).toBe("deleted");
});
test("deletion checklist has deliberate confirmations, honest offline error and readable mobile and desktop states", async ({
  page,
  browserName,
}, testInfo) => {
  const { panel, open, prepare, server } = await bench(page);
  await open();
  await prepare();
  await panel
    .getByRole("button", { name: "Save permanent deletion request" })
    .click();
  await expect(
    panel.getByRole("heading", { name: "Keep only the copies you need" }),
  ).toBeVisible();
  expect(server.bodies).toEqual([]);
  await panel.getByLabel("I checked any summary", { exact: false }).check();
  await panel.getByLabel("I agreed retention", { exact: false }).check();
  await panel.getByLabel("Type DELETE", { exact: false }).fill("delete");
  await panel
    .getByRole("button", { name: "Save permanent deletion request" })
    .click();
  await expect(panel.getByLabel("Type DELETE", { exact: false })).toBeFocused();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 950 });
    await panel.scrollIntoViewIfNeeded();
    const layout = await page.evaluate(() => {
      const viewport = innerWidth;
      const scrollWidth = document.documentElement.scrollWidth;
      const overflowing =
        scrollWidth <= viewport
          ? []
          : [...document.querySelectorAll("*")]
              .map((el) => {
                const rect = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return {
                  tag: el.tagName,
                  id: el.id,
                  class: el.getAttribute("class"),
                  left: rect.left,
                  right: rect.right,
                  client: el.clientWidth,
                  scroll: el.scrollWidth,
                  overflowX: style.overflowX,
                  display: style.display,
                  minWidth: style.minWidth,
                };
              })
              .filter(
                (el) =>
                  el.right > viewport ||
                  el.left < 0 ||
                  (el.client > 0 && el.scroll > el.client + 1),
              )
              .slice(0, 60);
      return {
        viewport,
        scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        overflowing,
      };
    });
    expect(layout.scrollWidth <= layout.viewport, JSON.stringify(layout)).toBe(
      true,
    );
    expect(
      await panel
        .locator('input[type="text"]')
        .evaluate((el) => getComputedStyle(el).fontSize),
    ).toBe("16px");
    await panel.screenshot({
      path: testInfo.outputPath(`retention-${width}.png`),
    });
    if (width === 360) {
      // A long event ID stays editable without growing the page in WebKit.
      const eventInput = page.getByLabel("Event ID", { exact: true });
      await expect(eventInput).toHaveValue(eventId);
      await eventInput.selectText();
      expect(
        await eventInput.evaluate(
          (el) =>
            el instanceof HTMLInputElement &&
            el.selectionStart === 0 &&
            el.selectionEnd === el.value.length,
        ),
      ).toBe(true);
      await eventInput.press("ArrowRight");
      await eventInput.press("Backspace");
      await expect(eventInput).toHaveValue(eventId.slice(0, -1));
      await eventInput.press(eventId.slice(-1));
      await expect(eventInput).toHaveValue(eventId);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      // The full accessible checklist labels must wrap at enlarged text sizes.
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      for (const name of [
        "Permanent server deletion checklist",
        "Clear only this account’s device copy",
      ]) {
        const group = panel.getByRole("group", { name });
        await expect(group).toBeVisible();
        const bounds = await group.evaluate((el) => {
          const legend = el.querySelector("legend")!;
          const fieldset = el.getBoundingClientRect();
          const box = legend.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(legend);
          return {
            name: legend.textContent,
            fieldsetRight: fieldset.right,
            legendRight: box.right,
            labelRight: range.getBoundingClientRect().right,
            legendHeight: box.height,
            lineHeight: parseFloat(getComputedStyle(legend).lineHeight),
          };
        });
        expect(bounds.legendRight, JSON.stringify(bounds)).toBeLessThanOrEqual(
          bounds.fieldsetRight + 1,
        );
        expect(bounds.labelRight, JSON.stringify(bounds)).toBeLessThanOrEqual(
          bounds.fieldsetRight + 1,
        );
        expect(bounds.legendHeight).toBeGreaterThan(bounds.lineHeight);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(360);
      await page.evaluate(() => {
        document.documentElement.style.removeProperty("font-size");
      });
    }
  }
  if (browserName === "chromium")
    expect(
      (await new AxeBuilder({ page }).include(".event-retention").analyze())
        .violations,
    ).toEqual([]);
  await page.route("**/auth/v1/user", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.context().setOffline(true);
  await panel
    .getByRole("button", { name: "Refresh deletion checklist" })
    .click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save permanent deletion request" }),
  ).toHaveCount(0);
  expect(server.deleted).toBe(false);
});
test("a repairer can deliberately clear only their device copy without server deletion authority", async ({
  page,
}) => {
  const { panel, open, server } = await bench(page, "repairer");
  await open();
  await expect(
    panel.getByRole("button", { name: "Refresh deletion checklist" }),
  ).toHaveCount(0);
  await panel.getByLabel("I checked my downloads", { exact: false }).check();
  await panel.getByRole("button", { name: "Clear this device copy" }).click();
  await expect(
    page.getByText("Event copy cleared from this device for this account.", {
      exact: false,
    }),
  ).toBeVisible();
  expect(server.bodies).toEqual([]);
  expect(server.deleted).toBe(false);
});
