# 045 — Read event checklists when requested

1 January 2027. Ponytail, Thermo-Nuclear, Interface Design and Better Typography
review of the two existing event-review disclosures.

Intake and handoff are the volunteer's frequent work. Closure and deletion are
deliberate end-of-event actions behind existing native disclosures. Their live
queries each cloned and validated the complete event snapshot on every pending
case change, even before either checklist was opened. At the500case/5000note
envelope, this is avoidable work on the local-save path.

Each owning component now starts its existing subscription on first open. Once
requested, it remains subscribed until unmount, preserving entered checklist
fields, pending-request recovery, current device-work guards and account-switch
errors through repeated close/reopen. Persistence and server authorization still
check every action transactionally. No unmount/remount trick, generic disclosure
wrapper, replacement observer or snapshot cache is added. One monotonic boolean
per component represents actual user intent, rather than a competing data model.

The visual direction remains the repair bench: cream ticket paper, graphite text,
blue confirmed ownership and orange pending work; the handoff strip remains the
queue's signature. Existing system text,16px controls,4px spacing scale, borders,
fieldset/legend hierarchy and native keyboard summary behavior are retained.
No type, palette, density or animation changes are introduced. The checklist
content and destructive confirmation remain in the owning components.

The new browser regression fails both engines before the change: two snapshot
reads occur before either disclosure opens, where zero are expected. Afterward,
zero initial reads, keyboard first-open, live pending-work counts, repeated reopen,
disabled unsafe clearing and account-switch invalidation pass. All16affected
Chromium/WebKit checklist journeys pass30.3s, including lost responses, native
confirmation, focus, permission errors and Chromium axe. Full-suite, screenshot
and final measured results are recorded in STATUS when complete. No unresolved
structural finding remains in this increment. Once requested, review queries
retain their original live cost; measurements must disclose which flow was used.
