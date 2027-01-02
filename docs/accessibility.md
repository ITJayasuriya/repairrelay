# Accessibility evidence and remaining trials

WCAG2.2AA is the evaluation target, not a certification claim. Current application
source tested at893028a on28December2026. No real participant or screen-reader
session is fabricated.

Verified in Chromium/WebKit browser acceptance:

- Ordinary labelled native controls and keyboard entry for demo/team forms;
  explicit sync/conflict/member/closure review and focus return.
- New confirmed-ticket queue: native assignment/status selects, ten-ticket pages,
  result status, keyboard next-page focus, truthful empty/shrink states and native
  confirmation before clearing text still in ticket forms. Saved work survives
  filtering; pending assignment does not change the confirmed owner.
- Cold offline saved-work entry via keyboard, membership/freshness disclaimer,
  expired credentials, storage/error/revocation recovery and account fencing.
  -360/1280px screenshots inspected for offline, pending, filtered, waiting-update
  and failure states. No horizontal overflow in those checks; queue controls
  compute to16px system text on the phone-size viewport.
- Chromium axe scans pass in the covered journeys, including the500case/5000note
  queue fixture and the actual production/localDB cold-entry journey. Axe runs
  are intentionally Chromium-only due the documented Firefox scanner issue.

These results cover the automated journeys, not every possible data value or
accessibility criterion. Physical Android/iOS installation, VoiceOver/Safari,
NVDA/Firefox, actual browser200%/400%zoom, forced colours, reduced motion and
manual contrast/focus/error-announcement assessment are **not verified** in this
run. Desktop WebKit is not an iPhone. No assertion of full WCAG conformance or
screen-reader usefulness follows from screenshots and axe.

Next trial: keyboard-only event walkthrough including filtered tickets and a
cancelled unsaved-form confirmation; then VoiceOver/Safari and NVDA/Firefox with
an actual operator. Record browser/device versions, task, observed issue,
severity and fix/remaining action. Keep untested combinations visible in release
notes. Do not close these gates because the deadline arrives.

30December retention addition: native disclosure, fieldsets/legends, labelled
checkboxes, typed permanent-deletion confirmation, pending-request focus, error/
status text and repairer local clearing passed Chromium/WebKit journeys atd4841eb.
Chromiumaxe passed.360/1280screenshots inspected; no horizontal overflow and text
inputs compute16px. The previous/current PWA pending-deletion state was also
inspected at360px. These do not close the humanAT/physical-device/zoom/forced-colour
and reduced-motion trials listed above.

31 December desktop audit: three reproduced issues were fixed: team skip focus,
demo claim/close focus continuity and14px demo filter text. New keyboard/reflow/
preference regressions and the full134Chromium/WebKit suite pass. Full team
pending/error forms at320/640/1280px and doubled root text at1280px have no
horizontal overflow; screenshots inspected in both engines. Chromium forced
colours retains selected-ticket borders and visible keyboard outlines. Reduced
motion has no running page animations. Chromium axe passes. These are browser
emulations, not a Windows high-contrast user trial.

Native Safari additionally passed intake and claim/reflow at200% and300% on the
preceding8df39fc build;200% was confirmed in the site's zoom menu. Safari's menu
stops at300%. The new automation separately exercises320px reflow and200%text
sizing; neither is a claim of actual400%zoom. See[review041](decisions/041-accessibility-release-audit.md).
Actual400%, physical phones, human VoiceOver/Safari and NVDA/Firefox remain open.

2January recovery: final84bc975 production team pending/confirmed360/1280screenshots
and live1507fff synthetic workflow screenshots were inspected; existing reflow
assertions pass. Interface Design/Better Typography retain the repair-bench
hierarchy/system text/native controls; no UI/style change was made this run.
An isolated headed local Chromium159.0.8154.6 profile opened at1440CSSpx/dPR2, but
native app selection stalled about53minutes then failed with an unknown/expired
node_repl continuation. No zoom control was reached or changed and **actual400%
zoom remains Not verified**. The own browser/profile and preview process exited;
the temporary harness was removed. This tool failure is not a product pass or a
quota failure. Physicalphones/humanAT/pilot remain unavailable; prior Safari200/300%
results remain prior evidence only.
