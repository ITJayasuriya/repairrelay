# 046 — Remove measured sync reads at their owners

1 January 2027, recovery continuation. Ponytail and Thermo-Nuclear review of the
foreground sender, transactional delivery acknowledgment, device-work disclosure
and the existing production benchmark. Today’s target remains four; the earlier
four completed commits and all unpublished work are preserved.

The exploratory constrained production profile at application `1094130` counted 507
object-store snapshot reads and 499 delivery reads for 100 notes. Its 55.1-second
sample interval includes 18.2 seconds in the profiler’s idle node; schema checks
and IndexedDB callbacks account for much of the sampled work. This identifies
local repeated work alongside network wait, rather than proving a capacity limit.
The associated raw UI samples are retained in performance.md. Profiling adds
work and must not be presented as an uninstrumented throughput improvement.

Two findings have direct owners and small complete remedies:

- The sender read a full workspace only to decide whether acknowledgment could
  advance the cursor. Acknowledgment already reads and validates that workspace
  in its transaction. It now reports a typed feed gap before any write; only that
  result causes the sender to pull through the receipt and retry acknowledgment.
  The shared page validator, all account/lease guards, frozen bytes, dependency
  ordering and atomic snapshot/receipt/outbox commit remain unchanged. Generic
  storage/auth failures never enter this recovery branch. All callers were read.
- The native device-work disclosure mounted every conflict subscription before
  anyone opened it. It now mounts its existing content on first open and keeps
  it mounted through collapse/reopen. The boolean resets when another workspace
  is opened. No competing snapshot, subscription manager or disclosure component
  is introduced; draft text, latest evidence and resolution focus remain owned
  by the existing components. Once requested, the review retains its live cost.

The regression failed before each fix: both engines observed three delivery reads
before opening, and the real Postgres sender exceeded two snapshot reads between
an adjacent receipt and its cache write. The fixed realDB suite passes 38 groups,
including unseen note/tombstone gaps, failed cache writes with identical retries,
lost responses, concurrent claims, dependent ordering and account fencing. The UI
test verifies keyboard first-open, unsubmitted draft retention, new conflict/feed
evidence while collapsed, safe reopening and account invalidation. An initial
assertion accidentally included the added batch’s pulls; it was corrected before
the intended pre-fix failure. A final account-alert locator was narrowed because
several existing components correctly report invalidation; no product behavior
was changed to satisfy it. The full suite also exposed a pre-existing year-2026 assertion in confirmation
metadata coverage. It now checks that the actual receipt time falls within the
browser’s download interval, preserving a meaningful clock assertion across
year changes. Final suite results are recorded in STATUS.

Interface Design and Better Typography preserve the repair-bench direction:
cream ticket paper, graphite bench text, orange provisional work, blue confirmed
handoff, green outcomes; native controls, system text, 16px inputs, borders and the
existing 4px spacing scale. Ticket/owner/next action still lead. No palette, type,
layout or animation change is needed. Inspected Chromium 360px / WebKit 1280px screenshots
show readable pending/conflict values and retained drafts without overflow;
keyboard and Chromium axe pass. Physical devices/human AT remain unverified.

The profiler stays inside the existing opt-in, disposable production benchmark.
It samples only the constrained manual-sync interval and counts selected native
object-store requests. Reports retain zero-based generated asset locations and
node self-times, with no account/token/repair payloads. Index/cursor iteration is
not counted. Its context is always disposed by the existing finally cleanup;
no application instrumentation or dependencies are added. Profiled and ordinary
runs are reported separately. Raw CPU profiles remain ignored in test-results.

No unresolved structural finding remains in this increment: the new gap signal
belongs to transactional acknowledgment, and the UI gate owns only actual first
open intent. No file crosses 1,000 lines. The full unpublished-branch release audit,
current-head Linux CI and hosted rollout remain separate outstanding gates.

Final acceptance before measurement: all 138 Chromium/WebKit product cases passed
in 44.6s; check, 71 unit tests and build passed. Production PWA passed 12 cases
in 13.9s, with four explicit actual-artifact rollback skips; those rollback cases
were not rerun in this continuation. Eight SQL/RLS suites and seven race groups
passed. The opt-in profiler was then exercised successfully at clean application
`212f8a7`: 407 snapshot gets and 299 delivery gets, respectively 100 and 200 fewer
than the exploratory profile. It retained 100 receipts, 5,100 notes, cursor 100,
zero pending commands and fixture cleanup. Profiled sync took 48.260s; it remains
a miss and is separate from the final ordinary measurement in performance.md.
