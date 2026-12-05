# Immutable team delivery and local acknowledgment

5 December 2026. Infrastructure for create/note only; no production auth/UI claim.

Dexie v3 adds event/account-partitioned deliveries without replacing v1/v2
snapshots or pending commands. The envelope is frozen before network I/O. The
stored base version, schema version, payload and command identity are reused
after loss/reload. Local receipts are retained for the event lifetime to prevent
an acknowledged command ID from being enqueued again. No local ticket/owner is
manufactured. Deleting local receipts safely is future explicit event cleanup.

The sender uses a fixed verified account/token transport, checks the active
account generation at every request boundary and rejects mismatched receipts.
The production OAuth adapter is still required. No credentials are stored here.
An account change while a request is in flight can leave a real server commit;
local intent stays pending for the original account to retry with its receipt.

Pull changes through a receipt's sequence before acknowledgment. The feed cache
and cursor retain their existing atomic transaction; a receipt never advances a
cursor. If the next storage commit fails, retry returns the same server result.
The acknowledgment transaction stores the receipt, removes the pending command
and unblocks the next note together. Only append-only notes can advance their
base without explicit field conflict review. Two tabs freeze the same envelope;
competing cursor writes reject and require another foreground pass. A two-tab
lease and reconnect scheduling still need auth/UI integration. This bounded
sender performs no automatic retries, background polling or silent rebases.

Ponytail/Thermo-Nuclear review: direct create/note wire contract, one delivery
ledger, one acknowledgment transaction, separate bounded orchestration. Removed
a payload cast and dynamic import; centralized identity/payload receipt validation
before any feed request. No dependencies, server grants or file over 1,000 lines.
No actionable structural regression identified in this slice. This self-review
is not an independent approval or the final whole-project release audit.

Evidence: 44 local Chromium/WebKit tests, including concurrent tab freezing,
rollback/retry, wrong receipts/accounts and account switch during dispatch.
Real local Supabase Chromium contracts exercise server-committed lost create and
note responses across reload; exactly one ticket and two notes, three durable
receipts and frozen bases 0/1/2. These tests run in Linux CI alongside the SQL,
race and three-browser suites. Local Firefox remains unrun. No hosted reset,
migration, deployment, device/performance or external pilot claim.
