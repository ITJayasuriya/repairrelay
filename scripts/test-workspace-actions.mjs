import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";

export async function verifyWorkspaceActions(page, context, accountId) {
  const ticket = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: /^Ticket 3/ }) });
  await context.setOffline(true);
  assert.equal(
    await ticket
      .getByRole("button", { name: "Claim ticket online" })
      .isDisabled(),
    true,
  );
  await context.setOffline(false);
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await ticket.getByRole("button", { name: "Claim ticket online" }).click();
  await page.getByRole("alert").filter({ hasText: "unavailable" }).waitFor();
  assert.match(await ticket.locator(".handoff").innerText(), /Unassigned/);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .getByText(`Confirmed owner: ${accountId}`, { exact: false })
    .waitFor();
  await context.setOffline(true);
  await ticket.getByRole("button", { name: "Save waiting for part" }).focus();
  await page.keyboard.press("Enter");
  await ticket
    .getByText("This ticket has pending work", { exact: false })
    .waitFor();
  assert.equal(
    await ticket
      .getByRole("button", { name: "Save waiting for part" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  assert.match(await ticket.locator(".handoff").innerText(), /in-progress/);
  assert.deepEqual(
    (await new AxeBuilder({ page: page }).analyze()).violations,
    [],
  );
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: `/tmp/repairrelay-dec11-actions-${width}.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  }
  await context.setOffline(false);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .locator(".handoff")
    .filter({ hasText: "waiting-for-part" })
    .waitFor();
  await ticket
    .getByRole("button", { name: "Save outcome: repaired", exact: true })
    .click();
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .getByText("Confirmed outcome: repaired", { exact: true })
    .waitFor();
  console.log(
    "PASS: rendered online claim, offline progress and explicit outcome confirm only through real database sync",
  );
}

export async function verifyWorkspaceConflict(page, accountId, eventId, apply) {
  const conflictTicket = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: /^Ticket 1/ }) });
  await conflictTicket
    .getByRole("button", { name: "Claim ticket online" })
    .click();
  await conflictTicket
    .getByText(`Confirmed owner: ${accountId}`, { exact: false })
    .waitFor();
  await conflictTicket
    .getByRole("button", { name: "Save waiting for part" })
    .click();
  await conflictTicket
    .getByText("This ticket has pending work", { exact: false })
    .waitFor();
  const queued = await page.evaluate(
    async ({ account, event }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return (
        await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .toArray()
      )[0];
    },
    { account: accountId, event: eventId },
  );
  const result = await apply({
    p_event_id: eventId,
    p_command_id: crypto.randomUUID(),
    p_case_id: queued.intent.caseId,
    p_base_version: queued.baseVersion,
    p_kind: "note",
    p_payload: { body: "Concurrent bench note" },
  });
  assert.equal(result.http, 200);
  assert.equal(result.data.status, "applied");
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "ticket changed on the server" })
    .waitFor();
  await conflictTicket
    .getByText("Concurrent bench note", { exact: true })
    .waitFor();
  assert.match(
    await conflictTicket.locator(".handoff").innerText(),
    /in-progress/,
  );
  const preserved = await page.evaluate(
    async ({ account, event }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return (
        await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .toArray()
      )[0];
    },
    { account: accountId, event: eventId },
  );
  assert.deepEqual(preserved, queued);
  console.log(
    "PASS: lost claim response retries without false ownership; stale progress pulls concurrent note and preserves original intent",
  );
}
