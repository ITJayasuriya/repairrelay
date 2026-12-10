# Provisional team intake and foreground sync

10 December 2026. Extend the existing event workspace with intake and append-only
handoff notes. Reuse queueTeamIntent and syncTeamEvent; do not add optimistic
snapshots, a second queue, dependency rewriting or another transport abstraction.
A single small form handles the two existing intent variants; permissions,
validation and dependency ordering stay in the transactional outbox/server.
Only server snapshots render ticket numbers and confirmed owners. Pending notes
on provisional intake remain visibly separate until create acknowledgment.

Every manual sync verifies the current online account and captures a fixed-token
transport. Failed requests preserve pending work and frozen delivery identities.
This increment exposes only create/note commands: mutable-field conflict review,
online claim, status/outcome editing and automatic reconnect orchestration remain
next. Concurrent sends still rely on server idempotency and IndexedDB CAS;
a cross-tab expiring lease is not yet implemented. Offline reload still needs
online identity confirmation; this is not complete offline beta/PWA delivery.

Ponytail/Thermo-Nuclear self-review: no new dependencies, migration or duplicate
state model. Workspace257/form96/entry243 lines; no file crosses1000. Removed
stale read-only copy. Kept form controls read-only during save rather than
removing keyboard focus with a disabled fieldset. A failed transaction retains
text and does not add a pending command; only successful commit clears fields.
The existing domain-specific ticket surface, system type, 44px controls, blue
confirmed handoff strip and orange pending reminder remain. This is self-review,
not an independent approval. No actionable structural regression remains.

Evidence: check,35unit,build passed; full54 Chromium/WebKit passed before final
focus/copy refinements; all6 affected browser tests passed after refinements.
Storage quota injection verifies rollback, retained input and no false save;
keyboard submit retains focus. Chromium axe passes with pending forms/errors;
360px/1280px screenshots inspected, no horizontal overflow. An initial rollback
test locator also matched retained textarea text; scoped it to queue list items.
15 real disposable-local-Supabase browser groups pass including rendered offline
intake/dependent note, failed sync, actual reconnect allocation, lost responses,
claim races, cross-event denial and cross-tab invalidation. SQL authorization and
six race groups pass. No hosted migration/data mutation/deployment. Hardware,
screen readers, Google consent and local Firefox remain unverified.

Remaining v1: organiser/event/member UI, claims/status/outcomes, conflict review,
lease/reconnect, PWA/storage/update safety, ORDS mapping/export, close checklist,
device/load/accessibility/clean-checkout/pilot/release evidence. January5 unchanged.
