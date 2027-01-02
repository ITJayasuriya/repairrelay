# Durable confirmation times

29 December 2026. A volunteer reopening a bench needs to distinguish the last
membership check from the last received queue. React-only time was lost on reload
and a cached role could look recently confirmed even after a long offline period.

The event row stores two additive ISO timestamps beside its snapshot. A bootstrap
commits membershipCheckedAt and queueReceivedAt together; a validated feed page,
including an empty page, advances only queueReceivedAt in the same transaction as
the snapshot/cursor. Local commands, failed transactions, malformed responses and
reads never advance them. Older rows report unknown times until an online refresh.
These are explicitly device-clock receipt/check times, not server commit times or
proof that cached permissions remain valid. Every write still needs server checks.

The workspace and each ticket's existing handoff strip display the saved queue
time and pending count. Role-check time remains separate. No database version,
server schema, data migration, dependency, timer or competing React state is
needed. The account fence and cursor compare-and-swap still protect both values.
Manual team recovery includes the same metadata from the atomic workspace read.

Ponytail/Thermo review: removed the ephemeral timestamp owner, kept metadata in
the existing atomic event record and kept one handoff strip per ticket. No new
wrapper or structural blocker. Native time elements, existing cream-ticket/ink/
blue-orange status tokens, 16px inputs and layout are preserved. Unknown-time,
failed-save, offline and resumed states remain explicit.

Verification: actual IndexedDB legacy reads, abort rollback, invalid page rejection,
local write invariance and close/reopen persistence; rendered online/offline error
journey and production cold offline reload compare the original time attributes.
See STATUS.md for final commands, revision, screenshots and remaining release gates.
