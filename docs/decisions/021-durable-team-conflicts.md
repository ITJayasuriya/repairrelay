# Preserve comparison evidence before conflict review

13 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review.

Capture the confirmed case beside queued intent in the same IndexedDB
transaction. Freeze that original base with the request, rather than reading a
possibly newer cache at send time. Dependent append-only notes receive the
acknowledged predecessor's base when they are released atomically. Older
commands/deliveries keep their base absent: history cannot be reconstructed from
current state. Provisional creates have a null base.

The validated typed conflict carries the server case. After the account/lease
guard, persist the first rejection beside the frozen envelope before pulling
again. Failure to store stops the pass. Original retry bytes, pending intent and
dependent commands remain unchanged. The existing account-scoped recovery
record includes base and rejection, even if a subsequent pull fails or a reload
loses the transient error. Later cache contents are separately available in that
record. This does not implement resolution or make cached membership authority.

Review rejected a separate conflict table and migration: evidence belongs to the
already durable delivery identity. Optional fields support existing records;
no generic history layer, UI state machine, dependency or hosted change is
needed. All edited product modules remain below 300 lines. The sender owns only
the existing pass and guards; canonical delivery code validates and persists
receipt evidence. No actionable structural regression remains. No independent
approval is claimed.

Validation: check, 38 unit tests and build passed. All 60 local Chromium/WebKit
browser tests passed. New regression exercises an intervening feed update before
first send, failed pull plus reload, unchanged retry bytes and dependent notes,
first rejection preservation, wrong identity/event/envelope rejection, rollback,
legacy absent base and account switch. Eighteen real disposable local Supabase
browser groups passed, now asserting the original base and actual server
rejection appear in recovery alongside the unchanged request. No SQL changed.
Linux Firefox is verified by required CI, not run on this Mac.

Limitations: first rejection is evidence, not a promise of current server state.
Resolution must compare fresh authority, preserve all superseded intent and
reject stale reviews. Old app builds may omit optional evidence when rewriting
records; mixed-version update safety remains an explicit PWA gate. No deployment
or full-v1 completion is claimed for this increment.
