import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";

export async function verifyWorkspaceClosure(
  pages,
  contexts,
  actors,
  eventId,
  rpc,
  connection,
  sql,
) {
  const page = pages[0];
  assert.equal(
    (
      await rpc(0, "create_event", {
        p_event_id: eventId,
        p_title: "Disposable closure bench",
        p_event_date: "2026-12-27",
        p_timezone: "Asia/Colombo",
      })
    ).http,
    200,
  );
  for (const [index, role] of [
    [1, "coordinator"],
    [2, "repairer"],
  ])
    assert.equal(
      (
        await rpc(0, "set_event_member", {
          p_event_id: eventId,
          p_user_id: actors[index],
          p_expected_version: index - 1,
          p_role: role,
        })
      ).http,
      200,
    );
  assert.equal(
    (
      await rpc(2, "close_repair_event", {
        p_event_id: eventId,
        p_command_id: randomUUID(),
        p_expected_change_seq: 0,
        p_expected_membership_version: 2,
      })
    ).http,
    403,
  );
  const caseId = randomUUID();
  const apply = async (kind, version, payload) => {
    const response = await rpc(0, "apply_repair_command", {
      p_event_id: eventId,
      p_command_id: randomUUID(),
      p_case_id: caseId,
      p_kind: kind,
      p_base_version: version,
      p_payload: payload,
    });
    assert.equal(response.http, 200);
    assert.equal(response.data.status, "applied");
    return response.data;
  };
  await apply("create", 0, {
    category: "Electronics",
    fault: "Synthetic close fixture",
  });
  const open = async () => {
    await page.getByLabel("Event ID", { exact: true }).fill(eventId);
    await page
      .getByRole("button", { name: "Download event", exact: true })
      .click();
    await page.getByText("Close this repair event", { exact: true }).click();
  };
  const panel = page.getByRole("region", {
    name: /Finish the shared repair bench|Event close awaiting confirmation|Event closed on server/,
  });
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
    for (const label of [
      "Every volunteer has synced",
      "I reviewed the ticket outcomes",
      "I understand that closing",
    ])
      await panel.getByLabel(label, { exact: false }).check();
    await panel
      .getByRole("button", { name: "Save reviewed close request" })
      .click();
    await expect(
      panel.getByRole("heading", { name: "Event close awaiting confirmation" }),
    ).toBeFocused();
  };
  await open();
  await prepare();
  await expect(
    panel.getByRole("button", { name: "Save reviewed close request" }),
  ).toBeDisabled();
  await apply("claim", 1, {});
  await apply("close", 2, { outcome: "repaired" });
  await save();
  await apply("note", 3, { body: "Other bench changed after checklist" });
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(
    panel.getByText("Server state changed.", { exact: false }),
  ).toBeVisible();
  assert.equal(
    (await rpc(0, "bootstrap_repair_event", { p_event_id: eventId })).data.event
      .status,
    "open",
  );
  console.log(
    "PASS: rendered real-database close blocks unfinished outcomes and preserves a stale request without silently rebasing",
  );

  // A second coordinator deliberately retains offline work under the explicit checklist warning.
  const otherSnapshot = (
    await rpc(1, "bootstrap_repair_event", { p_event_id: eventId })
  ).data;
  const otherSession = await pages[1].evaluate(
    async ({ accountId, eventId, snapshot }) => {
      const { activateTeamAccount, cacheTeamBootstrap } =
        await import("/src/local/team-cache.ts");
      await import("/src/local/team-outbox.ts");
      const session = await activateTeamAccount(accountId);
      await cacheTeamBootstrap(session, eventId, snapshot);
      return session;
    },
    { accountId: actors[1], eventId, snapshot: otherSnapshot },
  );
  await contexts[1].setOffline(true);
  const lateCommand = randomUUID();
  await pages[1].evaluate(
    async ({ session, eventId, caseId, commandId }) => {
      const { queueTeamIntent } = await import("/src/local/team-outbox.ts");
      await queueTeamIntent(session, eventId, {
        commandId,
        caseId,
        kind: "note",
        payload: { body: "Late offline handoff retained for manual review" },
      });
    },
    { session: otherSession, eventId, caseId, commandId: lateCommand },
  );

  const bodies = [];
  const capture = (request) => {
    if (request.url().endsWith("/rpc/close_repair_event"))
      bodies.push(request.postData());
  };
  await save();
  page.on("request", capture);
  await page.route(
    "**/rpc/close_repair_event",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(panel.getByRole("alert")).toContainText("unavailable");
  await page.reload();
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await open();
  await panel
    .getByRole("button", { name: "Retry saved close request" })
    .click();
  await expect(
    panel.getByText("Server closure and confirmed snapshot", { exact: false }),
  ).toBeVisible();
  page.off("request", capture);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(
    sql(
      `select count(*) from public.event_changes where event_id='${eventId}' and kind='event-close'`,
    ),
    "1",
  );
  const closed = (
    await rpc(0, "bootstrap_repair_event", { p_event_id: eventId })
  ).data;
  const stored = await page.evaluate(async (eventId) => {
    const { teamCache } = await import("/src/local/team-cache.ts");
    const session = (await teamCache.control.get("active")).session;
    const { exportTeamRecovery } = await import("/src/local/team-recovery.ts");
    return {
      snapshot: (await teamCache.events.get([session.accountId, eventId]))
        .snapshot,
      requests: (await exportTeamRecovery(session)).eventClosures.filter(
        (row) => row.eventId === eventId,
      ),
    };
  }, eventId);
  assert.deepEqual(stored.snapshot, closed);
  assert.equal(stored.requests.length, 2);
  assert.equal(
    stored.requests.filter((r) => r.result.status === "applied").length,
    1,
  );
  console.log(
    "PASS: rendered real Supabase event closes exactly once after committed response loss and reload; identical retry and atomic confirmed snapshot/recovery verified",
  );

  await contexts[1].setOffline(false);
  const late = await pages[1].evaluate(
    async ({ session, eventId, connection }) => {
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      const { syncTeamEvent } = await import("/src/sync/team-sync.ts");
      const { exportTeamRecovery } =
        await import("/src/local/team-recovery.ts");
      const transport = await createTeamTransport(
        connection.config,
        session.accountId,
        connection.accessToken,
      );
      let reason;
      try {
        await syncTeamEvent(session, eventId, transport);
      } catch (cause) {
        reason = cause.reason;
      }
      const recovery = await exportTeamRecovery(session);
      return {
        reason,
        pending: recovery.workspaces.find((row) => row.eventId === eventId)
          .pending,
      };
    },
    { session: otherSession, eventId, connection },
  );
  assert.equal(late.reason, "rejected");
  assert.equal(late.pending.length, 1);
  assert.equal(late.pending[0].commandId, lateCommand);
  assert.equal(
    sql(`select count(*) from public.case_notes where event_id='${eventId}'`),
    "1",
  );
  console.log(
    "PASS: second coordinator's real offline note is rejected after event closure and retained unchanged for manual recovery",
  );
}
