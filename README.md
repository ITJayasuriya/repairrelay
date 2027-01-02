# RepairRelay

A mobile-first repair-event handoff tool in development. Try the independent
[local demo](https://isuru-repairrelay.pages.dev/demo): register a synthetic item,
claim it as the demo repairer, leave notes and record an explicit outcome.

The demo persists cases and its command journal transactionally in this browser.
It needs no cloud account. Download a JSON backup before clearing browser data;
storage can be evicted. Restore a version 1 or 2 backup through “Restore a demo
backup” in an empty browser profile, review the counts, then confirm. Restore
never replaces existing tickets. Limits: 5 MiB, 1,000 tickets, 10,000 journal
entries. Keep the original backup file. The backup is not an Open Repair Data
Standard export.
The source build also includes team authentication, recoverable event setup,
exact-account member management, foreground sync and explicit conflict review.
These are tested against disposable local Supabase; the public demo currently
serves the earlier independent demo revision. The local source also implements
server-confirmed event closure, reviewed ORDS0.3 summaries, a static offline shell,
safe waiting updates, explicit reopening of downloaded team work offline and
owner-confirmed deletion with pending-safe device clearing.
See [offline team work](docs/team-offline.md) and [device storage](docs/offline-app.md).
See [event retention](docs/event-retention.md) for deletion, retry and copy limits.
These changes still need current-head Linux CI, integration and deployment.
Do not enter visitor personal information. No pilot results or full v1 completion
are claimed.

## Develop

Node 24 (`.nvmrc`), then `npm ci` and `npm run dev`. No Docker or Supabase
credentials are needed for the demo. For tests install browser binaries with
`npx playwright install chromium firefox webkit`.

Run `npm run check`, `npm test`, `npm run build`, `npm run test:e2e:local`
(Chromium/WebKit on this Mac) or `npm run test:e2e` (all engines in Linux CI).
See [verification](docs/testing.md), [status](docs/STATUS.md),
[implementation](docs/IMPLEMENTATION.md) and [operations](docs/OPERATIONS.md).
The [clean checkout](docs/clean-checkout.md), [performance](docs/performance.md)
and [accessibility scope](docs/accessibility.md) record actual local evidence
and unverified release gates.
For the owner/member workflow and recovery behavior, read
[team membership](docs/team-members.md).

MIT licensed. Contributions: read CONTRIBUTING.md and choose an open issue;
please discuss protocol changes first.
