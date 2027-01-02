import { useEffect, useState } from "react";

type Shell = "loading" | "ready" | "waiting" | "unavailable" | "development";

export function DeviceReadiness() {
  const [shell, setShell] = useState<Shell>(
    import.meta.env.PROD ? "loading" : "development",
  );
  const [registration, setRegistration] =
    useState<ServiceWorkerRegistration | null>(null);
  const [storage, setStorage] = useState(
    "Storage protection has not been checked.",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!("serviceWorker" in navigator)) {
      setShell("unavailable");
      return;
    }
    let current = true;
    const listeners = new AbortController();
    void navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((worker) => {
        if (!current) return;
        setRegistration(worker);
        const refresh = () => {
          if (current)
            setShell(
              worker.waiting ? "waiting" : worker.active ? "ready" : "loading",
            );
        };
        const watch = () => {
          const installing = worker.installing;
          if (installing) {
            const changed = () => {
              if (current && installing.state === "redundant" && !worker.active)
                setShell("unavailable");
              else refresh();
            };
            installing.addEventListener("statechange", changed, {
              signal: listeners.signal,
            });
          }
          refresh();
        };
        worker.addEventListener("updatefound", watch, {
          signal: listeners.signal,
        });
        watch();
      })
      .catch(() => {
        if (current) setShell("unavailable");
      });
    return () => {
      current = false;
      listeners.abort();
    };
  }, []);
  async function inspectStorage(requestProtection: boolean) {
    setBusy(true);
    setError("");
    try {
      if (!navigator.storage?.persisted) {
        setStorage(
          "This browser cannot report storage protection. Keep a backup.",
        );
        return;
      }
      const protectedStorage =
        requestProtection && navigator.storage.persist
          ? await navigator.storage.persist()
          : await navigator.storage.persisted();
      const estimate = await navigator.storage.estimate?.();
      const usage = estimate?.usage;
      setStorage(
        `${protectedStorage ? "Browser storage protection granted." : "Browser storage protection not granted."}${usage === undefined ? "" : ` Estimated use: ${(usage / 1024 / 1024).toFixed(1)} MB.`} Backups are still needed; clearing site data removes local work.`,
      );
    } catch {
      setError(
        "Storage protection could not be checked. Existing work is retained. Keep a backup and check browser permissions.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="device-readiness">
      <summary>Device storage and offline app</summary>
      <p role="status">
        {shell === "ready"
          ? "Static app saved for offline opening on this browser."
          : shell === "waiting"
            ? "A new app version is ready and waiting."
            : shell === "loading"
              ? "Preparing the static app for offline opening…"
              : shell === "development"
                ? "Offline app loading is available in production builds; this is the development server."
                : "Offline app loading is unavailable. Open once online with browser storage allowed, then try again."}
      </p>
      {shell === "waiting" && (
        <p className="notice">
          Finish saving every form and download a backup or team recovery
          record. Close every RepairRelay tab and installed window, then reopen.
          The update never refreshes an open tab or clears device work.
        </p>
      )}
      <p>
        Only the app is cached. Team sign-in needs a connection; confirm your
        account and download an event online before working offline. Browser
        storage can be cleared or evicted. A first visit without a connection
        cannot load the app.
      </p>
      <div className="actions">
        <button
          disabled={!registration || busy}
          onClick={() => {
            setBusy(true);
            setError("");
            void registration
              ?.update()
              .catch(() =>
                setError(
                  "Update check failed. Keep working; reconnect and try again.",
                ),
              )
              .finally(() => setBusy(false));
          }}
        >
          Check for app updates
        </button>
        <button disabled={busy} onClick={() => void inspectStorage(false)}>
          Check device storage
        </button>
        <button disabled={busy} onClick={() => void inspectStorage(true)}>
          Request storage protection
        </button>
      </div>
      <p role="status">{busy ? "Checking this browser…" : storage}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p>
        To install, use your browser’s app installation or Add to Home Screen
        option when available. Installation does not back up repair records.
      </p>
    </details>
  );
}
