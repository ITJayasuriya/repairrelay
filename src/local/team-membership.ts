import { z } from "zod";
import {
  parseMembershipVersion,
  setMemberSchema,
  type TeamMemberTransport,
} from "../api/team-members";
import { requireActive, teamCache, type Session } from "./team-cache";

const membershipSchema = z
  .object({
    accountId: z.uuid(),
    eventId: z.uuid(),
    commandId: z.uuid(),
    input: setMemberSchema,
    result: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable(),
  })
  .refine((row) => row.eventId === row.input.eventId);
export type TeamMembership = z.infer<typeof membershipSchema>;

export async function readMembership(session: Session, eventId: string) {
  z.uuid().parse(eventId);
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.memberships,
    async () => {
      await requireActive(session);
      const row = await teamCache.memberships.get([session.accountId, eventId]);
      return row ? membershipSchema.parse(row) : null;
    },
  );
}

// Serialize unresolved edits per event, including edits from another tab.
export async function queueMembership(
  session: Session,
  commandId: string,
  input: unknown,
) {
  const value = setMemberSchema.parse(input);
  z.uuid().parse(commandId);
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.memberships,
    async () => {
      const previous = await readMembership(session, value.eventId);
      if (previous?.commandId === commandId) {
        if (JSON.stringify(previous.input) !== JSON.stringify(value))
          throw new Error(
            "Membership identity was reused with different content.",
          );
        return previous;
      }
      if (previous && previous.result === null)
        throw new Error(
          "Resolve the saved membership request before another edit.",
        );
      const row = {
        accountId: session.accountId,
        eventId: value.eventId,
        commandId,
        input: value,
        result: null,
      };
      await teamCache.memberships.put(row);
      return row;
    },
  );
}

export async function deliverMembership(
  session: Session,
  eventId: string,
  transport: TeamMemberTransport & { accountId: string },
) {
  if (transport.accountId !== session.accountId)
    throw new Error("Team account changed. Confirm your sign-in again.");
  const row = await readMembership(session, eventId);
  if (!row) throw new Error("Save a membership request before sending.");
  if (row.result !== null) return row.result;
  // Retry the original precondition and payload; never rebase a stale membership edit.
  const result = parseMembershipVersion(
    await transport.setMember(row.input),
    row.input.expectedVersion,
  );
  await teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.memberships,
    async () => {
      const current = await readMembership(session, eventId);
      if (
        !current ||
        current.commandId !== row.commandId ||
        JSON.stringify(current.input) !== JSON.stringify(row.input)
      )
        throw new Error("Saved membership changed. Refresh before continuing.");
      await teamCache.memberships.put({ ...current, result });
    },
  );
  return result;
}
