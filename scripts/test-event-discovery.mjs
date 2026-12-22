import assert from "node:assert/strict";

export async function verifyEventDiscovery(
  pages,
  local,
  actors,
  token,
  eventId,
  rpc,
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
  assert.equal(
    (
      await rpc(0, "set_event_member", {
        p_event_id: eventId,
        p_user_id: actors[1],
        p_expected_version: 0,
        p_role: "repairer",
      })
    ).http,
    200,
  );
  assert.equal((await list(1)).includes(eventId), true);
  assert.equal(
    (
      await rpc(0, "set_event_member", {
        p_event_id: eventId,
        p_user_id: actors[1],
        p_expected_version: 1,
        p_role: null,
      })
    ).http,
    200,
  );
  assert.equal((await list(1)).includes(eventId), false);
  console.log(
    "PASS: durable organiser event creation retries a real committed lost response after reload; discovery enforces membership/revocation, outsider isolation and keyset boundary",
  );
}
