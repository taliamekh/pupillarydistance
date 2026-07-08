/**
 * iOS App Clip / TrueDepth adapter — STUB (spec §10, out of scope for v1 §11).
 *
 * The upgrade path this seam exists for:
 *
 *  1. An App Clip (or full app) hosts ARKit face tracking. ARFaceAnchor gives
 *     `leftEyeTransform` / `rightEyeTransform` in METRIC camera space — no
 *     scale reference needed at all (no iris assumption, no coin).
 *  2. The clip streams per-frame eye transforms + the RGB frame into this web
 *     experience (WKWebView message channel), or replaces the pipeline
 *     entirely and posts finished VisionFrames.
 *  3. This adapter fills `VisionFrame.depthMeta` with
 *     { leftEyeCameraMm, rightEyeCameraMm, source: "arkit-truedepth" };
 *     `DepthScaleProvider` then supplies an assumption-free mm-per-px (or the
 *     engine can use the 3D positions directly — ~0.5 mm accuracy and the
 *     calibration step disappears).
 *
 * Everything downstream (engine math, gates, aggregation, UI) is already
 * source-agnostic — implementing this adapter is additive, no restructuring.
 */
import type { CaptureAdapter, CaptureCapabilities, VisionFrame } from "../engine/types";

export class IosAppClipDepthAdapter implements CaptureAdapter {
  readonly id = "ios-appclip-depth";

  async isAvailable(): Promise<boolean> {
    // Would detect the App Clip / WKWebView bridge, e.g.
    // `!!window.webkit?.messageHandlers?.pdDepthBridge`.
    return false;
  }

  capabilities(): CaptureCapabilities {
    return {
      widthPx: 0,
      heightPx: 0,
      fps: 0,
      hasTorch: false,
      hasDepth: true,
      focusMode: null,
      deviceLabel: "iOS App Clip (TrueDepth)",
    };
  }

  async start(_videoEl: HTMLVideoElement, _onFrame: (f: VisionFrame) => void): Promise<void> {
    throw new Error("IosAppClipDepthAdapter is a v1 stub — see spec §10.");
  }

  stop(): void {
    /* stub */
  }
}
