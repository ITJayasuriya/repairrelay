# Owner deletion and device retention

30 December 2026. Ponytail and Thermo-Nuclear self-review of today's deletion
migration, transport, IndexedDB and UI changes. No independent approval is claimed.

The event row remains the authorization/serialization boundary. Only its owner
can delete a closed event with the reviewed repair cursor and membership version.
One transaction removes members, tickets, notes, changes and old command results.
A private table retains only event ID, owner ID, original deletion command ID,
payload hash and deletion time. It has no client read/write grants. Exact retries
check the hash; another owner request can only confirm the same event is absent.
A create trigger and deletion share an advisory lock before touching the event
row, preventing resurrection by an old create retry. No hosted data was changed.

Device removal uses the existing account-generation fence. This deletes the need
for an additional per-event epoch, cache tombstone, callback registry or stale
response layer. The same transaction checks pending case/member/setup/closure
work, removes all local content/history for the account/event, saves the minimal
server receipt where applicable and invalidates the device session. A deliberately
cleared copy requires fresh online identity confirmation; remaining events stay
saved. The account's Auth credential is not represented as remotely revoked.

The close/delete reservation guard now lives with event retention; feature checks
were removed from the closure module. Callers include the deletion table in their
existing transactions. Related writes stay atomic, with no new dependency or
migration of existing requests. The UI is a separate native disclosure/checklist;
TeamWorkspace only composes it. No production source crosses 1,000 lines.

Explicit limits: other accounts/devices/downloads and provider backups cannot be
remotely wiped. Pending late work blocks local removal and remains recoverable.
The minimal retired identity has no automatic expiry while old requests may exist.
Deletion removes live tables, not a claim of physical secure erasure. No automated
retention scheduler is introduced. The PWA rollback gate must cover additivev9,
not assume yesterday'sv8 artifact results apply.

Review fixes: lifecycle guard moved to its owning module; the existing session
fence replaces a new invalidation model; native checklist spacing reused; typed
pending fixtures replace casts; ordinary account error copy preserved. Validation
and exact revision are recorded in STATUS and event-retention.md after final runs.
