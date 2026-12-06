# PKCE session boundary

7 December 2026. Team integration groundwork; no team entry UI is enabled yet.

Use the installed Supabase SDK for PKCE verifier/session storage, code exchange,
refresh and cross-tab Auth notifications. Explicit callback exchange strips the
entire query/fragment from history before sending a code. Implicit tokens and
provider errors are rejected. Callback flow IDs are passed through to the SDK.
Google requests only the provider's basic identity scopes. SDK requests are
bounded to 15 seconds with cookies, redirects and HTTP caching disabled.

Cached SDK user data is an expected identity, never authority. Each connect first
obtains the SDK's current/refreshed session, verifies its fixed bearer token with
Auth /user using the existing transport, then activates the account generation.
Revision checks reject a switch/refresh during verification. Cache activation and
identity invalidation are serialized, so a later identity transition wins even
when IndexedDB is committing. Initial anonymous sessions clear stale authority.
Repeated sign-in/refresh of the same account preserves its generation; signing
out or changing identities invalidates stale handles without deleting records.
A request already committed server-side may finish after a switch; sender cache
guards reject its stale acknowledgment, leaving its immutable original for retry.

The future UI must construct one owner only in team mode, dispose its subscription
on exit, use connect per foreground pass and offer sync/export/cancel before
logout or switching. Never render another account's cached event while waiting
for verification. Auth/backend outages keep pending work intact and block new
remote authority. This module does not claim complete offline reauthentication,
team workflows, conflict UI, a send lease or Google consent validation.

Ponytail/Thermo-Nuclear self-review: reused endpoint validation and fixed-token
transport; SDK owns OAuth, no new auth protocol or dependency. Separate small
module; no domain logic in UI or generic transport. Review fixed stale anonymous
startup and activation ordering rather than adding UI flags/workarounds. No
remaining structural blocker found; self-review is not independent approval.

35 unit/contract tests pass, including identity change during verification and
cache commit, failed verification, callback scrubbing, refresh and logout failure.
48 Chromium/WebKit regressions passed before the final anonymous-startup fix;
affected PKCE and real local Auth regressions rerun for that fix. Local disposable
Auth verifies password login, actual token refresh, account-switch isolation,
logout/reauth, new generation, and unchanged pending draft. These are SDK lifecycle
checks; real Google consent/successful hosted OAuth callback remain untested.
No hosted migration, hosted data mutation or deployment belongs to this change.

References: [Supabase PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow),
[code exchange](https://supabase.com/docs/reference/javascript/auth-exchangecodeforsession),
[Auth events](https://supabase.com/docs/reference/javascript/auth-onauthstatechange).
Installed SDK types/source were also inspected; callback never calls back into
SDK methods from inside its auth-state notification.
