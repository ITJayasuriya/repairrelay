# 028 — Online roster for exact-account handoffs

24 December 2026, recovery of the existing three-commit daily goal.

A downloaded workspace now offers a native disclosure for its online member
roster. It shows the event owner separately, exact account IDs, server roles,
membership version and loaded count. Requests use the existing validated RPC;
this view grants no permissions and stores no competing membership cache.
Each page has at most 50 members. A changed membership version between pages
clears the entire view rather than presenting a mixed roster. Failed refresh or
permission denial also clears previous results. Loading requires the active
account before and after the request and the same verified auth generation.
The parent workspace's existing live subscription owns cross-tab invalidation;
unmount generation checks prevent late responses from reviving stale views.

Ponytail / Thermo-Nuclear review: removed a redundant live account watcher;
kept membership reads separate from command sync, reused canonical transport,
account guards, typography and list patterns. No dependency, persistence schema
or hosted change. Native disclosure prevents a 50-member list from displacing
the ticket workflow. Errors use bounded messages rather than parser payloads.
No actionable structural finding remains in this increment. This is a scoped
review, not a new whole-project audit or independent human approval.

Verification: check, 51 unit tests and build; 76 local Chromium/WebKit tests
before disclosure, then both affected roster tests repeated after disclosure.
Covers exact cursor, 51 rows, version change, revocation, late account-switch
response, keyboard activation, axe and 360/1280px screenshots. Real disposable
Supabase browser suite includes rendered roster owner/version in addition to
existing auth, SQL-backed authorization, lost responses and races. Local Firefox
not run; required Linux CI remains necessary at the new commit.

Member editing controls remain next: durable exact-account request/review,
version conflict handling and uncertain-response recovery. No complete organiser
management, v1, external pilot or accessibility certification claimed.
