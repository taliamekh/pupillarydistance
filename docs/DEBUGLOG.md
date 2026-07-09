# Camera debug log

Running log of field failures, what was tried, and what actually fixed them —
so future sessions don't re-walk dead ends.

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
