import { afterEach, expect, test, vi } from "vitest";
import { parseTeamRoster } from "./team-members";
import { createTeamTransport } from "./team-transport";

const account = "10000000-0000-4000-8000-000000000001";
const eventId = "20000000-0000-4000-8000-000000000001";
const memberId = "30000000-0000-4000-8000-000000000001";
const config = { url: "https://example.supabase.co", publishableKey: "public" };
const event = {
  id: eventId,
  owner_id: account,
  title: "Bench",
  event_date: "2026-12-24",
  timezone: "UTC",
  status: "open",
  membership_version: 1,
  change_seq: 0,
  next_ticket_no: 1,
  created_at: "2026-12-24T00:00:00Z",
};
const member = { event_id: eventId, user_id: memberId, role: "repairer" };
const roster = { event, members: [member] };
afterEach(() => vi.unstubAllGlobals());

test("roster validates event scope, roles, keyset ordering and page bounds", () => {
  expect(parseTeamRoster(roster, eventId)).toEqual(roster);
  for (const members of [
    [member, member],
    [{ ...member, event_id: account }],
    [{ ...member, user_id: account }],
    [{ ...member, role: "owner" }],
    Array(51).fill(member),
  ])
    expect(() => parseTeamRoster({ event, members }, eventId)).toThrow();
  expect(() => parseTeamRoster(roster, account)).toThrow();
  expect(() => parseTeamRoster(roster, eventId, memberId)).toThrow();
});

test("member transport validates before sending and preserves exact lost-response retry", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockResolvedValueOnce(Response.json(roster))
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValueOnce(Response.json(1));
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  expect(await transport.readMembers(eventId)).toEqual(roster);
  expect(JSON.parse(fetcher.mock.calls[2]![1].body)).toEqual({
    p_event_id: eventId,
    p_after: null,
  });
  const input = {
    eventId,
    userId: memberId,
    expectedVersion: 0,
    role: "repairer" as const,
  };
  await expect(transport.setMember(input)).rejects.toMatchObject({
    reason: "unavailable",
  });
  expect(await transport.setMember(input)).toBe(1);
  expect(fetcher.mock.calls[3]![1].body).toBe(fetcher.mock.calls[4]![1].body);
  expect(JSON.parse(fetcher.mock.calls[4]![1].body)).toEqual({
    p_event_id: eventId,
    p_user_id: memberId,
    p_expected_version: 0,
    p_role: "repairer",
  });
  await expect(transport.readMembers("bad")).rejects.toThrow();
  await expect(transport.readMembers(eventId, "bad")).rejects.toThrow();
  for (const patch of [
    { userId: "bad" },
    { expectedVersion: -1 },
    { expectedVersion: 1.5 },
    { role: "owner" },
  ])
    await expect(
      transport.setMember({ ...input, ...patch } as typeof input),
    ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(5);
});

test("member receipt rejects invalid or regressed versions and retains transport failure types", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    );
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  const input = { eventId, userId: memberId, expectedVersion: 2, role: null };
  for (const receipt of [1, -1, 1.5, "3", Number.MAX_SAFE_INTEGER + 1]) {
    fetcher.mockResolvedValueOnce(Response.json(receipt));
    await expect(transport.setMember(input)).rejects.toThrow();
  }
  for (const [status, reason] of [
    [400, "rejected"],
    [403, "permission"],
    [401, "authentication"],
    [503, "unavailable"],
  ] as const) {
    fetcher.mockResolvedValueOnce(Response.json({}, { status }));
    await expect(transport.setMember(input)).rejects.toMatchObject({ reason });
  }
});

test("PostgREST membership serialization conflict is terminal rather than a network retry", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: account }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { code: "40001", message: "private payload" },
        { status: 500 },
      ),
    )
    .mockResolvedValueOnce(Response.json({ code: "XX000" }, { status: 500 }));
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(config, account, "test-token");
  const input = { eventId, userId: memberId, expectedVersion: 0, role: null };
  await expect(transport.setMember(input)).rejects.toMatchObject({
    reason: "rejected",
  });
  await expect(transport.setMember(input)).rejects.toMatchObject({
    reason: "unavailable",
  });
});
