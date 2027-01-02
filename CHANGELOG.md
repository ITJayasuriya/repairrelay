# Changelog

## Unreleased — local implementation branch

These source capabilities have local verification and are not a published v1.
The public demo still serves revision1507fff; see docs/STATUS.md for integration
and deployment blockers, exact revisions and test evidence.

- Owner-confirmed deletion of closed events, immutable retry, content-free server
  receipts and pending-safe clearing of an account's device copy.
- Recoverable organiser setup, exact-account member controls, confirmed assignment,
  handoff notes/outcomes and explicit conflict review through the team outbox.
- Foreground reconnect/retry, two-tab coordination, cold offline saved-work entry,
  account fencing, persisted confirmation times and protocol update/recovery.
- Server-confirmed event closure, reviewed ORDS0.3 summary/manifest export and
  static-only offline shell with natural waiting updates.
- Real local Supabase authorization/race/lost-response journeys, a fresh migration
  rehearsal, measured local event envelope and actual compatible artifact rollback.

External organiser/volunteer validation and physical-device/humanAT/hostedOAuth
release gates remain open. No release tag, production team rollout or pilot
improvement metrics are claimed.
