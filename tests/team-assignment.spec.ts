import { expect, test } from "@playwright/test";

test("assignment requests preserve confirmed ownership and reject invalid, dependent or repairer writes", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      deliveryUrl = "/src/local/team-delivery.ts";
    const { activateTeamAccount, cacheTeamBootstrap } = await import(cacheUrl);
    const { queueTeamIntent, readTeamWorkspace } = await import(outboxUrl);
    const { prepareTeamDelivery } = await import(deliveryUrl);
    const session = await activateTeamAccount(crypto.randomUUID());
    const eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID(),
      target = crypto.randomUUID();
    const repair = {
      id: caseId,
      event_id: eventId,
      ticket_no: 1,
      category: "Lamp",
      fault: "Switch",
      assigned_to: null,
      status: "queued",
      outcome: null,
      version: 1,
      archived_at: null,
    };
    const snapshot = {
      schema_version: 1,
      role: "repairer",
      cursor: 1,
      cases: [repair],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Assignments",
        event_date: "2026-12-14",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 1,
        next_ticket_no: 2,
        created_at: new Date().toISOString(),
      },
    };
    const intent = {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "reassign",
      payload: { assigned_to: target },
    };
    const rejects: boolean[] = [];
    const reject = async (action: () => Promise<unknown>) => {
      try {
        await action();
        rejects.push(false);
      } catch {
        rejects.push(true);
      }
    };
    await cacheTeamBootstrap(session, eventId, snapshot);
    await reject(() => queueTeamIntent(session, eventId, intent));
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      role: "coordinator",
    });
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...intent,
        payload: { assigned_to: "bad-id" },
      }),
    );
    await queueTeamIntent(session, eventId, intent);
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...intent,
        commandId: crypto.randomUUID(),
        payload: { assigned_to: null },
      }),
    );
    const workspace = await readTeamWorkspace(session, eventId);
    const first = await prepareTeamDelivery(session, eventId);
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Handoff context" },
    });
    const again = await prepareTeamDelivery(session, eventId);
    return {
      rejects,
      workspace,
      first,
      again,
      target,
      pending: (await readTeamWorkspace(session, eventId)).pending,
    };
  });
  expect(result.rejects).toEqual([true, true, true]);
  expect(result.workspace.snapshot.cases[0].assigned_to).toBeNull();
  expect(result.first.p_kind).toBe("reassign");
  expect(result.first.p_payload).toEqual({ assigned_to: result.target });
  expect(result.first).toEqual(result.again);
  expect(result.pending[1].dependsOn).toBe(result.pending[0].commandId);
});
