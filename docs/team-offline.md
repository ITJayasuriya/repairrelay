# Reopen a downloaded team event offline

This workflow is implemented in the source build. Check [status](STATUS.md) for
the deployed revision; the current public demo predates team mode and the PWA.

Before the event:

1. Open the app online on your own device. Confirm your existing sign-in with
   the exact account your organiser added.
2. Download the event. In **Device storage and offline app**, wait for
   **Static app saved for offline opening on this browser**.
3. Keep a recovery download outside the browser. Installation and storage
   protection are not backups; clearing site data or eviction can remove work.

After a cold reload without a connection:

1. Choose **Open saved team work on this device**. This deliberately opens the
   last active account's local copy, even if its online credentials expired.
2. Check the displayed account ID. Under **Events saved on this device**, choose
   the downloaded event. A first-time/offline visit cannot download an event.
3. Intake remains provisional with no allocated ticket. Saved notes/status/outcome
   requests remain pending. Wait for **Saved on this device** before reloading or
   closing a form. Enter repair details only, never visitor personal information.
4. Keep the tab visible on reconnect, or choose **Sync queued changes**. It first
   verifies this same account online; the server checks current permission and
   event/case versions before accepting each mutation. A claim needs a live
   connection and becomes ownership only after server confirmation.

**Saved device work** is not an authentication result. The displayed membership
and confirmed tickets can be stale. A removed volunteer or closed event can reject
late work. Keep the queued record and download recovery for manual review; do not
clear storage, invent another identity or keep resubmitting rejected intent.
Lost responses retry the original durable command, rather than allocating a new
request. A same-account credential refresh does not clear forms or device work.

On a shared device, use **Review sign out** first. Review queued counts, download
recovery or cancel. **Sign out and keep work** invalidates local account access
before attempting server session revocation. If offline, the app confirms local
credential removal and says remote revocation could not be confirmed. Signing
out does not promise revocation of every other session. The retained records can
reopen only after online sign-in with that same account. A different account sees
none of their tickets, notes or recovery records.

This is an unlocked-device access feature, not encrypted storage or proof of who
is holding the device. Cached SDK identity data never grants server authority.
Malformed, blocked or changing SDK/device storage fails visibly; keep existing
data and retry with storage permitted. Do not share the browser profile while an
account remains active. The [offline app guide](offline-app.md) covers safe updates.

## Reproduce the acceptance test

Use the disposable local stack and [test instructions](testing.md). Never point
these fixtures at hosted Supabase. `npm run test:db:browser` includes
`scripts/test-workspace-offline.mjs` through the existing database runner:

- Build production assets in a separate process, with public local configuration,
  because the runner's earlier Vite dev server sets NODE_ENV=development.
- Create random local users/event and real owner/coordinator membership. Sign in
  through real local Auth, download/cache the event and expire SDK credential
  metadata. No token is printed or placed in test artifacts.
- Cold reload offline, save five provisional intakes and five dependent notes,
  reload, append another note, and reload again. Assert eleven durable commands.
- Reconnect with real token refresh. Drop a successful committed create response;
  retry byte-identically. Assert eleven server receipts, five unique tickets,
  six notes and no queued work.
- Revoke the coordinator while offline. Assert the late intake is rejected,
  remains recoverable and creates no sixth ticket. Download recovery, sign out
  offline, verify cold reopening fails, then confirm another real account sees
  no previous-account event or text.

The existing runner cleans all random local fixtures in finally. Production
builds and preview servers are temporary and removed on exit. Chromium axe and
360/1280px screenshots are additional lab checks. `npm run test:pwa:local`
separately covers Chromium/WebKit with a localhost synthetic API, cold reloads,
expired credentials, account mismatch and normal/failed worker updates. The
public app contains no fixture endpoint. Linux CI adds Firefox; real phone and
assistive-technology trials remain separate, unverified gates.
