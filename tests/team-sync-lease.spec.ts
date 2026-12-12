import { expect, test } from "@playwright/test";

test("two tabs exclude competing sync, reclaim expired leases and fence stale responses", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const url = "/src/local/team-cache.ts";
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(url);
    const session = (await activateTeamAccount(crypto.randomUUID()))!;
    const eventId = crypto.randomUUID();
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Lease fixture",
        event_date: "2026-12-13",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    });
    return { session, eventId };
  });
  const other = await context.newPage();
  await other.goto("/demo");
  // Hold a real sync pass across browser tasks, without depending on timer sleeps.
  await page.evaluate(async ({ session, eventId }) => {
    const url = "/src/sync/team-sync.ts";
    const { syncTeamEvent }: typeof import("../src/sync/team-sync") =
      await import(url);
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const state = { release, result: Promise.resolve("") };
    Object.assign(window, { leaseTest: state });
    state.result = syncTeamEvent(session, eventId, {
      accountId: session.accountId,
      apply: async () => {
        throw new Error("Unexpected send");
      },
      pull: async () => {
        started();
        await gate;
        return { cursor: 0, changes: [] };
      },
    }).then(
      () => "finished",
      (error: Error) => error.message,
    );
    await ready;
  }, fixture);
  const competing = await other.evaluate(async ({ session, eventId }) => {
    const syncUrl = "/src/sync/team-sync.ts",
      cacheUrl = "/src/local/team-cache.ts";
    const { syncTeamEvent }: typeof import("../src/sync/team-sync") =
      await import(syncUrl);
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(cacheUrl);
    let calls = 0,
      message = "";
    try {
      await syncTeamEvent(session, eventId, {
        accountId: session.accountId,
        apply: async () => {
          calls++;
        },
        pull: async () => {
          calls++;
        },
      });
    } catch (error) {
      message = (error as Error).message;
    }
    // Model a crashed/suspended owner without a minute-long wall-clock wait.
    const key: [string, string] = [session.accountId, eventId];
    await teamCache.leases.update(key, { expiresAt: Date.now() - 1 });
    return { calls, message };
  }, fixture);
  expect(competing.calls).toBe(0);
  expect(competing.message).toContain("Another tab");
  const replacement = await other.evaluate(async ({ session, eventId }) => {
    const url = "/src/local/team-sync-lease.ts";
    const {
      acquireTeamSyncLease,
    }: typeof import("../src/local/team-sync-lease") = await import(url);
    return acquireTeamSyncLease(session, eventId);
  }, fixture);
  const stale = await page.evaluate(async () => {
    const state = Reflect.get(window, "leaseTest") as {
      release: () => void;
      result: Promise<string>;
    };
    state.release();
    return state.result;
  });
  expect(stale).toContain("lease expired or changed");
  const result = await other.evaluate(
    async ({ session, eventId, replacement }) => {
      const cacheUrl = "/src/local/team-cache.ts",
        leaseUrl = "/src/local/team-sync-lease.ts",
        syncUrl = "/src/sync/team-sync.ts";
      const {
        teamCache,
        activateTeamAccount,
      }: typeof import("../src/local/team-cache") = await import(cacheUrl);
      const {
        acquireTeamSyncLease,
        renewTeamSyncLease,
        releaseTeamSyncLease,
      }: typeof import("../src/local/team-sync-lease") = await import(leaseUrl);
      const { syncTeamEvent }: typeof import("../src/sync/team-sync") =
        await import(syncUrl);
      const key: [string, string] = [session.accountId, eventId];
      const retained = await teamCache.leases.get(key);
      await renewTeamSyncLease(session, replacement);
      await releaseTeamSyncLease(replacement);
      try {
        await syncTeamEvent(session, eventId, {
          accountId: session.accountId,
          apply: async () => {
            throw new Error("Unexpected send");
          },
          pull: async () => {
            throw new Error("Transport failure");
          },
        });
      } catch {
        /* Rejected request must release its lease. */
      }
      const afterFailure = await teamCache.leases.get(key);
      await syncTeamEvent(session, eventId, {
        accountId: session.accountId,
        apply: async () => {
          throw new Error("Unexpected send");
        },
        pull: async () => ({ cursor: 0, changes: [] }),
      });
      const old = await acquireTeamSyncLease(session, eventId);
      await activateTeamAccount(null);
      const current = (await activateTeamAccount(session.accountId))!;
      const fresh = await acquireTeamSyncLease(current, eventId);
      let staleAccountRejected = false;
      try {
        await renewTeamSyncLease(session, old);
      } catch {
        staleAccountRejected = true;
      }
      await releaseTeamSyncLease(old);
      const afterOldRelease = await teamCache.leases.get(key);
      await releaseTeamSyncLease(fresh);
      return {
        retained,
        afterFailure,
        staleAccountRejected,
        afterOldRelease,
        fresh,
      };
    },
    { ...fixture, replacement },
  );
  expect(result.retained?.owner).toBe(replacement.owner);
  expect(result.afterFailure).toBeUndefined();
  expect(result.staleAccountRejected).toBe(true);
  expect(result.afterOldRelease?.owner).toBe(result.fresh.owner);
});

test("v3 upgrade preserves pending and frozen delivery records", async ({
  page,
}) => {
  await page.goto("/demo");
  const result = await page.evaluate(async () => {
    const dexieUrl = "/node_modules/dexie/dist/dexie.mjs";
    const { default: Dexie }: typeof import("dexie") = await import(dexieUrl);
    const old = new Dexie("repairrelay-team-cache-v1");
    old.version(3).stores({
      control: "id",
      events: "[accountId+eventId], accountId",
      commands: "[accountId+eventId+commandId], [accountId+eventId]",
      deliveries: "[accountId+eventId+commandId], [accountId+eventId]",
    });
    const accountId = crypto.randomUUID(),
      eventId = crypto.randomUUID(),
      commandId = crypto.randomUUID(),
      caseId = crypto.randomUUID();
    const session = { accountId, generation: crypto.randomUUID() };
    const command = {
      accountId,
      eventId,
      commandId,
      baseVersion: 0,
      dependsOn: null,
      ordinal: 1,
      intent: {
        commandId,
        caseId,
        kind: "create",
        payload: { category: "Other", fault: "Synthetic retained intent" },
      },
    };
    const delivery = {
      accountId,
      eventId,
      commandId,
      envelope: {
        p_schema_version: 1,
        p_event_id: eventId,
        p_command_id: commandId,
        p_case_id: caseId,
        p_base_version: 0,
        p_kind: "create",
        p_payload: command.intent.payload,
      },
    };
    await old.table("control").put({ id: "active", session });
    await old.table("commands").put(command);
    await old.table("deliveries").put(delivery);
    old.close();
    const cacheUrl = "/src/local/team-cache.ts",
      leaseUrl = "/src/local/team-sync-lease.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(cacheUrl);
    const {
      acquireTeamSyncLease,
      renewTeamSyncLease,
      releaseTeamSyncLease,
    }: typeof import("../src/local/team-sync-lease") = await import(leaseUrl);
    const lease = await acquireTeamSyncLease(session, eventId);
    const before = await teamCache.leases.get([accountId, eventId]);
    // Expiry alone fences the original owner even before another tab takes over.
    await teamCache.leases.update([accountId, eventId], {
      expiresAt: Date.now() - 1,
    });
    let expiredRejected = false;
    try {
      await renewTeamSyncLease(session, lease);
    } catch {
      expiredRejected = true;
    }
    await releaseTeamSyncLease(lease);
    return {
      version: teamCache.verno,
      command,
      delivery,
      retainedCommand: await teamCache.commands.get([
        accountId,
        eventId,
        commandId,
      ]),
      retainedDelivery: await teamCache.deliveries.get([
        accountId,
        eventId,
        commandId,
      ]),
      before,
      expiredRejected,
      remainingLeases: await teamCache.leases.count(),
    };
  });
  expect(result.version).toBe(4);
  expect(result.retainedCommand).toEqual(result.command);
  expect(result.retainedDelivery).toEqual(result.delivery);
  expect(result.before?.owner).toBeTruthy();
  expect(result.expiredRejected).toBe(true);
  expect(result.remainingLeases).toBe(0);
});
