# Versioned repair summaries from one device snapshot

26 December 2026. Ponytail and Thermo-Nuclear scoped self-review of the export
working tree based on bd851d4, plus Interface Design and Better Typography.
This is a maintainer self-review, not an independent approval.

The product needs a reviewable event summary that works through a backend pause.
Reuse existing IndexedDB transactions and validated snapshots. One domain mapper
owns CSV/schema/mapping semantics; one native disclosure serves demo/team, with
small persistence adapters. No new package, database schema, universal exporter,
query cache, service worker or command type is justified by this slice.

## Findings resolved

- Replaced nullable snapshot/fallback branches with the existing demo/team
  discriminant, so confirmed team fields and synthetic local fields stay explicit.
- Operational status cannot imply repair success. Explicit outcomes alone map
  to ORDS statuses; an unfinished ticket is Unknown.
- Unknown/non-electrical categories cannot be guessed into the standard. Keep
  them in recovery, list exact exclusions, and omit optional precise categories.
- Prevent partial/racy summary reads: account control, snapshot, pending commands
  and membership state share one read transaction. Canonical workspace parsing
  supplies event/case isolation and the confirmed cursor. No local projection or
  network request is mixed into that transaction.
- A preview is frozen and date/country/provider edits invalidate it. Team
  downloads recheck account generation; cross-tab invalidation removes previews.
- CSV quoting alone does not prevent spreadsheet formulas. Neutralise leading
  formula markers/whitespace, preserve originals in preview and declare the
  CSV transformation. Output omits notes/account identities; privacy review is
  explicit, with no automatic publication or licence choice.
- Reused ticket-paper surface, graphite labels, orange pending notice, native
  controls, existing 16px system type and 44px actions. Bounded form measure and
  existing date-field treatment keep the panel legible at 360/1280px. Preview
  heading receives keyboard focus; no modal/focus-trap layer is needed.
- New disclosure exposed an old ambiguous `.recovery summary` WebKit focus
  assertion. Name the actual first disclosure; retain the platform-specific
  keyboard-access expectation and full skip-link/queue behavior.

New implementation files remain below 300 lines; TeamWorkspace remains below 400. No module crosses 1,000 lines. No actionable structural regression remains.
There is no unrelated refactor or dependency upgrade in this slice.

## Evidence and limits

Initial 56 unit tests, check/build and 6 affected Chromium/WebKit tests passed.
Full local browser run passed 97/98; the sole failure was the ambiguous test
selector above. Affected rerun and final revision evidence are in STATUS.md.
All 27 real local Supabase browser groups passed, including the rendered offline
CSV/manifest journey with actual confirmed source/cursor and unchanged storage.
Chromium axe passed; mobile/desktop export screenshots were inspected.

Country is shape-checked, not a registry lookup. No claimed public dataset
conformance, human pilot, device trial, screen-reader certification, performance
result or Firefox-local pass. Event close UI/checklist and PWA/storage/update
safety remain mandatory v1 work. Read export-mapping.md before sharing data.
