import { expect, test } from "@playwright/test";

test("event closure reserves the device atomically, retries original bytes and commits snapshot with receipt", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      closePath = "/src/local/team-event-close.ts",
      outboxPath = "/src/local/team-outbox.ts",
      memberPath = "/src/local/team-membership.ts",
      recoveryPath = "/src/local/team-recovery.ts";
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
      readTeamEvent,
    }: typeof import("../src/local/team-cache") = await import(cachePath);
    const {
      queueEventClosure,
      readEventClosures,
      deliverEventClosure,
    }: typeof import("../src/local/team-event-close") = await import(closePath);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxPath);
    const { queueMembership }: typeof import("../src/local/team-membership") =
      await import(memberPath);
    const { exportTeamRecovery }: typeof import("../src/local/team-recovery") =
      await import(recoveryPath);
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const eventId = crypto.randomUUID();
    const snapshot = {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic closure",
        event_date: "2026-12-27",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: "2026-12-27T00:00:00Z",
      },
    };
    await cacheTeamBootstrap(session, eventId, snapshot);
    const input = {
      eventId,
      commandId: crypto.randomUUID(),
      expectedChangeSeq: 0,
      expectedMembershipVersion: 0,
    };
    const fails = (action: Promise<unknown>) =>
      action.then(
        () => false,
        () => true,
      );
    let failSave = true;
    teamCache.closures.hook("creating", () => {
      if (failSave) {
        failSave = false;
        throw new Error("disk full");
      }
    });
    const saveFailed = await fails(queueEventClosure(session, input));
    const empty = await readEventClosures(session, eventId);
    const race = await Promise.allSettled([
      queueEventClosure(session, input),
      queueEventClosure(session, { ...input, commandId: crypto.randomUUID() }),
    ]);
    const original = await queueEventClosure(session, input);
    const changed = await fails(
      queueEventClosure(session, { ...input, expectedChangeSeq: 1 }),
    );
    const intakeBlocked = await fails(
      queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId: crypto.randomUUID(),
        kind: "create",
        payload: { category: "Other", fault: "Late work" },
      }),
    );
    const memberBlocked = await fails(
      queueMembership(session, crypto.randomUUID(), {
        eventId,
        userId: crypto.randomUUID(),
        expectedVersion: 0,
        role: "repairer",
      }),
    );
    const closedSnapshot = {
      ...snapshot,
      cursor: 1,
      event: { ...snapshot.event, status: "closed", change_seq: 1 },
    };
    const sent: string[] = [];
    let loseResponse = true;
    const transport = {
      accountId: session.accountId,
      bootstrap: async () => closedSnapshot,
      closeEvent: async (request: unknown) => {
        sent.push(JSON.stringify(request));
        if (loseResponse) {
          loseResponse = false;
          throw new Error("committed; response lost");
        }
        return { status: "applied", seq: 1, event: closedSnapshot.event };
      },
    };
    const lost = await fails(
      deliverEventClosure(session, eventId, input.commandId, transport),
    );
    teamCache.close();
    await teamCache.open();
    const reloaded = await readEventClosures(session, eventId);
    let failAck = true;
    teamCache.closures.hook("updating", () => {
      if (failAck) {
        failAck = false;
        throw new Error("receipt write failed");
      }
    });
    const ackFailed = await fails(
      deliverEventClosure(session, eventId, input.commandId, transport),
    );
    const afterFailure = {
      snapshot: await readTeamEvent(session, eventId),
      requests: await readEventClosures(session, eventId),
    };
    await deliverEventClosure(session, eventId, input.commandId, transport);
    await deliverEventClosure(session, eventId, input.commandId, transport);
    const confirmed = await readTeamEvent(session, eventId);
    const recovery = await exportTeamRecovery(session);
    const other = (await activateTeamAccount(crypto.randomUUID()))!;
    return {
      saveFailed,
      empty,
      race: race.map((r) => r.status),
      original,
      changed,
      intakeBlocked,
      memberBlocked,
      lost,
      reloaded,
      ackFailed,
      afterFailure,
      confirmed,
      sent,
      recovery: recovery.eventClosures,
      isolated: (await exportTeamRecovery(other)).eventClosures,
    };
  });
  expect(result).toMatchObject({
    saveFailed: true,
    empty: [],
    race: ["fulfilled", "rejected"],
    changed: true,
    intakeBlocked: true,
    memberBlocked: true,
    lost: true,
    ackFailed: true,
    afterFailure: { snapshot: { event: { status: "open" }, cursor: 0 } },
    confirmed: { event: { status: "closed" }, cursor: 1 },
    isolated: [],
  });
  expect(result.reloaded).toEqual([result.original]);
  expect(result.afterFailure.requests).toEqual([result.original]);
  expect(result.sent).toHaveLength(3);
  expect(new Set(result.sent).size).toBe(1);
  expect(result.recovery).toHaveLength(1);
  expect(result.recovery[0]!.result!.status).toBe("applied");
});

test("close preconditions reject unfinished/pending/stale/repairer work and preserve conflicts and late-account responses", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      closePath = "/src/local/team-event-close.ts",
      memberPath = "/src/local/team-membership.ts",
      recoveryPath = "/src/local/team-recovery.ts",
      outboxPath = "/src/local/team-outbox.ts";
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cachePath);
    const {
      queueEventClosure,
      readEventClosures,
      deliverEventClosure,
      reviewEventClosure,
    }: typeof import("../src/local/team-event-close") = await import(closePath);
    const { queueMembership }: typeof import("../src/local/team-membership") =
      await import(memberPath);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxPath);
    const { exportTeamRecovery }: typeof import("../src/local/team-recovery") =
      await import(recoveryPath);
    const session = (await activateTeamAccount(crypto.randomUUID()))!,
      eventId = crypto.randomUUID();
    const snapshot = {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic close preconditions",
        event_date: "2026-12-27",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: "2026-12-27T00:00:00Z",
      },
    };
    const input = {
      eventId,
      commandId: crypto.randomUUID(),
      expectedChangeSeq: 0,
      expectedMembershipVersion: 0,
    };
    const fails = (action: Promise<unknown>) =>
      action.then(
        () => false,
        () => true,
      );
    const rejectQueue = () => fails(queueEventClosure(session, input));
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      cases: [
        {
          id: crypto.randomUUID(),
          event_id: eventId,
          ticket_no: 1,
          category: "Other",
          fault: "Unfinished",
          assigned_to: null,
          status: "queued",
          outcome: null,
          version: 1,
          archived_at: null,
        },
      ],
    });
    const unfinished = await rejectQueue();
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      role: "repairer",
    });
    const repairer = await rejectQueue();
    await cacheTeamBootstrap(session, eventId, snapshot);
    await teamCache.creations.put({
      accountId: session.accountId,
      input: {
        id: eventId,
        title: snapshot.event.title,
        eventDate: snapshot.event.event_date,
        timezone: snapshot.event.timezone,
      },
      result: null,
    });
    const creation = await rejectQueue();
    await teamCache.creations.clear(); // Disposable test fixture only.
    const member = await queueMembership(session, crypto.randomUUID(), {
      eventId,
      userId: crypto.randomUUID(),
      expectedVersion: 0,
      role: "repairer",
    });
    const membership = await rejectQueue();
    await teamCache.memberships.put({ ...member, result: 1 });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Other", fault: "Pending" },
    });
    const pending = await rejectQueue();
    // Test fixture cleanup only; production never discards pending commands.
    await teamCache.commands.clear();
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      cursor: 1,
      event: { ...snapshot.event, change_seq: 1 },
    });
    const stale = await rejectQueue();
    const current = { ...input, expectedChangeSeq: 1 };
    await queueEventClosure(session, current);
    const newer = {
      ...snapshot,
      cursor: 2,
      event: { ...snapshot.event, change_seq: 2 },
    };
    let calls = 0;
    const transport = {
      accountId: session.accountId,
      bootstrap: async () => newer,
      closeEvent: async () => {
        calls++;
        return { status: "conflict", event: newer.event };
      },
    };
    const wrongAccount = await fails(
      deliverEventClosure(session, eventId, current.commandId, {
        ...transport,
        accountId: crypto.randomUUID(),
      }),
    );
    await deliverEventClosure(session, eventId, current.commandId, transport);
    await deliverEventClosure(session, eventId, current.commandId, transport);
    const next = await queueEventClosure(session, {
      ...input,
      commandId: crypto.randomUUID(),
      expectedChangeSeq: 2,
    });
    const invalid = await fails(
      deliverEventClosure(session, eventId, next.commandId, {
        ...transport,
        closeEvent: async () => ({
          status: "applied",
          seq: 3,
          event: newer.event,
        }),
      }),
    );
    const late = await fails(
      deliverEventClosure(session, eventId, next.commandId, {
        ...transport,
        closeEvent: async () => {
          await activateTeamAccount(null);
          return {
            status: "applied",
            seq: 3,
            event: { ...newer.event, status: "closed", change_seq: 3 },
          };
        },
        bootstrap: async () => ({
          ...newer,
          cursor: 3,
          event: { ...newer.event, status: "closed", change_seq: 3 },
        }),
      }),
    );
    const resumed = (await activateTeamAccount(session.accountId))!;
    const unchangedReview = await fails(
      reviewEventClosure(resumed, eventId, next.commandId, transport),
    );
    await reviewEventClosure(resumed, eventId, next.commandId, {
      ...transport,
      bootstrap: async () => ({
        ...newer,
        cursor: 3,
        event: { ...newer.event, status: "closed", change_seq: 3 },
      }),
    });

    return {
      creation,
      unchangedReview,
      unfinished,
      repairer,
      membership,
      pending,
      stale,
      wrongAccount,
      calls,
      invalid,
      late,
      rows: await readEventClosures(resumed, eventId),
      recovery: (await exportTeamRecovery(resumed)).eventClosures,
    };
  });
  expect(result).toMatchObject({
    creation: true,
    unchangedReview: true,
    unfinished: true,
    repairer: true,
    membership: true,
    pending: true,
    stale: true,
    wrongAccount: true,
    calls: 1,
    invalid: true,
    late: true,
  });
  expect(result.rows).toHaveLength(2);
  expect(
    result.rows.filter((r) => r.result?.status === "conflict"),
  ).toHaveLength(2);
  expect(result.rows.filter((r) => r.reviewedAt !== null)).toHaveLength(1);
  expect(result.rows.filter((r) => r.result === null)).toHaveLength(0);
  expect(result.recovery).toEqual(result.rows);
});
