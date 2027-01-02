import { expect, test } from "@playwright/test";
import type { TeamSnapshot } from "../src/api/team-contract";

test("team cache commits feed/cursor together, preserves tombstones and isolates account generations", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
      cacheTeamPage,
      readTeamEvent,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(url);
    const accountA = crypto.randomUUID(),
      accountB = crypto.randomUUID(),
      eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID();
    const a = (await activateTeamAccount(accountA))!;
    const event = {
      id: eventId,
      owner_id: accountA,
      title: "Synthetic event",
      event_date: "2026-12-03",
      timezone: "Asia/Colombo",
      status: "open",
      membership_version: 0,
      change_seq: 0,
      next_ticket_no: 1,
      created_at: new Date().toISOString(),
    };
    const bootstrap = {
      schema_version: 1,
      event,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
    };
    await cacheTeamBootstrap(a, eventId, bootstrap);
    const repair = {
      id: caseId,
      event_id: eventId,
      ticket_no: 1,
      category: "Other",
      fault: "Synthetic hinge",
      assigned_to: null,
      status: "queued",
      outcome: null,
      version: 1,
      archived_at: null,
    };
    const create = {
      seq: 1,
      case_id: caseId,
      kind: "create",
      data: { status: "applied", seq: 1, case: repair, note: null },
    };
    const firstPage = { changes: [create], cursor: 1 };
    let aborted = false;
    try {
      await teamCache.transaction(
        "rw",
        teamCache.control,
        teamCache.events,
        async () => {
          await cacheTeamPage(a, eventId, 0, firstPage);
          throw new Error(
            "Injected transaction abort after snapshot/cursor write",
          );
        },
      );
    } catch {
      aborted = true;
    }
    const rollback = await readTeamEvent(a, eventId);
    const races = await Promise.allSettled([
      cacheTeamPage(a, eventId, 0, firstPage),
      cacheTeamPage(a, eventId, 0, firstPage),
    ]);
    const committed = await readTeamEvent(a, eventId);
    let rewound = false;
    try {
      await cacheTeamBootstrap(a, eventId, bootstrap);
    } catch {
      rewound = true;
    }
    let gap = false;
    try {
      await cacheTeamPage(a, eventId, 1, {
        changes: [{ ...create, seq: 3 }],
        cursor: 3,
      });
    } catch {
      gap = true;
    }
    const unchanged = await readTeamEvent(a, eventId);
    const note = {
      id: crypto.randomUUID(),
      event_id: eventId,
      case_id: caseId,
      author_id: accountA,
      body: "Synthetic context",
      created_at: new Date().toISOString(),
    };
    await cacheTeamPage(a, eventId, 1, {
      changes: [
        {
          seq: 2,
          case_id: caseId,
          kind: "note",
          data: {
            status: "applied",
            seq: 2,
            case: { ...repair, version: 2 },
            note,
          },
        },
      ],
      cursor: 2,
    });
    const withNote = await readTeamEvent(a, eventId);
    await cacheTeamPage(a, eventId, 2, {
      changes: [
        {
          seq: 3,
          case_id: caseId,
          kind: "archive",
          data: { id: caseId, version: 3, tombstone: true },
        },
        {
          seq: 4,
          case_id: null,
          kind: "event-close",
          data: {
            status: "applied",
            seq: 4,
            event: {
              ...event,
              status: "closed",
              change_seq: 4,
              next_ticket_no: 2,
            },
          },
        },
      ],
      cursor: 4,
    });
    const final = await readTeamEvent(a, eventId);
    const b = (await activateTeamAccount(accountB))!;
    const bMissing = (await readTeamEvent(b, eventId)) === undefined;
    let staleRead = false,
      staleWrite = false;
    try {
      await readTeamEvent(a, eventId);
    } catch {
      staleRead = true;
    }
    try {
      await cacheTeamBootstrap(a, eventId, bootstrap);
    } catch {
      staleWrite = true;
    }
    await cacheTeamBootstrap(b, eventId, bootstrap);
    const newA = (await activateTeamAccount(accountA))!;
    let oldGeneration = false;
    try {
      await readTeamEvent(a, eventId);
    } catch {
      oldGeneration = true;
    }
    const retained = await readTeamEvent(newA, eventId);
    await activateTeamAccount(null);
    let logout = false;
    try {
      await readTeamEvent(newA, eventId);
    } catch {
      logout = true;
    }
    return {
      aborted,
      rollback,
      races: races.map((r) => r.status).sort(),
      committed,
      rewound,
      gap,
      unchanged,
      withNote,
      final,
      bMissing,
      staleRead,
      staleWrite,
      oldGeneration,
      retained,
      logout,
    };
  });
  expect(result.aborted).toBe(true);
  expect(result.rollback?.cursor).toBe(0);
  expect(result.rollback?.cases).toEqual([]);
  expect(result.races).toEqual(["fulfilled", "rejected"]);
  expect(result.committed?.cursor).toBe(1);
  expect(result.committed?.cases).toHaveLength(1);
  expect(result.committed?.event.next_ticket_no).toBe(2);
  expect(result.rewound).toBe(true);
  expect(result.gap).toBe(true);
  expect(result.unchanged).toEqual(result.committed);
  expect(result.withNote?.notes).toHaveLength(1);
  expect(result.final?.cursor).toBe(4);
  expect(result.final?.event.status).toBe("closed");
  expect(result.final?.cases).toEqual([]);
  expect(result.final?.notes).toEqual([]);
  expect(
    result.bMissing &&
      result.staleRead &&
      result.staleWrite &&
      result.oldGeneration &&
      result.logout,
  ).toBe(true);
  expect(result.retained).toEqual(result.final);
});

test("another tab's account switch rejects an already-running tab's handles", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  const other = await context.newPage();
  await other.goto("/demo");
  const accountId = "10000000-0000-4000-8000-000000000001";
  const session = await page.evaluate(async (id) => {
    const url = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(url);
    return (await activateTeamAccount(id))!;
  }, accountId);
  await other.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(url);
    await activateTeamAccount(crypto.randomUUID());
  });
  const rejected = await page.evaluate(async (handle) => {
    const url = "/src/local/team-cache.ts";
    const { readTeamEvent }: typeof import("../src/local/team-cache") =
      await import(url);
    try {
      await readTeamEvent(handle, crypto.randomUUID());
      return false;
    } catch {
      return true;
    }
  }, session);
  expect(rejected).toBe(true);
});

test("saved team entry retains only the existing same-account fence and lists only its downloaded events", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const {
      activateTeamAccount,
      readActiveTeamAccount,
      retainTeamAccount,
      listCachedTeamEvents,
      cacheTeamBootstrap,
      readTeamEvent,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(url);
    const a = crypto.randomUUID(),
      b = crypto.randomUUID();
    const seed = async (accountId: string, title: string) => {
      const session = (await activateTeamAccount(accountId))!;
      const eventId = crypto.randomUUID();
      await cacheTeamBootstrap(session, eventId, {
        schema_version: 1,
        role: "owner",
        cursor: 0,
        cases: [],
        notes: [],
        event: {
          id: eventId,
          owner_id: accountId,
          title,
          event_date: "2026-12-28",
          timezone: "Asia/Colombo",
          status: "open",
          membership_version: 0,
          change_seq: 0,
          next_ticket_no: 1,
          created_at: new Date().toISOString(),
        },
      });
    };
    await seed(b, "Other account bench");
    await seed(a, "Saved hinge bench");
    const current = await readActiveTeamAccount();
    await retainTeamAccount(a);
    const retained = await readActiveTeamAccount();
    let contentReads = 0;
    const countContent = (row: { snapshot: TeamSnapshot }) => {
      const notes = row.snapshot.notes;
      Object.defineProperty(row.snapshot, "notes", {
        get: () => {
          contentReads++;
          return notes;
        },
      });
      return row;
    };
    teamCache.events.hook("reading", countContent);
    let listed, listContentReads, openContentReads;
    try {
      listed = await listCachedTeamEvents(retained!);
      listContentReads = contentReads;
      await readTeamEvent(retained!, listed[0]!.id);
      openContentReads = contentReads - listContentReads;
    } finally {
      teamCache.events.hook("reading").unsubscribe(countContent);
    }
    await retainTeamAccount(b);
    let staleRejected = false;
    try {
      await listCachedTeamEvents(retained!);
    } catch {
      staleRejected = true;
    }
    const switched = await readActiveTeamAccount();
    await activateTeamAccount(null);
    await retainTeamAccount(a);
    return {
      current,
      retained,
      titles: listed.map((e) => e.title),
      listContentReads,
      openContentReads,
      switched,
      staleRejected,
      afterLogout: await readActiveTeamAccount(),
    };
  });
  expect(result.retained).toEqual(result.current);
  expect(result.titles).toEqual(["Saved hinge bench"]);
  expect(result.listContentReads).toBe(0);
  expect(result.openContentReads).toBeGreaterThan(0);
  expect(result.switched).toBeNull();
  expect(result.staleRejected).toBe(true);
  expect(result.afterLogout).toBeNull();
});

test("confirmation times commit with snapshots, survive reopening and never advance on failed or local work", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
      cacheTeamPage,
      teamCache,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const {
      readTeamWorkspace,
      queueTeamIntent,
    }: typeof import("../src/local/team-outbox") = await import(outboxUrl);
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const eventId = crypto.randomUUID();
    const snapshot = {
      schema_version: 1 as const,
      role: "owner" as const,
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Confirmation bench",
        event_date: "2026-12-29",
        timezone: "Asia/Colombo",
        status: "open" as const,
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    };
    // A real older row has no metadata; no new time may be invented on read.
    await teamCache.events.put({
      accountId: session.accountId,
      eventId,
      snapshot,
    });
    const legacy = (await readTeamWorkspace(session, eventId)).confirmation;
    const beforeDownload = Date.now();
    await cacheTeamBootstrap(session, eventId, snapshot);
    const afterDownload = Date.now();
    const first = (await readTeamWorkspace(session, eventId)).confirmation;
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Other", fault: "Synthetic hinge" },
    });
    const local = (await readTeamWorkspace(session, eventId)).confirmation;
    const row = (await teamCache.events.get([session.accountId, eventId]))!;
    // Deliberately old timestamps make a failed atomic write observable without timers.
    const old = {
      membershipCheckedAt: "2026-11-25T00:00:00.000Z",
      queueReceivedAt: "2026-11-25T00:00:00.000Z",
    };
    await teamCache.events.put({ ...row, confirmation: old });
    let aborted = false;
    try {
      await teamCache.transaction(
        "rw",
        teamCache.control,
        teamCache.events,
        async () => {
          await cacheTeamPage(session, eventId, 0, { cursor: 0, changes: [] });
          throw new Error("Injected abort after metadata/snapshot write");
        },
      );
    } catch {
      aborted = true;
    }
    const rollback = (await readTeamWorkspace(session, eventId)).confirmation;
    let malformed = false;
    try {
      await cacheTeamPage(session, eventId, 0, { cursor: 1, changes: [] });
    } catch {
      malformed = true;
    }
    const rejected = (await readTeamWorkspace(session, eventId)).confirmation;
    await cacheTeamPage(session, eventId, 0, { cursor: 0, changes: [] });
    const pulled = (await readTeamWorkspace(session, eventId)).confirmation;
    teamCache.close();
    await teamCache.open();
    const reopened = await readTeamWorkspace(session, eventId);
    return {
      beforeDownload,
      afterDownload,
      legacy,
      first,
      local,
      old,
      aborted,
      rollback,
      malformed,
      rejected,
      pulled,
      reopened: reopened.confirmation,
      pending: reopened.pending.length,
    };
  });
  expect(result.legacy).toEqual({
    membershipCheckedAt: null,
    queueReceivedAt: null,
  });
  const checkedAt = Date.parse(result.first.membershipCheckedAt ?? "");
  expect(checkedAt).toBeGreaterThanOrEqual(result.beforeDownload);
  expect(checkedAt).toBeLessThanOrEqual(result.afterDownload);
  expect(result.first.queueReceivedAt).toBe(result.first.membershipCheckedAt);
  expect(result.local).toEqual(result.first);
  expect(result.aborted && result.malformed).toBe(true);
  expect(result.rollback).toEqual(result.old);
  expect(result.rejected).toEqual(result.old);
  expect(result.pulled.membershipCheckedAt).toBe(
    result.old.membershipCheckedAt,
  );
  expect(result.pulled.queueReceivedAt).not.toBe(result.old.queueReceivedAt);
  expect(result.reopened).toEqual(result.pulled);
  expect(result.pending).toBe(1);
});
