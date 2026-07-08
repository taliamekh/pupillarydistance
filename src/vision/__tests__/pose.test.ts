import { describe, expect, it } from "vitest";
import type { Pt } from "../../engine/types";
import { geometricPoseFallback, poseFromTransformMatrix, rollFromEyeLine } from "../pose";

const deg = (d: number) => (d * Math.PI) / 180;

/** Row-major 4×4 from a 3×3 rotation + translation. */
function rowMajor(R: number[][], t: [number, number, number]): number[] {
  return [
    R[0][0], R[0][1], R[0][2], t[0],
    R[1][0], R[1][1], R[1][2], t[1],
    R[2][0], R[2][1], R[2][2], t[2],
    0, 0, 0, 1,
  ];
}

/** Column-major serialization of the same transform. */
function colMajor(R: number[][], t: [number, number, number]): number[] {
  return [
    R[0][0], R[1][0], R[2][0], 0,
    R[0][1], R[1][1], R[2][1], 0,
    R[0][2], R[1][2], R[2][2], 0,
    t[0], t[1], t[2], 1,
  ];
}

const Ry = (a: number) => [
  [Math.cos(a), 0, Math.sin(a)],
  [0, 1, 0],
  [-Math.sin(a), 0, Math.cos(a)],
];
const Rx = (a: number) => [
  [1, 0, 0],
  [0, Math.cos(a), -Math.sin(a)],
  [0, Math.sin(a), Math.cos(a)],
];
const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

describe("poseFromTransformMatrix", () => {
  it("is zero for a frontal face", () => {
    const p = poseFromTransformMatrix(rowMajor(I, [1, -2, -350]))!;
    expect(Math.abs(p.yawDeg)).toBeLessThan(1e-6);
    expect(Math.abs(p.pitchDeg)).toBeLessThan(1e-6);
    expect(Math.abs(p.rollDeg)).toBeLessThan(1e-6);
  });

  it("recovers yaw magnitude from a row-major matrix", () => {
    const p = poseFromTransformMatrix(rowMajor(Ry(deg(5)), [0, 0, -350]))!;
    expect(Math.abs(p.yawDeg)).toBeCloseTo(5, 3);
    expect(Math.abs(p.pitchDeg)).toBeLessThan(0.01);
  });

  it("auto-detects a column-major layout via the translation slots", () => {
    const p = poseFromTransformMatrix(colMajor(Ry(deg(5)), [0, 0, -350]))!;
    expect(Math.abs(p.yawDeg)).toBeCloseTo(5, 3);
  });

  it("recovers pitch magnitude", () => {
    const p = poseFromTransformMatrix(rowMajor(Rx(deg(-3)), [0, 0, -350]))!;
    expect(Math.abs(p.pitchDeg)).toBeCloseTo(3, 3);
    expect(Math.abs(p.yawDeg)).toBeLessThan(0.01);
  });

  it("folds 180° convention flips to level (a flip is not a pose)", () => {
    const flipped = [
      [-1, 0, 0],
      [0, -1, 0],
      [0, 0, 1],
    ];
    const p = poseFromTransformMatrix(rowMajor(flipped, [0, 0, -350]))!;
    expect(Math.abs(p.rollDeg)).toBeLessThan(1e-6);
  });

  it("rejects malformed input", () => {
    expect(poseFromTransformMatrix([1, 2, 3])).toBeNull();
  });
});

describe("rollFromEyeLine", () => {
  it("is 0 for level eyes and signed for tilt", () => {
    // Unmirrored frame: subject-left eye at larger x.
    expect(rollFromEyeLine({ x: 700, y: 500 }, { x: 500, y: 500 })).toBeCloseTo(0, 6);
    expect(rollFromEyeLine({ x: 700, y: 510 }, { x: 500, y: 500 })).toBeCloseTo(2.862, 2);
    expect(rollFromEyeLine({ x: 700, y: 490 }, { x: 500, y: 500 })).toBeCloseTo(-2.862, 2);
  });
});

describe("geometricPoseFallback (coarse)", () => {
  it("is near zero for a synthetic frontal face", () => {
    const px: Pt[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
    px[33] = { x: 400, y: 500 }; // right outer
    px[133] = { x: 480, y: 500 }; // right inner
    px[362] = { x: 560, y: 500 }; // left inner
    px[263] = { x: 640, y: 500 }; // left outer
    px[168] = { x: 520, y: 500 }; // nasion
    px[1] = { x: 520, y: 500 + 0.62 * 240 }; // nose tip
    const p = geometricPoseFallback(px);
    expect(Math.abs(p.yawDeg)).toBeLessThan(0.5);
    expect(Math.abs(p.pitchDeg)).toBeLessThan(0.5);
    expect(Math.abs(p.rollDeg)).toBeLessThan(0.5);
  });
});
