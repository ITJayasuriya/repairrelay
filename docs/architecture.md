# Implemented architecture

Reviewed 1 January 2027. This describes running code; IMPLEMENTATION.md remains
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
records. Same-account initial recovery/refresh retains its generation; explicit
signout clears it before SDK revocation. Deliberate saved-work entry can read this
existing fence and downloaded events without a live token, but cannot activate a
new account or construct a transport. The SDK's cached expected UUID is checked
before/after the read to reject identity changes. This is unlocked-device local
access, not authentication, encryption or server authorization.

`api/team-contract.ts` validates bootstrap/feed identities, versions, outcomes and
contiguous cursor order. Feed application stores the entire snapshot and cursor
in one transaction. `team-outbox.ts` queues provisional create/note intent with
dependencies; confirmed ticket numbers and owners remain server fields.

`team-delivery.ts` freezes envelopes before sending and retains receipts. The
bounded foreground sender caches through a returned receipt sequence before
acknowledgment. An exactly adjacent validated receipt uses the canonical page
writer inside the acknowledgment transaction; snapshot, cursor, receipt, command
removal and dependency release commit together. Any gap pulls the real feed,
preserving intervening changes and tombstones. A final pull checks later changes.
There is no Background Sync requirement or polling loop. An expiring local lease
and account generation fence competing tabs; server idempotency remains the final
safety net. A bounded foreground retry scheduler uses online/visibility hints and
manual retry, pauses terminal/auth/permission failures and retains frozen intent.
TeamWorkspace wires downloaded/saved events, provisional intake, notes, online
claims, coordinator assignment, progress/outcomes and explicit conflict review.
TeamTickets filters confirmed assignment/status and renders ten tickets per page;
pending work remains separate, and native confirmation protects form text when
changing views.
Closure and retention disclosures start their existing live reviews on first
opening; they remain subscribed afterward so reopening preserves the checklist
and current device-work/account guards.
Resolution retains original intent/history and dependent notes atomically.

Organiser setup, exact-account membership edits and event closure persist their
versioned request before sending. Lost responses retry original bytes after
reload. Stale/closed requests require explicit review/retirement; receipt and
full confirmed snapshot commit together. Event closure reserves device writes
and requires the other-device checklist. ORDS0.3 CSV plus manifest come from an
atomic confirmed snapshot, exclude provisional work and require privacy/mapping
review. The static-only production worker never caches auth/API traffic or forces
activation; all old tabs must close for a waiting update. See team-offline.md,
team-members.md, event-closure.md and export-mapping.md for operating boundaries.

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

The local source has the workflows above, but their publication, current-head
Linux CI and deployment remain blocked. Hosted migration/Google consent evidence,
remaining measured performance targets, real-device/assistive-technology trials,
pilot evidence and stable v1 release remain open. Production UI measurements,
fresh local database setup, compatible actual-artifact rollback and source/
dependency clean-checkout verification have separate dated evidence. Those local
rehearsals do not establish hosted rollout. See STATUS.md and reviews/2026-12-28.md for current evidence;
reviews/2026-12-08.md is historical and not a current scope list.
