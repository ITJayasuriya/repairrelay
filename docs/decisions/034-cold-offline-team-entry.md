# 034 — Explicit reopening of saved team work

28 December 2026, build/member-controls. Ponytail full and Thermo-Nuclear
self-review applied; this is not an independent human approval.

A static shell was insufficient: cold team entry required live identity
verification even when the device already had a downloaded event and outbox.
The existing active-account generation is the local access fence. Reuse it;
do not add another offline identity store, migration, transport or permission
model. An explicit button reopens only that saved account. A second explicit
button opens one of its downloaded events, using the existing atomic workspace
reader. Pending work stays separate from confirmed server fields.

This is local access on an unlocked device, not offline authentication or
protection from someone who controls browser storage. Sign out before sharing a
device. Signout clears the active fence before SDK revocation, retaining records
for later online sign-in with the same account. A different SDK identity clears
the previous fence. An initially absent credential permits deliberate access to
the existing fence, but cannot activate a new one or create a transport.

Review findings resolved:

- Do not call SDK getSession for local reopening. An expired credential can
  make it wait on network refresh. Parse only the expected UUID from the SDK's
  configured local-storage slot, compare it again after the IndexedDB read,
  and fail closed on malformed/denied storage or an account/revision change.
  Tokens remain solely in SDK storage; no copied token, JWT decoder or custom
  refresh path exists. A changed SDK storage shape must fail closed in tests.
- Retain the existing generation on same-account initial recovery/refresh.
  Increment the auth revision for identity transitions, not duplicate initial
  or same-account token notifications. Every remote connect still verifies a
  fixed token against Auth /user; every mutation checks canonical server rights.
- A delayed initial event and token refresh must not unmount an open form.
  Signout/identity change and the IndexedDB generation observer invalidate the
  whole account view, including recovery controls, across tabs.
- Keep the saved-event listing in one focused component and reuse the existing
  download/open path with an explicit mode. Never rewrite the snapshot/outbox
  when opening saved work. Never stamp a local read with a fresh server time.
  List saved events before online discovery/setup so a phone user can reopen
  the bench without scrolling past the organiser creation form.
- Production fixture API responses are localhost-only synthetic endpoints.
  WebKit cannot reliably intercept these requests under a controlling worker;
  fixture transport failures must not masquerade as product failures.
- Browser tests must await the durable save status/count, not textarea text,
  before reloading. Seeing form text is not a save acknowledgment.

Source modules remain below 420 lines; no file crosses 1,000 lines. No package,
server schema, hosted data or worker cache policy changes. Existing cream paper,
graphite text, orange pending handoff strips, native controls and system type
are retained. Chromium axe and 360/1280px production screenshots are verification
gates, not claims of assistive-technology or real-device coverage.

Working source: check/build and64unit pass;112Chromium/WebKit product cases and
12productionPWA cases pass. Real local-database production reconnect/revocation
coverage is the next independently recorded unit; no unrun result is implied.
Offline signout now verifies that the SDK removed credentials when remote
revocation fails, and reports unconfirmed revocation separately. No SDK-private
method or manual credential deletion is used. The error path retains a unit
regression; real-database verification continues in the next unit.

Current-head Linux CI/publication/deployment remain blocked by the previously
recorded automatic approval rejection. No alternate publication route is used.
