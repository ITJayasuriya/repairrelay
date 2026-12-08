# Team entry and retained-work logout

8 December 2026. A volunteer connects at the shared bench with the identity the
organiser added. Tickets, fault notes, pending handoffs, confirmed assignment and
outcomes supply the vocabulary; ticket paper, graphite labels, orange pending
marks, blue handoffs and green outcomes supply the existing color world.
The handoff strip anchors logout review: count at review time, retained device
work and explicit next action. Reuse the existing border-led surfaces, system
font and 44px buttons. No new login dashboard, provider tile grid or toast-based
persistence confirmation. Typography uses the existing scale and unitless leading;
account identifiers wrap and counts use tabular numbers.

The entry route constructs one Auth owner outside React effects. Callback code
exchange therefore cannot be repeated by StrictMode. Demo does not construct Auth
or share its store. The user explicitly confirms an existing sign-in online;
no event or other account's cache is rendered before identity verification.
A failed lazy module load also scrubs callback parameters and leaves a usable
link back to the independent demo. Auth failures never display provider payloads.

Logout review reads every downloaded event in the active account in a single
IndexedDB read transaction, using existing workspace validation and account guards.
Download includes snapshots, pending commands and frozen delivery/receipt records;
it excludes Auth storage, tokens and other accounts. This versioned JSON record is
for manual recovery only; it is not a supported import or ORDS export. Work stays
on-device on cancel, sign-out, remote revocation failure and account switching.
The count is a review-time observation, never a claim about other tabs/devices.
Event screens/sending are not wired yet, so this entry has no sync-before-logout
action; the later event screen must offer foreground sync alongside this review.

Ponytail/Thermo-Nuclear self-review: no dependency, custom OAuth flow, competing
session model or general-purpose repository layer. Reused canonical Auth/transport,
workspace validation and account-generation guard. UI owns presentation/navigation;
recovery's transaction owns data selection. No files cross 1,000 lines. Removed
an ineffective imperative focus call and tightened the review hierarchy/spacing;
added explicit lazy-load rejection instead of leaving the callback stuck. No
remaining structural blocker in the reviewed diff. This is self-review, not an
independent approval or completed v1 audit.

Evidence: affected browser tests use real SDK/IndexedDB with synthetic intercepted
Auth, not actual Google consent. Denied Auth, offline failure/retry, A-B-A stale
recovery handles, account-only download, retained frozen commands, cancel focus,
logout and callback chunk failure are exercised. Chromium axe and 360px/1280px
screenshots inspected. See STATUS for full-suite and exact revision/CI evidence.
Actual Google consent, screen readers, device hardware and hosted team service
remain unverified. No hosted migrations or production deployment in this slice.
