# Agent guide

This file is the repo-local operating guide for work on PD Measure. Read
[`docs/CURRENT_PLAN.md`](docs/CURRENT_PLAN.md) before making calibration
changes. It is the short, canonical statement of current direction. The
original `docs/SPEC.md` remains useful for product geometry, but it is not the
current source of truth for the calibration implementation.

## Planning precedence

When documents disagree, use this order:

1. `AGENTS.md` and `docs/CURRENT_PLAN.md` — current truth and operating rules.
2. `docs/REBUILD_PLAN.md`, `docs/REBUILD_TESTING.md`, and
   `docs/RESEARCH_NOTES.md` — current proposed architecture, release contract,
   and evidence.
3. `docs/CALIBRATION_DECISIONS.md` and `docs/DEBUGLOG.md` — durable evidence,
   rejected approaches, and field history.
4. `docs/ML_CALIBRATION_PLAN.md` and `docs/ML_TESTING.md` — superseded hybrid
   proposal retained only to explain the pivot.
5. `README.md`, `docs/TESTING.md`, `VALIDATION.md`, and `docs/SPEC.md` — product,
   legacy testing, validation, and original specification.

Never infer the current plan from the newest-looking code alone. The existing
automatic coin detector and iris fitter are failed legacy behavior. They may be
retained for history and developer replay, but they are not a fallback, release
baseline, or source of a v2 user result.

## Product goal

PD Measure is a browser-first pupillary-distance calculator with separate
future native phone research paths. Production camera frames stay on the
device. About 0.7 mm on a good phone capture and 1.0 mm on a webcam are
unvalidated design targets, not current performance. This is not a medical
device; prism and strong progressive prescriptions still need optician
confirmation.

## Important implementation status

There are two intended capture paths:

1. **Web path:** the current Chrome/Safari RGB-camera implementation uses
   MediaPipe landmarks plus selected Canadian/U.S. coin calibration, but its
   calibration is failed legacy behavior rather than a trusted product.
2. **Native phone research paths:** iOS ARKit explicitly exposes eye transforms
   and deserves a future metric proof of concept. Android ARCore exposes metric
   face geometry but not equivalent explicit eyeball transforms, so it remains
   a separate feasibility study. Existing adapters are unavailable stubs. Do
   not describe a phone web test as using TrueDepth or ARCore.

The **currently implemented web path** uses OpenCV Hough/connected-arc coin
detection and handwritten iris refinement. Real testing has not produced a
trustworthy calibration. Treat it as legacy and do not describe it as working.

**Phase 0 of v2 is complete.** `src/main.ts` now loads only the safety shell in
`src/v2/`; the normal website cannot display a legacy PD result. **Phase 1
tooling is ready but Phase 1 is not complete:** local capture, annotation,
validation, conversion, and oracle evaluation exist under `src/v2/oracle/`.
The synthetic workflow passes, but no real oracle report or v2 model exists.
Do not begin model training until real evidence passes the Phase 1 gate. Read
`docs/PHASE_1_CAPTURE_GUIDE.md` and `docs/PHASE_1_TOOLING_REPORT.md`.

The **proposed v2 target** is an isolated rebuild:

1. Run an oracle study with manual coin/eye labels before training to prove the
   physical browser protocol can fit the PD error budget.
2. Use MediaPipe only for a one-face region and coarse pose candidate.
3. Train separate local models for amodal iris/eyelid/blink perception and
   amodal coin/visible-rim/fingertip perception.
4. Verify proposals with newly written original-resolution, occlusion-aware
   geometry and combine several short re-gripped captures.
5. Rebuild workflow, progress, messages, diagnostics, and validation around
   explicit evidence and reason codes.
6. Run models in the browser through ONNX Runtime Web. No production frame is
   sent to an inference service.

Local CVAT Community is the canonical annotation route. Roboflow may be used on
its free Public plan only for explicitly public, sanitized coin crops. Raw
videos, eye/face data, private validation data, and identifying metadata never
go into a public workspace. Final training and ONNX export happen locally.

Do not compare v2 promotion against the failed detector. Compare it with manual
oracle labels, frozen held-out data, browser/privacy tests, and physical ground
truth under `docs/REBUILD_TESTING.md`. If v2 fails to load, stop with a useful
message; never call legacy calibration.

## Architecture during the rebuild

- Build production replacement code under `src/v2/` so legacy imports are easy
  to forbid and audit.
- Separate `capture`, `perception`, `tracking`, `calibration`, `measurement`,
  `workflow`, `ui`, `diagnostics`, and immutable shared contracts as defined in
  `docs/REBUILD_PLAN.md`.
- Reuse old pure code only after characterization tests prove its assumptions.
  Do not preserve old module boundaries merely because they already exist.
- Centralize camera/crop/display coordinate transforms and test every round trip.
- Keep model inference off the UI thread and reject stale asynchronous results.
- `ml/` is development-only data, training, evaluation, and model-card tooling.
  It must never be imported by the browser application.
- `public/models/` contains only reviewed, browser-ready model artifacts.
  Training checkpoints and private data never belong there.

Do not move hardware assumptions into the engine, persist images, or weaken a
quality gate just to produce a number. Failed frames should be rejected and
reported with actionable guidance.

## Required checks

Run these before handing off a change:

```bash
npm test          # fast unit suite
npm run test:cv   # OpenCV detector integration check
npm run typecheck # strict TypeScript check
npm run build     # production bundle check
npm run verify    # all four checks above
```

For camera behavior and accuracy, follow [`docs/TESTING.md`](docs/TESTING.md)
and use [`VALIDATION.md`](VALIDATION.md) for the detailed error-budget plan.
Before changing calibration detection, read
[`docs/CALIBRATION_DECISIONS.md`](docs/CALIBRATION_DECISIONS.md). It records
failed approaches that must not be reintroduced, including partial free-ellipse
fitting.

When v2 tooling exists, also run the commands defined by
[`docs/REBUILD_TESTING.md`](docs/REBUILD_TESTING.md). Do not document a v2
command as available until its script exists and is exercised in this
repository.

## Testing priorities

1. Run the manual-label oracle study before model training.
2. Test v2 dependency isolation, timestamps, coordinate transforms, state
   transitions, and reason codes.
3. Evaluate eye and coin perception separately before end-to-end integration.
4. Split ML data by participant and capture session, never random neighboring
   frames; keep the final test set untouched while tuning.
5. Express perception errors as their effect on final PD, not only model loss,
   IoU, confidence, or pixels.
6. Test blink pause, partial eyelid coverage, partial coin occlusion, re-grip
   agreement, false calibration, stale frames, and display-versus-measurement
   filtering explicitly.
7. Keep full-face, precise-eye, coin/hand, synthetic-combined, and real-video
   data roles separate. Face landmarks and pseudo-labels are not iris/PD truth.
8. Test capture/inference/metric provider contracts and runtime capability
   selection across WASM, WebGPU, replay, and future native adapters. Never
   branch core geometry on a device name or user-agent string.
9. Record data licences for training, redistribution, modification, commercial
   use, and derived artifacts before ingestion.
10. Treat every accuracy claim as provisional until held-out physical validation
   supports it.

## Scope and style

Use the existing Vite + TypeScript + vanilla DOM structure. Prefer small,
focused changes and tests beside the module they cover. Keep user-facing copy
clear, privacy-forward, and explicit that results are distance PD in mm.

## Git naming and reporting

- Every commit message must clearly describe the work. Never use placeholder,
  random, or meaningless commit messages.
- Git automatically assigns every commit a hexadecimal identifier. That
  identifier is technical metadata, not the commit's human-readable name, and
  it cannot be replaced with custom words.
- When reporting a commit to the user, lead with its descriptive message. Only
  include the automatic identifier afterward when it is useful for finding the
  exact commit; never present the identifier as though it were the name.
