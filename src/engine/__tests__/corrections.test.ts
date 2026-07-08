import { describe, expect, it } from "vitest";
import {
  convergenceToFarMm,
  distortPoint,
  estimateDistanceMm,
  farToNearMm,
  focalLengthPx,
  undistortPoint,
} from "../corrections";
import type { DeviceProfile } from "../types";

const phoneProfile: DeviceProfile = {
  id: "test-phone",
  label: "Test phone",
  formFactor: "phone",
  match: () => true,
  horizontalFovDeg: 60,
  accuracyClass: "medium",
};

describe("focalLengthPx (spec §5.4)", () => {
  it("derives focal length from horizontal FOV", () => {
    // f = (1280/2) / tan(30°) = 1108.51…
    expect(focalLengthPx(phoneProfile, 1280, 720)).toBeCloseTo(1108.512, 2);
  });

  it("uses the longer dimension for portrait streams (optics don't rotate)", () => {
    expect(focalLengthPx(phoneProfile, 720, 1280)).toBeCloseTo(1108.512, 2);
  });

  it("prefers an exact per-device focal length when the profile has one", () => {
    const exact: DeviceProfile = {
      ...phoneProfile,
      focalLengthPx: ({ w }) => w * 0.9,
    };
    expect(focalLengthPx(exact, 1920, 1080)).toBeCloseTo(1728, 6);
  });

  it("falls back to the form-factor default FOV", () => {
    const unknown: DeviceProfile = { ...phoneProfile, horizontalFovDeg: undefined };
    // Phone default 60° — same as above.
    expect(focalLengthPx(unknown, 1280, 720)).toBeCloseTo(1108.512, 2);
    const desktop: DeviceProfile = { ...unknown, formFactor: "desktop" };
    // Desktop default 65°: 640 / tan(32.5°) = 1004.60…
    expect(focalLengthPx(desktop, 1280, 720)).toBeCloseTo(1004.599, 2);
  });
});

describe("estimateDistanceMm (spec §5.4)", () => {
  it("pinhole: D = f · irisMm / irisPx", () => {
    // 1108.512 × 11.7 / 32.4 = 400.30 mm
    expect(estimateDistanceMm(1108.512, 11.7, 32.4)).toBeCloseTo(400.3, 1);
  });

  it("rejects degenerate inputs", () => {
    expect(estimateDistanceMm(0, 11.7, 32)).toBeNull();
    expect(estimateDistanceMm(1000, 11.7, 0.5)).toBeNull();
  });
});

describe("convergence correction (spec §5.5)", () => {
  it("PD_far = PD_measured · D / (D − d)", () => {
    // 60 × 400 / 388 = 61.8557
    expect(convergenceToFarMm(60, 400, 12)).toBeCloseTo(61.8557, 3);
  });

  it("correction shrinks with distance", () => {
    const near = convergenceToFarMm(60, 300, 12) - 60;
    const far = convergenceToFarMm(60, 650, 12) - 60;
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it("near PD at reading distance inverts the correction: PD_read = PD_far·(dist−d)/dist", () => {
    expect(farToNearMm(62, 400, 12)).toBeCloseTo(60.14, 3);
    // Round trip: far → near at D equals the original measured value.
    const far = convergenceToFarMm(60, 400, 12);
    expect(farToNearMm(far, 400, 12)).toBeCloseTo(60, 6);
  });
});

describe("undistortPoint (Brown–Conrady inverse)", () => {
  const intr = { focalPx: 1000, cx: 640, cy: 360, distortion: [-0.08, 0.02, 0.001, -0.0005, 0] };

  it("is the inverse of the forward model", () => {
    const p = { x: 910, y: 512 };
    const distorted = distortPoint(p, intr);
    const recovered = undistortPoint(distorted, intr);
    expect(recovered.x).toBeCloseTo(p.x, 3);
    expect(recovered.y).toBeCloseTo(p.y, 3);
  });

  it("is the identity with zero coefficients", () => {
    const p = { x: 910, y: 512 };
    const out = undistortPoint(p, { ...intr, distortion: [0, 0, 0, 0, 0] });
    expect(out).toEqual(p);
  });
});
