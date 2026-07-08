/**
 * Lazy OpenCV.js loader (spec §2): OpenCV is only needed during calibration
 * (coin/card detection), so it must not weigh on first paint — ~11 MB of
 * wasm/js is injected on demand and cached by the browser thereafter.
 *
 * The build is SELF-HOSTED (public/vendor/opencv.js, official 4.x build from
 * docs.opencv.org) — the docs server is not a CDN and its versioned paths
 * have broken before (a 4.10.0 URL 404'd in the field and took calibration
 * down with it). Local first; the official URL stays as a fallback for
 * exotic hosting setups that strip large static files.
 *
 * // TODO(scale): move the calibration CV pass into a Worker (OffscreenCanvas)
 * // so 4K-frame processing can't jank the UI thread on low-end phones.
 */

const SOURCES = [
  "/vendor/opencv.js", // self-hosted official build — CSP 'self', no third party
  "https://docs.opencv.org/4.x/opencv.js", // official fallback
];
const FETCH_TIMEOUT_MS = 60_000;
const INIT_TIMEOUT_MS = 25_000;

// OpenCV.js has no TS types; we intentionally treat it as `any` at this
// boundary and keep all cv usage inside the calibration modules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CvModule = any;

let cvPromise: Promise<CvModule> | null = null;

export function loadOpenCv(): Promise<CvModule> {
  if (!cvPromise) {
    cvPromise = loadFromSources().catch((e) => {
      cvPromise = null; // allow a retry (e.g. network came back)
      throw e;
    });
  }
  return cvPromise;
}

async function loadFromSources(): Promise<CvModule> {
  const w = window as unknown as { cv?: CvModule };
  // Already present (retry after an init timeout, or a hot reload).
  if (w.cv) return waitForInit(w);

  let lastError = "";
  for (const src of SOURCES) {
    try {
      await injectScript(src);
    } catch (e) {
      lastError = (e as Error).message;
      console.error(`[pd] OpenCV source failed: ${src}`, e);
      continue; // script never executed — safe to try the next source
    }
    // The script executed — from here on, retrying another copy would
    // double-define the module, so succeed or fail on this one.
    return waitForInit(w);
  }
  throw new Error(
    `The measurement toolkit (OpenCV) couldn't be downloaded (${lastError || "no source reachable"}). ` +
      "Check your connection and try again.",
  );
}

function injectScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error("download timed out"));
    }, FETCH_TIMEOUT_MS);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error("fetch failed"));
    };
    document.head.appendChild(script);
  });
}

/**
 * The script has executed; wait for the wasm runtime to come up. Handles all
 * three shapes OpenCV.js builds have shipped: a thenable factory (modern 4.x),
 * an onRuntimeInitialized hook, and an already-initialized module — plus a
 * poll as a belt-and-braces catch-all.
 */
function waitForInit(w: { cv?: CvModule }): Promise<CvModule> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = (cv: CvModule) => {
      if (!settled && cv?.Mat) {
        settled = true;
        window.clearInterval(poll);
        window.clearTimeout(timer);
        // CRITICAL: the Emscripten module is a SELF-REFERENTIAL thenable —
        // `cv.then(cb)` calls back with cv itself, even after init. Resolving
        // a real Promise with it triggers infinite thenable assimilation
        // (microtask loop pegs the CPU and starves every timer). Sever the
        // thenable before it ever touches Promise machinery.
        try {
          delete (cv as { then?: unknown }).then;
        } catch {
          /* non-configurable — resolve via wrapper below */
        }
        if (typeof (cv as { then?: unknown }).then === "function") {
          // Couldn't delete: hand out a proxy-free shallow wrapper instead.
          const safe = Object.create(cv as object) as CvModule;
          safe.then = undefined;
          resolve(safe);
          return;
        }
        resolve(cv);
      }
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.clearInterval(poll);
      reject(
        new Error(
          "The measurement toolkit (OpenCV) loaded but failed to start — reload the page and try again.",
        ),
      );
    }, INIT_TIMEOUT_MS);

    const cv = w.cv;
    if (cv && typeof cv.then === "function") {
      // Modern builds: `cv` is a promise resolving to the module.
      (cv as PromiseLike<CvModule>).then(
        (m) => {
          w.cv = m; // future callers see the resolved module
          ok(m);
        },
        () => undefined, // poll/timeout decide
      );
    } else if (cv && !cv.Mat) {
      cv.onRuntimeInitialized = () => ok(w.cv);
    }
    ok(w.cv);
    // Poll as a catch-all — cheap, and covers builds that replace window.cv
    // after we've read it.
    const poll = window.setInterval(() => ok(w.cv), 150);
  });
}
