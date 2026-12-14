# Coordinator assignment uses the existing command path

14 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review;
Interface Design and Better Typography applied to the form.

Reassignment already exists in the canonical server RPC. Extend the existing
intent and frozen delivery models with its nullable UUID payload rather than
adding an assignment API or another optimistic owner. Owner/coordinator requests
can be saved locally; only a verified receipt plus durable pull changes the
confirmed handoff strip. Null explicitly requests unassignment. The server
checks current membership, event, case/version and target membership on every
request. A pending request never grants permission to its intended recipient.

Keep the small form separate from progress/outcome controls. Reuse the cream
repair-ticket surfaces, graphite labels, blue confirmed handoff strip, ordinary
keyboard buttons and existing system typography. Account ID input is a full-size
16px text field; explanatory copy wraps on phones. Existing fieldset busy/pending
states prevent overlapping local field edits. Membership selection awaits the
organiser workflow; this form accepts an exact existing member account ID and
never pretends that UUID syntax establishes membership.

Receipt validation checks target, expected queued/in-progress state and exact
version increment. Existing dependency release remains limited to append-only
notes. No new tables, schema migration, wrapper, scheduler or package. Product
modules remain under 400 lines (form81, outbox203, delivery271). Review found
and fixed a missing input type that bypassed existing text-field styling; no
structural blocker remains. No independent approval is claimed.

Validation: check,39 unit tests,build,60 existing Chromium/WebKit regressions
plus2 new assignment browser tests pass. The new storage test verifies repairer
and malformed-target denial, pending field exclusion, unchanged confirmed owner,
frozen retry and dependent-note order. All19 real local Supabase browser groups
pass: rendered unassignment commits while response is lost, reload retains the
same command and retry bytes, then reassignment changes ownership only after
confirmation. Invalid-account UI error and Enter submission also pass. Existing
real database tests cover nonmember targets, cross-event/role denial, concurrent
reassign/status and previous-assignee permission loss. Axe passes at360/1280;
screenshots inspected, no overflow. No hosted mutation or deployment performed.

Limitations: software v1 remains incomplete. Conflict resolution, organiser/member
management, PWA/storage/update safety, ORDS export/close UI and release audits
remain required. Real device/screen reader/pilot evidence is still missing.
