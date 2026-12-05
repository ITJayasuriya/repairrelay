# Verified fixed-account transport

6 December 2026. Sender integration boundary, not a completed OAuth UI.

Each foreground pass receives a captured access token and verifies the expected
account with Supabase Auth's `/auth/v1/user` endpoint. This matches the installed
Auth SDK's explicit-JWT getUser request; decoding JWT claims locally is not
identity verification. Requests capture the endpoint and headers, never consult
mutable SDK session state, omit cookies, disallow redirects and use no-store.
Production requires HTTPS; HTTP is limited to localhost/disposable local testing.
All network requests abort after 15 seconds. No retry, refresh, token persistence,
telemetry, new dependency or hosted migration is introduced.

The sender's existing IndexedDB account-generation guard still gates dispatch
and persistence. A switch during an in-flight request can leave a server commit;
the original account retains its immutable command for retry, never transfers it
to the new account. A transport is per pass, not a reusable authentication
session. The future OAuth owner must pause on expiry, activate/deactivate the
account on identity transitions and build a new verified transport after refresh.
An unavailable Auth/backend keeps local work intact; it cannot confer new team
authority. Independent demo remains cloud-free. Bootstrap responses still pass
through the canonical cache parser before becoming durable.

Safe error categories distinguish authentication (including Auth 403 for deleted
users), RPC permission denial, transient network/timeout/429/5xx and other request
rejection. Raw response bodies and caught errors never become diagnostic messages.
Application-level conflict payloads remain intact for the caller; conflict UI is
still required, and this transport does not rebase commands or acknowledge them.

Ponytail/Thermo-Nuclear self-review: one small direct Auth/REST module, canonical
TeamTransport boundary, contextual type assigned before freezing (removed implicit
any errors), no auth state mirrored into a second store, no generic retry layer,
casts or file-size explosion. Simplified Auth-403 classification to avoid a nested
exception branch. No actionable structural finding remains in this diff. This is
self-review; no independent approval or weekly whole-project audit claimed.

23 unit/contract tests cover frozen endpoint/headers, wrong accounts, insecure
configuration, safe error classes and timeout without retries. Real local Auth
admin-created users replace incomplete SQL-only fixtures; no hosted identities.
Twelve real DB browser groups exercise Auth mismatch/expired JWT, actual offline
foreground failure/reconnect, lost create/note responses across reload and verified
bootstrap. Three receipts retain bases 0/1/2; one ticket and two notes result.
44 Chromium/WebKit regressions passed; Linux three-engine quality remains a merge
gate. Local Firefox, OAuth consent/callback/refresh and hosted team flows untested.
