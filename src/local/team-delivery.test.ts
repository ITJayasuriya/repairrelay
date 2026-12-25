import { expect, it } from "vitest";
import {
  parseTeamReceipt,
  TeamConflictError,
  type TeamEnvelope,
} from "./team-delivery";
const id = "10000000-0000-4000-8000-000000000001";
const session = { accountId: id, generation: id };
const envelope: TeamEnvelope = {
  p_schema_version: 1,
  p_event_id: id,
  p_command_id: id,
  p_case_id: id,
  p_base_version: 1,
  p_kind: "claim",
  p_payload: {},
};
const repair = {
  id,
  event_id: id,
  ticket_no: 1,
  category: "Lamp",
  fault: "Switch",
  assigned_to: id,
  status: "in-progress",
  outcome: null,
  version: 2,
  archived_at: null,
};
const receipt = { status: "applied", seq: 2, case: repair, note: null };
it("accepts confirmed claims and rejects false ownership or version receipts", () => {
  expect(parseTeamReceipt(session, envelope, receipt)).toEqual(receipt);
  for (const patch of [
    { assigned_to: null },
    { version: 1 },
    { status: "queued" },
  ])
    expect(() =>
      parseTeamReceipt(session, envelope, {
        ...receipt,
        case: { ...repair, ...patch },
      }),
    ).toThrow();
});
it("matches confirmed progress and explicit outcomes to the frozen intent", () => {
  const status: TeamEnvelope = {
    ...envelope,
    p_kind: "status",
    p_payload: { status: "waiting-for-part" },
  };
  expect(() => parseTeamReceipt(session, status, receipt)).toThrow();
  expect(
    parseTeamReceipt(session, status, {
      ...receipt,
      case: { ...repair, status: "waiting-for-part" },
    }).case.status,
  ).toBe("waiting-for-part");
  const close: TeamEnvelope = {
    ...envelope,
    p_kind: "close",
    p_payload: { outcome: "repaired" },
  };
  expect(() =>
    parseTeamReceipt(session, close, {
      ...receipt,
      case: { ...repair, status: "completed", outcome: "repairable" },
    }),
  ).toThrow();
  expect(
    parseTeamReceipt(session, close, {
      ...receipt,
      case: { ...repair, status: "completed", outcome: "repaired" },
    }).case.outcome,
  ).toBe("repaired");
});
it("only recognizes conflicts for the requested event and ticket", () => {
  expect(() =>
    parseTeamReceipt(session, envelope, { status: "conflict", case: repair }),
  ).toThrow(TeamConflictError);
  expect(() =>
    parseTeamReceipt(session, envelope, {
      status: "conflict",
      case: { ...repair, event_id: "20000000-0000-4000-8000-000000000001" },
    }),
  ).toThrow("Wrong conflict identity");
});

it("matches reassignment and unassignment receipts to the exact target and version", () => {
  for (const target of [id, null]) {
    const request: TeamEnvelope = {
      ...envelope,
      p_kind: "reassign",
      p_payload: { assigned_to: target },
    };
    const result = {
      ...receipt,
      case: {
        ...repair,
        assigned_to: target,
        status: target === null ? "queued" : "in-progress",
      },
    };
    expect(parseTeamReceipt(session, request, result)).toEqual(result);
    for (const patch of [
      { assigned_to: target === null ? id : null },
      { version: 3 },
      { status: "waiting-for-part" },
    ])
      expect(() =>
        parseTeamReceipt(session, request, {
          ...result,
          case: { ...result.case, ...patch },
        }),
      ).toThrow();
  }
});
