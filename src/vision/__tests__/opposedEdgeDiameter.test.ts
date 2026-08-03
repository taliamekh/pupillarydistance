import { describe, expect, it } from "vitest";
import type { Gray } from "../../engine/types";
import { fitOpposedEdgeDiameter } from "../opposedEdgeDiameter";

function ellipsePatch(
  width: number,
  height: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): Gray {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const normalized = Math.hypot((x - cx) / rx, (y - cy) / ry);
      const edge = Math.min(1, Math.max(0, (normalized - 0.975) / 0.05));
      const smooth = edge * edge * (3 - 2 * edge);
      data[y * width + x] = 72 + (195 - 72) * smooth;
    }
  }
  return { data, width, height };
}

function coverWithFingers(gray: Gray, centers: { x: number; y: number }[], radius: number): Gray {
  const data = new Float32Array(gray.data);
  for (let y = 0; y < gray.height; y++) {
    for (let x = 0; x < gray.width; x++) {
      if (centers.some((center) => Math.hypot(x - center.x, y - center.y) <= radius)) {
        data[y * gray.width + x] = 148;
      }
    }
  }
  return { ...gray, data };
}

describe("fitOpposedEdgeDiameter", () => {
  it("measures a direct edge-to-edge diameter from an offset Hough seed", () => {
    const gray = ellipsePatch(260, 260, 130.4, 129.7, 46, 46);
    const fit = fitOpposedEdgeDiameter(gray, { x: 132, y: 128 }, 44)!;
    expect(fit).not.toBeNull();
    expect(fit.diameterPx).toBeGreaterThan(91.2);
    expect(fit.diameterPx).toBeLessThan(92.8);
    expect(Math.hypot(fit.centerLocal.x - 130.4, fit.centerLocal.y - 129.7)).toBeLessThan(1.5);
  });

  it("ignores two fingertip-covered rim sections", () => {
    const base = ellipsePatch(260, 260, 130, 130, 46, 46);
    const gray = coverWithFingers(
      base,
      [
        { x: 101.5, y: 161 },
        { x: 158.5, y: 161 },
      ],
      22,
    );
    const fit = fitOpposedEdgeDiameter(gray, { x: 131, y: 129 }, 45)!;
    expect(fit).not.toBeNull();
    expect(Math.abs(fit.diameterPx - 92)).toBeLessThan(1.5);
    expect(fit.pairCount).toBeGreaterThanOrEqual(4);
  });

  it("does not warp when the covered rim sections move", () => {
    const base = ellipsePatch(260, 260, 130, 130, 46, 46);
    const lower = coverWithFingers(base, [{ x: 102, y: 161 }, { x: 158, y: 161 }], 22);
    const upper = coverWithFingers(base, [{ x: 102, y: 99 }, { x: 158, y: 99 }], 22);
    const a = fitOpposedEdgeDiameter(lower, { x: 130, y: 130 }, 45)!;
    const b = fitOpposedEdgeDiameter(upper, { x: 130, y: 130 }, 45)!;
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(Math.abs(a.diameterPx - b.diameterPx)).toBeLessThan(0.8);
    expect(Math.hypot(a.centerLocal.x - b.centerLocal.x, a.centerLocal.y - b.centerLocal.y)).toBeLessThan(2.5);
  });

  it("selects the long projected diameter without drawing a free ellipse", () => {
    const gray = ellipsePatch(260, 260, 130, 130, 46, 38);
    const fit = fitOpposedEdgeDiameter(gray, { x: 130, y: 130 }, 44)!;
    expect(fit).not.toBeNull();
    expect(Math.abs(fit.diameterPx - 92)).toBeLessThan(2.5);
  });

  it("rejects a featureless image", () => {
    const gray: Gray = { width: 260, height: 260, data: new Float32Array(260 * 260).fill(140) };
    expect(fitOpposedEdgeDiameter(gray, { x: 130, y: 130 }, 45)).toBeNull();
  });
});
