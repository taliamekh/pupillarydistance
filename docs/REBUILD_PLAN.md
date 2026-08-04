# PD Measure v2 rebuild plan

**Status:** approved and in progress; Phase 1 tooling ready

**Updated:** 2026-08-03

**Implementation status:** isolated v2 shell plus private oracle capture,
annotation, validation, conversion, and evaluation tools exist. Synthetic
evidence passes; no real oracle decision, trained model, calibration, or PD
result exists yet.

This is the detailed source of truth for the rebuild. It replaces the earlier
proposal to put a coin keypoint model in front of the existing calibration
pipeline. The existing calibration has not produced trustworthy real-world
calibrations and is not a valid fallback or release benchmark.

## Plain-language summary

The application will be rebuilt as a new `v2` path. Machine learning will find
the parts of the coin and eyes that are hard to see, while ordinary measurement
code will check the original camera pixels and convert pixels into millimetres.
The old detector will be kept only as historical evidence and a developer
replay comparison. It will never approve, reject, or supply a user's v2 result.

The first experiment is deliberately **not model training**. We will manually
mark the true coin rim and eye centres in real test frames. This tells us
whether perfect vision software could produce a stable result from the current
way the coin is held. If that test fails, training AI would waste time because
the problem would be physical perspective or depth, not detection.

## Product truth and scope

PD Measure has two separate intended products:

1. **Browser RGB path:** Chrome/Safari/other modern browsers receive ordinary
   colour camera frames. All inference runs locally. This path needs a physical
   reference, currently a selected Canadian or U.S. coin, unless feasibility
   testing proves a different reference is necessary.
2. **Native phone path:** a future iOS app/App Clip may use ARKit eye transforms;
   a future Android app may investigate ARCore face geometry. These are native
   applications, not features available to the ordinary browser build.

Phone accelerometers and gyroscopes may help detect device motion or level, but
they cannot establish eye scale and must never be described as depth sensors.
The discontinued browser depth-stream proposal is not a production dependency.

### Device capability tiers

The product scales by capabilities, not by hard-coded phone names or user-agent
strings:

1. **Browser RGB compatibility:** ordinary camera plus WebAssembly inference.
   This is the minimum supported path and carries the most conservative
   uncertainty.
2. **Browser RGB accelerated:** the same measurement contracts with WebGPU when
   available. Acceleration may improve speed, but cannot change correctness or
   acceptance rules.
3. **Native iOS metric candidate:** a future adapter supplies timestamped ARKit
   left/right eye transforms and their quality evidence.
4. **Native Android research candidate:** a future adapter supplies ARCore face
   geometry only after device-specific repeatability is proven.
5. **Future calibrated hardware:** another camera/depth provider can be added by
   implementing the same capture and metric-evidence contracts.

Runtime capability detection chooses an available provider. Unsupported or
unverified sensors are ignored. Every result records the exact provider,
camera, resolution, runtime, model, and capability evidence that produced it.

## Non-negotiable rules

- The failed calibration is legacy code, not a fallback.
- If v2 perception or a model fails, the app stops and explains the problem; it
  does not silently use the old detector.
- No threshold is widened merely to finish calibration.
- A model confidence score is never treated as millimetre accuracy.
- Final acceptance uses original-resolution pixel evidence, repeated frames,
  an explicit error budget, and physical ground truth.
- A blink pauses evidence collection without erasing valid progress.
- Any timed action has visible top-right progress. The timer advances only
  while the required conditions are valid.
- Production frames remain on the device and are not uploaded for inference.
- Accuracy claims are changed if physical validation does not support them.
- Device acceleration, a known model name, or a sensor-present flag never earns
  a better accuracy class without validation for that evidence path.
- Public face attributes are used to audit performance differences, never to
  identify or display a user's race, gender, or age.

## Why this is a whole-system rebuild

The recorded failure is not isolated to one circle function. Field evidence
showed unstable coin outlines, very few accepted eye pairs, jittery iris
centres, unclear state transitions, and guidance that could hide the camera.
The current code also combines detection, calibration state, diagnostics, and
UI behavior in a large session object. Replacing only the coin proposal would
preserve too many unverified assumptions.

Some code may still be reused, but only after a characterization test proves
its behavior. Likely reusable pieces are supported coin dimensions, pure PD
math, privacy/settings concepts, camera permission handling, and parts of the
visual design. Existing coin detection, iris edge fitting, calibration state,
and accuracy thresholds are not presumed correct.

## Feasibility before training: the oracle study

An **oracle label** is a careful human mark of where the real edge or centre is.
It represents the best answer software could possibly receive from that frame.

### Inputs

- Original-resolution clips from desktop and phone cameras.
- All five supported coins, with multiple physical examples when possible.
- Natural fingertip occlusion, different grips, lighting, distances, skin
  tones, eye shapes, blinks, and normal partially covered irises.
- A measured rig or ruler scene and trustworthy PD ground truth where possible.

### Manual labels

- Coin outer ellipse and centre, visible outer-rim pixels, hidden-rim regions,
  fingertip mask, selected denomination, and whether the coin is in the eye
  plane.
- Left/right full iris ellipse, visible iris region, eyelid opening, centre,
  blink/partial-blink state, reflections, blur, and glasses.
- Face pose and image-quality tags.

### Questions the study must answer

1. With perfect labels, is the coin-to-iris ratio repeatable across frames and
   three natural re-grips?
2. How much error comes from the coin sitting in front of or behind the eye
   plane? Under the pinhole model, a 5 mm depth mismatch at 400 mm is about
   1.25% scale error, or roughly 0.8 mm on a 63 mm PD.
3. Can each eye centre be marked consistently when eyelids hide the top and
   bottom of the iris?
4. Does the complete browser calculation meet its error budget when detector
   error is removed?
5. Which camera resolution, coin pixel size, pose, blur, and lighting limits
   are physically justified?

### Gate

Training starts only if the oracle browser pipeline can fit inside the product
error budget. The study reports every error as its equivalent effect on final
PD, not only pixels or percentages. If oracle performance cannot support the
current target of about 0.7 mm on a good phone and 1.0 mm on a webcam, we will
change the capture protocol, reference, or accuracy claim before building a
model. We will not ask AI to conceal a geometry limitation.

### Measurement-science checklist

The oracle report must isolate more than coin and iris localization:

- coin-to-eye depth mismatch and coin tilt;
- camera distance and the near-to-distance-PD convergence correction;
- whether the user looks at the lens or at a screen target;
- head yaw, pitch, roll, and facial-plane mismatch;
- front-camera mirroring, rotation, crop, digital stabilization, and frame
  timestamps;
- focal length/intrinsics when genuinely available, lens distortion, and
  device-specific image processing;
- optical-axis iris centres versus the corneal-reflex/visual-axis convention
  used by a pupillometer;
- total versus left/right monocular PD;
- minimum iris and coin pixel size below which the camera lacks enough
  information.

The capture protocol and error budget are derived from these measurements. A
camera profile is never guessed from a marketing model name. If intrinsics are
not available, the result carries the uncertainty caused by that absence.

## New architecture

The v2 implementation is isolated so old imports cannot accidentally enter it:

```text
src/v2/
  capture/       camera frames, timestamps, orientation, capability truth
  perception/    face ROI, eye model, coin model, native-pixel verification
  tracking/      independent observations, temporal association, display filter
  calibration/   multi-capture reference evidence and iris-size estimation
  measurement/   pose gates, PD geometry, uncertainty, robust aggregation
  workflow/      explicit state machine and reason codes
  ui/            setup, camera stage, progress, diagnosis, results
  diagnostics/   local numeric events and consented export
  shared/        versioned immutable data contracts and coordinate transforms
```

Development-only code remains separate:

```text
ml/
  data/          ignored private media, manifests, labels, and frozen splits
  configs/       committed training and evaluation configurations
  src/           data checks, training, export, and offline evaluation
  tests/         dataset, model, and ONNX parity tests
  runs/          ignored checkpoints and reports
```

The v2 build will have a dependency test that fails if `src/v2/` imports the
legacy coin or iris detectors. Legacy code may be moved under `src/legacy/` or
kept on a historical branch after the replay fixtures are frozen.

### Scalable provider boundaries

- `CaptureProvider` supplies frames and truthful capabilities. Browser, ARKit,
  ARCore, prerecorded replay, and future hardware are separate adapters.
- `InferenceProvider` supplies versioned face, eye, and coin observations. A
  small WASM model and an accelerated model must satisfy the same output
  contract and parity tests.
- `MetricEvidenceProvider` supplies either validated reference evidence or
  validated native metric eye evidence. It reports uncertainty and provenance;
  the measurement engine never assumes which device produced it.
- `DeviceCapabilityProfile` is generated from observed APIs and camera track
  settings. Optional reviewed overrides are data, not conditionals scattered
  through the engine.
- `WorkflowPolicy` selects only validated combinations of providers and gives a
  clear unsupported message otherwise.

This separation lets another device be added without rewriting PD geometry,
calibration aggregation, diagnostics, or the user workflow.

### Core data contracts

- `FramePacket`: frame ID, monotonic timestamp, original dimensions, actual
  camera track settings, orientation/mirroring/crop transform, pixels, and
  camera capability evidence.
- `FaceObservation`: face region, coarse pose, freshness, and tracking quality.
- `EyeObservation`: full iris estimate, visible mask, eyelid mask, centre,
  blink state, uncertainty, and native-pixel agreement.
- `CoinObservation`: selected coin, full outer ellipse proposal, visible rim,
  occlusion mask, uncertainty, and native-pixel agreement.
- `CalibrationEstimate`: accepted per-frame coin/iris ratios, depth/pose/optics
  risk, robust combined value, uncertainty, provenance, and model versions.
- `ReasonCode`: one machine-readable reason for every wait, rejection, pause,
  failure, or completion transition.

Coordinate transforms are centralized and tested. Models work on resized
crops, but all final geometry is mapped back to the untouched camera frame.

## Perception design

### 1. Face location and pose

MediaPipe Face Landmarker remains a candidate for finding one face, defining
eye/temple crops, and estimating coarse pose. Its iris points are not accepted
as the final eye centres. It runs off the UI thread because Google's web guide
notes that video detection is synchronous and otherwise blocks the interface.

### 2. Eye model

A dedicated lightweight encoder-decoder processes each eye crop. Its training
target follows the idea demonstrated by EllSeg and CondSeg: predict the complete
iris ellipse while separately representing what the eyelids actually expose.
This removes the requirement that a person open their eyes wide enough to show
a complete circle.

Outputs:

- full iris probability mask or ellipse field;
- visible iris mask;
- eyelid/eye-opening mask;
- iris-centre heatmap;
- open, partial-blink, and closed probabilities;
- uncertainty derived from spatial heatmap spread and model agreement.

The app accepts an eye sample only when visible pixels support the estimate.
A blink or uncertain partial blink pauses collection. It does not reset the
other eye or previously accepted frames.

### 3. Coin model

A second lightweight encoder-decoder processes a face-constrained coin crop.
A simple box detector is not precise enough for scale. The network uses dense
shape outputs inspired by amodal ellipse segmentation:

- coin-present probability;
- complete outer-rim ellipse/mask, including the expected hidden portion;
- visible outer-rim probability map;
- fingertip/other-occluder mask;
- centre heatmap and ellipse parameter proposal;
- per-output uncertainty.

The selected coin type supplies the physical diameter. The model does not need
to classify denomination, although a later mismatch warning may reject an
obviously wrong appearance. The toonie label always follows the outer rim.

### 4. New native-pixel verifier

The model is a proposal, but the verifier is also new code—not the old connected
arc detector. It will score the predicted visible rim against gradients in the
original frame using an occlusion-aware likelihood, reject edges explained by
fingertips, and constrain geometry using the predicted complete ellipse and
known circular shape. It never searches for the largest possible diameter and
never feeds an accepted diameter back into its own allowed range.

The verifier records angular support and reprojection residual. It may accept
two separated visible rim sections, but isolated points are insufficient. Exact
support requirements come from the oracle error study rather than visual
guessing.

### 5. Multi-capture calibration

Calibration uses several short, automatically captured views instead of asking
one frame to reveal a perfect circle:

1. The user selects one of the listed Canadian or U.S. coins.
2. The UI demonstrates placement beside the eye and asks for a normal grip.
3. A top-right progress ring advances only during valid face, eye, coin, pose,
   focus, and lighting evidence.
4. The app saves a short burst of independent observations.
5. It asks for two small re-grips so different rim areas become visible.
6. Observations are normalized into coin coordinates and combined. Smoothed
   overlay coordinates are never used as measurement samples.
7. Robust statistics combine left and right iris ratios and reject inconsistent
   captures. Completion requires agreement across re-grips, not merely time.

If the camera cannot provide enough evidence, the app says exactly which
evidence is missing. There is no manual two-point or legacy automatic fallback
in the release path unless a future, separately validated assisted method is
approved.

### 6. Stable display versus measurement

The turquoise outlines are presentation, not evidence. A speed-adaptive filter
such as the One Euro filter can make a stationary overlay look calm while still
following intentional movement. A short motion model may bridge a missed
frame. The actual calibration uses unsmoothed accepted observations and robust
multi-frame aggregation so filtering cannot hide bias.

## Workflow and user messages

The new state machine has explicit stages:

```text
setup -> camera check -> face alignment -> coin view 1 -> re-grip 2
      -> re-grip 3 -> calibration review -> measurement -> result
```

Every stage owns:

- its entry and exit conditions;
- a visible progress value;
- whether a blink pauses it;
- the one most important user action;
- technical evidence available in an expandable right-side diagnostics panel;
- a timeout that ends with an actionable explanation, never silent waiting.

Example messages are concrete: “Move the coin beside either eye,” “I can see
the coin but need a clearer outside edge on its left side,” “Blink finished—your
saved progress is still here,” and “The coin moved forward from the eye plane;
place its flat face against the temple area.”

### User variability and honest unsupported states

Evaluation and guidance cover glasses, contact lenses, reflections, makeup,
long eyelashes, naturally narrow eyes, different iris contrast, facial hair,
head coverings near the crop, one poorly visible eye, involuntary movement, and
difficulty holding a coin. Wrong denomination, unsupported coins, multiple
faces, insufficient resolution, and unvalidated device capabilities are
explicit states.

The project does not promise that every eye or medical condition can be
measured. Strabismus, ptosis, prism prescriptions, strong progressives, only one
measurable eye, or disagreement between optical and visual axes may require an
optician. The interface explains the limitation instead of pressuring the user
to open their eyes unusually wide or lowering a gate.

## Data and annotation strategy

The training and evaluation portfolio has five connected datasets because no
single source contains all the labels or physical truth this product needs.

### Dataset portfolio

1. **Full-face context:** diverse faces, proportions, ages, skin tones, glasses,
   expressions, lighting, pose, blur, and occlusion. This tests face location,
   head pose, eye/coin crop placement, quality messages, and subgroup failure
   rates. It does not provide iris diameter or PD truth.
2. **Precise eyes:** full/visible iris, pupil, eyelids, blink state, reflections,
   and uncertainty labels. Public near-eye/infrared data may teach anatomy but
   is reported separately from ordinary RGB phone/webcam data because the
   camera domain is different.
3. **Coins and hands:** supported coin specimens, outer rims, fingertip masks,
   grips, wear, skin tones, backgrounds, lighting, tilt, and circular negative
   objects.
4. **Synthetic combined scenes:** labelled coins placed beside diverse faces
   with known transforms, blur, compression, mirroring, and obstruction. These
   test plumbing and broaden training but are never physical accuracy truth.
5. **Real end-to-end video:** actual full face, eyes, coin, timestamps, re-grips,
   camera behavior, and where available trusted PD. These clips alone can
   validate the complete measurement.

Full-face datasets without iris labels may be used for face/ROI robustness and
bias auditing. MediaPipe or another model may create provisional pseudo-labels
for curation, but pseudo-labels cannot serve as accuracy ground truth.

### Canonical local tools

- **Annotation:** self-hosted CVAT Community is the preferred full tool because
  it is free, MIT-licensed, supports images/video, ellipses, masks, points, and
  review workflows. A project-specific converter validates its exports.
- **Training:** PyTorch in a pinned Python 3.12 environment on the local RTX
  3060. The installed system Python 3.14 is not used because current stable
  PyTorch for Windows documents support through Python 3.12.
- **Export:** the current `torch.onnx` exporter with verification enabled.
- **Browser runtime:** ONNX Runtime Web. WebAssembly is the compatibility path;
  WebGPU is optional acceleration and never required for correctness.

### Optional Roboflow use

Roboflow Public may help annotate public, sanitized coin crops and supports
visible/occluded keypoints. It is not the canonical store, trainer, or runtime:

- the free workspace publishes its datasets;
- private face/eye material never goes there;
- official exports may compress images, so original-resolution local media is
  retained for measurement-quality training and evaluation;
- free-plan model weights cannot be assumed downloadable;
- every useful public dataset version is exported locally.

This keeps the complete route free even if Roboflow changes plans.

### Dataset splits and provenance

- Split by participant and capture session, never neighboring video frames.
- Freeze the final test set before tuning.
- Keep exact and perceptual duplicate checks.
- Record source ownership, consent scope, coin specimen, device, camera mode,
  lighting, grip, occlusion, skin-tone range, eye appearance, and glasses.
- Track every training image to a permitted source and every model to a dataset
  checksum, configuration, code revision, and licence review.
- Evaluate real and synthetic data separately. Synthetic occlusion teaches
  geometry but cannot substitute for held-out real captures.
- Keep identities disjoint across train, validation, and test, including when
  one public dataset republishes images from another source.
- Record whether a source permits training, redistribution, modification,
  commercial use, and publication of derived annotations/models. "Publicly
  downloadable" is not treated as a licence.
- Keep private biometric media outside Git. Support consent withdrawal by
  locating and excluding every derived crop through its source identifier.

### Solo-builder data strategy

The project does not assume a large private recruitment study:

- use licence-approved public full-face and eye datasets for broad pretraining
  and robustness tests;
- generate labelled coin occlusions and combined scenes locally;
- use the project owner's recordings for camera-domain adaptation and workflow
  development;
- reserve the one reliably available second person entirely for held-out
  end-to-end testing rather than training;
- use any occasional one- or two-minute volunteer session as a new held-out
  identity, with consent and a standardized short script;
- publish only experimental/provisional accuracy until enough independent real
  people and devices support a broader claim.

Thousands of augmented frames from one person remain one identity. Augmentation
improves lighting and pose coverage; it does not create human diversity.

## Model selection method

We will not declare one architecture “best” before measuring it. A small bake-
off compares:

1. a compact U-Net/RITnet-style encoder-decoder trained from scratch;
2. a compact encoder with permissively licensed, documented pretrained weights
   if the licence/provenance audit passes;
3. a simpler heatmap-only model as a speed and complexity control.

The winner is the smallest model that meets held-out **measurement error**,
false-acceptance, occlusion, browser speed, and memory gates. Intersection over
Union and training loss are diagnostic metrics, not the deciding result.

## Build phases and approval gates

### Phase 0 — safety containment and v2 skeleton (**complete**)

- Freeze legacy replay fixtures and decision history.
- Label legacy calibration clearly as non-production.
- Create isolated v2 contracts, state machine shell, worker boundary, and import
  rule preventing legacy detector use.
- Prevent the release UI from presenting a failed legacy calibration as
  trustworthy while v2 is unfinished.

**Exit:** the new shell runs without importing old calibration/iris detectors,
and the existing history remains reproducible only in developer tests.

Completion evidence is recorded in [`PHASE_0_REPORT.md`](PHASE_0_REPORT.md).

### Phase 1 — oracle feasibility (**tooling ready; evidence pending**)

- Build local capture/replay and annotation conversion tools.
- Hand-label the initial real clips.
- Compute coin geometry, iris centres, depth-placement sensitivity, and full
  PD-equivalent error with perfect labels.
- Test gaze target, convergence/distance, lens/crop behavior, and the minimum
  usable coin/iris pixel sizes on each available device class.

**Exit:** written feasibility report. Continue only if the browser method can
fit its error budget or after the protocol/claim is deliberately revised.

Tooling evidence is recorded in
[`PHASE_1_TOOLING_REPORT.md`](PHASE_1_TOOLING_REPORT.md). Follow
[`PHASE_1_CAPTURE_GUIDE.md`](PHASE_1_CAPTURE_GUIDE.md) for the remaining real
capture and manual-label gate.

### Phase 2 — data system

- Add manifests, consent classes, CVAT conversion, validation, duplicate checks,
  grouped splitting, synthetic generation, checksums, and immutable versions.
- Create full-face, eye, coin/hand, synthetic-combined, and real-video manifests
  with separate permitted uses and frozen pilot test sets.
- Add licence/redistribution checks and identity-level source deduplication.

**Exit:** a dataset version can be rebuilt and audited without leakage.

### Phase 3 — eye perception candidate

- Train and compare eye models.
- Evaluate iris-centre error by eyelid coverage, blink state, participant,
  device, lighting, reflections, and glasses.
- Export and benchmark the candidate in the browser worker.

**Exit:** normal eyelid coverage is stable without requiring a full visible
circle, blinks never become samples, and the eye error allocation is met.

### Phase 4 — coin perception candidate

- Train and compare coin models using real plus synthetic occlusion.
- Build the new native-pixel verifier and multi-view angular evidence report.
- Test every coin, especially the toonie outer versus inner rim.

**Exit:** held-out outer-diameter and false-acceptance allocations are met under
real fingertip occlusion; no old detector contributes.

### Phase 5 — integrated calibration and UX

- Connect face ROI, eye observations, coin observations, verifier, tracker,
  multi-capture calibration, messages, countdown/progress, and diagnostics.
- Add replayable end-to-end tests for every state and failure reason.
- Add capability-based provider selection, unsupported-device messages, and
  result provenance that names the actual evidence path.

**Exit:** new users can understand what to do, a blink preserves progress, and
failures end with an accurate reason instead of indefinite waiting.

### Phase 6 — browser and physical release validation

- Test Chrome desktop, Chrome Android, and Safari iPhone with WebAssembly;
  benchmark WebGPU separately where available.
- Test model-load failure, permission denial, interruption, heat, memory, and
  offline behavior.
- Run repeatability and ground-truth trials across held-out people and devices.
- Test low/high resolution, mirrored/oriented streams, camera switching,
  autofocus/exposure changes, digital crop, dropped frames, lens position,
  glasses, contacts, makeup, eyelashes, naturally narrow eyes, and users who
  cannot hold the coin steadily.

**Exit:** every gate in `REBUILD_TESTING.md` passes. If the accuracy target does
not pass, the result and product claim are revised rather than hidden.

### Phase 7 — native iOS path

- Build a separate ARKit proof of concept using left/right eye transforms.
- Verify ARKit coordinates against pupillometer ground truth on supported
  devices before claiming calibration-free PD.

### Phase 8 — native Android investigation

- Measure whether ARCore's metric face mesh can locate both eye centres with
  sufficient repeatability. ARCore documents a metric centre pose and mesh, but
  not the explicit left/right eyeball transforms provided by ARKit.
- Keep coin calibration unless physical evidence proves the native path.

## What is needed from the project owner

Nothing should be uploaded or collected before build approval. After approval,
the owner will be asked for staged help:

### Initial feasibility set

- One clean specimen of each supported coin; two specimens where wear differs.
- Original-resolution clips from the available desktop webcam and phones; it is
  acceptable to start with fewer device classes and add them through adapters.
- The project owner's repeated sessions across days, lighting, distances,
  camera settings, normal blinking, and three natural re-grips.
- One second consenting person reserved as a completely held-out identity.
- Optional brief volunteers when available; each remains a new held-out identity
  rather than becoming many neighboring training frames.
- A ruler/rig scene and any available trusted PD measurements.

### Later model and release set

- Licence-approved public full-face and eye datasets plus locally generated
  coin/hand and combined synthetic data.
- More independent people and devices only when available, added in stages
  according to measured blind-test failures rather than an invented count.
- At least one completely untouched person/device combination for every release
  claim; with only two people, the claim remains explicitly experimental.
- Explicit choice per session: `local-only` or `public-sanitized`.
- Help following the beginner-facing test script and reporting confusing text.

## Main risks and predetermined responses

| Risk | Response |
|---|---|
| Coin is not in the eye plane | Quantify with oracle re-grip tests; improve physical guidance/protocol or revise the browser accuracy claim. |
| Model hallucinates hidden rim/iris | Separate full and visible masks, measure uncertainty, require native visible evidence and cross-view agreement. |
| Toonie inner ring is selected | Outer-rim-only labels, hard negatives, explicit native-edge audit, and per-coin reports. |
| Narrow or partly closed eyes jitter | Amodal iris model plus eyelid mask; partial blinks pause; no complete visible circle requirement. |
| Smoothing hides bad measurements | Smooth display only; calculate from unsmoothed accepted observations. |
| Video frames leak across splits | Group by participant/session, deduplicate, freeze test manifests, and fail validation on leakage. |
| Public eye data uses infrared/head-mounted cameras | Treat it as anatomy pretraining only; report RGB phone/webcam results separately and adapt with real local footage. |
| Full-face data has no iris or PD truth | Use it for ROI/pose/quality/bias tests only; never score physical accuracy from pseudo-labels. |
| Synthetic composites contain editing shortcuts | Randomize rendering, audit saliency/failure cases, and require held-out real-video performance. |
| Only one or two local people are available | Reserve the second person and brief volunteers as held-out identities; keep claims experimental until broader evidence exists. |
| Dataset licence blocks future use | Record training/redistribution/commercial/derived-model rights before ingestion; exclude unclear sources. |
| Camera model or intrinsics are guessed | Use runtime evidence and measured profiles only; otherwise increase uncertainty or reject unsupported conditions. |
| User looks at the screen instead of the lens | Design lens-focused guidance and measure gaze/convergence sensitivity in the oracle study. |
| Public service exposes faces | CVAT/local tools are canonical; Roboflow receives only explicitly public sanitized coin crops. |
| Browser is slow or freezes | Fixed small crops, workers, throttled inference, static model shapes, WASM baseline, and device performance gates. |
| WebGPU differs from WASM | ONNX parity fixtures on both; correctness is defined by the WASM-compatible model. |
| Model fails to load | Explicit unavailable message and retry; never invoke legacy calibration. |
| Native sensor claims are wrong | Separate products and physical validation; browser never claims depth, Android remains exploratory. |
| Rebuild grows without evidence | Each phase has an exit report and stop/go gate before the next expensive phase. |

## Definition of done

The rebuild is complete only when:

- legacy detection cannot influence a v2 user result;
- people with normal eyelid coverage do not need to open their eyes unusually
  wide;
- blinking pauses and resumes without destroying progress;
- partial coin occlusion represented in the held-out data can complete without
  oversized or warped outlines;
- every wait has visible progress and every failure has a useful explanation;
- no camera frame leaves the device during production use;
- a new validated browser, native sensor, or camera provider can be added through
  the documented contracts without changing core PD geometry;
- every result records device capabilities, camera settings, model versions,
  evidence provider, and uncertainty provenance;
- model, browser, replay, privacy, and physical tests all pass;
- the stated phone/webcam accuracy is supported by held-out ground truth, or is
  replaced with the accuracy the evidence actually supports.
