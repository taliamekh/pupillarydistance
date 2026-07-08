/**
 * Android native adapter — STUB (spec §10, out of scope for v1 §11).
 *
 * Same pattern as the iOS App Clip seam: a native shell (Instant App / TWA
 * with a JS bridge) runs ARCore's Augmented Faces, which provides the face
 * mesh with a METRIC pose. Devices with a depth sensor (or ARCore's depth
 * API) can hand this adapter metric eye positions in camera space; devices
 * without stay on WebRGBAdapter and per-brand DeviceProfile rows carry the
 * calibration data (focal length, distortion, accuracy class).
 *
 * Unknown brand → universal WebRGB fallback with lower confidence — nothing
 * here is load-bearing for v1.
 */
import type { CaptureAdapter, CaptureCapabilities, VisionFrame } from "../engine/types";

export class AndroidNativeAdapter implements CaptureAdapter {
  readonly id = "android-native";

  async isAvailable(): Promise<boolean> {
    // Would detect the native bridge, e.g. `!!window.pdAndroidBridge`.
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
      deviceLabel: "Android native (ARCore)",
    };
  }

  async start(_videoEl: HTMLVideoElement, _onFrame: (f: VisionFrame) => void): Promise<void> {
    throw new Error("AndroidNativeAdapter is a v1 stub — see spec §10.");
  }

  stop(): void {
    /* stub */
  }
}
