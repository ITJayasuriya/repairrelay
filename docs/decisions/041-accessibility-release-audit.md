# 041 — Keyboard continuity and desktop display audit

31 December 2026. Ponytail and Thermo-Nuclear review of this increment; full
unpublished-branch integration review remains a separate gate.

The existing repair-bench direction is retained: volunteers register, claim and
hand off tickets; paper surfaces, graphite labels, orange pending work and blue
confirmed handoff strips. Native controls, system text, border depth and the
existing spacing scale remain appropriate. The changed controls keep their
hierarchy and let browser text/keyboard preferences do their work. Interface
Design and Better Typography were applied to these small changes.

Three actual Chromium regressions failed before fixes:

- Team skip link scrolled to a main element that could not receive focus.
- Claim replaced its button with ticket actions, leaving keyboard focus behind.
- The demo filter inherited a compact label's14px text at the mobile viewport.

The fixes use a native `tabIndex=-1` skip target, one existing-component heading
ref for successful claim/close actions, and deletion of the compact font override.
Focus changes happen in the initiating save handler, only after acknowledged
success. Background IndexedDB updates do not acquire new focus effects. There
is no timer, focus manager, state mirror, preference layer or new dependency.
No file crosses1000lines; no structural blocker remains in this increment.

Check,71unit tests, production build and the complete134Chromium/WebKit product
cases passed on this application tree. New tests exercise real keyboard skip,
claim/close continuity,320/640/1280px long-text reflow, doubled root text size,
reduced motion and Chromium forced colours. Native selection retains a thicker
border and text/ARIA state when colours are remapped. There are no running page
animations. WebKit's macOS Option-Shift-Tab traversal is used without changing
system settings. The initial ordinary Shift-Tab assertion was a test assumption
and failed before correction; it is not counted as a product pass.

Full team workspace screenshots at320/640/1280px and doubled root text at1280px
were inspected in both engines, including pending forms, unavailable-service
error, confirmed ownership and recovery. Chromium axe passed. Text-size override
and320px reflow are explicitly not described as native400%browser zoom.

Native Safari was separately operated at200% (site setting visibly confirmed)
and300% using its normal zoom controls. Intake and claim/reflow remained usable;
screenshots were inspected. This checked the preceding8df39fc application before
the three small fixes. Zoom was restored and only the test tab closed. Safari's
menu exposed a maximum300%; actual400%zoom and physical devices are unverified.
No VoiceOver/NVDA operator, Windows high-contrast desktop or external pilot was
available. WebKit's forced-colour media emulation does not reliably remap all
colours, so only Chromium is used for the remapped-colour assertion.
