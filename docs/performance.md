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

Remaining performance gates: rendered500case queue with filters/paging, actual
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
