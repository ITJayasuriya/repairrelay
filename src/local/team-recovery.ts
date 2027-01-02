import { parseEventDeletion } from "./team-event-retention";
import { teamSchemaVersion } from "../api/team-protocol";
import { requireActive, teamCache, type Session } from "./team-cache";
import { readMembership, parseMembershipReview } from "./team-membership";
import { readEventCreation } from "./team-event-creation";
import { readTeamWorkspace } from "./team-outbox";
import { parseEventClosure } from "./team-event-close";

// One account-scoped snapshot. No Auth storage or credentials belong in recovery.
// This is a manual recovery record, not an import format or an ORDS export.
export async function exportTeamRecovery(session: Session) {
  return teamCache.transaction(
    "r",
    [
      teamCache.control,
      teamCache.events,
      teamCache.commands,
      teamCache.deliveries,
      teamCache.creations,
      teamCache.memberships,
      teamCache.membershipReviews,
      teamCache.closures,
      teamCache.deletions,
    ],
    async () => {
      await requireActive(session);
      const events = await teamCache.events
        .where("accountId")
        .equals(session.accountId)
        .toArray();
      const workspaces = [];
      for (const event of events) {
        // Recovery is for manual review: a future snapshot must remain downloadable
        // even when this older client cannot render it. Never rewrite its contents.
        const workspace =
          event.snapshot.schema_version === teamSchemaVersion
            ? await readTeamWorkspace(session, event.eventId)
            : {
                snapshot: event.snapshot,
                confirmation: event.confirmation,
                pending: await teamCache.commands
                  .where("[accountId+eventId]")
                  .equals([session.accountId, event.eventId])
                  .toArray(),
                warning:
                  "Unsupported snapshot version; original device records for manual review only.",
              };
        const deliveries = await teamCache.deliveries
          .where("[accountId+eventId]")
          .equals([session.accountId, event.eventId])
          .toArray();
        workspaces.push({ eventId: event.eventId, ...workspace, deliveries });
      }
      const memberships = [];
      for (const row of await teamCache.memberships
        .where("accountId")
        .equals(session.accountId)
        .toArray())
        memberships.push(await readMembership(session, row.eventId));
      return {
        format: "repairrelay-team-recovery",
        version: 1,
        accountId: session.accountId,
        exportedAt: new Date().toISOString(),
        workspaces,
        memberships,
        eventDeletions: (
          await teamCache.deletions
            .where("accountId")
            .equals(session.accountId)
            .toArray()
        ).map(parseEventDeletion),
        eventClosures: (
          await teamCache.closures
            .where("accountId")
            .equals(session.accountId)
            .toArray()
        ).map(parseEventClosure),
        membershipReviews: (
          await teamCache.membershipReviews
            .where("accountId")
            .equals(session.accountId)
            .toArray()
        ).map(parseMembershipReview),
        eventCreation: await readEventCreation(session),
      };
    },
  );
}
