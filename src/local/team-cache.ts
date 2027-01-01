import { requireTeamVersion } from "../api/team-protocol";
import Dexie, { type EntityTable, type Table } from "dexie";
import { z } from "zod";
import type { TeamSyncLease } from "./team-sync-lease";
import type { TeamDelivery } from "./team-delivery";
import type { PendingTeamCommand } from "./team-outbox";
import {
  parseTeamBootstrap,
  parseTeamEventHeader,
  applyTeamPage,
  type TeamSnapshot,
} from "../api/team-contract";

import type { TeamMembership, MembershipReview } from "./team-membership";
import type { TeamEventCreation } from "./team-event-creation";
import type { TeamEventDeletion } from "./team-event-retention";
import type { TeamEventClosure } from "./team-event-close";

export type Session = { accountId: string; generation: string };
type ActiveAccount = { id: "active"; session: Session | null; notice?: string };
export const teamConfirmationSchema = z.object({
  membershipCheckedAt: z.iso.datetime().nullable().default(null),
  queueReceivedAt: z.iso.datetime().nullable().default(null),
});

type CachedEvent = {
  accountId: string;
  eventId: string;
  snapshot: TeamSnapshot;
  // Additive metadata: older clients can read it, older rows have unknown times.
  confirmation?: z.infer<typeof teamConfirmationSchema>;
};

// Auth wiring must call activateTeamAccount on every identity transition, including logout.
// This guard prevents stale work across tabs; it is not authentication or encryption.
export const teamCache = new Dexie("repairrelay-team-cache-v1") as Dexie & {
  deletions: Table<TeamEventDeletion, [string, string, string]>;
  closures: Table<TeamEventClosure, [string, string, string]>;
  memberships: Table<TeamMembership, [string, string]>;
  membershipReviews: Table<MembershipReview, [string, string, string]>;
  creations: Table<TeamEventCreation, string>;
  leases: Table<TeamSyncLease, [string, string]>;
  control: EntityTable<ActiveAccount, "id">;
  events: Table<CachedEvent, [string, string]>;
  commands: Table<PendingTeamCommand, [string, string, string]>;
  deliveries: Table<TeamDelivery, [string, string, string]>;
};
teamCache
  .version(1)
  .stores({ control: "id", events: "[accountId+eventId], accountId" });

teamCache.version(2).stores({
  control: "id",
  events: "[accountId+eventId], accountId",
  commands: "[accountId+eventId+commandId], [accountId+eventId]",
});

teamCache.version(3).stores({
  control: "id",
  events: "[accountId+eventId], accountId",
  commands: "[accountId+eventId+commandId], [accountId+eventId]",
  deliveries: "[accountId+eventId+commandId], [accountId+eventId]",
});

teamCache.version(4).stores({
  leases: "[accountId+eventId]",
});

teamCache.version(5).stores({ creations: "accountId" });
teamCache.version(6).stores({ memberships: "[accountId+eventId], accountId" });
teamCache.version(7).stores({
  membershipReviews: "[accountId+eventId+commandId], accountId",
});
teamCache.version(8).stores({
  closures: "[accountId+eventId+commandId], [accountId+eventId], accountId",
});

teamCache.version(9).stores({
  deletions: "[accountId+eventId+commandId], [accountId+eventId], accountId",
});

export async function activateTeamAccount(
  accountId: string | null,
): Promise<Session | null> {
  if (accountId !== null) z.uuid().parse(accountId);
  return teamCache.transaction("rw", teamCache.control, async () => {
    const current = (await teamCache.control.get("active"))?.session;
    const session =
      accountId === null
        ? null
        : current?.accountId === accountId
          ? current
          : { accountId, generation: crypto.randomUUID() };
    await teamCache.control.put({ id: "active", session });
    return session;
  });
}

// A reload can reopen this device's last active account, never create authority
// from an SDK cache. Signing out or switching accounts invalidates this fence.
export async function readActiveTeamAccount() {
  const session = (await teamCache.control.get("active"))?.session;
  return session
    ? z.object({ accountId: z.uuid(), generation: z.uuid() }).parse(session)
    : null;
}

export async function retainTeamAccount(accountId: string) {
  z.uuid().parse(accountId);
  await teamCache.transaction("rw", teamCache.control, async () => {
    const current = await readActiveTeamAccount();
    if (current && current.accountId !== accountId)
      await teamCache.control.put({ id: "active", session: null });
  });
}

export async function listCachedTeamEvents(session: Session) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.events,
    async () => {
      await requireActive(session);
      return (
        await teamCache.events
          .where("accountId")
          .equals(session.accountId)
          .toArray()
      ).map((row) => parseTeamEventHeader(row.snapshot, row.eventId));
    },
  );
}

export async function requireActive(session: Session) {
  const active = await teamCache.control.get("active");
  const current = active?.session;
  if (
    !current ||
    current.accountId !== session.accountId ||
    current.generation !== session.generation
  )
    throw new Error(
      active?.notice ??
        "Account or device storage changed. Confirm your sign-in again. Work is retained.",
    );
}

export async function readTeamEvent(session: Session, eventId: string) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.events,
    async () => {
      await requireActive(session);
      const row = await teamCache.events.get([session.accountId, eventId]);
      return row ? parseTeamBootstrap(row.snapshot, eventId) : undefined;
    },
  );
}

export async function cacheTeamBootstrap(
  session: Session,
  eventId: string,
  input: unknown,
) {
  const snapshot = parseTeamBootstrap(input, eventId);
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    async () => {
      await requireActive(session);
      const previous = await teamCache.events.get([session.accountId, eventId]);
      if (previous) requireTeamVersion(previous.snapshot.schema_version);
      if (
        previous &&
        (previous.snapshot.cursor > snapshot.cursor ||
          previous.snapshot.event.membership_version >
            snapshot.event.membership_version)
      )
        throw new Error("Stale bootstrap would rewind the team cursor.");
      const receivedAt = new Date().toISOString();
      await teamCache.events.put({
        accountId: session.accountId,
        eventId,
        snapshot,
        confirmation: {
          membershipCheckedAt: receivedAt,
          queueReceivedAt: receivedAt,
        },
      });
    },
  );
}

export async function cacheTeamPage(
  session: Session,
  eventId: string,
  after: number,
  input: unknown,
) {
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    async () => {
      await requireActive(session);
      const row = await teamCache.events.get([session.accountId, eventId]);
      if (!row || row.snapshot.cursor !== after)
        throw new Error("Team cursor changed. Pull again.");
      const snapshot = parseTeamBootstrap(row.snapshot, eventId);
      await teamCache.events.put({
        ...row,
        snapshot: applyTeamPage(snapshot, input),
        confirmation: {
          ...teamConfirmationSchema.parse(row.confirmation ?? {}),
          queueReceivedAt: new Date().toISOString(),
        },
      });
    },
  );
}
