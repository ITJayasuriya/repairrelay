# Member roster and exact-account transport

24 December 2026. Scope: additive read RPC, validated member API, real local
Supabase browser and SQL coverage. Member controls are still the next UI slice.

Membership writes already have one server authority: set_event_member locks the
event, checks its owner/open state, and applies an expected membership version.
Reuse it; do not introduce client role authority or another optimistic outbox.
Exact same-state retries are safe, but a version response alone does not describe
the full roster. After uncertain responses, refresh the roster before preparing
new intent. Reload must start with a fresh roster; no durable membership request
or automatic retry is introduced here.

A separate events query followed by a members query could pair an old version
with newer rows. read_event_members is STABLE, so permission, event metadata and
its bounded ordered member page share one statement snapshot. The event owner
remains in events alone. Pages use an exclusive UUID cursor, max 50; consumers
must restart paging if membership_version changes between pages. The frontend
validates event identity, role, order, duplicates, owner exclusion and bounds.
The API never enumerates auth.users; organisers supply an exact signed-in UUID.

Real testing found PostgREST returns SQLSTATE40001 as HTTP500 for a stale
membership mutation. Recognize that code only for set_event_member as terminal
rejection, leaving generic HTTP500 failures unavailable. Parse only the code and
never return database messages to the UI. No changes to case sync retry policy.

Ponytail/Thermo review: no new client/auth wrapper, dependency, duplicate write
policy, local schema, orchestration layer or file approaching 1,000 lines. Roster
validation lives at the API boundary. Server functions use fixed SQL, empty
search_path, explicit grants and membership checks. Nothing is applied hosted.

Verification: 51 unit tests/check/build passed. Real browser test commits a
member change then drops its response, reloads and retries the same payload;
one version increment, owner-only role changes, stale removal rejection,
exclusive cursor, revoked and unrelated account access are checked. SQL tests
exercise 52-member pagination and unrelated event exclusion; existing membership
CAS races and case command concurrency remain passing. See STATUS for final CI.
