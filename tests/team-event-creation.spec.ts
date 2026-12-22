import { expect, test } from "@playwright/test";

test("durable event creation fences accounts, payload changes, two tabs and failed acknowledgements", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      creationPath = "/src/local/team-event-creation.ts",
      recoveryPath = "/src/local/team-recovery.ts";
    const { teamCache, activateTeamAccount } = (await import(
      cachePath
    )) as typeof import("../src/local/team-cache");
    const { queueEventCreation, readEventCreation, deliverEventCreation } =
      (await import(
        creationPath
      )) as typeof import("../src/local/team-event-creation");
    const { exportTeamRecovery } = (await import(
      recoveryPath
    )) as typeof import("../src/local/team-recovery");
    const a = (await activateTeamAccount(crypto.randomUUID()))!;
    const input = {
      id: crypto.randomUUID(),
      title: " Bench ",
      eventDate: "2026-12-23",
      timezone: "UTC",
    };
    let fail = true;
    teamCache.creations.hook("creating", () => {
      if (fail) {
        fail = false;
        throw new Error("Synthetic storage failure");
      }
    });
    const failed = await queueEventCreation(a, input).then(
      () => false,
      () => true,
    );
    const empty = await readEventCreation(a);
    const race = await Promise.allSettled([
      queueEventCreation(a, input),
      queueEventCreation(a, { ...input, id: crypto.randomUUID() }),
    ]);
    const changed = await queueEventCreation(a, {
      ...input,
      title: "Changed",
    }).then(
      () => false,
      () => true,
    );
    const row = (await readEventCreation(a))!;
    const event = {
      id: input.id,
      owner_id: a.accountId,
      title: "Bench",
      event_date: input.eventDate,
      timezone: "UTC",
      status: "open" as const,
      membership_version: 0,
      change_seq: 0,
      next_ticket_no: 1,
      created_at: new Date().toISOString(),
    };
    const badReceipt = await deliverEventCreation(a, {
      accountId: a.accountId,
      listEvents: async () => [],
      createEvent: async () => ({ ...event, owner_id: crypto.randomUUID() }),
    }).then(
      () => false,
      () => true,
    );
    let sent = 0;
    const b = (await activateTeamAccount(crypto.randomUUID()))!;
    const isolated = await readEventCreation(b);
    const stale = await deliverEventCreation(a, {
      accountId: a.accountId,
      listEvents: async () => [],
      createEvent: async () => {
        sent++;
        return event;
      },
    }).then(
      () => false,
      () => true,
    );
    const resumed = (await activateTeamAccount(a.accountId))!;
    let failAck = true;
    teamCache.creations.hook("updating", () => {
      if (failAck) {
        failAck = false;
        throw new Error("Synthetic ack failure");
      }
    });
    const transport = {
      accountId: a.accountId,
      listEvents: async () => [],
      createEvent: async () => {
        sent++;
        return event;
      },
    };
    const ackFailed = await deliverEventCreation(resumed, transport).then(
      () => false,
      () => true,
    );
    const pendingAfterFailure =
      (await readEventCreation(resumed))!.result === null;
    const recovery = await exportTeamRecovery(resumed);
    await deliverEventCreation(resumed, transport);
    await deliverEventCreation(resumed, transport);
    const stored = await readEventCreation(resumed);
    return {
      failed,
      empty,
      race: race.map((r) => r.status),
      changed,
      row,
      badReceipt,
      isolated,
      stale,
      sent,
      ackFailed,
      pendingAfterFailure,
      recovered: recovery.eventCreation,
      stored,
    };
  });
  expect(result).toMatchObject({
    failed: true,
    empty: null,
    race: ["fulfilled", "rejected"],
    changed: true,
    badReceipt: true,
    isolated: null,
    stale: true,
    sent: 2,
    ackFailed: true,
    pendingAfterFailure: true,
  });
  expect(result.row.input.title).toBe("Bench");
  expect(result.recovered).toEqual(result.row);
  expect(result.stored!.result!.id).toBe(result.row.input.id);
});

test("late creation receipt after account switch cannot commit and survives reopening the database", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const cachePath = "/src/local/team-cache.ts",
      creationPath = "/src/local/team-event-creation.ts";
    const { teamCache, activateTeamAccount } = (await import(
      cachePath
    )) as typeof import("../src/local/team-cache");
    const { queueEventCreation, readEventCreation, deliverEventCreation } =
      (await import(
        creationPath
      )) as typeof import("../src/local/team-event-creation");
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const input = {
      id: crypto.randomUUID(),
      title: "Bench",
      eventDate: "2026-12-23",
      timezone: "UTC",
    };
    await queueEventCreation(session, input);
    const rejected = await deliverEventCreation(session, {
      accountId: session.accountId,
      listEvents: async () => [],
      createEvent: async () => {
        await activateTeamAccount(null);
        return {
          id: input.id,
          owner_id: session.accountId,
          title: input.title,
          event_date: input.eventDate,
          timezone: input.timezone,
          status: "open",
          membership_version: 0,
          change_seq: 0,
          next_ticket_no: 1,
          created_at: new Date().toISOString(),
        };
      },
    }).then(
      () => false,
      () => true,
    );
    teamCache.close();
    await teamCache.open();
    const resumed = (await activateTeamAccount(session.accountId))!;
    return { rejected, row: await readEventCreation(resumed), input };
  });
  expect(result.rejected).toBe(true);
  expect(result.row!.input).toEqual(result.input);
  expect(result.row!.result).toBeNull();
});
