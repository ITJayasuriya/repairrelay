import { z } from "zod";
import { teamEventSchema } from "./team-contract";

const version = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const setMemberSchema = z.object({
  eventId: z.uuid(),
  userId: z.uuid(),
  expectedVersion: version,
  role: z.enum(["coordinator", "repairer"]).nullable(),
});
export type SetTeamMember = z.infer<typeof setMemberSchema>;
const rosterSchema = z.object({
  event: teamEventSchema,
  members: z
    .array(
      z.object({
        event_id: z.uuid(),
        user_id: z.uuid(),
        role: z.enum(["coordinator", "repairer"]),
      }),
    )
    .max(50),
});
export type TeamRoster = z.infer<typeof rosterSchema>;
export interface TeamMemberTransport {
  readMembers(eventId: string, after?: string): Promise<TeamRoster>;
  setMember(input: SetTeamMember): Promise<number>;
}
export function parseTeamRoster(
  input: unknown,
  eventId: string,
  after?: string,
): TeamRoster {
  const roster = rosterSchema.parse(input);
  if (roster.event.id.toLowerCase() !== eventId.toLowerCase())
    throw new Error("Inconsistent roster event.");
  let previous = after?.toLowerCase();
  for (const member of roster.members) {
    const id = member.user_id.toLowerCase();
    if (
      member.event_id.toLowerCase() !== eventId.toLowerCase() ||
      id === roster.event.owner_id.toLowerCase() ||
      (previous && id <= previous)
    )
      throw new Error("Inconsistent roster member.");
    previous = id;
  }
  return roster;
}
export function parseMembershipVersion(input: unknown, expected: number) {
  return version.min(expected).parse(input);
}
