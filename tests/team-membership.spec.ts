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
