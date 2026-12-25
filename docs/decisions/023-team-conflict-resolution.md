# Resolve rejected fields using the canonical queue

15 December 2026. Ponytail/Thermo-Nuclear sole-maintainer self-review;
Interface Design and Better Typography applied. No independent approval claimed.

Keep the decision in the existing delivery row beside the immutable request,
base and first rejection. A resolution transaction retains the original pending
command, reviewed current snapshot and replacement identity, removes the rejected
head and requeues its unsent notes through the canonical enqueue guards. Choosing
confirmed fields removes only the rejected field request; notes remain pending.
Retrying uses a fresh command identity and the reviewed version. A second server
edit may reject it again; ownership remains confirmed only through receipt/pull.
There is no special resolution RPC, new table, migration or dependency.

The existing lease excludes concurrent sync passes. Inside the write transaction,
check the active account, current snapshot, original envelope, actual rejection,
open event, head dependency and unfrozen append-only dependents. Reuse canonical
queue permissions, bounds and identity checks. Failure rolls history and all
queue mutations back together. Unknown/archived/closed cases and commands without
proven rejection remain exportable for manual review; ambiguous responses cannot
be discarded. Recovery exports include resolved history automatically. Older
builds do not understand resolution records; use this build or later to continue
team edits after resolving. Demo storage is independent.

Structural review: no file crosses 1,000 lines; workspace330, review165,
resolution125. A focused component owns subscription/error/busy state; the
workspace only supplies context and restores focus to sync after the row goes.
Removed redundant typeof/string conversions from typed comparison tuples.
No duplicated permission policy or competing projection. No structural blocker.

UI brief: a bench volunteer compares a ticket's prior handoff, saved request and
confirmed fields. Reuse cream ticket paper, graphite headings, orange pending
notice, blue confirmed handoff and existing green outcomes. Domain: bench,
intake, ticket, owner, handoff, repair outcome. Comparison is the focal element;
stack on phones and use columns on desktop. Native disclosure/buttons preserve
keyboard access; existing 16px system text, 1.5 body line height, four-pixel
spacing system and wrapping UUIDs stay unchanged. No new cards, charts or fonts.
Pending notes are listed under an explicit preservation label. No clipping at
360/1280px; screenshots inspected and axe/keyboard focus pass.

Validation: check,39 unit tests,build passed. Six new Chromium/WebKit checks cover
both choices, original bytes/history, fresh identity/current version, dependency
order, injected final-note-write rollback, stale reviews, account changes, reused
identity and sync exclusion. Real local Supabase browser suite passes20 groups,
including rendered resolution, fresh retry that commits with a lost response,
identical retry and one dependent note; keyboard returns to sync and axe passes.
Initial test failures were fixture high-water inconsistency and a CommonJS test
import, both corrected; no weakened assertions. Full local regression is recorded
in STATUS. Local Firefox remains unrun; Linux CI required before integration.

Remaining scope includes organiser/member tools, PWA/storage/update safety,
backoff, declared ORDS mapping/export and close-event UX, device/load/a11y audits,
clean-checkout/release and missing real pilot evidence. Full v1 remains incomplete.
