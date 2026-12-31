# 043 — Adjacent command receipts are feed entries

1 January 2027. Ponytail and Thermo-Nuclear review of the interrupted sender fix.

The measured production sender fetched the change feed after every successful
command. The database already stores exactly that command result as its feed
entry in the same event-locked transaction. A validated receipt at durable cursor
plus one can therefore use the existing contiguous-page cache transaction. Any
gap still requires the real feed, and a final pull checks for later work. No
batching RPC, parallel case sender, alternate cache writer or schema is needed.

Reviewed the receipt parser, SQL result/feed construction, page validation,
cursor CAS, lease/account fences, acknowledgment/dependency transaction and every
sender caller. The change adds one sequence comparison in the sender and reuses
the canonical page writer. It does not acknowledge before durable caching, trust
a local assignment, skip gaps, rewind an old retry receipt or weaken authorization.
Neither changed source file approaches the 1,000-line threshold. No unresolved
structural finding remains in this increment; the full unpublished branch still
needs its release review and exact-head Linux CI before integration.

The new disposable real-Postgres regression fails against the original sender:
feed calls after a committed command/cache failure are `[5,5,6]`, expected `[6]`.
With the fix it preserves an unseen archive tombstone and another device's note
through a sequence gap, then recovers a failed adjacent cache write using the
byte-identical frozen request and original receipt. Server/local cursors and note
counts agree. The existing lost-create/note-response regression also asserts one
final pull for an otherwise contiguous dependent chain.

All 37 real-localDB browser groups and eight SQL/RLS suites plus seven race groups
pass on the candidate. These test correctness and request count, not a performance
target. The same production UI benchmark must measure whether this improves the
previous 104.457-second constrained batch; its baseline miss remains evidence.
