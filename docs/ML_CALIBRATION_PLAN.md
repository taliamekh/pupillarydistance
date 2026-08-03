# Superseded hybrid ML calibration implementation plan

> **Historical only (superseded 2026-08-03).** This proposal incorrectly kept
> the failed detector as the active baseline/fallback and presumed that existing
> iris and deterministic calibration pieces should remain authoritative. Do not
> implement it. Use [`CURRENT_PLAN.md`](CURRENT_PLAN.md) and
> [`REBUILD_PLAN.md`](REBUILD_PLAN.md).

**Status:** superseded; retained to explain the earlier pivot

**Cost constraint:** no required paid service from collection through runtime

**Privacy constraint:** production inference stays on the user's device

## Historical objective

Make coin acquisition stable under realistic fingertip occlusion without
loosening measurement tolerances. The model helps locate the coin; strict
geometry remains the ruler.

Success means that held-out users can complete calibration more reliably while
coin diameter error, false locks, jitter, iris quality, pose quality, and final
physical PD accuracy are at least as good as the current baseline.

## Non-goals

- The model will not predict PD directly.
- It will not replace MediaPipe face/iris detection in this phase.
- It will not classify denomination; the user already selects the coin.
- It will not infer a measurement when real edge or quality evidence is absent.
- It will not use cloud inference or silently collect user images.
- It will not implement the native TrueDepth/ARCore path.

## Free technical stack

- **Data capture:** development-only local browser tool using existing camera,
  canvas, and MediaPipe code.
- **Optional public annotation:** free Roboflow Public keypoint project for only
  sanitized, consented, non-identifying images. Export every dataset version.
- **Private annotation fallback:** a small local annotation page for material
  that cannot be public and for independence from plan changes.
- **Training:** PyTorch on the local RTX 3060; no rented GPU.
- **Model:** small custom convolutional keypoint network initialized without
  third-party pretrained weights.
- **Export:** PyTorch ONNX exporter.
- **Browser runtime:** `onnxruntime-web`, using WebAssembly as the compatibility
  baseline and WebGPU only as an optional acceleration path.
- **Final artifact:** reviewed model in `public/models/`; intermediate runs stay
  ignored under `ml/`.

Using no pretrained weights avoids hidden weight/dataset licence uncertainty.
The project's own source images, synthetic composites, labels, training code,
and final model card will establish provenance.

## Data design

### Public/sanitized data allowed in Roboflow

- Photographs we own of the five supported coin types.
- Synthetic composites generated from owned assets.
- Tight coin-and-fingertip crops with no identifiable face and explicit consent
  for public release.
- Negative examples such as empty crops and circular distractions.

### Local-only data

- Original videos and full frames.
- Names, consent records, or participant contact information.
- Crops containing identifiable facial information without public consent.
- Private real-world validation videos and the untouched final test set.

### Labels

Each sample records:

- coin present/absent;
- selected coin ID;
- crop dimensions;
- coin centre;
- eight ordered outer-rim keypoints;
- per-keypoint visible/occluded/out-of-frame state;
- fitted outer ellipse used only as label geometry;
- capture session, participant pseudonym, device class, and quality tags;
- whether the sample is synthetic or real.

For toonies, every label follows the outside rim, never the inner ring.

### Splitting

Train, validation, and test splits are grouped by participant and capture
session. Neighboring frames from one video can never cross splits. A final
held-out set is frozen before model tuning.

## Planned model contract

Input:

- one constrained RGB crop beside an eye;
- fixed model resolution, initially evaluated at 192 or 256 pixels square.

Output:

- coin-presence probability;
- centre heatmap;
- eight outer-rim keypoint heatmaps;
- visibility confidence for each point;
- model version and expected preprocessing metadata.

The application converts keypoints to a conservative proposal. It does not use
the predicted outline as the final measurement.

## Planned production code boundaries

The existing `CalibrationSession` behavior is preserved while the large
calibration module is separated incrementally:

- `src/scale/referenceProposal.ts` — provider interface shared by baseline and
  ML proposal sources.
- `src/vision/coinModel.ts` — model loading, preprocessing, output decoding.
- `src/vision/coinModelWorker.ts` — background inference so the UI stays fluid.
- `src/scale/referenceGeometry.ts` — deterministic native-resolution refinement
  and independent plausibility checks.
- `src/scale/referenceTracker.ts` — temporal filtering and stable-lock state.
- `src/scale/coinCalibration.ts` — session orchestration and compatibility
  exports during migration.
- `public/models/coin-rim-v1.onnx` — only after review and promotion.

Training libraries never enter `src/` or the browser bundle. `ml/` never imports
production UI code except through deliberately shared, pure data definitions.

## Runtime pipeline

1. MediaPipe supplies a fresh face frame and eye/temple location.
2. The app creates a tightly constrained search crop.
3. The baseline detector and ML provider can both propose a reference.
4. In shadow mode, both are logged numerically but the baseline controls the UI.
5. Deterministic geometry searches native-resolution gradients around a
   proposal, anchors size to independent iris scale, and rejects weak evidence.
6. The tracker requires consistent detections across frames.
7. Existing blink, pose, distance, focus, exposure, iris-fit, human-range, and
   left/right agreement gates remain unchanged.
8. Assisted calibration remains available when automatic evidence is
   insufficient.

## Implementation phases and exit conditions

### Phase 0 — baseline freeze

- Save current synthetic checks and representative numeric diagnostic reports.
- Define the exact baseline metrics in `ML_TESTING.md`.
- Exit when the baseline can be reproduced from a clean checkout.

### Phase 1 — data tooling

- Implement local crop collection, pseudonymous manifests, consent tracking,
  duplicate/session grouping, and data validation.
- Create the optional public Roboflow keypoint skeleton and document export.
- Exit when a sample dataset round-trips without losing keypoint visibility.

### Phase 2 — synthetic generator and real labels

- Produce owned coin assets, controlled occlusions, blur, exposure, perspective,
  negative scenes, and exact generated labels.
- Label a varied real pilot and audit labels twice.
- Exit when dataset checks find no split leakage or invalid geometry.

### Phase 3 — local model

- Train, validate, export ONNX, and verify Python-versus-ONNX output parity.
- Produce a model card with data version, metrics, limitations, and licence.
- Exit only if held-out proposal accuracy justifies browser integration.

### Phase 4 — browser shadow mode

- Add ONNX Runtime Web, a worker, load/error states, model-version diagnostics,
  and baseline/ML side-by-side numeric comparison.
- Exit when desktop and phone browser performance and memory remain acceptable
  and ordinary calibration behavior is unchanged.

### Phase 5 — hybrid candidate

- Allow ML proposals to feed the same deterministic refinement and gates.
- Keep a feature switch and automatic baseline/assisted fallback.
- Exit only after every promotion gate in `ML_TESTING.md` passes.

### Phase 6 — physical validation

- Run repeatability and ground-truth procedures from `VALIDATION.md` across
  people, devices, distances, lighting, grip, and supported coin types.
- Promote only after evidence supports the product target. Otherwise retain the
  baseline and iterate without weakening gates.

## What is needed from the project owner

- Supported physical coins, preferably more than one condition of each type.
- Short, consented clips from varied volunteers and devices.
- A decision for every contribution: public sanitized use or local-only use.
- Ground-truth PD measurements from a trustworthy optician/pupillometer for the
  final accuracy study.
- Help performing repeated real-camera tests on desktop and phones.
- Honest reports when guidance is confusing or calibration fails, including the
  app's numeric diagnostic report.

No participant should be promised that their image is private if it is destined
for a free public Roboflow project. When permission is uncertain, keep it local.

## Major risks and mitigations

| Risk | Prevention or response |
|---|---|
| Public dataset exposes a person | Crop before upload, require explicit public consent, and keep ambiguous samples local. |
| Model memorizes people/video backgrounds | Split by participant/session, deduplicate frames, and keep an untouched test set. |
| Synthetic data looks unlike real cameras | Use synthetic data for geometry, then evaluate and tune on diverse real held-out captures. |
| Model follows the toonie inner ring | Label only the outer rim, include hard examples, and retain independent size/gradient checks. |
| Hidden rim is confidently hallucinated | Treat ML as a proposal; require real separated arc evidence and geometric agreement. |
| Outline becomes oversized again | Never reward maximum diameter or feed a prediction back into its own allowed scale band. |
| Phone becomes slow or hot | Small crop/model, worker inference, frame throttling, WASM baseline, optional WebGPU, benchmark gates. |
| Model fails to load | Baseline detector and assisted flow remain functional. |
| Accuracy appears better only on training data | Frozen grouped test set plus physical ground truth. |
| A free service changes terms | Export Roboflow versions regularly; local tools, training, data, and runtime remain authoritative. |
| New code destabilizes current calibration | Interface boundary, shadow mode, feature switch, baseline regression suite, incremental refactor. |
