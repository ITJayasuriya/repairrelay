import { expect, test } from "@playwright/test";

test("conflict evidence survives a failed pull and reload without rewriting frozen intent", async ({
  page,
}) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      syncUrl = "/src/sync/team-sync.ts";
    const { activateTeamAccount, cacheTeamBootstrap, cacheTeamPage } =
      await import(cacheUrl);
    const { queueTeamIntent } = await import(outboxUrl);
    const { syncTeamEvent } = await import(syncUrl);
    const session = await activateTeamAccount(crypto.randomUUID());
    const eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID(),
      commandId = crypto.randomUUID();
    const base = {
      id: caseId,
      event_id: eventId,
      ticket_no: 1,
      category: "Lamp",
      fault: "Switch",
      assigned_to: session.accountId,
      status: "in-progress",
      outcome: null,
      version: 2,
      archived_at: null,
    };
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 2,
      cases: [base],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Conflict evidence",
        event_date: "2026-12-13",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 2,
        next_ticket_no: 2,
        created_at: new Date().toISOString(),
      },
    });
    await queueTeamIntent(session, eventId, {
      commandId,
      caseId,
      kind: "status",
      payload: { status: "waiting-for-part" },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Keep dependent context" },
    });
    const serverCase = { ...base, version: 3 };
    // A pull between enqueue and first send must not replace the edit's base.
    await cacheTeamPage(session, eventId, 2, {
      cursor: 3,
      changes: [
        {
          seq: 3,
          case_id: caseId,
          kind: "note",
          data: {
            status: "applied",
            seq: 3,
            case: serverCase,
            note: {
              id: crypto.randomUUID(),
              event_id: eventId,
              case_id: caseId,
              author_id: session.accountId,
              body: "Remote note",
              created_at: new Date().toISOString(),
            },
          },
        },
      ],
    });

    let error = "";
    try {
      await syncTeamEvent(session, eventId, {
        accountId: session.accountId,
        apply: async () => ({ status: "conflict", case: serverCase }),
        pull: async () => {
          throw new Error("Lost pull response");
        },
      });
    } catch (cause) {
      error = (cause as Error).message;
    }
    return { session, eventId, caseId, commandId, base, serverCase, error };
  });
  expect(fixture.error).toBe("Lost pull response");
  await page.reload();
  const result = await page.evaluate(
    async ({ session, eventId, commandId, serverCase }) => {
      const cacheUrl = "/src/local/team-cache.ts",
        deliveryUrl = "/src/local/team-delivery.ts",
        recoveryUrl = "/src/local/team-recovery.ts";
      const { teamCache, activateTeamAccount } = await import(cacheUrl);
      const { recordTeamConflict, prepareTeamDelivery } = await import(
        deliveryUrl
      );
      const { exportTeamRecovery } = await import(recoveryUrl);
      const key = [session.accountId, eventId, commandId];
      const stored = await teamCache.deliveries.get(key);
      const envelope = await prepareTeamDelivery(session, eventId);
      const rejects: boolean[] = [];
      const reject = async (action: () => Promise<unknown>) => {
        try {
          await action();
          rejects.push(false);
        } catch {
          rejects.push(true);
        }
      };
      await reject(() =>
        recordTeamConflict(
          session,
          { ...envelope, p_command_id: crypto.randomUUID() },
          serverCase,
        ),
      );
      await reject(() =>
        recordTeamConflict(session, envelope, {
          ...serverCase,
          event_id: crypto.randomUUID(),
        }),
      );
      await reject(() =>
        recordTeamConflict(
          session,
          { ...envelope, p_base_version: 0 },
          serverCase,
        ),
      );
      // Repeated responses preserve the first conflict and original comparison base.
      await recordTeamConflict(session, envelope, {
        ...serverCase,
        version: 4,
      });
      const recovery = await exportTeamRecovery(session);
      const retained = await teamCache.deliveries.get(key);
      // Simulate an older delivery with no historical base. Do not invent one.
      const legacy = { ...stored };
      delete legacy.base;
      delete legacy.conflict;
      await teamCache.deliveries.put(legacy);
      await reject(() =>
        teamCache.transaction(
          "rw",
          teamCache.control,
          teamCache.deliveries,
          async () => {
            await recordTeamConflict(session, envelope, serverCase);
            throw new Error("Injected storage failure");
          },
        ),
      );
      const rolledBack = await teamCache.deliveries.get(key);
      await recordTeamConflict(session, envelope, serverCase);
      const old = await teamCache.deliveries.get(key);
      await activateTeamAccount(crypto.randomUUID());
      await reject(() => recordTeamConflict(session, envelope, serverCase));
      return { stored, envelope, retained, recovery, rejects, rolledBack, old };
    },
    fixture,
  );
  expect(result.stored.base).toEqual(fixture.base);
  expect(result.stored.conflict).toEqual(fixture.serverCase);
  expect(result.envelope).toEqual(result.stored.envelope);
  expect(result.retained).toEqual(result.stored);
  expect(result.recovery.workspaces[0].deliveries).toEqual([result.stored]);
  expect(result.recovery.workspaces[0].pending).toHaveLength(2);
  expect(result.rejects).toEqual([true, true, true, true, true]);
  expect(result.rolledBack.conflict).toBeUndefined();
  expect(result.old.base).toBeUndefined();
  expect(result.old.conflict).toEqual(fixture.serverCase);
});
