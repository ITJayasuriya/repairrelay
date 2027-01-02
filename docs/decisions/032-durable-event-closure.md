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

## Checklist and integration review

The organiser is closing a shared repair bench after tickets, handoff notes,
outcomes, queued changes and volunteer reconciliation. Reuse the existing
cream ticket paper, graphite work labels, orange pending strip, blue ownership
and green resolved cues. The handoff strip shows the exact saved cursor/member
versions; it is not a dashboard or a destructive-action modal. Native disclosure,
fieldset, required checkboxes and buttons earn their place without new patterns.
Preserve system typography, unitless line-height,70ch measure and44px controls.

Resolved before UI commit: uniquely prefixed sibling keys avoid export/close
component reuse; canonical conflict resolution includes the closure table in its
parent transaction; pending event creation also blocks close. A real second
device revealed terminal SQL55000 arrives as HTTP500. Bound classification to
known mutation RPCs and retain unavailable for unknown500 failures. Never log
response text or local fixture credentials. No automatic resend of a closure,
silent rebase, receipt-only cursor advance, destructive recovery or hosted test.

Final source passes check/59unit/build,110local Chromium/WebKit and30actual local
Supabase browser groups plus SQL/RLS/races. Inspected checklist/confirmed mobile
and desktop screenshots, focus, error/permission states, no overflow and Chromium
axe. No unresolved structural regression. Browser fixtures use disposable
accounts; no personal data or production mutation. Linux current-headCI, real
phones, screen-reader trials and release rollback remain unverified gates.
