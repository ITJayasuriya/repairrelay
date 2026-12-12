# A conflicted ticket does not block the event

12 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review.

A version conflict previously aborted the entire foreground sync pass. A queued
intake or note for an unrelated ticket could not reach the server until the first
ticket was resolved. This undermined an event's intake during ordinary conflicts.

Keep a set of conflicted case IDs for this bounded pass. Delivery selection skips
those cases, including their dependent notes. Preserve every original command,
base, dependency and frozen envelope. Continue normal delivery/receipt/feed/atomic
acknowledgment for other cases; report the conflict after the remaining pass.
Another manual pass retries the original frozen command. No background loop,
silent field rebase, discard, new persistent queue or schema migration is needed.

Only a validated typed version conflict permits continuation. Wrong identities,
malformed receipts, network errors, permission failures, account changes and
storage failures still abort immediately. A failed conflict feed pull also aborts.
The ordinary guard still checks account generation before each request. Existing
500-command and 20-page bounds apply; unrelated work may require another pass.
Concurrent tab cursor races remain conservative failures, not silent merges.

Review: the existing delivery selector owns eligible command selection; the sync
pass owns its transient exclusion set. No duplicated receipt validation, policy
layer, dependency, cast, file growth beyond 1,000 lines or additional durable state.
The two substantive source edits add only a selector filter and typed catch path.
No actionable structural findings remain. This is not independent approval.

Evidence: 38 unit tests, check/build and 54 local Chromium/WebKit tests passed.
The 17-group real disposable Supabase browser suite additionally proves that a
stale progress command and its dependent note remain byte-for-byte intact, an
independent intake and its dependent note reach the database exactly once, and
a second manual pass retries the same frozen conflicting envelope without sending
the blocked note or resending acknowledged unrelated work. Initial request capture
included fixture setup and raw IndexedDB order differed from declared ordinal
order; test assertions were corrected and the complete suite passed.

Remaining: explicit base/local/server resolution UI, durable conflict history,
coordinator reassignment, organiser management, leases/reconnect, offline shell,
update/storage safety, ORDS export/close workflow and release acceptance gates.
No hosted database changes or real Google consent/device/pilot claim. Required
Linux CI must validate this PR head before normal protected integration.
