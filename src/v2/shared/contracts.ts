export const V2_CONTRACT_VERSION = 1 as const;

export type RuntimeEnvironment =
  | "browser"
  | "native-ios"
  | "native-android"
  | "replay"
  | "future-hardware";

export type CapabilityKey =
  | "rgb-camera"
  | "secure-context"
  | "web-worker"
  | "offscreen-canvas"
  | "wasm"
  | "webgpu"
  | "arkit-eye-transforms"
  | "arcore-face-geometry"
  | "metric-depth";

export interface DeviceCapabilityProfile {
  readonly contractVersion: typeof V2_CONTRACT_VERSION;
  readonly environment: RuntimeEnvironment;
  readonly detectedAtIso: string;
  readonly capabilities: Readonly<Record<CapabilityKey, boolean>>;
  readonly evidence: Readonly<Record<string, string | number | boolean | null>>;
}

export interface Size2D {
  readonly width: number;
  readonly height: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect2D extends Point2D, Size2D {}

/**
 * Two-dimensional affine transform using the browser/canvas convention:
 * x' = a*x + c*y + e, y' = b*x + d*y + f.
 */
export interface AffineTransform2D {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export interface CameraTrackEvidence {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly frameRate: number | null;
  readonly facingMode: "user" | "environment" | "left" | "right" | "unknown";
  readonly resizeMode: "none" | "crop-and-scale" | "unknown";
  readonly torch: boolean | null;
  readonly focusMode: string | null;
  readonly exposureMode: string | null;
}

export interface FrameTransformEvidence {
  readonly rotationDegrees: 0 | 90 | 180 | 270;
  readonly mirroredForDisplay: boolean;
  readonly cameraCrop: Rect2D;
  readonly displaySize: Size2D;
  readonly cameraToDisplay: AffineTransform2D;
  readonly displayToCamera: AffineTransform2D;
}

/**
 * The common envelope every live camera, replay file, and future native bridge
 * must produce. Pixel storage is generic so a provider can use VideoFrame,
 * ImageBitmap, ImageData, or a test fixture without changing the contract.
 */
export interface FramePacket<TPixels = unknown> {
  readonly contractVersion: typeof V2_CONTRACT_VERSION;
  readonly frameId: number;
  readonly timestampMs: number;
  readonly originalSize: Size2D;
  readonly track: CameraTrackEvidence;
  readonly transform: FrameTransformEvidence;
  readonly capabilities: DeviceCapabilityProfile;
  readonly pixels: TPixels;
}

export interface ProviderProvenance {
  readonly providerId: string;
  readonly providerVersion: string;
  readonly modelId: string | null;
  readonly modelVersion: string | null;
  readonly runtime: string;
}

export interface ObservationEnvelope<TObservation> {
  readonly contractVersion: typeof V2_CONTRACT_VERSION;
  readonly frameId: number;
  readonly timestampMs: number;
  readonly observation: TObservation;
  readonly provenance: ProviderProvenance;
}

export interface MetricEvidence {
  readonly millimetresPerPixel: number | null;
  readonly relativeUncertainty: number;
  readonly evidenceType: "physical-reference" | "native-metric-eyes";
  readonly validationId: string;
  readonly warnings: readonly string[];
  readonly provenance: ProviderProvenance;
}
