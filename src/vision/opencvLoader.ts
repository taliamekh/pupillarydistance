/**
 * Lazy OpenCV.js loader (spec §2): OpenCV is only needed during calibration
 * (coin/card detection), so it must not weigh on first paint — ~8 MB of wasm
 * is injected on demand and cached by the browser thereafter.
 *
 * // TODO(scale): move the calibration CV pass into a Worker (OffscreenCanvas)
 * // so 4K-frame processing can't jank the UI thread on low-end phones.
 */

// The official versioned build from docs.opencv.org.
const OPENCV_URL = "https://docs.opencv.org/4.10.0/opencv.js";
const LOAD_TIMEOUT_MS = 60_000;

// OpenCV.js has no TS types; we intentionally treat it as `any` at this
// boundary and keep all cv usage inside the calibration modules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CvModule = any;

let cvPromise: Promise<CvModule> | null = null;

export function loadOpenCv(): Promise<CvModule> {
  if (cvPromise) return cvPromise;
  cvPromise = new Promise<CvModule>((resolve, reject) => {
    const w = window as unknown as { cv?: CvModule };

    const settle = (cv: CvModule) => {
      // Newer builds expose cv as a promise-like factory; older ones fire
      // onRuntimeInitialized. Handle both.
      if (typeof cv?.then === "function") {
        cv.then(resolve, reject);
      } else if (cv?.Mat) {
        resolve(cv);
      } else if (cv) {
        cv.onRuntimeInitialized = () => resolve(cv);
      } else {
        reject(new Error("OpenCV loaded but no cv global appeared"));
      }
    };

    if (w.cv) {
      settle(w.cv);
      return;
    }

    const script = document.createElement("script");
    script.src = OPENCV_URL;
    script.async = true;
    const timer = window.setTimeout(() => {
      script.remove();
      cvPromise = null; // allow a retry
      reject(new Error("OpenCV.js load timed out"));
    }, LOAD_TIMEOUT_MS);
    script.onload = () => {
      window.clearTimeout(timer);
      settle(w.cv);
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      cvPromise = null; // allow a retry
      reject(new Error("OpenCV.js failed to load — check your connection"));
    };
    document.head.appendChild(script);
  });
  return cvPromise;
}
