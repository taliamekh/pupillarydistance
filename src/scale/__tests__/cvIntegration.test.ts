/**
 * OpenCV integration tests — run explicitly with `npm run test:cv`.
 *
 * Loads the actual vendored build (public/vendor/opencv.js) in Node and runs
 * the real coin/card detectors over synthetic scenes. Skipped in the default
 * suite (the wasm init costs ~10 s); everything else in the pipeline is
 * covered by the fast unit tests.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { detectCoinInBand } from "../coinCalibration";
import { detectCard } from "../cardCalibration";
import type { CvModule } from "../../vision/opencvLoader";

const CV_MODE = import.meta.env.MODE === "cv";

const d = describe.skipIf(!CV_MODE);

// --- synthetic scenes --------------------------------------------------------

const smoothstep = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

interface FakeImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function scene(width: number, height: number, value: (x: number, y: number) => number): FakeImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = value(x, y);
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Light background with an elliptical dark "coin" (soft ~2.5 px edge). */
function coinScene(cx: number, cy: number, rx: number, ry: number): FakeImage {
  return scene(1100, 640, (x, y) => {
    const rr = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
    const R = (rx + ry) / 2;
    const t = clamp01((rr * R - (R - 1.25)) / 2.5);
    return 70 + (190 - 70) * smoothstep(t);
  });
}

/** Dark ID-1 card (long × short), rotated, on a light background (SDF edge). */
function cardScene(cx: number, cy: number, long: number, short: number, angleDeg: number): FakeImage {
  const a = (angleDeg * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return scene(1100, 640, (x, y) => {
    const u = (x - cx) * ca + (y - cy) * sa;
    const v = -(x - cx) * sa + (y - cy) * ca;
    const qx = Math.abs(u) - long / 2;
    const qy = Math.abs(v) - short / 2;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    const sd = outside + inside;
    return 60 + (195 - 60) * smoothstep(clamp01((sd + 0.75) / 1.5));
  });
}

// --- tests --------------------------------------------------------------------

let cv: CvModule;

beforeAll(async () => {
  if (!CV_MODE) return;
  const { createRequire } = await import("node:module");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const os = await import("node:os");
  // path.resolve of a relative path anchors at the vitest cwd (project root).
  const src = path.resolve("public/vendor/opencv.js");
  // require() needs a .cjs extension because the project is type:module —
  // the browser loads this same file as a classic sloppy-mode script.
  const dst = path.join(os.tmpdir(), "pd-opencv-vendored.cjs");
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) {
    fs.copyFileSync(src, dst);
  }
  const require = createRequire(import.meta.url);
  const factory = require(dst);
  cv = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("opencv init timeout")), 60_000);
    if (typeof factory.then === "function") {
      factory.then((m: CvModule) => {
        clearTimeout(t);
        resolve(m);
      });
    } else if (factory.Mat) {
      clearTimeout(t);
      resolve(factory);
    } else {
      factory.onRuntimeInitialized = () => {
        clearTimeout(t);
        resolve(factory);
      };
    }
  });
}, 90_000);

d("detectCoinInBand (vendored OpenCV, spec §6.2)", () => {
  it(
    "measures a flat coin to subpixel accuracy",
    () => {
      const trueDia = 183.4;
      const img = coinScene(760.3, 320.6, trueDia / 2, trueDia / 2);
      const det = detectCoinInBand(cv, img as unknown as ImageData, 180);
      expect(det).not.toBeNull();
      expect(Math.abs(det!.diameterPx - trueDia)).toBeLessThan(1.5);
      expect(det!.axisRatio).toBeGreaterThan(0.97);
      expect(Math.hypot(det!.centerPx.x - 760.3, det!.centerPx.y - 320.6)).toBeLessThan(1.5);
    },
    30_000,
  );

  it(
    "reports the tilt of a non-flat coin so the session can reject it",
    () => {
      const img = coinScene(700, 320, 92, 80); // pitched coin → ellipse
      const det = detectCoinInBand(cv, img as unknown as ImageData, 180);
      expect(det).not.toBeNull();
      expect(det!.axisRatio).toBeGreaterThan(0.8);
      expect(det!.axisRatio).toBeLessThan(0.92);
    },
    30_000,
  );

  it(
    "finds nothing in a coin-free scene",
    () => {
      const img = scene(1100, 640, (_x, y) => 150 + (y % 7)); // mild texture, no circle
      expect(detectCoinInBand(cv, img as unknown as ImageData, 180)).toBeNull();
    },
    30_000,
  );
});

d("detectCard (vendored OpenCV, spec §6.2)", () => {
  it(
    "measures the long edge of a rotated ID-1 card",
    () => {
      const img = cardScene(560, 320, 490, 309, 4);
      const det = detectCard(cv, img as unknown as ImageData, 480);
      expect(det).not.toBeNull();
      expect(Math.abs(det!.diameterPx - 490)).toBeLessThan(3);
      expect(det!.axisRatio).toBeGreaterThan(0.9); // parallel long edges → flat
      expect(det!.quad).toHaveLength(4);
    },
    30_000,
  );

  it(
    "ignores non-card rectangles (wrong aspect)",
    () => {
      const img = cardScene(560, 320, 420, 380, 3); // aspect ≈ 1.1 — not ID-1
      expect(detectCard(cv, img as unknown as ImageData, 480)).toBeNull();
    },
    30_000,
  );
});
