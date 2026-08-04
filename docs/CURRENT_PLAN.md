# Current plan

**Status:** canonical project direction; Phase 1 tooling ready, evidence pending

**Updated:** 2026-08-03

**Decision state:** rebuild in Phase 1; real oracle capture is the next gate

Read this page first. The detailed plan is
[`REBUILD_PLAN.md`](REBUILD_PLAN.md), its release contract is
[`REBUILD_TESTING.md`](REBUILD_TESTING.md), and the evidence is
[`RESEARCH_NOTES.md`](RESEARCH_NOTES.md).

## The truth now

The currently implemented browser calibration does not produce trustworthy
real-world calibrations. It is **failed legacy code**, not a production
baseline, not a fallback, and not the ruler for deciding whether v2 is good.
Its experiments and fixtures remain useful only for understanding failures and
preventing old mistakes from being repeated.

The previously proposed “ML proposal plus existing deterministic calibration”
plan is superseded. PD Measure will be rebuilt as an isolated v2 path covering
coin perception, iris perception, tracking, calibration workflow, user
guidance, diagnostics, and validation.

The Phase 0 v2 safety foundation now exists under `src/v2/`. Phase 1 now has
private local capture, replay/annotation, validation, conversion, geometry,
reporting, and a deterministic synthetic test. No real oracle result, trained
model, calibration, or PD result exists yet. See
[`PHASE_1_TOOLING_REPORT.md`](PHASE_1_TOOLING_REPORT.md) for the checkpoint and
[`PHASE_1_CAPTURE_GUIDE.md`](PHASE_1_CAPTURE_GUIDE.md) for the required study.

## Approved design being built

- Use MediaPipe only as a candidate for one-face location, eye/temple crops,
  and coarse pose—not as unverified final iris geometry.
- Train a local eye model that predicts the complete iris while separately
  recognizing eyelid coverage and blinks.
- Train a separate local coin model that predicts the complete outer rim,
  visible rim, and fingertip occlusion.
- Verify proposals against original-resolution pixels with newly written
  occlusion-aware geometry.
- Combine several short captures and re-grips instead of demanding a perfect
  coin or iris circle in one frame.
- Use a five-part data portfolio: diverse full faces, precisely labelled eyes,
  coins/hands, synthetic combined scenes, and held-out real end-to-end video.
- Reserve the one regularly available second person for blind testing; use
  public/licensed data and synthetic scenes for most training, and keep claims
  experimental while independent real-person evidence is small.
- Smooth turquoise overlays for display only; measurements use independent raw
  accepted observations.
- Run final models locally in the browser through ONNX Runtime Web.
- Stop with a clear message if v2 is unavailable; never fall back to legacy
  calibration.

## First gate: prove the footage can support the measurement

Before training, manually label true coin rims and eye centres in real clips.
This “oracle” study tests the best result perfect detection could achieve. It
must quantify coin/eye depth mismatch, perspective, grip repeatability, eyelid
coverage, and complete PD-equivalent error.

If perfect labels cannot support the target accuracy, change the capture
protocol, physical reference, or published claim before training. Machine
learning cannot repair missing physical scale information.

The feasibility report also covers camera distance, gaze at the lens versus the
screen, convergence correction, mirroring/crop/orientation, lens behavior,
minimum useful iris/coin pixel size, and the difference between iris-centre and
pupillometer conventions.

## Two separate device paths

1. **Browser v2:** ordinary RGB camera frames and a validated physical reference.
2. **Native phone research:** iOS ARKit eye transforms first; Android ARCore
   feasibility separately.

An ordinary phone browser does not receive TrueDepth/ARCore face-depth data.
The W3C browser depth-stream proposal was discontinued. Motion sensors may help
detect phone movement but cannot supply eye scale.

## Free and private tool route

- Local CVAT Community for canonical private annotation.
- Optional Roboflow Public only for explicitly public, sanitized coin crops.
- Local PyTorch training in a pinned Python 3.12 environment on the RTX 3060.
- Verified ONNX export and local ONNX Runtime Web inference.
- No paid service or cloud inference is required.

Full-face data is used for face/pose/crop robustness and aggregate fairness
audits. It is never mistaken for precise iris, PD, or physical calibration
truth. Every source needs explicit training, redistribution, modification,
commercial-use, and derived-artifact licence records.

## Scalable device architecture

V2 selects providers by observed capabilities rather than device names:

- browser RGB plus WebAssembly is the compatibility tier;
- WebGPU is optional acceleration with the same correctness contract;
- native iOS ARKit and Android ARCore are separate evidence providers that must
  pass their own physical validation;
- future cameras or sensors implement the same frame and metric-evidence
  contracts without changing core PD geometry.

Every result records actual camera settings, transforms, provider/model
versions, capabilities, and uncertainty provenance. A sensor or faster runtime
does not receive a better accuracy class merely because it exists.

## Current build order

1. **Complete:** quarantine legacy behavior and create the isolated v2 shell.
2. **Tooling complete:** capture/replay, annotation conversion, and oracle
   evaluation.
3. **Next:** collect real evidence, run the oracle report, and hold the stop/go
   review.
4. Build the versioned local data system.
5. Train and validate the eye model.
6. Train and validate the coin model and new verifier.
7. Integrate multi-capture workflow, progress, messages, and diagnostics.
8. Run browser, privacy, performance, and held-out physical validation.
9. Investigate native iOS, then Android, as separate later products.

## Non-negotiable boundaries

- V2 cannot import or call the legacy coin/iris detectors.
- Legacy code cannot approve, reject, or calculate a v2 user result.
- Do not lower gates merely to complete a test.
- Do not mistake model confidence, a smooth outline, or synthetic tests for
  millimetre accuracy.
- Blinks pause active-time progress without deleting accepted evidence.
- Every wait has visible top-right progress and every failure has one useful
  action plus optional technical details in the right-side panel.
- Do not upload private face/eye media to a public Roboflow workspace.
- Do not claim browser depth, native sensor accuracy, or final PD accuracy until
  the appropriate physical validation proves it.

## Document status

- Current detailed plan: [`REBUILD_PLAN.md`](REBUILD_PLAN.md)
- Current testing/release gates: [`REBUILD_TESTING.md`](REBUILD_TESTING.md)
- Current research: [`RESEARCH_NOTES.md`](RESEARCH_NOTES.md)
- Failed-method history: [`CALIBRATION_DECISIONS.md`](CALIBRATION_DECISIONS.md)
- Field evidence: [`DEBUGLOG.md`](DEBUGLOG.md)
- Superseded proposal: [`ML_CALIBRATION_PLAN.md`](ML_CALIBRATION_PLAN.md)
- Existing legacy test instructions: [`TESTING.md`](TESTING.md)
