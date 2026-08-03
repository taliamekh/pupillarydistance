/**
 * Runtime capability detection + method selection (spec §3.2).
 *
 * On load: detect adapter availability, match a device profile, then pick the
 * best measurement method:
 *   1. depth adapter available            → depth scale (no assumptions)
 *   2. stored personal iris_mm            → iris scale, object-free
 *   3. no calibration                     → prompt supported coin calibration once
 *   4. unknown device, nothing stored     → iris scale with population mean,
 *                                           lower confidence (universal fallback)
 */
import type { CalibrationRecord, CaptureAdapter, DeviceProfile } from "../engine/types";

export interface RuntimeInfo {
  ua: string;
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
}

export function detectRuntime(): RuntimeInfo {
  const ua = navigator.userAgent;
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  return { ua, isIOS, isAndroid, isMobile: isIOS || isAndroid };
}

export interface MethodPlan {
  adapter: CaptureAdapter;
  /** "depth" | "iris-calibrated" | "iris-population" — before/after calibration. */
  scaleMode: "depth" | "iris-calibrated" | "iris-population";
  needsCalibrationPrompt: boolean;
  profile: DeviceProfile;
  /** Human-readable decision chain, surfaced in Settings for transparency. */
  reasons: string[];
}

export async function planMethod(opts: {
  adapters: CaptureAdapter[]; // in preference order (depth-capable first)
  calibration: CalibrationRecord | null;
  profile: DeviceProfile;
}): Promise<MethodPlan> {
  const reasons: string[] = [];
  reasons.push(`Device profile: ${opts.profile.label} (accuracy class: ${opts.profile.accuracyClass}).`);

  let chosen: CaptureAdapter | null = null;
  for (const adapter of opts.adapters) {
    if (await adapter.isAvailable()) {
      chosen = adapter;
      break;
    }
    reasons.push(`Adapter "${adapter.id}" not available on this device.`);
  }
  if (!chosen) {
    throw new Error("No capture adapter available — this browser can't access a camera.");
  }
  reasons.push(`Using capture adapter "${chosen.id}".`);

  if (chosen.capabilities().hasDepth) {
    reasons.push("Depth capture available → metric scale, no calibration needed.");
    return {
      adapter: chosen,
      scaleMode: "depth",
      needsCalibrationPrompt: false,
      profile: opts.profile,
      reasons,
    };
  }

  if (opts.calibration) {
    reasons.push(
      `Personal iris size on file (${opts.calibration.irisMmLeft.toFixed(2)} / ${opts.calibration.irisMmRight.toFixed(2)} mm, ${new Date(opts.calibration.capturedAt).toLocaleDateString()}) → object-free measurement.`,
    );
    return {
      adapter: chosen,
      scaleMode: "iris-calibrated",
      needsCalibrationPrompt: false,
      profile: opts.profile,
      reasons,
    };
  }

  reasons.push(
    "No stored calibration → a one-time supported Canadian/U.S. coin calibration unlocks sub-millimetre scale. " +
      "Measuring without it uses the population-average iris (±2.5 mm class).",
  );
  return {
    adapter: chosen,
    scaleMode: "iris-population",
    needsCalibrationPrompt: true,
    profile: opts.profile,
    reasons,
  };
}
