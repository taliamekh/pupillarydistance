# Camera debug log

Running log of field failures, what was tried, and what actually fixed them —
so future sessions don't re-walk dead ends.

## 2026-08-03 - scale the rebuild for a solo owner and varied devices

**Constraint learned:** the project owner can provide repeated personal tests,
one reliably available second person, and only occasional brief volunteers. The
plan can no longer assume a private 5–10-person pilot before development.

**Data response:** use five distinct sources: licence-approved diverse full
faces for ROI/pose/quality audits, precise public eye data for anatomy, local
coin/hand data, synthetic combined scenes, and limited real end-to-end video.
Reserve the second person and brief volunteers as held-out identities. Do not
pretend augmented frames of one person create population diversity, and keep
accuracy claims experimental while independent evidence is small.

**Measurement response:** the oracle study now covers distance/convergence,
gaze target, coin/eye depth, lens/crop/mirroring behavior, minimum useful pixel
size, optical-versus-visual-axis convention, and monocular PD—not only whether
the coin and iris can be marked.

**Scalability response:** v2 uses capture, inference, metric-evidence,
capability-profile, and workflow-policy contracts. Browser WASM, browser WebGPU,
native ARKit, exploratory ARCore, replay, and future hardware satisfy the same
versioned evidence contracts. Device names and user-agent strings cannot enter
core PD geometry or grant an accuracy class.

**Licence/privacy response:** every dataset records training, redistribution,
modification, commercial-use, and derived-artifact rights. Full-face attributes
are used only for aggregate failure auditing. Private biometric media stays
outside Git and public Roboflow workspaces.

## 2026-08-03 - replace hybrid patch plan with a full v2 rebuild

**Correction:** the prior plan still called the non-working detector a baseline,
left it in control during shadow mode, and planned to feed ML proposals into
existing deterministic calibration. That was inconsistent with field evidence
and with the project owner's statement that calibration does not work at all.

**New plan:** quarantine legacy output as developer replay only. Build an
isolated v2 system for eye perception, coin perception, native-pixel
verification, tracking, workflow, progress, guidance, diagnostics, and physical
validation. No old detector may approve, reject, or calculate a v2 result.

**Research consequence:** published EllSeg/CondSeg work supports representing a
complete iris separately from the region visible through the eyelids. The same
amodal/visible separation is a better starting point for fingertip-covered
coins than ordered keypoints alone. ONNX Runtime Web supports local WASM/WebGPU
inference; local CVAT is a better canonical tool for private masks/ellipses than
a public Roboflow workspace.

**Feasibility consequence:** under perspective projection, coin/eye depth
mismatch directly changes image scale. Before training, manually labelled
"oracle" footage must prove that natural coin grips and re-grips can fit the PD
error budget. If perfect labels fail, change the protocol/reference/claim rather
than training a model to hide the limitation.

**Device correction:** ordinary browsers cannot be planned around TrueDepth or
ARCore data; the W3C browser depth-stream draft was discontinued. Native iOS
ARKit exposes eye transforms and deserves a separate later proof of concept.
ARCore provides metric face geometry but requires separate eye-centre accuracy
research.

## 2026-08-03 — earlier hybrid ML pivot (superseded)

**Decision:** stop treating another hand-written partial-circle detector as the
default next fix. Preserve the connected rim-arc detector as a reproducible
baseline, then build a small local keypoint model that proposes coin centre and
outer-rim geometry under fingertip occlusion. Deterministic native-resolution
edge evidence and every existing quality gate remain responsible for accepting
or rejecting samples.

**Why:** the detector history already includes a warped partial free ellipse and
an oversized self-expanding opposite-edge method. The useful field diagnostic
also showed that the reference was seen and stably locked far more often than
strict paired iris samples were saved, so a coin-only confidence threshold is
not an honest complete fix.

**Cost/privacy decision:** use the local RTX 3060 for final PyTorch training and
export a self-contained ONNX model for browser execution. Roboflow Public is
optional for sanitized, consented, non-identifying annotation and dataset
versioning only. Raw videos, full faces, private validation data, final training,
and production inference stay local.

**Repository decision:** `docs/CURRENT_PLAN.md` is now the canonical short
truth; `docs/ML_CALIBRATION_PLAN.md` and `docs/ML_TESTING.md` define the build
and promotion gates. `ml/` is isolated and private artifacts are ignored.
Older specifications are historical where they conflict with the current plan.

## 2026-08-03 — require an explicit supported coin choice

Calibration setup now starts with no coin selected and disables the camera
button until the tester chooses a reference. The visible choices are limited to
Canadian toonie, loonie, and quarter, plus U.S. quarter and nickel. European
coins and bank/ID cards were removed from the supported-reference list. Setup,
welcome, and Settings explicitly state that only the listed Canadian and U.S.
coins work. This prevents silently measuring against the wrong physical size.

## 2026-08-03 — diagnostic report: strict frames discarded in pairs

**Field data supplied by the tester:** the useful run analyzed 262 fresh face
frames, saw the reference in 208, reached a stable reference lock in 154, and
saved 13 complete paired-eye samples. It then failed because the strict minimum
was 15. In the last 120 diagnostic events, 61 reported that at least one iris
was not natively refined. The earlier interface made it impossible to tell
which eye was responsible.

**Important conclusion:** the reference detector was not the main failure in
this run. Lowering the 15-sample requirement or widening the ±2° pose gate
would make completion easier by accepting less evidence; that approach was
explicitly rejected.

**Fix:** automatic calibration now evaluates and saves left- and right-eye
ratios independently. The coin must still be freshly detected and stable, and
the original pose, distance, blink, focus, exposure, refined-edge, and fit-
residual limits remain unchanged. A poor right iris can no longer erase a
strictly valid left-eye ratio from the same frame (and vice versa). Each eye
still needs 15 robust inliers, each result must remain in the human iris range,
and the final left/right calibrations must agree within the original 8% limit.
Diagnostics now report separate L/R sample counts and raw iris pixel diameters.
If both eyes are within five strict samples of the 15-sample minimum when the
normal collection window ends, the visible SAVE timer adds one clearly labeled
10-second recovery window instead of throwing away an almost-complete run.
No gate or minimum is relaxed.

**Layout fix:** on desktop widths with spare room, the diagnostic card is fixed
in a right-side rail rather than over the camera. On narrow screens it starts
collapsed so it cannot cover the preview unless the user opens it.

## 2026-08-03 — outlines visible but no reference samples saved

**Field report:** eyes and coin appeared detected, but the saved-reference
counter remained at zero and the interface did not explain why.

**Found:** the UI labeled any temporary detector result as “Coin detected ✓.”
The sampling code actually required three stable coin checks, acceptable coin
angle, both native iris refinements, all pose/distance/focus/light gates, and a
new face-inference frame at the same time. Those distinctions existed only in
code, so a correctly rejected frame looked like a broken collector.

**Fix:** calibration progress now has explicit `missing`, `stabilizing`, and
`locked` reference states. An always-available checklist reports every gate,
including measured values and required limits. The saved-reference row states
that all checks must pass together. Up to six recent runs are recorded locally
as privacy-safe numeric diagnostics: frame counts, outline/lock/sample counts,
blocker frequencies, and rounded quality metrics. Pixels and landmarks are
never stored. A one-click report can be pasted back into the development chat
before changing any threshold.

## 2026-08-02 — unstable toonie and narrow-eye field report

**Symptoms:** a toonie outline appeared for only a moment; iris markers
flickered and ordinary eyelid coverage forced the user to stare unnaturally
wide.

**Causes and fixes:**

1. A toonie's high-contrast inner bimetal ring could win Hough detection. The
   Hough result now locates only the centre; native refinement is anchored to
   the expected 28 mm outer rim. Sensitivity was improved without removing the
   residual and flatness safety checks.
2. Coin detection now tracks from the previous valid centre and retains the
   visible outline briefly through glare/weak frames instead of flashing off.
3. Iris refinement no longer fits a complete five-parameter ellipse. It uses
   paired left/right limbus chords across the visible eye opening, so normal
   upper/lower eyelid coverage is supported.
4. The fixed blink threshold was too strict for naturally narrow open eyes. It
   was reduced from 0.21 to 0.16 while real blink fixtures still fail.
5. Iris marker colour now means the iris itself fitted successfully; pose,
   lighting, distance, and stillness remain separate guidance signals.
6. Slow-device freshness windows were widened, and calibration now prevents
   the same processed eye frame from being counted more than once.

**Verification:** synthetic coverage now includes a bimetallic toonie outer
rim, toonie tracking after movement, and an iris with about 56% of its circle
hidden by eyelids. Full unit, OpenCV, typecheck, and production-build checks
pass. The iris fit version was bumped to 2, so old calibrations are invalidated
and must be captured again.

## 2026-07-07 — first field report (calibrate screen, desktop Chrome)

**Symptom:** blank camera-error panel over "OpenCV.js failed to load"; camera
permission granted and indicator on.

**Found & fixed (commits a5bb1cf, 5b3cc29):**
1. `docs.opencv.org/4.10.0/opencv.js` is a 404 → vendored the official 4.x
   build at `public/vendor/opencv.js`, self-first loader with fallback.
2. CSP blocked OpenCV's embind `new Function` during wasm init (EvalError at
   `createNamedFunction`, trapped via window.onerror — page CSP does NOT apply
   to devtools/CDP eval, so probes must run in-page) → added `'unsafe-eval'`.
3. Start/stop navigation races could surface stale/blank camera errors →
   generation guards in adapter + orchestrator, fallback error text.
4. Emscripten module is a SELF-REFERENTIAL thenable (`m.then(cb)` → cb(m),
   `m === factory` even after ready). `await`/`resolve(m)` = infinite thenable
   assimilation: 100% CPU, all timers starved, page frozen. Sever `then`
   before resolving. (This also froze the preview browser and made vitest
   worker pools look "pathologically slow" — same loop.)
5. Official opencv.js build does not export `cornerSubPix` → card corners
   re-detected at native res instead.

**Verified:** `npm run test:cv` 12/12 (coin 183.38 px vs 183.4 true); browser
fake-camera flow reaches live coaching; rapid back/forward navigation clean.

## 2026-07-09 — second field report (calibrate screen, desktop Chrome)

**Symptom:** camera-error panel again, error text INVISIBLE despite the
fallback-text fix; behind it the calib panel shows "Loading the measurement
toolkit…" AND "Calibration didn't stick" simultaneously; starting-note text
bleeds through the error overlay. User confirms new code is being served
(new "face model" first-run copy visible).

**Live debugging (this session, real Chrome + real webcam) — found three
things, two of them my own earlier theories being wrong:**

1. ~~Stale dev server theory~~ — WRONG. My staleness probe regexed the raw TS
   (`= undefined`) against the vite-transformed module (`= void 0`). The
   server was serving current code all along. *Lesson: probe served code with
   tokens that survive transforms, and re-verify a "smoking gun" with a
   second independent probe before acting.*

2. **`[hidden]` attribute defeated by author CSS (the phantom error panel).**
   `.stage-error`, `.calib-fail`, `.stage-starting`, `.countdown`, `.ring`,
   `.chip-row`, `.calib-panel` all set `display: flex`, which overrides the
   UA's `[hidden] { display: none }`. Every "hidden" camera panel was ALWAYS
   visible, stacked — the opaque error panel covered the live video, looking
   exactly like a camera failure (both field screenshots). Fix: global
   `[hidden] { display: none !important; }`. *Lesson: verification checked
   `el.hidden` (the property — true) instead of computed visibility; assert
   `getComputedStyle(el).display === "none"` or take working screenshots.*

3. **`requestAnimationFrame`-scheduled camera start never runs in
   hidden/occluded tabs.** The measure screen kicked `orch.startCamera` via
   rAF; Chrome suspends rAF when `document.visibilityState === "hidden"`,
   and Windows Chrome marks fully-occluded windows hidden. Trace proved
   getUserMedia was NEVER CALLED (all direct console calls succeeded
   instantly — which had earlier mis-suggested a "USB driver cold-start
   hang"). Fix: `queueMicrotask` instead of rAF. Also kept a
   timeout+retry+late-release net around getUserMedia (defense in depth;
   NotAllowedError stops the chain so users aren't re-prompted).

**End-to-end verification in the user's Chrome (occluded tab!):** real
UI clicks → camera acquired 1920×1080 @ ~4.8 s → OpenCV init 1.5 s →
calibration session "searching" with correct coaching; 69/69 unit tests,
12/12 CV integration checks, clean build. Frame processing while occluded is
intentionally paused (rVFC) and the room was dark — face tracking itself was
verified live via MediaPipe graph logs and resumes when the tab is visible.

**Still open / environment notes:**
- CDP screenshots (`Page.captureScreenshot`) frequently time out on this
  machine (both the preview tool and claude-in-chrome) — verify via state
  probes + computed styles instead.
- OneDrive: watch for it; no staleness actually observed this session.

## 2026-08-02 — calibration progress and unstable locks

**Field report:** the toonie outline flashed briefly, calibration appeared to
do nothing after selecting the coin, and the iris markers jittered or locked
onto partly closed eyelids.

**Found and fixed:**

1. Calibration had no acquisition deadline and could wait forever before its
   first valid sample. Its 20-second collection window could also run forever
   when fewer than 15 samples were captured. It now shows a top-right 30-second
   search timer, then a 20-second collection timer, and always ends with either
   a calibration or a specific retry message.
2. A hidden eight-second rule silently relaxed the refined-iris requirement.
   Removed it; calibration quality no longer changes without telling the user.
3. Chrome reproduced false coin samples with no coin in view. Coin candidates
   must now be correctly sized, beside the landmarked face at eye height, and
   stable for three consecutive detector passes before any sample is saved.
4. Added a One Euro adaptive filter to iris centre and diameter tracking. It
   strongly damps still-frame noise but responds faster during real movement.
   Closed-eye and poor-fit frames reset the lock instead of dragging it onto an
   eyelid. MediaPipe's single-face tracking confidence was also raised.
5. Turquoise iris markers now require an open-eye check, so a good-looking
   ellipse fit on a closed lid is never displayed as a valid iris lock.

**Verified:** Chrome visibly counted down from 30 seconds, saved zero samples
with no coin present, and stopped with “No coin lock after 30 seconds.” The
full `npm run verify` suite passed (77 unit tests, 17 CV checks, strict
typecheck, and production build).

## 2026-08-02 — blinking and fingertip-covered coin rims

**Field report:** calibration still failed because a normal blink interrupted
the run, while requiring an unobstructed coin rim was physically unrealistic
when fingertips must hold the coin.

**Found and fixed:**

1. Blink frames were rejected, but the calibration deadline kept running and
   half-open recovery frames could immediately re-enter the pipeline. Blinking
   now freezes the active countdown, preserves prior samples and reference
   tracking, and requires two clean open-eye frames before resuming. Chrome
   shows `PAUSED` instead of an apparently stuck countdown.
2. The coin fitter previously sent all radial edge points into one least-
   squares ellipse, so fingertip boundaries could bias or break the result.
   It now uses deterministic RANSAC-style fitting: five visible rim points
   propose an ellipse, all points vote, fingertip edges become outliers, and
   the final ellipse must contain at least 14 points spanning 135 degrees.
3. Chrome found a real, partially covered toonie but rejected its projected
   roundness at the old 0.85 threshold. The limit is now 0.72 because the
   ellipse major axis supplies the tilt-stable diameter; centre, size,
   residual, arc coverage, and three-frame consistency checks remain active.

**Synthetic verification:** a toonie with two fingertip-sized occlusions was
detected and measured at 180.22 px versus 180 px true diameter. The blink clock
tests confirm paused time is not consumed.

## 2026-08-03 — partial ellipse warped around the toonie

**Field report:** the partial-rim outline visibly changed shape and no usable
reference measurement completed.

**Root cause:** RANSAC removed some bad fingertip points, but the remaining
short arcs still did not constrain a five-parameter ellipse. The fit could
mathematically satisfy those points with different centres and axis lengths on
successive frames. This was a method failure, not a threshold problem. The
earlier roundness relaxation could not solve it.

**Replacement:** live calibration no longer calls the partial free-ellipse
fitter. Hough Gradient provides only a coarse centre/radius proposal. Native-
resolution paired rays then make direct edge-to-edge diameter observations.
Three nearby axes must agree; multiple peaks per ray preserve the true outside
rim when a fingertip boundary is stronger. Centre constraints are solved with
a prior toward the Hough centre, and tracked centre/diameter changes are
low-pass filtered. The overlay is always a circle and therefore cannot warp.

**Verification:** unobstructed diameter 183.38 px vs 183.4; bimetallic outer
rim 180.06 px vs 180; two-fingertip scene 180.00 px vs 180; moved coin tracking
converged to (743.5, 317.3) vs (744, 317); coin-free scene rejected. Five
dedicated opposed-edge tests cover offset seeds, occlusion, changed grip,
moderate projection, and featureless rejection. See
`docs/CALIBRATION_DECISIONS.md` before making further detector changes.
