import { describe, expect, it } from "vitest";
import {
  angularCoverageDegrees,
  convergenceNearToFarMm,
  ellipseFromHandles,
  ellipsePoint,
  eyePlaneScaleMmPerPx,
} from "../geometry";

describe("oracle geometry", () => {
  it("constructs a rotated ellipse from three understandable handles", () => {
    const ellipse = ellipseFromHandles(
      { x: 100, y: 100 },
      { x: 160, y: 100 },
      { x: 100, y: 140 },
    );
    expect(ellipse.majorRadiusPx).toBeCloseTo(60, 8);
    expect(ellipse.minorRadiusPx).toBeCloseTo(40, 8);
    expect(ellipse.rotationRadians).toBeCloseTo(0, 8);
  });

  it("measures separated visible rim support around the full ellipse", () => {
    const ellipse = {
      center: { x: 100, y: 100 },
      majorRadiusPx: 60,
      minorRadiusPx: 40,
      rotationRadians: 0.3,
    };
    const points = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].map((angle) =>
      ellipsePoint(ellipse, angle),
    );
    expect(angularCoverageDegrees(ellipse, points)).toBeCloseTo(270, 6);
  });

  it("shows why a coin in front of the eye plane needs a scale correction", () => {
    const noOffset = eyePlaneScaleMmPerPx({
      referenceDiameterMm: 28,
      referenceDiameterPx: 140,
      eyeDistanceMm: 400,
      coinTowardCameraOffsetMm: 0,
    });
    const fiveMmForward = eyePlaneScaleMmPerPx({
      referenceDiameterMm: 28,
      referenceDiameterPx: 140,
      eyeDistanceMm: 400,
      coinTowardCameraOffsetMm: 5,
    });
    expect(noOffset).toBeCloseTo(0.2, 9);
    expect(fiveMmForward).toBeGreaterThan(noOffset);
  });

  it("converts near camera fixation to distance PD", () => {
    expect(convergenceNearToFarMm(61.84, 400)).toBeCloseTo(64, 1);
  });
});
