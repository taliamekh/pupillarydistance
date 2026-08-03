# Testing the legacy PD Measure application

> This runbook reproduces the **currently implemented legacy application**. Its
> calibration is not considered trustworthy and is not a v2 fallback or release
> benchmark. The proposed rebuild is defined in
> [`REBUILD_PLAN.md`](REBUILD_PLAN.md) and
> [`REBUILD_TESTING.md`](REBUILD_TESTING.md).

This is the practical test runbook for the current test phase. Automated tests
prove the math and detector behavior; camera testing proves the complete
browser pipeline on a real device.

## Current status of the two planned paths

The project is designed for two ways to measure:

- **Browser camera path (available now):** Chrome/Safari reads the camera image,
  finds the irises, and uses a supported Canadian or U.S. coin calibration to
  convert pixels to mm. Other countries' coins and cards are not supported.
- **Native sensor path (planned):** an iOS TrueDepth/ARKit or Android ARCore
  bridge supplies real 3D eye distances. This should be more accurate and skip
  coin calibration, but its adapters are still stubs in this version.

Therefore, opening the site in Chrome on a phone currently tests the browser
camera path—not the phone's TrueDepth or ARCore sensors.

## 1. Automated checks

From the repository root:

```bash
npm install
npm run verify
```

`verify` runs the Vitest unit suite, the vendored OpenCV synthetic integration
check, strict TypeScript checking, and the production build. For a fast edit
loop use:

```bash
npm run test:watch
```

Expected result: all checks exit with code 0. The unit suite covers PD geometry,
iris scaling, convergence correction, monocular splits, pose, image quality
gates, aggregation, and synthetic iris/coin fits.

These commands do not open Chrome or request camera permission. They test the
code from Node and build the website. Real camera testing is the next section.

## 2. Open the calculator locally

### Desktop or laptop webcam

```bash
npm run dev
```

Open `http://localhost:5173`. Browsers allow camera access on localhost. Use a
front-facing webcam, sit roughly 35–45 cm away, and prop the screen/camera at
eye level.

### Phone on the same Wi-Fi network

```bash
npm run dev:https
```

Find the computer's LAN IPv4 address with `ipconfig`, then open
`https://<computer-ip>:5173` on the phone. Accept the development certificate
warning. The phone and computer must be on the same network, and the computer's
firewall must allow the Vite port.

For a shareable test URL, deploy the static `dist/` output to an HTTPS host.

Chrome testing is manual for now: start the Vite server, open the URL in Chrome,
allow camera permission, and run the measurement. An automated browser test
would need a fake camera/video feed; it would not prove that a real phone's
TrueDepth or ARCore hardware is working.

## 3. Run one measurement

1. Start from the welcome screen and grant camera permission.
2. Prop the phone upright at eye level; do not hold it in your hand.
3. Face a window or lamp, remove glasses, and stay about 35–45 cm away.
4. Select one of the listed Canadian or U.S. coins, then calibrate once. Hold
   that coin flat against the bony edge
   beside the eye, in the same plane as the eyes. Do not hold it on the
   forehead. Pinch a coin at the bottom; fingertips may cover part of it as
   long as two separated sections of the outside rim remain visible. Normal
   blinking pauses calibration and the timer, then resumes automatically.
   - **FIND 30s** means the app is still looking for a stable reference outline.
   - **SAVE 20s** means it has locked on and is saving steady views.
   - Left and right eye counts advance independently; a poor frame for one eye
     no longer erases a strict valid ratio for the other eye.
   - If both eyes are within five strict samples of the minimum, SAVE may add
     one visible 10-second recovery window. Quality limits remain unchanged.
   - A turquoise reference outline appears only after repeated matching
     detections. If FIND reaches zero, follow the retry message rather than
     waiting on a stuck screen.
5. Measure after the alignment chips are green. Keep the head level and hold
   still until capture completes.
6. Record the distance PD, `±` interval, confidence, frames used, camera
   distance, monocular values, and method. Download the JSON result as the
   machine-readable record.

Use **Settings → Clear calibration** before a fresh calibration test. Calibration
is stored locally per browser/device; no images are stored.

## 4. Repeatability run

Use one person, one device, one rig, and one calibration. Take 10 consecutive
measurements without moving the camera. For each result record:

| # | Device / browser | Resolution | Reference | Distance PD ± | Confidence | Frames | Camera distance | Ground truth | Δ |
|---:|---|---|---|---|---|---:|---:|---:|---:|
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |
| 4 | | | | | | | | | |
| 5 | | | | | | | | | |
| 6 | | | | | | | | | |
| 7 | | | | | | | | | |
| 8 | | | | | | | | | |
| 9 | | | | | | | | | |
| 10 | | | | | | | | | |

Acceptance targets:

- Phone repeatability: sample SD below 0.5 mm.
- Webcam repeatability: sample SD below 0.7 mm.
- Calibrated accuracy: within 0.7 mm phone / 1.0 mm webcam of a reliable
  pupillometer reference.
- Cross-device agreement: within 1.0 mm after calibrating each device.
- Every accepted result has at least 20 valid frames; a good run normally uses
  60. A low-frame result must be rejected rather than presented as precise.

## 5. Diagnostic data

During calibration, open **Why references are not saving**. It shows the real
acceptance checks for the current frame: camera freshness, both iris edges,
reference lock (not merely a temporary outline), coin angle, face/lighting,
and the number of saved references. A reference is saved only when every check
passes together on one fresh frame.

The app automatically retains up to six recent calibration diagnostic runs in
this browser. Select **Copy diagnostic report** on the calibration screen or in
Settings and paste the report into the development chat. The report contains
rejection reasons and rounded measurements such as head angle, focus, light,
iris-fit error, reference size, and lock counts. It never contains camera
images or face landmarks. Use **Settings → Clear diagnostics** to delete it.

Enable **Settings → Live debug metrics** for an additional live overlay. It
shows pose, distance, iris diameters, sharpness, luminance, and fit residuals.
In development builds, the orchestrator is available as `window.__pd` for
repeatability scripting. Exported JSON is the record to keep with each run.

If results drift with camera distance, compare captures around 300 mm and
650 mm and tune only the documented convergence parameter after collecting
evidence. If captures starve, inspect the dominant rejected-frame reason before
changing a gate.

## 6. Safety and interpretation

The calculator is intended for ordering ordinary glasses. A result is not a
medical diagnosis or a substitute for an optician, especially for prism or
strong progressive prescriptions.
