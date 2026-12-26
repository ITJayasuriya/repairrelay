# Exact-account membership controls and explicit review

26 December 2026. Ponytail and Thermo-Nuclear scoped self-review on
build/member-controls, including the preserved December25 persistence work.

An organiser prepares an add, role change or removal using a volunteer's full
account ID and displayed roster version. Saving commits the original input to
IndexedDB before any network request. Sending is separate and explicit. Reload
restores the pending request; retry retains the input and precondition. Only a
durably saved server receipt is shown as confirmed. UI visibility is convenience;
PostgreSQL owner/open-event and membership-version checks remain authoritative.

Stale requests are never automatically rebased. After reviewing a changed roster,
the organiser may stop retries explicitly. This reads the roster again online,
verifies the account/request identity, and requires a newer membership version or
closed event. The obsolete precondition prevents an in-flight old request from
making a new mutation. A no-op response may still report that the desired state
already exists; retirement does not undo a server change. A transaction archives
the complete original intent, reviewed version and time before removing the slot.
Archive or deletion failure rolls back both writes. Concurrent acknowledgement,
replacement or account switch prevents retirement. Reviewed intent remains in
account-scoped recovery downloads; it does not count as queued work or resume
sending. Another edit needs a refreshed roster and a new explicit request.

IndexedDBv7 adds membershipReviews; v6 pending requests survive upgrade. Recovery
gains an additive membershipReviews array; this manual record is neither an import
format nor ORDS. A rollback must retain the v7 database declaration: older Dexie
clients cannot open a newer database version. Do not clear storage to resolve it.
Service-worker update safety remains an unfinished v1 gate.

Design brief: an organiser beside the repair bench checks access before a handoff.
Reception, bench, ticket, owner and volunteer supply the vocabulary. Cream ticket
paper, graphite labels, blue handoffs, orange pending tags and green outcomes
retain the established palette. The saved/confirmed handoff strip leads; a native
form sits inside the event roster disclosure. Existing border/surface depth,
system font,16px inputs,44px actions and4px spacing base are reused. IDs wrap;
versions use tabular figures. No dashboard, invitation flow or custom widget.

Review kept the editor separate from paginated roster reads, reused fixed-account
transport/storage, and kept network I/O outside IndexedDB transactions. A dedicated
archive table avoids status/history-array branches on every pending request.
No generic outbox framework, dependency, hosted migration or changed permission.
The new component is about250 lines; no file crosses1000. Fixed retirement focus,
checkbox alignment and request-keyed confirmation so another tab cannot reuse an
old checkbox. Roster assertions now match the owner record rather than guidance.
No actionable structural finding remains; no independent approval is claimed.

Evidence: check,51unit/build pass;90 full Chromium/WebKit tests passed, followed by
16 final affected tests for v6 upgrade, closed-event review and deletion rollback.
Chromium axe and360/1280 screenshots inspected. Real local Supabase browser suite
passes rendered committed-response loss/reload/identical retry, stale rejection,
archived recovery and removal, alongside auth/reconnect/claim/conflict groups.
SQL/RLS and independent-connection races pass. Current Linux Firefox requires CI;
physical devices, assistive technology and human feedback remain unverified.
