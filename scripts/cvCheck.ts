/**
 * OpenCV detector integration check — `npm run test:cv`.
 *
 * Bundles with esbuild and runs in plain Node: loads the actual vendored
 * OpenCV build and runs the REAL coin/card detectors over synthetic scenes
 * with known geometry. (Kept out of vitest: the 11 MB wasm init is
 * pathologically slow under its worker pools on some Windows setups, while
 * plain Node finishes in seconds.)
 *
 * Verifies (VALIDATION.md §0):
 *   - a known-diameter disc is measured to < 1.5 px (subpixel radial fit)
 *   - coin tilt is reported so the flatness gate can reject it
 *   - a coin-free scene yields no detection
 *   - a rotated ID-1 card's long edge is measured to < 3 px
 *   - a wrong-aspect rectangle is rejected
 */
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { detectCoinInBand } from "../src/scale/coinCalibration";
import { detectCard } from "../src/scale/cardCalibration";
import type { CvModule } from "../src/vision/opencvLoader";

// --- synthetic scenes --------------------------------------------------------

const smoothstep = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function scene(width: number, height: number, value: (x: number, y: number) => number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = value(x, y);
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData;
}

/** Light background with an elliptical dark "coin" (soft ~2.5 px edge). */
function coinScene(cx: number, cy: number, rx: number, ry: number): ImageData {
  return scene(1100, 640, (x, y) => {
    const rr = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
    const R = (rx + ry) / 2;
    const t = clamp01((rr * R - (R - 1.25)) / 2.5);
    return 70 + (190 - 70) * smoothstep(t);
  });
}

/** Bimetallic toonie-like disc: the inner ring has stronger contrast. */
function toonieScene(cx: number, cy: number, outerR: number, innerR: number): ImageData {
  return scene(1100, 640, (x, y) => {
    const r = Math.hypot(x - cx, y - cy);
    const outerT = smoothstep(clamp01((r - (outerR - 1.25)) / 2.5));
    const outer = 92 + (182 - 92) * outerT;
    const innerT = smoothstep(clamp01((r - (innerR - 1.25)) / 2.5));
    return 215 + (outer - 215) * innerT;
  });
}

/** Dark ID-1 card (long × short), rotated, on a light background (SDF edge). */
/** A realistic pinch: two fingertip blobs cover separate outer-rim arcs. */
function fingertipOccludedToonieScene(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): ImageData {
  const img = toonieScene(cx, cy, outerR, innerR);
  const fingerRadius = outerR * 0.48;
  const fingers = [
    { x: cx - outerR * 0.62, y: cy + outerR * 0.68 },
    { x: cx + outerR * 0.62, y: cy + outerR * 0.68 },
  ];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (fingers.some((finger) => Math.hypot(x - finger.x, y - finger.y) <= fingerRadius)) {
        const i = (y * img.width + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 148;
      }
    }
  }
  return img;
}

function cardScene(cx: number, cy: number, long: number, short: number, angleDeg: number): ImageData {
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

// --- harness -------------------------------------------------------------------

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

async function loadCv(): Promise<CvModule> {
  const src = path.resolve("public/vendor/opencv.js");
  // require() needs a .cjs extension because the project is type:module —
  // the browser loads this same file as a classic sloppy-mode script.
  const dst = path.join(os.tmpdir(), "pd-opencv-vendored.cjs");
  console.log("  src:", src, fs.existsSync(src) ? `(${fs.statSync(src).size} bytes)` : "(MISSING)");
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) {
    console.log("  copying to", dst);
    fs.copyFileSync(src, dst);
  }
  console.log("  requiring", dst);
  const require = createRequire(import.meta.url);
  const factory = require(dst);
  console.log("  required; thenable:", typeof factory?.then === "function");
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("opencv init timeout")), 60_000);
    const done = (m: CvModule) => {
      clearTimeout(t);
      // The Emscripten module is a self-referential thenable (m.then calls
      // back with m) — resolving with it as-is would assimilate forever.
      try {
        delete m.then;
      } catch {
        /* handled below */
      }
      resolve(typeof m.then === "function" ? { ...m, then: undefined } : m);
    };
    if (typeof factory.then === "function") factory.then(done); // Emscripten thenable
    else if (factory.Mat) done(factory);
    else factory.onRuntimeInitialized = () => done(factory);
  });
}

async function main(): Promise<void> {
  console.log("loading vendored OpenCV…");
  const t0 = Date.now();
  const cv = await loadCv();
  console.log(`opencv ready in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);

  // 1. Flat coin, subpixel accuracy.
  {
    const trueDia = 183.4;
    const det = detectCoinInBand(cv, coinScene(760.3, 320.6, trueDia / 2, trueDia / 2), 180);
    check("flat coin detected", det !== null);
    if (det) {
      check(
        "coin diameter subpixel",
        Math.abs(det.diameterPx - trueDia) < 1.5,
        `measured ${det.diameterPx.toFixed(2)} vs ${trueDia}`,
      );
      check("coin near-circular", det.axisRatio > 0.97, `ratio ${det.axisRatio.toFixed(3)}`);
      check(
        "coin centre",
        Math.hypot(det.centerPx.x - 760.3, det.centerPx.y - 320.6) < 1.5,
        `(${det.centerPx.x.toFixed(1)}, ${det.centerPx.y.toFixed(1)})`,
      );
    }
    const spatiallyRejected = detectCoinInBand(
      cv,
      coinScene(760.3, 320.6, trueDia / 2, trueDia / 2),
      180,
      undefined,
      () => false,
    );
    check("implausible coin position rejected", spatiallyRejected === null);
  }

  // 2. Tilted coin reports its ellipse ratio (session gates at 0.85).
  {
    const det = detectCoinInBand(cv, coinScene(700, 320, 92, 80), 180);
    check("tilted coin detected", det !== null);
    if (det) {
      check(
        "tilted opposed chord stays plausible",
        Math.abs(det.diameterPx - 184) < 6,
        `measured ${det.diameterPx.toFixed(2)} vs 184`,
      );
      check(
        "tilted coin reports a stable near-circle ratio",
        det.axisRatio > 0.8 && det.axisRatio < 0.95,
        `ratio ${det.axisRatio.toFixed(3)}`,
      );
    }
  }

  // A toonie's high-contrast inner ring must not replace its 28 mm outer rim.
  {
    const trueDia = 180;
    const det = detectCoinInBand(cv, toonieScene(740, 320, trueDia / 2, 60), trueDia);
    check("bimetallic toonie detected", det !== null);
    if (det) {
      check(
        "toonie outer rim selected",
        Math.abs(det.diameterPx - trueDia) < 2,
        `measured ${det.diameterPx.toFixed(2)} vs ${trueDia}`,
      );
      let shifted = det;
      for (let frame = 0; frame < 5; frame++) {
        shifted = detectCoinInBand(
          cv,
          toonieScene(744, 317, trueDia / 2, 60),
          trueDia,
          shifted.centerPx,
          undefined,
          shifted.diameterPx,
        )!;
      }
      check("toonie stays locked after a small movement", shifted !== null);
      if (shifted) {
        check(
          "tracked toonie follows its centre",
          Math.hypot(shifted.centerPx.x - 744, shifted.centerPx.y - 317) < 2,
          `(${shifted.centerPx.x.toFixed(1)}, ${shifted.centerPx.y.toFixed(1)})`,
        );
      }
    }
  }

  // 3. No coin → no detection.
  {
    const trueDia = 180;
    const det = detectCoinInBand(
      cv,
      fingertipOccludedToonieScene(740, 320, trueDia / 2, 60),
      trueDia,
    );
    check("finger-occluded toonie detected", det !== null);
    if (det) {
      check(
        "partial toonie outer rim measured",
        Math.abs(det.diameterPx - trueDia) < 3,
        `measured ${det.diameterPx.toFixed(2)} vs ${trueDia}`,
      );
    }
  }

  {
    const det = detectCoinInBand(cv, scene(1100, 640, (_x, y) => 150 + (y % 7)), 180);
    check("coin-free scene rejected", det === null);
  }

  // 4. Rotated ID-1 card long edge.
  {
    const det = detectCard(cv, cardScene(560, 320, 490, 309, 4), 480);
    check("card detected", det !== null);
    if (det) {
      check(
        "card long edge",
        Math.abs(det.diameterPx - 490) < 3,
        `measured ${det.diameterPx.toFixed(2)} vs 490`,
      );
      check("card flat (parallel edges)", det.axisRatio > 0.9, `ratio ${det.axisRatio.toFixed(3)}`);
      check("card quad present", det.quad?.length === 4);
    }
  }

  // 5. Wrong aspect rejected.
  {
    const det = detectCard(cv, cardScene(560, 320, 420, 380, 3), 480);
    check("non-ID-1 rectangle rejected", det === null);
  }

  console.log(failures === 0 ? "\nAll CV integration checks passed." : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("cvCheck crashed:", e);
  process.exit(1);
});
