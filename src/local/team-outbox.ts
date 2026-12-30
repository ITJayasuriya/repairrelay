import { z } from "zod";
import { parseTeamBootstrap, teamCaseSchema } from "../api/team-contract";
import {
  requireActive,
  teamCache,
  teamConfirmationSchema,
  type Session,
} from "./team-cache";
import { requireNoPendingEventChange } from "./team-event-retention";

const text = (max: number) => z.string().trim().min(1).max(max);
export const teamIntentSchema = z.discriminatedUnion("kind", [
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("create"),
      payload: z.object({ category: text(80), fault: text(500) }).strict(),
    })
    .strict(),
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("note"),
      payload: z.object({ body: text(2000) }).strict(),
    })
    .strict(),
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("claim"),
      payload: z.object({}).strict(),
    })
    .strict(),
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("status"),
      payload: z
        .object({ status: z.enum(["in-progress", "waiting-for-part"]) })
        .strict(),
    })
    .strict(),
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("reassign"),
      payload: z.object({ assigned_to: z.uuid().nullable() }).strict(),
    })
    .strict(),
  z
    .object({
      commandId: z.uuid(),
      caseId: z.uuid(),
      kind: z.literal("close"),
      payload: z
        .object({ outcome: z.enum(["repaired", "repairable", "end-of-life"]) })
        .strict(),
    })
    .strict(),
]);
export type TeamIntent = z.infer<typeof teamIntentSchema>;
export const pendingTeamCommandSchema = z.object({
  accountId: z.uuid(),
  eventId: z.uuid(),
  commandId: z.uuid(),
  intent: teamIntentSchema,
  base: teamCaseSchema.nullable().optional(),
  baseVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  dependsOn: z.uuid().nullable(),
  ordinal: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type PendingTeamCommand = z.infer<typeof pendingTeamCommandSchema>;

// Read snapshot + intent in one transaction. No local ticket or owner is authority.
export async function readTeamWorkspace(session: Session, eventId: string) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    async () => {
      await requireActive(session);
      const row = await teamCache.events.get([session.accountId, eventId]);
      if (!row) throw new Error("Download this event before saving team work.");
      const snapshot = parseTeamBootstrap(row.snapshot, eventId);
      const pending = await teamCache.commands
        .where("[accountId+eventId]")
        .equals([session.accountId, eventId])
        .sortBy("ordinal");
      const lastByCase = new Map<string, string>();
      let ordinal = 0;
      for (const row of pending) {
        const c = pendingTeamCommandSchema.parse(row);
        if (
          c.accountId !== session.accountId ||
          c.eventId !== eventId ||
          c.commandId !== c.intent.commandId ||
          c.ordinal <= ordinal ||
          c.dependsOn !== (lastByCase.get(c.intent.caseId) ?? null)
        )
          throw new Error(
            "Inconsistent team outbox. Preserve storage for recovery.",
          );
        ordinal = c.ordinal;
        lastByCase.set(c.intent.caseId, c.commandId);
      }
      // Provisional intake and notes remain separate from confirmed server fields.
      return {
        snapshot,
        pending,
        confirmation: teamConfirmationSchema.parse(row.confirmation ?? {}),
      };
    },
  );
}

export async function queueTeamIntent(
  session: Session,
  eventId: string,
  input: unknown,
) {
  z.uuid().parse(eventId);
  const intent = teamIntentSchema.parse(input);
  return teamCache.transaction(
    "rw",
    [
      teamCache.control,
      teamCache.events,
      teamCache.commands,
      teamCache.deliveries,
      teamCache.closures,
      teamCache.deletions,
    ],
    async () => {
      const { snapshot, pending } = await readTeamWorkspace(session, eventId);
      const delivered = await teamCache.deliveries.get([
        session.accountId,
        eventId,
        intent.commandId,
      ]);
      if (delivered?.result || delivered?.resolution)
        throw new Error(
          "Command is already acknowledged or resolved. Do not reuse its identity.",
        );
      const previous = pending.find((c) => c.commandId === intent.commandId);
      if (previous) {
        if (JSON.stringify(previous.intent) !== JSON.stringify(intent))
          throw new Error(
            "Command identity was reused with different content.",
          );
        return previous;
      }
      await requireNoPendingEventChange(session, eventId);
      if (snapshot.event.status !== "open")
        throw new Error(
          "Event is closed. Pending work is retained for review.",
        );
      if (pending.length >= 500)
        throw new Error(
          "Team outbox is full. Sync or export pending work first.",
        );
      const repair = snapshot.cases.find((c) => c.id === intent.caseId);
      const chain = pending.filter((c) => c.intent.caseId === intent.caseId);
      if (intent.kind === "create") {
        if (snapshot.role === "repairer")
          throw new Error("Intake requires a coordinator.");
        if (repair || chain.length)
          throw new Error("Case identity already exists.");
      } else if (intent.kind !== "note") {
        if (!repair || chain.length || repair.outcome !== null)
          throw new Error(
            "Sync existing work and use an open confirmed case before changing fields.",
          );
        if (intent.kind === "claim") {
          if (repair.assigned_to !== null)
            throw new Error("Case already assigned.");
        } else {
          if (intent.kind !== "reassign" && !repair.assigned_to)
            throw new Error("Assignment required.");
          if (
            snapshot.role === "repairer" &&
            (intent.kind === "close" ||
              intent.kind === "reassign" ||
              repair.assigned_to !== session.accountId)
          )
            throw new Error("Case permission denied.");
        }
      } else {
        if (!repair && !chain.some((c) => c.intent.kind === "create"))
          throw new Error(
            "Note requires a confirmed case or provisional intake.",
          );
        if (
          snapshot.role === "repairer" &&
          repair?.assigned_to !== session.accountId
        )
          throw new Error("Notes require your confirmed assignment.");
      }
      const command: PendingTeamCommand = {
        accountId: session.accountId,
        eventId,
        commandId: intent.commandId,
        intent,
        baseVersion: repair?.version ?? 0,
        base: repair ?? null,
        dependsOn: chain.at(-1)?.commandId ?? null,
        ordinal: (pending.at(-1)?.ordinal ?? 0) + 1,
      };
      await teamCache.commands.add(command);
      return command;
    },
  );
}
