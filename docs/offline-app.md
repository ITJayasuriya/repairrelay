# Device storage and offline app

The production build caches the static application: HTML, all emitted JavaScript
(including the team chunk), CSS, manifest and ticket icon. Open the app once
online, open **Device storage and offline app**, and wait for **Static app saved
for offline opening on this browser** before relying on an offline reload.
Development-server responses are never registered or cached by this feature.
A browser visiting for the first time without a connection cannot load the app;
it must open once online. Cache/IndexedDB eviction, private browsing and site-data
clearing can still remove local work. Installation is not a backup.

The local demo remains independent of Supabase. Team identity must be confirmed
online and an event downloaded before offline work. The shell contains no event
snapshot and never grants membership or ownership. After downloading an event,
**Open saved team work on this device** explicitly reopens the last active account
without waiting for expired credential refresh. This is local access on your own
unlocked device, not offline authentication. Signing out fences local access until
online sign-in; another account cannot reopen the previous account's work. Follow
[offline team work](team-offline.md). Manual/foreground sync needs no Background
Sync or realtime subscription.

## Storage controls

**Check device storage** reports browser persistence and approximate origin usage.
**Request storage protection** calls the browser’s native permission API only on
that click. A browser can refuse or omit the API; the panel says so and does not
block intake. A granted request reduces automatic eviction risk; the user can
still clear site data. Keep demo backups and team recovery downloads outside the
browser, verify their contents, and never clear site data as a sync fix.

Use the browser’s installation or Add to Home Screen option where offered.
Manifest/icon rendering and standalone behavior on real Android/iOS hardware
remain unverified. Do not claim successful device installation from desktop
WebKit/Chromium tests.

## Updates

**Check for app updates** asks the browser to check the worker. A successful new
installation waits while any tab/window uses the old version. The waiting notice
asks volunteers to finish saving every form and download a backup/recovery record,
close **all** RepairRelay tabs and installed windows, then reopen. Never close a
form before its local save succeeds. Reloading one tab while another stays open
is not the update procedure. Saved pending work can remain queued through the
update; it is not erased or rewritten by the worker.

There is deliberately no forced activation, client claiming or automatic refresh.
The browser’s natural lifecycle avoids racing another tab’s form, transaction or
sync. New static assets are isolated by a content-derived cache name. A failed
installation deletes only its candidate cache and leaves the active shell intact.
Only superseded RepairRelay shell caches are removed at natural activation; no
IndexedDB/auth/other-origin data is touched. Production responses revalidate
`/sw.js`; precaching reloads assets rather than trusting an HTTP-cache copy.

No generic runtime caching exists. Cross-origin traffic, API paths, POSTs, OAuth
callbacks and every query URL use the network. App navigation is served only at
`/`, `/demo`, `/events` and its child routes. An OAuth callback requires a real
connection and is never cached. The allowlist is derived from the build output,
not from user requests. Auth/session/event payloads never enter the shell cache.

## Contributor verification and rollback

Run `npm run test:pwa:local` on this Mac (Chromium/WebKit); `npm run test:pwa`
also requires Linux Firefox. It builds two disposable production
fixtures with a localhost-only synthetic public API configuration, with distinct synthetic HTML metadata, in OS temporary directories.
A localhost-only test server switches fixtures or rejects an install asset.
Production code contains no test endpoint or synthetic revision. Test-server
responses disable HTTP caching; the product cache itself is exercised.

The suite verifies offline reload/new local writes/reload persistence, uncached
auth/API/mutation traffic, cached team chunk loading and explicit same-account
cold offline reopening with expired credentials, two-tab waiting behavior,
retained unsaved forms, preserved committed tickets across natural activation,
old-cache cleanup, failed initial/upgrade installation, storage-denial/failure,
Chromium axe and mobile/desktop screenshots. Existing unit/database/product
suites remain separate. CI includes the PWA suite for all three engines.

Before deployment, require the reviewed head’s normal CI and build; no production
PWA deployment has occurred yet. Retain the previous checked artifact. Rollback
to a prior PWA build is another waiting-worker update: redeploy its HTML/assets
and worker together, save/export, close all old tabs/windows and reopen. Do not
replace only HTML or delete local stores. Database/storage migrations must remain
additive; this feature has no IndexedDB/schema migration. A pre-PWA artifact has
no replacement worker and alone will not displace a cached shell; use a reviewed
PWA-bearing rollback artifact. A worker-removal migration is a separate reviewed
operation, never an instruction to clear volunteer data.

29December: [release verification](release-verification.md) adds a separate
reviewed previous/current source artifact rehearsal, including frozen team
requests, dependent notes and offline writes after rollback. A current/previous
capability mismatch pauses with retained-work/update guidance; see decision037.
Deploy the additive protocol discovery RPC before the updated team client.
