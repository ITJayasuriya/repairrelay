import {
  acquireTeamSyncLease,
  renewTeamSyncLease,
  releaseTeamSyncLease,
} from "../local/team-sync-lease";
import { cacheTeamPage, type Session } from "../local/team-cache";
import { readTeamWorkspace } from "../local/team-outbox";
import {
  TeamConflictError,
  acknowledgeTeamDelivery,
  parseTeamReceipt,
  prepareTeamDelivery,
  recordTeamConflict,
  type TeamEnvelope,
} from "../local/team-delivery";

// The auth adapter must bind a fixed verified account/token to this transport.
// Never supply a client that can silently switch its bearer identity mid-request.
export type TeamTransport = {
  accountId: string;
  apply: (envelope: TeamEnvelope) => Promise<unknown>;
  pull: (eventId: string, after: number) => Promise<unknown>;
};

// One bounded foreground pass; caller owns visible errors/retry and reconnect hints.
// Server idempotency and IndexedDB CAS remain the safety net across competing tabs.
export async function syncTeamEvent(
  session: Session,
  eventId: string,
  transport: TeamTransport,
) {
  const lease = await acquireTeamSyncLease(session, eventId);
  try {
    const guard = async () => {
      if (transport.accountId !== session.accountId)
        throw new Error("Wrong transport account.");
      await renewTeamSyncLease(session, lease);
    };
    const pull = async (through?: number) => {
      for (let page = 0; page < 20; page++) {
        await guard();
        const { snapshot } = await readTeamWorkspace(session, eventId);
        if (through !== undefined && snapshot.cursor >= through) return;
        const input = await transport.pull(eventId, snapshot.cursor);
        await guard();
        await cacheTeamPage(session, eventId, snapshot.cursor, input);
        const current = await readTeamWorkspace(session, eventId);
        if (through !== undefined && current.snapshot.cursor >= through) return;
        if (current.snapshot.cursor === snapshot.cursor) {
          if (through !== undefined)
            throw new Error("Receipt is ahead of the feed.");
          return;
        }
      }
      throw new Error("Team feed batch limit reached. Sync again to continue.");
    };
    const blockedCases = new Set<string>();
    let conflict: TeamConflictError | undefined;
    for (let sent = 0; sent < 500; sent++) {
      await guard();
      const envelope = await prepareTeamDelivery(
        session,
        eventId,
        blockedCases,
      );
      if (!envelope) {
        await pull();
        if (conflict) throw conflict;
        return;
      }
      await guard();
      const result = await transport.apply(envelope);
      // Validate before any subsequent request, including rejecting conflicts/errors.
      let receipt;
      try {
        receipt = parseTeamReceipt(session, envelope, result);
      } catch (cause) {
        if (!(cause instanceof TeamConflictError)) throw cause;
        // A version conflict blocks this chain, not unrelated tickets. Other errors
        // still stop the pass because account, transport or storage may be unsafe.
        await guard();
        await recordTeamConflict(session, envelope, cause.serverCase);
        blockedCases.add(envelope.p_case_id);
        conflict = cause;
        await pull();
        continue;
      }
      await guard();
      const { snapshot } = await readTeamWorkspace(session, eventId);
      // An adjacent receipt covers exactly the next committed feed entry.
      // Any gap still requires the feed, including intervening tombstones.
      if (receipt.seq === snapshot.cursor + 1)
        await cacheTeamPage(session, eventId, snapshot.cursor, {
          cursor: receipt.seq,
          changes: [
            {
              seq: receipt.seq,
              case_id: envelope.p_case_id,
              kind: envelope.p_kind,
              data: receipt,
            },
          ],
        });
      else await pull(receipt.seq);
      await acknowledgeTeamDelivery(session, envelope, receipt);
    }
    if (conflict) throw conflict;
  } finally {
    await releaseTeamSyncLease(lease);
  }
}
