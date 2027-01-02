# Local release setup and compatible rollback

30 December2026. These are local release rehearsals, not a production deployment
or a v1 tag. The public demo still serves1507fff. Required LinuxCI, hosted schema/
Google OAuth integration, physical-device/AT checks and external pilot evidence remain separate gates.

## A fresh disposable database

From this repository with Node24, installed dependencies and Docker available:

```sh
npm run test:db:fresh
```

The runner copies only the committed Supabase configuration/migrations into a new
temporary project, chooses a unique project/container identity, remaps local ports
to553xx and uses an empty seed. It does not copy .env, CLI .temp/.branches or link
metadata. It starts new database/Auth/REST services with ancillary services excluded,
asserts an empty repair database and all migration-history entries, then runs every
committed SQL/RLS suite. Fixture transactions roll back. Only its own stack/volumes
and temporary files are removed. No existing database is reset or linked and no
hosted URL is accepted. Start/status output is suppressed because it may contain
local credentials; failures identify the phase rather than printing payloads.

[Actual fresh-database evidence](evidence/fresh-database-2026-12-29.json) records
all seven migration hashes and seven passing SQL/RLS suites at applicationa9006a2.
The existing Docker installation/images and installed CLI were reused. This is
proof of fresh database migration/setup, not an independently installed machine.
Concurrency and actual browser/Auth/REST journeys were separately rerun against
the original disposable stack: six race groups and32browser groups passed.
Do not use a hosted reset command to reproduce this evidence.

## An actual checked-artifact rollback

Select a reviewed PWA-bearing commit with the same checked dependency lockfile.
Do not execute an untrusted fork/ref with local credentials. For this rehearsal:

```sh
REPAIRRELAY_ROLLBACK_REF=b4a70929f6e85ff8d45fcf4e738f90fa43a2b9aa npm run test:rollback:local
```

The test server archives that exact local commit into a temporary source directory,
compares its dependency lock to the current tree, and builds both real source
versions with synthetic localhost-only API configuration. Existing node_modules
are reused deliberately after that equality check; changed dependencies require
independent installation/build verification. Each artifact gets its actual source
revision marker and a test-only version marker. No test endpoint enters production.
Ordinary PWA tests keep their two current-source fixtures; the actual rollback
case is explicitly skipped unless a reviewed previous ref is supplied. The named
rollback command requires that ref and never treats the skip as a passing rehearsal.

The journey installs/controls the old shell, downloads a synthetic event, saves
and freezes an intake request against an unavailable fixture server, and captures
its manual recovery record. An upgrade waits naturally, then activates only when
the last old tab closes. The new app retains the frozen bytes and adds a dependent
note. Restoring the old artifact also waits naturally. Its original account,
confirmation times, pending chain and frozen request survive; another dependent
note can be saved offline after rollback. Recovery downloads compare every original
request/command rather than merely counting records. Neither worker touches the
IndexedDB store or forces an open form/tab to refresh.

This verifies compatible browser storage and complete HTML/asset/worker replacement
for these two builds. It does not prove compatibility with a pre-PWA artifact,
a future schema/removal, changed dependencies, arbitrary database down-migrations
or the hosted Cloudflare deployment process. Retain the actual checked artifacts
when deploying. A rollback uses the complete previous PWA artifact and the existing
additive server/schema contract; never clear volunteer storage to force it.

## Additivev9 retention rehearsal —30December

At applicationd4841eb, a new separate disposable stack applied all eight
migrations, started with zero repair events and passed all eight SQL/RLS suites.
Only this stack/volumes/temp files were removed; the original stack was preserved.
[Actual fresh evidence](evidence/fresh-database-2026-12-30.json) records hashes,
revision and environment. The original stack separately passed seven race groups
and35realAuth/REST/browser groups, including deletion commit/lost response/retry,
another device's retained late note and deliberate volunteer-copy clearing.

The reviewed previous source isecb041f(IndexedDBv8), current applicationd4841eb(v9),
with the same dependency lockfile. The actual artifact rehearsal now also saves a
v9deletion request, restores the old v8app, compares the exact raw request and
snapshot, returns to the current app and completes the original request. The
older app cannot display/export the newer deletion feature; keep its unknown
records intact and return to the current app to finish. This is data preservation
and current-app recovery, not feature parity in the old UI. The existing frozen
case/note/offline-write rollback remains separately covered.

Use the current source with the reviewed ref:

```sh
REPAIRRELAY_ROLLBACK_REF=ecb041f0136510d64722ddadab4acf23d5c6c91b npm run test:rollback:local
```

The[retention guide](event-retention.md) defines what deletion removes and what it
cannot erase. No hosted down-migration, server reset or browser clear is a rollback
step. Full current-head LinuxCI/publication/normal merge/hostedOAuth/deployment
remain blocked separately.
