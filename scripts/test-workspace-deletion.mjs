import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";

export async function verifyWorkspaceDeletion(
  pages,
  actors,
  eventId,
  rpc,
  sql,
) {
  const page = pages[0];
  const snapshot = (
    await rpc(2, "bootstrap_repair_event", { p_event_id: eventId })
  ).data;
  assert.equal(snapshot.event.status, "closed");
  const spare = await pages[2].evaluate(
    async ({ accountId, eventId, snapshot }) => {
      const { activateTeamAccount, cacheTeamBootstrap } =
        await import("/src/local/team-cache.ts");
      const session = await activateTeamAccount(accountId);
      await cacheTeamBootstrap(session, eventId, snapshot);
      return session;
    },
    { accountId: actors[2], eventId, snapshot },
  );
  assert.equal(
    (
      await rpc(1, "delete_repair_event", {
        p_event_id: eventId,
        p_command_id: randomUUID(),
        p_expected_change_seq: snapshot.cursor,
        p_expected_membership_version: snapshot.event.membership_version,
      })
    ).http,
    403,
  );
  await page
    .getByText("Event deletion and device copies", { exact: true })
    .click();
  const panel = page.getByRole("region", {
    name: /Keep only the copies you need|Deletion awaiting server confirmation/,
  });
  await panel
    .getByRole("button", { name: "Refresh deletion checklist" })
    .click();
  await expect(
    panel.getByText("Closed event refreshed online.", { exact: false }),
  ).toBeVisible();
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
  const read = () =>
    page.evaluate(
      async ({ accountId, eventId }) => {
        const { teamCache } = await import("/src/local/team-cache.ts");
        return {
          event: await teamCache.events.get([accountId, eventId]),
          requests: await teamCache.deletions
            .where("[accountId+eventId]")
            .equals([accountId, eventId])
            .toArray(),
        };
      },
      { accountId: actors[0], eventId },
    );
  const original = await read();
  let lose = true;
  const bodies = [];
  await page.route("**/rpc/delete_repair_event", async (route) => {
    bodies.push(route.request().postData());
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    if (lose) {
      lose = false;
      await route.abort("failed");
    } else await route.fulfill({ response });
  });
  await panel
    .getByRole("button", { name: "Retry saved deletion request" })
    .click();
  await expect(panel.getByRole("alert")).toBeVisible();
  assert.equal(
    sql(`select count(*) from public.events where id='${eventId}'`),
    "0",
  );
  assert.deepEqual(await read(), original);
  await page.reload();
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByRole("button", { name: /Disposable closure bench/ }).click();
  await page
    .getByText("Event deletion and device copies", { exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Retry saved deletion request" })
    .click();
  await expect(
    page.getByText(
      "Server deletion confirmed. This account’s event copy was cleared",
      { exact: false },
    ),
  ).toBeVisible();
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  const confirmed = await read();
  assert.equal(confirmed.event, undefined);
  assert.equal(confirmed.requests[0].result.status, "deleted");
  assert.equal(
    sql(
      `select count(*) from private.deleted_events where event_id='${eventId}'`,
    ),
    "1",
  );
  for (const table of [
    "event_members",
    "repair_cases",
    "case_notes",
    "event_changes",
    "applied_commands",
  ])
    assert.equal(
      sql(`select count(*) from public.${table} where event_id='${eventId}'`),
      "0",
    );
  assert.equal(
    (
      await rpc(0, "create_event", {
        p_event_id: eventId,
        p_title: snapshot.event.title,
        p_event_date: snapshot.event.event_date,
        p_timezone: snapshot.event.timezone,
      })
    ).http,
    500,
  );
  console.log(
    "PASS: rendered owner-only real Supabase deletion commits once after lost response/reload/exact retry; live content purged with one minimal receipt and event ID cannot be recreated",
  );
  const late = await rpc(1, "bootstrap_repair_event", { p_event_id: eventId });
  assert.equal(late.http, 403);
  const pending = await pages[1].evaluate(
    async ({ eventId }) => {
      const { teamCache, readActiveTeamAccount } =
        await import("/src/local/team-cache.ts");
      const session = await readActiveTeamAccount();
      const { clearTeamEventCopy } =
        await import("/src/local/team-event-retention.ts");
      let blocked = false;
      try {
        await clearTeamEventCopy(session, eventId);
      } catch {
        blocked = true;
      }
      return {
        blocked,
        pending: await teamCache.commands
          .where("[accountId+eventId]")
          .equals([session.accountId, eventId])
          .toArray(),
        event: await teamCache.events.get([session.accountId, eventId]),
      };
    },
    { eventId },
  );
  assert.equal(pending.blocked, true);
  assert.equal(pending.pending.length, 1);
  assert.ok(pending.event);
  console.log(
    "PASS: server deletion rejects another device while its late offline note and saved snapshot remain intact; pending-work check prevents clearing it",
  );
  const cleared = await pages[2].evaluate(
    async ({ session, eventId }) => {
      const { clearTeamEventCopy } =
        await import("/src/local/team-event-retention.ts");
      const { teamCache } = await import("/src/local/team-cache.ts");
      await clearTeamEventCopy(session, eventId);
      return !(await teamCache.events.get([session.accountId, eventId]));
    },
    { session: spare, eventId },
  );
  assert.equal(cleared, true);
  console.log(
    "PASS: a volunteer with no pending work deliberately clears their own device copy after server deletion without owner authority",
  );
  await page.unroute("**/rpc/delete_repair_event");
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
}
