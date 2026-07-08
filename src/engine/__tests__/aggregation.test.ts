import { describe, expect, it } from "vitest";
import { aggregateMeasurement, inlierIndices, mad, median, std } from "../aggregation";
import type { AggregationContext } from "../aggregation";
import type { FramePd } from "../types";

function mkSample(pdFar: number, over: Partial<FramePd> = {}): FramePd {
  return {
    pdNearMm: pdFar * 0.97,
    pdFarMm: pdFar,
    distanceMm: 400,
    mmPerPx: 0.36,
    halfLeftMm: pdFar / 2 + 0.3,
    halfRightMm: pdFar / 2 - 0.3,
    irisPxLeft: 32.4,
    irisPxRight: 32.5,
    scaleConfidence: 0.92,
    refined: true,
    yawDeg: 0.3,
    pitchDeg: 0.3,
    fitResidual: 0.01,
    ...over,
  };
}

function mkCtx(over: Partial<AggregationContext> = {}): AggregationContext {
  return {
    scaleProviderId: "iris",
    methodLabel: "iris (coin-calibrated)",
    scaleRelSigma: 0.006,
    accuracyClass: "medium",
    readingDistanceMm: 400,
    failureCounts: {},
    framesCaptured: 80,
    ...over,
  };
}

describe("median / mad / std", () => {
  it("median handles odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("mad is the median absolute deviation", () => {
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
  });

  it("std is the sample standard deviation", () => {
    expect(std([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
  });
});

describe("inlierIndices (2.5×MAD outlier rejection, spec §5.8)", () => {
  it("drops gross outliers", () => {
    const keep = inlierIndices([60, 60.1, 59.9, 60.05, 72], 2.5);
    expect(keep).not.toContain(4); // 72 is out
    expect(keep).toContain(0);
    expect(keep).toContain(3);
  });

  it("keeps everything when values are identical (MAD = 0)", () => {
    expect(inlierIndices([60, 60, 60, 60], 2.5)).toEqual([0, 1, 2, 3]);
  });
});

describe("aggregateMeasurement (spec §5.8)", () => {
  it("reports the median PD_far with the outlier removed", () => {
    const samples = Array.from({ length: 30 }, (_, i) => mkSample(62 + 0.05 * Math.sin(i)));
    samples.push(mkSample(70)); // blunder frame that slipped past gates
    const out = aggregateMeasurement(samples, mkCtx());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.pdFarMm).toBeGreaterThan(61.8);
    expect(out.result.pdFarMm).toBeLessThan(62.2);
    expect(out.result.framesUsed).toBe(30); // 31 captured-valid, 1 rejected
    expect(out.result.ciMm).toBeGreaterThan(0);
    expect(out.result.ciMm).toBeLessThan(1);
  });

  it("computes near PD from far PD at the reading distance", () => {
    const samples = Array.from({ length: 40 }, () => mkSample(62));
    const out = aggregateMeasurement(samples, mkCtx({ readingDistanceMm: 400 }));
    if (!out.ok) throw new Error("expected ok");
    // 62 × (400−12)/400 = 60.14
    expect(out.result.pdNearMm).toBeCloseTo(60.14, 2);
  });

  it("aggregates monocular halves", () => {
    const samples = Array.from({ length: 30 }, () => mkSample(62));
    const out = aggregateMeasurement(samples, mkCtx());
    if (!out.ok) throw new Error("expected ok");
    expect(out.result.monocularLeftMm).toBeCloseTo(31.3, 6);
    expect(out.result.monocularRightMm).toBeCloseTo(30.7, 6);
  });

  it("refuses to report under the minimum frame count", () => {
    const samples = Array.from({ length: 10 }, () => mkSample(62));
    const out = aggregateMeasurement(samples, mkCtx({ failureCounts: { blur: 30, yaw: 12 } }));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.rejection.framesValid).toBe(10);
    // Most frequent failure first — that drives the retry guidance.
    expect(out.rejection.reasons[0].failure).toBe("blur");
  });

  it("keeps the CI honest for uncalibrated (population-iris) scale", () => {
    const samples = Array.from({ length: 60 }, () =>
      mkSample(62, { scaleConfidence: 0.35 }),
    );
    const out = aggregateMeasurement(
      samples,
      mkCtx({ scaleRelSigma: 0.043, methodLabel: "iris (population average)" }),
    );
    if (!out.ok) throw new Error("expected ok");
    // 62 × 4.3% ≈ 2.67 mm systematic — the CI must not hide it…
    expect(out.result.ciMm).toBeGreaterThan(2.5);
    // …and confidence can never be "high" without calibration.
    expect(out.result.confidence).not.toBe("high");
  });

  it("grants high confidence only to good calibrated captures", () => {
    const good = aggregateMeasurement(
      Array.from({ length: 60 }, () => mkSample(62)),
      mkCtx(),
    );
    if (!good.ok) throw new Error("expected ok");
    expect(good.result.confidence).toBe("high");

    const shaky = aggregateMeasurement(
      Array.from({ length: 21 }, () =>
        mkSample(62, { yawDeg: 1.8, pitchDeg: 1.7, fitResidual: 0.05, refined: false }),
      ),
      mkCtx({ accuracyClass: "unknown" }),
    );
    if (!shaky.ok) throw new Error("expected ok");
    expect(shaky.result.confidence).not.toBe("high");
    expect(shaky.result.confidenceScore).toBeLessThan(good.result.confidenceScore);
  });

  it("derives the displayed iris mm from the scale actually used", () => {
    const samples = Array.from({ length: 30 }, () => mkSample(62));
    const out = aggregateMeasurement(samples, mkCtx());
    if (!out.ok) throw new Error("expected ok");
    expect(out.result.irisMmLeft).toBeCloseTo(32.4 * 0.36, 6);
    expect(out.result.irisMmRight).toBeCloseTo(32.5 * 0.36, 6);
  });
});
