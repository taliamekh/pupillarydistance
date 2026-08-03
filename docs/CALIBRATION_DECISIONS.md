# Calibration detector decisions

This is the durable record of what we tried, what failed, and what the live
coin calibration is allowed to use. Read it before changing coin detection.

## 2026-08-03 full rebuild decision - proposed plan awaiting approval

Real testing established that the implemented calibration is not a trustworthy
baseline. The earlier hybrid plan still allowed the failed detector to control
the UI, act as fallback, and supply existing deterministic refinement. That is
now superseded.

The current decision is:

1. build an isolated v2 path and forbid imports from the legacy coin/iris
   detectors;
2. treat legacy output as historical replay data only, never as a user fallback
   or release comparison target;
3. run an oracle study with hand-marked coin/eye truth before training to prove
   the physical capture method can fit the error budget;
4. redesign both coin and iris perception using separate amodal
   segmentation/ellipse models plus visible-region and occlusion evidence;
5. write a new original-resolution occlusion-aware verifier and multi-capture
   calibration flow rather than wrapping the old connected-arc logic;
6. rebuild blink behavior, active-time progress, messages, diagnostics, and
   state transitions as explicit tested contracts;
7. validate against manual labels and physical ground truth, not "better than
   legacy."

See [`REBUILD_PLAN.md`](REBUILD_PLAN.md),
[`REBUILD_TESTING.md`](REBUILD_TESTING.md), and
[`RESEARCH_NOTES.md`](RESEARCH_NOTES.md). The method history below remains
important because v2 must not silently recreate the same geometric failures.

## 2026-08-03 earlier strategic pivot — superseded target

The connected rim-arc method below remains the implemented automatic baseline,
but it is no longer the intended final acquisition design. Field diagnostics
showed that detector and iris/quality failures are intertwined, and repeated
hand-written partial-circle variants produced unstable or oversized outlines.

The superseded target was:

1. a small locally trained keypoint model proposes coin presence, centre, outer
   rim, and fingertip occlusion inside a face-constrained crop;
2. the existing independent iris-size band and native-resolution connected arc
   evidence refine and validate the proposal;
3. strict pose, blink, focus, exposure, iris, human-range, temporal, and
   left/right agreement gates remain unchanged;
4. the baseline and ML proposal run side by side in shadow mode until the model
   passes [`ML_TESTING.md`](ML_TESTING.md);
5. assisted calibration remains the fallback.

This pivot does **not** rehabilitate partial free-ellipse fitting, largest-pair
self-expansion, or any other rejected method below. ML is a constrained
proposal source, not permission to invent hidden geometry or weaken a gate.

## Physical constraints

- A person must hold the coin, so one or two fingertip areas will cover its rim.
- The app may only assume two separated, approximately opposed rim sections.
- The reference must stay beside the eye so the iris and coin share image scale.
- A normal blink must pause collection without losing samples or consuming the
  active countdown.
- A partial outline must never be drawn as a freely changing ellipse. A warped
  outline destroys user trust and indicates an unstable size estimate.

## Methods tried

| Method | Result | Decision |
|---|---|---|
| OpenCV Hough circle alone | Finds plausible coin centres, including some partial rims, but its downscaled radius is too coarse for final calibration. | Keep only as the first-stage centre/radius proposal. |
| Full-rim radial least-squares ellipse | Accurate on unobstructed synthetic coins. Fingertips replace rim points and cause rejection or bias. | Do not use for real partial coins. Retained only for controlled full-rim tests. |
| RANSAC-style free ellipse from partial arcs | Rejected obvious fingertip outliers and passed synthetic occlusion, but the live outline warped because short arcs do not constrain five ellipse parameters strongly enough. Lowering the roundness threshold did not fix this geometry problem. | Removed from the live calibration path. Do not re-enable or retune it. |
| Opposed-edge diameter clusters | Measured pairs of edge hits across a proposed centre. In live use, the scoring favored the largest pair, only required a few nearby angles, and then reused its own oversized result as the next search size. The outline could therefore grow beyond the coin. | Removed from the live path. Keep its tests as a record, but do not restore it without solving the largest-pair and self-expansion failures. |
| Connected rim-arc support | Samples 120 directions, keeps edge pixels whose gradient points toward the proposed centre, and accepts only long connected runs of compatible outer-rim evidence. Size stays anchored to the independent iris estimate. | Current automatic method. |
| Assisted opposite-edge photos | Freezes a good face frame and asks the user to mark two outside coin edges. The marks snap locally to the nearest strong rim edge. Three accepted pictures are combined. | Current fallback when automatic detection cannot get enough trustworthy rim evidence. |
| Temporal low-pass on coin centre/diameter | Prevents a different visible fingertip boundary from moving the displayed lock on one frame while still following deliberate movement over several frames. | Required after automatic arc measurement. |

## Current implemented legacy pipeline

1. Use iris scale to establish the expected coin radius and a plausible search
   band. This independent estimate remains the anchor on every refinement pass.
2. Use OpenCV Hough Gradient only to propose candidate centres and coarse radii.
3. Reject candidates that are not beside the landmarked face at eye height.
4. Around each candidate, sample 120 directions and collect native-resolution
   gradient hits. Keep only hits whose edge normal points approximately toward
   the candidate centre, which suppresses fingers and unrelated room edges.
5. Group neighboring directions into connected rim arcs. Require at least 135
   degrees of combined supported rim, or 170 degrees for a lone arc. Two or more
   separate rim sections can therefore survive fingertip occlusion without
   pretending that two isolated points define a circle.
6. Robustly fit radius plus small centre and mild-tilt terms to those supported
   arcs. Do not reward a larger diameter, and do not feed a prior fitted diameter
   back in as the allowed scale for the next pass.
7. Smooth centre and diameter while tracking. Require consecutive stable
   detections before saving calibration samples; a blink pauses collection and
   does not erase completed samples.
8. If automatic evidence remains insufficient, let the user mark two opposite
   outside edges on three frozen, quality-gated pictures. Snap each mark only a
   short distance to a nearby gradient, validate against the independent iris
   scale, and combine the three ratios robustly.
9. Render the conservative fitted outline. Never infer a free five-parameter
   ellipse from short partial arcs.

## Why this method

Research on partial circular arcs reports that short-arc radius fitting has
large dispersion, while centre-constrained methods improve stability. Research
on occluded circles also shows that ordinary statistical fits are biased by
occlusion boundaries. The current automatic method therefore needs substantial
connected angular support and keeps scale anchored independently. When the
camera cannot supply that evidence, the assisted path asks the person for the
missing correspondence instead of inventing a larger circle.

- Circle-arc comparison: https://doi.org/10.1088/1757-899X/1193/1/012073
- Occluded circle fitting: https://doi.org/10.1016/j.patcog.2007.08.011
- OpenCV Hough Gradient: https://docs.opencv.org/4.7.0/d4/d70/tutorial_hough_circle.html

## Regression requirements

Before changing this path, keep all of these passing:

- unobstructed coin diameter and centre;
- bimetallic toonie outer rim, not its inner ring;
- two fingertip-sized occlusions;
- larger, tempting background arcs do not pull the result beyond the coin;
- short oversized arcs are rejected when no coin rim is present;
- mild perspective tilt preserves the major-axis diameter;
- changed fingertip positions do not change diameter materially;
- tracking follows a deliberately moved coin over several frames;
- featureless and coin-free images are rejected;
- blink pause does not consume calibration time;
- the full `npm run verify` command.

Synthetic tests establish algorithm behavior, not real-world accuracy. Physical
validation still requires repeated captures against a ruler/pupillometer and
multiple cameras, distances, skin tones, lighting conditions, and coin grips.
