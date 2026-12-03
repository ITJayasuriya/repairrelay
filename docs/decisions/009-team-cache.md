# Durable team download boundary

3 December 2026. Team mode remains unexposed: this implements the download/cache
boundary, not OAuth, a command sender or offline team editing. Demo storage and UI
remain independent. No dependency, hosted migration or deployment is needed.

## Contract and transaction

`src/api/team-contract.ts` validates the actual PostgreSQL JSON shapes. Bootstrap
must contain unique active cases/tickets/notes from one event, no orphan note and
a matching cursor. Safe integer counters prevent rounded bigint cursors. Operational
outcome constraints mirror the server. Pages must be contiguous from the requested
cursor; each entity, sequence, note and tombstone must agree before a write begins.
Unknown fields are stripped to allow additive server changes; schema version 1 is
required for bootstrap. Future command schema negotiation is still unimplemented.

`src/local/team-cache.ts` stores one snapshot per account/event compound key, in a
separate database from the demo. A single IndexedDB transaction checks the active
account generation, checks the requested cursor, applies the whole page and commits
the snapshot/cursor together. Competing pulls reject the stale cursor and must pull
again; bootstrap cannot rewind repair or membership versions. Archive removes the
cached case and its notes. Event-close updates event metadata. Errors propagate;
callers must not claim success until this promise resolves. No save UI exists yet.

The one-record snapshot deliberately avoids duplicating state across tables before
the outbox/projection model is implemented. It rewrites the downloaded event per
page; performance at the documented 500-case/5,000-note envelope remains unmeasured.
Do not claim the target envelope is verified by these small fixtures.

## Account lifecycle

The auth adapter must call `activateTeamAccount` on every identity transition,
including logout, before showing team data or starting requests. An account switch
changes a persisted generation under the same IndexedDB lock as cache writes.
An old response/handle cannot write or read after that switch, including A→B→A.
Same-account tabs share a generation. Logging out preserves data; deliberate clear,
pending-work export/warning and actual auth listener wiring remain future work.

This is a stale-client guard, not encryption or server authorization. Same-origin
JavaScript/devtools can access IndexedDB. Tokens are never persisted here. Future
requests must bind the captured session to the authenticated actor; never relabel
an in-flight response with whichever account happens to be active on arrival.
Already-rendered UI must clear on auth transitions; no such team UI is implemented.
Membership/role metadata must be refreshed on foreground sync because membership
is not in the repair feed. Server authorization remains mandatory on every RPC.

## Review and verification

Ponytail/Thermo-Nuclear self-review kept wire records in server shape and one atomic
cache instead of adding repositories, projection adapters or a second mutable
cursor. Corrected membership rewind and tombstone version validation. Compound-key
types match the actual schema. No file exceeds 1,000 lines; no dependencies or
security grants changed. This is self-review, not independent approval.

Four new Chromium/WebKit runs cover rollback after writes, competing pulls, bad
pages, stale bootstraps, tombstones, event closure, A/B isolation, A→B→A generations,
logout and actual two-tab account switches. Whole suite:36 local browser tests.
Fourteen unit/contract tests,check/build,156 SQL assertions and six DB races pass.
Existing nine real REST contracts pass. The REST runner now serves the source with
Vite so actual bootstrap and later workflow/closure pages exercise this cache and
survive reload; results are recorded in STATUS after execution. No real OAuth,
hosted database change, physical-device or local Firefox claim is made.

Next: real OAuth identity lifecycle, pending-work/account-switch UX, transactional
team snapshot/outbox and foreground push/pull/conflict review. Then PWA/update and
storage safety, declared ORDS export, client close checklist, device/load/pilot and
release gates. January 5 remains the deadline; software and human validation are
incomplete. PR25 merge currently needs owner approval after automatic review rejected
scheduled merge authority. Old-head green CI cannot authorize a later head.
