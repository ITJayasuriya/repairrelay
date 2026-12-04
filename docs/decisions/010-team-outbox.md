# Team outbox: durable intake and notes

4 December 2026. Storage groundwork, not a shipped team UI or sync engine.

The confirmed server snapshot stays canonical. A workspace transaction reads it
alongside pending intent; the UI can derive provisional intake and note rows
without manufacturing a ticket, owner, server version or acknowledged save.
No extra optimistic snapshot table or competing cache is needed. Dexie v2 adds
one compound-key command table while retaining the existing v1 cache and account
generation control. The sample/demo database is untouched.

An enqueue transaction checks the active account, cached event, local role hints,
case existence and the 500-command cap, then writes one immutable normalized
intent. Same command/content retries return the original dependency and order;
changed content rejects. Consecutive commands for a case depend on the prior ID.
The IndexedDB transaction serializes competing tabs. A dependent note uses base
zero for provisional intake; this is not a sendable RPC envelope. A future sender
must wait for its create acknowledgment, materialize the envelope once, preserve
it across response loss and reconcile canonical results without advancing the
feed cursor from a receipt. Field updates will require explicit reviewed
preconditions; they must not copy the append-only note policy.

Closed events and account changes never discard pending intent. Existing-ID
retries remain readable at capacity/closure, while new writes fail. Cached role
checks are usability checks only; RPC membership/ownership checks are mandatory.
These functions do not authenticate anyone. Auth wiring, sender/acknowledgment,
conflict UI, export UI and account-switch warning remain delivery work.

Ponytail and Thermo-Nuclear self-review: kept server wire shapes and one durable
outbox, derived workspace rather than maintaining duplicate projections; no new
dependency, generic persistence wrapper, transport policy or optimistic owner.
The runtime module dependency on team-cache has only a type-only reverse import.
No file crosses 1,000 lines. No actionable structural regression identified.

Browser evidence covers transaction abort, retries/content mismatch, competing
intakes, per-case dependencies, reload, account A/B/A and event closure retaining
intent, v1-to-v2 upgrade, repairer restrictions and actual 499/500/501 boundary.
The large-queue fixture seeds directly; it is not a throughput benchmark. Local
Chromium/WebKit only; Linux CI must run Firefox before merge. No new real REST
sender/reconnection claim, hosted migration, deployment or performance claim.
