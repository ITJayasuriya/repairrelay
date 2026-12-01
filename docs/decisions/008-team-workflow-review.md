# Team workflow and event closure

2 December 2026. Local-tested backend contracts; team UI/OAuth and hosted migration
are still pending. This extends command schema version 1 additively. Existing
applied receipts are immutable and can omit the newly added outcome field; their
retry response is the original result, never a freshly reconstructed snapshot.

## Case commands

| Kind     | Payload                                      | Authority                              | Preconditions                           |
| -------- | -------------------------------------------- | -------------------------------------- | --------------------------------------- |
| status   | status: in-progress or waiting-for-part      | Owner/coordinator or assigned repairer | Assigned, nonterminal, reviewed version |
| reassign | assigned_to: current member UUID or null     | Owner/coordinator                      | Nonterminal, reviewed version           |
| close    | outcome: repaired, repairable or end-of-life | Owner/coordinator                      | Assigned, nonterminal, reviewed version |

All commands use the existing apply_repair_command envelope, hash, event lock,
receipt and feed transaction. Reassignment resets status to in-progress for a new
assignee or queued for null. Same-assignee reassignment also resets waiting status;
clients should offer status/resume for that intent. Repairer closure is deliberately
not authorized: organisers/coordinators record final outcomes. Repaired/repairable
map to completed; end-of-life maps to unrepairable. This is operational outcome
storage, not a claim of ORDS export compliance. Closed cases cannot reopen/reassign;
context notes can still append while the event is open, without rewriting outcome.

Payloads reject unknown keys, null/wrong types and unknown enum values. Targets
must be current event members or the owner. Authorization precedes version checks;
when reassignment wins a race, an old assignee receives permission denial rather
than a conflict snapshot. Clients must preserve both rejected and conflicting local
intent for export/review. No rejected/conflicting command creates a receipt.

## Event closure

close_repair_event takes persisted command ID, expected change_seq and expected
membership_version. Current owner/coordinator authority is derived server-side.
Every writer takes the same event-row lock. A stale review returns a conflict with
the current event; unfinished active cases reject closure. Archived cases do not
block closure. Successful closure increments change_seq and commits the event,
receipt and event-close change together. Retries are payload-hash bound across
both RPCs; command identities cannot be reused between case and event commands.

The feed is now an entity union: event-close has null case_id and data.event;
case changes have a non-null case_id. This is enforced by a table constraint.
Bootstrap includes the closed event and high-water cursor. Pull consumers must
handle event-close before applying case data. Membership does not use this feed:
refetch the roster on foreground sync and respect membership_version.

The server cannot observe another device's unsent work. The future client close
checklist must block this device's pending commands, refresh/review both versions,
ask volunteers to sync or preserve/export their work, then send closure online.
A closed event rejects all new repair/membership writes; still-authorized retries
may retrieve receipts. Late offline work must remain locally exportable. No
claim is made that this server gate implements that client checklist.

## Review and evidence

Ponytail/Thermo-Nuclear self-review examined forward migrations, all grants,
callers, existing SQL suites and browser contracts. Kept the canonical command
transaction instead of adding per-action RPC wrappers or a permission framework.
The replacement function remains 120 lines; the forward migration preserves
history rather than rewriting already-applied SQL. No source file crosses 1,000
lines. Empty search paths, explicit identities and schema-qualified objects remain.
No client grants were expanded. Fixed nullable terminal-outcome CHECK semantics
and added direct constraint regression tests. Corrected the race test's assumption
that a former assignee always remains authorized until version checking. No
remaining structural blocker found; this is not an independent human approval.

Local evidence: 156 SQL assertions, six existing PostgreSQL races, nine real
Chromium REST contracts (response loss, races, reconnect, permissions, closure),
eleven domain tests and check/build pass. Thirty-two local Chromium/WebKit demo
journeys pass. Production revision1507fff synthetic intake/claim/note/reload passes.
No UI change, new dependency, frontend deployment, hosted migration or OAuth proof.
Linux three-engine CI remains required before merge; local Firefox is unavailable.

Next: OAuth/account-partitioned transactional team snapshots/outbox and foreground
push/pull with conflict review. PWA/update/storage safety, declared ORDS export,
client close checklist, device/load/clean-checkout/pilot/release gates remain.
January 5 deadline unchanged; missing human feedback remains explicit in issue4.
