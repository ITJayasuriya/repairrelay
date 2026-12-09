import { useEffect, useRef, useState } from "react";
import { liveQuery } from "dexie";
import { z } from "zod";
import type { createTeamAuth } from "../api/team-auth";
import { TeamRequestError } from "../api/team-transport";
import { cacheTeamBootstrap, type Session } from "../local/team-cache";
import { readTeamWorkspace } from "../local/team-outbox";

type Workspace = Awaited<ReturnType<typeof readTeamWorkspace>>;

export function TeamWorkspace({
  owner,
  session,
}: {
  owner: ReturnType<typeof createTeamAuth>;
  session: Session;
}) {
  const [eventId, setEventId] = useState("");
  const [opened, setOpened] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [confirmedAt, setConfirmedAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    return () => {
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (!opened) return;
    const subscription = liveQuery(() =>
      readTeamWorkspace(session, opened),
    ).subscribe({
      next: setWorkspace,
      error: () => {
        setWorkspace(null);
        setError(
          "Account or device storage changed. Confirm your sign-in again. Work is retained.",
        );
      },
    });
    return () => subscription.unsubscribe();
  }, [session, opened]);
  async function download(id: string) {
    const captured = ++generation.current;
    setBusy(true);
    setError("");
    // Hide the previous membership/queue immediately; a failed refresh cannot
    // leave a revoked role presented as current authority.
    setWorkspace(null);
    setOpened("");
    try {
      z.uuid().parse(id);
      const connected = await owner.connect();
      if (
        connected.session.accountId !== session.accountId ||
        connected.session.generation !== session.generation
      )
        throw new TeamRequestError("authentication");
      const input = await connected.transport.bootstrap(id);
      await cacheTeamBootstrap(session, id, input);
      const data = await readTeamWorkspace(session, id);
      if (captured !== generation.current) return;
      setWorkspace(data);
      setOpened(id);
      setConfirmedAt(new Date().toLocaleString());
    } catch (cause) {
      if (captured !== generation.current) return;
      setError(
        cause instanceof TeamRequestError
          ? cause.message
          : "Event could not be downloaded. Check the event ID and connection. Existing device work is retained.",
      );
    } finally {
      if (captured === generation.current) setBusy(false);
    }
  }
  return (
    <section className="detail" aria-labelledby="workspace-heading">
      <h2 id="workspace-heading">Download your event</h2>
      <p>
        Ask your organiser for the event ID. Download requires an online
        membership check. This screen reads the shared queue; it sends no queued
        changes.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void download(eventId.trim());
        }}
      >
        <label htmlFor="event-id">Event ID</label>
        <input
          id="event-id"
          type="text"
          required
          value={eventId}
          onChange={(e) => setEventId(e.target.value)}
          disabled={busy}
          autoCapitalize="none"
          spellCheck={false}
        />
        <button className="primary" disabled={busy}>
          Download event
        </button>
      </form>
      <p role="status">
        {busy
          ? "Checking membership and saving event…"
          : workspace
            ? "Event saved on this device."
            : "No event open."}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {workspace && (
        <>
          <h3>{workspace.snapshot.event.title}</h3>
          <p>
            {workspace.snapshot.event.event_date} ·{" "}
            {workspace.snapshot.event.status}
          </p>
          <p className="notice">
            Last confirmed role: {workspace.snapshot.role}. Checked{" "}
            {confirmedAt}. Membership may change; the server checks every write.
          </p>
          <p className="count">
            {workspace.pending.length} queued changes on this device · confirmed
            cursor {workspace.snapshot.cursor}
          </p>
          <button disabled={busy} onClick={() => void download(opened)}>
            Refresh membership and queue
          </button>
          <h3>Confirmed tickets</h3>
          {workspace.snapshot.cases.length === 0 ? (
            <p>No confirmed tickets yet.</p>
          ) : (
            <ul className="team-tickets">
              {workspace.snapshot.cases.map((repair) => (
                <li key={repair.id}>
                  <h4>
                    Ticket {repair.ticket_no} · {repair.category}
                  </h4>
                  <p>{repair.fault}</p>
                  <p className="handoff">
                    {repair.status} · Confirmed owner:{" "}
                    {repair.assigned_to ? (
                      <bdi>{repair.assigned_to}</bdi>
                    ) : (
                      "Unassigned"
                    )}
                  </p>
                  {workspace.snapshot.notes
                    .filter((note) => note.case_id === repair.id)
                    .map((note) => (
                      <p key={note.id}>{note.body}</p>
                    ))}
                </li>
              ))}
            </ul>
          )}
          {workspace.pending.length > 0 && (
            <details>
              <summary>Review device work awaiting confirmation</summary>
              <ul className="team-tickets">
                {workspace.pending.map((command) => (
                  <li key={command.commandId}>
                    <p>
                      {command.intent.kind === "create"
                        ? "Provisional intake · no ticket allocated"
                        : "Pending note · not confirmed"}
                    </p>
                    <p>
                      {command.intent.kind === "create"
                        ? command.intent.payload.fault
                        : command.intent.payload.body}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
