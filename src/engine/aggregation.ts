/**
 * Multi-frame aggregation + confidence model (spec §5.8).
 *
 * Result = median of per-frame PD_far with 2.5×MAD outlier rejection. The
 * reported ± is honest: it combines the statistical spread with the
 * scale-systematic uncertainty (population iris assumption or calibration
 * quality), so an uncalibrated measurement can never pretend to be ±0.2 mm.
 */
import { CONFIG } from "../config";
import type {
  AccuracyClass,
  ConfidenceBand,
  FramePd,
  GateFailure,
  MeasurementOutcome,
  RejectionSummary,
} from "./types";

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Median absolute deviation (raw, not σ-scaled). */
export function mad(values: number[], med = median(values)): number {
  return median(values.map((v) => Math.abs(v - med)));
}

export function std(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const varSum = values.reduce((a, b) => a + (b - mean) * (b - mean), 0);
  return Math.sqrt(varSum / (n - 1));
}

/** Indices of values within k×MAD of the median (all, when MAD ≈ 0). */
export function inlierIndices(values: number[], k: number): number[] {
  const med = median(values);
  const m = mad(values, med);
  if (m < 1e-9) {
    // Perfectly tight cluster — everything is an inlier.
    return values.map((_, i) => i);
  }
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (Math.abs(values[i] - med) <= k * m) out.push(i);
  }
  return out;
}

export interface AggregationContext {
  scaleProviderId: string;
  /** Human-readable method, e.g. "iris (coin-calibrated)". */
  methodLabel: string;
  /** Relative 1σ systematic uncertainty of the px→mm scale. */
  scaleRelSigma: number;
  accuracyClass: AccuracyClass;
  readingDistanceMm: number;
  /** Histogram of gate failures over the capture window (for guidance). */
  failureCounts: Partial<Record<GateFailure, number>>;
  framesCaptured: number;
}

function rejection(ctx: AggregationContext, framesValid: number): RejectionSummary {
  const reasons = (Object.entries(ctx.failureCounts) as [GateFailure, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([failure, count]) => ({ failure, count }));
  return { reasons, framesCaptured: ctx.framesCaptured, framesValid };
}

export function aggregateMeasurement(samples: FramePd[], ctx: AggregationContext): MeasurementOutcome {
  if (samples.length < CONFIG.capture.minFrames) {
    return { ok: false, rejection: rejection(ctx, samples.length) };
  }

  // Median + MAD outlier rejection on PD_far, then recompute (spec §5.8).
  const pdFarAll = samples.map((s) => s.pdFarMm);
  const keep = inlierIndices(pdFarAll, 2.5);
  if (keep.length < CONFIG.capture.minFrames) {
    return { ok: false, rejection: rejection(ctx, keep.length) };
  }
  const kept = keep.map((i) => samples[i]);
  const pdFarKept = kept.map((s) => s.pdFarMm);

  const pdFar = median(pdFarKept);
  const n = pdFarKept.length;

  // Statistical CI: larger of 1.5×MAD and std/√N (spec §5.8), floored at a
  // quarter-pixel-ish resolution limit.
  const statCi = Math.max(
    1.5 * mad(pdFarKept),
    std(pdFarKept) / Math.sqrt(n),
    CONFIG.confidence.ciFloorMm,
  );
  // Honest CI: add the scale-systematic term in quadrature. This is what keeps
  // an uncalibrated (population-iris) result at ±2.5 mm instead of a
  // misleading ±0.3 mm.
  const sysCi = pdFar * ctx.scaleRelSigma;
  const ciMm = Math.sqrt(statCi * statCi + sysCi * sysCi);

  // Secondary aggregates.
  const cameraDistanceMm = median(kept.map((s) => s.distanceMm));
  const halvesL = kept.map((s) => s.halfLeftMm).filter((v): v is number => v !== null);
  const halvesR = kept.map((s) => s.halfRightMm).filter((v): v is number => v !== null);
  const monocularLeftMm = halvesL.length >= n / 2 ? median(halvesL) : null;
  const monocularRightMm = halvesR.length >= n / 2 ? median(halvesR) : null;

  // Near PD from the aggregated far PD at the configured reading distance
  // (spec §5.5): PD_read = PD_far · (dist − d) / dist.
  const d = CONFIG.defaults.eyeRotationCenterMm;
  const pdNearMm = (pdFar * (ctx.readingDistanceMm - d)) / ctx.readingDistanceMm;

  // --- Confidence model (spec §5.8) ---------------------------------------
  const w = CONFIG.confidence.weights;
  const framesScore = Math.min(1, n / CONFIG.capture.targetFrames);
  const meanAbsPose =
    kept.reduce((a, s) => a + (Math.abs(s.yawDeg) + Math.abs(s.pitchDeg)) / 2, 0) / n;
  const poseScore = Math.max(0, 1 - meanAbsPose / CONFIG.gates.maxYawDeg);
  const meanResidual = kept.reduce((a, s) => a + s.fitResidual, 0) / n;
  const fitScore = Math.max(0, 1 - meanResidual / CONFIG.gates.maxFitResidual);
  const refinedShare = kept.filter((s) => s.refined).length / n;
  const scaleConfidence = kept.reduce((a, s) => a + s.scaleConfidence, 0) / n;
  const deviceScore =
    ctx.accuracyClass === "high" ? 1 : ctx.accuracyClass === "medium" ? 0.7 : 0.4;

  const score =
    w.scale * scaleConfidence +
    w.frames * framesScore +
    w.pose * poseScore +
    w.fit * fitScore +
    w.refined * refinedShare +
    w.device * deviceScore;

  let confidence: ConfidenceBand =
    score >= CONFIG.confidence.highMin
      ? "high"
      : score >= CONFIG.confidence.mediumMin
        ? "medium"
        : "low";
  // Hard cap: a weak scale source (population-average iris, no calibration)
  // carries a ~±2.5 mm systematic no amount of steady frames can shrink —
  // "high" must be unreachable without a trustworthy scale.
  if (confidence === "high" && scaleConfidence < 0.6) confidence = "medium";

  const irisPxL = median(kept.map((s) => s.irisPxLeft));
  const irisPxR = median(kept.map((s) => s.irisPxRight));
  const mmPerPx = median(kept.map((s) => s.mmPerPx));

  return {
    ok: true,
    result: {
      pdFarMm: pdFar,
      ciMm,
      confidence,
      confidenceScore: score,
      pdNearMm,
      readingDistanceMm: ctx.readingDistanceMm,
      monocularLeftMm,
      monocularRightMm,
      cameraDistanceMm,
      // Iris size in mm as actually used this session (trust signal). Derived
      // from the median scale so it matches what produced the PD.
      irisMmLeft: irisPxL * mmPerPx,
      irisMmRight: irisPxR * mmPerPx,
      framesUsed: n,
      framesCaptured: ctx.framesCaptured,
      method: ctx.methodLabel,
      scaleProviderId: ctx.scaleProviderId,
      accuracyClass: ctx.accuracyClass,
      capturedAt: new Date().toISOString(),
    },
  };
}
