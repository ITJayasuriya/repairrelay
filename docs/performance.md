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
