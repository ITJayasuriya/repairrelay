import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export async function verifyWorkspaceActions(page, context, accountId) {
  const ticket = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: /^Ticket 3/ }) });
  await context.setOffline(true);
  assert.equal(
    await ticket
      .getByRole("button", { name: "Claim ticket online" })
      .isDisabled(),
    true,
  );
  await context.setOffline(false);
  await page.getByText("Sync pass finished.", { exact: false }).waitFor();
  const claimAttempts = [];
  const captureClaim = (request) => {
    if (request.url().endsWith("/rpc/apply_repair_command"))
      claimAttempts.push(request.postDataJSON());
  };
  page.on("request", captureClaim);
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await ticket.getByRole("button", { name: "Claim ticket online" }).click();
  await page.getByRole("alert").filter({ hasText: "unavailable" }).waitFor();
  assert.match(await ticket.locator(".handoff").innerText(), /Unassigned/);
  // No click or online event: the foreground timer retries the committed claim.
  await ticket
    .getByText(`Confirmed owner: ${accountId}`, { exact: false })
    .waitFor();
  page.off("request", captureClaim);
  assert.equal(claimAttempts.length, 2);
  assert.deepEqual(claimAttempts[0], claimAttempts[1]);
  console.log(
    "PASS: automatic foreground retry confirms a lost claim response with identical command bytes",
  );
  await expect(
    ticket.getByRole("button", { name: "Save waiting for part" }),
  ).toBeEnabled();
  let authAttempts = 0;
  const captureAuth = (request) => {
    if (request.url().endsWith("/auth/v1/user")) authAttempts++;
  };
  page.on("request", captureAuth);
  await page.route(
    "**/auth/v1/user",
    (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: "{}",
      }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page.getByRole("alert").filter({ hasText: "authentication" }).waitFor();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await delay(2300);
  assert.equal(authAttempts, 1);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page.getByText("Sync pass finished.", { exact: false }).waitFor();
  assert.equal(authAttempts, 2);
  page.off("request", captureAuth);
  console.log(
    "PASS: authentication denial pauses automatic hints until explicit manual retry",
  );

  await context.setOffline(true);
  await ticket.getByRole("button", { name: "Save waiting for part" }).focus();
  await page.keyboard.press("Enter");
  await ticket
    .getByText("This ticket has pending work", { exact: false })
    .waitFor();
  assert.equal(
    await ticket
      .getByRole("button", { name: "Save waiting for part" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  assert.match(await ticket.locator(".handoff").innerText(), /in-progress/);
  assert.deepEqual(
    (await new AxeBuilder({ page: page }).analyze()).violations,
    [],
  );
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: `/tmp/repairrelay-dec11-actions-${width}.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  }
  await page.route("**/auth/v1/user", (route) => route.abort("failed"), {
    times: 1,
  });
  await context.setOffline(false);
  await page.getByRole("alert").filter({ hasText: "unavailable" }).waitFor();
  await ticket
    .getByText("This ticket has pending work", { exact: false })
    .waitFor();
  assert.match(await ticket.locator(".handoff").innerText(), /in-progress/);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .locator(".handoff")
    .filter({ hasText: "waiting-for-part" })
    .waitFor();
  // The server commits unassignment, but the browser loses its response.
  let lostEnvelope;
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      lostEnvelope = route.request().postDataJSON();
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await ticket
    .getByRole("button", { name: "Save unassignment request" })
    .click();
  await ticket
    .getByText("Assignment request saved", { exact: false })
    .waitFor();
  assert.match(
    await ticket.locator(".handoff").innerText(),
    new RegExp(accountId),
  );
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page.getByRole("alert").filter({ hasText: "unavailable" }).waitFor();
  assert.match(
    await ticket.locator(".handoff").innerText(),
    new RegExp(accountId),
  );
  await page.reload();
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  const pending = await page.evaluate(async () => {
    const { teamCache } = await import("/src/local/team-cache.ts");
    return (await teamCache.commands.toArray()).find(
      (c) => c.intent.kind === "reassign",
    );
  });
  await page.getByLabel("Event ID", { exact: true }).fill(pending.eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await ticket.getByRole("heading").waitFor();
  let retriedEnvelope;
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      retriedEnvelope = route.request().postDataJSON();
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await expect(
    ticket.getByRole("button", { name: "Claim ticket online" }),
  ).toBeEnabled();
  assert.deepEqual(retriedEnvelope, lostEnvelope);
  assert.match(await ticket.locator(".handoff").innerText(), /Unassigned/);
  await ticket.getByLabel("Assignee account ID").fill("invalid-account");
  await ticket
    .getByRole("button", { name: "Save assignment request", exact: true })
    .click();
  await ticket
    .getByRole("alert")
    .filter({ hasText: "Could not save the assignment" })
    .waitFor();
  assert.match(await ticket.locator(".handoff").innerText(), /Unassigned/);
  await ticket.getByLabel("Assignee account ID").fill(accountId);
  await ticket.getByLabel("Assignee account ID").press("Enter");
  await ticket
    .getByText("Assignment request saved", { exact: false })
    .waitFor();
  assert.match(await ticket.locator(".handoff").innerText(), /Unassigned/);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .getByText(`Confirmed owner: ${accountId}`, { exact: false })
    .waitFor();
  await expect(
    ticket.getByRole("button", { name: "Save waiting for part" }),
  ).toBeEnabled();
  console.log(
    "PASS: rendered coordinator unassignment survives lost response/reload with identical retry; reassignment confirms only after real database acceptance",
  );
  await ticket
    .getByRole("button", { name: "Save outcome: repaired", exact: true })
    .click();
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await ticket
    .getByText("Confirmed outcome: repaired", { exact: true })
    .waitFor();
  console.log(
    "PASS: rendered online claim, offline progress and explicit outcome confirm only through real database sync",
  );
}

export async function verifyWorkspaceConflict(page, accountId, eventId, apply) {
  const conflictTicket = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: /^Ticket 1/ }) });
  await conflictTicket
    .getByRole("button", { name: "Claim ticket online" })
    .click();
  await conflictTicket
    .getByText(`Confirmed owner: ${accountId}`, { exact: false })
    .waitFor();
  await conflictTicket
    .getByRole("button", { name: "Save waiting for part" })
    .click();
  await conflictTicket
    .getByText("This ticket has pending work", { exact: false })
    .waitFor();
  const queued = await page.evaluate(
    async ({ account, event }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return (
        await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .sortBy("ordinal")
      )[0];
    },
    { account: accountId, event: eventId },
  );
  const isolation = await page.evaluate(
    async ({ account, event, caseId }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      const { queueTeamIntent, readTeamWorkspace } =
        await import("/src/local/team-outbox.ts");
      const session = (await teamCache.control.get("active")).session;
      if (session.accountId !== account)
        throw new Error("Wrong fixture account");
      await queueTeamIntent(session, event, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "note",
        payload: { body: "Dependent context retained behind conflict" },
      });
      const unrelatedId = crypto.randomUUID();
      await queueTeamIntent(session, event, {
        commandId: crypto.randomUUID(),
        caseId: unrelatedId,
        kind: "create",
        payload: {
          category: "Radio",
          fault: "Independent ticket during conflict",
        },
      });
      await queueTeamIntent(session, event, {
        commandId: crypto.randomUUID(),
        caseId: unrelatedId,
        kind: "note",
        payload: { body: "Independent dependent note" },
      });
      return {
        unrelatedId,
        preserved: (await readTeamWorkspace(session, event)).pending.filter(
          (c) => c.intent.caseId === caseId,
        ),
      };
    },
    { account: accountId, event: eventId, caseId: queued.intent.caseId },
  );
  const attempts = [];
  const capture = (request) => {
    if (request.url().endsWith("/rpc/apply_repair_command"))
      attempts.push(request.postDataJSON());
  };
  const result = await apply({
    p_event_id: eventId,
    p_command_id: crypto.randomUUID(),
    p_case_id: queued.intent.caseId,
    p_base_version: queued.baseVersion,
    p_kind: "note",
    p_payload: { body: "Concurrent bench note" },
  });
  assert.equal(result.http, 200);
  assert.equal(result.data.status, "applied");
  page.on("request", capture);
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "ticket changed on the server" })
    .waitFor();
  await conflictTicket
    .getByText("Concurrent bench note", { exact: true })
    .waitFor();
  assert.match(
    await conflictTicket.locator(".handoff").innerText(),
    /in-progress/,
  );
  const preserved = await page.evaluate(
    async ({ account, event, caseId }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return (
        await teamCache.commands
          .where("[accountId+eventId]")
          .equals([account, event])
          .sortBy("ordinal")
      ).filter((c) => c.intent.caseId === caseId);
    },
    { account: accountId, event: eventId, caseId: queued.intent.caseId },
  );
  assert.deepEqual(preserved, isolation.preserved);
  const evidence = await page.evaluate(
    async ({ account, event, commandId }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      const { exportTeamRecovery } =
        await import("/src/local/team-recovery.ts");
      const session = (await teamCache.control.get("active")).session;
      const recovery = await exportTeamRecovery(session);
      return recovery.workspaces
        .find((w) => w.eventId === event)
        .deliveries.find(
          (d) => d.commandId === commandId && d.accountId === account,
        );
    },
    { account: accountId, event: eventId, commandId: queued.commandId },
  );
  assert.equal(evidence.base.version, queued.baseVersion);
  assert.deepEqual(evidence.conflict, result.data.case);
  assert.deepEqual(
    evidence.envelope,
    attempts.find((a) => a.p_command_id === queued.commandId),
  );

  assert.equal(
    attempts.filter((a) => a.p_case_id === queued.intent.caseId).length,
    1,
  );
  assert.equal(
    attempts.filter((a) => a.p_case_id === isolation.unrelatedId).length,
    2,
  );
  const unrelated = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: /^Ticket 4/ }) });
  await unrelated
    .getByText("Independent dependent note", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Sync queued changes" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "ticket changed on the server" })
    .waitFor();
  const retries = attempts.filter((a) => a.p_case_id === queued.intent.caseId);
  assert.equal(retries.length, 2);
  assert.deepEqual(retries[0], retries[1]);
  assert.equal(
    attempts.filter((a) => a.p_case_id === isolation.unrelatedId).length,
    2,
  );
  await page
    .getByText("Review device work awaiting confirmation", { exact: true })
    .click();
  await page.getByText("Resolve ticket 1", { exact: true }).click();
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({
      path: `/tmp/repairrelay-dec15-review-${width}.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  }
  const retry = page.getByRole("button", {
    name: "Retry saved request for confirmation",
    exact: true,
  });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Sync queued changes", exact: true }),
  ).toBeFocused();
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await page
    .getByRole("button", { name: "Sync queued changes", exact: true })
    .click();
  await page.getByRole("alert").filter({ hasText: "unavailable" }).waitFor();
  await page
    .getByRole("button", { name: "Sync queued changes", exact: true })
    .click();
  await conflictTicket
    .getByText("Dependent context retained behind conflict", { exact: true })
    .waitFor();
  const resolvedAttempts = attempts.filter(
    (a) => a.p_case_id === queued.intent.caseId,
  );
  assert.equal(resolvedAttempts.length, 5);
  assert.notEqual(resolvedAttempts[2].p_command_id, queued.commandId);
  assert.deepEqual(resolvedAttempts[2], resolvedAttempts[3]);
  assert.equal(resolvedAttempts[4].p_kind, "note");
  const history = await page.evaluate(
    async ({ account, event, commandId }) => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      return teamCache.deliveries.get([account, event, commandId]);
    },
    { account: accountId, event: eventId, commandId: queued.commandId },
  );
  assert.equal(history.resolution.command.commandId, queued.commandId);
  assert.equal(
    history.resolution.replacementId,
    resolvedAttempts[2].p_command_id,
  );
  console.log(
    "PASS: rendered conflict resolution retains history/notes; fresh retry survives a real committed lost response; keyboard focus and axe pass",
  );
  page.off("request", capture);
  console.log(
    "PASS: conflict preserves frozen intent and dependent notes; unrelated intake/note sync once; retry uses identical bytes",
  );
}

export async function verifyWorkspaceReconnect(page, context) {
  const attempts = [];
  const capture = (request) => {
    if (request.url().endsWith("/rpc/apply_repair_command"))
      attempts.push(request.postDataJSON());
  };
  let release;
  let started;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const firstRequest = new Promise((resolve) => {
    started = resolve;
  });
  await page.route(
    "**/rpc/apply_repair_command",
    async (route) => {
      started();
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  page.on("request", capture);
  await context.setOffline(false);
  await Promise.race([
    firstRequest,
    delay(10000).then(() => {
      throw new Error("Reconnect did not send queued work");
    }),
  ]);
  const competingTab = await context.newPage();
  try {
    await competingTab.goto(new URL("/demo", page.url()).href);
    const blocked = await competingTab.evaluate(async () => {
      const { teamCache } = await import("/src/local/team-cache.ts");
      const { syncTeamEvent } = await import("/src/sync/team-sync.ts");
      const session = (await teamCache.control.get("active")).session;
      const [lease] = await teamCache.leases.toArray();
      let calls = 0;
      try {
        await syncTeamEvent(session, lease.eventId, {
          accountId: session.accountId,
          apply: async () => {
            calls++;
          },
          pull: async () => {
            calls++;
          },
        });
        return { calls, rejected: false };
      } catch (error) {
        return { calls, rejected: error.message.includes("Another tab") };
      }
    });
    assert.deepEqual(blocked, { calls: 0, rejected: true });
  } finally {
    await competingTab.close();
  }
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("online"));
  });
  assert.equal(
    await page
      .getByRole("button", { name: "Sync queued changes" })
      .isDisabled(),
    true,
  );
  assert.equal(attempts.length, 1);
  release();
  await page.getByText("Sync pass finished.", { exact: false }).waitFor();
  page.off("request", capture);
  assert.equal(attempts.length, 3);
  assert.equal(new Set(attempts.map((a) => a.p_command_id)).size, 3);
  console.log(
    "PASS: foreground reconnect sends pending chains without a click; repeated hints and a second tab cannot overlap the real database pass",
  );
}
