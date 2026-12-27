import { DeviceReadiness } from "../pwa/DeviceReadiness";
import { useEffect, useRef, useState } from "react";
import { createTeamAuth } from "../api/team-auth";
import { TeamRequestError } from "../api/team-transport";
import { exportTeamRecovery } from "../local/team-recovery";
import type { Session } from "../local/team-cache";

import { TeamWorkspace } from "./TeamWorkspace";

type Owner = ReturnType<typeof createTeamAuth>;
export function TeamApp({
  owner,
  initialError = "",
}: {
  owner: Owner | null;
  initialError?: string;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [review, setReview] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const logoutButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const subscription = owner?.auth.onAuthStateChange(() => {
      setSession(null);
      setReview(null);
    });
    return () => subscription?.data.subscription.unsubscribe();
  }, [owner]);
  useEffect(() => {
    if (review !== null) reviewHeading.current?.focus();
    else logoutButton.current?.focus();
  }, [review]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof TeamRequestError
          ? cause.message
          : "Team connection or device storage failed. Existing work is retained. Try again when online; do not clear browser storage.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <a className="skip" href="#team">
        Skip to team connection
      </a>
      <header>
        <a className="brand" href="/events">
          RepairRelay
        </a>
        <span className="mode">Team mode · separate from demo</span>
        <a href="/demo">Local demo</a>
      </header>
      <main id="team" className="team-entry">
        <p className="eyebrow">The shared repair bench</p>
        <h1>Connect your team</h1>
        <p>
          Use the account your organiser added to the event. Demo tickets stay
          in the local demo; they never enter a team queue.
        </p>
        <section className="detail" aria-labelledby="connection-heading">
          <h2 id="connection-heading">
            {session ? "Account confirmed" : "Team connection"}
          </h2>
          <p className="notice">
            {session
              ? "Identity confirmed online. Download an event below. Its visible tab syncs on reconnect; you can also sync manually."
              : "Sign in online to confirm your identity. Signing out keeps this device’s team work for the same account."}
          </p>
          {!owner ? (
            <p role="status">
              Team sign-in is not configured on this build. The local demo
              remains available without a server.
            </p>
          ) : session ? (
            <>
              <p className="account-id">
                Account <bdi>{session.accountId}</bdi>
              </p>
              {review === null ? (
                <button
                  ref={logoutButton}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const data = await exportTeamRecovery(session);
                      setReview(
                        data.workspaces.reduce(
                          (sum, w) => sum + w.pending.length,
                          0,
                        ) +
                          data.memberships.filter((row) => row?.result === null)
                            .length +
                          data.eventClosures.filter(
                            (row) => row.result === null,
                          ).length +
                          (data.eventCreation && !data.eventCreation.result
                            ? 1
                            : 0),
                      );
                    })
                  }
                >
                  Review sign out
                </button>
              ) : (
                <section className="handoff" aria-labelledby="logout-heading">
                  <h3 id="logout-heading" ref={reviewHeading} tabIndex={-1}>
                    Keep your handoff work
                  </h3>
                  <p className="count">
                    {review} queued {review === 1 ? "change" : "changes"} on
                    this account at review time.
                  </p>
                  <p>
                    Other tabs may still save work. Sign out retains every
                    record on this device. Sign back in with this account to
                    continue. A recovery download is for manual review;
                    automatic import is not available.
                  </p>
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const data = await exportTeamRecovery(session);
                          const url = URL.createObjectURL(
                            new Blob([JSON.stringify(data, null, 2)], {
                              type: "application/json",
                            }),
                          );
                          const link = document.createElement("a");
                          link.href = url;
                          link.download = "repairrelay-team-recovery.json";
                          link.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                          setMessage(
                            "Recovery download requested. Check the file before clearing any browser data.",
                          );
                        })
                      }
                    >
                      Download recovery record
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        setReview(null);
                      }}
                    >
                      Stay signed in
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          setSession(null);
                          setReview(null);
                          await owner.signOut();
                          setMessage(
                            "Signed out on this browser. Team work remains on this device for the same account.",
                          );
                        })
                      }
                    >
                      Sign out and keep work
                    </button>
                  </div>
                </section>
              )}
            </>
          ) : (
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    location.assign(await owner.beginGoogleLogin());
                  })
                }
              >
                Continue with Google
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const connected = await owner.connect();
                    setSession(connected.session);
                  })
                }
              >
                Confirm existing sign-in
              </button>
            </div>
          )}
          <p role="status" className="save-status">
            {busy ? "Checking connection…" : message}
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
        {owner && session && review === null && (
          <TeamWorkspace
            key={session.generation}
            owner={owner}
            session={session}
          />
        )}
        <DeviceReadiness />
        <footer>
          Download an event online before taking team work offline.{" "}
          <a href="/demo">Use the independent local demo</a> for a complete
          practice workflow.
        </footer>
      </main>
    </>
  );
}

// Run once outside React effects: StrictMode must not exchange a one-use code twice.
export async function startTeam() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  let owner: Owner | null = null;
  let initialError = "";
  try {
    if (url && publishableKey) owner = createTeamAuth({ url, publishableKey });
    if (location.pathname === "/auth/callback") {
      if (!owner) throw new Error("Team is not configured.");
      await owner.completeCallback();
    }
  } catch {
    history.replaceState(null, "", "/events");
    initialError =
      "Sign-in could not finish. Try again online. Existing work has been kept.";
  }
  return <TeamApp owner={owner} initialError={initialError} />;
}
