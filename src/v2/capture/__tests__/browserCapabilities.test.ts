import { describe, expect, it } from "vitest";
import { browserCapabilityProfile } from "../browserCapabilities";

describe("browser capability profile", () => {
  it("records observed APIs without identifying a device by name", () => {
    const profile = browserCapabilityProfile(
      {
        rgbCameraApi: true,
        secureContext: true,
        webWorker: true,
        offscreenCanvas: false,
        wasm: true,
        webgpu: true,
      },
      "2026-08-03T12:00:00.000Z",
    );

    expect(profile.environment).toBe("browser");
    expect(profile.detectedAtIso).toBe("2026-08-03T12:00:00.000Z");
    expect(profile.capabilities["rgb-camera"]).toBe(true);
    expect(profile.capabilities.webgpu).toBe(true);
    expect(profile.capabilities["offscreen-canvas"]).toBe(false);
    expect(profile.capabilities["arkit-eye-transforms"]).toBe(false);
    expect(profile.capabilities["arcore-face-geometry"]).toBe(false);
    expect(profile.evidence).not.toHaveProperty("userAgent");
    expect(profile.evidence).not.toHaveProperty("deviceName");
  });

  it("does not invent native sensor support for a phone browser", () => {
    const profile = browserCapabilityProfile({
      rgbCameraApi: true,
      secureContext: true,
      webWorker: true,
      offscreenCanvas: true,
      wasm: true,
      webgpu: false,
    });

    expect(profile.capabilities["metric-depth"]).toBe(false);
    expect(profile.capabilities["arkit-eye-transforms"]).toBe(false);
    expect(profile.capabilities["arcore-face-geometry"]).toBe(false);
  });
});
