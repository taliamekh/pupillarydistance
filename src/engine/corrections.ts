/**
 * Distance estimate + convergence correction + undistort hook (spec §5.4–5.5).
 */
import { CONFIG } from "../config";
import type { DeviceProfile, Pt } from "./types";

/**
 * Focal length in pixels for the active stream (spec §5.4 priority order):
 *   1. Device profile's exact focalLengthPx(resolution) when known.
 *   2. Derived from the profile's horizontal FOV.
 *   3. Default FOV by form factor (phone front ≈ 60°, webcam ≈ 65°).
 *
 * The FOV applies to the sensor's LONG axis: portrait phone streams report
 * width < height, but the optics don't rotate — so we always derive f from the
 * longer dimension. Focal length in px is isotropic (square pixels assumed).
 *
 * D only feeds a small correction (needs ~±20% accuracy), so the FOV fallback
 * is acceptable; the confidence model reports lower confidence when no exact
 * focal length is known (via DeviceProfile.accuracyClass).
 */
export function focalLengthPx(profile: DeviceProfile, widthPx: number, heightPx: number): number {
  if (profile.focalLengthPx) {
    return profile.focalLengthPx({ w: widthPx, h: heightPx });
  }
  const hfovDeg =
    profile.horizontalFovDeg ??
    (profile.formFactor === "desktop" ? CONFIG.defaults.hfovDesktopDeg : CONFIG.defaults.hfovPhoneDeg);
  const longPx = Math.max(widthPx, heightPx);
  const halfRad = (hfovDeg * Math.PI) / 360;
  return longPx / 2 / Math.tan(halfRad);
}

/** Pinhole distance: D = f · irisMm / irisPx (spec §5.4). */
export function estimateDistanceMm(focalPx: number, irisMm: number, irisDiameterPx: number): number | null {
  if (!(focalPx > 0) || !(irisMm > 0) || !(irisDiameterPx > 1)) return null;
  return (focalPx * irisMm) / irisDiameterPx;
}

/**
 * Convergence correction (spec §5.5): the eyes are converged on the camera, so
 * the measured (near) PD underestimates the distance PD. With the eye rotation
 * centre sitting d ≈ 12 mm behind the pupil plane:
 *
 *     PD_far = PD_measured · D / (D − d)
 *
 * At D = 400 mm this is a ≈ +1.9 mm correction on a 60 mm PD.
 */
export function convergenceToFarMm(
  pdMeasuredMm: number,
  distanceMm: number,
  eyeRotationCenterMm: number = CONFIG.defaults.eyeRotationCenterMm,
): number {
  const denom = distanceMm - eyeRotationCenterMm;
  if (!(distanceMm > 0) || denom <= 1) return pdMeasuredMm; // gated upstream; defensive
  return (pdMeasuredMm * distanceMm) / denom;
}

/**
 * Near/reading PD at a given fixation distance (spec §5.5):
 *     PD_read = PD_far · (dist − d) / dist
 * Default reading distance 400 mm.
 */
export function farToNearMm(
  pdFarMm: number,
  readingDistanceMm: number = CONFIG.defaults.readingDistanceMm,
  eyeRotationCenterMm: number = CONFIG.defaults.eyeRotationCenterMm,
): number {
  if (!(readingDistanceMm > eyeRotationCenterMm)) return pdFarMm;
  return (pdFarMm * (readingDistanceMm - eyeRotationCenterMm)) / readingDistanceMm;
}

// ---------------------------------------------------------------------------
// Optional per-device undistortion (spec §4 "lens distortion" row)
// ---------------------------------------------------------------------------

export interface Intrinsics {
  focalPx: number;
  cx: number;
  cy: number;
  /** Brown–Conrady [k1, k2, p1, p2, k3]. */
  distortion: number[];
}

/**
 * Iteratively invert the Brown–Conrady distortion model to recover the ideal
 * (undistorted) pixel position of an observed point. Front cameras are mildly
 * distorted and faces are kept centred by the guidance oval, so this is a
 * refinement, not a requirement — it activates only when a DeviceProfile ships
 * measured coefficients.
 *
 * Principal point is assumed at the image centre unless a profile says
 * otherwise. // TODO(scale): per-device intrinsics from a checkerboard pass.
 */
export function undistortPoint(pt: Pt, intr: Intrinsics): Pt {
  const [k1 = 0, k2 = 0, p1 = 0, p2 = 0, k3 = 0] = intr.distortion;
  if (k1 === 0 && k2 === 0 && p1 === 0 && p2 === 0 && k3 === 0) return pt;

  // Normalized distorted coords.
  const xd = (pt.x - intr.cx) / intr.focalPx;
  const yd = (pt.y - intr.cy) / intr.focalPx;

  // Fixed-point iteration: x = (xd − tangential) / radial, starting at xd.
  let x = xd;
  let y = yd;
  for (let i = 0; i < 8; i++) {
    const r2 = x * x + y * y;
    const radial = 1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2;
    const dxT = 2 * p1 * x * y + p2 * (r2 + 2 * x * x);
    const dyT = p1 * (r2 + 2 * y * y) + 2 * p2 * x * y;
    x = (xd - dxT) / radial;
    y = (yd - dyT) / radial;
  }
  return { x: intr.cx + x * intr.focalPx, y: intr.cy + y * intr.focalPx };
}

/** Forward Brown–Conrady distortion — used by tests to verify the inverse. */
export function distortPoint(pt: Pt, intr: Intrinsics): Pt {
  const [k1 = 0, k2 = 0, p1 = 0, p2 = 0, k3 = 0] = intr.distortion;
  const x = (pt.x - intr.cx) / intr.focalPx;
  const y = (pt.y - intr.cy) / intr.focalPx;
  const r2 = x * x + y * y;
  const radial = 1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2;
  const xd = x * radial + 2 * p1 * x * y + p2 * (r2 + 2 * x * x);
  const yd = y * radial + p1 * (r2 + 2 * y * y) + 2 * p2 * x * y;
  return { x: intr.cx + xd * intr.focalPx, y: intr.cy + yd * intr.focalPx };
}

// ---------------------------------------------------------------------------
// Visual-axis (angle kappa) hook — NOT built in v1 (spec §10, §11)
// ---------------------------------------------------------------------------
//
// The iris/pupil centre tracks the OPTICAL axis; a corneal-reflex pupillometer
// tracks the VISUAL axis, which differs by angle kappa (~0.5 mm systematic,
// documented in VALIDATION.md). To close that gap later:
//
//   1. Flash a known on-screen target (or use the torch) and detect the first
//      Purkinje reflection (corneal glint) near each iris centre in the eye ROI.
//   2. The glint→pupil-centre offset at a known fixation geometry yields the
//      per-user kappa offset; apply it as a per-eye correction to the iris
//      centres before pdPx().
//
// export function applyPurkinjeKappaCorrection(...): Pt { ... }
