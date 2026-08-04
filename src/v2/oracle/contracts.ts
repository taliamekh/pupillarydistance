import type { DeviceCapabilityProfile, Point2D, Size2D } from "../shared/contracts";
import type { OracleReferenceId } from "./referenceCatalog";

export const ORACLE_SCHEMA_VERSION = "1.0.0" as const;

export type OracleConsentClass = "local-only" | "public-sanitized";
export type OracleDeviceClass = "desktop-webcam" | "phone-browser" | "tablet-browser" | "replay";
export type GazeTarget = "camera-lens" | "screen-target";
export type GroundTruthMethod =
  | "pupillometer"
  | "optician-prescription"
  | "manual-ruler"
  | "unknown";

export interface OracleGroundTruth {
  readonly distancePdMm: number | null;
  readonly monocularLeftMm: number | null;
  readonly monocularRightMm: number | null;
  readonly method: GroundTruthMethod;
  readonly estimatedUncertaintyMm: number | null;
  readonly measuredAtIso: string | null;
}

export interface OracleConsent {
  readonly class: OracleConsentClass;
  readonly faceAndEyeMedia: true;
  readonly productionUploadAllowed: false;
  readonly publicUploadAllowed: boolean;
  readonly capturedByParticipantOrOwner: boolean;
  readonly consentRecordedAtIso: string;
}

export interface OracleCameraSettings {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly frameRate: number | null;
  readonly facingMode: string | null;
  readonly resizeMode: string | null;
  readonly deviceIdRecorded: false;
}

export interface OracleClipManifest {
  readonly clipId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly recordedAtIso: string;
  readonly durationMs: number;
  readonly gripIndex: number;
  readonly referenceId: OracleReferenceId;
  readonly gazeTarget: GazeTarget;
  /** Approximate lens-to-eye-plane distance measured by the operator. */
  readonly cameraDistanceMm: number | null;
  /** Positive means the coin was closer to the lens than the eye plane. */
  readonly coinTowardCameraOffsetMm: number | null;
  readonly camera: OracleCameraSettings;
  readonly notes: string;
}

export interface OracleSessionManifest {
  readonly schemaVersion: typeof ORACLE_SCHEMA_VERSION;
  readonly kind: "pd-oracle-session";
  readonly sessionId: string;
  /** Random pseudonym; personal names and contact information are forbidden. */
  readonly participantId: string;
  readonly createdAtIso: string;
  readonly consent: OracleConsent;
  readonly deviceClass: OracleDeviceClass;
  readonly capabilities: DeviceCapabilityProfile;
  readonly groundTruth: OracleGroundTruth;
  readonly clips: readonly OracleClipManifest[];
}

export interface OracleEllipse {
  readonly center: Point2D;
  readonly majorRadiusPx: number;
  readonly minorRadiusPx: number;
  readonly rotationRadians: number;
}

export type BlinkState = "open" | "partial-blink" | "closed";
export type EyelidCoverage = "low" | "normal" | "high";

export interface OracleEyeAnnotation {
  readonly fullIris: OracleEllipse;
  readonly blinkState: BlinkState;
  readonly eyelidCoverage: EyelidCoverage;
  readonly reflection: "none" | "minor" | "strong";
}

export interface OracleCoinAnnotation {
  readonly fullOuterRim: OracleEllipse;
  readonly visibleRimPoints: readonly Point2D[];
  readonly fingertipOcclusion: "none" | "one-edge" | "two-edges" | "more-than-two-edges";
  readonly tiltAssessment: "front-facing" | "mild" | "strong";
}

export interface OracleFrameAnnotation {
  readonly schemaVersion: typeof ORACLE_SCHEMA_VERSION;
  readonly kind: "pd-oracle-frame-annotation";
  readonly annotationId: string;
  readonly sessionId: string;
  readonly clipId: string;
  readonly sourceVideoFileName: string;
  readonly frameId: string;
  readonly timestampMs: number;
  readonly originalSize: Size2D;
  readonly annotatorId: string;
  readonly reviewPass: number;
  readonly referenceId: OracleReferenceId;
  readonly coin: OracleCoinAnnotation;
  /** Subject-left eye, which may appear on image-right in an unmirrored frame. */
  readonly subjectLeftEye: OracleEyeAnnotation;
  /** Subject-right eye, which may appear on image-left in an unmirrored frame. */
  readonly subjectRightEye: OracleEyeAnnotation;
  readonly quality: {
    readonly blur: "clear" | "mild" | "strong";
    readonly exposure: "good" | "dark" | "bright";
    readonly glasses: boolean;
    readonly headPose: "front-facing" | "mild" | "strong";
  };
  readonly notes: string;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}
