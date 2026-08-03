import { describe, expect, it } from "vitest";
import { browserCapabilityProfile } from "../../capture/browserCapabilities";
import { V2_CONTRACT_VERSION, type FramePacket } from "../../shared/contracts";
import { InferenceFreshnessGate, type InferenceWorkerSuccess } from "../workerProtocol";

const capabilities = browserCapabilityProfile(
  {
    rgbCameraApi: true,
    secureContext: true,
    webWorker: true,
    offscreenCanvas: true,
    wasm: true,
    webgpu: false,
  },
  "2026-08-03T12:00:00.000Z",
);

function frame(frameId: number, timestampMs: number): FramePacket<null> {
  return {
    contractVersion: V2_CONTRACT_VERSION,
    frameId,
    timestampMs,
    originalSize: { width: 640, height: 480 },
    track: {
      widthPx: 640,
      heightPx: 480,
      frameRate: 30,
      facingMode: "user",
      resizeMode: "none",
      torch: false,
      focusMode: null,
      exposureMode: null,
    },
    transform: {
      rotationDegrees: 0,
      mirroredForDisplay: true,
      cameraCrop: { x: 0, y: 0, width: 640, height: 480 },
      displaySize: { width: 640, height: 480 },
      cameraToDisplay: { a: -1, b: 0, c: 0, d: 1, e: 640, f: 0 },
      displayToCamera: { a: -1, b: 0, c: 0, d: 1, e: 640, f: 0 },
    },
    capabilities,
    pixels: null,
  };
}

function success(request: ReturnType<InferenceFreshnessGate["begin"]>): InferenceWorkerSuccess<string> {
  return {
    type: "inference-complete",
    generation: request.generation,
    requestId: request.requestId,
    result: {
      contractVersion: V2_CONTRACT_VERSION,
      frameId: request.frame.frameId,
      timestampMs: request.frame.timestampMs,
      observation: "ok",
      provenance: {
        providerId: "test-inference",
        providerVersion: "1",
        modelId: "fixture",
        modelVersion: "1",
        runtime: "test",
      },
    },
  };
}

describe("inference worker freshness gate", () => {
  it("accepts only the latest submitted frame", () => {
    const gate = new InferenceFreshnessGate();
    const first = gate.begin(frame(1, 100));
    const second = gate.begin(frame(2, 133));

    expect(gate.accepts(success(first))).toBe(false);
    expect(gate.accepts(success(second))).toBe(true);
  });

  it("invalidates in-flight work after a camera restart", () => {
    const gate = new InferenceFreshnessGate();
    const beforeRestart = gate.begin(frame(1, 100));
    gate.reset();
    const afterRestart = gate.begin(frame(1, 10));

    expect(gate.accepts(success(beforeRestart))).toBe(false);
    expect(gate.accepts(success(afterRestart))).toBe(true);
  });

  it("rejects duplicate or non-monotonic frame metadata", () => {
    const gate = new InferenceFreshnessGate();
    gate.begin(frame(4, 200));

    expect(() => gate.begin(frame(4, 233))).toThrow(/increasing IDs/);
    expect(() => gate.begin(frame(5, 199))).toThrow(/monotonic timestamps/);
  });
});
