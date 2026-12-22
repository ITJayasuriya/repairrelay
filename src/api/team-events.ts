import { z } from "zod";
import { teamEventSchema } from "./team-contract";

export const createEventSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(120),
  eventDate: z.iso.date(),
  timezone: z.string().min(1).max(80),
});
export type CreateTeamEvent = z.infer<typeof createEventSchema>;
export type TeamEvent = z.infer<typeof teamEventSchema>;
export interface TeamEventTransport {
  listEvents(after?: string): Promise<TeamEvent[]>;
  createEvent(input: CreateTeamEvent): Promise<TeamEvent>;
}

// UUID keyset order is stable when event titles or dates change between pages.
export function parseEventList(input: unknown, after?: string): TeamEvent[] {
  const events = z.array(teamEventSchema).max(50).parse(input);
  let previous = after?.toLowerCase();
  for (const event of events) {
    const id = event.id.toLowerCase();
    if (previous && id <= previous)
      throw new Error("Invalid event page order.");
    previous = id;
  }
  return events;
}
