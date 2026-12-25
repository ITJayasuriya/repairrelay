# Durable organiser event creation

23 December 2026. Ponytail and Thermo-Nuclear self-review applied; no independent
approval claimed. Interface Design and Better Typography preserve the repair
bench vocabulary, paper surface, handoff strip, system font, bounded readable
copy and existing touch/focus controls. No new dependency or server migration.

The organiser saves a single account-scoped request before sending. IndexedDB v5
adds a creations table without rewriting previous snapshots, commands or receipts.
The account's unresolved slot prevents competing tabs from allocating two event
identities. A confirmed slot may be replaced by the next request; confirmed events
remain discoverable through server RLS. Pending requests cannot be edited or
silently discarded. This intentionally favors recoverability over parallel event
setup; revisit only if organisers need multiple simultaneous draft events.

The original UUID/title/date/timezone stay immutable through retry and reload.
The existing fixed-account transport sends them. Local acknowledgement validates
the returned identity/owner/content and runs under the active account generation
in the same transaction as request comparison. A failed acknowledgement leaves
original intent for idempotent retry. Logout keeps it; manual recovery includes it
and sign-out review counts it. UI never infers membership from a creation receipt:
selecting an event still requires the existing authenticated bootstrap workflow.

Discovery is an online UUID-keyset list, refreshed explicitly. Old results clear
before reconnect, including authentication failure; page results are fenced by
account generation before display. Existing active network requests may complete
for their original account, but a switched account cannot commit their receipts.
Stale discovery between refreshes is not authority; server RLS/bootstrap remains
canonical. The pending form stays unavailable until its storage subscription is
ready; failed saves retain entered fields. New requests validate IANA timezone
before becoming immutable. Focus moves to pending/confirmed headings and returns
to Event ID after selection. Pending work is never called a confirmed event.

Structural review: keep the small storage state machine in the canonical local
layer, the screen in its own cohesive component and reuse the existing transport,
auth activation and recovery transaction. No generic CRUD abstraction, duplicate
outbox/delivery engine, permission rules or automatic creation retry. Type-only
local schema import avoids a runtime cache/creation cycle. No file crosses 1k
lines. No structural blocker remains. The existing lease engine still governs
case sync; event create needs no additional network lease because identical
retries already serialize/idempotently return through create_event.

Validation: check,47unit,build;74 Chromium/WebKit regressions passed, including
save/ack rollback, competing requests, content mismatch, stale sender and late
receipt, database reopen, pending creation sign-out count, rendered reload retry,
identical request bytes, membership refresh denial, keyboard and axe. The first
full run failed four old assertions expecting database v4; updated them to v5 and
reran the full suite. Actual v1/v3 upgrade fixtures retain snapshots/commands/
frozen receipts. 23 real local Supabase browser groups passed; event test now
commits a real creation, drops its response, reloads and retries durable intent to
one canonical event. No hosted data mutated. 360px/1280px pending/error screenshots
inspected; no overflow. Local Firefox unrun; Linux all-engine CI still required.

Remaining: exact-account member controls, event-close/export interface, PWA
storage/update safety, declared ORDS mapping and release/a11y/device/load/
clean-checkout gates. External pilot evidence unavailable. V1 is incomplete;
January5 deadline remains at risk. Integration of stacked43/44/46 still depends on
resolving the prior automatic-review exact-merge authorization rejection.
