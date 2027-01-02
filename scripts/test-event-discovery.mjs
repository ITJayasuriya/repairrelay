import assert from "node:assert/strict";

export async function verifyEventDiscovery(
  pages,
  local,
  actors,
  token,
  eventId,
) {
  const connection = (index) => ({
    config: { url: local.API_URL, publishableKey: local.ANON_KEY },
    account: actors[index],
    access: token(actors[index]),
    eventId,
  });
  const create = (page) =>
    page.evaluate(async ({ config, account, access, eventId }) => {
      const { createTeamTransport } =
        await import("/src/api/team-transport.ts");
      const transport = await createTeamTransport(config, account, access);
      try {
        const { activateTeamAccount } =
          await import("/src/local/team-cache.ts");
        const { queueEventCreation, deliverEventCreation } =
          await import("/src/local/team-event-creation.ts");
        const session = await activateTeamAccount(account);
        await queueEventCreation(session, {
          id: eventId,
          title: " Synthetic discovery ",
          eventDate: "2026-12-22",
          timezone: "Asia/Colombo",
        });
        const event = await deliverEventCreation(session, transport);
        return { id: event.id, title: event.title, owner: event.owner_id };
      } catch (error) {
        return { reason: error.reason };
      }
    }, connection(0));
  const list = (index, after) =>
    pages[index].evaluate(
      async ({ config, account, access, after }) => {
        const { createTeamTransport } =
          await import("/src/api/team-transport.ts");
        const transport = await createTeamTransport(config, account, access);
        return (await transport.listEvents(after)).map((e) => e.id);
      },
      { ...connection(index), after },
    );

  // Commit the actual local RPC, then lose only its response to the browser.
  await pages[0].route(
    "**/rpc/create_event",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.deepEqual(await create(pages[0]), { reason: "unavailable" });
  await pages[0].reload();
  assert.deepEqual(await create(pages[0]), {
    id: eventId,
    title: "Synthetic discovery",
    owner: actors[0],
  });
  assert.equal((await list(0)).filter((id) => id === eventId).length, 1);
  assert.equal((await list(2)).includes(eventId), false);
  assert.equal((await list(0, eventId)).includes(eventId), false);
  const memberRequest = (index, method, input) =>
    pages[index].evaluate(
      async ({ config, account, access, method, input }) => {
        const { createTeamTransport } =
          await import("/src/api/team-transport.ts");
        const transport = await createTeamTransport(config, account, access);
        try {
          return {
            value:
              method === "read"
                ? await transport.readMembers(input.eventId, input.after)
                : await transport.setMember(input),
          };
        } catch (error) {
          return { reason: error.reason };
        }
      },
      { ...connection(index), method, input },
    );
  const read = (index, after) =>
    memberRequest(index, "read", { eventId, after });
  const change = (index, expectedVersion, role) =>
    memberRequest(index, "set", {
      eventId,
      userId: actors[1],
      expectedVersion,
      role,
    });
  const durableMember = () =>
    pages[0].evaluate(
      async ({ config, account, access, eventId, userId }) => {
        const { createTeamTransport } =
          await import("/src/api/team-transport.ts");
        const { activateTeamAccount } =
          await import("/src/local/team-cache.ts");
        const { readMembership, queueMembership, deliverMembership } =
          await import("/src/local/team-membership.ts");
        const session = await activateTeamAccount(account);
        const transport = await createTeamTransport(config, account, access);
        if (!(await readMembership(session, eventId)))
          await queueMembership(session, crypto.randomUUID(), {
            eventId,
            userId,
            expectedVersion: 0,
            role: "repairer",
          });
        try {
          return {
            value: await deliverMembership(session, eventId, transport),
          };
        } catch (error) {
          return { reason: error.reason };
        }
      },
      { ...connection(0), userId: actors[1] },
    );
  const membershipBytes = [];
  pages[0].on("request", (request) => {
    if (request.url().endsWith("/rpc/set_event_member"))
      membershipBytes.push(request.postData());
  });
  assert.equal((await read(0)).value.event.membership_version, 0);
  assert.deepEqual(await read(2), { reason: "permission" });
  await pages[0].route(
    "**/rpc/set_event_member",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  assert.deepEqual(await durableMember(), { reason: "unavailable" });
  await pages[0].reload();
  assert.deepEqual(await durableMember(), { value: 1 });
  assert.equal(membershipBytes.length, 2);
  assert.equal(membershipBytes[0], membershipBytes[1]);
  const roster = (await read(1)).value;
  assert.equal(roster.event.membership_version, 1);
  assert.deepEqual(roster.members, [
    { event_id: eventId, user_id: actors[1], role: "repairer" },
  ]);
  assert.deepEqual((await read(0, actors[1])).value.members, []);
  assert.equal((await list(1)).includes(eventId), true);
  assert.deepEqual(await change(1, 1, "coordinator"), { reason: "permission" });
  assert.deepEqual(await change(0, 1, "coordinator"), { value: 2 });
  assert.deepEqual(await change(0, 1, null), { reason: "rejected" });
  assert.equal((await read(0)).value.members[0].role, "coordinator");
  assert.deepEqual(await change(0, 2, null), { value: 3 });
  assert.deepEqual(await read(1), { reason: "permission" });
  assert.equal((await list(1)).includes(eventId), false);
  assert.deepEqual((await read(0)).value.members, []);
  console.log(
    "PASS: durable membership preserves committed lost-response retry with identical bytes after reload; roster/version, keyset, stale edits, owner-only changes and revoked/outsider isolation verified",
  );
  console.log(
    "PASS: durable organiser event creation retries a real committed lost response after reload; discovery enforces membership/revocation, outsider isolation and keyset boundary",
  );
}
