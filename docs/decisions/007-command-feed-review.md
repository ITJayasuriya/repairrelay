# Retry-safe repair commands and initial download

1 December 2026. Backend foundation tested only against disposable local Supabase.
No hosted migration, OAuth login or team UI is claimed by this increment.

`apply_repair_command` derives membership from the database, locks the event row,
and commits a mutation, hash-bound receipt and change entry together. Version 1
supports coordinator intake/archive, atomic unassigned claims and immutable notes.
Status/outcome changes and reassignment remain future commands. A stale claim or
archive returns `status: conflict` with the current case; it stores no receipt.
Retry an applied command with the same event/actor/ID and exact original envelope.
JSON key order is irrelevant to the hash; changed content, case, kind or base
version is rejected. Current membership is checked before returning any receipt.
A still-authorized retry after event closure can retrieve an existing receipt.
New writes against a closed event fail. No client-supplied ticket or actor exists.

All event writers, including membership operations, share the event lock. This
makes repair sequence order follow commit order. Pull returns at most 500 changes
and advances only to the final returned change; an empty page retains its cursor.
Archive emits a tombstone. Receipts and changes remain for the event lifetime.
The client must durably apply the entire page before advancing its saved cursor.

`bootstrap_repair_event` supplies schema version 1, event metadata, current role,
active cases, their notes and a high-water cursor using one STABLE statement
snapshot. Persist the snapshot/cursor atomically, then pull after that cursor.
Never assemble a bootstrap from separate table reads and a later cursor read.
Bootstrap is a complete event download for the planned small-event envelope;
large-event pagination/load limits are unmeasured and remain a release gate.
Revocation/closure must still be checked on every push; downloaded authority is
never permission to bypass the server.

## Review and weekly audit

Reviewed production SQL, grants, payload validation, retries, event serialization,
feed/snapshot boundaries, all source modules and test/CI entry points. Ponytail
and Thermo-Nuclear review removed the duplicate SQL command suite while retaining
its distinct claim-retry/receipt assertions. Removed the browser script's duplicate
held-transaction orchestration; one DB race owns that concern and now also checks
bootstrap visibility before/after commit. No production generic permission engine,
wrapper layer, dynamic SQL or unrelated shared UI condition was added. Source
modules remain small (largest TypeScript/TSX module: 218 lines; CSS: 353).
No further structural blocker found. This is a self-review, not an independent
human approval or a security certification.

Local check, eleven domain tests, build and 32 Chromium/WebKit demo tests passed.
SQL tests cover permission/payload failures, isolation, immutable notes, retry
hashes, bootstrap, closure and archive. Six DB races and five Chromium REST
contracts pass. REST tests inject response loss after real commits, use separate
contexts for claims and disconnect/reconnect before note retry. They deliberately
use local synthetic JWTs, not OAuth. Required Linux CI must pass at the reviewed
PR head before merge; local Firefox is not claimed.

Remaining critical path: finish server workflow commands, real OAuth/account
partitioning, transactional team snapshot/outbox/reconciliation/conflicts and
foreground sync; PWA/update/storage safety; declared ORDS mapping/export and event
close checklist; load/device/clean-checkout/release evidence. Organiser/volunteer
feedback remains unavailable. The six-week deadline stays 5 January 2027, despite
Day 6's overlap interruption consuming Day 7 recovery time. Prioritise these gates
over optional realtime or unrelated dependency upgrades.
