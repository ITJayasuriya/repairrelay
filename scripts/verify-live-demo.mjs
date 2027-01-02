import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit, expect } from "@playwright/test";

// Disposable browser storage only; this public demo never writes hosted repair data.
const revision = process.argv[2];
assert.match(
  revision ?? "",
  /^[a-f0-9]{7,40}$/,
  "Supply the expected Git revision",
);
const origin = "https://isuru-repairrelay.pages.dev";
await mkdir("test-results", { recursive: true });
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch();
  try {
    const options = {
      viewport: { width: 360, height: 800 },
      serviceWorkers: "block",
    };
    const context = await browser.newContext(options);
    const external = [];
    const onlyPages = (route) => {
      if (new URL(route.request().url()).origin === origin)
        return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort("blockedbyclient");
    };
    await context.route("**/*", onlyPages);
    const page = await context.newPage();
    const response = await page.goto(`${origin}/demo`);
    assert.equal(response.status(), 200);
    await expect(page.locator("footer")).toContainText(
      `revision ${revision.slice(0, 7)}`,
    );
    await page.getByLabel("Reported fault").fill("Synthetic release check");
    await page.getByRole("button", { name: "Register demo ticket" }).click();
    await expect(page.locator(".save-status")).toContainText(
      "Saved on this device",
    );
    await page.getByRole("button", { name: "Claim in demo" }).click();
    await expect(page.locator(".handoff")).toContainText("Demo repairer");
    await context.setOffline(true);
    await page.getByLabel("Handoff note").fill("Synthetic offline handoff");
    await page.getByRole("button", { name: "Save handoff note" }).click();
    await expect(
      page.getByText("Synthetic offline handoff", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Repair outcome").selectOption("repairable");
    await page
      .getByRole("button", { name: "Close ticket with outcome" })
      .click();
    await expect(
      page.getByText("Outcome: Repairable — more work needed"),
    ).toBeVisible();
    await context.setOffline(false);
    await page.reload();
    await page
      .getByRole("button", { name: /D-.*Synthetic release check/ })
      .click();
    await expect(
      page.getByText("Synthetic offline handoff", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Outcome: Repairable — more work needed"),
    ).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Back up demo data" }).click();
    const stream = await (await downloaded).createReadStream();
    assert.ok(stream);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const backupBytes = Buffer.concat(chunks);
    const backup = JSON.parse(backupBytes.toString("utf8"));
    assert.equal(backup.format, "repairrelay-demo-backup");
    assert.equal(backup.cases.length, 1);
    assert.equal(backup.cases[0].outcome, "repairable");
    assert.equal(backup.cases[0].notes[0].body, "Synthetic offline handoff");
    assert.equal(backup.commands.length, 4);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: `test-results/live-${name}-${width}.png`,
        fullPage: true,
      });
    }
    const recovered = await browser.newContext(options);
    await recovered.route("**/*", onlyPages);
    const recovery = await recovered.newPage();
    await recovery.goto(`${origin}/demo`);
    await expect(recovery.locator("footer")).toContainText(
      `revision ${revision.slice(0, 7)}`,
    );
    await recovery.getByText("Restore a demo backup", { exact: true }).click();
    await recovery.getByLabel("Demo backup file").setInputFiles({
      name: "synthetic-release-check.json",
      mimeType: "application/json",
      buffer: backupBytes,
    });
    await expect(
      recovery.getByText("Backup preview · 1 tickets"),
    ).toBeVisible();
    await recovery
      .getByRole("button", { name: "Restore these demo tickets" })
      .click();
    await expect(
      recovery.getByText("Restored 1 demo tickets on this device.", {
        exact: false,
      }),
    ).toBeVisible();
    await recovery.reload();
    await recovery
      .getByRole("button", { name: /D-.*Synthetic release check/ })
      .click();
    await expect(
      recovery.getByText("Synthetic offline handoff", { exact: true }),
    ).toBeVisible();
    await expect(
      recovery.getByText("Outcome: Repairable — more work needed"),
    ).toBeVisible();
    assert.deepEqual(
      external,
      [],
      "Independent demo attempted an external request",
    );
    console.log(
      `PASS: live ${name} revision ${revision.slice(0, 7)} intake/claim/offline note/outcome/online reload/backup/fresh-profile restore/reflow; Pages-only requests`,
    );
  } finally {
    await browser.close();
  }
}
