# Fresh migration and real artifact rollback rehearsals

29 December2026. Existing clean-checkout tests reused a previously migrated local
stack; two synthetic HTML build markers did not establish compatibility between
two actual application revisions. Both distinctions matter for release claims.

The fresh-stack runner uses a unique local project and separate ports, copies no
credential/link/history material, runs the complete committed migration chain and
SQL/RLS suites, checks zero repair events and removes only its own resources. It
suppresses CLI credentials and emits non-sensitive hashes/results only after
successful cleanup. It does not add a general database URL/reset option.

The PWA test harness can archive one explicitly reviewed previous local commit.
Equal dependency locks permit reuse of the existing install for this bounded
rehearsal. It builds actual old/new sources into separate artifacts and follows
natural upgrade/rollback lifecycles while comparing frozen request bytes,
pending note dependencies, metadata and offline subsequent writes. The normal
fixture path remains available; no product code or update bypass is added.

Ponytail/Thermo review: reused the existing local fixture server and native worker
lifecycle instead of a second browser/server abstraction. A tiny local-only script
owns fresh stack lifetime and cleanup; no generic orchestration/service framework.
No file crosses1000lines. No dependency, hosted mutation or published artifact.

Initial rollback test assumptions were corrected: the first installed worker
requires a reload to control the initial page, recovery review unmounts the open
workspace so the test reopens its saved event, and WebKit's controlled service-worker
fetch does not reliably pass through browser request interception. The fixture
server now serves the bounded unavailable response itself. None was evidence of
a passing rollback; final results are recorded separately in STATUS.md.

Weekly whole-project audit remains yesterday's review; it is not fabricated as a
new independent approval. Full unpublished-branch review and exact-head LinuxCI
remain necessary before merge. Retention/deletion and hosted/device/pilot gates
remain open even when these local release rehearsals pass.
