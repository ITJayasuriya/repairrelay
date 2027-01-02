# 047 — Reuse the receipt transaction's validated snapshot

2 January 2027. Ponytail and Thermo-Nuclear review of the canonical feed cache,
receipt acknowledgment, snapshot contracts and every caller. The measured
production profile counted407 event-row gets for100 commands; acknowledgment
loaded and parsed the full500case/5000note snapshot twice inside one transaction.

The page application is now one pure reducer beside its canonical contracts.
Both ordinary feed caching and acknowledgment supply a snapshot validated in
their current IndexedDB transaction. The reducer validates the whole input page,
all advancement/identity/tombstone rules and the complete resulting snapshot.
It leaves its input unchanged. Acknowledgment writes that result with its existing
validated confirmation metadata, receipt, outbox deletion and dependency release
in the same transaction. No cross-transaction cache, trusted flag, alternate
validator, optional fast path or schema is introduced. Ordinary feed caching
retains its cursor compare-and-swap and account guard.

The stronger existing real-Postgres regression fails before the change: an
adjacent receipt reads its event twice before committing, expected exactly once.
The fixed suite passes38 groups, retaining unseen notes/tombstones through gaps,
rollback on cache failure, byte-identical lost-response retries, dependent notes,
concurrent claims and account invalidation. The added pure regression verifies
input immutability, duplicate notes/tickets, case advancement and removal of
archived notes. Full checks/browser and final measurement results are in STATUS.

Review finding resolved: calling a storage entry point from another storage entry
point needlessly repeated validated reads. Sharing the actual transformation
removes that nesting; each operation retains its own transaction and metadata.
No file crosses1000lines, no new dependency exists and no unresolved structural
finding remains in this increment. This is not the outstanding full unpublished
branch release review or current-head Linux CI. No hosted schema/data changed.
