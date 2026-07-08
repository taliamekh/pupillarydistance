# PD Measure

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

---

## How it works (accuracy design)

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
npm test             # 66 unit tests (engine math fixtures from the spec)
npm run build        # typecheck + production build to dist/
npm run preview      # serve the production build locally
```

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
- **Calibrate once**: hold the coin **flat against the bony edge right beside
  your eye** — same distance from the camera as your eyes (not on the
  forehead; a 15 mm depth offset ≈ 4% scale error). A bank card against the
  brow also works and is the most precise reference.
- The app auto-captures when everything is green, and refuses to report when
  it can't trust the capture — fix what the guidance says and retry.

## Architecture (the seams that matter)

```
UI  →  Orchestrator (state machine)
        ├── CaptureAdapter        web-rgb (v1) · ios-appclip-depth (stub) · android-native (stub)
        ├── ScaleProvider         iris (calibrated/population) · coin/card (calibration) · depth (stub)
        ├── Core engine           pdCore · corrections · qualityGates · aggregation   (pure, unit-tested)
        └── Capability detection + DeviceProfile registry (per-brand rows, universal fallback)
```

The core engine only ever sees `VisionFrame`s — it does not know or care where
pixels came from. Adding a higher-accuracy device path later means implementing
an existing interface, **not** restructuring:

| Future path | What to build | What it buys |
|---|---|---|
| iOS App Clip (TrueDepth/ARKit) | `IosAppClipDepthAdapter` fills `VisionFrame.depthMeta` with metric eye positions | ~0.5 mm, no calibration step |
| Android native (ARCore) | `AndroidNativeAdapter`, same pattern | same |
| Known device models | a `DeviceProfile` row (focal length px, distortion, accuracy class) | better distance estimate + undistortion |
| Pupillometer parity | Purkinje/glint hook in `corrections.ts` (angle kappa) | removes the ~0.5 mm optical-vs-visual-axis systematic |

Key files: [src/engine/types.ts](src/engine/types.ts) (all interfaces),
[src/config.ts](src/config.ts) (every tunable constant),
[VALIDATION.md](VALIDATION.md) (how to verify accuracy claims),
[docs/SPEC.md](docs/SPEC.md) (the original build spec).

## Privacy

- All processing happens in your browser (MediaPipe WASM + canvas).
- The page's CSP only allows the MediaPipe/OpenCV CDNs — there is nowhere to
  send an image even by accident.
- Persisted data: your iris size in mm, a few quality numbers, and settings
  (`localStorage`). Never pixels. "Clear calibration" in Settings deletes it.
