# Phase 1 recording and marking guide

**Status:** tools ready; real evidence still needed

**Updated:** 2026-08-03

This phase asks a simple question before any AI model is trained:

> If a careful person marks the real coin and iris locations, can this camera
> setup calculate PD accurately enough?

This is called an **oracle test**. “Oracle” only means that a human supplies the
best possible labels. It does not mean the current app can detect them by
itself. If this test fails, adding machine learning would not fix the underlying
camera geometry.

## Needed from the project owner

For the first real test, gather:

1. One supported coin. A Canadian toonie is recommended because its 28 mm outer
   edge is the largest supported reference. Canadian loonies and quarters, and
   U.S. quarters and nickels, are also supported.
2. A ruler or tape measure, preferably marked in millimetres.
3. Your known **distance PD**, if you have it from an optician, glasses
   prescription, or pupillometer. A phone app estimate is not independent
   ground truth. If you do not have a trusted PD, say so: we can still inspect
   repeatability, but cannot make the Phase 1 accuracy decision.
4. A well-lit place, no glasses, and a computer webcam for the first session.
   Phone testing comes after the basic desktop workflow is proven.

Face videos are private biometric data. Keep the videos and frame pictures on
your own computer. Do not add them to Git, GitHub, or a public Roboflow project.

## Part A: record three short clips

1. Keep the development server running with `npm run dev`.
2. Open <http://localhost:5173/#oracle-capture> in Chrome.
3. Select the coin and fill in the device information.
4. Measure from the camera lens to the plane of your eyes. Enter millimetres;
   for example, 40 cm is 400 mm.
5. Hold the coin flat beside the eye at the same depth as the eyes. Enter `0`
   for coin-to-eye offset only when you deliberately align it to that plane.
   A coin closer to the camera than the eyes looks too large and creates a
   falsely small PD.
6. Look at the camera lens, not your own image on the screen.
7. Read and check the face-video consent box, then start the camera.
8. Record one eight-second clip. The countdown at the top right shows how much
   recording time remains.
9. Put the coin down, pick it up again, and record the second clip. Repeat for
   the third clip. These separate grips reveal whether normal hand placement
   changes the answer.
10. Download all three video files and the session manifest. The manifest is a
    small text file containing measurements and camera settings, not video.

The page does not upload anything. A browser refresh removes its temporary
download links, so download the files before leaving.

## Part B: mark the evidence

Open <http://localhost:5173/#oracle-annotate> in Chrome.

For each of the three grips:

1. Load the session manifest and that grip's video.
2. Pause at five different clear moments. Avoid choosing five copies of almost
   the same moment.
3. Capture the paused frame.
4. Mark the complete outside edge of the coin with three clicks: centre, long
   radius, and short radius. Imagine the hidden edge continuing behind the
   fingers; do not trace a larger nearby shadow or the toonie's inner ring.
5. Add points only where the real outside rim is visible. At least two separated
   rim areas are needed.
6. Mark both complete irises with the same three-click method. The iris is the
   coloured ring, not the smaller black pupil. Estimate the hidden part behind
   the eyelids.
7. Record blink, eyelid coverage, reflection, blur, coin tilt, and fingertip
   coverage honestly. A blink is saved as evidence but excluded from PD math;
   it does not erase good frames.
8. Download the annotation JSON. Downloading the PNG is optional and remains
   private.

This produces 15 primary annotation files: five moments for each of three
separate grips. Then reload one annotation from each grip, inspect it again,
and save it as a second review. The three reviews test whether the manual marks
themselves are repeatable. A second review does not count as a new camera frame.

## Part C: calculate the local report

Place one session manifest and its annotation JSON files in one private folder,
then run:

```bash
npm run v2:oracle -- --input "C:\path\to\your\private-folder"
```

The command validates the files and creates a readable report, JSON details,
CSV measurements, and a CVAT/Datumaro-style export under
`ml/runs/oracle/`. That output is ignored by Git.

The decision can be:

- `insufficient-data`: required real evidence is missing;
- `preliminary-go`: this one session fits the provisional limits and supports
  continuing research;
- `no-go`: the physical protocol or accuracy target must change before model
  training.

Even `preliminary-go` is not a product accuracy claim. One participant and one
device cannot prove performance across different faces, cameras, lighting, and
coins.

## What to send back

The privacy-first route is to share only the manifest, annotation JSON files,
and generated report. These contain coordinates and measurements, not face
pixels. Keep the original videos unless you separately decide to provide
explicit consent for private video review.
