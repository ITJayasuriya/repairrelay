# Team claims, progress and explicit outcomes

11 December 2026. Sole-maintainer Ponytail/Thermo-Nuclear self-review; no
independent approval is claimed.

Use the existing IndexedDB command transaction, frozen delivery and feed cursor.
Claims verify the active account and bootstrap membership online before creating
intent. A claim can survive a lost response; it never projects a local owner.
Progress and coordinator outcomes are saved offline against a confirmed version.
The displayed handoff strip stays server-confirmed until feed persistence.

Field commands cannot follow pending work: this avoids inventing an unsafe field
rebase. Notes alone retain the existing dependency release rule. Receipts verify
actor for claims, the next version and requested status/outcome. A valid conflict
pulls the current feed and retains the original command and frozen envelope.

Strict review findings resolved:

- Preserve keyboard focus after saves: aria-disabled controls plus a guarded
  handler replace disabling the entire fieldset on pending state.
- Keep wire payload JSON out of the interface; show the requested progress or
  outcome in plain text. Space adjacent actions using existing ticket styling.
- Keep workflow controls in TeamCaseActions, not another large Workspace branch.
- New browser journeys would grow the existing test script past 1,000 lines;
  extract coherent workspace action/conflict tests into test-workspace-actions.
  The runner remains 894 lines. No new packages or parallel state stores.

Verification: check,38unit,build; full54Chromium/WebKit, then affected team-entry
checks;17 real localDB browser groups; SQL authorization and six race groups.
Lost claim response shows unassigned until retry; offline progress leaves
confirmed status unchanged; concurrent server note causes a typed conflict and
original intent is retained byte-for-byte. Keyboard focus, Chromium axe and
360px/1280px screenshots verified. Local Firefox is unrun; Linux CI is required.

Limits: conflict resolution UI is not complete, and one conflict stops the
foreground pass in this revision (superseded by decision 018). Original intent is available through account recovery download;
no discard/rebase is offered yet. Coordinator reassignment/handoff, organiser
flows, offline shell/PWA/update safety and ORDS export remain separate gates.
No hosted migrations, real Google consent flow, physical device or pilot claim.
