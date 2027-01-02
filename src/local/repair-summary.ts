import type { SummarySource } from "../domain/repair-summary";
import { exportDemoBackup } from "./demo-store";
import { requireActive, teamCache, type Session } from "./team-cache";
import { readTeamWorkspace } from "./team-outbox";
import { readMembership } from "./team-membership";

export async function readDemoSummary(): Promise<SummarySource> {
  return { mode: "demo", cases: (await exportDemoBackup()).cases };
}

export async function readTeamSummary(
  session: Session,
  eventId: string,
): Promise<SummarySource> {
  return teamCache.transaction(
    "r",
    [
      teamCache.control,
      teamCache.events,
      teamCache.commands,
      teamCache.memberships,
    ],
    async () => {
      await requireActive(session);
      const { snapshot, pending } = await readTeamWorkspace(session, eventId);
      const membership = await readMembership(session, eventId);
      return {
        mode: "team",
        snapshot,
        pendingCount: pending.length,
        membershipPending: membership?.result === null,
      };
    },
  );
}
