# PD Measure v2 test and release contract

**Status:** active test contract; Phase 1 oracle command is implemented

**Applies to:** the clean v2 rebuild in `REBUILD_PLAN.md`

The old detector is not the quality bar. V2 is compared with manual truth,
physical truth, explicit error budgets, and user completion—not with a failed
calibration.

## Operator commands

Add a command to `package.json` only after its implementation and tests exist:

```bash
npm run test:v2            # implemented: focused v2 foundation tests
npm run v2:verify          # implemented: v2 tests, typecheck, and build
npm run v2:doctor          # check Node, Python 3.12, GPU, models, and local tools
npm run v2:data:check      # validate labels, consent, provenance, duplicates, splits
npm run v2:oracle          # implemented: evaluate local manual oracle labels
npm run v2:oracle:fixture  # implemented: create synthetic practice input locally
npm run v2:train:eyes      # train the selected eye experiment
npm run v2:train:coin      # train the selected coin experiment
npm run v2:evaluate        # offline model and PD-equivalent evaluation
npm run v2:export          # verified ONNX export plus model cards
npm run v2:replay          # end-to-end recorded-video state-machine tests
npm run v2:browser         # browser correctness, performance, privacy, and UI tests
```

Commands not explicitly marked `implemented` remain planned and must not be
described as runnable until their corresponding phase implements them.

No command uploads media, spends money, publishes a model, or changes the frozen
test set without a separate explicit operator action.

## Layer 1: architecture and ordinary code

- `src/v2/` cannot import legacy coin calibration or iris fitting.
- Browser, replay, ARKit, ARCore, and future capture sources implement one
  versioned provider contract; core measurement code contains no device-name or
  user-agent branches.
- Coordinate transforms round-trip between camera, mirrored display, crop, and
  model coordinates to subpixel tolerance.
- Rotation, mirroring, digital crop, actual track settings, dropped frames, and
  camera switches remain explicit in `FramePacket` fixtures.
- Every frame and observation carries a monotonic ID/timestamp; stale results
  cannot be paired with newer pixels.
- Pure geometry, PD conversion, pose correction, uncertainty, and robust
  aggregation have deterministic unit tests.
- The workflow state graph rejects impossible transitions and gives every wait
  or failure a `ReasonCode`.
- A model-load error stops v2 calibration with an explanation; no legacy path
  is called.

## Layer 2: data integrity

The data validator fails on:

- missing consent or ownership/provenance;
- names or contact details used as participant IDs;
- public exports containing local-only samples;
- a dataset licence missing explicit records for training, redistribution,
  modification, commercial use, or derived artifacts;
- unsupported or mismatched coin identifiers;
- a toonie label following the inner rim;
- invalid full ellipse, visible-rim, occlusion, eyelid, iris, or blink labels;
- participant/session leakage across train, validation, or test;
- exact or near duplicates crossing splits;
- unrecorded preprocessing or label transforms;
- a changed frozen test manifest or checksum.
- pseudo-labels being presented as manual iris, PD, or physical ground truth.

The validator maintains separate full-face, precise-eye, coin/hand,
synthetic-combined, and real-video manifests. It also detects identities or
source images duplicated across datasets and keeps all versions of one identity
inside one split.

Two people review a sample of every label batch. Disagreement is measured and
resolved before model evaluation; a model cannot be more accurate than its
labels.

## Layer 3: oracle feasibility

The oracle report uses manual labels and contains:

- coin outer-diameter repeatability by grip, coin, distance, and device;
- left/right iris-centre and iris-diameter label repeatability;
- estimated effect of coin/eye depth mismatch;
- pose, lens-position, lens-distortion, mirroring, crop, and camera-processing
  sensitivity;
- gaze-at-lens versus gaze-at-screen and near-to-distance-PD sensitivity;
- minimum usable iris/coin pixel size by device class;
- complete PD-equivalent error budget with detector error set to zero;
- recommended physically justified gates.

The report is a stop/go decision. If the oracle result misses the target, no
model is trained until the capture protocol, reference, or accuracy claim is
changed and retested.

## Layer 4: full-face context and crop placement

Full-face datasets test the parts surrounding the specialized eye/coin models:

- one-face detection and rejection of zero/multiple faces;
- eye and temple crop coverage across face proportions and head poses;
- crop stability under blur, lighting, expression, glasses, makeup, hair, and
  partial facial occlusion;
- pose/quality reason accuracy and subgroup failure rates;
- no-crash/no-false-completion behavior on still photographs that lack a coin;
- separate results by dataset source so a model cannot hide a domain failure.

General face landmarks or model-generated pseudo-labels are not scored as iris
or PD truth. Attributes are used for aggregate fairness auditing only and are
never produced as user-facing classifications.

## Layer 5: eye perception

Report at least:

- iris-centre error in camera pixels and PD-equivalent millimetres;
- full-ellipse/visible-mask error;
- jitter on a stationary face;
- invalid-frame and dropout rates;
- open/partial-blink/closed confusion matrix;
- false acceptance of blink frames, which must be zero in the release suite;
- results by participant, eyelid coverage, eye openness, iris colour, skin
  tone, device, resolution, blur, exposure, reflection, and glasses.

Normal eyelid coverage must not require a complete visible iris circle. Left
and right eyes are evaluated independently as well as together.

## Layer 6: coin perception and verification

Report at least:

- coin-present precision/recall and false calibrations;
- outer-centre and outer-diameter error in pixels, percent, and PD-equivalent mm;
- visible-rim localization and amodal ellipse error;
- uncertainty calibration: low-confidence cases must actually be less reliable;
- stationary diameter jitter and recovery after intentional movement;
- performance in occlusion bands and by one/two separated visible rim regions;
- results by every supported coin, specimen wear, grip, skin tone, device,
  distance, lighting, blur, tilt, and background distractor;
- explicit toonie outer-rim versus inner-ring failures;
- native-pixel residual and angular-support distributions.

Release negatives include empty scenes, jewellery, bottle caps, circular logos,
eyes without a coin, fingers without a coin, and a wrong coin type. The release
suite allows no completed false calibration; the report also states the
statistical confidence allowed by the number of tested negatives.

## Layer 7: temporal behavior and workflow

Recorded video tests cover:

- a normal blink pauses progress and never erases saved evidence;
- partial blinks do not become samples;
- left and right eyes can recover independently;
- progress advances only during valid active time;
- the top-right countdown/progress remains visible during every timed stage;
- model latency or dropped frames cannot pair stale coin and eye observations;
- a brief missed detection does not make the overlay jump to a fingertip;
- deliberate movement is followed without excessive display lag;
- measurement uses unsmoothed observations even when the overlay is filtered;
- each timeout produces the correct single user action and right-side details;
- cancellation, retry, camera interruption, and tab backgrounding are safe.

## Layer 8: end-to-end replay

Every consented test clip can be replayed deterministically without a camera.
The report records, by stage and reason:

- frames observed, processed, accepted, paused, and rejected;
- angular coin-rim evidence accumulated per view;
- accepted left/right eye samples;
- time spent waiting for each requirement;
- calibration estimate, uncertainty, and agreement across re-grips;
- final PD or the precise reason no result was produced;
- model, configuration, data, browser, and code versions.
- capture/inference/metric providers, actual camera track settings, transforms,
  and capability evidence.

A visual replay shows masks and outlines, but numeric evidence is authoritative.

## Layer 9: browser, performance, privacy, and scalability

Minimum browser matrix:

- desktop Chrome with WebAssembly;
- desktop Chrome with WebGPU where supported;
- Android Chrome with WebAssembly and optional WebGPU separately;
- iPhone Safari with WebAssembly;
- low-resolution webcam and high-resolution phone camera;
- mirrored and rotated streams, camera switching, changed resolution, digital
  stabilization/crop, autofocus/exposure transitions, and dropped frames;
- offline reload after assets are cached;
- permission denial, missing camera, model download failure, and interruption.

For each, save model size, initial load time, warmed inference time, effective
frame rate, main-thread long tasks, memory, and a five-minute heat/battery
observation. Camera, progress, cancel, and diagnostics must stay responsive.

The same replay fixtures run through WASM and accelerated inference providers.
Provider output contracts, reason codes, and acceptance decisions must match
within documented numeric tolerances. A new device adapter passes contract tests
before it can be selected by runtime capability detection.

A network test fails if production camera pixels or derived biometric crops are
sent anywhere. Model and WASM files are self-hosted with pinned hashes for the
release build.

## Layer 10: physical validation

The final study uses people and devices not used for tuning. It includes:

- repeated sessions without moving the rig;
- complete setup repeats with three new coin grips;
- distances spanning the supported range;
- every supported coin and multiple specimens where possible;
- phone and webcam classes;
- comparison with a pupillometer or other documented ground truth;
- repeatability, bias, 95th-percentile absolute error, subgroup results, and
  failures to complete.

The release report separates precision from accuracy. A stable but consistently
wrong result is a failure.

The report states exactly which people and devices were held out. With only the
owner and one other participant, results are prototype evidence and cannot be
generalized into a broad population accuracy claim. Brief later volunteers are
kept as new identities and never converted into neighboring train/test frames.

## Promotion gates

V2 can replace the experimental build only when all are true:

1. The oracle study proves the chosen browser protocol can fit the error budget.
2. The v2 dependency boundary contains no legacy detector imports.
3. Data provenance, consent, label, duplicate, and split checks pass.
4. Full-face ROI, pose, quality, and subgroup audits pass without treating face
   landmarks as iris/PD truth.
5. Python, ONNX, WebAssembly, and WebGPU outputs pass parity tolerances.
6. Eye-centre error meets its PD-equivalent allocation under normal eyelid
   coverage; blink frames are never accepted.
7. Coin diameter meets its PD-equivalent allocation under held-out fingertip
   occlusion for every supported coin.
8. No release-suite distractor completes a false calibration.
9. Cross-view/re-grip agreement catches depth, pose, gaze, optics, and wrong-rim
   failures.
10. Every timed stage has visible active-time progress and every failure has an
   actionable message in the correct layout area.
11. Capability-based selection and provider contract tests pass on every
    supported device path; unvalidated hardware receives no accuracy upgrade.
12. Supported browsers meet responsiveness, memory, and runtime budgets.
13. Production inference is local and the privacy network test passes.
14. Held-out physical accuracy supports the published claim. Otherwise the
    claim is lowered before release.
15. Model cards, dataset cards, licence matrix, research decision, and
    rollback/removal plan
    are reviewed.

There is no promotion gate based on “better than the old detector.” The old
detector is allowed to be worse, different, or completely nonfunctional because
it is historical evidence only.

## Running future tests with supplied data

After the tooling exists:

1. Copy original files to `ml/data/incoming/<random-session-id>/`.
2. Mark the session `local-only` or `public-sanitized`; use no personal names.
3. Run `v2:data:check` before extraction.
4. Produce sparse representative frames rather than thousands of neighboring
   near-duplicates.
5. Annotate in local CVAT and review the converted project schema.
6. Freeze participant/session splits before training.
7. Run oracle, model, ONNX, replay, and browser reports in that order.
8. Never place private media, raw exports, or checkpoints in Git.
