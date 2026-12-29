import { afterEach, expect, test, vi } from "vitest";
import { closeEventSchema, parseEventCloseReceipt } from "./team-event-close";
import { createTeamTransport } from "./team-transport";

const accountId = "10000000-0000-4000-8000-000000000001";
const input = {
  eventId: "20000000-0000-4000-8000-000000000001",
  commandId: "30000000-0000-4000-8000-000000000001",
  expectedChangeSeq: 3,
  expectedMembershipVersion: 2,
};
const event = {
  id: input.eventId,
  owner_id: accountId,
  title: "Synthetic close",
  event_date: "2026-12-27",
  timezone: "Asia/Colombo",
  status: "closed",
  membership_version: 2,
  change_seq: 4,
  next_ticket_no: 2,
  created_at: "2026-12-27T00:00:00Z",
};
const receipt = { status: "applied", seq: 4, event };
afterEach(() => vi.unstubAllGlobals());

test("close receipts bind the event, exact cursor and membership preconditions", () => {
  expect(parseEventCloseReceipt(receipt, input)).toEqual(receipt);
  for (const value of [
    { ...receipt, seq: 5 },
    { ...receipt, event: { ...event, status: "open" } },
    { ...receipt, event: { ...event, id: accountId } },
    { ...receipt, event: { ...event, change_seq: 5 } },
    { ...receipt, event: { ...event, membership_version: 3 } },
    { status: "conflict", event: { ...event, status: "open", change_seq: 3 } },
    { status: "conflict", event: { ...event, change_seq: 2 } },
    { status: "conflict", event: { ...event, membership_version: 1 } },
  ])
    expect(() => parseEventCloseReceipt(value, input)).toThrow();
  for (const changed of [
    event,
    { ...event, status: "open" },
    { ...event, status: "open", change_seq: 3, membership_version: 3 },
  ])
    expect(
      parseEventCloseReceipt({ status: "conflict", event: changed }, input)
        .status,
    ).toBe("conflict");
  expect(() =>
    closeEventSchema.parse({
      ...input,
      expectedChangeSeq: Number.MAX_SAFE_INTEGER,
    }),
  ).toThrow();
});

test("close transport retains the caller's exact identity/preconditions and classifies failures", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: accountId }))
    .mockResolvedValueOnce(
      Response.json({ command_versions: [1], snapshot_versions: [1] }),
    )
    .mockImplementation(async () => Response.json(receipt));
  vi.stubGlobal("fetch", fetcher);
  const transport = await createTeamTransport(
    { url: "https://example.supabase.co", publishableKey: "public-test" },
    accountId,
    "test-token",
  );
  await transport.closeEvent(input);
  await transport.closeEvent(input);
  const calls = fetcher.mock.calls.slice(2);
  expect(calls.map(([url]) => url)).toEqual(
    Array(2).fill("https://example.supabase.co/rest/v1/rpc/close_repair_event"),
  );
  expect(calls[0]![1].body).toBe(calls[1]![1].body);
  expect(JSON.parse(calls[0]![1].body)).toEqual({
    p_event_id: input.eventId,
    p_command_id: input.commandId,
    p_expected_change_seq: 3,
    p_expected_membership_version: 2,
  });
  for (const [status, reason] of [
    [401, "authentication"],
    [403, "permission"],
    [400, "rejected"],
    [503, "unavailable"],
  ] as const) {
    fetcher.mockResolvedValueOnce(Response.json({}, { status }));
    await expect(transport.closeEvent(input)).rejects.toMatchObject({ reason });
  }
});
