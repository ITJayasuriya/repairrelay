import { expect, test } from "@playwright/test";

test("team provisional intake and dependent notes survive rollback, races and reload without allocating authority", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  const saved = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts";
    const outboxUrl = "/src/local/team-outbox.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const {
      queueTeamIntent,
      readTeamWorkspace,
    }: typeof import("../src/local/team-outbox") = await import(outboxUrl);
    const accountId = crypto.randomUUID(),
      eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID();
    const session = (await activateTeamAccount(accountId))!;
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: accountId,
        title: "Synthetic",
        event_date: "2026-12-04",
        timezone: "Asia/Colombo",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    });
    const create = {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "create",
      payload: { category: "Other", fault: "Synthetic hinge" },
    };
    let aborted = false;
    try {
      await teamCache.transaction(
        "rw",
        [
          teamCache.control,
          teamCache.events,
          teamCache.commands,
          teamCache.deliveries,
          teamCache.closures,
          teamCache.deletions,
        ],
        async () => {
          await queueTeamIntent(session, eventId, create);
          throw new Error("Injected disk failure after outbox write");
        },
      );
    } catch {
      aborted = true;
    }
    const rolledBack = await readTeamWorkspace(session, eventId);
    const retry = await Promise.all([
      queueTeamIntent(session, eventId, create),
      queueTeamIntent(session, eventId, create),
    ]);
    const competing = await Promise.allSettled([
      queueTeamIntent(session, eventId, {
        ...create,
        commandId: crypto.randomUUID(),
      }),
      queueTeamIntent(session, eventId, {
        ...create,
        payload: { category: "Other", fault: "Different intent" },
      }),
    ]);
    const notes = await Promise.all(
      ["First context", "Second context"].map((body) =>
        queueTeamIntent(session, eventId, {
          commandId: crypto.randomUUID(),
          caseId,
          kind: "note",
          payload: { body },
        }),
      ),
    );
    const workspace = await readTeamWorkspace(session, eventId);
    return {
      session,
      eventId,
      create,
      aborted,
      rolledBack,
      retry,
      competing: competing.map((r) => r.status),
      notes,
      workspace,
    };
  });
  expect(saved.aborted).toBe(true);
  expect(saved.rolledBack.pending).toEqual([]);
  expect(saved.retry[0]).toEqual(saved.retry[1]);
  expect(saved.competing).toEqual(["rejected", "rejected"]);
  expect(saved.workspace.pending).toHaveLength(3);
  expect(saved.workspace.pending.map((c) => c.ordinal)).toEqual([1, 2, 3]);
  expect(saved.workspace.pending.map((c) => c.dependsOn)).toEqual([
    null,
    saved.create.commandId,
    saved.notes[0]!.commandId,
  ]);
  expect(saved.workspace.snapshot.cases).toEqual([]);
  expect(saved.workspace.snapshot.notes).toEqual([]);
  expect(saved.workspace.snapshot.event.next_ticket_no).toBe(1);
  await page.reload();
  const reloaded = await page.evaluate(async ({ session, eventId }) => {
    const url = "/src/local/team-outbox.ts";
    const { readTeamWorkspace }: typeof import("../src/local/team-outbox") =
      await import(url);
    return readTeamWorkspace(session, eventId);
  }, saved);
  expect(reloaded).toEqual(saved.workspace);
  const other = await context.newPage();
  await other.goto("/demo");
  await Promise.all(
    [page, other].map((tab) =>
      tab.evaluate(
        async ({ session, eventId, caseId }) => {
          const url = "/src/local/team-outbox.ts";
          const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
            await import(url);
          await queueTeamIntent(session, eventId, {
            commandId: crypto.randomUUID(),
            caseId,
            kind: "note",
            payload: { body: "Another tab context" },
          });
        },
        {
          session: saved.session,
          eventId: saved.eventId,
          caseId: saved.create.caseId,
        },
      ),
    ),
  );
  const final = await page.evaluate(async ({ session, eventId }) => {
    const url = "/src/local/team-outbox.ts";
    const { readTeamWorkspace }: typeof import("../src/local/team-outbox") =
      await import(url);
    return readTeamWorkspace(session, eventId);
  }, saved);
  expect(final.pending.map((c) => c.ordinal)).toEqual([1, 2, 3, 4, 5]);
  expect(final.pending[3]!.dependsOn).toBe(final.pending[2]!.commandId);
  expect(final.pending[4]!.dependsOn).toBe(final.pending[3]!.commandId);
});

test("closed events, validation and account switches preserve pending intent and reject new writes", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const {
      queueTeamIntent,
      readTeamWorkspace,
    }: typeof import("../src/local/team-outbox") = await import(outboxUrl);
    const session = (await activateTeamAccount(crypto.randomUUID()))!,
      eventId = crypto.randomUUID();
    const bootstrap = {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic",
        event_date: "2026-12-04",
        timezone: "Asia/Colombo",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    };
    await cacheTeamBootstrap(session, eventId, bootstrap);
    const intent = {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Other", fault: "Synthetic" },
    };
    const failures: boolean[] = [];
    const reject = async (work: () => Promise<unknown>) => {
      try {
        await work();
        failures.push(false);
      } catch {
        failures.push(true);
      }
    };
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...intent,
        payload: { category: "Other", fault: " " },
      }),
    );
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...intent,
        kind: "note",
        payload: { body: "Orphan" },
      }),
    );
    await queueTeamIntent(session, eventId, intent);
    await cacheTeamBootstrap(session, eventId, {
      ...bootstrap,
      event: { ...bootstrap.event, status: "closed" },
    });
    await queueTeamIntent(session, eventId, intent); // An existing save is still an idempotent retry.
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...intent,
        commandId: crypto.randomUUID(),
      }),
    );
    const retained = await readTeamWorkspace(session, eventId);
    const other = (await activateTeamAccount(crypto.randomUUID()))!;
    await reject(() => queueTeamIntent(session, eventId, intent));
    await reject(() => readTeamWorkspace(other, eventId));
    const current = (await activateTeamAccount(session.accountId))!;
    await reject(() => readTeamWorkspace(session, eventId));
    const restored = await readTeamWorkspace(current, eventId);
    return { failures, retained, restored };
  });
  expect(result.failures).toEqual([true, true, true, true, true, true]);
  expect(result.retained.pending).toHaveLength(1);
  expect(result.restored).toEqual(result.retained);
});

test("v1 cache upgrades retain snapshots; repairer rules and queue bound preserve existing saves", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const dexieUrl = "/node_modules/dexie/dist/dexie.mjs";
    const { default: Dexie }: typeof import("dexie") = await import(dexieUrl);
    const old = new Dexie("repairrelay-team-cache-v1");
    old
      .version(1)
      .stores({ control: "id", events: "[accountId+eventId], accountId" });
    const accountId = crypto.randomUUID(),
      eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID();
    const session = { accountId, generation: crypto.randomUUID() };
    const snapshot = {
      schema_version: 1,
      role: "repairer",
      cursor: 0,
      notes: [],
      event: {
        id: eventId,
        owner_id: crypto.randomUUID(),
        title: "Synthetic",
        event_date: "2026-12-04",
        timezone: "Asia/Colombo",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 2,
        created_at: new Date().toISOString(),
      },
      cases: [
        {
          id: caseId,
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
      ],
    };
    await old.table("control").put({ id: "active", session });
    await old.table("events").put({ accountId, eventId, snapshot });
    old.close();
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts";
    const {
      cacheTeamBootstrap,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const {
      queueTeamIntent,
      readTeamWorkspace,
    }: typeof import("../src/local/team-outbox") = await import(outboxUrl);
    const upgraded = await readTeamWorkspace(session, eventId);
    const failures: boolean[] = [];
    const reject = async (work: () => Promise<unknown>) => {
      try {
        await work();
        failures.push(false);
      } catch {
        failures.push(true);
      }
    };
    await reject(() =>
      queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId: crypto.randomUUID(),
        kind: "create",
        payload: { category: "Other", fault: "Synthetic" },
      }),
    );
    const note = {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Context" },
    };
    await reject(() => queueTeamIntent(session, eventId, note));
    await reject(() =>
      queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "status",
        payload: { status: "waiting-for-part" },
      }),
    );
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      cases: snapshot.cases.map((c) => ({ ...c, assigned_to: accountId })),
    });
    await reject(() =>
      queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "close",
        payload: { outcome: "repaired" },
      }),
    );
    const first = await queueTeamIntent(session, eventId, note);
    await reject(() =>
      queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "status",
        payload: { status: "waiting-for-part" },
      }),
    );
    // Seed valid intent history, then exercise the real 499->500->501 save boundary.
    let previousId = first.commandId;
    await teamCache.commands.bulkAdd(
      Array.from({ length: 498 }, (_, index) => {
        const commandId = crypto.randomUUID();
        const row = {
          ...first,
          commandId,
          intent: { ...first.intent, commandId },
          ordinal: index + 2,
          dependsOn: previousId,
        };
        previousId = commandId;
        return row;
      }),
    );
    await queueTeamIntent(session, eventId, {
      ...note,
      commandId: crypto.randomUUID(),
    });
    await reject(() =>
      queueTeamIntent(session, eventId, {
        ...note,
        commandId: crypto.randomUUID(),
      }),
    );
    const retried = await queueTeamIntent(session, eventId, note);
    const full = await readTeamWorkspace(session, eventId);
    await teamCache.commands.update([accountId, eventId, first.commandId], {
      dependsOn: first.commandId,
    });
    await reject(() => readTeamWorkspace(session, eventId));

    return {
      upgraded,
      failures,
      first,
      retried,
      count: full.pending.length,
      version: teamCache.verno,
    };
  });
  expect(result.version).toBe(9);
  expect(result.upgraded.snapshot.cases).toHaveLength(1);
  expect(result.upgraded.snapshot.event.next_ticket_no).toBe(2);
  expect(result.upgraded.pending).toEqual([]);
  expect(result.failures).toEqual([true, true, true, true, true, true, true]);
  expect(result.count).toBe(500);
  expect(result.retried).toEqual(result.first);
});
