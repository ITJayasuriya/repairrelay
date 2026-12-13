import { z } from "zod";
import { requireActive, teamCache, type Session } from "./team-cache";

const leaseSchema = z.object({
  accountId: z.uuid(),
  eventId: z.uuid(),
  generation: z.uuid(),
  owner: z.uuid(),
  expiresAt: z.number().finite(),
});
export type TeamSyncLease = z.infer<typeof leaseSchema>;

// Renew at request boundaries. Transport timeout is 15s; a suspended tab must
// stop after 60s and let another pass retry the original frozen commands.
export async function acquireTeamSyncLease(session: Session, eventId: string) {
  z.uuid().parse(eventId);
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.leases,
    async () => {
      await requireActive(session);
      const stored = await teamCache.leases.get([session.accountId, eventId]);
      const previous = stored ? leaseSchema.parse(stored) : undefined;
      if (
        previous &&
        previous.generation === session.generation &&
        previous.expiresAt > Date.now()
      )
        throw new Error(
          "Another tab is syncing this event. Retry after it finishes.",
        );
      const lease: TeamSyncLease = {
        ...session,
        eventId,
        owner: crypto.randomUUID(),
        expiresAt: Date.now() + 60000,
      };
      await teamCache.leases.put(lease);
      return lease;
    },
  );
}

export async function renewTeamSyncLease(
  session: Session,
  lease: TeamSyncLease,
) {
  await teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.leases,
    async () => {
      await requireActive(session);
      const stored = await teamCache.leases.get([
        lease.accountId,
        lease.eventId,
      ]);
      const current = stored ? leaseSchema.parse(stored) : undefined;
      if (
        !current ||
        current.owner !== lease.owner ||
        current.generation !== session.generation ||
        current.expiresAt <= Date.now()
      )
        throw new Error(
          "Sync lease expired or changed. Pending work is retained; retry.",
        );
      await teamCache.leases.put({ ...current, expiresAt: Date.now() + 60000 });
    },
  );
}

export async function releaseTeamSyncLease(lease: TeamSyncLease) {
  await teamCache.transaction("rw", teamCache.leases, async () => {
    const current = await teamCache.leases.get([
      lease.accountId,
      lease.eventId,
    ]);
    if (current?.owner === lease.owner)
      await teamCache.leases.delete([lease.accountId, lease.eventId]);
  });
}
