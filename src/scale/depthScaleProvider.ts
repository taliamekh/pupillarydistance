/**
 * DepthScaleProvider — STUB wired for the future depth adapters (spec §10).
 *
 * When a depth-capable CaptureAdapter (iOS App Clip / Android native) fills
 * `VisionFrame.depthMeta` with metric camera-space eye positions, this
 * provider turns them into an assumption-free px→mm scale:
 *
 *   - Direct route: platform hands us mmPerPxAtEyes → use it as-is.
 *   - Geometric route: mm-per-px at depth Z is Z / focalPx; better, the 3D
 *     inter-eye vector length IS the PD in mm — the engine can bypass the
 *     scale entirely. (That variant lands with the adapters; the interface
 *     already carries everything needed.)
 *
 * No iris-size assumption, no calibration step, ~0.5 mm accuracy class.
 */
import type { ScaleContext, ScaleProvider, ScaleResult, VisionFrame } from "../engine/types";
import { focalLengthPx } from "../engine/corrections";

export class DepthScaleProvider implements ScaleProvider {
  readonly id = "depth";
  readonly requiresCalibration = false;

  getScale(frame: VisionFrame, ctx: ScaleContext): ScaleResult | null {
    const depth = frame.depthMeta;
    if (!depth) return null; // v1: WebRGBAdapter never provides depthMeta

    if (depth.mmPerPxAtEyes && depth.mmPerPxAtEyes > 0) {
      return { mmPerPx: depth.mmPerPxAtEyes, confidence: 0.97 };
    }

    const l = depth.leftEyeCameraMm;
    const r = depth.rightEyeCameraMm;
    if (!l || !r) return null;
    // Mean eye depth (camera looks along ±z; distance is |z|).
    const zMm = (Math.abs(l[2]) + Math.abs(r[2])) / 2;
    if (!(zMm > 50)) return null;
    const f = focalLengthPx(ctx.profile, frame.imageWidthPx, frame.imageHeightPx);
    return { mmPerPx: zMm / f, confidence: 0.95 };
  }
}
