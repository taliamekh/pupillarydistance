import { describe, expect, it } from "vitest";
import { OneEuroFilter } from "../oneEuroFilter";

function variance(values: number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

describe("OneEuroFilter", () => {
  it("greatly reduces stationary landmark shimmer", () => {
    const filter = new OneEuroFilter({ minCutoff: 1.2, beta: 0.012, derivativeCutoff: 1 });
    const noise = [2.5, -2, 1.4, -2.8, 2.1, -1.2, 2.7, -1.8];
    const raw: number[] = [];
    const smooth: number[] = [];
    for (let i = 0; i < 180; i++) {
      const value = 100 + noise[i % noise.length];
      raw.push(value);
      smooth.push(filter.filter(value, i * (1000 / 30)));
    }
    expect(variance(smooth.slice(30))).toBeLessThan(variance(raw.slice(30)) * 0.2);
  });

  it("responds faster to real movement than a fixed low-pass filter", () => {
    const adaptive = new OneEuroFilter({ minCutoff: 1.2, beta: 0.05, derivativeCutoff: 1 });
    const fixed = new OneEuroFilter({ minCutoff: 1.2, beta: 0, derivativeCutoff: 1 });
    for (let i = 0; i < 30; i++) {
      adaptive.filter(0, i * (1000 / 30));
      fixed.filter(0, i * (1000 / 30));
    }
    const timestamp = 30 * (1000 / 30);
    expect(adaptive.filter(20, timestamp)).toBeGreaterThan(fixed.filter(20, timestamp) * 2);
  });

  it("starts cleanly after tracking is reset", () => {
    const filter = new OneEuroFilter({ minCutoff: 1.2, beta: 0.012, derivativeCutoff: 1 });
    filter.filter(10, 0);
    filter.filter(10, 33);
    filter.reset();
    expect(filter.filter(42, 1000)).toBe(42);
  });
});
