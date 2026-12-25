import { expect, test, type Page } from "@playwright/test";

test("explicit conflict resolution is atomic, preserves dependent notes and fences stale reviews", async ({
  page,
}) => {
  const fixture = await seedConflict(page);
  await page.reload();
  const result = await page.evaluate(async (f) => {
    const cacheUrl = "/src/local/team-cache.ts",
      resolutionUrl = "/src/local/team-resolution.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      deliveryUrl = "/src/local/team-delivery.ts",
      leaseUrl = "/src/local/team-sync-lease.ts",
      recoveryUrl = "/src/local/team-recovery.ts";
    const { teamCache, activateTeamAccount } = await import(cacheUrl);
    const { resolveTeamConflict } = await import(resolutionUrl);
    const { readTeamWorkspace, queueTeamIntent } = await import(outboxUrl);
    const { prepareTeamDelivery } = await import(deliveryUrl);
    const { acquireTeamSyncLease, releaseTeamSyncLease } = await import(
      leaseUrl
    );
    const { exportTeamRecovery } = await import(recoveryUrl);
    const { session, eventId, commandId, base, serverCase } = f;
    const key = [session.accountId, eventId, commandId];
    const original = await readTeamWorkspace(session, eventId);
    const stored = await teamCache.deliveries.get(key);
    const replacement = {
      ...original.pending[0].intent,
      commandId: crypto.randomUUID(),
    };
    const rejected: boolean[] = [];
    async function reject(action: () => Promise<unknown>) {
      try {
        await action();
        rejected.push(false);
      } catch {
        rejected.push(true);
      }
    }
    // Latest rejection is ahead of the cache: pull before review.
    await reject(() =>
      resolveTeamConflict(session, eventId, commandId, base, replacement),
    );
    const row = await teamCache.events.get([session.accountId, eventId]);
    row.snapshot.cases = [serverCase];
    row.snapshot.cursor = 3;
    row.snapshot.event.change_seq = 3;
    await teamCache.events.put(row);
    await reject(() =>
      resolveTeamConflict(session, eventId, commandId, base, replacement),
    );
    await reject(() =>
      resolveTeamConflict(
        session,
        eventId,
        commandId,
        serverCase,
        original.pending[0].intent,
      ),
    );
    const lease = await acquireTeamSyncLease(session, eventId);
    await reject(() =>
      resolveTeamConflict(session, eventId, commandId, serverCase, replacement),
    );
    await releaseTeamSyncLease(lease);
    // Fail the final dependent write; neither history nor outbox may half-commit.
    const fail = (primKey: unknown, obj: { intent?: { kind: string } }) => {
      if (obj.intent?.kind === "note")
        throw new Error("Injected storage failure");
    };
    teamCache.commands.hook("creating", fail);
    await reject(() =>
      resolveTeamConflict(session, eventId, commandId, serverCase, replacement),
    );
    teamCache.commands.hook("creating").unsubscribe(fail);
    const afterFailure = await readTeamWorkspace(session, eventId);
    const failureHistory = await teamCache.deliveries.get(key);
    const resolved = await resolveTeamConflict(
      session,
      eventId,
      commandId,
      serverCase,
      replacement,
    );
    await reject(() =>
      resolveTeamConflict(session, eventId, commandId, serverCase, null),
    );
    await reject(() =>
      queueTeamIntent(session, eventId, original.pending[0].intent),
    );
    const frozen = await prepareTeamDelivery(session, eventId);
    const recovery = await exportTeamRecovery(session);
    const retained = await teamCache.deliveries.get(key);
    await activateTeamAccount(crypto.randomUUID());
    await reject(() =>
      resolveTeamConflict(
        session,
        eventId,
        replacement.commandId,
        serverCase,
        null,
      ),
    );
    return {
      original,
      stored,
      rejected,
      afterFailure,
      failureHistory,
      resolved,
      retained,
      frozen,
      recovery,
      replacement,
    };
  }, fixture);
  expect(result.rejected).toEqual(Array(8).fill(true));
  expect(result.afterFailure.pending).toEqual(result.original.pending);
  expect(result.failureHistory).toEqual(result.stored);
  expect(
    result.resolved.pending.map((c: { intent: unknown }) => c.intent),
  ).toEqual([result.replacement, result.original.pending[1].intent]);
  expect(result.resolved.pending[1].dependsOn).toBe(
    result.replacement.commandId,
  );
  expect(result.retained.envelope).toEqual(result.stored.envelope);
  expect(result.retained.resolution.command).toEqual(
    result.original.pending[0],
  );
  expect(result.frozen.p_command_id).toBe(result.replacement.commandId);
  expect(result.frozen.p_base_version).toBe(3);
  expect(result.recovery.workspaces[0].deliveries).toContainEqual(
    result.retained,
  );
});

async function seedConflict(page: Page) {
  await page.goto("/demo");
  return await page.evaluate(async () => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      deliveryUrl = "/src/local/team-delivery.ts";
    const { activateTeamAccount, cacheTeamBootstrap } = await import(cacheUrl);
    const { queueTeamIntent } = await import(outboxUrl);
    const { prepareTeamDelivery, recordTeamConflict } = await import(
      deliveryUrl
    );
    const session = await activateTeamAccount(crypto.randomUUID());
    const eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID(),
      commandId = crypto.randomUUID();
    const base = {
      id: caseId,
      event_id: eventId,
      ticket_no: 1,
      category: "Lamp",
      fault: "Switch",
      assigned_to: session.accountId,
      status: "in-progress",
      outcome: null,
      version: 2,
      archived_at: null,
    };
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 2,
      cases: [base],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Conflict evidence",
        event_date: "2026-12-13",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 2,
        next_ticket_no: 2,
        created_at: new Date().toISOString(),
      },
    });
    await queueTeamIntent(session, eventId, {
      commandId,
      caseId,
      kind: "status",
      payload: { status: "waiting-for-part" },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Keep dependent context" },
    });
    const envelope = await prepareTeamDelivery(session, eventId);
    const serverCase = { ...base, version: 3 };
    await recordTeamConflict(session, envelope, serverCase);
    return { session, eventId, caseId, commandId, base, serverCase };
  });
}

for (const retry of [false, true])
  test(`rendered review preserves notes when retry=${retry}`, async ({
    page,
  }, testInfo) => {
    const fixture = await seedConflict(page);
    await page.evaluate(async (f) => {
      const cacheUrl = "/src/local/team-cache.ts",
        outboxUrl = "/src/local/team-outbox.ts",
        reviewUrl = "/src/team/TeamConflictReview.tsx",
        reactUrl = "/node_modules/.vite/deps/react.js",
        domUrl = "/node_modules/.vite/deps/react-dom_client.js";
      const { teamCache } = await import(cacheUrl);
      const { readTeamWorkspace } = await import(outboxUrl);
      const { TeamConflictReview } = await import(reviewUrl);
      const React = (await import(reactUrl)).default,
        { createRoot } = (await import(domUrl)).default;
      const row = await teamCache.events.get([f.session.accountId, f.eventId]);
      row.snapshot.cases = [f.serverCase];
      row.snapshot.cursor = 3;
      row.snapshot.event.change_seq = 3;
      await teamCache.events.put(row);
      const { snapshot, pending } = await readTeamWorkspace(
        f.session,
        f.eventId,
      );
      const host = document.createElement("main");
      document.body.replaceChildren(host);
      createRoot(host).render(
        React.createElement(TeamConflictReview, {
          ...f,
          snapshot,
          pending,
          command: pending[0],
          disabled: false,
          onResolved: () => {
            host.setAttribute("data-resolved", "true");
          },
        }),
      );
    }, fixture);
    await page.getByText("Resolve ticket 1", { exact: true }).click();
    await expect(
      page.getByText("Before your request", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Keep dependent context", { exact: true }),
    ).toBeVisible();
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`review-${width}.png`),
        fullPage: true,
      });
    }
    const button = page.getByRole("button", {
      name: retry
        ? "Retry saved request for confirmation"
        : "Keep confirmed fields",
      exact: true,
    });
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toHaveAttribute("data-resolved", "true");
    const pending = await page.evaluate(async (f) => {
      const url = "/src/local/team-outbox.ts";
      const { readTeamWorkspace } = await import(url);
      return (await readTeamWorkspace(f.session, f.eventId)).pending;
    }, fixture);
    expect(pending).toHaveLength(retry ? 2 : 1);
    expect(pending.at(-1).intent.payload.body).toBe("Keep dependent context");
  });
