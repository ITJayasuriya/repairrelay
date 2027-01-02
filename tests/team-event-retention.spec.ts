import { expect, test } from "@playwright/test";

test("deletion reservation, lost response and atomic purge preserve other accounts and fence stale tabs", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  const otherTab = await context.newPage();
  await otherTab.goto("/demo");
  const setup = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      retentionPath = "/src/local/team-event-retention.ts",
      memberPath = "/src/local/team-membership.ts";
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cachePath);
    const {
      queueEventDeletion,
      readEventDeletions,
    }: typeof import("../src/local/team-event-retention") = await import(
      retentionPath
    );
    const { queueMembership }: typeof import("../src/local/team-membership") =
      await import(memberPath);
    const accountId = crypto.randomUUID();
    const session = (await activateTeamAccount(accountId))!;
    const eventId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    const snapshot = {
      schema_version: 1,
      role: "owner",
      cursor: 3,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: accountId,
        title: "Synthetic deletion",
        event_date: "2026-12-30",
        timezone: "UTC",
        status: "closed",
        membership_version: 1,
        change_seq: 3,
        next_ticket_no: 1,
        created_at: "2026-12-30T00:00:00Z",
      },
    };
    await cacheTeamBootstrap(session, eventId, snapshot);
    await cacheTeamBootstrap(session, otherId, {
      ...snapshot,
      event: { ...snapshot.event, id: otherId },
    });
    const another = crypto.randomUUID();
    await teamCache.events.put({
      accountId: another,
      eventId,
      snapshot: {
        ...snapshot,
        schema_version: 1,
        role: "owner",
        event: { ...snapshot.event, status: "closed" },
      },
    });
    await teamCache.creations.put({
      accountId,
      input: {
        id: eventId,
        title: snapshot.event.title,
        eventDate: snapshot.event.event_date,
        timezone: "UTC",
      },
      result: { ...snapshot.event, status: "closed" },
    });
    const input = {
      eventId,
      commandId: crypto.randomUUID(),
      expectedChangeSeq: 3,
      expectedMembershipVersion: 1,
    };
    const fails = (p: Promise<unknown>) =>
      p.then(
        () => false,
        () => true,
      );
    let fail = true;
    teamCache.deletions.hook("creating", () => {
      if (fail) {
        fail = false;
        throw new Error("disk full");
      }
    });
    const saveFailed = await fails(queueEventDeletion(session, input));
    const empty = await readEventDeletions(session, eventId);
    const race = await Promise.allSettled([
      queueEventDeletion(session, input),
      queueEventDeletion(session, { ...input, commandId: crypto.randomUUID() }),
    ]);
    const changed = await fails(
      queueEventDeletion(session, { ...input, expectedChangeSeq: 4 }),
    );
    const memberBlocked = await fails(
      queueMembership(session, crypto.randomUUID(), {
        eventId,
        userId: crypto.randomUUID(),
        expectedVersion: 1,
        role: "repairer",
      }),
    );
    return {
      session,
      eventId,
      otherId,
      another,
      snapshot,
      input,
      saveFailed,
      empty,
      race: race.map((r) => r.status),
      changed,
      memberBlocked,
    };
  });
  expect(setup).toMatchObject({
    saveFailed: true,
    empty: [],
    race: ["fulfilled", "rejected"],
    changed: true,
    memberBlocked: true,
  });
  const before = await otherTab.evaluate(async ({ session, eventId }) => {
    const retentionPath = "/src/local/team-event-retention.ts";
    const {
      readEventDeletions,
    }: typeof import("../src/local/team-event-retention") = await import(
      retentionPath
    );
    return readEventDeletions(session, eventId);
  }, setup);
  await page.reload();
  const result = await page.evaluate(
    async ({ session, eventId, input, another, otherId }) => {
      const cachePath = "/src/local/team-cache.ts",
        retentionPath = "/src/local/team-event-retention.ts",
        recoveryPath = "/src/local/team-recovery.ts";
      const {
        teamCache,
        activateTeamAccount,
      }: typeof import("../src/local/team-cache") = await import(cachePath);
      const {
        deliverEventDeletion,
        readEventDeletions,
      }: typeof import("../src/local/team-event-retention") = await import(
        retentionPath
      );
      const {
        exportTeamRecovery,
      }: typeof import("../src/local/team-recovery") = await import(
        recoveryPath
      );
      const fails = (p: Promise<unknown>) =>
        p.then(
          () => false,
          () => true,
        );
      const sent: string[] = [];
      const receipt = {
        status: "deleted",
        event_id: eventId,
        owner_id: session.accountId,
        command_id: input.commandId,
        deleted_at: "2026-12-30T12:00:00+00:00",
      };
      let lose = true;
      const transport = {
        accountId: session.accountId,
        deleteEvent: async (value: unknown) => {
          sent.push(JSON.stringify(value));
          if (lose) {
            lose = false;
            throw new Error("committed;response lost");
          }
          return receipt;
        },
      };
      const lost = await fails(
        deliverEventDeletion(session, eventId, input.commandId, transport),
      );
      const pending = await readEventDeletions(session, eventId);
      let fail = true;
      teamCache.events.hook("deleting", () => {
        if (fail) {
          fail = false;
          throw new Error("purge failed");
        }
      });
      const ackFailed = await fails(
        deliverEventDeletion(session, eventId, input.commandId, transport),
      );
      const retained = await teamCache.events.get([session.accountId, eventId]);
      const unchanged = await readEventDeletions(session, eventId);
      await deliverEventDeletion(session, eventId, input.commandId, transport);
      const contents = await teamCache.events.get([session.accountId, eventId]);
      const creation = await teamCache.creations.get(session.accountId);
      const account = (await activateTeamAccount(session.accountId))!;
      const recovery = await exportTeamRecovery(account);
      return {
        lost,
        pending,
        ackFailed,
        retained,
        unchanged,
        sent,
        contents,
        creation,
        recovery,
        other: await teamCache.events.get([session.accountId, otherId]),
        another: await teamCache.events.get([another, eventId]),
      };
    },
    setup,
  );
  expect(result).toMatchObject({
    lost: true,
    ackFailed: true,
    retained: { snapshot: setup.snapshot },
    other: { eventId: setup.otherId },
    another: { accountId: setup.another },
  });
  expect(result.pending).toEqual(before);
  expect(result.unchanged).toEqual(before);
  expect(result.contents).toBeUndefined();
  expect(result.creation).toBeUndefined();
  expect(result.sent).toHaveLength(3);
  expect(new Set(result.sent).size).toBe(1);
  expect(result.recovery.eventDeletions).toHaveLength(1);
  expect(result.recovery.eventDeletions[0]!.result!.status).toBe("deleted");
  const stale = await otherTab.evaluate(
    async ({ session, eventId, snapshot }) => {
      const path = "/src/local/team-cache.ts";
      const { cacheTeamBootstrap }: typeof import("../src/local/team-cache") =
        await import(path);
      try {
        await cacheTeamBootstrap(session, eventId, snapshot);
        return false;
      } catch {
        return true;
      }
    },
    setup,
  );
  expect(stale).toBe(true);
});

test("device clearing blocks every pending class, rolls back failures and invalidates late account responses", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      path = "/src/local/team-event-retention.ts";
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cachePath);
    const {
      clearTeamEventCopy,
      queueEventDeletion,
      deliverEventDeletion,
    }: typeof import("../src/local/team-event-retention") = await import(path);
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const eventId = crypto.randomUUID();
    const key: [string, string] = [session.accountId, eventId];
    const snapshot = {
      schema_version: 1,
      role: "owner",
      cursor: 3,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic retention",
        event_date: "2026-12-30",
        timezone: "UTC",
        status: "closed",
        membership_version: 1,
        change_seq: 3,
        next_ticket_no: 1,
        created_at: "2026-12-30T00:00:00Z",
      },
    };
    const input = {
      eventId,
      commandId: crypto.randomUUID(),
      expectedChangeSeq: 3,
      expectedMembershipVersion: 1,
    };
    const fails = (p: Promise<unknown>) =>
      p.then(
        () => false,
        () => true,
      );
    const blocked = [];
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      role: "coordinator",
    });
    blocked.push(await fails(queueEventDeletion(session, input)));
    await cacheTeamBootstrap(session, eventId, {
      ...snapshot,
      event: { ...snapshot.event, status: "open" },
    });
    blocked.push(await fails(queueEventDeletion(session, input)));
    await cacheTeamBootstrap(session, eventId, snapshot);
    // Pending fixtures are disposable. No production discard path is exercised.
    const commandId = crypto.randomUUID();
    await teamCache.commands.put({
      accountId: session.accountId,
      eventId,
      commandId,
      intent: {
        commandId,
        caseId: crypto.randomUUID(),
        kind: "create",
        payload: { category: "Other", fault: "Late device work" },
      },
      baseVersion: 0,
      dependsOn: null,
      ordinal: 1,
    });
    blocked.push(await fails(clearTeamEventCopy(session, eventId)));
    await teamCache.commands.clear();
    await teamCache.memberships.put({
      accountId: session.accountId,
      eventId,
      commandId: crypto.randomUUID(),
      input: {
        eventId,
        userId: crypto.randomUUID(),
        expectedVersion: 1,
        role: "repairer",
      },
      result: null,
    });
    blocked.push(await fails(clearTeamEventCopy(session, eventId)));
    await teamCache.memberships.clear();
    await teamCache.creations.put({
      accountId: session.accountId,
      input: {
        id: eventId,
        title: snapshot.event.title,
        eventDate: snapshot.event.event_date,
        timezone: "UTC",
      },
      result: null,
    });
    blocked.push(await fails(clearTeamEventCopy(session, eventId)));
    await teamCache.creations.clear();
    await teamCache.closures.put({
      ...input,
      accountId: session.accountId,
      result: null,
      reviewedAt: null,
    });
    blocked.push(await fails(clearTeamEventCopy(session, eventId)));
    await teamCache.closures.clear();
    await queueEventDeletion(session, input);
    blocked.push(await fails(clearTeamEventCopy(session, eventId)));
    const wrong = await fails(
      deliverEventDeletion(session, eventId, input.commandId, {
        accountId: crypto.randomUUID(),
        deleteEvent: async () => null,
      }),
    );
    const late = await fails(
      deliverEventDeletion(session, eventId, input.commandId, {
        accountId: session.accountId,
        deleteEvent: async () => {
          await activateTeamAccount(null);
          return {
            status: "deleted",
            event_id: eventId,
            owner_id: session.accountId,
            command_id: input.commandId,
            deleted_at: "2026-12-30T12:00:00Z",
          };
        },
      }),
    );
    const untouched = await teamCache.events.get(key);
    const resumed = (await activateTeamAccount(session.accountId))!;
    await teamCache.deletions.clear();
    let fail = true;
    teamCache.events.hook("deleting", () => {
      if (fail) {
        fail = false;
        throw new Error("disk failure");
      }
    });
    const purgeFailed = await fails(clearTeamEventCopy(resumed, eventId));
    const afterFailure = await teamCache.events.get(key);
    await clearTeamEventCopy(resumed, eventId);
    const stale = await fails(cacheTeamBootstrap(resumed, eventId, snapshot));
    return {
      blocked,
      wrong,
      late,
      untouched,
      purgeFailed,
      afterFailure,
      cleared: !(await teamCache.events.get(key)),
      stale,
    };
  });
  expect(result.blocked).toEqual(Array(7).fill(true));
  expect(result).toMatchObject({
    wrong: true,
    late: true,
    untouched: { snapshot: { event: { status: "closed" } } },
    purgeFailed: true,
    afterFailure: { snapshot: { event: { status: "closed" } } },
    cleared: true,
    stale: true,
  });
});
