import { describe, expect, it } from "vitest";
import type { Gray } from "../../engine/types";
import { fitPartialCircleArcs } from "../partialCircleFit";

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smoothstep = (value: number) => value * value * (3 - 2 * value);

function realishToonie(
  withCoin = true,
  withFingers = true,
  withOversizeLure = true,
): Gray {
  const width = 280;
  const height = 260;
  const cx = 140;
  const cy = 126;
  const radius = 46;
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const r = Math.hypot(x - cx, y - cy);
      const angle = Math.atan2(y - cy, x - cx);
      const background = 178 + 5 * Math.sin(x * 0.13) + 4 * Math.sin(y * 0.19);
      let value = background;
      if (withCoin) {
        const outerMix = smoothstep(clamp01((r - (radius - 1.4)) / 2.8));
        const metal = 96 + 6 * Math.sin(x * 0.21) * Math.sin(y * 0.17);
        value = metal * (1 - outerMix) + background * outerMix;
        const innerMix = smoothstep(clamp01((r - 30) / 2));
        value = 212 * (1 - innerMix) + value * innerMix;
      }
      if (withOversizeLure) {
        const nearHorizontal = Math.abs(Math.sin(angle)) < Math.sin((24 * Math.PI) / 180);
        if (nearHorizontal && Math.abs(r - 59) < 1.7) value = 45;
      }
      data[y * width + x] = value;
    }
  }
  if (withFingers) {
    const fingers = [
      { x: 111, y: 159, radius: 24 },
      { x: 169, y: 159, radius: 24 },
    ];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (fingers.some((finger) => Math.hypot(x - finger.x, y - finger.y) <= finger.radius)) {
          // Skin-like shading, a nail highlight, and texture make this much
          // less forgiving than the old solid-grey synthetic fingers.
          data[y * width + x] =
            139 + 0.16 * (x - cx) + 0.25 * (y - cy) + 6 * Math.sin(x * 0.31) * Math.sin(y * 0.23);
        }
      }
    }
  }
  return { width, height, data };
}

describe("fitPartialCircleArcs", () => {
  it("uses the real rim instead of larger fingertip/background arcs", () => {
    const fit = fitPartialCircleArcs(realishToonie(), { x: 143, y: 124 }, 46);
    expect(fit).not.toBeNull();
    expect(Math.abs(fit!.diameterPx - 92)).toBeLessThan(2);
    expect(fit!.supportArcDeg).toBeGreaterThanOrEqual(135);
  });

  it("rejects two short oversized arcs when no coin rim exists", () => {
    const fit = fitPartialCircleArcs(realishToonie(false, false, true), { x: 140, y: 126 }, 46);
    expect(fit).toBeNull();
  });

  it("measures a mildly tilted coin without a free conic fit", () => {
    const width = 280;
    const height = 260;
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const normalized = Math.hypot((x - 140) / 46, (y - 126) / 40);
        const mix = smoothstep(clamp01((normalized - 0.975) / 0.05));
        data[y * width + x] = 92 + (184 - 92) * mix;
      }
    }
    const fit = fitPartialCircleArcs({ width, height, data }, { x: 143, y: 124 }, 44);
    expect(fit).not.toBeNull();
    expect(Math.abs(fit!.diameterPx - 92)).toBeLessThan(3);
    expect(fit!.axisRatio).toBeGreaterThan(0.8);
    expect(fit!.axisRatio).toBeLessThan(0.95);
  });
});
