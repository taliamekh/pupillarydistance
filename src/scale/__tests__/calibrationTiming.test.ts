import { describe, expect, it } from "vitest";
import type { VisionFrame } from "../../engine/types";
import {
  calibrationEyeReadiness,
  calibrationGlobalBlockers,
  calibrationSecondsRemaining,
  shouldExtendCalibration,
} from "../coinCalibration";

function frame(): VisionFrame {
  const ellipse = {
    centerPx: { x: 100, y: 100 },
    majorAxisPx: 30,
    minorAxisPx: 27,
    angleDeg: 0,
    fitResidual: 0.02,
    refined: true,
  };
  return {
    timestampMs: 1,
    imageWidthPx: 640,
    imageHeightPx: 480,
    landmarks: { normalized: [], px: [] },
    headPose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
    irisLeftPx: { ...ellipse },
    irisRightPx: { ...ellipse },
    quality: {
      earLeft: 0.3,
      earRight: 0.3,
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      distanceMm: 400,
      sharpnessLeft: 40,
      sharpnessRight: 40,
      lumaLeft: 100,
      lumaRight: 100,
      fitResidualLeft: 0.02,
      fitResidualRight: 0.02,
      passed: true,
      failures: [],
    },
  };
}

describe("calibration countdown", () => {
  it("does not consume time while blinking is paused", () => {
    expect(calibrationSecondsRemaining(30_000, 1_000, 0, 11_000)).toBe(20);
    expect(calibrationSecondsRemaining(30_000, 1_000, 5_000, 11_000)).toBe(25);
  });

  it("never displays a negative countdown", () => {
    expect(calibrationSecondsRemaining(20_000, 0, 0, 25_000)).toBe(0);
  });

  it("adds one visible recovery window for a nearly complete strict run", () => {
    expect(shouldExtendCalibration(13, 13, false)).toBe(true);
    expect(shouldExtendCalibration(9, 13, false)).toBe(false);
    expect(shouldExtendCalibration(13, 13, true)).toBe(false);
  });
});

describe("strict per-eye calibration quality", () => {
  it("keeps a good left-eye sample when only the right iris edge is poor", () => {
    const f = frame();
    f.irisRightPx.refined = false;
    f.quality.sharpnessRight = 10;
    expect(calibrationEyeReadiness(f, "left").ok).toBe(true);
    expect(calibrationEyeReadiness(f, "right").ok).toBe(false);
  });

  it("does not loosen the original head-pose limit", () => {
    const f = frame();
    f.quality.yawDeg = 2.1;
    expect(calibrationGlobalBlockers(f)).toContain("head-turned");
  });
});
