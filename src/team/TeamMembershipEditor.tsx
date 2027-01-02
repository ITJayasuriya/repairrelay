import { useEffect, useRef, useState } from "react";
import { liveQuery } from "dexie";
import type { createTeamAuth } from "../api/team-auth";
import type { TeamRoster } from "../api/team-members";
import { TeamRequestError } from "../api/team-transport";
import { requireActive, type Session } from "../local/team-cache";
import {
  deliverMembership,
  queueMembership,
  readMembership,
  retireMembership,
  type TeamMembership,
} from "../local/team-membership";

export function TeamMembershipEditor({
  owner,
  session,
  eventId,
  roster,
  reading,
  onChanged,
}: {
  owner: ReturnType<typeof createTeamAuth>;
  session: Session;
  eventId: string;
  roster: TeamRoster | null;
  reading: boolean;
  onChanged: () => void;
}) {
  const [request, setRequest] = useState<TeamMembership | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const operation = useRef(false);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const previousRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    const subscription = liveQuery(() =>
      readMembership(session, eventId),
    ).subscribe({
      next: (row) => {
        setRequest(row);
        setReady(true);
      },
      error: () => {
        setReady(false);
        setRequest(null);
        setError("Device storage changed. Confirm your sign-in again.");
      },
    });
    return () => {
      generation.current++;
      subscription.unsubscribe();
    };
  }, [session, eventId]);
  useEffect(() => {
    if (request) heading.current?.focus();
    else if (previousRequest.current) editorHeading.current?.focus();
    previousRequest.current = request?.commandId;
  }, [request?.commandId, request?.result]);

  async function connect() {
    await requireActive(session);
    const connected = await owner.connect();
    if (
      connected.session.accountId !== session.accountId ||
      connected.session.generation !== session.generation
    )
      throw new TeamRequestError("authentication");
    await requireActive(session);
    return connected.transport;
  }

  async function run(action: () => Promise<string>) {
    if (operation.current) return;
    operation.current = true;
    const captured = generation.current;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await action();
      await requireActive(session);
      if (captured !== generation.current) return;
      setMessage(result);
      onChanged();
    } catch (cause) {
      if (captured === generation.current)
        setError(
          cause instanceof TeamRequestError
            ? `${cause.message} Refresh the roster to review a stale or rejected request.`
            : "Could not finish. Keep the fields or saved request and retry. Another tab or device storage may have changed; no server confirmation is assumed.",
        );
    } finally {
      operation.current = false;
      if (captured === generation.current) setBusy(false);
    }
  }

  const pending = request?.result === null;
  const disabled = busy || reading || !ready;
  return (
    <section aria-labelledby="member-edit-heading">
      <h4 id="member-edit-heading" ref={editorHeading} tabIndex={-1}>
        Manage exact account access
      </h4>
      <p>
        Only the event owner can change membership. Ask volunteers for the
        account ID shown after sign-in. A saved request grants no access until
        the server confirms it.
      </p>
      {request && (
        <div className="handoff" key={request.commandId}>
          <h4 ref={heading} tabIndex={-1}>
            {pending
              ? "Member change awaiting confirmation"
              : "Member change confirmed by server"}
          </h4>
          <p className="account-id">
            Account <bdi>{request.input.userId}</bdi>
          </p>
          <p>Requested access: {request.input.role ?? "Remove from event"}</p>
          <p className="count">
            Saved against membership version {request.input.expectedVersion}
            {request.result !== null &&
              ` · Confirmed at version ${request.result}`}
          </p>
          {pending && (
            <>
              <p>
                Retry sends the original request, including its saved version.
                If a response was lost, the change may already be on the server.
                Refresh the roster before another edit.
              </p>
              <button
                disabled={disabled}
                onClick={() =>
                  void run(async () => {
                    await deliverMembership(session, eventId, await connect());
                    return "Server confirmation saved. Refresh event members before another edit.";
                  })
                }
              >
                Retry saved member request
              </button>
              {roster &&
                roster.event.owner_id === session.accountId &&
                (roster.event.status === "closed" ||
                  roster.event.membership_version >
                    request.input.expectedVersion) && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => {
                        await retireMembership(
                          session,
                          eventId,
                          request.commandId,
                          await connect(),
                        );
                        return "Original request kept in the recovery record. Refresh members to prepare a new edit.";
                      });
                    }}
                  >
                    <p>
                      Membership has changed or the event has closed. Review the
                      roster, including all pages. Stopping retries does not
                      undo a change that already reached the server.
                    </p>
                    <label className="member-review-confirm">
                      <input type="checkbox" required disabled={disabled} />I
                      reviewed the roster and want to stop retrying this
                      request. Keep its original intent for recovery.
                    </label>
                    <button disabled={disabled}>
                      Keep reviewed request and stop retrying
                    </button>
                  </form>
                )}
            </>
          )}
        </div>
      )}
      {!pending &&
        roster?.event.owner_id === session.accountId &&
        roster.event.status === "open" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const userId = String(data.get("account")).trim().toLowerCase();
              const role = data.get("role");
              void run(async () => {
                if (userId === roster.event.owner_id)
                  throw new Error("The event owner cannot be changed here.");
                await queueMembership(session, crypto.randomUUID(), {
                  eventId,
                  userId,
                  expectedVersion: roster.event.membership_version,
                  role: role === "remove" ? null : role,
                });
                form.reset();
                return "Member request saved on this device. Retry the saved request to send it.";
              });
            }}
          >
            <label htmlFor="member-account">Volunteer account ID</label>
            <input
              id="member-account"
              name="account"
              type="text"
              maxLength={36}
              required
              pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
              autoCapitalize="none"
              spellCheck={false}
              disabled={disabled}
              aria-describedby="member-account-help"
            />
            <p id="member-account-help">
              Use the full account ID, never a visitor’s name or email. The
              event owner cannot be changed here.
            </p>
            <label htmlFor="member-role">Requested event access</label>
            <select id="member-role" name="role" disabled={disabled}>
              <option value="repairer">Repairer</option>
              <option value="coordinator">Coordinator</option>
              <option value="remove">Remove from event</option>
            </select>
            <button disabled={disabled}>Save member request</button>
          </form>
        )}
      <p role="status">{busy ? "Working with membership…" : message}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p>
        Pending and reviewed requests stay with this account on this device. Use
        Review sign out to download a recovery record for manual review.
      </p>
    </section>
  );
}
