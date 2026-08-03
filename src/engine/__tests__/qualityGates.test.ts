import { describe, expect, it } from "vitest";
import {
  QualityEvaluator,
  computeEar,
  downscaleGray,
  meanLuma,
  toGray,
  varianceOfLaplacian,
} from "../qualityGates";
import type { DeviceProfile, Gray, IrisEllipse, Pt } from "../types";

// --- helpers ---------------------------------------------------------------

function grayOf(width: number, height: number, fill: (x: number, y: number) => number): Gray {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[y * width + x] = fill(x, y);
  }
  return { data, width, height };
}

const checker = (block: number, lo: number, hi: number) => (x: number, y: number) =>
  (Math.floor(x / block) + Math.floor(y / block)) % 2 ? hi : lo;

function boxBlur(g: Gray, passes: number): Gray {
  let cur = g;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(cur.data.length);
    for (let y = 1; y < cur.height - 1; y++) {
      for (let x = 1; x < cur.width - 1; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) s += cur.data[(y + dy) * cur.width + (x + dx)];
        out[y * cur.width + x] = s / 9;
      }
    }
    cur = { data: out, width: cur.width, height: cur.height };
  }
  return cur;
}

// --- image metrics ----------------------------------------------------------

describe("toGray / meanLuma", () => {
  it("converts RGBA to Rec.601 luma", () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 255, 0, 0, 255]);
    const g = toGray(rgba, 2, 1);
    expect(g.data[0]).toBeCloseTo(255, 3);
    expect(g.data[1]).toBeCloseTo(76.245, 2);
    expect(meanLuma(g)).toBeCloseTo((255 + 76.245) / 2, 2);
  });
});

describe("downscaleGray", () => {
  it("box-averages to the target height", () => {
    const g = grayOf(8, 8, (x) => (x < 4 ? 0 : 100));
    const small = downscaleGray(g, 4);
    expect(small.height).toBe(4);
    expect(small.width).toBe(4);
    expect(small.data[0]).toBe(0);
    expect(small.data[3]).toBe(100);
  });
});

describe("varianceOfLaplacian (blur gate, spec §5.7)", () => {
  it("is ~0 for a uniform image and high for sharp structure", () => {
    const flat = grayOf(96, 96, () => 128);
    const sharp = grayOf(96, 96, checker(6, 30, 220));
    expect(varianceOfLaplacian(flat)).toBeLessThan(1e-6);
    expect(varianceOfLaplacian(sharp)).toBeGreaterThan(500);
  });

  it("drops when the same content is blurred", () => {
    const sharp = grayOf(96, 96, checker(6, 30, 220));
    const blurred = boxBlur(sharp, 4);
    expect(varianceOfLaplacian(blurred)).toBeLessThan(varianceOfLaplacian(sharp) * 0.5);
  });
});

// --- EAR ---------------------------------------------------------------------

describe("computeEar (blink gate)", () => {
  const eye = (vert: number): Pt[] => [
    { x: 0, y: 0 }, // outer
    { x: 8, y: -vert },
    { x: 20, y: -vert },
    { x: 30, y: 0 }, // inner
    { x: 20, y: vert },
    { x: 8, y: vert },
  ];

  it("open eye ≈ 0.27, blink ≈ 0.07", () => {
    expect(computeEar(eye(4))).toBeCloseTo(0.2667, 3);
    expect(computeEar(eye(1))).toBeCloseTo(0.0667, 3);
  });

  it("guards degenerate input", () => {
    expect(computeEar([])).toBe(0);
  });
});

// --- full evaluator -----------------------------------------------------------

const profile: DeviceProfile = {
  id: "test",
  label: "Test",
  formFactor: "phone",
  match: () => true,
  horizontalFovDeg: 60,
  accuracyClass: "medium",
};

function iris(majorPx: number, residual = 0.01): IrisEllipse {
  return {
    centerPx: { x: 0, y: 0 },
    majorAxisPx: majorPx,
    minorAxisPx: majorPx * 0.97,
    angleDeg: 0,
    fitResidual: residual,
    refined: true,
  };
}

function goodInput() {
  const sharp = grayOf(96, 96, checker(6, 30, 220));
  return {
    earLeft: 0.3,
    earRight: 0.31,
    pose: { yawDeg: 0.5, pitchDeg: -0.4, rollDeg: 1.2 },
    irisLeft: iris(32.4),
    irisRight: iris(32.6),
    grayLeft: sharp,
    grayRight: sharp,
    imageWidthPx: 1280,
    imageHeightPx: 720,
  };
}

describe("QualityEvaluator (spec §5.7)", () => {
  const evaluator = new QualityEvaluator({ profile, getIrisMm: () => 11.7 });

  it("passes a clean frame and estimates distance ≈ 400 mm", () => {
    const q = evaluator.evaluate(goodInput());
    expect(q.failures).toEqual([]);
    expect(q.passed).toBe(true);
    expect(q.distanceMm).toBeGreaterThan(380);
    expect(q.distanceMm).toBeLessThan(420);
  });

  it("accepts naturally narrow open eyes without requiring a wide stare", () => {
    const q = evaluator.evaluate({ ...goodInput(), earLeft: 0.17, earRight: 0.18 });
    expect(q.failures).not.toContain("blink");
  });

  it.each([
    ["blink", { earLeft: 0.1 }],
    ["yaw", { pose: { yawDeg: 3, pitchDeg: 0, rollDeg: 0 } }],
    ["pitch", { pose: { yawDeg: 0, pitchDeg: -2.5, rollDeg: 0 } }],
    ["roll", { pose: { yawDeg: 0, pitchDeg: 0, rollDeg: 6 } }],
  ] as const)("fails on %s", (code, patch) => {
    const q = evaluator.evaluate({ ...goodInput(), ...patch });
    expect(q.passed).toBe(false);
    expect(q.failures).toContain(code);
  });

  it("gates distance both ways", () => {
    // Tiny iris in px → very far away.
    const far = evaluator.evaluate({ ...goodInput(), irisLeft: iris(12), irisRight: iris(12.1) });
    expect(far.failures).toContain("too-far");
    // Huge iris in px → too close.
    const near = evaluator.evaluate({ ...goodInput(), irisLeft: iris(70), irisRight: iris(70.5) });
    expect(near.failures).toContain("too-close");
  });

  it("fails on iris fit residual and cross-eye mismatch", () => {
    const bad = evaluator.evaluate({ ...goodInput(), irisLeft: iris(32.4, 0.2) });
    expect(bad.failures).toContain("fit");
    const mismatch = evaluator.evaluate({ ...goodInput(), irisLeft: iris(30), irisRight: iris(36) });
    expect(mismatch.failures).toContain("iris-mismatch");
  });

  it("fails on dark, blurry eye patches", () => {
    const dark = grayOf(96, 96, () => 18);
    const q = evaluator.evaluate({ ...goodInput(), grayLeft: dark, grayRight: dark });
    expect(q.failures).toContain("dark");
    expect(q.failures).toContain("blur");
    expect(q.passed).toBe(false);
  });

  it("treats a missing iris fit as a fit failure", () => {
    const q = evaluator.evaluate({ ...goodInput(), irisLeft: null });
    expect(q.failures).toContain("fit");
    expect(q.distanceMm).toBeNull();
  });
});
