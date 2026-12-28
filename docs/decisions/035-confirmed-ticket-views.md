# 035 — Confirmed ticket filters and bounded pages

28 December 2026. Ponytail full/Thermo-Nuclear self-review, plus the existing
interface/typography direction. No independent approval is implied.

The v1 plan requires assignment/status filtering and a bounded queue. TeamWorkspace
rendered every ticket and every note. Extract its existing ticket presentation to
TeamTickets, filter the confirmed snapshot and render ten tickets at a time.
The outbox, server authorization and confirmed owner remain untouched. Filters
never derive ownership from a pending claim/reassignment. Canonical status names
and labels are shared with the demo, avoiding a second status vocabulary.

Review decisions:

- Keep only view state: assignment, status and page. Derive the matching tickets,
  stable ticket-number order and a clamped page from the current snapshot. Do not
  persist a second queue, copy records or add an optimistic ownership model.
- Read only current ticket forms' native text values before changing views.
  A native confirmation protects text that would be unmounted. Cancelling keeps
  the old filter/page and form. Saving still waits for the existing IndexedDB
  transaction. Already saved device work is retained regardless of filtering.
  This avoids a parallel draft store or callback chain across every ticket form.
- Reuse the existing claim/progress/assignment/note components and permission
  conditions unchanged. Keep pending work/history in its separate disclosure.
- Native labelled selects, ordinary previous/next buttons and one result status
  preserve keyboard operation. Keep the selected page during snapshot refresh
  where possible; clamp it when results shrink and show a truthful empty state.

TeamWorkspace shrinks from410 to368lines; the focused ticket component is171.
No module crosses1,000lines, no dependency/schema or storage authority changes.
The500case/5000note browser fixture renders ten tickets and fewer than1200DOM
elements in this region. It covers assignment/status combinations, confirmed
owner during pending reassignment, retained saved notes, cancelled unsaved-form
navigation, snapshot shrink/empty state, page keyboard focus, Chromium axe and
360/1280screenshots with16px inputs/nooverflow. Both browsers pass. No UI timing,
phone or assistive-technology claim follows from this DOM bound.

Final check/64unit/build pass. All112legacy Chromium/WebKit cases pass on the
extracted source; the two new cases pass after correcting fixture CJS imports
and IndexedDB primary-key ordering assumptions. All32real localDB browser groups
pass through the extracted queue. Clean-checkout full114/PWA verification is the
next release-evidence unit. Prior API performance evidence remains explicitly
separate from rendered UI latency.
