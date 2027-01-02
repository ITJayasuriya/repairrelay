import { useEffect, useRef, useState } from "react";
import type { createTeamAuth } from "../api/team-auth";
import type { TeamRoster } from "../api/team-members";
import { TeamRequestError } from "../api/team-transport";
import { requireActive, type Session } from "../local/team-cache";
import { TeamMembershipEditor } from "./TeamMembershipEditor";

export function TeamMembers({
  owner,
  session,
  eventId,
}: {
  owner: ReturnType<typeof createTeamAuth>;
  session: Session;
  eventId: string;
}) {
  const [roster, setRoster] = useState<TeamRoster | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    return () => {
      generation.current++;
    };
  }, []);

  async function load(after?: string) {
    if (operation.current) return;
    operation.current = true;
    const captured = generation.current;
    setBusy(true);
    setError("");
    if (!after) {
      setRoster(null);
      setMore(false);
    }
    try {
      await requireActive(session);
      const connected = await owner.connect();
      if (
        connected.session.accountId !== session.accountId ||
        connected.session.generation !== session.generation
      )
        throw new TeamRequestError("authentication");
      const page = await connected.transport.readMembers(eventId, after);
      await requireActive(session);
      if (captured !== generation.current) return;
      if (
        after &&
        (!roster ||
          roster.event.membership_version !== page.event.membership_version)
      )
        throw new Error(
          "Membership changed between pages. Refresh the roster to start again.",
        );
      setRoster({
        event: page.event,
        members:
          after && roster ? [...roster.members, ...page.members] : page.members,
      });
      setMore(page.members.length === 50);
    } catch (cause) {
      if (captured !== generation.current) return;
      setRoster(null);
      setMore(false);
      setError(
        cause instanceof TeamRequestError
          ? cause.message
          : "Could not read a consistent roster. Membership may have changed between pages. Refresh when connected.",
      );
    } finally {
      operation.current = false;
      if (captured === generation.current) setBusy(false);
    }
  }
  return (
    <section aria-labelledby="team-members-heading">
      <h3 id="team-members-heading">Event members</h3>
      <p>
        Check exact account IDs before a handoff. This online roster records the
        last server response; membership may change and every write is checked
        by the server.
      </p>
      <button disabled={busy} onClick={() => void load()}>
        Refresh event members
      </button>
      {roster && (
        <>
          <p className="account-id">
            Event owner · <bdi>{roster.event.owner_id}</bdi>
          </p>
          <p className="count">
            Membership version {roster.event.membership_version} ·{" "}
            {roster.members.length} members loaded
          </p>
          {roster.members.length === 0 ? (
            <p>No additional members in this event.</p>
          ) : (
            <ul className="team-tickets">
              {roster.members.map((member) => (
                <li key={member.user_id}>
                  <span className="account-id">
                    <bdi>{member.user_id}</bdi>
                  </span>{" "}
                  · {member.role}
                </li>
              ))}
            </ul>
          )}
          {more && (
            <button
              disabled={busy}
              onClick={() => void load(roster.members.at(-1)!.user_id)}
            >
              More event members
            </button>
          )}
        </>
      )}
      <p role="status">{busy ? "Reading event members…" : ""}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <TeamMembershipEditor
        owner={owner}
        session={session}
        eventId={eventId}
        roster={roster}
        reading={busy}
        onChanged={() => {
          setRoster(null);
          setMore(false);
        }}
      />
    </section>
  );
}
