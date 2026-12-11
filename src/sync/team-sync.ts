import {
  cacheTeamPage,
  requireActive,
  teamCache,
  type Session,
} from "../local/team-cache";
import { readTeamWorkspace } from "../local/team-outbox";
import {
  TeamConflictError,
  acknowledgeTeamDelivery,
  parseTeamReceipt,
  prepareTeamDelivery,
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
  const guard = async () => {
    if (transport.accountId !== session.accountId)
      throw new Error("Wrong transport account.");
    await teamCache.transaction("r", teamCache.control, () =>
      requireActive(session),
    );
  };
  const pull = async (through?: number) => {
    for (let page = 0; page < 20; page++) {
      await guard();
      const { snapshot } = await readTeamWorkspace(session, eventId);
      if (through !== undefined && snapshot.cursor >= through) return;
      const input = await transport.pull(eventId, snapshot.cursor);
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
  for (let sent = 0; sent < 500; sent++) {
    await guard();
    const envelope = await prepareTeamDelivery(session, eventId);
    if (!envelope) {
      await pull();
      return;
    }
    await guard();
    const result = await transport.apply(envelope);
    // Validate before any subsequent request, including rejecting conflicts/errors.
    let receipt;
    try {
      receipt = parseTeamReceipt(session, envelope, result);
    } catch (cause) {
      if (cause instanceof TeamConflictError) await pull();
      throw cause;
    }
    await guard();
    await pull(receipt.seq);
    await acknowledgeTeamDelivery(session, envelope, receipt);
  }
}
