# Durable membership requests

25 December 2026. Ponytail and Thermo-Nuclear review of the membership persistence
increment on build/foreground-sync-retry (core a130fa8 plus regression changes).

Membership writes use the existing owner-authorized, event-locked PostgreSQL RPC.
The browser saves the exact target identity, role and membership precondition
before sending. A separate additive IndexedDBv6 table holds one unresolved request
per account/event. A local command UUID prevents one tab from replacing another
request while a response is in flight; it is not a new server receipt identity.
The server's existing version/current-role contract remains authoritative.

The network request runs outside IndexedDB. Acknowledgement is written only after
checking active account generation and the saved request identity again inside a
transaction. Storage failure retains the original request. A retry uses identical
input, never a freshly read membership version. Zero is a valid confirmed no-op
version, so null alone means unconfirmed. Another edit may replace a confirmed
slot; this table is pending-work recovery, not a membership audit log.

Recovery reads membership slots in the same account-scoped transaction as other
team work, including slots whose event was never downloaded. Sign-out review
counts unconfirmed slots and keeps them for the original account. No credentials
are included. As before, recovery is a manual review record, not an import format.

Structural review: kept this organiser-specific lifecycle out of case FIFO sync,
reused transport validation and the canonical server permission/precondition
contract, and avoided a configurable generic pending-command framework. The new
module is108 lines; no file crosses1000 lines. Recovery now uses Dexie's table-array
transaction overload rather than exceeding its variadic TypeScript limit. No
new dependency, permission grant, hosted migration or structural blocker.

Evidence:51unit/check/build and80Chromium/WebKit tests pass. The subsequently
strengthened logout/download journey passed all6 tests in both local engines.
25real local Supabase browser groups and full SQL/RLS/workflow/closure/membership+
command races pass. A real membership commit loses its response, reloads, and
retries byte-identically to one resulting member/version. Storage tests cover
save/ack rollback, competing edits, identity reuse, account fencing, invalid and
late receipts, zero-version no-op, reopen and recovery. Production1507fff remains
HTTP200; mobile intake/claim/offline note/online reload/no overflow verified.
No deployment. Linux Firefox requires current-head CI; not run locally.

Remaining consumer contract: member edit controls must show saved intent and
explicit retry, owner/server-confirmed authority, account fencing, and a deliberate
review/export path for stale or rejected requests. Do not silently discard or
rebase them. This increment does not claim that member management is complete.
