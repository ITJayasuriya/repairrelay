import { z } from "zod";
import {
  closeEventSchema,
  eventCloseReceiptSchema,
  parseEventCloseReceipt,
  type TeamEventCloseTransport,
  type EventCloseReceipt,
} from "../api/team-event-close";
import {
  cacheTeamBootstrap,
  readTeamEvent,
  requireActive,
  teamCache,
  type Session,
} from "./team-cache";
import { parseTeamBootstrap } from "../api/team-contract";

const closureSchema = closeEventSchema.safeExtend({
  accountId: z.uuid(),
  result: eventCloseReceiptSchema.nullable(),
  reviewedAt: z.iso.datetime().nullable(),
});
export type TeamEventClosure = z.infer<typeof closureSchema>;
export function parseEventClosure(input: unknown): TeamEventClosure {
  const row = closureSchema.parse(input);
  if (row.result !== null) parseEventCloseReceipt(row.result, row);
  if (row.reviewedAt !== null && row.result?.status !== "conflict")
    throw new Error("Inconsistent close review.");
  return row;
}

export async function readEventClosures(session: Session, eventId: string) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.closures,
    async () => {
      await requireActive(session);
      return (
        await teamCache.closures
          .where("[accountId+eventId]")
          .equals([session.accountId, eventId])
          .toArray()
      ).map(parseEventClosure);
    },
  );
}

export async function requireNoPendingClosure(
  session: Session,
  eventId: string,
) {
  if (
    (await readEventClosures(session, eventId)).some(
      (row) => row.result === null,
    )
  )
    throw new Error(
      "Resolve the saved event close request before saving more work for this event.",
    );
}

export async function readEventCloseReview(session: Session, eventId: string) {
  return teamCache.transaction(
    "r",
    [
      teamCache.control,
      teamCache.events,
      teamCache.commands,
      teamCache.memberships,
      teamCache.creations,
      teamCache.closures,
    ],
    async () => {
      const snapshot = await readTeamEvent(session, eventId);
      if (!snapshot)
        throw new Error("Download the event before reviewing closure.");
      const member = await teamCache.memberships.get([
        session.accountId,
        eventId,
      ]);
      const creation = await teamCache.creations.get(session.accountId);
      return {
        snapshot,
        pendingCount: await teamCache.commands
          .where("[accountId+eventId]")
          .equals([session.accountId, eventId])
          .count(),
        membershipPending: Boolean(
          member && !Number.isSafeInteger(member.result),
        ),
        creationPending:
          creation?.input.id === eventId && creation.result === null,
        requests: await readEventClosures(session, eventId),
      };
    },
  );
}

// Read the checklist preconditions and reserve closure against concurrent device writes.
export async function queueEventClosure(session: Session, input: unknown) {
  const value = closeEventSchema.parse(input);
  return teamCache.transaction(
    "rw",
    [
      teamCache.control,
      teamCache.events,
      teamCache.commands,
      teamCache.memberships,
      teamCache.creations,
      teamCache.closures,
    ],
    async () => {
      const rows = await readEventClosures(session, value.eventId);
      const previous = rows.find((row) => row.commandId === value.commandId);
      if (previous) {
        if (
          JSON.stringify(closeEventSchema.parse(previous)) !==
          JSON.stringify(value)
        )
          throw new Error("Close identity was reused with different content.");
        return previous;
      }
      if (rows.some((row) => row.result === null))
        throw new Error("Resolve the saved close request first.");
      const { snapshot, pendingCount, membershipPending, creationPending } =
        await readEventCloseReview(session, value.eventId);
      if (
        snapshot.role === "repairer" ||
        snapshot.event.status !== "open" ||
        snapshot.cursor !== value.expectedChangeSeq ||
        snapshot.event.membership_version !== value.expectedMembershipVersion ||
        snapshot.cases.some((repair) => repair.outcome === null) ||
        membershipPending ||
        creationPending ||
        pendingCount > 0
      )
        throw new Error(
          "Refresh and review the open event. Finish outcomes and sync this device’s case and member work before closing.",
        );
      const row = {
        ...value,
        accountId: session.accountId,
        result: null,
        reviewedAt: null,
      };
      await teamCache.closures.add(row);
      return row;
    },
  );
}

export async function deliverEventClosure(
  session: Session,
  eventId: string,
  commandId: string,
  transport: TeamEventCloseTransport,
) {
  if (transport.accountId !== session.accountId)
    throw new Error("Team account changed. Confirm your sign-in again.");
  const row = (await readEventClosures(session, eventId)).find(
    (item) => item.commandId === commandId,
  );
  if (!row) throw new Error("Save a close request before sending.");
  if (row.result !== null) return row.result;
  const result = parseEventCloseReceipt(
    await transport.closeEvent(closeEventSchema.parse(row)),
    row,
  );
  await readEventClosures(session, eventId);
  // Pull a full confirmed snapshot; a receipt alone cannot advance past unseen changes.
  const snapshot = parseTeamBootstrap(
    await transport.bootstrap(eventId),
    eventId,
  );
  await completeEventClosure(session, row, result, snapshot);
  return result;
}

// A fresh changed/closed event proves the original precondition cannot mutate again.
// This does not undo a close that may already have committed with a lost response.
export async function reviewEventClosure(
  session: Session,
  eventId: string,
  commandId: string,
  transport: TeamEventCloseTransport,
) {
  if (transport.accountId !== session.accountId)
    throw new Error("Team account changed. Confirm your sign-in again.");
  const row = (await readEventClosures(session, eventId)).find(
    (item) => item.commandId === commandId,
  );
  if (!row || row.result !== null)
    throw new Error("Saved request changed. Review it again.");
  const snapshot = parseTeamBootstrap(
    await transport.bootstrap(eventId),
    eventId,
  );
  const result = parseEventCloseReceipt(
    { status: "conflict", event: snapshot.event },
    row,
  );
  await completeEventClosure(
    session,
    row,
    result,
    snapshot,
    new Date().toISOString(),
  );
}

async function completeEventClosure(
  session: Session,
  row: TeamEventClosure,
  result: EventCloseReceipt,
  snapshot: ReturnType<typeof parseTeamBootstrap>,
  reviewedAt: string | null = null,
) {
  if (
    snapshot.cursor < result.event.change_seq ||
    snapshot.event.membership_version < result.event.membership_version ||
    (result.status === "applied" && snapshot.event.status !== "closed")
  )
    throw new Error(
      "Close receipt is ahead of the snapshot. Retry the saved request.",
    );
  await teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.events,
    teamCache.closures,
    async () => {
      const current = (await readEventClosures(session, row.eventId)).find(
        (item) => item.commandId === row.commandId,
      );
      if (
        !current ||
        JSON.stringify(closeEventSchema.parse(current)) !==
          JSON.stringify(closeEventSchema.parse(row))
      )
        throw new Error(
          "Saved close request changed. Refresh before continuing.",
        );
      if (
        current.result &&
        JSON.stringify(current.result) !== JSON.stringify(result)
      )
        throw new Error(
          "Close receipt changed. Preserve device work for review.",
        );
      await cacheTeamBootstrap(session, row.eventId, snapshot);
      await teamCache.closures.put({ ...current, result, reviewedAt });
    },
  );
}
