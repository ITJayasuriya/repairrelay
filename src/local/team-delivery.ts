import { requireTeamVersion, teamSchemaVersion } from "../api/team-protocol";
import { z } from "zod";
import {
  applyTeamPage,
  teamAppliedSchema,
  teamCaseSchema,
} from "../api/team-contract";
import { requireActive, teamCache, type Session } from "./team-cache";
import {
  pendingTeamCommandSchema,
  readTeamWorkspace,
  teamIntentSchema,
  type PendingTeamCommand,
} from "./team-outbox";

const envelopeSchema = z.object({
  p_schema_version: z.literal(teamSchemaVersion),
  p_event_id: z.uuid(),
  p_command_id: z.uuid(),
  p_case_id: z.uuid(),
  p_base_version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  p_kind: z.enum(["create", "note", "claim", "status", "reassign", "close"]),
  p_payload: z.union([
    z.object({ category: z.string(), fault: z.string() }).strict(),
    z.object({ body: z.string() }).strict(),
    z.object({ assigned_to: z.uuid().nullable() }).strict(),
    z.object({}).strict(),
    z.object({ status: z.enum(["in-progress", "waiting-for-part"]) }).strict(),
    z
      .object({ outcome: z.enum(["repaired", "repairable", "end-of-life"]) })
      .strict(),
  ]),
});
export type TeamEnvelope = z.infer<typeof envelopeSchema>;
export const deliverySchema = z.object({
  accountId: z.uuid(),
  eventId: z.uuid(),
  commandId: z.uuid(),
  envelope: envelopeSchema,
  result: teamAppliedSchema.optional(),
  // Older frozen deliveries have no base; never infer it from a newer cache.
  base: teamCaseSchema.nullable().optional(),
  conflict: teamCaseSchema.optional(),
  resolution: z
    .object({
      command: pendingTeamCommandSchema,
      reviewed: teamCaseSchema,
      replacementId: z.uuid().nullable(),
    })
    .optional(),
});
export type TeamDelivery = z.infer<typeof deliverySchema>;

// Freeze before network I/O. Two tabs retrieve the same bytes and retry identity.
export async function prepareTeamDelivery(
  session: Session,
  eventId: string,
  blockedCases: ReadonlySet<string> = new Set(),
) {
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    teamCache.deliveries,
    async () => {
      const { pending } = await readTeamWorkspace(session, eventId);
      return freezeTeamCommand(session, eventId, pending, blockedCases);
    },
  );
}

// Both callers own the transaction and its fully validated workspace.
async function freezeTeamCommand(
  session: Session,
  eventId: string,
  pending: PendingTeamCommand[],
  blockedCases: ReadonlySet<string>,
) {
  const command = pending.find(
    (c) => c.dependsOn === null && !blockedCases.has(c.intent.caseId),
  );
  if (!command) return undefined;
  const key: [string, string, string] = [
    session.accountId,
    eventId,
    command.commandId,
  ];
  const envelope: TeamEnvelope = {
    p_schema_version: teamSchemaVersion,
    p_event_id: eventId,
    p_command_id: command.commandId,
    p_case_id: command.intent.caseId,
    p_base_version: command.baseVersion,
    p_kind: command.intent.kind,
    p_payload: command.intent.payload,
  };
  const stored = await teamCache.deliveries.get(key);
  if (stored) {
    requireTeamVersion(stored.envelope.p_schema_version);
    const delivery = deliverySchema.parse(stored);
    if (
      delivery.accountId !== session.accountId ||
      delivery.eventId !== eventId ||
      delivery.commandId !== command.commandId ||
      delivery.result ||
      delivery.resolution ||
      JSON.stringify(delivery.envelope) !== JSON.stringify(envelope)
    )
      throw new Error(
        "Inconsistent frozen team command. Preserve storage for recovery.",
      );
    return delivery.envelope;
  }
  teamIntentSchema.parse(command.intent);
  await teamCache.deliveries.add({
    accountId: session.accountId,
    eventId,
    commandId: command.commandId,
    envelope,
    base: command.base,
  });
  return envelope;
}

export class TeamConflictError extends Error {
  constructor(readonly serverCase: z.infer<typeof teamCaseSchema>) {
    super(
      "This ticket changed on the server. Your pending intent is retained. Open device work to compare and resolve it. Recovery download retains the original request.",
    );
  }
}

// Validate identity before any receipt can affect the durable cache or outbox.
export function parseTeamReceipt(
  session: Session,
  envelope: TeamEnvelope,
  input: unknown,
) {
  const conflict = z
    .object({ status: z.literal("conflict"), case: teamCaseSchema })
    .safeParse(input);
  if (conflict.success) {
    if (
      conflict.data.case.id !== envelope.p_case_id ||
      conflict.data.case.event_id !== envelope.p_event_id
    )
      throw new Error("Wrong conflict identity.");
    throw new TeamConflictError(conflict.data.case);
  }
  const result = teamAppliedSchema.parse(input);
  if (
    result.case.event_id !== envelope.p_event_id ||
    result.case.id !== envelope.p_case_id ||
    (envelope.p_kind === "create" &&
      (result.case.version !== 1 ||
        !("category" in envelope.p_payload) ||
        result.case.category !== envelope.p_payload.category ||
        result.case.fault !== envelope.p_payload.fault)) ||
    (["claim", "status", "reassign", "close"].includes(envelope.p_kind) &&
      result.case.version !== envelope.p_base_version + 1) ||
    (envelope.p_kind === "claim" &&
      (result.case.assigned_to !== session.accountId ||
        result.case.status !== "in-progress")) ||
    (envelope.p_kind === "reassign" &&
      (!("assigned_to" in envelope.p_payload) ||
        result.case.assigned_to !== envelope.p_payload.assigned_to ||
        result.case.status !==
          (envelope.p_payload.assigned_to === null
            ? "queued"
            : "in-progress"))) ||
    (envelope.p_kind === "status" &&
      (!("status" in envelope.p_payload) ||
        result.case.status !== envelope.p_payload.status)) ||
    (envelope.p_kind === "close" &&
      (!("outcome" in envelope.p_payload) ||
        result.case.outcome !== envelope.p_payload.outcome)) ||
    (envelope.p_kind === "note") !== (result.note !== null) ||
    (result.note &&
      (result.note.id !== envelope.p_command_id ||
        result.note.case_id !== envelope.p_case_id ||
        result.note.event_id !== envelope.p_event_id ||
        result.note.author_id !== session.accountId ||
        !("body" in envelope.p_payload) ||
        result.note.body !== envelope.p_payload.body))
  )
    throw new Error("Wrong team command receipt.");
  return result;
}

// Keep the server rejection beside the original frozen bytes, before another request.
export async function recordTeamConflict(
  session: Session,
  envelope: TeamEnvelope,
  serverCase: unknown,
) {
  const conflict = teamCaseSchema.parse(serverCase);
  if (
    conflict.id !== envelope.p_case_id ||
    conflict.event_id !== envelope.p_event_id
  )
    throw new Error("Wrong conflict identity.");
  await teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.deliveries,
    async () => {
      await requireActive(session);
      const key: [string, string, string] = [
        session.accountId,
        envelope.p_event_id,
        envelope.p_command_id,
      ];
      const stored = deliverySchema.parse(await teamCache.deliveries.get(key));
      if (
        stored.accountId !== session.accountId ||
        stored.eventId !== envelope.p_event_id ||
        stored.commandId !== envelope.p_command_id ||
        stored.result ||
        stored.resolution ||
        JSON.stringify(stored.envelope) !== JSON.stringify(envelope)
      )
        throw new Error("Unknown team conflict delivery.");
      // Retain the first observed rejection; later pulls may show newer versions.
      if (!stored.conflict)
        await teamCache.deliveries.put({ ...stored, conflict });
    },
  );
}

export class TeamFeedGapError extends Error {
  constructor(readonly through: number) {
    super("Receipt is ahead of the feed.");
  }
}

export async function acknowledgeTeamDelivery(
  session: Session,
  envelope: TeamEnvelope,
  input: unknown,
  blockedCases: ReadonlySet<string> = new Set(),
) {
  const result = parseTeamReceipt(session, envelope, input);
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    teamCache.deliveries,
    async () => {
      await requireActive(session);
      const key: [string, string, string] = [
        session.accountId,
        envelope.p_event_id,
        envelope.p_command_id,
      ];
      const stored = await teamCache.deliveries.get(key);
      const delivery = deliverySchema.parse(stored);
      if (
        delivery.accountId !== session.accountId ||
        delivery.eventId !== envelope.p_event_id ||
        delivery.commandId !== envelope.p_command_id ||
        JSON.stringify(delivery.envelope) !== JSON.stringify(envelope)
      )
        throw new Error("Unknown team delivery.");
      if (delivery.resolution) throw new Error("Team command was resolved.");
      if (delivery.result) {
        if (JSON.stringify(delivery.result) !== JSON.stringify(result))
          throw new Error("Changed team receipt.");
      }
      const { snapshot, pending, confirmation } = await readTeamWorkspace(
        session,
        envelope.p_event_id,
      );
      if (delivery.result)
        return freezeTeamCommand(
          session,
          envelope.p_event_id,
          pending,
          blockedCases,
        );
      if (result.seq > snapshot.cursor + 1)
        throw new TeamFeedGapError(result.seq);
      // The canonical page writer rejects gaps; an adjacent receipt and its
      // acknowledgment share this transaction, including dependency release.
      if (snapshot.cursor < result.seq)
        await teamCache.events.put({
          accountId: session.accountId,
          eventId: envelope.p_event_id,
          snapshot: applyTeamPage(snapshot, {
            cursor: result.seq,
            changes: [
              {
                seq: result.seq,
                case_id: envelope.p_case_id,
                kind: envelope.p_kind,
                data: result,
              },
            ],
          }),
          confirmation: {
            ...confirmation,
            queueReceivedAt: new Date().toISOString(),
          },
        });
      const command = pending.find(
        (c) => c.commandId === envelope.p_command_id,
      );
      if (!command || command.dependsOn !== null)
        throw new Error("Missing team command.");
      const remaining = pending.filter(
        (c) => c.commandId !== command.commandId,
      );
      const next = remaining.find((c) => c.dependsOn === command.commandId);
      if (next) {
        if (
          await teamCache.deliveries.get([
            session.accountId,
            envelope.p_event_id,
            next.commandId,
          ])
        )
          throw new Error("Dependent command was frozen too early.");
        // Only append-only notes may follow create/note without a field rebase review.
        if (next.intent.kind !== "note")
          throw new Error("Dependent fields require review.");
        Object.assign(next, {
          dependsOn: null,
          baseVersion: result.case.version,
          base: result.case,
        });
        await teamCache.commands.put(next);
      }
      await teamCache.deliveries.put({ ...delivery, result });
      await teamCache.commands.delete(key);
      return freezeTeamCommand(
        session,
        envelope.p_event_id,
        remaining,
        blockedCases,
      );
    },
  );
}
