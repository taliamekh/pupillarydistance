# PD Measure

> **Experimental rebuild phase:** the current calibration does not yet produce
> trustworthy measurements. Accuracy figures below are design targets, not
> validated performance. Follow [`docs/CURRENT_PLAN.md`](docs/CURRENT_PLAN.md).

Measure your **pupillary distance (PD)** from a phone front camera or desktop
webcam — **entirely in the browser**. No image or video ever leaves the device;
there is no server. In good conditions, after a one-time coin calibration, the
target accuracy is **≤ 0.7 mm** on a phone and **≤ 1.0 mm** on a webcam
(glasses tolerance per ANSI Z80.1 is ±2.5 mm).

The point: buying glasses online requires your PD, it's rarely written on the
prescription, and opticians often charge to measure it. This measures it well
enough that you don't have to pay again — nothing more.

> Not a medical device. For prism corrections or strong progressive
> prescriptions, have an optician confirm your PD.

## Current development direction

The currently implemented OpenCV/handwritten calibration has not produced
trustworthy real-world calibrations. It is failed legacy behavior, not a
production baseline or fallback.

The proposed next path is an isolated **v2 rebuild** of coin perception, iris
perception, calibration workflow, progress/guidance, diagnostics, and
validation. Separate small models will handle fingertip-covered coins and
eyelid-covered irises; new original-resolution verification and several short
captures will provide measurement evidence. Production models will run in the
browser and camera frames will not be sent to a cloud inference API.

Before model training, a manual-label oracle study will test whether the coin
placement and RGB footage can physically support the target accuracy. See
[`docs/CURRENT_PLAN.md`](docs/CURRENT_PLAN.md),
[`docs/REBUILD_PLAN.md`](docs/REBUILD_PLAN.md), and
[`docs/REBUILD_TESTING.md`](docs/REBUILD_TESTING.md). The `ml/` directory is a
planning scaffold only; no trained model is present yet.

---

## How the legacy implementation was designed

1. **MediaPipe FaceLandmarker** (478-point mesh with iris landmarks) runs on
   every video frame, on-device (WASM/GPU).
2. **Subpixel iris fit**: the iris/sclera boundary (limbus — high contrast for
   every iris colour) is refined from image gradients along eyelid-safe radial
   rays, then a least-squares conic gives the tilt-invariant iris diameter.
3. **Scale**: a one-time **coin calibration** measures *your* iris diameter in
   mm (population variance ±0.5 mm is the single biggest error source — this
   removes it). After that, every measurement is object-free: the iris itself
   is the ruler, perfectly coplanar with your pupils.
4. **Corrections**: camera distance from the pinhole model; **convergence
   correction** `PD_far = PD_near · D/(D−d)` (eyes converge on the camera);
   roll-invariant math throughout; monocular split via the facial midline.
5. **Quality gates reject** blinks, turned/tilted heads (>2° yaw/pitch), wrong
   distance, blur, bad exposure, and poor iris fits — bad frames are dropped,
   not averaged.
6. **Aggregation**: median of ~60 valid frames with 2.5×MAD outlier rejection.
   The reported ± is honest: statistical spread **plus** the scale systematic
   (an uncalibrated measurement says ±2.5 mm-class, and can never claim "high"
   confidence).

## Run it

Requires Node ≥ 20.

```bash
npm install
npm run dev          # http://localhost:5173  (localhost counts as secure — camera works)
npm test             # unit tests (engine math and vision fixtures from the spec)
npm run verify       # unit tests + OpenCV integration + typecheck + build
npm run build        # typecheck + production build to dist/
npm run preview      # serve the production build locally
```

See [docs/TESTING.md](docs/TESTING.md) for the phone/webcam test runbook and
repeatability recording sheet. Coin-detector experiments and rejected methods
are tracked in [docs/CALIBRATION_DECISIONS.md](docs/CALIBRATION_DECISIONS.md).
Repo operating guidance is in [AGENTS.md](AGENTS.md).

### Testing on a phone

Cameras need a **secure context**. Two options:

- **Deploy** (easiest, see below) and open the HTTPS URL on the phone.
- **LAN dev over HTTPS**: `npm run dev:https` starts Vite with a self-signed
  cert on your LAN IP; open `https://<your-ip>:5173` on the phone and accept
  the certificate warning.

First load fetches the MediaPipe model/wasm from the official CDN (cached
thereafter). OpenCV.js is **self-hosted** in `public/vendor/opencv.js`
(official 4.x build — vendored because docs.opencv.org is not a CDN and its
versioned URLs have broken in the field) and loads lazily only when you
calibrate.

## Deploy

The build is a fully static site (`dist/`) — any HTTPS static host works.

**Vercel** (preferred):

```bash
npm i -g vercel
vercel           # accept defaults; framework auto-detected as Vite
vercel --prod
```

Or connect the repo at vercel.com → New Project (build command `npm run build`,
output `dist/`). **GitHub Pages** also works: publish `dist/` and you're done —
no configuration beyond HTTPS is needed.

## Using it well (this is most of the accuracy)

- **Prop the phone upright at eye level** — lean it against something solid.
  Flat-on-desk adds pitch; hand-held adds motion blur. Don't hold it.
- Sit **35–45 cm** away, face a window or lamp, **remove glasses** (contacts
  are fine).
- **Calibrate once**: first select one of the listed Canadian or U.S. coins,
  then hold it **flat against the bony edge right beside
  your eye** — same distance from the camera as your eyes (not on the
  forehead; a 15 mm depth offset ≈ 4% scale error). Other countries' coins
  and cards are not supported.
- The app auto-captures when everything is green, and refuses to report when
  it can't trust the capture — fix what the guidance says and retry.

## Proposed v2 architecture

V2 is isolated under `src/v2/` and scales through capability-based providers:

```text
Camera/sensor provider -> Face, eye, and coin inference providers
                       -> Metric-evidence provider
                       -> Device-independent PD geometry and uncertainty
                       -> Explicit workflow, guidance, diagnostics, and result
```

Browser WebAssembly, browser WebGPU, prerecorded replay, future iOS ARKit,
exploratory Android ARCore, and future calibrated hardware must satisfy the
same versioned evidence contracts. Core geometry cannot branch on device names
or browser user-agent strings. Faster hardware does not automatically receive a
better accuracy class.

The old `CaptureAdapter`/`ScaleProvider` implementation remains legacy code
until characterized or replaced. See [the detailed rebuild plan](docs/REBUILD_PLAN.md)
and [release contract](docs/REBUILD_TESTING.md).

## Privacy

- Production inference is designed to remain on the user's device.
- The current legacy page uses MediaPipe and self-hosted OpenCV; v2 models and
  runtime assets will be pinned and self-hosted for release.
- Persisted data: your iris size in mm, a few quality numbers, and settings
  (`localStorage`). Never pixels. "Clear calibration" in Settings deletes it.
