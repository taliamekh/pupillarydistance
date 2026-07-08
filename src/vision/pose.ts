/**
 * Head pose (yaw / pitch / roll) — spec §5.1.
 *
 * Primary source: MediaPipe's facial transformation matrix (canonical face →
 * camera space). Fallback: a coarse geometric estimate from landmark symmetry
 * (documented approximate — only used if the matrix is unavailable, e.g. an
 * adapter that can't provide it). Roll is additionally cross-checked from the
 * inter-ocular line, which is unambiguous in image space.
 *
 * Sign conventions vary between MediaPipe builds; the quality gates only use
 * |angle| (symmetric thresholds), and user-facing guidance derives roll
 * direction from the eye line — so we normalize magnitudes robustly and don't
 * fight the convention.
 */
import type { HeadPose, Pt } from "../engine/types";

const RAD2DEG = 180 / Math.PI;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

/** Fold an angle into (−90°, 90°] — a 180° flip is a convention, not a pose. */
function foldDeg(a: number): number {
  let x = a % 360;
  if (x > 180) x -= 360;
  if (x < -180) x += 360;
  if (x > 90) x -= 180;
  if (x < -90) x += 180;
  return x;
}

/**
 * Decompose a MediaPipe facial transformation matrix (16 floats) into Euler
 * angles.
 *
 * Layout auto-detection: for a rigid transform the bottom row is [0,0,0,1] and
 * the translation is decimetres from the camera, so whichever slot —
 * data[3,7,11] (row-major translation) vs data[12,13,14] (column-major
 * translation) — carries the larger magnitude IS the translation. This guards
 * against the row/column-major ambiguity across tasks-vision versions.
 */
export function poseFromTransformMatrix(data: ArrayLike<number>): HeadPose | null {
  if (!data || data.length !== 16) return null;
  const tRowMajor = Math.hypot(data[3], data[7], data[11]);
  const tColMajor = Math.hypot(data[12], data[13], data[14]);
  const columnMajor = tColMajor > tRowMajor;

  // R[row][col], with columns = face-local axes expressed in camera coords.
  const R = columnMajor
    ? [
        [data[0], data[4], data[8]],
        [data[1], data[5], data[9]],
        [data[2], data[6], data[10]],
      ]
    : [
        [data[0], data[1], data[2]],
        [data[4], data[5], data[6]],
        [data[8], data[9], data[10]],
      ];

  // Face z-axis (out of the face). For a frontal face it points along ±camera-z,
  // so its x / y components are ≈ sin(yaw) / sin(pitch) at small angles —
  // magnitude-correct regardless of the build's sign convention.
  const zx = R[0][2];
  const zy = R[1][2];
  const xx = R[0][0];
  const xy = R[1][0];

  const yawDeg = Math.asin(clamp(zx, -1, 1)) * RAD2DEG;
  const pitchDeg = Math.asin(clamp(zy, -1, 1)) * RAD2DEG;
  const rollDeg = foldDeg(Math.atan2(xy, xx) * RAD2DEG);

  if (!Number.isFinite(yawDeg) || !Number.isFinite(pitchDeg) || !Number.isFinite(rollDeg)) {
    return null;
  }
  return { yawDeg: foldDeg(yawDeg), pitchDeg: foldDeg(pitchDeg), rollDeg };
}

/**
 * Roll from the inter-ocular line (pixel coords, y down). 0° when level.
 * Unambiguous cross-check for the matrix decomposition and the source of the
 * "keep head level" guidance.
 */
export function rollFromEyeLine(irisLeftPx: Pt, irisRightPx: Pt): number {
  // Subject-left eye sits at larger image x in an unmirrored frame.
  return foldDeg(
    Math.atan2(irisLeftPx.y - irisRightPx.y, irisLeftPx.x - irisRightPx.x) * RAD2DEG,
  );
}

// Canonical landmark indices used by the geometric fallback.
const NOSE_TIP = 1;
const NASION = 168;
const RIGHT_EYE_OUTER = 33;
const RIGHT_EYE_INNER = 133;
const LEFT_EYE_INNER = 362;
const LEFT_EYE_OUTER = 263;

/**
 * Coarse geometric pose from landmark symmetry — yaw from the nose-tip's
 * horizontal position between the eye corners, pitch from the nasion→nose-tip
 * drop relative to the inter-ocular span. Calibrated only to first order
 * (≈ good to ±1–2° near frontal); fine for gating at ±2° but the matrix path
 * is strongly preferred.
 */
export function geometricPoseFallback(px: Pt[]): HeadPose {
  const outerR = px[RIGHT_EYE_OUTER];
  const outerL = px[LEFT_EYE_OUTER];
  const innerR = px[RIGHT_EYE_INNER];
  const innerL = px[LEFT_EYE_INNER];
  const nose = px[NOSE_TIP];
  const nasion = px[NASION];

  const span = Math.hypot(outerL.x - outerR.x, outerL.y - outerR.y);
  if (span < 1e-6) return { yawDeg: 90, pitchDeg: 90, rollDeg: 0 };

  // Roll straight from the eye line.
  const rollDeg = foldDeg(Math.atan2(outerL.y - outerR.y, outerL.x - outerR.x) * RAD2DEG);

  // De-rotate by roll so the symmetry measures are axis-aligned.
  const cr = Math.cos((-rollDeg * Math.PI) / 180);
  const sr = Math.sin((-rollDeg * Math.PI) / 180);
  const rot = (p: Pt): Pt => ({ x: p.x * cr - p.y * sr, y: p.x * sr + p.y * cr });
  const nR = rot(innerR);
  const nL = rot(innerL);
  const nT = rot(nose);
  const nN = rot(nasion);

  // Yaw: nose tip should bisect the inner corners when frontal. The nose tip
  // sticks out ~0.55× the half-inter-ocular distance, so the offset per radian
  // of yaw ≈ that depth; first-order inversion below. tune
  const mid = (nR.x + nL.x) / 2;
  const halfSpan = Math.abs(nL.x - nR.x) / 2;
  const yawDeg = foldDeg(Math.asin(clamp((nT.x - mid) / (1.1 * halfSpan), -1, 1)) * RAD2DEG);

  // Pitch: nasion→nose-tip vertical drop is ≈ 0.62× inter-ocular span when
  // frontal for the canonical face; deviations map to pitch. tune
  const drop = (nT.y - nN.y) / span;
  const pitchDeg = foldDeg(Math.asin(clamp((drop - 0.62) / 1.0, -1, 1)) * RAD2DEG);

  return { yawDeg, pitchDeg, rollDeg };
}
