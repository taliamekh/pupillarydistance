import type { OracleFrameAnnotation, OracleSessionManifest } from "./contracts";
import {
  angularCoverageDegrees,
  convergenceNearToFarMm,
  ellipseAxisRatio,
  eyePlaneScaleMmPerPx,
  pointDistance,
} from "./geometry";
import { oracleReferenceById } from "./referenceCatalog";
import { validateOracleAnnotation, validateOracleSession } from "./validation";

export type OracleDecision = "insufficient-data" | "preliminary-go" | "no-go";

export interface OracleFrameResult {
  readonly annotationId: string;
  readonly frameId: string;
  readonly reviewPass: number;
  readonly clipId: string;
  readonly gripIndex: number;
  readonly timestampMs: number;
  readonly coinDiameterPx: number;
  readonly coinAxisRatio: number;
  readonly visibleRimCoverageDeg: number;
  readonly irisDiameterLeftPx: number;
  readonly irisDiameterRightPx: number;
  readonly pdPx: number;
  readonly millimetresPerPixelAtEyePlane: number;
  readonly depthCorrectionApplied: boolean;
  readonly nearPdMm: number;
  readonly distancePdMm: number | null;
  readonly errorMm: number | null;
  readonly absoluteErrorMm: number | null;
  readonly depthSensitivityAtFiveMm: number | null;
  readonly distanceSensitivityAtTwentyMm: number | null;
}

export interface OracleRequirements {
  readonly threeRegrips: boolean;
  readonly fiveFramesPerGrip: boolean;
  readonly trustworthyGroundTruth: boolean;
  readonly cameraDistanceRecorded: boolean;
  readonly coinDepthPlacementRecorded: boolean;
  readonly independentReviewAcrossThreeGrips: boolean;
  readonly allAnnotationsValid: boolean;
}

export interface OracleSummaryMetrics {
  readonly framesEvaluated: number;
  readonly medianDistancePdMm: number | null;
  readonly meanBiasMm: number | null;
  readonly meanAbsoluteErrorMm: number | null;
  readonly p95AbsoluteErrorMm: number | null;
  readonly repeatabilityStdDevMm: number | null;
  readonly regripMedianRangeMm: number | null;
  readonly maxFiveMmDepthSensitivityMm: number | null;
  readonly maxTwentyMmDistanceSensitivityMm: number | null;
  readonly minimumCoinDiameterPx: number | null;
  readonly minimumIrisDiameterPx: number | null;
  readonly minimumVisibleRimCoverageDeg: number | null;
  readonly independentlyReviewedFrames: number;
  readonly maxIndependentLabelRangeMm: number | null;
}

export interface OracleEvaluationReport {
  readonly schemaVersion: "1.0.0";
  readonly kind: "pd-oracle-evaluation";
  readonly generatedAtIso: string;
  readonly sessionId: string;
  readonly deviceClass: OracleSessionManifest["deviceClass"];
  readonly targetAbsoluteErrorMm: number;
  readonly decision: OracleDecision;
  readonly decisionExplanation: string;
  readonly evidenceLimitation: string;
  readonly requirements: OracleRequirements;
  readonly metrics: OracleSummaryMetrics;
  readonly frames: readonly OracleFrameResult[];
  readonly excludedAnnotations: readonly {
    readonly annotationId: string;
    readonly reason: "blink-or-partial-blink";
  }[];
  readonly validationErrors: readonly string[];
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

function mean(values: readonly number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function standardDeviation(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const average = mean(values)!;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function percentile95(values: readonly number[]): number | null {
  if (!values.length) return null;
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.max(0, Math.ceil(ordered.length * 0.95) - 1)];
}

function targetForDevice(deviceClass: OracleSessionManifest["deviceClass"]): number {
  return deviceClass === "desktop-webcam" || deviceClass === "replay" ? 1 : 0.7;
}

function maxNullable(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? Math.max(...present) : null;
}

export function evaluateOracleSession(
  session: OracleSessionManifest,
  annotations: readonly OracleFrameAnnotation[],
  generatedAtIso = new Date().toISOString(),
): OracleEvaluationReport {
  const validationErrors: string[] = [];
  const sessionValidation = validateOracleSession(session);
  validationErrors.push(...sessionValidation.errors.map((error) => `session: ${error}`));

  const clipById = new Map(session.clips.map((clip) => [clip.clipId, clip]));
  const frames: OracleFrameResult[] = [];
  const excludedAnnotations: { annotationId: string; reason: "blink-or-partial-blink" }[] = [];
  const annotationIds = new Set<string>();

  for (const annotation of annotations) {
    if (annotationIds.has(annotation.annotationId)) {
      validationErrors.push(`${annotation.annotationId}: annotationId is duplicated.`);
      continue;
    }
    annotationIds.add(annotation.annotationId);
    const annotationValidation = validateOracleAnnotation(annotation);
    validationErrors.push(
      ...annotationValidation.errors.map((error) => `${annotation.annotationId}: ${error}`),
    );
    if (!annotationValidation.ok) continue;
    const clip = clipById.get(annotation.clipId);
    if (!clip) {
      validationErrors.push(`${annotation.annotationId}: clipId is not present in the session manifest.`);
      continue;
    }
    if (annotation.sessionId !== session.sessionId) {
      validationErrors.push(`${annotation.annotationId}: sessionId does not match the manifest.`);
      continue;
    }
    if (annotation.referenceId !== clip.referenceId) {
      validationErrors.push(`${annotation.annotationId}: referenceId does not match its clip.`);
      continue;
    }
    if (annotation.timestampMs > clip.durationMs + 250) {
      validationErrors.push(`${annotation.annotationId}: timestamp is beyond the recorded clip.`);
      continue;
    }
    if (
      annotation.subjectLeftEye.blinkState !== "open" ||
      annotation.subjectRightEye.blinkState !== "open"
    ) {
      excludedAnnotations.push({
        annotationId: annotation.annotationId,
        reason: "blink-or-partial-blink",
      });
      continue;
    }

    const reference = oracleReferenceById(annotation.referenceId)!;
    const coinDiameterPx = annotation.coin.fullOuterRim.majorRadiusPx * 2;
    const pdPx = pointDistance(
      annotation.subjectLeftEye.fullIris.center,
      annotation.subjectRightEye.fullIris.center,
    );
    const eyeDistanceMm = clip.cameraDistanceMm;
    const offsetMm = clip.coinTowardCameraOffsetMm;
    const millimetresPerPixelAtEyePlane =
      eyeDistanceMm !== null && offsetMm !== null
        ? eyePlaneScaleMmPerPx({
            referenceDiameterMm: reference.diameterMm,
            referenceDiameterPx: coinDiameterPx,
            eyeDistanceMm,
            coinTowardCameraOffsetMm: offsetMm,
          })
        : reference.diameterMm / coinDiameterPx;
    const nearPdMm = pdPx * millimetresPerPixelAtEyePlane;
    const distancePdMm =
      eyeDistanceMm === null ? null : convergenceNearToFarMm(nearPdMm, eyeDistanceMm);
    const groundTruth = session.groundTruth.distancePdMm;
    const errorMm = distancePdMm === null || groundTruth === null ? null : distancePdMm - groundTruth;

    let depthSensitivityAtFiveMm: number | null = null;
    let distanceSensitivityAtTwentyMm: number | null = null;
    if (eyeDistanceMm !== null) {
      const recordedOffsetMm = offsetMm ?? 0;
      const baselineScale = eyePlaneScaleMmPerPx({
        referenceDiameterMm: reference.diameterMm,
        referenceDiameterPx: coinDiameterPx,
        eyeDistanceMm,
        coinTowardCameraOffsetMm: recordedOffsetMm,
      });
      const baselineFar = convergenceNearToFarMm(pdPx * baselineScale, eyeDistanceMm);
      const offsetScales = [-5, 5].map((offsetErrorMm) =>
        eyePlaneScaleMmPerPx({
          referenceDiameterMm: reference.diameterMm,
          referenceDiameterPx: coinDiameterPx,
          eyeDistanceMm,
          coinTowardCameraOffsetMm: recordedOffsetMm + offsetErrorMm,
        }),
      );
      depthSensitivityAtFiveMm = Math.max(
        ...offsetScales.map((scale) =>
          Math.abs(convergenceNearToFarMm(pdPx * scale, eyeDistanceMm) - baselineFar),
        ),
      );
      const distanceVariants = [eyeDistanceMm - 20, eyeDistanceMm + 20].filter(
        (distance) => distance > 13.5,
      );
      distanceSensitivityAtTwentyMm = Math.max(
        ...distanceVariants.map((distance) => {
          const scaleAtVariantDistance = eyePlaneScaleMmPerPx({
            referenceDiameterMm: reference.diameterMm,
            referenceDiameterPx: coinDiameterPx,
            eyeDistanceMm: distance,
            coinTowardCameraOffsetMm: recordedOffsetMm,
          });
          return Math.abs(
            convergenceNearToFarMm(pdPx * scaleAtVariantDistance, distance) - baselineFar,
          );
        }),
      );
    }

    frames.push({
      annotationId: annotation.annotationId,
      frameId: annotation.frameId,
      reviewPass: annotation.reviewPass,
      clipId: clip.clipId,
      gripIndex: clip.gripIndex,
      timestampMs: annotation.timestampMs,
      coinDiameterPx,
      coinAxisRatio: ellipseAxisRatio(annotation.coin.fullOuterRim),
      visibleRimCoverageDeg: angularCoverageDegrees(
        annotation.coin.fullOuterRim,
        annotation.coin.visibleRimPoints,
      ),
      irisDiameterLeftPx: annotation.subjectLeftEye.fullIris.majorRadiusPx * 2,
      irisDiameterRightPx: annotation.subjectRightEye.fullIris.majorRadiusPx * 2,
      pdPx,
      millimetresPerPixelAtEyePlane,
      depthCorrectionApplied: eyeDistanceMm !== null && offsetMm !== null,
      nearPdMm,
      distancePdMm,
      errorMm,
      absoluteErrorMm: errorMm === null ? null : Math.abs(errorMm),
      depthSensitivityAtFiveMm,
      distanceSensitivityAtTwentyMm,
    });
  }

  const primaryFrames = frames.filter((frame) => frame.reviewPass === 1);

  const grips = new Map<number, OracleFrameResult[]>();
  for (const frame of primaryFrames) {
    const group = grips.get(frame.gripIndex) ?? [];
    group.push(frame);
    grips.set(frame.gripIndex, group);
  }
  const gripMedians = [...grips.values()]
    .map((group) => median(group.map((frame) => frame.distancePdMm).filter((value): value is number => value !== null)))
    .filter((value): value is number => value !== null);
  const distanceValues = primaryFrames.map((frame) => frame.distancePdMm).filter((value): value is number => value !== null);
  const errors = primaryFrames.map((frame) => frame.errorMm).filter((value): value is number => value !== null);
  const absoluteErrors = primaryFrames
    .map((frame) => frame.absoluteErrorMm)
    .filter((value): value is number => value !== null);
  const minimumIrisDiameterPx = primaryFrames.length
    ? Math.min(...primaryFrames.flatMap((frame) => [frame.irisDiameterLeftPx, frame.irisDiameterRightPx]))
    : null;
  const reviewGroups = new Map<string, OracleFrameResult[]>();
  for (const frame of frames) {
    const group = reviewGroups.get(frame.frameId) ?? [];
    group.push(frame);
    reviewGroups.set(frame.frameId, group);
  }
  const independentlyReviewedGroups = [...reviewGroups.values()].filter(
    (group) => new Set(group.map((frame) => frame.reviewPass)).size >= 2,
  );
  const independentLabelRanges = independentlyReviewedGroups
    .map((group) => {
      const values = group
        .map((frame) => frame.distancePdMm)
        .filter((entry): entry is number => entry !== null);
      return values.length >= 2 ? Math.max(...values) - Math.min(...values) : null;
    })
    .filter((entry): entry is number => entry !== null);
  const independentlyReviewedGrips = new Set(
    independentlyReviewedGroups.flatMap((group) => group.map((frame) => frame.gripIndex)),
  );

  const metrics: OracleSummaryMetrics = {
    framesEvaluated: primaryFrames.length,
    medianDistancePdMm: median(distanceValues),
    meanBiasMm: mean(errors),
    meanAbsoluteErrorMm: mean(absoluteErrors),
    p95AbsoluteErrorMm: percentile95(absoluteErrors),
    repeatabilityStdDevMm: standardDeviation(distanceValues),
    regripMedianRangeMm:
      gripMedians.length >= 2 ? Math.max(...gripMedians) - Math.min(...gripMedians) : null,
    maxFiveMmDepthSensitivityMm: maxNullable(primaryFrames.map((frame) => frame.depthSensitivityAtFiveMm)),
    maxTwentyMmDistanceSensitivityMm: maxNullable(
      primaryFrames.map((frame) => frame.distanceSensitivityAtTwentyMm),
    ),
    minimumCoinDiameterPx: primaryFrames.length ? Math.min(...primaryFrames.map((frame) => frame.coinDiameterPx)) : null,
    minimumIrisDiameterPx,
    minimumVisibleRimCoverageDeg: primaryFrames.length
      ? Math.min(...primaryFrames.map((frame) => frame.visibleRimCoverageDeg))
      : null,
    independentlyReviewedFrames: independentlyReviewedGroups.length,
    maxIndependentLabelRangeMm: maxNullable(independentLabelRanges),
  };

  const requirements: OracleRequirements = {
    threeRegrips: grips.size >= 3,
    fiveFramesPerGrip:
      grips.size >= 3 && [...grips.values()].every((group) => group.length >= 5),
    trustworthyGroundTruth:
      session.groundTruth.distancePdMm !== null && session.groundTruth.method !== "unknown",
    cameraDistanceRecorded: session.clips.length > 0 && session.clips.every((clip) => clip.cameraDistanceMm !== null),
    coinDepthPlacementRecorded:
      session.clips.length > 0 && session.clips.every((clip) => clip.coinTowardCameraOffsetMm !== null),
    independentReviewAcrossThreeGrips: independentlyReviewedGrips.size >= 3,
    allAnnotationsValid:
      validationErrors.length === 0 &&
      annotations.length === frames.length + excludedAnnotations.length,
  };
  const requirementsMet = Object.values(requirements).every(Boolean);
  const targetAbsoluteErrorMm = targetForDevice(session.deviceClass);
  const accuracyPass =
    metrics.p95AbsoluteErrorMm !== null &&
    metrics.p95AbsoluteErrorMm <= targetAbsoluteErrorMm &&
    metrics.regripMedianRangeMm !== null &&
    metrics.regripMedianRangeMm <= targetAbsoluteErrorMm;
  const decision: OracleDecision = !requirementsMet
    ? "insufficient-data"
    : accuracyPass
      ? "preliminary-go"
      : "no-go";
  const decisionExplanation =
    decision === "insufficient-data"
      ? "The oracle cannot make a stop/go decision until every listed evidence requirement is true."
      : decision === "preliminary-go"
        ? "Perfect manual labels fit the prototype error target in this limited session. This permits model research, not a public accuracy claim."
        : "Even perfect manual labels miss the prototype error target. Change the filming protocol, reference placement, or accuracy claim before model training.";

  return {
    schemaVersion: "1.0.0",
    kind: "pd-oracle-evaluation",
    generatedAtIso,
    sessionId: session.sessionId,
    deviceClass: session.deviceClass,
    targetAbsoluteErrorMm,
    decision,
    decisionExplanation,
    evidenceLimitation:
      "One participant/session is feasibility evidence only. It cannot establish population accuracy or replace held-out physical validation.",
    requirements,
    metrics,
    frames,
    excludedAnnotations,
    validationErrors,
  };
}
