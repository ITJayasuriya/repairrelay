import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("device work starts reading frozen evidence on first opening and retains review and form state", async ({
  page,
  browserName,
}, testInfo) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const react = "/node_modules/.vite/deps/react.js",
      dom = "/node_modules/.vite/deps/react-dom_client.js",
      workspace = "/src/team/TeamWorkspace.tsx",
      cache = "/src/local/team-cache.ts",
      outbox = "/src/local/team-outbox.ts",
      delivery = "/src/local/team-delivery.ts",
      auth = "/src/api/team-auth.ts";
    const { createElement }: typeof import("react") = (await import(react))
      .default;
    const { createRoot }: typeof import("react-dom/client") = (
      await import(dom)
    ).default;
    const { TeamWorkspace }: typeof import("../src/team/TeamWorkspace") =
      await import(workspace);
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cache);
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(outbox);
    const { prepareTeamDelivery }: typeof import("../src/local/team-delivery") =
      await import(delivery);
    const { createTeamAuth }: typeof import("../src/api/team-auth") =
      await import(auth);
    const session = (await activateTeamAccount(crypto.randomUUID()))!,
      eventId = crypto.randomUUID(),
      caseId = crypto.randomUUID(),
      draftId = crypto.randomUUID();
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [
        {
          id: caseId,
          event_id: eventId,
          ticket_no: 1,
          category: "Other",
          fault: "Synthetic fault",
          assigned_to: session.accountId,
          status: "in-progress",
          outcome: null,
          version: 1,
          archived_at: null,
        },
      ],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic device work",
        event_date: "2027-01-01",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 2,
        created_at: new Date().toISOString(),
      },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "status",
      payload: { status: "waiting-for-part" },
    });
    const envelope = (await prepareTeamDelivery(session, eventId))!;
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId,
      kind: "note",
      payload: { body: "Retain dependent context" },
    });
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: draftId,
      kind: "create",
      payload: { category: "Other", fault: "Synthetic provisional intake" },
    });
    document.body.innerHTML =
      '<main><h1>Synthetic repair bench</h1><div id="workspace"></div></main>';
    document.body.dataset.deliveryReads = "0";
    teamCache.deliveries.hook("reading", (row) => {
      document.body.dataset.deliveryReads = String(
        Number(document.body.dataset.deliveryReads) + 1,
      );
      return row;
    });
    const owner = createTeamAuth({
      url: "https://example.supabase.co",
      publishableKey: "public-test",
    });
    createRoot(document.getElementById("workspace")!).render(
      createElement(TeamWorkspace, { owner, session }),
    );
    return { session, eventId, caseId, envelope };
  });
  await page
    .getByRole("button", {
      name: "Open saved event Synthetic device work",
      exact: true,
    })
    .click();
  const summary = page.getByText("Review device work awaiting confirmation", {
    exact: true,
  });
  await expect(summary).toBeVisible();
  await expect(
    page.getByText("3 queued changes on this device", { exact: false }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const path = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(path);
    await teamCache.transaction("rw", teamCache.deliveries, async () => {});
  });
  expect(await page.locator("body").getAttribute("data-delivery-reads")).toBe(
    "0",
  );
  await summary.focus();
  await page.keyboard.press("Enter");
  const panel = summary.locator("..");
  await expect(panel.getByText("Retain dependent context")).toBeVisible();
  const draft = panel.getByLabel("Handoff note", { exact: true });
  await draft.fill("Keep this unsubmitted draft across collapse");
  await summary.click();
  await page.evaluate(async ({ session, eventId, caseId, envelope }) => {
    const cache = "/src/local/team-cache.ts",
      delivery = "/src/local/team-delivery.ts";
    const {
      teamCache,
      cacheTeamPage,
    }: typeof import("../src/local/team-cache") = await import(cache);
    const { recordTeamConflict }: typeof import("../src/local/team-delivery") =
      await import(delivery);
    const row = (await teamCache.events.get([session.accountId, eventId]))!;
    const repair = { ...row.snapshot.cases[0]!, version: 2 };
    await recordTeamConflict(session, envelope, repair);
    await cacheTeamPage(session, eventId, 0, {
      cursor: 1,
      changes: [
        {
          seq: 1,
          case_id: caseId,
          kind: "note",
          data: {
            status: "applied",
            seq: 1,
            case: repair,
            note: {
              id: crypto.randomUUID(),
              event_id: eventId,
              case_id: caseId,
              author_id: session.accountId,
              body: "Synthetic other-device context",
              created_at: new Date().toISOString(),
            },
          },
        },
      ],
    });
  }, fixture);
  await summary.click();
  await expect(draft).toHaveValue(
    "Keep this unsubmitted draft across collapse",
  );
  await panel.getByText("Resolve ticket 1", { exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "Retry saved request for confirmation" }),
  ).toBeEnabled();
  await expect(panel.getByText("Before your request")).toBeVisible();
  await expect(panel.getByText("Confirmed now")).toBeVisible();
  await expect(
    panel.getByText("Retain dependent context", { exact: true }),
  ).toHaveCount(2);
  if (browserName === "chromium")
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`device-work-${width}.png`),
      fullPage: true,
    });
  }
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(path);
    await activateTeamAccount(crypto.randomUUID());
  });
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "Account or device storage changed. Confirm your sign-in again. Work is retained.",
    }),
  ).toBeVisible();
  await expect(summary).toHaveCount(0);
});
