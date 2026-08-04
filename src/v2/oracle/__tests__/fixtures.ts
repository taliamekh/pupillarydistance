import { browserCapabilityProfile } from "../../capture/browserCapabilities";
import type { OracleFrameAnnotation, OracleSessionManifest } from "../contracts";
import { ORACLE_SCHEMA_VERSION } from "../contracts";
import { ellipsePoint } from "../geometry";

const createdAt = "2026-08-03T12:00:00.000Z";

export function oracleSessionFixture(): OracleSessionManifest {
  return {
    schemaVersion: ORACLE_SCHEMA_VERSION,
    kind: "pd-oracle-session",
    sessionId: "session-fixture-001",
    participantId: "participant-fixture-001",
    createdAtIso: createdAt,
    consent: {
      class: "local-only",
      faceAndEyeMedia: true,
      productionUploadAllowed: false,
      publicUploadAllowed: false,
      capturedByParticipantOrOwner: true,
      consentRecordedAtIso: createdAt,
    },
    deviceClass: "desktop-webcam",
    capabilities: browserCapabilityProfile(
      {
        rgbCameraApi: true,
        secureContext: true,
        webWorker: true,
        offscreenCanvas: true,
        wasm: true,
        webgpu: false,
      },
      createdAt,
    ),
    groundTruth: {
      distancePdMm: 64,
      monocularLeftMm: null,
      monocularRightMm: null,
      method: "optician-prescription",
      estimatedUncertaintyMm: 0.5,
      measuredAtIso: "2026-07-01T12:00:00.000Z",
    },
    clips: [1, 2, 3].map((gripIndex) => ({
      clipId: `clip-fixture-00${gripIndex}`,
      fileName: `session-fixture-001-grip-${gripIndex}.webm`,
      mimeType: "video/webm",
      recordedAtIso: createdAt,
      durationMs: 8000,
      gripIndex,
      referenceId: "cad-toonie",
      gazeTarget: "camera-lens",
      cameraDistanceMm: 400,
      coinTowardCameraOffsetMm: 0,
      camera: {
        widthPx: 1280,
        heightPx: 720,
        frameRate: 30,
        facingMode: "user",
        resizeMode: "none",
        deviceIdRecorded: false,
      },
      notes: "Synthetic fixture only.",
    })),
  };
}

export function oracleAnnotationFixture(options: {
  readonly gripIndex: number;
  readonly frameIndex: number;
  readonly distancePdMm?: number;
  readonly reviewPass?: number;
}): OracleFrameAnnotation {
  const distancePdMm = options.distancePdMm ?? 64 + (options.gripIndex - 2) * 0.08;
  const cameraDistanceMm = 400;
  const nearPdMm = distancePdMm * ((cameraDistanceMm - 13.5) / cameraDistanceMm);
  const coinDiameterPx = 140;
  const millimetresPerPixel = 28 / coinDiameterPx;
  const pdPx = nearPdMm / millimetresPerPixel;
  const coinEllipse = {
    center: { x: 970, y: 360 },
    majorRadiusPx: coinDiameterPx / 2,
    minorRadiusPx: 64,
    rotationRadians: 0.08,
  };
  const iris = (centerX: number) => ({
    fullIris: {
      center: { x: centerX, y: 300 },
      majorRadiusPx: 24,
      minorRadiusPx: 21,
      rotationRadians: 0.02,
    },
    blinkState: "open" as const,
    eyelidCoverage: "normal" as const,
    reflection: "minor" as const,
  });
  const reviewPass = options.reviewPass ?? 1;
  const annotationId = `annotation-${options.gripIndex}-${options.frameIndex}-pass-${reviewPass}`;
  return {
    schemaVersion: ORACLE_SCHEMA_VERSION,
    kind: "pd-oracle-frame-annotation",
    annotationId,
    sessionId: "session-fixture-001",
    clipId: `clip-fixture-00${options.gripIndex}`,
    sourceVideoFileName: `session-fixture-001-grip-${options.gripIndex}.webm`,
    frameId: `grip-${options.gripIndex}-frame-${options.frameIndex}`,
    timestampMs: options.frameIndex * 1000,
    originalSize: { width: 1280, height: 720 },
    annotatorId: "annotator-owner",
    reviewPass,
    referenceId: "cad-toonie",
    coin: {
      fullOuterRim: coinEllipse,
      visibleRimPoints: [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].map((angle) =>
        ellipsePoint(coinEllipse, angle),
      ),
      fingertipOcclusion: "two-edges",
      tiltAssessment: "mild",
    },
    subjectLeftEye: iris(400 + pdPx / 2),
    subjectRightEye: iris(400 - pdPx / 2),
    quality: { blur: "clear", exposure: "good", glasses: false, headPose: "front-facing" },
    notes: "Synthetic fixture only.",
  };
}

export function completeAnnotationFixtureSet(): OracleFrameAnnotation[] {
  return [1, 2, 3].flatMap((gripIndex) => [
    ...[1, 2, 3, 4, 5].map((frameIndex) => oracleAnnotationFixture({ gripIndex, frameIndex })),
    oracleAnnotationFixture({
      gripIndex,
      frameIndex: 1,
      reviewPass: 2,
      distancePdMm: 64 + (gripIndex - 2) * 0.08 + 0.03,
    }),
  ]);
}
