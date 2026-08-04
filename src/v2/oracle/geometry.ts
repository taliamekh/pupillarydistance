import type { Point2D } from "../shared/contracts";
import type { OracleEllipse } from "./contracts";

export function pointDistance(left: Point2D, right: Point2D): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

export function ellipseFromHandles(
  center: Point2D,
  majorEdge: Point2D,
  minorEdge: Point2D,
): OracleEllipse {
  const majorRadiusPx = pointDistance(center, majorEdge);
  if (!Number.isFinite(majorRadiusPx) || majorRadiusPx <= 0) {
    throw new Error("The major-axis handle must be away from the ellipse centre.");
  }

  const rotationRadians = Math.atan2(majorEdge.y - center.y, majorEdge.x - center.x);
  const perpendicular = {
    x: -Math.sin(rotationRadians),
    y: Math.cos(rotationRadians),
  };
  const minorVector = { x: minorEdge.x - center.x, y: minorEdge.y - center.y };
  const minorRadiusPx = Math.abs(
    minorVector.x * perpendicular.x + minorVector.y * perpendicular.y,
  );
  if (!Number.isFinite(minorRadiusPx) || minorRadiusPx <= 0) {
    throw new Error("The minor-axis handle must be away from the major axis.");
  }

  if (minorRadiusPx > majorRadiusPx) {
    return {
      center,
      majorRadiusPx: minorRadiusPx,
      minorRadiusPx: majorRadiusPx,
      rotationRadians: rotationRadians + Math.PI / 2,
    };
  }

  return { center, majorRadiusPx, minorRadiusPx, rotationRadians };
}

export function ellipsePoint(ellipse: OracleEllipse, angleRadians: number): Point2D {
  const localX = ellipse.majorRadiusPx * Math.cos(angleRadians);
  const localY = ellipse.minorRadiusPx * Math.sin(angleRadians);
  const cos = Math.cos(ellipse.rotationRadians);
  const sin = Math.sin(ellipse.rotationRadians);
  return {
    x: ellipse.center.x + localX * cos - localY * sin,
    y: ellipse.center.y + localX * sin + localY * cos,
  };
}

export function ellipseAxisRatio(ellipse: OracleEllipse): number {
  return ellipse.minorRadiusPx / ellipse.majorRadiusPx;
}

export function angularCoverageDegrees(
  ellipse: OracleEllipse,
  points: readonly Point2D[],
): number {
  if (points.length < 2) return 0;
  const cos = Math.cos(-ellipse.rotationRadians);
  const sin = Math.sin(-ellipse.rotationRadians);
  const angles = points
    .map((point) => {
      const dx = point.x - ellipse.center.x;
      const dy = point.y - ellipse.center.y;
      const localX = dx * cos - dy * sin;
      const localY = dx * sin + dy * cos;
      return Math.atan2(localY / ellipse.minorRadiusPx, localX / ellipse.majorRadiusPx);
    })
    .map((angle) => (angle < 0 ? angle + Math.PI * 2 : angle))
    .sort((left, right) => left - right);

  let largestGap = 0;
  for (let index = 0; index < angles.length; index++) {
    const current = angles[index];
    const next = index === angles.length - 1 ? angles[0] + Math.PI * 2 : angles[index + 1];
    largestGap = Math.max(largestGap, next - current);
  }
  return ((Math.PI * 2 - largestGap) * 180) / Math.PI;
}

export function convergenceNearToFarMm(
  nearPdMm: number,
  cameraDistanceMm: number,
  eyeRotationCenterMm = 13.5,
): number {
  if (cameraDistanceMm <= eyeRotationCenterMm) {
    throw new Error("Camera distance must exceed the eye rotation-centre distance.");
  }
  return nearPdMm * (cameraDistanceMm / (cameraDistanceMm - eyeRotationCenterMm));
}

export function eyePlaneScaleMmPerPx(options: {
  readonly referenceDiameterMm: number;
  readonly referenceDiameterPx: number;
  readonly eyeDistanceMm: number;
  readonly coinTowardCameraOffsetMm: number;
}): number {
  const coinDistanceMm = options.eyeDistanceMm - options.coinTowardCameraOffsetMm;
  if (options.referenceDiameterPx <= 0 || coinDistanceMm <= 0) {
    throw new Error("Reference diameter and coin distance must be positive.");
  }
  return (
    (options.referenceDiameterMm / options.referenceDiameterPx) *
    (options.eyeDistanceMm / coinDistanceMm)
  );
}
