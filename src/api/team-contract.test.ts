import { describe, expect, it } from "vitest";
import {
  applyTeamPage,
  parseTeamBootstrap,
  parseTeamEventHeader,
  parseTeamPage,
} from "./team-contract";

const eventId = "10000000-0000-4000-8000-000000000001";
const caseId = "20000000-0000-4000-8000-000000000001";
const event = {
  id: eventId,
  owner_id: eventId,
  title: "Synthetic event",
  event_date: "2026-12-03",
  timezone: "Asia/Colombo",
  status: "open",
  membership_version: 0,
  change_seq: 1,
  next_ticket_no: 2,
  created_at: "2026-12-03T00:00:00+00:00",
};
const repair = {
  id: caseId,
  event_id: eventId,
  ticket_no: 1,
  category: "Other",
  fault: "Hinge",
  assigned_to: null,
  status: "queued",
  outcome: null,
  version: 1,
  archived_at: null,
};
const bootstrap = {
  schema_version: 1,
  event,
  role: "owner",
  cursor: 1,
  cases: [repair],
  notes: [],
};
const entry = {
  seq: 1,
  kind: "create",
  case_id: caseId,
  data: { status: "applied", seq: 1, case: repair, note: null },
};
describe("team wire boundaries", () => {
  it("accepts the PostgreSQL shapes and rejects inconsistent bootstraps", () => {
    expect(parseTeamBootstrap(bootstrap, eventId).cursor).toBe(1);
    for (const patch of [
      { cursor: 0 },
      { schema_version: 2 },
      { cases: [repair, repair] },
      { cases: [{ ...repair, outcome: "repaired" }] },
      { cases: [{ ...repair, event_id: caseId }] },
      {
        notes: [
          {
            id: caseId,
            event_id: eventId,
            case_id: eventId,
            author_id: eventId,
            body: "Context",
            created_at: event.created_at,
          },
        ],
      },
    ])
      expect(() =>
        parseTeamBootstrap({ ...bootstrap, ...patch }, eventId),
      ).toThrow();
    expect(() => parseTeamBootstrap(bootstrap, caseId)).toThrow();
  });
  it("rejects gaps, wrong event/entity identity, unsafe integers and cursor jumps", () => {
    expect(
      parseTeamPage({ changes: [entry], cursor: 1 }, eventId, 0).cursor,
    ).toBe(1);
    expect(
      parseTeamPage({ changes: [], cursor: 1 }, eventId, 1).changes,
    ).toEqual([]);
    for (const page of [
      { changes: [entry], cursor: 2 },
      { changes: [], cursor: 2 },
      { changes: [{ ...entry, seq: 2 }], cursor: 2 },
      { changes: [{ ...entry, case_id: eventId }], cursor: 1 },
      {
        changes: [
          {
            ...entry,
            data: { ...entry.data, case: { ...repair, event_id: caseId } },
          },
        ],
        cursor: 1,
      },
      { changes: [{ ...entry, kind: "note" }], cursor: 1 },
      { changes: [], cursor: Number.MAX_SAFE_INTEGER + 1 },
    ])
      expect(() => parseTeamPage(page, eventId, 0)).toThrow();
  });
  it("validates archive and event-close entities", () => {
    const archive = {
      seq: 2,
      case_id: caseId,
      kind: "archive",
      data: { id: caseId, version: 2, tombstone: true },
    };
    const close = {
      seq: 3,
      case_id: null,
      kind: "event-close",
      data: {
        status: "applied",
        seq: 3,
        event: { ...event, status: "closed", change_seq: 3 },
      },
    };
    expect(
      parseTeamPage({ changes: [archive, close], cursor: 3 }, eventId, 1)
        .cursor,
    ).toBe(3);
    expect(() =>
      parseTeamPage(
        {
          changes: [{ ...archive, data: { ...archive.data, id: eventId } }],
          cursor: 2,
        },
        eventId,
        1,
      ),
    ).toThrow();
    expect(() =>
      parseTeamPage(
        { changes: [{ ...close, data: { ...close.data, event } }], cursor: 3 },
        eventId,
        2,
      ),
    ).toThrow();
  });
});

describe("canonical page application", () => {
  it("keeps the validated input intact and rejects broken post-page relationships", () => {
    const snapshot = parseTeamBootstrap(bootstrap, eventId);
    const original = structuredClone(snapshot);
    const note = {
      id: eventId,
      event_id: eventId,
      case_id: caseId,
      author_id: eventId,
      body: "Synthetic handoff",
      created_at: event.created_at,
    };
    const noteChange = {
      ...entry,
      seq: 2,
      kind: "note",
      data: { ...entry.data, seq: 2, case: { ...repair, version: 2 }, note },
    };
    const result = applyTeamPage(snapshot, {
      cursor: 2,
      changes: [noteChange],
    });
    expect(snapshot).toEqual(original);
    expect(result.notes).toEqual([note]);
    expect(result.cursor).toBe(2);
    expect(result.event.change_seq).toBe(2);
    expect(() =>
      applyTeamPage(result, {
        cursor: 3,
        changes: [
          {
            ...noteChange,
            seq: 3,
            data: {
              ...noteChange.data,
              seq: 3,
              case: { ...repair, version: 3 },
            },
          },
        ],
      }),
    ).toThrow("Reused note identity");
    expect(() =>
      applyTeamPage(snapshot, {
        cursor: 2,
        changes: [
          {
            ...entry,
            seq: 2,
            case_id: eventId,
            data: { ...entry.data, seq: 2, case: { ...repair, id: eventId } },
          },
        ],
      }),
    ).toThrow("Inconsistent team bootstrap");
    expect(() =>
      applyTeamPage(snapshot, {
        cursor: 2,
        changes: [
          { ...noteChange, data: { ...noteChange.data, case: repair } },
        ],
      }),
    ).toThrow("Nonadvancing case version");
    expect(snapshot).toEqual(original);
    const archived = applyTeamPage(result, {
      cursor: 3,
      changes: [
        {
          seq: 3,
          case_id: caseId,
          kind: "archive",
          data: { id: caseId, version: 3, tombstone: true },
        },
      ],
    });
    expect(archived.cases).toEqual([]);
    expect(archived.notes).toEqual([]);
    expect(result.notes).toEqual([note]);
  });
});

it("checks merged relationships without reparsing fields from its validated snapshot", () => {
  const note = {
    id: eventId,
    event_id: eventId,
    case_id: caseId,
    author_id: eventId,
    body: "Validated handoff",
    created_at: event.created_at,
  };
  const snapshot = parseTeamBootstrap({ ...bootstrap, notes: [note] }, eventId);
  let bodyReads = 0;
  Object.defineProperty(snapshot.notes[0]!, "body", {
    get: () => {
      bodyReads++;
      return note.body;
    },
  });
  const result = applyTeamPage(snapshot, {
    cursor: 2,
    changes: [
      {
        ...entry,
        seq: 2,
        kind: "claim",
        data: { ...entry.data, seq: 2, case: { ...repair, version: 2 } },
      },
    ],
  });
  expect(result.cursor).toBe(2);
  expect(bodyReads).toBe(0);
  expect(() =>
    applyTeamPage(snapshot, {
      cursor: 2,
      changes: [
        {
          ...entry,
          seq: 2,
          kind: "note",
          data: {
            ...entry.data,
            seq: 2,
            case: { ...repair, version: 2 },
            note: { ...note, body: "" },
          },
        },
      ],
    }),
  ).toThrow();
});

it("validates event listing headers and future versions independently of repair contents", () => {
  const input = {
    ...bootstrap,
    get cases() {
      throw new Error("No case listing requested");
    },
    get notes() {
      throw new Error("No note listing requested");
    },
  };
  expect(parseTeamEventHeader(input, eventId)).toEqual(event);
  for (const patch of [
    { schema_version: 2 },
    { schema_version: undefined },
    { cursor: 0 },
    { event: { ...event, title: "" } },
    { event: { ...event, change_seq: Number.MAX_SAFE_INTEGER + 1 } },
  ]) {
    expect(() =>
      parseTeamEventHeader({ ...bootstrap, ...patch }, eventId),
    ).toThrow();
  }
  expect(() => parseTeamEventHeader(bootstrap, caseId)).toThrow();
  expect(() => parseTeamBootstrap(input, eventId)).toThrow();
});

it("rejects ticket-counter overflow after merging fully parsed fields", () => {
  const snapshot = parseTeamBootstrap(bootstrap, eventId);
  expect(() =>
    applyTeamPage(snapshot, {
      cursor: 2,
      changes: [
        {
          ...entry,
          seq: 2,
          case_id: eventId,
          data: {
            ...entry.data,
            seq: 2,
            case: {
              ...repair,
              id: eventId,
              ticket_no: Number.MAX_SAFE_INTEGER,
            },
          },
        },
      ],
    }),
  ).toThrow();
  expect(snapshot.event.next_ticket_no).toBe(2);
});
