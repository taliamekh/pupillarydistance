import type {
  AffineTransform2D,
  Point2D,
  Rect2D,
  Size2D,
} from "./contracts";

export const IDENTITY_TRANSFORM: AffineTransform2D = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

export function applyTransform(transform: AffineTransform2D, point: Point2D): Point2D {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
}

/** Return a transform that applies `before` first and `after` second. */
export function composeTransforms(
  after: AffineTransform2D,
  before: AffineTransform2D,
): AffineTransform2D {
  return {
    a: after.a * before.a + after.c * before.b,
    b: after.b * before.a + after.d * before.b,
    c: after.a * before.c + after.c * before.d,
    d: after.b * before.c + after.d * before.d,
    e: after.a * before.e + after.c * before.f + after.e,
    f: after.b * before.e + after.d * before.f + after.f,
  };
}

export function invertTransform(transform: AffineTransform2D): AffineTransform2D {
  const determinant = transform.a * transform.d - transform.b * transform.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
    throw new Error("Coordinate transform is not invertible.");
  }

  return {
    a: transform.d / determinant,
    b: -transform.b / determinant,
    c: -transform.c / determinant,
    d: transform.a / determinant,
    e: (transform.c * transform.f - transform.d * transform.e) / determinant,
    f: (transform.b * transform.e - transform.a * transform.f) / determinant,
  };
}

function translation(x: number, y: number): AffineTransform2D {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function scale(x: number, y: number): AffineTransform2D {
  return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 };
}

function rotation(
  degrees: 0 | 90 | 180 | 270,
  source: Size2D,
): { transform: AffineTransform2D; output: Size2D } {
  switch (degrees) {
    case 0:
      return { transform: IDENTITY_TRANSFORM, output: source };
    case 90:
      return {
        transform: { a: 0, b: 1, c: -1, d: 0, e: source.height, f: 0 },
        output: { width: source.height, height: source.width },
      };
    case 180:
      return {
        transform: { a: -1, b: 0, c: 0, d: -1, e: source.width, f: source.height },
        output: source,
      };
    case 270:
      return {
        transform: { a: 0, b: -1, c: 1, d: 0, e: 0, f: source.width },
        output: { width: source.height, height: source.width },
      };
  }
}

function assertPositiveSize(label: string, size: Size2D): void {
  if (
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    throw new Error(`${label} must have positive finite dimensions.`);
  }
}

export interface CameraDisplayTransformOptions {
  readonly cameraSize: Size2D;
  readonly cameraCrop?: Rect2D;
  readonly rotationDegrees: 0 | 90 | 180 | 270;
  readonly mirroredForDisplay: boolean;
  readonly displaySize: Size2D;
}

export interface CoordinateTransformPair {
  readonly cameraToDisplay: AffineTransform2D;
  readonly displayToCamera: AffineTransform2D;
  readonly cameraCrop: Rect2D;
  readonly rotatedCropSize: Size2D;
}

/**
 * Build the only supported camera-to-display mapping. Measurement code keeps
 * camera coordinates; mirroring exists solely in this explicit display map.
 */
export function createCameraDisplayTransform(
  options: CameraDisplayTransformOptions,
): CoordinateTransformPair {
  assertPositiveSize("Camera", options.cameraSize);
  assertPositiveSize("Display", options.displaySize);

  const crop = options.cameraCrop ?? {
    x: 0,
    y: 0,
    width: options.cameraSize.width,
    height: options.cameraSize.height,
  };
  assertPositiveSize("Camera crop", crop);

  if (
    crop.x < 0 ||
    crop.y < 0 ||
    crop.x + crop.width > options.cameraSize.width ||
    crop.y + crop.height > options.cameraSize.height
  ) {
    throw new Error("Camera crop must stay inside the original camera frame.");
  }

  const cropped = translation(-crop.x, -crop.y);
  const rotated = rotation(options.rotationDegrees, crop);
  const mirrored: AffineTransform2D = options.mirroredForDisplay
    ? { a: -1, b: 0, c: 0, d: 1, e: rotated.output.width, f: 0 }
    : IDENTITY_TRANSFORM;
  const fitted = scale(
    options.displaySize.width / rotated.output.width,
    options.displaySize.height / rotated.output.height,
  );

  const cameraToDisplay = composeTransforms(
    fitted,
    composeTransforms(mirrored, composeTransforms(rotated.transform, cropped)),
  );

  return {
    cameraToDisplay,
    displayToCamera: invertTransform(cameraToDisplay),
    cameraCrop: crop,
    rotatedCropSize: rotated.output,
  };
}
