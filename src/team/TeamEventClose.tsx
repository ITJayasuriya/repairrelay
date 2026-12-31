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
  deliverEventClosure,
  queueEventClosure,
  readEventCloseReview,
  reviewEventClosure,
} from "../local/team-event-close";

type Review = Awaited<ReturnType<typeof readEventCloseReview>>;
const stamp = (review: Review) =>
  `${review.snapshot.cursor}:${review.snapshot.event.membership_version}`;

export function TeamEventClose({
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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const alive = useRef(true);
  const operation = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!requested) return;
    alive.current = true;
    const subscription = liveQuery(() =>
      readEventCloseReview(session, eventId),
    ).subscribe({
      next: setReview,
      error: () => {
        setReview(null);
        setFresh("");
        setError(
          "Account or device storage changed. Confirm sign-in again. Saved close requests are retained.",
        );
      },
    });
    return () => {
      alive.current = false;
      subscription.unsubscribe();
    };
  }, [session, eventId, requested]);
  const pending = review?.requests.find((row) => row.result === null);
  const closed = review?.snapshot.event.status === "closed";
  useEffect(() => {
    if (pending || closed) heading.current?.focus();
  }, [pending?.commandId, closed]);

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
    setMessage("");
    setError("");
    try {
      const result = await action();
      await requireActive(session);
      if (alive.current) setMessage(result);
    } catch (cause) {
      if (alive.current)
        setError(
          cause instanceof TeamRequestError
            ? cause.message
            : "Close could not finish. Refresh and review the checklist or retry the original saved request. Work is retained; no server confirmation is assumed.",
        );
    } finally {
      operation.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const blocked = disabled || busy || !review;
  const unfinished =
    review?.snapshot.cases.filter((repair) => repair.outcome === null).length ??
    0;
  const canPrepare =
    review && !pending && !closed && review.snapshot.role !== "repairer";
  return (
    <details
      className="team-events event-close"
      onToggle={(event) => {
        if (event.currentTarget.open) setRequested(true);
      }}
    >
      <summary>Close this repair event</summary>
      <section aria-labelledby="event-close-heading">
        <h3 id="event-close-heading" ref={heading} tabIndex={-1}>
          {closed
            ? "Event closed on server"
            : pending
              ? "Event close awaiting confirmation"
              : "Finish the shared repair bench"}
        </h3>
        <p>
          Closing makes the event read-only for everyone. This device cannot see
          another device’s offline work. Agree a handoff with every volunteer
          before closing; late work stays available for manual recovery, not
          automatic acceptance.
        </p>
        {review && (
          <p className="count">
            {unfinished} {unfinished === 1 ? "ticket" : "tickets"} without
            outcomes · {review.pendingCount} queued case{" "}
            {review.pendingCount === 1 ? "change" : "changes"} ·{" "}
            {review.membershipPending
              ? "1 pending member request"
              : "No pending member request"}
            {review.creationPending && " · Event setup awaiting confirmation"}
          </p>
        )}
        {pending && (
          <div className="handoff">
            <p className="count">
              Saved at cursor {pending.expectedChangeSeq} · membership version{" "}
              {pending.expectedMembershipVersion}
            </p>
            <p>
              The server may already have closed the event if a response was
              lost. Retry sends the same request. New case and member saves for
              this event wait until the request is resolved.
            </p>
            <button
              disabled={blocked}
              onClick={() =>
                void run(async () => {
                  const result = await deliverEventClosure(
                    session,
                    eventId,
                    pending.commandId,
                    await connect(),
                  );
                  setFresh("");
                  return result.status === "applied"
                    ? "Server closure and confirmed snapshot saved on this device."
                    : "Server state changed. Original request kept for recovery. Refresh the checklist and review again.";
                })
              }
            >
              Retry saved close request
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await reviewEventClosure(
                    session,
                    eventId,
                    pending.commandId,
                    await connect(),
                  );
                  setFresh("");
                  return "Changed or closed event verified online. Original request kept for recovery; stopping retries does not undo a server closure.";
                });
              }}
            >
              <label className="member-review-confirm">
                <input type="checkbox" required disabled={blocked} />
                Check the current server event and stop retries only if the
                original versions can no longer apply. Keep my original request
                for recovery.
              </label>
              <button disabled={blocked}>
                Review saved close request online
              </button>
            </form>
          </div>
        )}
        {canPrepare && (
          <>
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
                  const next = await readEventCloseReview(session, eventId);
                  if (alive.current) setFresh(stamp(next));
                  return "Checklist refreshed online. Review outcomes, device work and the volunteer handoff before saving.";
                })
              }
            >
              Refresh close checklist
            </button>
            <p>
              Finish every ticket outcome and sync this device’s case and member
              requests first. Review the repair summary and keep a recovery
              download where needed.
            </p>
            {fresh && fresh === stamp(review) && (
              <form
                key={`${fresh}:${epoch}:${review.pendingCount}:${review.membershipPending}:${review.creationPending}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await queueEventClosure(session, {
                      eventId,
                      commandId: crypto.randomUUID(),
                      expectedChangeSeq: review.snapshot.cursor,
                      expectedMembershipVersion:
                        review.snapshot.event.membership_version,
                    });
                    return "Close request saved on this device. Retry the saved request to send it; closure is not confirmed yet.";
                  });
                }}
              >
                <fieldset
                  disabled={
                    blocked ||
                    unfinished > 0 ||
                    review.pendingCount > 0 ||
                    review.creationPending ||
                    review.membershipPending
                  }
                >
                  <legend>Event close checklist</legend>
                  <label className="member-review-confirm">
                    <input type="checkbox" required />
                    Every volunteer has synced their devices or kept late work
                    for manual review.
                  </label>
                  <label className="member-review-confirm">
                    <input type="checkbox" required />I reviewed the ticket
                    outcomes and repair summary.
                  </label>
                  <label className="member-review-confirm">
                    <input type="checkbox" required />I understand that closing
                    makes this event read-only.
                  </label>
                  <button>Save reviewed close request</button>
                </fieldset>
              </form>
            )}
          </>
        )}
        {review?.snapshot.role === "repairer" && !pending && !closed && (
          <p>
            An event owner or coordinator must complete the close checklist.
          </p>
        )}
        {closed && (
          <p>
            Confirmed records remain available for summary export. Keep late
            device work in a recovery record for manual review.
          </p>
        )}
        {review &&
          review.requests.some((row) => row.result?.status === "conflict") && (
            <p className="notice">
              Earlier close requests are retained in this account’s recovery
              record. Review sign out to download it. A changed server event
              requires a new checklist and request.
            </p>
          )}
        <p role="status">{busy ? "Working with event closure…" : message}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </details>
  );
}
