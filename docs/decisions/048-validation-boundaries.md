# 048 — Parse fields at boundaries; validate merged relationships

2 January 2027. Ponytail and Thermo-Nuclear follow-through on the measured
receipt path and saved-event query. Application3109a90 reduced ordinary constrained
sync100 to41.8445s; it still misses30s. The raw report remains retained. Its dirty
source flag comes from a prepared regression test only; no runtime/harness change
occurred during measurement. Final evidence uses a clean application commit.

Two remaining full field parses have no new untrusted fields to inspect:

- Event listing shows title/date/status, not repairs or notes. Its parser derives
  the header schema from the existing snapshot schema and checks supported
  version, event identity and cursor consistency. The existing account fence and
  partitioned query remain. Opening, saving, syncing and exporting still validate
  the full stored workspace. An invalid repair cannot be used merely because its
  valid event header can be listed. IndexedDB still clones the stored row; this
  removes redundant field parsing, not the underlying row read.
- Page application combines the transaction-validated snapshot and a completely
  parsed/validated page. The bootstrap parser and reducer now share a private
  cross-record invariant check. The reducer does not parse unchanged note bodies
  again. Duplicate IDs/tickets, cross-event links, dangling notes, archive rules,
  case versions and cursor consistency remain checked. Arithmetic can introduce
  an unsafe ticket counter even from valid fields, so the merged counter retains
  an explicit bounded positive-integer check and an overflow regression.

The actual saved-entry browser regression fails in both engines before the fix:
the metadata listing accesses notes, expected zero; opening still must access and
validate them. The pure reducer regression likewise detects an unchanged note body
being reparsed. New tests reject future/missing versions, malformed titles/cursors,
wrong event identity, bad new note bodies and derived counter overflow. Getter
fixtures make repeated validation observable without timing assertions. Existing
malformed-storage/protocol/account, atomic acknowledgment and gap/tombstone tests
remain; final suite/measurement evidence is recorded in STATUS.

Reviewed both callers of page application and every saved-list caller. There is
no trusted boolean, optional fast path, mutation observer, cross-transaction cache,
schema migration, new package or parallel sender. The private validator performs
substantive common invariants rather than wrapping another call. No file crosses
1000lines and no unresolved structural finding remains in this increment.
The full unpublished-branch release review, Linux CI and hosted rollout remain
outstanding. This change does not complete those gates.
