# 033 — Static shell and natural waiting updates

27 December 2026 recovery, on build/member-controls. Ponytail full and
Thermo-Nuclear review applied to this complete diff, plus the existing interface
and typography direction. No independent human approval is claimed.

The needed behavior is static-only offline loading and a truthful waiting-update
prompt, with no reload race across tabs. A narrow Vite build hook and native
service-worker lifecycle provide it without a runtime caching library or new
lockfile surface. This intentionally replaces the plan’s proposed PWA dependency
with a small build integration using the existing maintained Vite toolchain.
There is no Background Sync, push, update-message protocol or global write counter.

Code-judo decision: remove forced activation altogether. Natural waiting across
all controlled clients makes a distributed “are all tabs safe to reload?” protocol
unnecessary. Volunteers save/export and close all tabs/windows. Current source
adds no IndexedDB migration; cache activation never mutates repair records.

Review findings resolved:

- Include worker template and public static assets in cache identity, so a
  code-only worker update cannot share/delete the previous active cache.
- Precache with reload semantics; never let stale HTTP HTML define a new shell.
- Failed install deletes only its candidate; an initial rejected worker reports
  unavailable rather than an endless preparing state.
- Scope caches to explicit build assets and app navigation. Bypass auth callbacks,
  all query URLs, mutations, APIs and cross-origin traffic. Never learn a runtime
  cache allowlist from responses.
- Use one AbortController to own registration listeners instead of an accumulating
  array of cleanup functions. No wrapper layer or scattered feature checks.
- Production fixtures exclude connected-service configuration and bind control
  endpoints to localhost; build-output content markers exist only in the test
  harness, never production revision reporting.
- WebKit’s storage wrapper invalidated per-object test overrides. Replace the
  navigator storage getter in the fixture for deterministic denial/failure tests;
  do not change product logic to accommodate a faulty fixture.

Worker, build integration and UI remain small focused modules; no file crosses
1,000 lines and no existing domain/sync flow gains lifecycle branches. Native
disclosure, existing ticket-paper surfaces, 44px controls and system16px type
preserve the design. Device copy distinguishes static readiness, account/event
authority, browser persistence and backups. No new dependencies or permissions.

References: [browser lifecycle](https://web.dev/articles/service-worker-lifecycle),
[service worker caching](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers),
[storage persistence](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist).
See docs/offline-app.md for the exact procedure, rollback limit and verification.
Current-head Linux CI, actual phone installation and assistive technology remain
release gates. Publication is still blocked by the previous approval rejection;
no retry or alternate publication route is authorized by this review record.
