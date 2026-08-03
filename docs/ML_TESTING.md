# Superseded ML calibration testing and promotion gates

> **Historical only (superseded 2026-08-03).** This contract compares against
> and falls back to a detector that did not work in real use. Do not use its
> promotion gates for v2. Use [`REBUILD_TESTING.md`](REBUILD_TESTING.md).

**Status:** superseded historical contract. Commands below were never
implemented.

## Why this document exists

A model is not accepted because its outline looks good or its confidence is
high. It must improve reliable calibration while preserving measurement
accuracy, privacy, browser performance, and fallback behavior.

## Tests available today

Run the existing application baseline from the repository root:

```bash
npm install
npm run verify
```

For real camera instructions and diagnostic export, follow
[`TESTING.md`](TESTING.md). For physical accuracy, follow
[`../VALIDATION.md`](../VALIDATION.md).

## Planned ML command contract

These names define the intended operator experience. Add them to `package.json`
only when the corresponding implementation exists and has its own automated
test.

```bash
npm run ml:doctor          # verify Python, GPU, packages, paths, and model runtime
npm run ml:data:check      # schema, labels, ownership, duplicates, and split leakage
npm run ml:train           # train from a versioned config and dataset manifest
npm run ml:evaluate        # compare model, ONNX export, and current baseline
npm run ml:export          # create a candidate ONNX artifact and model card
npm run ml:browser         # benchmark the candidate in the browser harness
npm run verify:all         # application checks plus implemented ML checks
```

No command may upload data, start paid compute, or publish an artifact without
an explicit operator action.

## Running with provided data

When a participant supplies a video or image bundle:

1. Place it under `ml/data/incoming/<random-session-id>/`. Never use a person's
   name in a path or manifest.
2. Record consent separately from image labels. Mark the session `local-only`
   or `public-sanitized` before processing.
3. Run the collector to create constrained crops. Review every crop before any
   public upload.
4. Label locally, or upload only approved sanitized crops to the free public
   Roboflow project.
5. Export Roboflow versions as ZIP and store the export under the ignored local
   data tree.
6. Run `ml:data:check` before training. It must fail on malformed keypoints,
   unknown coins, missing provenance, duplicate leakage, or a participant split
   across train/test.
7. Train using a committed config and immutable dataset manifest.
8. Evaluate against the frozen local test set and baseline detector.
9. Export ONNX, compare its outputs with the Python model, then run browser
   benchmarks.
10. Promote a model to `public/models/` only with a reviewed model card and all
    gates below satisfied.

Until those scripts exist, supplied data should only be stored locally and used
for the manual baseline procedure in `docs/TESTING.md`.

## Dataset checks

The data validator must verify:

- only the five supported coin IDs are used;
- all eight rim points are ordered and inside the declared crop when present;
- visibility values are valid and occluded points still have intended geometry;
- the fitted label follows the outer toonie rim;
- negative samples contain no coin geometry;
- no exact or near-duplicate crosses a dataset split;
- participant and session IDs never cross train/test;
- public samples have explicit public-sanitized provenance;
- local-only paths never appear in generated public exports;
- generated augmentation preserves labels;
- train, validation, and final test manifests are immutable and checksummed.

## Model and export checks

- Training is reproducible from a pinned environment, config, seed, and manifest.
- Loss and metrics are reported separately for real, synthetic, occluded,
  unobstructed, toonie, other coins, and negative samples.
- Python and ONNX outputs agree within a documented numeric tolerance.
- The ONNX graph uses operations supported by the WebAssembly runtime.
- Model size, load time, inference time, memory, and failure behavior are saved
  in the model card.
- A candidate model cannot overwrite a promoted model automatically.

## Baseline-versus-hybrid evaluation

Run the baseline and hybrid on the same timestamped frames. Record:

- reference-present precision/recall;
- false locks on no-coin and circular-distractor scenes;
- centre and outer-diameter error against labels;
- diameter jitter on a stationary reference;
- recovery after deliberate coin movement;
- performance by occlusion amount, coin type, device, lighting, and participant;
- percentage of frames reaching temporary outline, stable lock, strict left
  sample, strict right sample, and completed calibration;
- dominant rejection reasons;
- final calibrated iris sizes and left/right agreement.

The baseline remains available in code and test fixtures during comparison.

## Browser matrix

At minimum, test:

- desktop Chrome with WebGPU when available;
- desktop Chrome forced to WebAssembly;
- Android Chrome using WebAssembly and any available acceleration;
- iPhone Safari using WebAssembly;
- slow/failure model loading;
- camera permission denial and camera interruption;
- fallback when the model is unavailable.

The model runs in a worker. The UI countdown, camera preview, diagnostics, and
cancel/retry controls must remain responsive.

## Promotion gates

A model can control automatic proposals only when all are true:

1. Existing `npm run verify` remains green.
2. Dataset and split-leakage checks are green.
3. ONNX parity and browser compatibility checks are green.
4. No-coin and distractor false-lock performance is no worse than baseline.
5. Outer-diameter accuracy and stationary jitter are no worse than baseline on
   every supported coin, with particular review of the toonie outer rim.
6. Occluded held-out completion improves without changing existing quality
   thresholds.
7. Model load or inference failure safely falls back to baseline/assisted mode.
8. No production image leaves the device.
9. Physical repeatability and ground-truth validation meet the existing targets.
10. The model card documents known weak groups and evidence, and the current
    plan is updated with the promotion decision.

If any gate fails, keep the model in shadow mode, add evidence to the decision
log, and fix data/model/refinement rather than widening measurement tolerances.
