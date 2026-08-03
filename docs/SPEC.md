# Pupillary Distance (PD) Measurement Web App — Build Specification

> **Historical product/geometry specification.** This is the research plan the
> initial implementation was built against. The calibration strategy has since
> pivoted to an isolated v2 rebuild. Read
> [`CURRENT_PLAN.md`](CURRENT_PLAN.md) and
> [`REBUILD_PLAN.md`](REBUILD_PLAN.md) before using this document
> for new calibration work. It remains useful for product intent and PD
> geometry where it does not conflict with the current plan.

**For: Claude Code (one-shot build)**
**Author of spec: research + planning phase (do not re-scope; build to this spec).**
---
## 0. How to use this document
You are Claude Code. Build the entire application described below in one pass. Every architectural
and product decision has already been made — do not ask clarifying questions, do not descope. If
something is ambiguous, pick the option that best serves **accuracy** and **cross-device
scalability**, and leave a `// TODO(scale):` comment.
Before writing UI, read your `frontend-design` skill. Produce a **runnable** app plus a `README.md`
with run + deploy steps. Commit in logical chunks.
---
## 1. Mission
A browser-based tool that measures a user's **pupillary distance to ~0.5–1.0 mm**, works on **iPhone
(Chrome/Safari) and desktop webcam (Chrome-first)**, runs **100% client-side** (no image ever leaves
the device — this is a privacy feature, state it in the UI), and is architected so that
**higher-accuracy device-specific paths (iOS App Clip depth, Android native, other phone brands) can
be added later without restructuring.**
### Accuracy targets (acceptance criteria)
- Phone, good conditions, coin-calibrated: **≤ 0.7 mm** typical error vs a corneal-reflex pupillometer.
- Desktop webcam, coin-calibrated: **≤ 1.0 mm** (resolution-limited).
- The app **must reject** captures it can't trust (bad light / head turned / too far / blinking /
  blurry) rather than reporting a shaky number.
- Every result ships with an **honest confidence interval** and the method used.
### Context (for tone/UX, not medical claims)
- Glasses tolerance (ANSI Z80.1) is ±2.5 mm; a pupillometer is ~±0.5 mm; a manual ruler is ±1–2 mm
  with large outliers. Our tool should beat a ruler and approach a pupillometer.
- Flag "see an optician for prism or strong progressive prescriptions." . this application is so people do not need to pay extra just to buy glasses with correct pupilary distance, no other use case.
---
## 2. Tech stack
- **Build:** Vite + TypeScript. Single-page app. No heavy framework (keep it lean; vanilla TS modules
  + small render layer is fine). Tailwind for styling is acceptable.
- **Face/iris landmarks:** MediaPipe Tasks Vision `FaceLandmarker` (`@mediapipe/tasks-vision`), WASM,
  running on the live video stream. **Enable iris refinement** so you get the refined 478-landmark
  mesh (468 face + 10 iris). Load the model from the official CDN/wasm bundle.
- **Coin detection + optional undistortion:** OpenCV.js (used only during calibration and for optional
  per-device undistort; lazy-load it so it doesn't bloat first paint).
- **Camera:** `navigator.mediaDevices.getUserMedia` with `facingMode:"user"`, request **max
  resolution** via `getUserMedia({ video: { width:{ideal:3840}, height:{ideal:2160} } })` then read
  back actual track settings. On Chrome, feature-detect and use **torch** (`applyConstraints({
  advanced:[{torch:true}] })`) and continuous focus if available.
- **Deploy:** static build → Vercel (preferred; user has it connected) or GitHub Pages. Must be HTTPS
  (camera requires secure context).
- **No backend. No localStorage for images. Persist only the small calibration record** (see §6) in
  `localStorage` (JSON, a few numbers) or IndexedDB.
---
## 3. Architecture — the layered design (build exactly these seams)
The whole point: the **core engine is device-agnostic**. Hardware specifics live behind interfaces so
new devices/brands/sensors plug in later. Implement these as real TypeScript interfaces.
```
┌─────────────────────────────────────────────────────────────┐
│  UI LAYER  (screens, camera view, face outline, guidance)    │
├─────────────────────────────────────────────────────────────┤
│  ORCHESTRATOR  (runs the pipeline, manages state machine)    │
├───────────────┬───────────────────────┬─────────────────────┤
│ CAPTURE        │ SCALE PROVIDERS        │ CORE ENGINE          │
│ ADAPTERS       │ (px → mm)              │ (device-agnostic)    │
│ (frames+meta)  │                        │                      │
│                │ • IrisScaleProvider    │ • PD math            │
│ • WebRGBAdapter│ • CoinCalibration      │ • roll correction    │
│   (v1, all     │ • CardCalibration      │ • distance estimate  │
│    devices)    │ • DepthScaleProvider   │ • convergence corr.  │
│ • iOSAppClip   │   (stub, later)        │ • monocular split    │
│   DepthAdapter │                        │ • quality gates      │
│   (stub)       │                        │ • frame aggregation  │
│ • AndroidNative│                        │ • confidence model   │
│   Adapter(stub)│                        │                      │
├───────────────┴───────────────────────┴─────────────────────┤
│  CAPABILITY DETECTION  +  DEVICE-PROFILE REGISTRY            │
│  (runtime: pick best method, load per-device params)         │
└─────────────────────────────────────────────────────────────┘
```
### 3.1 Interfaces (implement these)
```ts
// A single processed frame handed to the engine. Source-agnostic.
interface VisionFrame {
  timestampMs: number;
  imageWidthPx: number;
  imageHeightPx: number;
  landmarks: FaceLandmarks;          // 478-pt mesh, normalized + pixel coords
  headPose: { yawDeg: number; pitchDeg: number; rollDeg: number };
  irisLeftPx:  IrisEllipse;          // fitted ellipse (center, majorAxisPx, minorAxisPx, angle)
  irisRightPx: IrisEllipse;
  quality: FrameQuality;             // see §5.5
  depthMeta?: DepthMeta;             // present only if a depth-capable adapter provided it (later)
}
interface CaptureAdapter {
  id: string;                        // "web-rgb" | "ios-appclip-depth" | "android-native"
  isAvailable(): Promise<boolean>;
  capabilities(): CaptureCapabilities; // resolution, torch, focus, hasDepth, fps
  start(videoEl: HTMLVideoElement, onFrame: (f: VisionFrame) => void): Promise<void>;
  stop(): void;
}
interface ScaleProvider {
  id: string;                        // "iris" | "coin" | "card" | "depth"
  // returns millimetres-per-pixel at the eye plane for THIS frame, plus a confidence 0..1
  getScale(frame: VisionFrame, ctx: ScaleContext): { mmPerPx: number; confidence: number } | null;
  requiresCalibration: boolean;
}
interface DeviceProfile {
  match: (ua: string, model?: string) => boolean;
  focalLengthPx?: (resolution: {w:number;h:number}) => number; // if known
  horizontalFovDeg?: number;         // fallback for focal estimate
  distortion?: number[];             // [k1,k2,p1,p2,k3] optional undistort
  eyeRotationCenterMm?: number;      // d for convergence, default 12
  accuracyClass: "high" | "medium" | "unknown";
}
```
### 3.2 Method-selection rule (runtime)
On load: detect adapter availability + capabilities + match a device profile. Then:
1. If a **depth adapter** is available (future App Clip / Android) → use `DepthScaleProvider`
   (no scale assumption, best accuracy).
2. Else if the user has a **stored personal iris_mm** (from a prior coin calibration) →
   `IrisScaleProvider` object-free.
3. Else → prompt **CoinCalibration** (or CardCalibration) once, store iris_mm, then fall to (2).
4. **Unknown device with no profile → still works** via WebRGBAdapter + IrisScaleProvider with a
   default FOV; just report lower confidence. **This is the non-negotiable universal fallback.**
---
## 4. Why this hits the accuracy target (error budget you must respect)
| Error source | Handling in this build | Residual |
|---|---|---|
| Iris-size population variance (~±0.5 mm ⇒ up to ~2.5 mm) | **Coin calibration measures the user's real iris_mm** → assumption removed | ~0 (bounded by calibration quality) |
| Convergence (eyes rotate inward, −3 mm @ 40 cm) | **Geometric correction** using estimated distance D (§5.4) | < 0.3 mm |
| Head yaw/pitch | **Quality gate**: reject frames beyond ±2° | ~0 (rejected) |
| Head roll | Measure along true inter-ocular axis (§5.3) | ~0 |
| Motion blur | Stable-rig UX + **blur gate** (variance of Laplacian) | ~0 (rejected) |
| Lens distortion (mild on front cams) | Face kept **centred** by outline; optional per-device undistort | 0.2–0.5 mm |
| Random pixel/landmark noise | **Subpixel iris ellipse fit** + **multi-frame median** + MAD outlier reject | shrinks as 1/√N |
| Angle kappa (vs pupillometer) | Documented; optional glint/Purkinje hook (not v1) | ~0.5 mm systematic |
| Blink | **EAR gate** rejects closed/partly-closed eyes | ~0 (rejected) |
---
## 5. Measurement pipeline (implement in this order)
### 5.1 Camera + landmarks
- Start WebRGBAdapter → highest available resolution, front camera, torch/focus if Chrome supports.
- Run `FaceLandmarker` (iris refinement ON) per frame. Reject frame if no single face.
- Compute head pose (yaw/pitch/roll). Use MediaPipe's facial transformation matrix if available;
  otherwise `cv.solvePnP` on the canonical face landmark subset. Roll from the eye-line as a
  cross-check.
### 5.2 Iris localisation (subpixel)
- From the iris landmark ring (5 points per eye), **fit an ellipse** (`cv.fitEllipse` or a direct
  least-squares ellipse fit). Do not just use raw landmark spread.
- `irisDiameterPx = majorAxis of the fitted ellipse` (major axis is tilt-invariant — a circle viewed
  at an angle keeps its true diameter along the major axis).
- Iris centre = ellipse centre. (Iris centre ≈ pupil centre → this also solves dark-iris low-contrast:
  we never rely on the pupil/iris boundary, only the high-contrast iris/sclera edge.)
- Do this for **both** eyes.
### 5.3 PD in pixels → mm (roll-corrected)
- Iris centres `L=(xL,yL)`, `R=(xR,yR)` in pixels.
- `pdPx = hypot(xR−xL, yR−yL)` (Euclidean distance is inherently correct for in-plane roll).
- `mmPerPx` from the active ScaleProvider (average of left+right iris scale for IrisScaleProvider:
  `mmPerPx = irisMm / mean(irisDiameterPx_L, irisDiameterPx_R)`).
- `pdMeasuredMm = pdPx * mmPerPx`. **This is the NEAR PD** (eyes are converged on the camera).
### 5.4 Distance estimate D (for convergence correction)
- Pinhole: `D_mm = focalLengthPx * irisMm / irisDiameterPx`.
- `focalLengthPx` source priority:
  1. Device profile `focalLengthPx(resolution)` if known.
  2. Else from `horizontalFovDeg`: `focalLengthPx = (imageWidthPx/2) / tan(HFOV/2 in rad)`.
  3. Else default HFOV: **phone front ≈ 60°, webcam ≈ 65°**.
- **D only needs ~±20% accuracy** (it feeds a small correction), so the FOV fallback is acceptable;
  report slightly lower confidence when profile focal length is unknown.
### 5.5 Convergence correction (near → far)
```
PD_far_mm = PD_measured_mm * D_mm / (D_mm - d)     // d = eyeRotationCenterMm, default 12 mm
```
- **Report PD_far as the primary "distance PD"** (this is what glasses use).
- Optionally also report reading/near PD at 400 mm:
  `PD_read_mm = PD_far_mm * (400 - d) / 400`.
### 5.6 Monocular PD (faces are asymmetric — measure both)
- Facial midline: use the nasion / mesh symmetry axis. Project each iris centre onto the horizontal
  axis relative to midline.
- `halfPdLeftMm  = |xMid − xL| * mmPerPx`; `halfPdRightMm = |xMid − xR| * mmPerPx`.
- Report both monocular values + their sum as a cross-check against binocular PD.
### 5.7 Per-frame quality gates (reject, don't average garbage)
Compute `FrameQuality` and **discard** the frame if any fail:
- **Blink/EAR:** eye-aspect-ratio above threshold (both eyes open).
- **Pose:** `|yaw| < 2°`, `|pitch| < 2°`, `|roll| < 5°`.
- **Distance:** D within `[250 mm, 700 mm]` (clamp per device profile).
- **Sharpness:** variance-of-Laplacian on each eye ROI above threshold (not blurry).
- **Exposure:** mean luminance of eye ROI within a sane band (not too dark/blown).
- **Fit quality:** ellipse-fit residual below threshold for both irises.
### 5.8 Multi-frame aggregation + confidence
- Collect **N = 60 valid frames** (or 3 s, whichever first) after the user is aligned + still.
- PD_far result = **median** of per-frame PD_far; reject values > **2.5 × MAD** from median, recompute.
- **Confidence** = function of: frames used (N_used/N_target), pose tightness, mean fit residual,
  device accuracyClass, scale-provider confidence. Map to a band and a numeric ± (use `1.5 × MAD`
  or `std/√N_used`, whichever is larger, as the reported interval).
- If N_used is too low (e.g. < 20) → don't report; tell the user to retry with better conditions.
---
## 6. Calibration flow (coin — one time, then object-free forever)
Goal: measure the user's **real iris diameter in mm** once, store it, then all future measurements run
object-free (and coplanar, so no parallax).
1. UI: "Let's calibrate once. Hold a coin (or card) flat against your **temple, right next to your
   eye**, in the same plane as your eye." Dropdown of references with exact mm (verify official values
   in code comments):
   - Canadian toonie ($2) ≈ **28.0 mm** (best — largest → most pixels)
   - Canadian loonie ($1) ≈ 26.5 mm
   - Canadian quarter ≈ 23.88 mm
   - US quarter ≈ 24.26 mm
   - Credit/ID card (long edge) = **85.60 mm** (highest precision if held steady on the brow)
2. Detect the coin: OpenCV.js — grayscale → blur → `HoughCircles` **or** contour + `fitEllipse`; take
   the ellipse **major axis** as `coinDiameterPx` (tilt-invariant). For a card, detect the rectangle
   and use the long edge.
3. In the **same frame**, measure `irisDiameterPx` (both eyes, §5.2).
4. `irisMm = coinMm * (irisDiameterPx / coinDiameterPx)`. Compute per eye; store both (and their mean).
5. **Quality-gate the calibration hard** (its error propagates to every future PD): require a sharp,
   well-lit, frontal frame; take the **median over ~30 frames**; reject if coin ellipse is very tilted
   (minor/major < 0.85) or fit residual high.
6. Optional refinement: on later sessions, re-measure iris via a fresh coin capture and keep a running
   median so the stored value improves over time.
7. Store `{ irisMmLeft, irisMmRight, capturedAt, deviceId, quality }` in localStorage/IndexedDB.
   Provide a "Recalibrate" action.
> Note in comments: coin should be as **coplanar with the eye** as possible; a ~15 mm depth offset at
> 40 cm ≈ ~4% scale error. Holding beside the eye (not on the forehead) minimises this.
---
## 7. UX / screen flow
Mobile-first, responsive, calm and trustworthy (medical-adjacent, not marketing). Large live camera
view is the hero. Minimal steps. Accessible (labels, contrast, keyboard).
1. **Welcome / privacy** — one line on what it does; "Your camera never leaves your device." Big
   "Start" → request camera permission.
2. **Rig setup guidance** (persistent overlay during capture):
   - Instruction: "**Prop your phone upright at eye level**" (phone flat on a desk looks up at your
     face and adds tilt — tell them to lean it near-vertical). Desktop: "sit centred, ~arm's length."
   - **On-screen face outline** (oval) + horizontal eye-level line. Live feedback chips:
     - Distance: compare face width to outline → "Move closer / Move back / Good distance ✓"
     - Centre: "Centre your face ✓"
     - Level: "Keep head level ✓" (from roll)
     - Stillness: "Hold still…" (from inter-frame motion)
     - Lighting: "More light needed" if dark.
3. **Calibrate (first run only)** — §6 flow with live coin-detection feedback ("Coin detected ✓").
4. **Measure** — when aligned + still + lighting OK, **auto-capture** with a 3-2-1 countdown; collect
   frames (§5.8); show a subtle progress ring.
5. **Results**:
   - Big number: **Distance PD** (mm), with the **confidence ± and a High/Medium/Low badge**.
   - Secondary: near/reading PD, **monocular PD (right / left)**, per-eye iris diameter (nice trust
     signal), method used (Iris / Coin-calibrated / Depth).
   - Actions: "Measure again", "Copy / Export" (JSON + human-readable), "Recalibrate".
   - Disclaimer line: for prism / strong progressives, confirm with an optician.
6. **Settings**: choose coin type, torch toggle (if supported), reading distance for near PD, clear
   calibration, show device/capability info + detected accuracy class.
---
## 8. File structure
```
pd-app/
├─ index.html
├─ src/
│  ├─ main.ts                     # bootstrap, orchestrator wiring
│  ├─ orchestrator.ts             # state machine: setup→calibrate→align→capture→result
│  ├─ engine/
│  │  ├─ pdCore.ts                # PD math (px→mm, roll), monocular split
│  │  ├─ corrections.ts           # distance estimate, convergence, (undistort hook)
│  │  ├─ qualityGates.ts          # EAR, pose, distance, blur, exposure, fit residual
│  │  ├─ aggregation.ts           # median + MAD, confidence model
│  │  └─ types.ts                 # VisionFrame, interfaces from §3.1
│  ├─ scale/
│  │  ├─ irisScaleProvider.ts
│  │  ├─ coinCalibration.ts       # OpenCV coin/card detection + iris_mm
│  │  ├─ cardCalibration.ts
│  │  └─ depthScaleProvider.ts    # STUB implementing ScaleProvider (later)
│  ├─ capture/
│  │  ├─ webRgbAdapter.ts         # getUserMedia + FaceLandmarker → VisionFrame
│  │  ├─ iosAppClipDepthAdapter.ts# STUB implementing CaptureAdapter (later)
│  │  ├─ androidNativeAdapter.ts  # STUB (later)
│  │  ├─ capability.ts            # runtime capability detection + method selection
│  │  └─ deviceProfiles.ts        # registry; seed common iPhones + generic webcam + default
│  ├─ vision/
│  │  ├─ faceLandmarker.ts        # MediaPipe wrapper (iris refinement on)
│  │  ├─ irisFit.ts               # subpixel ellipse fit
│  │  ├─ pose.ts                  # yaw/pitch/roll
│  │  └─ opencvLoader.ts          # lazy-load OpenCV.js
│  ├─ ui/
│  │  ├─ screens/*.ts             # welcome, setup, calibrate, measure, results, settings
│  │  ├─ overlay.ts               # face outline + live guidance chips
│  │  └─ styles.css               # (or Tailwind)
│  └─ store/
│     └─ calibrationStore.ts      # persist iris_mm record
├─ README.md
└─ (vite/ts config)
```
---
## 9. Dependencies
- `@mediapipe/tasks-vision`
- OpenCV.js (lazy-loaded, calibration + optional undistort only)
- `vite`, `typescript`, (optional) `tailwindcss`
---
## 10. Extension seams — MUST be built in now (this is the scalability requirement)
The universal RGB+iris path covers **every** device (iPhone, Samsung, Pixel, PC). Adding accuracy later
= implementing an existing interface + adding a device-profile row. No restructuring.
- **iOS depth via App Clip** → implement `iosAppClipDepthAdapter` (`CaptureAdapter`) that returns
  `VisionFrame.depthMeta` with metric 3D eye positions from ARKit/TrueDepth → `depthScaleProvider`
  needs no iris assumption → ~0.5 mm and removes the calibration step. Adapter is a stub in v1.
- **Android / other brands** → `androidNativeAdapter` (ARCore) same pattern; plus per-brand
  `DeviceProfile` rows (focal length, FOV, distortion, rotation-centre, accuracy class). Unknown brand
  → universal fallback, lower confidence.
- **Match pupillometer exactly (angle kappa)** → optional glint/Purkinje module: detect the corneal
  reflection of the screen/flash to get the visual axis. Leave a clearly-commented hook in
  `corrections.ts`.
- **Per-device calibration dataset** → log anonymised per-device results locally so profiles can be
  tuned empirically over time (no server; export-only).
---
## 11. Explicitly OUT OF SCOPE for v1 (stub + comment, don't build)
- Real App Clip / native depth capture (ship the adapter interface + stub only).
- Android native depth.
- Glint/Purkinje visual-axis correction (hook only).
- Prism/progressive-specific handling (just show the disclaimer).
- Any server, account system, or cloud storage.
---
## 12. Validation plan (include a short `VALIDATION.md`)
- **Ground truth:** compare against a corneal-reflex pupillometer if available; otherwise a careful
  mirror-ruler median (note ruler's own ±1–2 mm).
- **Known-distance check:** measure a printed pattern / rigid model with known inter-feature distance to
  verify the px→mm pipeline independent of faces.
- **Repeatability:** 10 consecutive measurements on one person → report spread (target SD < 0.5 mm on
  phone). Tune `d`, gates, and N from results.
- **Cross-device:** iPhone vs webcam on the same person → quantify the gap; confirm both inside ANSI
  ±2.5 mm.
---
## 13. Definition of done
- Runs on iPhone (Chrome/Safari) and desktop Chrome from a single HTTPS deploy.
- Coin calibration works and persists; subsequent measurements are object-free.
- Distance PD + confidence + monocular PD displayed; bad captures rejected with guidance.
- All correction math (§5.4–5.6) implemented and unit-tested with a couple of numeric fixtures.
- All stub adapters/interfaces present so depth/brand paths can be added later without refactor.
- `README.md` (run + deploy) and `VALIDATION.md` included. Code committed in logical chunks.
