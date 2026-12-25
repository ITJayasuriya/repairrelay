import { z } from "zod";
import { createEventSchema, type TeamEventTransport } from "../api/team-events";
import { teamEventSchema } from "../api/team-contract";
import { requireActive, teamCache, type Session } from "./team-cache";

const creationSchema = z.object({
  accountId: z.uuid(),
  input: createEventSchema,
  result: teamEventSchema.nullable(),
});
export type TeamEventCreation = z.infer<typeof creationSchema>;

export async function readEventCreation(session: Session) {
  return teamCache.transaction(
    "r",
    teamCache.control,
    teamCache.creations,
    async () => {
      await requireActive(session);
      const row = await teamCache.creations.get(session.accountId);
      return row ? creationSchema.parse(row) : null;
    },
  );
}

// One unresolved creation per account prevents double-clicks/tabs from allocating new IDs.
export async function queueEventCreation(session: Session, input: unknown) {
  const value = createEventSchema.parse(input);
  return teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.creations,
    async () => {
      const previous = await readEventCreation(session);
      if (previous && previous.input.id === value.id) {
        if (JSON.stringify(previous.input) !== JSON.stringify(value))
          throw new Error("Event identity was reused with different content.");
        return previous;
      }
      if (previous && !previous.result)
        throw new Error("Retry the saved event before creating another event.");
      const row = { accountId: session.accountId, input: value, result: null };
      await teamCache.creations.put(row);
      return row;
    },
  );
}

export async function deliverEventCreation(
  session: Session,
  transport: TeamEventTransport & { accountId: string },
) {
  if (transport.accountId !== session.accountId)
    throw new Error("Team account changed. Confirm your sign-in again.");
  const row = await readEventCreation(session);
  if (!row) throw new Error("Save an event on this device before sending.");
  if (row.result) return row.result;
  // Network runs outside IndexedDB; failures retain the original immutable payload.
  const result = teamEventSchema.parse(await transport.createEvent(row.input));
  if (
    result.id !== row.input.id ||
    result.owner_id !== session.accountId ||
    result.title !== row.input.title ||
    result.event_date !== row.input.eventDate ||
    result.timezone !== row.input.timezone
  )
    throw new Error("Inconsistent created event. Saved request retained.");
  await teamCache.transaction(
    "rw",
    teamCache.control,
    teamCache.creations,
    async () => {
      const current = await readEventCreation(session);
      if (
        !current ||
        JSON.stringify(current.input) !== JSON.stringify(row.input)
      )
        throw new Error("Saved event changed. Refresh before continuing.");
      await teamCache.creations.put({ ...current, result });
    },
  );
  return result;
}
