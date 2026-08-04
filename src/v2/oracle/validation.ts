import { oracleReferenceById } from "./referenceCatalog";
import { ORACLE_SCHEMA_VERSION, type ValidationResult } from "./contracts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function nullablePositiveNumber(value: unknown): boolean {
  return value === null || positiveNumber(value);
}

function validateEllipse(value: unknown, path: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${path} must be an ellipse object.`);
    return;
  }
  const center = value.center;
  if (
    !isRecord(center) ||
    typeof center.x !== "number" ||
    !Number.isFinite(center.x) ||
    typeof center.y !== "number" ||
    !Number.isFinite(center.y)
  ) {
    errors.push(`${path}.center must contain finite x/y coordinates.`);
  }
  if (!positiveNumber(value.majorRadiusPx)) errors.push(`${path}.majorRadiusPx must be positive.`);
  if (!positiveNumber(value.minorRadiusPx)) errors.push(`${path}.minorRadiusPx must be positive.`);
  const majorRadiusPx = value.majorRadiusPx;
  const minorRadiusPx = value.minorRadiusPx;
  if (
    typeof majorRadiusPx === "number" &&
    typeof minorRadiusPx === "number" &&
    positiveNumber(majorRadiusPx) &&
    positiveNumber(minorRadiusPx) &&
    minorRadiusPx > majorRadiusPx
  ) {
    errors.push(`${path}.minorRadiusPx cannot exceed majorRadiusPx.`);
  }
  if (typeof value.rotationRadians !== "number" || !Number.isFinite(value.rotationRadians)) {
    errors.push(`${path}.rotationRadians must be finite.`);
  }
}

export function validateOracleSession(value: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ["Session manifest must be a JSON object."] };

  if (value.schemaVersion !== ORACLE_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${ORACLE_SCHEMA_VERSION}.`);
  }
  if (value.kind !== "pd-oracle-session") errors.push("kind must be pd-oracle-session.");
  if (typeof value.sessionId !== "string" || value.sessionId.length < 8) {
    errors.push("sessionId must be a generated pseudonymous ID.");
  }
  if (
    typeof value.participantId !== "string" ||
    !/^participant-[a-z0-9-]{6,}$/i.test(value.participantId)
  ) {
    errors.push("participantId must be a generated participant- ID, not a personal name.");
  }
  if (!isRecord(value.consent)) {
    errors.push("consent is required.");
  } else {
    if (!(["local-only", "public-sanitized"] as unknown[]).includes(value.consent.class)) {
      errors.push("consent.class must be local-only or public-sanitized.");
    }
    if (value.consent.faceAndEyeMedia !== true) errors.push("Face/eye media consent must be explicit.");
    if (value.consent.productionUploadAllowed !== false) {
      errors.push("Production upload must remain false.");
    }
    if (value.consent.class === "local-only" && value.consent.publicUploadAllowed !== false) {
      errors.push("Local-only sessions cannot allow public upload.");
    }
  }
  if (!isRecord(value.groundTruth)) {
    errors.push("groundTruth is required, even when its values are initially null.");
  } else {
    if (!nullablePositiveNumber(value.groundTruth.distancePdMm)) {
      errors.push("groundTruth.distancePdMm must be null or positive.");
    }
    if (!nullablePositiveNumber(value.groundTruth.estimatedUncertaintyMm)) {
      errors.push("groundTruth.estimatedUncertaintyMm must be null or positive.");
    }
  }
  if (!Array.isArray(value.clips)) {
    errors.push("clips must be an array.");
  } else {
    const clipIds = new Set<string>();
    const fileNames = new Set<string>();
    value.clips.forEach((clip, index) => {
      const path = `clips[${index}]`;
      if (!isRecord(clip)) {
        errors.push(`${path} must be an object.`);
        return;
      }
      if (typeof clip.clipId !== "string" || clip.clipId.length < 8) {
        errors.push(`${path}.clipId is invalid.`);
      } else if (clipIds.has(clip.clipId)) {
        errors.push(`${path}.clipId is duplicated.`);
      } else clipIds.add(clip.clipId);
      if (typeof clip.fileName !== "string" || !clip.fileName) {
        errors.push(`${path}.fileName is required.`);
      } else if (fileNames.has(clip.fileName)) {
        errors.push(`${path}.fileName is duplicated.`);
      } else fileNames.add(clip.fileName);
      if (!oracleReferenceById(String(clip.referenceId))) {
        errors.push(`${path}.referenceId is not a supported Canadian/U.S. coin.`);
      }
      if (!Number.isInteger(clip.gripIndex) || Number(clip.gripIndex) < 1) {
        errors.push(`${path}.gripIndex must be a positive integer.`);
      }
      if (!positiveNumber(clip.durationMs)) errors.push(`${path}.durationMs must be positive.`);
      if (!nullablePositiveNumber(clip.cameraDistanceMm)) {
        errors.push(`${path}.cameraDistanceMm must be null or positive.`);
      }
      if (
        clip.coinTowardCameraOffsetMm !== null &&
        (typeof clip.coinTowardCameraOffsetMm !== "number" ||
          !Number.isFinite(clip.coinTowardCameraOffsetMm))
      ) {
        errors.push(`${path}.coinTowardCameraOffsetMm must be null or finite.`);
      }
      if (!isRecord(clip.camera) || !positiveNumber(clip.camera.widthPx) || !positiveNumber(clip.camera.heightPx)) {
        errors.push(`${path}.camera must record positive original dimensions.`);
      }
    });
  }
  return { ok: errors.length === 0, errors };
}

export function validateOracleAnnotation(value: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ["Annotation must be a JSON object."] };

  if (value.schemaVersion !== ORACLE_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${ORACLE_SCHEMA_VERSION}.`);
  }
  if (value.kind !== "pd-oracle-frame-annotation") {
    errors.push("kind must be pd-oracle-frame-annotation.");
  }
  for (const key of ["annotationId", "sessionId", "clipId", "frameId", "annotatorId"] as const) {
    if (typeof value[key] !== "string" || value[key].length < 3) errors.push(`${key} is required.`);
  }
  if (!positiveNumber(value.timestampMs) && value.timestampMs !== 0) {
    errors.push("timestampMs must be zero or positive.");
  }
  if (!isRecord(value.originalSize) || !positiveNumber(value.originalSize.width) || !positiveNumber(value.originalSize.height)) {
    errors.push("originalSize must contain positive width/height.");
  }
  if (!oracleReferenceById(String(value.referenceId))) {
    errors.push("referenceId is not a supported Canadian/U.S. coin.");
  }
  if (!isRecord(value.coin)) {
    errors.push("coin annotation is required.");
  } else {
    validateEllipse(value.coin.fullOuterRim, "coin.fullOuterRim", errors);
    if (!Array.isArray(value.coin.visibleRimPoints) || value.coin.visibleRimPoints.length < 2) {
      errors.push("coin.visibleRimPoints needs at least two independently visible edge points.");
    }
  }
  for (const eyeKey of ["subjectLeftEye", "subjectRightEye"] as const) {
    const eye = value[eyeKey];
    if (!isRecord(eye)) errors.push(`${eyeKey} annotation is required.`);
    else {
      validateEllipse(eye.fullIris, `${eyeKey}.fullIris`, errors);
      if (!(["open", "partial-blink", "closed"] as unknown[]).includes(eye.blinkState)) {
        errors.push(`${eyeKey}.blinkState is invalid.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
