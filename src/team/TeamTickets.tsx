import { useRef, useState } from "react";
import type { TeamSnapshot } from "../api/team-contract";
import { statuses, statusLabels } from "../domain/case";
import type { Session } from "../local/team-cache";
import type { PendingTeamCommand } from "../local/team-outbox";
import { TeamCaseActions } from "./TeamCaseActions";
import { TeamDraftForm } from "./TeamDraftForm";

const pageSize = 10;

export function TeamTickets({
  session,
  eventId,
  snapshot,
  pending,
  queueReceivedAt,
  disabled,
  claim,
}: {
  session: Session;
  eventId: string;
  snapshot: TeamSnapshot;
  pending: PendingTeamCommand[];
  queueReceivedAt: string | null;
  disabled: boolean;
  claim: (caseId: string) => Promise<void>;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [view, setView] = useState({
    assignment: "all",
    status: "all",
    page: 0,
  });
  function changeView(next: typeof view) {
    const fields = list.current?.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >("input[type=text], textarea");
    if (
      fields &&
      [...fields].some((field) => field.value.length > 0) &&
      !window.confirm(
        "Text still in these ticket forms will be cleared. Saved device work is retained. Change the ticket view?",
      )
    )
      return;
    setView(next);
  }
  const filtered = snapshot.cases
    .filter(
      (repair) =>
        (view.status === "all" || repair.status === view.status) &&
        (view.assignment === "all" ||
          (view.assignment === "mine" &&
            repair.assigned_to === session.accountId) ||
          (view.assignment === "unassigned" && repair.assigned_to === null) ||
          (view.assignment === "assigned" && repair.assigned_to !== null)),
    )
    .sort((a, b) => a.ticket_no - b.ticket_no);
  // Derive a safe page after remote changes; never reset filters or mutate data.
  const page = Math.min(
    view.page,
    Math.max(0, Math.ceil(filtered.length / pageSize) - 1),
  );
  const start = page * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  return (
    <section aria-labelledby="confirmed-tickets-heading">
      <h3 id="confirmed-tickets-heading">Confirmed tickets</h3>
      <fieldset className="queue-filters" disabled={disabled}>
        <legend>Filter confirmed tickets</legend>
        <label htmlFor="ticket-assignment">Ticket assignment</label>
        <select
          id="ticket-assignment"
          value={view.assignment}
          onChange={(e) =>
            changeView({ ...view, assignment: e.target.value, page: 0 })
          }
        >
          <option value="all">All assignments</option>
          <option value="mine">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
          <option value="assigned">Assigned to anyone</option>
        </select>
        <label htmlFor="ticket-status">Ticket status</label>
        <select
          id="ticket-status"
          value={view.status}
          onChange={(e) =>
            changeView({ ...view, status: e.target.value, page: 0 })
          }
        >
          <option value="all">All statuses</option>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </select>
      </fieldset>
      <p role="status">
        {filtered.length === 0
          ? "0 matching confirmed tickets."
          : `Showing ${start + 1}–${start + visible.length} of ${filtered.length} matching confirmed tickets.`}
      </p>
      <div className="actions">
        <button
          disabled={disabled || page === 0}
          onClick={() => changeView({ ...view, page: page - 1 })}
        >
          Previous tickets
        </button>
        <button
          disabled={disabled || start + pageSize >= filtered.length}
          onClick={() => changeView({ ...view, page: page + 1 })}
        >
          Next tickets
        </button>
      </div>
      {visible.length === 0 ? (
        <p>
          {snapshot.cases.length === 0
            ? "No confirmed tickets yet."
            : "No confirmed tickets match these filters."}
        </p>
      ) : (
        <ul ref={list} className="team-tickets">
          {visible.map((repair) => (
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
                <br />
                {
                  pending.filter((c) => c.intent.caseId === repair.id).length
                }{" "}
                queued changes ·{" "}
                {queueReceivedAt ? (
                  <>
                    Queue received{" "}
                    <time dateTime={queueReceivedAt}>
                      {new Date(queueReceivedAt).toLocaleString()}
                    </time>{" "}
                    (device clock)
                  </>
                ) : (
                  "Queue receipt time unknown"
                )}
              </p>
              {snapshot.event.status === "open" && (
                <TeamCaseActions
                  session={session}
                  eventId={eventId}
                  repair={repair}
                  role={snapshot.role}
                  pending={pending.some((c) => c.intent.caseId === repair.id)}
                  disabled={disabled}
                  claim={() => claim(repair.id)}
                />
              )}
              {snapshot.event.status === "open" &&
                (snapshot.role !== "repairer" ||
                  repair.assigned_to === session.accountId) && (
                  <TeamDraftForm
                    session={session}
                    eventId={eventId}
                    caseId={repair.id}
                    disabled={disabled}
                  />
                )}
              {snapshot.notes
                .filter((note) => note.case_id === repair.id)
                .map((note) => (
                  <p key={note.id}>{note.body}</p>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
