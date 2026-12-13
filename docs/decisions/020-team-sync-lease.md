# One foreground sender per account and event

13 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review.

An additive IndexedDB v4 table stores one lease per account/event, with the
active account generation, random owner identity and expiry. Acquisition and
renewal share the account-control transaction, so logout/relogin invalidates an
old writer. Renewal rejects expired leases even without a replacement owner.
Release deletes only the caller's identity, including on transport failure.

The existing bounded sender acquires once, renews at request boundaries and
releases in finally. It validates ownership after pull returns before caching
that response. No second sender, generic scheduler or heartbeat was added.
Transport requests time out after 15 seconds; leases expire after 60 seconds.
A suspended writer must stop after expiry, retaining frozen retry identities.
Server authorization, hashed idempotency and local CAS still provide correctness;
the lease reduces competing sends, never grants repair ownership.

Existing Dexie liveQuery cross-tab notifications refresh the workspace from
committed IndexedDB data. No redundant BroadcastChannel queue was added. This
lease covers sync passes, not bootstrap downloads or independent local saves.
A competing pass fails visibly and needs manual retry; there is no automatic
waiter, timed backoff or background worker. Wall-clock changes can alter the
recovery delay. Old v3 clients cannot participate in this lease protocol; their
retries remain guarded by frozen deliveries and server idempotency. Deployment
update safety remains an explicit v1 gate.

Review: acquisition/renewal/release live together beside the canonical cache;
the sender only owns lease lifetime and request guards. No policy moves to the
UI, dependency, hosted migration or file crossing 1,000 lines. The additive
store preserves snapshots, commands and receipts. Retained the explicit three
operations rather than adding a generic callback wrapper to hide sender flow.
No actionable structural regression remains in this change.

Verification: check, 38 unit tests and build passed. Initial browser run passed
54/56: two tests expected cache v3, corrected to v4; all eight affected tests
passed. Four final lease tests in Chromium/WebKit cover competing tabs, expiry,
stale response fencing, old-owner release, transport failure, account generations
and v3 pending/frozen-byte retention. Local SQL authorization and six race groups
passed. Eighteen real local database browser groups passed, including a held
real command while a second tab attempts a pass (zero transport calls), followed
by three original dependent commands delivered once. Firefox awaits Linux CI.

Post-merge CI49018586113 at prior ffda7ba found a keyboard test race: confirmed
owner renders before the pass finishes and enables its progress fieldset. The
test now waits for the enabled control before focusing/pressing Enter; click
actions already auto-wait. This is observable-state synchronization, no sleep,
timeout increase or removed assertion. No independent approval claimed.
