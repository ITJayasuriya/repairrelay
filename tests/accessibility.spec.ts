import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("team skip link moves keyboard focus into the team connection", async ({
  page,
}) => {
  await page.goto("/events");
  await page.getByRole("link", { name: "Skip to team connection" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByRole("main")).toHaveCSS("outline-style", "solid");
});

test("demo claim and outcome keep keyboard focus on the changed ticket", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByLabel("Reported fault").fill("Synthetic keyboard kettle");
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  const heading = page.getByRole("heading", {
    name: "Synthetic keyboard kettle",
    exact: true,
  });
  await page.getByRole("button", { name: "Claim in demo" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Handoff note")).toBeVisible();
  await expect(heading).toBeFocused();
  await page.getByRole("button", { name: "Close ticket with outcome" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Outcome: Repaired", { exact: true }),
  ).toBeVisible();
  await expect(heading).toBeFocused();
});

test("demo reflows long repair text and retains usable controls under display preferences", async ({
  page,
  browserName,
}, testInfo) => {
  await page.goto("/demo");
  await page.getByLabel("Reported fault").fill(`Synthetic ${"W".repeat(160)}`);
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  for (const width of [320, 640, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const font of [16, 32]) {
      // Text enlargement plus 320px reflow are separate from native browser zoom.
      await page.evaluate((font) => {
        document.documentElement.style.fontSize = `${font}px`;
      }, font);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              ".workspace, .repair-summary form, .repair-summary fieldset, .recovery .actions, .device-readiness .actions",
            ),
          ]
            .filter(
              (el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1,
            )
            .map((el) => el.className || el.tagName),
        ),
      ).toEqual([]);
      expect(
        await page
          .locator(".queue-heading select")
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(font);
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await page.setViewportSize({ width: 360, height: 900 });
  // WebKit accepts forced-colours media emulation but doesn't remap all colours.
  await page.emulateMedia({
    reducedMotion: "reduce",
    ...(browserName === "chromium" ? { forcedColors: "active" as const } : {}),
  });
  const ticket = page.locator('.queue button[aria-pressed="true"]');
  await page.getByRole("button", { name: "Claim in demo" }).focus();
  await page.keyboard.press(
    process.platform === "darwin" && browserName === "webkit"
      ? "Alt+Shift+Tab"
      : "Shift+Tab",
  );
  await expect(ticket).toBeFocused();
  await expect(ticket).toHaveCSS("outline-style", "solid");
  await expect(ticket).toHaveCSS("border-top-width", "2px");
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((animation) => animation.playState === "running").length,
    ),
  ).toBe(0);
  await ticket.screenshot({
    path: testInfo.outputPath("selected-ticket-preferences.png"),
  });
  await page.screenshot({
    path: testInfo.outputPath("reflow-preferences-360.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Claim in demo" }).click();
  await page
    .getByLabel("Handoff note")
    .fill("Synthetic reduced-motion handoff");
  await page.getByRole("button", { name: "Save handoff note" }).click();
  await expect(
    page.getByText("Synthetic reduced-motion handoff", { exact: true }),
  ).toBeVisible();
  if (browserName === "chromium") {
    await page.emulateMedia({ forcedColors: "none" });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
});
