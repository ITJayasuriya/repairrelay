import { RepairSummary } from "../features/export/RepairSummary";
import { readTeamSummary } from "../local/repair-summary";
import { requireActive } from "../local/team-cache";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { liveQuery } from "dexie";
import { z } from "zod";
import type { createTeamAuth } from "../api/team-auth";
import { TeamRequestError } from "../api/team-transport";
import { cacheTeamBootstrap, type Session } from "../local/team-cache";
import { queueTeamIntent, readTeamWorkspace } from "../local/team-outbox";

import { TeamConflictError } from "../local/team-delivery";
import { TeamConflictReview } from "./TeamConflictReview";
import { TeamCaseActions } from "./TeamCaseActions";
import { TeamDraftForm } from "./TeamDraftForm";
import { syncTeamEvent } from "../sync/team-sync";

import {
  createForegroundRetry,
  type SyncResult,
} from "../sync/foreground-retry";

import { TeamMembers } from "./TeamMembers";

import { TeamEvents } from "./TeamEvents";
import { TeamEventClose } from "./TeamEventClose";
import { TeamSavedEvents } from "./TeamSavedEvents";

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
  const [syncMessage, setSyncMessage] = useState("");
  const [error, setError] = useState("");
  const syncButton = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const operation = useRef(false);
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
  const sync = useCallback(
    async (claimCaseId?: string): Promise<SyncResult> => {
      if (operation.current) return "complete";
      operation.current = true;
      const captured = ++generation.current;
      setBusy(true);
      setError("");
      setSyncMessage("");
      try {
        const connected = await owner.connect();
        if (
          connected.session.accountId !== session.accountId ||
          connected.session.generation !== session.generation
        )
          throw new TeamRequestError("authentication");
        if (claimCaseId) {
          if (!navigator.onLine)
            throw new Error("Claim requires a connection.");
          const fresh = await connected.transport.bootstrap(opened);
          await cacheTeamBootstrap(session, opened, fresh);
          await queueTeamIntent(session, opened, {
            commandId: crypto.randomUUID(),
            caseId: claimCaseId,
            kind: "claim",
            payload: {},
          });
        }
        await syncTeamEvent(session, opened, connected.transport);
        if (captured !== generation.current) return "complete";
        setWorkspace(await readTeamWorkspace(session, opened));
        setSyncMessage(
          "Sync pass finished. Check queued changes before leaving the bench.",
        );
      } catch (cause) {
        if (captured !== generation.current) return "complete";
        setError(
          cause instanceof TeamRequestError ||
            cause instanceof TeamConflictError
            ? cause.message
            : "Sync stopped. Device work is retained. Retry or download a recovery record before signing out.",
        );
        return cause instanceof TeamRequestError &&
          cause.reason === "unavailable"
          ? "retry"
          : "paused";
      } finally {
        operation.current = false;
        if (captured === generation.current) setBusy(false);
      }
      return "complete";
    },
    [owner, session, opened],
  );
  const retry = useMemo(
    () =>
      createForegroundRetry(
        () => sync(),
        () => document.visibilityState === "visible" && navigator.onLine,
      ),
    [sync],
  );
  useEffect(() => {
    if (!opened) return;
    const reconnect = () => retry.hint();
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => {
      retry.stop();
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnect);
    };
  }, [opened, retry]);
  async function openEvent(id: string, mode: "download" | "saved") {
    if (operation.current) return;
    operation.current = true;
    const captured = ++generation.current;
    setBusy(true);
    setError("");
    // Hide the previous membership/queue immediately; a failed refresh cannot
    // leave a revoked role presented as current authority.
    setWorkspace(null);
    setOpened("");
    try {
      z.uuid().parse(id);
      if (mode === "download") {
        const connected = await owner.connect();
        if (
          connected.session.accountId !== session.accountId ||
          connected.session.generation !== session.generation
        )
          throw new TeamRequestError("authentication");
        const input = await connected.transport.bootstrap(id);
        await cacheTeamBootstrap(session, id, input);
      }
      const data = await readTeamWorkspace(session, id);
      if (captured !== generation.current) return;
      setWorkspace(data);
      setOpened(id);
      setConfirmedAt(mode === "download" ? new Date().toLocaleString() : "");
    } catch (cause) {
      if (captured !== generation.current) return;
      setError(
        cause instanceof TeamRequestError
          ? cause.message
          : "Event could not be downloaded. Check the event ID and connection. Existing device work is retained.",
      );
    } finally {
      operation.current = false;
      if (captured === generation.current) setBusy(false);
    }
  }
  return (
    <section className="detail" aria-labelledby="workspace-heading">
      <h2 id="workspace-heading">Download your event</h2>
      <p>
        Ask your organiser for the event ID. Download requires an online
        membership check. Save intake and handoff notes on this device, then
        sync manually or when this visible tab reconnects. A failed pass keeps
        work queued for review or retry. Ticket numbers and ownership require
        server confirmation.
      </p>
      <TeamSavedEvents
        session={session}
        disabled={busy}
        onOpen={(id) => void openEvent(id, "saved")}
      />
      <TeamEvents
        owner={owner}
        session={session}
        onSelect={(id) => {
          setEventId(id);
          document.getElementById("event-id")?.focus();
        }}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void openEvent(eventId.trim(), "download");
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
          ? "Working with the event…"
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
            Last confirmed role: {workspace.snapshot.role}.{" "}
            {confirmedAt
              ? `Checked ${confirmedAt}.`
              : "Loaded from device storage; refresh online to check current membership."}{" "}
            Membership may change; the server checks every write.
          </p>
          <p className="count">
            {workspace.pending.length} queued changes on this device · confirmed
            cursor {workspace.snapshot.cursor}
          </p>
          <button
            disabled={busy}
            onClick={() => void openEvent(opened, "download")}
          >
            Refresh membership and queue
          </button>
          <button
            ref={syncButton}
            disabled={busy}
            onClick={() => void retry.request()}
          >
            Sync queued changes
          </button>
          <p role="status">{syncMessage}</p>
          {workspace.snapshot.event.status === "open" &&
            workspace.snapshot.role !== "repairer" && (
              <TeamDraftForm
                session={session}
                eventId={opened}
                disabled={busy}
              />
            )}
          <details className="team-events">
            <summary>Review event members</summary>
            <TeamMembers
              key={opened}
              owner={owner}
              session={session}
              eventId={opened}
            />
          </details>
          <RepairSummary
            key={`summary-${opened}`}
            load={() => readTeamSummary(session, opened)}
            checkAccess={() => requireActive(session)}
            eventDate={workspace.snapshot.event.event_date}
            disabled={busy}
          />
          <TeamEventClose
            key={`close-${opened}`}
            owner={owner}
            session={session}
            eventId={opened}
            disabled={busy}
          />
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
                  {workspace.snapshot.event.status === "open" && (
                    <TeamCaseActions
                      session={session}
                      eventId={opened}
                      repair={repair}
                      role={workspace.snapshot.role}
                      pending={workspace.pending.some(
                        (c) => c.intent.caseId === repair.id,
                      )}
                      disabled={busy}
                      claim={async () => {
                        await retry.request(() => sync(repair.id));
                      }}
                    />
                  )}
                  {workspace.snapshot.event.status === "open" &&
                    (workspace.snapshot.role !== "repairer" ||
                      repair.assigned_to === session.accountId) && (
                      <TeamDraftForm
                        session={session}
                        eventId={opened}
                        caseId={repair.id}
                        disabled={busy}
                      />
                    )}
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
                        : command.intent.kind === "note"
                          ? "Pending note · not confirmed"
                          : `Pending ${command.intent.kind} · not confirmed`}
                    </p>
                    <p>
                      {command.intent.kind === "create"
                        ? command.intent.payload.fault
                        : command.intent.kind === "note"
                          ? command.intent.payload.body
                          : command.intent.kind === "status"
                            ? `Requested progress: ${command.intent.payload.status}`
                            : command.intent.kind === "close"
                              ? `Requested outcome: ${command.intent.payload.outcome}`
                              : command.intent.kind === "reassign"
                                ? `Requested owner: ${command.intent.payload.assigned_to ?? "Unassigned"} · not confirmed`
                                : "Claim requested; ownership is not confirmed"}
                    </p>
                    <TeamConflictReview
                      session={session}
                      eventId={opened}
                      command={command}
                      pending={workspace.pending}
                      snapshot={workspace.snapshot}
                      disabled={busy}
                      onResolved={() => {
                        setSyncMessage(
                          "Resolution saved on this device. Dependent notes are retained; sync to confirm queued work.",
                        );
                        syncButton.current?.focus();
                      }}
                    />
                    {command.intent.kind === "create" &&
                      workspace.snapshot.event.status === "open" &&
                      workspace.snapshot.role !== "repairer" && (
                        <TeamDraftForm
                          session={session}
                          eventId={opened}
                          caseId={command.intent.caseId}
                          disabled={busy}
                        />
                      )}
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
