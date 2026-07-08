/**
 * Per-frame quality gates (spec §5.7): reject, don't average garbage.
 *
 * Also home to the small grayscale image ops (blur / exposure metrics) so they
 * stay pure and Node-testable.
 */
import { CONFIG } from "../config";
import { estimateDistanceMm, focalLengthPx } from "./corrections";
import type {
  DeviceProfile,
  FrameQuality,
  GateFailure,
  Gray,
  HeadPose,
  IrisEllipse,
  Pt,
} from "./types";

// ---------------------------------------------------------------------------
// Grayscale ops
// ---------------------------------------------------------------------------

/** RGBA ImageData bytes → Gray (Rec.601 luma). */
export function toGray(data: Uint8ClampedArray, width: number, height: number): Gray {
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return { data: out, width, height };
}

/** Box-average downscale to a target height (metric normalization). */
export function downscaleGray(g: Gray, targetHeight: number): Gray {
  if (g.height <= targetHeight) return g;
  const k = Math.ceil(g.height / targetHeight);
  const w = Math.max(1, Math.floor(g.width / k));
  const h = Math.max(1, Math.floor(g.height / k));
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < k; dy++) {
        const row = (y * k + dy) * g.width + x * k;
        for (let dx = 0; dx < k; dx++) sum += g.data[row + dx];
      }
      out[y * w + x] = sum / (k * k);
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Variance of the 4-neighbour Laplacian — the standard focus/blur metric.
 * Input is downscaled to a fixed height first so one threshold works across
 * capture resolutions (spec §5.7 "sharpness").
 */
export function varianceOfLaplacian(g: Gray, normalizeHeight = 96): number {
  const img = downscaleGray(g, normalizeHeight);
  const { data, width: w, height: h } = img;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  const n = (w - 2) * (h - 2);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = data[i - 1] + data[i + 1] + data[i - w] + data[i + w] - 4 * data[i];
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Mean luminance (0..255). */
export function meanLuma(g: Gray): number {
  let sum = 0;
  for (let i = 0; i < g.data.length; i++) sum += g.data[i];
  return sum / g.data.length;
}

// ---------------------------------------------------------------------------
// Eye aspect ratio (blink gate)
// ---------------------------------------------------------------------------

/**
 * EAR over the classic 6-point eye set [outer, up1, up2, inner, low2, low1]:
 *     EAR = (|p1−p5| + |p2−p4|) / (2·|p0−p3|)
 * Open eyes ≈ 0.25–0.35; blink < ~0.15. MUST be computed in pixel coords —
 * normalized coords distort the ratio on non-square frames.
 */
export function computeEar(pts: Pt[]): number {
  if (pts.length !== 6) return 0;
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  const horiz = d(pts[0], pts[3]);
  if (horiz < 1e-6) return 0;
  return (d(pts[1], pts[5]) + d(pts[2], pts[4])) / (2 * horiz);
}

// ---------------------------------------------------------------------------
// Frame evaluation
// ---------------------------------------------------------------------------

export interface GateInput {
  earLeft: number;
  earRight: number;
  pose: HeadPose;
  irisLeft: IrisEllipse | null;
  irisRight: IrisEllipse | null;
  grayLeft: Gray | null;
  grayRight: Gray | null;
  imageWidthPx: number;
  imageHeightPx: number;
}

/**
 * Evaluates every gate for one frame. Injected into capture adapters so they
 * can emit complete VisionFrames while staying device-agnostic: the evaluator
 * carries the device profile and the current iris-size assumption (needed for
 * the distance gate).
 */
export class QualityEvaluator {
  constructor(
    private readonly deps: {
      profile: DeviceProfile;
      /** Current iris-mm assumption: calibrated value or population mean. */
      getIrisMm: () => number;
    },
  ) {}

  evaluate(input: GateInput): FrameQuality {
    const g = CONFIG.gates;
    const failures: GateFailure[] = [];

    const irisL = input.irisLeft;
    const irisR = input.irisRight;
    if (!irisL || !irisR) {
      failures.push("fit");
    }

    // Blink
    if (input.earLeft < g.minEar || input.earRight < g.minEar) failures.push("blink");

    // Pose
    if (Math.abs(input.pose.yawDeg) > g.maxYawDeg) failures.push("yaw");
    if (Math.abs(input.pose.pitchDeg) > g.maxPitchDeg) failures.push("pitch");
    if (Math.abs(input.pose.rollDeg) > g.maxRollDeg) failures.push("roll");

    // Distance (needs iris px + assumption)
    let distanceMm: number | null = null;
    if (irisL && irisR) {
      const meanIrisPx = (irisL.majorAxisPx + irisR.majorAxisPx) / 2;
      const f = focalLengthPx(this.deps.profile, input.imageWidthPx, input.imageHeightPx);
      distanceMm = estimateDistanceMm(f, this.deps.getIrisMm(), meanIrisPx);
      if (distanceMm !== null) {
        if (distanceMm < g.minDistanceMm) failures.push("too-close");
        else if (distanceMm > g.maxDistanceMm) failures.push("too-far");
      }

      // Fit residual + cross-eye consistency
      if (irisL.fitResidual > g.maxFitResidual || irisR.fitResidual > g.maxFitResidual) {
        failures.push("fit");
      }
      const mismatch = Math.abs(irisL.majorAxisPx - irisR.majorAxisPx) / meanIrisPx;
      if (mismatch > g.maxIrisMismatch) failures.push("iris-mismatch");
    }

    // Sharpness + exposure on eye ROIs
    let sharpL = 0;
    let sharpR = 0;
    let lumaL = 0;
    let lumaR = 0;
    if (input.grayLeft && input.grayRight) {
      sharpL = varianceOfLaplacian(input.grayLeft);
      sharpR = varianceOfLaplacian(input.grayRight);
      lumaL = meanLuma(input.grayLeft);
      lumaR = meanLuma(input.grayRight);
      if (sharpL < g.minSharpness || sharpR < g.minSharpness) failures.push("blur");
      if (lumaL < g.lumaMin || lumaR < g.lumaMin) failures.push("dark");
      else if (lumaL > g.lumaMax || lumaR > g.lumaMax) failures.push("bright");
    }

    const unique = [...new Set(failures)];
    return {
      earLeft: input.earLeft,
      earRight: input.earRight,
      yawDeg: input.pose.yawDeg,
      pitchDeg: input.pose.pitchDeg,
      rollDeg: input.pose.rollDeg,
      distanceMm,
      sharpnessLeft: sharpL,
      sharpnessRight: sharpR,
      lumaLeft: lumaL,
      lumaRight: lumaR,
      fitResidualLeft: irisL?.fitResidual ?? 1,
      fitResidualRight: irisR?.fitResidual ?? 1,
      passed: unique.length === 0,
      failures: unique,
    };
  }
}
