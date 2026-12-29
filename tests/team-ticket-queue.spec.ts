import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("500-ticket queue filters confirmed ownership/status, pages ten at a time and preserves local work", async ({
  page,
  browserName,
}, testInfo) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const reactUrl = "/node_modules/.vite/deps/react.js",
      rootUrl = "/node_modules/.vite/deps/react-dom_client.js",
      ticketUrl = "/src/team/TeamTickets.tsx",
      cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts",
      dexieUrl = "/node_modules/.vite/deps/dexie.js";
    const { createElement }: typeof import("react") = (await import(reactUrl))
      .default;
    const { createRoot }: typeof import("react-dom/client") = (
      await import(rootUrl)
    ).default;
    const { TeamTickets }: typeof import("../src/team/TeamTickets") =
      await import(ticketUrl);
    const {
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cacheUrl);
    const { readTeamWorkspace }: typeof import("../src/local/team-outbox") =
      await import(outboxUrl);
    const { liveQuery }: typeof import("dexie") = await import(dexieUrl);
    const accountId = crypto.randomUUID(),
      other = crypto.randomUUID(),
      eventId = crypto.randomUUID();
    const session = (await activateTeamAccount(accountId))!;
    const statuses = [
      "queued",
      "in-progress",
      "waiting-for-part",
      "completed",
      "unrepairable",
    ] as const;
    const cases = Array.from({ length: 500 }, (_, i) => ({
      id: crypto.randomUUID(),
      event_id: eventId,
      ticket_no: i + 1,
      category: "Electronics",
      fault: `Synthetic queue fault ${i + 1}`,
      assigned_to: i % 3 === 0 ? null : i % 3 === 1 ? accountId : other,
      status: statuses[i % 5]!,
      outcome: i % 5 === 3 ? "repaired" : i % 5 === 4 ? "end-of-life" : null,
      version: 1,
      archived_at: null,
    }));
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      event: {
        id: eventId,
        owner_id: accountId,
        title: "Synthetic queue event",
        event_date: "2026-12-28",
        timezone: "Asia/Colombo",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 501,
        created_at: new Date().toISOString(),
      },
      cases,
      notes: cases.flatMap((repair) =>
        Array.from({ length: 10 }, (_, i) => ({
          id: crypto.randomUUID(),
          event_id: eventId,
          case_id: repair.id,
          author_id: accountId,
          body: `Synthetic note ${repair.ticket_no}/${i}`,
          created_at: new Date().toISOString(),
        })),
      ),
    });
    document.body.innerHTML =
      '<main><h1>Synthetic repair event</h1><h2>Repair bench</h2><div id="queue-fixture"></div></main>';
    const root = createRoot(document.getElementById("queue-fixture")!);
    liveQuery(() => readTeamWorkspace(session, eventId)).subscribe(
      (workspace) =>
        root.render(
          createElement(TeamTickets, {
            session,
            eventId,
            snapshot: workspace.snapshot,
            pending: workspace.pending,
            queueReceivedAt: workspace.confirmation.queueReceivedAt,
            disabled: false,
            claim: async () => {
              throw new Error("Claims need the real server journey");
            },
          }),
        ),
    );
    return { accountId, eventId };
  });
  const queue = page.getByRole("region", {
    name: "Confirmed tickets",
    exact: true,
  });
  const tickets = queue.getByRole("heading", { name: /^Ticket \d/ });
  await expect(tickets).toHaveCount(10);
  await expect(queue.getByRole("status").first()).toHaveText(
    "Showing 1–10 of 500 matching confirmed tickets.",
  );
  await expect(
    queue.getByText("Synthetic note 500/0", { exact: true }),
  ).toHaveCount(0);
  expect(await queue.locator("*").count()).toBeLessThan(1200);
  await queue
    .getByRole("button", { name: "Next tickets", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    queue.getByRole("button", { name: "Next tickets", exact: true }),
  ).toBeFocused();
  await expect(
    queue.getByRole("heading", {
      name: "Ticket 11 · Electronics",
      exact: true,
    }),
  ).toBeVisible();
  await queue.getByLabel("Ticket assignment").selectOption("mine");
  await expect(queue.getByRole("status").first()).toHaveText(
    "Showing 1–10 of 167 matching confirmed tickets.",
  );
  const mine = queue.getByRole("listitem").filter({
    has: page.getByRole("heading", {
      name: "Ticket 2 · Electronics",
      exact: true,
    }),
  });
  await mine
    .getByLabel("Handoff note", { exact: true })
    .fill("Keep this unsaved handoff");
  page.once("dialog", (dialog) => dialog.dismiss());
  await queue.getByLabel("Ticket assignment").selectOption("unassigned");
  await expect(queue.getByLabel("Ticket assignment")).toHaveValue("mine");
  await expect(mine.getByLabel("Handoff note", { exact: true })).toHaveValue(
    "Keep this unsaved handoff",
  );
  await mine
    .getByRole("button", { name: "Save pending note", exact: true })
    .click();
  await expect(
    mine.getByText("Saved on this device. Awaiting server confirmation.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.evaluate(async ({ accountId, eventId }) => {
    const cacheUrl = "/src/local/team-cache.ts",
      outboxUrl = "/src/local/team-outbox.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(cacheUrl);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outboxUrl);
    const session = (await teamCache.control.get("active"))!.session!;
    const snapshot = (await teamCache.events.get([accountId, eventId]))!
      .snapshot;
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: snapshot.cases.find((c) => c.ticket_no === 8)!.id,
      kind: "reassign",
      payload: {
        assigned_to: snapshot.cases.find((c) => c.ticket_no === 3)!.assigned_to,
      },
    });
  }, fixture);
  const pendingAssignment = queue.getByRole("listitem").filter({
    has: page.getByRole("heading", {
      name: "Ticket 8 · Electronics",
      exact: true,
    }),
  });
  await expect(pendingAssignment.locator(".handoff")).toContainText(
    `Confirmed owner: ${fixture.accountId}`,
  );
  await expect(
    pendingAssignment.getByText("This ticket has pending work.", {
      exact: false,
    }),
  ).toBeVisible();
  await queue.getByLabel("Ticket status").selectOption("queued");
  await expect(
    queue.getByRole("heading", {
      name: "Ticket 11 · Electronics",
      exact: true,
    }),
  ).toBeVisible();
  await expect(queue.getByRole("status").first()).toHaveText(
    "Showing 1–10 of 33 matching confirmed tickets.",
  );
  await queue.getByLabel("Ticket assignment").selectOption("unassigned");
  await queue.getByLabel("Ticket status").selectOption("in-progress");
  await expect(
    queue.getByRole("heading", { name: "Ticket 7 · Electronics", exact: true }),
  ).toBeVisible();
  await expect(queue.locator(".handoff").first()).toContainText(
    "in-progress · Confirmed owner: Unassigned",
  );
  await queue.getByLabel("Ticket assignment").selectOption("assigned");
  await queue.getByLabel("Ticket status").selectOption("completed");
  await expect(
    queue.getByRole("heading", { name: "Ticket 9 · Electronics", exact: true }),
  ).toBeVisible();
  const kept = await page.evaluate(async ({ eventId }) => {
    const url = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(url);
    return {
      pending: await teamCache.commands.toArray(),
      cases: (await teamCache.events.toArray()).find(
        (e) => e.eventId === eventId,
      )!.snapshot.cases.length,
    };
  }, fixture);
  expect(kept.pending).toHaveLength(2);
  expect(
    kept.pending.find((command) => command.intent.kind === "note")?.intent,
  ).toMatchObject({
    kind: "note",
    payload: { body: "Keep this unsaved handoff" },
  });
  expect(kept.cases).toBe(500);
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await queue
        .getByLabel("Ticket assignment")
        .evaluate((el) => getComputedStyle(el).fontSize),
    ).toBe("16px");
    await page.screenshot({
      path: testInfo.outputPath(`queue-controls-${width}.png`),
    });
    await page.screenshot({
      path: testInfo.outputPath(`filtered-queue-${width}.png`),
      fullPage: true,
    });
  }
  await queue
    .getByRole("button", { name: "Next tickets", exact: true })
    .click();
  await page.evaluate(async ({ accountId, eventId }) => {
    const url = "/src/local/team-cache.ts";
    const {
      teamCache,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(url);
    const session = (await teamCache.control.get("active"))!.session!;
    const row = (await teamCache.events.get([accountId, eventId]))!;
    row.snapshot.cases = row.snapshot.cases.filter(
      (repair) => repair.ticket_no === 1,
    );
    row.snapshot.notes = row.snapshot.notes.filter(
      (note) => note.case_id === row.snapshot.cases[0]!.id,
    );
    row.snapshot.cursor = row.snapshot.event.change_seq = 1;
    await cacheTeamBootstrap(session, eventId, row.snapshot);
  }, fixture);
  await expect(
    queue.getByText("No confirmed tickets match these filters.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    queue.getByRole("button", { name: "Previous tickets", exact: true }),
  ).toBeDisabled();
  await expect(
    queue.getByRole("button", { name: "Next tickets", exact: true }),
  ).toBeDisabled();
  await queue.getByLabel("Ticket assignment").selectOption("all");
  await queue.getByLabel("Ticket status").selectOption("all");
  await expect(
    queue.getByRole("heading", { name: "Ticket 1 · Electronics", exact: true }),
  ).toBeVisible();
});
