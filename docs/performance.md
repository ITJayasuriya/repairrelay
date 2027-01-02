# Performance evidence

28 December 2026 lab baseline at application revision
`dce5d7dbbd7e6eed5049d5842294dc19f40c612d`, with clean application source.
[Raw environment and every sample](evidence/event-envelope-2026-12-28T15-00-05.044Z.json).
This is a storage/sync API measurement, not rendered UI acknowledgment, phone
responsiveness, production cold boot or field Core Web Vitals.

Environment: Apple M1, 8 CPUs, 16 GiB RAM, macOS arm64, Node24.21.0 and Playwright
Chromium159.0.8154.6. Unthrottled localhost REST through disposable Supabase/Docker;
no CPU/WAN throttling. Browser APIs import Vite development modules; timings start
after imports/Auth verification. Direct SQL seeds500cases/5000notes outside timing.
The event has ten real disposable local Auth accounts, owner plus coordinators.
No hosted data, visitor details or production credentials enter these fixtures.

| Measurement                                                                   | Samples | Result                             | Interpretation                                                                       |
| ----------------------------------------------------------------------------- | ------- | ---------------------------------- | ------------------------------------------------------------------------------------ |
| Real bootstrap fetch, JSON validation and IndexedDB cache                     | 5       | p50 445.4ms; max 504.9ms           | Local network baseline only                                                          |
| Cached500case/5000note workspace read and validation                          | 5       | p50 13.4ms; max 20.3ms             | Below the proposed2s cached restore target in this lab                               |
| Transactional note intent save, including existing snapshot/outbox validation | 100     | p50 13.3ms; p95 15.0ms; max 20.4ms | Below150ms API acknowledgment target; no React/input timing                          |
| Real foreground sender,100pending notes                                       | 1 batch | 9575.1ms                           | Below30s on localhost; includes durable envelopes, pulls, acknowledgments and leases |
| Ten distinct actors,10sequential noteRPCs each, concurrently                  | 1 batch | 275.5ms total                      | Direct Node REST batch; distinct from browser foreground sync                        |

The fixture verifies no pending browser commands after sync, cursor100 and5100
notes; after the ten-actor batch it verifies cursor200,200receipts and5200notes.
Server row-lock serialization preserves canonical sequencing. This is not a
stress capacity ceiling or a guarantee under Wi-Fi loss. Five restore samples
and one batch cannot characterize tail throughput reliably. No speculative
storage/index refactor is justified by these passing API measurements.

To reproduce on macOS/Linux, start the disposable local stack and run:

```sh
REPAIRRELAY_MEASURE_ENVELOPE=1 npm run test:db:browser
```

This runs the32existing real-database browser groups before the optional benchmark,
creates ten random local fixture users, and removes all fixture events/users in
the existing finally cleanup. A timestamped JSON report under docs/evidence records
revision, dirty-source flag, hardware/browser/network, raw samples and target
comparisons. Tokens and repair payloads never enter the report. Timing targets
are reported, not brittle CI assertions. Integrity assertions are mandatory.

At this API baseline, remaining gates were rendered500case filters/paging, actual
input-to-save acknowledgment, real Android/iOS hardware, constrained WAN/CPU,
production boot and repeat-run distributions. The local team queue now renders ten tickets at a time with confirmed assignment/
status filters. A500case/5000note browser fixture asserts fewer than1200DOMnodes
in that region and preserves pending authority/form text. This is a DOM bound,
not a wall-clock rendering measurement; the UI timing gates above remain open.

## Production UI and constrained network — 31 December

Application revision `1d99b71e6de685fbbec49b8016d2fe5f2d904ad9`, clean application
source. [Every raw sample and environment](evidence/workspace-ui-2026-12-30T20-00-58.962Z.json)
is retained, including misses. The production Vite artifact uses real local
Auth/REST/Postgres and ordinary forms; it never imports development modules.
The fixture has 500 cases, 5,000 notes and ten visible tickets. Each profile saves
100 notes through the UI, then syncs those notes through the real sender.

| Rendered UI measurement                                          | Localhost     | Constrained desktop emulation   |
| ---------------------------------------------------------------- | ------------- | ------------------------------- |
| Cold team shell, five samples, p50 / max                         | 56.3 / 93.3ms | 1,635.0 / 1,737.8ms             |
| Saved event open, five samples, max                              | 71.7ms        | 118.6ms                         |
| Note submit to rendered durable acknowledgment, 100 samples, p95 | 68.0ms        | 223.3ms — misses 150ms target   |
| Manual sync of 100 notes to rendered finish, one batch           | 19,280.9ms    | 104,457.2ms — misses 30s target |

The constrained profile applies 150ms CDP latency, 200,000 bytes/s download,
93,750 bytes/s upload and 4x CPU slowdown on the same M1 desktop. This is a lab
simulation, not a measured phone, real Wi-Fi trial or field Web Vitals. The
remote initial event download is reported separately in the raw file. Boot
excludes identity confirmation; cached event-open excludes shell/auth setup.
Service workers are blocked only for this benchmark to isolate HTTP/CPU costs;
actual worker/offline/rollback behavior has separate acceptance coverage.

Timing starts in the browser's action event and ends after the matching status
DOM update plus two animation frames. Typing, automation setup and actionability
waits are excluded. Local-save acknowledgment follows the IndexedDB transaction;
no timing pass substitutes for data integrity. Both profiles finish with zero
pending commands, 100 receipts, cursor 100 and 5,100 server notes. Each synthetic
event and its rows are removed in finally cleanup; the parent runner removes its
Auth fixture accounts. No tokens, account IDs or repair text enter the report.

Reproduce against the disposable local stack:

```sh
REPAIRRELAY_MEASURE_UI=1 npm run test:db:browser
```

This runs the normal real-database browser groups plus the optional benchmark.
Timing targets are reported as booleans, never converted into passing assertions.
The runner asserts rendered pagination/DOM bounds, no horizontal overflow, server
counts, cursor and no pending work. Mobile pending and desktop confirmed
screenshots are saved under ignored test-results. The initial screenshots were
inspected. Further performance work must retain these baseline misses and rerun
the same production UI measurement; the earlier API-only baseline cannot close them.

## Receipt and review-query follow-through — 1 January

The original misses above remain retained. These two further runs use the same
production UI fixture, network/CPU profiles and timing intervals. The final
harness adds only metadata making the existing unopened closure/retention-panel
flow explicit; each report records the actual harness hash and environment.

| Clean application                                               | Local-save p95, localhost / constrained | Sync100, localhost / constrained | Result                                                  |
| --------------------------------------------------------------- | --------------------------------------- | -------------------------------- | ------------------------------------------------------- |
| `4e49682` adjacent receipt feed                                 | 75.1 / 227.1ms                          | 19.896 / 86.627s                 | Both constrained targets still missed                   |
| `13dbbc8` atomic receipt acknowledgment plus first-open reviews | 65.1 / 132.7ms                          | 12.930 / 56.975s                 | Local-save target met; constrained sync still misses30s |

[Intermediate raw samples](evidence/workspace-ui-2026-12-31T19-54-34.814Z.json)
and [final raw samples](evidence/workspace-ui-2026-12-31T20-04-00.103Z.json) include
all100save timings per profile. Final cached event-open max is136.3ms, below2s.
Both profiles verify100receipts,5100server notes,cursor100 and zero pending work;
fixture events/rows and the outer Auth users are removed. All37ordinary realDB
browser groups also pass on the final application. No hosted data was changed.

The sender uses an adjacent validated receipt as the next contiguous feed entry;
gaps still pull unseen changes/tombstones and a final pull checks later work.
Snapshot/cursor/receipt/outbox acknowledgment now commit together, avoiding a
second change notification. The existing closure/deletion live queries begin
only after first opening their disclosures and stay live thereafter. The tested
intake/sync flow leaves those disclosures unopened; this is not a guarantee for
every combination of open panels or workload. No validation or permission check
was removed to obtain the timings. See decisions043–045 for regression/review.

Each sync value is still a single batch, not a stable throughput distribution or
phone/WAN claim. No other test job ran during the final measurement. The150ms
latency,1.6Mbps download and4xdesktop CPU profile remains emulation on an M1.
The56.975-second constrained result is an **open release performance finding**.
Next: profile repeated snapshot/outbox validation, live-query/hidden device-work
rendering and IndexedDB transaction costs before choosing another optimization;
retain dependency order, atomic receipt recovery and account/tombstone fences.

## Measured read costs — 1 January recovery

An exploratory profile at clean application `1094130` used the same production
fixture with temporary CDP sampling (2,000 microseconds) and selected
IDBObjectStore request counters around constrained manual sync. It counted 507
`events.get` and 499`deliveries.get` requests for 100 notes. The 55.1s profiler interval
included 18.2s in its idle node; generated schema checks and IndexedDB callbacks
were prominent self-time samples. Counts exclude index/cursor iteration. These
are diagnostic observations, not a complete CPU breakdown or a phone/WAN result.
[Original raw UI samples](evidence/workspace-ui-2027-01-01T13-45-46.879Z.json) retain
that temporary harness hash; constrained sync 53.809s includes profiling overhead.
No throughput comparison is inferred from that diagnostic run.

The committed harness now offers the same probe and saves its request counts,
30 hottest sample nodes, interval and limits with the raw UI results:

```sh
REPAIRRELAY_MEASURE_UI=1 REPAIRRELAY_PROFILE_UI=1 npm run test:db:browser
```

It also saves the complete CPU profile in ignored `test-results/sync100.cpuprofile`.
This opt-in instruments only a disposable browser context, captures no request
bodies/tokens/repair content, and adds overhead. Use the ordinary measurement
command without `REPAIRRELAY_PROFILE_UI` for release timing comparisons. It still
runs integrity assertions, removes only its own fixtures and records the exact
application/harness revision. Device-work review, closure and retention remain
unopened in the benchmark; requested panels retain their live costs. See
[review046](decisions/046-measured-sync-reads.md) for the measured fixes and limits.

The committed profiler at clean application `212f8a7` was exercised in a separate
run. [Profile, request counters and UI samples](evidence/workspace-ui-2027-01-01T13-57-07.243Z.json)
record 407 snapshot gets and 299 delivery gets, respectively 100 and 200 fewer
than the exploratory probe. Profiled constrained sync took 48.260s, with 18.2s
in the idle sample node. Both profiles retain 100 receipts, 5,100 notes, cursor
100 and zero pending work, and remove their fixtures. This verifies the committed
profiler itself and the read reduction; it does not close the 30s timing finding.

## Ordinary production comparison — 1 January recovery

The final **uninstrumented** run uses clean application
`212f8a70ee0de9594ba36a884d5e3db78a4820ac`.
[Every raw sample and environment](evidence/workspace-ui-2027-01-01T14-00-11.785Z.json)
records the same 500-case/5,000-note fixture, forms, 150ms network latency,
1.6Mbps download and 4x M1 desktop CPU profile. No other test job ran during it.

| Measurement                                   | Localhost | Constrained desktop emulation   |
| --------------------------------------------- | --------- | ------------------------------- |
| Cached event open, five samples, max          | 50.1ms    | 137.9ms                         |
| Durable note acknowledgment, 100 samples, p95 | 65.1ms    | 117.4ms                         |
| Manual sync, one 100-note batch               | 8.780s    | **47.841s — misses 30s target** |

The preceding clean `13dbbc8` ordinary run measured constrained sync 56.975s.
The new result improves that measured batch while retaining the miss. Neither
one batch nor profiler self-times establish a stable tail distribution. Local
save remains below the 150ms target, and cached open remains below two seconds.
Both profiles verify 100 receipts, 5,100 server notes, cursor 100, zero pending
commands and cleanup. All 38 ordinary realDB browser groups pass in this run.
The pending-mobile and confirmed-desktop full-page screenshots were inspected;
readable conflict/draft detail has separate focused screenshots in the product
regression. No field Web Vitals, physical phone, real WAN or hosted team claim is
implied. The existing public demo remains revision `1507fff`.

The remaining measured cost includes repeated full-row cloning/validation in
atomic acknowledgment, the canonical page writer and saved-event subscriptions.
Next inspect those boundaries for reuse of one validated row within the existing
transaction; preserve malformed-storage rejection, frozen envelopes, dependency
order, crash rollback, account invalidation and unseen note/tombstone gaps. Do
not replace durable boundaries with a long-lived in-memory snapshot cache merely
to meet a lab number. The 30s finding remains open, along with release gates in
STATUS. The final delivery date remains 5 January 2027.

## Reusing the validated receipt workspace — 2 January

Intermediate runtime `3109a901b16444611e2134b4a7887091f7fde79b`:
[raw samples](evidence/workspace-ui-2027-01-01T19-54-30.411Z.json).
The unchanged production UI harness reports constrained sync100 **41,844.5ms**,
local note acknowledgment p95 **112.4ms**, cached open max **88.5ms**. Localhost
sync100 is **7,430.8ms**, acknowledgment p95 **65.4ms**. The30s constrained sync
finding remains open; integrity and fixture cleanup pass in both profiles.

The report's `application_source_dirty` flag is true because the next unit's
regression test was prepared in `src/api/team-contract.test.ts` during this run.
Runtime source and benchmark harness matched3109a90; the test is not bundled.
This is an intermediate measurement, not the final clean-source release baseline.
No other test job ran during its measurement intervals. All previous environment,
500case/5000note/100dependent-note workload, timing definitions and single-batch
limits remain.38real-localDB browser groups pass with that runtime. The next
ordinary measurement follows the committed validation-boundary changes.

## Boundary-owned validation — final ordinary run, 2 January

Clean application `61cc14f3ef2f0b206f2c24e940093684a492fa3d`:
[every raw sample and environment](evidence/workspace-ui-2027-01-01T20-01-01.335Z.json).
No other test job ran during these measurements. Runtime source and the unchanged
benchmark harness were committed; `application_source_dirty` is false. The harness
hash is `821beb40e564f199fe5aea422ad4a97d0bb465b1911190481ed99ae0e5f9b661`.

| Production UI measurement                   | Localhost | Constrained desktop emulation |
| ------------------------------------------- | --------- | ----------------------------- |
| Saved event open, five samples, maximum     | 66.9ms    | 133.9ms                       |
| Local note acknowledgment, 100 samples, p95 | 65.8ms    | 110.5ms                       |
| Manual sync100 dependent notes, one batch   | 6,063.6ms | 36,694.1ms — still misses30s  |

Both profiles finish with100receipts,5100servernotes,cursor100 and no pending
commands, then remove their own events; outer cleanup removes local fixture
accounts. All38real-localDB browser groups also pass. The saved-open2s/local-save
150ms gates pass in this lab. The constrained sync gate remains open, despite
improvement from the retained47.841s previous-day result. A single batch per
profile cannot establish tail performance or real-world reliability. AppleM1,
Node24.21.0, Chromium159.0.8154.6 and the same150ms/200000Bps/93750Bps/4xCPU
conditions remain; no phone, actualWAN or fieldWebVitals claim is made.

Reviews047/048 explain the smaller transformation and field-boundary changes.
Schema, dependency lock, worker and network workload are unchanged. A separate
instrumented profile is collected afterward; its timing is not substituted for
this ordinary result. Inspected pending360px/confirmed1280px overview screenshots
retain the existing repair-bench layout without overflow. No UI/style changed.

The separate [instrumented profile](evidence/workspace-ui-2027-01-01T20-03-45.624Z.json)
uses that same clean61cc14f application/harness and preserves all integrity/cleanup
checks and38realDB browser groups. It counts **307event-row gets**,100fewer than
the previous407, and the unchanged299deliverygets. Selected native object-store
counts exclude index/cursor iteration. Profiled sync100 is36,744.6ms and the sampled
interval37,532.8ms; profiling adds overhead, so these do not replace the ordinary
36,694.1ms result. The largest sampled self-time nodes include idle19,122.8ms,
pattern validation2700.2ms and an IndexedDB success callback2310.5ms. Idle time is
not a precise network attribution, nor are these node self-times a whole-pipeline
breakdown. Future work should use this profile to distinguish required boundary
validation/row cloning from avoidable repeated work before changing data layout.
All account/lease/ordering guards and malformed-storage/crash/gap/tombstone/frozen
request tests must remain. No further speculative refactor was made in this run.

## Atomic next delivery and boundary guards — 2 January recovery

Clean implementation `c1120deabe2bd0259267baa39bce8b451dead1e8` freezes the next
eligible request with acknowledgment, retaining full workspace validation and
atomic receipt/cursor/outbox/dependency persistence. Its ordinary constrained
sync100 is32.9261s, still above30s. Separate profiling counts208eventgets versus
307in the preceding clean implementation. [Intermediate ordinary samples](evidence/workspace-ui-2027-01-02T15-56-03.362Z.json)
and [separate profile](evidence/workspace-ui-2027-01-02T15-58-44.859Z.json) retain
those results and718controlgets/305leasegets. The read-between-sends regression
failed before the fix, and next-freeze disk failure rolls the whole transaction back.

Final clean implementation `84bc97545f9e879bb0e59312393702cf27347d39` puts initial
and post-conflict preparation at their actual transitions. It eliminates
consecutive no-I/O renewals and the duplicate account read in the same guarded
transaction; request, receipt, account and lease boundaries retain their guards.
See[review049](decisions/049-atomic-next-delivery.md).

[Final ordinary raw samples](evidence/workspace-ui-2027-01-02T16-04-37.155Z.json)
use the unchanged production500case/5000note/100dependent-note workload:

| Measurement                              | Localhost | Constrained desktop emulation  |
| ---------------------------------------- | --------- | ------------------------------ |
| Local-save acknowledgment p95,100samples | 64.9ms    | 120.8ms                        |
| Cached event-open max,5samples           | 64.8ms    | 137.1ms                        |
| Manual sync100,1batch                    | 4.8645s   | **33.3949s — still misses30s** |

The [final separate profile](evidence/workspace-ui-2027-01-02T16-07-04.323Z.json)
confirms207eventgets/517controlgets/205leasegets and299deliverygets. Relative to
c1120de this removes1event read,201control reads and100lease reads/writes. Profiled
sync33.1116s includes instrumentation and is not substituted for ordinary timing.
Ordinary guard-follow-through timing is slightly slower than the earlier32.9261s;
these single batches do not establish a timing gain for that change. Operation
reduction is observed, and the30s release finding remains open.

Both final runs verify100receipts/5100notes/cursor100/pending0, clean up their own
events/rows and outer Auth users, and pass all38real-localDB browser groups. No
other verification job from this run ran during either measurement interval.
Chromium159.0.8154.6 on the recorded M1 environment,150msRTT/1.6Mbps/4xdesktopCPU,
collapsed/unopened device/closure/retention reviews and one batch per profile are
unchanged limitations. No phone/WAN/fieldWebVitals claim. The profile's prominent
idle/schema/IndexedDB samples are not complete cost attribution. Next: separate
remaining full-row cloning, metadata-list/live-query and validator/render costs
before another regression-backed change; retain all validation, account/order,
crash/gap/tombstone and original frozen-request guarantees.
