import { z } from "zod";
import {
  deleteEventSchema,
  eventDeleteReceiptSchema,
  parseEventDeleteReceipt,
  type TeamEventDeleteTransport,
} from "../api/team-event-delete";
import {
  requireActive,
  readTeamEvent,
  teamCache,
  type Session,
} from "./team-cache";
import { readEventClosures } from "./team-event-close";

const deletionSchema = deleteEventSchema.safeExtend({
  accountId: z.uuid(),
  result: eventDeleteReceiptSchema.nullable(),
});
export type TeamEventDeletion = z.infer<typeof deletionSchema>;
export function parseEventDeletion(input: unknown) {
  const row = deletionSchema.parse(input);
  if (row.result) parseEventDeleteReceipt(row.result, row, row.accountId);
  return row;
}
export async function readEventDeletions(session: Session, eventId: string) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.deletions,
    async () => {
      await requireActive(session);
      return (
        await teamCache.deletions
          .where("[accountId+eventId]")
          .equals([session.accountId, eventId])
          .toArray()
      ).map(parseEventDeletion);
    },
  );
}

export async function requireNoPendingEventChange(
  session: Session,
  eventId: string,
) {
  if (
    await teamCache.deletions
      .where("[accountId+eventId]")
      .equals([session.accountId, eventId])
      .filter((row) => row.result === null)
      .count()
  )
    throw new Error(
      "Resolve the saved deletion request before saving more work for this event.",
    );
  if (
    (await readEventClosures(session, eventId)).some(
      (row) => row.result === null,
    )
  )
    throw new Error(
      "Resolve the saved event close request before saving more work for this event.",
    );
}

// Include all stores so checklist, reservation, purge and session fence are atomic.
const retentionStores = [
  teamCache.control,
  teamCache.events,
  teamCache.commands,
  teamCache.deliveries,
  teamCache.memberships,
  teamCache.membershipReviews,
  teamCache.creations,
  teamCache.closures,
  teamCache.deletions,
  teamCache.leases,
];
export async function readEventRetentionReview(
  session: Session,
  eventId: string,
) {
  return teamCache.transaction("r", retentionStores, async () => {
    const snapshot = await readTeamEvent(session, eventId);
    if (!snapshot)
      throw new Error("Open a saved event before reviewing its retention.");
    const membership = await teamCache.memberships.get([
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
        membership && !Number.isSafeInteger(membership.result),
      ),
      creationPending:
        creation?.input.id === eventId && creation.result === null,
      closurePending: (await readEventClosures(session, eventId)).some(
        (row) => row.result === null,
      ),
      requests: await readEventDeletions(session, eventId),
    };
  });
}
function requireNoPendingWork(
  review: Awaited<ReturnType<typeof readEventRetentionReview>>,
) {
  if (
    review.pendingCount ||
    review.membershipPending ||
    review.creationPending ||
    review.closurePending
  )
    throw new Error(
      "Sync or resolve this device’s pending case, member, setup and close requests first. Recovery downloads do not resolve requests.",
    );
}
export async function queueEventDeletion(session: Session, input: unknown) {
  const value = deleteEventSchema.parse(input);
  return teamCache.transaction("rw", retentionStores, async () => {
    const review = await readEventRetentionReview(session, value.eventId);
    const previous = review.requests.find(
      (row) => row.commandId === value.commandId,
    );
    if (previous) {
      if (
        JSON.stringify(deleteEventSchema.parse(previous)) !==
        JSON.stringify(value)
      )
        throw new Error("Deletion identity was reused with different content.");
      return previous;
    }
    requireNoPendingWork(review);
    if (
      review.requests.some((row) => row.result === null) ||
      review.snapshot.role !== "owner" ||
      review.snapshot.event.owner_id !== session.accountId ||
      review.snapshot.event.status !== "closed" ||
      review.snapshot.cursor !== value.expectedChangeSeq ||
      review.snapshot.event.membership_version !==
        value.expectedMembershipVersion
    )
      throw new Error(
        "Refresh the closed event as its owner and review the deletion checklist again.",
      );
    const row = { ...value, accountId: session.accountId, result: null };
    await teamCache.deletions.add(row);
    return row;
  });
}
export async function deliverEventDeletion(
  session: Session,
  eventId: string,
  commandId: string,
  transport: TeamEventDeleteTransport,
) {
  if (transport.accountId !== session.accountId)
    throw new Error("Team account changed. Confirm sign-in again.");
  const row = (await readEventDeletions(session, eventId)).find(
    (row) => row.commandId === commandId,
  );
  if (!row) throw new Error("Save the deletion request before sending.");
  if (row.result) return row.result;
  const result = parseEventDeleteReceipt(
    await transport.deleteEvent(deleteEventSchema.parse(row)),
    row,
    session.accountId,
  );
  await teamCache.transaction("rw", retentionStores, async () => {
    const current = (await readEventDeletions(session, eventId)).find(
      (item) => item.commandId === commandId,
    );
    if (!current || JSON.stringify(current) !== JSON.stringify(row))
      throw new Error(
        "Saved deletion changed. Retry with the current request.",
      );
    if (result.status !== "conflict") {
      requireNoPendingWork(await readEventRetentionReview(session, eventId));
      await removeEventCopy(session, eventId);
    }
    await teamCache.deletions.put({ ...current, result });
    if (result.status !== "conflict")
      await teamCache.control.put({
        id: "active",
        session: null,
        notice:
          "Server deletion confirmed. This account’s event copy was cleared from this device. Confirm sign-in again to continue with remaining saved events.",
      });
  });
  return result;
}

// For every volunteer, including a revoked member: clear only this account's device copy.
// Invalidate the whole device session so an older in-flight response cannot restore it.
export async function clearTeamEventCopy(session: Session, eventId: string) {
  return teamCache.transaction("rw", retentionStores, async () => {
    const review = await readEventRetentionReview(session, eventId);
    requireNoPendingWork(review);
    if (review.requests.some((row) => row.result === null))
      throw new Error(
        "Resolve the saved deletion request before clearing this copy.",
      );
    await removeEventCopy(session, eventId);
    await teamCache.control.put({
      id: "active",
      session: null,
      notice:
        "Event copy cleared from this device for this account. The server and other devices were unchanged. Confirm sign-in again to continue with remaining saved events.",
    });
  });
}
async function removeEventCopy(session: Session, eventId: string) {
  const key: [string, string] = [session.accountId, eventId];
  await teamCache.events.delete(key);
  await teamCache.memberships.delete(key);
  await teamCache.leases.delete(key);
  for (const table of [
    teamCache.commands,
    teamCache.deliveries,
    teamCache.closures,
    teamCache.deletions,
  ])
    await table.where("[accountId+eventId]").equals(key).delete();
  await teamCache.membershipReviews
    .where("accountId")
    .equals(session.accountId)
    .filter((row) => row.eventId === eventId)
    .delete();
  const creation = await teamCache.creations.get(session.accountId);
  if (creation?.input.id === eventId)
    await teamCache.creations.delete(session.accountId);
}
