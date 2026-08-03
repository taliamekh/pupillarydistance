import {
  V2_CONTRACT_VERSION,
  type CapabilityKey,
  type DeviceCapabilityProfile,
} from "../shared/contracts";

export interface BrowserRuntimeProbe {
  readonly rgbCameraApi: boolean;
  readonly secureContext: boolean;
  readonly webWorker: boolean;
  readonly offscreenCanvas: boolean;
  readonly wasm: boolean;
  readonly webgpu: boolean;
}

export function readBrowserRuntimeProbe(): BrowserRuntimeProbe {
  const browserNavigator = typeof navigator === "undefined" ? undefined : navigator;
  const navigatorWithGpu = browserNavigator as (Navigator & { gpu?: unknown }) | undefined;

  return {
    rgbCameraApi: Boolean(browserNavigator?.mediaDevices?.getUserMedia),
    secureContext: globalThis.isSecureContext === true,
    webWorker: typeof Worker !== "undefined",
    offscreenCanvas: typeof OffscreenCanvas !== "undefined",
    wasm: typeof WebAssembly !== "undefined",
    webgpu: Boolean(navigatorWithGpu?.gpu),
  };
}

export function browserCapabilityProfile(
  probe: BrowserRuntimeProbe,
  detectedAtIso = new Date().toISOString(),
): DeviceCapabilityProfile {
  const capabilities: Record<CapabilityKey, boolean> = {
    "rgb-camera": probe.rgbCameraApi,
    "secure-context": probe.secureContext,
    "web-worker": probe.webWorker,
    "offscreen-canvas": probe.offscreenCanvas,
    wasm: probe.wasm,
    webgpu: probe.webgpu,
    "arkit-eye-transforms": false,
    "arcore-face-geometry": false,
    "metric-depth": false,
  };

  return {
    contractVersion: V2_CONTRACT_VERSION,
    environment: "browser",
    detectedAtIso,
    capabilities,
    evidence: {
      source: "runtime-api-detection",
      cameraApiDetected: probe.rgbCameraApi,
      secureContext: probe.secureContext,
      workerApiDetected: probe.webWorker,
      offscreenCanvasDetected: probe.offscreenCanvas,
      wasmDetected: probe.wasm,
      webgpuDetected: probe.webgpu,
    },
  };
}

export function detectBrowserCapabilities(): DeviceCapabilityProfile {
  return browserCapabilityProfile(readBrowserRuntimeProbe());
}
