import { afterEach, expect, test, vi } from "vitest";
import { createTeamTransport } from "./team-transport";
import { parseEventList } from "./team-events";

const account = "10000000-0000-4000-8000-000000000001";
const eventId = "20000000-0000-4000-8000-000000000001";
const config = { url: "https://example.supabase.co", publishableKey: "public" };
const input = {
  id: eventId,
  title: " Bench ",
  eventDate: "2026-12-22",
  timezone: "UTC",
};
const event = {
  id: eventId,
  owner_id: account,
  title: "Bench",
  event_date: input.eventDate,
  timezone: "UTC",
  status: "open",
  membership_version: 0,
  change_seq: 0,
  next_ticket_no: 1,
  created_at: "2026-12-22T00:00:00Z",
};
afterEach(() => vi.unstubAllGlobals());

test("event discovery validates page ordering, identity uniqueness, bounds and schema", () => {
  expect(parseEventList([event])).toEqual([event]);
  expect(parseEventList([], eventId)).toEqual([]);
  for (const page of [
    [event, event],
    [{ ...event, owner_id: "bad" }],
    Array(51).fill(event),
  ])
    expect(() => parseEventList(page)).toThrow();
  expect(() => parseEventList([event], eventId)).toThrow();
  expect(() =>
    parseEventList([event], "30000000-0000-4000-8000-000000000001"),
  ).toThrow();
});

test("discovery uses bounded UUID keyset reads and rejects query injection before dispatch", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockResolvedValue(Response.json([event]));
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  expect(await transport.listEvents(account)).toEqual([event]);
  expect(fetcher.mock.calls[2]![0]).toBe(
    `${config.url}/rest/v1/events?select=*&order=id.asc&limit=50&id=gt.${account}`,
  );
  await expect(transport.listEvents("x&owner_id=eq.anyone")).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("creation preserves caller identity and normalized payload across lost response retry", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockRejectedValueOnce(new TypeError("network"))
    .mockResolvedValue(Response.json(event));
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  await expect(transport.createEvent(input)).rejects.toMatchObject({
    reason: "unavailable",
  });
  expect(await transport.createEvent(input)).toEqual(event);
  expect(fetcher.mock.calls[2]![1].body).toBe(fetcher.mock.calls[3]![1].body);
  expect(JSON.parse(fetcher.mock.calls[3]![1].body)).toEqual({
    p_event_id: eventId,
    p_title: "Bench",
    p_event_date: input.eventDate,
    p_timezone: "UTC",
  });
  for (const patch of [
    { id: "bad" },
    { title: " " },
    { eventDate: "2026-02-30" },
    { timezone: "" },
    { timezone: "not/a-timezone" },
  ])
    await expect(
      transport.createEvent({ ...input, ...patch }),
    ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("creation rejects mismatched server identity, owner and event fields", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    );
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  for (const patch of [
    { id: account },
    { owner_id: eventId },
    { title: "Wrong" },
    { event_date: "2026-12-21" },
    { timezone: "Asia/Tokyo" },
  ]) {
    fetcher.mockResolvedValueOnce(Response.json({ ...event, ...patch }));
    await expect(transport.createEvent(input)).rejects.toThrow(
      "Inconsistent created event",
    );
  }
});
