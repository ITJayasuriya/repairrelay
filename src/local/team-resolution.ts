import { z } from "zod";
import { teamCaseSchema } from "../api/team-contract";
import { teamCache, type Session } from "./team-cache";
import { deliverySchema } from "./team-delivery";
import {
  queueTeamIntent,
  readTeamWorkspace,
  teamIntentSchema,
} from "./team-outbox";
import {
  acquireTeamSyncLease,
  releaseTeamSyncLease,
  renewTeamSyncLease,
} from "./team-sync-lease";

// Resolve only a known server rejection, never an ambiguous lost response.
// null keeps confirmed fields; a replacement has a fresh identity and explicit intent.
export async function resolveTeamConflict(
  session: Session,
  eventId: string,
  commandId: string,
  reviewedInput: unknown,
  replacementInput: unknown,
) {
  const reviewed = teamCaseSchema.parse(reviewedInput);
  const replacement =
    replacementInput === null ? null : teamIntentSchema.parse(replacementInput);
  z.uuid().parse(commandId);
  const lease = await acquireTeamSyncLease(session, eventId);
  try {
    return await teamCache.transaction(
      "rw",
      [
        teamCache.control,
        teamCache.events,
        teamCache.commands,
        teamCache.deliveries,
        teamCache.leases,
        teamCache.closures,
        teamCache.deletions,
      ],
      async () => {
        await renewTeamSyncLease(session, lease);
        const { snapshot, pending } = await readTeamWorkspace(session, eventId);
        const key: [string, string, string] = [
          session.accountId,
          eventId,
          commandId,
        ];
        const delivery = deliverySchema.parse(
          await teamCache.deliveries.get(key),
        );
        const command = pending.find((c) => c.commandId === commandId);
        const current = snapshot.cases.find((c) => c.id === reviewed.id);
        if (
          !command ||
          command.dependsOn !== null ||
          !delivery.conflict ||
          delivery.result ||
          delivery.resolution ||
          delivery.accountId !== session.accountId ||
          delivery.eventId !== eventId ||
          delivery.commandId !== commandId ||
          delivery.envelope.p_case_id !== reviewed.id ||
          delivery.envelope.p_event_id !== eventId ||
          delivery.envelope.p_command_id !== commandId ||
          delivery.envelope.p_base_version !== command.baseVersion ||
          delivery.envelope.p_kind !== command.intent.kind ||
          JSON.stringify(delivery.envelope.p_payload) !==
            JSON.stringify(command.intent.payload) ||
          command.intent.caseId !== reviewed.id ||
          JSON.stringify(current) !== JSON.stringify(reviewed) ||
          reviewed.version < delivery.conflict.version ||
          snapshot.event.status !== "open"
        )
          throw new Error(
            "Conflict review changed. Sync and review again; pending work is retained.",
          );
        if (
          !["claim", "status", "reassign", "close"].includes(
            command.intent.kind,
          )
        )
          throw new Error("This command requires manual recovery review.");
        if (
          replacement &&
          (replacement.commandId === commandId ||
            replacement.caseId !== reviewed.id ||
            replacement.kind !== command.intent.kind)
        )
          throw new Error(
            "Resolution requires a fresh identity for the same ticket and operation.",
          );
        const chain = pending.filter((c) => c.intent.caseId === reviewed.id);
        for (const dependent of chain.slice(1)) {
          if (
            dependent.intent.kind !== "note" ||
            (await teamCache.deliveries.get([
              session.accountId,
              eventId,
              dependent.commandId,
            ]))
          )
            throw new Error("Dependent work requires manual recovery review.");
        }
        // Remove/requeue inside one transaction to reuse canonical permission and queue guards.
        await teamCache.commands.bulkDelete(
          chain.map((c) => [session.accountId, eventId, c.commandId]),
        );
        await teamCache.deliveries.put({
          ...delivery,
          resolution: {
            command,
            reviewed,
            replacementId: replacement?.commandId ?? null,
          },
        });
        if (replacement) await queueTeamIntent(session, eventId, replacement);
        for (const dependent of chain.slice(1))
          await queueTeamIntent(session, eventId, dependent.intent);
        return readTeamWorkspace(session, eventId);
      },
    );
  } finally {
    await releaseTeamSyncLease(lease);
  }
}
