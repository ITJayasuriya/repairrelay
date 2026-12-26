import { test, expect, type Download } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function text(download: Download) {
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream!) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

test("demo summary previews, downloads offline, resets review and preserves excluded tickets", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  await page.goto("/demo");
  await page.getByLabel("Reported fault").fill('Kettle, "switch" loose');
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await page.getByRole("button", { name: "Claim in demo" }).click();
  await page.getByLabel("Repair outcome").selectOption("repairable");
  await page.getByRole("button", { name: "Close ticket with outcome" }).click();
  await page.getByLabel("Item category").selectOption("Textiles");
  await page.getByLabel("Reported fault").fill("Synthetic jacket seam");
  await page.getByRole("button", { name: "Register demo ticket" }).click();
  await page.getByText("Export repair summary", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Repair summary export" });
  await panel.getByLabel("Event date", { exact: true }).fill("2026-12-26");
  await panel.getByLabel("Event country code").fill("LKA");
  await panel.getByLabel("Data provider").fill("Synthetic workshop");
  await context.setOffline(true);
  await panel.getByRole("button", { name: "Prepare summary preview" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    panel.getByRole("heading", { name: "Prepared snapshot" }),
  ).toBeFocused();
  await expect(panel.getByText("1 included · 1 excluded")).toBeVisible();
  await expect(panel.getByText("Small electrical · Repairable")).toBeVisible();
  await panel.getByText("Review excluded categories", { exact: true }).click();
  await expect(panel.getByText(/· Textiles/)).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Download ORDS CSV" }),
  ).toBeDisabled();
  await panel.getByRole("checkbox").check();
  const downloading = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download ORDS CSV" }).click();
  const csvDownload = await downloading;
  expect(csvDownload.suggestedFilename()).toBe("repairrelay-demo-ords-0.3.csv");
  const csv = await text(csvDownload);
  expect(csv).toContain('"Repairable","2026-12-26","LKA","Synthetic workshop"');
  expect(csv).toContain('"Kettle, ""switch"" loose"');
  expect(csv).not.toContain("jacket");
  const manifestDownload = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "Download mapping manifest" })
    .click();
  const manifest = JSON.parse(await text(await manifestDownload));
  expect(manifest).toMatchObject({
    standard: { version: "0.3" },
    mapping_version: 1,
    included_count: 1,
    source: { mode: "demo", synthetic: true },
  });
  expect(manifest.excluded).toHaveLength(1);
  await panel.getByLabel("Data provider").fill("Updated synthetic workshop");
  await expect(
    panel.getByRole("heading", { name: "Prepared snapshot" }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Prepare summary preview" }).click();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  if (browserName === "chromium") {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await panel.screenshot({
        path: testInfo.outputPath(`summary-${width}.png`),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("button", { name: /D-.*jacket/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /D-.*Kettle/ })).toBeVisible();
});

test("summary storage read failure keeps metadata and never offers a partial download", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByText("Export repair summary", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Repair summary export" });
  await panel.getByLabel("Event date", { exact: true }).fill("2026-12-26");
  await panel.getByLabel("Event country code").fill("LKA");
  await panel.getByLabel("Data provider").fill("Keep this metadata");
  await page.evaluate(async () => {
    const path = "/src/local/demo-store.ts";
    const { demoDb }: typeof import("../src/local/demo-store") = await import(
      path
    );
    demoDb.close();
  });
  await panel.getByRole("button", { name: "Prepare summary preview" }).click();
  await expect(panel.getByRole("alert")).toContainText("could not be prepared");
  await expect(panel.getByLabel("Data provider")).toHaveValue(
    "Keep this metadata",
  );
  await expect(
    panel.getByRole("button", { name: "Download ORDS CSV" }),
  ).toHaveCount(0);
});

test("team summary snapshot excludes pending intake, reports membership and rejects stale account handles", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      outboxPath = "/src/local/team-outbox.ts",
      memberPath = "/src/local/team-membership.ts",
      exportPath = "/src/local/repair-summary.ts",
      domainPath = "/src/domain/repair-summary.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(cachePath);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxPath);
    const { queueMembership }: typeof import("../src/local/team-membership") =
      await import(memberPath);
    const { readTeamSummary }: typeof import("../src/local/repair-summary") =
      await import(exportPath);
    const {
      buildRepairSummary,
    }: typeof import("../src/domain/repair-summary") = await import(domainPath);
    const accountId = crypto.randomUUID(),
      eventId = crypto.randomUUID();
    const session = (await activateTeamAccount(accountId))!;
    const repair = {
      id: crypto.randomUUID(),
      event_id: eventId,
      ticket_no: 1,
      category: "Electronics",
      fault: "Confirmed radio fault",
      assigned_to: accountId,
      status: "waiting-for-part",
      outcome: null,
      version: 1,
      archived_at: null,
    };
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 1,
      event: {
        id: eventId,
        owner_id: accountId,
        title: "Summary fixture",
        event_date: "2026-12-26",
        timezone: "Asia/Colombo",
        status: "open",
        membership_version: 0,
        change_seq: 1,
        next_ticket_no: 2,
        created_at: "2026-12-26T00:00:00Z",
      },
      cases: [repair],
      notes: [],
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Electronics", fault: "Unconfirmed intake" },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: repair.id,
      kind: "close",
      payload: { outcome: "repaired" },
    });
    await queueMembership(session, crypto.randomUUID(), {
      eventId,
      userId: crypto.randomUUID(),
      expectedVersion: 0,
      role: "repairer",
    });
    const source = await readTeamSummary(session, eventId);
    const summary = buildRepairSummary(source, {
      eventDate: "2026-12-26",
      country: "LKA",
      provider: "Synthetic workshop",
    });
    const pendingAfter = await teamCache.commands.count();
    await activateTeamAccount(crypto.randomUUID());
    let stale = false;
    try {
      await readTeamSummary(session, eventId);
    } catch {
      stale = true;
    }
    const other = (await activateTeamAccount(crypto.randomUUID()))!;
    let isolated = false;
    try {
      await readTeamSummary(other, eventId);
    } catch {
      isolated = true;
    }
    return {
      rows: summary.rows,
      source: summary.manifest.source,
      csv: summary.csv,
      pendingAfter,
      stale,
      isolated,
    };
  });
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({
    problem: "Confirmed radio fault",
    repair_status: "Unknown",
  });
  expect(result.source).toMatchObject({
    mode: "team",
    cursor: 1,
    pending_commands_excluded: 2,
    membership_request_pending: true,
  });
  expect(result.csv).not.toContain("Unconfirmed");
  expect(result).toMatchObject({
    pendingAfter: 2,
    stale: true,
    isolated: true,
  });
});
