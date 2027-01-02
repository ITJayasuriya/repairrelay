# 049 — Freeze the next delivery in its acknowledgment transaction

2 January recovery. Ponytail and Thermo-Nuclear review of delivery preparation,
acknowledgment, every caller, dependency release and the bounded foreground sender.
The prior clean production profile counted307event-row gets for100notes. A new
real-localPostgres regression fails before the fix: between one returned receipt
and the next send, two complete workspaces are loaded, expectedone.

The storage transaction already validates the full snapshot, confirmation and
outbox to acknowledge a receipt. It now uses those same transaction-owned commands
to freeze and return the next eligible request after removing the acknowledged
command and advancing its dependent note. Initial preparation and acknowledgment
share the actual selection/frozen-byte validator in one private function. There
is no cross-transaction snapshot cache, optional trusted path, relaxed parser,
new schema or parallel sender. Every independently opened storage boundary still
validates the whole workspace. Unsupported versions, malformed storage, event and
account partitions, frozen-envelope identity, dependency order and server authority
retain their existing checks. The returned request does not confirm ownership.

The transaction commits the canonical page/cursor, receipt, outbox removal,
dependency version and next frozen bytes together. An injected failure creating
those next bytes rolls all of them back; retry retains the original server command
identity. A duplicate acknowledgment verifies the same receipt and returns the
same eligible envelope. A conflict clears the sender's prepared envelope and
preserves the blocked-case set before pulling/preparing again. The sender retains
its account/lease guards before network I/O; a frozen request may safely outlive
the pass or a crash. The500-command foreground bound and final pull remain.

Review findings resolved: independently reopening the same validated workspace
between acknowledgment and freezing caused redundant reads/parses/transactions.
The existing canonical freeze operation now serves both transactions; it is not a
pass-through wrapper. The dependent command is updated in the transaction-owned
array as well as storage before selection, without rereading the workspace.
The sender holds the immutable envelope for the current request separately from
the next envelope, keeping gap retries typed and bound to the original request.
No file crosses1000lines; no dependency, schema, worker or UI change. No unresolved
structural finding in this increment. This is not the full unpublished-branch
release audit, LinuxCI or hosted rollout; those gates remain outstanding.

The strengthened local browser test checks next-freeze failure rollback,
concurrent duplicate receipts and account invalidation. Existing realDB tests
retain receipt gaps/unseen notes/tombstones, lost responses, claims, unrelated
conflict chains, closed/deleted events and cold offline reconnection. Full results
and clean ordinary/profile measurements are recorded in STATUS/performance.md.
