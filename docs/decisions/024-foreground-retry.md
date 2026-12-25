# Foreground retry owns timing, never commands

22 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review;
no independent approval claimed. No dependencies, database migration or UI
layout/style change.

The workspace returns one explicit pass result: complete, retry, or paused.
Only typed unavailable transport errors retry. Authentication, permission,
conflict, validation, storage and lease errors pause automatic hints until the
user explicitly retries. Keep these distinctions at the existing UI error
boundary; do not infer retryability from error-message strings.

One small controller owns timing and per-workspace in-flight exclusion. It does
not wrap the transport or rewrite the outbox. Equal jitter grows from 1–2 seconds
to 30–60 seconds. Online/visibility hints respect an existing timer. A timer that
expires while hidden/offline makes no request; a later visible online hint resumes
it. Event/account teardown cancels timers and fences in-flight scheduling.
Manual retry can run immediately. Automatic retries always invoke a plain sync
pass, never the original claim-creation action. Frozen command IDs/payloads,
server receipts, account generations and the existing IndexedDB lease remain the
integrity boundary. No Background Sync or realtime dependency.

Structural review removed the initial boolean result: it could not distinguish
success from terminal failure, allowing reconnect hints to restart denied work.
No copied authorization model, competing queue, new durable retry state, generic
job framework or scattered transport retry loop. Product modules stay under
400 lines (workspace357, controller54); no file crosses 1,000 lines. Scheduling
is cohesive outside React; the workspace owns messages and lifecycle.

Weekly project review: inspected demo domain/journal/restore, team account/cache,
outbox/frozen receipt/resolution/lease/sender boundaries, auth/transport and
workspace components, source sizes and casts, migration sizes and CI permissions.
No structural blocker found in these reviewed paths. Existing Dexie typed-table
casts and discriminated domain branches serve concrete boundaries; no speculative
rewrite. Demo and team stores remain separate. Server authorization and event
serialization remain canonical; browser timers grant no authority. No package or
workflow changes, no untrusted PR execution with secrets. This is maintainability
review, not proof of a complete security audit or v1 readiness.

Validation: check,43 unit tests,build;68 Chromium/WebKit browser regressions;
22 real local Supabase browser groups; SQL authorization/workflow and concurrent
membership/create/claim/note/cursor/tombstone tests pass. Added fake-timer tests
for jitter growth/cap, reset, hidden/offline pause, hint deduplication, manual
terminal-error recovery, claim-action exclusion and disposal during an in-flight
pass. Real browser regression commits a claim then drops its response, checks
unconfirmed ownership, waits without another click and verifies identical retry
bytes. Real Auth403 test verifies no automatic request after hints and an explicit
manual recovery. Existing real DB lost responses, reload, account switches,
conflicts, dependent notes and concurrent claims remain green. Local stack was
initially stopped; started existing Colima and waited for healthy containers,
without hosted resets. Initial check formatting failure was corrected.

Live production remains revision1507fff; HTTP200 and actual mobile intake,
simulated claim, offline note save and online reload persistence verified.
Initial verification assumed a Kettle category instead of the actual ticket;
corrected the selector. No deployment, hosted mutation, device/screen-reader
claim or new performance claim. Linux Firefox/current required CI remains pending
for this revision. PWA offline shell reload remains unfinished.

Scope/deadline: no recorded completed delivery work for December16–21. Remaining
organiser/member tools, PWA/storage/update safety, declared ORDS export/close UX,
load/device/a11y/clean-checkout/release and external pilot evidence are substantial.
January5 remains the deadline, with completion at risk. PR43 integration still
has its previously recorded automatic-review authorization blocker. Keep PR44
and this follow-on work stacked until normal integration can proceed; never
weaken required checks or bypass protection.
