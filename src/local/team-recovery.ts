import { requireActive, teamCache, type Session } from "./team-cache";
import { readEventCreation } from "./team-event-creation";
import { readTeamWorkspace } from "./team-outbox";

// One account-scoped snapshot. No Auth storage or credentials belong in recovery.
// This is a manual recovery record, not an import format or an ORDS export.
export async function exportTeamRecovery(session: Session) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.events,
    teamCache.commands,
    teamCache.deliveries,
    teamCache.creations,
    async () => {
      await requireActive(session);
      const events = await teamCache.events
        .where("accountId")
        .equals(session.accountId)
        .toArray();
      const workspaces = [];
      for (const event of events) {
        const workspace = await readTeamWorkspace(session, event.eventId);
        const deliveries = await teamCache.deliveries
          .where("[accountId+eventId]")
          .equals([session.accountId, event.eventId])
          .toArray();
        workspaces.push({ eventId: event.eventId, ...workspace, deliveries });
      }
      return {
        format: "repairrelay-team-recovery",
        version: 1,
        accountId: session.accountId,
        exportedAt: new Date().toISOString(),
        workspaces,
        eventCreation: await readEventCreation(session),
      };
    },
  );
}
