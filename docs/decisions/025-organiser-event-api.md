# Online organiser event boundary

22 December 2026 recovery. Ponytail and Thermo-Nuclear self-review; no independent
approval claimed. This is the discovery/create API prerequisite for organiser UI,
not a delivered organiser screen or completed v1 workflow.

Reuse the server-verified, fixed-account transport and its timeouts, no-store
requests and safe errors. Event discovery reads through existing RLS; the client
never infers membership from owner IDs or cached roles. Pages contain at most 50
validated events, ordered by UUID, with the final UUID as the next-page cursor.
An empty page ends a scan; discovery is an online view rather than a transactional
snapshot. Refresh from the beginning to discover concurrent insertions or changed
membership. No persistent copy or offline membership authority is introduced.

Creation takes a caller-owned UUID and immutable input. It never generates a new
identity or retries automatically; a future UI must durably retain its pending
creation request before sending. Repeating the same request after a lost response
uses the existing idempotent server RPC. Validate inputs and returned identity,
owner, title, date and timezone. The server remains responsible for timezone and
ownership authorization. No new RPC, grant, migration, dependency or hosted write.

Review: the existing transport owns credentials and request dispatch; event wire
schemas/page invariants live with their contract. No generic CRUD layer, duplicate
fetch helper, permission matrix or retry queue. Keep the substantial real browser
fixture in a dedicated script rather than growing the existing 890-line runner.
No product file crosses 1,000 lines; no structural blocker found in this diff.

Validation: check,47 unit tests,build and68 Chromium/WebKit regressions pass.
All23 real local Supabase browser groups pass, including a real committed/lost
create response, exactly one discovered event after retry, outsider isolation,
member access then revocation, and keyset exclusion. Existing claim races,
account isolation, conflict resolution and dependent note recovery stay green.
Linux Firefox for this new revision awaits required CI. No layout change; earlier
screenshots/accessibility evidence is not claimed as a new UI review.

Next: organiser discovery/create UI with durable pending creation and account
switch fencing, then exact-account member controls and event-close/export flows.
PWA/storage/update safety, declared ORDS mapping, device/load/a11y/clean-checkout,
release and external pilot evidence remain unfinished. January5 remains at risk.
