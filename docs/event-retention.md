# Delete an event and manage saved copies

This is implemented and verified locally in the source branch. It is not yet
available on the public demo. Event closure and deletion are separate actions:
closure stops edits; deletion removes the live server records. Neither can clear
someone else's browser or downloaded files.

## Owner: permanently remove a closed server event

1. Finish outcomes, sync and close the event using the [close checklist](event-closure.md).
   Agree retention with every volunteer. This device cannot discover another
   device's offline work.
2. Review the repair summary and any recovery downloads. Check the files you need
   to retain; a recovery download is for manual review, not automatic import.
3. Open **Event deletion and device copies** on the saved event, then
   **Refresh deletion checklist** online as the event owner. A coordinator or
   repairer cannot delete shared data.
4. Confirm both retention statements and type **DELETE**. **Save permanent deletion
   request** saves only the immutable request on this device. It does not confirm
   that the server deleted anything. New member/case saves are reserved across tabs.
5. **Retry saved deletion request** sends the original account/event/request ID and
   reviewed versions. The server checks current ownership and closed status itself.
   A stale review returns a conflict; refresh and deliberately review a new request.
6. A confirmed deletion atomically removes this account's local event content and
   saves a small receipt. All tabs on this account need online identity confirmation
   again. Other saved events and other accounts' records remain intact.

The server transaction removes the event, members, tickets, notes, change history
and old command payloads/results together. A private tombstone keeps only event ID,
owner ID, original deletion command ID, request hash and deletion time. It prevents
an old create request from resurrecting the event. Ordinary clients cannot read or
write this table. The original request's exact retry returns the original receipt;
a different request from that owner can only confirm the event is already absent.
Other users cannot retrieve either receipt through the deletion RPC.

These minimal identities have no automatic expiry while old devices/requests may
exist. Deletion is from live application tables, not a promise of secure physical
erasure or immediate removal from provider backups. No retention scheduler, paid
service, hosted reset or visitor personal data is introduced.

## Lost response, storage failure or another account

A server commit can succeed even if the response is lost. Keep browser storage,
reopen the same account's **saved event**, and retry the saved deletion request.
Do not depend on downloading an event that may already be deleted. No new UUID or
versions are substituted on retry. Failed device acknowledgment/purge rolls back
all local removal and leaves the original request available. After a confirmed
purge, the minimal request/receipt remains in that account's recovery download.

Account changes invalidate local writes. An old account's server operation may
already have committed; its late response cannot change the new account's records.
Sign back in as the original owner and retry to establish the outcome. An unavailable
or denied service never counts as deletion confirmation.

The RPC removes server content only after explicit owner consent. A device never
automatically clears another account's saved copy in response to a permission error.
Late offline case/member work is retained for export/manual review, and the server
rejects it after closure/deletion. A recovery download alone does not resolve such
pending requests, so this UI refuses to discard them. Preserve the file and arrange
manual review rather than clearing browser storage to silence an error.

## Every volunteer: clear only their own device copy

On a saved event, open **Event deletion and device copies**. With no pending case,
member, setup, closure or deletion requests, check the local-copy statement and use
**Clear this device copy**. This also works offline and after server access was
revoked. It does not delete shared server data or require owner authority.

Removal includes that account/event's snapshots, notes, confirmed delivery history,
membership history, completed setup, closure records and sync lease. The same
transaction invalidates the account's device session, preventing a stale response
from restoring the copy. Other tabs must confirm identity online again; remaining
events stay saved. Other accounts/devices/downloads are unchanged. Ask each volunteer
to clear their own copy and handle downloaded files under the agreed retention plan.
The independent synthetic demo has its own store and is unaffected.

## Contributor verification and rollout

Apply reviewed migrations only to the disposable local stack with
`npx supabase migration up --local`. Then run:

```sh
npm run check
npm test
npm run build
npm run test:e2e:local
npm run test:db
npm run test:db:browser
npm run test:db:fresh
REPAIRRELAY_ROLLBACK_REF=ecb041f0136510d64722ddadab4acf23d5c6c91b npm run test:rollback:local
```

SQL/RLS covers owner-only deletion, stale review, changed-payload ID reuse,
cross-event isolation, all content removal, denied tombstone access and atomic
rollback. The additional race runner verifies concurrent deletion/create retries.
The real local Auth/REST/browser journey commits a deletion, loses its response,
reloads/retries identical bytes and verifies one minimal receipt, no live content,
another device's preserved late note and a volunteer's deliberate local clearing.

IndexedDBv9 is additive; existing snapshots and frozen requests are unchanged.
The actual previousv8/currentv9 PWA rehearsal verifies unknown deletion rows survive
a rollback and are recovered by returning to the current app. The older app has no
deletion controls or deletion-aware pending count/export: use the current app to
inspect, export or finish these requests. Do not delete/downgrade browser storage.
The existing request-chain/offline-write rollback journey also passes. See
[release evidence](release-verification.md) for revisions and precise limits.

Required current-head LinuxCI, hosted additive migrations/actual GoogleOAuth/team
journey, normal integration/deployment and physical-device/humanAT/pilot evidence
remain release gates. Do not reset a hosted database or claim v1 from local tests.
