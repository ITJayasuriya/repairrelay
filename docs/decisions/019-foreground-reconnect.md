# Foreground reconnect uses the authenticated sync path

12 December 2026. Ponytail and Thermo-Nuclear sole-maintainer self-review.

An explicitly downloaded event now runs one bounded foreground sync pass when
its visible workspace receives an online event. Manual sync remains available.
The browser signal is only a hint: the existing auth adapter verifies the account
and the sync engine sends frozen commands through canonical server authorization.
No Background Sync, realtime, polling timer, schema or dependency was added.

A synchronous workspace operation ref excludes overlapping sync, claim and
download starts, including repeated online events before React renders busy state.
The listener is bound to the current owner/session/event and removed on unmount.
Existing account-generation checks still stop stale handles. Transport/storage/
authentication failures remain visible and preserve the outbox; conflicts preserve
the affected chain while unrelated tickets continue under decision 018.

Limits: hidden tabs do not initiate reconnect sync. An online hint during an
active operation is coalesced into that operation, not saved as another job.
If a pass fails or a hidden tab reconnects, use manual sync. There is no timed
backoff/retry scheduler or cross-tab lease yet; server idempotency and local
transactions remain the existing multi-tab safety net. PWA lifecycle remains open.

Review: the existing sync function gains stable callback identity and one DOM
listener; a second sync engine or generic task runner would duplicate authority.
No module crosses 1,000 lines. No data mutation/rebase/permission policy moved
into the UI. The operation ref also protects manual/download overlap. No actionable
structural regression found. The copy describes visible-tab behavior precisely.
Existing cream/graphite ticket surfaces, system typography and handoff strip remain.

Verification on the implementation working tree: check, 38 unit tests, build and
54 Chromium/WebKit tests pass. The real disposable local Supabase browser suite
passes 18 groups, including automatic reconnect sending three commands once,
five online hints while the first request is held, failed reconnect preserving
pending progress followed by manual retry, lost responses, concurrent claims,
conflict chain isolation and account-generation rejection. No hosted data changed.
Chromium axe passed; 360px/1280px screenshots inspected, no overflow; keyboard
progress action retains focus. Local Firefox and physical devices not tested.
