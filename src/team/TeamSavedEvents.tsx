import { TeamRequestError } from "../api/team-error";
import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { listCachedTeamEvents, type Session } from "../local/team-cache";

type Events = Awaited<ReturnType<typeof listCachedTeamEvents>>;

export function TeamSavedEvents({
  session,
  disabled,
  onOpen,
}: {
  session: Session;
  disabled: boolean;
  onOpen: (id: string) => void;
}) {
  const [events, setEvents] = useState<Events>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const subscription = liveQuery(() =>
      listCachedTeamEvents(session),
    ).subscribe({
      next: (rows) => {
        setEvents(rows);
        setError("");
      },
      error: (cause) => {
        setEvents([]);
        setError(
          cause instanceof TeamRequestError
            ? cause.message
            : "Saved events could not be read. Keep browser storage and try again.",
        );
      },
    });
    return () => subscription.unsubscribe();
  }, [session]);
  return (
    <section className="team-events" aria-labelledby="saved-events-heading">
      <h3 id="saved-events-heading">Events saved on this device</h3>
      <p>
        Open a downloaded event without the network. Its last confirmed
        membership and tickets may be out of date. New work stays pending until
        the server accepts it.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : events.length === 0 ? (
        <p>No downloaded events for this account. Download one online first.</p>
      ) : (
        <ul className="team-tickets">
          {events.map((event) => (
            <li key={event.id}>
              <bdi>{event.title}</bdi> · {event.event_date} · {event.status}
              <button disabled={disabled} onClick={() => onOpen(event.id)}>
                Open saved event {event.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
