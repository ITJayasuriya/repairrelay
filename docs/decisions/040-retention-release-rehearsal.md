# Retention release rehearsal

30 December 2026. Ponytail and Thermo-Nuclear self-review of the release harness
and documentation after applicationd4841eb. No independent approval is claimed.

The existing real-artifact waiting-update helper has two callers now and is shared
without a new test framework or production hook. The added journey tests actual
v8/v9 database preservation, not two relabelled current builds. It saves a newer
deletion request, restores the old app, compares the complete raw IndexedDB row
and snapshot, returns to the current app and completes the original request.
The old UI's missing deletion controls/count/export are an explicit limit.

The first WebKit run failed before saving the initial event: service-worker API
traffic bypassed a context route fixture. The fixture now belongs to the existing
localhost test server so both engines exercise the same network response. A
successful initial download is asserted before changing artifacts. No source
workaround or assertion weakening was needed. All four artifact journeys passed.

Fresh setup uses the existing uniquely named disposable-stack runner. All eight
migrations and eight SQL/RLS suites passed; its stack/volumes/temp files were
removed before evidence was saved. Original local services and hosted data remain
untouched. This is not a fresh-machine Docker installation or GoogleOAuth test.

No structural blocker remains in this diff: one shared existing harness helper,
one bounded request-body fixture reader, no dependency changes, production hooks,
wrappers or source file exceeding1,000lines. The feature remains the sole source
change in today's first commit. The second commit makes rollout/retention and
actual compatibility evidence independently reviewable.

Full unpublished-branch review, current-head LinuxCI, normal integration and
hosted verification/deployment still need the publication blocker resolved.
Physical-device/humanAT/pilot validation is not manufactured by these rehearsals.
