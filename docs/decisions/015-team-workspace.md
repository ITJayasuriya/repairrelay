# Verified event download

9 December 2026. The workspace is a read-only bridge from verified team entry to
an intentionally downloaded event. It uses the existing paper-ticket surface,
graphite headings, blue confirmed ownership strip and orange membership reminder.
System type, 16px inputs, 44px actions and wrapping account IDs retain the bench
vocabulary and phone layout; no dashboard metrics or new visual system.

Every download and refresh calls the existing Auth owner, captures a verified
fixed-token transport and uses canonical bootstrap validation plus atomic cache
storage. It never submits commands. Provisional intake and notes remain separate
from confirmed ticket/owner fields. The event ID is explicit until organiser/event
selection is implemented; users need an ID from their organiser.

A failed refresh immediately removes the previous displayed authority. Cached
snapshots, commands and frozen envelopes remain available through sign-out
recovery. The screen labels membership as last confirmed; the server remains the
permission boundary. Dexie liveQuery observes the active-account guard and the
existing workspace transaction, so another tab's invalidation clears displayed
work. Component lifetime prevents late response rendering; the storage generation
guard rejects a response arriving after an identity transition. Reopening after
reload currently requires online confirmation; offline startup/PWA remains next.

Ponytail/Thermo-Nuclear self-review: kept one focused presentation module and
reused Auth, transport, parser and transactional workspace. No repository wrapper,
new session model, optimistic authority or duplicate outbox projection. No file
crosses 1,000 lines. Simplification is read-only bootstrap rather than partial
sending before conflict/recovery UI exists. Review corrected the text input's
44px touch surface and reused the existing border color. No structural blockers
remain for this slice; filtering/pagination and editing remain v1 acceptance gaps.
This is self-review, not an independent approval.

Wrangler 4.172.1 replaces 4.166.0 to resolve development-only ws advisory
GHSA-37g9-w4hg-h9qr. Reviewed the full lock diff: Cloudflare workers-utils,
workers-types, workerd platform binaries, miniflare's same-major beta-to-stable
update, ws8.23.1 and development-only Zod/types. Node>=22.12 supports our Node24;
no application dependency changed and no new install hook was introduced.
Official registry metadata/integrity matched; clean npm ci, CLI version and npm
audit passed (zero reported vulnerabilities). No blanket upgrade/force fix.

Evidence: check,35 unit,build,54 Chromium/WebKit tests and14 real disposable local
Supabase browser groups passed. Rendered real Auth/database journey checks
snapshot/provisional work, actual offline and unauthorized reads, retained device
records and cross-tab invalidation. Mocks additionally cover changed role and
validation; an initial route mock fulfilled despite browser offline, corrected by
explicit Auth abort. Chromium axe and360px/1280px screenshots inspected; no
horizontal overflow. Existing public demo HTTP200/heading/no overflow verified
read-only. Google consent, hardware, screen readers and hosted team operation are
not verified; no hosted migrations, data mutations or deployment in this slice.
