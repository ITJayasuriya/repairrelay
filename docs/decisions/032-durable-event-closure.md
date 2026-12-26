# Durable event closure review

27 December 2026. Ponytail and Thermo-Nuclear review of the closure data slice.

Keep the existing server close RPC and event lock. Add no backend, command bus,
new dependency or optimistic closed state. A single additive IndexedDB table
retains immutable requests and terminal results/reviews. One pending request per
account/event reserves device writes in the same transaction as each save.
Server receipt and confirmed full snapshot commit atomically; no cursor jumps
past unseen changes. A reviewed changed/closed snapshot proves an old request
cannot mutate again, while preserving its intent and review provenance.

Resolved: replaced an unknown stored-result field with the canonical receipt
schema; reused one atomic completion path for server receipts and explicit
review; retained original versions and IDs; account-generation guard before any
receipt/snapshot write and after closure response before bootstrap. No file
crosses1000lines, generic retry framework, parallel state owner or server-policy
leak. Auth is fixed-account and canonical role/outcome/version checks remain in
Postgres. No independent approval is claimed.

Checks:58unit tests, check/build pass;20related browser passes plus4corrected
closure passes across Chromium/WebKit. New API tests bind event/cursor/versions;
real IndexedDB tests inject save/receipt failures and account changes, concurrent
requests, pending work, invalid responses, conflicts and explicit review.
Checklist UI, actual local-database end-to-end and full regression are pending.
