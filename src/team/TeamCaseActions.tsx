import { useEffect, useState } from "react";
import type { TeamSnapshot } from "../api/team-contract";
import type { Session } from "../local/team-cache";
import { TeamAssignment } from "./TeamAssignment";
import { queueTeamIntent } from "../local/team-outbox";

export function TeamCaseActions({
  session,
  eventId,
  repair,
  role,
  pending,
  disabled,
  claim,
}: {
  session: Session;
  eventId: string;
  repair: TeamSnapshot["cases"][number];
  role: TeamSnapshot["role"];
  pending: boolean;
  disabled: boolean;
  claim: () => Promise<void>;
}) {
  const [online, setOnline] = useState(navigator.onLine);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    addEventListener("online", update);
    addEventListener("offline", update);
    return () => {
      removeEventListener("online", update);
      removeEventListener("offline", update);
    };
  }, []);
  if (repair.outcome) return <p>Confirmed outcome: {repair.outcome}</p>;
  const canEdit =
    role !== "repairer" || repair.assigned_to === session.accountId;
  async function save(kind: "status" | "close", value: string) {
    if (saving || disabled || pending) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId: repair.id,
        kind,
        payload: kind === "status" ? { status: value } : { outcome: value },
      });
      setMessage(
        "Saved on this device. Confirmed ticket stays unchanged until sync.",
      );
    } catch {
      setError(
        "Could not save. Sync earlier work and check your account, permissions and storage. Your confirmed ticket is unchanged.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="team-case-actions">
      {!repair.assigned_to ? (
        <>
          <button
            disabled={disabled || pending || !online}
            onClick={() => void claim()}
          >
            Claim ticket online
          </button>
          <p className="hint">
            Ownership is confirmed only after the server accepts the claim. A
            lost response stays pending for retry.
          </p>
        </>
      ) : (
        canEdit && (
          <fieldset disabled={disabled}>
            <legend>Repair progress</legend>
            <button
              aria-disabled={saving || pending}
              onClick={() => void save("status", "waiting-for-part")}
            >
              Save waiting for part
            </button>
            <button
              aria-disabled={saving || pending}
              onClick={() => void save("status", "in-progress")}
            >
              Save work in progress
            </button>
            {role !== "repairer" && (
              <>
                <p>Record an explicit outcome when closing this ticket.</p>
                <button
                  aria-disabled={saving || pending}
                  onClick={() => void save("close", "repaired")}
                >
                  Save outcome: repaired
                </button>
                <button
                  aria-disabled={saving || pending}
                  onClick={() => void save("close", "repairable")}
                >
                  Save outcome: repairable
                </button>
                <button
                  aria-disabled={saving || pending}
                  onClick={() => void save("close", "end-of-life")}
                >
                  Save outcome: end of life
                </button>
              </>
            )}
          </fieldset>
        )
      )}
      {role !== "repairer" && (
        <TeamAssignment
          session={session}
          eventId={eventId}
          caseId={repair.id}
          disabled={disabled || pending}
        />
      )}
      {pending && (
        <p className="notice">
          This ticket has pending work. Sync or review it before changing
          progress.
        </p>
      )}
      <p role="status">{message}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
