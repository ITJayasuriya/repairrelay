import { z } from "zod";
import { closeEventSchema } from "./team-event-close";
import { teamEventSchema } from "./team-contract";

export const deleteEventSchema = closeEventSchema;
export type DeleteEventInput = z.infer<typeof deleteEventSchema>;
export const eventDeleteReceiptSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("deleted"),
      event_id: z.uuid(),
      owner_id: z.uuid(),
      command_id: z.uuid(),
      deleted_at: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z
    .object({
      status: z.literal("already-deleted"),
      event_id: z.uuid(),
      owner_id: z.uuid(),
      deleted_at: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z.object({ status: z.literal("conflict"), event: teamEventSchema }),
]);
export type EventDeleteReceipt = z.infer<typeof eventDeleteReceiptSchema>;
export interface TeamEventDeleteTransport {
  accountId: string;
  deleteEvent(input: DeleteEventInput): Promise<unknown>;
}
export function parseEventDeleteReceipt(
  input: unknown,
  request: DeleteEventInput,
  accountId: string,
) {
  const result = eventDeleteReceiptSchema.parse(input);
  if (
    result.status === "conflict"
      ? result.event.id !== request.eventId ||
        result.event.owner_id !== accountId ||
        result.event.status !== "closed" ||
        result.event.change_seq < request.expectedChangeSeq ||
        result.event.membership_version < request.expectedMembershipVersion ||
        (result.event.change_seq === request.expectedChangeSeq &&
          result.event.membership_version === request.expectedMembershipVersion)
      : result.event_id !== request.eventId ||
        result.owner_id !== accountId ||
        (result.status === "deleted" && result.command_id !== request.commandId)
  )
    throw new Error("Inconsistent deletion receipt. Saved request retained.");
  return result;
}
