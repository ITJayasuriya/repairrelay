# Operations

Live demo URL: https://isuru-repairrelay.pages.dev/demo

## Repeatable public demo verification

After a checked deployment, pass its expected revision marker:

```sh
node scripts/verify-live-demo.mjs 1507fff
```

Replace the example with the deployed commit's first seven characters (a full
SHA is also accepted; the page exposes seven). This checks the fixed existing
Pages site in fresh Chromium and WebKit profiles: HTTP200/revision, synthetic
intake/claim, offline note/outcome, online reload, backup and restore into another
empty profile, plus360/1280reflow. Unexpected off-origin requests are blocked and
fail the run. It uses only disposable browser storage and a synthetic JSON backup;
it neither signs into team mode nor writes hosted repair data. Screenshots go to
ignored test-results. Required dependencies/browser binaries must be installed.

Service workers are blocked for this network audit, so it does not establish
cold offline shell installation, actual phone behavior or Google consent. Use
the separate productionPWA/rollback and real-localDB suites for their gates.
Check STATUS for the most recent actual result; the command itself is not
evidence that an unpublished revision has been deployed.

Last verified2January2027: HTTP200, revision1507fff, Chromium/WebKit intake/claim/offline note/outcome/online reload/backup/fresh-profile restore and inspected360/1280screenshots; Pages-only requests. Later local member, export, closure and deletion work is not deployed; read docs/STATUS.md for the publication blocker and exact tested revisions.

Build with npm run build. Deploy the checked revision using npm run deploy -- --project-name isuru-repairrelay --branch main. Wrangler uses the owner-approved limited Pages OAuth sign-in in the Mac keychain. This local sign-in is not available to GitHub-hosted CI. No cloud token is committed.

Cloudflare account: 88caf19a7dd4ee5d8d2fbfeb8906f86b.

Supabase hosted project: jyyxkyeqlajigabqcqoj (Tokyo). Local stack: npx supabase start; npx supabase stop. Hosted database is initially empty. Never run local reset commands against hosted data. Google provider is enabled; exact callback URLs are configured. Supabase CLI login and the hosted project link are verified for jyyxkyeqlajigabqcqoj. Apply only reviewed migrations; do not run local reset commands against hosted data. npm account scope is @isurutj. See SETUP-RESULT.md.

The public demo supports independent synthetic intake, simulated ownership, notes, outcomes and recovery. It remains usable through a Supabase pause after the app has loaded; The local production build now has a static offline shell and natural waiting updates; see [offline-app.md](offline-app.md). Deployment/current-head CI and actual phone installation remain release gates. Shared event closure uses the server-confirmed checklist described in [event-closure.md](event-closure.md). No hosted migration or deployment was performed for that feature.

Cold offline team reopening and offline signout/revocation limits are documented
in [offline team work](team-offline.md). Download the event and shell online first;
local device access does not authenticate or authorize server writes. Different
accounts and explicit signout invalidate the saved account fence without deleting
recovery records. Deployment/current-head CI remain blocked; these are local
source capabilities, not a claim about the current public build.

Owner-only deletion of closed events and every volunteer's device-copy clearing
are documented in [event retention](event-retention.md). Apply only reviewed
additive migrations; deletion deliberately removes live content and keeps a small
private retired identity. Local fresh setup/rollback evidence is not hosted
rollout approval. Other devices, downloaded files and provider backups have their
own retention limits; pending work is never silently discarded.
