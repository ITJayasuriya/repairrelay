import { expect, test } from "vitest";
import {
  deleteEventSchema,
  parseEventDeleteReceipt,
} from "./team-event-delete";
const accountId = "10000000-0000-4000-8000-000000000001";
const request = {
  eventId: "20000000-0000-4000-8000-000000000001",
  commandId: "30000000-0000-4000-8000-000000000001",
  expectedChangeSeq: 3,
  expectedMembershipVersion: 1,
};
const receipt = {
  status: "deleted",
  event_id: request.eventId,
  command_id: request.commandId,
  owner_id: accountId,
  deleted_at: "2026-12-30T12:00:00+00:00",
};
test("deletion binds its minimal receipt to account, event and immutable request", () => {
  expect(parseEventDeleteReceipt(receipt, request, accountId)).toEqual(receipt);
  for (const change of [
    { owner_id: crypto.randomUUID() },
    { event_id: crypto.randomUUID() },
    { command_id: crypto.randomUUID() },
    { deleted_at: "unknown" },
    { title: "Content must not survive deletion" },
  ])
    expect(() =>
      parseEventDeleteReceipt({ ...receipt, ...change }, request, accountId),
    ).toThrow();
  const { command_id: _id, ...absent } = receipt;
  expect(_id).toBe(request.commandId);
  expect(
    parseEventDeleteReceipt(
      { ...absent, status: "already-deleted" },
      request,
      accountId,
    ).status,
  ).toBe("already-deleted");
  expect(() =>
    deleteEventSchema.parse({ ...request, expectedChangeSeq: -1 }),
  ).toThrow();
});
test("deletion conflicts prove changed closed-event versions", () => {
  const event = {
    id: request.eventId,
    owner_id: accountId,
    title: "Synthetic",
    event_date: "2026-12-30",
    timezone: "UTC",
    status: "closed",
    membership_version: 1,
    change_seq: 4,
    next_ticket_no: 1,
    created_at: "2026-12-30T00:00:00Z",
  };
  expect(
    parseEventDeleteReceipt({ status: "conflict", event }, request, accountId)
      .status,
  ).toBe("conflict");
  for (const change of [
    { id: crypto.randomUUID() },
    { owner_id: crypto.randomUUID() },
    { status: "open" },
    { change_seq: 3 },
    { membership_version: 0 },
  ])
    expect(() =>
      parseEventDeleteReceipt(
        { status: "conflict", event: { ...event, ...change } },
        request,
        accountId,
      ),
    ).toThrow();
});
