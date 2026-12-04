import { expect, test } from "@playwright/test";

test("team provisional intake and dependent notes survive rollback, races and reload without allocating authority", async ({
  page,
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
        teamCache.control,
        teamCache.events,
        teamCache.commands,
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
