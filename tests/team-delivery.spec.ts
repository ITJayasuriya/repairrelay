import { expect, test } from "@playwright/test";

test("frozen team deliveries guard accounts, roll back acknowledgment and release dependencies atomically", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxUrl);
    const session = (await activateTeamAccount(crypto.randomUUID()))!,
      eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID();
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic",
        event_date: "2026-12-05",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "create",
      payload: { category: "Other", fault: "Synthetic" },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Offline context" },
    });
    return { session, eventId, caseId };
  });
  const other = await context.newPage();
  await other.goto("/demo");
  const frozen = await Promise.all(
    [page, other].map((tab) =>
      tab.evaluate(async ({ session, eventId }) => {
        const url = "/src/local/team-delivery.ts";
        const {
          prepareTeamDelivery,
        }: typeof import("../src/local/team-delivery") = await import(url);
        return prepareTeamDelivery(session, eventId);
      }, fixture),
    ),
  );
  expect(frozen[0]).toEqual(frozen[1]);
  await page.reload();
  const result = await page.evaluate(
    async ({ session, eventId, envelope }) => {
      const cacheUrl = "/src/local/team-cache.ts",
        deliveryUrl = "/src/local/team-delivery.ts",
        outboxUrl = "/src/local/team-outbox.ts",
        syncUrl = "/src/sync/team-sync.ts";
      const {
        teamCache,
        activateTeamAccount,
      }: typeof import("../src/local/team-cache") = await import(cacheUrl);
      const {
        acknowledgeTeamDelivery,
        prepareTeamDelivery,
      }: typeof import("../src/local/team-delivery") = await import(
        deliveryUrl
      );
      const { readTeamWorkspace }: typeof import("../src/local/team-outbox") =
        await import(outboxUrl);
      const { syncTeamEvent }: typeof import("../src/sync/team-sync") =
        await import(syncUrl);
      const failures: boolean[] = [];
      const reject = async (work: () => Promise<unknown>) => {
        try {
          await work();
          failures.push(false);
        } catch {
          failures.push(true);
        }
      };
      const receipt = {
        status: "applied",
        seq: 1,
        note: null,
        case: {
          id: envelope!.p_case_id,
          event_id: eventId,
          ticket_no: 1,
          category: "Other",
          fault: "Synthetic",
          assigned_to: null,
          status: "queued",
          outcome: null,
          version: 1,
          archived_at: null,
        },
      };
      await reject(() =>
        acknowledgeTeamDelivery(session, envelope!, { ...receipt, seq: 3 }),
      ); // A gap must still pull first.
      await reject(() =>
        acknowledgeTeamDelivery(session, envelope!, {
          ...receipt,
          case: { ...receipt.case, event_id: crypto.randomUUID() },
        }),
      );
      await reject(() =>
        teamCache.transaction(
          "rw",
          teamCache.control,
          teamCache.events,
          teamCache.commands,
          teamCache.deliveries,
          async () => {
            await acknowledgeTeamDelivery(session, envelope!, receipt);
            throw new Error("Injected disk failure before commit");
          },
        ),
      );
      const rolledBack = await readTeamWorkspace(session, eventId);
      const retry = await prepareTeamDelivery(session, eventId);
      let freezeFailed = false;
      const failNextFreeze = (
        _key: unknown,
        row: import("../src/local/team-delivery").TeamDelivery,
      ) => {
        if (row.commandId === rolledBack.pending[1]!.commandId) {
          freezeFailed = true;
          throw new DOMException(
            "Injected next-request disk failure",
            "QuotaExceededError",
          );
        }
      };
      teamCache.deliveries.hook("creating", failNextFreeze);
      try {
        await reject(() =>
          acknowledgeTeamDelivery(session, envelope!, receipt),
        );
      } finally {
        teamCache.deliveries.hook("creating").unsubscribe(failNextFreeze);
      }
      const failedFreezeWorkspace = await readTeamWorkspace(session, eventId);
      const failedFreezeReceipt = await teamCache.deliveries.get([
        session.accountId,
        eventId,
        envelope!.p_command_id,
      ]);
      const failedFreezeNext = await teamCache.deliveries.get([
        session.accountId,
        eventId,
        rolledBack.pending[1]!.commandId,
      ]);
      const acknowledgedNext = await Promise.all([
        acknowledgeTeamDelivery(session, envelope!, receipt),
        acknowledgeTeamDelivery(session, envelope!, receipt),
      ]);
      const acknowledged = await readTeamWorkspace(session, eventId);
      const next = await prepareTeamDelivery(session, eventId);
      let calls = 0;
      await reject(() =>
        syncTeamEvent(session, eventId, {
          accountId: crypto.randomUUID(),
          apply: async () => {
            calls++;
            return receipt;
          },
          pull: async () => {
            calls++;
            return {};
          },
        }),
      );
      // An account switch during a request may leave a committed server result;
      // it must never acknowledge it into a different account's cache or send a dependent note.
      await reject(() =>
        syncTeamEvent(session, eventId, {
          accountId: session.accountId,
          apply: async () => {
            calls++;
            await activateTeamAccount(crypto.randomUUID());
            return {
              ...receipt,
              seq: 2,
              case: { ...receipt.case, version: 2 },
              note: {
                id: next!.p_command_id,
                event_id: eventId,
                case_id: receipt.case.id,
                author_id: session.accountId,
                body: "Offline context",
                created_at: new Date().toISOString(),
              },
            };
          },
          pull: async () => {
            calls++;
            return {};
          },
        }),
      );
      const current = (await activateTeamAccount(session.accountId))!;
      const retained = await readTeamWorkspace(current, eventId);
      return {
        failures,
        rolledBack,
        retry,
        acknowledged,
        freezeFailed,
        failedFreezeWorkspace,
        failedFreezeReceipt,
        failedFreezeNext,
        acknowledgedNext,
        next,
        calls,
        retained,
      };
    },
    { ...fixture, envelope: frozen[0] },
  );
  expect(result.failures).toEqual([true, true, true, true, true, true]);
  expect(result.rolledBack.snapshot.cursor).toBe(0);
  expect(result.rolledBack.snapshot.cases).toHaveLength(0);
  expect(result.rolledBack.pending).toHaveLength(2);
  expect(result.retry).toEqual(frozen[0]);
  expect(result.freezeFailed).toBe(true);
  expect(result.failedFreezeWorkspace).toEqual(result.rolledBack);
  expect(result.failedFreezeReceipt!.result).toBeUndefined();
  expect(result.failedFreezeNext).toBeUndefined();
  expect(result.acknowledgedNext).toEqual([result.next, result.next]);
  expect(result.acknowledged.snapshot.cursor).toBe(1);
  expect(result.acknowledged.snapshot.cases).toHaveLength(1);
  expect(result.acknowledged.pending).toHaveLength(1);
  expect(result.acknowledged.pending[0]!.dependsOn).toBeNull();
  expect(result.next!.p_base_version).toBe(1);
  expect(result.next!.p_kind).toBe("note");
  expect(result.calls).toBe(1);
  expect(result.retained.pending).toEqual(result.acknowledged.pending);
  expect(result.retained.snapshot.cursor).toBe(1);
});
