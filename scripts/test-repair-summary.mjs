import assert from "node:assert/strict";
import { expect } from "@playwright/test";

async function readDownload(download) {
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

export async function verifyRepairSummary(page, context, eventId, bootstrap) {
  const response = await bootstrap({ p_event_id: eventId });
  assert.equal(response.http, 200);
  const snapshot = response.data;
  const eligible = snapshot.cases.filter((repair) =>
    ["Small electrical", "Electronics"].includes(repair.category),
  );
  assert.equal(eligible.length, 1);
  await page.getByText("Export repair summary", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Repair summary export" });
  await expect(panel.getByLabel("Event date", { exact: true })).toHaveValue(
    snapshot.event.event_date,
  );
  await expect(panel.getByLabel("Event date", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await panel.getByLabel("Event country code").fill("LKA");
  await panel
    .getByLabel("Data provider")
    .fill("Disposable local database fixture");
  await context.setOffline(true);
  await panel.getByRole("button", { name: "Prepare summary preview" }).click();
  await expect(
    panel.getByRole("heading", { name: "Prepared snapshot" }),
  ).toBeFocused();
  await expect(
    panel.getByText("Electronics · Unknown", { exact: true }),
  ).toBeVisible();
  await panel.getByRole("checkbox").check();
  const csvDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download ORDS CSV" }).click();
  const csv = await readDownload(await csvDownload);
  assert.ok(csv.includes(eligible[0].id));
  assert.ok(csv.includes('"Synthetic sender","Unknown"'));
  assert.ok(!csv.includes(snapshot.event.owner_id));
  assert.ok(!csv.includes("Concurrent bench note"));
  const manifestDownload = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "Download mapping manifest" })
    .click();
  const manifest = JSON.parse(await readDownload(await manifestDownload));
  assert.equal(manifest.standard.version, "0.3");
  assert.equal(manifest.included_count, 1);
  assert.equal(manifest.excluded.length, snapshot.cases.length - 1);
  assert.deepEqual(manifest.source, {
    mode: "team",
    event_id: eventId,
    cursor: snapshot.cursor,
    event_status: snapshot.event.status,
    pending_commands_excluded: 0,
    membership_request_pending: false,
  });
  const retained = await page.evaluate(async (event) => {
    const { teamCache } = await import("/src/local/team-cache.ts");
    const session = (await teamCache.control.get("active")).session;
    return (await teamCache.events.get([session.accountId, event])).snapshot;
  }, eventId);
  assert.deepEqual(retained, snapshot);
  await context.setOffline(false);
  console.log(
    "PASS: rendered ORDS0.3 CSV/manifest downloads offline from real confirmed Supabase snapshot; outcome, exclusions, cursor, privacy and unchanged storage verified",
  );
}
