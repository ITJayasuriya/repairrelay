import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function verifyWorkspaceMembership(page, eventId, userId, rpc) {
  const roster = page.getByRole("region", {
    name: "Event members",
    exact: true,
  });
  const editor = page.getByRole("region", {
    name: "Manage exact account access",
  });
  const read = async () => {
    const response = await rpc(0, "read_event_members", {
      p_event_id: eventId,
    });
    assert.equal(response.http, 200);
    return response.data;
  };
  const change = (expectedVersion, role) =>
    rpc(0, "set_event_member", {
      p_event_id: eventId,
      p_user_id: userId,
      p_expected_version: expectedVersion,
      p_role: role,
    });
  const save = async (role) => {
    await roster.getByRole("button", { name: "Refresh event members" }).click();
    await editor.getByLabel("Volunteer account ID").fill(userId);
    await editor.getByLabel("Requested event access").selectOption(role);
    await editor.getByRole("button", { name: "Save member request" }).click();
    await expect(
      editor.getByRole("heading", {
        name: "Member change awaiting confirmation",
      }),
    ).toBeVisible();
  };
  const bodies = [];
  const capture = (request) => {
    if (request.url().endsWith("/rpc/set_event_member"))
      bodies.push(request.postData());
  };
  const before = await read();
  await save("repairer");
  page.on("request", capture);
  await page.route(
    "**/rpc/set_event_member",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("unavailable");
  await page.reload();
  await page.getByRole("button", { name: "Confirm existing sign-in" }).click();
  await page.getByLabel("Event ID", { exact: true }).fill(eventId);
  await page
    .getByRole("button", { name: "Download event", exact: true })
    .click();
  await page.getByText("Review event members", { exact: true }).click();
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(
    editor.getByRole("heading", { name: "Member change confirmed by server" }),
  ).toBeVisible();
  page.off("request", capture);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  const added = await read();
  assert.equal(
    added.event.membership_version,
    before.event.membership_version + 1,
  );
  assert.equal(
    added.members.find((m) => m.user_id === userId)?.role,
    "repairer",
  );

  // Another owner session changes the role while this device holds an old edit.
  await save("remove");
  const changed = await change(added.event.membership_version, "coordinator");
  assert.equal(changed.http, 200);
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("rejected");
  await roster.getByRole("button", { name: "Refresh event members" }).click();
  const stop = editor.getByRole("button", {
    name: "Keep reviewed request and stop retrying",
  });
  await expect(stop).toBeVisible();
  await editor.getByRole("checkbox").check();
  await stop.click();
  await expect(
    editor.getByRole("heading", { name: "Manage exact account access" }),
  ).toBeFocused();
  const reviewed = await page.evaluate(async () => {
    const { teamCache } = await import("/src/local/team-cache.ts");
    const { exportTeamRecovery } = await import("/src/local/team-recovery.ts");
    return (
      await exportTeamRecovery((await teamCache.control.get("active")).session)
    ).membershipReviews;
  });
  const original = reviewed.find((row) => row.eventId === eventId);
  assert.equal(original.input.userId, userId);
  assert.equal(original.input.role, null);
  assert.equal(original.input.expectedVersion, added.event.membership_version);
  assert.equal(original.reviewedVersion, changed.data);
  assert.equal(
    (await read()).members.find((m) => m.user_id === userId)?.role,
    "coordinator",
  );
  await save("remove");
  await editor
    .getByRole("button", { name: "Retry saved member request" })
    .click();
  await expect(
    editor.getByRole("heading", { name: "Member change confirmed by server" }),
  ).toBeVisible();
  assert.equal(
    (await read()).members.some((m) => m.user_id === userId),
    false,
  );
  console.log(
    "PASS: rendered member controls retry a real committed lost response byte-identically after reload, preserve stale intent in recovery and explicitly remove membership",
  );
}
