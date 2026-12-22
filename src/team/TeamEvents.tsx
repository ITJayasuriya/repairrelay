import { useEffect, useRef, useState } from "react";
import { liveQuery } from "dexie";
import type { createTeamAuth } from "../api/team-auth";
import type { TeamEvent } from "../api/team-events";
import { TeamRequestError } from "../api/team-transport";
import type { Session } from "../local/team-cache";
import {
  deliverEventCreation,
  queueEventCreation,
  readEventCreation,
  type TeamEventCreation,
} from "../local/team-event-creation";

export function TeamEvents({
  owner,
  session,
  onSelect,
}: {
  owner: ReturnType<typeof createTeamAuth>;
  session: Session;
  onSelect: (id: string) => void;
}) {
  const [creation, setCreation] = useState<TeamEventCreation | null>(null);
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<TeamEvent[]>([]);
  const [listed, setListed] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const creationHeading = useRef<HTMLHeadingElement>(null);
  const operation = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    const subscription = liveQuery(() => readEventCreation(session)).subscribe({
      next: (row) => {
        setCreation(row);
        setReady(true);
      },
      error: () => {
        setReady(false);
        setEvents([]);
        setError(
          "Account or device storage changed. Confirm your sign-in again. Saved work is retained.",
        );
      },
    });
    return () => {
      generation.current++;
      subscription.unsubscribe();
    };
  }, [session]);

  useEffect(() => {
    creationHeading.current?.focus();
  }, [creation?.input.id, creation?.result?.id]);

  async function run(
    action: (
      connected: Awaited<ReturnType<typeof owner.connect>>,
      current: () => void,
    ) => Promise<void>,
  ) {
    if (operation.current) return;
    operation.current = true;
    const captured = generation.current;
    setBusy(true);
    setError("");
    setMessage("");
    const current = () => {
      if (captured !== generation.current) throw new Error("View changed.");
    };
    try {
      const connected = await owner.connect();
      if (
        connected.session.accountId !== session.accountId ||
        connected.session.generation !== session.generation
      )
        throw new TeamRequestError("authentication");
      current();
      await action(connected, current);
    } catch (cause) {
      if (captured === generation.current)
        setError(
          cause instanceof TeamRequestError
            ? cause.message
            : "Could not finish. Saved event requests are retained. Retry the saved request; do not clear browser storage.",
        );
    } finally {
      operation.current = false;
      if (captured === generation.current) setBusy(false);
    }
  }

  async function list(after?: string) {
    if (operation.current) return;
    if (!after) {
      setEvents([]);
      setListed(false);
      setMore(false);
    }
    await run(async ({ transport }, current) => {
      const page = await transport.listEvents(after);
      await readEventCreation(session);
      current();
      setEvents((previous) => (after ? [...previous, ...page] : page));
      setMore(page.length === 50);
      setListed(true);
    });
  }
  return (
    <section className="team-events" aria-labelledby="team-events-heading">
      <h3 id="team-events-heading">Your repair events</h3>
      <p>
        Find events this account can access, or set up a repair bench as its
        organiser. Download still checks current membership.
      </p>
      <button disabled={busy || !ready} onClick={() => void list()}>
        Find my events
      </button>
      {listed && events.length === 0 && (
        <p>No events found for this account.</p>
      )}
      <ul className="team-tickets">
        {events.map((event) => (
          <li key={event.id}>
            <bdi>{event.title}</bdi> · {event.event_date} · {event.status}
            <p className="account-id">
              Event ID <bdi>{event.id}</bdi>
            </p>
            <button
              disabled={busy || !ready}
              onClick={() => onSelect(event.id)}
            >
              Use event {event.title}
            </button>
          </li>
        ))}
      </ul>
      {more && (
        <button
          disabled={busy || !ready}
          onClick={() => void list(events.at(-1)!.id)}
        >
          More events
        </button>
      )}
      {creation && (
        <div className="handoff">
          <h4 ref={creationHeading} tabIndex={-1}>
            {creation.result
              ? "Event confirmed by server"
              : "Event creation awaiting confirmation"}
          </h4>
          <p>
            <bdi>{creation.input.title}</bdi> · {creation.input.eventDate} ·{" "}
            <bdi>{creation.input.timezone}</bdi>
          </p>
          <p className="account-id">
            Event ID <bdi>{creation.input.id}</bdi>
          </p>
          {creation.result ? (
            <button
              disabled={busy || !ready}
              onClick={() => onSelect(creation.result!.id)}
            >
              Use confirmed event
            </button>
          ) : (
            <>
              <p>
                The original request is saved on this device. Retry after
                reconnecting; its identity stays the same even if a server
                response was lost.
              </p>
              <button
                disabled={busy || !ready}
                onClick={() =>
                  void run(async ({ transport }, current) => {
                    await deliverEventCreation(session, transport);
                    current();
                    setMessage(
                      "Event confirmed. Use it below to download the queue.",
                    );
                  })
                }
              >
                Retry saved event creation
              </button>
            </>
          )}
        </div>
      )}
      {(!creation || creation.result) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            // Persist before connecting; a failed network attempt must not allocate another ID.
            if (operation.current) return;
            operation.current = true;
            setBusy(true);
            setError("");
            const captured = generation.current;
            void queueEventCreation(session, {
              id: crypto.randomUUID(),
              title: data.get("title"),
              eventDate: data.get("date"),
              timezone: data.get("timezone"),
            })
              .then(() => {
                if (captured === generation.current) {
                  form.reset();
                  setMessage(
                    "Event request saved on this device. Send it using Retry saved event creation.",
                  );
                }
              })
              .catch(() => {
                if (captured === generation.current)
                  setError(
                    "Could not save the event request. Keep these fields and retry; another tab may already have a saved request.",
                  );
              })
              .finally(() => {
                operation.current = false;
                if (captured === generation.current) setBusy(false);
              });
          }}
        >
          <h4>Start a repair event</h4>
          <label htmlFor="event-title">Event title</label>
          <input
            id="event-title"
            name="title"
            type="text"
            maxLength={120}
            required
            disabled={busy || !ready}
          />
          <label htmlFor="event-date">Event date</label>
          <input
            id="event-date"
            name="date"
            type="date"
            required
            disabled={busy || !ready}
          />
          <label htmlFor="event-timezone">Event timezone</label>
          <input
            id="event-timezone"
            name="timezone"
            type="text"
            defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
            maxLength={80}
            required
            disabled={busy || !ready}
            aria-describedby="timezone-help"
          />
          <p id="timezone-help">
            Use an IANA timezone such as Asia/Colombo or UTC.
          </p>
          <button disabled={busy || !ready}>Save event request</button>
        </form>
      )}
      <p role="status">{busy ? "Checking event…" : message}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
