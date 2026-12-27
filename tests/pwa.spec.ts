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
