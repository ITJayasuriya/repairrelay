import { z } from "zod";
import { parseTeamBootstrap } from "../api/team-contract";
import { requireActive, teamCache, type Session } from "./team-cache";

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
]);
export type TeamIntent = z.infer<typeof teamIntentSchema>;
export type PendingTeamCommand = {
  accountId: string;
  eventId: string;
  commandId: string;
  intent: TeamIntent;
  baseVersion: number;
  dependsOn: string | null;
  ordinal: number;
};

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
      // Provisional intake and notes remain separate from confirmed server fields.
      return { snapshot, pending };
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
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    async () => {
      const { snapshot, pending } = await readTeamWorkspace(session, eventId);
      const previous = pending.find((c) => c.commandId === intent.commandId);
      if (previous) {
        if (JSON.stringify(previous.intent) !== JSON.stringify(intent))
          throw new Error(
            "Command identity was reused with different content.",
          );
        return previous;
      }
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
        dependsOn: chain.at(-1)?.commandId ?? null,
        ordinal: (pending.at(-1)?.ordinal ?? 0) + 1,
      };
      await teamCache.commands.add(command);
      return command;
    },
  );
}
