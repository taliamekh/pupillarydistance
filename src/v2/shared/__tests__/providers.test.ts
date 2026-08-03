import { describe, expect, it } from "vitest";
import { browserCapabilityProfile } from "../../capture/browserCapabilities";
import {
  selectProviderPath,
  type ProviderCatalog,
  type ProviderDescriptor,
  type ValidatedProviderPath,
} from "../providers";
import type { CapabilityKey } from "../contracts";

function descriptor(
  id: string,
  kind: ProviderDescriptor["kind"],
  requires: readonly CapabilityKey[],
): ProviderDescriptor {
  return { id, version: "1.0.0", kind, environments: ["browser"], requires };
}

const catalog: ProviderCatalog = {
  capture: [descriptor("browser-rgb", "capture", ["rgb-camera", "secure-context"])],
  inference: [
    descriptor("local-wasm", "inference", ["wasm", "web-worker"]),
    descriptor("local-webgpu", "inference", ["webgpu", "web-worker"]),
  ],
  metricEvidence: [
    descriptor("physical-reference", "metric-evidence", ["rgb-camera"]),
  ],
};

const paths: readonly ValidatedProviderPath[] = [
  {
    id: "browser-webgpu",
    validationId: "prototype-webgpu-1",
    level: "prototype",
    priority: 20,
    environments: ["browser"],
    captureProviderId: "browser-rgb",
    inferenceProviderId: "local-webgpu",
    metricEvidenceProviderId: "physical-reference",
    requires: ["rgb-camera", "secure-context", "web-worker", "webgpu"],
    accuracyClaim: null,
  },
  {
    id: "browser-wasm",
    validationId: "prototype-wasm-1",
    level: "prototype",
    priority: 10,
    environments: ["browser"],
    captureProviderId: "browser-rgb",
    inferenceProviderId: "local-wasm",
    metricEvidenceProviderId: "physical-reference",
    requires: ["rgb-camera", "secure-context", "web-worker", "wasm"],
    accuracyClaim: null,
  },
];

describe("capability-based provider selection", () => {
  it("uses an accelerated path only when the capability and validation path exist", () => {
    const profile = browserCapabilityProfile({
      rgbCameraApi: true,
      secureContext: true,
      webWorker: true,
      offscreenCanvas: true,
      wasm: true,
      webgpu: true,
    });
    const result = selectProviderPath({
      profile,
      catalog,
      paths,
      minimumValidationLevel: "prototype",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.selected.path.id).toBe("browser-webgpu");
  });

  it("falls back by capability to the validated WASM path", () => {
    const profile = browserCapabilityProfile({
      rgbCameraApi: true,
      secureContext: true,
      webWorker: true,
      offscreenCanvas: false,
      wasm: true,
      webgpu: false,
    });
    const result = selectProviderPath({
      profile,
      catalog,
      paths,
      minimumValidationLevel: "prototype",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.selected.path.id).toBe("browser-wasm");
  });

  it("does not treat prototype evidence as release validation", () => {
    const profile = browserCapabilityProfile({
      rgbCameraApi: true,
      secureContext: true,
      webWorker: true,
      offscreenCanvas: true,
      wasm: true,
      webgpu: true,
    });
    const result = selectProviderPath({
      profile,
      catalog,
      paths,
      minimumValidationLevel: "release",
    });

    expect(result).toEqual({
      ok: false,
      reason: "no-validated-provider-combination",
      checkedPathIds: ["browser-webgpu", "browser-wasm"],
    });
  });
});
