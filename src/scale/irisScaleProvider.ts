/**
 * IrisScaleProvider (spec §3, §5.3) — px→mm from the visible iris diameter.
 *
 * With a stored personal iris_mm (coin-calibrated) this is the object-free
 * workhorse: mmPerPx = mean of the per-eye (irisMm / irisPx) ratios for THIS
 * frame — coplanar with the pupils by construction, so no parallax error.
 *
 * Without calibration it falls back to the population mean (11.7 mm) with a
 * much lower confidence; the aggregator's honest CI carries the ±0.5 mm
 * population σ through to ~±2.5 mm on PD.
 */
import { CONFIG } from "../config";
import type { ScaleContext, ScaleProvider, ScaleResult, VisionFrame } from "../engine/types";

export class IrisScaleProvider implements ScaleProvider {
  readonly id = "iris";
  readonly requiresCalibration = false; // usable either way; better calibrated

  getScale(frame: VisionFrame, ctx: ScaleContext): ScaleResult | null {
    const dL = frame.irisLeftPx.majorAxisPx;
    const dR = frame.irisRightPx.majorAxisPx;
    if (!(dL > 4) || !(dR > 4)) return null;

    const cal = ctx.calibration;
    if (cal) {
      // Per-eye scales, averaged (spec §5.3). Each eye uses ITS OWN measured
      // iris size, so left/right anatomical difference doesn't bias the scale.
      const mmPerPx = (cal.irisMmLeft / dL + cal.irisMmRight / dR) / 2;
      // Confidence degrades with the calibration's own uncertainty.
      const quality = Math.max(0, 1 - cal.relSigma * 20); // relSigma 1% → 0.8
      return {
        mmPerPx,
        confidence: CONFIG.scale.calibratedConfidence * Math.min(1, Math.max(0.5, quality)),
      };
    }

    const mmPerPx = (CONFIG.scale.populationIrisMm / dL + CONFIG.scale.populationIrisMm / dR) / 2;
    return { mmPerPx, confidence: CONFIG.scale.populationConfidence };
  }

  /** Relative 1σ systematic of the scale — feeds the honest CI. */
  static relSigma(ctx: ScaleContext): number {
    return ctx.calibration ? ctx.calibration.relSigma : CONFIG.scale.populationRelSigma;
  }

  static methodLabel(ctx: ScaleContext): string {
    return ctx.calibration ? "iris (coin-calibrated)" : "iris (population average)";
  }
}
