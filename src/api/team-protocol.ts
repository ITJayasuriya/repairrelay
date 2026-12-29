import { z } from "zod";
import { TeamRequestError } from "./team-error";

export const teamSchemaVersion = 1;
const versions = z
  .array(z.number().int().positive().max(2147483647))
  .min(1)
  .max(20);
const protocolSchema = z.object({
  command_versions: versions,
  snapshot_versions: versions,
});

export function requireTeamProtocol(input: unknown) {
  const parsed = protocolSchema.safeParse(input);
  if (!parsed.success) throw new TeamRequestError("rejected");
  if (
    !parsed.data.command_versions.includes(teamSchemaVersion) ||
    !parsed.data.snapshot_versions.includes(teamSchemaVersion)
  )
    throw new TeamRequestError("update_required");
}

// Check before schema parsing: unknown data stays intact for manual recovery.
export function requireTeamVersion(version: unknown) {
  if (
    typeof version === "number" &&
    Number.isInteger(version) &&
    version !== teamSchemaVersion
  )
    throw new TeamRequestError("update_required");
}
