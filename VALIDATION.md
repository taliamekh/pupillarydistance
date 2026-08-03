# Legacy validation plan

> **Status:** the procedures below describe the currently implemented legacy
> application and remain useful historical checks, but that calibration is not
> a release baseline. The v2 rebuild starts with the oracle feasibility study
> and uses [`docs/REBUILD_TESTING.md`](docs/REBUILD_TESTING.md). ML confidence
> alone is never evidence of millimetre accuracy.

How to verify — and tune — the accuracy claims (spec §12). Work through these
in order; each isolates one part of the error budget.

Enable **Settings → Live debug metrics** for all of this: it overlays
yaw/pitch/roll, distance, per-eye iris px (an `*` marks gradient-refined fits),
sharpness, luma, and fit residuals during capture. In `npm run dev`, the
orchestrator is exposed as `window.__pd` for scripting repeated runs.

---

## 0. Detector integration tests (no hardware)

`npm run test:cv` loads the vendored OpenCV build in Node and runs the real
coin/card detectors over synthetic scenes — verifying the Hough + subpixel
radial-fit path measures a known-diameter disc to < 1.5 px and a rotated ID-1
card's long edge to < 3 px. Run after touching anything in `src/scale/` or
`src/vision/irisFit.ts`.

## 1. Known-distance check (px→mm pipeline, no faces)

Verifies scale math independent of face tracking.

1. Print two high-contrast dots a known distance apart (e.g. exactly 60.0 mm)
   on paper; verify with a good ruler.
2. Tape the paper flat next to a printed/photographed face (or a rigid head
   model) so the dots sit in the eye plane.
3. Calibrate against a coin taped in the same plane, then measure the model.
4. Compare the app's reported mm-per-px (`mmPerPx` in the exported JSON times
   the dot pixel distance from a screenshot) against the known 60.0 mm.

Pass: within **0.5%**. Failure here means coin detection or the iris-ratio
math — nothing downstream can fix it, so stop and debug here first.

## 2. Repeatability (precision)

1. One person, one propped phone, good indoor light, calibrated.
2. Take **10 consecutive measurements** without moving the rig.
3. Record the 10 distance-PD values from the exported JSON.

Pass: **SD < 0.5 mm** on a phone (< 0.7 mm webcam). The reported ± should be
compatible with the observed spread — if the CI is much smaller than the
scatter, raise `CONFIG.confidence` conservatism; if frames are being starved
(`framesUsed` ≪ 60), relax the offending gate slightly (check which failure
dominates in rejected runs).

## 3. Ground truth (accuracy)

- **Best:** compare against a corneal-reflex pupillometer reading (optician
  visits often include one — ask for the number).
- **Otherwise:** careful mirror-ruler median of 10 attempts (note the ruler's
  own ±1–2 mm scatter; use the median, not one attempt).

Pass: phone within **≤ 0.7 mm** of the pupillometer; webcam **≤ 1.0 mm**.

Known systematic: the app tracks the iris centre (optical axis) while a
pupillometer tracks the corneal reflex (visual axis) — **angle kappa** puts a
~0.5 mm expected offset between the two methods (usually PD measured slightly
larger). A consistent small positive offset vs a pupillometer is expected, not
a bug; the Purkinje hook in `corrections.ts` is the future fix.

## 4. Cross-device consistency

Same person, same day: iPhone (Safari + Chrome) and desktop webcam, calibrated
on each device (calibration is per-device by design — different optics).

Pass: devices agree within **1.0 mm**, and both sit inside ANSI ±2.5 mm of the
ground truth. Log resolution + profile (Settings → This device) with each run.

## 5. Gate & constant tuning

Everything tunable lives in [src/config.ts](src/config.ts):

| Constant | Symptom if too strict | Symptom if too loose |
|---|---|---|
| `gates.minSharpness` | good captures starve (blur dominates failures) | hand-held mush passes, spread grows |
| `gates.minEar` | frequent "blink" on narrow eyes | half-blinks shift iris centres upward |
| `gates.maxYaw/PitchDeg` | countdown never fires for some users | yaw error leaks into PD (cos θ scale + asymmetry) |
| `align.stillFracPerFrame` | "Hold still" never satisfied | capture starts while settling |
| `calibration.relSigmaFloor` | CI always pessimistic | CI overstates calibration quality |
| `defaults.eyeRotationCenterMm` (d=12) | — | tune ±2 mm against near/far ground truth pairs |

Tune `d` by measuring the same person at ~300 mm and ~650 mm camera distance:
if far-PD results drift apart with distance, adjust `d` until they agree (the
convergence correction is the only distance-dependent term).

## 6. Uncalibrated honesty check

Clear calibration, measure: the result must show **±≈2.5 mm**, a Low/Medium
badge (never High), and the "calibrate to unlock accuracy" nudge. If it claims
better, the honest-CI plumbing broke (`aggregation.ts`).

## Recording template

| # | Device | Res | Calib ref | PD_far ± CI | Mono R/L | Frames | Ground truth | Δ |
|---|---|---|---|---|---|---|---|---|
| 1 | iPhone 14, Safari | 1280×960 | toonie | | | | | |
