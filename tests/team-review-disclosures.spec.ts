import { expect, test } from "@playwright/test";

test("event review disclosures defer snapshot reads and retain live safety checks after opening", async ({
  page,
}) => {
  await page.goto("/demo");
  const fixture = await page.evaluate(async () => {
    const react = "/node_modules/.vite/deps/react.js",
      dom = "/node_modules/.vite/deps/react-dom_client.js",
      close = "/src/team/TeamEventClose.tsx",
      retention = "/src/team/TeamEventRetention.tsx",
      cache = "/src/local/team-cache.ts",
      auth = "/src/api/team-auth.ts";
    const { createElement, Fragment }: typeof import("react") = (
      await import(react)
    ).default;
    const { createRoot }: typeof import("react-dom/client") = (
      await import(dom)
    ).default;
    const { TeamEventClose }: typeof import("../src/team/TeamEventClose") =
      await import(close);
    const {
      TeamEventRetention,
    }: typeof import("../src/team/TeamEventRetention") = await import(
      retention
    );
    const {
      teamCache,
      activateTeamAccount,
      cacheTeamBootstrap,
    }: typeof import("../src/local/team-cache") = await import(cache);
    const { createTeamAuth }: typeof import("../src/api/team-auth") =
      await import(auth);
    const session = (await activateTeamAccount(crypto.randomUUID()))!,
      eventId = crypto.randomUUID();
    await cacheTeamBootstrap(session, eventId, {
      schema_version: 1,
      role: "owner",
      cursor: 0,
      cases: [],
      notes: [],
      event: {
        id: eventId,
        owner_id: session.accountId,
        title: "Synthetic disclosure bench",
        event_date: "2027-01-01",
        timezone: "UTC",
        status: "open",
        membership_version: 0,
        change_seq: 0,
        next_ticket_no: 1,
        created_at: new Date().toISOString(),
      },
    });
    document.body.innerHTML =
      '<main><h1>Synthetic review bench</h1><div id="reviews"></div></main>';
    document.body.dataset.snapshotReads = "0";
    teamCache.events.hook("reading", (row) => {
      document.body.dataset.snapshotReads = String(
        Number(document.body.dataset.snapshotReads) + 1,
      );
      return row;
    });
    const owner = createTeamAuth({
      url: "https://example.supabase.co",
      publishableKey: "public-test",
    });
    const props = { owner, session, eventId, disabled: false };
    createRoot(document.getElementById("reviews")!).render(
      createElement(
        Fragment,
        null,
        createElement(TeamEventClose, props),
        createElement(TeamEventRetention, props),
      ),
    );
    return { session, eventId };
  });
  const close = page.getByText("Close this repair event", { exact: true });
  const retention = page.getByText("Event deletion and device copies", {
    exact: true,
  });
  await expect(close).toBeVisible();
  await expect(retention).toBeVisible();
  // Flush mount effects, then wait behind any snapshot reads already requested.
  await page.evaluate(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const path = "/src/local/team-cache.ts";
    const { teamCache }: typeof import("../src/local/team-cache") =
      await import(path);
    await teamCache.transaction("rw", teamCache.events, async () => {});
  });
  expect(await page.locator("body").getAttribute("data-snapshot-reads")).toBe(
    "0",
  );
  await close.focus();
  await page.keyboard.press("Enter");
  const closePanel = page.getByRole("region", {
    name: "Finish the shared repair bench",
  });
  await expect(
    closePanel.getByText("0 queued case changes", { exact: false }),
  ).toBeVisible();
  await page.evaluate(async ({ session, eventId }) => {
    const path = "/src/local/team-outbox.ts";
    const { queueTeamIntent }: typeof import("../src/local/team-outbox") =
      await import(path);
    await queueTeamIntent(session, eventId, {
      commandId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      kind: "create",
      payload: { category: "Other", fault: "Synthetic pending intake" },
    });
  }, fixture);
  await expect(
    closePanel.getByText("1 queued case change", { exact: false }),
  ).toBeVisible();
  await close.click();
  await close.click();
  await expect(
    closePanel.getByText("1 queued case change", { exact: false }),
  ).toBeVisible();
  await retention.focus();
  await page.keyboard.press("Enter");
  const retentionPanel = page.getByRole("region", {
    name: "Keep only the copies you need",
  });
  await expect(
    retentionPanel.getByText("1 queued case changes", { exact: false }),
  ).toBeVisible();
  await expect(
    retentionPanel.getByRole("button", { name: "Clear this device copy" }),
  ).toBeDisabled();
  await page.evaluate(async () => {
    const path = "/src/local/team-cache.ts";
    const { activateTeamAccount }: typeof import("../src/local/team-cache") =
      await import(path);
    await activateTeamAccount(crypto.randomUUID());
  });
  await expect(closePanel.getByRole("alert")).toContainText(
    "Account or device storage changed",
  );
  await expect(
    retentionPanel.getByRole("button", { name: "Clear this device copy" }),
  ).toBeDisabled();
});
