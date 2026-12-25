import { useId, useState } from "react";
import type { Session } from "../local/team-cache";
import { queueTeamIntent } from "../local/team-outbox";

export function TeamAssignment({
  session,
  eventId,
  caseId,
  disabled,
}: {
  session: Session;
  eventId: string;
  caseId: string;
  disabled: boolean;
}) {
  const id = useId();
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save(assignedTo: string | null) {
    if (disabled || saving) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await queueTeamIntent(session, eventId, {
        commandId: crypto.randomUUID(),
        caseId,
        kind: "reassign",
        payload: { assigned_to: assignedTo },
      });
      setMessage(
        "Assignment request saved on this device. Sync to confirm ownership.",
      );
    } catch {
      setError(
        "Could not save the assignment request. Check the account ID, pending work and device storage.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(target.trim());
      }}
    >
      <fieldset disabled={disabled || saving}>
        <legend>Coordinator assignment</legend>
        <p className="hint" id={`${id}-hint`}>
          Use an existing event member’s account ID. The server checks
          membership; confirmed ownership stays unchanged until sync.
        </p>
        <label htmlFor={id}>Assignee account ID</label>
        <input
          id={id}
          type="text"
          aria-describedby={`${id}-hint`}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          required
          autoCapitalize="none"
          spellCheck={false}
        />
        <button>Save assignment request</button>
        <button type="button" onClick={() => void save(null)}>
          Save unassignment request
        </button>
      </fieldset>
      <p role="status">{message}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </form>
  );
}
