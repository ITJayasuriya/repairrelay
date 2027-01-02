import { liveQuery } from "dexie";
import { useEffect, useRef, useState } from "react";
import type { createTeamAuth } from "../api/team-auth";
import { TeamRequestError } from "../api/team-transport";
import {
  cacheTeamBootstrap,
  requireActive,
  type Session,
} from "../local/team-cache";
import {
  clearTeamEventCopy,
  deliverEventDeletion,
  queueEventDeletion,
  readEventRetentionReview,
} from "../local/team-event-retention";

type Review = Awaited<ReturnType<typeof readEventRetentionReview>>;
const stamp = (review: Review) =>
  `${review.snapshot.cursor}:${review.snapshot.event.membership_version}`;
export function TeamEventRetention({
  owner,
  session,
  eventId,
  disabled,
}: {
  owner: ReturnType<typeof createTeamAuth>;
  session: Session;
  eventId: string;
  disabled: boolean;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [requested, setRequested] = useState(false);
  const [fresh, setFresh] = useState("");
  const [epoch, setEpoch] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef(true),
    operation = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!requested) return;
    active.current = true;
    const subscription = liveQuery(() =>
      readEventRetentionReview(session, eventId),
    ).subscribe({
      next: setReview,
      error: () => {
        setReview(null);
        setFresh("");
      },
    });
    return () => {
      active.current = false;
      subscription.unsubscribe();
    };
  }, [session, eventId, requested]);
  const pending = review?.requests.find((row) => row.result === null);
  useEffect(() => {
    if (pending) heading.current?.focus();
  }, [pending?.commandId]);
  async function connect() {
    await requireActive(session);
    const connected = await owner.connect();
    if (
      connected.session.accountId !== session.accountId ||
      connected.session.generation !== session.generation
    )
      throw new TeamRequestError("authentication");
    return connected.transport;
  }
  async function run(action: () => Promise<string>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const message = await action();
      if (active.current) setMessage(message);
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Retention could not finish. Saved work and requests are retained; retry the original request. No server deletion is assumed.",
        );
    } finally {
      operation.current = false;
      if (active.current) setBusy(false);
    }
  }
  const blocked = disabled || busy || !review;
  const pendingWork = Boolean(
    review &&
    (review.pendingCount ||
      review.membershipPending ||
      review.creationPending ||
      review.closurePending),
  );
  const canDelete =
    review?.snapshot.role === "owner" &&
    review.snapshot.event.status === "closed";
  return (
    <details
      className="team-events event-retention"
      onToggle={(event) => {
        if (event.currentTarget.open) setRequested(true);
      }}
    >
      <summary>Event deletion and device copies</summary>
      <section aria-labelledby="event-retention-heading">
        <h3 id="event-retention-heading" ref={heading} tabIndex={-1}>
          {pending
            ? "Deletion awaiting server confirmation"
            : "Keep only the copies you need"}
        </h3>
        <p>
          Review and download the repair summary or recovery record before
          removing event data. Downloads remain separate files: deleting an
          event cannot erase them, another account’s copy or another device’s
          offline work.
        </p>
        {review && (
          <p className="count">
            {review.pendingCount} queued case changes ·{" "}
            {review.membershipPending
              ? "Member request pending"
              : "No pending member request"}
            {review.creationPending && " · Event setup pending"}
            {review.closurePending && " · Close request pending"}
          </p>
        )}
        {pendingWork && (
          <p className="notice">
            Sync or resolve this device’s pending work first. A recovery
            download alone does not resolve a saved request. Keep late work for
            manual review; it is never silently discarded here.
          </p>
        )}
        {pending ? (
          <div className="handoff">
            <p>
              The server may already have deleted the event if its response was
              lost. Retry sends the original saved request. It cannot undo a
              deletion.
            </p>
            <p className="count">
              Reviewed cursor {pending.expectedChangeSeq} · membership version{" "}
              {pending.expectedMembershipVersion}
            </p>
            <button
              disabled={blocked}
              onClick={() =>
                void run(async () => {
                  const result = await deliverEventDeletion(
                    session,
                    eventId,
                    pending.commandId,
                    await connect(),
                  );
                  setFresh("");
                  return result.status === "conflict"
                    ? "The server event changed. The original request is retained. Refresh and review again."
                    : "Server deletion confirmed and this account’s device copy cleared.";
                })
              }
            >
              Retry saved deletion request
            </button>
          </div>
        ) : (
          <>
            {canDelete ? (
              <>
                <p>
                  As event owner, you can permanently delete this closed event
                  from the shared server’s live tables. Tickets, notes, members,
                  change history and command payloads are removed together. Only
                  the retired event ID, owner ID and a small deletion receipt
                  remain to prevent old requests recreating it. There is no
                  undo. Provider backups may retain copies under their own
                  retention policy.
                </p>
                <button
                  disabled={blocked}
                  onClick={() =>
                    void run(async () => {
                      setFresh("");
                      setEpoch((value) => value + 1);
                      const transport = await connect();
                      await cacheTeamBootstrap(
                        session,
                        eventId,
                        await transport.bootstrap(eventId),
                      );
                      const next = await readEventRetentionReview(
                        session,
                        eventId,
                      );
                      if (active.current) setFresh(stamp(next));
                      return "Closed event refreshed online. Review every copy and the deletion checklist before saving.";
                    })
                  }
                >
                  Refresh deletion checklist
                </button>
                {review && fresh === stamp(review) && (
                  <form
                    key={`${fresh}:${epoch}:${pendingWork}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => {
                        await queueEventDeletion(session, {
                          eventId,
                          commandId: crypto.randomUUID(),
                          expectedChangeSeq: review.snapshot.cursor,
                          expectedMembershipVersion:
                            review.snapshot.event.membership_version,
                        });
                        return "Deletion request saved on this device. Retry the saved request to send it; deletion is not confirmed yet.";
                      });
                    }}
                  >
                    <fieldset disabled={blocked || pendingWork}>
                      <legend>Permanent server deletion checklist</legend>
                      <label className="member-review-confirm">
                        <input type="checkbox" required />I checked any summary
                        and recovery downloads I need to keep.
                      </label>
                      <label className="member-review-confirm">
                        <input type="checkbox" required />I agreed retention
                        with every volunteer. Their devices and downloaded files
                        must be cleared separately.
                      </label>
                      <label htmlFor="delete-event-confirmation">
                        Type DELETE to confirm permanent server deletion
                      </label>
                      <input
                        id="delete-event-confirmation"
                        type="text"
                        pattern="DELETE"
                        required
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <button>Save permanent deletion request</button>
                    </fieldset>
                  </form>
                )}
              </>
            ) : (
              <p>
                Only the event owner can delete server data, after the event is
                closed. Any volunteer can clear their own saved copy below when
                this device has no pending work.
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await clearTeamEventCopy(session, eventId);
                  return "Event copy cleared from this device for this account. Server data is unchanged.";
                });
              }}
            >
              <fieldset disabled={blocked || pendingWork}>
                <legend>Clear only this account’s device copy</legend>
                <p>
                  This removes the saved tickets, notes and local request
                  history for this event from this browser. It does not delete
                  the shared server event. Every tab using this account will
                  need online identity confirmation again; other saved events
                  stay on this device.
                </p>
                <label className="member-review-confirm">
                  <input type="checkbox" required />I checked my downloads and
                  want to clear this event copy from this device.
                </label>
                <button>Clear this device copy</button>
              </fieldset>
            </form>
          </>
        )}
        <p role="status">{busy ? "Working with event retention…" : message}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </details>
  );
}
