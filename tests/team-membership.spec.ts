import { expect, test } from "@playwright/test";

test("membership persistence serializes edits, retains failures and fences accounts", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      memberPath = "/src/local/team-membership.ts",
      recoveryPath = "/src/local/team-recovery.ts";
    const { teamCache, activateTeamAccount } = (await import(
      cachePath
    )) as typeof import("../src/local/team-cache");
    const { queueMembership, readMembership, deliverMembership } =
      (await import(
        memberPath
      )) as typeof import("../src/local/team-membership");
    const { exportTeamRecovery } = (await import(
      recoveryPath
    )) as typeof import("../src/local/team-recovery");
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const input = {
      eventId: crypto.randomUUID(),
      userId: crypto.randomUUID(),
      expectedVersion: 0,
      role: "repairer" as const,
    };
    const id = crypto.randomUUID();
    let failSave = true;
    teamCache.memberships.hook("creating", () => {
      if (failSave) {
        failSave = false;
        throw new Error("storage failed");
      }
    });
    const failedSave = await queueMembership(session, id, input).then(
      () => false,
      () => true,
    );
    const empty = await readMembership(session, input.eventId);
    const race = await Promise.allSettled([
      queueMembership(session, id, input),
      queueMembership(session, crypto.randomUUID(), {
        ...input,
        role: "coordinator",
      }),
    ]);
    const changed = await queueMembership(session, id, {
      ...input,
      role: null,
    }).then(
      () => false,
      () => true,
    );
    const row = await readMembership(session, input.eventId);
    let sent = 0;
    const transport = {
      accountId: session.accountId,
      readMembers: async () => {
        throw new Error("unused");
      },
      setMember: async () => {
        sent++;
        return 1;
      },
    };
    const wrongAccount = await deliverMembership(session, input.eventId, {
      ...transport,
      accountId: crypto.randomUUID(),
    }).then(
      () => false,
      () => true,
    );
    await activateTeamAccount(crypto.randomUUID());
    const stale = await deliverMembership(
      session,
      input.eventId,
      transport,
    ).then(
      () => false,
      () => true,
    );
    const resumed = (await activateTeamAccount(session.accountId))!;
    let failAck = true;
    teamCache.memberships.hook("updating", () => {
      if (failAck) {
        failAck = false;
        throw new Error("ack failed");
      }
    });
    const ackFailed = await deliverMembership(
      resumed,
      input.eventId,
      transport,
    ).then(
      () => false,
      () => true,
    );
    teamCache.close();
    await teamCache.open();
    const recovered = (await exportTeamRecovery(resumed)).memberships;
    const pending = await readMembership(resumed, input.eventId);
    await deliverMembership(resumed, input.eventId, transport);
    await deliverMembership(resumed, input.eventId, transport);
    const confirmed = await readMembership(resumed, input.eventId);
    const next = await queueMembership(resumed, crypto.randomUUID(), {
      ...input,
      expectedVersion: 1,
      role: null,
    });
    return {
      failedSave,
      empty,
      race: race.map((r) => r.status),
      changed,
      row,
      wrongAccount,
      stale,
      ackFailed,
      recovered,
      pending,
      confirmed,
      next,
      sent,
    };
  });
  expect(result).toMatchObject({
    failedSave: true,
    empty: null,
    race: ["fulfilled", "rejected"],
    changed: true,
    wrongAccount: true,
    stale: true,
    ackFailed: true,
    sent: 2,
    pending: { result: null },
    confirmed: { result: 1 },
    next: { result: null, input: { role: null, expectedVersion: 1 } },
  });
  expect(result.recovered).toEqual([result.row]);
  expect(result.pending).toEqual(result.row);
});

test("review retirement verifies fresh state, archives atomically and fences concurrent changes", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      memberPath = "/src/local/team-membership.ts",
      recoveryPath = "/src/local/team-recovery.ts";
    const { teamCache, activateTeamAccount } = (await import(
      cachePath
    )) as typeof import("../src/local/team-cache");
    const { queueMembership, readMembership, retireMembership } = (await import(
      memberPath
    )) as typeof import("../src/local/team-membership");
    const { exportTeamRecovery } = (await import(
      recoveryPath
    )) as typeof import("../src/local/team-recovery");
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const eventId = crypto.randomUUID();
    const input = {
      eventId,
      userId: crypto.randomUUID(),
      expectedVersion: 2,
      role: "repairer" as const,
    };
    const row = await queueMembership(session, crypto.randomUUID(), input);
    let version = 2;
    const transport = {
      accountId: session.accountId,
      setMember: async () => 3,
      readMembers: async () => ({
        event: {
          id: eventId,
          owner_id: session.accountId,
          title: "Review bench",
          event_date: "2026-12-26",
          timezone: "UTC",
          status: "open" as const,
          membership_version: version,
          change_seq: 0,
          next_ticket_no: 1,
          created_at: "2026-12-26T00:00:00Z",
        },
        members: [],
      }),
    };
    const retire = () =>
      retireMembership(session, eventId, row.commandId, transport).then(
        () => false,
        () => true,
      );
    const sameVersion = await retire();
    const wrongAccount = await retireMembership(
      session,
      eventId,
      row.commandId,
      {
        ...transport,
        accountId: crypto.randomUUID(),
      },
    ).then(
      () => false,
      () => true,
    );
    version = 3;
    let failArchive = true;
    teamCache.membershipReviews.hook("creating", () => {
      if (failArchive) {
        failArchive = false;
        throw new Error("archive write failed");
      }
    });
    const rolledBack = await retire();
    const pendingAfterFailure = await readMembership(session, eventId);
    const emptyHistory = (await exportTeamRecovery(session)).membershipReviews;
    let failDelete = true;
    teamCache.memberships.hook("deleting", () => {
      if (failDelete) {
        failDelete = false;
        throw new Error("slot delete failed");
      }
    });
    const deleteRolledBack = await retire();
    const historyAfterDeleteFailure = (await exportTeamRecovery(session))
      .membershipReviews;
    await retireMembership(session, eventId, row.commandId, transport);
    const emptySlot = await readMembership(session, eventId);
    const history = (await exportTeamRecovery(session)).membershipReviews;
    const next = await queueMembership(session, crypto.randomUUID(), {
      ...input,
      expectedVersion: 3,
      role: "coordinator",
    });
    const replaced = await retire();
    const late = await retireMembership(session, eventId, next.commandId, {
      ...transport,
      readMembers: async () => {
        version = 4;
        const roster = await transport.readMembers();
        await activateTeamAccount(null);
        return roster;
      },
    }).then(
      () => false,
      () => true,
    );
    const resumed = (await activateTeamAccount(session.accountId))!;
    const pendingAfterLate = await readMembership(resumed, eventId);
    const other = (await activateTeamAccount(crypto.randomUUID()))!;
    const isolated = (await exportTeamRecovery(other)).membershipReviews;
    return {
      row,
      next,
      sameVersion,
      wrongAccount,
      rolledBack,
      pendingAfterFailure,
      emptyHistory,
      deleteRolledBack,
      historyAfterDeleteFailure,
      emptySlot,
      history,
      replaced,
      late,
      pendingAfterLate,
      isolated,
    };
  });
  expect(result).toMatchObject({
    sameVersion: true,
    wrongAccount: true,
    rolledBack: true,
    emptyHistory: [],
    deleteRolledBack: true,
    historyAfterDeleteFailure: [],
    emptySlot: null,
    replaced: true,
    late: true,
    isolated: [],
  });
  expect(result.pendingAfterFailure).toEqual(result.row);
  expect(result.history).toEqual([
    { ...result.row, reviewedVersion: 3, reviewedAt: expect.any(String) },
  ]);
  expect(result.pendingAfterLate).toEqual(result.next);
});

test("late, invalid and rejected membership receipts preserve original request", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      memberPath = "/src/local/team-membership.ts";
    const { activateTeamAccount } = (await import(
      cachePath
    )) as typeof import("../src/local/team-cache");
    const { queueMembership, readMembership, deliverMembership } =
      (await import(
        memberPath
      )) as typeof import("../src/local/team-membership");
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const input = {
      eventId: crypto.randomUUID(),
      userId: crypto.randomUUID(),
      expectedVersion: 2,
      role: null,
    };
    const row = await queueMembership(session, crypto.randomUUID(), input);
    const transport = {
      accountId: session.accountId,
      readMembers: async () => {
        throw new Error("unused");
      },
      setMember: async () => 1,
    };
    const invalid = await deliverMembership(
      session,
      input.eventId,
      transport,
    ).then(
      () => false,
      () => true,
    );
    const rejected = await deliverMembership(session, input.eventId, {
      ...transport,
      setMember: async () => {
        throw new Error("membership conflict");
      },
    }).then(
      () => false,
      () => true,
    );
    const late = await deliverMembership(session, input.eventId, {
      ...transport,
      setMember: async () => {
        await activateTeamAccount(null);
        return 3;
      },
    }).then(
      () => false,
      () => true,
    );
    const resumed = (await activateTeamAccount(session.accountId))!;
    const pending = await readMembership(resumed, input.eventId);
    // A valid no-op receipt may equal expectedVersion, including zero.
    const other = {
      ...input,
      eventId: crypto.randomUUID(),
      expectedVersion: 0,
    };
    await queueMembership(resumed, crypto.randomUUID(), other);
    let calls = 0;
    const zeroTransport = {
      ...transport,
      setMember: async () => {
        calls++;
        return 0;
      },
    };
    await deliverMembership(resumed, other.eventId, zeroTransport);
    await deliverMembership(resumed, other.eventId, zeroTransport);
    return { invalid, rejected, late, row, pending, calls };
  });
  expect(result).toMatchObject({
    invalid: true,
    rejected: true,
    late: true,
    calls: 1,
  });
  expect(result.pending).toEqual(result.row);
});

test("v6 upgrade preserves membership and closed-event retirement keeps its recovery record", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const dexiePath = "/node_modules/dexie/dist/dexie.mjs";
    const { default: Dexie }: typeof import("dexie") = await import(dexiePath);
    const old = new Dexie("repairrelay-team-cache-v1");
    old.version(6).stores({
      control: "id",
      events: "[accountId+eventId], accountId",
      commands: "[accountId+eventId+commandId], [accountId+eventId]",
      deliveries: "[accountId+eventId+commandId], [accountId+eventId]",
      leases: "[accountId+eventId]",
      creations: "accountId",
      memberships: "[accountId+eventId], accountId",
    });
    const session = {
      accountId: crypto.randomUUID(),
      generation: crypto.randomUUID(),
    };
    const eventId = crypto.randomUUID();
    const row = {
      accountId: session.accountId,
      eventId,
      commandId: crypto.randomUUID(),
      input: {
        eventId,
        userId: crypto.randomUUID(),
        expectedVersion: 0,
        role: "repairer",
      },
      result: null,
    };
    await old.table("control").put({ id: "active", session });
    await old.table("memberships").put(row);
    old.close();
    const memberPath = "/src/local/team-membership.ts",
      cachePath = "/src/local/team-cache.ts",
      recoveryPath = "/src/local/team-recovery.ts";
    const {
      readMembership,
      retireMembership,
    }: typeof import("../src/local/team-membership") = await import(memberPath);
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(cachePath);
    const { exportTeamRecovery }: typeof import("../src/local/team-recovery") =
      await import(recoveryPath);
    const upgraded = await readMembership(session, eventId);
    await retireMembership(session, eventId, row.commandId, {
      accountId: session.accountId,
      setMember: async () => {
        throw new Error("Must never send during review");
      },
      readMembers: async () => ({
        event: {
          id: eventId,
          owner_id: session.accountId,
          title: "Closed bench",
          event_date: "2026-12-26",
          timezone: "UTC",
          status: "closed",
          membership_version: 0,
          change_seq: 0,
          next_ticket_no: 1,
          created_at: "2026-12-26T00:00:00Z",
        },
        members: [],
      }),
    });
    teamCache.close();
    await teamCache.open();
    const recovery = await exportTeamRecovery(session);
    return {
      row,
      upgraded,
      pending: recovery.memberships,
      history: recovery.membershipReviews,
    };
  });
  expect(result.upgraded).toEqual(result.row);
  expect(result.pending).toEqual([]);
  expect(result.history).toEqual([
    { ...result.row, reviewedVersion: 0, reviewedAt: expect.any(String) },
  ]);
});
