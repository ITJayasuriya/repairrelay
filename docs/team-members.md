# Manage a repair bench's membership

This describes the source build. Check STATUS.md for published revisions; the
live independent demo is separate and does not grant team access.

Use the documented local Supabase setup and public environment placeholders for
development. Never copy service-role credentials into the browser or point
disposable test scripts at a hosted project. Team sign-in and initial download
need a working backend; the local demo needs neither Docker nor an account.

1. Sign in and confirm the organiser account. Create an event or use its event ID,
   then download it. Open **Review event members** and refresh the roster.
2. Check the owner, membership version and all roster pages. Ask the volunteer for
   the full account ID shown after their own sign-in; names and emails are not
   used for access. Only the event owner sees new-edit controls.
3. Enter that ID and choose repairer, coordinator or removal. **Save member
   request** commits the exact identity, role and displayed membership version on
   this device. It sends nothing and confirms no access. Keep fields if saving
   fails. One unresolved request per event/account prevents competing tab edits.
4. **Retry saved member request** checks sign-in and sends the saved input.
   Confirmation appears only after the server receipt is saved. Refresh the
   roster before another edit. A no-op can confirm at the existing version.
5. After a connection failure or lost response, reopen the same event with the
   same account and retry. The original change may already have committed. Do not
   clear storage, allocate a replacement request or silently use a newer version.
6. For a stale/rejected request, refresh and review all roster pages. If membership
   advanced or the event closed, explicitly acknowledge the review and choose
   **Keep reviewed request and stop retrying**. A fresh online check plus atomic
   archival keeps the original intent before freeing the slot. This does not undo
   an already applied server change. Refresh again to prepare a new request.

Permission/authentication failures retain pending intent; restore access or use
**Review sign out → Download recovery record** for manual review. That download
includes pending requests and membershipReviews for this account, including events
without downloaded tickets. It contains no auth tokens, is not an ORDS export and
has no automatic import. Sign out retains local records for the same account;
another account cannot submit them. Reviewed records are retained history, not
queued requests. Browser eviction can still remove device data: keep downloads.

IndexedDBv7 adds the review archive without replacing existing pending requests.
When rolling back UI code, retain the v7 storage declaration. An older Dexie build
cannot open a newer database; clearing it would lose recovery data. Safe PWA
updates, event-close checks and standard export are still release work.
