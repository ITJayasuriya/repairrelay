import { z } from "zod";
import { teamAppliedSchema } from "../api/team-contract";
import { requireActive, teamCache, type Session } from "./team-cache";
import { readTeamWorkspace, teamIntentSchema } from "./team-outbox";

const envelopeSchema = z.object({
  p_schema_version: z.literal(1),
  p_event_id: z.uuid(),
  p_command_id: z.uuid(),
  p_case_id: z.uuid(),
  p_base_version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  p_kind: z.enum(["create", "note"]),
  p_payload: z.union([
    z.object({ category: z.string(), fault: z.string() }).strict(),
    z.object({ body: z.string() }).strict(),
  ]),
});
export type TeamEnvelope = z.infer<typeof envelopeSchema>;
const deliverySchema = z.object({
  accountId: z.uuid(),
  eventId: z.uuid(),
  commandId: z.uuid(),
  envelope: envelopeSchema,
  result: teamAppliedSchema.optional(),
});
export type TeamDelivery = z.infer<typeof deliverySchema>;

// Freeze before network I/O. Two tabs retrieve the same bytes and retry identity.
export async function prepareTeamDelivery(session: Session, eventId: string) {
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    teamCache.deliveries,
    async () => {
      const { pending } = await readTeamWorkspace(session, eventId);
      const command = pending.find((c) => c.dependsOn === null);
      if (!command) return undefined;
      const key: [string, string, string] = [
        session.accountId,
        eventId,
        command.commandId,
      ];
      const envelope: TeamEnvelope = {
        p_schema_version: 1,
        p_event_id: eventId,
        p_command_id: command.commandId,
        p_case_id: command.intent.caseId,
        p_base_version: command.baseVersion,
        p_kind: command.intent.kind,
        p_payload: command.intent.payload,
      };
      const stored = await teamCache.deliveries.get(key);
      if (stored) {
        const delivery = deliverySchema.parse(stored);
        if (
          delivery.accountId !== session.accountId ||
          delivery.eventId !== eventId ||
          delivery.commandId !== command.commandId ||
          delivery.result ||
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
      });
      return envelope;
    },
  );
}

// Receipt never advances the feed. Pull through its sequence before acknowledging.
export function parseTeamReceipt(
  session: Session,
  envelope: TeamEnvelope,
  input: unknown,
) {
  const result = teamAppliedSchema.parse(input);
  if (
    result.case.event_id !== envelope.p_event_id ||
    result.case.id !== envelope.p_case_id ||
    (envelope.p_kind === "create" &&
      (result.case.version !== 1 ||
        !("category" in envelope.p_payload) ||
        result.case.category !== envelope.p_payload.category ||
        result.case.fault !== envelope.p_payload.fault)) ||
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

export async function acknowledgeTeamDelivery(
  session: Session,
  envelope: TeamEnvelope,
  input: unknown,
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
      if (delivery.result) {
        if (JSON.stringify(delivery.result) !== JSON.stringify(result))
          throw new Error("Changed team receipt.");
        return;
      }
      const { snapshot, pending } = await readTeamWorkspace(
        session,
        envelope.p_event_id,
      );
      if (snapshot.cursor < result.seq)
        throw new Error("Pull the confirmed change before acknowledging.");
      const command = pending.find(
        (c) => c.commandId === envelope.p_command_id,
      );
      if (!command || command.dependsOn !== null)
        throw new Error("Missing team command.");
      const next = pending.find((c) => c.dependsOn === command.commandId);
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
        await teamCache.commands.update(
          [session.accountId, envelope.p_event_id, next.commandId],
          {
            dependsOn: null,
            baseVersion: result.case.version,
          },
        );
      }
      await teamCache.deliveries.put({ ...delivery, result });
      await teamCache.commands.delete(key);
    },
  );
}
