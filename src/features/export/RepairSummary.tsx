import { useEffect, useRef, useState } from "react";
import {
  buildRepairSummary,
  type SummarySource,
} from "../../domain/repair-summary";

type Prepared = ReturnType<typeof buildRepairSummary>;
export function RepairSummary({
  load,
  eventDate,
  disabled = false,
  checkAccess,
}: {
  load: () => Promise<SummarySource>;
  eventDate?: string;
  disabled?: boolean;
  checkAccess?: () => Promise<unknown>;
}) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (prepared) heading.current?.focus();
  }, [prepared]);
  async function prepare(form: HTMLFormElement) {
    const data = new FormData(form);
    setBusy(true);
    setError("");
    setPrepared(null);
    setReviewed(false);
    try {
      const source = await load();
      const result = buildRepairSummary(source, {
        eventDate: data.get("eventDate"),
        country: data.get("country"),
        provider: data.get("provider"),
      });
      if (alive.current) setPrepared(result);
    } catch {
      if (alive.current)
        setError(
          "Summary could not be prepared. Check event details and device storage. Existing work is retained.",
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function download(kind: "csv" | "manifest") {
    if (!prepared || !reviewed) return;
    setBusy(true);
    setError("");
    try {
      await checkAccess?.();
      if (!alive.current) return;
      const blob = new Blob(
        [
          kind === "csv"
            ? prepared.csv
            : JSON.stringify(prepared.manifest, null, 2),
        ],
        {
          type: kind === "csv" ? "text/csv;charset=utf-8" : "application/json",
        },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `repairrelay-${prepared.manifest.source.mode}-ords-0.3.${kind === "csv" ? "csv" : "manifest.json"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (alive.current) {
        setPrepared(null);
        setError(
          "Download stopped. Confirm the same account and try again. Device work is retained.",
        );
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <details className="recovery repair-summary">
      <summary>Export repair summary</summary>
      <section aria-label="Repair summary export">
        <h2>Review the repair record</h2>
        <p>
          Prepare an ORDS 0.3 CSV and mapping manifest. Only electrical and
          electronic categories are included. Handoff notes and account
          identities stay out of this summary. Keep a full backup or recovery
          record as well.
        </p>
        <p>
          {eventDate
            ? "Team export uses this device’s confirmed snapshot. Queued work is excluded. Sync and refresh first when online."
            : "Synthetic demo records only. Enter practice event details; do not present these as a real repair event."}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void prepare(e.currentTarget);
          }}
          onChange={() => {
            setPrepared(null);
            setReviewed(false);
          }}
        >
          <fieldset disabled={disabled || busy}>
            <label>
              Event date
              <input
                name="eventDate"
                type="date"
                required
                defaultValue={eventDate}
                readOnly={Boolean(eventDate)}
              />
            </label>
            <label>
              Event country code
              <input
                name="country"
                type="text"
                required
                pattern="[A-Z]{3}"
                maxLength={3}
                placeholder="LKA"
                autoCapitalize="characters"
                aria-describedby="country-help"
              />
            </label>
            <p id="country-help">
              Use the event’s ISO three-letter country code. Verify it before
              sharing; location is never inferred.
            </p>
            <label>
              Data provider
              <input name="provider" type="text" required maxLength={120} />
            </label>
            <button>Prepare summary preview</button>
          </fieldset>
        </form>
        <p role="status">
          {busy
            ? "Preparing the download…"
            : prepared
              ? "Snapshot prepared. Review every included fault before downloading both files."
              : "No summary prepared."}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {prepared && (
          <>
            <h3 ref={heading} tabIndex={-1}>
              Prepared snapshot
            </h3>
            <p className="count">
              {prepared.rows.length} included ·{" "}
              {prepared.manifest.excluded.length} excluded
            </p>
            <p>
              Prepared {prepared.manifest.generated_at}. Later changes require a
              new preview.
            </p>
            {prepared.manifest.source.mode === "team" && (
              <p className="notice">
                Confirmed cursor {prepared.manifest.source.cursor} ·{" "}
                {prepared.manifest.source.pending_commands_excluded} queued
                changes excluded ·{" "}
                {prepared.manifest.source.membership_request_pending
                  ? "membership request pending"
                  : "no pending membership request"}
                . Other devices may hold work this device cannot see.
              </p>
            )}
            <ul className="summary-records">
              {prepared.rows.map((row) => (
                <li key={row.id}>
                  <bdi>{row.id}</bdi>
                  <p>
                    {row.partner_product_category} · {row.repair_status}
                  </p>
                  <p>{row.problem}</p>
                </li>
              ))}
            </ul>
            {prepared.manifest.excluded.length > 0 && (
              <details>
                <summary>Review excluded categories</summary>
                <ul>
                  {prepared.manifest.excluded.map((row) => (
                    <li key={row.id}>
                      <bdi>{row.id}</bdi> · {row.category}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p>
              No public sharing or data licence is applied. Review the{" "}
              <a href="https://standard.openrepair.org/standard.html">
                ORDS 0.3 requirements
              </a>{" "}
              before publishing a dataset.
            </p>
            <label className="summary-review">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              I reviewed included faults for personal data, the event details,
              and all exclusions.
            </label>
            <div className="actions">
              <button
                disabled={
                  !reviewed || busy || disabled || !prepared.rows.length
                }
                onClick={() => void download("csv")}
              >
                Download ORDS CSV
              </button>
              <button
                disabled={!reviewed || busy || disabled}
                onClick={() => void download("manifest")}
              >
                Download mapping manifest
              </button>
            </div>
            {!prepared.rows.length && (
              <p>
                No eligible repairs. The manifest explains the exclusions; the
                full backup retains all tickets.
              </p>
            )}
          </>
        )}
      </section>
    </details>
  );
}
