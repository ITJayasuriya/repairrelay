# Explicit team protocol compatibility

29 December 2026. Schema-1 parsing previously stopped incompatible data safely,
but generic errors did not tell a volunteer how to preserve work and update.

After Auth verifies the fixed account/token, each new transport reads the
server's authenticated command/snapshot version capabilities before any event
request. Both must include this client's version1. Overlapping1/2 support is
valid; no overlap or a missing discovery RPC pauses the pass with bounded update
and recovery guidance. A real503 remains retryable unavailability. Invalid
capability data is rejected. Discovery is additive and reveals no event data;
all canonical RPC authorization/idempotency/version checks remain required.

The server must retain schema1 acceptance/receipts for its full event lifetime.
Deploy the additive RPC before deploying this client. Capability discovery is a
compatibility gate for a bounded transport, not authority and not permission to
rewrite an old request. Future protocol removals require coordinated migration;
never silently rebase/re-version a frozen command or delete its receipt.

Unsupported bootstraps cannot replace existing snapshots; an older client also
refuses to overwrite a newer saved snapshot or send a newer frozen envelope.
The existing account-scoped manual recovery export retains unknown snapshot
fields, original pending commands and frozen deliveries with a warning. It is
not an import or a validated repair summary. No Auth storage is exported.

Ponytail/Thermo review: one literal version and a small shared compatibility
boundary replace scattered message logic; the error class moves out of transport
so local/cache parsers do not depend on network machinery. The initial export
catch around a nested Dexie transaction aborted its parent even when caught.
The corrected direct version branch precedes the nested read, eliminating both
that abort and the exception-based fallback. No wrapper, migration rewrite,
client-side authorization substitute, package or1000-line file was added.

Local migration bookkeeping lacked the roster migration despite an exactly
matching installed function body. Verified that equality before repairing only
that local history entry; then CLI applied the new RPC to127.0.0.1:54322. No hosted
database was touched. Fresh-database evidence remains a separate gate.

Unit tests cover overlap, missing/malformed/incompatible responses, fixed bounded
request order and503 classification. SQL tests deny anon/unauthenticated callers;
existing SQL tests reject a schema2 mutation. Real browser tests pause before
sends, then preserve the original schema1 request on overlap, reject schema2
bootstrap without changing saved times/data, and export future schema2 records
through keyboard recovery without tokens. See STATUS.md for final suite evidence.
