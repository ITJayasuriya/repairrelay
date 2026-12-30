import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ request }) => {
  await request.post("/__pwa/release/one");
});

async function openDevice(page: import("@playwright/test").Page) {
  const disclosure = page.getByText("Device storage and offline app", {
    exact: true,
  });
  await disclosure.focus();
  await disclosure.press("Enter");
  await expect(disclosure).toBeFocused();
  await expect(
    page.getByText("Static app saved for offline opening on this browser.", {
      exact: true,
    }),
  ).toBeVisible();
}

async function changeArtifact(
  active: import("@playwright/test").Page,
  context: import("@playwright/test").BrowserContext,
  request: import("@playwright/test").APIRequestContext,
  version: "one" | "two",
) {
  await request.post(`/__pwa/release/${version}`);
  const device = active.locator("details.device-readiness");
  if (!(await device.evaluate((el) => (el as HTMLDetailsElement).open)))
    await device.locator("summary").click();
  await active.getByRole("button", { name: "Check for app updates" }).click();
  await expect(
    active.getByText("A new app version is ready and waiting.", {
      exact: true,
    }),
  ).toBeVisible();
  await active.close();
  const next = await context.newPage();
  await next.goto("/events");
  await expect(next.locator('meta[name="pwa-test-version"]')).toHaveAttribute(
    "content",
    version,
  );
  await next
    .getByRole("button", { name: "Open saved team work on this device" })
    .click();
  await next
    .getByRole("button", {
      name: "Open saved event Saved repair bench",
      exact: true,
    })
    .click();
  return next;
}

test("production shell opens offline and retains saved work without caching API or callback responses", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/demo");
  await openDevice(page);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await page
    .getByLabel("Reported fault")
    .fill("Synthetic offline shell kettle");
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await expect(page.locator(".save-status")).toContainText(
    "Saved on this device",
  );
  const replies = await page.evaluate(async () =>
    Promise.all([
      fetch("/api/probe?note=synthetic-private").then((r) => r.json()),
      fetch("/auth/callback?code=synthetic-private").then((r) => r.json()),
      fetch("/api/probe", { method: "POST", body: "synthetic-private" }).then(
        (r) => r.json(),
      ),
    ]),
  );
  expect(replies).toEqual([
    { source: "network", method: "GET" },
    { source: "network", method: "GET" },
    { source: "network", method: "POST" },
  ]);
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    return (
      await Promise.all(
        keys.map(async (key) =>
          (await (await caches.open(key)).keys()).map(
            (request) => new URL(request.url).pathname,
          ),
        ),
      )
    ).flat();
  });
  expect(cached).toContain("/index.html");
  expect(cached).toContain("/manifest.webmanifest");
  expect(cached.some((path) => /api|auth/.test(path))).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: /D-.*Synthetic offline shell kettle/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /D-.*Synthetic offline shell kettle/ })
    .click();
  await page.getByRole("button", { name: "Claim in demo" }).click();
  await page.getByLabel("Handoff note").fill("Saved after an offline reload");
  await page.getByRole("button", { name: "Save handoff note" }).click();
  await expect(
    page.getByText("Saved after an offline reload", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: /D-.*Synthetic offline shell kettle/ })
    .click();
  await expect(
    page.getByText("Saved after an offline reload", { exact: true }),
  ).toBeVisible();
  await page
    .getByText("Device storage and offline app", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Check device storage", exact: true })
    .click();
  await expect(
    page.getByText(/Browser storage protection (not )?granted/),
  ).toBeVisible();
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("device-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: testInfo.outputPath("device-desktop.png"),
    fullPage: true,
  });
  await page.goto("/events");
  await expect(
    page.getByRole("heading", { name: "Connect your team" }),
  ).toBeVisible();
  await context.setOffline(false);
});

test("waiting update leaves two tabs and form text intact, activates only after both close", async ({
  page,
  context,
  request,
}, testInfo) => {
  await page.goto("/demo");
  await openDevice(page);
  await page.reload();
  const second = await context.newPage();
  await second.goto("/demo");
  await page.getByLabel("Reported fault").fill("Unsaved first tab");
  await second.getByLabel("Reported fault").fill("Unsaved second tab");
  await request.post("/__pwa/release/two");
  await page
    .getByText("Device storage and offline app", { exact: true })
    .click();
  await page.getByRole("button", { name: "Check for app updates" }).click();
  await expect(
    page.getByText("A new app version is ready and waiting.", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({
    path: testInfo.outputPath("waiting-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: testInfo.outputPath("waiting-desktop.png"),
    fullPage: true,
  });
  await expect(page.getByLabel("Reported fault")).toHaveValue(
    "Unsaved first tab",
  );
  await expect(second.getByLabel("Reported fault")).toHaveValue(
    "Unsaved second tab",
  );
  await expect(page.locator('meta[name="pwa-test-version"]')).toHaveAttribute(
    "content",
    "one",
  );
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await expect(
    second.getByRole("button", { name: /D-.*Unsaved first tab/ }),
  ).toBeVisible();
  await page.close();
  expect(
    await second.evaluate(
      async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
    ),
  ).toBe(true);
  await expect(second.getByLabel("Reported fault")).toHaveValue(
    "Unsaved second tab",
  );
  await second.getByRole("button", { name: "Register demo ticket" }).click();
  await expect(second.locator(".save-status")).toContainText(
    "Saved on this device",
  );
  await second.goto("about:blank");
  const reopened = await context.newPage();
  await reopened.goto("/demo");
  await expect(
    reopened.locator('meta[name="pwa-test-version"]'),
  ).toHaveAttribute("content", "two");
  await expect(
    reopened.getByRole("button", { name: /D-.*Unsaved first tab/ }),
  ).toBeVisible();
  await expect(
    reopened.getByRole("button", { name: /D-.*Unsaved second tab/ }),
  ).toBeVisible();
  expect(
    await reopened.evaluate(
      async () =>
        (await caches.keys()).filter((key) =>
          key.startsWith("repairrelay-shell-"),
        ).length,
    ),
  ).toBe(1);
});

test("failed update installation retains the old offline shell and records", async ({
  page,
  context,
  request,
}) => {
  await page.goto("/demo");
  await openDevice(page);
  await page.reload();
  await page.getByLabel("Reported fault").fill("Retain through failed install");
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await expect(page.locator(".save-status")).toContainText(
    "Saved on this device",
  );
  await request.post("/__pwa/release/two?broken=1");
  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const installed = new Promise<string>((resolve) =>
      registration!.addEventListener(
        "updatefound",
        () => {
          const worker = registration!.installing!;
          worker.addEventListener("statechange", () => {
            if (worker.state === "redundant") resolve(worker.state);
          });
        },
        { once: true },
      ),
    );
    await registration!.update();
    return installed;
  });
  expect(state).toBe("redundant");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('meta[name="pwa-test-version"]')).toHaveAttribute(
    "content",
    "one",
  );
  await expect(
    page.getByRole("button", { name: /D-.*Retain through failed install/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      async () =>
        (await caches.keys()).filter((key) =>
          key.startsWith("repairrelay-shell-"),
        ).length,
    ),
  ).toBe(1);
});

test("initial cache failure reports unavailable while demo saves remain usable", async ({
  page,
  request,
}) => {
  await request.post("/__pwa/release/one?broken=1");
  await page.goto("/demo");
  await page
    .getByText("Device storage and offline app", { exact: true })
    .click();
  await expect(
    page.getByText(/Offline app loading is unavailable/),
  ).toBeVisible();
  await page.getByLabel("Reported fault").fill("Synthetic no offline cache");
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await expect(page.locator(".save-status")).toContainText(
    "Saved on this device",
  );
  expect(
    await page.evaluate(
      async () =>
        (await caches.keys()).filter((key) =>
          key.startsWith("repairrelay-shell-"),
        ).length,
    ),
  ).toBe(0);
});

test("storage protection denial and failure are honest and preserve form text", async ({
  page,
}) => {
  await page.goto("/demo");
  await openDevice(page);
  await page.getByLabel("Reported fault").fill("Unsaved storage review");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        persisted: async () => false,
        persist: async () => false,
        estimate: async () => ({ usage: 1024 }),
      },
    });
  });
  await page
    .getByRole("button", { name: "Request storage protection" })
    .click();
  await expect(
    page.getByText(/Browser storage protection not granted/),
  ).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        persisted: async () => false,
        persist: async () => {
          throw new DOMException("Denied", "SecurityError");
        },
      },
    });
  });
  await page
    .getByRole("button", { name: "Request storage protection" })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Storage protection could not be checked",
  );
  await expect(page.getByLabel("Reported fault")).toHaveValue(
    "Unsaved storage review",
  );
  await expect(
    page.getByRole("button", { name: "Request storage protection" }),
  ).toBeEnabled();
});

test("production team shell reopens saved work across cold offline reloads and fences a different account", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  test.setTimeout(60000);
  const accountId = "10000000-0000-4000-8000-000000000001";
  const eventId = "20000000-0000-4000-8000-000000000002";
  await page.goto("/demo");
  await openDevice(page);
  await page.evaluate((accountId) => {
    const token = `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify({ sub: accountId, exp: Math.floor(Date.now() / 1000) + 3600 }))}.synthetic`;
    localStorage.setItem(
      "repairrelay-auth:127.0.0.1:4175",
      JSON.stringify({
        access_token: token,
        refresh_token: "synthetic",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: accountId, aud: "authenticated", role: "authenticated" },
      }),
    );
  }, accountId);
  let userRequests = 0,
    mutations = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/v1/user")) userRequests++;
    if (request.url().includes("/rpc/apply_repair_command")) mutations++;
  });
  await page.goto("/events");
  await page
    .getByRole("button", { name: "Open saved team work on this device" })
    .click();
  await expect(page.getByRole("alert")).toContainText("authentication");
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByLabel("Event ID", { exact: true }).fill(eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Saved repair bench", exact: true }),
  ).toBeVisible();
  const received = await page
    .locator("time")
    .evaluateAll((times) => times.map((time) => time.getAttribute("datetime")));
  expect(received).toHaveLength(2);
  expect(received[0]).toBe(received[1]);
  // Expired credentials must not make locally acknowledged work inaccessible.
  await page.evaluate(() => {
    const key = "repairrelay-auth:127.0.0.1:4175";
    const cached = JSON.parse(localStorage.getItem(key)!);
    cached.expires_at = Math.floor(Date.now() / 1000) - 120;
    localStorage.setItem(key, JSON.stringify(cached));
  });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole("button", { name: "Open saved team work on this device" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Saved device work", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Identity and membership are not confirmed online.", {
      exact: false,
    }),
  ).toBeVisible();
  const initialRequests = userRequests;
  await page
    .getByRole("button", {
      name: "Open saved event Saved repair bench",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Loaded from device storage", { exact: false }),
  ).toBeVisible();
  expect(
    await page
      .locator("time")
      .evaluateAll((times) =>
        times.map((time) => time.getAttribute("datetime")),
      ),
  ).toEqual(received);
  expect(userRequests).toBe(initialRequests);
  await page.getByLabel("Item category", { exact: true }).fill("Radio");
  await page
    .getByLabel("Fault description", { exact: true })
    .fill("Cold offline dial");
  await page.getByRole("button", { name: "Save provisional intake" }).click();
  await page
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  const draft = page
    .getByRole("listitem")
    .filter({ has: page.getByText("Cold offline dial", { exact: true }) });
  await draft
    .getByLabel("Handoff note", { exact: true })
    .fill("Preserve after cold reload");
  await draft.getByRole("button", { name: "Save pending note" }).click();
  await expect(draft.getByRole("status")).toHaveText(
    "Saved on this device. Awaiting server confirmation.",
  );
  await expect(
    page.getByText("Preserve after cold reload", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("2 queued changes on this device", { exact: false }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: "Open saved team work on this device" })
    .click();
  await page
    .getByRole("button", {
      name: "Open saved event Saved repair bench",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("2 queued changes on this device", { exact: false }),
  ).toBeVisible();
  await page
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await expect(
    page.getByText("Preserve after cold reload", { exact: true }),
  ).toBeVisible();
  expect(mutations).toBe(0);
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
      path: testInfo.outputPath(`cold-team-${width}.png`),
      fullPage: true,
    });
  }
  // Simulate another cached SDK account on the next visit. It must invalidate A.
  await page.evaluate(() => {
    const key = "repairrelay-auth:127.0.0.1:4175";
    const cached = JSON.parse(localStorage.getItem(key)!);
    cached.user.id = "30000000-0000-4000-8000-000000000003";
    cached.expires_at = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(key, JSON.stringify(cached));
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Open saved team work on this device" })
    .click();
  await expect(page.getByRole("alert")).toContainText("authentication");
  await expect(
    page.getByText("Cold offline dial", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Open saved event Saved repair bench",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("actual production artifact rollback retains frozen team requests, dependent notes and offline use", async ({
  page,
  context,
  request,
  browserName,
}, testInfo) => {
  test.skip(
    !process.env.REPAIRRELAY_ROLLBACK_REF,
    "Use a reviewed compatible PWA ref with test:rollback:local for actual two-revision evidence.",
  );
  test.setTimeout(60000);
  const { readFile } = await import("node:fs/promises");
  const accountId = "10000000-0000-4000-8000-000000000001",
    eventId = "20000000-0000-4000-8000-000000000002";
  await page.goto("/events");
  await openDevice(page);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await page.evaluate((id) => {
    const token = `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }))}.synthetic`;
    localStorage.setItem(
      "repairrelay-auth:127.0.0.1:4175",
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
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByLabel("Event ID", { exact: true }).fill(eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await page.getByLabel("Item category", { exact: true }).fill("Radio");
  await page
    .getByLabel("Fault description", { exact: true })
    .fill("Artifact rollback dial");
  await page.getByRole("button", { name: "Save provisional intake" }).click();
  await expect(
    page.getByText("1 queued changes on this device", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  async function recovery(active: typeof page) {
    await active.getByRole("button", { name: "Review sign out" }).click();
    const downloading = active.waitForEvent("download");
    await active
      .getByRole("button", { name: "Download recovery record" })
      .click();
    const file = await downloading;
    const data = JSON.parse(await readFile((await file.path())!, "utf8"));
    await active.getByRole("button", { name: "Stay signed in" }).click();
    await active
      .getByRole("button", {
        name: "Open saved event Saved repair bench",
        exact: true,
      })
      .click();
    return data.workspaces[0];
  }
  const before = await recovery(page);
  expect(before.pending).toHaveLength(1);
  expect(before.deliveries).toHaveLength(1);
  const oldRevision = await page
    .locator('meta[name="pwa-test-revision"]')
    .getAttribute("content");
  let active = await changeArtifact(page, context, request, "two");
  const newRevision = await active
    .locator('meta[name="pwa-test-revision"]')
    .getAttribute("content");
  expect(newRevision).not.toBe(oldRevision);
  expect((await recovery(active)).deliveries).toEqual(before.deliveries);
  await active
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await active
    .getByLabel("Handoff note", { exact: true })
    .fill("Saved on the newer app");
  await active.getByRole("button", { name: "Save pending note" }).click();
  await expect(
    active.getByText("2 queued changes on this device", { exact: false }),
  ).toBeVisible();
  const upgraded = await recovery(active);
  active = await changeArtifact(active, context, request, "one");
  expect(
    await active
      .locator('meta[name="pwa-test-revision"]')
      .getAttribute("content"),
  ).toBe(oldRevision);
  const rolledBack = await recovery(active);
  expect(rolledBack.pending).toEqual(upgraded.pending);
  expect(rolledBack.deliveries).toEqual(before.deliveries);
  expect(rolledBack.confirmation).toEqual(before.confirmation);
  await context.setOffline(true);
  await active
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await active
    .getByLabel("Handoff note", { exact: true })
    .fill("Saved offline after rollback");
  await active.getByRole("button", { name: "Save pending note" }).click();
  await expect(
    active.getByText("3 queued changes on this device", { exact: false }),
  ).toBeVisible();
  const final = await recovery(active);
  expect(final.pending.slice(0, 2)).toEqual(upgraded.pending);
  expect(final.pending[2].dependsOn).toBe(final.pending[1].commandId);
  expect(final.deliveries).toEqual(before.deliveries);
  if (browserName === "chromium")
    expect(
      (await new AxeBuilder({ page: active }).analyze()).violations,
    ).toEqual([]);
  for (const width of [360, 1280]) {
    await active.setViewportSize({ width, height: 900 });
    expect(
      await active.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await active.screenshot({
      path: testInfo.outputPath(`actual-rollback-${width}.png`),
      fullPage: true,
    });
  }
  await testInfo.attach("artifact-rollback.json", {
    body: JSON.stringify({
      previous_revision: oldRevision,
      current_revision: newRevision,
      final_revision: oldRevision,
      original_requests_preserved: true,
      pending_before: before.pending.length,
      pending_after: final.pending.length,
      browser: browserName,
    }),
    contentType: "application/json",
  });
  await context.setOffline(false);
});

test("actual production artifact rollback preserves v9 deletion intent until the current app recovers it", async ({
  page,
  context,
  request,
}, testInfo) => {
  test.skip(
    !process.env.REPAIRRELAY_ROLLBACK_REF,
    "Requires a reviewed previous PWA source revision.",
  );
  test.setTimeout(60000);
  const accountId = "10000000-0000-4000-8000-000000000001",
    eventId = "20000000-0000-4000-8000-000000000003";
  await page.goto("/events");
  await openDevice(page);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await page.evaluate((id) => {
    const token = `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }))}.synthetic`;
    localStorage.setItem(
      "repairrelay-auth:127.0.0.1:4175",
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
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByLabel("Event ID", { exact: true }).fill(eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Saved repair bench", exact: true }),
  ).toBeVisible();
  let active = await changeArtifact(page, context, request, "two");
  const panel = () => active.locator(".event-retention");
  await panel().locator("summary").click();
  await panel()
    .getByRole("button", { name: "Refresh deletion checklist" })
    .click();
  await expect(
    panel().getByText("Closed event refreshed online.", { exact: false }),
  ).toBeVisible();
  await panel().getByLabel("I checked any summary", { exact: false }).check();
  await panel().getByLabel("I agreed retention", { exact: false }).check();
  await panel().getByLabel("Type DELETE", { exact: false }).fill("DELETE");
  await panel()
    .getByRole("button", { name: "Save permanent deletion request" })
    .click();
  await expect(
    panel().getByRole("heading", {
      name: "Deletion awaiting server confirmation",
    }),
  ).toBeVisible();
  const stored = () =>
    active.evaluate(
      async ({ accountId, eventId }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("repairrelay-team-cache-v1");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const tx = db.transaction(["events", "deletions"]);
          const read = <T>(req: IDBRequest<T>) =>
            new Promise<T>((resolve, reject) => {
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            });
          const [event, rows] = await Promise.all([
            read(tx.objectStore("events").get([accountId, eventId])),
            read(tx.objectStore("deletions").getAll()),
          ]);
          return {
            version: db.version,
            event,
            rows: rows.filter(
              (row) => row.accountId === accountId && row.eventId === eventId,
            ),
          };
        } finally {
          db.close();
        }
      },
      { accountId, eventId },
    );
  const before = await stored();
  expect(before.rows).toHaveLength(1);
  expect(before.rows[0].result).toBeNull();
  active = await changeArtifact(active, context, request, "one");
  expect(await stored()).toEqual(before);
  await expect(active.locator(".event-retention")).toHaveCount(0);
  active = await changeArtifact(active, context, request, "two");
  expect(await stored()).toEqual(before);
  await panel().locator("summary").click();
  await expect(
    panel().getByRole("heading", {
      name: "Deletion awaiting server confirmation",
    }),
  ).toBeVisible();
  await active.setViewportSize({ width: 360, height: 900 });
  await panel().screenshot({
    path: testInfo.outputPath("deletion-after-v8-v9-rollback.png"),
  });
  await panel()
    .getByRole("button", { name: "Retry saved deletion request" })
    .click();
  await expect(
    active.getByText(
      "Server deletion confirmed. This account’s event copy was cleared",
      { exact: false },
    ),
  ).toBeVisible();
  const after = await stored();
  expect(after.event).toBeUndefined();
  expect(after.rows).toHaveLength(1);
  expect(after.rows[0].result.status).toBe("deleted");
  expect(after.rows[0].commandId).toBe(before.rows[0].commandId);
});
