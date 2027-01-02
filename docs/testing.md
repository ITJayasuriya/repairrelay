# Product verification

25 November 2026, macOS / Node 24, working tree based on 6156643.

- `npm run check`, `npm test` (3 domain cases), `npm run build`: passed.
- `npm run test:e2e:local`: 10 passed across Chromium and WebKit.
- Storage tests use real browser IndexedDB: atomic snapshot/journal rollback,
  retry identity and mismatched payload rejection, competing local claims.
- Journey: intake, simulated claim, note, refresh, disconnect network, wait for
  part, close with explicit outcome and download/inspect JSON backup.
- Two tabs observe commits. Injected quota failure retains form text and does
  not acknowledge a save. Empty and whitespace-error states are covered.
- Chromium axe: empty and completed views have no automated violations. Keyboard skip
  target is checked. macOS WebKit's default Tab skips links: its first control
  is category; focus/Enter separately verifies the skip link target.
- Desktop (1365px) and mobile (360px) screenshots manually inspected; no
  horizontal overflow. System 16px body/inputs, descending headings, tabular
  ticket references and visible focus. No truncated repair text.

Local Firefox remains unrun due to documented startup failure. Required Linux
CI runs all three engines. No VoiceOver, NVDA, real-phone, 400% zoom or field
performance result is claimed. No benchmark or pilot result is fabricated.

The network-disconnected journey verifies local edits in an already loaded
app; offline cold loading is not implemented. Tests do not validate team RPCs,
RLS, server claim races, lost server responses or a team sync cursor.

Initial Linux CI: 12/15 passed. Firefox completed workflow assertions then
crashed in axe scanning; Linux WebKit rejected a macOS-specific Tab expectation.
Axe now runs in Chromium only (as scoped by ENGINEERING.md); all workflow and
storage tests still run in all three engines. The Tab exception is macOS-only.
Firefox/WebKit automated axe coverage is not claimed.

## Day 2 recovery verification

26 November 2026, macOS / Node 24, 44ab653 source.
Seven domain tests and 16 Chromium/WebKit browser tests passed; check/build
passed on the corresponding working tree. Initial local run was 15/16 because
the new disclosure changed the macOS first Tab target; the corrected suite
passed. Chromium axe checked the restore preview. Desktop 1280px and mobile
360px screenshots were inspected. Restore failure/rollback uses real IndexedDB
and an injected quota error, not a mocked persistence adapter.
The macOS first control is now the recovery disclosure; skip target is still
verified explicitly. Linux first Tab remains the skip link.
See decisions/003-demo-recovery.md for limits and exact coverage boundaries.

PR #14 initial Linux run 45860455443: 21/24, three recovery walkthroughs
stopped at a macOS-only screenshot path. Use Playwright testInfo.outputPath
for portable, test-isolated evidence. The corrected four affected local tests
and check passed before pushing the fix; required Linux rerun remains the gate.

## Demo outbox (27 November)

`tests/demo-sync.spec.ts` exercises real IndexedDB in each configured browser:
commit with lost acknowledgment, identity-preserving retry, concurrent sync
calls, per-case dependent blocking, progress for unrelated tickets, the 500
pending-write boundary, offline manual simulation, refresh and focus. Conflict
review has Chromium axe coverage. These are simulator tests; they do not prove
Postgres races, network reconnection or canonical server authorization.
Version 1 backups intentionally omit simulator state and replay as pending.

## Conflict resolution regression

`tests/demo-resolution.spec.ts` exercises the browser-only practice scenario,
full dependent local review, select-server/combine choices, stale reviews,
lost resolution acknowledgment, two-tab protection, atomic save rollback,
post-resolution dependency ordering and replay/restore of version 2 backups.
Run `npm run test:e2e:local` on this Mac; Linux CI includes Firefox as well.
The simulator is not evidence for real Postgres authorization or race behavior.
Backups with resolution history need this build or later; see decision 005.

## Local team database tests

Start Docker and `npx supabase start` from this repository. On a new local stack,
startup applies committed migrations; on an existing stack run
`npx supabase migration up --local`. Then `npm run test:db` executes rolled-back
SQL authorization assertions plus a two-connection membership race. It targets
only the fixed `supabase_db_repairrelay` Docker container, accepts no remote URL,
and requires no hosted credentials. Never substitute a linked/hosted reset.
The race uses random synthetic identities and removes them in a finally block.
No pgTAP or extra package is needed; a failed SQL assertion exits nonzero.
CI starts its own disposable stack and runs the same tests before browser tests.
Command assertions also cover cross-event isolation, direct-write denial, payload
hashes, ticket allocation, claims, immutable notes, closure, revocation and archive
tombstones. Six independent-connection races cover event retry/membership and
repair create/claim/note/commit-order integrity.

After `npx playwright install chromium`, run `npm run test:db:browser` against the
same disposable stack. It creates random synthetic users, signs short-lived local
JWTs in memory and uses real browser fetch through local REST. It verifies a lost
create response, simultaneous claims from independent contexts, offline/reconnect,
a lost note response and paginated pull. No hosted URL/credential is accepted;
credentials are never printed or persisted. Disposable local Auth users and locally
minted JWTs exercise real RPCs, SDK sign-in/refresh/logout/account switching and
rendered team workflows. This does not verify the hosted Google OAuth consent or
provider flow. Required Linux CI runs this Chromium contract plus product browser
journeys in all three engines.

Membership persistence (IndexedDBv7): `tests/team-membership.spec.ts` exercises
save/ack rollback, competing requests, immutable input, account-generation and
late-response fencing, zero-version confirmation and recovery across reopen.
`tests/team-entry.spec.ts` includes membership work without a cached event in
sign-out counts/downloads and excludes another account's membership work.
`scripts/test-event-discovery.mjs` commits an actual local membership RPC, loses
its response, reloads, retries the durable request, and compares both request
bodies before checking the canonical roster/version. These tests use only the
disposable local Supabase stack; no hosted reset or seeding is permitted.

`tests/team-member-controls.spec.ts` exercises rendered add/change/remove,
lost-response reload/retry, storage failure/field retention, stale-request review,
permission denial, account-switch fencing, owner-control visibility, keyboard
focus, Chromium axe and360/1280px screenshots. The storage suite also covers
atomic archive/delete rollback, v6-to-v7 preservation and closed-event review.
`scripts/test-workspace-membership.mjs`, called by the real database browser
runner, commits membership through the actual rendered controls, loses its
response, reloads and compares retry bytes. A competing change rejects the saved
removal; explicit review archives its original version/input before a new removal.
Canonical roster/version and recovery data are asserted after each step.

## Event closure regression (27 December)

See [event closure](event-closure.md) for the volunteer checklist and failure
recovery. IndexedDBv8 adds immutable close requests/history without deleting
v1–v7 records. Closure tests cover pending event setup as well as cases/members.
`tests/team-event-close-storage.spec.ts` and `tests/team-event-close.spec.ts`
exercise atomic save/receipt rollback, original-byte retry after reload, stale
versions, pending/unfinished/role/account boundaries, explicit retirement,
checklist consent reset, focus, Chromium axe and360/1280px screenshots.

`scripts/test-workspace-closure.mjs` runs through the existing disposable local
browser runner. Actual server commit with lost response/reload closes once;
one event-close change and the complete cached snapshot are asserted. A second
coordinator saves a note offline, reconnects after closure, receives a terminal
rejection and retains the unchanged command/text for manual recovery. The main
runner cleans this additional random event in its existing finally block.

Final December27 source: check/59unit/build,110Chromium/WebKit cases and30real
localSupabasebrowser groups plus SQL/RLS/races pass. Full-suite testing caught
a missing closures table in the parent conflict-resolution transaction; corrected
before final full pass. The actual late-note journey caught PostgREST55000 as
HTTP500; narrow mutation error mapping and a unit regression now preserve a
terminal rejected state. Unknown500 remains unavailable. No hosted database,
localFirefox/current-headLinuxCI, real-device or assistive-technology pass claimed.

## Production offline shell (27 December recovery)

`npm run test:pwa:local` runs the separate production-fixture suite on this Mac;
`npm run test:pwa` includes Firefox for Linux CI. See [offline-app.md](offline-app.md)
for exact acceptance/failure cases and the cache/update boundary. The default
product suite continues using Vite development responses and excludes this file,
so its mocked network cases never acquire a production worker. Fixtures bind
localhost only, use a synthetic localhost API without connected credentials,
and use temporary build directories.
CI runs both suites; no current-head Linux run is claimed while publication is blocked.

## Cold offline team entry (28 December)

See [offline team work](team-offline.md) for the actual production/localDB journey,
fixture cleanup and failure boundaries. Final source check/64unit/build pass;
112Chromium/WebKit product cases pass, followed by12affected entry/cache cases;
12productionPWA cases pass after the final layout/signout change. All32real
localSupabasebrowser groups pass including the production-shell11-command cold
reload/expired-credential/lost-response/revocation/offline-signout journey.
No hosted mutation or current-headLinuxCI/localFirefox/device/AT pass claimed.

## Durable freshness and version recovery (29 December)

Confirmation times are persisted with each event snapshot/cursor. The cache suite
covers legacy unknown times, aborted/invalid pulls, local-save invariance and
reopen; production offline tests compare exact saved time attributes across cold
reload. Time labels explicitly say device clock and do not grant permission.

Authenticated protocol discovery checks command and snapshot support before event
requests. Unit/SQL/browser tests cover overlap, missing/malformed/paused service,
unsupported bootstrap without overwrite, and keyboard recovery of future snapshot
fields/frozen envelopes without credentials. Original requests never acquire new
versions/IDs merely because an update is required. See decisions036/037.

`npm run test:db:fresh` verifies the migration chain on a separate new disposable
local stack. A reviewed previous source ref with `npm run test:rollback:local`
rehearses an actual old/new production artifact upgrade and rollback. Follow
[release verification](release-verification.md) for commands, cleanup guarantees,
actual evidence and limits. These optional heavier rehearsals supplement the
normal required product/PWA/SQL/realDB suites; a skipped rollback case is not a
passed rollback. No hosted database reset is permitted.

## Event deletion and device retention (30December)

At applicationd4841eb, check/71unit/build and complete128Chromium/WebKit product
cases passed(1.3m). Eight SQL/RLS suites and seven real race groups passed. All35
real localSupabase browser groups passed on the frozen source, including the
new rendered deletion journey in scripts/test-workspace-deletion.mjs.

New storage tests verify reservation/receipt/purge rollback, pending-work checks,
exact retry after reload, other account/event preservation and late second-tab
response fencing. UI tests verify deliberate native consent, delayed send, lost
response, repairer local clearing, offline failure, focus/Chromiumaxe and360/1280
screenshots. Their first offline fixture mistakenly fulfilled its network mock
while offline; explicit abort corrected the test. An older exact account-message
assertion also failed before ordinary copy was restored and all suites reran.

Fresh8migration/8SQL/RLS and actual previousv8/currentv9 artifact preservation
are recorded in[release verification](release-verification.md). The old artifact
does not understand the newer deletion controls; the current app must recover
those untouched records. See[event retention](event-retention.md) for pending
work and other-device/provider-backup limits. CurrentLinuxCI/localFirefox,
hostedOAuth and human/device/pilot checks remain unverified.
