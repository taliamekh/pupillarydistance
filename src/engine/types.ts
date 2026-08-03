/**
 * Core shared types — the seams of the layered architecture (spec §3.1).
 *
 * Everything in `engine/` is device-agnostic pure math. Hardware specifics live
 * behind `CaptureAdapter` (frames in) and `ScaleProvider` (px→mm out), so new
 * device paths (iOS App Clip depth, Android native, per-brand profiles) plug in
 * without restructuring.
 */

// ---------------------------------------------------------------------------
// Geometry primitives
// ---------------------------------------------------------------------------

export interface Pt {
  x: number;
  y: number;
}

/** Normalized MediaPipe landmark (x, y in [0,1], z in roughly face-width units). */
export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

/** 478-point refined face mesh (468 face + 10 iris), normalized + pixel coords. */
export interface FaceLandmarks {
  normalized: LandmarkPoint[];
  px: Pt[];
}

/**
 * Grayscale image patch, 0..255 float values, row-major.
 * Used for the subpixel iris refinement and blur/exposure metrics — kept as a
 * plain struct (not ImageData) so the engine stays testable in Node.
 */
export interface Gray {
  data: Float32Array;
  width: number;
  height: number;
}

/** A native-resolution grayscale crop plus its origin in full-frame pixels. */
export interface GrayRoi {
  gray: Gray;
  originX: number;
  originY: number;
}

// ---------------------------------------------------------------------------
// Per-frame vision output
// ---------------------------------------------------------------------------

/**
 * Fitted iris ellipse. `majorAxisPx` is the full major-axis length — the
 * tilt-invariant estimate of the visible iris diameter (a circle viewed at an
 * angle keeps its true diameter along the major axis).
 */
export interface IrisEllipse {
  centerPx: Pt;
  majorAxisPx: number;
  minorAxisPx: number;
  angleDeg: number;
  /** Dimensionless fit residual (≈ mean point-to-ellipse distance / semi-major). */
  fitResidual: number;
  /** True when the limbus edge was refined from image gradients (not just landmarks). */
  refined: boolean;
}

export interface HeadPose {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

export type GateFailure =
  | "no-face"
  | "blink"
  | "yaw"
  | "pitch"
  | "roll"
  | "too-close"
  | "too-far"
  | "blur"
  | "dark"
  | "bright"
  | "fit"
  | "iris-mismatch";

/** Everything the quality gates measured for one frame (spec §5.7). */
export interface FrameQuality {
  earLeft: number;
  earRight: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  /** Estimated camera→eye distance (mm); null when it could not be estimated. */
  distanceMm: number | null;
  sharpnessLeft: number;
  sharpnessRight: number;
  lumaLeft: number;
  lumaRight: number;
  fitResidualLeft: number;
  fitResidualRight: number;
  passed: boolean;
  failures: GateFailure[];
}

/**
 * Depth metadata — present only when a depth-capable adapter produced the
 * frame (iOS App Clip / Android native, spec §10). Metric camera-space eye
 * positions make the px→mm scale assumption-free.
 */
export interface DepthMeta {
  /** Camera-space 3D position of each eye centre, millimetres. */
  leftEyeCameraMm?: [number, number, number];
  rightEyeCameraMm?: [number, number, number];
  /** Direct mm-per-px at the eye plane if the platform provides it. */
  mmPerPxAtEyes?: number;
  source: string;
}

/** A single processed frame handed to the engine. Source-agnostic (spec §3.1). */
export interface VisionFrame {
  timestampMs: number;
  imageWidthPx: number;
  imageHeightPx: number;
  landmarks: FaceLandmarks;
  headPose: HeadPose;
  irisLeftPx: IrisEllipse;
  irisRightPx: IrisEllipse;
  quality: FrameQuality;
  depthMeta?: DepthMeta;
}

// ---------------------------------------------------------------------------
// Capture adapters (spec §3.1)
// ---------------------------------------------------------------------------

export interface CaptureCapabilities {
  widthPx: number;
  heightPx: number;
  fps: number;
  hasTorch: boolean;
  hasDepth: boolean;
  focusMode: string | null;
  deviceLabel: string | null;
}

export interface CaptureAdapter {
  id: string; // "web-rgb" | "ios-appclip-depth" | "android-native"
  isAvailable(): Promise<boolean>;
  capabilities(): CaptureCapabilities;
  start(videoEl: HTMLVideoElement, onFrame: (f: VisionFrame) => void): Promise<void>;
  stop(): void;
}

// ---------------------------------------------------------------------------
// Scale providers (px → mm, spec §3.1)
// ---------------------------------------------------------------------------

export interface ScaleResult {
  mmPerPx: number;
  confidence: number; // 0..1
}

export interface ScaleContext {
  calibration: CalibrationRecord | null;
  profile: DeviceProfile;
}

export interface ScaleProvider {
  id: string; // "iris" | "coin" | "card" | "depth"
  /** Millimetres-per-pixel at the eye plane for THIS frame, or null if unusable. */
  getScale(frame: VisionFrame, ctx: ScaleContext): ScaleResult | null;
  requiresCalibration: boolean;
}

// ---------------------------------------------------------------------------
// Device profiles (spec §3.1)
// ---------------------------------------------------------------------------

export type AccuracyClass = "high" | "medium" | "unknown";

export interface DeviceProfile {
  id: string;
  label: string;
  formFactor: "phone" | "tablet" | "desktop";
  match: (ua: string, model?: string) => boolean;
  /** Exact focal length in pixels for a given stream resolution, if known. */
  focalLengthPx?: (resolution: { w: number; h: number }) => number;
  /** Fallback for the focal estimate; applies to the sensor's long axis. */
  horizontalFovDeg?: number;
  /** [k1, k2, p1, p2, k3] Brown–Conrady coefficients for optional undistort. */
  distortion?: number[];
  /** Eye rotation-centre depth `d` for the convergence correction (default 12). */
  eyeRotationCenterMm?: number;
  accuracyClass: AccuracyClass;
}

// ---------------------------------------------------------------------------
// Calibration + persisted records (spec §6)
// ---------------------------------------------------------------------------

export interface CalibrationRecord {
  version: 1;
  /** Iris-fit algorithm version used; a mismatch prompts recalibration. */
  fitVersion: number;
  irisMmLeft: number;
  irisMmRight: number;
  /** Number of valid frames aggregated into this record. */
  samples: number;
  /** Relative 1σ uncertainty of the stored iris size (includes systematic floor). */
  relSigma: number;
  capturedAt: string; // ISO date
  deviceId: string;
  referenceId: string; // which supported Canadian/U.S. coin was used
  /** Recent per-eye estimates; the stored value is their running median (§6.6). */
  historyLeft: number[];
  historyRight: number[];
}

// ---------------------------------------------------------------------------
// Measurement output
// ---------------------------------------------------------------------------

/** Per-frame PD sample produced during capture, fed to the aggregator. */
export interface FramePd {
  pdNearMm: number;
  pdFarMm: number;
  distanceMm: number;
  mmPerPx: number;
  halfLeftMm: number | null;
  halfRightMm: number | null;
  irisPxLeft: number;
  irisPxRight: number;
  scaleConfidence: number;
  refined: boolean;
  yawDeg: number;
  pitchDeg: number;
  fitResidual: number;
}

export type ConfidenceBand = "high" | "medium" | "low";

export interface MeasurementResult {
  /** Distance (far) PD — what glasses use. Primary number. */
  pdFarMm: number;
  /** Honest ± interval, includes scale-systematic uncertainty. */
  ciMm: number;
  confidence: ConfidenceBand;
  confidenceScore: number; // 0..1
  /** Near/reading PD at the configured reading distance. */
  pdNearMm: number;
  readingDistanceMm: number;
  monocularLeftMm: number | null;
  monocularRightMm: number | null;
  /** Median camera distance during capture (mm). */
  cameraDistanceMm: number;
  irisMmLeft: number | null;
  irisMmRight: number | null;
  framesUsed: number;
  framesCaptured: number;
  method: string; // e.g. "iris (coin-calibrated)"
  scaleProviderId: string;
  accuracyClass: AccuracyClass;
  capturedAt: string;
}

export interface RejectionSummary {
  /** Top failure reasons, most frequent first. */
  reasons: { failure: GateFailure; count: number }[];
  framesCaptured: number;
  framesValid: number;
}

export type MeasurementOutcome =
  | { ok: true; result: MeasurementResult }
  | { ok: false; rejection: RejectionSummary };
