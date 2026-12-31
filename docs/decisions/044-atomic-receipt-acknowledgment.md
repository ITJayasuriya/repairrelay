# 044 — One receipt, one local commit

1 January 2027. Ponytail and Thermo-Nuclear follow-through on receipt optimization.

The intermediate production run at clean application4e49682 reduced constrained
sync100 from104.457s to86.627s, while note acknowledgment p95227.1ms still missed
150ms. Both raw reports remain available. Eliminating a network request alone
does not close the release performance gate.

The receipt cache write belongs in the existing delivery transaction. Moving it
there removes construction of feed entries from orchestration and allows snapshot,
cursor, immutable receipt, pending-command removal and dependent-note release to
commit together. It also avoids notifying live queries twice per command. The
sender only pulls when the receipt is beyond the next cursor; the page validator
still rejects any gap if acknowledgment is called directly. No second writer,
wrapper, storage table or new state machine is introduced.

All callers were inspected: the foreground sender and delivery browser tests.
The new regression fails on both engines before the change. A direct adjacent
acknowledgment now succeeds, duplicate acknowledgments stay idempotent, and an
aborted transaction restores both the empty snapshot/cursor and both pending
commands. Gaps and wrong identities still reject. An account switch during a
response cannot cache or acknowledge the receipt or send its dependent note.
Fourteen affected Chromium/WebKit storage/delivery/lease cases pass. Final realDB
and quality results are recorded in STATUS after completion.

This is a targeted structural improvement, not a completed full-branch release
audit. The source diff removes more orchestration than it adds, keeps page
validation canonical and leaves no unresolved structural finding in this unit.
