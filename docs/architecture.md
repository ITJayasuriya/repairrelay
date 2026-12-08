# Implemented architecture

Reviewed 8 December 2026. This describes running code; IMPLEMENTATION.md remains
the full v1 contract. Team entry is available in source, while the deployed demo
may run an earlier revision: use STATUS.md and its deployment evidence.

## Independent demo

`src/main.tsx` mounts DemoApp outside team paths. Intake and case-detail forms
submit bounded commands to `local/demo-store.ts`; domain/case.ts owns transitions.
A Dexie transaction checks the prior version, records the command and replaces
the snapshot together. Form clearing waits for that commit. A live query supplies
the queue; component state does not compete with storage for authority.

The separate simulator database in demo-sync.ts holds synthetic authoritative
snapshots and idempotency receipts. An immutable journal supplies pending order
and dependencies. Lost acknowledgments retry original identities. Conflict review
replays base/local history and explicitly selects/combines against the reviewed
simulator state. Backups preserve the journal; validation replays before an atomic
empty-store import. This is a practice workflow, never a real team assignment.

## Team account and persistence

Team paths lazily load TeamApp. One `api/team-auth.ts` owner uses installed
Supabase PKCE/refresh/session storage. Callback parameters are scrubbed before
exchange; cached user data is only an expected identity. `team-transport.ts`
verifies a captured token with Auth /user and binds every request to that account.
Requests are bounded and do not expose response bodies as user diagnostics.

`local/team-cache.ts` owns a separate Dexie database, account/event compound keys
and a persisted account generation. Every guarded read/write rejects stale handles,
including A→B→A switches. Identity changes invalidate authority while retaining
records. This is stale-client protection, not encryption or server authorization.

`api/team-contract.ts` validates bootstrap/feed identities, versions, outcomes and
contiguous cursor order. Feed application stores the entire snapshot and cursor
in one transaction. `team-outbox.ts` queues provisional create/note intent with
dependencies; confirmed ticket numbers and owners remain server fields.

`team-delivery.ts` freezes envelopes before sending and retains receipts. The
bounded foreground sender pulls through a returned receipt sequence before
acknowledgment; storing receipt/removing command/releasing dependency is atomic.
There is no Background Sync requirement or polling loop. Two-tab leasing and
reconnect scheduling are unfinished. Team event screens/sending are not yet wired.

`team-recovery.ts` reads only the active account in one transaction. Logout offers
cancel and manual recovery download, then invalidates senders without deleting
records. The JSON download is not an automatic import or standard repair export.

## Canonical server authority

Migrations in supabase/migrations implement event/member RLS, command processing,
consistent bootstrap/feed and closure. Clients have read grants and narrow RPCs;
owner/member identity comes from auth.uid(), not client role metadata.
Membership and repair mutations share the event row lock. Ticket allocation,
case version, change cursor, hashed command receipt and feed row commit together.
Archive emits tombstones; closure rejects unfinished cases and late new commands.
Security-definer functions use an empty search path and explicit authorization.
Disposable local SQL/race/browser fixtures test these contracts. Never reset the
hosted project using disposable test commands or expose local service credentials.

## Contributor verification and limits

Run check, unit tests and build; `test:e2e:local` tests Chromium/WebKit on this Mac.
Linux CI additionally requires Firefox, SQL assertions/races and real local-DB
browser groups. See testing.md for commands. An intercepted Auth test is not
Google consent evidence. Screenshots/axe are not device/screen-reader validation.

No PWA shell/update protocol, ORDS mapping, complete team workflow/conflict UI,
hosted migration evidence, measured event-size performance or stable v1 release
is claimed. See reviews/2026-12-08.md for the weekly audit and remaining gates.
