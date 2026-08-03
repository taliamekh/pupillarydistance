import { describe, expect, it } from "vitest";
import { CONFIG } from "../../config";
import type { CalibrationRecord, VisionFrame } from "../../engine/types";
import { IrisScaleProvider } from "../irisScaleProvider";

function frame(irisLeftPx: number, irisRightPx: number): VisionFrame {
  return {
    timestampMs: 0,
    imageWidthPx: 1280,
    imageHeightPx: 720,
    landmarks: { normalized: [], px: [] },
    headPose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
    irisLeftPx: {
      centerPx: { x: 500, y: 360 },
      majorAxisPx: irisLeftPx,
      minorAxisPx: irisLeftPx,
      angleDeg: 0,
      fitResidual: 0,
      refined: true,
    },
    irisRightPx: {
      centerPx: { x: 700, y: 360 },
      majorAxisPx: irisRightPx,
      minorAxisPx: irisRightPx,
      angleDeg: 0,
      fitResidual: 0,
      refined: true,
    },
    quality: {
      earLeft: 0.3,
      earRight: 0.3,
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      distanceMm: 400,
      sharpnessLeft: 100,
      sharpnessRight: 100,
      lumaLeft: 120,
      lumaRight: 120,
      fitResidualLeft: 0,
      fitResidualRight: 0,
      passed: true,
      failures: [],
    },
  };
}

const profile = {
  id: "test",
  label: "Test",
  formFactor: "phone" as const,
  match: () => true,
  accuracyClass: "medium" as const,
};

const calibration: CalibrationRecord = {
  version: 1,
  fitVersion: 1,
  irisMmLeft: 11.2,
  irisMmRight: 11.8,
  samples: 30,
  relSigma: 0.01,
  capturedAt: "2026-08-02T00:00:00.000Z",
  deviceId: "test-device",
  referenceId: "toonie",
  historyLeft: [11.2],
  historyRight: [11.8],
};

describe("IrisScaleProvider", () => {
  it("uses each calibrated eye before averaging the frame scale", () => {
    const out = new IrisScaleProvider().getScale(
      frame(28, 29.5),
      { calibration, profile },
    );
    expect(out).not.toBeNull();
    expect(out!.mmPerPx).toBeCloseTo((11.2 / 28 + 11.8 / 29.5) / 2, 9);
    expect(out!.confidence).toBeCloseTo(CONFIG.scale.calibratedConfidence * 0.8, 9);
  });

  it("falls back to the population iris size with lower confidence", () => {
    const out = new IrisScaleProvider().getScale(
      frame(30, 30),
      { calibration: null, profile },
    );
    expect(out).toEqual({
      mmPerPx: CONFIG.scale.populationIrisMm / 30,
      confidence: CONFIG.scale.populationConfidence,
    });
  });

  it("rejects unusably small iris fits", () => {
    expect(new IrisScaleProvider().getScale(frame(4, 30), { calibration, profile })).toBeNull();
  });
});
