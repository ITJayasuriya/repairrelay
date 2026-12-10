import { useState } from "react";
import type { Session } from "../local/team-cache";
import { queueTeamIntent } from "../local/team-outbox";

// The outbox transaction owns validation, permissions and dependency ordering.
export function TeamDraftForm({
  session,
  eventId,
  caseId,
  disabled,
}: {
  session: Session;
  eventId: string;
  caseId?: string;
  disabled: boolean;
}) {
  const [category, setCategory] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const prefix = caseId ?? "intake";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        setSaving(true);
        setError("");
        setMessage("");
        try {
          await queueTeamIntent(session, eventId, {
            commandId: crypto.randomUUID(),
            caseId: caseId ?? crypto.randomUUID(),
            kind: caseId ? "note" : "create",
            payload: caseId ? { body } : { category, fault: body },
          });
          setBody("");
          setCategory("");
          setMessage("Saved on this device. Awaiting server confirmation.");
        } catch {
          setError(
            "Could not save on this device. Your text is retained. Check storage, account, event permissions and the pending-work limit before retrying.",
          );
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset disabled={disabled}>
        <legend>{caseId ? "Add a handoff note" : "Provisional intake"}</legend>
        {!caseId && (
          <>
            <label htmlFor={`${prefix}-category`}>Item category</label>
            <input
              type="text"
              id={`${prefix}-category`}
              readOnly={saving}
              required
              maxLength={80}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </>
        )}
        <label htmlFor={`${prefix}-body`}>
          {caseId ? "Handoff note" : "Fault description"}
        </label>
        <textarea
          id={`${prefix}-body`}
          readOnly={saving}
          required
          maxLength={caseId ? 2000 : 500}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <p className="hint">
          Use repair details only. Leave out visitor names and contact details.
        </p>
        <button aria-disabled={saving}>
          {saving
            ? "Saving…"
            : caseId
              ? "Save pending note"
              : "Save provisional intake"}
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
