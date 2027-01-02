import { z } from "zod";
import { requireTeamVersion, teamSchemaVersion } from "./team-protocol";
import { outcomes, statuses } from "../domain/case";

const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const timestamp = z.iso.datetime({ offset: true });
export const teamEventSchema = z.object({
  id: z.uuid(),
  owner_id: z.uuid(),
  title: z.string().min(1).max(120),
  event_date: z.iso.date(),
  timezone: z.string().min(1).max(80),
  status: z.enum(["open", "closed"]),
  membership_version: counter,
  change_seq: counter,
  next_ticket_no: counter.positive(),
  created_at: timestamp,
});
export const teamCaseSchema = z
  .object({
    id: z.uuid(),
    event_id: z.uuid(),
    ticket_no: counter.positive(),
    category: z.string().min(1).max(80),
    fault: z.string().min(1).max(500),
    assigned_to: z.uuid().nullable(),
    status: z.enum(statuses),
    outcome: z.enum(outcomes).nullable(),
    version: counter.positive(),
    archived_at: timestamp.nullable(),
  })
  .refine(
    (c) =>
      c.status === "completed"
        ? c.outcome === "repaired" || c.outcome === "repairable"
        : c.status === "unrepairable"
          ? c.outcome === "end-of-life"
          : c.outcome === null,
    "Outcome must match operational status.",
  );
export const teamNoteSchema = z.object({
  id: z.uuid(),
  event_id: z.uuid(),
  case_id: z.uuid(),
  author_id: z.uuid(),
  body: z.string().min(1).max(2000),
  created_at: timestamp,
});
export const teamBootstrapSchema = z.object({
  schema_version: z.literal(teamSchemaVersion),
  event: teamEventSchema,
  role: z.enum(["owner", "coordinator", "repairer"]),
  cursor: counter,
  cases: z.array(teamCaseSchema),
  notes: z.array(teamNoteSchema),
});
export type TeamSnapshot = z.infer<typeof teamBootstrapSchema>;
const teamEventHeaderSchema = teamBootstrapSchema.pick({
  schema_version: true,
  event: true,
  cursor: true,
});

// Event listings do not read ticket/note contents or confer server authority.
export function parseTeamEventHeader(input: unknown, eventId: string) {
  const header = z.object({ schema_version: z.unknown() }).parse(input);
  requireTeamVersion(header.schema_version);
  const snapshot = teamEventHeaderSchema.parse(input);
  if (
    snapshot.event.id !== eventId ||
    snapshot.cursor !== snapshot.event.change_seq
  )
    throw new Error("Inconsistent team event header.");
  return snapshot.event;
}

export const teamAppliedSchema = z.object({
  status: z.literal("applied"),
  seq: counter.positive(),
  case: teamCaseSchema,
  note: teamNoteSchema.nullable(),
});
const change = z.discriminatedUnion("kind", [
  z.object({
    seq: counter.positive(),
    case_id: z.uuid(),
    kind: z.enum(["create", "claim", "note", "status", "reassign", "close"]),
    data: teamAppliedSchema,
  }),
  z.object({
    seq: counter.positive(),
    case_id: z.uuid(),
    kind: z.literal("archive"),
    data: z.object({
      id: z.uuid(),
      version: counter.positive(),
      tombstone: z.literal(true),
    }),
  }),
  z.object({
    seq: counter.positive(),
    case_id: z.null(),
    kind: z.literal("event-close"),
    data: z.object({
      status: z.literal("applied"),
      seq: counter.positive(),
      event: teamEventSchema,
    }),
  }),
]);
export const teamPageSchema = z.object({
  changes: z.array(change).max(500),
  cursor: counter,
});

export function parseTeamBootstrap(
  input: unknown,
  eventId: string,
): TeamSnapshot {
  const header = z.object({ schema_version: z.unknown() }).parse(input);
  requireTeamVersion(header.schema_version);
  return validateTeamSnapshot(teamBootstrapSchema.parse(input), eventId);
}

// Fields are already parsed; merging pages still needs every cross-record check.
function validateTeamSnapshot(snapshot: TeamSnapshot, eventId: string) {
  counter.positive().parse(snapshot.event.next_ticket_no);
  const ids = new Set(snapshot.cases.map((c) => c.id));
  if (
    snapshot.event.id !== eventId ||
    snapshot.cursor !== snapshot.event.change_seq ||
    ids.size !== snapshot.cases.length ||
    new Set(snapshot.cases.map((c) => c.ticket_no)).size !==
      snapshot.cases.length ||
    new Set(snapshot.notes.map((n) => n.id)).size !== snapshot.notes.length ||
    snapshot.cases.some(
      (c) => c.event_id !== eventId || c.archived_at !== null,
    ) ||
    snapshot.notes.some((n) => n.event_id !== eventId || !ids.has(n.case_id))
  )
    throw new Error("Inconsistent team bootstrap.");
  return snapshot;
}

// Validate the whole page before storage can advance the durable cursor.
export function parseTeamPage(input: unknown, eventId: string, after: number) {
  const page = teamPageSchema.parse(input);
  for (const [index, entry] of page.changes.entries()) {
    if (entry.seq !== after + index + 1)
      throw new Error("Noncontiguous team feed.");
    if (entry.kind === "archive") {
      if (entry.data.id !== entry.case_id)
        throw new Error("Wrong tombstone identity.");
    } else if (entry.kind === "event-close") {
      if (
        entry.data.event.id !== eventId ||
        entry.data.seq !== entry.seq ||
        entry.data.event.change_seq !== entry.seq ||
        entry.data.event.status !== "closed"
      )
        throw new Error("Inconsistent event closure.");
    } else {
      const { case: repair, note } = entry.data;
      if (
        repair.event_id !== eventId ||
        repair.id !== entry.case_id ||
        repair.archived_at !== null ||
        entry.data.seq !== entry.seq ||
        (entry.kind === "note") !== (note !== null) ||
        (note && (note.event_id !== eventId || note.case_id !== repair.id))
      )
        throw new Error("Inconsistent case change.");
    }
  }
  if (page.cursor !== after + page.changes.length)
    throw new Error("Wrong team cursor.");
  return page;
}

// Both callers supply a snapshot validated inside their current storage transaction.
export function applyTeamPage(
  snapshot: TeamSnapshot,
  input: unknown,
): TeamSnapshot {
  const page = parseTeamPage(input, snapshot.event.id, snapshot.cursor);
  let event = { ...snapshot.event };
  const cases = new Map(snapshot.cases.map((c) => [c.id, c]));
  const notes = new Map(snapshot.notes.map((n) => [n.id, n]));
  for (const entry of page.changes) {
    if (entry.kind === "archive") {
      const previous = cases.get(entry.case_id);
      if (!previous || previous.version >= entry.data.version)
        throw new Error("Invalid tombstone version.");
      cases.delete(entry.case_id);
      for (const [id, note] of notes)
        if (note.case_id === entry.case_id) notes.delete(id);
    } else if (entry.kind === "event-close") {
      event = entry.data.event;
    } else {
      const repair = entry.data.case;
      const previous = cases.get(repair.id);
      if (previous && previous.version >= repair.version)
        throw new Error("Nonadvancing case version.");
      if (!previous && entry.kind !== "create")
        throw new Error("Missing team case. Bootstrap again.");
      cases.set(repair.id, repair);
      if (entry.data.note) {
        if (notes.has(entry.data.note.id))
          throw new Error("Reused note identity.");
        notes.set(entry.data.note.id, entry.data.note);
      }
      // A create allocates a ticket; the feed does not repeat event metadata.
      event.next_ticket_no = Math.max(
        event.next_ticket_no,
        repair.ticket_no + 1,
      );
    }
  }
  return validateTeamSnapshot(
    {
      ...snapshot,
      cursor: page.cursor,
      event: { ...event, change_seq: page.cursor },
      cases: [...cases.values()],
      notes: [...notes.values()],
    },
    snapshot.event.id,
  );
}
