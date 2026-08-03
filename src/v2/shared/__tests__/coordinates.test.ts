import { describe, expect, it } from "vitest";
import { applyTransform, createCameraDisplayTransform } from "../coordinates";

function expectPointClose(actual: { x: number; y: number }, expected: { x: number; y: number }): void {
  expect(actual.x).toBeCloseTo(expected.x, 8);
  expect(actual.y).toBeCloseTo(expected.y, 8);
}

describe("camera/display coordinate transforms", () => {
  it("round-trips camera points through scaling", () => {
    const pair = createCameraDisplayTransform({
      cameraSize: { width: 1920, height: 1080 },
      rotationDegrees: 0,
      mirroredForDisplay: false,
      displaySize: { width: 960, height: 540 },
    });
    const cameraPoint = { x: 731.25, y: 412.75 };
    const displayPoint = applyTransform(pair.cameraToDisplay, cameraPoint);

    expectPointClose(displayPoint, { x: 365.625, y: 206.375 });
    expectPointClose(applyTransform(pair.displayToCamera, displayPoint), cameraPoint);
  });

  it("keeps display mirroring explicit and reversible", () => {
    const pair = createCameraDisplayTransform({
      cameraSize: { width: 1000, height: 500 },
      rotationDegrees: 0,
      mirroredForDisplay: true,
      displaySize: { width: 1000, height: 500 },
    });

    expectPointClose(applyTransform(pair.cameraToDisplay, { x: 100, y: 200 }), {
      x: 900,
      y: 200,
    });
    expectPointClose(
      applyTransform(pair.displayToCamera, { x: 900, y: 200 }),
      { x: 100, y: 200 },
    );
  });

  it("handles crop, rotation, mirroring, and resize in one audited transform", () => {
    const pair = createCameraDisplayTransform({
      cameraSize: { width: 1200, height: 800 },
      cameraCrop: { x: 200, y: 100, width: 600, height: 400 },
      rotationDegrees: 90,
      mirroredForDisplay: true,
      displaySize: { width: 800, height: 1200 },
    });
    const points = [
      { x: 200, y: 100 },
      { x: 800, y: 500 },
      { x: 537.4, y: 288.2 },
    ];

    for (const cameraPoint of points) {
      const displayPoint = applyTransform(pair.cameraToDisplay, cameraPoint);
      expectPointClose(applyTransform(pair.displayToCamera, displayPoint), cameraPoint);
    }
    expect(pair.rotatedCropSize).toEqual({ width: 400, height: 600 });
  });

  it("rejects a crop outside the original camera frame", () => {
    expect(() =>
      createCameraDisplayTransform({
        cameraSize: { width: 640, height: 480 },
        cameraCrop: { x: 500, y: 0, width: 200, height: 480 },
        rotationDegrees: 0,
        mirroredForDisplay: false,
        displaySize: { width: 640, height: 480 },
      }),
    ).toThrow(/inside the original camera frame/);
  });
});
