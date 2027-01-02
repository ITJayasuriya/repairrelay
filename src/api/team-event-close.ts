import { z } from "zod";
import { teamEventSchema } from "./team-contract";

const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const closeEventSchema = z.object({
  eventId: z.uuid(),
  commandId: z.uuid(),
  expectedChangeSeq: counter.max(Number.MAX_SAFE_INTEGER - 1),
  expectedMembershipVersion: counter,
});
export type CloseEventInput = z.infer<typeof closeEventSchema>;
export const eventCloseReceiptSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("applied"),
    seq: counter.positive(),
    event: teamEventSchema,
  }),
  z.object({ status: z.literal("conflict"), event: teamEventSchema }),
]);
export type EventCloseReceipt = z.infer<typeof eventCloseReceiptSchema>;
export interface TeamEventCloseTransport {
  accountId: string;
  closeEvent(input: CloseEventInput): Promise<unknown>;
  bootstrap(eventId: string): Promise<unknown>;
}

export function parseEventCloseReceipt(
  input: unknown,
  request: CloseEventInput,
) {
  const result = eventCloseReceiptSchema.parse(input);
  if (
    result.event.id !== request.eventId ||
    (result.status === "applied"
      ? result.event.status !== "closed" ||
        result.seq !== request.expectedChangeSeq + 1 ||
        result.event.change_seq !== result.seq ||
        result.event.membership_version !== request.expectedMembershipVersion
      : result.event.change_seq < request.expectedChangeSeq ||
        result.event.membership_version < request.expectedMembershipVersion ||
        (result.event.status === "open" &&
          result.event.change_seq === request.expectedChangeSeq &&
          result.event.membership_version ===
            request.expectedMembershipVersion))
  )
    throw new Error(
      "Inconsistent event close receipt. Original request retained.",
    );
  return result;
}
