# Close a shared repair event

The event owner or a coordinator can close a downloaded team event. Repairers
cannot close it. Closure is permanent in the current UI: server writes to cases,
notes and membership stop. Existing authorized reads, summaries and device
recovery records remain available. The independent demo has synthetic ticket
outcomes and export; it does not close a shared server event.

## At the end of the bench

1. Finish every confirmed ticket with an explicit outcome. Review the repair
   summary, including excluded categories. A successful repair is never inferred
   from operational progress. Keep a recovery download where needed.
2. Sync this device's case and member requests and confirm any pending event
   setup. Resolve case conflicts explicitly. A locally saved request is not proof
   that the server accepted it.
3. Ask every volunteer to sync their devices. Other devices' offline work cannot
   be enumerated here. If some work cannot be synced, agree how its owner will
   retain a recovery record for manual review. Do not promise automatic late import.
4. Open **Close this repair event**, then **Refresh close checklist** online.
   Check the outcome/pending counts and confirm the three statements. Any version
   change or another refresh requires deliberate review again.
5. **Save reviewed close request** commits only an immutable request on this
   device. It reserves new case and member saves for this event across tabs.
6. **Retry saved close request** sends that request. The closed state appears only
   after an authorized server response or confirmed server snapshot. A receipt
   and complete confirmed snapshot are stored together; no unseen feed changes
   are skipped to advance the local cursor.

New case intake, outcomes, membership and notes are enforced by Postgres, not
by the controls above. The server locks the event, checks current role/open
status, exact repair cursor and membership version, and rejects unfinished cases.
The close command's actor/event/UUID and payload hash make a committed retry
idempotent. This client does not allocate a new UUID or rebase versions on retry.

## Interrupted, stale or uncertain requests

- Lost connection/response or device receipt failure: keep browser storage and
  retry the saved request after reconnect. A server commit may already exist.
  Reload and sign in with the same account, download the event and reopen the
  close panel. The request retains its original identity and versions.
- Another device changes the server event: the close can return a conflict. The
  original request stays in recovery; a fresh checklist creates a new request.
  There is no automatic retry against newer versions.
- Another coordinator closes the event, or the original preconditions are no
  longer usable: explicitly check the saved-request review statement and choose
  **Review saved close request online**. It verifies a fresh changed/closed event
  before stopping retries. A same-version open event cannot retire the request.
  This action does not undo a close that may already have committed.
- Permission/token failure: confirm the correct account and ask the organiser
  to check current access. Records remain partitioned by account. No old request
  is sent as a newly signed-in account.
- Other devices reconnect late: a closed-event rejection pauses sending. Pending
  commands and original text remain in that device's manual recovery record;
  they are not silently applied, removed or included in confirmed summary fields.

Use **Review sign out → Download recovery record** for pending close requests and
all retained applied/conflicted/reviewed request history for that account. Records
include exact original versions/identity and review time where explicitly retired.
This is a manual review format, not an automatic import. Browser eviction or
clearing can still lose local-only work; keep the downloaded file somewhere safe.
Never collect visitor names, contact details, sensitive information or attachments.

## Contributor verification

Use Node24 and the committed lockfile. Standard commands remain `npm run check`,
`npm test`, `npm run build` and `npm run test:e2e:local` on this Mac. Linux CI
must run Chromium, Firefox and WebKit at the exact published PR head. Local
Firefox startup remains unverified; a local pass is not current-head Linux CI.

Closure browser regression files:

- `tests/team-event-close-storage.spec.ts`: actual IndexedDB save/receipt rollback,
  concurrent reservations, preconditions and pending case/member/setup blockers,
  original-byte retries, retained history, explicit review and account fencing.
- `tests/team-event-close.spec.ts`: rendered checklist consent reset, delayed send,
  lost response/reload, stale review, permission/unfinished/pending/account states,
  keyboard focus, Chromium axe and360/1280px screenshots.
- `scripts/test-workspace-closure.mjs`, called by `npm run test:db:browser`: actual
  local Auth/RPCs, unfinished/stale close, committed response loss/reload, identical
  retry, one event-close feed entry and a second coordinator's offline note retained
  after canonical rejection. Disposable fixture users/events are removed in finally.

Start the disposable local Supabase stack from this repository, apply migrations
with `npx supabase migration up --local` if needed, then run `npm run test:db` and
`npm run test:db:browser`. These scripts use the fixed local container/API only.
Never substitute a hosted URL, reset hosted data, log fixture credentials or run
untrusted fork code with production credentials.

PostgREST can expose terminal SQL55000 domain rejections as HTTP500. The transport
classifies that code only for the three known mutation RPCs as rejected; unknown
500 responses remain unavailable. This prevents endless automatic retry of late
closed-event work while retaining the original request for review.

## Rollout and limits

IndexedDBv8 adds closure storage without replacing old snapshots, outboxes,
creations, membership requests or v7 reviewed history. A rollback must retain the
v8 database declaration; do not downgrade/delete the local database to open an
older client. No destructive migration or new hosted schema is required here.
A released rollback artifact and service-worker update compatibility still require
verification before v1. No PWA offline installation is claimed by this feature.

December27 verification passed59unit tests,110local Chromium/WebKit cases and30
real local Supabase browser groups plus the SQL/RLS/race suite. Current-head
LinuxCI/publication/deployment remain blocked; production still serves1507fff.
No real phone, screen-reader trial or external volunteer pilot is represented by
these automated checks. See STATUS.md and decision032 for evidence and findings.
