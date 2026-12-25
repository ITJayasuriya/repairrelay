import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import type { TeamSnapshot } from "../api/team-contract";
import { teamCache, type Session } from "../local/team-cache";
import { deliverySchema, type TeamDelivery } from "../local/team-delivery";
import type { PendingTeamCommand } from "../local/team-outbox";
import { resolveTeamConflict } from "../local/team-resolution";

// The ticket-paper comparison keeps confirmed ownership distinct from device intent.
export function TeamConflictReview({
  session,
  eventId,
  command,
  pending,
  snapshot,
  disabled,
  onResolved,
}: {
  session: Session;
  eventId: string;
  command: PendingTeamCommand;
  pending: PendingTeamCommand[];
  snapshot: TeamSnapshot;
  disabled: boolean;
  onResolved: () => void;
}) {
  const [delivery, setDelivery] = useState<TeamDelivery>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const subscription = liveQuery(async () => {
      const row = await teamCache.deliveries.get([
        session.accountId,
        eventId,
        command.commandId,
      ]);
      return row ? deliverySchema.parse(row) : undefined;
    }).subscribe({
      next: setDelivery,
      error: () =>
        setError(
          "Cannot read conflict evidence. Download recovery work before changing storage.",
        ),
    });
    return () => subscription.unsubscribe();
  }, [session, eventId, command.commandId]);
  if (!delivery?.conflict || delivery.resolution)
    return error ? <p role="alert">{error}</p> : null;
  const current = snapshot.cases.find((c) => c.id === command.intent.caseId);
  const reviewable =
    current &&
    current.version >= delivery.conflict.version &&
    snapshot.event.status === "open";
  async function resolve(retry: boolean) {
    if (!current || saving || disabled) return;
    setSaving(true);
    setError("");
    try {
      await resolveTeamConflict(
        session,
        eventId,
        command.commandId,
        current,
        retry ? { ...command.intent, commandId: crypto.randomUUID() } : null,
      );
      onResolved();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Resolution could not be saved. Pending work is retained.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="team-conflict">
      <summary>Resolve ticket {current?.ticket_no ?? "conflict"}</summary>
      <p className="notice">
        Confirmed ownership stays unchanged. Your original request and this
        decision remain in the recovery download.
      </p>
      <div className="conflict-values">
        {(
          [
            ["Before your request", delivery.base],
            ["Confirmed now", current],
          ] as const
        ).map(([label, value]) => {
          const repair = value;
          return (
            <div key={label}>
              <h4>{label}</h4>
              {repair ? (
                <dl>
                  <dt>Progress</dt>
                  <dd>{repair.status}</dd>
                  <dt>Owner</dt>
                  <dd>{repair.assigned_to ?? "Unassigned"}</dd>
                  <dt>Outcome</dt>
                  <dd>{repair.outcome ?? "Not closed"}</dd>
                  <dt>Version</dt>
                  <dd>{repair.version}</dd>
                </dl>
              ) : (
                <p>
                  Historical values unavailable. The original request is
                  retained.
                </p>
              )}
            </div>
          );
        })}
      </div>
      <h4>Your saved request</h4>
      <p>
        {command.intent.kind === "status"
          ? `Progress: ${command.intent.payload.status}`
          : command.intent.kind === "reassign"
            ? `Owner: ${command.intent.payload.assigned_to ?? "Unassigned"}`
            : command.intent.kind === "close"
              ? `Outcome: ${command.intent.payload.outcome}`
              : "Claim this ticket"}
      </p>
      <h4>Dependent notes kept with either choice</h4>
      <ul>
        {pending
          .filter(
            (c) =>
              c.intent.caseId === command.intent.caseId &&
              c.intent.kind === "note",
          )
          .map((c) => (
            <li key={c.commandId}>
              {c.intent.kind === "note" ? c.intent.payload.body : ""}
            </li>
          ))}
      </ul>
      {!reviewable && (
        <p>
          Sync to download the current ticket before resolving. Closed or
          archived tickets require manual recovery review.
        </p>
      )}
      <button
        disabled={disabled || saving || !reviewable}
        onClick={() => void resolve(false)}
      >
        Keep confirmed fields
      </button>
      <button
        disabled={disabled || saving || !reviewable}
        onClick={() => void resolve(true)}
      >
        Retry saved request for confirmation
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </details>
  );
}
